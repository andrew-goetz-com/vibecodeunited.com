import test from 'node:test';
import assert from 'node:assert/strict';
import {TITLE, SRC, DURATION, INTRO_SECONDS, createAnthem} from '../anthem.js';

test('the anthem is the Through the Threshold recording', () => {
  assert.equal(TITLE, 'Through the Threshold');
  assert.equal(SRC, '/assets/Through_the_Threshold.wav');
  assert.equal(DURATION, 90);
  assert.equal(INTRO_SECONDS, 14.4);
});

test('without an Audio constructor the player reports itself unavailable', async () => {
  const anthem = createAnthem();
  assert.equal(anthem.available, false);
  assert.equal(await anthem.play(), false);
  anthem.seek(14);
  assert.equal(anthem.playing, false);
  assert.equal(anthem.progress, 0);
  assert.equal(anthem.currentTime, 0);
});

// Stub only the media-element surface the player uses.
function audio(t, {fail = false} = {}) {
  const made = [];
  globalThis.Audio = class {
    paused = true;
    ended = false;
    currentTime = 0;
    muted = false;
    listeners = {};
    constructor(src) { this.src = src; made.push(this); }
    addEventListener(event, fn) { this.listeners[event] = fn; }
    async play() {
      if (fail) throw Error('Playback denied');
      this.paused = false;
      this.listeners.play?.();
    }
    pause() { this.paused = true; this.listeners.pause?.(); }
  };
  t.after(() => { delete globalThis.Audio; });
  return made;
}

test('play, seek, pause, mute, stop and replay follow the recording', async t => {
  const made = audio(t);
  const anthem = createAnthem();
  assert.equal(made[0].src, SRC);
  assert.equal(made[0].preload, 'metadata');
  anthem.seek(-1);
  assert.equal(anthem.currentTime, 0);
  anthem.seek(INTRO_SECONDS);
  assert.ok(await anthem.play());
  assert.equal(anthem.playing, true);
  made[0].currentTime = INTRO_SECONDS + .25;
  assert.equal(anthem.currentTime, INTRO_SECONDS + .25);
  anthem.pause();
  assert.equal(anthem.playing, false);
  anthem.setMuted(true);
  assert.equal(made[0].muted, true);
  assert.ok(await anthem.toggle());
  anthem.seek(DURATION + 1);
  assert.equal(anthem.progress, 1);
  assert.ok(await anthem.play());
  assert.equal(anthem.currentTime, 0);
  anthem.stop();
  assert.equal(anthem.playing, false);
  assert.equal(anthem.currentTime, 0);
});

test('playback rejection falls back silently', async t => {
  audio(t, {fail: true});
  const anthem = createAnthem();
  assert.equal(await anthem.play(), false);
  assert.equal(anthem.playing, false);
  assert.equal(anthem.available, false);
});
