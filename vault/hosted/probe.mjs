// Run inside the authorized pilot terminal. Never print credentials or values.
import {randomBytes} from 'node:crypto';
import {existsSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {openPilot} from './database.mjs';
import {fixtures} from './protocol.mjs';

export async function verifyPilot(path, key, port) {
  if (!existsSync(path) || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error();
  const actor = 'probe-' + randomBytes(8).toString('hex');
  const db = openPilot(path, key);
  const name = 'DEMO_NOTE';
  const read = {jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: {name: 'get_secret', arguments: {name}}};
  async function post(token, request, expected = 200) {
    const response = await fetch('http://127.0.0.1:' + port + '/mcp', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
      headers: {'Content-Type': 'application/json', ...(token && {Authorization: 'Bearer ' + token})},
      body: JSON.stringify(request),
    });
    if (response.status !== expected) throw new Error();
    if (expected !== 200) return;
    const {result} = await response.json();
    if (!result) throw new Error();
    return result;
  }

  let issued = false;
  try {
    await post(null, read, 401);
    const token = db.issue(actor, [name], true);
    issued = true;
    const list = await post(token, {...read, params: {name: 'list_secrets', arguments: {}}});
    const existing = JSON.parse(list.content[0].text);
    const value = existing.includes(name) ? (await post(token, read)).content[0].text : fixtures[0];
    if (!fixtures.includes(value)) throw new Error();
    const write = {...read, params: {name: 'set_secret', arguments: {name, value}}};
    if ((await post(token, write)).isError) throw new Error();
    if ((await post(token, read)).content[0].text !== value) throw new Error();
    const outside = {...read, params: {name: 'get_secret', arguments: {name: 'DEMO_TOKEN'}}};
    if (!(await post(token, outside)).isError) throw new Error();
    const reopened = openPilot(path, key);
    try {
      if (reopened.execute(token, read).body.result.content[0].text !== value) throw new Error();
    } finally { reopened.close(); }
    db.revoke(actor);
    issued = false;
    await post(token, read, 401);
    return 'PASS missing 401 | write | read | scope denial | SQLite reopen | revoked 401';
  } finally {
    try { if (issued) db.revoke(actor); }
    finally { db.close(); }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const key = Buffer.from(process.env.PILOT_KEY ?? '', 'base64url');
  try {
    if (!process.stdin.isTTY || process.env.RAILWAY_VOLUME_MOUNT_PATH !== '/data') throw new Error();
    console.log(await verifyPilot('/data/vcu-pilot/pilot.sqlite', key, Number(process.env.PORT || 8080)));
  } catch {
    console.error('FAIL pilot verification. Check the restricted terminal and grant cleanup.');
    process.exitCode = 1;
  } finally { key.fill(0); }
}
