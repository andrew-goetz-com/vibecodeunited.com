// VibeCodeUnited — the opening sequence, the live door scene and the anthem player.
// No dependencies and no build step. If anything here fails, the plain page still works.

const ANTHEM = {
  title: 'Vibe Code United',
  page: 'https://suno.com/song/672710c1-678d-405f-abc1-534559276b7a',
  // Served by server.mjs when anthem.mp3 exists in the repository. Until then the
  // player links out to the song instead, and the opening plays without sound.
  src: '/anthem.mp3'
};

// Opening timeline, in seconds after the visitor opens the door.
const OPEN_KEYS = [[0, .015], [1.2, .03], [4, .1], [8, .55], [11.5, 1]];
const T_PUSH = 11.8;
const T_END = 14;
const LINES = [
  {from: .8, to: 3.6, text: 'December 25, 2026', small: true},
  {from: 4, to: 8.2, text: 'The world decides what this project will shape into.'},
  {from: 8.6, to: 12, text: 'We are just opening the door.'}
];

const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 uRes, uDoor, uPtr;
uniform float uTime, uOpen, uTravel, uAudio, uFlash, uHero, uScale;
const vec3 ACC = vec3(.33, .94, .875);
const vec3 BG = vec3(.027, .063, .094);
const float W = .17;
const float H = .36;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = .5, s = 0.;
  for (int i = 0; i < 4; i++) { s += a * noise(p); p *= 2.03; a *= .5; }
  return s;
}
// Smooth ramp that also works when a > b.
float sst(float a, float b, float x) {
  float t = clamp((x - a) / (b - a), 0., 1.);
  return t * t * (3. - 2. * t);
}
// An arched doorway standing on y = 0: half-width w, straight sides up to h, round top.
float sdArch(vec2 p, float w, float h) {
  p.x = abs(p.x);
  return max(length(vec2(p.x, max(p.y - h, 0.))) - w, -p.y);
}

vec3 scene(vec2 p) {
  float t = uTime;
  vec2 q = (p - uDoor) / uScale;
  vec2 c = vec2(0., -.14);
  float zoom = 1. + pow(uTravel, 3.) * 46.;
  q = (q - c) / zoom + c;
  vec2 d = q - vec2(0., -.30);
  float open = clamp(uOpen, 0., 1.);
  float w = W * max(open, .004);
  float px = 1.5 / (uRes.y * uScale * zoom);
  float dist = sdArch(d, w, H);
  float od = max(dist, 0.);
  float glowK = .25 + .75 * open;
  float above = sst(-.002, .004, d.y);

  vec3 col = BG * .55;
  col += vec3(0., .035, .045) * fbm(q * 2.2 + vec2(t * .03, -t * .02)) * (.4 + open);

  // Doorways beyond the doorway, drifting outward.
  float echo = 0.;
  for (int i = 0; i < 6; i++) {
    float s = fract(float(i) / 6. + t * .035);
    float k = mix(1.12, 5.2, s * s);
    float e = abs(sdArch(d / k, W, H)) * k;
    echo += sst(px * 2. + .0012 * k, 0., e) * (1. - s) * sst(0., .12, s);
  }
  col += ACC * echo * above * open * (.22 + .5 * uAudio);

  // Light pouring out.
  vec2 rd = d - vec2(0., H * .45);
  float a = atan(rd.x, rd.y);
  float rays = pow(noise(vec2(a * 5. + uPtr.x * .4, t * .12)), 2.) * (.5 + noise(vec2(a * 13. + 4., -t * .09)));
  col += ACC * rays * exp(-od * 2.4) * above * open * open * (.35 + .9 * uAudio);
  col += ACC * (exp(-od * 7.) * .38 + exp(-od * 38.) * .75) * glowK * (1. + .5 * uAudio) * (above * .85 + .15);

  // The floor: a grid running toward us, and the light spilling across it.
  if (d.y < 0.) {
    float z = -d.y;
    float fz = .11 / (z + .004);
    float lw = .03 + fz * .02;
    float gx = abs(fract(d.x * fz * 9.) - .5);
    float gz = abs(fract(fz * 1.2 - t * .35) - .5);
    float grid = max(sst(.5 - lw, .5, gx), sst(.5 - lw, .5, gz)) * exp(-fz * .25) * sst(0., .02, z);
    col += ACC * grid * .1 * (.3 + open) * (1. + uAudio);
    float sw = w * (1. + z * 7.) + z * .25;
    float spill = sst(sw + .02 + z * .5, sw * .5, abs(d.x)) * exp(-z * 5.) * glowK;
    col += mix(ACC, vec3(.9, 1., .97), exp(-z * 30.)) * spill * .75;
  }

  // What is on the other side.
  float m = sst(px, -px, dist);
  if (m > 0.) {
    float y = d.y / (H + W);
    vec3 inner = mix(vec3(.93, 1., .98), ACC, sst(0., .42, y));
    inner = mix(inner, vec3(.04, .3, .36), sst(.38, 1., y));
    float sl = length(d - vec2(0., .16));
    float sun = sst(.04, .4, open);
    inner += (vec3(1.) * sst(.062, .056, sl) + vec3(.6, 1., .95) * exp(-sl * 13.) * .8) * sun;
    inner *= 1. + 1.1 * exp(-y * 5.);
    inner += (fbm(d * 9. + vec2(0., -t * .25)) - .5) * .18;
    inner *= .55 + .45 * open + .25 * uAudio;
    col = mix(col, inner, m);
  }

  // Dust in the light.
  float dust = 0.;
  for (int l = 0; l < 3; l++) {
    float fl = float(l);
    vec2 uv = q * (9. + fl * 7.) + vec2(t * .03 * (fl + 1.), t * .05 + fl * 3.);
    vec2 id = floor(uv);
    vec2 f = fract(uv) - .5;
    float r = hash(id + fl * 31.);
    vec2 o = (vec2(hash(id + 1.7), hash(id + 9.2)) - .5) * .6;
    float tw = .5 + .5 * sin(t * (1. + r * 2.) + r * 40.);
    dust += sst(.05 * r + .012, 0., length(f - o)) * step(.72, r) * tw;
  }
  col += ACC * dust * (.1 + .5 * exp(-od * 3.) * open);
  return col;
}

void main() {
  vec2 p = (gl_FragCoord.xy - .5 * uRes) / uRes.y;
  vec3 col = scene(p);
  col *= 1. - .45 * dot(p, p);
  col = 1. - exp(-col * 1.7);
  col += (hash(gl_FragCoord.xy + fract(uTime) * 91.) - .5) * .03;
  col = mix(col, vec3(.93, 1., .98), uFlash);
  col = mix(col, BG, uHero * (1. - smoothstep(-.5, -.3, p.y)));
  gl_FragColor = vec4(col, 1.);
}`;

const root = document.documentElement;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp01 = x => Math.min(1, Math.max(0, x));
const smooth = x => { x = clamp01(x); return x * x * (3 - 2 * x); };
const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
};
function keyframes(keys, s) {
  if (s <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (s < keys[i][0]) {
      const [t0, v0] = keys[i - 1], [t1, v1] = keys[i];
      return v0 + (v1 - v0) * smooth((s - t0) / (t1 - t0));
    }
  }
  return keys[keys.length - 1][1];
}

function createScene(canvas) {
  let gl;
  try { gl = canvas.getContext('webgl', {antialias: false, alpha: false, powerPreference: 'high-performance'}); } catch { return null; }
  if (!gl) return null;
  const shader = (type, source) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
  };
  const vs = shader(gl.VERTEX_SHADER, 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}');
  const fs = shader(gl.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs) return null;
  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const u = {};
  for (const name of ['uRes', 'uDoor', 'uPtr', 'uTime', 'uOpen', 'uTravel', 'uAudio', 'uFlash', 'uHero', 'uScale']) u[name] = gl.getUniformLocation(program, name);
  let lost = false;
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; });
  return {
    get lost() { return lost; },
    aspect: () => canvas.clientWidth / Math.max(1, canvas.clientHeight),
    draw(v) {
      if (lost) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); }
      gl.uniform2f(u.uRes, w, h);
      gl.uniform2f(u.uDoor, v.doorX, v.doorY);
      gl.uniform2f(u.uPtr, v.ptrX, v.ptrY);
      gl.uniform1f(u.uTime, v.time);
      gl.uniform1f(u.uOpen, v.open);
      gl.uniform1f(u.uTravel, v.travel);
      gl.uniform1f(u.uAudio, v.audio);
      gl.uniform1f(u.uFlash, v.flash);
      gl.uniform1f(u.uHero, v.hero);
      gl.uniform1f(u.uScale, v.scale);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  };
}

function createAnthem() {
  const audio = new Audio();
  audio.preload = 'none';
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  let ctx, analyser, gain, data, available = false, level = 0;
  const listeners = new Set();
  const emit = () => listeners.forEach(fn => fn());
  const graph = () => {
    if (ctx || !AudioCtx) return;
    try {
      ctx = new AudioCtx();
      analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = .78;
      gain = ctx.createGain();
      ctx.createMediaElementSource(audio).connect(analyser);
      analyser.connect(gain);
      gain.connect(ctx.destination);
      data = new Uint8Array(analyser.frequencyBinCount);
    } catch { ctx = analyser = gain = null; }
  };
  audio.addEventListener('error', () => { available = false; emit(); });
  fetch(ANTHEM.src, {method: 'HEAD'}).then(r => { available = r.ok; emit(); }).catch(() => {});
  for (const type of ['play', 'pause', 'ended', 'timeupdate']) audio.addEventListener(type, emit);
  return {
    page: ANTHEM.page,
    title: ANTHEM.title,
    onChange: fn => listeners.add(fn),
    get available() { return available; },
    get playing() { return !audio.paused && !audio.ended; },
    get progress() { return audio.duration ? audio.currentTime / audio.duration : 0; },
    play({fade = false} = {}) {
      if (!available) return;
      if (!audio.src) audio.src = ANTHEM.src;
      graph();
      if (ctx && ctx.state === 'suspended') ctx.resume();
      if (gain) {
        const now = ctx.currentTime;
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(fade ? .0001 : 1, now);
        if (fade) gain.gain.exponentialRampToValueAtTime(1, now + 3);
      }
      if (audio.ended) audio.currentTime = 0;
      audio.play().catch(() => {});
    },
    pause() { audio.pause(); },
    toggle() { this.playing ? this.pause() : this.play(); },
    // Fills `bands` with 0..1 values and returns the smoothed low-end energy.
    sample(bands, time) {
      if (!this.playing) { level *= .92; if (bands) bands.fill(0); return level; }
      if (analyser) {
        analyser.getByteFrequencyData(data);
        let low = 0;
        for (let i = 0; i < 6; i++) low += data[i];
        low /= 6 * 255;
        level = Math.max(level * .9, low * low);
        if (bands) for (let b = 0; b < bands.length; b++) {
          const from = Math.floor(2 + b * b * 2.2), to = from + 3 + b * 2;
          let sum = 0;
          for (let i = from; i < to; i++) sum += data[i];
          bands[b] = sum / ((to - from) * 255);
        }
      } else {
        level = .25 + .2 * Math.sin(time * 2.1);
        if (bands) for (let b = 0; b < bands.length; b++) bands[b] = .35 + .3 * Math.sin(time * (3 + b) + b);
      }
      return level;
    }
  };
}

function buildPlayer(anthem) {
  const box = el('div', 'anthem');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'Anthem player');
  const toggle = el('button', 'anthem-toggle');
  toggle.type = 'button';
  toggle.append(el('span', 'anthem-icon'));
  const meta = el('div', 'anthem-meta');
  const title = el('span', 'anthem-title', anthem.title);
  meta.append(el('span', 'anthem-kicker', 'THE ANTHEM'), title);
  const bars = el('div', 'anthem-bars');
  bars.setAttribute('aria-hidden', 'true');
  const barEls = Array.from({length: 5}, () => bars.appendChild(el('i')));
  const link = el('a', 'anthem-link', '↗');
  link.href = anthem.page;
  link.setAttribute('aria-label', 'Open the anthem on Suno');
  const progress = el('div', 'anthem-progress');
  const fill = progress.appendChild(el('i'));
  box.append(toggle, meta, bars, link, progress);
  document.body.append(box);
  toggle.addEventListener('click', () => anthem.toggle());

  const pageLinks = [...document.querySelectorAll('[data-anthem]')];
  for (const a of pageLinks) a.addEventListener('click', e => {
    if (!anthem.available) return;
    e.preventDefault();
    anthem.toggle();
  });
  const update = () => {
    const playing = anthem.playing;
    box.classList.toggle('playing', playing);
    box.classList.toggle('offline', !anthem.available);
    root.classList.toggle('has-anthem', anthem.available);
    title.textContent = anthem.available ? anthem.title : 'Listen on Suno';
    toggle.setAttribute('aria-label', playing ? 'Pause the anthem' : 'Play the anthem');
    fill.style.transform = `scaleX(${anthem.progress})`;
    for (const a of pageLinks) a.textContent = !anthem.available ? 'Listen to the anthem ↗' : playing ? 'Pause the anthem ❙❙' : 'Play the anthem ♪';
  };
  anthem.onChange(update);
  update();
  return {
    bands: new Float32Array(5),
    paint(bands) { for (let i = 0; i < barEls.length; i++) barEls[i].style.transform = `scaleY(${(.18 + bands[i] * .82).toFixed(3)})`; }
  };
}

function buildIntro() {
  const box = el('div', 'intro');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', 'Opening');
  const top = el('div', 'intro-top');
  const mark = el('p', 'intro-brand');
  mark.append('VIBE', el('span', 'accent', 'CODE'), 'UNITED');
  top.append(el('p', 'eyebrow', 'THE OPEN DOOR · 001'), mark);
  const lines = el('div', 'intro-lines');
  lines.setAttribute('aria-live', 'polite');
  const lineEls = LINES.map(line => lines.appendChild(el('p', line.small ? 'intro-line small' : 'intro-line', line.text)));
  const gate = el('div', 'intro-gate');
  const enter = el('button', 'button primary intro-enter');
  enter.type = 'button';
  enter.append('Open the door ', el('span', 'intro-note', '♪ with sound'));
  const quiet = el('button', 'intro-quiet', 'Enter without sound');
  quiet.type = 'button';
  gate.append(enter, quiet);
  const skip = el('button', 'intro-skip', 'Skip ›');
  skip.type = 'button';
  box.append(top, lines, gate, skip);
  box.hidden = true;
  document.body.append(box);
  return {box, lineEls, enter, quiet, skip};
}

function start() {
  const anthem = createAnthem();
  const player = buildPlayer(anthem);
  const stage = document.querySelector('.stage');
  const canvas = stage && stage.querySelector('canvas');
  const scene = canvas && createScene(canvas);
  if (!scene) { root.classList.remove('gate'); return; }
  root.classList.add('fx');

  const view = {time: 0, open: 1, travel: 0, audio: 0, flash: 0, hero: 1, doorX: 0, doorY: 0, scale: 1, ptrX: 0, ptrY: 0};
  let mode = 'hero', tStart = 0, tReveal = -10, visible = true, ptrX = 0, ptrY = 0;
  const intro = reduced ? null : buildIntro();

  const reveal = time => {
    mode = 'hero';
    tReveal = time;
    intro.box.hidden = true;
    root.classList.remove('gate', 'intro-on', 'intro-play');
    root.classList.add('reveal');
    try { sessionStorage.setItem('vcu-seen', '1'); } catch {}
  };
  const begin = withSound => {
    if (mode === 'play') return;
    mode = 'play';
    tStart = performance.now() / 1000;
    root.classList.add('intro-play');
    intro.skip.focus({preventScroll: true});
    if (withSound) anthem.play({fade: true});
  };
  const skip = () => {
    if (mode === 'hero') return;
    mode = 'play';
    root.classList.add('intro-play');
    tStart = performance.now() / 1000 - (T_END - .7);
  };
  const openGate = () => {
    window.scrollTo(0, 0);
    mode = 'gate';
    root.classList.remove('reveal', 'intro-play');
    root.classList.add('gate', 'intro-on');
    intro.box.hidden = false;
    intro.enter.focus({preventScroll: true});
  };
  if (intro) {
    intro.enter.addEventListener('click', () => begin(true));
    intro.quiet.addEventListener('click', () => begin(false));
    intro.skip.addEventListener('click', skip);
    addEventListener('keydown', e => { if (e.key === 'Escape') skip(); });
    const replay = el('button', 'replay', 'Replay the opening ↺');
    replay.type = 'button';
    replay.addEventListener('click', openGate);
    const footer = document.querySelector('.footer');
    if (footer) footer.insertBefore(replay, footer.lastElementChild);
    if (root.classList.contains('gate')) openGate(); else root.classList.add('reveal');
  } else {
    root.classList.remove('gate');
  }
  window.vcuReady = true;

  addEventListener('pointermove', e => { ptrX = e.clientX / innerWidth - .5; ptrY = e.clientY / innerHeight - .5; }, {passive: true});
  if ('IntersectionObserver' in window) new IntersectionObserver(entries => { visible = entries[0].isIntersecting; }).observe(stage);

  const frame = now => {
    requestAnimationFrame(frame);
    if (document.hidden) return;
    const time = now / 1000;
    view.audio = anthem.sample(player.bands, time);
    if (anthem.playing) player.paint(player.bands);
    if (!visible && mode === 'hero') return;

    const aspect = scene.aspect(), wide = aspect > 1.2;
    view.time = time;
    view.travel = 0;
    view.ptrX += (ptrX - view.ptrX) * .05;
    view.ptrY += (ptrY - view.ptrY) * .05;
    if (mode === 'hero') {
      view.hero = 1;
      view.open = 1;
      const f = clamp01(1 - (time - tReveal) / 1.8);
      view.flash = f * f;
      view.scale = wide ? 1 : .6;
      view.doorX = (wide ? aspect * .23 : 0) - view.ptrX * .03;
      view.doorY = (wide ? .07 : .21) + view.ptrY * .015;
    } else {
      view.hero = 0;
      view.scale = wide ? 1 : .86;
      view.doorX = 0;
      view.doorY = .06;
      view.flash = 0;
      if (mode === 'gate') {
        view.open = .015 + .005 * Math.sin(time * 1.3);
      } else {
        const s = time - tStart;
        view.open = keyframes(OPEN_KEYS, s);
        view.travel = clamp01((s - T_PUSH) / (T_END - T_PUSH));
        view.flash = smooth((s - (T_END - .7)) / .7);
        LINES.forEach((line, i) => intro.lineEls[i].classList.toggle('on', s >= line.from && s < line.to));
        if (s >= T_END) reveal(time);
      }
    }
    scene.draw(view);
  };

  if (reduced) {
    const still = () => {
      const aspect = scene.aspect(), wide = aspect > 1.2;
      Object.assign(view, {time: 12, scale: wide ? 1 : .6, doorX: wide ? aspect * .23 : 0, doorY: wide ? .07 : .21});
      scene.draw(view);
    };
    still();
    addEventListener('resize', still);
    const tick = now => {
      requestAnimationFrame(tick);
      if (document.hidden || !anthem.playing) return;
      anthem.sample(player.bands, now / 1000);
      player.paint(player.bands);
    };
    requestAnimationFrame(tick);
    return;
  }

  // Sections rise into place as they scroll into view.
  if ('IntersectionObserver' in window) {
    const targets = document.querySelectorAll('.quote, .rules article, .section-heading, .build-log, .project, .contribute');
    const seen = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) { entry.target.classList.add('in'); seen.unobserve(entry.target); }
    }, {rootMargin: '0px 0px -8% 0px'});
    targets.forEach(node => { node.classList.add('rise'); seen.observe(node); });
  }
  requestAnimationFrame(frame);
}

try { start(); } catch { root.classList.remove('gate'); }
