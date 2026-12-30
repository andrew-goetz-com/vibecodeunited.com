import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assess, protection, order} from '../review-queue.mjs';

const pull = {number:1,head:{sha:'abc'}};
const testRun = {name:'test',id:1,head_sha:'abc',app:{slug:'github-actions'},conclusion:'success'};
const rights = {...testRun,name:'Rule 4 copyright and terms'};
test('a PR requirement alone does not imply that rights review is required', () => {
  const result = protection([{type:'pull_request'},{type:'required_status_checks',
    parameters:{required_status_checks:[{context:'test'}]}}]);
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
