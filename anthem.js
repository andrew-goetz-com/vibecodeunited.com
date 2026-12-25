// "The Open Door" — the VibeCodeUnited anthem.
//
// An original piece written as code. There is no audio file: the browser synthesises
// it live with the Web Audio API. It is MIT licensed like the rest of this repository,
// so anyone may play it, change it, or send a pull request with a better chorus.
//
// D major, 100 BPM, 34 bars. The first six bars score the opening sequence, and the
// drop on bar seven is the moment the door opens (see T_END in app.js).

export const TITLE = 'The Open Door';
export const BPM = 100;
export const BEAT = 60 / BPM;
export const BAR = BEAT * 4;
const STEP = BEAT / 4;
const mtof = m => 440 * 2 ** ((m - 69) / 12);

// Chords as MIDI notes: pad voicing, arpeggio tones, bass root.
export const CHORDS = {
  D: {pad: [50, 57, 62, 66], arp: [62, 66, 69, 74], bass: 38},
  A: {pad: [45, 57, 61, 64], arp: [61, 64, 69, 73], bass: 33},
  Bm: {pad: [47, 59, 62, 66], arp: [62, 66, 71, 74], bass: 35},
  G: {pad: [43, 55, 59, 62], arp: [62, 67, 71, 74], bass: 31}
};
const ARP = [0, 1, 2, 3, 2, 1, 2, 3, 0, 1, 2, 3, 2, 3, 2, 1];

// Melody phrases, one per bar: [MIDI note, start beat, length in beats].
const THEME = [
  [[78, 0, 1.5], [81, 1.5, .5], [81, 2, 2]],
  [[76, 0, 1.5], [78, 1.5, .5], [76, 2, 2]],
  [[74, 0, 1.5], [78, 1.5, .5], [83, 2, 1.5], [81, 3.5, .5]],
  [[79, 0, 2], [78, 2, 1], [76, 3, 1]],
  [[78, 0, 1], [81, 1, 1], [86, 2, 2]],
  [[85, 0, 1.5], [81, 1.5, .5], [76, 2, 2]],
  [[74, 0, 1], [78, 1, 1], [83, 2, 2]],
  [[81, 0, 1], [79, 1, 1], [78, 2, 1], [76, 3, 1]]
];
const BRIDGE = [
  [[78, 0, 2], [74, 2, 2]],
  [[79, 0, 2], [83, 2, 2]],
  [[81, 0, 3], [78, 3, 1]],
  [[76, 0, 2], [73, 2, 1], [76, 3, 1]]
];

function compose() {
  const song = [
    // The dark, then the door.
    {chord: 'D', drone: 1},
    {chord: 'D', drone: 1, pad: .3, cutoff: 420},
    {chord: 'Bm', pad: .5, cutoff: 620, arp: .16, every: 4},
    {chord: 'G', pad: .62, cutoff: 850, arp: .26, every: 2},
    {chord: 'D', pad: .78, cutoff: 1200, arp: .42, hold: 1},
    {chord: 'A', pad: .92, cutoff: 1700, arp: .55, hold: 1, riser: 1, roll: 1}
  ];
  const full = {pad: .8, cutoff: 2100, arp: .5, bass: 1, kick: 1};
  // Theme.
  ['D', 'A', 'Bm', 'G', 'D', 'A', 'Bm', 'G'].forEach((chord, i) =>
    song.push({...full, chord, impact: i === 0, lead: THEME[i], hat: i < 4 ? 0 : .5, clap: i >= 4}));
  // Bridge: four bars of breath, four of lift.
  ['Bm', 'G', 'D', 'A'].forEach((chord, i) =>
    song.push({chord, pad: .7, cutoff: 1300 + i * 250, arp: .45, hold: 1, hat: i >= 2 ? .3 : 0, riser: i === 3, roll: i === 3}));
  ['Bm', 'G', 'D', 'A'].forEach((chord, i) =>
    song.push({...full, chord, impact: i === 0, lead: BRIDGE[i], hat: .5, clap: 1}));
  // Theme again, everyone in.
  ['D', 'A', 'Bm', 'G', 'D', 'A', 'Bm', 'G'].forEach((chord, i) =>
    song.push({...full, chord, cutoff: 2600, impact: i === 0, lead: THEME[i], octave: 1, hat: .6, clap: 1}));
  // The door stays open.
  [.7, .5, .35, .2].forEach((pad, i) =>
    song.push({chord: 'D', pad, cutoff: 1500 - i * 300, arp: .3 - i * .07, every: i < 2 ? 2 : 4, hold: i === 0, impact: i === 0}));
  return song;
}
export const SONG = compose();
export const DURATION = SONG.length * BAR;

function noiseBuffer(ctx) {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}
function impulse(ctx) {
  const length = Math.floor(ctx.sampleRate * 2.2);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 2.6;
  }
  return buffer;
}

export function buildGraph(ctx) {
  const node = (make, set) => { const n = make(); if (set) set(n); return n; };
  const gain = value => node(() => ctx.createGain(), n => { n.gain.value = value; });
  const master = gain(.8);
  const comp = node(() => ctx.createDynamicsCompressor(), n => {
    n.threshold.value = -16; n.knee.value = 12; n.ratio.value = 5; n.attack.value = .004; n.release.value = .18;
  });
  const out = gain(1);
  master.connect(comp);
  comp.connect(out);
  const rev = node(() => ctx.createConvolver(), n => { n.buffer = impulse(ctx); });
  const revOut = gain(.5);
  rev.connect(revOut);
  revOut.connect(master);
  const delay = node(() => ctx.createDelay(1), n => { n.delayTime.value = BEAT * .75; });
  const feedback = gain(.36);
  const tone = node(() => ctx.createBiquadFilter(), n => { n.type = 'lowpass'; n.frequency.value = 2400; });
  delay.connect(tone);
  tone.connect(feedback);
  feedback.connect(delay);
  tone.connect(master);
  // Pads and bass pass through `duck`, which dips on every kick.
  const duck = gain(1);
  duck.connect(master);
  return {ctx, master, out, rev, delay, duck, noise: noiseBuffer(ctx)};
}

function voice(g, {dry = 0, rev = 0, delay = 0, duck = 0}) {
  const input = g.ctx.createGain();
  const route = (amount, target) => {
    if (!amount) return;
    const send = g.ctx.createGain();
    send.gain.value = amount;
    input.connect(send);
    send.connect(target);
  };
  route(dry, g.master);
  route(rev, g.rev);
  route(delay, g.delay);
  route(duck, g.duck);
  return input;
}
function osc(g, type, freq, t, stop, detune = 0) {
  const o = g.ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  o.detune.setValueAtTime(detune, t);
  o.start(t);
  o.stop(stop);
  return o;
}
function noise(g, t, stop) {
  const source = g.ctx.createBufferSource();
  source.buffer = g.noise;
  source.loop = true;
  source.start(t, Math.random());
  source.stop(stop);
  return source;
}
function filter(g, type, freq, q = .7) {
  const f = g.ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  return f;
}
// Swell: rise, hold, fall.
function swell(param, t, attack, peak, hold, release) {
  param.setValueAtTime(0, t);
  param.linearRampToValueAtTime(peak, t + attack);
  param.setValueAtTime(peak, t + Math.max(attack, hold));
  param.linearRampToValueAtTime(0, t + Math.max(attack, hold) + release);
}
// Pluck: instant on, exponential off.
function pluck(param, t, peak, decay) {
  param.setValueAtTime(0, t);
  param.linearRampToValueAtTime(peak, t + .004);
  param.exponentialRampToValueAtTime(.0001, t + decay);
}

function pad(g, notes, t, level, cutoff) {
  const end = t + BAR + 1.3;
  const lp = filter(g, 'lowpass', cutoff);
  lp.frequency.setValueAtTime(cutoff * .7, t);
  lp.frequency.linearRampToValueAtTime(cutoff, t + BAR * .6);
  const amp = g.ctx.createGain();
  swell(amp.gain, t, .5, level * .13, BAR, 1.2);
  notes.forEach((note, i) => osc(g, 'sawtooth', mtof(note), t, end, i % 2 ? 9 : -9).connect(lp));
  lp.connect(amp);
  amp.connect(voice(g, {duck: 1, rev: .5}));
}
function bass(g, note, t, length, level = .42) {
  const amp = g.ctx.createGain();
  swell(amp.gain, t, .008, level, length * .7, length * .3);
  const lp = filter(g, 'lowpass', 320);
  osc(g, 'sine', mtof(note), t, t + length + .1).connect(amp);
  osc(g, 'sawtooth', mtof(note + 12), t, t + length + .1).connect(lp);
  const grit = g.ctx.createGain();
  grit.gain.value = .3;
  lp.connect(grit);
  grit.connect(amp);
  amp.connect(voice(g, {duck: 1}));
}
function kick(g, t) {
  const o = osc(g, 'sine', 130, t, t + .5);
  o.frequency.exponentialRampToValueAtTime(44, t + .13);
  const amp = g.ctx.createGain();
  pluck(amp.gain, t, .95, .42);
  o.connect(amp);
  amp.connect(voice(g, {dry: 1}));
  g.duck.gain.setValueAtTime(.42, t);
  g.duck.gain.linearRampToValueAtTime(1, t + .32);
}
function hat(g, t, level) {
  const amp = g.ctx.createGain();
  pluck(amp.gain, t, level * .11, .05);
  const hp = filter(g, 'highpass', 7500);
  noise(g, t, t + .08).connect(hp);
  hp.connect(amp);
  amp.connect(voice(g, {dry: 1}));
}
function clap(g, t, level = 1) {
  const amp = g.ctx.createGain();
  pluck(amp.gain, t, level * .26, .19);
  const bp = filter(g, 'bandpass', 1700, .9);
  noise(g, t, t + .25).connect(bp);
  bp.connect(amp);
  amp.connect(voice(g, {dry: 1, rev: .45}));
}
function arp(g, note, t, level) {
  const amp = g.ctx.createGain();
  pluck(amp.gain, t, level * .15, .26);
  const lp = filter(g, 'lowpass', 3400, 1.5);
  lp.frequency.setValueAtTime(3400, t);
  lp.frequency.exponentialRampToValueAtTime(700, t + .24);
  osc(g, 'triangle', mtof(note), t, t + .3).connect(lp);
  const edge = g.ctx.createGain();
  edge.gain.value = .3;
  osc(g, 'sawtooth', mtof(note), t, t + .3, 6).connect(edge);
  edge.connect(lp);
  lp.connect(amp);
  amp.connect(voice(g, {dry: 1, delay: .5, rev: .3}));
}
function lead(g, note, t, length, level) {
  const end = t + length + .35;
  const amp = g.ctx.createGain();
  swell(amp.gain, t, .03, level * .085, length, .3);
  const lp = filter(g, 'lowpass', 2800, 1);
  const lfo = osc(g, 'sine', 5.4, t, end);
  const depth = g.ctx.createGain();
  depth.gain.setValueAtTime(0, t);
  depth.gain.linearRampToValueAtTime(9, t + Math.min(length, .6));
  lfo.connect(depth);
  for (const detune of [-6, 6]) {
    const o = osc(g, 'sawtooth', mtof(note), t, end, detune);
    depth.connect(o.detune);
    o.connect(lp);
  }
  osc(g, 'sine', mtof(note - 12), t, end).connect(lp);
  lp.connect(amp);
  amp.connect(voice(g, {dry: 1, rev: .55, delay: .3}));
}
function riser(g, t, length) {
  const amp = g.ctx.createGain();
  amp.gain.setValueAtTime(0, t);
  amp.gain.linearRampToValueAtTime(.3, t + length);
  amp.gain.linearRampToValueAtTime(0, t + length + .05);
  const bp = filter(g, 'bandpass', 400, 1.2);
  bp.frequency.setValueAtTime(400, t);
  bp.frequency.exponentialRampToValueAtTime(9000, t + length);
  noise(g, t, t + length + .1).connect(bp);
  bp.connect(amp);
  amp.connect(voice(g, {dry: 1, rev: .4}));
}
function impact(g, t) {
  const boom = osc(g, 'sine', 72, t, t + 2.2);
  boom.frequency.exponentialRampToValueAtTime(28, t + 1.2);
  const low = g.ctx.createGain();
  pluck(low.gain, t, .8, 2);
  boom.connect(low);
  low.connect(voice(g, {dry: 1}));
  const crash = g.ctx.createGain();
  pluck(crash.gain, t, .3, 2.4);
  const hp = filter(g, 'highpass', 3200);
  noise(g, t, t + 2.5).connect(hp);
  hp.connect(crash);
  crash.connect(voice(g, {dry: .6, rev: .8}));
}
function drone(g, t) {
  const amp = g.ctx.createGain();
  swell(amp.gain, t, 1.6, .065, BAR, 1.4);
  osc(g, 'sine', mtof(38), t, t + BAR + 3.1).connect(amp);
  osc(g, 'sine', mtof(26), t, t + BAR + 3.1).connect(amp);
  amp.connect(voice(g, {dry: 1, rev: .4}));
  const air = g.ctx.createGain();
  swell(air.gain, t, 2, .012, BAR, 1.4);
  osc(g, 'sine', mtof(93), t, t + BAR + 3.5).connect(air);
  osc(g, 'sine', mtof(98), t, t + BAR + 3.5, 7).connect(air);
  air.connect(voice(g, {rev: 1}));
}

export function scheduleBar(g, bar, t) {
  const chord = CHORDS[bar.chord];
  if (bar.drone) drone(g, t);
  if (bar.impact) impact(g, t);
  if (bar.pad) pad(g, chord.pad, t, bar.pad, bar.cutoff || 1500);
  if (bar.hold) bass(g, chord.bass, t, BAR, .15);
  if (bar.riser) riser(g, t, BAR);
  for (let step = 0; step < 16; step++) {
    const at = t + step * STEP;
    if (bar.arp && step % (bar.every || 1) === 0) arp(g, chord.arp[ARP[step]], at, bar.arp);
    if (bar.kick && step % 4 === 0) kick(g, at);
    if (bar.bass && step % 2 === 0) bass(g, chord.bass + (step === 14 ? 12 : 0), at, STEP * 1.8);
    if (bar.hat && step % 4 === 2) hat(g, at, bar.hat);
    if (bar.hat && step % 2 === 1) hat(g, at, bar.hat * .35);
    if (bar.clap && step % 8 === 4) clap(g, at);
    if (bar.roll && step >= 8) clap(g, at, .25 + (step - 8) * .09);
  }
  for (const [note, beat, length] of bar.lead || []) {
    lead(g, note, t + beat * BEAT, length * BEAT, 1);
    if (bar.octave) lead(g, note + 12, t + beat * BEAT, length * BEAT, .35);
  }
}

// The player. Same shape whether or not the browser can make sound.
export function createAnthem() {
  const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
  const OfflineCtx = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  const listeners = new Set();
  const emit = () => listeners.forEach(fn => fn());
  let ctx, analyser, output, data, timer, render, t0, attempt;
  let position = 0, level = 0, next = 0, graph;
  let playing = false, muted = false, available = Boolean(AudioCtx);

  // The same clock schedules every bar and drives the film. Hold the requested
  // frame during resume, pre-roll or a mid-bar seek.
  const time = () => playing && t0 != null
    ? Math.min(DURATION, Math.max(position, ctx.currentTime - t0))
    : position;

  function release() {
    clearInterval(timer);
    output?.disconnect();
    if (ctx && ctx.state !== 'closed') ctx.close?.()?.catch(() => {});
    attempt = graph = ctx = analyser = output = data = t0 = undefined;
    level = 0;
    playing = false;
  }

  function pump() {
    // Let the last chord decay, then release the graph and its delay loop.
    if (ctx.currentTime >= t0 + DURATION + 3) {
      position = DURATION;
      release();
      emit();
      return;
    }
    while (next < SONG.length && t0 + next * BAR < ctx.currentTime + 2.6) {
      scheduleBar(graph, SONG[next], Math.max(0, t0 + next * BAR));
      next++;
    }
  }

  // Web Audio cannot start an oscillator in the past. Only a mid-bar seek
  // needs a buffer: render that single bar with its release, start it at the
  // precise sample offset, then continue live on the next downbeat. Scrubbing
  // reuses the same render and never queues a backlog of old positions.
  async function partialBar(id, index) {
    if (render && render.index !== index) await render.buffer.catch(() => {});
    if (attempt !== id) return;
    if (render?.index !== index) {
      const rate = ctx.sampleRate;
      const offline = new OfflineCtx(2, Math.ceil((BAR + 3) * rate), rate);
      const bar = buildGraph(offline);
      bar.out.connect(offline.destination);
      scheduleBar(bar, SONG[index], 0);
      render = {index, buffer: offline.startRendering()};
    }
    return render.buffer;
  }

  async function play() {
    if (!available || playing) return playing;
    if (position >= DURATION) { release(); position = 0; }
    const id = attempt = Symbol();
    try {
      ctx ??= new AudioCtx();
      // Invoke resume within the user gesture, before any asynchronous work.
      const resumed = ctx.resume();
      playing = true;
      emit();
      await resumed;
      if (attempt !== id) return false;
      if (!graph) {
        next = Math.floor(position / BAR + 1e-9);
        const offset = position - next * BAR;
        const partial = offset > 1e-6 ? await partialBar(id, next) : null;
        if (attempt !== id) return false;
        graph = buildGraph(ctx);
        analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = .78;
        data = new Uint8Array(analyser.frequencyBinCount);
        output = ctx.createGain();
        output.gain.value = muted ? 0 : 1;
        graph.out.connect(analyser);
        analyser.connect(output);
        output.connect(ctx.destination);
        const start = ctx.currentTime + .06;
        t0 = start - position;
        if (partial) {
          const source = ctx.createBufferSource();
          source.buffer = partial;
          source.connect(analyser);
          source.start(start, offset);
          next++;
        }
      }
      pump();
      timer = setInterval(pump, 150);
      return true;
    } catch {
      if (attempt === id) {
        release();
        available = false;
        emit();
      }
      return false;
    }
  }

  function pause() {
    if (!playing) return;
    position = time();
    playing = false;
    attempt = undefined;
    clearInterval(timer);
    if (!graph) release();
    else {
      const owner = ctx;
      owner.suspend().catch(() => { if (owner === ctx && !playing) release(); });
    }
    emit();
  }
  return {
    title: TITLE,
    duration: DURATION,
    get available() { return available; },
    onChange: fn => listeners.add(fn),
    get playing() { return playing; },
    get currentTime() { return time(); },
    get progress() { return time() / DURATION; },
    get muted() { return muted; },
    setMuted(value) {
      muted = Boolean(value);
      if (output) output.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, .005);
      emit();
    },
    play,
    pause,
    toggle() { return playing ? pause() : play(); },
    seek(seconds) {
      if (!available || !Number.isFinite(seconds)) return;
      const resume = playing;
      release();
      position = Math.max(0, Math.min(seconds, DURATION));
      if (resume && position < DURATION) return play();
      emit();
    },
    stop() {
      release();
      render = undefined;
      position = 0;
      emit();
    },
    // Fills `bands` with 0..1 values and returns the smoothed low-end energy.
    sample(bands) {
      if (!playing || !analyser) { level *= .92; if (bands) bands.fill(0); return level; }
      analyser.getByteFrequencyData(data);
      let low = 0;
      for (let i = 0; i < 4; i++) low += data[i];
      low /= 4 * 255;
      level = Math.max(level * .9, low * low);
      if (bands) for (let b = 0; b < bands.length; b++) {
        const from = Math.min(data.length - 1, Math.floor(b * b * 2.2));
        const to = Math.min(data.length, from + 3 + b * 2);
        let sum = 0;
        for (let i = from; i < to; i++) sum += data[i];
        bands[b] = sum / ((to - from) * 255);
      }
      return level;
    }
  };
}
