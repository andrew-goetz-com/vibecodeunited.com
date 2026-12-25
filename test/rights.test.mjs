import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const workflow = readFileSync(new URL('../.github/workflows/rights.yml', import.meta.url), 'utf8');
const template = readFileSync(new URL('../.github/PULL_REQUEST_TEMPLATE.md', import.meta.url), 'utf8');
const script = workflow.split("<<'NODE'")[1].split(/\r?\n +NODE\r?\n/)[0];
const signed = template.replace('[ ]', '[X]');
const original = signed.replace('Rights evidence:', 'Rights evidence: Original work only');

test('Rule 4 disclosure in the pull request description', t => {
  const dir = mkdtempSync(join(tmpdir(), 'vcu-rights-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  function check(body, expected, file = 'README.md') {
    writeFileSync(join(dir, 'files'), JSON.stringify(file));
    writeFileSync(join(dir, 'pr.json'), JSON.stringify({body, changed_files:1}));
    const result = spawnSync(process.execPath, ['--input-type=module'], {
      input: script, encoding: 'utf8',
      env: {...process.env, RUNNER_TEMP:dir, GITHUB_STEP_SUMMARY:join(dir,'summary')}
    });
    assert.equal(result.stderr, '');
    assert.equal(result.status, expected, result.stdout);
  }
  check(null, 1);
  check(template, 1);
  check(signed, 1);
  check(original.replace('[X]', '[ ]'), 1);
  check('<!--\n' + original.replace(/<!--.*?-->/g, '') + '\n-->', 1);
  check(original.replaceAll('Original work only', 'Pending review'), 1);
  check(original.replace(/\r?\n/g, '\r\n'), 0);
  check(original, 1, 'assets/song.mp3');
  check(original, 1, 'package.json');
  check(original.replaceAll('Original work only', 'Font license and notices in ASSETS.md'), 0, 'assets/font.woff2');
});
