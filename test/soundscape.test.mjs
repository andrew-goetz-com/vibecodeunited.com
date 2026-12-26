import test from 'node:test';
import assert from 'node:assert/strict';
import {createSoundscape} from '../soundscape.js';

test('district effects require opt-in, limit repeated movement and stop all layers on hide', t => {
  const starts = [], pans = [];
  let clock, visibility;
  const node = () => ({connect(target) { return target; }});
  const param = (record = []) => ({
    setValueAtTime(value) { record.push(value); },
    linearRampToValueAtTime(value) { record.push(value); },
    exponentialRampToValueAtTime(value) { assert.ok(value > 0); },
    cancelScheduledValues() {}, setTargetAtTime() {}
  });
  const source = () => ({
    ...node(), frequency:param(),
    start(time) { this.time = time; starts.push(this); },
    stop(time) { this.end = time; }
  });
  class Context {
    constructor() { clock = this; }
    currentTime = 1;
    sampleRate = 8000;
    createBuffer() { return {getChannelData:() => new Float32Array(16)}; }
    createBufferSource = source;
    createOscillator = source;
    createGain() { return {...node(), gain:param()}; }
    createStereoPanner() { return {...node(), pan:param(pans)}; }
    createBiquadFilter() { return {...node(), frequency:param(), Q:{}}; }
    async resume() {}
    async suspend() {}
  }
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  globalThis.window = {AudioContext:Context};
  globalThis.document = {hidden:false, addEventListener(name, fn) { visibility = fn; }};
  const sound = createSoundscape();
  sound.cue('warp');
  assert.equal(clock, undefined);
  assert.ok(sound.enable(true));
  starts.length = 0; // Exclude continuous wind.
  for (const cue of ['warp','gate','dock','glide']) {
    const before = starts.length;
    sound.cue(cue, 2);
    assert.ok(starts.length > before);
  }
  assert.ok(pans.includes(-1) && pans.includes(1) && pans.every(value => Math.abs(value) <= 1));
  const count = starts.length;
  for (let i = 0; i < 120; i++) sound.cue('glide');
  assert.equal(starts.length, count);
  clock.currentTime += .4;
  sound.cue('glide');
  assert.ok(starts.length > count);
  assert.ok(starts.every(layer => layer.end > layer.time));
  document.hidden = true;
  visibility();
  assert.ok(starts.every(layer => layer.end === clock.currentTime));
  starts.length = 0;
  sound.cue('warp');
  assert.equal(starts.length, 0);
});
