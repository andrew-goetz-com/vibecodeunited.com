import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {gunzipSync} from 'node:zlib';
import {makeServer} from '../server.mjs';
import {walkable} from '../district.js';
import {stations} from '../dock.js';

test('Shipyard serves both modes and only their explicit public files', async t => {
  const server = makeServer().listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const load = route => fetch('http://127.0.0.1:' + server.address().port + route);
  const page = await (await load('/code?panel=forum&topic=1')).text();
  assert.equal(page,await (await load('/shipyard')).text());
  assert.equal(page,await (await load('/build')).text());
  assert.match(await (await load('/')).text(),/href="\/build"/);
  assert.doesNotMatch(page,/src="[^"]*(?:harbor-|district|gpu|dock)/);
  for (const path of ['shipyard','crew','bench','district','gpu','dock']) {
    const response = await load('/'+path+'.js');
    assert.equal(response.status,200);
    assert.match(response.headers.get('content-type'),/^text\/javascript/);
    if (['shipyard','crew','bench'].includes(path)) {
      assert.doesNotMatch(await response.text(),/^import .*from ['"].*(?:gpu|dock|district)\.js/m);
      assert.match((await load('/'+path+'.css')).headers.get('content-type'),/^text\/css/);
    }
  }
  for (const path of ['sky','view']) {
    const art=await load('/assets/harbor-'+path+'.webp');
    assert.equal(art.headers.get('content-type'),'image/webp');
    assert.equal(Buffer.from(await art.arrayBuffer()).toString('ascii',8,12),'WEBP');
  }
  const ring=await load('/assets/harbor-ring.bin.gz');
  assert.equal(ring.headers.get('content-type'),'application/gzip');
  assert.equal(ring.headers.get('content-encoding'),null);
  const data=gunzipSync(await ring.arrayBuffer());
  const vertices=new Float32Array(data.buffer,data.byteOffset,data.length/4);
  assert.equal(vertices.length,419760);
  assert.ok(vertices.every(Number.isFinite));
  for (const route of ['/art/harbor/astrolabe.sculta','/art/harbor/pack.py','/assets/harbor-ring.bin',
    '/shipyard.html','/data/discussion.db','/.git/config','/.env','/test/shipyard.test.mjs']) {
    assert.equal((await load(route)).status,404,route);
  }
});

test('movement stays on the deck and every terminal can be approached', () => {
  assert.ok(walkable(0,4.8));
  assert.ok(!walkable(0,7));
  assert.ok(!walkable(-8,0));
  for (const [name,[x,,z]] of Object.entries(stations)) {
    assert.ok(!walkable(x,z));
    const step = name==='activity' ? 2.4 : 1.8;
    assert.ok(walkable(x,z+step),name);
  }
});
