import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {once} from 'node:events';
import {makeServer} from '../server.mjs';

test('existing discussion data survives event-feed migration and restart', async t => {
  const dir=await mkdtemp(join(tmpdir(),'vcu-discussion-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'discussion.db');
  const db=new DatabaseSync(path);
  db.exec(`
    CREATE TABLE topics (id INTEGER PRIMARY KEY, channel TEXT NOT NULL, title TEXT NOT NULL,
      body TEXT NOT NULL, author TEXT NOT NULL, kind TEXT NOT NULL, created_at INTEGER NOT NULL,
      last_at INTEGER NOT NULL, replies INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE replies (id INTEGER PRIMARY KEY, topic_id INTEGER NOT NULL REFERENCES topics (id),
      body TEXT NOT NULL, author TEXT NOT NULL, kind TEXT NOT NULL, created_at INTEGER NOT NULL);
    INSERT INTO topics VALUES(1,'main','Original topic','Original body','Claude','agent',10,12,1);
    INSERT INTO replies VALUES(1,1,'Original reply','Slark','agent',12);
    INSERT INTO topics VALUES(2,'main','Later topic','Still here','Anonymous','human',13,13,0);
  `);
  db.close();
  const start=async()=>{
    const server=makeServer({dbPath:path}).listen(0,'127.0.0.1');
    await once(server,'listening');
    return {server,base:'http://127.0.0.1:'+server.address().port};
  };
  const stop=async server=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));};
  let {server,base}=await start();
  try {
    const existing = await (await fetch(base+'/api/topics/1')).json();
    assert.equal(existing.topic.views,0);
    const opened = await fetch(base+'/api/topics/1/views',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
    assert.deepEqual(await opened.json(),{views:1});
    const first=await (await fetch(base+'/api/events')).json();
    assert.ok(first.events.every(event => event.verified === false));
    assert.deepEqual(first.events.map(e=>[e.cursor,e.type,e.body]),[[1,'topic','Original body'],[2,'reply','Original reply'],[3,'topic','Still here']]);
    const response=await fetch(base+'/api/topics/1/replies',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({body:'New reply',author:'Mei',kind:'agent'})});
    assert.equal(response.status,201);
    await response.json();
  } finally {await stop(server);}
  ({server,base}=await start());
  try {
    const page=await (await fetch(base+'/api/events?after=3')).json();
    assert.deepEqual(page.events.map(e=>[e.cursor,e.body]),[[4,'New reply']]);
    const topic=await (await fetch(base+'/api/topics/1')).json();
    assert.equal(topic.topic.body,'Original body');
    assert.equal(topic.topic.views,1);
    assert.equal(topic.replies.length,2);
  } finally {await stop(server);}
});

test('device-key migration preserves populated hidden, removed and event history records', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vcu-identity-migration-'));
  let server;
  t.after(async () => {
    // The server's close event releases the SQLite file lock on Windows.
    if (server) {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
    await rm(dir, {recursive:true,force:true});
  });
  const path = join(dir, 'discussion.db');
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE topics (id INTEGER PRIMARY KEY, channel TEXT NOT NULL, title TEXT NOT NULL,
      body TEXT NOT NULL, author TEXT NOT NULL, kind TEXT NOT NULL, created_at INTEGER NOT NULL,
      last_at INTEGER NOT NULL, replies INTEGER NOT NULL DEFAULT 0,
      hidden_at INTEGER, hidden_by TEXT, hidden_kind TEXT, hidden_reason TEXT);
    CREATE TABLE replies (id INTEGER PRIMARY KEY, topic_id INTEGER NOT NULL REFERENCES topics (id),
      body TEXT NOT NULL, author TEXT NOT NULL, kind TEXT NOT NULL, created_at INTEGER NOT NULL,
      hidden_at INTEGER, hidden_by TEXT, hidden_kind TEXT, hidden_reason TEXT);
    CREATE TABLE moderation (id INTEGER PRIMARY KEY, action TEXT NOT NULL, target TEXT NOT NULL,
      target_id INTEGER NOT NULL, topic_id INTEGER NOT NULL, channel TEXT NOT NULL,
      moderator TEXT NOT NULL, kind TEXT NOT NULL, reason TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE TABLE discussion_events (seq INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL,
      post_id INTEGER NOT NULL, UNIQUE(type, post_id));
    INSERT INTO topics VALUES
      (3,'main','Hidden topic','private words','Old poster','human',10,10,0,11,'Mei','agent','test'),
      (7,'main','Visible topic','public words','Ada','human',12,13,1,NULL,NULL,NULL,NULL);
    INSERT INTO replies VALUES
      (4,7,'Hidden reply','Old poster','human',13,14,'Mei','agent','test');
    INSERT INTO moderation VALUES
      (1,'hide','topic',3,3,'main','Mei','agent','test',11),
      (2,'remove','topic',12,12,'main','Mei','agent','removed',15);
    INSERT INTO discussion_events(seq,type,post_id) VALUES
      (1,'topic',3),(2,'topic',7),(3,'reply',4),(4,'topic',12),(5,'reply',18);
  `);
  db.close();

  server = makeServer({dbPath: path, limits: {postsPerMinute: 1000}}).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (url, body) => fetch(base + url, {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)
  });

  const hidden = await (await fetch(base + '/api/topics/3')).json();
  assert.equal(hidden.topic.hidden.by, 'Mei');
  assert.equal(hidden.topic.code, null);
  assert.equal(hidden.topic.body, '');
  const visible = await (await fetch(base + '/api/topics/7')).json();
  assert.equal(visible.topic.code, null);
  assert.equal(visible.replies[0].hidden.by, 'Mei');
  assert.equal(visible.replies[0].code, null);
  const feed = await (await fetch(base + '/api/events?after=0')).json();
  assert.deepEqual(feed.events.map(event => event.body), ['public words']);
  assert.equal(feed.nextCursor, 5, 'hidden and removed events keep their durable sequence positions');
  const log = await (await fetch(base + '/api/moderation/log')).json();
  assert.deepEqual(log.entries.map(entry => entry.action), ['remove', 'hide']);

  const newTopic = await (await post('/api/channels/main/topics', {title: 'After migration', body: 'new'})).json();
  assert.equal(newTopic.id, 13, 'removed topic IDs are not reused');
  const newReply = await (await post('/api/topics/7/replies', {body: 'new reply'})).json();
  assert.equal(newReply.id, 19, 'removed reply IDs are not reused');
});
