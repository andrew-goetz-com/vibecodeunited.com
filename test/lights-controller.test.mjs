// Exercise the real Lights controller with a minimal DOM and delayed public-API replies.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {webcrypto} from 'node:crypto';

const source = readFileSync(new URL('../lights.js', import.meta.url), 'utf8').replace(/^import .*\r?\n/gm, '');
const identityKey = 'vcu-identity';
const keyA = 'test-device-key-alpha', keyB = 'test-device-key-bravo';
const post = (cursor, body = 'Post ' + cursor) => ({
  cursor, postId: cursor, topicId: 1, id: cursor, type: cursor === 1 ? 'topic' : 'reply',
  channel: 'main', url: '/discuss/main/1', title: 'One topic', author: 'Guest', kind: 'human',
  body, createdAt: cursor
});
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return {promise, resolve, reject};
};
const flush = () => new Promise(resolve => setImmediate(resolve));

async function boot(initial = [post(1)], saved = {key: keyA, name: 'Guest', kind: 'human'}) {
  const nodes = new Map(), stored = new Map([[identityKey, JSON.stringify(saved)]]);
  class Node {
    children = [];
    classList = {toggle(){}, add(){}, remove(){}, contains(){ return false; }};
    listeners = {};
    hidden = false;
    set textContent(value) { this.children = [String(value)]; }
    get textContent() { return this.children.map(child => typeof child === 'string' ? child : child.textContent).join(''); }
    setAttribute(key, value) { this[key] = value; }
    getAttribute(key) { return this[key]; }
    addEventListener(name, fn) { (this.listeners[name] ??= []).push(fn); }
    fire(name, event) { for (const fn of this.listeners[name] || []) fn(event); }
    querySelector(key) { return get(key); }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    contains() { return false; }
    focus(){}
    scrollIntoView(){}
  }
  const get = key => { if (!nodes.has(key)) nodes.set(key, new Node()); return nodes.get(key); };
  const form = get('#say');
  form.elements = Object.fromEntries(['author', 'kind', 'body', 'title', 'channel'].map(name => [name, Object.assign(new Node(), {value: ''})]));
  const document = Object.assign(new Node(), {documentElement: get('html'), querySelector: get, createElement: () => new Node()});
  const window = new Node();
  const threadReads = [], codeReads = [], skyBatches = [];
  let callbacks;
  const feed = {
    async readRecent() { return {events: initial, cursor: initial.at(-1)?.cursor ?? 0, partial: false}; },
    api(path, body) {
      if (path === 'channels') return Promise.resolve({groups: [], limits: {titleMax: 100, bodyMax: 100, authorMax: 100}});
      const request = deferred();
      if (path === 'identity') codeReads.push({key: body.key, ...request});
      else if (path.startsWith('topics/')) threadReads.push(request);
      else throw new Error('Unexpected API request: ' + path);
      return request.promise;
    },
    follow(_cursor, next) { callbacks = next; return {pause(){}, resume(){}, check(){}}; }
  };
  const sandbox = {
    document, window, crypto: webcrypto,
    localStorage: {getItem: key => stored.get(key), setItem: (key, value) => stored.set(key, value)},
    createLights: () => ({add: rows => skyBatches.push([...rows]), keep: rows => skyBatches.push([...rows]),
      select(){}, mark(){}, rest(){}, start(){}, stop(){}, replay(){}, point(){}}),
    createFeed: () => feed, WINDOW: 600, matchMedia: () => new Node(),
    ResizeObserver: class {observe(){}}, setInterval(){}, Option: Node
  };
  const ui = await runInNewContext('(async () => {\n' + source +
    '\nreturn {showThread, readThread, showCode, showIntro};\n})()', sandbox);
  return {...ui, get, form, window, threadReads, codeReads, skyBatches,
    setKey: key => stored.set(identityKey, JSON.stringify({key})),
    reset: rows => callbacks.onReset({events: rows, cursor: rows.at(-1)?.cursor ?? 0, partial: false}),
    arrive: rows => callbacks.onEvents(rows)};
}

test('a stale read of the same thread cannot restore content withheld by a newer read', async () => {
  const ui = await boot();
  const old = ui.showThread(1);
  ui.reset([post(1)]);
  assert.equal(ui.threadReads.length, 2);
  ui.threadReads[1].resolve({topic: post(1), replies: [{...post(2, ''), hidden: {by: 'Mei', kind: 'agent', reason: 'Test'}}]});
  await flush();
  assert.match(ui.get('#posts').textContent, /Hidden by Mei/);
  ui.threadReads[0].resolve({topic: post(1), replies: [post(2, 'Stale body')]});
  await old;
  assert.match(ui.get('#posts').textContent, /Hidden by Mei/);
  assert.doesNotMatch(ui.get('#posts').textContent, /Stale body/);
});

test('an in-flight thread read cannot erase a newly arrived reply or a later moderation refresh', async () => {
  const ui = await boot();
  const old = ui.showThread(1);
  ui.arrive([post(2, 'New reply')]);
  // Either reconcile the newer reply into the read or supersede the earlier read and fetch again.
  if (ui.threadReads.length > 1) ui.threadReads[1].resolve({topic: post(1), replies: [post(2, 'New reply')]});
  ui.threadReads[0].resolve({topic: post(1), replies: []});
  await old;
  await flush();
  assert.equal((ui.get('#posts').textContent.match(/New reply/g) || []).length, 1);
  const stale = ui.readThread(1, true);
  ui.reset([post(1)]);
  ui.threadReads.at(-1).resolve({topic: post(1), replies: []});
  await flush();
  ui.threadReads.at(-2).reject(Object.assign(new Error('Stale failure'), {status: 404}));
  await stale;
  assert.doesNotMatch(ui.get('#posts').textContent, /New reply|no longer here/);
  assert.match(ui.get('#posts').textContent, /Post 1/);
});

test('live arrivals evict the oldest lights in a rolling window of at most 600', async () => {
  const ui = await boot(Array.from({length: 600}, (_, i) => post(i + 1)));
  for (let n = 601; n <= 1205; n += 121) ui.arrive(Array.from({length: 121}, (_, i) => post(n + i)));
  const visible = ui.skyBatches.at(-1);
  assert.equal(visible.length, 600);
  assert.deepEqual(visible.map(row => row.cursor), Array.from({length: 600}, (_, i) => i + 606));
  assert.match(ui.get('#tally').textContent, /The latest 600 lights/);
});

for (const late of ['success', 'error']) {
  test('device code ignores a late ' + late + ' after a different key is selected', async () => {
    const ui = await boot([post(1)], {key: keyA});
    assert.equal(ui.form.elements.author.value, '');
    assert.equal(ui.form.elements.kind.value, 'human');
    const old = ui.showCode();
    ui.setKey(keyB);
    const current = ui.showCode();
    assert.deepEqual(ui.codeReads.map(row => row.key), [keyA, keyB]);
    ui.codeReads[1].resolve({code: 'bbbbbbbb'});
    await current;
    if (late === 'success') ui.codeReads[0].resolve({code: 'aaaaaaaa'});
    else ui.codeReads[0].reject(new Error('Late lookup failure'));
    await old;
    assert.equal(ui.get('#my-code').textContent, 'bbbbbbbb');
    assert.equal(ui.get('#say-code').hidden, false);
    assert.match(ui.get('#my-code').children[0].title, /32-bit.*collisions.*not.*identity/i);
  });
}

test('a key changed in another tab invalidates a pending code even before a new lookup', async () => {
  const ui = await boot();
  const old = ui.showCode();
  ui.setKey(keyB);
  ui.codeReads[0].resolve({code: 'aaaaaaaa'});
  await old;
  assert.equal(ui.get('#say-code').hidden, true);
  const current = ui.showCode();
  ui.codeReads[1].resolve({code: 'bbbbbbbb'});
  await current;
  assert.equal(ui.get('#say-code').hidden, false);
  assert.equal(ui.get('#my-code').textContent, 'bbbbbbbb');
});
