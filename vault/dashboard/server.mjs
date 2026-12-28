// Loopback-only disposable lab. No deployment variables, external requests or live grants.
import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {openPilot} from '../hosted/database.mjs';
import {names, fixtures} from '../hosted/protocol.mjs';

export function dashboard() {
  const folder = mkdtempSync(join(tmpdir(), 'vcu-lab-'));
  const path = join(folder, 'lab.sqlite');
  const key = randomBytes(32);
  const db = openPilot(path, key);
  const view = new DatabaseSync(path, {readOnly: true});
  const actors = ['atlas', 'nova', 'orbit'];
  const tokens = new Map();
  const owner = db.issue('operator', names, true);
  function grant(actor, allowed, write) {
    if (!actors.includes(actor) || !Array.isArray(allowed) || allowed.length > names.length ||
        new Set(allowed).size !== allowed.length) throw new Error();
    tokens.set(actor, db.issue(actor, allowed, write));
  }
  function execute(token, name, args) {
    const reply = db.execute(token, {jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: {name, arguments: args}});
    if (reply.status === 429) return 'Rate limit reached. Retry in one minute.';
    if (reply.status !== 200) return 'Grant unavailable. Restart the lab if the operator expired.';
    const result = reply.body.result;
    return result.isError ? 'Denied by scope or fixture unavailable.' : result.content[0].text;
  }
  names.forEach((name, i) => execute(owner, 'set_secret', {name, value: fixtures[i]}));
  grant('atlas', [names[0]], false);
  grant('nova', names, true);
  function act({op, actor, allowed, write, name, value}) {
    if (op === 'grant') {
      if (typeof write !== 'boolean') throw new Error();
      grant(actor, allowed, write);
      return 'Scope saved. Previous grant replaced.';
    }
    if (op === 'revoke' && tokens.has(actor)) {
      db.revoke(actor);
      tokens.delete(actor);
      return 'Access revoked.';
    }
    if (op === 'set') return execute(owner, 'set_secret', {name, value});
    if (op === 'test' && tokens.has(actor)) return execute(tokens.get(actor), 'get_secret', {name});
    throw new Error();
  }
  function state(message) {
    const grants = view.prepare("SELECT actor, allowed, writable, expires FROM grants WHERE actor!='operator' AND expires>?").all(Date.now());
    return {message, names, fixtures, actors, grants: grants.map(g => ({...g, allowed: JSON.parse(g.allowed)})),
      receipts: view.prepare('SELECT at,actor,action,name,outcome FROM receipts ORDER BY rowid DESC LIMIT 40').all()};
  }
  const files = new Map([['/', ['index.html', 'text/html']], ['/lab.css', ['lab.css', 'text/css']],
    ['/lab.js', ['lab.js', 'text/javascript']]]);
  const server = createServer(async (req, res) => {
    function send(status, data = '', type = 'application/json') {
      res.writeHead(status, {'Cache-Control': 'no-store', 'Content-Type': type + '; charset=utf-8',
        'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});
      res.end(data);
    }
    const host = '127.0.0.1:' + server.address().port;
    if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== 'http://' + host)) return send(403);
    try {
      if (req.method === 'GET' && files.has(req.url)) {
        const [file, type] = files.get(req.url);
        return send(200, readFileSync(new URL(file, import.meta.url)), type);
      }
      if (req.url !== '/lab') return send(404);
      if (req.method === 'GET') return send(200, JSON.stringify(state('')));
      if (req.method !== 'POST' || req.headers.origin !== 'http://' + host ||
          req.headers['content-type'] !== 'application/json') return send(403);
      let input = '';
      for await (const chunk of req) {
        input += chunk;
        if (input.length > 2048) return send(413);
      }
      send(200, JSON.stringify(state(act(JSON.parse(input)))));
    } catch { send(400); }
  });
  server.once('close', () => {
    view.close();
    db.close();
    key.fill(0);
    rmSync(folder, {recursive: true, force: true});
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = dashboard().listen(0, '127.0.0.1', () =>
    console.log('Disposable fixture lab at http://127.0.0.1:' + server.address().port));
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => server.close());
}
