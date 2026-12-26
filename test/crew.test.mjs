import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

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

const source = readFileSync(new URL('../crew.js',import.meta.url),'utf8').replace('export function mountCrew','function mountCrew');
const storage = () => {
  const values = new Map();
  return {getItem: key => values.get(key) ?? null, setItem: (key,value) => values.set(key,value), removeItem: key => values.delete(key)};
};
const thread = (id, body = 'Original') => ({
  topic: {id, channel:'main', author:'Lee', kind:'human', title:'Daily log', body, createdAt:12},
  replies: []
});
function panel(sessionStorage = storage()) {
  const localStorage = storage();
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
    document, window:{addEventListener(){}}, Option:Element, localStorage, sessionStorage, fetch, crypto, AbortSignal
  });
  const api = mount(root, {onChange: id => changes.push(id)});
  const [nav, , stream, form] = root.children;
  const [title, input, controls, receipt] = form.children;
  const [author, kind, send] = controls.children;
  const write = text => { input.value = text; input.oninput(); };
  const submit = () => form.onsubmit({preventDefault(){}});
  return {api, stream, nav, form, title, input, author, kind, send, receipt, document,
    write, submit, calls, changes, localStorage, requests};
}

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
