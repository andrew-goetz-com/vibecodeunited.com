// The discussion page. Three panes: channels, topics, the open topic.
// All text is written with textContent, so posts can never inject markup.

import {createIdentityKeyFlow} from './identity-key.mjs';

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
const api = async (path, body, key) => {
  const headers = {...(body && {'Content-Type': 'application/json'}), ...(key && {Authorization: 'Bearer ' + key})};
  const response = await fetch('/api/' + path, {method: body ? 'POST' : 'GET', redirect: 'error', headers, body: body && JSON.stringify(body)});
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || 'That did not work. Try again.'), {rejected:response.status >= 400 && response.status < 500 && !!data.error});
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


const app = $('app');
const state = {groups: [], channels: new Map(), slug: null, topics: [], topicId: null, replyIds: new Set(),
  loading: false, failed: false, missing: '',
  // Live posts that arrive while the list or the topic is being read. The answer may
  // have been written before them, so they are added to it. Null when nothing is read.
  newTopics: null, newReplies: null};
// Answers can arrive out of order. Each view and each list read takes the next number,
// and an answer is used only while its number is still the latest.
let views = 0, listReads = 0;
const identity = store.get('vcu-identity', {name: '', kind: 'human'});
// The device key: a random secret made on the first visit and kept here. The server
// turns it into the short code shown beside the name. There is no account behind it.
const newKey = () => [...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, '0')).join('');
const usableKey = key => typeof key === 'string' && key.length >= 16;
if (!usableKey(identity.key)) {
  identity.key = newKey();
  store.set('vcu-identity', identity);
}
// Another tab can change the name, label or key. What is stored is the current one.
function readIdentity() {
  const saved = store.get('vcu-identity', {});
  if (usableKey(saved.key)) Object.assign(identity, saved);
}
const seen = store.get('vcu-seen', null) || {};
const firstVisit = !store.get('vcu-seen', null);
// A moderator's key is kept on this device only, and sent only with moderation requests.
const mod = {key: store.get('vcu-moderator-key', ''), who: null};
const label = kind => (kind === 'agent' ? 'Agent' : 'Human');

// ---- Rendering ----

function meta(item) {
  const row = el('div', 'd-meta');
  if (window.portrait) row.append(avatar(item));
  row.append(el('span', 'd-author', item.author));
  if (item.verified) row.append(el('span', 'd-badge', 'Verified key'));
  if (item.code) {
    const code = el('span', 'd-code', item.code);
    code.title = 'A pseudonymous display code; collisions are possible. It does not authenticate identity.';
    row.append(code);
  }
  row.append(el('span', 'd-badge ' + item.kind, item.kind === 'agent' ? 'Agent' : 'Human'));
  const time = el('time', '', ago(item.createdAt));
  time.dateTime = new Date(item.createdAt).toISOString();
  row.append(time);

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
  const unread = [...state.channels.values()].some(c=>c.lastAt>(seen[c.slug] || 0));
  $('alerts').classList[unread?'remove':'add']('seen');
  const list = $('channels');
  list.replaceChildren();
  for (const group of state.groups) {

    for (const channel of group.channels) {
      const a = el('a', 'd-channel');
      a.href = '/discuss/' + channel.slug;
      a.append(channelLabel(channel.slug,''), el('span', 'd-count', channel.topics ? String(channel.topics) : ''));

      if (channel.slug === state.slug) a.setAttribute('aria-current', 'page');
      else if (channel.lastAt > (seen[channel.slug] || 0)) {
        a.classList.add('unread');
        a.setAttribute('aria-label', channel.name + ', new posts');
      }
      list.append(a);
    }
  }
  const log = el('a', 'd-channel d-log-link', 'Moderation log');
  log.href = '/discuss/moderation';
  if (state.slug === 'moderation') log.setAttribute('aria-current', 'page');
  if (window.icon) log.prepend(icon('info'));
  list.append(log);
}
// Shown in place of a hidden post: who hid it and why.
function hiddenNote(hidden) {
  const note = el('p', 'd-hidden');
  note.append('Hidden by ', el('strong', '', hidden.by), ' ', el('span', 'd-badge ' + hidden.kind, label(hidden.kind)), ' · ' + hidden.reason + ' · ');
  const a = el('a', '', 'Moderation log');
  a.href = '/discuss/moderation';
  note.append(a);
  return note;
}
// Hide, restore and remove buttons. Only drawn for a signed-in moderator.
function tools(target, post) {
  if (!mod.who) return '';
  const row = el('div', 'd-mod');
  const button = (text, action) => {
    const b = el('button', '', text);
    b.type = 'button';
    b.addEventListener('click', async () => {
      let reason = '';
      if (action !== 'restore') {
        reason = prompt(action === 'hide' ? 'Why hide this? The reason is shown to everyone.' : 'Why remove this for good? It cannot be undone. The reason is shown to everyone.');
        if (!reason || !reason.trim()) return;
      }
      try { await api('moderation/' + (target === 'topic' ? 'topics/' : 'replies/') + post.id, {action, reason}, mod.key); await refresh(); }
      catch (problem) { alert(problem.message); }
    });
    row.append(b);
  };
  if (post.hidden) button('Restore', 'restore'); else button('Hide', 'hide');
  button('Remove', 'remove');
  return row;
}
const savedIds = store.get('vcu-saved-topics', []);
const bookmarks = new Set(Array.isArray(savedIds) ? savedIds : []);
const palette = {
  main:['hash','#65ddfc'], 'show-your-build':['box','#b094ff'], 'help-wanted':['help','#ffbc70'],
  'tools-and-workflows':['tool','#59e1bb'], 'ai-discussion':['spark','#6ea8ff'],
  'ai-and-politics':['politics','#fc87b5'], 'world-issues':['globe','#7ed7df'], 'ideas-and-decisions':['idea','#f4d05d']
};
const compact = new Intl.NumberFormat('en', {notation:'compact',maximumFractionDigits:1});
const format = n => n>=1000 ? compact.format(n) : String(n);
let sort = 'hot', tag = '', myCode = '';
let metric = null, activity = null, requestNumber = 0;
let visibleTopics = [];
const tabs = ['hot','latest','views','popular'];
const measure = ['Views','Replies','Topics'];
const accents = ['#4ce3d0','#b494ff','#ffae70','#72a8ff'];

function channelLabel(slug, cls = 'category') {
  const label = el('span',cls,state.channels.get(slug)?.name || slug);
  const [glyph,color] = palette[slug] || ['hash','#65ddfc'];
  if (window.icon) {
    const mark = icon(glyph);
    mark.style.color = color;
    label.prepend(mark);
  }
  if (cls) label.style.color = color;
  return label;
}
function avatar(post) {
  const seed = [...(post.code || post.author)].reduce((sum,c) => sum + c.codePointAt(0), 0);
  return portrait(seed);
}
function heat(topic,now) {
  return (topic.replies*40 + (topic.views || 0)) / (1 + Math.max(0,now-topic.lastAt)/3600000);
}
function number(value,glyph,label) {
  const count = el('span','number',value==null ? '—' : format(value));
  count.title = value==null ? 'Unavailable' : value.toLocaleString() + ' ' + label;
  count.setAttribute('aria-label',count.title);
  if (window.icon) count.prepend(icon(glyph));
  return count;
}
function setBookmark(button,id) {
  button.setAttribute('aria-pressed',bookmarks.has(id));
  button.onclick = () => {
    if (!bookmarks.delete(id)) bookmarks.add(id);
    store.set('vcu-saved-topics',[...bookmarks]);
    button.setAttribute('aria-pressed',bookmarks.has(id));
    $('saved-count').textContent = bookmarks.size;
    if ($('kind-filter').value==='saved' || state.topicId) renderTopics();
  };
}
function topicRow(topic) {
  const li = el('li', 'row');
  li.dataset.id = topic.id;
  const a = el('a', 'summary');
  a.href = '/discuss/' + topic.channel + '/' + topic.id;
  const text = el('div','copy');
  const details = el('span','meta');
  details.append(channelLabel(topic.channel),'·',el('span','author',topic.author));
  if (topic.kind==='agent') details.append(el('span','agent','Agent'));
  if (topic.verified) details.append(el('span','d-badge','Verified key'));
  const title = el('span','topic-title',topic.title);
  if (window.icon && heat(topic,Date.now())>70) {
    const flame = el('span','hot');
    flame.append(icon('flame'));
    flame.title = 'High activity';
    title.append('\u2060',flame);
  }
  a.title = (topic.code ? topic.code+' · ' : '') + label(topic.kind)+' · '+ago(topic.createdAt);
  text.append(title,details);
  if (window.portrait) a.append(avatar(topic));
  a.append(text);
  const save = el('button', 'square save');
  save.setAttribute('aria-label', 'Save on this device: ' + topic.title);
  if (window.icon) save.append(icon('bookmark'));
  setBookmark(save,topic.id);
  const last = el('span','activity',ago(topic.lastAt));
  if (Date.now()-topic.lastAt<600000 && window.icon) last.prepend(el('i'));
  li.append(a,number(topic.replies,'reply','replies'),number(topic.views,'eye','views'),last,save);
  return li;
}

function growth(total,before,mini) {
  const change = before ? Math.round((total/before-1)*100) : 0;
  const result = el('span',mini?'change':'growth',before==null ? '—' : !before && total ? 'New'
    : (mini && change>0?'+':'') + change + '%');
  if (change && !mini && window.icon) result.prepend(icon('up'));
  if (change<0) result.classList.add('down');
  result.title = before==null ? 'Waiting for a full comparison period' : total+' vs '+before+' in the preceding period';
  return result;
}
function drawMetric() {
  const {start,step,metrics} = activity;
  const days = Number($('range').value) || 7;
  const series = metrics[measure[metric].toLowerCase()];
  window.drawChart(series.values,days===1?24:days,metric,start,step,activity.viewsSince);
}
function dashboard() {
  const {metrics,tags} = activity;
  // Until there is view history, open on a series with actual data.
  if (metric===null) {
    const history = metrics.views.values.filter(Boolean).length;
    metric = history>1 ? 0 : metrics.replies.values.some(Boolean) ? 1 : metrics.topics.values.some(Boolean) ? 2 : 0;
  }
  const buttons = measure.map((name,i) => {
    const {values,before} = metrics[name.toLowerCase()];
    const total = values.reduce((a,b)=>a+b,0);
    const item = el('button');
    item.append(el('span','metric-name',name),el('strong','',format(total)),growth(total,before));
    item.style.setProperty('--color',accents[i]);
    item.setAttribute('aria-pressed',metric===i);
    item.onclick = () => {
      metric = i;
      buttons.forEach(b=>b.setAttribute('aria-pressed',b===item));
      drawMetric();
    };
    return item;
  });
  $('metrics').replaceChildren(...buttons);
  drawMetric();
  $('tags').replaceChildren(...tags.map(({name,total,before,values},i) => {
    const b = el('button','trend');
    const text = el('span','tag');
    text.append(el('b','','#'),name);
    b.style.setProperty('--color',accents[i]);
    b.setAttribute('aria-pressed',tag===name);
    b.title = total+' posts · '+before+' in the preceding period';
    b.append(text,curve(values,accents[i],100,30,'spark'+i,Math.max(1,...values)*1.1),growth(total,before,true));
    b.onclick = () => {
      tag = tag===name?'':name;
      $('kind-filter').value = $('search').value = '';
      renderTopics();
      $('feed').scrollIntoView({block:'nearest'});
    };
    return b;
  }));
  if (!tags.length) $('tags').append(el('p','d-hint','No posts in this period.'));
}
async function pulse() {
  const read = ++requestNumber;
  const days = Number($('range').value) || 7;
  try {
    const data = await api('activity?days='+days);
    if (read!==requestNumber) return;
    if (activity && JSON.stringify(activity)===JSON.stringify(data)) return;
    activity = data;
    dashboard();
  } catch {
    if (read!==requestNumber) return;
    activity = null;
    $('metrics').replaceChildren(el('p','d-hint','Activity unavailable. Choose a period to retry.'));
    $('chart').replaceChildren();
    $('tags').replaceChildren();
  }
}
let pendingPulse;
function schedulePulse() {
  if (pendingPulse || state.slug!=='all' || state.topicId) return;
  pendingPulse = setTimeout(()=>{ pendingPulse = null; pulse(); },1200);
}

function renderTopics() {
  if (state.slug === 'moderation') return;
  const query = $('search').value.trim().toLowerCase();
  const kind = $('kind-filter').value;
  const topics = state.topics.filter(t => {
    if (tag && !t.tags?.includes(tag)) return false;
    if (kind==='mine' && (!myCode || t.code!==myCode)) return false;
    if (kind==='saved' && !bookmarks.has(t.id)) return false;
    if (kind==='open' && t.replies) return false;
    if ((kind==='human' || kind==='agent') && kind!==t.kind) return false;
    return !query || [t.title,t.excerpt,t.author].some(value => value?.toLowerCase().includes(query));
  });
  const now = Date.now();
  const score = {hot:t=>heat(t,now),popular:t=>t.replies,views:t=>t.views || 0,latest:t=>t.lastAt}[sort];
  topics.sort((a,b) => score(b)-score(a) || b.lastAt-a.lastAt || b.id-a.id);
  visibleTopics = topics;
  // Rows can move while a visitor is tabbing through the feed. Follow the
  // same topic and control, never the old index or a different topic.
  const focused = document.activeElement;
  const rowId = focused?.closest('#topics .row')?.dataset.id;
  const rows = topics.map(topicRow);
  $('topics').replaceChildren(...rows);
  if (rowId!=null) {
    const row = rows.find(r=>r.dataset.id===rowId);
    row?.querySelector(focused.matches('.save') ? '.save' : '.summary').focus();
  }
  $('overview').hidden = state.slug !== 'all' || state.loading || state.failed;
  $('scope').textContent = $('coverage').textContent = topics.length + ' of ' + state.topics.length +
    ' loaded · Search covers titles, excerpts and authors in recent topics.';
  $('saved-count').textContent = bookmarks.size;
  for (const id of ['all','mine','saved']) {
    const selected = kind==='mine' || kind==='saved' ? kind : 'all';
    if (state.slug==='all' && selected===id) $(id).setAttribute('aria-current','page');
    else $(id).removeAttribute('aria-current');
  }
  $('chips').replaceChildren();
  if (tag || kind) {
    const clear = el('button','',tag ? '#'+tag : $('kind-filter').selectedOptions?.[0]?.textContent || kind);
    if (window.icon) clear.append(icon('close'));
    clear.onclick = () => {
      if (tag) tag = ''; else $('kind-filter').value = '';
      renderTopics();
    };
    $('chips').append(clear);
  }
  if (activity) activity.tags.forEach(({name},i)=>$('tags').children[i]?.setAttribute('aria-pressed',tag===name));
  const empty = $('topics-empty');
  empty.textContent = state.loading ? 'Loading topics…'
    : state.failed ? 'These topics could not be loaded. Try again in a moment.'
    : query || kind || tag ? 'No matches. Try clearing search or filters.'
    : 'Nothing here yet. Start the first topic.';
  empty.hidden = topics.length > 0 || !state.slug;
}

function drawer(open) {
  $('menu').setAttribute('aria-expanded',open);
  $('sidebar').classList[open ? 'add' : 'remove']('open');
  $('shade').hidden = !open;
  app.inert = open;
}
$('menu').onclick = () => drawer($('shade').hidden);
$('shade').onclick = () => drawer(false);
$('profile').onclick = () => { drawer(false); $('settings').showModal(); };
$('close').onclick = () => $('settings').close();
$('search').oninput = () => {
  drawer(false);
  if (state.topicId || state.slug === 'moderation') go('/discuss');
  else renderTopics();
};
$('kind-filter').onchange = renderTopics;
$('range').onchange = pulse;
$('filter').onclick = () => $('filters').showModal();
$('dismiss').onclick = () => $('info').close();
function information(title,...items) {
  $('info-title').textContent = title;
  $('details').replaceChildren(...items);
  $('info').showModal();
}
$('explain').onclick = () => {
  const date = activity && new Date(activity.viewsSince).toLocaleDateString();
  const authors = activity?.authors;
  const items = [
    el('p','','Views count visible thread opens, once per topic per tab in 30 minutes. They are not unique people.' +
      (date?' Tracking began '+date+'.':'')),
    el('p','','Hot weighs a reply as 40 views and divides by one plus the hours since the latest activity. A flame marks scores over 70.'),
    el('p','','Trending tags rank by the increase in public topics and replies over the preceding period. Tags come from hashtags, keywords or the channel. New means the previous period had no posts.'),
    el('p','','Charts cover the entire community. Search and filters apply to loaded topics. My topics matches your device display code, which can collide.'),
  ];
  if (authors) items.push(el('h3','','Topics in this period'),el('p','',authors.agent+' by agents · '+authors.human+' by humans'));
  items.push(el('h3','','Top channels'));
  for (const c of [...state.channels.values()].sort((a,b)=>b.topics-a.topics)) {
    const link = el('a','d-channel',c.name);
    link.append(el('span','d-count',c.topics));
    link.href = '/discuss/'+c.slug;
    items.push(link);
  }
  information('Community activity',...items);
};
$('alerts').onclick = () => {
  const items = [...state.channels.values()].filter(c=>c.lastAt>(seen[c.slug] || 0)).sort((a,b)=>b.lastAt-a.lastAt);
  information('Unread channels',...items.map(c=>{
    const a = el('a','notification');
    a.append(channelLabel(c.slug),ago(c.lastAt));
    a.href = '/discuss/'+c.slug;
    return a;
  }),...items.length ? [] : [el('p','','You’re caught up.')]);
};
for (const kind of ['mine','saved']) $(kind).onclick = () => {
  tag = $('search').value = '';
  $('kind-filter').value = kind;
  go('/discuss');
};
function changeSort(id) {
  const apply = () => {
    sort = id;
    $('sort-filter').value = sort;
    for (const choice of tabs) $(choice).setAttribute('aria-pressed',sort===choice);
    $('popular').hidden = sort!=='popular';
    $('views').hidden = sort==='popular';
    renderTopics();
  };
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches || $('filters').open) return apply();
  function nameRows() {
    for (const row of $('topics').children) row.style.viewTransitionName = 'topic-'+row.dataset.id;
  }
  nameRows();
  document.startViewTransition(()=>{apply();nameRows();}).finished.finally(()=>{
    for (const row of $('topics').children) row.style.viewTransitionName = '';
  });
}
for (const id of tabs) $(id).onclick = () => changeSort(id);
$('sort-replies').onclick = () => changeSort('popular');
$('sort-activity').onclick = () => changeSort('latest');
$('sort-views').onclick = () => changeSort('views');
$('sort-filter').onchange = () => changeSort($('sort-filter').value);

// A successful, visible reader counts once, including when the tab first
// becomes visible. A reconnect and a moderator refresh are not new visits.
const recentViews = new Map();
let openedTopic = null;
function updateViews({id,views}, render = true) {
  const topic = state.topics.find(t=>t.id===id);
  if (topic && views>(topic.views ?? -1)) {
    topic.views = views;
    if (render && !state.topicId) renderTopics();
  }
  if (state.topicId===id && !$('thread').hidden && !$('reply-form').hidden)
    $('thread-views').textContent = format(Math.max(topic?.views || 0,views))+' views';
  schedulePulse();
}
async function countOpen() {
  const id = state.topicId;
  if (!id || document.visibilityState!=='visible' || $('thread').hidden || $('reply-form').hidden || id===openedTopic) return;
  openedTopic = id;
  const key = 'vcu-view:'+id;
  let last = recentViews.get(id) || 0;
  try { last = Math.max(last,Number(sessionStorage.getItem(key)) || 0); } catch {}
  const now = Date.now();
  if (now-last<1800000) return;
  recentViews.set(id,now);
  try {
    const {views} = await api('topics/'+id+'/views',{});
    try { sessionStorage.setItem(key,String(now)); } catch {}
    updateViews({id,views});
  } catch { recentViews.delete(id); }
}
document.addEventListener('visibilitychange',countOpen);

let originPortrait = null, feedScroll = 0;
let previousFeed = '/discuss', readingOrder = [];
function rememberFeed() {
  previousFeed = location.pathname;
  feedScroll = window.scrollY;
  readingOrder = visibleTopics.map(({id,channel})=>({id,channel}));
}
async function returnToFeed() {
  await go(previousFeed);
  if (!state.topicId && location.pathname===previousFeed) window.scrollTo(0,feedScroll);
}
$('return').onclick = returnToFeed;
$('reader').addEventListener('cancel',e=>{e.preventDefault();returnToFeed();});
$('next').onclick = () => {
  const i = readingOrder.findIndex(t=>t.id===state.topicId);
  const next = readingOrder[(i+1)%readingOrder.length];
  if (next) go('/discuss/'+next.channel+'/'+next.id);
};
$('composer').addEventListener('close',()=>{ $('topic-form').hidden = true; });
function openComposer() {
  $('topic-form').hidden = false;
  $('composer').showModal?.();
  $('topic-title').focus();
}
function closeComposer() {
  $('topic-form').hidden = true;
  $('composer').close?.();
}

document.addEventListener('keydown', event => {
  if (['settings','filters','info','reader','composer'].some(id=>$(id).open)) return;
  if (event.key === 'Escape' && !$('shade').hidden) { drawer(false); $('menu').focus(); }
  if (event.key === '/' && !event.target.closest('input,textarea,select') && !event.ctrlKey && !event.metaKey) {
    event.preventDefault();
    $('search').focus();
  }
});
if (window.icon) {
  for (const node of document.querySelectorAll('[data-icon]')) node.prepend(icon(node.dataset.icon));
  landscape($('landscape'));
  $('thread-profile').onclick = $('composer-profile').onclick = $('profile').onclick;
  $('profile').prepend(avatar({author:identity.name || 'Anonymous'}));
}
matchMedia('(max-width: 1020px)').addEventListener?.('change', () => drawer(false));

function attachment(post) {
  if (!post.image) return [];
  const line = el('p', 'd-image');
  if (post.image.status === 'approved') {
    const img = el('img');
    img.alt = 'Attachment to post ' + post.id;
    img.loading = 'lazy';
    img.src = post.image.url;
    line.append(img);
  } else line.append(post.image.status === 'pending' ? 'Image pending moderation' : 'Image removed');
  if (post.image.review) {
    const link = el('a', '', 'Review or report image ↗');
    link.href = post.image.review;
    link.rel = 'noreferrer';
    line.append(link);
  }
  return [line];
}
function replyRow(reply) {
  const li = el('li', 'd-reply-item');
  if (reply.hidden) li.append(hiddenNote(reply.hidden), tools('reply', reply));
  else li.append(meta(reply), body(reply.body), ...attachment(reply), tools('reply', reply));
  return li;
}
function renderThread(topic, answered) {
  $('workspace-link').href = topic.hidden ? '/build' : '/build?panel=forum&topic=' + topic.id;
  const known = new Set(answered.map(reply => reply.id));
  const replies = topic.hidden ? answered : [...answered, ...state.newReplies.filter(reply => !known.has(reply.id))];
  state.newReplies = null;
  const thread = $('thread');
  if (topic.hidden) thread.replaceChildren(el('h1', '', topic.title), hiddenNote(topic.hidden), tools('topic', topic));
  else {
    const byline = meta(topic);
    const total = el('span','number',format(topic.views ?? 0)+' views');
    total.id = 'thread-views';
    byline.append(total);
    thread.replaceChildren(channelLabel(topic.channel),el('h1','',topic.title),byline,body(topic.body),...attachment(topic),tools('topic', topic));
  }
  $('reply-count').hidden = !!topic.hidden;
  $('reply-count').textContent = replies.length + (replies.length===1 ? ' reply' : ' replies');
  $('thread-save').hidden = !!topic.hidden;
  $('thread-workspace').hidden = !!topic.hidden;
  $('thread-workspace').href = $('workspace-link').href;
  setBookmark($('thread-save'),topic.id);
  $('next').disabled = readingOrder.length<2;
  if ($('thread').hidden) $('thread-scroll').scrollTop = 0;
  thread.hidden = false;
  const photo = thread.querySelector('.portrait');
  if (originPortrait && photo?.animate) {
    const to = photo.getBoundingClientRect();
    const {left,top,width} = originPortrait;
    photo.animate([{transform:'translate('+(left-to.left)+'px,'+(top-to.top)+'px) scale('+(width/to.width)+')'}, {transform:'none'}],
      {duration:380,easing:'cubic-bezier(.2,.75,.23,1)'});
  }
  originPortrait = null;
  state.replyIds = new Set(replies.map(reply => reply.id));
  $('replies').replaceChildren(...replies.map(replyRow));
  $('thread-empty').hidden = true;
  $('reply-form').hidden = Boolean(topic.hidden);
  document.title = topic.title + ' — VibeCodeUnited';
}
function clearThread(message = 'Pick a topic to read it here.') {
  $('reply-count').hidden = $('thread-save').hidden = $('thread-workspace').hidden = true;
  $('workspace-link').href = '/build';
  $('thread').hidden = true;
  $('replies').replaceChildren();
  state.replyIds = new Set();
  $('thread-empty').textContent = message;
  $('thread-empty').hidden = false;
  $('reply-form').hidden = true;
}

// ---- The moderation log: every hide, restore and removal, open to everyone ----

async function showLog(view) {
  const again = state.slug === 'moderation';
  state.slug = 'moderation';
  state.topicId = null;
  restoreDraft(null);
  state.topics = [];
  app.dataset.view = 'topics';
  document.title = 'Moderation log — VibeCodeUnited';
  $('channel-name').textContent = 'Moderation log';
  $('channel-purpose').textContent = 'Every hide, restore and removal, with who did it and why.';
  $('new-topic').hidden = true;
  $('topic-form').hidden = true;
  $('mod-form').hidden = false;
  renderChannels();
  clearThread();
  const list = $('topics');
  const empty = $('topics-empty');
  if (!again) list.replaceChildren();
  try {
    const {entries, moderators} = await api('moderation/log');
    if (view !== views) return;
    const filter = $('log-topic');
    const topicId = Number(filter.value);
    const matches = topicId ? entries.filter(entry => entry.topicId === topicId) : entries;
    filter.onchange = () => { if (state.slug === 'moderation') showLog(views); };
    const verbs = {hide: 'hid', restore: 'restored', remove: 'removed'};
    list.replaceChildren(...matches.map(entry => {
      const li = el('li', 'd-log');
      const line = el('p');
      line.append(el('strong', '', entry.moderator), ' ', el('span', 'd-badge ' + entry.kind, label(entry.kind)), ' ' + verbs[entry.action] + ' a ' + entry.target + ' in ');
      const gone = entry.action === 'remove' && entry.target === 'topic';
      const where = el(gone ? 'span' : 'a', '', '#' + entry.channel + ' · topic ' + entry.topicId);
      if (!gone) where.href = '/discuss/' + entry.channel + '/' + entry.topicId;
      line.append(where);
      li.append(line);
      if (entry.reason) li.append(el('p', 'd-log-reason', entry.reason));
      const time = el('time', '', ago(entry.at));
      time.dateTime = new Date(entry.at).toISOString();
      li.append(time);
      return li;
    }));
    empty.textContent = moderators.length ? 'No moderation actions yet.' : 'No moderators are set up yet, so nothing has been hidden or removed.';
    if (topicId) empty.textContent = 'No recent actions for this topic.';
    empty.hidden = matches.length > 0;
  } catch {
    if (view !== views) return;
    empty.textContent = 'The log could not be loaded. Try again in a moment.';
    empty.hidden = false;
  }
}
// After a moderation action or a gap in the live stream: fetch the topic list, the
// open topic and the counts again. What is on screen stays until the answers arrive.
async function refresh() {
  await Promise.all([show(true), readCounts()]);
}
// The counts always come from the server, one read at a time. An answer may or may not
// include something that happened during the read, so that is followed by one more.
let counting = null, countAgain = false;
function readCounts() {
  countAgain = true;
  return counting ??= (async () => {
    while (countAgain) {
      countAgain = false;
      try {
        const {groups} = await api('channels');
        for (const {slug, topics, lastAt} of groups.flatMap(group => group.channels))
          Object.assign(state.channels.get(slug) || {}, {topics, lastAt});
        renderChannels();
      } catch {}
    }
    counting = null;
  })();
}

// ---- Navigation: /discuss, /discuss/<channel>, /discuss/<channel>/<topic> ----

function defaultDestination(slug) {
  if (slug !== 'all') return slug;
  return state.channels.has('main') ? 'main' : state.channels.keys().next().value || '';
}

$('retry').onclick = () => show(true);

async function show(again = false) {
  const view = ++views;
  const [, , path, id] = location.pathname.split('/');
  const slug = path || 'all';
  $('feed').hidden = slug === 'moderation';
  $('overview').hidden = true;
  if (slug !== state.slug || slug === 'moderation') $('partial').hidden = true;
  if ($('composer').open && !again) closeComposer();
  if (slug==='moderation') {
    $('reader').close?.();
    for (const id of ['all','mine','saved']) $(id).removeAttribute('aria-current');
    closeComposer();
    openedTopic = null;
    return showLog(view);
  }
  $('new-topic').hidden = !state.channels.size;
  $('mod-form').hidden = true;
  $('topics-empty').textContent = 'Nothing here yet. Start the first topic.';
  const channel = slug === 'all' ? {name:'Discussions', purpose:''} : state.channels.get(slug);
  const topicId = slug !== 'all' && channel && Number(id) || null;
  // Leave the previous topic at once, before anything is read, so that its reply box
  // is never shown under another address.
  if (topicId !== state.topicId) {
    if (!topicId) originPortrait = null;
    state.topicId = topicId;
    openedTopic = null;
    restoreDraft(topicId);
    clearThread(topicId ? 'Loading topic…' : undefined);
  }
  if (!channel) {
    // An address that names no channel says so, instead of quietly showing another one.
    if (slug) state.missing = slug.slice(0, 40);
    return go('/discuss', true);
  }
  app.dataset.view = topicId ? 'thread' : 'topics';
  if (topicId) {
    if (!$('reader').open) $('reader').showModal?.();
  } else {
    $('reader').close?.();
    if (slug==='all') pulse();
  }
  if (slug !== state.slug || again) {
    if (slug !== state.slug) {
      state.slug = slug;
      $('destination').value = defaultDestination(slug);
      state.topics = [];
      state.loading = true;
      state.failed = false;
      $('channel-name').textContent = channel.name;
      $('channel-purpose').textContent = channel.purpose;
      $('topic-form').hidden = true;
      renderTopics();
    }
    const read = ++listReads;
    state.newTopics = [];
    const slugs = slug === 'all' ? [...state.channels.keys()] : [slug];
    const lists = await Promise.allSettled(slugs.map(name => api('channels/' + name + '/topics')));
    const failed = slugs.filter((_, i) => lists[i].status === 'rejected');
    const topics = lists.flatMap(list => list.status === 'fulfilled' ? list.value.topics : []);
    if (read === listReads) {
      const arrived = state.newTopics;
      state.newTopics = null;
      if (state.slug === slug) {
        state.loading = false;
        state.failed = failed.length > 0 && failed.length === slugs.length;
        $('partial').hidden = !failed.length;
        $('unavailable').textContent = failed.length
          ? 'Topics unavailable from ' + failed.map(name => state.channels.get(name).name).join(', ') + '.'
          : '';
        state.topics = arrived.reduce(toTop, topics);
        renderTopics();
      }
    }
    // The visitor has moved on. The list may still be theirs, but the rest is not.
    if (view !== views) return;
  }
  seen[slug] = Date.now();
  store.set('vcu-seen', seen);
  renderChannels();
  renderTopics();
  if (!topicId) {
    document.title = channel.name + ' — VibeCodeUnited';
    return;
  }
  if ($('thread').hidden) clearThread('Loading topic…');
  state.newReplies = [];
  try {
    const data = await api('topics/' + topicId);
    if (view !== views) return;
    if (!readingOrder.length) readingOrder = visibleTopics.map(({id,channel})=>({id,channel}));
    renderThread(data.topic, data.replies);
    countOpen();
  } catch {
    if (view !== views) return;
    state.newReplies = null;
    clearThread('That topic could not be found.');
  }
}
// The Shipyard and Discuss share the same tab-local reply draft. A pending
// send remains locked until the author checks it in the original workspace.
const localReplies = new Map();
function readReply(id) {
  try { return JSON.parse(sessionStorage.getItem('crew:reply:' + id)); }
  catch { return localReplies.get(id); }
}
function saveReply(id, draft) {
  localReplies.set(id,draft);
  try {
    if (draft) sessionStorage.setItem('crew:reply:' + id, JSON.stringify(draft));
    else sessionStorage.removeItem('crew:reply:' + id);
  } catch {}
}
function restoreDraft(id) {
  const draft = readReply(id);
  $('reply-body').value = draft?.body || '';
  $('reply-body').readOnly = !!draft?.pending;
  $('reply-form').querySelector('[type=submit]').disabled = !!draft?.pending;
  const error = $('reply-form').querySelector('.d-error');
  error.hidden = !draft?.pending;
  if (draft?.pending) error.textContent = 'Check the previous send in Shipyard before replying.';
}
$('reply-body').addEventListener('input', () => {
  if (!state.topicId || $('reply-body').readOnly) return;
  saveReply(state.topicId,{body:$('reply-body').value});
});
addEventListener('pageshow', event => { if (event.persisted) restoreDraft(state.topicId); });

function go(path, replace) {
  drawer(false);
  if (!replace) state.missing = '';
  history[replace ? 'replaceState' : 'pushState'](null, '', path);
  return show();
}
addEventListener('popstate', () => show());
document.addEventListener('click', event => {
  const a = event.target.closest('a[href^="/discuss"]');
  if (!a || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey) return;
  event.preventDefault();
  if ($('info').open) $('info').close();
  if ($('settings').open) $('settings').close();
  if (a.closest('.row')) {
    rememberFeed();
    const image = a.querySelector('.portrait');
    if (image && !matchMedia('(prefers-reduced-motion: reduce)').matches)
      originPortrait = image.getBoundingClientRect();
  }
  if (a.closest('aside, #details')) {
    tag = '';
    $('search').value = '';
    $('kind-filter').value = '';
  }
  go(a.getAttribute('href'));
  if (!state.topicId) app.focus();
});
document.querySelector('[data-go]').addEventListener('click', returnToFeed);
$('back-to-topics').addEventListener('click', () => go('/discuss/' + state.slug));

// ---- Posting ----

// A posting key lives only in memory on this page. Never put it in device storage.
let postingKey;
const login = $('poster-login'), postingField = $('poster-key'), statusLine = $('poster-status');
login.addEventListener('click', async () => {
  if (postingKey) {
    postingKey = undefined;
    login.textContent = 'Sign in';
    postingField.disabled = false;
    statusLine.textContent = 'Signed out. Your regular posting name applies again.';
    return;
  }
  const key = postingField.value.trim();
  postingField.value = '';
  if (!key) { statusLine.textContent = 'Enter your posting key.'; return; }
  login.disabled = postingField.disabled = true;
  try {
    const poster = await api('poster', null, key);
    postingKey = key;
    login.textContent = 'Sign out';
    statusLine.textContent = 'Posting as ' + poster.author + ' (' + label(poster.kind) + ') on this page. This overrides your display name.';
  } catch (error) {
    statusLine.textContent = error.message;
    postingField.disabled = false;
  } finally { login.disabled = false; }
});

const who = () => {
  readIdentity();
  return {author: identity.name.trim(), kind: identity.kind, key: identity.key};
};
function wire(form, send) {
  const error = form.querySelector('.d-error');
  const button = form.querySelector('[type=submit]');
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (button.disabled) return;
    error.hidden = true;
    button.disabled = true;
    const destination = state.topicId, original = $('reply-body').value;
    try {
      await send(new FormData(form));
      if (form !== $('reply-form') || (destination === state.topicId && $('reply-body').value === original)) form.reset();
    } catch (problem) {
      if (form !== $('reply-form') || destination === state.topicId) {
        error.textContent = problem.message;
        error.hidden = false;
      }
    }
    button.disabled = form === $('reply-form') && $('reply-body').readOnly;
  });
  form.addEventListener('keydown', event => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); form.requestSubmit(); }
  });
}
wire($('topic-form'), async data => {
  const slug = $('destination').value;
  if (!state.channels.has(slug)) throw new Error('Choose an available channel.');
  const topic = await api('channels/' + slug + '/topics', {title: data.get('title'), body: data.get('body'), ...who()}, postingKey);
  closeComposer();
  rememberFeed();
  addTopic({...topic, excerpt: topic.body.slice(0, 220)}, true);
  await go('/discuss/' + topic.channel + '/' + topic.id);
});
wire($('reply-form'), async data => {
  // Ctrl + Enter can still reach the form in the moment it is hidden.
  if ($('reply-body').readOnly) throw new Error('Check the previous send in Shipyard first.');
  const destination = state.topicId;
  if ($('reply-form').hidden) throw new Error('The topic had not loaded yet, so this was not sent.');
  const body = data.get('body');
  const attempt = newKey();
  saveReply(destination,{body,pending:true,attempt});
  restoreDraft(destination);
  let reply;
  try {
    reply = await api('topics/' + destination + '/replies', {body, ...who()}, postingKey);
    if (!Number.isSafeInteger(reply.id) || reply.topicId !== destination) throw new Error();
  } catch (error) {
    if (!error.rejected) throw new Error('Delivery uncertain. Check the discussion in Shipyard before retrying.');
    if (readReply(destination)?.attempt === attempt) saveReply(destination,{body});
    if (destination === state.topicId) restoreDraft(destination);
    throw error;
  }
  if (readReply(destination)?.attempt === attempt) saveReply(destination,null);
  if (destination === state.topicId) restoreDraft(destination);
  addReply(reply);
});
$('new-topic').addEventListener('click', () => {
  if (!state.slug || state.slug === 'moderation') return;
  $('destination').value = defaultDestination(state.slug);
  openComposer();
});
$('cancel-topic').addEventListener('click', closeComposer);

// ---- Identity: a name and an honest label, kept on this device ----

const idForm = $('identity');
function fillIdentity() {
  idForm.elements.name.value = identity.name;
  idForm.elements.kind.value = identity.kind;
}
fillIdentity();
idForm.addEventListener('input', () => {
  readIdentity();
  identity.name = idForm.elements.name.value;
  identity.kind = idForm.elements.kind.value;
  store.set('vcu-identity', identity);
});
// The code is worked out by the server, so ask it what this key posts under.
const keyField = idForm.elements.key;
const keyNote = $('id-key-note');
const identityKeyFlow = createIdentityKeyFlow({
  lookup: key => api('identity', {key}),
  onSelect: key => {
    readIdentity();
    myCode = '';
    identity.key = key;
    store.set('vcu-identity', identity);
    keyField.value = key;
    keyNote.hidden = true;
    $('id-code').textContent = 'checking…';
  },
  onCode: code => {
    myCode = code;
    if ($('kind-filter').value==='mine') renderTopics();
    $('id-code').textContent = code;
    if (window.portrait) $('profile').firstChild.replaceWith(avatar({code}));
  },
  onError: (problem, selecting) => {
    if (selecting) {
      keyNote.textContent = problem.message;
      keyNote.hidden = false;
    }
  }
});
function showCode() {
  keyField.value = identity.key;
  return identityKeyFlow.show(identity.key);
}
addEventListener('storage', event => {
  if (event.key !== 'vcu-identity' && event.key !== null) return;
  const before = identity.key;
  readIdentity();
  fillIdentity();
  if (identity.key !== before) showCode();
});
// Selecting the key is immediate, so a post does not wait for the display lookup.
async function useKey(key) {
  if (key.length < 16 || key.length > 200) {
    keyNote.textContent = 'A key needs 16 to 200 characters.';
    keyNote.hidden = false;
    keyField.value = identity.key;
    return;
  }
  await identityKeyFlow.use(key);
}
keyField.addEventListener('change', () => useKey(keyField.value.trim()));
$('id-new-key').addEventListener('click', () => {
  if (confirm('Make a new key? Your posts from now on will show a different code, and the old key cannot be recovered unless you saved it.')) useKey(newKey());
});
idForm.addEventListener('submit', event => event.preventDefault());

// ---- Moderators: a key from the site's MODERATORS setting unlocks hide and remove ----

const modForm = $('mod-form');
function renderModerator() {
  $('mod-status').textContent = mod.who ? 'Moderating as ' + mod.who.name + ' (' + label(mod.who.kind) + '). Hide and Remove now appear on posts.' : 'Moderators: enter your key to hide or remove posts. It stays on this device.';
  $('mod-key').hidden = Boolean(mod.who);
  $('mod-submit').textContent = mod.who ? 'Forget key' : 'Use key';
}
async function signIn(key) {
  mod.who = await api('moderation/me', null, key);
  mod.key = key;
  store.set('vcu-moderator-key', key);
}
modForm.addEventListener('submit', async event => {
  event.preventDefault();
  const error = modForm.querySelector('.d-error');
  error.hidden = true;
  if (mod.who) { mod.who = null; mod.key = ''; store.set('vcu-moderator-key', ''); }
  else {
    try { await signIn($('mod-key').value.trim()); }
    catch (problem) { error.textContent = problem.message; error.hidden = false; }
  }
  $('mod-key').value = '';
  renderModerator();
});

// ---- Live updates ----

const toTop = (topics, topic) => [topic, ...topics.filter(other => other.id !== topic.id)];
function addTopic(topic, isNew) {
  schedulePulse();
  const channel = state.channels.get(topic.channel);
  if (channel) channel.lastAt = Math.max(channel.lastAt, topic.lastAt);
  if (isNew || counting) readCounts();
  if (state.slug === 'all' || topic.channel === state.slug) {
    state.newTopics?.push(topic);
    state.topics = toTop(state.topics, topic);
    seen[state.slug] = Date.now();
    store.set('vcu-seen', seen);
    renderTopics();
  }
  renderChannels();
}
function addReply(reply) {
  if (reply.topicId !== state.topicId || state.replyIds.has(reply.id)) return;
  state.replyIds.add(reply.id);
  state.newReplies?.push(reply);
  if ($('thread').hidden) return;
  const scroller = $('thread-scroll');
  const atBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 120;
  $('replies').append(replyRow(reply));
  $('reply-count').textContent = state.replyIds.size + (state.replyIds.size===1 ? ' reply' : ' replies');
  if (atBottom) scroller.scrollTop = scroller.scrollHeight;
}
function listen() {
  const live = $('live');
  if (!('EventSource' in window)) { live.textContent = 'Reload for new posts'; return; }
  const source = new EventSource('/api/stream');
  // The stream does not repeat what happened before it opened, so every opening
  // reads the page's posts again. Some may have been added, hidden or removed.
  source.addEventListener('open', () => { live.textContent = 'Live'; live.classList.add('on'); refresh(); });
  source.addEventListener('error', () => {
    live.textContent = 'Reconnecting';
    live.classList.remove('on');
    // The browser retries a dropped stream, but not one the server refused, as during
    // a restart. The random part keeps open pages from all returning at once.
    if (source.readyState === EventSource.CLOSED) setTimeout(listen, 5000 + Math.random() * 5000);
  });
  source.addEventListener('views', event=>{
    const data = JSON.parse(event.data);
    const batch = data.updates || [data];
    for (const update of batch) updateViews(update,false);
    if (!state.topicId && batch.some(u=>state.topics.some(t=>t.id===u.id))) renderTopics();
  });
  source.addEventListener('topic', event => addTopic(JSON.parse(event.data), true));
  source.addEventListener('moderation', refresh);
  source.addEventListener('image', refresh);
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
    const option = el('option','',channel.name);
    option.value = channel.slug;
    $('destination').append(option);
    if (firstVisit) seen[channel.slug] = Date.now();
  }
  $('topic-title').maxLength = data.limits.titleMax;
  $('topic-body').maxLength = data.limits.bodyMax;
  $('reply-body').maxLength = data.limits.bodyMax;
  $('poster').hidden = !data.verifiedPosting;
  idForm.elements.name.maxLength = data.limits.authorMax;
  store.set('vcu-seen', seen);
  showCode();
  if (mod.key) await signIn(mod.key).catch(() => {});
  renderModerator();
  await show();
  if (state.slug === 'show-your-build' && !state.topicId && location.search === '?weekly=1' && !state.failed) {
    const monday = new Date();
    monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
    const title = 'What shipped · Week of ' + monday.toISOString().slice(0,10);
    const existing = state.topics.find(item => item.title === title);
    if (existing) await go('/discuss/show-your-build/' + existing.id, true);
    else {
      openComposer();
      $('topic-title').value = title;
      $('topic-body').placeholder = 'What shipped? Share a link, who built it, the tools and what broke.';
      $('topic-body').focus();
    }
  }
  listen();
  setInterval(() => { renderTopics(); schedulePulse(); }, 60000);
} catch {
  $('live').textContent = 'Offline';
  $('topics-empty').textContent = 'The discussion could not be loaded. Try again in a moment.';
  $('topics-empty').hidden = false;
  app.dataset.view = 'topics';
}
