import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {makeServer} from '../server.mjs';

test('continuous navigation pilot: shared assets and routes (Issue #35)', async t => {
  const server = makeServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;

  await t.test('home and discuss pages serve with correct content types', async () => {
    const home = await fetch(base + '/');
    assert.equal(home.status, 200);
    assert.match(home.headers.get('content-type'), /^text\/html/);

    const discuss = await fetch(base + '/discuss');
    assert.equal(discuss.status, 200);
    assert.match(discuss.headers.get('content-type'), /^text\/html/);
  });

  await t.test('shared styles.css includes View Transitions CSS', async () => {
    const r = await fetch(base + '/styles.css');
    const css = await r.text();
    assert.match(css, /@view-transition\s*\{\s*navigation:\s*auto\s*\}/);
    assert.match(css, /view-transition-name:\s*vcu-header/);
    assert.match(css, /view-transition-name:\s*vcu-brand/);
    assert.match(css, /prefers-reduced-motion/);
  });

  await t.test('home page has consistent navigation landmarks', async () => {
    const html = await (await fetch(base + '/')).text();
    assert.match(html, /class="[^"]*masthead[^"]*"/);
    assert.match(html, /class="[^"]*brand[^"]*"/);
    assert.match(html, /href="\/discuss"/);
    assert.match(html, /href="#home"/);
    assert.match(html, /aria-label="Main navigation"/);
  });

  await t.test('discuss page has consistent navigation landmarks', async () => {
    const html = await (await fetch(base + '/discuss')).text();
    assert.match(html, /class="[^"]*d-top[^"]*"/);
    assert.match(html, /class="[^"]*brand[^"]*"/);
    assert.match(html, /href="\/"/);
    assert.match(html, /href="\/discuss"/);
    assert.match(html, /aria-current="page"/);
  });

  await t.test('both pages load shared design token stylesheet', async () => {
    const home = await (await fetch(base + '/')).text();
    const discuss = await (await fetch(base + '/discuss')).text();
    assert.match(home, /href="\/styles\.css"/);
    assert.match(discuss, /href="\/styles\.css"/);
  });

  await t.test('both pages preload the shared font', async () => {
    const home = await (await fetch(base + '/')).text();
    const discuss = await (await fetch(base + '/discuss')).text();
    assert.match(home, /rel="preload"[^>]*href="\/assets\/dm-sans\.woff2"/);
    assert.match(discuss, /rel="preload"[^>]*href="\/assets\/dm-sans\.woff2"/);
  });

  await t.test('shared font asset is served', async () => {
    const r = await fetch(base + '/assets/dm-sans.woff2');
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'font/woff2');
  });

  await t.test('favicon is served for both pages', async () => {
    const r = await fetch(base + '/favicon.svg');
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /^image\/svg\+xml/);
  });

  await t.test('discuss subpaths still serve the discuss page', async () => {
    for (const path of ['/discuss/main', '/discuss/main/42', '/discuss/show-your-build']) {
      const r = await fetch(base + path);
      assert.equal(r.status, 200, path);
      assert.match(await r.text(), /class="d-app"/, path);
    }
  });

  await t.test('discuss page includes skip link for accessibility', async () => {
    const html = await (await fetch(base + '/discuss')).text();
    assert.match(html, /class="skip"[^>]*href="#app"/);
  });

  await t.test('home page includes skip link for accessibility', async () => {
    const html = await (await fetch(base + '/')).text();
    assert.match(html, /class="skip"[^>]*href="#main"/);
  });

  await t.test('home page session check prevents intro replay', async () => {
    const html = await (await fetch(base + '/')).text();
    assert.match(html, /sessionStorage\.getItem\(['"]vcu-seen['"]\)/);
  });

  await t.test('both pages use same theme color', async () => {
    const home = await (await fetch(base + '/')).text();
    const discuss = await (await fetch(base + '/discuss')).text();
    const homeTheme = home.match(/<meta name="theme-color" content="([^"]+)">/);
    const discussTheme = discuss.match(/<meta name="theme-color" content="([^"]+)">/);
    assert.ok(homeTheme && discussTheme);
    assert.equal(homeTheme[1], discussTheme[1], 'theme colors should match');
  });

  await t.test('home page brand and World link use same-document anchor #home', async () => {
    const html = await (await fetch(base + '/')).text();
    assert.match(html, /class="brand"[^>]*href="#home"/, 'brand should link to #home');
    assert.match(html, /aria-current="page"[^>]*href="#home"|href="#home"[^>]*aria-current="page"/, 'World link should use #home');
  });

  await t.test('discuss page skip link target has tabindex for keyboard focus', async () => {
    const html = await (await fetch(base + '/discuss')).text();
    assert.match(html, /id="app"[^>]*tabindex="-1"|tabindex="-1"[^>]*id="app"/, 'skip link target should have tabindex');
  });

  await t.test('discuss page brand wordmark is in a span for responsive hiding', async () => {
    const html = await (await fetch(base + '/discuss')).text();
    assert.match(html, /class="brand"[^>]*><img[^>]*><span>VibeCodeUnited<\/span><\/a>/, 'wordmark should be wrapped in span');
  });

  await t.test('view-transition-name for brand is scoped to header only', async () => {
    const css = await (await fetch(base + '/styles.css')).text();
    assert.match(css, /\.masthead\s+\.brand.*view-transition-name:\s*vcu-brand/, 'masthead brand should have view-transition-name');
    assert.match(css, /\.d-top\s+\.brand.*view-transition-name:\s*vcu-brand/, 'd-top brand should have view-transition-name');
  });
});
