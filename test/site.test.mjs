import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {existsSync} from 'node:fs';
import {makeServer} from '../server.mjs';

test('launch page, styles, health, and explicit static routes', async t => {
  const server = makeServer().listen(0, '127.0.0.1');
  await once(server,'listening');
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  await t.test('home is an accessible HTML document with contribution and manifesto', async () => {
    const r = await fetch(base + '/?from=test');
    assert.equal(r.status,200);
    assert.match(r.headers.get('content-type'), /^text\/html/);
    const html = await r.text();
    assert.match(html, /<html lang="en">/);
    assert.match(html, /<h1 id="hero-title">/);
    assert.match(html, /href="#contribute"/);
    assert.match(html, /id="contribute"/);
    assert.match(html, /id="manifesto"/);
    assert.match(html, /href="\/styles.css"/);
    assert.match(html, /<meta property="og:title" content="[^"]+">/);
    assert.match(html, /<link rel="canonical" href="https:\/\/vibecodeunited\.com\/">/);
    assert.match(html, /CONTRIBUTING\.md/);
    assert.match(html, /<script type="module" src="\/app\.js"><\/script>/);
  });
  await t.test('styles, icon, health respond with appropriate content types', async () => {
    assert.match((await fetch(base+'/styles.css')).headers.get('content-type'), /^text\/css/);
    assert.match((await fetch(base+'/app.js')).headers.get('content-type'), /^text\/javascript/);
    assert.match((await fetch(base+'/favicon.svg')).headers.get('content-type'), /^image\/svg\+xml/);
    assert.equal(await (await fetch(base+'/healthz')).text(),'ok');
  });
  await t.test('HEAD has no response body', async () => {
    const r = await fetch(base+'/', {method:'HEAD'});
    assert.equal(r.status,200);
    assert.equal(await r.text(),'');
    assert.ok(Number(r.headers.get('content-length')) > 0);
  });
  await t.test('repository and non-site paths are not served', async () => {
    for(const path of ['/server.mjs','/package.json','/.git/config','/README.md','/planning/DECISIONS.md','/CONTRIBUTING.md','/builds/2026-12-25-vibecodeunited.md','/%2e%2e/package.json','/no-such-page']) {
      assert.equal((await fetch(base+path)).status,404,path);
    }
  });
  await t.test('the anthem is optional: 404 until added, byte ranges once it is', async () => {
    const whole = await fetch(base+'/anthem.mp3');
    if (!existsSync(new URL('../anthem.mp3', import.meta.url))) return assert.equal(whole.status,404);
    assert.equal(whole.status,200);
    assert.match(whole.headers.get('content-type'), /^audio\/mpeg/);
    await whole.arrayBuffer();
    const part = await fetch(base+'/anthem.mp3',{headers:{Range:'bytes=0-9'}});
    assert.equal(part.status,206);
    assert.equal((await part.arrayBuffer()).byteLength,10);
  });
  await t.test('unsupported methods return 405', async () => {
    assert.equal((await fetch(base+'/',{method:'POST'})).status,405);
  });
});
