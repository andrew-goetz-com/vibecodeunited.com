import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

// Exercise the real controller with an in-memory EventSource, DOM and frame timers.
function boot() {
  const elements = new Map(), timers = new Map();
  class Node {
    children = [];
    classList = {toggle(){}, add(){}, remove(){}};
    addEventListener() {}
    contains() { return false; }
    setAttribute(key,value) { this[key] = value; }
    removeAttribute(key) { delete this[key]; }
    toggleAttribute(key,force) { if (force) this.setAttribute(key,""); else this.removeAttribute(key); }
    querySelector(key) { return get(key); }
    append(...items) { this.children.push(...items); }
    replaceChildren(...items) { this.children = items; }
  }
  const html = readFileSync(new URL('../index.html',import.meta.url),'utf8');
  const get = key => {
    if (key.startsWith('#') && !html.includes('id="' + key.slice(1) + '"')) return null;
    if (!elements.has(key)) elements.set(key,new Node());
    return elements.get(key);
  };
  const document = Object.assign(new Node(), {
    documentElement:get('html'),querySelector:get,querySelectorAll:()=>[],
    createElement:()=>new Node(),createElementNS:()=>new Node()
  });
  let source, rows = [];
  class EventSource {
    static CLOSED = 2;
    readyState = 0;
    constructor() { source = this; }
    addEventListener(k,fn) { this[k]=fn; }
  }
  const sandbox = {
    document, EventSource, window:Object.assign(new Node(), {EventSource}),
    createSky:()=>({run(){},pulse(){}}), createSoundscape:()=>({cue(){}}),
    matchMedia:()=>new Node(), AbortSignal, setInterval(){},
    setTimeout(fn,ms) { timers.set(fn,ms); return fn; },
    clearTimeout(fn) { timers.delete(fn); },
    fetch:async url => {
      const snapshot = url === '/api/world' ? {events:rows,channels:[]} : {pulls:[]};
      return {ok:true,json:async () => snapshot};
    }
  };
  const script=readFileSync(new URL('../world.js',import.meta.url),'utf8').replace(/^import .*\r?\n/gm,'');
  runInNewContext(script,sandbox);
  return {
    source,
    async receive(cursors) {
      rows=cursors.map(cursor => ({cursor,author:'Guest',channel:'main',topicId:cursor,
        type:'topic',title:'Topic '+cursor,createdAt:cursor}));
      source.onopen();
      const task=[...timers].find(([,ms])=>ms===180)[0];
      timers.delete(task);
      task();
      await new Promise(resolve=>setImmediate(resolve));
    },
    replay:()=>get('#replay').onclick(),
    replaying:()=>[...timers.values()].includes(3100),
    titles:()=>get('#recent').children.map(item=>item.title).filter(Boolean)
  };
}

test('an SSE gap immediately clears replay and rejects an in-flight stale snapshot', async () => {
  const ui=boot();
  await ui.receive([3,2,1]);
  ui.replay();
  assert.ok(ui.replaying());
  const stale=ui.receive([3,2,1]);
  ui.source.onerror();
  assert.equal(ui.replaying(),false);
  assert.deepEqual(ui.titles(),[]);
  await stale;
  assert.deepEqual(ui.titles(),[]);
  await ui.receive([2,1]);
  assert.deepEqual(ui.titles(),['Topic 2','Topic 1']);
});

test('fresh snapshots cancel a replay after moderation even without a higher cursor',async () => {
  for (const remaining of [[3,2],[3,1],[2,1],[]]) {
    const ui=boot();
    await ui.receive([3,2,1]);
    ui.replay();
    assert.deepEqual(ui.titles(),['Topic 1']);
    await ui.receive(remaining);
    assert.equal(ui.replaying(),false);
    assert.deepEqual(ui.titles(),remaining.map(n=>'Topic '+n));
  }
});
