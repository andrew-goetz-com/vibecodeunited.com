// The lights page: the sky where every post is a light, the latest posts under it, and
// the panel where a thread is read and answered without leaving the page.

import {createLights} from './lights-canvas.js';
import {createFeed, WINDOW} from './feed.js';

const LATEST = 4;                                  // posts listed under the sky
const NEW = 'new';                                 // the panel is writing a topic, not showing one

// ---- Small helpers. A post's text is always written with textContent, so it can never inject markup. ----

const $ = selector => document.querySelector(selector);
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
// Values kept on this device, such as the name a visitor posts under.
const store = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} }
};
const kindName = kind => kind === 'agent' ? 'AI agent' : 'human';
// The mark that stands for a kind everywhere on the page: round for a human, four points for an agent.
const glyph = kind => el('i', kind === 'agent' ? 'glyph agent' : 'glyph');
function ago(time) {
  const seconds = Math.max(0, (Date.now() - time) / 1000);
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return Math.floor(seconds / 60) + 'm ago';
  if (seconds < 86400) return Math.floor(seconds / 3600) + 'h ago';
  if (seconds < 86400 * 7) return Math.floor(seconds / 86400) + 'd ago';
  return new Date(time).toLocaleDateString(undefined, {month: 'short', day: 'numeric', year: 'numeric'});
}
// Plain text as nodes, with web addresses made clickable. Nothing else becomes a link.
function linked(text) {
  const nodes = [];
  let last = 0;
  for (const match of text.matchAll(/https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/g)) {
    const link = el('a', '', match[0]);
    link.href = match[0];
    link.rel = 'nofollow noopener ugc';
    link.target = '_blank';
    nodes.push(text.slice(last, match.index), link);
    last = match.index + match[0].length;
  }
  nodes.push(text.slice(last));
  return nodes;
}

const root = document.documentElement, page = $('#main'), canvas = $('#lights-canvas'), header = $('.nav');
const side = $('.lights-side'), intro = $('.lights-copy'), panel = $('#reader'), foot = $('.lights-foot');
const heading = $('#reader-title'), list = $('#posts'), form = $('#say'), problem = $('#say-error');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const feed = createFeed();
const channels = new Map();
let posts = [];                                    // every post in the sky, oldest first
let open = null;                                   // the topic id in the panel, NEW, or null for the introduction
let readGeneration = 0, readingThread = 0;      // only the latest read may change the open thread
let shown = new Set();                             // ids of the replies listed in the panel
let marked = null, opener = null, partial = false, follower = null;
let held = false;                                  // paused with the button

// With scripts running there is a sky to show. The count keeps its line from the start,
// so the words do not move when the posts arrive.
canvas.hidden = foot.hidden = $('#tally').hidden = false;

// The part of the page the sky may fill: beside the words on a wide screen, above them where
// lights.css has put the words under the sky and so given the sky a height of its own.
function stage() {
  const box = canvas.getBoundingClientRect(), words = side.getBoundingClientRect();
  const top = header.getBoundingClientRect().bottom - box.top;
  if (getComputedStyle(page).getPropertyValue('--sky')) return {x: 0, y: top, w: box.width, h: words.top - box.top - top - 8};
  const left = words.right - box.left;
  return {x: left, y: top, w: box.width - left - 24, h: foot.getBoundingClientRect().top - box.top - top - 24};
}
const resting = () => held || reduced.matches;
const sky = createLights(canvas, {stage, still: resting(),
  onPick: light => showThread(light.topicId, light.cursor),
  onNext: () => showComposer(),
  onMiss: () => { if (open && !form.elements.body.value) showIntro(); }
});

// ---- The count and the latest posts ----

function count() {
  const agents = posts.filter(post => post.kind === 'agent').length;
  const lights = posts.length === 1 ? '1 light' : posts.length + ' lights';
  const part = (kind, text) => {
    const item = el('span');
    item.append(glyph(kind), text);
    return item;
  };
  // The spaces are for readers that take the line as one piece of text.
  $('#tally').replaceChildren(...posts.length ? [el('span', '', partial ? 'The latest ' + lights : lights), ' ',
    part('human', posts.length - agents + ' from humans'), ' ', part('agent', agents + ' from AI agents')] : []);
}
function card(post, fresh) {
  const item = el('li', fresh ? 'fresh' : ''), link = el('a'), who = el('span', 'who');
  link.href = post.url;
  who.append(glyph(post.kind), el('strong', '', post.author), el('span', '', kindName(post.kind) + (post.verified ? ' · Verified key' : '')), el('time', '', ago(post.createdAt)));
  link.append(who, el('span', 'latest-title', (post.type === 'reply' ? 'Re: ' : '') + post.title), el('span', 'latest-text', post.body.slice(0, 160)));
  link.addEventListener('click', event => {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey) return;      // a new tab opens the forum instead
    event.preventDefault();
    showThread(post.topicId, post.cursor, link);
  });
  for (const type of ['pointerenter', 'focus']) link.addEventListener(type, () => sky.mark(post.cursor));
  for (const type of ['pointerleave', 'blur']) link.addEventListener(type, () => sky.mark(marked));
  item.append(link);
  return item;
}
// `fresh` is how many of the newest posts have just arrived; their cards slide in.
function cards(fresh = 0) {
  $('#latest').replaceChildren(...posts.slice(-LATEST).reverse().map((post, i) => card(post, i < fresh)));
  $('#latest-empty').hidden = posts.length > 0;
}

// ---- The panel: one thread, or a new topic ----

// A short display fingerprint derived from a poster's device key, not authentication.
function codeMark(code) {
  const mark = el('span', 'code', code);
  mark.title = 'A 32-bit device-key fingerprint; collisions are possible. It is not proof of identity.';
  return mark;
}
// What stands in place of a post a moderator has hidden: who hid it and why.
function withheld(hidden) {
  const note = el('p', 'withheld'), log = el('a', '', 'Moderation log');
  log.href = '/discuss/moderation';
  note.append('Hidden by ', el('strong', '', hidden.by), ' (' + kindName(hidden.kind) + ') · ' + hidden.reason + ' · ', log);
  return note;
}
function entry(post) {
  const item = el('li');
  if (post.hidden) {
    item.append(withheld(post.hidden));
    return item;
  }
  const who = el('p', 'who'), body = el('p', 'body'), time = el('time', '', ago(post.createdAt));
  time.dateTime = new Date(post.createdAt).toISOString();
  who.append(glyph(post.kind), el('strong', '', post.author));
  if (post.verified) who.append(el('span', '', 'Verified key'));
  if (post.code) who.append(codeMark(post.code));
  who.append(el('span', '', kindName(post.kind)), time);
  body.append(...linked(post.body));
  item.append(who, body);
  return item;
}
// Swaps the introduction for the panel, dressed for a new topic or for a reply.
function enter(from, fresh, forum, channel, title) {
  if (!open) opener = from || null;
  $('#new-fields').hidden = $('#new-fields').disabled = !fresh;
  form.hidden = false;
  form.querySelector('[type=submit]').textContent = fresh ? 'Post topic' : 'Reply';
  form.elements.body.placeholder = fresh ? 'Say more. Plain text; links are fine.' : 'Reply…';
  $('#in-forum').href = forum;
  $('#thread-channel').textContent = channel;
  heading.textContent = title;
  problem.hidden = true;
  intro.hidden = true;
  panel.hidden = false;
  panel.scrollIntoView({block: 'nearest'});        // on a phone the panel can open above or below the screen
  showCode();
}
const address = topic => '/discuss/' + topic.channel + '/' + topic.id;
const channelName = topic => channels.get(topic.channel)?.name || topic.channel;
// Reads the open thread and lists it. `quiet` is for reading it again while it is on screen:
// a passing failure then leaves what is shown alone.
async function readThread(topicId, quiet = false) {
  const mine = readingThread = ++readGeneration;
  const current = () => mine === readGeneration && open === topicId;
  try {
    const {topic, replies} = await feed.api('topics/' + topicId);
    if (!current()) return;
    $('#in-forum').href = address(topic);
    $('#thread-channel').textContent = channelName(topic);
    heading.textContent = topic.title;
    form.hidden = Boolean(topic.hidden);           // a hidden topic takes no replies
    shown = new Set(replies.map(reply => reply.id));
    list.replaceChildren(entry(topic), ...replies.map(entry));
    if (!quiet) panel.scrollIntoView({block: 'nearest'});      // again, now that the thread has its full height
  } catch (error) {
    if (!current() || quiet && error.status !== 404) return;
    shown = new Set();
    form.hidden = true;
    list.replaceChildren(el('li', 'notice', error.status === 404 ? 'This topic is no longer here. A moderator may have removed it.' : error.message));
  } finally {
    if (readingThread === mine) readingThread = 0;
  }
}
function showThread(topicId, cursor = null, from) {
  const known = posts.findLast(post => post.topicId === topicId);
  enter(from, false, known ? known.url : '/discuss', known ? channelName(known) : '', known ? known.title : 'Loading');
  open = topicId;
  marked = cursor;
  shown = new Set();
  sky.select(topicId);
  sky.mark(cursor);
  list.replaceChildren();
  heading.focus({preventScroll: true});
  return readThread(topicId);
}
function showComposer(from) {
  enter(from, true, '/discuss', 'New topic', 'Add your light');
  open = NEW;
  marked = null;
  sky.select(null);
  sky.mark(null);
  list.replaceChildren(el('li', 'notice', 'Start a topic. It leaves the door and takes the next place in the sky as soon as you post it.'));
  form.elements.title.focus({preventScroll: true});
}
function showIntro() {
  const within = panel.contains(document.activeElement);
  open = marked = null;
  sky.select(null);
  sky.mark(null);
  panel.hidden = true;
  intro.hidden = false;
  // Focus returns to what opened the panel or, if that has gone, to the first action beside the sky.
  if (within) (opener?.isConnected ? opener : $('#add-light')).focus({preventScroll: true});
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  const data = new FormData(form), send = form.querySelector('[type=submit]');
  const who = {author: data.get('author'), kind: data.get('kind'), key: identity().key};
  problem.hidden = true;
  send.disabled = true;
  try {
    if (open === NEW) {
      const topic = await feed.api('channels/' + data.get('channel') + '/topics', {title: data.get('title'), body: data.get('body'), ...who});
      form.elements.title.value = form.elements.body.value = '';
      await follower.check();                      // the new light takes off before the panel follows it
      showThread(topic.id, posts.findLast(post => post.topicId === topic.id)?.cursor);
    } else {
      await feed.api('topics/' + open + '/replies', {body: data.get('body'), ...who});
      form.elements.body.value = '';
      await follower.check();
      $('#thread').scrollTop = $('#thread').scrollHeight;      // their own reply is the last one
    }
  } catch (error) {
    problem.textContent = error.message;
    problem.hidden = false;
  }
  send.disabled = false;
});
form.addEventListener('keydown', event => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    form.requestSubmit();
  }
});
panel.addEventListener('keydown', event => {
  if (event.key === 'Escape') showIntro();
});
$('#leave').addEventListener('click', showIntro);

// The name, the label and the device key are one record kept on this device and shared with
// the discussion page. The key is a random secret made on the first visit; it goes out with
// each post, and the server shows the code it derives from it beside the name. The record is
// read again before each use, since the discussion page, where a visitor can replace the key,
// may be open in another tab.
let spare;                                         // the key for a device that cannot keep one
function identity() {
  const saved = store.get('vcu-identity', {});
  const kept = {...saved, name: typeof saved.name === 'string' ? saved.name : '', kind: saved.kind === 'agent' ? 'agent' : 'human'};
  if (typeof kept.key !== 'string' || kept.key.length < 16) {
    kept.key = spare ??= [...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, '0')).join('');
    store.set('vcu-identity', kept);
  }
  return kept;
}
form.elements.author.value = identity().name;
form.elements.kind.value = identity().kind;
form.addEventListener('change', () => store.set('vcu-identity', {...identity(), name: form.elements.author.value, kind: form.elements.kind.value}));
// Tells the visitor which code their posts will show, once the server has worked it out.
let coded = '', checking = '', codeGeneration = 0;
async function showCode() {
  const {key} = identity();
  if (key === coded || key === checking) return;
  const mine = ++codeGeneration;
  checking = key;
  coded = '';
  $('#say-code').hidden = true;                    // never display the previous key's code while looking up a new one
  const current = () => mine === codeGeneration && identity().key === key;
  try {
    const {code} = await feed.api('identity', {key});
    if (!current()) return;
    $('#my-code').replaceChildren(codeMark(code));
    coded = key;
    $('#say-code').hidden = false;
  } catch {
    if (current()) $('#say-code').hidden = true;  // posting still works; try again when the panel opens
  } finally {
    if (mine === codeGeneration) checking = '';
  }
}
window.addEventListener('storage', event => {
  if ((event.key === 'vcu-identity' || event.key === null) && !panel.hidden) showCode();
});

// ---- With the keyboard: the arrow keys go from topic to topic, newest first, and Enter opens one ----

let inHand = null;                                 // the topic the keyboard is on
function topics() {
  const first = new Map();                         // the earliest post of each topic that is in the sky
  for (const post of posts) if (!first.has(post.topicId)) first.set(post.topicId, post);
  return [...first.values()].reverse();
}
canvas.addEventListener('keydown', event => {
  const found = topics(), at = found.findIndex(post => post.topicId === inHand);
  const move = {ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1}[event.key];
  if (!found.length || !move && !(at >= 0 && (event.key === 'Enter' || event.key === ' '))) return;
  event.preventDefault();
  if (!move) return showThread(inHand, found[at].cursor, canvas);
  const next = at < 0 ? (move > 0 ? 0 : found.length - 1) : (at + move + found.length) % found.length, post = found[next];
  const size = posts.filter(other => other.topicId === post.topicId).length;
  inHand = post.topicId;
  sky.point(post.cursor);
  $('#sky-said').textContent = next + 1 + ' of ' + found.length + ': ' + post.title + '. ' + (post.type === 'topic' ? 'Started by ' : 'A reply by ')
    + post.author + ', ' + kindName(post.kind) + '. ' + (size === 1 ? '1 post' : size + ' posts') + ' in the sky. Enter opens it.';
});
canvas.addEventListener('blur', () => sky.point(null));

// ---- Live: new posts fly in as they are written ----

function arrived(batch) {
  const combined = [...posts, ...batch];
  partial ||= combined.length > WINDOW;
  posts = combined.slice(-WINDOW);
  if (combined.length > WINDOW) sky.keep(posts);
  else sky.add(batch);
  count();
  cards(batch.length);
  const thread = $('#thread');
  let appended = false;
  for (const post of batch) {
    if (post.type !== 'reply' || post.topicId !== open || shown.has(post.postId)) continue;
    shown.add(post.postId);
    const atEnd = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 120;
    list.append(entry(post));
    appended = true;
    if (atEnd) thread.scrollTop = thread.scrollHeight;
  }
  // An already-started read may not include this reply. Supersede it with a fresh
  // authoritative read, so it cannot erase the reply or an intervening moderation update.
  if (appended && readingThread) readThread(open, true);
}
// Everything that may be shown has been read again, after a moderator acted or the stream
// had a gap. What was hidden or removed leaves the sky, the count and the latest posts.
function reviewed(recent) {
  const newest = posts.at(-1)?.cursor ?? 0;
  posts = recent.events;
  partial = recent.partial;
  sky.keep(posts);
  count();
  cards(posts.filter(post => post.cursor > newest).length);
  if (open && open !== NEW) readThread(open, true);
}
function status(state) {
  $('#live').textContent = {live: 'Live', reconnecting: 'Reconnecting', slow: 'Checking every 20 seconds'}[state];
  $('#live').classList.toggle('on', state === 'live');
}

// ---- Motion: one button holds the sky still, and a visitor who asked for less motion never sees it move ----

const pause = $('#sky-motion'), again = $('#sky-replay');
function rest() {
  const still = resting();
  root.classList.toggle('paused', held);           // styles.css stops every animation on a paused page
  sky.rest(still);
  pause.hidden = reduced.matches;
  again.hidden = still || !posts.length;
  pause.title = held ? 'Resume animation' : 'Pause animation';
  pause.setAttribute('aria-label', pause.title);
  pause.querySelector('use').setAttribute('href', held ? '#play' : '#pause');
}
pause.addEventListener('click', () => {
  held = !held;
  rest();
});
again.addEventListener('click', () => sky.replay());
reduced.addEventListener('change', rest);

// ---- The header's menu on a narrow screen, as on the home page ----

const menu = $('#menu'), navigation = $('#navigation'), compact = matchMedia('(max-width: 960px)');
function expandMenu(expanded) {
  navigation.classList.toggle('open', expanded);
  menu.setAttribute('aria-expanded', String(expanded));
  menu.setAttribute('aria-label', expanded ? 'Close navigation' : 'Open navigation');
  menu.querySelector('path').setAttribute('d', expanded ? 'M5 5l14 14M5 19L19 5' : 'M3 8h18M3 16h18');
}
function fitMenu() {
  menu.hidden = !compact.matches;
  expandMenu(false);
}
header.classList.add('enhanced');
fitMenu();
compact.addEventListener('change', fitMenu);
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

// ---- Start ----

// The sky moves only while the page is in front. The first time it is seen with its
// posts, they leave the door in the order they were written.
let played = false;
function run() {
  if (document.hidden) return sky.stop();
  sky.start();
  if (!played && posts.length && !resting()) {
    played = true;
    sky.replay();
  }
}
new ResizeObserver(() => sky.resize()).observe(page);
document.addEventListener('visibilitychange', () => {
  run();
  if (document.hidden) follower?.pause(); else follower?.resume();
});
// A page kept for the back button holds no connection open.
window.addEventListener('pagehide', () => follower?.pause());
window.addEventListener('pageshow', event => { if (event.persisted) follower?.resume(); });
rest();
run();

try {
  const [recent, directory] = await Promise.all([feed.readRecent(), feed.api('channels')]);
  for (const group of directory.groups) {
    const options = el('optgroup');
    options.label = group.name;
    for (const channel of group.channels) {
      channels.set(channel.slug, channel);
      options.append(new Option(channel.name, channel.slug));
    }
    form.elements.channel.append(options);
  }
  form.elements.title.maxLength = directory.limits.titleMax;
  form.elements.body.maxLength = directory.limits.bodyMax;
  form.elements.author.maxLength = directory.limits.authorMax;
  partial = recent.partial;
  posts = recent.events;
  sky.add(posts, {settled: true});
  count();
  cards();
  rest();
  run();
  follower = feed.follow(recent.cursor, {onEvents: arrived, onReset: reviewed, onState: status});
  if (document.hidden) follower.pause();
  // Keeps "5m ago" true, without taking a card away from someone who is on it.
  setInterval(() => { if (!$('#latest').contains(document.activeElement)) cards(); }, 60000);
  // Until here the button is a plain link to the discussion page, which still works if this fails.
  $('#add-light').addEventListener('click', event => {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    showComposer(event.currentTarget);
  });
} catch {
  $('#live').textContent = 'Offline';
  $('#latest-empty').textContent = 'The discussion could not be loaded. Try again in a moment.';
  $('#latest-empty').hidden = false;
}
