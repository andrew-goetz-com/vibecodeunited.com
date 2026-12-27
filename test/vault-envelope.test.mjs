import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {makeServer} from '../server.mjs';
import {createEnvelopeCodec} from '../vault/envelope.mjs';

const location = {project: 'sample', env: 'dev', name: 'TOKEN'};
const key = randomBytes(32);
const codec = createEnvelopeCodec(new Map([[1, key]]), 1);
const value = 'synthetic 🌙\nsecond line';

test('JSON records round-trip and repeated writes use fresh nonces', () => {
  const first = codec.seal(location, value);
  const json = JSON.stringify(first);
  assert.deepEqual(Object.keys(first).sort(), ['ciphertext', 'keyVersion', 'nonce', 'tag']);
  assert.ok(!json.includes('synthetic'));
  assert.equal(codec.open(location, JSON.parse(json)), value);
  assert.notEqual(codec.seal(location, value).nonce, first.nonce);
});

test('a record is bound to its project, environment, name and key version', () => {
  const record = codec.seal(location, value);
  for (const field of Object.keys(location)) {
    assert.throws(() => codec.open({...location, [field]: 'other'}, record), /Cannot open vault record/);
  }
  const alias = createEnvelopeCodec(new Map([[2, key]]), 2);
  assert.throws(() => alias.open(location, {...record, keyVersion: 2}), /Cannot open vault record/);
});

test('rotation reads older records only while their keys are available', () => {
  const keys = new Map([[1, key], [2, randomBytes(32)]]);
  const next = createEnvelopeCodec(keys, 2);
  const old = codec.seal(location, value);
  const current = next.seal(location, next.open(location, old));
  assert.equal(current.keyVersion, 2);
  keys.delete(1);
  assert.throws(() => next.open(location, old), /Cannot open vault record/);
  assert.equal(next.open(location, current), value);
});

test('reject invalid inputs and return one redacted read error', () => {
  assert.throws(() => createEnvelopeCodec(new Map([[1, randomBytes(16)]]), 1), /Invalid vault key/);
  assert.throws(() => codec.seal({...location, env: ''}, value), /Invalid vault context/);
  const record = codec.seal(location, value);
  for (const patch of [{tag: record.tag.slice(0, 16)}, {nonce: ''}, {ciphertext: 'AQ'},
    {tag: record.tag + '='}, {keyVersion: 99}, {ciphertext: value}]) {
    assert.throws(() => codec.open(location, {...record, ...patch}), {message: 'Cannot open vault record'});
  }
});

test('the site does not serve vault code or its tests', async t => {
  const server = makeServer().listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  for (const path of ['/vault/envelope.mjs', '/test/vault-envelope.test.mjs']) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + path);
    assert.equal(response.status, 404);
  }
});
