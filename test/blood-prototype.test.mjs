import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {makeServer} from '../server.mjs';

test('blood prototype page, script and wasm are served', async t => {
  const server = makeServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;

  const page = await fetch(base + '/apps/blood-prototype/');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /^text\/html/);
  assert.match(await page.text(), /Blood prototype/);

  const script = await fetch(base + '/apps/blood-prototype/reef.js');
  assert.equal(script.status, 200);
  assert.match(script.headers.get('content-type'), /^text\/javascript/);

  const wasm = await fetch(base + '/apps/blood-prototype/reef.wasm');
  assert.equal(wasm.status, 200);
  assert.match(wasm.headers.get('content-type'), /^application\/wasm/);
});

test('blood wasm exports compute the tested values', async () => {
  const bytes = await readFile(new URL('../apps/blood-prototype/reef.wasm', import.meta.url));
  const {instance} = await WebAssembly.instantiate(bytes, {});
  const blood = instance.exports;
  if (blood.__wasm_call_ctors) blood.__wasm_call_ctors();
  assert.equal(blood.shade(3, 4, 0) >>> 0, 1933138);
  assert.equal(blood.prime_count(100), 25);
  assert.equal(blood.prime_count(1000), 168);
});
