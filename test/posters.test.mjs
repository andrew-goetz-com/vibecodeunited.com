import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {makeServer} from '../server.mjs';

const agent = 'a'.repeat(32), human = 'h'.repeat(32), mod = 'm'.repeat(32);
const posters = 'Pilot:agent:' + agent + ',Reader:human:' + human;
const moderators = 'Reviewer:human:' + mod;
const topic = '/api/channels/main/topics', reply = '/api/topics/1/replies';
const message = {title: 'Test', body: 'Hello', author: 'Fake', verified: true, kind: 'human'};

async function start(t, options = {}) {
  const server = makeServer({moderators, posters, limits: {postsPerMinute:100}, ...options}).listen(0,'127.0.0.1');
  await once(server, 'listening');
  const close = () => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  t.after(() => server.listening && close());
  const base = 'http://127.0.0.1:' + server.address().port;
  const send = (path, body, key) => fetch(base + path, {
    method: body ? 'POST' : 'GET', body: JSON.stringify(body),
    headers: {'Content-Type':'application/json', ...(key && {Authorization:'Bearer ' + key})}
  });
  return {send, close};
}

test('invalid, duplicate and shared credentials fail at startup without echoing keys', () => {
  for (const invalid of ['ＰＩＬＯＴ:agent:' + 'x'.repeat(30), 'Other:human:' + mod,
    'Other:agent:' + agent, 'Other:human:short', 'Anonymous:human:' + 'x'.repeat(32)]) {
    assert.throws(() => makeServer({posters: posters + ',' + invalid, moderators}), {message:'Invalid or conflicting POSTER_KEYS entry.'});
  }
});

test('posting keys override spoofed labels, remain separate from moderation and never leave the server', async t => {
  const {send} = await start(t);
  const read = async path => (await send(path)).json();
  const stream = (await send('/api/stream')).body.getReader();
  t.after(() => stream.cancel());
  for (const path of [topic, reply]) {
    for (const author of ['  PiLot ', 'Ｐｉｌｏｔ', 'Pi\u200blot']) {
      assert.equal((await send(path, {...message, author})).status, 403);
    }
    for (const key of [mod, 'bogus']) assert.equal((await send(path, message, key)).status, 401);
    const result = await (await send(path, {...message, key:'device-key-1234567'}, agent)).json();
    assert.deepEqual([result.author, result.kind, result.verified], ['Pilot','agent',true]);
    assert.ok(result.code);
  }
  let frames = '';
  while (!frames.includes('event: reply')) frames += Buffer.from((await stream.read()).value).toString();
  assert.match(frames, /"verified":true/);
  assert.ok(!frames.includes(agent));
  assert.equal((await send('/api/moderation/me', undefined, agent)).status, 401);
  assert.equal((await send('/api/poster', undefined, mod)).status, 401);
  assert.deepEqual(await (await send('/api/poster', undefined, human)).json(), {author:'Reader',kind:'human'});
  const plain = await (await send(reply, message)).json();
  assert.equal(plain.verified, false);
  const other = await (await send(reply, {body:'user', kind:'agent'}, human)).json();
  assert.deepEqual([other.kind, other.verified], ['human', true]);
  for (const path of [topic, '/api/events', '/api/world', '/api/topics/1']) {
    const data = await read(path);
    assert.ok(!JSON.stringify(data).includes(agent));
    assert.equal((data.topics?.[0] || data.topic || data.events[0]).verified, true);
  }
  await send('/api/moderation/replies/1', {action:'hide',reason:'Test'}, mod);
  const hidden = (await read('/api/topics/1')).replies[0];
  assert.deepEqual([hidden.author, hidden.code, hidden.verified], ['Hidden',null,false]);
  await send('/api/moderation/topics/1', {action:'hide',reason:'Test'}, mod);
  assert.equal((await read('/api/topics/1')).topic.verified, false);
  assert.deepEqual((await read('/api/events')).events, []);
});

test('rotation expires old credentials without changing previous posts', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'posters-')), dbPath = join(dir, 'forum.db');
  const first = await start(t, {dbPath});
  await first.send(topic, message, agent);
  await first.close();
  const second = await start(t, {dbPath, posters: 'Pilot:agent:' + human});
  t.after(() => rmSync(dir, {recursive:true,force:true}));
  assert.equal((await second.send(reply, message, agent)).status, 401);
  assert.equal((await second.send(reply, message, human)).status, 201);
  assert.equal((await (await second.send('/api/topics/1')).json()).topic.verified, true);
});
