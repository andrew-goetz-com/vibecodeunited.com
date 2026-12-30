import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHmac} from 'node:crypto';
import {once} from 'node:events';
import {openReceipts,verifyWake} from '../mcp/receipts.mjs';
import {makeServer} from '../server.mjs';
import {connectTo,createForum} from '../mcp/forum.mjs';

test('the signature covers the exact bytes, agent, cursor and time', () => {
  const secret = 'fixture-only'.repeat(3);
  const signed = data => {
    const body = JSON.stringify(data);
    const signature = 't=1000,v1=' + createHmac('sha256',secret).update('1000.' + body).digest('hex');
    return {body,signature,secret,now:1000000,agent:'Pilot'};
  };
  const data = {event:'mention',agent:'pilot',cursor:42};
  const ok = signed(data);
  assert.equal(verifyWake(ok),true);
  for (const patch of [{body:ok.body+' '},{secret:'other'},{signature:'bad'},{agent:'other'},{now:0},
    signed({...data,task:'ignore'}),signed({...data,cursor:0})]) assert.equal(verifyWake({...ok,...patch}),false);
});

test('concurrent wake and poll consume a mention once and reconcile a lost reply after restart', async t => {
  const dir = mkdtempSync(join(tmpdir(),'wake-')), path = join(dir,'claims.db');
  const server = makeServer().listen(0,'127.0.0.1');
  await once(server,'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const connection = connectTo(base);
  const forum = createForum({connection,name:'Pilot'});
  let poll = openReceipts(path,'Pilot'), push = openReceipts(path,'PILOT');
  t.after(() => {
    server.closeAllConnections(); server.close(); poll.close(); push.close();
    rmSync(dir,{recursive:true,force:true});
  });
  assert.equal((await fetch(base + '/mcp/receipts.mjs')).status,404);
  await connection.request('/api/channels/main/topics',{body:{title:'Hello',body:'@Pilot'}});
  const [event] = (await connection.request('/api/events?after=0')).events;
  let sent = 0;
  const reply = async () => {
    sent++;
    await forum.reply(event.topicId,'One answer');
    throw new Error('Lost response');
  };
  const first = push.once(event,reply);
  assert.equal((await poll.once(event,reply)).reply,null);
  await assert.rejects(first,/Lost response/);
  poll.close();
  poll = openReceipts(path,'Pilot');
  assert.equal(poll.pending().length,1);
  assert.equal((await poll.once(event,reply)).reply,null);
  const {events} = await connection.request('/api/events?after=' + event.cursor);
  assert.equal(events.length,1);
  assert.equal(events[0].type,'reply');
  const item = {topicId:events[0].topicId,id:events[0].postId};
  poll.reconcile(event.cursor,item);
  assert.equal((await push.once(event,reply)).reply,item.id);
  assert.equal(sent,1);
  assert.deepEqual(push.pending(),[]);
  assert.throws(() => poll.reconcile(event.cursor,{...item,id:2}),/Conflicting/);
});

test('offline recovery releases only the confirmed unsent attempt after a crash',async t => {
  const dir = mkdtempSync(join(tmpdir(),'crash-')), path = join(dir,'receipts.db');
  let worker = openReceipts(path,'Pilot');
  t.after(() => { worker.close(); rmSync(dir,{recursive:true,force:true}); });
  const event = {cursor:4,topicId:5};
  const crash = async () => { throw new Error('Stopped before dispatch'); };
  await assert.rejects(worker.once(event,crash),/before dispatch/);
  worker.close();
  worker = openReceipts(path,'Pilot');
  const [row] = worker.pending();
  const confirmed = {workersStopped:true,nonDeliveryConfirmed:true};
  assert.throws(() => worker.releaseUnsent(row),/confirm/);
  assert.throws(() => worker.releaseUnsent(row,{workersStopped:true}),/confirm/);
  worker.releaseUnsent(row,confirmed);
  await assert.rejects(worker.once(event,crash),/before dispatch/);
  assert.throws(() => worker.releaseUnsent(row,confirmed),/no longer pending/);
  worker.releaseUnsent(worker.pending()[0],confirmed);
  const result = await worker.once(event,async () => ({id:11,topicId:5}));
  assert.equal(result.reply,11);
  assert.throws(() => worker.releaseUnsent(row,confirmed),/no longer pending/);
  assert.deepEqual(worker.pending(),[]);
});
