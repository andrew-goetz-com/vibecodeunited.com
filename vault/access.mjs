// Synthetic data only. Trusted server code keeps the raw store and revoke
// function private and passes only access to the consumer. This is an
// in-process grant, with no bearer tokens, identity verification or transport.
export function grantVaultAccess(store, {project, env, names, actions}) {
  if (!Array.isArray(names) || !Array.isArray(actions)) throw new Error('Invalid vault grant');
  const allowedNames = new Set(names);
  const allowedActions = new Set(actions);
  if (!allowedNames.size || !allowedActions.size) throw new Error('Invalid vault grant');
  for (const id of [project, env, ...allowedNames]) {
    if (typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(id)) {
      throw new Error('Invalid vault grant');
    }
  }
  for (const action of allowedActions) {
    if (!['get', 'put', 'list'].includes(action)) throw new Error('Invalid vault grant');
  }

  let revoked = false;
  function check(action, name) {
    if (revoked || !allowedActions.has(action) || (action !== 'list' && !allowedNames.has(name))) {
      throw new Error('Vault access denied');
    }
  }

  const access = Object.freeze({
    get(name) {
      check('get', name);
      return store.get({project, env, name});
    },

    put(name, value) {
      check('put', name);
      store.put({project, env, name}, value);
    },

    list() {
      check('list');
      const matches = store.listAllowed(project, env, [...allowedNames]);
      return matches.filter(name => allowedNames.has(name));
    },
  });

  return {access, revoke() { revoked = true; }};
}
