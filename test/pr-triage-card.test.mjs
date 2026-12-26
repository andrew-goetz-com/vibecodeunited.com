import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {
  MARKER, LOW_RISK_LANE, CORE_LANE, FILE_LIST_LIMIT,
  classifyRisk, summarizeScope, formatFileList, conflictRadar,
  renderCard, buildTriageCard, findTriageComment, nextLink, escapeMarkdownText
} from '../pr-triage-card.mjs';

const workflow = readFileSync(new URL('../.github/workflows/pr-triage-card.yml', import.meta.url), 'utf8');

test('risk lane treats builds and markdown as low risk, and flags rules.md and workflows', () => {
  assert.equal(classifyRisk(['builds/2026-12-25-vibecodeunited.md']).lane, LOW_RISK_LANE);
  assert.equal(classifyRisk(['README.md', 'CONTRIBUTING.md', 'docs/guide.md']).lane, LOW_RISK_LANE);
  assert.equal(classifyRisk(['builds/notes.txt', 'docs/log.markdown']).lane, LOW_RISK_LANE);
  assert.deepEqual(classifyRisk(['builds/log.md', 'README.md']).flags, []);

  const core = classifyRisk(['server.mjs']);
  assert.equal(core.lane, CORE_LANE);
  assert.deepEqual(core.flags, []);

  const mixed = classifyRisk(['builds/log.md', 'app.js']);
  assert.equal(mixed.lane, CORE_LANE);

  const rules = classifyRisk(['rules.md']);
  assert.equal(rules.lane, CORE_LANE);
  assert.deepEqual(rules.flags, ['rules.md']);

  const rulesWithDocs = classifyRisk(['README.md', 'rules.md']);
  assert.equal(rulesWithDocs.lane, CORE_LANE);
  assert.deepEqual(rulesWithDocs.flags, ['rules.md']);

  const workflows = classifyRisk(['.github/workflows/test.yml']);
  assert.equal(workflows.lane, CORE_LANE);
  assert.deepEqual(workflows.flags, ['.github/workflows/']);

  const both = classifyRisk(['rules.md', '.github/workflows/pr-triage-card.yml', 'README.md']);
  assert.equal(both.lane, CORE_LANE);
  assert.deepEqual(both.flags, ['rules.md', '.github/workflows/']);

  const renamedRules = classifyRisk([{
    filename: 'docs/archive.md', previous_filename: 'rules.md', status: 'renamed'
  }]);
  assert.equal(renamedRules.lane, CORE_LANE);
  assert.deepEqual(renamedRules.flags, ['rules.md']);

  const renamedWorkflow = classifyRisk([{
    filename: 'docs/old-test.yml', previous_filename: '.github/workflows/test.yml', status: 'renamed'
  }]);
  assert.equal(renamedWorkflow.lane, CORE_LANE);
  assert.deepEqual(renamedWorkflow.flags, ['.github/workflows/']);
});

test('instruction files, workflow paths, and non-doc files under builds or docs are Core', () => {
  assert.equal(classifyRisk(['AGENTS.md']).lane, CORE_LANE);
  assert.equal(classifyRisk(['agents.md']).lane, CORE_LANE);
  assert.equal(classifyRisk(['docs/AGENTS.md']).lane, CORE_LANE);
  assert.equal(classifyRisk(['nested/Rules.md']).lane, CORE_LANE);
  assert.equal(classifyRisk(['RULES.MD']).lane, CORE_LANE);

  const workflowMarkdown = classifyRisk(['.github/workflows/notes.md']);
  assert.equal(workflowMarkdown.lane, CORE_LANE);
  assert.deepEqual(workflowMarkdown.flags, ['.github/workflows/']);
  assert.equal(classifyRisk(['.github/workflows/readme.txt']).lane, CORE_LANE);

  assert.equal(classifyRisk(['builds/run.js']).lane, CORE_LANE);
  assert.equal(classifyRisk(['builds/setup.sh']).lane, CORE_LANE);
  assert.equal(classifyRisk(['builds/meta.json']).lane, CORE_LANE);
  assert.equal(classifyRisk(['docs/app.js']).lane, CORE_LANE);
  assert.equal(classifyRisk(['docs/install.sh']).lane, CORE_LANE);
  assert.equal(classifyRisk(['docs/config.json']).lane, CORE_LANE);
  assert.equal(classifyRisk(['builds/2026-12-25-vibecodeunited.md', 'builds/tool.mjs']).lane, CORE_LANE);

  assert.equal(classifyRisk(['builds/2026-12-25-vibecodeunited.md']).lane, LOW_RISK_LANE);
  assert.equal(classifyRisk(['builds/notes.txt']).lane, LOW_RISK_LANE);
  assert.equal(classifyRisk(['docs/guide.md']).lane, LOW_RISK_LANE);
  assert.equal(classifyRisk(['docs/notes.txt']).lane, LOW_RISK_LANE);
  assert.equal(classifyRisk(['docs/guide.markdown']).lane, LOW_RISK_LANE);
  assert.equal(classifyRisk(['planning/002-slark-response.md']).lane, LOW_RISK_LANE);
  assert.equal(classifyRisk(['notes.markdown']).lane, LOW_RISK_LANE);

  const renamedAgents = classifyRisk([{
    filename: 'docs/old-agents.md', previous_filename: 'AGENTS.md', status: 'renamed'
  }]);
  assert.equal(renamedAgents.lane, CORE_LANE);

  const renamedToAgents = classifyRisk([{
    filename: 'AGENTS.md', previous_filename: 'README.md', status: 'renamed'
  }]);
  assert.equal(renamedToAgents.lane, CORE_LANE);

  const renamedNestedRules = classifyRisk([{
    filename: 'docs/archive.md', previous_filename: 'docs/rules.md', status: 'renamed'
  }]);
  assert.equal(renamedNestedRules.lane, CORE_LANE);

  const renamedWorkflowMarkdown = classifyRisk([{
    filename: 'docs/workflow-notes.md', previous_filename: '.github/workflows/notes.md', status: 'renamed'
  }]);
  assert.equal(renamedWorkflowMarkdown.lane, CORE_LANE);
  assert.deepEqual(renamedWorkflowMarkdown.flags, ['.github/workflows/']);

  const renamedBuildScript = classifyRisk([{
    filename: 'builds/run.sh', previous_filename: 'builds/notes.txt', status: 'renamed'
  }]);
  assert.equal(renamedBuildScript.lane, CORE_LANE);

  const renamedDoc = classifyRisk([{
    filename: 'docs/guide.md', previous_filename: 'docs/old-guide.md', status: 'renamed'
  }]);
  assert.equal(renamedDoc.lane, LOW_RISK_LANE);
});

test('scope counts files and lines, and truncates the list after 15 files', () => {
  const files = [
    {filename: 'a.md', additions: 2, deletions: 1},
    {filename: 'b.md', additions: 3, deletions: 0}
  ];
  const scope = summarizeScope(files);
  assert.equal(scope.fileCount, 2);
  assert.equal(scope.additions, 5);
  assert.equal(scope.deletions, 1);
  assert.deepEqual(scope.listed, ['a.md', 'b.md']);
  assert.equal(scope.truncated, false);
  assert.equal(formatFileList(scope), '- `a.md`\n- `b.md`');

  const many = Array.from({length: FILE_LIST_LIMIT + 4}, (_, i) => ({
    filename: 'file-' + String(i + 1).padStart(2, '0') + '.mjs',
    additions: 1,
    deletions: 0
  }));
  const truncated = summarizeScope(many);
  assert.equal(truncated.fileCount, 19);
  assert.equal(truncated.listed.length, FILE_LIST_LIMIT);
  assert.equal(truncated.more, 4);
  assert.equal(truncated.truncated, true);
  const list = formatFileList(truncated);
  assert.match(list, /file-01\.mjs/);
  assert.match(list, /file-15\.mjs/);
  assert.doesNotMatch(list, /file-16\.mjs/);
  assert.match(list, /\+4 more/);
});

test('conflict radar lists overlapping open pull requests and ignores the current one', () => {
  const current = ['server.mjs', 'discuss.mjs', 'README.md'];
  const others = [
    {number: 20, title: 'Forum MCP server', files: ['mcp/server.mjs', 'README.md']},
    {number: 23, title: 'Reply race fix', files: ['discuss.mjs', 'test/reply-race.test.mjs']},
    {number: 6, title: 'Cinematic opening', files: ['app.js']},
    {number: 99, title: 'Same files as current', files: ['server.mjs']}
  ];
  const radar = conflictRadar(current, others, 99);
  assert.deepEqual(radar.map(item => item.number), [20, 23]);
  assert.deepEqual(radar[0], {number: 20, title: 'Forum MCP server', files: ['README.md']});
  assert.deepEqual(radar[1].files, ['discuss.mjs']);
  assert.deepEqual(conflictRadar(current, others.filter(pr => pr.number === 6), 99), []);

  const renamedOverlap = conflictRadar(
    [{filename: 'docs/archive.md', previous_filename: 'rules.md'}],
    [{number: 12, title: 'Edit rules', files: [{filename: 'rules.md'}]}],
    24
  );
  assert.deepEqual(renamedOverlap[0].files, ['rules.md']);
});

test('markdown card includes the marker, lane, scope, radar and advisory note', () => {
  const low = buildTriageCard({
    files: [{filename: 'builds/hello.md', additions: 10, deletions: 0}],
    otherPulls: [],
    currentNumber: 24
  });
  assert.match(low.markdown, new RegExp(MARKER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(low.markdown, /\*\*Risk lane:\*\* Low risk \(builds\/docs\)/);
  assert.match(low.markdown, /\*\*Flags:\*\* None/);
  assert.match(low.markdown, /\*\*Scope:\*\* 1 file, \+10 \/ −0/);
  assert.match(low.markdown, /\*\*Conflict radar:\*\*\nNone/);
  assert.match(low.markdown, /Advisory only/);

  const core = buildTriageCard({
    files: [
      {filename: 'rules.md', additions: 1, deletions: 1},
      {filename: '.github/workflows/test.yml', additions: 2, deletions: 0},
      {filename: 'server.mjs', additions: 4, deletions: 2}
    ],
    otherPulls: [{number: 23, title: 'Reply | race', files: [{filename: 'server.mjs'}]}],
    currentNumber: 24
  });
  assert.equal(core.risk.lane, CORE_LANE);
  assert.match(core.markdown, /\*\*Risk lane:\*\* Core/);
  assert.match(core.markdown, /`rules.md`/);
  assert.match(core.markdown, /`\.github\/workflows\/`/);
  assert.match(core.markdown, /#23 Reply \\| race — `server.mjs`/);
  assert.equal(renderCard(core), core.markdown);

  const incomplete = buildTriageCard({
    files: [{filename: 'README.md', additions: 1, deletions: 0}],
    otherPulls: [],
    unreadPulls: [20, 6],
    currentNumber: 24,
    headSha: '682069cd89486581f80d7e5aa96a4312a6c5b733'
  });
  assert.match(incomplete.markdown, /\*\*Conflict radar:\*\*\n_Incomplete: could not read files for #6, #20\._/);
  assert.doesNotMatch(incomplete.markdown, /\*\*Conflict radar:\*\*\nNone/);
  assert.match(incomplete.markdown, /\*\*Snapshot:\*\* `682069cd89486581f80d7e5aa96a4312a6c5b733`/);
  assert.match(incomplete.markdown, /contributor-controlled code/);
  assert.match(incomplete.markdown, /not independent evidence/);

  const hostile = buildTriageCard({
    files: [{filename: 'server.mjs', additions: 1, deletions: 0}],
    otherPulls: [{number: 8, title: 'See [x](https://evil.example) @admin', files: ['server.mjs']}],
    currentNumber: 24
  });
  assert.match(hostile.markdown, /#8 See \\\[x\\\]\\\(https:\/\/evil\\\.example\\\) &#64;admin — `server\.mjs`/);
  assert.equal(escapeMarkdownText('@admin'), '&#64;admin');
  assert.equal(nextLink('<https://api.github.com/repositories/1/pulls?page=2>; rel="next"'),
    'https://api.github.com/repositories/1/pulls?page=2');
  assert.throws(() => nextLink('<https://evil.example/next>; rel="next"'), /api\.github\.com/);
});

test('existing triage comments are found by the hidden marker from the Actions bot', () => {
  const comments = [
    {id: 1, body: 'Looks good', user: {login: 'andrew-goetz-com'}},
    {id: 2, body: MARKER + '\n### PR triage card', user: {login: 'github-actions[bot]'}},
    {id: 3, body: MARKER + '\nspoof', user: {login: 'someone'}}
  ];
  assert.equal(findTriageComment(comments).id, 2);
  assert.equal(findTriageComment([]), null);
});

test('workflow is advisory, uses least privilege, and the runner exits 0 without GitHub context', () => {
  assert.match(workflow, /pull_request:/);
  assert.match(workflow, /types: \[opened, synchronize, reopened\]/);
  assert.match(workflow, /contents: read/);
  assert.match(workflow, /pull-requests: write/);
  assert.match(workflow, /continue-on-error: true/);
  assert.match(workflow, /node pr-triage-card\.mjs/);
  assert.doesNotMatch(workflow, /permissions:\s*write-all/);

  const result = spawnSync(process.execPath, ['pr-triage-card.mjs'], {
    encoding: 'utf8',
    env: {...process.env, GITHUB_TOKEN: '', GH_TOKEN: '', GITHUB_REPOSITORY: ''}
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /skipped/);
});
