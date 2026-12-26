// Each layer sweeps from its initial frequency through a crest and into a tail.
// Hz (start, crest, end), filter Q (0 = sine), attack, duration, gain,
// optional delay and starting pan as a fraction of the destination.
const effects = new Map([
  ['arrival', {cooldown:.22, layers:[[130, 1050, 170, .86, .68, 2.4, .13]]}],
  ['focus', {cooldown:.22, layers:[[350, 1800, 520, 1.5, .14, .63, .105]]}],
  ['post', {cooldown:3, layers:[[1150, 3700, 1750, 5, .03, .24, .085]]}],
  // The rush crosses the stereo field. A pressure drop and a diffuse wake follow.
  ['warp', {cooldown:.45, layers:[
    [190, 3200, 370, .92, .19, .83, .16, 0, -1],
    [86, 195, 49, 0, .13, .69, .037, .055, -.5],
    [6600, 3800, 810, 2.8, .09, 1.12, .063, .185, 0]
  ]}],
  // A scanner flicks upward, with a softer reflection from the far wall.
  ['gate', {cooldown:1.2, layers:[
    [545, 1820, 1140, 0, .048, .21, .019, 0, 1],
    [740, 4900, 1520, 3, .055, .36, .077],
    [1820, 1510, 825, 0, .03, .31, .006, .118, -.8]
  ]}],
  // A sprung latch, low mechanical impact and the brief hiss of a seal.
  ['dock', {cooldown:.16, layers:[
    [4000, 6200, 1400, 1.1, .005, .071, .12],
    [310, 165, 63, 0, .006, .17, .04, .012],
    [1350, 2350, 510, 1.8, .023, .32, .072, .036]
  ]}],
  ['jump', {cooldown:.48, layers:[
    [195, 930, 390, 1.2, .21, .64, .095],
    [155, 460, 700, 0, .14, .49, .014, .09]
  ]}],
  ['land', {cooldown:.28, layers:[
    [170, 88, 41, 0, .009, .18, .063],
    [1020, 2320, 135, 1, .02, .34, .085]
  ]}],
  ['glide', {cooldown:.38, layers:[
    [110, 370, 162, .88, .085, .48, .115],
    [2020, 1170, 620, 2, .065, .34, .052, .026],
    [205, 142, 87, 0, .071, .37, .011, .008]
  ]}]
]);

export function createSoundscape() {
  let ctx, bus, noise, enabled = false, sleep;
  const active = new Set();
  const next = new Map();

  function voice(hz, q, pan, destination = pan, travel = 0, start = ctx.currentTime) {
    const source = q ? ctx.createBufferSource() : ctx.createOscillator();
    const level = ctx.createGain();
    let frequency;
    if (q) {
      source.buffer = noise;
      source.loop = true;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.Q.value = q;
      frequency = band.frequency;
      source.connect(band).connect(level);
    } else {
      frequency = source.frequency;
      source.connect(level);
    }
    frequency.value = hz;
    if (ctx.createStereoPanner) {
      const stereo = ctx.createStereoPanner();
      stereo.pan.setValueAtTime(pan, start);
      if (travel) stereo.pan.linearRampToValueAtTime(destination, start + travel);
      level.connect(stereo).connect(bus);
    } else level.connect(bus);
    return {source, frequency, gain: level.gain};
  }

  function breeze(hz, pan, volume, period) {
    const {source, frequency, gain} = voice(hz, .78, pan);
    // A slow control signal moves the noise filter, never the speakers directly.
    const drift = ctx.createOscillator();
    drift.frequency.value = 1 / period;
    const depth = ctx.createGain();
    depth.gain.value = hz * .32;
    drift.connect(depth).connect(frequency);
    drift.start();
    gain.value = volume;
    source.start(0, Math.random() * 4);
  }

  function sync() {
    clearTimeout(sleep);
    const now = ctx.currentTime;
    bus.gain.cancelScheduledValues(now);
    if (enabled && !document.hidden) {
      ctx.resume().catch(() => {});
      bus.gain.setTargetAtTime(1, now, .13);
    } else {
      bus.gain.setTargetAtTime(0, now, .012);
      for (const source of active) source.stop(now + (document.hidden ? 0 : .06));
      next.clear();
      const suspend = () => ctx.suspend().catch(() => {});
      if (document.hidden) suspend();
      else sleep = setTimeout(suspend, 90);
    }
  }

  function enable(value) {
    if (!ctx && value) {
      try {
        // Call from a visitor gesture. Allocate nothing until the first opt-in.
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        bus = ctx.createGain();
        bus.gain.value = 0;
        bus.connect(ctx.destination);
        noise = ctx.createBuffer(1, ctx.sampleRate * 5, ctx.sampleRate);
        const samples = noise.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
        breeze(320, -.38, .078, 11);
        breeze(2100, .32, .022, 7);
        document.addEventListener('visibilitychange', sync);
      } catch {
        ctx?.close().catch(() => {});
        ctx = null;
        return false;
      }
    }
    enabled = Boolean(value);
    if (ctx) sync();
    return enabled;
  }

  function cue(type, pan = 0) {
    if (!enabled || document.hidden) return;
    const now = ctx.currentTime;
    const effect = effects.get(type);
    if (!effect || now < (next.get(type) ?? 0)) return;
    next.set(type, now + effect.cooldown);
    const target = Number.isFinite(pan) ? Math.max(-1, Math.min(1, pan)) : 0;
    for (const [from, peak, to, q, attack, duration, volume, delay = 0, origin = .35] of effect.layers) {
      const start = now + delay;
      const end = start + duration;
      const {source, frequency, gain} = voice(from, q, target * origin, target, attack * 1.5, start);
      frequency.setValueAtTime(from, start);
      frequency.exponentialRampToValueAtTime(peak, start + attack);
      frequency.exponentialRampToValueAtTime(to, end);
      gain.setValueAtTime(0, start);
      gain.linearRampToValueAtTime(volume, start + attack);
      gain.exponentialRampToValueAtTime(.00001, end);
      gain.linearRampToValueAtTime(0, end + .005);
      active.add(source);
      source.onended = () => active.delete(source);
      if (q) source.start(start, Math.random() * 4);
      else source.start(start);
      source.stop(end + .005);
    }
  }

  return {enable, cue};
}
