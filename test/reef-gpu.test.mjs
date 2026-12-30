import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {makeServer} from '../server.mjs';

test('Reef links to the GPU experiment and exposes only its browser files', async t => {
  const server = makeServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.address().port;
  const original = await fetch(origin + '/apps/blood-prototype/');
  assert.match(await original.text(), /href="\/apps\/reef-gpu\/"/);
  const url = origin + '/apps/reef-gpu/';
  const lab = await fetch(url);
  assert.equal(lab.status, 200);
  assert.match(await lab.text(), /src="\.\/lab.js"/);
  for (const name of ['lab.js', 'gpu.js']) {
    const response = await fetch(url + name);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^text\/javascript/);
  }
  for (const name of ['check.cjs', 'README.md', '../../.env', '../../server.mjs']) {
    assert.equal((await fetch(url + name)).status, 404);
  }
});
