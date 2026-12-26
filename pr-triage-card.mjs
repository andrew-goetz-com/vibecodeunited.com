// Advisory PR triage card. Pure classification and markdown live here so tests
// need no network. The GitHub runner at the bottom only posts or updates one
// comment and always exits 0: this check never blocks a merge.
import {readFileSync, appendFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

export const MARKER = '<!-- vcu-pr-triage-card -->';
export const FILE_LIST_LIMIT = 15;
export const LOW_RISK_LANE = 'Low risk (builds/docs)';
export const CORE_LANE = 'Core';

const apiVersion = '2022-11-28';

export function filePath(file) {
  if (typeof file === 'string') return file;
  if (file && typeof file.filename === 'string') return file.filename;
  return '';
}

export function filePaths(file) {
  if (typeof file === 'string') return file ? [file] : [];
  const paths = [];
  if (file && typeof file.filename === 'string' && file.filename) paths.push(file.filename);
  if (file && typeof file.previous_filename === 'string' && file.previous_filename) {
    paths.push(file.previous_filename);
  }
  return paths;
}

export function isRulesFile(path) {
  return path === 'rules.md';
}

export function isWorkflowFile(path) {
  return path === '.github/workflows' || path.startsWith('.github/workflows/');
}

function pathBasename(path) {
  const normalized = String(path).replace(/\\/g, '/');
  const slash = normalized.lastIndexOf('/');
  return slash === -1 ? normalized : normalized.slice(slash + 1);
}

function isProtectedInstructionFile(path) {
  const name = pathBasename(path).toLowerCase();
  return name === 'rules.md' || name === 'agents.md';
}

function isDocOrTextFile(path) {
  const lower = String(path).toLowerCase();
  return lower.endsWith('.md') || lower.endsWith('.markdown') || lower.endsWith('.txt');
}

function isUnderDir(path, dir) {
  return path === dir || path.startsWith(dir + '/');
}

export function isLowRiskFile(path) {
  if (!path || isProtectedInstructionFile(path) || isWorkflowFile(path)) return false;
  if (isUnderDir(path, 'builds') || isUnderDir(path, 'docs')) return isDocOrTextFile(path);
  const lower = path.toLowerCase();
  return lower.endsWith('.md') || lower.endsWith('.markdown');
}

export function classifyRisk(files) {
  const paths = files.flatMap(filePaths);
  const flags = [];
  if (paths.some(isRulesFile)) flags.push('rules.md');
  if (paths.some(isWorkflowFile)) flags.push('.github/workflows/');
  const lane = paths.length > 0 && paths.every(isLowRiskFile) ? LOW_RISK_LANE : CORE_LANE;
  return {lane, flags};
}

export function summarizeScope(files) {
  const entries = files.map(file => {
    const filename = filePath(file);
    const additions = Number.isFinite(file?.additions) ? file.additions : 0;
    const deletions = Number.isFinite(file?.deletions) ? file.deletions : 0;
    return {filename, additions, deletions};
  }).filter(file => file.filename);
  const additions = entries.reduce((sum, file) => sum + file.additions, 0);
  const deletions = entries.reduce((sum, file) => sum + file.deletions, 0);
  const names = entries.map(file => file.filename);
  const truncated = names.length > FILE_LIST_LIMIT;
  const listed = truncated ? names.slice(0, FILE_LIST_LIMIT) : names;
  return {
    fileCount: names.length,
    additions,
    deletions,
    listed,
    truncated,
    more: truncated ? names.length - FILE_LIST_LIMIT : 0
  };
}

export function formatFileList(scope) {
  if (!scope.fileCount) return '_No files listed._';
  const lines = scope.listed.map(name => '- `' + name + '`');
  if (scope.truncated) lines.push('- +' + scope.more + ' more');
  return lines.join('\n');
}

export function conflictRadar(currentFiles, otherPulls, currentNumber) {
  const mine = new Set(currentFiles.flatMap(filePaths));
  const overlaps = [];
  for (const pull of otherPulls) {
    if (!pull || pull.number === currentNumber) continue;
    if (!Number.isSafeInteger(pull.number) || pull.number < 1) continue;
    const theirs = (pull.files || []).flatMap(filePaths);
    const shared = [...new Set(theirs.filter(path => mine.has(path)))].sort();
    if (!shared.length) continue;
    overlaps.push({
      number: pull.number,
      title: typeof pull.title === 'string' ? pull.title.replace(/\s+/g, ' ').trim() : '',
      files: shared
    });
  }
  overlaps.sort((a, b) => a.number - b.number);
  return overlaps;
}

export function escapeMarkdownText(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/([\\`*_{}[\]()#+\-.!|])/g, '\\$1')
    .replace(/@/g, '&#64;');
}

export function renderCard({risk, scope, radar, unreadPulls = [], headSha = ''} = {}) {
  const flags = risk.flags.length
    ? risk.flags.map(flag => '`' + flag + '`').join(', ')
    : 'None';
  const overlapLines = radar.map(item => {
    const title = item.title ? ' ' + escapeMarkdownText(item.title) : '';
    const files = item.files.map(path => '`' + path + '`').join(', ');
    return '- #' + item.number + title + ' — ' + files;
  });
  const unread = [...new Set(unreadPulls.filter(number => Number.isSafeInteger(number) && number > 0))]
    .sort((a, b) => a - b);
  let radarBlock;
  if (unread.length) {
    radarBlock = (overlapLines.length ? overlapLines.join('\n') + '\n' : '') +
      '_Incomplete: could not read files for ' + unread.map(number => '#' + number).join(', ') + '._';
  } else {
    radarBlock = overlapLines.length ? overlapLines.join('\n') : 'None';
  }
  const lines = [
    MARKER,
    '### PR triage card',
    '',
    '**Risk lane:** ' + risk.lane,
    '**Flags:** ' + flags,
    '',
    '**Scope:** ' + scope.fileCount + ' file' + (scope.fileCount === 1 ? '' : 's') +
      ', +' + scope.additions + ' / −' + scope.deletions,
    formatFileList(scope),
    '',
    '**Conflict radar:**',
    radarBlock
  ];
  if (typeof headSha === 'string' && /^[0-9a-f]{7,40}$/i.test(headSha)) {
    lines.push('**Snapshot:** `' + headSha + '`');
  }
  lines.push(
    '',
    '_Advisory only. Generated by this pull request\'s workflow from contributor-controlled code. This card never blocks merges and is not independent evidence._'
  );
  return lines.join('\n');
}

export function buildTriageCard({files = [], otherPulls = [], currentNumber, unreadPulls = [], headSha = ''} = {}) {
  const risk = classifyRisk(files);
  const scope = summarizeScope(files);
  const radar = conflictRadar(files, otherPulls, currentNumber);
  return {
    risk, scope, radar, unreadPulls, headSha,
    markdown: renderCard({risk, scope, radar, unreadPulls, headSha})
  };
}

export function findTriageComment(comments) {
  return (comments || []).find(comment =>
    comment && typeof comment.body === 'string' && comment.body.includes(MARKER) &&
    comment.user?.login === 'github-actions[bot]'
  ) || null;
}

function log(message) {
  console.log(message);
}

function writeSummary(markdown) {
  const path = process.env.GITHUB_STEP_SUMMARY;
  if (!path) return;
  try { appendFileSync(path, markdown + '\n'); } catch { /* summary is optional */ }
}

async function github(path, {method = 'GET', token, body} = {}) {
  const response = await fetch('https://api.github.com' + path, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: 'Bearer ' + token,
      'User-Agent': 'VibeCodeUnited-PR-Triage-Card',
      'X-GitHub-Api-Version': apiVersion,
      ...(body ? {'Content-Type': 'application/json'} : {})
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'error',
    signal: AbortSignal.timeout(15000)
  });
  return response;
}

async function readJson(response) {
  const text = await response.text();
  if (!text) return null;
  try { return JSON.parse(text); } catch { return null; }
}

export function nextLink(header) {
  if (!header) return null;
  for (const part of header.split(',')) {
    const match = part.match(/<([^>]+)>;\s*rel="next"/);
    if (!match) continue;
    if (!match[1].startsWith('https://api.github.com/')) {
      throw new Error('Refusing pagination URL outside api.github.com');
    }
    return match[1];
  }
  return null;
}

async function paginate(path, token) {
  const items = [];
  let url = 'https://api.github.com' + path;
  while (url) {
    const response = await fetch(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: 'Bearer ' + token,
        'User-Agent': 'VibeCodeUnited-PR-Triage-Card',
        'X-GitHub-Api-Version': apiVersion
      },
      redirect: 'error',
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) {
      const error = new Error('GitHub API ' + response.status + ' for ' + path);
      error.status = response.status;
      throw error;
    }
    const page = await response.json();
    if (!Array.isArray(page)) throw new Error('Expected a list from ' + path);
    items.push(...page);
    url = nextLink(response.headers.get('link'));
  }
  return items;
}

function permissionDenied(status) {
  return status === 401 || status === 403 || status === 404;
}

export async function runTriage(env = process.env) {
  const token = env.GITHUB_TOKEN || env.GH_TOKEN;
  const repo = env.GITHUB_REPOSITORY;
  if (!token || !repo) {
    log('PR triage card skipped: missing GitHub token or repository.');
    return;
  }
  let event;
  try {
    event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
  } catch {
    log('PR triage card skipped: could not read the pull request event.');
    return;
  }
  const number = event.pull_request?.number;
  if (!Number.isSafeInteger(number) || number < 1) {
    log('PR triage card skipped: this run is not a pull request.');
    return;
  }

  const files = await paginate('/repos/' + repo + '/pulls/' + number + '/files?per_page=100', token);
  const open = await paginate('/repos/' + repo + '/pulls?state=open&per_page=100', token);
  const otherPulls = [];
  const unreadPulls = [];
  for (const pull of open) {
    if (pull.number === number) continue;
    try {
      const pullFiles = await paginate('/repos/' + repo + '/pulls/' + pull.number + '/files?per_page=100', token);
      otherPulls.push({number: pull.number, title: pull.title, files: pullFiles});
    } catch (error) {
      unreadPulls.push(pull.number);
      log('Could not read files for #' + pull.number + ': ' + error.message);
    }
  }

  const headSha = typeof event.pull_request?.head?.sha === 'string' ? event.pull_request.head.sha : '';
  const card = buildTriageCard({files, otherPulls, currentNumber: number, unreadPulls, headSha});
  writeSummary(card.markdown);
  log(card.markdown);

  let comments;
  try {
    comments = await paginate('/repos/' + repo + '/issues/' + number + '/comments?per_page=100', token);
  } catch (error) {
    if (permissionDenied(error.status)) {
      log('Commenting is not permitted (' + error.status + '). Typical for a fork pull request with a read-only token. Skipping the comment.');
      return;
    }
    throw error;
  }

  const existing = findTriageComment(comments);
  const payload = {body: card.markdown};
  const response = existing
    ? await github('/repos/' + repo + '/issues/comments/' + existing.id, {method: 'PATCH', token, body: payload})
    : await github('/repos/' + repo + '/issues/' + number + '/comments', {method: 'POST', token, body: payload});

  if (permissionDenied(response.status)) {
    await response.body?.cancel();
    log('Commenting is not permitted (' + response.status + '). Typical for a fork pull request with a read-only token. Skipping the comment.');
    return;
  }
  if (!response.ok) {
    const detail = await readJson(response);
    log('Could not ' + (existing ? 'update' : 'post') + ' the triage comment (' + response.status + ')' +
      (detail?.message ? ': ' + detail.message : '') + '.');
    return;
  }
  await response.body?.cancel();
  log(existing ? 'Updated the existing triage card comment.' : 'Posted the triage card comment.');
}

const invoked = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invoked) {
  runTriage().catch(error => {
    log('PR triage card skipped: ' + (error?.message || error));
  }).finally(() => {
    process.exit(0);
  });
}
