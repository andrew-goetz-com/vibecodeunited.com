import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {once} from 'node:events';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openPilot} from '../vault/hosted/database.mjs';
import {pilotServer} from '../vault/hosted/server.mjs';
import {makeServer} from '../server.mjs';

const note = 'DEMO_NOTE';
const call = (name, args = {}) => ({jsonrpc: '2.0', id: 1, method: 'tools/call', params: {name, arguments: args}});
const write = call('set_secret', {name: note, value: 'synthetic-blue'});
const read = call('get_secret', {name: note});
const key = randomBytes(32);
const origin = 'https://pilot.invalid';

// On Windows, remove fixtures after all SQLite handles have closed.
const directories = [];
after(() => {
  for (const dir of directories) rmSync(dir, {recursive: true, force: true});
});

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'pilot-'));
  directories.push(dir);
  return join(dir, 'pilot.db');
}

test('per-agent scopes, expiry and revocation survive restart', t => {
  const path = fixture();
  const db = openPilot(path, key);
  const writer = db.issue('writer', [note], true);
  const reader = db.issue('reader', [note]);
  const other = db.issue('other', ['DEMO_TOKEN']);
  assert.equal(db.execute(reader, write).body.result.isError, true);
  assert.equal(db.execute(writer, write).body.result.content[0].text, 'Saved.');
  assert.equal(db.execute(reader, read).body.result.content[0].text, 'synthetic-blue');
  assert.equal(db.execute(other, read).body.result.isError, true);
  assert.equal(db.execute(other, call('list_secrets')).body.result.content[0].text, '[]');
  for (const args of [{name: note, value: 'synthetic-CANARY'}, {name: note, value: 'synthetic-blue', env: 'other'}]) {
    assert.equal(db.execute(writer, call('set_secret', args)).body.result.isError, true);
  }
  db.revoke('writer');
  db.close();
  const reopened = openPilot(path, key);
  t.after(() => reopened.close());
  assert.equal(reopened.execute(writer, write).status, 401);
  assert.equal(reopened.execute(reader, read).status, 200);
  const sql = new DatabaseSync(path);
  sql.exec('UPDATE grants SET expires=0');
  assert.equal(reopened.execute(reader, read).status, 401);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM receipts WHERE outcome='denied'").get().n, 4);
  sql.close();
  const bytes = readFileSync(path);
  for (const sensitive of [key, writer, reader, 'synthetic-blue', 'CANARY']) assert.ok(!bytes.includes(sensitive));
});

test('restore encrypted snapshot offline and clear historical grants before serving', t => {
  const path = fixture();
  const db = openPilot(path, key);
  const token = db.issue('agent', [note], true);
  db.execute(token, write);
  const sql = new DatabaseSync(path);
  sql.prepare('VACUUM INTO ?').run(path + '.bak');
  sql.close();
  db.revoke('agent');
  db.close();
  assert.throws(() => openPilot(path + '.bak', randomBytes(32)), /Cannot verify/);
  const restored = openPilot(path + '.bak', key);
  t.after(() => restored.close());
  restored.invalidateAll();
  assert.equal(restored.execute(token, read).status, 401);
  const fresh = restored.issue('agent', [note]);
  assert.equal(restored.execute(fresh, read).body.result.content[0].text, 'synthetic-blue');
});

test('private HTTP MCP authenticates each call and fails closed', async t => {
  const db = openPilot(':memory:', key);
  const token = db.issue('agent', [note], true);
  const server = pilotServer(db, origin).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); db.close(); });
  const url = 'http://127.0.0.1:' + server.address().port + '/mcp';
  const send = (body, headers = {}) => fetch(url, {method: 'POST', body: JSON.stringify(body),
    headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + token, ...headers}});
  assert.equal((await send(write, {Authorization: ''})).status, 401);
  assert.equal((await send(write, {Origin: 'https://other.invalid'})).status, 403);
  assert.equal((await send(write, {Authorization: 'Bearer ' + 'x'.repeat(43)})).status, 401);
  assert.equal((await send('x'.repeat(17000))).status, 413);
  const init = await send({jsonrpc: '2.0', id: 1, method: 'initialize',
    params: {protocolVersion: '2025-11-25', capabilities: {}, clientInfo: {name: 'test', version: '1'}}});
  assert.equal((await init.json()).result.serverInfo.name, 'vcu-vault-pilot');
  assert.equal((await send({jsonrpc: '2.0', method: 'notifications/initialized'})).status, 202);
  assert.equal((await send(write)).status, 200);
  const result = await send(read);
  assert.equal(result.headers.get('cache-control'), 'no-store');
  assert.equal((await result.json()).result.content[0].text, 'synthetic-blue');
  db.revoke('agent');
  assert.equal((await send(read)).status, 401);
});

test('public site excludes hosted files', async t => {
  const server = makeServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  for (const name of ['protocol.mjs', 'server.mjs', 'database.mjs', 'start.mjs', 'pilot.sqlite']) {
    assert.equal((await fetch('http://127.0.0.1:' + server.address().port + '/vault/hosted/' + name)).status, 404);
  }
});

test('invalid bearer requests leave SQLite unchanged and never need a writer lock', async t => {
  const path = fixture();
  const db = openPilot(path, key);
  const expired = db.issue('expired', [note]);
  const revoked = db.issue('revoked', [note]);
  db.revoke('revoked');
  const sql = new DatabaseSync(path);
  sql.exec('UPDATE grants SET expires=0');
  const server = pilotServer(db, origin).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); sql.close(); db.close(); });
  const before = readFileSync(path);
  sql.exec('BEGIN IMMEDIATE');
  for (const token of [expired, revoked, ...Array.from({length: 128}, () => randomBytes(32).toString('base64url'))]) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/mcp', {
      method: 'POST', headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + token},
      body: JSON.stringify(write),
    });
    assert.equal(response.status, 401);
  }
  sql.exec('ROLLBACK');
  for (let i = 0; i < 512; i++) assert.equal(db.execute('x'.repeat(43), read).status, 401);
  assert.deepEqual(readFileSync(path), before);
});

test('rolling quotas persist across reopen and isolate agents up to the global cap', t => {
  const path = fixture();
  let db = openPilot(path, key);
  t.after(() => db.close());
  const agents = ['first','second','third','fourth','fifth'].map(actor => db.issue(actor, [note]));
  for (const token of agents.slice(0, 4)) {
    for (let n = 0; n < 30; n++) assert.equal(db.execute(token, write).status, 200);
    assert.equal(db.execute(token, read).status, 429);
  }
  db.close();
  db = openPilot(path, key);
  assert.equal(db.execute(agents[4], read).status, 429);
  const sql = new DatabaseSync(path);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM receipts').get().n, 125);
  sql.exec('UPDATE receipts SET at=at-61000');
  assert.equal(db.execute(agents[4], read).status, 200);
  sql.close();
});

test('receipt retention and failed dispatch never log stored content', t => {
  const path = fixture();
  const db = openPilot(path, key);
  const sql = new DatabaseSync(path);
  t.after(() => { sql.close(); db.close(); });
  sql.exec(`WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<1100)
    INSERT INTO receipts SELECT 0, NULL, 'old', NULL, 'ok' FROM n`);
  const token = db.issue('writer', [note], true);
  db.execute(token, write);
  sql.exec("UPDATE records SET body='CANARY'");
  assert.deepEqual(db.execute(token, read), {status: 503});
  assert.equal(sql.prepare('SELECT count(*) AS n FROM receipts').get().n, 1024);
  const latest = sql.prepare('SELECT * FROM receipts ORDER BY rowid DESC LIMIT 1').get();
  assert.equal(latest.outcome, 'failed');
  assert.equal(latest.action, 'get_secret');
  assert.doesNotMatch(JSON.stringify(latest), /CANARY/);
});
