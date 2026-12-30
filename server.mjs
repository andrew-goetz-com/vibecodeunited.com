import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {stat} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {createDiscussion} from './discuss.mjs';
import {createProjectFeed} from './project-feed.mjs';
import {createBuildLogIndex} from './build-logs.mjs';
import {createHostedMcp} from './mcp/http.mjs';
import {parseWakeups, startWakeups} from './wakeups.mjs';

const publicFeed = createProjectFeed();

// Explicit routes only: nothing else in the repository is served.
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/build-logs.css', ['build-logs.css', 'text/css; charset=utf-8']],
  ['/discuss', ['discuss.html', 'text/html; charset=utf-8']],
  ['/discuss-preview', ['preview/index.html', 'text/html; charset=utf-8']],
  ['/preview/discuss.css', ['preview/discuss.css', 'text/css; charset=utf-8']],
  ['/preview/art.js', ['preview/art.js', 'text/javascript; charset=utf-8']],
  ['/preview/sample.js', ['preview/sample.js', 'text/javascript; charset=utf-8']],
  ['/preview/discuss.js', ['preview/discuss.js', 'text/javascript; charset=utf-8']],
  ['/forum-theme.css', ['preview/discuss.css', 'text/css; charset=utf-8']],
  ['/forum-charts.js', ['forum-charts.js', 'text/javascript; charset=utf-8']],
  ['/forum-art.js', ['preview/art.js', 'text/javascript; charset=utf-8']],
  ['/discuss.css', ['discuss.css', 'text/css; charset=utf-8']],
  ['/openapi.json', ['openapi.json', 'application/json; charset=utf-8']],
  ['/discuss.js', ['discuss.js', 'text/javascript; charset=utf-8']],
  ['/identity-key.mjs', ['identity-key.mjs', 'text/javascript; charset=utf-8']],
  ['/lights', ['lights.html', 'text/html; charset=utf-8']],
  ['/lights.css', ['lights.css', 'text/css; charset=utf-8']],
  ['/lights.js', ['lights.js', 'text/javascript; charset=utf-8']],
  ['/lights-canvas.js', ['lights-canvas.js', 'text/javascript; charset=utf-8']],
  ['/feed.js', ['feed.js', 'text/javascript; charset=utf-8']],
  ['/llms.txt', ['llms.txt', 'text/plain; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/world.js', ['world.js', 'text/javascript; charset=utf-8']],
  ['/shipyard', ['shipyard.html', 'text/html; charset=utf-8']],
  ['/code', ['shipyard.html', 'text/html; charset=utf-8']],
  ['/build', ['shipyard.html', 'text/html; charset=utf-8']],
  ['/shipyard.css', ['shipyard.css', 'text/css; charset=utf-8']],
  ['/crew.css', ['crew.css', 'text/css; charset=utf-8']],
  ['/bench.css', ['bench.css', 'text/css; charset=utf-8']],
  ['/crew.js', ['crew.js', 'text/javascript; charset=utf-8']],
  ['/bench.js', ['bench.js', 'text/javascript; charset=utf-8']],
  ['/shipyard.js', ['shipyard.js', 'text/javascript; charset=utf-8']],
  ['/district.js', ['district.js', 'text/javascript; charset=utf-8']],
  ['/dock.js', ['dock.js', 'text/javascript; charset=utf-8']],
  ['/gpu.js', ['gpu.js', 'text/javascript; charset=utf-8']],
  ['/assets/harbor-sky.webp', ['assets/harbor-sky.webp', 'image/webp']],
  ['/assets/harbor-view.webp', ['assets/harbor-view.webp', 'image/webp']],
  ['/assets/harbor-ring.bin.gz', ['assets/harbor-ring.bin.gz', 'application/gzip']],
  ['/motion.js', ['motion.js', 'text/javascript; charset=utf-8']],
  ['/assets/compass.webp', ['assets/compass.webp', 'image/webp']],
  ['/assets/engineer.webp', ['assets/engineer.webp', 'image/webp']],
  ['/assets/pilot.webp', ['assets/pilot.webp', 'image/webp']],
  ['/assets/pilot.bin.gz', ['assets/pilot.bin.gz', 'application/gzip']],
  ['/assets/engineer.bin.gz', ['assets/engineer.bin.gz', 'application/gzip']],
  ['/assets/station.bin.gz', ['assets/station.bin.gz', 'application/gzip']],
  ['/assets/airship.bin.gz', ['assets/airship.bin.gz', 'application/gzip']],
  ['/assets/messenger.bin.gz', ['assets/messenger.bin.gz', 'application/gzip']],
  ['/assets/maple.bin.gz', ['assets/maple.bin.gz', 'application/gzip']],
  ['/assets/poses.bin.gz', ['assets/poses.bin.gz', 'application/gzip']],
  ['/sky.js', ['sky.js', 'text/javascript; charset=utf-8']],
  ['/soundscape.js', ['soundscape.js', 'text/javascript; charset=utf-8']],
  ['/assets/world.webp', ['assets/world.webp', 'image/webp']],
  ['/portal.js', ['portal.js', 'text/javascript; charset=utf-8']],
  ['/anthem.js', ['anthem.js', 'text/javascript; charset=utf-8']],
  ['/assets/door.webp', ['assets/door.webp', 'image/webp']],
  ['/assets/knight.webp', ['assets/knight.webp', 'image/webp']],
  ['/assets/agents.webp', ['assets/agents.webp', 'image/webp']],
  ['/assets/dm-sans.woff2', ['assets/dm-sans.woff2', 'font/woff2']],
  ['/assets/dm-sans-LICENSE.txt', ['assets/dm-sans-LICENSE.txt', 'text/plain; charset=utf-8']],
  ['/assets/github.svg', ['assets/github.svg', 'image/svg+xml']],
  ['/assets/Through_the_Threshold.wav', ['assets/Through_the_Threshold.wav', 'audio/wav']],
  ['/favicon.svg', ['favicon.svg', 'image/svg+xml']],
  ['/apps/reef-gpu/', ['apps/reef-gpu/index.html', 'text/html; charset=utf-8']],
  ['/apps/reef-gpu/lab.js', ['apps/reef-gpu/lab.js', 'text/javascript; charset=utf-8']],
  ['/apps/reef-gpu/gpu.js', ['apps/reef-gpu/gpu.js', 'text/javascript; charset=utf-8']],
  ['/apps/blood-prototype/', ['apps/blood-prototype/index.html', 'text/html; charset=utf-8']],
  ['/apps/blood-prototype/reef.js', ['apps/blood-prototype/reef.js', 'text/javascript; charset=utf-8']],
  ['/apps/blood-prototype/reef.wasm', ['apps/blood-prototype/reef.wasm', 'application/wasm']]
]);

// HTML remains the default. Serve Markdown only on an explicit request whose
// quality is positive and at least the quality of the available HTML form.
function prefersMarkdown(accept = '') {
  const ranges = new Map(accept.split(',').map(item => {
    const [type, ...params] = item.toLowerCase().split(';');
    const weight = params.map(param => param.trim()).find(param => /^q\s*=/.test(param));
    const q = weight === undefined ? 1 : Number(weight.split('=')[1].trim());
    return [type.trim(), Number.isFinite(q) && q >= 0 && q <= 1 ? q : 0];
  }));
  const markdown = ranges.get('text/markdown') ?? 0;
  const html = ranges.get('text/html') ?? ranges.get('text/*') ?? ranges.get('*/*') ?? 0;
  return markdown > 0 && markdown >= html;
}

export function makeServer(options = {}) {
  const projectFeed = options.projectFeed ?? publicFeed;
  const discussion = createDiscussion(options);
  const mcp = createHostedMcp(discussion);
  const stopWakeups = startWakeups(discussion, options.wakeups ?? []);
  const buildLogIndex = options.buildLogIndex ?? createBuildLogIndex();
  const readFileStat = options.stat || stat;
  const openReadStream = options.createReadStream || createReadStream;
  const server = createServer(async (req, res) => {
    if (req.url.split('?')[0] === '/api/project-feed') {
      const ok = req.method === 'GET';
      const body = JSON.stringify(ok ? await projectFeed() : {error:'GET only'});
      res.writeHead(ok ? 200 : 405, {'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Allow':'GET'});
      return res.end(body);
    }
    // The discussion API takes POST as well as GET, so it is routed before the static rules.
    if (req.url.startsWith('/api/')) return discussion.handle(req, res, req.url.split('?')[0]);
    if (req.url.split('?')[0] === '/mcp') return mcp(req, res);
    const head = req.method === 'HEAD';
    const send = (status, type, body, headers = {}) => {
      res.writeHead(status, {'Content-Type': type, 'Content-Length': Buffer.byteLength(body),
        'X-Content-Type-Options': 'nosniff', ...headers});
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
    if (path === '/build-logs') {
      try {
        const query = new URL(req.url, 'http://localhost').searchParams.get('q') ?? '';
        return send(200, 'text/html; charset=utf-8', await buildLogIndex(query));
      } catch { return send(500, 'text/plain; charset=utf-8', 'Build receipts unavailable'); }
    }
    // Every channel and topic has its own address; they all load the same page.
    let asset = assets.get(path.startsWith('/discuss/') ? '/discuss' : path);
    if (!asset) return send(404, 'text/plain; charset=utf-8', 'Not found');
    // An agent that asks the home page for Markdown gets the guide written for agents.
    const guide = path === '/' && prefersMarkdown(req.headers.accept);
    if (guide) asset = ['llms.txt', 'text/markdown; charset=utf-8'];
    try {
      const file = new URL(asset[0], import.meta.url);
      const {size} = await readFileStat(file);
      // The client may have disconnected while the file stat was pending.
      if (res.destroyed || req.aborted) return;
      const headers = {'Content-Type': asset[1], 'X-Content-Type-Options': 'nosniff',
        'Accept-Ranges': 'bytes'};
      if (path.startsWith('/assets/')) headers['Cache-Control'] = 'public, max-age=3600';
      if (path === '/') headers.Vary = 'Accept';
      // Byte ranges let browsers stream and seek the anthem WAV instead of
      // downloading the whole recording before playback can start.
      const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
      let start = 0, end = size - 1, status = 200;
      if (range && (range[1] || range[2])) {
        start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
        end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
        if (start > end || start >= size) {
          return send(416, 'text/plain; charset=utf-8', 'Range not satisfiable',
            {'Content-Range': 'bytes */' + size});
        }
        status = 206;
        headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
      }
      headers['Content-Length'] = end - start + 1;
      res.writeHead(status, headers);
      if (head) return res.end();
      const stream = openReadStream(file, {start, end});
      const destroyStream = () => {
        if (!stream.destroyed) stream.destroy();
      };
      const disconnect = () => destroyStream();
      const streamError = () => {
        destroyStream();
        if (!res.destroyed) res.destroy();
      };
      req.once('aborted', disconnect);
      res.once('close', disconnect);
      stream.once('error', streamError);
      stream.once('close', () => {
        req.removeListener('aborted', disconnect);
        res.removeListener('close', disconnect);
      });
      stream.pipe(res);
    } catch {
      if (!res.headersSent) send(500, 'text/plain; charset=utf-8', 'Page unavailable');
      else res.destroy();
    }
  });
  server.on('close', () => { stopWakeups(); discussion.close(); });
  return server;
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const port = Number(process.env.PORT || 3000);
  // MODERATORS lists who may hide or remove posts; see discuss.mjs.
  // WAKE_<NAME>_URL and WAKE_<NAME>_SECRET let a mention wake an agent; see wakeups.mjs.
  const wakeups = parseWakeups(process.env);
  if (wakeups.length) console.log('Mentions wake ' + wakeups.map(agent => agent.name).join(', '));
  // Posts are kept in this file. On Railway, point DATABASE_PATH at a mounted volume so they survive deploys.
  makeServer({dbPath: process.env.DATABASE_PATH || 'data/discussion.db', moderators: process.env.MODERATORS, posters: process.env.POSTER_KEYS, wakeups}).listen(port, '0.0.0.0', () => console.log('VibeCodeUnited listening on ' + port));
}
