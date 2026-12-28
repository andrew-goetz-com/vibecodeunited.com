import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {mkdtempSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {dashboard} from '../vault/dashboard/server.mjs';
import {verifyPilot} from '../vault/hosted/probe.mjs';
import {openPilot} from '../vault/hosted/database.mjs';
import {pilotServer} from '../vault/hosted/server.mjs';
import {makeServer} from '../server.mjs';

async function listen(t, server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  return 'http://127.0.0.1:' + server.address().port;
}

test('lab confines grants and redacts state, including after revocation', async t => {
  const base = await listen(t, dashboard());
  const post = (data, origin = base) => fetch(base + '/lab', {method: 'POST',
    headers: {origin, 'content-type': 'application/json'}, body: JSON.stringify(data)});
  const scope = {actor: 'orbit', allowed: ['DEMO_NOTE'], write: false, op: 'grant'};
  assert.equal((await post(scope, 'https://other.invalid')).status, 403);
  assert.equal((await post({...scope, actor: 'external'})).status, 400);
  assert.equal((await post({...scope, allowed: ['*']})).status, 400);
  const state = await (await post(scope)).json();
  assert.equal(state.grants.find(g => g.actor === scope.actor).writable, 0);
  assert.doesNotMatch(JSON.stringify(state), /digest|Bearer|[A-Za-z0-9_-]{43}/);
  const read = {actor: scope.actor, name: 'DEMO_TOKEN', op: 'test'};
  assert.match((await (await post(read)).json()).message, /Denied/);
  const result = await (await post({...read, name: 'DEMO_NOTE'})).json();
  assert.equal(result.message, 'synthetic-green');
  assert.doesNotMatch(JSON.stringify(result.receipts), /synthetic-|digest/);
  assert.equal((await post({op: 'revoke', actor: scope.actor})).status, 200);
  assert.equal((await post(read)).status, 400);
  assert.equal((await fetch(base + '/mcp')).status, 404);
});

test('terminal probe verifies a separate pilot server and reopens the file', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'probe-'));
  const path = join(dir, 'pilot.sqlite');
  const key = randomBytes(32);
  const db = openPilot(path, key);
  t.after(() => { db.close(); rmSync(dir, {recursive: true, force: true}); });
  const server = pilotServer(db, 'https://pilot.invalid');
  await listen(t, server);
  for (let i = 0; i < 2; i++) {
    assert.match(await verifyPilot(path, key, server.address().port), /SQLite reopen .* revoked 401/);
  }
});

test('public site excludes dashboard, probe and local management routes', async t => {
  const base = await listen(t, makeServer());
  for (const file of ['lab', 'vault/dashboard/index.html', 'vault/dashboard/lab.js',
    'vault/dashboard/lab.css', 'vault/dashboard/server.mjs', 'vault/hosted/probe.mjs']) {
    assert.equal((await fetch(base + '/' + file)).status, 404);
  }
});
