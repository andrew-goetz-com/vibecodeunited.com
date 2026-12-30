import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {once} from 'node:events';
import {makeServer} from '../server.mjs';
import {openVaultStore} from '../vault/store.mjs';

const target = {project: 'demo', env: 'dev', name: 'API_KEY'};
const keys = new Map([[1, randomBytes(32)], [2, randomBytes(32)]]);
const value = 'synthetic-only-🌙-do-not-store-as-text';

// On Windows, remove fixtures after all SQLite handles have closed.
const directories = [];
after(() => {
  for (const dir of directories) rmSync(dir, {recursive: true, force: true});
});

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'vcu-vault-'));
  directories.push(dir);
  return join(dir, 'vault.db');
}

test('sealed values survive reopen and can be rewritten with a new key', t => {
  const path = fixture();
  const first = openVaultStore(path, keys, 1);
  first.put(target, value);
  first.close();
  const bytes = readFileSync(path);
  assert.ok(!bytes.includes(value));
  assert.ok(!bytes.includes(keys.get(1)));
  const next = openVaultStore(path, keys, 2);
  assert.equal(next.get(target), value);
  next.put(target, 'replacement');
  next.close();
  const rotated = openVaultStore(path, new Map([[2, keys.get(2)]]), 2);
  t.after(() => rotated.close());
  assert.equal(rotated.get(target), 'replacement');
  assert.deepEqual(rotated.list('demo', 'dev'), ['API_KEY']);
});

test('exact lookups and names stay within a project and environment', t => {
  const store = openVaultStore(':memory:', keys, 1);
  t.after(() => store.close());
  store.put(target, '');
  for (const patch of [{project: 'other'}, {env: 'prod'}, {name: 'api_key'}]) {
    const other = {...target, ...patch};
    assert.equal(store.get(other), null);
    store.put(other, value);
    assert.equal(store.get(other), value);
  }
  assert.equal(store.get(target), '');
  assert.deepEqual(store.list('demo', 'dev'), ['API_KEY', 'api_key']);
  assert.deepEqual(store.list('other', 'prod'), []);
  for (const id of ['', ' demo', 'dev\0', 'a'.repeat(129), null]) {
    assert.throws(() => store.list(id, 'dev'), /Invalid vault address/);
    assert.throws(() => store.put({...target, name: id}, value), /Invalid vault address/);
  }
});

test('misplaced or malformed stored data fails with a redacted error', t => {
  const path = fixture();
  const store = openVaultStore(path, keys, 1);
  t.after(() => store.close());
  store.put(target, value);
  const db = new DatabaseSync(path);
  t.after(() => db.close());
  db.exec("UPDATE vault_records SET env = 'prod'");
  const moved = {...target, env: 'prod'};
  assert.throws(() => store.get(moved), {message: 'Cannot open vault record'});
  db.prepare('UPDATE vault_records SET envelope = ?').run(value);
  assert.throws(() => store.get(moved), {message: 'Cannot open vault record'});
});

test('vault storage stays outside public static routes', async t => {
  const server = makeServer().listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  for (const path of ['/vault/store.mjs', '/vault/vault.db', '/test/vault-store.test.mjs']) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + path);
    assert.equal(response.status, 404);
  }
});
