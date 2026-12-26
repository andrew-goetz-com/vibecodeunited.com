import test from 'node:test';
import assert from 'node:assert/strict';
import {createIdentityKeyFlow} from '../identity-key.mjs';

test('newer device-key choices win out-of-order lookups and apply before posting', async () => {
  const pending = new Map();
  const identity = {key: 'previous-device-key'};
  const postedKeys = [];
  let code = '';
  const flow = createIdentityKeyFlow({
    lookup: key => new Promise((resolve, reject) => pending.set(key, {resolve, reject})),
    onSelect: key => { identity.key = key; },
    onCode: value => { code = value; },
    onError: error => { throw error; }
  });

  const first = flow.use('first-imported-device-key');
  const second = flow.use('second-imported-device-key');
  assert.equal(identity.key, 'second-imported-device-key');
  postedKeys.push(identity.key);
  assert.deepEqual(postedKeys, ['second-imported-device-key'], 'a post submitted during lookup uses the selected key');

  pending.get('second-imported-device-key').resolve({code: 'second'});
  await second;
  pending.get('first-imported-device-key').resolve({code: 'first'});
  await first;
  assert.equal(code, 'second');
});
