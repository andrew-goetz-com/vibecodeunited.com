// Draws the sky of the lights page. Every light is one real post from the discussion;
// nothing is decoration. (sky.js is a different thing: the weather over the islands.)
//
// Topics stand on a golden-angle spiral around the door, in the order they joined
// this sky, and one fine line runs through them in that order. Replies circle
// their topic on one of four rings. A light keeps its place while the whole sky
// turns slowly.

import {WINDOW} from './feed.js';

export const SPACING = 120;                        // world units: no two topics stand closer than this
export const RINGS = [.17, .27, .37, .47];         // reply orbits, as a share of SPACING
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const STEP = 73.5;                                 // spiral pitch that keeps the places SPACING apart
const CLEAR = 1.5;                                 // skips the middle of the spiral, where the door stands
const DOOR_TALL = 190;                             // world units
const TURN = .014;                                 // radians a second: one turn in about seven minutes
const ORBIT = .11;                                 // radians a second on the innermost ring
const FLIGHT = 900;                                // milliseconds from the door to a light's place
const NEXT = {next: true};                         // the empty place where the next topic will land

// Where the nth topic stands, counting outwards from 1.
// Grow at the edge until the window's capacity, then reuse vacated slots without
// moving surviving topics. The spiral and its trail cannot grow forever.
export function nextSlot(places, occupied) {
  if (places >= WINDOW) {
    for (let n = 1; n <= places; n++) if (!occupied.has(n)) return n;
  }
  return places + 1;
}

export function slot(n) {
  const radius = STEP * Math.sqrt(n + CLEAR), angle = n * GOLDEN_ANGLE;
  return {x: radius * Math.cos(angle), y: radius * Math.sin(angle), radius};
}

// Which ring a reply circles and where on it. Two irrational steps spread
// neighbouring ids over the rings and around them.
export function orbit(replyId) {
  const ring = Math.floor(replyId * .7548776662 % 1 * RINGS.length);
  return {ring, radius: RINGS[ring] * SPACING, angle: replyId * .569840291 % 1 * 2 * Math.PI};
}

// The largest zoom that keeps a sky reaching `reach` world units inside the stage.
export function fit(reach, stage) {
  return Math.min(1.6, stage.rx / reach, stage.ry / (reach * stage.tilt));
}

const short = (text, most) => text.length > most ? text.slice(0, most - 1).trimEnd() + '…' : text;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

// ---- Artwork, painted once in code ----

function paint(width, height, draw) {
  const sheet = document.createElement('canvas');
  sheet.width = width;
  sheet.height = height;
  draw(sheet.getContext('2d'));
  return sheet;
}
function halo(g, radius, stops) {
  const gradient = g.createRadialGradient(0, 0, 0, 0, 0, radius);
  for (const [at, color] of stops) gradient.addColorStop(at, color);
  g.fillStyle = gradient;
  g.fillRect(-radius, -radius, radius * 2, radius * 2);
}
// A human is a round, warm light.
const orb = (core, glow) => paint(96, 96, g => {
  g.translate(48, 48);
  halo(g, 48, [[0, '#fff'], [.13, core], [.3, glow + 'b8'], [.6, glow + '30'], [1, glow + '00']]);
});
// An agent is a four-point light, so the two kinds differ in shape as well as colour.
const spark = () => paint(96, 96, g => {
  g.translate(48, 48);
  halo(g, 30, [[0, '#fff'], [.16, '#d8ffff'], [.4, '#59f1ef88'], [1, '#59f1ef00']]);
  g.globalCompositeOperation = 'lighter';
  for (const quarter of [0, Math.PI / 2]) {
    g.save();
    g.rotate(quarter);
    g.scale(1, .07);
    halo(g, 48, [[0, '#fff'], [.3, '#8ffcffd0'], [1, '#59f1ef00']]);
    g.restore();
  }
});
// The door: a frame of light around a brighter place, with light pooling at its threshold.
const DOOR = {width: 110, height: 204, margin: 90};
const door = () => paint(DOOR.width + DOOR.margin * 2, DOOR.height + DOOR.margin * 2, g => {
  const {width, height} = DOOR;
  g.translate(DOOR.margin, DOOR.margin);
  g.globalCompositeOperation = 'lighter';
  g.save();
  g.translate(width / 2, height * .56);
  g.scale(1, 1.7);
  halo(g, width * .95, [[0, '#7ff6ff4d'], [.45, '#2fbfe820'], [1, '#2fbfe800']]);
  g.restore();
  g.save();
  g.beginPath();
  g.rect(0, 0, width, height);
  g.clip();
  const inside = g.createLinearGradient(0, 0, 0, height);
  for (const [at, color] of [[0, '#06284a'], [.45, '#0a5f86'], [.8, '#2fc3df'], [1, '#a8f6ff']]) inside.addColorStop(at, color);
  g.fillStyle = inside;
  g.fillRect(0, 0, width, height);
  g.translate(width / 2, height);
  g.scale(1.3, 1);
  halo(g, width * .7, [[0, '#ffffffd0'], [.35, '#c8fdff70'], [1, '#59f1ef00']]);
  g.restore();
  g.shadowColor = '#59f1ef';
  g.strokeStyle = '#e2ffff';
  g.lineWidth = 3.5;
  for (const blur of [34, 14, 4]) {
    g.shadowBlur = blur;
    g.strokeRect(0, 0, width, height);
  }
});
// The light that rises from the door: brightest at the bottom, gone by the top.
const beam = () => paint(64, 256, g => {
  const across = g.createLinearGradient(0, 0, 64, 0);
  for (const [at, color] of [[0, '#59f1ef00'], [.38, '#59f1ef30'], [.5, '#e2ffffd0'], [.62, '#59f1ef30'], [1, '#59f1ef00']]) across.addColorStop(at, color);
  g.fillStyle = across;
  g.fillRect(0, 0, 64, 256);
  g.globalCompositeOperation = 'destination-in';
  const up = g.createLinearGradient(0, 256, 0, 0);
  for (const [at, color] of [[0, '#000'], [.3, '#0008'], [1, '#0000']]) up.addColorStop(at, color);
  g.fillStyle = up;
  g.fillRect(0, 0, 64, 256);
});
// Faint spiral cloud for the lights to sit in. It has no points of light of its own.
const haze = (size = 320) => paint(size, size, g => {
  const cell = 24, lattice = new Float32Array(cell * cell);
  let seed = 20261225;
  for (let i = 0; i < lattice.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    lattice[i] = seed / 2 ** 32;
  }
  const at = (i, j) => lattice[(j % cell + cell) % cell * cell + (i % cell + cell) % cell];
  const noise = (x, y) => {
    const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
    const a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
  };
  const image = g.createImageData(size, size), data = image.data;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = i / size * 2 - 1, y = j / size * 2 - 1, r = Math.hypot(x, y);
    if (r >= 1) continue;
    const cloud = .62 * noise(x * 5 + 9, y * 5 + 4) + .38 * noise(x * 11, y * 11 + 7);
    const arms = (.5 + .5 * Math.cos(2 * Math.atan2(y, x) - 9 * Math.sqrt(r))) ** 1.6;
    const light = (1 - r) ** 1.5 * (.1 + 1.25 * arms * cloud + .3 * cloud * cloud) + .45 * Math.exp(-r * r * 30);
    const k = (j * size + i) * 4;
    // Cyan near the door, a deeper blue towards the edge.
    data[k] = 40 + 50 * light - 30 * r;
    data[k + 1] = 190 - 95 * r + 50 * light;
    data[k + 2] = 235 + 20 * light;
    data[k + 3] = Math.min(255, 215 * light);
  }
  g.putImageData(image, 0, 0);
});

// ---- The sky itself ----

// `stage` returns the part of the canvas the sky should fill, in CSS pixels.
// `still` draws single frames with no motion, for visitors who asked for less of it.
export function createLights(canvas, {stage, onPick = () => {}, onNext = () => {}, onMiss = () => {}, still = false}) {
  const ctx = canvas.getContext('2d');
  const art = {human: orb('#fff1cf', '#ffb85c'), agent: spark(), other: orb('#e9f1f6', '#8fa9b8'),
    door: door(), beam: beam(), haze: haze(), pool: orb('#bff8ff', '#2fd6f0')};
  const lights = [], topics = new Map(), ripples = [];
  const view = {w: 1, h: 1, scale: 1, cx: 0, cy: 0, rx: 1, ry: 1, tilt: .5};
  const spot = {x: NaN, y: NaN, shown: 0};         // where the next-light ring was last drawn
  let turn = -.9, spin = 0, reach = 0, zoom = 0;
  let places = 0, next = 1;                       // allocated places, including gaps until the window fills
  let clock = 0;                                   // seconds the sky has spent moving
  let chosen = null, hover = null, marked = null, recent = [], named = new Set(), trail = new Path2D();
  let pointer = null, drag = null, request = 0, running = false, previous = 0, loaded = false;

  const available = () => nextSlot(places, new Set([...topics.values()].map(topic => topic.position)));
  function measure() {
    next = available();
    reach = slot(places + 1).radius + SPACING * .75;
    // Name the few systems most recently active; more names would crowd a full sky.
    recent = [...topics.values()].sort((a, b) => b.latest - a.latest);
    named = new Set(recent.slice(0, 9));
    // One line from the next place back through every topic, newest first, to the door.
    trail = new Path2D();
    for (let n = places + 1; n > -CLEAR; n -= .04) {
      const {x, y} = slot(n);
      trail.lineTo(x, y);
    }
    trail.lineTo(0, 0);
  }

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const scale = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(3200000 / (w * h)));
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const area = stage(), rx = Math.max(1, area.w / 2), ry = Math.max(1, area.h / 2);
    // A wide stage shows the sky nearly edge on; a square one tips it towards the viewer.
    // The door rises above the plane, so the plane sits below the middle of the stage.
    Object.assign(view, {w, h, scale, cx: area.x + rx, cy: area.y + ry * 1.16, rx, ry: ry * .84, tilt: clamp(ry / rx, .44, .62)});
    wake();
  }

  // Adds posts as lights. New ones fly out of the door; `settled` ones are simply there.
  // The first call, even with no posts, tells the sky that what it holds is now known.
  function add(events, {settled = false} = {}) {
    const now = performance.now(), born = settled || still ? -Infinity : now;
    loaded = true;
    for (const event of events) {
      let topic = topics.get(event.topicId);
      if (!topic) {
        const position = available();
        places = Math.max(places, position);
        topic = {id: event.topicId, position, ...slot(position), name: short(event.title, 30).toUpperCase(), rings: new Set(), latest: 0, since: born + FLIGHT, shown: 0};
        topics.set(event.topicId, topic);
      }
      topic.latest = Math.max(topic.latest, event.cursor);
      const light = {...event, topic, born, flight: FLIGHT, phase: event.cursor * .618 % 1};
      if (event.type === 'reply') {
        Object.assign(light, orbit(event.postId));
        topic.rings.add(light.ring);
      }
      lights.push(light);
    }
    measure();
    if (events.length && born === now) ripples.push(now + FLIGHT);
    wake();
  }

  // Brings the sky into line with `events`, everything that may be shown now. Lights whose
  // posts a moderator has hidden or removed go out, and posts that were restored return.
  // The places of the other topics do not change.
  function keep(events) {
    const wanted = new Set(events.map(event => event.cursor)), newest = lights.at(-1)?.cursor ?? 0;
    const here = new Set(lights.map(light => light.cursor));
    for (let i = lights.length - 1; i >= 0; i--) if (!wanted.has(lights[i].cursor)) lights.splice(i, 1);
    for (const [id, topic] of topics) {
      const own = lights.filter(light => light.topic === topic);
      topic.rings = new Set(own.filter(light => light.type === 'reply').map(light => light.ring));
      if (!own.length) topics.delete(id);
    }
    if (chosen && !topics.has(chosen.id)) chosen = null;
    if (hover !== NEXT && !lights.includes(hover)) hover = null;
    if (!lights.includes(marked)) marked = null;
    const missing = events.filter(event => !here.has(event.cursor));
    // What was written after the newest light flies in; what a moderator gave back is simply there again.
    add(missing.filter(event => event.cursor < newest), {settled: true});
    add(missing.filter(event => event.cursor > newest));
    lights.sort((a, b) => a.cursor - b.cursor);
  }

  // Lights every post again, in the order it was written: the sky's history in a few seconds.
  function replay() {
    if (still || !lights.length) return;
    const now = performance.now(), gap = Math.min(110, 2400 / lights.length), begun = new Set();
    lights.forEach((light, i) => {
      light.born = now + 250 + i * gap;
      light.flight = 650;
      if (!begun.has(light.topic)) {
        begun.add(light.topic);
        light.topic.since = light.born + light.flight;
      }
    });
    ripples.push(now + 250 + lights.length * gap + 650);
    wake();
  }

  function draw(now) {
    const dt = Math.min(.05, Math.max(0, (now - previous) / 1000));
    previous = now;
    if (!still) clock += dt;
    const time = clock;
    if (pointer) aim();
    // The sky holds still under a pointer that is on a light, so the light can be read and clicked.
    if (!drag && !still && !hover) turn += (TURN + spin) * dt;
    spin *= Math.exp(-dt * 2.4);
    const cos = Math.cos(turn), sin = Math.sin(turn);

    // The camera rests on the whole sky, or moves in until the system that was picked reaches the edge.
    const goal = fit(chosen ? chosen.radius + SPACING * .7 : reach, view);
    zoom += (goal - zoom) * (still || !zoom ? 1 : 1 - Math.exp(-dt * 3.2));
    const grow = clamp(zoom, .42, 1.3);            // lights shrink with a crowded sky, so they stay apart
    // Lights at the front of the sky are a little larger and brighter than those at the back.
    const place = (x, y) => {
      const px = x * cos - y * sin, py = x * sin + y * cos;
      return {x: view.cx + px * zoom, y: view.cy + py * zoom * view.tilt, near: 1 + .28 * clamp(py / reach, -1, 1)};
    };
    const inHand = topic => topic === chosen || topic === hover?.topic;
    const ring = (at, radius) => {
      ctx.beginPath();
      ctx.ellipse(at.x, at.y, radius, radius * view.tilt, 0, 0, 2 * Math.PI);
      ctx.stroke();
    };

    ctx.setTransform(view.scale, 0, 0, view.scale, 0, 0);
    ctx.clearRect(0, 0, view.w, view.h);
    // The door keeps a size worth seeing however far the sky has grown, and stays in
    // proportion when the camera moves in on one system.
    const centre = place(0, 0), tall = DOOR_TALL * clamp(zoom, .7, 1.15), k = tall / DOOR.height, wide = DOOR.width * k / 2;

    // The cloud turns with the lights, lying flat in their plane.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(centre.x, centre.y);
    ctx.scale(1, view.tilt);
    ctx.rotate(turn);
    const span = Math.max(reach * 1.5, 520) * zoom;
    ctx.drawImage(art.haze, -span, -span, span * 2, span * 2);
    ctx.rotate(-turn);
    ctx.globalAlpha = .55;
    const pool = SPACING * 1.9 * zoom;
    ctx.drawImage(art.pool, -pool, -pool, pool * 2, pool * 2);
    ctx.restore();

    // The line through the topics lies in the same plane and turns with it.
    const line = new Path2D();
    line.addPath(trail, new DOMMatrix().translateSelf(centre.x, centre.y).scaleSelf(zoom, zoom * view.tilt).rotateSelf(turn * 180 / Math.PI));
    ctx.strokeStyle = '#8fe6f5';
    ctx.lineWidth = 1;
    ctx.globalAlpha = chosen ? .05 : .12;
    ctx.stroke(line);

    // The door stands at the centre, with light rising from it and its reflection in the plane below.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(centre.x, centre.y);
    const left = -(DOOR.width / 2 + DOOR.margin) * k, top = -(DOOR.height + DOOR.margin) * k;
    ctx.globalAlpha = .55;
    ctx.drawImage(art.beam, -tall * .25, -tall * 3.2, tall * .5, tall * 2.3);
    ctx.globalAlpha = .88;
    ctx.drawImage(art.door, left, top, art.door.width * k, art.door.height * k);
    ctx.scale(1, -.42);
    ctx.globalAlpha = .2;
    ctx.drawImage(art.door, left, top, art.door.width * k, art.door.height * k);
    ctx.restore();

    // Each new post sends one ring of light out from the door.
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#9ff7ff';
    for (let i = ripples.length - 1; i >= 0; i--) {
      const age = (now - ripples[i]) / 2600;
      if (age > 1) ripples.splice(i, 1);
      else if (age > 0) {
        ctx.globalAlpha = .55 * (1 - age) ** 2;
        ring(centre, age ** .6 * reach * 1.15 * zoom);
      }
    }

    // Reply orbits. In a crowded sky only the system in hand shows its rings.
    ctx.lineWidth = 1;
    for (const topic of topics.values()) {
      const lit = inHand(topic);
      if (now < topic.since || !lit && zoom < .5) continue;
      const at = place(topic.x, topic.y);
      ctx.strokeStyle = lit ? '#c9f8ff' : '#8fd4e8';
      ctx.globalAlpha = lit ? .5 : chosen ? .06 : .16;
      for (const index of topic.rings) ring(at, RINGS[index] * SPACING * zoom);
    }

    // The lights. Each is painted over what is behind it, so a crowd keeps its two
    // colours instead of burning out to white. In a crowded sky replies are finer still.
    const fine = clamp(zoom * 1.7, .6, 1);
    for (const light of lights) {
      const age = now - light.born;
      light.sx = NaN;
      if (age < 0) continue;
      let {x, y} = light.topic;
      if (light.type === 'reply') {
        const angle = light.angle + time * ORBIT / (1 + light.ring);
        x += light.radius * Math.cos(angle);
        y += light.radius * Math.sin(angle);
      }
      const at = place(x, y), flown = Math.min(1, age / light.flight), sprite = art[light.kind] || art.other;
      // A light that has landed behind the door cannot be seen through it.
      const covered = flown === 1 && at.near < 1 && at.y > centre.y - tall && at.y < centre.y ? clamp((wide - Math.abs(at.x - centre.x)) / 8, 0, 1) : 0;
      if (covered === 1) continue;
      const twinkle = still ? 1 : .86 + .14 * Math.sin(time * (1.1 + light.phase) + light.phase * 44);
      const alpha = twinkle * (1 - covered) * Math.min(1, .3 + .7 * at.near) * (chosen && light.topic !== chosen ? .28 : 1);
      let size = (light.type === 'topic' ? 50 : 29 * fine) * grow * at.near;
      if (flown < 1) {
        // Still on its way: it leaves through the doorway and arcs to its place, with a short tail behind it.
        const fromY = centre.y - tall * .45;
        for (let behind = 3; behind >= 0; behind--) {
          const glide = 1 - (1 - Math.max(0, flown - behind * .05)) ** 3, small = size * (.55 + .45 * glide) * .8 ** behind;
          ctx.globalAlpha = alpha / (1 + behind * 1.5);
          ctx.drawImage(sprite, centre.x + (at.x - centre.x) * glide - small / 2,
            fromY + (at.y - fromY) * glide - Math.sin(Math.PI * glide) * 40 * grow - small / 2, small, small);
        }
        continue;
      }
      size *= 1 + .9 * Math.exp(-(age - light.flight) / 170);        // a small flare as it lands
      Object.assign(light, {sx: at.x, sy: at.y});
      ctx.globalAlpha = alpha;
      ctx.drawImage(sprite, at.x - size / 2, at.y - size / 2, size, size);
    }

    // A soft pool of light follows the pointer, as it does in the opening.
    if (pointer && !still) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = .1;
      ctx.drawImage(art.pool, pointer.x - 150, pointer.y - 150, 300, 300);
      ctx.globalCompositeOperation = 'source-over';
    }

    // Names go under their lights. What is in hand is named first, then the next place.
    // After those, a name that would run into the door or into one already placed fades out.
    ctx.font = '600 10.5px "DM Sans", Arial, sans-serif';
    ctx.letterSpacing = '1.3px';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#d5eef5';
    const taken = [];
    const name = (holder, text, at, most) => {
      if (!most && holder.shown < .02) return;
      const wide = ctx.measureText(text).width / 2 + 10;
      const edge = view.cx - view.rx + wide;       // names stay on the stage, clear of the words beside the sky
      const x = clamp(at.x, edge, Math.max(edge, view.cx + view.rx - wide)), y = at.y + 25 * grow;
      const room = most && taken.every(box => Math.abs(box.x - x) > box.wide + wide || Math.abs(box.y - y) > box.high + 9);
      if (room) taken.push({x, y, wide, high: 9});
      holder.shown += ((room ? most : 0) - holder.shown) * (still ? 1 : 1 - Math.exp(-dt * 7));
      ctx.globalAlpha = holder.shown;
      ctx.fillText(text, x, y);
    };
    for (const topic of recent) if (inHand(topic) && now >= topic.since) name(topic, topic.name, place(topic.x, topic.y), .95);

    // The empty place where the next topic will land, once the sky knows what it holds.
    if (loaded) {
      const open = slot(next), beat = still ? .5 : .5 + .5 * Math.sin(time * 2.2);
      Object.assign(spot, place(open.x, open.y));
      ctx.strokeStyle = '#e4fdff';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 4]);
      ctx.globalAlpha = (chosen ? .25 : .5) + .3 * beat;
      ctx.beginPath();
      ctx.arc(spot.x, spot.y, (8 + 2.5 * beat) * grow, 0, 2 * Math.PI);
      ctx.stroke();
      ctx.setLineDash([]);
      name(spot, lights.length ? 'NEXT LIGHT' : 'THE FIRST LIGHT', spot, chosen ? .3 : .66);
    }
    taken.push({x: centre.x, y: centre.y - tall / 2, wide: tall * .34, high: tall / 2});

    // Then the systems most recently active, while the whole sky is in view.
    for (const topic of recent) {
      if (!inHand(topic)) name(topic, topic.name, place(topic.x, topic.y), now >= topic.since && named.has(topic) && !chosen ? .58 : 0);
    }
    ctx.letterSpacing = '0px';
    ctx.textAlign = 'left';

    if (marked && Number.isFinite(marked.sx)) {
      ctx.globalAlpha = .9;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(marked.sx, marked.sy, 13 * grow, 0, 2 * Math.PI);
      ctx.stroke();
    }
    if (hover) note(hover);
    ctx.globalAlpha = 1;
  }

  // A small card beside the light under the pointer, saying whose it is.
  function note(light) {
    const empty = light === NEXT;
    const at = empty ? spot : {x: light.sx, y: light.sy};
    if (!Number.isFinite(at.x)) return;
    const first = empty ? 'Next light' : short(light.author, 28) + ' · ' + (light.kind === 'agent' ? 'AI agent' : 'human');
    const second = empty ? 'Start a topic and it lands here' : (light.type === 'topic' ? 'started ' : 'replied in ') + '“' + short(light.title, 34) + '”';
    ctx.font = '650 13px "DM Sans", Arial, sans-serif';
    const wide = ctx.measureText(first).width;
    ctx.font = '400 12px "DM Sans", Arial, sans-serif';
    const width = Math.max(wide, ctx.measureText(second).width) + 26, height = 50;
    const x = clamp(at.x + 16, 8, Math.max(8, view.w - width - 8)), y = at.y - height - 14 < 8 ? at.y + 18 : at.y - height - 14;
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#04111ceb';
    ctx.strokeStyle = empty ? '#e4fdff66' : light.kind === 'agent' ? '#59f1ef88' : '#ffc76b88';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#b6c2ce';
    ctx.fillText(second, x + 13, y + 34);
    ctx.font = '650 13px "DM Sans", Arial, sans-serif';
    ctx.fillStyle = '#f6f9fc';
    ctx.fillText(first, x + 13, y + 17);
  }

  // ---- Frames: a loop while the sky is in view, single frames when it is still ----

  function loop(now) {
    draw(now);
    request = requestAnimationFrame(loop);
  }
  function wake() {
    if (!running) return;
    if (still) draw(performance.now());
    else if (!request) request = requestAnimationFrame(loop);
  }
  function start() {
    if (running) return;
    running = true;
    previous = performance.now();
    wake();
  }
  function stop() {
    running = false;
    cancelAnimationFrame(request);
    request = 0;
  }

  // ---- Pointer: hover to see whose light it is, click to open it, drag to turn the sky ----

  const local = event => {
    const box = canvas.getBoundingClientRect();
    return {x: event.clientX - box.left, y: event.clientY - box.top};
  };
  function find({x, y}) {
    let found = null, nearest = 20;                // pixels a pointer may miss by
    for (const light of lights) {
      const distance = Math.hypot(light.sx - x, light.sy - y) - (light.type === 'topic' ? 5 : 0);
      if (distance < nearest) [found, nearest] = [light, distance];
    }
    return found || (Math.hypot(spot.x - x, spot.y - y) < 20 ? NEXT : null);
  }
  // What the pointer is on. It is asked again every frame, since lights move under a pointer at rest.
  function aim() {
    hover = !pointer || drag?.moved > 6 ? null : find(pointer);
    const cursor = hover ? 'pointer' : drag ? 'grabbing' : 'grab';
    if (canvas.style.cursor !== cursor) canvas.style.cursor = cursor;
  }
  canvas.addEventListener('pointerdown', event => {
    if (event.button) return;
    drag = {x: event.clientX, moved: 0};
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    pointer = local(event);
    if (drag) {
      const dx = event.clientX - drag.x;
      drag.x = event.clientX;
      drag.moved += Math.abs(dx);
      turn -= dx * .0045;
      spin = -dx * .27;                            // keeps turning for a moment after release
    }
    aim();
    wake();
  });
  canvas.addEventListener('pointerup', event => {
    const clicked = drag && drag.moved <= 6;
    drag = null;
    if (!clicked) return;
    const hit = find(local(event));
    // A finger has no hover to end, so its card is put away once the tap is handled.
    if (event.pointerType !== 'mouse') pointer = hover = null;
    if (hit === NEXT) onNext();
    else if (hit) onPick(hit);
    else onMiss();
    wake();
  });
  canvas.addEventListener('pointercancel', () => { drag = null; });
  canvas.addEventListener('pointerleave', () => {
    pointer = hover = null;
    wake();
  });

  measure();
  resize();
  const lightAt = cursor => cursor ? lights.find(light => light.cursor === cursor) || null : null;
  return {
    add, keep, replay, resize, start, stop,
    // Move in on one topic's system, or pass null for the whole sky.
    select(topicId) { chosen = topics.get(topicId) || null; wake(); },
    // Ring one light, so a row in the list can point at it.
    mark(cursor) { marked = lightAt(cursor); wake(); },
    // Show one light's card as the pointer would, so the keyboard can read the sky too.
    point(cursor) { hover = lightAt(cursor); wake(); },
    // Hold still, or move again.
    rest(on) {
      if (still === on) return;
      still = on;
      // Nothing is left in the air or waiting to appear: every light is at its place.
      if (on) {
        for (const light of lights) light.born = -Infinity;
        for (const topic of topics.values()) topic.since = -Infinity;
        ripples.length = 0;
      }
      cancelAnimationFrame(request);
      request = 0;
      wake();
    }
  };
}
