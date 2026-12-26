import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp, writeFile, mkdir, symlink, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseBuildLog, readBuildLogs, searchBuildLogs, renderBuildLogs} from '../build-logs.mjs';
import {makeServer} from '../server.mjs';

const receipt = (title='Example <receipt>',more='') => `---
title: ${title}
date: 2026-12-25
contributors:
  - name: Example collaborator
    kind: human
  - name: Example assistant
    kind: agent
tools: [HTML, "Tools, Inc.", 'One, Two', CSS]
${more}
---

## What worked
Verified a responsive workflow.
`;
const name='2026-12-25-example.md';

test('receipts preserve actual metadata without guessing missing data; search includes workflow and tools', () => {
  const log=parseBuildLog(name,receipt());
  assert.equal(log.title,'Example <receipt>');
  assert.deepEqual(log.counts,{human:1,agent:1});
  assert.deepEqual(log.tools,['HTML','Tools, Inc.','One, Two','CSS']);
  assert.equal(log.time,'');
  assert.equal(log.cost,'');
  assert.equal(searchBuildLogs([log],'CSS RESPONSIVE').length,1);
  assert.equal(searchBuildLogs([log],'unrecorded tool').length,0);
  assert.equal(parseBuildLog('2026-12-24-example.md',receipt()),null);
  assert.equal(parseBuildLog('../package.json',receipt()),null);
  assert.equal(parseBuildLog(name,'---\ntitle: incomplete\n---\n'),null);
  const result=renderBuildLogs([log]);
  assert.match(result,/Example &lt;receipt&gt;/);
  assert.match(result,/1 human · 1 AI agent/);
  assert.equal((result.match(/Not recorded/g)||[]).length,2);
  assert.doesNotMatch(result,/Example collaborator|Example assistant|Verified a responsive workflow/);
  assert.match(result,/blob\/main\/builds\/2026-12-25-example\.md/);
});

test('invalid URLs and hostile markup remain non-executable; actual reported time and cost are shown', () => {
  const log=parseBuildLog(name,receipt('<script>not executable</script>', 'link: javascript:alert(1)\nsource: https://example.test/repo?x=1&y=2\ntime: "2 hours"\ncost: "$0 measured"'));
  const page=renderBuildLogs([log],'\" onfocus=alert(1) <img>');
  assert.doesNotMatch(page,/<script|<img>(?!$)|href="javascript:|value="" onfocus/);
  assert.match(page,/value="&quot; onfocus=alert\(1\) &lt;img&gt;"/);
  assert.match(page,/https:\/\/example\.test\/repo\?x=1&amp;y=2/);
  assert.match(page,/<dd>2 hours<\/dd>/);
  assert.match(page,/<dd>\$0 measured<\/dd>/);
});

test('index reads direct regular files in the documented public receipt format only', async t => {
  const root=await mkdtemp(join(tmpdir(),'vcu-build-logs-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const directory=join(root,'builds');
  await mkdir(directory);
  await writeFile(join(directory,name),receipt());
  await writeFile(join(directory,'not-a-receipt.md'),receipt('ignored filename'));
  await writeFile(join(directory,'2026-12-25-invalid.md'),'invalid front matter');
  await mkdir(join(directory,'nested'));
  await writeFile(join(directory,'nested','2026-12-25-nested.md'),receipt('ignored nested'));
  await writeFile(join(root,'outside.md'),receipt('ignored outside'));
  const link=join(directory,'2026-12-25-link.md');
  try {
    await symlink(join(root,'outside.md'),link);
  } catch (error) {
    // Standard Windows accounts may lack permission for file symlinks.
    // A directory junction still exercises the non-regular entry filter.
    if (process.platform!=='win32' || error.code!=='EPERM') throw error;
    const outside=join(root,'outside');
    await mkdir(outside);
    await symlink(outside,link,'junction');
    t.diagnostic('File symlink unavailable, used a Windows junction instead');
  }
  const logs=await readBuildLogs(pathToFileURL(directory+'/'));
  assert.deepEqual(logs.map(log=>log.filename),[name]);
});

test('the actual site serves a searchable receipt index without opening repository paths', async t => {
  const server=makeServer({dbPath:':memory:'}).listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const base='http://127.0.0.1:'+server.address().port;
  const response=await fetch(base+'/build-logs');
  assert.equal(response.status,200);
  assert.match(response.headers.get('content-type'),/^text\/html/);
  const page=await response.text();
  assert.match(page,/<h1>Build receipts<\/h1>/);
  assert.match(page,/2026-12-25-vibecodeunited\.md/);
  assert.match(page,/WebGL/);
  assert.match(page,/form class="receipt-search" action="\/build-logs" method="get"/);
  const match=await (await fetch(base+'/build-logs?q=WEBGL+Railway')).text();
  assert.match(match,/2026-12-25-vibecodeunited\.md/);
  const noMatch=await (await fetch(base+'/build-logs?q=nonexistent-fixture-48291')).text();
  assert.match(noMatch,/No receipts match this search/);
  assert.doesNotMatch(noMatch,/class="receipt"/);
  const head=await fetch(base+'/build-logs',{method:'HEAD'});
  assert.equal(head.status,200);
  assert.ok(Number(head.headers.get('content-length'))>0);
  assert.equal(await head.text(),'');
  assert.match((await fetch(base+'/build-logs.css')).headers.get('content-type'),/^text\/css/);
  assert.equal((await fetch(base+'/build-logs',{method:'POST'})).status,405);
  for(const path of ['/build-logs.mjs','/builds/2026-12-25-vibecodeunited.md','/package.json','/README.md','/build-logs/../AGENTS.md']) {
    assert.equal((await fetch(base+path)).status,404,path);
  }
  assert.match(await (await fetch(base+'/lights')).text(),/href="\/build-logs"/);
});

test('a catalog read failure returns an unavailable response, not an empty success', async t => {
  const server=makeServer({dbPath:':memory:',buildLogIndex:async()=>{throw Error('fixture read failure')}}).listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const response=await fetch('http://127.0.0.1:'+server.address().port+'/build-logs');
  assert.equal(response.status,500);
  assert.equal(await response.text(),'Build receipts unavailable');
});
