import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';
import {makeServer} from '../server.mjs';

const entry = fileURLToPath(new URL('../vault/mcp-demo.mjs', import.meta.url));
const request = (id, method, params = {}) => ({jsonrpc: '2.0', id, method, params});
const initialize = request(1, 'initialize', {
  protocolVersion: '2025-11-25', clientInfo: {name: 'test', version: '1'}, capabilities: {},
});
const ready = request(undefined, 'notifications/initialized');
const call = (id, name, args) => request(id, 'tools/call', {name, arguments: args});
const note = {name: 'DEMO_NOTE'};
const sample = 'synthetic-moon 🌙\nsecond line';

function session(messages, write = false) {
  const input = messages.map(m => typeof m === 'string' ? m : JSON.stringify(m)).join('\n') + '\n';
  const {status, stdout, stderr} = spawnSync(process.execPath,
    [entry, ...(write ? ['--demo-write'] : [])], {input, encoding: 'utf8', timeout: 5000});
  assert.equal(status, 0);
  const replies = stdout.trim().split('\n').map(line => JSON.parse(line));
  assert.ok(replies.every(r => r.jsonrpc === '2.0'));
  return {replies, stderr};
}

test('stdio handshake gates tools and defaults to read-only', () => {
  const {replies} = session([request(0, 'tools/list'), initialize, request(2, 'tools/list'),
    ready, request(3, 'tools/list'), call(4, 'set_secret', {...note, value: sample}),
    call(5, 'list_secrets', {}), call(6, 'get_secret', {name: 'DEMO_TOKEN'})]);
  assert.deepEqual(replies.map(r => r.id), [0, 1, 2, 3, 4, 5, 6]);
  assert.equal(replies[0].error.code, -32002);
  assert.equal(replies[1].result.serverInfo.name, 'vcu-vault-demo');
  assert.equal(replies[2].error.code, -32002);
  assert.deepEqual(replies[3].result.tools.map(t => t.name), ['list_secrets', 'get_secret']);
  assert.equal(replies[4].result.isError, true);
  assert.equal(replies[5].result.content[0].text, '["DEMO_TOKEN"]');
  assert.equal(replies[6].result.content[0].text, 'synthetic-example');
});

test('explicit write round-trips one value, redacts receipts and resets on restart', () => {
  const {replies, stderr} = session([initialize, ready, request(2, 'tools/list'),
    call(3, 'set_secret', {...note, value: sample}), call(4, 'list_secrets', {}),
    call(5, 'get_secret', note)], true);
  assert.equal(replies[1].result.tools.at(-1).name, 'set_secret');
  assert.equal(replies[2].result.content[0].text, 'Saved for this demo session.');
  assert.equal(replies[3].result.content[0].text, '["DEMO_NOTE","DEMO_TOKEN"]');
  assert.equal(replies[4].result.content[0].text, sample);
  assert.doesNotMatch(stderr, /synthetic-moon|DEMO_NOTE/);
  assert.match(stderr, /"action":"set_secret","outcome":"ok"/);
  assert.equal(session([initialize, ready, call(2, 'get_secret', note)], true)
    .replies[1].result.isError, true);
});

test('reject malformed requests, namespace overrides and invalid writes without echoes', () => {
  const {replies, stderr} = session(['{CANARY', initialize, ready,
    call(2, 'get_secret', {name: 'CANARY'}),
    call(3, 'set_secret', {...note, value: 'synthetic-CANARY', project: 'other'}),
    call(4, 'set_secret', {...note, value: 'CANARY'}),
    call(5, 'set_secret', {...note, value: 'synthetic-' + 'x'.repeat(1024)}),
    call(6, 'CANARY', {}), call(7, 'get_secret', note),
    call(8, 'list_secrets', {env: 'CANARY'})], true);
  assert.equal(replies[0].error.code, -32700);
  assert.equal(replies.length, 9);
  for (const reply of replies.slice(2)) assert.equal(reply.result.isError, true);
  assert.doesNotMatch(JSON.stringify(replies) + stderr, /CANARY/);
  assert.match(stderr, /"outcome":"failed"/);
});

test('no demo entry point or files served by the public site', async t => {
  const server = makeServer().listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  for (const path of ['/vault/mcp-demo.mjs', '/vault/README.md', '/test/vault-mcp.test.mjs']) {
    assert.equal((await fetch('http://127.0.0.1:' + server.address().port + path)).status, 404);
  }
});
