// Runs the real Discuss page script with a minimal DOM, a fake live stream and
// API answers whose arrival the test controls.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {webcrypto} from 'node:crypto';
import {createIdentityKeyFlow} from '../identity-key.mjs';

const source = readFileSync(new URL('../discuss.js', import.meta.url), 'utf8').replace(/^import .*\r?\n/gm, '');
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve)); };
const keyA = 'test-device-key-alpha', keyB = 'test-device-key-bravo';

const topic = (id, more) => ({id, channel: 'main', title: 'Topic ' + id, body: 'Body ' + id, excerpt: 'Body ' + id,
  author: 'Guest', kind: 'human', code: null, createdAt: id, lastAt: id, replies: 0, hidden: null, ...more});
const reply = (id, topicId, body, more) => ({id, topicId, body, author: 'Guest', kind: 'human', code: null, createdAt: id, hidden: null, ...more});
const hidden = {at: 1, by: 'Mei', kind: 'agent', reason: 'Test'};

class Node {
  constructor(tag = '') { this.tag = tag; }
  children = [];
  dataset = {};
  listeners = {};
  hidden = false;
  value = '';
  classList = {add() {}, remove() {}};
  scrollHeight = 0; scrollTop = 0; clientHeight = 0;
  set textContent(value) { this.children = [String(value)]; }
  get textContent() { return this.children.map(child => child.textContent ?? String(child)).join(''); }
  setAttribute(name, value) { this[name] = value; }
  addEventListener(name, listener) { (this.listeners[name] ??= []).push(listener); }
  fire(name, event = {}) { return Promise.all((this.listeners[name] || []).map(listener => listener({preventDefault() {}, ...event}))); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  parts = new Map();
  querySelector(selector) {
    if (!this.parts.has(selector)) this.parts.set(selector, new Node());
    return this.parts.get(selector);
  }
  focus() {}
  reset() {}
}

async function boot(path, {identity = {name: 'Guest', kind: 'human', key: keyA}} = {}) {
  const nodes = new Map();
  const get = id => { if (!nodes.has(id)) nodes.set(id, new Node()); return nodes.get(id); };
  for (const id of ['thread', 'reply-form', 'topic-form', 'mod-form']) get(id).hidden = true;
  get('identity').elements = {name: new Node(), kind: new Node(), key: new Node()};

  const stored = new Map([['vcu-identity', JSON.stringify(identity)]]);
  const window = new Node(), location = {pathname: path};
  const document = Object.assign(new Node(), {getElementById: get, createElement: tag => new Node(tag)});
  // What the server would say now. A request is answered as of when it was made,
  // even when `hold` makes the answer arrive later.
  const server = {topics: new Map([[1, topic(1)], [2, topic(2)], [9, topic(9, {channel: 'lab'})]]), replies: []};
  const visible = slug => [...server.topics.values()].filter(row => row.channel === slug && !row.hidden);
  const channel = (slug, name) => ({slug, name, purpose: 'Talk', topics: visible(slug).length, lastAt: Math.max(0, ...visible(slug).map(row => row.lastAt))});
  const held = new Map(), posts = [], streams = [], timers = [];
  const answer = (route, body) => {
    if (body && route !== 'identity') {
      posts.push({route, body});
      return reply(900 + posts.length, Number(route.split('/')[1]), body.body);
    }
    if (route === 'identity') return {code: body.key === keyA ? 'aaaaaaaa' : 'bbbbbbbb'};
    if (route === 'channels') return {
      groups: [{name: 'Start', channels: [channel('main', 'Main'), channel('lab', 'Lab')]}],
      limits: {titleMax: 140, bodyMax: 5000, authorMax: 40}
    };
    const list = /^channels\/(\w+)\/topics$/.exec(route);
    if (list) return {topics: visible(list[1])};
    const id = Number(/^topics\/(\d+)$/.exec(route)[1]);
    return {topic: server.topics.get(id), replies: server.replies.filter(row => row.topicId === id)};
  };
  class EventSource extends Node {
    static CLOSED = 2;
    readyState = 0;
    constructor() { super(); streams.push(this); }
    open() { this.readyState = 1; return this.fire('open'); }
    fail(closed) { this.readyState = closed ? 2 : 0; return this.fire('error'); }
    say(name, data) { return this.fire(name, {data: JSON.stringify(data)}); }
  }
  Object.assign(window, {EventSource});
  const sandbox = {
    window, document, location, EventSource, createIdentityKeyFlow, crypto: webcrypto,
    addEventListener: (name, listener) => window.addEventListener(name, listener),
    localStorage: {getItem: key => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value)},
    history: Object.fromEntries(['pushState', 'replaceState'].map(name => [name, (_state, _title, to) => { location.pathname = to; }])),
    matchMedia: () => ({matches: false}), confirm: () => true, setInterval() {},
    setTimeout: run => timers.push(run),
    FormData: class { constructor(form) { this.form = form; } get(name) { return this.form.data[name]; } },
    fetch: async (url, {body} = {}) => {
      const route = url.replace('/api/', '');
      const data = structuredClone(answer(route, body && JSON.parse(body)));
      if (held.has(route)) { const wait = held.get(route); held.delete(route); await wait; }
      return {ok: true, json: async () => data};
    }
  };
  const page = await runInNewContext('(async () => {\n' + source + '\nreturn {go, state};\n})()', sandbox);
  await settle();
  return {...page, get, server, posts, streams, timers, window, location,
    count: slug => get('channels').children.find(node => node.href === '/discuss/' + slug).children[1].textContent,
    thread: () => get('thread').textContent + ' ' + get('replies').textContent,
    saved: () => JSON.parse(stored.get('vcu-identity')),
    save: value => stored.set('vcu-identity', JSON.stringify(value)),
    // The next request for this route is answered only when the returned function is called.
    hold(route) { let release; held.set(route, new Promise(resolve => { release = resolve; })); return async () => { release(); await settle(); }; }
  };
}

test('after the live stream drops and returns, the page shows what it missed', async () => {
  const page = await boot('/discuss/main/1');
  page.server.replies.push(reply(1, 1, 'First reply'));
  await page.streams[0].open();
  await settle();
  assert.match(page.thread(), /First reply/, 'posts from before the first connection are not missed either');

  await page.streams[0].fail(false);
  Object.assign(page.server.replies[0], {body: '', author: 'Hidden', hidden});
  page.server.replies.push(reply(2, 1, 'Posted in the gap'));
  page.server.topics.set(3, topic(3));
  await page.streams[0].open();
  await settle();
  assert.doesNotMatch(page.thread(), /First reply/);
  assert.match(page.thread(), /Hidden by Mei/);
  assert.match(page.thread(), /Posted in the gap/);
  assert.match(page.get('topics').textContent, /Topic 3/);
  assert.equal(page.get('live').textContent, 'Live');
});

test('a refused live stream is opened again, because the browser will not retry it', async () => {
  const page = await boot('/discuss/main/1');
  await page.streams[0].open();
  await page.streams[0].fail(false);
  assert.equal(page.timers.length, 0, 'the browser retries a dropped stream by itself');
  await page.streams[0].fail(true);
  assert.equal(page.get('live').textContent, 'Reconnecting');
  assert.equal(page.timers.length, 1);
  page.timers[0]();
  assert.equal(page.streams.length, 2);
  page.server.replies.push(reply(1, 1, 'After the outage'));
  await page.streams[1].open();
  await settle();
  assert.match(page.thread(), /After the outage/);
  assert.equal(page.get('live').textContent, 'Live');
});

test('catching up keeps an open topic draft and the reply form in place', async () => {
  const page = await boot('/discuss/main/1');
  await page.get('new-topic').fire('click');
  const release = page.hold('channels/main/topics');
  await page.streams[0].open();
  await settle();
  assert.equal(page.get('topic-form').hidden, false);
  assert.equal(page.get('reply-form').hidden, false);
  assert.match(page.get('topics').textContent, /Topic 1/, 'the list is not blanked while it is read again');
  await release();
  assert.equal(page.get('topic-form').hidden, false);
});

test('a reply cannot be sent while another topic is loading, and goes to the topic on screen', async () => {
  const page = await boot('/discuss/main/1');
  const release = page.hold('topics/2');
  const moved = page.go('/discuss/main/2');
  await settle();
  assert.equal(page.get('thread').hidden, true, 'the previous topic is no longer shown');
  assert.equal(page.get('reply-form').hidden, true);
  await release();
  await moved;
  assert.match(page.thread(), /Body 2/);
  assert.equal(page.get('reply-form').hidden, false);
  page.get('reply-form').data = {body: 'For topic two'};
  await page.get('reply-form').fire('submit');
  assert.deepEqual(page.posts.map(post => post.route), ['topics/2/replies']);
});

test('a late answer cannot bring back a post hidden since it was asked for', async () => {
  const page = await boot('/discuss/main/2');
  page.server.replies.push(reply(1, 1, 'Withheld words'));
  const release = page.hold('topics/1');
  page.go('/discuss/main/1');
  await settle();
  Object.assign(page.server.replies[0], {body: '', author: 'Hidden', hidden});
  await page.streams[0].say('moderation', {});
  await settle();
  assert.match(page.thread(), /Hidden by Mei/);
  await release();
  assert.match(page.thread(), /Hidden by Mei/);
  assert.doesNotMatch(page.thread(), /Withheld words/);
});

test('a reply or topic that arrives while the page is loading is kept, once', async () => {
  const page = await boot('/discuss/main/2');
  const releaseThread = page.hold('topics/1');
  page.go('/discuss/main/1');
  await settle();
  const arrived = reply(5, 1, 'Arrived while loading');
  await page.streams[0].say('reply', {reply: arrived, topic: topic(1, {replies: 1})});
  await releaseThread();
  assert.equal(page.thread().match(/Arrived while loading/g)?.length, 1);
  assert.match(page.thread(), /Body 1/);

  const releaseList = page.hold('channels/main/topics');
  await page.streams[0].open();
  await page.streams[0].say('topic', topic(7));
  await releaseList();
  assert.equal(page.get('topics').textContent.match(/Topic 7/g)?.length, 1);
});

test('a slow channel list cannot move the page back to the topic it was asked for', async () => {
  const page = await boot('/discuss/main/1');
  const release = page.hold('channels/main/topics');
  page.streams[0].open();
  await settle();
  await page.go('/discuss/main/2');
  await release();
  assert.match(page.thread(), /Body 2/);
  page.get('reply-form').data = {body: 'Still topic two'};
  await page.get('reply-form').fire('submit');
  assert.deepEqual(page.posts.map(post => post.route), ['topics/2/replies']);
});

test('editing the name keeps a device key that another tab has made', async () => {
  const page = await boot('/discuss/main');
  const form = page.get('identity');
  page.save({name: 'Guest', kind: 'human', key: keyB});
  form.elements.name.value = 'Sam';
  await form.fire('input');
  assert.deepEqual(page.saved(), {name: 'Sam', kind: 'human', key: keyB});
});

test('a change in another tab reaches the form, the shown code and the next post', async () => {
  const page = await boot('/discuss/main/1');
  assert.equal(page.get('id-code').textContent, 'aaaaaaaa');
  page.save({name: 'Robin', kind: 'agent', key: keyB});
  await page.window.fire('storage', {key: 'vcu-identity'});
  await settle();
  const {elements} = page.get('identity');
  assert.deepEqual([elements.name.value, elements.kind.value, elements.key.value], ['Robin', 'agent', keyB]);
  assert.equal(page.get('id-code').textContent, 'bbbbbbbb');
  page.get('reply-form').data = {body: 'Hello'};
  await page.get('reply-form').fire('submit');
  assert.deepEqual(page.posts[0].body, {body: 'Hello', author: 'Robin', kind: 'agent', key: keyB});
});

for (const way of ['a link', 'the Back button']) {
  test('opening a topic in another channel with ' + way + ' leaves the old one before the list arrives', async () => {
    const page = await boot('/discuss/main/1');
    const release = page.hold('channels/lab/topics');
    if (way === 'a link') page.go('/discuss/lab/9');
    else { page.location.pathname = '/discuss/lab/9'; page.window.fire('popstate'); }
    await settle();
    assert.equal(page.get('thread').hidden, true);
    assert.equal(page.get('reply-form').hidden, true);
    // Ctrl + Enter can still reach a form in the moment it is hidden.
    page.get('reply-form').data = {body: 'Sent too early'};
    await page.get('reply-form').fire('submit');
    assert.deepEqual(page.posts, [], 'nothing is posted to either topic');
    await release();
    assert.match(page.thread(), /Body 9/);
    assert.equal(page.get('reply-form').hidden, false);
    await page.get('reply-form').fire('submit');
    assert.deepEqual(page.posts.map(post => post.route), ['topics/9/replies']);
  });
}

test('cross-channel navigation clears the thread before awaiting the new list', async () => {
  const page = await boot('/discuss/main/1');
  // Hold the new channel's topic list to simulate a slow response.
  const release = page.hold('channels/lab/topics');
  page.go('/discuss/lab/9');
  await settle();
  // The thread must be hidden and reply form disabled before the list arrives.
  assert.equal(page.get('thread').hidden, true, 'thread hidden during cross-channel navigation');
  assert.equal(page.get('reply-form').hidden, true, 'reply form hidden during cross-channel navigation');
  assert.equal(page.state.topicId, 9, 'topicId updated immediately');
  // A reply submitted during this gap must not post to the old topic.
  page.get('reply-form').data = {body: 'Should not post'};
  await page.get('reply-form').fire('submit');
  assert.deepEqual(page.posts, [], 'no post to old topic during cross-channel list fetch');
  await release();
  assert.match(page.thread(), /Body 9/);
});

test('a topic is counted once, whether or not the counts being read include it', async () => {
  const page = await boot('/discuss/main');
  assert.equal(page.count('main'), '2');

  const older = page.hold('channels');
  page.streams[0].open();
  await page.streams[0].say('topic', topic(20));
  assert.equal(page.count('main'), '3');
  page.server.topics.set(20, topic(20));
  await older();
  assert.equal(page.count('main'), '3', 'the counts were read before the topic');

  page.server.topics.set(21, topic(21));
  const newer = page.hold('channels');
  page.streams[0].open();
  await page.streams[0].say('topic', topic(21));
  await newer();
  assert.equal(page.count('main'), '4', 'the counts were read after the topic');

  page.server.topics.set(22, topic(22));
  page.streams[0].open();
  await settle();
  await page.streams[0].say('topic', topic(22));
  assert.equal(page.count('main'), '5', 'the live event came after the counts that include it');
  assert.equal(page.count('lab'), '1');
});

test('older counts cannot replace newer ones', async () => {
  const page = await boot('/discuss/main');
  const release = page.hold('channels');
  page.streams[0].open();
  page.server.topics.get(2).hidden = hidden;
  await page.streams[0].say('moderation', {});
  await settle();
  assert.equal(page.count('main'), '1');
  await release();
  assert.equal(page.count('main'), '1');
});

test('a channel stays unread when a reply arrives while the counts are being read', async () => {
  const page = await boot('/discuss/main');
  const release = page.hold('channels');
  page.streams[0].open();
  const later = Date.now() + 1000;
  await page.streams[0].say('reply', {reply: reply(1, 9, 'New here'), topic: topic(9, {channel: 'lab', lastAt: later, replies: 1})});
  await release();
  assert.equal(page.state.channels.get('lab').lastAt, later);
});

test('live posts are set aside only while an answer is on its way', async () => {
  const page = await boot('/discuss/main/1');
  await page.streams[0].open();
  await settle();
  await page.streams[0].say('topic', topic(30));
  await page.streams[0].say('reply', {reply: reply(31, 1, 'Later'), topic: topic(1, {replies: 1})});
  assert.match(page.thread(), /Later/);
  assert.deepEqual([page.state.newTopics, page.state.newReplies, page.state.newActivity], [null, null, null]);
});

test('a stale channel-count snapshot cannot overwrite a live topic increment', async () => {
  const page = await boot('/discuss/main');
  assert.equal(page.count('main'), '2');
  // Hold the GET channels response to simulate a slow snapshot.
  const release = page.hold('channels');
  page.streams[0].open();
  await settle();
  // A live topic event arrives while the stale snapshot is in flight.
  await page.streams[0].say('topic', topic(50, {createdAt: Date.now() + 1000}));
  assert.equal(page.count('main'), '3', 'live event increments the count');
  // Now the stale snapshot (count 2) resolves.
  await release();
  assert.equal(page.count('main'), '3', 'stale snapshot does not overwrite the live increment');
});

test('a held GET channels response reconciles with live events without double-counting', async () => {
  const page = await boot('/discuss/main');
  assert.equal(page.count('main'), '2');
  // Server has a new topic that the held snapshot will include.
  // Both createdAt and lastAt must match for the reconciliation to recognize the topic
  // as already counted in the snapshot.
  const ts = Date.now() + 500;
  const newTopic = topic(60, {createdAt: ts, lastAt: ts});
  page.server.topics.set(60, newTopic);
  // Hold the GET channels response.
  const release = page.hold('channels');
  page.streams[0].open();
  await settle();
  // Live event for the same topic arrives while the snapshot (which includes it) is in flight.
  await page.streams[0].say('topic', newTopic);
  assert.equal(page.count('main'), '3', 'live event increments optimistically');
  // The snapshot resolves - it already counted topic 60 (lastAt includes it).
  await release();
  assert.equal(page.count('main'), '3', 'no double-counting: snapshot + live = same count');
});
