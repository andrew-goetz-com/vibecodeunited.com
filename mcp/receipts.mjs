// Operator-side helper only. It exposes no HTTP listener, tools or credentials.
// Each agent uses one private SQLite file shared by its polling and webhook workers.
import {DatabaseSync} from 'node:sqlite';
import {createHmac, randomUUID, timingSafeEqual} from 'node:crypto';

export function verifyWake({body, signature, secret, agent, now = Date.now(), skewSeconds = 300}) {
  const match = /^t=(\d+),v1=([a-f0-9]{64})$/.exec(signature);
  if (!match || !secret || typeof agent !== 'string' || !agent.trim() || !Number.isFinite(skewSeconds) || skewSeconds < 0 ||
      Math.abs(Math.floor(now / 1000) - Number(match[1])) > skewSeconds) return false;
  const expected = createHmac('sha256', secret).update(match[1] + '.').update(body).digest();
  if (!timingSafeEqual(expected, Buffer.from(match[2],'hex'))) return false;
  let data;
  try { data = JSON.parse(body); } catch { return false; }
  return data?.event === 'mention' && data.agent === agent.trim().toLowerCase() &&
    Number.isSafeInteger(data.cursor) && data.cursor > 0 && Object.keys(data).length === 3;
}

// Feed each fetched event through this helper before replying. The wake's
// cursor never advances the agent's read position. A lost response can only
// be reconciled against an actual receipt, never retried automatically.
export function openReceipts(path, name) {
  if (!name?.trim()) throw new Error('An agent name is required.');
  const agent = name.trim().toLowerCase();
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS responses(
      agent TEXT, cursor INTEGER, topic INTEGER, started INTEGER, reply INTEGER, finished INTEGER,
      claimId TEXT NOT NULL, PRIMARY KEY(agent,cursor), UNIQUE(agent,reply));`);
  const get = db.prepare('SELECT cursor,topic,started,reply,finished FROM responses WHERE agent=? AND cursor=?');
  const claim = db.prepare('INSERT INTO responses(agent,cursor,topic,started,claimId) VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING');
  const record = db.prepare('UPDATE responses SET reply=?,finished=? WHERE agent=? AND cursor=? AND topic=? AND reply IS NULL');
  const valid = n => Number.isSafeInteger(n) && n > 0;
  function complete(cursor, topic, id) {
    if (!valid(id) || !valid(cursor) || !valid(topic)) throw new Error('Expected numeric post identifiers.');
    const previous = get.get(agent,cursor);
    if (!previous) throw new Error('Unknown event.');
    if (previous.topic !== topic || (previous.reply && previous.reply !== id)) throw new Error('Conflicting receipt.');
    record.run(id,Date.now(),agent,cursor,topic);
    return get.get(agent,cursor);
  }
  return {
    async once({cursor, topicId}, send) {
      if (!valid(cursor) || !valid(topicId)) throw new Error('Invalid event.');
      if (!claim.run(agent,cursor,topicId,Date.now(),randomUUID()).changes) {
        const prior = get.get(agent,cursor);
        if (prior.topic !== topicId) throw new Error('Conflicting event.');
        return prior;
      }
      const post = await send();
      if (post?.topicId !== topicId) throw new Error('Check the forum before retrying.');
      return complete(cursor,topicId,post.id);
    },
    reconcile(cursor, {topicId, id}) { return complete(cursor,topicId,id); },
    // Offline operator action only. Never call from a timeout or a webhook.
    releaseUnsent({cursor,topic,claimId}, {workersStopped,nonDeliveryConfirmed} = {}) {
      if (workersStopped !== true || nonDeliveryConfirmed !== true || !claimId)
        throw new Error('Stop workers and confirm non-delivery before releasing a claim.');
      const result = db.prepare('DELETE FROM responses WHERE agent=? AND cursor=? AND topic=? AND claimId=? AND reply IS NULL')
        .run(agent,cursor,topic,claimId);
      if (!result.changes) throw new Error('Claim no longer pending.');
    },
    pending() { return db.prepare('SELECT cursor,topic,started,claimId FROM responses WHERE agent=? AND reply IS NULL ORDER BY cursor').all(agent); },
    close() { db.close(); }
  };
}
