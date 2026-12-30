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
  style = {setProperty() {}};
  listeners = {};
  hidden = false;
  value = '';
  classList = {add() {}, remove() {}};
  matches(selector) { return this.className?.split(' ').includes(selector.slice(1)); }
  closest(selector) { return selector==='#topics .row' && this.parent?.matches('.row') ? this.parent : null; }
  scrollHeight = 0; scrollTop = 0; clientHeight = 0;
  set textContent(value) { this.children = [String(value)]; }
  get textContent() { return this.children.map(child => child.textContent ?? String(child)).join(''); }
  removeAttribute(name) { delete this[name]; }
  setAttribute(name, value) { this[name] = value; }
  addEventListener(name, listener) { (this.listeners[name] ??= []).push(listener); }
  fire(name, event = {}) { return Promise.all((this.listeners[name] || []).map(listener => listener({preventDefault() {}, ...event}))); }
  append(...children) {
    for (const child of children) if (child instanceof Node) child.parent = this;
    this.children.push(...children);
  }
  replaceChildren(...children) { this.children = children; }
  parts = new Map();
  querySelector(selector) {
    if (selector.startsWith('.')) {
      const child = this.children.find(n=>n instanceof Node && n.matches(selector));
      if (child) return child;
    }
    if (!this.parts.has(selector)) this.parts.set(selector, new Node());
    return this.parts.get(selector);
  }
  focus() { if (this.document) this.document.activeElement = this; }
  reset() {}
}

async function boot(path, {noMain = false, identity = {name: 'Guest', kind: 'human', key: keyA}} = {}) {
  const nodes = new Map();
  const get = id => { if (!nodes.has(id)) nodes.set(id, new Node()); return nodes.get(id); };
  for (const id of ['thread', 'reply-form', 'topic-form', 'mod-form']) get(id).hidden = true;
  get('identity').elements = {name: new Node(), kind: new Node(), key: new Node()};

  const session = new Map();
  const stored = new Map([['vcu-identity', JSON.stringify(identity)]]);
  const window = new Node(), location = {pathname: path};
  const document = Object.assign(new Node(), {getElementById: get, createElement: tag => Object.assign(new Node(tag),{document})});
  // What the server would say now. A request is answered as of when it was made,
  // even when `hold` makes the answer arrive later.
  const server = {topics: new Map([[1, topic(1)], [2, topic(2)], [9, topic(9, {channel: 'lab'})]]), replies: []};
  const visible = slug => [...server.topics.values()].filter(row => row.channel === slug && !row.hidden);
  const channel = (slug, name) => ({slug, name, purpose: 'Talk', topics: visible(slug).length, lastAt: Math.max(0, ...visible(slug).map(row => row.lastAt))});
  const held = new Map(), posts = [], streams = [], timers = [], requests = [];
  const answer = (route, body) => {
    if (route.startsWith('activity?')) {
      const length = route.endsWith('=1') ? 24 : 28;
      const sample = n => ({values:[...Array(length-1).fill(0),n],before:0});
      return {metrics:{views:sample(0),replies:sample(0),topics:sample(server.created || 0)},tags:[]};
    }
    if (route.endsWith('/views')) return {views:1};
    if (body && route !== 'identity') {
      posts.push({route, body});
      if (route.startsWith('channels/')) {
        const row = topic(11,{...body,channel:route.split('/')[1]});
        server.topics.set(row.id,row);
        return row;
      }
      return reply(900 + posts.length, Number(route.split('/')[1]), body.body);
    }
    if (route === 'moderation/log') return {moderators:['Reviewer'], entries:[1,2].map(topicId => ({
      topicId, channel:'main', moderator:'Reviewer', kind:'human', action:'hide', target:'reply', at:1
    }))};
    if (route === 'identity') return {code: body.key === keyA ? 'aaaaaaaa' : 'bbbbbbbb'};
    if (route === 'channels') return {
      groups: [{name: 'Start', channels: [...noMain ? [] : [channel('main', 'Main')], channel('lab', 'Lab')]}],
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
  Object.assign(window, {EventSource,drawChart(values) { get('chart').values = values; }});
  const sandbox = {
    window, document, location, EventSource, createIdentityKeyFlow, crypto: webcrypto,
    addEventListener: (name, listener) => window.addEventListener(name, listener),
    sessionStorage: {getItem: k => session.get(k) ?? null, setItem: (k,v) => session.set(k,v), removeItem:k => session.delete(k)},
    localStorage: {getItem: key => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value)},
    history: Object.fromEntries(['pushState', 'replaceState'].map(name => [name, (_state, _title, to) => { location.pathname = to; }])),
    matchMedia: () => ({matches: false}), confirm: () => true, setInterval() {},
    setTimeout: run => timers.push(run),
    FormData: class { constructor(form) { this.form = form; } get(name) { return this.form.data[name]; } },
    fetch: async (url, {body} = {}) => {
      const route = url.replace('/api/', '');
      requests.push(route);
      if (server.unavailable === route) throw new Error('Channel unavailable');
      const data = structuredClone(answer(route, body && JSON.parse(body)));
      if (held.has(route)) { const wait = held.get(route); held.delete(route); await wait; }
      if (body && route.endsWith('/replies') && server.lost) throw new Error('Lost reply receipt');
      return {ok: true, json: async () => data};
    }
  };
  const page = await runInNewContext('(async () => {\n' + source + '\nreturn {go, state};\n})()', sandbox);
  await settle();
  return {...page, document, session, get, server, posts, streams, timers, requests, window, location,
    count: slug => get('channels').children.find(node => node.href === '/discuss/' + slug).children[1].textContent,
    thread: () => get('thread').textContent + ' ' + get('replies').textContent,
    saved: () => JSON.parse(stored.get('vcu-identity')),
    save: value => stored.set('vcu-identity', JSON.stringify(value)),
    // The next request for this route is answered only when the returned function is called.
    hold(route) { let release; held.set(route, new Promise(resolve => { release = resolve; })); return async () => { release(); await settle(); }; }
  };
}

test('the log can group related actions by topic without tracking a device', async () => {
  const page = await boot('/discuss/moderation');
  const filter = page.get('log-topic');
  assert.equal(page.get('topics').children.length,2);
  filter.value = '2';
  filter.onchange();
  await settle();
  assert.equal(page.get('topics').children.length,1);
  assert.match(page.get('topics').textContent,/topic 2/);
  assert.deepEqual(page.posts,[]);
});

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

test('counts are exact when topics arrive around a read, even in the same millisecond', async () => {
  const page = await boot('/discuss/main');
  // Every topic here has the time of the newest one already counted.
  const add = id => { const row = topic(id, {createdAt: 2, lastAt: 2}); page.server.topics.set(id, row); return row; };
  assert.equal(page.count('main'), '2');

  const older = page.hold('channels');
  page.streams[0].open();
  await page.streams[0].say('topic', add(20));
  await older();
  assert.equal(page.count('main'), '3', 'the first answer was written before the topic');

  const row = add(21);
  const newer = page.hold('channels');
  page.streams[0].open();
  await page.streams[0].say('topic', row);
  await newer();
  assert.equal(page.count('main'), '4', 'the first answer was written after the topic');

  const late = add(22);
  page.streams[0].open();
  await settle();
  await page.streams[0].say('topic', late);
  await settle();
  assert.equal(page.count('main'), '5', 'the live event came after the counts that include it');
  assert.equal(page.count('lab'), '1');
});

test('older counts cannot replace newer ones', async () => {
  const page = await boot('/discuss/main');
  const release = page.hold('channels');
  page.streams[0].open();
  page.server.topics.get(2).hidden = hidden;
  page.streams[0].say('moderation', {});
  await release();
  assert.equal(page.count('main'), '1');
});

test('a burst of new topics shares one more read of the counts', async () => {
  const page = await boot('/discuss/main');
  const release = page.hold('channels');
  const before = page.requests.filter(route => route === 'channels').length;
  page.streams[0].open();
  for (let id = 40; id < 50; id++) { page.server.topics.set(id, topic(id)); await page.streams[0].say('topic', topic(id)); }
  await release();
  assert.equal(page.count('main'), '12');
  assert.equal(page.requests.filter(route => route === 'channels').length - before, 2);
});

test('a channel stays unread when a reply arrives while the counts are being read', async () => {
  const page = await boot('/discuss/main');
  const release = page.hold('channels');
  page.streams[0].open();
  const later = Date.now() + 1000;
  page.server.topics.set(9, topic(9, {channel: 'lab', lastAt: later, replies: 1}));
  await page.streams[0].say('reply', {reply: reply(1, 9, 'New here'), topic: page.server.topics.get(9)});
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
  assert.deepEqual([page.state.newTopics, page.state.newReplies], [null, null]);
});

test('reply drafts follow their topic across navigation and preserve uncertain sends',async () => {
  const ui = await boot('/discuss/main/1');
  const field = ui.get('reply-body');
  field.value = 'My unsent reply';
  await field.fire('input');
  await ui.go('/discuss/main/2');
  assert.equal(field.value,'');
  assert.equal(ui.get('workspace-link').href,'/build?panel=forum&topic=2');
  await ui.go('/discuss/main/1');
  assert.equal(field.value,'My unsent reply');
  ui.session.set('crew:reply:2',JSON.stringify({body:'Possibly sent',pending:true}));
  await ui.go('/discuss/main/2');
  assert.equal(field.readOnly,true);
  await ui.get('reply-form').fire('submit');
  assert.equal(ui.posts.length,0);
});

test('a Discuss send stays locked across navigation and a lost receipt', async () => {
  const ui = await boot('/discuss/main/1');
  const release = ui.hold('topics/1/replies');
  const form = ui.get('reply-form');
  form.data = {body:'Check before retrying'};
  ui.server.lost = true;
  const sent = form.fire('submit');
  await settle();
  assert.equal(JSON.parse(ui.session.get('crew:reply:1')).pending,true);
  await ui.go('/discuss/main/2');
  assert.equal(ui.get('reply-body').readOnly,false);
  await ui.go('/discuss/main/1');
  assert.equal(ui.get('reply-body').readOnly,true);
  await form.fire('submit');
  await release();
  await sent;
  await form.fire('submit');
  assert.equal(ui.posts.length,1);
  assert.equal(JSON.parse(ui.session.get('crew:reply:1')).pending,true);
  assert.match(form.querySelector('.d-error').textContent,/Delivery uncertain/);
  await ui.go('/discuss/main/2');
  assert.equal(form.querySelector('.d-error').hidden,true);
});

test('late confirmation never clears a replacement draft',async () => {
  const ui = await boot('/discuss/main/1');
  const release = ui.hold('topics/1/replies');
  const form = ui.get('reply-form');
  form.data = {body:'Sent'};
  const sent = form.fire('submit');
  await settle();
  ui.session.set('crew:reply:1',JSON.stringify({body:'Next reply'}));
  await release();
  await sent;
  assert.equal(ui.get('reply-body').value,'Next reply');
});

test('the landing feed combines channels, filters live topics and keeps real creation counts', async () => {
  const page = await boot('/discuss');
  const {get, streams} = page;
  assert.equal(get('topics').children.length, 3);
  assert.match(get('metrics').children[2].textContent, /^Topics0/);
  get('search').value = 'Topic 9';
  get('search').oninput();
  assert.equal(get('topics').children.length, 1);
  assert.equal(get('topics').children[0].children[0].href, '/discuss/lab/9');
  get('search').value = '';
  get('kind-filter').value = 'agent';
  get('kind-filter').onchange();
  assert.equal(get('topics').children.length, 0);
  await streams[0].say('topic',topic(10,{channel:'lab',kind:'agent',createdAt:Date.now(),lastAt:Date.now()}));
  assert.equal(get('topics').children.length, 1);
  page.server.created = 1;
  await page.timers.shift()();
  await settle();
  assert.match(get('metrics').children[2].textContent, /^Topics1/);
  get('metrics').children[2].onclick();
  get('range').value = '1';
  await get('range').onchange();
  assert.equal(get('chart').values.length, 24);
  assert.equal(get('chart').values.at(-1),1);
});

test('a failed channel leaves other topics visible and retry restores the landing feed', async () => {
  const page = await boot('/discuss/main');
  page.server.unavailable = 'channels/lab/topics';
  await page.go('/discuss');
  assert.equal(page.get('topics').children.length,2);
  assert.equal(page.get('partial').hidden,false);
  assert.match(page.get('unavailable').textContent,/Lab/);
  page.server.unavailable = '';
  await page.get('retry').onclick();
  assert.equal(page.get('partial').hidden,true);
  assert.equal(page.get('topics').children.length,3);
});

test('the landing composer posts to the selection and works without main', async () => {
  for (const noMain of [false,true]) {
    const page = await boot('/discuss',{noMain});
    await page.get('new-topic').fire('click');
    assert.equal(page.get('destination').value,noMain ? 'lab' : 'main');
    page.get('destination').value = 'lab';
    const form = page.get('topic-form');
    form.data = {title:'Lab notes',body:'Synthetic'};
    await form.fire('submit');
    assert.equal(page.posts[0].route,'channels/lab/topics');
    assert.equal(page.location.pathname,'/discuss/lab/11');
  }
});

test('late landing results cannot replace an open thread or its draft', async () => {
  const page = await boot('/discuss/main/1');
  page.get('reply-body').value = 'Draft';
  await page.get('reply-body').fire('input');
  const release = page.hold('channels/lab/topics');
  const pending = page.go('/discuss');
  await page.go('/discuss/main/1');
  await release();
  await pending;
  assert.equal(page.get('reply-body').value,'Draft');
  assert.equal(page.state.topicId,1);
  assert.equal(page.get('topics').children.length,2);
  assert.equal(page.get('overview').hidden,true);
});

test('the reader counts a visible open once across reconnects and repeat visits',async () => {
  const page = await boot('/discuss/main/1');
  const visits = () => page.requests.filter(route=>route.endsWith('/views'));
  assert.deepEqual(visits(),[]);
  page.document.visibilityState = 'visible';
  await page.document.fire('visibilitychange');
  await settle();
  await page.streams[0].open();
  await settle();
  await page.go('/discuss/main');
  await page.go('/discuss/main/1');
  assert.deepEqual(visits(),['topics/1/views']);
  await page.go('/discuss/main/2');
  assert.deepEqual(visits(),['topics/1/views','topics/2/views']);
  page.session.set('vcu-view:9',String(Date.now()-1801000));
  await page.go('/discuss/lab/9');
  assert.equal(visits().at(-1),'topics/9/views');
});

test('view updates reorder the Most viewed list without changing activity order',async () => {
  const page = await boot('/discuss');
  const first = () => page.get('topics').children[0].dataset.id;
  page.get('views').onclick();
  await page.streams[0].say('views',{id:1,views:5});
  assert.equal(first(),1);
  page.get('latest').onclick();
  assert.equal(first(),9);
});

test('live view batches preserve keyboard focus across topic reordering',async () => {
  for (const sort of ['hot','views']) for (const control of ['.summary','.save']) {
    const page = await boot('/discuss');
    page.get(sort).onclick();
    const list = page.get('topics');
    const original = list.children.find(row=>row.dataset.id===1);
    original.querySelector(control).focus();
    await page.streams[0].say('views',{updates:[{id:2,views:3},{id:1,views:12}]});
    assert.equal(list.children[0].dataset.id,1);
    assert.equal(page.document.activeElement,list.children[0].querySelector(control));
  }
});
