import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {createDiscussion} from './discuss.mjs';

const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/favicon.svg', ['favicon.svg', 'image/svg+xml']],
  ['/discuss', ['discuss.html', 'text/html; charset=utf-8']],
  ['/discuss.css', ['discuss.css', 'text/css; charset=utf-8']],
  ['/discuss.js', ['discuss.js', 'text/javascript; charset=utf-8']]
]);

export function makeServer(options = {}) {
  const discussion = createDiscussion(options);
  const server = createServer(async (req, res) => {
    // The discussion API takes POST as well as GET, so it is routed before the static rules.
    if (req.url.startsWith('/api/')) return discussion.handle(req, res, req.url.split('?')[0]);
    const head = req.method === 'HEAD';
    const send = (status, type, body) => {
      res.writeHead(status, {'Content-Type': type, 'Content-Length': Buffer.byteLength(body), 'X-Content-Type-Options':'nosniff'});
      res.end(head ? undefined : body);
    };
    if (!head && req.method !== 'GET') {
      res.setHeader('Allow', 'GET, HEAD');
      return send(405, 'text/plain; charset=utf-8', 'Method not allowed');
    }
    let path;
    try { path = new URL(req.url, 'http://localhost').pathname; }
    catch { return send(400, 'text/plain; charset=utf-8', 'Bad request'); }
    if (path === '/healthz') return send(200, 'text/plain; charset=utf-8', 'ok');
    // Every channel and topic has its own address; they all load the same page.
    const asset = assets.get(path.startsWith('/discuss/') ? '/discuss' : path);
    if (!asset) return send(404, 'text/plain; charset=utf-8', 'Not found');
    try {
      return send(200, asset[1], await readFile(new URL(asset[0], import.meta.url)));
    } catch {
      return send(500, 'text/plain; charset=utf-8', 'Page unavailable');
    }
  });
  server.on('close', () => discussion.close());
  return server;
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const port = Number(process.env.PORT || 3000);
  // Posts are kept in this file. On Railway, point DATABASE_PATH at a mounted volume so they survive deploys.
  makeServer({dbPath: process.env.DATABASE_PATH || 'data/discussion.db'}).listen(port, '0.0.0.0', () => console.log('VibeCodeUnited listening on ' + port));
}
