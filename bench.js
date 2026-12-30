// World and Code keep this same workbench mounted. Receipt checks fetch only a public project record on request.
const project = 'andrew-goetz-com/vibecodeunited.com';
const repo = 'https://github.com/' + project;

export function issueHandoff({title, body}) {
  const url = new URL(repo + '/issues/new');
  url.searchParams.set('title', title.trim());
  url.searchParams.set('body', body);
  // Leave room for a sign-in redirect. Preserve the complete draft for manual copy.
  const copyBody = url.href.length > 1900;
  if (copyBody) url.searchParams.delete('body');
  const copyTitle = url.href.length > 1900;
  if (copyTitle) url.searchParams.delete('title');
  return {href: url.href, copyBody, copyTitle};
}

export function buildLog({title, author, kind, body}, date) {
  // Quoted YAML scalars keep punctuation in contributor names and titles literal.
  const slug = title.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').slice(0, 60).replace(/^-|-$/g, '') || 'build';
  const name = date + '-' + slug + '.md';
  const lines = [
    '---', 'title: ' + JSON.stringify(title.trim()), 'date: ' + date, 'contributors:',
    '  - name: ' + JSON.stringify(author.trim()), '    kind: ' + (kind === 'agent' ? 'agent' : 'human'),
    '---', '', ...body.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n')
  ];
  return {
    name,
    content: lines.join('\n') + '\n',
    diff: ['--- /dev/null', '+++ b/builds/' + name, '@@ -0,0 +1,' + lines.length + ' @@',
      ...lines.map(line => '+' + line)].join('\n')
  };
}

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(text, action) {
  const node = el('button', text);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}

function link(text, href, className) {
  const node = el('a', text, className);
  node.href = href;
  node.target = '_blank';
  node.rel = 'noopener noreferrer';
  return node;
}

function copy(label, text) {
  const status = el('span', '', 'b-note');
  status.setAttribute('role', 'status');
  const action = button(label, async () => {
    try {
      await navigator.clipboard.writeText(text);
      status.textContent = 'Copied';
    } catch {
      const manual = el('textarea');
      manual.setAttribute('aria-label', label);
      manual.readOnly = true;
      manual.value = text;
      status.replaceChildren('Select and copy the text below.', manual);
      manual.select();
    }
  });
  action.className = 'b-copy';
  return [action, status];
}

// Never send draft text, login details or a visitor-supplied URL to the API.
export async function verifyReceipt(value, change, request = fetch) {
  const prefix = repo + (change ? '/pull/' : '/issues/');
  const number = value.trim().slice(prefix.length);
  if (!value.trim().startsWith(prefix) || !/^[1-9]\d*$/.test(number) || !Number.isSafeInteger(Number(number)))
    throw new Error('Paste the public VCU ' + (change ? 'pull request' : 'issue') + ' URL without extra parameters.');
  const url = prefix + number;
  const response = await request('https://api.github.com/repos/' + project + (change ? '/pulls/' : '/issues/') + number,
    {redirect:'error', credentials:'omit', referrerPolicy:'no-referrer', signal:AbortSignal.timeout(10000)});
  if (response.status === 429 || (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0'))
    throw new Error('GitHub temporarily limited lookups. Try again later.');
  if (!response.ok) throw new Error('GitHub could not confirm this link. Check access and try again.');
  const item = await response.json();
  if (item.html_url !== url || item.number !== Number(number) || !item.user?.login || !item.title ||
      (!change && item.pull_request) || (change && (!item.head?.sha || item.base?.repo?.full_name !== project)))
    throw new Error('This link does not match a public VCU submission.');
  return {url, title:item.title, author:item.user.login, status:item.merged ? 'merged' : item.state, sha:item.head?.sha};
}

function receiptPanel(change) {
  const key = 'vcu-receipt-' + (change ? 'pr' : 'issue');
  const section = el('section'), label = el('label', change ? 'Pull request link' : 'Issue link');
  const input = el('input'), result = el('p','','b-note');
  input.type = 'url';
  input.placeholder = repo + (change ? '/pull/…' : '/issues/…');
  try { input.value = sessionStorage.getItem(key) || ''; } catch {}
  result.setAttribute('role','status');
  const verify = button('Check on GitHub', async () => {
    input.disabled = verify.disabled = true;
    result.textContent = 'Checking public record…';
    try {
      const row = await verifyReceipt(input.value, change);
      result.replaceChildren(link(row.title, row.url, 'b-all'), 'By @' + row.author + ' · ' + row.status);
      if (row.sha) result.append(link('Review files · checked ' + row.sha.slice(0,7),row.url + '/files','b-all'));
      try { sessionStorage.setItem(key,row.url); } catch {}
    } catch (error) {
      result.textContent = error.message + ' Your draft is still here.';
    } finally { input.disabled = verify.disabled = false; }
  });
  input.addEventListener('input', () => {
    result.replaceChildren();
    try { sessionStorage.removeItem(key); } catch {}
  });
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); verify.click(); }
  });
  label.append(input);
  section.append(label,verify,result);
  return section;
}

function preview(change, draft) {
  const panel = el('div', '', 'b-preview');
  panel.append(el('p', project + (change ? '/builds' : '/issues'), 'b-path'));
  if (change) {
    const log = buildLog(draft, draft.date);
    panel.append(el('h3', log.name), el('pre', log.diff, 'b-diff'),
      ...copy('Copy filename', log.name), ...copy('Copy Markdown', log.content),
      el('p', 'Check your GitHub account, paste the filename and Markdown, then commit to a new branch or fork and open a pull request.', 'b-note'),
      link('Open file editor ↗', repo + '/new/main/builds', 'b-action'));
  } else {
    const {href, copyBody, copyTitle} = issueHandoff(draft);
    let notice = 'The title and description travel in the GitHub URL and may appear in browser history.';
    if (copyBody) notice = 'This draft is too long for a link. GitHub gets the title in the URL. Copy and paste the description.';
    if (copyTitle) notice = 'This draft is too long for a link. Copy and paste both fields on GitHub.';
    panel.append(el('h3', draft.title.trim()));
    if (copyTitle) panel.append(...copy('Copy title', draft.title.trim()));
    panel.append(el('pre', draft.body), ...copy('Copy description', draft.body),
      el('p', notice + ' Check your GitHub account before posting.', 'b-note'),
      link('Review issue on GitHub ↗', href, 'b-action'));
  }
  panel.append(el('p', 'You submit on GitHub. Return with the public link to check the author and status.', 'b-note'), receiptPanel(change));
  return panel;
}

function editor(change) {
  const key = 'vcu-bench-' + (change ? 'log' : 'issue');
  const form = el('form');
  const fields = el('div', '', 'b-fields');
  const actions = el('div', '', 'b-row');
  const note = el('p', 'Only include public details you have permission to share.', 'b-note');
  const output = el('div');
  let saved;
  try { saved = JSON.parse(sessionStorage.getItem(key)); } catch {}
  let date = saved?.date;

  function input(name, title, placeholder, tag = 'input') {
    const label = el('label', title);
    const field = el(tag);
    field.required = true;
    field.name = name;
    if (tag === 'select') field.append(new Option('Human', 'human'), new Option('Agent', 'agent'));
    else field.placeholder = placeholder;
    if (typeof saved?.[name] === 'string') field.value = saved[name];
    label.append(field);
    return {label, field};
  }

  const title = input('title', change ? 'Build title' : 'Issue title', change ? 'What did you ship?' : 'A short summary');
  fields.append(title.label);
  if (change) {
    const byline = el('div', '', 'b-row');
    byline.append(input('author', 'Contributor', 'Display name').label,
      input('kind', 'Type', '', 'select').label);
    fields.append(byline);
  }
  fields.append(input('body', change ? 'Build log · Markdown' : 'Description',
    change ? 'What worked, what broke, and a link to the result…' : 'What happened? What did you expect?', 'textarea').label);
  const submit = el('button', change ? 'Preview diff' : 'Preview issue', 'b-action');
  submit.type = 'submit';
  const discard = button('Clear', () => {
    if (!confirm('Discard this draft?')) return;
    form.reset();
    date = null;
    try {
      sessionStorage.removeItem(key);
      note.textContent = 'Draft cleared.';
    } catch { note.textContent = 'Browser storage unavailable.'; }
    title.field.focus();
  });
  actions.append(submit, discard);
  fields.append(note, actions);
  const wrapper = el('div');
  form.append(fields);
  wrapper.append(form, output);

  function snapshot() {
    if (change && !/^\d{4}-\d\d-\d\d$/.test(date)) date = new Date().toISOString().slice(0, 10);
    return {...Object.fromEntries(new FormData(form)), date};
  }

  form.addEventListener('input', event => {
    if (fields.hidden || !fields.contains(event.target)) return;
    try {
      sessionStorage.setItem(key, JSON.stringify(snapshot()));
      note.textContent = 'Draft saved in this tab. Only share public details.';
    } catch { note.textContent = 'Draft in memory only. Copy before reloading.'; }
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const draft = snapshot();
    for (const field of fields.querySelectorAll('input, textarea')) {
      if (!field.value.trim()) {
        note.textContent = 'Add text to the highlighted field.';
        field.focus();
        return;
      }
    }
    const edit = button('← Edit draft', () => {
      output.replaceChildren();
      fields.hidden = false;
      title.field.focus();
    });
    fields.hidden = true;
    output.replaceChildren(edit, preview(change, draft));
    edit.focus();
  });
  return wrapper;
}

function feedPanel() {
  const panel = el('div');
  const top = el('div', '', 'b-row');
  const status = el('p', 'Checking GitHub…', 'b-note');
  status.setAttribute('role', 'status');
  const list = el('div', '', 'b-list');
  let pending = false;
  async function refresh() {
    if (pending) return;
    pending = true;
    try {
      const response = await fetch('/api/project-feed', {signal: AbortSignal.timeout(10000)});
      if (!response.ok) throw new Error();
      const {stale, updatedAt, pulls} = await response.json();
      const rows = pulls.map(({number, title, state}) => {
        const row = link('', repo + '/pull/' + number, 'b-pr');
        row.append(el('small', '#' + number), el('span', title),
          el('small', state, 'b-' + state));
        return row;
      });
      if (!updatedAt) throw new Error();
      const checked = new Date(updatedAt).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'});
      status.textContent = (stale ? 'Out of date · Last checked ' : 'Checked ') + checked;
      status.classList.toggle('b-alert', stale);
      if (!rows.length) rows.push(el('p', 'No pull requests yet.', 'b-note'));
      // Keep key focus and scroll position when background refreshes return the same rows.
      if (rows.length !== list.children.length || rows.some((row, i) => !row.isEqualNode(list.children[i]))) {
        list.replaceChildren(...rows);
      }
    } catch {
      status.classList.add('b-alert');
      status.textContent = list.childElementCount ? 'Out of date · Refresh failed' : 'GitHub feed unavailable';
    } finally { pending = false; }
  }
  top.append(el('h3', 'Pull requests'), button('Refresh', refresh));
  panel.append(top, status, list, link('All pull requests ↗', repo + '/pulls', 'b-all'));
  return {panel, refresh};
}

export function mountBench(root) {
  const feed = feedPanel();
  const nav = el('div', '', 'b-nav');
  const body = el('div', '', 'b-body');
  const pages = [feed.panel, editor(false), editor(true)];
  function show(page) {
    pages.forEach((view, i) => {
      view.hidden = i !== page;
      nav.children[i].setAttribute('aria-pressed', String(i === page));
    });
    body.scrollTop = 0;
  }
  ['Changes', 'New issue', 'Build log'].forEach((text, i) => nav.append(button(text, () => show(i))));
  body.append(...pages);
  root.replaceChildren(nav, body);
  show(0);
  feed.refresh();
  return {refresh: feed.refresh, home: () => show(0), issue: () => show(1), change: () => show(2)};
}
