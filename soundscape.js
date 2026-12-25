// Wind, waterfall spray and short air sweeps. The only source is generated noise.
export function createSoundscape() {
  let ctx, bus, noise, enabled = false, sleep;
  const active = new Set();
  const next = new Map();

  function voice(hz, q, pan, destination = pan, travel = 0) {
    const source = ctx.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = hz;
    band.Q.value = q;
    const level = ctx.createGain();
    source.connect(band).connect(level);
    if (ctx.createStereoPanner) {
      const stereo = ctx.createStereoPanner();
      stereo.pan.setValueAtTime(pan, ctx.currentTime);
      if (travel) stereo.pan.linearRampToValueAtTime(destination, ctx.currentTime + travel);
      level.connect(stereo).connect(bus);
    } else level.connect(bus);
    return {source, frequency: band.frequency, gain: level.gain};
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
    if (now < (next.get(type) ?? 0)) return;
    // start, crest and end frequencies, filter Q, attack, duration, gain
    const sweep = {
      arrival: [130, 1050, 170, .86, .68, 2.4, .13],
      focus: [350, 1800, 520, 1.5, .14, .63, .105],
      post: [1150, 3700, 1750, 5, .03, .24, .085]
    }[type];
    if (!sweep) return;
    next.set(type, now + (type === 'post' ? 3 : .22));
    const [from, peak, to, q, attack, duration, volume] = sweep;
    const target = Math.max(-1, Math.min(1, pan));
    const {source, frequency, gain} = voice(from, q, target * .35, target, attack * 1.5);
    frequency.setValueAtTime(from, now);
    frequency.exponentialRampToValueAtTime(peak, now + attack);
    frequency.exponentialRampToValueAtTime(to, now + duration);
    gain.setValueAtTime(0, now);
    gain.linearRampToValueAtTime(volume, now + attack);
    gain.exponentialRampToValueAtTime(.00001, now + duration);
    active.add(source);
    source.onended = () => active.delete(source);
    source.start(now, Math.random() * 4);
    source.stop(now + duration);
  }

  return {enable, cue};
}
