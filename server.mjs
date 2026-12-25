import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {readFile, stat} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/favicon.svg', ['favicon.svg', 'image/svg+xml']]
]);

// Optional media. Served with byte ranges so every browser can play and seek it; 404 until the file is added.
const media = new Map([
  ['/anthem.mp3', ['anthem.mp3', 'audio/mpeg']]
]);

async function sendMedia(req, res, head, [file, type]) {
  const url = new URL(file, import.meta.url);
  let size;
  try { size = (await stat(url)).size; }
  catch { res.writeHead(404, {'Content-Type': 'text/plain; charset=utf-8'}); return res.end(head ? undefined : 'Not found'); }
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  let start = 0, end = size - 1, status = 200;
  if (range && (range[1] || range[2])) {
    if (range[1]) { start = Number(range[1]); if (range[2]) end = Math.min(Number(range[2]), size - 1); }
    else start = Math.max(0, size - Number(range[2]));
    if (start > end) { res.writeHead(416, {'Content-Range': 'bytes */' + size}); return res.end(); }
    status = 206;
  }
  const headers = {'Content-Type': type, 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff'};
  if (status === 206) headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + size;
  res.writeHead(status, headers);
  if (head || size === 0) return res.end();
  createReadStream(url, {start, end}).on('error', () => res.destroy()).pipe(res);
}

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
    const clip = media.get(path);
    if (clip) return sendMedia(req, res, head, clip);
    const asset = assets.get(path);
    if (!asset) return send(404, 'text/plain; charset=utf-8', 'Not found');
    try {
      return send(200, asset[1], await readFile(new URL(asset[0], import.meta.url)));
    } catch {
      return send(500, 'text/plain; charset=utf-8', 'Page unavailable');
    }
  });
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const port = Number(process.env.PORT || 3000);
  makeServer().listen(port, '0.0.0.0', () => console.log('VibeCodeUnited listening on ' + port));
}
