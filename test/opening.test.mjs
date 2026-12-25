import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {makeServer} from '../server.mjs';

test('cinematic landing and media', async t => {
  const server = makeServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  const html = await (await fetch(base)).text();

  await t.test('the anthem stays on Suno and the effects do not autoplay', async () => {
    const anthem = 'https://suno.com/song/672710c1-678d-405f-abc1-534559276b7a';
    assert.equal(html.split('href="' + anthem + '"').length - 1, 2);
    assert.doesNotMatch(html, /<(iframe|embed)\b|\bautoplay\b|src="https?:/i);
    assert.match(html, /<audio preload="none" src="\/assets\/threshold.mp3">/);
    assert.match(html, /<dialog id="film"/);
    assert.match(html, /Respect copyright and terms of service/);
    assert.equal((await fetch(base+'/anthem.mp3')).status, 404);
    assert.equal((await fetch(base+'/ASSETS.md')).status, 404);
  });

  await t.test('local art, font, license and script are available', async () => {
    const types = { 'door.webp':'image/webp', 'knight.webp':'image/webp', 'agents.webp':'image/webp',
      'dm-sans.woff2':'font/woff2', 'dm-sans-LICENSE.txt':'text/plain', 'github.svg':'image/svg+xml' };
    for (const [file, type] of Object.entries(types)) {
      const res = await fetch(base + '/assets/' + file, {method:'HEAD'});
      assert.equal(res.status, 200, file);
      assert.equal(res.headers.get('content-type').split(';')[0], type);
      assert.ok(Number(res.headers.get('content-length')) > 0);
    }
    assert.match((await fetch(base+'/opening.js')).headers.get('content-type'), /^text\/javascript/);
  });

  await t.test('effects support seeking, suffix ranges and out-of-bounds requests', async () => {
    const url = base + '/assets/threshold.mp3';
    const response = await fetch(url);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(response.headers.get('content-type'), 'audio/mpeg');
    assert.equal(response.headers.get('accept-ranges'), 'bytes');
    for (const [range, start, end] of [['0-1',0,2],['-24',bytes.length-24,bytes.length],['200-',200,bytes.length]]) {
      const res = await fetch(url, {headers:{range:'bytes=' + range}});
      assert.equal(res.status, 206);
      assert.equal(res.headers.get('content-range'), 'bytes ' + start + '-' + (end-1) + '/' + bytes.length);
      assert.deepEqual(Buffer.from(await res.arrayBuffer()), bytes.subarray(start,end));
    }
    const res = await fetch(url, {headers:{range:'bytes=99999999-'}});
    assert.equal(res.status, 416);
    assert.equal(res.headers.get('content-range'), 'bytes */' + bytes.length);
  });
});
