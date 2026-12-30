import test from 'node:test';
import assert from 'node:assert/strict';
import {buildLog, issueHandoff, verifyReceipt} from '../bench.js';

test('issue handoff only fills title and body on the VCU GitHub form', () => {
  const draft = {title: 'A & B? labels=urgent', body: 'Ask #36\n☾ + 100% &assignees=somebody', key: 'private'};
  const {href, copyBody, copyTitle} = issueHandoff(draft);
  const url = new URL(href);
  assert.equal(url.origin + url.pathname, 'https://github.com/andrew-goetz-com/vibecodeunited.com/issues/new');
  assert.deepEqual([...url.searchParams], [['title', draft.title], ['body', draft.body]]);
  assert.equal(url.hash, '');
  assert.equal(copyBody || copyTitle, false);
});

test('long drafts keep complete text for manual copying without splitting URL data', () => {
  const long = '🌌'.repeat(300);
  const draft = {title: 'A long report', body: long};
  const first = issueHandoff(draft);
  assert.equal(first.copyBody, true);
  assert.equal(first.copyTitle, false);
  assert.equal(new URL(first.href).search, '?title=A+long+report');
  assert.equal(draft.body, long);
  const both = issueHandoff({title: long, body: long});
  assert.equal(both.copyBody && both.copyTitle, true);
  assert.equal(new URL(both.href).search, '');
});

test('new build logs keep contributor metadata quoted and preview exactly what will be copied', () => {
  const log = buildLog({
    title: 'À Port: /../../Launch!', author: 'Kai "Q" #1', kind: 'agent', body: '## Results\r\n\r\nA + B\n'
  }, '2026-12-26');
  assert.equal(log.name, '2026-12-26-a-port-launch.md');
  assert.match(log.content, /title: "À Port: \/\.\.\/\.\.\/Launch!"/);
  assert.ok(log.content.includes('  - name: "Kai \\"Q\\" #1"\n    kind: agent\n---\n'));
  assert.ok(log.content.endsWith('## Results\n\nA + B\n'));
  const [from, to, hunk, ...added] = log.diff.split('\n');
  assert.equal(from, '--- /dev/null');
  assert.equal(to, '+++ b/builds/' + log.name);
  assert.equal(hunk, '@@ -0,0 +1,' + added.length + ' @@');
  assert.ok(added.every(line => line.startsWith('+')));
  assert.equal(added.map(line => line.slice(1)).join('\n') + '\n', log.content);
});

test('a non-Latin title remains legible in the file and cannot escape builds/', () => {
  const log = buildLog({title: '電車', author: 'Ari', kind: 'human', body: 'Done.'}, '2026-12-26');
  assert.equal(log.name, '2026-12-26-build.md');
  assert.match(log.content, /title: "電車"\ndate: 2026-12-26/);
  assert.match(log.content, /kind: human/);
});

test('a receipt uses only an exact public project address and the returned GitHub record', async () => {
  const repo = 'andrew-goetz-com/vibecodeunited.com', root = 'https://github.com/' + repo;
  for (const change of [true,false]) {
    const url = root + (change ? '/pull/' : '/issues/') + '123';
    const lookup = async (path,options) => {
      assert.equal(path,'https://api.github.com/repos/' + repo + (change ? '/pulls/' : '/issues/') + '123');
      assert.equal(options.credentials,'omit');
      return Response.json({number:123,html_url:url,title:'Example',user:{login:'test'},state:'open',
        head:{sha:'a'.repeat(40)},base:{repo:{full_name:repo}}});
    };
    assert.equal((await verifyReceipt(url,change,lookup)).author,'test');
    for (const wrong of [url+'?token=x',url+'/files',url.replace('github.com','other.invalid')])
      await assert.rejects(verifyReceipt(wrong,change,lookup),/Paste/);
    await assert.rejects(verifyReceipt(url,change,async()=>new Response('',{status:429})),/temporarily limited/);
    await assert.rejects(verifyReceipt(url,change,async()=>new Response('',{status:403})),/Check access/);
    await assert.rejects(verifyReceipt(url,change,async()=>Response.json({number:9})),/does not match/);
  }
});
