import {mkdirSync, lstatSync, existsSync} from 'node:fs';
import {openPilot} from './database.mjs';
import {pilotServer} from './server.mjs';

process.umask(0o077);
const key = Buffer.from(process.env.PILOT_KEY ?? '', 'base64url');
const dir = '/data/vcu-pilot';
const path = dir + '/pilot.sqlite';
const [command = 'serve', actor, names, mode] = process.argv.slice(2);
try {
  if (process.env.RAILWAY_VOLUME_MOUNT_PATH !== '/data' || key.length !== 32 ||
      key.toString('base64url') !== process.env.PILOT_KEY) throw new Error();
  delete process.env.PILOT_KEY;
  mkdirSync(dir, {recursive: true, mode: 0o700});
  const stat = lstatSync(dir);
  if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o077)) throw new Error();
  if (existsSync(path) && (!lstatSync(path).isFile() || (lstatSync(path).mode & 0o077))) throw new Error();
  const db = openPilot(path, key);
  const close = () => { db.close(); key.fill(0); };
  if (command === 'serve') {
    const server = pilotServer(db, process.env.PILOT_ORIGIN);
    server.listen(Number(process.env.PORT || 8080), '::');
    process.once('SIGTERM', () => server.close(close));
    process.once('SIGINT', () => server.close(close));
  } else {
    try {
      if (command === 'issue' && process.stdout.isTTY && (!mode || mode === '--write')) {
        process.stdout.write(db.issue(actor, names.split(','), mode === '--write') + '\n');
      } else if (command === 'revoke') db.revoke(actor);
      else if (command === 'invalidate-all') db.invalidateAll();
      else throw new Error();
    } finally { close(); }
  }
} catch {
  key.fill(0);
  console.error('Pilot unavailable. Check private volume, key, origin and command.');
  process.exitCode = 1;
}
