// Local VCU maintainer tool. A trusted, local brief sets the scope, never issue text.
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createInterface} from 'node:readline/promises';

const repo = 'andrew-goetz-com/vibecodeunited.com';
const defaultCredits = 30;
const read = path => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
const save = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + '\n');

export function readyCreditTotal(tasks, readyIds) {
  return tasks.reduce((total, task) => readyIds.has(task.id)
    ? total + BigInt(task.credits ?? defaultCredits) : total, 0n);
}

export function validate(tasks) {
  if (!Array.isArray(tasks)) throw Error('Expected an array of tasks');
  const keys = new Set(), paths = new Set(), issues = new Set();
  for (const item of tasks) {
    const {id, issue, brief, files, credits = defaultCredits} = item;
    if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(id) || keys.has(id))
      throw Error('Each task needs a unique lowercase id using letters, digits and hyphens');
    keys.add(id);
    if (issue !== undefined) {
      if (!Number.isSafeInteger(issue) || issue < 1 || issues.has(issue)) throw Error(id + ': invalid or repeated issue');
      issues.add(issue);
    }
    if (typeof brief !== 'string' || !brief.trim() || !Array.isArray(files) || !files.length)
      throw Error(id + ': supply a local brief and exact file paths');
    if (!Number.isSafeInteger(credits) || credits < 30) throw Error(id + ': Copilot CLI requires at least 30 credits for the session limit');
    for (const file of files) {
      if (typeof file !== 'string' || !/^(?:[\w-]+\/)*[\w-]+(?:\.[\w-]+)+$/.test(file)
          || /^(?:data|node_modules)\//i.test(file) || paths.has(file.toLowerCase()))
        throw Error(id + ': unsafe or overlapping file path');
      paths.add(file.toLowerCase());
    }
  }
}

export function hold(task, issue, pulls) {
  if (task.issue && (issue?.state !== 'open' || issue.pull_request || issue.assignees?.length))
    return 'issue is closed, assigned or a pull request';
  const paths = new Set(task.files.map(file => file.toLowerCase()));
  for (const pr of pulls) {
    if (pr.changedFiles > pr.files.length) return 'incomplete file list for PR #' + pr.number;
    if (pr.headRefName.toLowerCase() === 'copilot/' + task.id ||
        (task.issue && pr.closingIssuesReferences.some(ref => ref.number === task.issue)) ||
        pr.files.some(f => paths.has(f.path.toLowerCase()))) return 'overlap with PR #' + pr.number;
  }
}

export function copilotArgs(task, usage) {
  return [
    '--no-auto-update', '--disable-builtin-mcps', '--disallow-temp-dir', '--no-ask-user',
    '--max-ai-credits', String(task.credits ?? defaultCredits), '--name', 'VCU ' + task.id,
    '--usage-output-file', usage, '--deny-tool', 'shell',
    '--allow-tool', ...task.files.map(file => 'write(' + file + ')'),
    '--available-tools', 'view', 'grep', 'glob', 'edit', 'create', 'apply_patch',
    '--prompt', ['VibeCodeUnited ' + (task.issue ? '#' + task.issue : task.id),
      'Files in scope: ' + task.files.join(', '), task.brief].join('\n')
  ];
}

function command(bin, args, cwd, interactive = false) {
  const result = spawnSync(bin, args, {
    cwd, shell: false, encoding: 'utf8', windowsHide: true,
    stdio: interactive ? 'inherit' : ['ignore', 'pipe', 'pipe'],
    timeout: interactive ? 30 * 60_000 : 90_000, maxBuffer: 8 * 1024 * 1024
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error(bin + ' failed (' + result.status + '). ' + (result.stderr || '').slice(-500));
  return result.stdout;
}

// Keep the checkout even on interrupted or failed runs. Never retry an uncertain dispatch.
export function processTask(task, root, run, exec = command) {
  const dir = join(root, task.id), record = join(dir, 'result.json');
  if (existsSync(dir)) return 'skipped: ' + (existsSync(record) ? read(record).state : 'inspect interrupted run');
  const issue = task.issue && JSON.parse(exec('gh', ['api', 'repos/' + repo + '/issues/' + task.issue]));
  const prs = JSON.parse(exec('gh', ['pr', 'list', '-R', repo, '--limit', '1000', '--json',
    'number,headRefName,closingIssuesReferences,changedFiles,files']));
  if (prs.length >= 1000) return 'held: PR list may be incomplete';
  const reason = hold(task, issue, prs);
  if (reason) return 'held: ' + reason;
  if (!run) return 'ready';
  mkdirSync(root, {recursive:true});
  mkdirSync(dir);
  const checkout = join(dir, 'repo'), usage = join(dir, 'usage.json');
  const report = {id:task.id, issue:task.issue, files:task.files, state:'started', started:new Date().toISOString()};
  save(record, report);
  try {
    exec('git', ['-c', 'core.autocrlf=false', 'clone', '--depth=1', '--single-branch', '--branch', 'main',
      'https://github.com/' + repo + '.git', checkout], dir);
    const git = (...args) => exec('git', args, checkout);
    git('config', '--local', 'core.autocrlf', 'false');
    git('switch', '-c', 'copilot/' + task.id);
    report.base = git('rev-parse', 'HEAD').trim();
    save(record, report);
    exec(process.env.VCU_COPILOT_BIN || 'copilot', copilotArgs(task, usage), checkout, true);
    if (git('rev-parse', 'HEAD').trim() !== report.base) throw Error('Unexpected commit. Inspect checkout');
    const changes = git('status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames', '--ignored');
    const entries = changes.split('\0').filter(Boolean);
    report.changed = entries.map(entry => entry.slice(3));
    if (!report.changed.length) throw Error('No changes produced');
    if (report.changed.some(path => !task.files.includes(path))) throw Error('Unexpected file changes. Inspect checkout');
    const added = entries.filter(entry => entry.startsWith('?? ')).map(entry => entry.slice(3));
    if (added.length) git('add', '--intent-to-add', '--', ...added);
    git('diff', '--check', 'HEAD');
    report.state = 'needs review';
    return report.state + ' in ' + checkout;
  } catch (error) {
    report.state = 'failed';
    throw error;
  } finally {
    report.finished = new Date().toISOString();
    save(record, report);
  }
}

async function add(file, root) {
  const input = createInterface({input: process.stdin, output: process.stdout});
  try {
    const id = (await input.question('Short task ID (e.g. feed-tests): ')).trim();
    const issue = (await input.question('GitHub issue number, or Enter to skip: ')).trim();
    const brief = (await input.question('Describe the change and how to check it: ')).trim();
    const files = (await input.question('Files to edit, separated by commas: ')).split(',').map(f => f.trim());
    const tasks = existsSync(file) ? read(file) : [];
    tasks.push({id, issue: issue ? Number(issue) : undefined, brief, files});
    validate(tasks);
    if (existsSync(join(root, id))) throw Error('This task ID already has a run');
    save(file, tasks);
    console.log(id, 'added. Preview the queue before running.');
  } finally { input.close(); }
}

async function main([mode, file, ...ids]) {
  if (!file || !['add','plan','run','status'].includes(mode))
    throw Error('Usage: node tools/copilot-queue.mjs add|plan|run|status QUEUE.json [task-id ...]');
  const root = resolve(process.env.VCU_COPILOT_RUNS || file + '.runs');
  if (mode === 'add') return add(file, root);
  const tasks = read(file);
  validate(tasks);
  if (ids.some(id => !tasks.some(task => task.id === id))) throw Error('Unknown task id');
  const readyIds = new Set();
  for (const task of tasks) {
    if (ids.length && !ids.includes(task.id)) continue;
    try {
      const dir = join(root, task.id), record = join(dir, 'result.json');
      if (mode === 'status') {
        const result = existsSync(record) ? read(record) : null;
        console.log(task.id, result?.state ?? (existsSync(dir) ? 'inspect interrupted run' : 'pending'), result?.changed?.join(', ') ?? '');
      } else {
        const state = processTask(task, root, mode === 'run');
        console.log(task.id, state);
        if (mode === 'plan' && state === 'ready') readyIds.add(task.id);
      }
    } catch (error) {
      console.error(task.id, error.message);
      process.exitCode = 1;
    }
  }
  if (mode === 'plan') {
    console.log('Session limits for ready tasks total ' +
      readyCreditTotal(tasks, readyIds).toString() +
      ' AI credits. Actual usage may vary.');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { await main(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
