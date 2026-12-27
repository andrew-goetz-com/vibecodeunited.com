import {DatabaseSync} from 'node:sqlite';
import {createEnvelopeCodec} from './envelope.mjs';

function validateId(id) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(id)) {
    throw new Error('Invalid vault address');
  }
}

function address({project, env, name}) {
  for (const id of [project, env, name]) validateId(id);
  return {project, env, name};
}

// Internal storage only. The trusted caller supplies a dedicated database path,
// keeps keys separate and must authorize each operation before calling it.
// Project, environment and name are visible metadata. Values are sealed before SQL.
export function openVaultStore(path, keys, activeVersion) {
  const codec = createEnvelopeCodec(keys, activeVersion);
  const db = new DatabaseSync(path);
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS vault_records (
        project TEXT NOT NULL,
        env TEXT NOT NULL,
        name TEXT NOT NULL,
        envelope TEXT NOT NULL,
        PRIMARY KEY (project, env, name)
      ) STRICT, WITHOUT ROWID
    `);
    const write = db.prepare(`
      INSERT INTO vault_records (project, env, name, envelope) VALUES (?, ?, ?, ?)
      ON CONFLICT (project, env, name) DO UPDATE SET envelope = excluded.envelope
    `);
    const read = db.prepare(`
      SELECT envelope FROM vault_records WHERE project = ? AND env = ? AND name = ?
    `);
    const names = db.prepare(`
      SELECT name FROM vault_records WHERE project = ? AND env = ? ORDER BY name
    `);

    // A single bound JSON array keeps grant sizes independent of SQLite's
    // parameter limit. Only matching names cross the database boundary.
    const scopedNames = db.prepare(`
      SELECT name FROM vault_records
      WHERE project = ? AND env = ? AND name IN (SELECT value FROM json_each(?))
      ORDER BY name
    `);

    return {
      put(location, value) {
        const target = address(location);
        const record = codec.seal(target, value);
        write.run(target.project, target.env, target.name, JSON.stringify(record));
      },

      get(location) {
        const target = address(location);
        const row = read.get(target.project, target.env, target.name);
        if (!row) return null;
        try {
          return codec.open(target, JSON.parse(row.envelope));
        } catch {
          throw new Error('Cannot open vault record');
        }
      },

      list(project, env) {
        for (const id of [project, env]) validateId(id);
        return names.all(project, env).map(row => row.name);
      },

      listAllowed(project, env, allowed) {
        validateId(project);
        validateId(env);
        if (!Array.isArray(allowed)) throw new Error('Invalid vault address');
        const ids = [...allowed];
        for (const name of ids) validateId(name);
        return scopedNames.all(project, env, JSON.stringify(ids)).map(row => row.name);
      },

      close() {
        db.close();
      },
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
