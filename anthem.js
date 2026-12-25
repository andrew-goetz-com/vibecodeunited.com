// "Through the Threshold" — the VibeCodeUnited anthem.
//
// Andrew provided this recording on 2026-12-25 and directed that it replace
// the earlier code-generated score. The WAV lives in assets/ and is served
// by server.mjs; this module is only the player the landing page and the
// opening film share, so both follow the same audio clock.

export const TITLE = 'Through the Threshold';
export const SRC = '/assets/Through_the_Threshold.wav';
export const DURATION = 90;
// The opening film reveals the site at this point in the track and the
// anthem keeps playing on the page from there.
export const INTRO_SECONDS = 14.4;

export function createAnthem() {
  const listeners = new Set();
  const emit = () => listeners.forEach(fn => fn());
  let audio = null, analyser = null, data = null, level = 0;
  let available = typeof Audio === 'function';
  let muted = false;

  if (available) {
    audio = new Audio(SRC);
    audio.preload = 'metadata';
    for (const event of ['play', 'pause', 'ended']) audio.addEventListener(event, emit);
    audio.addEventListener('error', () => { available = false; emit(); });
  }

  // Route playback through an analyser for the waveform/portal energy.
  // Best effort: if Web Audio is unavailable the track still plays direct.
  function analyse() {
    if (analyser || !audio) return;
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      data = new Uint8Array(analyser.frequencyBinCount);
      ctx.createMediaElementSource(audio).connect(analyser);
      analyser.connect(ctx.destination);
      ctx.resume();
    } catch { analyser = null; }
  }

  async function play() {
    if (!available || !audio) return false;
    if (audio.ended || audio.currentTime >= DURATION) audio.currentTime = 0;
    analyse();
    try {
      await audio.play();
      emit();
      return true;
    } catch {
      available = false;
      emit();
      return false;
    }
  }

  function pause() {
    if (audio) audio.pause();
    emit();
  }

  return {
    title: TITLE,
    duration: DURATION,
    get available() { return available; },
    onChange: fn => listeners.add(fn),
    get playing() { return Boolean(audio && !audio.paused && !audio.ended); },
    get currentTime() { return audio ? Math.min(audio.currentTime || 0, DURATION) : 0; },
    get progress() { return this.currentTime / DURATION; },
    get muted() { return muted; },
    setMuted(value) {
      muted = Boolean(value);
      if (audio) audio.muted = muted;
      emit();
    },
    play,
    pause,
    toggle() { return this.playing ? (pause(), false) : play(); },
    seek(seconds) {
      if (!available || !audio || !Number.isFinite(seconds)) return;
      audio.currentTime = Math.max(0, Math.min(seconds, DURATION));
      emit();
    },
    stop() {
      if (!audio) return;
      audio.pause();
      audio.currentTime = 0;
      emit();
    },
    // Fills `bands` with 0..1 values and returns the smoothed low-end energy.
    sample(bands) {
      if (!this.playing || !analyser) { level *= .92; if (bands) bands.fill(0); return level; }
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
