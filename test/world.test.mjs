import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {makeServer} from '../server.mjs';
import {createSoundscape} from '../soundscape.js';
import {createSky} from '../sky.js';

test('world assets and read-only API are served, internals and private files stay private', async t => {
  let calls = 0;
  const snapshot = {updatedAt:123,stale:false,pulls:[{number:5,title:'Test',state:'open',updatedAt:107}]};
  const server = makeServer({projectFeed:async () => { calls++; return snapshot; }}).listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const get = (path,options) => fetch('http://127.0.0.1:' + server.address().port + path, options);
  const html = await (await get('/')).text();
  for (const script of ['world','sky','soundscape']) {
    const response = await get('/' + script + '.js');
    assert.equal(response.status,200);
    assert.match(response.headers.get('content-type'),/^text\/javascript/);
  }
  for (const name of ['lab','forum','yard']) assert.ok(html.includes('data-zone="' + name + '"'));
  for (const id of ['enter','watch','close-film','ambience','motion','clear','inspector','replay','expand']) {
    assert.ok(html.includes('id="' + id + '"'));
  }
  const art = await get('/assets/world.webp');
  assert.equal(art.headers.get('content-type'),'image/webp');
  assert.equal(Buffer.from(await art.arrayBuffer()).toString('ascii',8,12),'WEBP');
  for (const path of ['/project-feed.mjs','/data/discussion.db','/.env','/assets/../server.mjs','/test/world.test.mjs']) {
    assert.equal((await get(path)).status,404);
  }
  assert.equal((await get('/api/project-feed',{method:'POST'})).status,405);
  assert.equal(calls,0);
  const feed = await get('/api/project-feed');
  assert.equal(feed.headers.get('cache-control'),'no-store');
  assert.deepEqual(await feed.json(),snapshot);
  assert.equal(calls,1);
  const spec = await (await get('/openapi.json')).json();
  assert.ok(spec.paths['/api/project-feed'].get);
});

test('world sound and animation are optional in a browser with no media support', () => {
  const audio = createSoundscape();
  assert.equal(audio.enable(true),false);
  audio.cue('focus');
  const sky = createSky({getContext:()=>null});
  assert.equal(sky.available,false);
  sky.run(true);
  sky.pulse('lab');
});
