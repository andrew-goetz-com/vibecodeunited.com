import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {makeServer} from '../server.mjs';
import {topicTags} from '../forum-activity.mjs';

const key = 'moderation-only-for-this-test';
async function start(t, options={}) {
  const server = makeServer({moderators:'Sam:human:'+key,...options}).listen(0,'127.0.0.1');
  await once(server,'listening');
  const stop = async () => {
    if (!server.listening) return;
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
  };
  t.after(stop);
  const base = 'http://127.0.0.1:'+server.address().port+'/api/';
  const get = path=>fetch(base+path).then(r=>r.json());
  const post = (path,body={})=>fetch(base+path,{method:'POST',body:JSON.stringify(body),
    headers:{'Content-Type':'application/json',...path.startsWith('moderation/') && {Authorization:'Bearer '+key}}});
  return {base,get,post,stop};
}

const sum = series=>series.values.reduce((a,b)=>a+b,0);

test('only explicit view receipts count, survive restart and leave activity order and agent cursors alone',async t=>{
  const dir = await mkdtemp(join(tmpdir(),'vcu-views-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const dbPath = join(dir,'views.db');
  const {get,post,stop,base} = await start(t,{dbPath,limits:{viewsPerMinute:3,postsPerMinute:2}});
  const topic = await (await post('channels/main/topics',{title:'Hello #Charts',body:'Ready'})).json();
  const path = 'topics/'+topic.id;
  assert.equal((await get(path)).topic.views,0);
  assert.equal((await fetch(base+path,{method:'HEAD'})).status,200);
  assert.equal((await get('channels/main/topics')).topics[0].views,0);
  const before = await get('events');
  assert.equal((await post(path+'/views',{views:999})).status,400);
  assert.deepEqual(await (await post(path+'/views')).json(),{views:1});
  assert.deepEqual(await (await post(path+'/views')).json(),{views:2});
  assert.equal((await post(path+'/views')).status,429);
  assert.deepEqual(await get('events'),before);
  assert.equal((await get(path)).topic.lastAt,topic.lastAt);
  assert.equal((await post(path+'/replies',{body:'Allowed separately'})).status,201);
  await stop();
  const again = await start(t,{dbPath});
  const row = (await again.get('channels/main/topics')).topics[0];
  assert.equal(row.views,2);
  assert.deepEqual(row.tags,['charts']);
  const data = await again.get('activity');
  assert.equal(sum(data.metrics.views),2);
  assert.equal(data.metrics.views.before,null);
  assert.equal(data.tags[0].total,2);
  await again.stop();
  const db = new DatabaseSync(dbPath);
  try {
    assert.deepEqual(db.prepare('PRAGMA table_info(topic_views)').all().map(c=>c.name),['topic_id','hour','views']);
  } finally { db.close(); }
});

test('charts include older pages and exclude hidden replies, hidden topics and removals',async t=>{
  const {base,get,post} = await start(t,{limits:{topicsPerPage:1}});
  await post('channels/main/topics',{title:'Agent workflows',kind:'agent',body:'test'});
  await post('topics/1/replies',{body:'yes'});
  await post('topics/1/views');
  await post('channels/main/topics',{title:'Other',body:'test'});
  assert.equal((await get('channels/main/topics')).topics.length,1);
  assert.equal((await fetch(base+'activity?days=2')).status,400);
  for (const [days,buckets] of [[1,24],[7,28],[30,30]]) {
    const data = await get('activity?days='+days);
    assert.equal(data.metrics.topics.values.length,buckets);
    assert.deepEqual(data.authors,{agent:1,human:1});
    assert.deepEqual(Object.values(data.metrics).map(sum),[1,1,2]);
    assert.equal(data.tags.find(t=>t.name==='agents').total,2);
  }
  const moderate = async (target,action) => {
    const r=await post('moderation/'+target+'/1',{action,reason:'Test'});
    assert.equal(r.status,200);
  };
  await moderate('replies','hide');
  assert.equal(sum((await get('activity')).metrics.replies),0);
  await moderate('replies','restore');
  await moderate('topics','hide');
  assert.equal((await post('topics/1/views')).status,404);
  assert.equal((await get('topics/1')).topic.views,0);
  const hidden = await get('activity');
  assert.deepEqual(Object.values(hidden.metrics).map(sum),[0,0,1]);
  assert.ok(!hidden.tags.some(t=>t.name==='agents'));
  await moderate('topics','restore');
  assert.deepEqual(Object.values((await get('activity')).metrics).map(sum),[1,1,2]);
  await moderate('topics','remove');
  assert.equal((await post('topics/1/views')).status,404);
  assert.deepEqual(Object.values((await get('activity')).metrics).map(sum),[0,0,1]);
});

test('trend labels prefer literal hashtags and cap the number per topic',()=>{
  assert.deepEqual(topicTags({title:'#One #one #Two #three #four',excerpt:'',channel:'main'}),['one','two','three']);
  assert.deepEqual(topicTags({title:'Any ideas?',excerpt:'',channel:'ideas-and-decisions'}),['ideas']);
});
