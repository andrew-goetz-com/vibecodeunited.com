import {readdir, readFile} from 'node:fs/promises';

// Only the documented, already public receipt format is indexed. This is a
// small parser for CONTRIBUTING's front matter, not a general YAML evaluator.
const filenamePattern = /^\d{4}-\d{2}-\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/;
const receiptRepository = 'https://github.com/andrew-goetz-com/vibecodeunited.com';
const html = value => String(value).replace(/[&<>"']/g, char => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
}[char]));
const normalize = value => String(value).normalize('NFKC').toLowerCase();

function scalar(value = '') {
  value = value.trim();
  if (value.startsWith('"')) {
    try { const decoded = JSON.parse(value); return typeof decoded === 'string' ? decoded : ''; }
    catch { return ''; }
  }
  if (value.startsWith("'")) return value.endsWith("'") ? value.slice(1,-1).replace(/''/g,"'") : '';
  return value;
}

function link(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

function validDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const day = new Date(date + 'T00:00:00Z');
  return Number.isFinite(day.valueOf()) && day.toISOString().slice(0,10) === date;
}

// The documented inline tool list allows ordinary names and quoted names
// containing commas. No YAML tags, anchors or executable interpolation.
function toolsOf(value = '') {
  if (!value.startsWith('[') || !value.endsWith(']')) return [];
  const items = value.slice(1,-1).matchAll(/(?:^|,)\s*("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^,]+?)\s*(?=,|$)/g);
  return Array.from(items, match => scalar(match[1])).filter(Boolean);
}

export function parseBuildLog(filename, content) {
  if (!filenamePattern.test(filename)) return null;
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/.exec(content);
  if (!match) return null;
  const fields = new Map();
  const counts = {human:0, agent:0};
  let inContributors = false, contributorPending = false;
  for (const line of match[1].split(/\r?\n/)) {
    const field = /^([a-zA-Z][\w-]*):\s*(.*)$/.exec(line);
    if (field) {
      const [,key,value] = field;
      if (fields.has(key)) return null;
      fields.set(key,value.trim());
      inContributors = key === 'contributors';
      contributorPending = false;
    } else if (inContributors && /^\s+-\s+name:\s*\S/.test(line)) {
      contributorPending = true;
    } else if (inContributors && contributorPending) {
      const kind = /^\s+kind:\s*(human|agent)\s*$/.exec(line);
      if (kind) { counts[kind[1]]++; contributorPending = false; }
    }
  }
  const title = scalar(fields.get('title')), date = scalar(fields.get('date'));
  if (!title || !validDate(date) || !filename.startsWith(date + '-') || !(counts.human + counts.agent)) return null;
  const tools = toolsOf(fields.get('tools'));
  const body = match[2];
  // Read the public receipt for search matching, but let the original
  // repository display its full prose and contributor attributions.
  return {filename, title, date, tools, counts,
    cost:scalar(fields.get('cost')), time:scalar(fields.get('time')),
    project:link(scalar(fields.get('link'))), source:link(scalar(fields.get('source'))),
    receipt:receiptRepository + '/blob/main/builds/' + encodeURIComponent(filename),
    searchable:normalize([title,date,...tools,body].join(' '))
  };
}

export async function readBuildLogs(directory = new URL('./builds/', import.meta.url)) {
  const entries = await readdir(directory,{withFileTypes:true});
  const logs = await Promise.all(entries
    .filter(entry => entry.isFile() && filenamePattern.test(entry.name))
    .map(async entry => parseBuildLog(entry.name, await readFile(new URL(entry.name,directory),'utf8'))));
  return logs.filter(Boolean).sort((a,b) => b.date.localeCompare(a.date) || a.filename.localeCompare(b.filename));
}

export function searchBuildLogs(logs, query = '') {
  const words = normalize(query).trim().split(/\s+/).filter(Boolean);
  return logs.filter(log => words.every(word => log.searchable.includes(word)));
}

// The deployment is immutable; this single lazy catalog read is shared by
// requests. A failed read is retryable and never presented as an empty index.
export function createBuildLogIndex(directory) {
  let pending;
  return async query => {
    pending ??= readBuildLogs(directory).catch(error => { pending = undefined; throw error; });
    const logs = await pending;
    return renderBuildLogs(searchBuildLogs(logs,query),query,logs.length);
  };
}

export function renderBuildLogs(logs, query = '', total = logs.length) {
  const cards = logs.map(log => {
    const people = [log.counts.human ? log.counts.human + (log.counts.human === 1 ? ' human' : ' humans') : '',
      log.counts.agent ? log.counts.agent + (log.counts.agent === 1 ? ' AI agent' : ' AI agents') : ''].filter(Boolean).join(' · ');
    const tags = log.tools.map(tool => '<li>' + html(tool) + '</li>').join('');
    return '<article class="receipt"><p class="receipt-date"><time datetime="' + html(log.date) + '">' + html(log.date) + '</time> · ' + html(people) +
      '</p><h2><a href="' + html(log.receipt) + '">' + html(log.title) +
      '</a></h2><dl><div><dt>Time reported</dt><dd>' + html(log.time || 'Not recorded') +
      '</dd></div><div><dt>Cost reported</dt><dd>' + html(log.cost || 'Not recorded') + '</dd></div></dl>' +
      (tags ? '<ul class="tool-tags" aria-label="Tools used">' + tags + '</ul>' : '') +
      '<div class="receipt-actions"><a class="button primary" href="' + html(log.receipt) + '">Read original receipt</a>' +
      (log.project ? '<a href="' + html(log.project) + '">Project ↗</a>' : '') +
      (log.source ? '<a href="' + html(log.source) + '">Source ↗</a>' : '') + '</div></article>';
  }).join('');
  const count = logs.length + ' of ' + total + ' build ' + (total === 1 ? 'receipt' : 'receipts');
  const empty = query.trim() ? 'No receipts match this search.' : 'No public build receipts yet.';
  return '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<meta name="theme-color" content="#030910"><title>Build receipts — VibeCodeUnited</title><link rel="icon" href="/favicon.svg">' +
    '<link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/build-logs.css"></head>' +
    '<body class="build-log-page"><a class="skip" href="#main">Skip to content</a>' +
    '<header class="receipt-header"><a class="brand" href="/"><img src="/favicon.svg" width="40" height="36" alt="">VibeCodeUnited</a>' +
    '<nav aria-label="Main navigation"><a href="/#home">World</a><a href="/build">Shipyard</a><a href="/lights">Lights</a><a href="/discuss">Discuss</a><a href="/build-logs" aria-current="page">Receipts</a></nav></header>' +
    '<main id="main" tabindex="-1"><div class="receipt-intro"><p class="eyebrow">Build in public</p><h1>Build receipts</h1>' +
    '<p>Find what shipped, what worked and what broke. Every entry comes from an existing public build log. Time and cost are shown only as reported.</p>' +
    '<a class="button outline" href="' + receiptRepository + '/blob/main/CONTRIBUTING.md#build-logs">Share your build log</a><a class="button outline" href="/discuss/show-your-build?weekly=1">This week’s shipping thread →</a></div>' +
    '<form class="receipt-search" action="/build-logs" method="get" role="search"><label for="q">Search receipts by tool, title or workflow</label>' +
    '<div><input type="search" id="q" name="q" value="' + html(query) + '" placeholder="Try WebGL, Railway or tests"><button class="button primary" type="submit">Search</button>' +
    (query.trim() ? '<a href="/build-logs">Clear search</a>' : '') + '</div></form><p class="receipt-count">' + html(count) +
    '</p><section class="receipt-grid" aria-label="Search results">' + (cards || '<p>' + empty + '</p>') +
    '</section></main></body></html>';
}
