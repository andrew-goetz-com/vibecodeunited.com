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

  await t.test('the anthem recording plays locally after an explicit choice', async () => {
    assert.doesNotMatch(html, /suno\.com|<(audio|iframe|embed)\b|\bautoplay\b|src="https?:/i);
    assert.match(html, /<dialog id="film"/);
    assert.match(html, /id="enter"/);
    assert.match(html, /Open silently/);
    assert.match(html, /Skip experience/);
    assert.match(html, /vcu-seen/);
    assert.match(html, /prefers-reduced-motion/);
    assert.match(html, /Respect copyright and terms of service/);
    assert.match(html, /No Skynet/);
    for (const file of ['anthem.mp3','assets/threshold.mp3','ASSETS.md','AGENTS.md']) {
      assert.equal((await fetch(base+'/'+file)).status, 404, file);
    }
  });

  await t.test('local art, font, license and script are available', async () => {
    const types = { 'door.webp':'image/webp', 'knight.webp':'image/webp', 'agents.webp':'image/webp',
      'dm-sans.woff2':'font/woff2', 'dm-sans-LICENSE.txt':'text/plain', 'github.svg':'image/svg+xml',
      'Through_the_Threshold.wav':'audio/wav' };
    for (const [file, type] of Object.entries(types)) {
      const res = await fetch(base + '/assets/' + file, {method:'HEAD'});
      assert.equal(res.status, 200, file);
      assert.equal(res.headers.get('content-type').split(';')[0], type);
      assert.ok(Number(res.headers.get('content-length')) > 0);
    }
    for (const file of ['app.js','portal.js','anthem.js']) {
      assert.match((await fetch(base+'/'+file)).headers.get('content-type'), /^text\/javascript/);
    }
  });

  await t.test('the anthem WAV streams by byte range', async () => {
    const res = await fetch(base + '/assets/Through_the_Threshold.wav',
      {headers: {Range: 'bytes=0-99'}});
    assert.equal(res.status, 206);
    assert.equal(res.headers.get('content-type'), 'audio/wav');
    assert.match(res.headers.get('content-range'), /^bytes 0-99\/\d+$/);
    assert.equal((await res.arrayBuffer()).byteLength, 100);
    const bad = await fetch(base + '/assets/Through_the_Threshold.wav',
      {headers: {Range: 'bytes=999999999-'}});
    assert.equal(bad.status, 416);
  });

  await t.test('visitors open and cross through separate actions, without a media timeline', async () => {
    const script = await (await fetch(base+'/app.js')).text();
    assert.doesNotMatch(html, /type="range"|Playback position|0:00 \/ 0:14/);
    assert.match(html, /The door is yours to open/);
    assert.match(script, /phase === 'invite' \? openDoor\(anthem.available\) : crossDoor\(\)/);
    assert.match(script, /phase === 'crossing' && now-crossAt >= 850/);
    assert.match(script, /pointermove/);
    assert.match(script, /wheel/);
    assert.doesNotMatch(script, /time = anthem\.currentTime/);
  });
});
