import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {validate, hold, copilotArgs, processTask, readyCreditTotal} from '../tools/copilot-queue.mjs';

const task = {id:'fix-feed', issue:42, brief:'Test the feed', files:['feed.js', 'test/feed.test.mjs']};
const open = {state:'open', assignees:[]};
const pr = {number:7, headRefName:'other', closingIssuesReferences:[], files:[]};

test('the preview totals only ready tasks with the same limits as dispatch', () => {
  const selected = [task, {id:'docs', credits:45, files:['README.md'], brief:'Improve setup'}];
  const tasks = [...selected, {id:'held', credits:100}];
  const args = selected.map(item => copilotArgs(item, 'usage.json'));
  const limits = args.map(argv => Number(argv[argv.indexOf('--max-ai-credits') + 1]));
  assert.deepEqual(limits, [30, 45]);
  assert.equal(readyCreditTotal(tasks, new Set(['fix-feed', 'docs'])), 75n);
  assert.equal(readyCreditTotal(tasks, new Set()), 0n);
});

test('queue rejects ambiguous, overlapping and unsafe tasks before dispatch', () => {
  const other = {id:'docs', brief:'Update usage', files:['README.md']};
  validate([task, other]);
  for (const patch of [
    {id:'../escape'}, {id:task.id}, {issue:0}, {issue:task.issue}, {brief:' '}, {credits:1},
    {files:[]}, {files:['../a.js']}, {files:['data/forum.db']}, {files:['FEED.js']}
  ]) assert.throws(() => validate([task, {...other, ...patch}]));
});

test('hold respects assignments, closed issues and competing PRs', () => {
  assert.equal(hold(task, open, [pr]), undefined);
  for (const patch of [{state:'closed'}, {assignees:[{login:'builder'}]}, {pull_request:{}}])
    assert.ok(hold(task, {...open, ...patch}, []));
  for (const patch of [
    {headRefName:'copilot/fix-feed'}, {closingIssuesReferences:[{number:42}]}, {files:[{path:'FEED.js'}]},
    {changedFiles:5, files:[]}
  ]) assert.match(hold(task, open, [{...pr, ...patch}]), /#7/);
});

test('brief remains a single prompt argument and shell access stays denied', () => {
  const brief = 'Keep "quotes" & spaces\n--allow-all-tools $(echo example)';
  const args = copilotArgs({...task, brief}, 'run folder/usage.json');
  assert.ok(args[args.indexOf('--prompt') + 1].endsWith(brief));
  assert.ok(!args.includes('--allow-all-tools'));
  assert.equal(args[args.indexOf('--deny-tool') + 1], 'shell');
  assert.ok(args.includes('run folder/usage.json'));
  for (const path of task.files) assert.ok(args.includes('write(' + path + ')'));
});

function sandbox(t) {
  const dir = mkdtempSync(join(tmpdir(), 'vcu-queue-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  return join(dir, 'runs');
}

test('plan and held runs only read GitHub metadata and create no state', t => {
  const root = sandbox(t);
  let issue = open;
  const readOnly = (bin, args) => {
    assert.equal(bin, 'gh');
    return JSON.stringify(args[0] === 'api' ? issue : []);
  };
  assert.equal(processTask(task, root, false, readOnly), 'ready');
  issue = {...open, assignees:[{login:'builder'}]};
  assert.match(processTask(task, root, true, readOnly), /^held/);
  assert.equal(existsSync(root), false);
});

function fake(changes) {
  let dispatched = false;
  return (bin, args, cwd, interactive) => {
    if (bin === 'gh') return JSON.stringify(args[0] === 'api' ? open : []);
    if (interactive) {
      assert.equal(dispatched, false);
      assert.ok(args.includes('--prompt'));
      dispatched = true;
      if (changes instanceof Error) throw changes;
      return;
    }
    assert.equal(bin, 'git');
    if (args[0] === 'rev-parse') return 'abc123\n';
    if (args[0] === 'status') return dispatched ? changes : '';
    assert.ok(['clone','config','switch','add','diff'].some(command => args.includes(command)));
  };
}

const result = root => JSON.parse(readFileSync(join(root, task.id, 'result.json'), 'utf8'));
const noRetry = () => assert.fail('existing task was dispatched twice');

test('modified and new files are recorded for review and skipped on resume', t => {
  const root = sandbox(t);
  const changes = ' M feed.js\0?? test/feed.test.mjs\0';
  assert.match(processTask(task, root, true, fake(changes)), /^needs review/);
  assert.deepEqual(result(root).changed, task.files);
  assert.equal(processTask(task, root, true, noRetry), 'skipped: needs review');
});

test('empty, out-of-scope and failed runs are checkpointed without automatic retries', t => {
  for (const [output, error] of [
    ['', /No changes/], [' M feed.js\0?? extra.js\0', /Unexpected file/], [new Error('offline'), /offline/]
  ]) {
    const root = sandbox(t);
    assert.throws(() => processTask(task, root, true, fake(output)), error);
    assert.equal(result(root).state, 'failed');
    assert.equal(processTask(task, root, true, noRetry), 'skipped: failed');
  }
  const root = sandbox(t);
  mkdirSync(join(root, task.id), {recursive:true});
  assert.match(processTask(task, root, true, noRetry), /interrupted/);
});
