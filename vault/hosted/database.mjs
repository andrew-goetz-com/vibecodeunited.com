import {DatabaseSync} from 'node:sqlite';
import {createHash, randomBytes} from 'node:crypto';
import {createEnvelopeCodec} from '../envelope.mjs';
import {grantVaultAccess} from '../access.mjs';
import {dispatch, names} from './protocol.mjs';

const scope = {project: 'vcu', env: 'pilot'};
const digest = token => createHash('sha256').update(token).digest('hex');
const codec = key => createEnvelopeCodec(new Map([[1, key]]), 1);
const wrapLocation = target => ({...target, name: 'wrap.' + target.name});

export function openPilot(path, key) {
  const wrapping = codec(key);
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA busy_timeout=3000;
    PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS grants (
      actor TEXT PRIMARY KEY, digest TEXT UNIQUE, allowed TEXT, writable INTEGER, expires INTEGER
    ) STRICT;
    CREATE TABLE IF NOT EXISTS records (name TEXT PRIMARY KEY, body TEXT) STRICT;
    CREATE TABLE IF NOT EXISTS receipts (
      at INTEGER, actor TEXT, action TEXT, name TEXT, outcome TEXT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS identity (id INTEGER PRIMARY KEY, proof TEXT) STRICT;
  `);
  const proof = {...scope, name: 'pilot-key-check'};
  try {
    const row = db.prepare('SELECT proof FROM identity WHERE id=1').get();
    if (row) {
      if (wrapping.open(proof, JSON.parse(row.proof)) !== 'pilot') throw new Error();
    } else {
      db.prepare('INSERT INTO identity VALUES(1, ?)').run(JSON.stringify(wrapping.seal(proof, 'pilot')));
    }
  } catch {
    db.close();
    throw new Error('Cannot verify pilot key');
  }

  function transaction(run) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = run();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  function receipt(actor, action, name, outcome) {
    db.prepare('INSERT INTO receipts VALUES(?,?,?,?,?)').run(Date.now(), actor, action, name, outcome);
  }

  // The database has exactly one project and environment. Bind both to each
  // ciphertext. Use a fresh data key per overwrite and a separate wrapping context.
  const store = {
    listAllowed(project, env, allowed) {
      return db.prepare('SELECT name FROM records WHERE name IN (SELECT value FROM json_each(?)) ORDER BY name')
        .all(JSON.stringify(allowed)).map(r => r.name);
    },
    put(target, value) {
      const dataKey = randomBytes(32);
      try {
        const wrapped = wrapping.seal(wrapLocation(target), dataKey.toString('base64url'));
        const payload = codec(dataKey).seal(target, value);
        db.prepare('INSERT OR REPLACE INTO records VALUES(?,?)')
          .run(target.name, JSON.stringify({wrapped, payload}));
      } finally { dataKey.fill(0); }
    },
    get(target) {
      const row = db.prepare('SELECT body FROM records WHERE name=?').get(target.name);
      if (!row) return null;
      const {wrapped, payload} = JSON.parse(row.body);
      const dataKey = Buffer.from(wrapping.open(wrapLocation(target), wrapped), 'base64url');
      try { return codec(dataKey).open(target, payload); }
      finally { dataKey.fill(0); }
    },
  };

  return {
    issue(actor, allowed, write = false) {
      if (!/^[a-z][a-z0-9-]{0,31}$/.test(actor) || typeof actor !== 'string' ||
          !Array.isArray(allowed) || !allowed.length || !allowed.every(n => names.includes(n)) ||
          typeof write !== 'boolean') throw new Error('Invalid grant');
      const token = randomBytes(32).toString('base64url');
      return transaction(() => {
        db.prepare('INSERT OR REPLACE INTO grants VALUES(?,?,?,?,?)')
          .run(actor, digest(token), JSON.stringify(allowed), Number(write), Date.now() + 3600000);
        receipt(actor, 'issue', null, 'ok');
        return token;
      });
    },
    revoke(actor) {
      return transaction(() => {
        if (!db.prepare('DELETE FROM grants WHERE actor=?').run(actor).changes) throw new Error('Unknown agent');
        receipt(actor, 'revoke', null, 'ok');
      });
    },
    execute(token, request) {
      return transaction(() => {
        const row = db.prepare('SELECT * FROM grants WHERE digest=? AND expires>?').get(digest(token), Date.now());
        if (!row) {
          receipt(null, 'authenticate', null, 'denied');
          return {status: 401};
        }
        const grant = {names: JSON.parse(row.allowed), write: row.writable === 1};
        const actions = grant.write ? ['list', 'get', 'put'] : ['list', 'get'];
        const {access, revoke} = grantVaultAccess(store, {...scope, names: grant.names, actions});
        const audit = {action: 'protocol', name: null, outcome: 'ok'};
        try {
          const body = dispatch(request, grant, access, audit);
          receipt(row.actor, audit.action, audit.name, body?.error ? 'failed' : audit.outcome);
          return {status: body ? 200 : 202, body};
        } finally { revoke(); }
      });
    },
    invalidateAll() {
      transaction(() => {
        db.exec('DELETE FROM grants');
        receipt(null, 'invalidate-all', null, 'ok');
      });
    },
    close() { db.close(); },
  };
}
