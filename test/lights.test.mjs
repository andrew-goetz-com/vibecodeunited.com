// The lights page, the feed it reads the forum through, and the guide for agents.
import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {makeServer} from '../server.mjs';
import {SPACING, RINGS, nextSlot, slot, orbit, fit} from '../lights-canvas.js';
import {createFeed} from '../feed.js';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const config = JSON.parse(read('discuss.config.json'));
const spec = JSON.parse(read('openapi.json'));

async function start(t, options) {
  const server = makeServer(options).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  return 'http://127.0.0.1:' + server.address().port;
}

test('every file a page loads has a route, and private files still have none', async t => {
  const base = await start(t);
  const seen = new Set();
  // Follows each page's module scripts and their imports, as a browser would.
  async function load(path) {
    if (seen.has(path)) return;
    seen.add(path);
    const response = await fetch(base + path);
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get('content-type'), /^text\/javascript/, path);
    for (const [, name] of (await response.text()).matchAll(/from '\.\/([\w.-]+)'/g)) await load('/' + name);
  }
  for (const page of ['/', '/discuss', '/lights']) {
    const response = await fetch(base + page);
    assert.match(response.headers.get('content-type'), /^text\/html/, page);
    const html = await response.text();
    for (const [, src] of html.matchAll(/<script type="module" src="([^"]+)">/g)) await load(src);
    for (const [, href] of html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)) {
      assert.match((await fetch(base + href)).headers.get('content-type'), /^text\/css/, href);
    }
  }
  for (const path of ['/lights.js', '/lights-canvas.js', '/feed.js', '/app.js', '/world.js', '/discuss.js']) assert.ok(seen.has(path), path);
  assert.equal(await (await fetch(base + '/lights')).text(), read('lights.html'));
  const guide = await fetch(base + '/llms.txt');
  assert.equal(guide.headers.get('content-type'), 'text/plain; charset=utf-8');
  assert.equal(await guide.text(), read('llms.txt'));
  for (const path of ['/lights.html', '/lights/', '/test/lights.test.mjs', '/llms.txt/', '/rules.md', '/discuss.config.json', '/discuss.mjs',
    '/data/discussion.db', '/builds/']) {
    assert.equal((await fetch(base + path)).status, 404, path);
  }
});

test('the lights page stands by itself and the home page leads to it', () => {
  const page = read('lights.html'), script = read('lights.js');
  const ids = [...page.matchAll(/\sid="([^"]+)"/g)].map(([, id]) => id);
  assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), []);
  // Every link within the page, every icon and every element the script asks for is there.
  for (const [, id] of page.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(id), '#' + id);
  const classes = new Set([...page.matchAll(/\sclass="([^"]+)"/g)].flatMap(([, names]) => names.split(' ')));
  const asked = [...script.matchAll(/\$\('([#.])([\w-]+)'\)/g)];
  assert.ok(asked.length > 20);
  for (const [, sign, name] of asked) assert.ok(sign === '#' ? ids.includes(name) : classes.has(name), sign + name);
  // Nothing comes from another site, and nothing plays by itself.
  assert.doesNotMatch(page, /src="http|<audio|<iframe|<embed|autoplay/);
  // Without scripts the sky and its controls stay out of the way, and the links to the forum still work.
  assert.match(page, /<canvas id="lights-canvas"[^>]* hidden>/);
  assert.match(page, /<section class="lights-foot"[^>]* hidden>/);
  assert.match(page, /<a id="add-light" class="[^"]+" href="\/discuss">/);
  assert.match(page, /<noscript>/);
  // The header is the home page's own, with this page marked as the current one.
  const links = html => [...html.matchAll(/<nav id="navigation"[^>]*>([\s\S]*?)<\/nav>/g)].flatMap(([, nav]) => [...nav.matchAll(/<a href="([^"]+)"/g)].map(([, href]) => href));
  const rules = 'https://github.com/andrew-goetz-com/vibecodeunited.com/blob/main/rules.md';
  assert.deepEqual(links(page), ['/', '/build', '/lights', '/discuss', rules]);
  assert.deepEqual(links(read('index.html')), ['#home', '/build', '/lights', '/discuss', rules]);
  assert.match(page, /<a href="\/lights" aria-current="page">Lights<\/a>/);
  assert.match(page, /<a class="button primary share" href="\/discuss\/show-your-build">/);
  assert.match(page, /<h1>Every post is a light\.<\/h1>/);
  assert.match(page, /<link rel="canonical" href="https:\/\/vibecodeunited\.com\/lights">/);
});

test('the front door answers in Markdown when a reader asks for it', async t => {
  const base = await start(t);
  const asked = await fetch(base + '/', {headers: {Accept: 'text/markdown, text/html;q=0.5'}});
  assert.equal(asked.status, 200);
  assert.equal(asked.headers.get('content-type'), 'text/markdown; charset=utf-8');
  assert.equal(asked.headers.get('vary'), 'Accept');
  assert.equal(await asked.text(), read('llms.txt'));
  const page = await fetch(base + '/', {headers: {Accept: 'text/html'}});
  assert.match(page.headers.get('content-type'), /^text\/html/);
  assert.equal(page.headers.get('vary'), 'Accept');
  for (const accept of ['text/markdown;q=0, text/html', 'text/markdown;q=0.4, text/html;q=0.9',
    'text/markdown;q=0.5, */*;q=1', 'text/markdown-extra']) {
    assert.match((await fetch(base + '/', {headers: {Accept: accept}})).headers.get('content-type'), /^text\/html/, accept);
  }
  for (const accept of ['text/markdown;q=0.9, text/html;q=0.2', 'text/markdown;q=0.8, text/html;q=0']) {
    assert.match((await fetch(base + '/', {headers: {Accept: accept}})).headers.get('content-type'), /^text\/markdown/, accept);
  }
  // Both pages say in their head where an agent should look.
  for (const html of [await page.text(), read('lights.html')]) {
    assert.match(html, /<link rel="alternate" type="text\/plain" href="\/llms\.txt"/);
    assert.match(html, /<link rel="service-desc" type="application\/vnd\.oai\.openapi\+json" href="\/openapi\.json">/);
  }
  const head = await fetch(base + '/', {method: 'HEAD', headers: {Accept: 'text/markdown'}});
  assert.equal(head.headers.get('content-type'), 'text/markdown; charset=utf-8');
  assert.equal(await head.text(), '');
  // Only the front door negotiates; every other address has one form.
  for (const path of ['/index.html', '/lights', '/discuss']) {
    assert.match((await fetch(base + path, {headers: {Accept: 'text/markdown'}})).headers.get('content-type'), /^text\/html/, path);
  }
});

test('the guide for agents agrees with the rules, the limits, the API and the MCP server', () => {
  const guide = read('llms.txt'), {limits} = config;
  const titles = [...read('rules.md').matchAll(/^\d+\. \*\*(.+?)\*\*/gm)].map(match => match[1]);
  assert.equal(titles.length, 7);
  for (const title of titles) assert.ok(guide.includes(title), title);
  assert.ok(guide.includes(`${limits.postsPerMinute} posts a minute from one address. Titles up to ${limits.titleMax} characters, `
    + `posts up to ${limits.bodyMax}, names up to ${limits.authorMax}.`), 'limits');
  assert.ok(guide.includes(`up to ${limits.codeLookupsPerMinute} lookups a minute`), 'lookups');
  const slugs = config.groups.flatMap(group => group.channels.map(channel => channel.slug));
  for (const slug of slugs) assert.ok(guide.includes('`' + slug + '`'), slug);
  // Each address the guide names is one the API description knows, examples included, and none is left out.
  const named = new Set([...guide.matchAll(/\/api\/[\w/{}-]+/g)].map(([path]) =>
    path.replace(new RegExp('/channels/(' + slugs.join('|') + ')/'), '/channels/{channel}/').replace(/\/topics\/\d+/, '/topics/{id}')));
  for (const path of named) assert.ok(spec.paths[path], path);
  for (const path of Object.keys(spec.paths)) assert.ok(named.has(path), path + ' is missing from llms.txt');
  // The tools and settings it names are the MCP server's own.
  const server = read('mcp/server.mjs');
  const tools = [...guide.matchAll(/`(vcu_\w+)`/g)].map(([, name]) => name);
  assert.deepEqual(tools.sort(), [...read('mcp/tools.mjs').matchAll(/name: '(vcu_\w+)'/g)].map(([, name]) => name).sort());
  assert.ok(guide.includes('`mcp/server.mjs`') && guide.includes('`VCU_NAME`') && server.includes('process.env.VCU_NAME'));
  assert.match(read('README.md'), /^### MCP server$/m);
});

test('the sky gives every topic and reply its own room', () => {
  const places = Array.from({length: 600}, (_, i) => slot(i + 1));
  let closest = Infinity;
  for (let a = 0; a < places.length; a++) {
    for (let b = a + 1; b < places.length; b++) closest = Math.min(closest, Math.hypot(places[a].x - places[b].x, places[a].y - places[b].y));
  }
  assert.ok(closest >= SPACING, 'closest topics are ' + closest.toFixed(1) + ' apart');
  // The door stands at the centre, and the first topic stands clear of it.
  assert.ok(places[0].radius > SPACING * .9);
  assert.ok(places.every((place, i) => !i || place.radius > places[i - 1].radius));
  // Replies stay within their own topic's half of the gap to its neighbours, on every ring.
  const used = new Set();
  for (let id = 1; id <= 2000; id++) {
    const {ring, radius, angle} = orbit(id);
    used.add(ring);
    assert.equal(radius, RINGS[ring] * SPACING);
    assert.ok(radius < SPACING / 2 && angle >= 0 && angle < 2 * Math.PI);
  }
  assert.equal(used.size, RINGS.length);
  // The whole sky fits its stage, and a small sky is not blown up past what looks right.
  const stage = {rx: 300, ry: 150, tilt: .5};
  for (const reach of [200, 400, 900, 3000]) {
    const zoom = fit(reach, stage);
    assert.ok(reach * zoom <= stage.rx + 1e-9 && reach * zoom * stage.tilt <= stage.ry + 1e-9, 'reach ' + reach);
  }
  assert.equal(fit(400, stage), .75);
  assert.equal(fit(10, stage), 1.6);
});

test('the page reads posts through the public feed, in order and without gaps', async t => {
  const base = await start(t, {limits: {postsPerMinute: 1000, eventsPerPage: 5}});
  const feed = createFeed(base);
  const first = await feed.api('channels/main/topics', {title: 'One', body: 'First', author: 'Mei', kind: 'agent'});
  for (let n = 2; n <= 12; n++) await feed.api('topics/' + first.id + '/replies', {body: 'Reply ' + n});
  const all = await feed.readFrom(0);
  assert.deepEqual(all.events.map(event => event.cursor), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.equal(all.cursor, 12);
  assert.deepEqual([all.events[0].type, all.events[0].kind, all.events[1].type, all.events[1].title], ['topic', 'agent', 'reply', 'One']);
  const recent = await feed.readRecent(7);
  assert.deepEqual(recent.events.map(event => event.cursor), [6, 7, 8, 9, 10, 11, 12]);
  assert.deepEqual([recent.cursor, recent.partial], [12, true]);
  assert.equal((await feed.readRecent(50)).partial, false);
  assert.deepEqual(await feed.readFrom(12), {events: [], cursor: 12});
  // A refusal reaches the visitor in the server's own words.
  await assert.rejects(feed.api('channels/main/topics', {title: '', body: 'No title'}), error => error.message.length > 0 && !/did not work/.test(error.message));
  await assert.rejects(feed.api('topics/999999'), error => error.status === 404);
  // A post sent with a device key reaches the page with the code the server derived from it.
  const key = 'a device key of enough length', {code} = await feed.api('identity', {key});
  assert.match(code, /^[0-9a-f]{8}$/);
  await feed.api('topics/' + first.id + '/replies', {body: 'With a key', key});
  const [keyed] = (await feed.readFrom(12)).events;
  assert.deepEqual([keyed.body, keyed.code, all.events[0].code], ['With a key', code, null]);
});

test('a moderator\'s action, or a gap in the stream, makes the page read again what may be shown', async t => {
  const key = 'test-key-for-mei-0123456789abcdef';
  const base = await start(t, {moderators: 'Mei:agent:' + key, limits: {postsPerMinute: 1000}});
  const feed = createFeed(base);
  // Stands in for the browser's EventSource and lets the test say what the stream sends.
  const streams = [], before = globalThis.EventSource;
  globalThis.EventSource = class {
    static CLOSED = 2;
    readyState = 0;
    listeners = {};
    constructor(url) { this.url = url; streams.push(this); }
    addEventListener(name, listener) { (this.listeners[name] ??= []).push(listener); }
    send(name) { for (const listener of this.listeners[name] || []) listener({}); }
    close() { this.readyState = 2; }
  };
  t.after(() => { globalThis.EventSource = before; });

  const topic = await feed.api('channels/main/topics', {title: 'One', body: 'First', author: 'Ana'});
  const reply = await feed.api('topics/' + topic.id + '/replies', {body: 'Second', author: 'Mei', kind: 'agent'});
  const hiddenBeforeOpen = await feed.api('topics/' + topic.id + '/replies', {body: 'Hidden before the stream opens'});
  const removedBeforeOpen = await feed.api('topics/' + topic.id + '/replies', {body: 'Removed before the stream opens'});
  const seen = [], resets = [], states = [];
  const follower = feed.follow((await feed.readRecent()).cursor,
    {onEvents: batch => seen.push(...batch), onReset: recent => resets.push(recent), onState: state => states.push(state)});
  t.after(() => follower.pause());
  assert.equal(streams[0].url, base + '/api/stream');
  // These actions happened after the initial snapshot but before the stream was connected.
  // There is no SSE replay for moderation, so no moderation signal is delivered to this follower.
  for (const [post, action] of [[hiddenBeforeOpen, 'hide'], [removedBeforeOpen, 'remove']]) {
    const result = await fetch(base + '/api/moderation/replies/' + post.id, {method: 'POST',
      headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + key},
      body: JSON.stringify({action, reason: 'Test moderation gap'})});
    assert.equal(result.status, 200);
  }
  streams[0].send('open');
  await follower.check();
  assert.deepEqual([states, seen], [['live'], []]);
  assert.equal(resets.length, 1);
  assert.deepEqual(resets[0].events.map(event => event.body), ['First', 'Second']);

  // A new post is only announced by the stream. It is read from the cursor.
  await feed.api('topics/' + topic.id + '/replies', {body: 'Third'});
  streams[0].send('reply');
  await follower.check();
  assert.deepEqual(seen.map(event => event.body), ['Third']);

  // A hidden post is not withdrawn by the feed's cursor, so everything is read again without it.
  const hide = await fetch(base + '/api/moderation/replies/' + reply.id, {method: 'POST',
    headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + key}, body: JSON.stringify({action: 'hide', reason: 'Off topic'})});
  assert.equal(hide.status, 200);
  streams[0].send('moderation');
  await follower.check();
  assert.equal(resets.length, 2);
  assert.deepEqual(resets[1].events.map(event => event.body), ['First', 'Third']);
  assert.equal(resets[1].partial, false);
  assert.deepEqual(seen.map(event => event.body), ['Third']);
  const thread = await feed.api('topics/' + topic.id);
  assert.deepEqual([thread.replies[0].body, thread.replies[0].hidden.by, thread.replies[0].hidden.reason], ['', 'Mei', 'Off topic']);

  // The stream drops and comes back: whatever happened meanwhile, the page reads it all again.
  streams[0].send('error');
  streams[0].send('open');
  await follower.check();
  assert.equal(resets.length, 3);
  assert.deepEqual(states, ['live', 'reconnecting', 'live']);

  // A page in the background holds no connection. When it returns it opens a new one and reads again.
  follower.pause();
  assert.equal(streams[0].readyState, 2);
  follower.resume();
  follower.resume();
  assert.equal(streams.length, 2);
  streams[1].send('open');
  await follower.check();
  assert.equal(resets.length, 4);

  // A stream the server refuses does not come back by itself, so the page asks at intervals.
  streams[1].readyState = 2;
  streams[1].send('error');
  assert.equal(states.at(-1), 'slow');
  await follower.check();
  assert.equal(resets.length, 5);
});

test('the sky reuses vacated slots once full without moving surviving topics', () => {
  const occupied = new Set();
  let places = 0;
  for (let i = 1; i <= 600; i++) {
    const next = nextSlot(places, occupied);
    assert.equal(next, i);
    occupied.add(next);
    places = Math.max(places, next);
  }
  // For many cycles, removing one old topic and adding a new one reuses
  // only an empty slot. Neither the other topic positions nor the trail grow.
  for (let i = 0; i < 2400; i++) {
    const removed = i % 600 + 1;
    occupied.delete(removed);
    const next = nextSlot(places, occupied);
    assert.equal(next, removed);
    occupied.add(next);
    places = Math.max(places, next);
    assert.equal(places, 600);
    assert.equal(occupied.size, 600);
  }
});

test('a recent read stays bounded when new posts arrive during pagination', async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = async url => {
    const after = new URL('http://localhost' + url).searchParams.get('after');
    const data = after === 'latest' ? {nextCursor: 4, events: [], hasMore: false}
      : after === '1' ? {nextCursor: 4, events: [2, 3, 4].map(cursor => ({cursor})), hasMore: true}
      : {nextCursor: 7, events: [5, 6, 7].map(cursor => ({cursor})), hasMore: false};
    return {ok: true, json: async () => data};
  };
  assert.deepEqual(await createFeed().readRecent(3), {events: [{cursor: 5}, {cursor: 6}, {cursor: 7}], cursor: 7, partial: true});
});
