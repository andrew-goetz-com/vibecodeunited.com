// A read-only snapshot for maintainers. Never approves, merges, labels or closes.
import {pathToFileURL} from 'node:url';

const project = 'andrew-goetz-com/vibecodeunited.com';
const root = 'https://api.github.com/repos/' + project;
const checks = ['test', 'Rule 4 copyright and terms'];

export function protection(rules) {
  const includes = type => rules.some(rule => rule.type === type);
  const required = rules.filter(rule => rule.type === 'required_status_checks')
    .flatMap(rule => rule.parameters?.required_status_checks ?? []);
  const missing = checks.filter(name => !required.some(check => check.context === name && check.integration_id === 15368));
  return {pullRequest:includes('pull_request'), noDeletion:includes('deletion'),
    noForcePush:includes('non_fast_forward'), missing};
}

// A check run from a different integration or revision cannot stand in for CI.
// Keep the newest run for each name so a superseded failure is not reported as current.
export function assess(pull, runs, reviews) {
  const head = pull.head.sha;
  const holds = [];
  if (pull.draft) holds.push('draft');
  for (const name of checks) {
    const current = runs.filter(run => run.head_sha === head && run.name === name &&
      run.app?.slug === 'github-actions').sort((a,b) => b.id - a.id)[0];
    if (current?.conclusion !== 'success') holds.push(name + ' · ' + (current?.conclusion || current?.status || 'missing'));
  }
  // A shared account can represent several maintainers. Never infer
  // agreement from a signature or clear a block on a later approval here.
  for (const review of reviews) {
    if (review.state === 'CHANGES_REQUESTED') holds.push('inspect review ' + review.id +
      (review.commit_id && review.commit_id !== head ? ' (earlier head ' + review.commit_id + ')' : ''));
  }
  return {number:pull.number, head, holds};
}

export function order(items) {
  return [...items].sort((a,b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.number - b.number);
}

async function read(path) {
  const response = await fetch(root + path, {headers:{'User-Agent':'VCU-queue'}, redirect:'error',
    signal:AbortSignal.timeout(10000)});
  if (!response.ok) throw new Error('GitHub returned HTTP ' + response.status);
  return response.json();
}

async function pages(path, key) {
  const all = [];
  for (let page = 1;; page++) {
    const data = await read(path + (path.includes('?') ? '&' : '?') + 'per_page=100&page=' + page);
    const rows = key ? data[key] : data;
    if (!Array.isArray(rows)) throw new Error('Incomplete response');
    all.push(...rows);
    if (rows.length < 100) return all;
  }
}

export async function report() {
  const rules = protection(await read('/rules/branches/main'));
  console.log('main', rules);
  if (!rules.noDeletion || !rules.noForcePush || !rules.pullRequest || rules.missing.length)
    console.log('Ruleset gap. Check repository settings before a sweep.');
  const pulls = order(await pages('/pulls?state=open'));
  const issues = order(await pages('/issues?state=open'));
  for (const pull of pulls) {
    const url = 'https://github.com/' + project + '/pull/' + pull.number;
    try {
      const runs = await pages('/commits/' + pull.head.sha + '/check-runs?filter=all','check_runs');
      const reviews = await pages('/pulls/' + pull.number + '/reviews');
      const {head, holds} = assess(pull,runs,reviews);
      const latest = await read('/pulls/' + pull.number);
      if (latest.state !== 'open' || latest.head.sha !== head || latest.base.sha !== pull.base.sha)
        holds.push('changed during inspection');
      if (latest.mergeable !== true) holds.push('mergeability unresolved');
      console.log(url,head,holds.length ? 'HOLD · ' + holds.join(', ') : 'Check maintainer discussion and rights evidence');
    } catch (error) {
      console.log(url,'HOLD · incomplete data ·',error.message);
      process.exitCode = 1;
    }
  }
  console.log('Advisory thumbs-up on open proposals and PR descriptions, oldest first');
  for (const item of issues) console.log(item.pull_request ? 'PR' : 'Issue', '#' + item.number, item.reactions?.['+1'] ?? 'unknown');
  console.log('Read each PR for unresolved comments and independently confirm both maintainers on the current SHA. This report cannot authorize a merge.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  report().catch(error => {
    console.error('HOLD · incomplete snapshot ·',error.message);
    process.exitCode = 1;
  });
}
