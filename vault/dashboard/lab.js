const $ = selector => document.querySelector(selector);
let state;
const modal = $('dialog');
function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function button(label, run) {
  const node = el('button', label);
  node.onclick = run;
  return node;
}
function input(label, options, selected) {
  const node = el('select');
  for (const item of options) node.add(new Option(item, item));
  node.value = selected || options[0];
  const wrapper = el('label', label);
  wrapper.append(node);
  $('#fields').append(wrapper);
  return node;
}
function check(label, enabled) {
  const node = el('input');
  node.type = 'checkbox';
  node.checked = enabled;
  const wrapper = el('label');
  wrapper.append(node, ' ' + label);
  $('#fields').append(wrapper);
  return node;
}
function dialog(title, action, submit) {
  $('#heading').textContent = title;
  $('#fields').replaceChildren();
  $('#confirm').textContent = action;
  $('form').onsubmit = event => {
    event.preventDefault();
    const payload = submit();
    if (payload === false) return;
    modal.close();
    if (payload) load(payload);
  };
  modal.showModal();
}
function grant(current) {
  dialog(current ? 'Edit access' : 'Grant access', 'Save scope', () => {
    const allowed = state.names.filter((_, i) => boxes[i].checked);
    if (!allowed.length) {
      hint.textContent = 'Select at least one fixture.';
      return false;
    }
    return {op: 'grant', actor: actor.value, allowed, write: write.checked};
  });
  const choices = current ? [current.actor] : state.actors.filter(a => !state.grants.some(g => g.actor === a));
  const actor = input('Sandbox agent', choices);
  const boxes = state.names.map(n => check(n, current?.allowed.includes(n)));
  const write = check('Allow writes in addition to reads', current?.writable);
  const hint = el('p', 'Replaces the prior grant for one hour. No token leaves the lab.');
  hint.role = 'alert';
  $('#fields').append(hint);
}
function row(icon, title, detail, ...buttons) {
  const node = el('div', '', 'row');
  const text = el('div');
  text.append(el('code', title), el('div', detail, 'sub'));
  node.append(el('span', icon, 'icon'), text, ...buttons);
  return node;
}
function receipts() {
  const rows = state.receipts.filter(r => !$('#filter').value || r.outcome === $('#filter').value);
  $('tbody').replaceChildren(...rows.map(r => {
    const tr = el('tr');
    for (const text of [new Date(r.at).toISOString().slice(11,19), r.actor || 'system', r.action, r.name || '—']) {
      tr.append(el('td', text));
    }
    const outcome = el('td');
    outcome.append(el('span', r.outcome, 'badge ' + r.outcome));
    tr.append(outcome);
    return tr;
  }));
  if (!rows.length) {
    const item = el('td', 'No matching events.');
    item.colSpan = 5;
    $('tbody').append(el('tr'));
    $('tbody tr').append(item);
  }
}
async function load(payload) {
  try {
    const response = await fetch('/lab', payload && {method: 'POST',
      headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload)});
    if (!response.ok) throw new Error();
    state = await response.json();
    $('#status').textContent = state.message;
    $('#fixtures').replaceChildren(...state.names.map(name => row('◇', name,
      'Active grants · ' + state.grants.filter(g => g.allowed.includes(name)).length,
      button('Test read', () => {
        dialog('Test read', 'Run test', () => ({op: 'test', name, actor: actor.value}));
        const actor = input('Read ' + name + ' as', state.grants.map(g => g.actor));
        if (!state.grants.length) {
          modal.close();
          $('#status').textContent = 'Grant an agent access first.';
        }
      }),
      button('Set sample', () => {
        dialog(name, 'Save sample', () => ({op: 'set', name, value: value.value}));
        const value = input('Synthetic value', state.fixtures);
      }))));
    $('#agents').replaceChildren(...state.grants.map(g => row(g.actor[0].toUpperCase(), g.actor,
      (g.writable ? 'Read + write' : 'Read only') + ' · ' + g.allowed.length + ' of 2 · ' +
      Math.max(0, Math.ceil((g.expires - Date.now()) / 60000)) + ' min left',
      button('Edit', () => grant(g)), button('Revoke', () => {
        dialog('Revoke ' + g.actor + '?', 'Revoke access', () => ({op: 'revoke', actor: g.actor}));
        $('#fields').append(el('p', 'This grant will stop working immediately.'));
      }))));
    if (!state.grants.length) $('#agents').append(el('p', 'No active grants.'));
    $('#new').disabled = state.grants.length === state.actors.length;
    receipts();
  } catch { $('#status').textContent = 'Unable to update the lab. Refresh to check its state.'; }
}
$('#cancel').onclick = () => modal.close();
$('#new').onclick = () => grant();
$('#refresh').onclick = () => load();
$('#filter').onchange = receipts;
$('#guide').onclick = () => {
  dialog('MCP onboarding', 'Done', () => null);
  for (const step of ['1. Rehearse the scope here with a sandbox agent.',
    '2. After route approval, an owner issues a single short-lived grant in the private terminal.',
    '3. Configure the approved client with a secure bearer header. Never paste credentials into chat.',
    '4. Verify one allowed read and one denial, then revoke. This lab cannot onboard external agents.']) {
    $('#fields').append(el('p', step));
  }
};
load();
