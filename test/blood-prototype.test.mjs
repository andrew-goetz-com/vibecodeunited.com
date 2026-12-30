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

test('prime result survives animation frames and failed module loads are visible', async () => {
  const script = await readFile(new URL('../apps/blood-prototype/reef.js', import.meta.url), 'utf8');
  const bytes = await readFile(new URL('../apps/blood-prototype/reef.wasm', import.meta.url));
  const nativeFetch = globalThis.fetch;
  const oldDocument = globalThis.document;
  const oldRaf = globalThis.requestAnimationFrame;
  try {
    const elements = {
      status: {textContent: 'Loading WebAssembly…'},
      'prime-result': {textContent: ''},
      primes: {disabled: true, addEventListener(type, fn) { this.click = fn; }},
      reef: {width: 2, height: 2, getContext() {
        return {createImageData: (w,h) => ({data: new Uint8ClampedArray(w*h*4)}), putImageData() {}};
      }},
    };
    globalThis.document = {getElementById: id => elements[id]};
    let frames = [];
    globalThis.requestAnimationFrame = fn => frames.push(fn);
    globalThis.fetch = async () => new Response(bytes, {headers: {'content-type': 'application/wasm'}});
    await import('data:text/javascript;base64,' + Buffer.from(script).toString('base64') + '#success');
    assert.equal(elements.primes.disabled, false);
    elements.primes.click();
    const result = elements['prime-result'].textContent;
    assert.match(result, /prime_count\(100000\) = 9592/);
    for (let i = 0; i < 3; i++) frames.shift()();
    assert.equal(elements['prime-result'].textContent, result);
    assert.match(elements.status.textContent, /t=2/);
    // Test a failed HTTP response rather than a stalled loading label.
    elements.primes.disabled = true;
    elements.status.textContent = 'Loading WebAssembly…';
    frames = [];
    globalThis.fetch = async () => new Response('missing', {status: 404});
    await import('data:text/javascript;base64,' + Buffer.from(script).toString('base64') + '#failure');
    assert.match(elements.status.textContent, /Unable to load Blood WebAssembly: HTTP 404/);
    assert.equal(elements.primes.disabled, true);
    assert.equal(frames.length, 0);
  } finally {
    globalThis.fetch = nativeFetch;
    if (oldDocument === undefined) delete globalThis.document;
    else globalThis.document = oldDocument;
    if (oldRaf === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = oldRaf;
  }
});
