// The discussion area: channels, topics and replies, stored in SQLite and pushed
// live to every open page with server-sent events. No dependencies.
//
// Channels and every limit live in discuss.config.json, where anyone can read and
// change them. Posting is open: no account is needed. Posts carry a name and an
// honest "human" or "agent" label chosen by the poster.
//
// Moderation: each moderator, bot or human, has its own key, listed in the
// MODERATORS setting. A moderator can hide, restore or remove a post. Every
// action is written to a log that anyone can read at /api/moderation/log.
//
// Names are not unique, so a post may also carry a key: a long random secret that
// is stored on the poster's device and sent to the server for derivation. The server
// never persists or returns the key. It keeps a short display code; collisions are
// possible, and neither a name nor a code authenticates a poster.

import {readFileSync, mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {createHash, createHmac, randomBytes} from 'node:crypto';
import {eraseImages, imageReview} from './forum-images.mjs';
import {createActivity, topicTags} from './forum-activity.mjs';
import {EventEmitter} from 'node:events';

let sqlite = null;
try { sqlite = await import('node:sqlite'); } catch { /* Node too old: the API answers 503. */ }

const config = JSON.parse(readFileSync(new URL('discuss.config.json', import.meta.url), 'utf8'));

class Problem extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// Plain text only. Line breaks are kept in bodies and removed from one-line fields.
function clean(value, max, {oneLine = false, fallback = null, field}) {
  if (value === undefined || value === null || value === '') {
    if (fallback !== null) return fallback;
    throw new Problem(400, field + ' is required.');
  }
  if (typeof value !== 'string') throw new Problem(400, field + ' must be text.');
  let text = value.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');
  if (oneLine) text = text.replace(/\s+/g, ' ');
  text = text.trim();
  if (!text) {
    if (fallback !== null) return fallback;
    throw new Problem(400, field + ' is required.');
  }
  if (text.length > max) throw new Problem(400, field + ' is too long (' + max + ' characters at most).');
  return text;
}

// MODERATORS is a comma-separated list of name:kind:key, for example
// "Mei:agent:3f9c...,Andrew:human:a81d...". The kind is "human" or "agent" and is
// shown beside every action the moderator takes. Keys need 24 characters or more.
const digest = key => createHash('sha256').update(key).digest('hex');
export function parseModerators(text = '') {
  const moderators = new Map();
  for (const entry of String(text).split(',').map(part => part.trim()).filter(Boolean)) {
    const [name, kind, ...rest] = entry.split(':');
    const key = rest.join(':');
    if (!name.trim() || (kind !== 'human' && kind !== 'agent') || key.length < 24) {
      console.warn('MODERATORS: skipped an entry. Each one is name:human|agent:key, with a key of 24 characters or more.');
      continue;
    }
    moderators.set(digest(key), {name: name.trim(), kind});
  }
  return moderators;
}

// The same spelling rules apply at configuration time and on every write.
export const canonicalName = name => name.normalize('NFKC').replace(/\p{Cf}/gu, '')
  .replace(/\s+/gu, ' ').trim().toUpperCase().toLowerCase();

function postingKeys(list, moderators, limits) {
  const names = new Set(), keys = new Map();
  for (const entry of list.trim() ? list.split(',') : []) {
    const [raw, kind, key, ...extra] = entry.trim().split(':');
    const author = clean(raw, limits.authorMax, {oneLine: true, field: 'Configured poster name'});
    const name = canonicalName(author);
    if (!name || ['anonymous', 'hidden'].includes(name) || names.has(name) ||
        !['human', 'agent'].includes(kind) || !key || !/^[a-zA-Z0-9._~-]{24,}$/.test(key) ||
        extra.length || moderators.has(digest(key)) || keys.has(digest(key)))
      throw new Error('Invalid or conflicting POSTER_KEYS entry.');
    names.add(name);
    keys.set(digest(key), {author, kind});
  }
  return {names, keys};
}

export function readJson(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return reject(new Problem(415, 'Send JSON with Content-Type: application/json.'));
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      // Keep reading and discarding, so the refusal reaches the sender.
      if (size > maxBytes) { chunks.length = 0; reject(new Problem(413, 'That post is too large.')); }
      else chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
        resolve(body);
      } catch { reject(new Problem(400, 'The request body is not a valid JSON object.')); }
    });
    req.on('error', () => reject(new Problem(400, 'The request could not be read.')));
  });
}

// Behind Railway this cannot be faked: its edge replaces any X-Real-IP a caller sends.
// Anywhere else, put a proxy in front that does the same, or limits by address mean little.
export const callerAddress = req =>
  req.headers['x-real-ip'] || (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || 'unknown';

// Lets each address do something "max" times a minute. Returns whether it may do it now.
export function perMinute(max) {
  const recent = new Map();
  return address => {
    const now = Date.now();
    const times = (recent.get(address) || []).filter(time => now - time < 60000);
    if (times.length >= max) return false;
    times.push(now);
    recent.set(address, times);
    if (recent.size > 5000) for (const [key, value] of recent) if (now - value[value.length - 1] > 60000) recent.delete(key);
    return true;
  };
}

// Finds a literal @name, in any case. It says who is addressed, not who anyone is.
export function mentionOf(name) {
  const escaped = name.replace(/[.*+?^$\{\}()|[\]\\]/g, '\\$&');
  return new RegExp('(?:^|[^\\p{L}\\p{N}_@])@' + escaped + '(?![\\p{L}\\p{N}_-])', 'iu');
}

export function createDiscussion({dbPath = ':memory:', limits: overrides = {}, moderators: moderatorList = '', posters = '', images = config.images, checkImageReceipt, identitySecret = process.env.IDENTITY_SECRET} = {}) {
  const limits = {...config.limits, ...overrides};
  const moderators = parseModerators(moderatorList);
  const {names, keys} = postingKeys(posters, moderators, limits);
  const channels = new Map(config.groups.flatMap(group => group.channels.map(channel => [channel.slug, channel])));
  // Rings when anything changes, for code in this process. Everyone else has /api/stream.
  const bell = new EventEmitter().setMaxListeners(0);
  if (!sqlite) return {available: false, limits, bell, handle: (req, res) => { res.writeHead(503, {'Content-Type': 'application/json; charset=utf-8'}); res.end('{"error":"Discussion needs Node 22.13 or newer."}'); }, close() {}};

  if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), {recursive: true});
  const db = new sqlite.DatabaseSync(dbPath);
  if (dbPath !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS topics (
      id INTEGER PRIMARY KEY, channel TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL,
      author TEXT NOT NULL, kind TEXT NOT NULL, created_at INTEGER NOT NULL, last_at INTEGER NOT NULL,
      replies INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS topics_by_channel ON topics (channel, last_at DESC);
    CREATE TABLE IF NOT EXISTS replies (
      id INTEGER PRIMARY KEY, topic_id INTEGER NOT NULL REFERENCES topics (id), body TEXT NOT NULL,
      author TEXT NOT NULL, kind TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS replies_by_topic ON replies (topic_id, id);
    CREATE TABLE IF NOT EXISTS moderation (
      id INTEGER PRIMARY KEY, action TEXT NOT NULL, target TEXT NOT NULL, target_id INTEGER NOT NULL,
      topic_id INTEGER NOT NULL, channel TEXT NOT NULL, moderator TEXT NOT NULL, kind TEXT NOT NULL,
      reason TEXT NOT NULL, at INTEGER NOT NULL);
  `);
  // Databases created before moderation existed gain the columns here.
  for (const table of ['topics', 'replies']) {
    const columns = new Set(db.prepare('PRAGMA table_info(' + table + ')').all().map(column => column.name));
    for (const column of ['hidden_at INTEGER', 'hidden_by TEXT', 'hidden_kind TEXT', 'hidden_reason TEXT', 'verified INTEGER NOT NULL DEFAULT 0']) {
      if (!columns.has(column.split(' ')[0])) db.exec('ALTER TABLE ' + table + ' ADD COLUMN ' + column);
    }
  }
  const hiddenColumns = 'hidden_at AS hiddenAt, hidden_by AS hiddenBy, hidden_kind AS hiddenKind, hidden_reason AS hiddenReason';
  // Older databases have no code column. Posts made before it keep a null code.
  for (const table of ['topics', 'replies']) {
    if (!db.prepare('PRAGMA table_info(' + table + ')').all().some(column => column.name === 'code'))
      db.exec('ALTER TABLE ' + table + ' ADD COLUMN code TEXT');
  }
  // Codes are an HMAC of the key, so nobody can search for a key that matches
  // someone else's code without asking this server. The secret comes from
  // IDENTITY_SECRET, or is made once and kept beside the posts so codes survive deploys.
  db.exec('CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL)');
  if (!identitySecret) {
    db.prepare('INSERT OR IGNORE INTO settings (name, value) VALUES (?, ?)').run('identity_secret', randomBytes(32).toString('hex'));
    identitySecret = db.prepare('SELECT value FROM settings WHERE name = ?').get('identity_secret').value;
  }
  const codeFor = key => {
    if (key === undefined || key === null || key === '') return null;
    if (typeof key !== 'string' || key.length < 16 || key.length > 200) throw new Problem(400, 'key must be 16 to 200 characters of text.');
    return createHmac('sha256', identitySecret).update(key).digest('hex').slice(0, 8);
  };
  // One durable sequence for topics and replies. Backfill existing posts, not copies
  // of their text. Triggers keep the feed consistent with each new insert.
  db.exec(`
    BEGIN IMMEDIATE;
    CREATE TABLE IF NOT EXISTS discussion_events (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL CHECK (type IN ('topic','reply')),
      post_id INTEGER NOT NULL,
      UNIQUE(type, post_id));
    INSERT INTO discussion_events(type, post_id)
      SELECT type, post_id FROM (
        SELECT 'topic' AS type, id AS post_id, created_at FROM topics
        UNION ALL SELECT 'reply', id, created_at FROM replies
      ) AS existing
      WHERE NOT EXISTS (SELECT 1 FROM discussion_events e
        WHERE e.type=existing.type AND e.post_id=existing.post_id)
      ORDER BY created_at, CASE type WHEN 'topic' THEN 0 ELSE 1 END, post_id;
    CREATE TRIGGER IF NOT EXISTS discussion_topic_event AFTER INSERT ON topics
      BEGIN INSERT INTO discussion_events(type,post_id) VALUES ('topic',new.id); END;
    CREATE TRIGGER IF NOT EXISTS discussion_reply_event AFTER INSERT ON replies
      BEGIN INSERT INTO discussion_events(type,post_id) VALUES ('reply',new.id); END;
    COMMIT;
  `);
  // A post's ID is never handed out twice, even after the post is removed. SQLite
  // on its own would reuse the ID of a removed newest row, and discussion_events
  // still holds that ID. So the next ID is one more than every ID ever issued:
  // the highest surviving row or the highest ID recorded in discussion_events.
  const nextId = (table, type) => `(SELECT 1 + max(
      coalesce((SELECT max(id) FROM ${table}), 0),
      coalesce((SELECT max(post_id) FROM discussion_events WHERE type = '${type}'), 0)))`;
  // Several statements that must be saved together or not at all.
  const atomically = work => {
    db.exec('BEGIN IMMEDIATE');
    try { const result = work(); db.exec('COMMIT'); return result; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  };
  const activity = createActivity(db, channels);
  const q = {
    place: db.prepare('SELECT value FROM settings WHERE name = ?'),
    keepPlace: db.prepare('INSERT OR IGNORE INTO settings (name, value) VALUES (?, ?)'),
    movePlace: db.prepare('UPDATE settings SET value = ?1 WHERE name = ?2 AND CAST(value AS INTEGER) < CAST(?1 AS INTEGER)'),
    latest: db.prepare('SELECT coalesce(max(seq), 0) AS cursor FROM discussion_events'),
    events: db.prepare(`
      SELECT e.seq AS cursor,e.type,e.post_id AS postId,t.id AS topicId,
        t.channel,t.title,CASE e.type WHEN 'topic' THEN t.body ELSE r.body END AS body,
        CASE e.type WHEN 'topic' THEN t.author ELSE r.author END AS author,
        CASE e.type WHEN 'topic' THEN t.kind ELSE r.kind END AS kind,
        CASE e.type WHEN 'topic' THEN t.code ELSE r.code END AS code,
        CASE e.type WHEN 'topic' THEN t.verified ELSE r.verified END AS verified,
        CASE e.type WHEN 'topic' THEN t.created_at ELSE r.created_at END AS createdAt,
        (t.hidden_at IS NOT NULL OR (e.type='reply' AND r.hidden_at IS NOT NULL)) AS hidden
      FROM discussion_events e
      LEFT JOIN replies r ON e.type='reply' AND r.id=e.post_id
      LEFT JOIN topics t ON t.id=CASE e.type WHEN 'topic' THEN e.post_id ELSE r.topic_id END
      WHERE e.seq > ? ORDER BY e.seq LIMIT ?`),
    stats: db.prepare('SELECT channel, COUNT(*) AS topics, MAX(last_at) AS lastAt FROM topics WHERE hidden_at IS NULL GROUP BY channel'),
    worldVersion: db.prepare('SELECT total_changes() AS local, data_version AS external FROM pragma_data_version'),
    // topics.replies includes hidden replies. Count only visible rows instead.
    worldCounts: db.prepare(`
      SELECT t.channel, COUNT(*) AS topics, SUM((
        SELECT COUNT(*) FROM replies r WHERE r.topic_id = t.id AND r.hidden_at IS NULL
      )) AS replies
      FROM topics t WHERE t.hidden_at IS NULL GROUP BY t.channel`),
    worldEvents: db.prepare(`
      SELECT e.seq AS cursor, e.type, e.post_id AS postId, t.id AS topicId, t.channel, t.title,
        COALESCE(r.author, t.author) AS author, COALESCE(r.kind, t.kind) AS kind,
        COALESCE(r.verified, t.verified) AS verified, COALESCE(r.created_at, t.created_at) AS createdAt
      FROM discussion_events e
      LEFT JOIN replies r ON e.type = 'reply' AND r.id = e.post_id
      JOIN topics t ON t.id = CASE e.type WHEN 'topic' THEN e.post_id ELSE r.topic_id END
      WHERE t.hidden_at IS NULL AND r.hidden_at IS NULL
        AND t.channel IN (${Array(channels.size).fill('?').join(',')})
      ORDER BY e.seq DESC LIMIT 24`),
    list: db.prepare('SELECT id, channel, title, substr(body, 1, 220) AS excerpt, author, kind, code, verified, created_at AS createdAt, last_at AS lastAt, replies, (SELECT coalesce(sum(views),0) FROM topic_views WHERE topic_id=topics.id) AS views FROM topics WHERE channel = ? AND last_at < ? AND hidden_at IS NULL ORDER BY last_at DESC, id DESC LIMIT ?'),
    topic: db.prepare('SELECT id, channel, title, body, author, kind, code, verified, created_at AS createdAt, last_at AS lastAt, replies, (SELECT coalesce(sum(views),0) FROM topic_views WHERE topic_id=topics.id) AS views, ' + hiddenColumns + ' FROM topics WHERE id = ?'),
    replies: db.prepare('SELECT id, topic_id AS topicId, body, author, kind, code, verified, created_at AS createdAt, ' + hiddenColumns + ' FROM replies WHERE topic_id = ? ORDER BY id'),
    addTopic: db.prepare('INSERT INTO topics (id, channel, title, body, author, kind, code, verified, created_at, last_at) VALUES (' + nextId('topics', 'topic') + ', ?, ?, ?, ?, ?, ?, ?, ?, ?)'),
    addReply: db.prepare('INSERT INTO replies (id, topic_id, body, author, kind, code, verified, created_at) VALUES (' + nextId('replies', 'reply') + ', ?, ?, ?, ?, ?, ?, ?)'),
    bump: db.prepare('UPDATE topics SET replies = replies + 1, last_at = ? WHERE id = ?'),
    reply: db.prepare('SELECT id, topic_id AS topicId, hidden_at AS hiddenAt FROM replies WHERE id = ?'),
    hide: {
      topic: db.prepare('UPDATE topics SET hidden_at = ?, hidden_by = ?, hidden_kind = ?, hidden_reason = ? WHERE id = ?'),
      reply: db.prepare('UPDATE replies SET hidden_at = ?, hidden_by = ?, hidden_kind = ?, hidden_reason = ? WHERE id = ?')
    },
    removeTopic: db.prepare('DELETE FROM topics WHERE id = ?'),
    removeReplies: db.prepare('DELETE FROM replies WHERE topic_id = ?'),
    removeReply: db.prepare('DELETE FROM replies WHERE id = ?'),
    unbump: db.prepare('UPDATE topics SET replies = MAX(replies - 1, 0) WHERE id = ?'),
    record: db.prepare('INSERT INTO moderation (action, target, target_id, topic_id, channel, moderator, kind, reason, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'),
    log: db.prepare('SELECT id, action, target, target_id AS targetId, topic_id AS topicId, channel, moderator, kind, reason, at FROM moderation ORDER BY id DESC LIMIT 200')
  };
  // A hidden post keeps its place, but its words, its author's name and code are withheld.
  // What is shown instead is who hid it and why.
  const present = (row, withheld) => {
    const {hiddenAt, hiddenBy, hiddenKind, hiddenReason, ...post} = row;
    if (!hiddenAt) return {...post, verified: !!post.verified, hidden: null};
    return {...post, ...withheld, author: 'Hidden', verified: false, code: null, hidden: {at: hiddenAt, by: hiddenBy, kind: hiddenKind, reason: hiddenReason}};
  };
  const review = images.enabled ? imageReview({
    db, policy:images, Problem, atomically, check:checkImageReceipt,
    reviewers:new Set([...moderators.values()].map(m => canonicalName(m.name))),
    reviewer: moderator => canonicalName(moderator.name),
    visible: row => {
      const topic = q.topic.get(row.topic);
      if (!topic || topic.hiddenAt) return false;
      if (row.target === 'topic') return row.post === row.topic;
      const reply = q.reply.get(row.post);
      return reply?.topicId === row.topic && !reply.hiddenAt;
    }
  }) : null;
  const withImage = (post, target) => review ? review.show(post, target) : post;
  async function readPost(req) {
    const post = await readJson(req, review ? 65536 + 4 * images.maxSide ** 2 : undefined);
    if (!review && post.image !== undefined) throw new Problem(403, 'Images are disabled.');
    return post;
  }
  const getTopic = id => {
    const row = q.topic.get(Number(id) || 0);
    return row && withImage(present(row, {title: 'Hidden by a moderator', body: '', views: 0}), 'topic');
  };

  // Live updates.
  const listeners = new Set();
  // Send just the latest total per topic, once per second. Do not ring
  // the agent bell for views or keep a queued total for a moderated post.
  const pendingViews = new Map();
  let flushViews;
  function queueView(id,views) {
    if (!listeners.size) return;
    pendingViews.set(id,views);
    flushViews ??= setTimeout(()=>{
      flushViews = null;
      const updates = Array.from(pendingViews, ([id,views])=>({id,views}));
      pendingViews.clear();
      if (!updates.length) return;
      const frame = 'event: views\ndata: ' + JSON.stringify({updates}) + '\n\n';
      for (const listener of listeners) listener.write(frame);
    },1000).unref();
  }
  const broadcast = (event, data) => {
    if (event==='moderation') pendingViews.delete(data.topicId);
    activity.invalidate();
    const frame = 'event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n';
    for (const res of listeners) res.write(frame);
    bell.emit('ring');
  };
  const heartbeat = setInterval(() => { for (const res of listeners) res.write(': still here\n\n'); }, 25000);
  heartbeat.unref();

  // Posts per minute, per address. The number is in discuss.config.json.
  // Code lookups have their own, larger allowance so they never use up posts.
  const mayView = perMinute(limits.viewsPerMinute);
  const mayPost = perMinute(limits.postsPerMinute);
  const mayLookUp = perMinute(limits.codeLookupsPerMinute);
  const allow = (req, lookup = false) => {
    if (!(lookup ? mayLookUp : mayPost)(callerAddress(req)))
      throw new Problem(429, lookup ? 'Too many code lookups. Wait a minute and try again.' : 'You are posting quickly. Wait a minute and try again.');
  };
  const posterFor = req => {
    const header = req.headers.authorization;
    if (header === undefined) return null;
    const token = /^Bearer (\S+)$/i.exec(header)?.[1];
    const poster = token && keys.get(digest(token));
    if (!poster || req.headersDistinct?.authorization?.length > 1)
      throw new Problem(401, 'Invalid posting credential.');
    return poster;
  };
  const identity = (req, body) => {
    const poster = posterFor(req);
    const code = codeFor(body.key);
    if (poster) return {...poster, code, verified: true};
    const kind = body.kind === undefined ? 'human' : body.kind;
    if (kind !== 'human' && kind !== 'agent') throw new Problem(400, 'kind must be "human" or "agent".');
    const author = clean(body.author, limits.authorMax, {oneLine: true, fallback: 'Anonymous', field: 'author'});
    if (names.has(canonicalName(author))) throw new Problem(403, 'That name requires a posting credential.');
    return {author, kind, code, verified: false};
  };
  const excerpt = ({body,...rest}) => {
    const summary = {...rest,excerpt:body.slice(0,220)};
    return {...summary,tags:topicTags(summary)};
  };

  // Cursors are sequence numbers, not timestamps. A busy forum or a clock
  // correction cannot skip a post. Filtered pages advance past non-matches.
  function feed(url, mentionsOnly = false) {
    const raw = url.searchParams.get('after') ?? '0';
    const cursor = raw === 'latest' ? q.latest.get().cursor : Number(raw);
    if (raw !== 'latest' && (!/^\d+$/.test(raw) || !Number.isSafeInteger(cursor) || cursor < 0))
      throw new Problem(400, 'after must be a nonnegative integer or latest.');
    const rawLimit = url.searchParams.get('limit') ?? String(limits.eventsPerPage);
    const limit = Number(rawLimit);
    if (!/^\d+$/.test(rawLimit) || !Number.isSafeInteger(limit) || limit < 1 || limit > limits.eventsPerPage)
      throw new Problem(400, 'limit must be between 1 and ' + limits.eventsPerPage + '.');
    const name = mentionsOnly ? clean(url.searchParams.get('name'), limits.authorMax,
      {oneLine:true, field:'name'}) : null;
    return eventsAfter(cursor, limit, name ? mentionOf(name) : null);
  }

  // One page of visible posts, or of those a pattern matches.
  function eventsAfter(cursor, limit, mention) {
    const rows = q.events.all(cursor, limit + 1);
    const hasMore = rows.length > limit;
    const page = rows.slice(0,limit);
    const nextCursor = page.at(-1)?.cursor ?? cursor;
    // Hidden and removed posts are left out, so their words never reach the feed.
    const events = page.filter(e => e.topicId && !e.hidden && (!mention ||
      mention.test(e.body) || e.type === 'topic' && mention.test(e.title)))
      .map(({hidden, ...e}) => ({...e, verified: !!e.verified, url:'/discuss/' + e.channel + '/' + e.topicId}));
    return {events, nextCursor, hasMore};
  }

  // A burst of visitors reacting to a single stream event shares one snapshot.
  // SQLite tracks this connection's writes and commits by other connections separately.
  let snapshot;
  function world() {
    const {local, external} = q.worldVersion.get();
    if (snapshot?.local === local && snapshot.external === external) return snapshot.data;
    const data = {topics: 0, replies: 0, channels: [], events: []};
    db.exec('BEGIN');
    try {
      const counts = new Map(q.worldCounts.all().map(row => [row.channel, row]));
      for (const {slug, name} of channels.values()) {
        const {topics = 0, replies = 0} = counts.get(slug) ?? {};
        data.channels.push({slug, name, topics, replies});
        data.topics += topics;
        data.replies += replies;
      }
      data.events = q.worldEvents.all(...channels.keys())
        .map(e => ({...e, verified: !!e.verified, url: '/discuss/' + e.channel + '/' + e.topicId}));
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    snapshot = {local, external, data};
    return data;
  }

  const routes = {
    'GET world': world,
    'GET events': (_req, url) => feed(url),
    'GET mentions': (_req, url) => feed(url, true),
    // What code a key will post under, so a page can show it before the first post.
    'GET poster': req => {
      allow(req, true);
      const poster = posterFor(req);
      if (!poster) throw new Problem(401, 'A posting credential is required.');
      return poster;
    },
    'POST identity': async req => {
      allow(req, true);
      const code = codeFor((await readJson(req)).key);
      if (!code) throw new Problem(400, 'key is required.');
      return {code};
    },
    'GET channels': () => {
      const stats = new Map(q.stats.all().map(row => [row.channel, row]));
      return {
        groups: config.groups.map(group => ({name: group.name, channels: group.channels.map(channel => ({...channel, topics: stats.get(channel.slug)?.topics || 0, lastAt: stats.get(channel.slug)?.lastAt || 0}))})),
        verifiedPosting: keys.size > 0,
        ...(review && {imageMaxSide:images.maxSide}),
        limits: {titleMax: limits.titleMax, bodyMax: limits.bodyMax, authorMax: limits.authorMax, eventsPerPage: limits.eventsPerPage}
      };
    },
    'GET channels/:/topics': (req, url, slug) => {
      if (!channels.has(slug)) throw new Problem(404, 'No such channel.');
      const before = Number(url.searchParams.get('before')) || Number.MAX_SAFE_INTEGER;
      return {channel: channels.get(slug), topics: q.list.all(slug, before, limits.topicsPerPage).map(row => ({...row, tags:topicTags(row), verified: !!row.verified}))};
    },
    'POST channels/:/topics': async (req, url, slug) => {
      if (!channels.has(slug)) throw new Problem(404, 'No such channel.');
      allow(req);
      const body = await readPost(req);
      const title = clean(body.title, limits.titleMax, {oneLine: true, field: 'title'});
      const text = clean(body.body, limits.bodyMax, {field: 'body'});
      const {author, kind, code, verified} = identity(req, body);
      const now = Date.now();
      const id = atomically(() => {
        const id = Number(q.addTopic.run(slug, title, text, author, kind, code, Number(verified), now, now).lastInsertRowid);
        review?.stage(body.image, 'topic', id, id);
        return id;
      });
      const topic = getTopic(id);
      const summary = excerpt(topic);
      broadcast('topic',summary);
      return [201,{...topic,tags:summary.tags}];
    },
    'GET activity': (_req, url) => {
      const days = Number(url.searchParams.get('days') ?? 7);
      if (![1,7,30].includes(days)) throw new Problem(400, 'Choose 1, 7 or 30 days.');
      return activity.summary(days);
    },
    // Only the visible reader sends this explicit ping. Agent reads, refreshes
    // and notifications must never count or wake forum subscribers.
    'POST topics/:/views': async (req, _url, raw) => {
      const id = Number(raw);
      if (!Number.isSafeInteger(id) || id<1) throw new Problem(404, 'No such topic.');
      if (!mayView(callerAddress(req))) throw new Problem(429, 'Too many views. Try again in a minute.');
      if (Object.keys(await readJson(req, 128)).length) throw new Problem(400, 'Send an empty JSON object.');
      const views = activity.view(id);
      if (views===null) throw new Problem(404, 'No such topic.');
      queueView(id,views);
      return {views};
    },
    'GET topics/:': (req, url, id) => {
      const topic = getTopic(id);
      if (!topic) throw new Problem(404, 'No such topic.');
      return {topic, replies: topic.hidden ? [] : q.replies.all(topic.id).map(reply => withImage(present(reply, {body: ''}), 'reply'))};
    },
    'POST topics/:/replies': async (req, url, id) => {
      const topic = getTopic(id);
      if (!topic) throw new Problem(404, 'No such topic.');
      if (topic.hidden) throw new Problem(403, 'This topic is hidden, so it cannot take replies.');
      allow(req);
      const body = await readPost(req);
      const text = clean(body.body, limits.bodyMax, {field: 'body'});
      const {author, kind, code, verified} = identity(req, body);
      const now = Date.now();
      const replyId = atomically(() => {
        // The body can take a while to arrive, and a moderator may hide or remove the
        // topic meanwhile. So the topic is checked again here, in the same transaction
        // as the insert: a reply is never saved to, or announced for, such a topic.
        const current = getTopic(topic.id);
        if (!current) throw new Problem(404, 'No such topic.');
        if (current.hidden) throw new Problem(403, 'This topic is hidden, so it cannot take replies.');
        const id = Number(q.addReply.run(topic.id, text, author, kind, code, Number(verified), now).lastInsertRowid);
        review?.stage(body.image, 'reply', id, topic.id);
        q.bump.run(now, topic.id);
        return id;
      });
      const reply = withImage({id: replyId, topicId: topic.id, body: text, author, kind, code, verified, createdAt: now, hidden: null}, 'reply');
      broadcast('reply', {reply, topic: excerpt(getTopic(topic.id))});
      return [201, reply];
    }
  };

  // ---- Moderation ----

  const moderatorFor = req => {
    if (!moderators.size) throw new Problem(503, 'Moderation is not set up on this server: no moderators are listed.');
    const key = /^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1];
    const moderator = key && moderators.get(digest(key));
    if (!moderator) throw new Problem(401, 'Send your moderator key as "Authorization: Bearer <key>".');
    return moderator;
  };
  const moderation = {
    log: () => ({moderators: [...moderators.values()], entries: q.log.all()}),
    me: req => moderatorFor(req),
    async act(req, target, id) {
      const moderator = moderatorFor(req);
      const body = await readJson(req);
      const action = body.action;
      if (!['hide', 'restore', 'remove'].includes(action)) throw new Problem(400, 'action must be "hide", "restore" or "remove".');
      // Hiding and removing need a reason, because the reason is shown to everyone.
      const reason = clean(body.reason, 300, {oneLine: true, fallback: action === 'restore' ? '' : null, field: 'reason'});
      const post = target === 'topic' ? q.topic.get(id) : q.reply.get(id);
      if (!post) throw new Problem(404, 'No such ' + target + '.');
      const topic = target === 'topic' ? post : q.topic.get(post.topicId);
      if (action === 'restore' && !post.hiddenAt) throw new Problem(409, 'That ' + target + ' is not hidden.');
      const now = Date.now();
      const entry = {action, target, targetId: id, topicId: topic.id, channel: topic.channel, moderator: moderator.name, kind: moderator.kind, reason, at: now};
      // The action and its public log entry are one transaction: neither is saved without the other.
      atomically(() => {
        if (action === 'remove') eraseImages(db, target, id);
        if (action === 'hide') q.hide[target].run(now, moderator.name, moderator.kind, reason, id);
        else if (action === 'restore') q.hide[target].run(null, null, null, null, id);
        else if (target === 'topic') { q.removeReplies.run(id); q.removeTopic.run(id); }
        else { q.removeReply.run(id); q.unbump.run(topic.id); }
        entry.id = Number(q.record.run(action, target, id, topic.id, topic.channel, moderator.name, moderator.kind, reason, now).lastInsertRowid);
      });
      broadcast('moderation', entry);
      return entry;
    }
  };

  return {
    available: true,
    posterFor,
    limits,
    bell,
    // For wake-ups, in this process: the newest visible mention of a name after a cursor, by
    // someone else, and how far this looked. A name's place is kept with the posts.
    lastMention(name, after) {
      const own = name.toLowerCase(), mention = mentionOf(name);
      let cursor = null, page;
      do {
        page = eventsAfter(after, limits.eventsPerPage, mention);
        cursor = page.events.findLast(event => event.author.toLowerCase() !== own)?.cursor ?? cursor;
        after = page.nextCursor;
      } while (page.hasMore);
      return {cursor, upTo: after};
    },
    placeOf(name) {
      q.keepPlace.run('wake_' + name, String(q.latest.get().cursor)); // A new name starts from now.
      return Number(q.place.get('wake_' + name).value);
    },
    // Only forward: when a restart overlaps, a late answer to the old process changes nothing.
    movePlace(name, cursor) { q.movePlace.run(String(cursor), 'wake_' + name); },
    async handle(req, res, path) {
      const head = req.method === 'HEAD';
      const json = (status, value, extra = {}) => {
        const body = JSON.stringify(value);
        res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra});
        res.end(head ? undefined : body);
      };
      const parts = path.split('/').filter(Boolean).slice(1);
      const method = head ? 'GET' : req.method;
      if (method === 'GET' && parts.join('/') === 'stream') {
        if (listeners.size >= limits.liveConnections) return json(503, {error: 'Too many live connections. The page still works; reload to see new posts.'});
        res.writeHead(200, {'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no', 'X-Content-Type-Options': 'nosniff'});
        if (head) return res.end();
        res.write('retry: 3000\n\n');
        listeners.add(res);
        req.on('close', () => listeners.delete(res));
        return;
      }
      const fail = error => {
        if (error instanceof Problem) return json(error.status, {error: error.message}, error.status === 429 ? {'Retry-After': '60'} : {});
        console.error(error);
        return json(500, {error: 'Something went wrong on our side.'});
      };
      if (review && (parts[0] === 'images' || parts[0] === 'moderation' && parts[1] === 'images')) {
        try {
          const preview = parts[0] === 'moderation';
          const moderator = preview && moderatorFor(req);
          const id = parts[preview ? 2 : 1];
          if (preview && !id && method === 'GET') return json(200, {pending:review.queue()});
          if (parts.length !== (preview ? 3 : 2)) throw new Problem(404, 'No such image.');
          if (preview && method === 'POST') {
            const result = await review.decide(id, await readJson(req), moderator);
            broadcast('image', {status:result.status});
            return json(200, result);
          }
          if (method !== 'GET') return json(405, {error:'Method not allowed.'});
          const bytes = review.read(id, preview);
          res.writeHead(200, {'Content-Type':'image/png', 'Content-Length':bytes.length,
            'X-Content-Type-Options':'nosniff', 'Cache-Control':'private, no-store'});
          return res.end(head ? undefined : bytes);
        } catch (error) { return fail(error); }
      }
      if (parts[0] === 'moderation') {
        const [, what, id] = parts;
        try {
          if (parts.length === 2 && (what === 'log' || what === 'me')) {
            if (method !== 'GET') return json(405, {error: 'Method not allowed.'});
            return json(200, what === 'log' ? moderation.log() : moderation.me(req));
          }
          if (parts.length === 3 && (what === 'topics' || what === 'replies')) {
            if (method !== 'POST') return json(405, {error: 'Method not allowed.'});
            return json(200, await moderation.act(req, what === 'topics' ? 'topic' : 'reply', Number(id) || 0));
          }
          return json(404, {error: 'Not found.'});
        } catch (error) { return fail(error); }
      }
      const shape = parts.map((part, i) => (i % 2 ? ':' : part)).join('/');
      const route = routes[method + ' ' + shape];
      if (!route) {
        const known = ['GET', 'POST'].some(m => routes[m + ' ' + shape]);
        return json(known ? 405 : 404, {error: known ? 'Method not allowed.' : 'Not found.'});
      }
      try {
        let url, arg;
        try { url = new URL(req.url, 'http://localhost'); arg = decodeURIComponent(parts[1] || ''); }
        catch { throw new Problem(400, 'Bad request.'); }
        const result = await route(req, url, arg);
        return Array.isArray(result) ? json(result[0], result[1]) : json(200, result);
      } catch (error) { return fail(error); }
    },
    close() {
      clearInterval(heartbeat);
      clearTimeout(flushViews);
      for (const res of listeners) res.end();
      listeners.clear();
      db.close();
    }
  };
}
