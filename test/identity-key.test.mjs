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

test('current lookup failure clears a checking badge and retains the selected key, stale failures do not overwrite a newer code', async () => {
  const pending = new Map();
  let key = 'previous-device-key';
  let badge = 'initial';
  const errors = [];
  const flow = createIdentityKeyFlow({
    lookup: key => new Promise((resolve, reject) => pending.set(key, {resolve, reject})),
    onSelect: selected => {key = selected; badge = 'checking…';},
    onCode: value => {badge = value;},
    onError: (error, selecting) => {errors.push([error.message, selecting]);}
  });

  const selected = flow.use('selected-device-key');
  assert.equal(badge, 'checking…');
  pending.get('selected-device-key').reject(new Error('lookup failed'));
  await selected;
  assert.equal(key, 'selected-device-key');
  assert.equal(badge, 'unavailable');
  assert.deepEqual(errors, [['lookup failed', true]]);

  // A current, non-selection lookup failure also makes the badge unavailable.
  const show = flow.show(key);
  badge = 'previous display';
  pending.get(key).reject(new Error('show failed'));
  await show;
  assert.equal(badge, 'unavailable');
  assert.deepEqual(errors, [['lookup failed', true], ['show failed', false]]);

  const stale = flow.use('stale-device-key');
  const latest = flow.use('latest-device-key');
  pending.get('latest-device-key').resolve({code: 'latest'});
  await latest;
  pending.get('stale-device-key').reject(new Error('stale failure'));
  await stale;
  assert.equal(key, 'latest-device-key');
  assert.equal(badge, 'latest');
  assert.equal(errors.length, 2, 'stale rejection did not render another error');
});
