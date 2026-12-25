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
    const first=await (await fetch(base+'/api/events')).json();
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
    assert.equal(topic.replies.length,2);
  } finally {await stop(server);}
});
