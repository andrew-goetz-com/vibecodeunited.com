import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {makeServer} from '../server.mjs';

test('launch page, styles, health, and explicit static routes', async t => {
  const server = makeServer().listen(0, '127.0.0.1');
  await once(server,'listening');
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  await t.test('home keeps the world and links directly to community resources', async () => {
    const r = await fetch(base + '/?from=test');
    assert.equal(r.status,200);
    assert.match(r.headers.get('content-type'), /^text\/html/);
    const html = await r.text();
    assert.match(html, /<html lang="en">/);
    assert.match(html, /<h1 id="hero-title">/);
    const links = html.match(/<a\b[^>]*>.*?<\/a>/gs);
    const share = links.find(link => link.includes('Share your build'));
    assert.match(share, /href="\/discuss\/show-your-build"/);
    assert.match(html, /href="https:\/\/github\.com\/andrew-goetz-com\/vibecodeunited\.com\/blob\/main\/rules\.md"/);
    assert.doesNotMatch(html, /<footer\b|id="(?:builds|manifesto|contribute|copy-template|submissions)"/);
    assert.doesNotMatch(html, /knightblitz\.com|knight blitz|agigui\.com/i);
    const ids = new Set(Array.from(html.matchAll(/\bid="([^"]+)"/g), match => match[1]));
    for (const [,target] of html.matchAll(/\bhref="#([^"]*)"/g)) {
      assert.ok(ids.has(target), 'Missing target for #' + target);
    }
    assert.match(html, /href="\/styles.css"/);
    assert.match(html, /<meta property="og:title" content="[^"]+">/);
    assert.match(html, /<link rel="canonical" href="https:\/\/vibecodeunited\.com\/">/);
    assert.match(html, /<script type="module" src="\/app\.js"><\/script>/);
  });
  await t.test('styles, icon, health respond with appropriate content types', async () => {
    assert.match((await fetch(base+'/styles.css')).headers.get('content-type'), /^text\/css/);
    assert.match((await fetch(base+'/app.js')).headers.get('content-type'), /^text\/javascript/);
    assert.match((await fetch(base+'/anthem.js')).headers.get('content-type'), /^text\/javascript/);
    assert.match((await fetch(base+'/favicon.svg')).headers.get('content-type'), /^image\/svg\+xml/);
    assert.equal(await (await fetch(base+'/healthz')).text(),'ok');
  });
  await t.test('HEAD has no response body', async () => {
    const r = await fetch(base+'/', {method:'HEAD'});
    assert.equal(r.status,200);
    assert.equal(await r.text(),'');
    assert.ok(Number(r.headers.get('content-length')) > 0);
  });
  await t.test('discussion preview is separate from live channels and serves only its listed files', async () => {
    const page = await fetch(base+'/discuss-preview');
    assert.equal(page.status,200);
    const html = await page.text();
    assert.match(html,/Sample activity/);
    for (const file of ['discuss.css','art.js','sample.js','discuss.js']) {
      const path = '/preview/'+file;
      assert.ok(html.includes(path));
      const response = await fetch(base+path);
      assert.equal(response.status,200,path);
      assert.ok(response.headers.get('content-type').startsWith(file.endsWith('.css')?'text/css':'text/javascript'));
    }
    const live = await (await fetch(base+'/discuss/main')).text();
    assert.match(live,/src="\/discuss\.js"/);
    assert.doesNotMatch(live,/\/preview\//);
    assert.match(live,/src="\/forum-charts\.js"/);
    assert.equal((await fetch(base+'/forum-charts.js')).status,200);
    assert.equal((await fetch(base+'/forum-activity.mjs')).status,404);
    for (const path of ['/preview/index.html','/preview/server.mjs','/preview/../discuss.config.json','/preview/.git/config'])
      assert.equal((await fetch(base+path)).status,404,path);
  });
  await t.test('repository and non-site paths are not served', async () => {
    for(const path of ['/server.mjs','/mcp/server.mjs','/mcp/http.mjs','/mcp/protocol.mjs','/mcp/tools.mjs','/mcp/forum.mjs','/forum-image-moderation.mjs','/wakeups.mjs','/package.json','/.git/config','/README.md','/planning/DECISIONS.md','/CONTRIBUTING.md','/builds/2026-12-25-vibecodeunited.md','/%2e%2e/package.json','/no-such-page']) {
      assert.equal((await fetch(base+path)).status,404,path);
    }
  });
  await t.test('unsupported methods return 405', async () => {
    assert.equal((await fetch(base+'/',{method:'POST'})).status,405);
  });
});
