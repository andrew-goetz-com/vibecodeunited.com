import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {coalesceReads} from '../crew.js';
import {createIdentityKeyFlow} from '../identity-key.mjs';

// Run the same controller as both views, with controllable request completion.
class Element {
  constructor(tag) { this.tag = tag; }
  children = [];
  dataset = {};
  clientHeight = 300;
  scrollTop = 0;
  setAttribute(key, value) { this[key] = value; }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this.children = items; }
  set textContent(value) { this.replaceChildren(value); }
  get textContent() { return this.children.map(child => child.textContent ?? child).join(''); }
  querySelector(tag) { return this.children.find(child => child.tag === tag); }
  focus() {}
}

const source = readFileSync(new URL('../crew.js',import.meta.url),'utf8')
  .replace(/^import .*$/gm,'').replace(/^export /gm,'');
const settle = () => new Promise(resolve => setImmediate(resolve));
const delay = list => new Promise((resolve,reject) => list.push({resolve,reject}));
const storage = () => {
  const values = new Map();
  return {getItem: key => values.get(key) ?? null, setItem: (key,value) => values.set(key,value), removeItem: key => values.delete(key)};
};
const thread = (id, body = 'Original') => ({
  topic: {id, channel:'main', author:'Lee', kind:'human', title:'Daily log', body, createdAt:12},
  replies: []
});
function panel(sessionStorage = storage(), lookup = () => Response.json({code:'1234cdef'})) {
  const localStorage = storage();
  const window = {addEventListener(name, cb) { this[name] = cb; }};
  const document = {body:new Element('body'), createElement(tag) {
    const node = new Element(tag);
    node.focus = () => { document.activeElement = node; };
    return node;
  }};
  const root = new Element('div');
  const calls = [], changes = [];
  const requests = {
    read: id => Response.json(thread(id)),
    write: () => { throw new Error('Interrupted'); }
  };
  async function fetch(path, options) {
    if (path === '/api/identity') return lookup(JSON.parse(options.body).key);
    if (options.method === 'POST') {
      calls.push({path, post:JSON.parse(options.body)});
      return requests.write();
    }
    if (path === '/api/channels') return Response.json({groups:[{channels:[
      {slug:'main',name:'Main'}, {slug:'help',name:'Help'}
    ]}], limits:{titleMax:140, authorMax:40, bodyMax:5000}});
    if (path.startsWith('/api/channels/')) return Response.json({topics:[thread(1).topic]});
    return requests.read(Number(path.split('/').at(-1)));
  }
  const mount = runInNewContext(source + '\nmountCrew', {
    createIdentityKeyFlow, document, window, Option:Element, localStorage, sessionStorage, fetch, crypto, URL, AbortSignal, AbortController
  });
  const api = mount(root, {onChange: id => changes.push(id)});
  const [nav, , stream, form] = root.children;
  const [title, input, controls, receipt, identity] = form.children;
  const [author, kind, send] = controls.children;
  const write = text => { input.value = text; input.oninput(); };
  const submit = () => form.onsubmit({preventDefault(){}});
  return {api, stream, nav, form, title, input, author, kind, send, receipt, document,
    write, submit, calls, changes, localStorage, requests, identity, window};
}

test('a burst completes the visible snapshot, trails once and yields to navigation', async () => {
  const ui = panel();
  await ui.api.topic(3);
  const requests = [];
  ui.requests.read = () => delay(requests);
  const reading = ui.api.refresh();
  for (let i = 0; i < 60; i++) ui.api.refresh();
  assert.equal(requests.length, 1);
  requests[0].resolve(Response.json(thread(3,'first response')));
  await settle();
  assert.match(ui.stream.textContent, /first response/);
  assert.equal(requests.length, 2);
  requests[1].resolve(Response.json(thread(3,'latest response')));
  await reading;
  assert.match(ui.stream.textContent, /latest response/);
  const stale = ui.api.refresh();
  ui.api.refresh();
  const next = ui.api.topic(4);
  assert.equal(requests.length, 4);
  requests[3].resolve(Response.json(thread(4,'new thread')));
  await next;
  requests[2].resolve(Response.json(thread(3,'stale')));
  await stale;
  assert.equal(requests.length, 4);
  assert.match(ui.stream.textContent, /new thread/);
});

test('Shipyard coalesces SSE bursts, reconciles the reopened forum and clears public data on moderation', async () => {
  const ui = panel();
  await ui.api.topic(3);
  const nodes = new Map();
  const get = id => {
    if (!nodes.has(id)) nodes.set(id,new Element('div'));
    return nodes.get(id);
  };
  get('motion').append(new Element('use'));
  get('connection').classList = {toggle(){}};
  const code = Object.assign(new Element('a'),{pathname:'/code',dataset:{view:'code',layout:'code'}});
  const document = {body:get('body'), getElementById:get, createElement:tag => new Element(tag),
    addEventListener(){}, querySelectorAll:selector => selector === '#modes [data-view]' ? [code] : []};
  let sse;
  class EventSource {
    constructor() { sse = this; }
    addEventListener(name, callback) { this[name] = callback; }
  }
  const world = [], reads = [];
  const snapshot = title => Response.json({events:[{title,topicId:3,createdAt:1}]});
  const script = readFileSync(new URL('../shipyard.js',import.meta.url),'utf8').replace(/^import .*$/gm,'');
  const show = runInNewContext(script + '\nshow', {
    coalesceReads, document, window:{EventSource,addEventListener(){}}, EventSource,
    mountCrew:() => ui.api, createSoundscape:() => ({cue(){}}), fetch:() => delay(world),
    URL,URLSearchParams, location:new URL('http://localhost/code?panel=forum&topic=3'),
    AbortSignal, clearInterval(){}, setInterval(){}, matchMedia:()=>({matches:true})
  });
  sse.onopen();
  world[0].resolve(snapshot('old'));
  world[1].resolve(snapshot('start'));
  await settle();
  ui.requests.read = () => delay(reads);
  for (let n=0; n<50; n++) { sse.topic(); sse.reply(); }
  assert.equal(world.length,3);
  assert.equal(reads.length,1);
  world[2].resolve(snapshot('first snapshot'));
  reads[0].resolve(Response.json(thread(3,'first reply')));
  await settle();
  assert.match(get('stories').textContent,/first snapshot/);
  assert.match(ui.stream.textContent,/first reply/);
  assert.equal(world.length,4);
  assert.equal(reads.length,2);
  world[3].resolve(snapshot('latest snapshot'));
  reads[1].resolve(Response.json(thread(3,'latest reply')));
  await settle();
  assert.match(get('stories').textContent,/latest snapshot/);
  assert.match(ui.stream.textContent,/latest reply/);
  sse.topic();
  sse.moderation();
  assert.doesNotMatch(get('stories').textContent,/latest snapshot/);
  assert.equal(ui.stream.textContent,'');
  world[5].resolve(snapshot('reviewed'));
  world[4].resolve(snapshot('stale'));
  reads[3].resolve(Response.json(thread(3,'reviewed')));
  reads[2].resolve(Response.json(thread(3,'stale')));
  await settle();
  assert.match(get('stories').textContent,/reviewed/);
  assert.match(ui.stream.textContent,/reviewed/);
  show('activity');
  sse.reply();
  world[6].resolve(snapshot('new reply'));
  await settle();
  assert.equal(reads.length,4);
  show('forum');
  assert.equal(ui.stream.textContent,'');
  reads[4].resolve(Response.json(thread(3,'new reply')));
  await settle();
  assert.match(ui.stream.textContent,/new reply/);
});

test('current device code survives a prior success or error even when a key is selected twice', async () => {
  const lookups = [];
  const ui = panel(storage(), () => delay(lookups));
  await ui.api.topic(1);
  const saved = ui.localStorage.getItem('vcu-identity');
  ui.localStorage.setItem('vcu-identity',JSON.stringify({key:'second-key-in-new-tab'}));
  ui.window.storage({key:'vcu-identity'});
  ui.localStorage.setItem('vcu-identity', saved);
  ui.window.storage({key:'vcu-identity'});
  assert.equal(lookups.length,3);
  lookups[2].resolve(Response.json({code:'aabbccdd'}));
  await settle();
  assert.match(ui.identity.textContent,/aabbccdd/);
  lookups[0].resolve(Response.json({code:'deadbeef'}));
  lookups[1].reject(new Error('late lookup error'));
  await settle();
  assert.match(ui.identity.textContent,/aabbccdd/);
  assert.doesNotMatch(ui.identity.textContent,/deadbeef|unavailable/);
});

test('a key changing before its storage event cannot expose a stale code or failure', async () => {
  for (const rejected of [true,false]) {
    const lookups = [];
    const ui = panel(storage(), () => delay(lookups));
    await ui.api.topic(1);
    ui.localStorage.setItem('vcu-identity',JSON.stringify({key:'replacement-device-key'}));
    if (rejected) lookups[0].reject(new Error('offline'));
    else lookups[0].resolve(Response.json({code:'deadbeef'}));
    await settle();
    assert.doesNotMatch(ui.identity.textContent,/deadbeef|unavailable/);
    lookups[1].resolve(Response.json({code:'0123abcd'}));
    await settle();
    assert.match(ui.identity.textContent,/0123abcd/);
    assert.doesNotMatch(ui.form.textContent,/replacement-device-key/);
  }
});

test('an unavailable code can be retried without losing the draft or author key', async () => {
  const keys = [];
  const ui = panel(storage(), key => {
    keys.push(key);
    if (keys.length === 1) throw Error('Offline');
    return Response.json({code:'1234abcd'});
  });
  await ui.api.topic(1);
  ui.write('in progress');
  const retry = ui.identity.querySelector('button');
  assert.equal(retry.hidden, false);
  assert.match(ui.identity.textContent, /unavailable/);
  retry.onclick();
  await settle();
  assert.equal(retry.hidden, true);
  assert.match(ui.identity.textContent, /1234abcd/);
  assert.equal(keys[0], keys[1]);
  assert.equal(ui.input.value,'in progress');
});

test('restoring a page adopts the current Discuss key immediately and rejects invalid code responses', async () => {
  const lookups = [];
  const ui = panel(storage(), () => delay(lookups));
  await ui.api.topic(1);
  lookups[0].resolve(Response.json({code:'deadbeef'}));
  await settle();
  const key = 'changed-while-page-was-away';
  ui.localStorage.setItem('vcu-identity',JSON.stringify({key,name:'Lee',kind:'agent'}));
  ui.window.pageshow();
  ui.window.pageshow();
  assert.equal(lookups.length,2);
  assert.match(ui.identity.textContent,/checking/);
  assert.doesNotMatch(ui.identity.textContent,/deadbeef/);
  ui.write('Hello');
  await ui.submit();
  assert.equal(ui.calls[0].post.key,key);
  assert.equal(ui.calls[0].post.author,'Lee');
  lookups[1].resolve(Response.json({code:'1234abcd'},{status:500}));
  await settle();
  assert.match(ui.identity.textContent,/unavailable/);
  ui.identity.querySelector('button').onclick();
  lookups[2].resolve(Response.json({code:key}));
  await settle();
  assert.match(ui.identity.textContent,/unavailable/);
  assert.ok(!ui.identity.textContent.includes(key));
});

test('bylines distinguish same-name posters and only plain HTTP(S) URLs become links', async () => {
  const ui = panel();
  const words = 'See https://example.org/demo?a=1&b=2, http://example.org/ok. <b>Hello</b> javascript:alert(1) https://user:pass@example.org/';
  const data = thread(1, words);
  data.topic.code = '1234abcd';
  data.replies.push({...data.topic, title:null, id:2, code:'9876fedc'});
  ui.requests.read = () => Response.json(data);
  await ui.api.topic(1);
  const [post,reply] = ui.stream.children;
  assert.match(post.textContent,/Lee1234abcd/);
  assert.match(reply.textContent,/Lee9876fedc/);
  assert.match(post.querySelector('span').querySelector('code').title,/collide.*do not authenticate/);
  const p = post.querySelector('p');
  assert.equal(p.textContent,words);
  const links = p.children.filter(child => child.tag === 'a');
  assert.deepEqual(links.map(link => link.href),['https://example.org/demo?a=1&b=2','http://example.org/ok']);
  assert.ok(links.every(link => link.rel.includes('noopener') && link.rel.includes('noreferrer')));
});

test('reading position and drafts stay with their own thread or new topic across reloads', async () => {
  const session = storage();
  const ui = panel(session);
  await ui.api.home();
  assert.equal(ui.form.hidden, true);
  await ui.stream.children[0].onclick();
  assert.deepEqual(ui.changes, [1]);
  ui.stream.scrollTop = 75;
  ui.write('first reply');
  await ui.api.topic(2);
  assert.equal(ui.input.value,'');
  ui.write('second reply');
  await ui.api.compose('main');
  ui.title.value = 'Announcement';
  ui.write('New topic');
  await ui.api.compose('help');
  assert.equal(ui.title.value, '');
  const restored = panel(session);
  await restored.api.compose('main');
  assert.equal(restored.title.value, 'Announcement');
  assert.equal(restored.input.value, 'New topic');
  await restored.api.topic(1);
  assert.equal(restored.input.value,'first reply');
  assert.equal(restored.stream.scrollTop,75);
  await restored.api.topic(2);
  assert.equal(restored.input.value,'second reply');
  assert.deepEqual(restored.changes, []);
});

test('a same-thread read started before moderation cannot resurrect a hidden post', async () => {
  const ui = panel();
  await ui.api.topic(4);
  ui.write('draft');
  let finish;
  ui.requests.read = () => new Promise(resolve => { finish = resolve; });
  const stale = ui.api.refresh();
  const hidden = thread(4);
  hidden.topic.hidden = {reason:'withheld'};
  ui.requests.read = () => Response.json(hidden);
  const latest = ui.api.refresh({moderation:true});
  assert.equal(ui.stream.textContent, '');
  await latest;
  finish(Response.json(thread(4,'stale')));
  await stale;
  assert.doesNotMatch(ui.stream.textContent, /Original|stale/);
  assert.equal(ui.form.hidden, true);
  assert.equal(ui.send.disabled, true);
  ui.requests.read = () => Response.json(thread(4,'restored'));
  await ui.api.refresh();
  assert.equal(ui.input.value, 'draft');
  assert.equal(ui.send.disabled, false);
});

test('mode changes follow the same point in a post or the bottom of a thread after reflow', async () => {
  const ui = panel();
  await ui.api.topic(2);
  const {stream} = ui;
  const row = stream.children[0];
  row.parentElement = stream;
  stream.getBoundingClientRect = () => ({top:60});
  row.getBoundingClientRect = () => ({top:60 - stream.scrollTop, bottom:60 - stream.scrollTop + stream.scrollHeight,
    height:stream.scrollHeight});
  stream.scrollHeight = 1200;
  stream.scrollTop = 300;
  const wide = ui.api.capturePosition();
  stream.scrollHeight = 800;
  wide();
  assert.equal(stream.scrollTop,200);
  stream.scrollTop = 500;
  const narrow = ui.api.capturePosition();
  stream.scrollHeight = 1200;
  narrow();
  assert.equal(stream.scrollTop,900);
});

test('moderation restores focus to a surviving topic, without stealing focus from another control', async () => {
  const ui = panel();
  await ui.api.home();
  const active = () => {
    const row = ui.stream.children[0];
    row.parentElement = ui.stream;
    ui.document.activeElement = row;
  };
  active();
  const refresh = ui.api.refresh({moderation:true});
  ui.document.activeElement = ui.document.body;
  await refresh;
  assert.equal(ui.document.activeElement,ui.stream.children[0]);
  active();
  const again = ui.api.refresh({moderation:true});
  ui.document.activeElement = ui.nav.children[0];
  await again;
  assert.equal(ui.document.activeElement,ui.nav.children[0]);
});

test('clearing the shared identity does not restore the old device key on the next post', async () => {
  const ui = panel();
  ui.localStorage.setItem('vcu-identity',JSON.stringify({key:'key-before-storage-clear'}));
  await ui.api.topic(3);
  ui.localStorage.removeItem('vcu-identity');
  ui.write('Hello');
  await ui.submit();
  assert.notEqual(ui.calls[0].post.key,'key-before-storage-clear');
});

test('a late send receipt clears only that draft, uses the current Discuss key and cannot double-send', async () => {
  const ui = panel();
  await ui.api.topic(3);
  ui.write('launch');
  ui.author.value = 'Rae';
  ui.kind.value = 'agent';
  ui.localStorage.setItem('vcu-identity',JSON.stringify({key:'new-key-from-another-tab'}));
  let finish;
  ui.requests.write = () => new Promise(resolve => { finish = resolve; });
  const sent = ui.submit();
  await ui.submit();
  assert.deepEqual(ui.calls,[{path:'/api/topics/3/replies',post:{
    author:'Rae',kind:'agent',body:'launch',key:'new-key-from-another-tab'
  }}]);
  await ui.api.topic(5);
  ui.write('belongs to thread 5');
  finish(Response.json({id:60,topicId:3},{status:201}));
  await sent;
  assert.equal(ui.input.value,'belongs to thread 5');
  await ui.api.topic(3);
  assert.equal(ui.input.value,'');
});

test('uncertain sends require a check even across reloads, definitive refusals keep an editable draft', async () => {
  const session = storage();
  const ui = panel(session);
  await ui.api.compose('help');
  ui.title.value = 'Something new';
  ui.write('ready');
  await ui.submit();
  const restored = panel(session);
  await restored.api.compose('help');
  assert.match(restored.receipt.textContent,/uncertain/);
  await restored.submit();
  assert.equal(restored.calls.length,0);
  restored.receipt.querySelector('button').onclick();
  restored.requests.write = () => Response.json({error:'Slow down'},{status:429});
  await restored.submit();
  assert.equal(restored.input.value,'ready');
  assert.equal(restored.send.disabled,false);
  assert.equal(restored.receipt.textContent,'Slow down');
  restored.requests.write = () => Response.json({id:29,channel:'help'},{status:201});
  await restored.submit();
  assert.deepEqual(restored.changes,[29]);
  assert.equal(restored.calls[1].path,'/api/channels/help/topics');
  assert.equal(restored.calls[1].post.title,'Something new');
  assert.equal(restored.input.value,'');
});
