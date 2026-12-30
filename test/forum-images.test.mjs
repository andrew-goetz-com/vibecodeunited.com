import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {makeServer} from '../server.mjs';
import {checkReceipt} from '../forum-images.mjs';

const a = 'a'.repeat(32), b = 'b'.repeat(32), c = 'c'.repeat(32);
const images = {enabled:true,maxSide:4,maxPending:2,requiredApprovals:2,requiredRejections:1};
const moderators = 'A:agent:' + a + ',B:human:' + b + ',Ａ:agent:' + c;
const topic = '/api/channels/main/topics', reply = '/api/topics/1/replies', queue = '/api/moderation/images';
const message = {title:'Synthetic',body:'Test',image:{width:1,height:1,rgb:'AAEC'}};
const checkImageReceipt = async (issue,marker) => issue === 27 && marker.startsWith('VCU image ');

async function start(t, options = {}) {
  const server = makeServer({images,moderators,checkImageReceipt, limits:{postsPerMinute:100}, ...options}).listen(0,'127.0.0.1');
  await once(server,'listening');
  const close = () => new Promise(resolve => {server.close(resolve); server.closeAllConnections();});
  t.after(() => server.listening && close());
  const base = 'http://127.0.0.1:' + server.address().port;
  const request = (path,key,body) => fetch(base + path,{method:body?'POST':'GET',
    headers:{'Content-Type':'application/json', ...(key && {Authorization:'Bearer ' + key})},body:JSON.stringify(body)});
  const send = async (...args) => (await request(...args)).json();
  const first = async () => (await send(queue,a)).pending[0];
  return {close,request,send,first};
}

function file(t) {
  const dir = mkdtempSync(join(tmpdir(),'vcu-images-'));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  return join(dir,'discussion.db');
}

test('staging is private, survives restart and releases only after distinct authenticated votes', async t => {
  const dbPath = file(t);
  const initial = await start(t,{dbPath});
  const post = await initial.send(topic,null,message);
  assert.deepEqual(post.image,{status:'pending'});
  const {id,sha,marker} = await initial.first();
  assert.ok(!marker.includes('AAEC'));
  const path = queue + '/' + id, url = '/api/images/' + id;
  for (const route of [url,'/forum-images.mjs','/data/discussion.db']) assert.equal((await initial.request(route)).status,404);
  for (const route of [queue,path]) assert.equal((await initial.request(route)).status,401);
  const preview = await initial.request(path,a);
  assert.equal(preview.headers.get('cache-control'),'private, no-store');
  const bytes = Buffer.from(await preview.arrayBuffer());
  assert.equal(bytes.subarray(1,4).toString(),'PNG');
  assert.equal(createHash('sha256').update(bytes).digest('hex'),sha);
  const vote = {event:'one',sha,issue:27,action:'approve'};
  for (const patch of [{issue:28},{sha:'wrong'}]) assert.equal((await initial.request(path,a,{...vote,...patch})).status,409);
  assert.equal((await initial.send(path,a,vote)).status,'pending');
  await initial.close();
  const changed = await start(t,{dbPath,images:{...images,requiredApprovals:1}});
  const last = {...vote,event:'two'};
  assert.equal((await changed.request(path,b,last)).status,409);
  await changed.close();
  const {request,send,close} = await start(t,{dbPath});
  assert.equal((await send(path,a,vote)).status,'pending');
  assert.equal((await request(path,c,last)).status,409);
  assert.equal((await request(path,b,vote)).status,409);
  assert.equal((await request(url)).status,404);
  assert.equal((await send(path,b,last)).status,'approved');
  assert.equal((await send(path,b,last)).status,'approved');
  assert.equal((await send('/api/topics/1')).topic.image.url,url);
  assert.deepEqual(Buffer.from(await (await request(url)).arrayBuffer()),bytes);
  await send('/api/moderation/topics/1',a,{action:'hide',reason:'Test'});
  assert.equal((await request(url)).status,404);
  assert.equal((await send('/api/topics/1')).topic.image,undefined);
  await send('/api/moderation/topics/1',a,{action:'remove',reason:'Test'});
  assert.equal((await request(url)).status,404);
  await close();
  const db = new DatabaseSync(dbPath);
  assert.equal(db.prepare('SELECT bytes FROM forum_images').get().bytes,null);
  db.close();
});

test('rejecting a reply erases staged bytes and refuses copies atomically',async t => {
  const {send,request,first} = await start(t);
  await send(topic,null,{title:'Hello',body:'Text'});
  await send(reply,null,message);
  const {id,sha} = await first();
  const decision = {action:'reject',sha,issue:27,event:'stop'};
  assert.equal((await send(queue+'/'+id,b,decision)).status,'rejected');
  assert.equal((await request(queue+'/'+id,a)).status,404);
  assert.equal((await request(reply,null,message)).status,403);
  const thread = await send('/api/topics/1');
  assert.deepEqual(thread.replies.map(r=>r.image.status),['rejected']);
  assert.equal((await send('/api/events')).events.length,2);
});

test('malformed uploads, queue exhaustion and disabled staging never create orphan posts',async t => {
  const off = await start(t,{images:{enabled:false}});
  assert.equal((await off.request(topic,null,message)).status,403);
  assert.equal((await off.request(queue,a)).status,404);
  const {request,send} = await start(t);
  for (const image of [null,{}, {width:5,height:1,rgb:'AAEC'}, {width:1,height:1,rgb:'evil!!'}])
    assert.equal((await request(topic,null,{...message,image})).status,400);
  for (const status of [201,201,429]) assert.equal((await request(topic,null,message)).status,status);
  assert.equal((await send('/api/events')).events.length,2);
});

test('a moderation change during receipt lookup blocks publication', async t => {
  let hide;
  const {send,request,first} = await start(t,{checkImageReceipt:async () => {await hide(); return true;}});
  hide = () => send('/api/moderation/topics/1',a,{action:'hide',reason:'Test'});
  await send(topic,null,message);
  const {id,sha} = await first();
  assert.equal((await request(queue+'/'+id,b,{action:'approve',sha,issue:27,event:'race'})).status,404);
  assert.equal(await first(),undefined);
});

test('only the exact metadata on an open project issue passes the receipt check', async t => {
  let issue = {number:27,body:'marker',state:'open'};
  t.mock.method(globalThis,'fetch',async (url,options) => {
    assert.equal(url,'https://api.github.com/repos/andrew-goetz-com/vibecodeunited.com/issues/27');
    assert.equal(options.redirect,'error');
    return Response.json(issue);
  });
  assert.ok(await checkReceipt(27,'marker'));
  assert.equal(await checkReceipt(27,'wrong'),false);
  issue.pull_request = {};
  assert.equal(await checkReceipt(27,'marker'),false);
});

for (const cause of ['hidden topic','hidden reply','policy change','reviewer removal']) {
  test('paused reviews release capacity after ' + cause, async t => {
    const dbPath = file(t);
    const options = {images:{...images,maxPending:1},dbPath};
    const first = await start(t,options);
    if (cause === 'hidden reply') await first.send(topic,null,{title:'Text',body:'Test'});
    await first.send(cause === 'hidden reply' ? reply : topic,null,message);
    assert.equal((await first.request(topic,null,message)).status,429);
    if (cause.startsWith('hidden')) {
      const kind = cause === 'hidden topic' ? 'topics' : 'replies';
      await first.send('/api/moderation/'+kind+'/1',a,{action:'hide',reason:'Test'});
    } else if (cause === 'policy change') {
      options.images.requiredApprovals = 1;
    } else {
      const {id,sha} = await first.first();
      await first.send(queue+'/'+id,a,{action:'approve',event:'first',sha,issue:27});
      options.moderators = 'B:human:' + b + ',C:agent:' + c;
    }
    await first.close();
    const next = await start(t,options);
    assert.deepEqual((await next.send(queue,b)).pending,[]);
    assert.equal((await next.request(topic,null,message)).status,201);
    await next.close();
  });
}

test('permanent moderation erases previously staged bytes while images are disabled', async t => {
  const dbPath = file(t);
  const first = await start(t,{dbPath});
  await first.send(topic,null,message);
  await first.send(reply,null,message);
  await first.close();
  const off = await start(t,{dbPath,images:{enabled:false}});
  assert.equal((await off.request(queue,a)).status,404);
  for (const target of ['replies','topics']) {
    assert.equal((await off.request('/api/moderation/'+target+'/1',a,{action:'remove',reason:'Test'})).status,200);
    const check = new DatabaseSync(dbPath);
    assert.equal(check.prepare('SELECT count(*) AS n FROM forum_images WHERE bytes IS NOT NULL').get().n,target === 'topics' ? 0 : 1);
    check.close();
  }
  await off.close();
  const restarted = await start(t,{dbPath});
  assert.equal(await restarted.first(),undefined);
  await restarted.close();
});
