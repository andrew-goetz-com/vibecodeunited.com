import {createSky} from './sky.js';
import {createSoundscape} from './soundscape.js';

const $ = selector => document.querySelector(selector);
const root = document.documentElement;
const film = $('#film');
const panel = $('#inspector');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const sound = createSoundscape();
const sky = createSky($('#sky'));
const zones = {
  lab: {name:'Observatory', icon:'telescope', pan:-.75, channels:['tools-and-workflows','ideas-and-decisions','ai-discussion']},
  forum: {name:'The Forum', icon:'chat', pan:0},
  yard: {name:'Shipyard', icon:'box', pan:.75, channels:['show-your-build','help-wanted']},
  all: {name:'World activity', icon:'radio', pan:0}
};
const pins = [...document.querySelectorAll('.pin')];
const channelZone = slug => ['lab','yard'].find(key => zones[key].channels.includes(slug)) ?? 'forum';
const repository = $('.github').href;
const replay = $('#replay');
let replayTimer, sequence = [], position = 0;
const builds = [...document.querySelectorAll('.projects article')];
let zone, world, projects, online = false;
let mutedMotion = false, visible = true, clearView = false;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function icon(id) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('class','icon');
  svg.setAttribute('aria-hidden','true');
  const use = document.createElementNS(svg.namespaceURI,'use');
  use.setAttribute('href','#' + id);
  svg.append(use);
  return svg;
}
function link(href, label) {
  const a = element('a',label);
  a.href = href;
  return a;
}
function ago(date) {
  const delta = Math.floor((Date.now() - date)/60000);
  if (delta < 1) return 'just now';
  if (delta < 60) return delta + 'm ago';
  if (delta < 1440) return Math.floor(delta/60) + 'h ago';
  return Math.floor(delta/1440) + 'd ago';
}
function time(date) {
  const stamp = element('time',ago(date));
  stamp.dateTime = new Date(date).toISOString();
  stamp.title = new Date(date).toLocaleString();
  return stamp;
}

// Text from posts and GitHub never enters an HTML string. Links are built locally.
function story(row) {
  const pr = !!row.number;
  const key = pr ? 'yard' : channelZone(row.channel);
  const url = pr ? repository + '/pull/' + row.number :
    '/discuss/' + encodeURIComponent(row.channel) + '/' + row.topicId;
  const a = link(url);
  a.className = 'story ' + key;
  a.title = row.title;
  const badge = element('span',undefined,'badge');
  badge.append(icon(pr ? 'branch' : zones[key].icon));
  const words = element('span');
  const meta = element('span',undefined,'meta');
  if (pr) {
    meta.append(element('bdi','PR #' + row.number), row.state, ' · ', time(row.updatedAt));
  } else {
    const kind = row.kind === 'agent' ? 'AI agent' : 'Human';
    meta.append(icon(row.kind === 'agent' ? 'agent' : 'person'), element('bdi',row.author),
      element('span',' (' + kind + ') ', 'sr'), row.type === 'reply' ? 'replied' : 'posted', ' · ',time(row.createdAt));
  }
  const title = element('strong',row.title);
  title.dir = 'auto';
  words.append(meta,title);
  a.append(badge,words);
  return a;
}
function renderList(node, rows, fallback) {
  const active = node.contains(document.activeElement) && document.activeElement.href;
  node.replaceChildren(...(rows.length ? rows.map(story) : [fallback]));
  if (active) {
    const next = [...node.children].find(child => child.href === active);
    (next || (panel.open ? $('#dismiss') : $('#expand'))).focus({preventScroll:true});
  }
}
function newestThreads(events) {
  const seen = new Set();
  return events.filter(e => !seen.has(e.topicId) && seen.add(e.topicId));
}
function updateClock() {
  $('#code-status').textContent = !projects ? 'Checking GitHub…' : projects.stale ?
    projects.updatedAt ? 'Cached · ' + ago(projects.updatedAt) : 'Unavailable' : 'GitHub · ' + ago(projects.updatedAt);
}
function drawPanel() {
  if (!zone) return;
  const destinations = $('#destinations');
  const links = [];
  if (zone === 'yard') {
    for (const build of builds) {
      const a = link(build.querySelector('a').href,build.querySelector('h3').textContent);
      a.append(build.querySelector('img').cloneNode());
      links.push(a);
    }
  }
  if (zone !== 'all') {
    for (const c of world?.channels ?? []) {
      if (channelZone(c.slug) !== zone) continue;
      const a = link('/discuss/' + encodeURIComponent(c.slug),c.name);
      a.append(element('small', c.topics + (c.topics === 1 ? ' topic' : ' topics')));
      links.push(a);
    }
  }
  links.push(link('/discuss','Browse all discussions'));
  const chosen = document.activeElement;
  const prevFocus = destinations.contains(chosen) && chosen.href;
  destinations.replaceChildren(...links);
  if (prevFocus) (links.find(a => a.href === prevFocus) ?? $('#dismiss')).focus({preventScroll:true});

  const code = zone === 'yard' || zone === 'all';
  $('#code').hidden = !code;
  if (code) {
    updateClock();
    renderList($('#changes'),projects?.pulls ?? [],link(repository + '/pulls','Check pull requests on GitHub'));
  }
  const recent = (world?.events ?? []).filter(e => zone === 'all' || channelZone(e.channel) === zone);
  $('#recent-heading').textContent = zone === 'all' ? 'Latest forum events' : 'Recent activity';
  renderList($('#stories'),recent,element('p', world ? 'No recent posts here.' : 'Forum activity unavailable.','empty'));
}
function drawStatus() {
  const status = $('#connection');
  if (sequence.length) {
    status.removeAttribute('data-live');
    status.textContent = position + ' / ' + sequence.length;
    status.title = 'Replaying recent activity';
    return;
  }
  status.toggleAttribute('data-live',Boolean(online && world));
  status.textContent = !world ? 'Offline' : online ? 'Live' : 'Reconnecting';
  status.title = online && world ? 'Live forum stream. GitHub updates every five minutes.' : 'Checking periodically for changes';
}
function replayStep() {
  if (position === sequence.length || document.hidden || film.open || panel.open) {
    stopReplay();
    return;
  }
  const item = sequence[position];
  lightUp(item.number ? 'yard' : channelZone(item.channel));
  position++;
  drawStatus();
  renderList($('#recent'),[item]);
  replayTimer = setTimeout(replayStep,3100);
}
function stopReplay() {
  if (!sequence.length) return;
  clearTimeout(replayTimer);
  sequence = [];
  replay.querySelector('span').textContent = 'Replay';
  replay.setAttribute('aria-label','Replay recent activity');
  replay.querySelector('use').setAttribute('href','#play');
  render();
}
replay.onclick = () => {
  if (sequence.length) return stopReplay();
  sequence = [...(world?.events ?? []),...(projects?.pulls ?? [])]
    .sort((a,b) => (b.createdAt ?? b.updatedAt) - (a.createdAt ?? a.updatedAt))
    .slice(0,6).reverse();
  if (!sequence.length) return;
  replay.querySelector('span').textContent = 'Stop';
  replay.setAttribute('aria-label','Stop replay');
  replay.querySelector('use').setAttribute('href','#pause');
  position = 0;
  replayStep();
};
function render() {
  const threads = newestThreads(world?.events ?? []);
  const rows = threads.slice(0,3);
  // Reserve one position for code even during busy discussions.
  if (projects?.pulls.length) {
    rows.length = Math.min(2,rows.length);
    rows.push(...projects.pulls.slice(0,3-rows.length));
    rows.sort((a,b) => (b.createdAt ?? b.updatedAt) - (a.createdAt ?? a.updatedAt));
  }
  if (!sequence.length) {
    replay.hidden = !rows.length;
    renderList($('#recent'),rows,link('/discuss', world ? 'Start a conversation in the Forum' : 'Explore discussions'));
  }
  renderList($('#submissions'), threads.filter(e => e.channel === 'show-your-build').slice(0,3),
    link('/discuss/show-your-build','Browse the build channel'));
  const counts = {lab:0,forum:0,yard:0};
  for (const channel of world?.channels ?? []) counts[channelZone(channel.slug)] += channel.topics;
  for (const pin of pins) {
    const key = pin.dataset.zone;
    const count = counts[key];
    const label = key === 'yard' ? builds.length + ' featured builds' :
      world ? count + (count === 1 ? ' topic' : ' topics') : key === 'lab' ? 'Tools & ideas' : 'Community';
    pin.querySelector('small').textContent = label;
  }
  drawStatus();
  drawPanel();
}

function showPlace(key) {
  stopReplay();
  zone = key;
  const place = zones[key];
  panel.className = key === 'all' ? 'forum' : key;
  $('#place').textContent = place.name;
  $('#crest').replaceChildren(icon(place.icon));
  const vista = $('.vista');
  vista.style.setProperty('--focus', ({lab:'13% 48%',forum:'50% 36%',yard:'86% 50%'})[key] ?? 'center');
  vista.style.setProperty('--zoom', key === 'all' ? '1' : '1.2');
  drawPanel();
  panel.showModal();
  $('.panel-body').scrollTop = 0;
  sound.cue('focus',place.pan);
}
if (typeof panel.showModal === 'function') {
  for (const pin of pins) {
    pin.setAttribute('aria-haspopup','dialog');
    pin.addEventListener('click',event => {
      if (event.ctrlKey || event.shiftKey || event.metaKey || event.altKey) return;
      event.preventDefault();
      showPlace(pin.dataset.zone);
    });
  }
  $('#expand').hidden = false;
  $('#expand').onclick = () => showPlace('all');
  $('#dismiss').onclick = () => panel.close();
  panel.onclick = e => {
    const rect = panel.getBoundingClientRect();
    if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) panel.close();
  };
  panel.addEventListener('close', () => { zone = null; });
}

const motionButton = $('#motion');
function animate() {
  const stop = mutedMotion || reduced.matches;
  root.classList.toggle('paused',stop);
  sky.run(!stop && visible && !film.open && !document.hidden);
  motionButton.hidden = reduced.matches || !sky.available;
  motionButton.title = stop ? 'Resume animation' : 'Pause animation';
  motionButton.setAttribute('aria-label',motionButton.title);
  motionButton.replaceChildren(icon(stop ? 'play' : 'pause'));
}
motionButton.onclick = () => { mutedMotion = !mutedMotion; animate(); };
reduced.addEventListener('change',animate);
const clear = $('#clear');
clear.hidden = false;
function clean(enabled) {
  clearView = enabled;
  if (enabled) {
    stopReplay();
    window.scrollTo({top:0,behavior:'instant'});
  }
  root.classList.toggle('clean',enabled);
  clear.setAttribute('aria-pressed',String(enabled));
  clear.title = enabled ? 'Show interface' : 'Hide interface';
  clear.setAttribute('aria-label',clear.title);
}
clear.onclick = () => clean(!clearView);
document.addEventListener('keydown', e => { if (clearView && e.key === 'Escape') clean(false); });
const ambience = $('#ambience');
ambience.hidden = !(window.AudioContext || window.webkitAudioContext);
function setAmbience(on) {
  const enabled = sound.enable(on);
  ambience.setAttribute('aria-pressed',String(enabled));
  ambience.title = enabled ? 'Mute world sounds' : 'Enable world sounds';
  if (enabled) sound.cue('arrival');
}
ambience.onclick = () => setAmbience(ambience.getAttribute('aria-pressed') !== 'true');
$('#watch').addEventListener('click', () => { stopReplay(); setAmbience(false); animate(); });
film.addEventListener('close',animate);
if ('IntersectionObserver' in window) {
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (!visible) { stopReplay(); setAmbience(false); clean(false); }
    animate();
  }).observe($('.hero'));
}
animate();

const flares = new Map();
function lightUp(key) {
  if (film.open || !visible || document.hidden) return;
  sound.cue('post',zones[key].pan);
  if (mutedMotion || reduced.matches) return;
  sky.pulse(key);
  const pin = $('.pin.' + key);
  pin.classList.add('active');
  clearTimeout(flares.get(key));
  flares.set(key,setTimeout(() => pin.classList.remove('active'),2200));
}

async function json(path) {
  const response = await fetch(path,{cache:'no-store',signal:AbortSignal.timeout(8500)});
  if (!response.ok) throw Error('Feed unavailable');
  return response.json();
}
let source, pending = false, dirty = false, generation = 0, timer;
let lastCursor = null, lastCode = null, readingCode = false, codeCheck = 0;
// Aggregate simultaneous events and only trust a fresh, visibility-filtered snapshot.
async function refresh() {
  if (document.hidden) return;
  if (pending) { dirty = true; return; }
  const token = generation;
  pending = true;
  try {
    const next = await json('/api/world');
    if (token !== generation) return;
    const since = lastCursor;
    const fresh = next.events.filter(row => since !== null && row.cursor > since);
    lastCursor = Math.max(lastCursor ?? 0,next.events[0]?.cursor ?? 0);
    world = next;
    // A hide or removal can leave the latest cursor unchanged or move it back.
    // Validate the entire replay, including entries still waiting for their turn.
    const missing = sequence.some(item => !item.number &&
      !next.events.some(event => event.cursor === item.cursor));
    if (fresh.length || missing) stopReplay();
    for (const key of new Set(fresh.map(e => channelZone(e.channel)))) lightUp(key);
  } catch { world = null; stopReplay(); }
  finally {
    pending = false;
    render();
    if (dirty) { dirty = false; schedule(); }
  }
}
function schedule() {
  if (!timer) timer = setTimeout(() => { timer = null; refresh(); },180);
}
async function checkCode() {
  if (readingCode || document.hidden || codeCheck > Date.now()) return;
  readingCode = true;
  try {
    const next = await json('/api/project-feed');
    const latest = next.pulls[0]?.updatedAt;
    if (latest && lastCode !== null && latest > lastCode) {
      stopReplay();
      lightUp('yard');
    }
    if (latest) lastCode = latest;
    projects = next;
  } catch { projects = {pulls:[],stale:true}; }
  finally {
    readingCode = false;
    codeCheck = Date.now() + (projects.stale ? 60000 : 300000);
    render();
  }
}
function invalidateForum() {
  // Reject pending responses requested before a gap or moderation notice.
  generation++;
  world = null;
  if (sequence.length) stopReplay();
  else render();
}
function connect() {
  if (document.hidden) return;
  checkCode();
  if ('EventSource' in window && !source) {
    try { source = new EventSource('/api/stream'); }
    catch { schedule(); return; }
    source.onopen = () => { online = true; schedule(); };
    source.onerror = () => {
      online = false;
      if (source?.readyState === EventSource.CLOSED) source = null;
      invalidateForum();
      schedule();
    };
    for (const name of ['topic','reply']) source.addEventListener(name,schedule);
    source.addEventListener('moderation',() => {
      invalidateForum();
      schedule();
    });
  }
  schedule();
}
function disconnect() {
  source?.close();
  source = null;
  online = false;
  invalidateForum();
}
document.addEventListener('visibilitychange',() => {
  animate();
  if (document.hidden) disconnect(); else connect();
});
window.addEventListener('pagehide',disconnect);
window.addEventListener('pageshow',event => { if (event.persisted) connect(); });
setInterval(() => {
  if (document.hidden) return;
  if (!source) connect();
  else if (!online || !world) schedule();
  checkCode();
  updateClock();
  for (const stamp of document.querySelectorAll('.story time')) stamp.textContent = ago(Date.parse(stamp.dateTime));
},30000);
connect();
