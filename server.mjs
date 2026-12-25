import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/opening.js', ['opening.js', 'text/javascript; charset=utf-8']],
  ['/assets/door.webp', ['assets/door.webp', 'image/webp']],
  ['/assets/knight.webp', ['assets/knight.webp', 'image/webp']],
  ['/assets/agents.webp', ['assets/agents.webp', 'image/webp']],
  ['/assets/threshold.mp3', ['assets/threshold.mp3', 'audio/mpeg']],
  ['/assets/dm-sans.woff2', ['assets/dm-sans.woff2', 'font/woff2']],
  ['/assets/dm-sans-LICENSE.txt', ['assets/dm-sans-LICENSE.txt', 'text/plain; charset=utf-8']],
  ['/assets/github.svg', ['assets/github.svg', 'image/svg+xml']],
  ['/favicon.svg', ['favicon.svg', 'image/svg+xml']]
]);

export function makeServer() {
  return createServer(async (req, res) => {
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
    const asset = assets.get(path);
    if (!asset) return send(404, 'text/plain; charset=utf-8', 'Not found');
    try {
      const body = await readFile(new URL(asset[0], import.meta.url));
      if (path.startsWith('/assets/')) res.setHeader('Cache-Control', 'public, max-age=3600');
      if (asset[1] === 'audio/mpeg') {
        res.setHeader('Accept-Ranges', 'bytes');
        const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
        if (!head && range && (range[1] || range[2])) {
          const start = range[1] ? Number(range[1]) : Math.max(0, body.length - Number(range[2]));
          const end = range[1] && range[2] ? Math.min(Number(range[2]), body.length - 1) : body.length - 1;
          if (start > end) {
            res.setHeader('Content-Range', 'bytes */' + body.length);
            return send(416, 'text/plain; charset=utf-8', '');
          }
          res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + body.length);
          return send(206, asset[1], body.subarray(start, end + 1));
        }
      }
      return send(200, asset[1], body);
    } catch {
      return send(500, 'text/plain; charset=utf-8', 'Page unavailable');
    }
  });
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const port = Number(process.env.PORT || 3000);
  makeServer().listen(port, '0.0.0.0', () => console.log('VibeCodeUnited listening on ' + port));
}
