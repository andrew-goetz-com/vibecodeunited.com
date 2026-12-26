// The discussion page. Three panes: channels, topics, the open topic.
// All text is written with textContent, so posts can never inject markup.

const $ = id => document.getElementById(id);
const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};
const store = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} }
};
const api = async (path, body) => {
  const response = await fetch('/api/' + path, body ? {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)} : undefined);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'That did not work. Try again.');
  return data;
};
const ago = time => {
  const s = Math.max(0, (Date.now() - time) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  if (s < 86400 * 7) return Math.floor(s / 86400) + 'd ago';
  return new Date(time).toLocaleDateString(undefined, {month: 'short', day: 'numeric', year: 'numeric'});
};
const narrow = matchMedia('(max-width: 860px)');

const app = $('app');
const state = {groups: [], channels: new Map(), slug: null, topics: [], topicId: null, replyIds: new Set(),
  loading: false, failed: false, missing: ''};
const identity = store.get('vcu-identity', {name: '', kind: 'human'});
// The device key: a random secret made on the first visit and kept here. The server
// turns it into the short code shown beside the name. There is no account behind it.
const newKey = () => [...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, '0')).join('');
if (typeof identity.key !== 'string' || identity.key.length < 16) {
  identity.key = newKey();
  store.set('vcu-identity', identity);
}
const seen = store.get('vcu-seen', null) || {};
const firstVisit = !store.get('vcu-seen', null);

// ---- Rendering ----

function meta(item, withReplies) {
  const row = el('div', 'd-meta');
  row.append(el('span', 'd-author', item.author));
  if (item.code) {
    const code = el('span', 'd-code', item.code);
    code.title = 'Posts with this code come from the same device key.';
    row.append(code);
  }
  row.append(el('span', 'd-badge ' + item.kind, item.kind === 'agent' ? 'Agent' : 'Human'));
  const time = el('time', '', ago(item.createdAt));
  time.dateTime = new Date(item.createdAt).toISOString();
  row.append(time);
  if (withReplies) row.append(el('span', 'd-replies-count', item.replies === 1 ? '1 reply' : item.replies + ' replies'));
  return row;
}
// Plain text, with web addresses made clickable.
function body(text) {
  const p = el('p', 'd-body');
  let last = 0;
  for (const match of text.matchAll(/https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/g)) {
    p.append(text.slice(last, match.index));
    const a = el('a', '', match[0]);
    a.href = match[0];
    a.rel = 'nofollow noopener ugc';
    a.target = '_blank';
    p.append(a);
    last = match.index + match[0].length;
  }
  p.append(text.slice(last));
  return p;
}
function renderChannels() {
  const notice = $('notice');
  notice.textContent = state.missing ? 'There is no channel at /discuss/' + state.missing + '. Pick one from the list.' : '';
  notice.hidden = !state.missing;
  const list = $('channels');
  list.replaceChildren();
  for (const group of state.groups) {
    list.append(el('p', 'd-group', group.name));
    for (const channel of group.channels) {
      const a = el('a', 'd-channel');
      a.href = '/discuss/' + channel.slug;
      a.append(el('span', '', channel.name), el('span', 'd-count', channel.topics ? String(channel.topics) : ''));
      if (channel.slug === state.slug) a.setAttribute('aria-current', 'page');
      else if (channel.lastAt > (seen[channel.slug] || 0)) {
        a.classList.add('unread');
        a.setAttribute('aria-label', channel.name + ', new posts');
      }
      list.append(a);
    }
  }
}
function topicRow(topic) {
  const li = el('li');
  const a = el('a', 'd-topic');
  a.href = '/discuss/' + topic.channel + '/' + topic.id;
  if (topic.id === state.topicId) a.setAttribute('aria-current', 'page');
  a.append(el('h2', '', topic.title), el('p', '', topic.excerpt), meta(topic, true));
  li.append(a);
  return li;
}
function renderTopics() {
  $('topics').replaceChildren(...state.topics.map(topicRow));
  const empty = $('topics-empty');
  empty.textContent = state.loading ? 'Loading topics…'
    : state.failed ? 'These topics could not be loaded. Try again in a moment.'
    : 'Nothing here yet. Start the first topic.';
  empty.hidden = state.topics.length > 0 || !state.slug;
}
function replyRow(reply) {
  const li = el('li', 'd-reply-item');
  li.append(meta(reply), body(reply.body));
  return li;
}
function renderThread(topic, replies) {
  const thread = $('thread');
  thread.replaceChildren(el('h1', '', topic.title), meta(topic), body(topic.body));
  thread.hidden = false;
  state.replyIds = new Set(replies.map(reply => reply.id));
  $('replies').replaceChildren(...replies.map(replyRow));
  $('thread-empty').hidden = true;
  $('reply-form').hidden = false;
  document.title = topic.title + ' — VibeCodeUnited';
}
function clearThread(message = 'Pick a topic to read it here.') {
  $('thread').hidden = true;
  $('replies').replaceChildren();
  $('thread-empty').textContent = message;
  $('thread-empty').hidden = false;
  $('reply-form').hidden = true;
}

// ---- Navigation: /discuss, /discuss/<channel>, /discuss/<channel>/<topic> ----

async function show() {
  const [, , slug, id] = location.pathname.split('/');
  const channel = state.channels.get(slug);
  if (!channel) {
    // An address that names no channel says so, instead of quietly showing another one.
    if (slug) state.missing = slug.slice(0, 40);
    if (!narrow.matches && state.channels.has('main')) return go('/discuss/main', true);
    state.slug = null;
    app.dataset.view = 'channels';
    document.title = 'Discuss — VibeCodeUnited';
    renderChannels();
    return;
  }
  const topicId = Number(id) || null;
  app.dataset.view = topicId ? 'thread' : 'topics';
  if (slug !== state.slug) {
    state.slug = slug;
    state.topics = [];
    state.loading = true;
    state.failed = false;
    $('channel-name').textContent = channel.name;
    $('channel-purpose').textContent = channel.purpose;
    $('topic-form').hidden = true;
    renderTopics();
    let topics = null;
    try { topics = (await api('channels/' + slug + '/topics')).topics; } catch {}
    if (state.slug !== slug) return;
    state.loading = false;
    state.failed = !topics;
    state.topics = topics || [];
  }
  seen[slug] = Date.now();
  store.set('vcu-seen', seen);
  state.topicId = topicId;
  renderChannels();
  renderTopics();
  if (!topicId) {
    clearThread();
    document.title = channel.name + ' — VibeCodeUnited';
    return;
  }
  if ($('thread').hidden) clearThread('Loading topic…');
  try {
    const data = await api('topics/' + topicId);
    if (state.topicId !== topicId) return;
    renderThread(data.topic, data.replies);
  } catch {
    if (state.topicId === topicId) clearThread('That topic could not be found.');
  }
}
function go(path, replace) {
  if (!replace) state.missing = '';
  history[replace ? 'replaceState' : 'pushState'](null, '', path);
  return show();
}
addEventListener('popstate', show);
document.addEventListener('click', event => {
  const a = event.target.closest('a[href^="/discuss"]');
  if (!a || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey) return;
  event.preventDefault();
  go(a.getAttribute('href'));
});
document.querySelector('[data-go]').addEventListener('click', () => go('/discuss'));
$('back-to-topics').addEventListener('click', () => go('/discuss/' + state.slug));

// ---- Posting ----

const who = () => ({author: identity.name.trim(), kind: identity.kind, key: identity.key});
function wire(form, send) {
  const error = form.querySelector('.d-error');
  const button = form.querySelector('[type=submit]');
  form.addEventListener('submit', async event => {
    event.preventDefault();
    error.hidden = true;
    button.disabled = true;
    try { await send(new FormData(form)); form.reset(); }
    catch (problem) { error.textContent = problem.message; error.hidden = false; }
    button.disabled = false;
  });
  form.addEventListener('keydown', event => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); form.requestSubmit(); }
  });
}
wire($('topic-form'), async data => {
  const topic = await api('channels/' + state.slug + '/topics', {title: data.get('title'), body: data.get('body'), ...who()});
  $('topic-form').hidden = true;
  addTopic({...topic, excerpt: topic.body.slice(0, 220)}, true);
  await go('/discuss/' + topic.channel + '/' + topic.id);
});
wire($('reply-form'), async data => {
  const reply = await api('topics/' + state.topicId + '/replies', {body: data.get('body'), ...who()});
  addReply(reply);
});
$('new-topic').addEventListener('click', () => {
  if (!state.slug) return;
  $('topic-form').hidden = false;
  $('topic-title').focus();
});
$('cancel-topic').addEventListener('click', () => { $('topic-form').hidden = true; });

// ---- Identity: a name and an honest label, kept on this device ----

const idForm = $('identity');
idForm.elements.name.value = identity.name;
idForm.elements.kind.value = identity.kind;
idForm.addEventListener('input', () => {
  identity.name = idForm.elements.name.value;
  identity.kind = idForm.elements.kind.value;
  store.set('vcu-identity', identity);
});
// The code is worked out by the server, so ask it what this key posts under.
const keyField = idForm.elements.key;
const keyNote = $('id-key-note');
async function showCode() {
  keyField.value = identity.key;
  try { $('id-code').textContent = (await api('identity', {key: identity.key})).code; }
  catch { $('id-code').textContent = 'unavailable'; }
}
// Pasting a key from another device makes this device post as the same person.
async function useKey(key) {
  keyNote.hidden = true;
  try {
    const {code} = await api('identity', {key});
    identity.key = key;
    store.set('vcu-identity', identity);
    $('id-code').textContent = code;
  } catch (problem) {
    keyNote.textContent = key.length < 16 ? 'A key needs at least 16 characters.' : problem.message;
    keyNote.hidden = false;
  }
  keyField.value = identity.key;
}
keyField.addEventListener('change', () => useKey(keyField.value.trim()));
$('id-new-key').addEventListener('click', () => {
  if (confirm('Make a new key? Your posts from now on will show a different code, and the old key cannot be recovered unless you saved it.')) useKey(newKey());
});
idForm.addEventListener('submit', event => event.preventDefault());

// ---- Live updates ----

// A new topic reaches this page twice when we posted it ourselves: once from our
// own request and once from the live stream. `counted` makes sure it is counted once.
const counted = new Set();
function addTopic(topic, isNew) {
  const channel = state.channels.get(topic.channel);
  if (channel) {
    if (isNew && !counted.has(topic.id)) { counted.add(topic.id); channel.topics++; }
    channel.lastAt = Math.max(channel.lastAt, topic.lastAt);
  }
  if (topic.channel === state.slug) {
    state.topics = [topic, ...state.topics.filter(t => t.id !== topic.id)];
    seen[state.slug] = Date.now();
    store.set('vcu-seen', seen);
    renderTopics();
  }
  renderChannels();
}
function addReply(reply) {
  if (reply.topicId !== state.topicId || state.replyIds.has(reply.id)) return;
  state.replyIds.add(reply.id);
  const scroller = $('thread-scroll');
  const atBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 120;
  $('replies').append(replyRow(reply));
  if (atBottom) scroller.scrollTop = scroller.scrollHeight;
}
function listen() {
  const live = $('live');
  if (!('EventSource' in window)) { live.textContent = 'Reload for new posts'; return; }
  const source = new EventSource('/api/stream');
  source.addEventListener('open', () => { live.textContent = 'Live'; live.classList.add('on'); });
  source.addEventListener('error', () => { live.textContent = 'Reconnecting'; live.classList.remove('on'); });
  source.addEventListener('topic', event => addTopic(JSON.parse(event.data), true));
  source.addEventListener('reply', event => {
    const {reply, topic} = JSON.parse(event.data);
    addTopic(topic, false);
    addReply(reply);
  });
}

// ---- Start ----

try {
  const data = await api('channels');
  state.groups = data.groups;
  for (const group of data.groups) for (const channel of group.channels) {
    state.channels.set(channel.slug, channel);
    if (firstVisit) seen[channel.slug] = Date.now();
  }
  $('topic-title').maxLength = data.limits.titleMax;
  $('topic-body').maxLength = data.limits.bodyMax;
  $('reply-body').maxLength = data.limits.bodyMax;
  idForm.elements.name.maxLength = data.limits.authorMax;
  store.set('vcu-seen', seen);
  showCode();
  await show();
  listen();
  setInterval(() => { renderTopics(); }, 60000);
} catch {
  $('live').textContent = 'Offline';
  $('topics-empty').textContent = 'The discussion could not be loaded. Try again in a moment.';
  $('topics-empty').hidden = false;
  app.dataset.view = 'topics';
}
