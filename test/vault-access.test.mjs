import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {makeServer} from '../server.mjs';
import {openVaultStore} from '../vault/store.mjs';
import {grantVaultAccess} from '../vault/access.mjs';

const target = {project: 'sample', env: 'dev', name: 'API_KEY'};
const scope = {project: target.project, env: target.env, names: [target.name]};
const denied = {message: 'Vault access denied'};

test('a grant pins its namespace and filters names against real storage', t => {
  const store = openVaultStore(':memory:', new Map([[1, randomBytes(32)]]), 1);
  t.after(() => store.close());
  store.put({...target, project: 'other'}, 'other-project');
  store.put({...target, env: 'prod'}, 'other-env');
  store.put({...target, name: 'PRIVATE'}, 'hidden');
  const {access} = grantVaultAccess(store, {...scope, actions: ['get', 'put', 'list']});
  assert.deepEqual(access.list(), []);
  assert.equal(access.get(target.name), null);
  assert.throws(() => access.put(target.name, {value: 'synthetic'}), {message: 'Invalid secret text'});
  assert.equal(access.get(target.name), null);
  access.put(target.name, 'synthetic');
  assert.equal(access.get(target.name), 'synthetic');
  assert.deepEqual(access.list(), [target.name]);
  assert.equal(store.get({...target, project: 'other'}), 'other-project');
  assert.equal(store.get({...target, env: 'prod'}), 'other-env');
  for (const name of ['PRIVATE', 'missing', 'api_key', target, undefined]) {
    assert.throws(() => access.get(name), denied);
    assert.throws(() => access.put(name, 'ignored'), denied);
  }
});

test('each action needs its own permission before storage is touched', () => {
  const store = {
    get() { return 'synthetic'; },
    put() {},
    listAllowed() { return [target.name]; },
  };
  for (const action of ['list', 'get', 'put']) {
    const {access} = grantVaultAccess(store, {...scope, actions: [action]});
    for (const operation of ['list', 'get', 'put']) {
      const run = () => access[operation](target.name, 'synthetic');
      if (operation === action) assert.doesNotThrow(run);
      else assert.throws(run, denied);
    }
  }
});

test('editing the input cannot broaden access and revocation covers saved methods', () => {
  const policy = {...scope, names: [target.name], actions: ['get']};
  const store = {get: location => location};
  const {access, revoke} = grantVaultAccess(store, policy);
  const second = grantVaultAccess(store, policy);
  const {get} = access;
  policy.names.push('PRIVATE');
  policy.actions.push('put');
  policy.env = 'prod';
  assert.deepEqual(get(target.name), target);
  assert.throws(() => get('PRIVATE'), denied);
  assert.throws(() => access.put(target.name, 'ignored'), denied);
  revoke();
  revoke();
  assert.throws(() => get(target.name), denied);
  assert.deepEqual(second.access.get(target.name), target);
});

test('revoked grants refuse all operations without touching the store', () => {
  const {access, revoke} = grantVaultAccess({}, {...scope, actions: ['get', 'put', 'list']});
  revoke();
  assert.throws(() => access.get(target.name), denied);
  assert.throws(() => access.put(target.name, 'ignored'), denied);
  assert.throws(() => access.list(), denied);
});

test('invalid scopes fail closed without echoing input', () => {
  for (const patch of [{project: ''}, {env: '*'}, {names: ['*']}, {names: []},
    {names: 'TOKEN'}, {actions: []}, {actions: 'get'}, {actions: ['get', 'admin']}]) {
    assert.throws(() => grantVaultAccess({}, {...scope, actions: ['get'], ...patch}),
      {message: 'Invalid vault grant'});
  }
});

test('access module and tests stay outside public static routes', async t => {
  const server = makeServer().listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  for (const path of ['/vault/access.mjs', '/test/vault-access.test.mjs']) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + path);
    assert.equal(response.status, 404);
  }
});

test('SQLite returns only exact allowed names, ordered and unique', t => {
  const store = openVaultStore(':memory:', new Map([[1, randomBytes(32)]]), 1);
  t.after(() => store.close());
  for (const name of ['A', 'a', 'Z', 'PRIVATE']) store.put({...target, name}, 'synthetic');
  store.put({...target, env: 'prod', name: 'OTHER'}, 'synthetic');
  store.put({...target, project: 'other', name: 'OTHER'}, 'synthetic');
  const list = names => store.listAllowed(target.project, target.env, names);
  assert.deepEqual(list(['Z', 'OTHER', 'A', 'A', 'missing']), ['A', 'Z']);
  assert.deepEqual(list([]), []);
  for (const invalid of [undefined, null, 'A', ['A', '*'], ['A', null]]) {
    assert.throws(() => list(invalid), {message: 'Invalid vault address'});
  }
});

test('list passes only the original scope to storage and checks its results', () => {
  const names = [target.name];
  const store = {
    listAllowed(project, env, allowed) {
      assert.deepEqual({project, env, names: allowed}, scope);
      allowed.push('PRIVATE');
      return allowed;
    },
  };
  const {access} = grantVaultAccess(store, {...scope, names, actions: ['list']});
  names.push('OTHER');
  assert.deepEqual(access.list(), [target.name]);
  assert.deepEqual(access.list(), [target.name]);
});
