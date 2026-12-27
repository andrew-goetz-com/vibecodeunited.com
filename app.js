import {createAnthem, INTRO_SECONDS} from './anthem.js';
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
  menu.hidden = !matchMedia('(max-width: 960px)').matches;
  expandMenu(false);
}
$('.nav').classList.add('enhanced');
mobileNav();
matchMedia('(max-width: 960px)').addEventListener('change', mobileNav);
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

// One gesture starts a real-time cinematic; subtle parallax responds to the visitor.
const film = $('#film');
const watch = $('#watch');
const mute = $('#volume');
const invitation = $('#invitation');
const enter = $('#enter');
const skip = $('#close-film');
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
let phase = 'site', idleSince = 0, lastFrame = 0, started = 0, opening = 0, travel = 0, elapsed = 0;
let frame, reactiveFrame, originalFocus;
let look = [0,0], targetLook = [0,0];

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
  mute.hidden = !anthem.available;
  if (!anthem.available) {
    $('#sound-info').textContent = 'An immersive opening';
    $('.track span').textContent = 'Community anthem';
  }
  toggleIcon(listen, active ? 'Pause Through the Threshold' : 'Play Through the Threshold', active ? 'pause' : 'play');
  toggleIcon(volume, anthem.muted ? 'Unmute anthem' : 'Mute anthem', anthem.muted ? 'mute' : 'sound');
  toggleIcon(mute, anthem.muted ? 'Unmute sound' : 'Mute sound', anthem.muted ? 'mute' : 'sound');
  meter.hidden = !audible || motion.matches || root.classList.contains('paused');
  $('.wave').toggleAttribute('hidden', !meter.hidden);
  cancelAnimationFrame(reactiveFrame);
  if (audible && !motion.matches && !document.hidden) {
    reactiveFrame = requestAnimationFrame(react);
  } else {
    hero.style.removeProperty('--resonance');
  }
}
function react() {
  if (root.classList.contains('paused')) {
    hero.style.removeProperty('--resonance');
    return;
  }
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
if ('MutationObserver' in window) {
  new MutationObserver(updatePlayer).observe(root, {attributes:true, attributeFilter:['class']});
}
listen.addEventListener('click', () => {
  if (!anthem.playing) anthem.setMuted(false);
  anthem.toggle();
});
volume.addEventListener('click', () => anthem.setMuted(!anthem.muted));
mute.addEventListener('click', () => {
  const muted = !anthem.muted;
  anthem.setMuted(muted);
  if (!muted && !anthem.playing && phase === 'journey') void anthem.play();
});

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


const caption = $('#journey-caption');
const captionKicker = $('#journey-caption-kicker');
const captionLine = $('#journey-caption-line');
let lastBeat = -1;
function updateCaption(t) {
  const early = t < 6.9;
  const beat = early ? 0 : 1;
  if (beat !== lastBeat) {
    lastBeat = beat;
    captionKicker.textContent = early ? 'A WORLD WE BUILD TOGETHER' : 'VIBECODEUNITED';
    captionLine.textContent = early ? 'The world decides what this project will shape into.' : 'We are just opening the door.';
  }
  const opacity = early ? ease(1.0,2.1,t)*ease(6.35,5.7,t)
    : ease(7.0,8.2,t)*ease(12.65,11.7,t);
  caption.style.setProperty('--caption-opacity', opacity);
  caption.style.setProperty('--caption-rise', (1-opacity)*10+'px');
}
function render(now) {
  if (motion.matches) return;
  const idle = (now-idleSince)/1000;
  const t = phase === 'journey' ? elapsed : 0;
  const energy = anthem.muted ? 0 : anthem.sample();
  const useGL = scene && !scene.lost;
  const pulse = ease(5.3,8.5,t)*ease(13.2,10.5,t);
  if (useGL) {
    scene.draw({time:idle, open:.08 + .92*opening, travel, audio:Math.min(1,energy + .32*pulse), flash:0, look:look.map(x=>x*(1-travel*.85))});
  }
  ctx.clearRect(0,0,w,h);
  if (!useGL) {
    ctx.fillStyle = '#010811';
    ctx.fillRect(0,0,w,h);
  }
  drawSpace(2.25 + Math.sin(idle*.17)*.12 + .22*t + 1.82*travel, !useGL, energy);
  // A soft, situated pool of light follows the viewer's gaze.
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const x = w*(.5 + look[0]*.46), y = h*(.5 - look[1]*.42);
  glow(ctx,x,y,Math.max(40,h*.18),'#24b8dc20');
  if (phase === 'journey') {
    const crossing = ease(11.6,13.1,t);
    // The world rises, then the camera banks toward the shipyard island
    // (right of frame) and dives in, so the plaza arrival continues the
    // same flight instead of cutting to a new page cold.
    const dive = ease(12.4,INTRO_SECONDS,t);
    film.style.setProperty('--cross', crossing);
    film.style.setProperty('--dive', dive);
    film.style.setProperty('--approach', (1 + .64 * (1 - crossing)) * (1 + 1.9 * dive * dive));
    film.style.setProperty('--origin-x', (50 + 33 * dive) + '%');
    film.style.setProperty('--origin-y', (36 - 4 * dive) + '%');
    if (crossing > 0) {
      ctx.globalAlpha = crossing*.4;
      glow(ctx,w*.5,h*.5,Math.max(w,h)*1.2,'#aefeff');
    }
    if (dive > 0) {
      // Warm harbor light swells as we descend toward the yard.
      ctx.globalAlpha = dive*.5;
      glow(ctx,w*.83,h*.32,Math.max(w,h)*.9,'#ffd9a0');
    }
  }
  ctx.restore();
  if (phase === 'journey') updateCaption(t);
}
function tick(now) {
  if (!film.open || document.hidden) return;
  const dt = Math.min(.05, Math.max(0,(now-lastFrame)/1000));
  lastFrame = now;
  const blend = 1 - Math.exp(-dt*4.5);
  look = look.map((x,i) => x+(targetLook[i]-x)*blend);
  if (phase === 'journey') {
    elapsed = Math.max(0,(now-started)/1000);
    opening = ease(.4,5.6,elapsed);
    // Slow approach, followed by a sweeping acceleration through the light.
    travel = .16*ease(1.4,7.2,elapsed)+.84*ease(7.1,INTRO_SECONDS,elapsed);
  }
  render(now);
  if (phase === 'journey' && elapsed >= INTRO_SECONDS) {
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
  root.classList.remove('landed');
  originalFocus = fromButton ? watch : null;
  if (anthem.playing) anthem.stop();
  film.style.removeProperty('--cross');
  phase = 'invite';
  opening = travel = elapsed = 0;
  look = targetLook = [0,0];
  lastBeat = -1;
  invitation.hidden = false;
  caption.hidden = true;
  film.classList.remove('is-journey');
  film.dataset.phase = phase;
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
function beginJourney() {
  if (phase !== 'invite') return;
  phase = 'journey';
  film.dataset.phase = phase;
  started = performance.now();
  elapsed = 0;
  invitation.hidden = true;
  caption.hidden = false;
  for (const [rel, href, as] of [['prefetch','/shipyard','document'],['prefetch','/assets/harbor-sky.webp','image']]) {
    const link = document.createElement('link');
    link.rel = rel; link.href = href; link.as = as;
    document.head.append(link);
  }
  film.classList.add('is-journey');
  // The only gesture starts audio if it was left enabled. A muted visitor
  // gets the same visuals without an unwanted audio download/playback.
  if (anthem.available && !anthem.muted) void anthem.play();
  if (motion.matches || document.hidden) { finish(true); return; }
  skip.focus({preventScroll:true});
  startFrames();
}
function finish(complete) {
  if (phase === 'site') return;
  phase = 'site';
  cancelAnimationFrame(frame);
  if (!complete || anthem.muted) anthem.stop();
  try { sessionStorage.setItem('vcu-seen', '1'); } catch {}
  if (complete && !motion.matches) {
    // The opening flight lands in the world: hand the arrival to the
    // shipyard so its camera descent continues this dive.
    try {
      sessionStorage.setItem('vcu-arriving', '1');
      if (anthem.playing && !anthem.muted) {
        sessionStorage.setItem('vcu-anthem', JSON.stringify({at: anthem.currentTime, when: Date.now()}));
      }
    } catch {}
    location.assign('/shipyard');
    return;
  }
  film.close();
  updatePlayer();
  if (originalFocus) originalFocus.focus({preventScroll:true});
  else $('#main').focus({preventScroll:true});
}
function lookAt(event) {
  if (!film.open || motion.matches) return;
  const rect = film.getBoundingClientRect();
  targetLook = [clamp((event.clientX-rect.left)/rect.width)*2-1,1-clamp((event.clientY-rect.top)/rect.height)*2];
}
film.addEventListener('pointermove',lookAt);
film.addEventListener('pointerleave',() => { targetLook = [0,0]; });
window.addEventListener('pageshow', event => {
  // Back/forward-cache restore after the shipyard landing: never leave
  // the visitor trapped behind the frozen opening dialog.
  if (event.persisted && film.open && phase === 'site') {
    film.close();
    updatePlayer();
    $('#main').focus({preventScroll:true});
  }
});
watch.addEventListener('click', () => showOpening(true));
enter.addEventListener('click', beginJourney);
skip.addEventListener('click', () => finish(false));
film.addEventListener('cancel',event => { event.preventDefault(); finish(false); });
window.addEventListener('resize',() => {
  if (film.open && !motion.matches) { setFrame(); render(performance.now()); }
});
let hiddenAt = null;
document.addEventListener('visibilitychange',() => {
  if (document.hidden) {
    hiddenAt = performance.now();
    cancelAnimationFrame(frame);
    if (anthem.playing) anthem.pause();
  } else {
    if (hiddenAt !== null && phase === 'journey') started += performance.now()-hiddenAt;
    hiddenAt = null;
    startFrames();
  }
  updatePlayer();
});
motion.addEventListener('change',() => {
  if (motion.matches && film.open) finish(false);
  updatePlayer();
});
watch.hidden = typeof film.showModal !== 'function';
updatePlayer();
if (root.classList.contains('awaiting') && !watch.hidden) {
  try { showOpening(false); }
  catch { finish(false); }
}
root.classList.remove('awaiting');
