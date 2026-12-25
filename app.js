import {createAnthem} from './anthem.js';
import {createScene} from './portal.js';
const $ = selector => document.querySelector(selector);
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const clamp = x => Math.max(0, Math.min(1, x));
function ease(a, b, value) {
  const t = clamp((value - a) / (b - a));
  return t * t * (3 - 2 * t);
}

// Anchors, the anthem source and the repository remain usable without scripting.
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

// The portal is a space, not a timeline. Only visitor actions open or cross it.
const film = $('#film');
const watch = $('#watch');
const mute = $('#volume');
const invitation = $('#invitation');
const enter = $('#enter');
const quiet = $('#quiet');
const skip = $('#close-film');
const player = $('.anthem');
const listen = $('#listen');
const volume = $('#song-volume');
const meter = $('#meter');
const spectrum = meter.getContext('2d');
const bands = new Float32Array(7);
const anthem = createAnthem();
const {ctx, resize} = surface($('#space'));
const root = document.documentElement;
const hero = $('.hero');
let w, h, stars, scene;
let phase = 'site', idleSince = 0, lastFrame = 0, opening = 0, travel = 0, crossAt = 0;
let frame, reactiveFrame, originalFocus;
let look = [0,0], targetLook = [0,0], approach = 0;
let heroVisible = true;

function setFrame() {
  ({w, h} = resize());
  stars ??= Array.from({length: 2400}, () => {
    const angle = Math.random() * 2 * Math.PI;
    const r = .2 + 7 * Math.random();
    return {x:r * Math.sin(angle), y:r * Math.cos(angle), z:Math.random() * 10, light:Math.random()};
  });
}

function toggleIcon(button, label, symbol) {
  button.setAttribute('aria-label', label);
  button.querySelector('use').setAttribute('href', '#' + symbol);
}

function updatePlayer() {
  const active = anthem.playing && !film.open;
  const audible = active && !anthem.muted;
  listen.hidden = !anthem.available;
  volume.hidden = !active;
  mute.hidden = !anthem.available || phase === 'invite';
  quiet.hidden = !anthem.available || phase !== 'invite';
  if (!anthem.available) {
    $('#sound-info').textContent = 'Move or drag to look around.';
    $('.track span').textContent = 'Community anthem';
  }
  toggleIcon(listen, active ? 'Pause Through the Threshold' : 'Play Through the Threshold', active ? 'pause' : 'play');
  toggleIcon(volume, anthem.muted ? 'Unmute anthem' : 'Mute anthem', anthem.muted ? 'mute' : 'sound');
  toggleIcon(mute, anthem.muted ? 'Unmute sound' : 'Mute sound', anthem.muted ? 'mute' : 'sound');
  meter.hidden = !audible || motion.matches;
  $('.wave').toggleAttribute('hidden', !meter.hidden);
  player.classList.toggle('docked', active && !heroVisible);
  cancelAnimationFrame(reactiveFrame);
  if (audible && !motion.matches && !document.hidden && heroVisible) {
    reactiveFrame = requestAnimationFrame(react);
  } else {
    hero.style.removeProperty('--resonance');
  }
}
function react() {
  const energy = anthem.sample(bands);
  hero.style.setProperty('--resonance', Math.min(1, .08 + energy * 1.2));
  spectrum.clearRect(0,0,284,72);
  spectrum.fillStyle = '#59f1ef';
  for (let i=0; i<28; i++) {
    const size = 4 + 66 * bands[(i*3)%7] * (.5 + .48*Math.sin(1.3*i)**2);
    spectrum.globalAlpha = 1 - i / 36;
    spectrum.fillRect(i * 10 + 1, 36 - size / 2, 4, size);
  }
  reactiveFrame = requestAnimationFrame(react);
}

anthem.onChange(updatePlayer);
listen.addEventListener('click', () => {
  if (!anthem.playing) anthem.setMuted(false);
  anthem.toggle();
});
volume.addEventListener('click', () => anthem.setMuted(!anthem.muted));
mute.addEventListener('click', () => {
  const muted = !anthem.muted;
  anthem.setMuted(muted);
  if (!muted && !anthem.playing) void anthem.play();
});
if ('IntersectionObserver' in window) {
  new IntersectionObserver(([entry]) => {
    heroVisible = entry.isIntersecting;
    updatePlayer();
  }, {threshold: 0}).observe(hero);
}

function drawSpace(t, background, energy) {
  const speed = ease(5.35, 8.45, t);
  const travel = .16 * t + 14 * speed;
  const focal = Math.min(w * .88, h * 1.15);
  const rise = ease(1.8, 5.2, t);
  ctx.save();
  ctx.translate(w * (.5 + .08 * Math.sin(t * .45) * (1 - speed) - look[0]*.06), h * (.4 + .1 * rise + look[1]*.05));
  ctx.rotate(-.10 * Math.cos(t * .44) * (1 - speed));
  ctx.globalCompositeOperation = 'lighter';
  if (background) {
    glow(ctx, 0, 0, h * .96, '#06365485');
    glow(ctx, 0, h * .16, focal * .43, '#048caa50');
    glow(ctx, -w * .39, h * .34, h * .74, '#0c3a8b69');
    glow(ctx, w * .29, -h * .39, h * .74, '#07548a65');
  }
  ctx.strokeStyle = '#9bdff7';
  ctx.lineCap = 'round';
  for (let i = 0; i < (w < 620 ? 1450 : stars.length); i++) {
    const s = stars[i];
    const z = (s.z - travel + 20) % 10 + .1;
    const k = focal / z;
    const x = s.x * k, y = s.y * k;
    if (Math.abs(x) > w * .67 || Math.abs(y) > h * .75) continue;
    const tail = 1 / (1 + (.003 + speed * .48) / z);
    ctx.globalAlpha = ease(10, 6, z) * (.1 + s.light * .59) * (background ? 1 : .52 + energy * .43 + speed * .27);
    ctx.lineWidth = Math.min(2.8, .6 + 4 * s.light / z);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x * tail, y * tail + .62);
    ctx.stroke();
    if (s.light > .96 && speed < .5) glow(ctx,x,y,10,'#5cd5ff8c');
  }
  ctx.globalAlpha = 1;
  if (!background) {
    ctx.restore();
    return;
  }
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


function render(now) {
  if (motion.matches) return;
  const t = (now - idleSince) / 1000;
  const energy = anthem.muted ? 0 : anthem.sample();
  const useGL = scene && !scene.lost;
  if (useGL) {
    scene.draw({time:t, open:.025 + .975*opening, travel, audio:energy, flash:0, look});
  }
  ctx.clearRect(0,0,w,h);
  if (!useGL) {
    ctx.fillStyle = '#010811';
    ctx.fillRect(0,0,w,h);
  }
  drawSpace(2.65 + .36*opening + 2.75*travel, !useGL, energy);
  // The pointer is a light in the space, not a cursor on a video.
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const x = w*(.5 + look[0]*.46), y = h*(.5 - look[1]*.42);
  glow(ctx,x,y,Math.max(40,h*.18),'#24b8dc20');
  ctx.restore();
}
function tick(now) {
  if (!film.open || document.hidden) return;
  const dt = Math.min(.05, Math.max(0,(now - lastFrame)/1000));
  lastFrame = now;
  const blend = 1 - Math.exp(-dt*7);
  look = look.map((x,i) => x + (targetLook[i]-x)*blend);
  const openTarget = phase === 'invite' ? 0 : 1;
  opening += (openTarget-opening)*blend;
  const targetTravel = phase === 'crossing' ? 1 : approach;
  travel += (targetTravel-travel)*blend;
  render(now);
  if (phase === 'crossing' && now-crossAt >= 850) {
    finish(true);
    return;
  }
  frame = requestAnimationFrame(tick);
}
function startFrames() {
  cancelAnimationFrame(frame);
  if (!motion.matches && !document.hidden && film.open) {
    lastFrame = performance.now();
    frame = requestAnimationFrame(tick);
  }
}
function showOpening(fromButton) {
  originalFocus = fromButton ? watch : null;
  if (anthem.playing) anthem.stop();
  phase = 'invite';
  opening = travel = approach = 0;
  look = targetLook = [0,0];
  invitation.hidden = false;
  film.classList.remove('is-crossing','is-playing');
  film.dataset.phase = phase;
  $('#journey-kicker').textContent = '01 / THE THRESHOLD';
  $('#journey-title').textContent = 'The door is yours to open.';
  $('#journey-line').textContent = 'The world decides what this project will shape into.';
  $('#sound-info').textContent = 'Move or drag to look around.';
  enter.textContent = 'Open the door →';
  quiet.hidden = !anthem.available;
  film.showModal();
  if (!motion.matches) {
    setFrame();
    if (scene === undefined) scene = createScene($('#portal'));
  }
  idleSince = performance.now();
  updatePlayer();
  startFrames();
  enter.focus({preventScroll:true});
}
function openDoor(withSound) {
  if (phase !== 'invite') return;
  phase = 'open';
  film.dataset.phase = phase;
  approach = .18;
  $('#journey-kicker').textContent = '02 / THE OPEN DOOR';
  $('#journey-title').textContent = 'What will you build?';
  $('#journey-line').textContent = 'We are just opening the door.';
  $('#sound-info').textContent = motion.matches ? 'Enter whenever you are ready.' : 'Scroll or press ↑ to move closer. Enter whenever you are ready.';
  enter.textContent = 'Step through →';
  quiet.hidden = true;
  anthem.setMuted(!withSound);
  if (withSound) void anthem.play();
  updatePlayer();
  enter.focus({preventScroll:true});
}
function crossDoor() {
  if (phase !== 'open') return;
  if (motion.matches || document.hidden) { finish(true); return; }
  phase = 'crossing';
  film.dataset.phase = phase;
  film.classList.add('is-crossing');
  crossAt = performance.now();
  skip.focus({preventScroll:true});
}
function finish(complete) {
  if (phase === 'site') return;
  phase = 'site';
  cancelAnimationFrame(frame);
  if (!complete || anthem.muted) anthem.stop();
  try { sessionStorage.setItem('vcu-seen', '1'); } catch {}
  film.close();
  watch.lastChild.textContent = ' Explore the portal';
  updatePlayer();
  if (originalFocus) originalFocus.focus({preventScroll:true});
  else $('#main').focus({preventScroll:true});
  reveal();
}
function lookAt(event) {
  if (!film.open || motion.matches || phase === 'crossing') return;
  const rect = film.getBoundingClientRect();
  targetLook = [clamp((event.clientX-rect.left)/rect.width)*2-1, 1-clamp((event.clientY-rect.top)/rect.height)*2];
}
function move(delta) {
  if (phase !== 'open' || motion.matches) return;
  approach = Math.max(.08,Math.min(.72,approach+delta));
}
film.addEventListener('pointermove',lookAt);
film.addEventListener('pointerleave',() => { targetLook = [0,0]; });
film.addEventListener('wheel',event => {
  if (phase !== 'open') return;
  event.preventDefault();
  move(Math.sign(event.deltaY)*.07);
},{passive:false});
film.addEventListener('keydown',event => {
  if (event.key === 'ArrowUp' || event.key.toLowerCase() === 'w') { event.preventDefault(); move(.08); }
  if (event.key === 'ArrowDown' || event.key.toLowerCase() === 's') { event.preventDefault(); move(-.08); }
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    targetLook = [Math.max(-1,Math.min(1,targetLook[0]+(event.key==='ArrowLeft' ? -.25 : .25))),targetLook[1]];
  }
});
watch.addEventListener('click', () => showOpening(true));
enter.addEventListener('click', () => phase === 'invite' ? openDoor(anthem.available) : crossDoor());
quiet.addEventListener('click', () => openDoor(false));
skip.addEventListener('click', () => finish(false));
film.addEventListener('cancel', event => {
  event.preventDefault();
  finish(false);
});
window.addEventListener('resize', () => {
  if (film.open && !motion.matches) { setFrame(); render(performance.now()); }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    cancelAnimationFrame(frame);
    if (anthem.playing) anthem.pause();
  } else if (phase === 'crossing') finish(true);
  else startFrames();
  updatePlayer();
});
motion.addEventListener('change', () => {
  if (motion.matches && film.open) finish(false);
  updatePlayer();
});
watch.hidden = typeof film.showModal !== 'function';
updatePlayer();
if (root.classList.contains('awaiting') && !watch.hidden) {
  try { showOpening(false); }
  catch { finish(false); }
} else reveal();
root.classList.remove('awaiting');
