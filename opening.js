'use strict';

const $ = selector => document.querySelector(selector);
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const clamp = x => Math.max(0, Math.min(1, x));
function ease(a, b, value) {
  const t = clamp((value - a) / (b - a));
  return t * t * (3 - 2 * t);
}

// Anchors, the anthem and the repository remain usable without scripting.
const menu = $('#menu');
const navigation = $('#navigation');
function expandMenu(open) {
  navigation.classList.toggle('open', open);
  menu.setAttribute('aria-expanded', String(open));
  menu.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
  menu.querySelector('path').setAttribute('d', open ? 'M5 5l14 14M5 19L19 5' : 'M3 8h18M3 16h18');
}
function mobileNav() {
  menu.hidden = !matchMedia('(max-width: 760px)').matches;
  expandMenu(false);
}
$('.nav').classList.add('enhanced');
mobileNav();
matchMedia('(max-width: 760px)').addEventListener('change', mobileNav);
menu.addEventListener('click', () => expandMenu(menu.getAttribute('aria-expanded') !== 'true'));
document.addEventListener('click', event => {
  if (!menu.contains(event.target)) expandMenu(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && navigation.classList.contains('open')) {
    expandMenu(false);
    menu.focus();
  }
});

const copy = $('#copy-template');
copy.hidden = false;
let resetCopy;
copy.addEventListener('click', async () => {
  const template = $('#template');
  const label = copy.querySelector('span');
  try {
    await navigator.clipboard.writeText(template.textContent);
    label.textContent = 'Template copied';
  } catch {
    const range = document.createRange();
    range.selectNodeContents(template);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    label.textContent = 'Text selected for copying';
  }
  clearTimeout(resetCopy);
  resetCopy = setTimeout(() => { label.textContent = 'Copy template'; }, 3000);
});

// Rasterize in CSS units, capping the backing buffer on high-density screens.
function surface(canvas) {
  const ctx = canvas.getContext('2d');
  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const scale = Math.min(devicePixelRatio, 1.75, Math.sqrt(3000000 / (w * h)));
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    return {w, h};
  };
  return {ctx, resize};
}

function glow(ctx, x, y, radius, color) {
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
  gradient.addColorStop(0, color);
  gradient.addColorStop(1, 'transparent');
  ctx.fillStyle = gradient;
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

// A finite, silent fly-in on page load. No motion loop when the shot settles.
function reveal() {
  const canvas = $('#embers');
  const {ctx, resize} = surface(canvas);
  const {w, h} = resize();
  if (motion.matches || scrollY > h || location.hash) return;
  const start = performance.now();
  const imageW = Math.max(w, h * 2), imageH = imageW / 2;
  const [ax, ay] = getComputedStyle($('.landscape')).objectPosition.split(' ').map(n => parseFloat(n) / 100);
  const project = (x, y) => [(w - imageW) * ax + x * imageW, (h - imageH) * ay + y * imageH];
  const [cx, cy] = project(.77, .46);
  const corners = [[.692,.717],[.696,.249],[.848,.188],[.85,.72]].map(([x,y]) => project(x,y));
  const motes = Array.from({length: Math.min(470, w * .38)}, () => ({
    x: (Math.random() - .5) * w * 1.4,
    y: (Math.random() - .5) * h,
    z: Math.random() * .98 + .04,
    size: Math.random() * 1.45 + .28
  }));
  function draw(now) {
    const t = (now - start) / 1000;
    ctx.clearRect(0, 0, w, h);
    if (t > 4.6 || motion.matches || scrollY > h) return;
    // Follow the three illuminated edges in the artwork, including portrait crops.
    if (t < 2) {
      const pos = 3 * ease(.05, 1.68, t);
      const i = Math.min(2, Math.floor(pos));
      const [x, y] = corners[i].map((v,j) => v + (corners[i+1][j] - v) * (pos - i));
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = ease(0,.35,t) * ease(2,1.4,t);
      glow(ctx, x, y, h * .23, '#2cd6ff99');
      glow(ctx, x, y, h * .056, '#e7fffffc');
      ctx.translate(x, y);
      ctx.scale(1, .018);
      glow(ctx, 0, 0, w * .23, '#b5ffff9c');
      ctx.restore();
    }
    const speed = Math.exp(-2.25 * t);
    const brightness = ease(0, .48, t) * ease(4.6, 2, t);
    ctx.strokeStyle = '#adfbff';
    ctx.lineCap = 'round';
    for (const p of motes) {
      const z = p.z + .8 * speed;
      const x = p.x / z, y = (p.y - 4 * t) / z;
      const streak = .065 * speed;
      ctx.globalAlpha = brightness * (.18 + .42 * p.size) * clamp(z * 3);
      ctx.lineWidth = p.size;
      ctx.beginPath();
      ctx.moveTo(cx + x, cy + y);
      ctx.lineTo(cx + x * (1 + streak), cy + y * (1 + streak) - 1.3);
      ctx.stroke();
    }
    requestAnimationFrame(draw);
  }
  requestAnimationFrame(draw);
}
reveal();

// The Open Door. Project all geometry from the playhead, so a seek or pause
// always produces the same frame. The landscape is a separate, static shot.
const film = $('#film');
const score = film.querySelector('audio');
const scrub = film.querySelector('input');
const play = $('#toggle-film');
const mute = $('#volume');
const close = $('#close-film');
const watch = $('#watch');
const timer = $('.timer');
const titles = [...document.querySelectorAll('.caption > *')];
const still = $('.film-still');
const endTitle = $('.end-title');
const {ctx, resize} = surface($('#space'));
const duration = Number(scrub.max);
let w, h, raf, time = 0, startTime = 0, running = false, ended = false;
let stars;
function setFrame() {
  ({w, h} = resize());
  stars ??= Array.from({length: 2550}, () => {
    const angle = Math.random() * 2 * Math.PI;
    const r = .2 + 7 * Math.random();
    return {x:r * Math.sin(angle), y:r * Math.cos(angle), z:Math.random() * 10, light:Math.random()};
  });
}

// The camera travels along the z-axis. A short exposure creates streaks
// proportional to parallax as it accelerates past the illuminated frames.
function drawSpace(t) {
  const speed = ease(5.35, 8.45, t);
  const travel = .16 * t + 14 * speed;
  const focal = Math.min(w * .88, h * 1.15);
  const rise = ease(1.8, 5.2, t);
  ctx.save();
  ctx.translate(w * (.5 + .08 * Math.sin(t * .45) * (1 - speed)), h * (.4 + .1 * rise));
  ctx.rotate(-.10 * Math.cos(t * .44) * (1 - speed));
  ctx.globalCompositeOperation = 'lighter';
  glow(ctx, 0, 0, h * .96, '#06365485');
  glow(ctx, 0, h * .16, focal * .43, '#048caa50');
  glow(ctx, -w * .39, h * .34, h * .74, '#0c3a8b69');
  glow(ctx, w * .29, -h * .39, h * .74, '#07548a65');
  ctx.strokeStyle = '#9bdff7';
  ctx.lineCap = 'round';
  for (let i = 0; i < (w < 620 ? 1450 : stars.length); i++) {
    const s = stars[i];
    const z = (s.z - travel + 20) % 10 + .1;
    const k = focal / z;
    const x = s.x * k, y = s.y * k;
    if (Math.abs(x) > w * .67 || Math.abs(y) > h * .75) continue;
    const tail = 1 / (1 + (.003 + speed * .48) / z);
    ctx.globalAlpha = ease(10, 6, z) * (.14 + s.light * .68);
    ctx.lineWidth = Math.min(2.8, .6 + 4 * s.light / z);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x * tail, y * tail + .62);
    ctx.stroke();
    if (s.light > .96 && speed < .5) glow(ctx,x,y,10,'#5cd5ff8c');
  }
  ctx.globalAlpha = 1;
  // Reflections on a receding field of fine, irregular ripples.
  ctx.fillStyle = '#4ddfff';
  for (let row = 1; row < 68; row++) {
    const z = .65 + 16 * (row / 68) ** 1.8;
    const wave = Math.sin(row * 3.3 + t * 1.6);
    const y = (1.15 + .01 * wave) * focal / z;
    const size = focal / z;
    ctx.globalAlpha = (.12 + .08 * wave) * rise * ease(7.8, 5.5, t);
    for (let j = -7; j <= 7; j++) {
      const x = (j + .6 * Math.cos(row * 45 + j * 233)) * .165 * size;
      ctx.fillRect(x, y + Math.sin(j * 24 + row * 19) * .012 * size, size * .09, .7);
    }
  }
  ctx.lineJoin = 'round';
  for (let i = 8; i >= 0; i--) {
    const z = 6 + 1.38 * i - t * .245 - 5.6 * speed;
    if (z < .05) continue;
    const k = focal / z;
    const halfW = .62 * k, halfH = 1.15 * k;
    const draw = ease(.38 + i * .26, 2.75 + i * .27, t);
    if (!draw) continue;
    ctx.globalAlpha = (i ? .19 : .9) * ease(.06, .5, z) * draw;
    ctx.beginPath();
    ctx.rect(-halfW, -halfH, halfW * 2, halfH * 2);
    const length = 4 * (halfW + halfH);
    ctx.setLineDash(draw < 1 ? [draw * length, length] : []);
    for (const [color, width] of [['#25eaff19', .085], ['#40fbff4c', .025], ['#acffff', .009]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(.75, k * width);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    if (i === 0) {
      const tip = Math.min(1, draw * length / (halfW * 2));
      glow(ctx, -halfW + tip * halfW * 2, -halfH, k * .68, '#70fcff9c');
      glow(ctx, 0, halfH, k * 1.05, '#0bcaf0ad');
    }
  }
  ctx.restore();
}

function render() {
  const t = time;
  ctx.clearRect(0, 0, w, h);
  const reduced = motion.matches;
  const reveal = reduced ? (t >= 7.6 ? 1 : 0) : ease(7.35, 8.3, t);
  still.style.opacity = reveal;
  ctx.canvas.style.opacity = 1 - reveal;
  if (reveal < 1) {
    ctx.fillStyle = '#010811';
    ctx.fillRect(0, 0, w, h);
    drawSpace(reduced ? 3 : t);
    ctx.fillStyle = 'rgba(0,6,16,' + (.29 * ease(6.7, 5.8, t)) + ')';
    ctx.fillRect(0, 0, w, h);
  }
  if (!reduced && t > 6.2 && t < 8.3) {
    const burst = ease(6.2, 7.86, t);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = burst;
    glow(ctx, w/2, h/2, Math.max(w,h) * (.14 + 1.1 * burst), '#37e7fffe');
    glow(ctx, w/2, h/2, Math.max(w,h) * burst * .54, '#ffffffee');
    ctx.restore();
  }
  endTitle.hidden = t < 8.38;
  endTitle.style.opacity = ease(8.38, 9.1, t);
  [[.12,3.17],[3.32,6.42]].forEach(([a,b], i) => {
    const p = titles[i];
    p.style.opacity = ease(a, a + .54, t) * ease(b, b - .48, t);
    p.style.transform = reduced ? '' : 'translateY(' + (12 * (1 - ease(a, a + .78, t))) + 'px)';
  });
  scrub.value = t;
  timer.textContent = '0:' + String(Math.floor(t)).padStart(2,'0') + ' / 0:12';
}

function control(button, label, symbol) {
  button.setAttribute('aria-label', label);
  button.querySelector('use').setAttribute('href', '#' + symbol);
}
function renderTime(now) {
  if (!running) return;
  time = Math.min(duration, (now - startTime) / 1000);
  render();
  if (time >= duration) {
    stop();
    ended = true;
    close.textContent = 'Enter site';
    control(play, 'Replay intro', 'play');
    return;
  }
  raf = requestAnimationFrame(renderTime);
}
function stop() {
  running = false;
  cancelAnimationFrame(raf);
  score.pause();
  control(play, 'Play intro', 'play');
}
function resume() {
  if (ended || time >= duration) time = 0;
  ended = false;
  running = true;
  close.textContent = 'Skip intro';
  startTime = performance.now() - time * 1000;
  control(play, 'Pause intro', 'pause');
  score.currentTime = time;
  // Keep the film usable even if media playback is unavailable.
  score.play().then(() => {
    if (running && Math.abs(score.currentTime - time) > .18) score.currentTime = time;
  }).catch(error => {
    if (error.name !== 'AbortError') {
      control(mute, 'Sound unavailable', 'mute');
      mute.disabled = true;
    }
  });
  raf = requestAnimationFrame(renderTime);
}
if (typeof film.showModal === 'function') watch.hidden = false;
watch.addEventListener('click', () => {
  film.showModal();
  setFrame();
  time = 0;
  render();
  resume();
});
close.addEventListener('click', () => {
  stop();
  film.close();
});
film.addEventListener('cancel', stop);
film.addEventListener('close', () => {
  if (film.open) return;
  if (running) stop();
  watch.focus({preventScroll:true});
});
play.addEventListener('click', () => running ? stop() : resume());
scrub.addEventListener('input', () => {
  ended = false;
  if (!running) control(play, 'Play intro', 'play');
  close.textContent = 'Skip intro';
  time = Number(scrub.value);
  score.currentTime = time;
  startTime = performance.now() - time * 1000;
  render();
});
mute.addEventListener('click', () => {
  score.muted = !score.muted;
  control(mute, score.muted ? 'Unmute sound' : 'Mute sound', score.muted ? 'mute' : 'sound');
});
window.addEventListener('resize', () => {
  if (film.open) { setFrame(); render(); }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && running) stop();
});
