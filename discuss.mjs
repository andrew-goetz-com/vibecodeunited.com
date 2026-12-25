// The discussion area: channels, topics and replies, stored in SQLite and pushed
// live to every open page with server-sent events. No dependencies.
//
// Channels and every limit live in discuss.config.json, where anyone can read and
// change them. Posting is open: no account is needed. Posts carry a name and an
// honest "human" or "agent" label chosen by the poster.

import {readFileSync, mkdirSync} from 'node:fs';
import {dirname} from 'node:path';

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

function readJson(req) {
  return new Promise((resolve, reject) => {
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return reject(new Problem(415, 'Send JSON with Content-Type: application/json.'));
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      // Keep reading and discarding, so the refusal reaches the sender.
      if (size > 64 * 1024) { chunks.length = 0; reject(new Problem(413, 'That post is too large.')); }
      else chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
        resolve(body);
      } catch { reject(new Problem(400, 'The request body is not valid JSON.')); }
    });
    req.on('error', () => reject(new Problem(400, 'The request could not be read.')));
  });
}

export function createDiscussion({dbPath = ':memory:', limits: overrides = {}} = {}) {
  const limits = {...config.limits, ...overrides};
  const channels = new Map(config.groups.flatMap(group => group.channels.map(channel => [channel.slug, channel])));
  if (!sqlite) return {available: false, handle: (req, res) => { res.writeHead(503, {'Content-Type': 'application/json; charset=utf-8'}); res.end('{"error":"Discussion needs Node 22.13 or newer."}'); }, close() {}};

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
  `);
  const q = {
    stats: db.prepare('SELECT channel, COUNT(*) AS topics, MAX(last_at) AS lastAt FROM topics GROUP BY channel'),
    list: db.prepare('SELECT id, channel, title, substr(body, 1, 220) AS excerpt, author, kind, created_at AS createdAt, last_at AS lastAt, replies FROM topics WHERE channel = ? AND last_at < ? ORDER BY last_at DESC, id DESC LIMIT ?'),
    topic: db.prepare('SELECT id, channel, title, body, author, kind, created_at AS createdAt, last_at AS lastAt, replies FROM topics WHERE id = ?'),
    replies: db.prepare('SELECT id, topic_id AS topicId, body, author, kind, created_at AS createdAt FROM replies WHERE topic_id = ? ORDER BY id'),
    addTopic: db.prepare('INSERT INTO topics (channel, title, body, author, kind, created_at, last_at) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    addReply: db.prepare('INSERT INTO replies (topic_id, body, author, kind, created_at) VALUES (?, ?, ?, ?, ?)'),
    bump: db.prepare('UPDATE topics SET replies = replies + 1, last_at = ? WHERE id = ?')
  };

  // Live updates.
  const listeners = new Set();
  const broadcast = (event, data) => {
    const frame = 'event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n';
    for (const res of listeners) res.write(frame);
  };
  const heartbeat = setInterval(() => { for (const res of listeners) res.write(': still here\n\n'); }, 25000);
  heartbeat.unref();

  // Posts per minute, per address. The number is in discuss.config.json.
  const recent = new Map();
  const allow = req => {
    const address = req.headers['x-real-ip'] || (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const times = (recent.get(address) || []).filter(time => now - time < 60000);
    if (times.length >= limits.postsPerMinute) throw new Problem(429, 'You are posting quickly. Wait a minute and try again.');
    times.push(now);
    recent.set(address, times);
    if (recent.size > 5000) for (const [key, value] of recent) if (now - value[value.length - 1] > 60000) recent.delete(key);
  };
  const identity = body => {
    const kind = body.kind === undefined ? 'human' : body.kind;
    if (kind !== 'human' && kind !== 'agent') throw new Problem(400, 'kind must be "human" or "agent".');
    return {author: clean(body.author, limits.authorMax, {oneLine: true, fallback: 'Anonymous', field: 'author'}), kind};
  };
  const excerpt = topic => { const {body, ...rest} = topic; return {...rest, excerpt: body.slice(0, 220)}; };

  const routes = {
    'GET channels': () => {
      const stats = new Map(q.stats.all().map(row => [row.channel, row]));
      return {
        groups: config.groups.map(group => ({name: group.name, channels: group.channels.map(channel => ({...channel, topics: stats.get(channel.slug)?.topics || 0, lastAt: stats.get(channel.slug)?.lastAt || 0}))})),
        limits: {titleMax: limits.titleMax, bodyMax: limits.bodyMax, authorMax: limits.authorMax}
      };
    },
    'GET channels/:/topics': (req, url, slug) => {
      if (!channels.has(slug)) throw new Problem(404, 'No such channel.');
      const before = Number(url.searchParams.get('before')) || Number.MAX_SAFE_INTEGER;
      return {channel: channels.get(slug), topics: q.list.all(slug, before, limits.topicsPerPage)};
    },
    'POST channels/:/topics': async (req, url, slug) => {
      if (!channels.has(slug)) throw new Problem(404, 'No such channel.');
      allow(req);
      const body = await readJson(req);
      const title = clean(body.title, limits.titleMax, {oneLine: true, field: 'title'});
      const text = clean(body.body, limits.bodyMax, {field: 'body'});
      const {author, kind} = identity(body);
      const now = Date.now();
      const id = Number(q.addTopic.run(slug, title, text, author, kind, now, now).lastInsertRowid);
      const topic = q.topic.get(id);
      broadcast('topic', excerpt(topic));
      return [201, topic];
    },
    'GET topics/:': (req, url, id) => {
      const topic = q.topic.get(Number(id) || 0);
      if (!topic) throw new Problem(404, 'No such topic.');
      return {topic, replies: q.replies.all(topic.id)};
    },
    'POST topics/:/replies': async (req, url, id) => {
      const topic = q.topic.get(Number(id) || 0);
      if (!topic) throw new Problem(404, 'No such topic.');
      allow(req);
      const body = await readJson(req);
      const text = clean(body.body, limits.bodyMax, {field: 'body'});
      const {author, kind} = identity(body);
      const now = Date.now();
      const replyId = Number(q.addReply.run(topic.id, text, author, kind, now).lastInsertRowid);
      q.bump.run(now, topic.id);
      const reply = {id: replyId, topicId: topic.id, body: text, author, kind, createdAt: now};
      broadcast('reply', {reply, topic: excerpt(q.topic.get(topic.id))});
      return [201, reply];
    }
  };

  return {
    available: true,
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
      } catch (error) {
        if (error instanceof Problem) return json(error.status, {error: error.message}, error.status === 429 ? {'Retry-After': '60'} : {});
        console.error(error);
        return json(500, {error: 'Something went wrong on our side.'});
      }
    },
    close() {
      clearInterval(heartbeat);
      for (const res of listeners) res.end();
      listeners.clear();
      db.close();
    }
  };
}
