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
    assert.match(html, /Mute sound/);
    assert.match(html, /Skip intro/);
    assert.match(html, /vcu-seen/);
    assert.match(html, /prefers-reduced-motion/);
    assert.match(html, /id="journey-caption-line">The world decides what this project will shape into\./);
    for (const file of ['anthem.mp3','assets/threshold.mp3','ASSETS.md','AGENTS.md']) {
      assert.equal((await fetch(base+'/'+file)).status, 404, file);
    }
  });

  await t.test('local art, font, license and script are available', async () => {
    const types = { 'door.webp':'image/webp', 'knight.webp':'image/webp', 'agents.webp':'image/webp',
      'dm-sans.woff2':'font/woff2', 'dm-sans-LICENSE.txt':'text/plain', 'github.svg':'image/svg+xml',
      'Through_the_Threshold.wav':'audio/wav', 'Vibe_Code_United-anthem.mp3':'audio/mpeg' };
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

  await t.test('one entrance starts the continuous cinematic, no playback controls', async () => {
    const script = await (await fetch(base+'/app.js')).text();
    assert.doesNotMatch(html, /type="range"|Playback position|0:00 \/ 0:14|Step through/);
    assert.match(html, /Enter VibeCodeUnited/);
    assert.match(script, /enter.addEventListener\('click', beginJourney\)/);
    assert.match(script, /elapsed >= INTRO_SECONDS/);
    assert.match(script, /pointermove/);
    assert.doesNotMatch(script, /wheel|ArrowUp/);
  });

  await t.test('the opening flight dives into the shipyard world', async () => {
    const script = await (await fetch(base+'/app.js')).text();
    assert.match(script, /const dive = ease\(12\.4,INTRO_SECONDS,t\)/);
    assert.match(script, /sessionStorage\.setItem\('vcu-arriving', '1'\)/);
    assert.match(script, /location\.assign\('\/shipyard'\)/);
    assert.match(script, /'prefetch','\/shipyard'/);
    const yard = await (await fetch(base+'/shipyard.js')).text();
    assert.match(yard, /vcu-arriving/);
    assert.match(yard, /classList\.add\('arriving'\)/);
    const css = await (await fetch(base+'/shipyard.css')).text();
    assert.match(css, /body\.arriving #vista\{animation:descend/);
    assert.match(css, /prefers-reduced-motion:reduce/);
    assert.match(script, /pageshow/);
    assert.match(script, /vcu-anthem/);
    assert.match(yard, /Through_the_Threshold\.wav/);
    // World entry crossfades the opening anthem into the Suno track,
    // with the sound button as the explicit resume if autoplay denies.
    assert.match(yard, /Vibe_Code_United-anthem\.mp3/);
    assert.match(yard, /function runFade\(\)/);
    assert.match(yard, /Math\.cos\(angle\)/);
    assert.match(yard, /Math\.sin\(angle\)/);
    assert.match(yard, /prefers-reduced-motion|reduced\.matches \? 1\.5 : 6/);
    const mp3 = await fetch(base + '/assets/Vibe_Code_United-anthem.mp3',
      {headers: {Range: 'bytes=0-99'}});
    assert.equal(mp3.status, 206);
    assert.equal(mp3.headers.get('content-type'), 'audio/mpeg');
    assert.equal((await mp3.arrayBuffer()).byteLength, 100);
  });
});
