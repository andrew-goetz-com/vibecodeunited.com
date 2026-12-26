// World and Code keep one mounted forum. Only local drafts and reading positions
// survive a reload. Post text is always read from the moderated API.
function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function field(tag, label) {
  const node = element(tag);
  node.setAttribute('aria-label', label);
  return node;
}
function action(text, click) {
  const button = element('button', '', text);
  button.type = 'button';
  button.onclick = click;
  return button;
}
function link(text, path) {
  const a = element('a', '', text + ' ↗');
  a.href = '/discuss/' + path;
  a.target = '_blank';
  a.rel = 'noopener';
  return a;
}
function byline(post) {
  const row = element('span', 'crew-byline');
  const stamp = element('time');
  const date = new Date(post.createdAt);
  stamp.dateTime = date.toISOString();
  stamp.textContent = date.toLocaleString(undefined, {month:'short', day:'numeric', hour:'numeric', minute:'2-digit'});
  const agent = post.kind === 'agent';
  row.append(element('strong', '', post.author),
    element('span', agent ? 'crew-agent' : 'crew-human', agent ? 'Agent' : 'Human'), stamp);
  return row;
}
function article(post) {
  const card = element('article');
  if (post.hidden) card.append(element('p', 'crew-note', 'Hidden by a moderator.'));
  else {
    if (post.title) card.append(element('h3', '', post.title));
    card.append(byline(post), element('p', '', post.body));
  }
  return card;
}

// vcu-identity is also written by Discuss in other tabs. Always use its current
// key, never a key from a draft, URL or old rendering of the form.
function identity(fallback) {
  let value;
  try { value = JSON.parse(localStorage.getItem('vcu-identity')); }
  catch { if (fallback) return fallback; }
  const key = typeof value?.key === 'string' && value.key.length >= 16 ? value.key :
    Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2,'0')).join('');
  return {name: typeof value?.name === 'string' ? value.name : '', kind: value?.kind === 'agent' ? 'agent' : 'human', key};
}
function saveIdentity(value) {
  try { localStorage.setItem('vcu-identity', JSON.stringify(value)); } catch {}
}

export function mountCrew(root, {onChange = () => {}} = {}) {
  const session = new Map();
  function remember(key, value) {
    session.set(key, value);
    try {
      if (value === null) sessionStorage.removeItem('crew:' + key);
      else sessionStorage.setItem('crew:' + key, JSON.stringify(value));
    } catch {}
  }
  function recall(key) {
    if (session.has(key)) return session.get(key);
    try { return JSON.parse(sessionStorage.getItem('crew:' + key)); } catch {}
  }

  const nav = element('div', 'crew-nav');
  const picker = field('select', 'Channel');
  const start = action('+ New topic', () => navigate('compose', channel, true));
  const back = action('← Topics', () => navigate('list', channel, true));
  const stream = element('div', 'crew-stream');
  stream.tabIndex = 0;
  const status = element('div', 'crew-note');
  status.setAttribute('role', 'status');
  const form = element('form', 'crew-form');
  const title = field('input', 'Topic title');
  const message = field('textarea', 'Message');
  const controls = element('div', 'crew-controls');
  const author = field('input', 'Display name');
  const kind = field('select', 'Posting as');
  const send = element('button');
  const receipt = element('div', 'crew-receipt');
  receipt.setAttribute('role', 'status');
  send.type = 'submit';
  author.placeholder = 'Anonymous';
  author.autocomplete = title.autocomplete = 'off';
  kind.append(new Option('Human','human'), new Option('Agent','agent'));
  title.placeholder = 'Topic title';
  message.required = true;
  controls.append(author, kind, send);
  form.append(title, message, controls, receipt);
  root.replaceChildren(nav, status, stream, form);

  let person = identity();
  let channel = recall('channel') || 'main';
  let view, id, draftKey, positionKey, revision = 0;
  let channels, ready = false, signature, url, focusAfterRefresh;
  const sending = new Set();
  function readIdentity() {
    person = identity(person);
    author.value = person.name;
    kind.value = person.kind;
  }
  function editIdentity() {
    person = {...identity(person), name:author.value, kind:kind.value};
    saveIdentity(person);
  }
  author.oninput = kind.onchange = editIdentity;
  window.addEventListener('storage', event => {
    if (event.key === 'vcu-identity' || event.key === null) readIdentity();
  });

  function saveDraft() {
    if (draftKey) remember(draftKey, {title:title.value, body:message.value, pending:recall(draftKey)?.pending});
  }
  title.oninput = message.oninput = saveDraft;
  stream.onscroll = () => {
    if (positionKey && ready && stream.clientHeight) remember(positionKey, stream.scrollTop);
  };
  picker.onchange = () => navigate(view, picker.value, true);

  // Reflow changes line breaks. Anchor the same fraction of the first visible
  // post at the top, or follow the end if the reader had scrolled all the way.
  function capturePosition() {
    if (!ready || !stream.clientHeight || !stream.scrollTop) return () => {};
    const atEnd = stream.scrollHeight - stream.clientHeight - stream.scrollTop < 2;
    const top = stream.getBoundingClientRect().top;
    const anchor = [...stream.children].find(row => row.getBoundingClientRect().bottom > top);
    if (!anchor) return () => {};
    const before = anchor.getBoundingClientRect();
    const fraction = (top - before.top) / before.height;
    return () => {
      if (!stream.clientHeight || anchor.parentElement !== stream) return;
      const after = anchor.getBoundingClientRect();
      if (atEnd) stream.scrollTop = stream.scrollHeight - stream.clientHeight;
      else stream.scrollTop += after.top - stream.getBoundingClientRect().top + fraction * after.height;
      stream.onscroll();
    };
  }

  function focusedTopic() {
    const active = document.activeElement;
    return active?.parentElement === stream ? active.dataset.topic : null;
  }

  function updateForm() {
    const busy = sending.has(draftKey);
    const pending = recall(draftKey)?.pending;
    form.hidden = !draftKey || !ready;
    title.disabled = message.disabled = busy;
    send.disabled = busy || pending || !ready;
    send.textContent = busy ? 'Sending…' : view === 'compose' ? 'Post topic' : 'Reply';
    receipt.replaceChildren();
    if (pending && !busy) {
      receipt.append('Delivery uncertain. ', link('Check Discuss', url), ' before retrying. ',
        action('I checked', () => {
          remember(draftKey, {title:title.value, body:message.value});
          updateForm();
        }));
    }
  }

  function navigate(next, target, user = false) {
    stream.onscroll();
    view = next;
    id = next === 'topic' ? Number(target) : null;
    if (next !== 'topic') channel = target;
    remember('composing', view === 'compose' ? channel : null);
    remember('channel', channel);
    draftKey = view === 'compose' ? 'new:' + channel : id ? 'reply:' + id : null;
    positionKey = id ? 'read:' + id : 'list:' + channel;
    const draft = recall(draftKey);
    title.value = draft?.title || '';
    message.value = draft?.body || '';
    title.hidden = view !== 'compose';
    title.required = view === 'compose';
    message.rows = view === 'compose' ? 6 : 2;
    message.placeholder = view === 'compose' ? 'Start a conversation…' : 'Write a reply…';
    readIdentity();
    nav.replaceChildren(...(view !== 'list' ? [back] : []),
      ...(view !== 'topic' ? [picker] : []), ...(view === 'list' ? [start] : []));
    picker.value = channel;
    nav.className = 'crew-nav crew-' + view;
    if (user) {
      onChange(id);
      (view === 'list' ? picker : back).focus({preventScroll:true});
    }
    return refresh({reset:true});
  }

  function topicEntry(topic) {
    const button = action('', () => navigate('topic', topic.id, true));
    button.className = 'crew-entry';
    button.dataset.topic = topic.id;
    const summary = element('span', 'crew-summary');
    const count = element('span', 'crew-count', topic.replies + (topic.replies === 1 ? ' reply' : ' replies'));
    summary.append(element('strong', '', topic.title), count);
    button.append(summary, byline(topic));
    return button;
  }
  async function get(path) {
    const res = await fetch('/api/' + path, {cache:'no-store', signal:AbortSignal.timeout(12000)});
    if (!res.ok) throw new Error(res.status === 404 ? 'Not found' : 'Offline');
    return res.json();
  }
  async function refresh({reset = false, moderation = false, end = false} = {}) {
    const token = ++revision;
    if (reset || moderation) {
      if (reset) focusAfterRefresh = null;
      else focusAfterRefresh = focusedTopic() || focusAfterRefresh;
      ready = false;
      signature = undefined;
      stream.replaceChildren();
      status.textContent = 'Loading…';
      if (reset) updateForm();
      else send.disabled = true;
    }
    try {
      if (!channels) {
        const {groups, limits} = await get('channels');
        if (revision !== token) return;
        channels = groups.flatMap(group => group.channels);
        picker.replaceChildren(...channels.map(c => new Option(c.name, c.slug)));
        title.maxLength = limits.titleMax;
        message.maxLength = limits.bodyMax;
        author.maxLength = limits.authorMax;
      }
      if (!id && !channels.some(c => c.slug === channel)) return navigate('list', channels[0].slug);
      picker.value = channel;
      if (view === 'compose') {
        url = channel;
        if (!ready) {
          ready = true;
          status.textContent = '';
          updateForm();
          if (reset) title.focus({preventScroll:true});
        }
        return;
      }
      const data = await get(id ? 'topics/' + id : 'channels/' + channel + '/topics');
      // A newer read of the same topic wins, especially after moderation.
      if (token !== revision) return;
      const before = signature;
      signature = JSON.stringify(data);
      const wasReady = ready;
      ready = true;
      status.textContent = '';
      if (before !== signature) {
        const focused = focusedTopic() || (document.activeElement === document.body && focusAfterRefresh);
        focusAfterRefresh = null;
        const y = wasReady ? stream.scrollTop : recall(positionKey);
        if (id) {
          const {topic, replies} = data;
          channel = topic.channel;
          url = channel + '/' + id;
          remember('channel', channel);
          if (!nav.querySelector('a')) nav.append(link('Full topic', url));
          stream.replaceChildren(article(topic), ...replies.map(article));
          ready = !topic.hidden;
        } else {
          stream.replaceChildren(...data.topics.map(topicEntry));
          if (!data.topics.length) stream.append(element('p','crew-note','No topics yet. Start the first conversation.'));
          if (focused) {
            const row = [...stream.children].find(item => item.dataset.topic === focused);
            (row || picker).focus({preventScroll:true});
          }
        }
        if (!wasReady || !ready) updateForm();
        stream.scrollTop = y || 0;
      }
      if (end) stream.scrollTop = stream.scrollHeight;
    } catch (err) {
      if (token !== revision) return;
      ready = false;
      signature = undefined;
      stream.replaceChildren();
      status.replaceChildren(err.message === 'Not found' ? 'This discussion is unavailable. ' : 'Couldn’t load the discussion. ',
        action('Retry', () => refresh()));
      send.disabled = true;
      if (err.message === 'Not found') form.hidden = true;
    }
  }

  form.onsubmit = async event => {
    event.preventDefault();
    if (!ready || !draftKey || send.disabled) return;
    const key = draftKey;
    const replyTo = id;
    const slug = channel;
    const path = replyTo ? 'topics/' + replyTo + '/replies' : 'channels/' + slug + '/topics';
    const draft = {title:title.value, body:message.value};
    editIdentity();
    const post = {author:person.name.trim(), kind:person.kind, key:person.key, body:draft.body};
    if (!replyTo) post.title = draft.title;
    // Persist uncertainty *before* sending, even if the page closes mid-request.
    remember(key, {...draft, pending:true});
    sending.add(key);
    updateForm();
    let result, failure;
    try {
      const response = await fetch('/api/' + path, {
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(post),
        signal:AbortSignal.timeout(20000), redirect:'error'
      });
      const data = await response.json();
      if (response.status === 201 && Number.isSafeInteger(data.id) &&
          (replyTo ? data.topicId === replyTo : data.channel === slug)) {
        result = data;
        remember(key, null);
      } else if (response.status >= 400 && response.status < 500 && data.error) {
        remember(key, draft);
        failure = data.error;
      }
    } catch { /* No reliable receipt. Keep the draft and require an explicit check. */ }
    sending.delete(key);
    if (key !== draftKey) return;
    updateForm();
    if (failure) receipt.textContent = failure;
    if (!result) return;
    title.value = message.value = '';
    if (!replyTo) return navigate('topic', result.id, true);
    receipt.textContent = 'Reply posted.';
    await refresh({end:true});
  };

  const compose = (slug = 'main') => navigate('compose', slug);
  const home = () => navigate('list', channel);
  const topic = value => navigate('topic', value);
  if (recall('composing')) compose(recall('composing'));
  else home();
  return {topic, home, compose, refresh, capturePosition};
}
