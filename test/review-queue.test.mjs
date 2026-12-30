import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assess, protection, order, report} from '../review-queue.mjs';

const pull = {number:1,head:{sha:'abc'}};
const testRun = {name:'test',id:1,head_sha:'abc',app:{slug:'github-actions'},conclusion:'success'};
const rights = {...testRun,name:'Rule 4 copyright and terms'};
test('a PR requirement alone does not imply that rights review is required', () => {
  const result = protection([{type:'pull_request'},{type:'required_status_checks',
    parameters:{required_status_checks:[{context:'test',integration_id:15368},{context:rights.name,integration_id:9}]}}]);
  assert.deepEqual(result,{pullRequest:true,noDeletion:false,noForcePush:false,missing:[rights.name]});
});
test('a sweep surfaces failed, missing, stale and superseded checks and blocking reviews', () => {
  assert.deepEqual(assess(pull,[testRun,rights],[]).holds,[]);
  for (const patch of [{head_sha:'older'}, {app:{slug:'another'}}, {conclusion:'failure'},
    {conclusion:null,status:'queued'}]) {
    assert.equal(assess(pull,[testRun,{...rights,...patch}],[]).holds.length,1);
  }
  const failure = {...rights,id:2,conclusion:'failure'};
  assert.equal(assess(pull,[failure,testRun,rights],[]).holds.length,1);
  assert.deepEqual(assess(pull,[failure,testRun,{...rights,id:3}],[]).holds,[]);
  assert.equal(assess({...pull,draft:true},[testRun,rights],[{state:'CHANGES_REQUESTED',id:5}]).holds.length,2);
});
test('advisory votes cannot change oldest-first review order', () => {
  const list = [{created_at:'2026-12-02',number:2,reactions:{'+1':99}},{created_at:'2026-12-01',number:1}];
  assert.deepEqual(order(list).map(i => i.number),[1,2]);
});

test('report paginates, holds a changed revision and fails on incomplete reads',async t => {
  const lines = [];
  t.mock.method(console,'log',(...fields) => lines.push(fields.join(' ')));
  let response;
  const mock = t.mock.method(globalThis,'fetch',async url => {
    const {pathname,searchParams} = new URL(url);
    if (pathname.endsWith('/rules/branches/main')) return Response.json([]);
    if (pathname.endsWith('/pulls')) return Response.json([{...pull,base:{sha:'base'}}]);
    if (pathname.endsWith('/issues')) {
      if (response) return response;
      const page = searchParams.get('page');
      return Response.json(page === '1' ? Array.from({length:100},(_,i)=>({number:i+1})) : [{number:101}]);
    }
    if (pathname.endsWith('/check-runs')) return Response.json({check_runs:[testRun,rights]});
    if (pathname.endsWith('/reviews')) return Response.json([]);
    if (pathname.endsWith('/pulls/1')) return Response.json({state:'open',head:{sha:'changed'},base:{sha:'base'},mergeable:true});
    throw new Error('Unexpected path');
  });
  await report();
  assert.ok(lines.some(line => line.includes('Issue #101')));
  assert.ok(lines.some(line => line.includes('HOLD · changed during inspection')));
  assert.ok(mock.mock.calls.every(call => call.arguments[1].redirect === 'error'));
  response = Response.json({});
  await assert.rejects(report(),/Incomplete response/);
  response = new Response('',{status:429});
  await assert.rejects(report(),/HTTP 429/);
});
