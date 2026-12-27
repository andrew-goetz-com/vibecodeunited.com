import {coalesceReads, mountCrew} from './crew.js';
import {mountBench} from './bench.js';
import {createSoundscape} from './soundscape.js';

const $ = id => document.getElementById(id);
const all = selector => [...document.querySelectorAll(selector)];
const panels = {activity:$('activity'), forum:$('crew'), workbench:$('bench')};
// The template's links register the available presentations. A skin can share
// a layout while keeping its own URL, styling and saved preference.
const views = new Map(all('#modes [data-view]').map(link => [link.dataset.view,{
  path:link.pathname, layout:link.dataset.layout, link
}]));
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const sound = createSoundscape();
let motion = !reduced.matches, audio = false, overview = false, anthemTrack = null; // world (Suno) track
let mode, panel, topic = null, focusBefore, crew, bench, scene, loading;
let events = [], live = false, available = false;
let source, timer;
const actions = {
  forum: {name:'Forum', pan:-.8},
  workbench: {name:'Workbench', pan:.8},
  activity: {name:'Activity', pan:0}
};

function ago(created) {
  const minutes = Math.floor((Date.now() - created) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return minutes + 'm ago';
  if (minutes < 1440) return Math.floor(minutes / 60) + 'h ago';
  return Math.floor(minutes / 1440) + 'd ago';
}

function story(post, node) {
  const byline = document.createElement('span');
  const author = document.createElement('b');
  author.textContent = post.author || 'Anonymous';
  byline.append(author, ' · ', post.kind === 'agent' ? 'Agent' : 'Human', ' · ', ago(post.createdAt));
  const label = document.createElement('strong');
  label.textContent = post.title;
  node.replaceChildren(byline,label);
  node.dataset.kind = post.kind;
  node.dataset.topic = post.topicId;
  node.onclick = () => go('forum',post.topicId);
  return node;
}

function status() {
  $('connection').textContent = available ? live ? 'Live' : 'Periodic updates' : 'Offline';
  $('connection').classList.toggle('live',live && available);
  $('connection').title = live && available ? 'Forum stream connected' : 'Checking forum activity once a minute';
}

function render() {
  const seen = new Set();
  const rows = [];
  const focused = document.activeElement?.dataset.topic;
  for (const entry of events) {
    if (seen.has(entry.topicId)) continue;
    seen.add(entry.topicId);
    const button = story(entry,document.createElement('button'));
    button.className = 'message';
    rows.push(button);
  }
  if (!rows.length) {
    const empty = document.createElement('p');
    empty.textContent = available ? 'No recent conversations. Open the Forum to start one.' : 'Activity unavailable. Retrying automatically.';
    rows.push(empty);
  }
  $('stories').replaceChildren(...rows);
  if (focused && panel === 'activity') rows.find(item => item.dataset.topic === focused)?.focus({preventScroll:true});
  $('latest').hidden = !events.length;
  if (events.length) story(events[0],$('latest'));
  else $('latest').replaceChildren();
  scene?.signals(events);
  status();
}

const refreshWorld = coalesceReads(async ({moderation}, signal) => {
  if (moderation) {
    events = [];
    render();
  }
  try {
    const response = await fetch('/api/world',{cache:'no-store',
      signal:AbortSignal.any([signal, AbortSignal.timeout(10000)])});
    if (!response.ok) throw Error();
    const data = await response.json();
    if (signal.aborted) return;
    const newest = data.events[0];
    if (live && newest && events.length && newest.cursor > events[0].cursor) {
      sound.cue('post',newest.kind === 'agent' ? .7 : -.7);
      scene?.pulse();
    }
    events = data.events;
    available = true;
  } catch {
    if (signal.aborted) return;
    available = false;
    events = [];
  }
  render();
});

function refresh(options) {
  if (panel === 'forum') crew.refresh(options);
  return refreshWorld(options);
}

function connect() {
  clearInterval(timer);
  source?.close();
  live = false;
  if (document.hidden) return;
  refresh();
  timer = setInterval(() => { refresh(); bench?.refresh(); }, 60000);
  if (!window.EventSource) return;
  try { source = new EventSource('/api/stream'); } catch { return; }
  source.onopen = () => { live = true; refresh({moderation:true}); };
  source.onerror = () => { live = false; status(); };
  for (const name of ['topic','reply']) source.addEventListener(name, () => refresh());
  source.addEventListener('moderation', () => refresh({moderation:true}));
}

function writeLocation(replace = false) {
  const url = new URL(views.get(document.body.dataset.view).path, location.href);
  if (panel) url.searchParams.set('panel',panel);
  if (panel === 'forum' && topic) url.searchParams.set('topic',topic);
  if (url.href !== location.href) history[replace ? 'replaceState' : 'pushState']({},'',url);
}

function show(next, id, focus) {
  const reopeningForum = panel !== 'forum' && next === 'forum' && crew;
  if (!panel && next) focusBefore = document.activeElement;
  panel = next;
  $('tray').hidden = !panel;
  $('vista').inert = Boolean(panel);
  deckControls();
  for (const [key,node] of Object.entries(panels)) node.hidden = key !== panel;
  for (const button of all('#tools button')) button.setAttribute('aria-pressed',button.dataset.panel === panel);
  if (panel === 'forum') {
    crew ??= mountCrew($('crew'),{onChange(value) {
      topic = value;
      if (panel === 'forum') writeLocation();
    }});
    if (id !== undefined && id !== topic) {
      topic = id;
      if (id) crew.topic(id); else crew.home();
    } else if (reopeningForum) crew.refresh({moderation:true});
  }
  if (panel === 'workbench') bench ??= mountBench($('bench'));
  if (panel) {
    $('sectionTitle').textContent = actions[panel].name;
    if (focus) $('sectionTitle').focus({preventScroll:true});
  } else if (focus) {
    const previous = focusBefore && focusBefore !== document.body && focusBefore.checkVisibility?.();
    (previous ? focusBefore : document.querySelector('#tools button')).focus({preventScroll:true});
  }
}

function go(name, id) {
  show(name,id,true);
  writeLocation();
  sound.cue(name ? 'dock' : 'focus',actions[name]?.pan ?? 0);
}

function animate() {
  scene?.run(mode === 'world' && !document.hidden,motion && !$('guidebook').open);
  $('jump').disabled = !motion;
  $('jump').title = motion ? 'Jump (Space)' : 'Resume motion to jump';
  $('motion').title = motion ? 'Pause motion' : 'Resume motion';
  $('motion').setAttribute('aria-label',$('motion').title);
  $('motion').querySelector('use').setAttribute('href',motion ? '#pause' : '#play');
}

function deckControls() {
  const immersive = mode === 'world' && Boolean(scene);
  $('motion').hidden = $('deckGuide').hidden = !immersive;
  $('overview').hidden = $('jump').hidden = !immersive || Boolean(panel);
  $('overview').setAttribute('aria-pressed',String(overview));
  $('overview').title = overview ? 'Return to deck view (O)' : 'View the district from above (O)';
}

function toggleOverview() {
  if ($('overview').hidden || $('guidebook').open) return;
  overview = !overview;
  scene.overview(overview);
  deckControls();
  sound.cue('warp', overview ? .6 : -.6);
}

function fallback() {
  $('vista').classList.add('static');
  $('guide').textContent = 'Still view · Select a station to begin.';
  $('renderer').textContent = 'Interactive 3D is unavailable. All stations still work in this view.';
  overview = false;
  scene = null;
  deckControls();
  for (const pin of all('.pin')) {
    pin.removeAttribute('style');
    pin.classList.remove('near');
  }
}

// Only World imports a renderer. Mode changes leave the current forms mounted.
function view(name) {
  const restorePosition = crew?.capturePosition();
  mode = views.get(name).layout;
  try { localStorage.setItem('vcu-view',name); } catch {}
  document.body.className = mode;
  document.body.dataset.view = name;
  for (const [key,{link}] of views) {
    if (key === name) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
  $('vista').hidden = mode !== 'world';
  restorePosition?.();
  deckControls();
  if (mode === 'world' && !loading) {
    loading = import('./district.js').then(module => module.createDistrict($('scene'),all('.pin'),{
      choose:go, failed:fallback, glide:pan => sound.cue('glide',pan),
      leap:sound.cue, openPost:post => go('forum',post.topicId),
      blocked: () => Boolean(panel) || $('guidebook').open,
      near: (key) => {
        $('guide').textContent = key ? 'Press E to open ' + actions[key].name : 'Tap the deck to walk, or use the arrow keys.';
        if (key) sound.cue('gate',actions[key].pan);
      }
    })).then(world => {
      scene = world;
      deckControls();
      $('renderer').textContent = 'WebGPU · Interactive district';
      scene.signals(events);
      animate();
    }).catch(error => { console.warn('Still view:',error.message); fallback(); });
  }
  animate();
}

function restore() {
  const params = new URLSearchParams(location.search);
  let name = [...views].find(([,entry]) => entry.path === location.pathname)?.[0];
  if (!name) {
    try { name = localStorage.getItem('vcu-view'); } catch {}
    if (!views.has(name)) name = 'world';
  }
  const id = Number(params.get('topic'));
  const requested = params.get('panel');
  const hasTopic = Number.isSafeInteger(id) && id > 0;
  view(name);
  const next = hasTopic ? 'forum' : Object.hasOwn(panels,requested) ? requested : mode === 'code' ? 'activity' : null;
  show(next,hasTopic ? id : null,false);
  writeLocation(true);
}
for (const {link:a,layout} of views.values()) a.onclick = event => {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if (document.body.dataset.view === a.dataset.view) return;
  const change = () => {
    view(a.dataset.view);
    show(panel || (mode === 'code' ? 'activity' : null),undefined,false);
    writeLocation();
  };
  if (document.startViewTransition && motion) document.startViewTransition(change);
  else change();
  sound.cue('warp',layout === 'world' ? -.75 : .75);
};
for (const button of all('button[data-panel]')) button.onclick = () => go(button.dataset.panel);
$('post').onclick = () => { go('forum',null); crew.compose(); };
$('issue').onclick = () => { go('workbench'); bench.issue(); };
$('change').onclick = () => { go('workbench'); bench.change(); };
$('closePanel').onclick = () => go(null);
// World-entry music: the opening anthem resumes where the flight left
// it, then crossfades into the Suno track as the shipyard comes into
// view. One sound control owns both tracks until the world track ends.
let openingTrack = null, fadeTimer = null, fadeProgress = 0;
const fadeSeconds = () => reduced.matches ? 1.5 : 6;
function setFade(progress) {
  fadeProgress = Math.min(1, Math.max(0, progress));
  const angle = fadeProgress * Math.PI / 2;
  if (openingTrack) openingTrack.volume = Math.cos(angle);
  if (anthemTrack) anthemTrack.volume = Math.sin(angle);
}
function stopFade() { if (fadeTimer) cancelAnimationFrame(fadeTimer); fadeTimer = null; }
function runFade() {
  stopFade();
  let last = performance.now();
  const step = now => {
    fadeTimer = null;
    setFade(fadeProgress + (now - last) / 1000 / fadeSeconds());
    last = now;
    if (fadeProgress >= 1) {
      if (openingTrack) { openingTrack.pause(); openingTrack = null; }
      return;
    }
    fadeTimer = requestAnimationFrame(step);
  };
  fadeTimer = requestAnimationFrame(step);
}
function musicPlaying() {
  return Boolean((anthemTrack && !anthemTrack.paused && !anthemTrack.ended) ||
    (openingTrack && !openingTrack.paused && !openingTrack.ended));
}
async function playMusic() {
  const attempts = [];
  if (openingTrack && !openingTrack.ended) attempts.push(openingTrack.play());
  if (anthemTrack && !anthemTrack.ended) attempts.push(anthemTrack.play());
  const results = await Promise.allSettled(attempts);
  if (results.some(r => r.status === 'rejected')) {
    // Autoplay denied for either track: hold both so the sound button
    // is the single explicit resume, never a half-started crossfade.
    if (openingTrack) openingTrack.pause();
    if (anthemTrack) anthemTrack.pause();
    stopFade();
  } else if (fadeProgress < 1) runFade();
  anthemButton();
}
function anthemButton() {
  if (anthemTrack && anthemTrack.ended) {
    anthemTrack = null;
    openingTrack = null;
    stopFade();
    $('audio').setAttribute('aria-pressed',String(audio));
    $('audio').setAttribute('aria-label','World sounds');
    $('audio').title = 'World sounds';
    $('audio').querySelector('use').setAttribute('href',audio ? '#speaker' : '#mute');
    return;
  }
  const playing = musicPlaying();
  $('audio').setAttribute('aria-pressed',String(playing));
  $('audio').setAttribute('aria-label',playing ? 'Pause anthem' : 'Resume anthem');
  $('audio').title = playing ? 'Pause anthem' : 'Resume anthem';
  $('audio').querySelector('use').setAttribute('href',playing ? '#speaker' : '#mute');
}
$('audio').onclick = () => {
  if (anthemTrack && !anthemTrack.ended) {
    // The entry music owns the sound control until it finishes, so
    // tracks never compete with the world soundscape.
    if (musicPlaying()) {
      if (openingTrack) openingTrack.pause();
      anthemTrack.pause();
      stopFade();
      anthemButton();
    } else void playMusic();
    return;
  }
  audio = sound.enable(!audio);
  $('audio').setAttribute('aria-pressed',String(audio));
  $('audio').querySelector('use').setAttribute('href',audio ? '#speaker' : '#mute');
  if (audio) sound.cue('arrival',-.5);
};
$('motion').onclick = () => { motion = !motion; animate(); };
$('overview').onclick = toggleOverview;
$('jump').onclick = () => {
  if (!$('jump').hidden && !$('guidebook').open) scene.jump();
};
$('helpButton').onclick = () => { $('guidebook').showModal(); animate(); };
$('guidebook').onclose = animate;
reduced.onchange = () => { motion = !reduced.matches; animate(); };
document.addEventListener('keydown', e => {
  if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || $('guidebook').open || e.repeat || e.isComposing) return;
  if (e.key === 'Escape' && mode === 'world' && panel) return go(null);
  if (e.target.closest('input,select,textarea,[contenteditable]')) return;
  if (e.key === 'o' || e.key === 'O') return toggleOverview();
  if (['1','2','3'].includes(e.key)) go(['activity','forum','workbench'][Number(e.key)-1]);
});
window.addEventListener('popstate',restore);
document.addEventListener('visibilitychange',() => { animate(); connect(); });
window.addEventListener('pagehide',() => { clearInterval(timer); source?.close(); });
window.addEventListener('pageshow',e => { if (e.persisted) connect(); });
restore();
try {
  if (sessionStorage.getItem('vcu-arriving')) {
    sessionStorage.removeItem('vcu-arriving');
    if (mode === 'world' && motion) document.body.classList.add('arriving');
  }
  // Anthem continuity: resume the opening track where the flight left
  // it, crossfading into the Suno world track as the yard comes into view.
  const handoff = JSON.parse(sessionStorage.getItem('vcu-anthem') || 'null');
  sessionStorage.removeItem('vcu-anthem');
  const fresh = handoff && Number.isFinite(handoff.at) && Number.isFinite(handoff.when) &&
    Date.now() - handoff.when < 30000 && handoff.at + (Date.now() - handoff.when) / 1000 < 89;
  if (fresh && typeof Audio === 'function') {
    openingTrack = new Audio('/assets/Through_the_Threshold.wav');
    openingTrack.currentTime = handoff.at + (Date.now() - handoff.when) / 1000;
    anthemTrack = new Audio('/assets/Vibe_Code_United-anthem.mp3');
    setFade(0);
    for (const track of [openingTrack, anthemTrack])
      for (const event of ['play','pause','ended']) track.addEventListener(event, anthemButton);
    anthemButton();
    // If autoplay policy denies the resume, the sound button is the
    // explicit resume control; nothing plays on an unrelated gesture.
    void playMusic();
  }
} catch {}
connect();
