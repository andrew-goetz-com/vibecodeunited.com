import test from 'node:test';
import assert from 'node:assert/strict';
import {SONG, CHORDS, BAR, DURATION, createAnthem} from '../anthem.js';

test('the anthem score is well formed', () => {
  assert.equal(SONG.length, 34);
  assert.equal(DURATION, SONG.length * BAR);
  for (const [i, bar] of SONG.entries()) {
    assert.ok(CHORDS[bar.chord], 'bar ' + i + ' uses a known chord');
    for (const [note, beat, length] of bar.lead || []) {
      assert.ok(note >= 60 && note <= 96, 'bar ' + i + ' melody stays in range');
      assert.ok(beat >= 0 && beat + length <= 4, 'bar ' + i + ' melody fits the bar');
    }
  }
});

test('the drop lands on the seventh bar, where the opening sequence expects it', () => {
  assert.ok(SONG[6].impact && SONG[6].kick);
  assert.ok(Math.abs(6 * BAR - 14.4) < 1e-9);
});

test('without Web Audio the player reports itself unavailable and does nothing', () => {
  const anthem = createAnthem();
  assert.equal(anthem.available, false);
  anthem.play();
  anthem.seek(14);
  assert.equal(anthem.playing, false);
  assert.equal(anthem.progress, 0);
  assert.equal(anthem.currentTime, 0);
});

// Stub only the Web Audio surface used by this score. No wall clock or
// sound device is necessary to test the scheduler and its cleanup.
function audio(t) {
  const timers = new Set(), contexts = [];
  t.mock.method(globalThis, 'setInterval', fn => { timers.add(fn); return fn; });
  t.mock.method(globalThis, 'clearInterval', fn => timers.delete(fn));
  class Context {
    currentTime = 0;
    sampleRate = 100;
    starts = [];
    constructor() { contexts.push(this); }
    async resume() { this.state = 'running'; }
    async suspend() { this.state = 'suspended'; }
    async close() { this.state = 'closed'; }
    async startRendering() { return this.createBuffer(); }
    createBuffer() { return {getChannelData: () => new Float32Array(4)}; }
  }
  const param = {
    setValueAtTime() {}, setTargetAtTime() {},
    linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}
  };
  for (const type of ['Gain', 'Analyser', 'DynamicsCompressor', 'Delay', 'BiquadFilter',
    'Convolver', 'Oscillator', 'BufferSource']) {
    Context.prototype['create' + type] = function () {
      return {
        connect() {}, disconnect() {}, stop() {},
        start: (when, offset) => this.starts.push({when, offset}),
        frequencyBinCount: 128, getByteFrequencyData: data => data.fill(128),
        gain: param, frequency: param, detune: param, Q: param, delayTime: param,
        threshold: param, knee: param, ratio: param, attack: param, release: param
      };
    };
  }
  globalThis.AudioContext = globalThis.OfflineAudioContext = Context;
  t.after(() => { delete globalThis.AudioContext; delete globalThis.OfflineAudioContext; });
  return {contexts, timers};
}

test('seek, pause, mute, and replay stay on the Web Audio timeline', async t => {
  const {contexts, timers} = audio(t);
  const anthem = createAnthem();
  anthem.seek(-1);
  assert.equal(anthem.currentTime, 0);
  anthem.seek(6 * BAR);
  assert.equal(contexts.length, 0);
  assert.ok(await anthem.play());
  const ctx = contexts[0];
  ctx.currentTime = ctx.starts[0].when + .25;
  assert.equal(anthem.currentTime, 6 * BAR + .25);
  anthem.pause();
  assert.equal(ctx.state, 'suspended');
  assert.equal(timers.size, 0);
  anthem.setMuted(true);
  assert.ok(await anthem.toggle());
  assert.ok(anthem.sample() > 0);
  await anthem.seek(7 * BAR + .5);
  assert.equal(ctx.state, 'closed');
  assert.equal(anthem.muted, true);
  const seek = contexts[1];
  assert.equal(seek.starts[0].offset, .5);
  seek.currentTime = seek.starts[0].when + .5;
  assert.equal(anthem.currentTime, 7 * BAR + 1);
  assert.equal(timers.size, 1);
  anthem.stop();
  assert.equal(seek.state, 'closed');
  assert.equal(timers.size, 0);
  assert.equal(anthem.currentTime, 0);
  anthem.seek(DURATION + 1);
  assert.equal(anthem.progress, 1);
  assert.ok(await anthem.play());
  assert.equal(anthem.currentTime, 0);
  anthem.stop();
});

test('a late resume cannot restart stopped audio and rejection falls back silently', async t => {
  const {contexts, timers} = audio(t);
  const anthem = createAnthem();
  const pending = anthem.play();
  anthem.stop();
  assert.equal(await pending, false);
  assert.equal(contexts[0].state, 'closed');
  globalThis.AudioContext.prototype.resume = async () => { throw Error('Playback denied'); };
  assert.equal(await anthem.play(), false);
  assert.equal(anthem.playing, false);
  assert.equal(anthem.available, false);
  assert.equal(contexts[1].state, 'closed');
  assert.equal(timers.size, 0);
});
