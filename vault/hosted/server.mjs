import {createServer} from 'node:http';
import {HANDSHAKE_VERSIONS} from '../../mcp/protocol.mjs';

export function pilotServer(db, origin) {
  if (!origin || new URL(origin).origin !== origin || !origin.startsWith('https://')) throw new Error('HTTPS required');
  return createServer({requestTimeout: 10000, headersTimeout: 10000}, async (req, res) => {
    const end = (status, body) => {
      res.writeHead(status, {'Cache-Control': 'no-store', 'Content-Type': 'application/json',
        'X-Content-Type-Options': 'nosniff', ...(status === 401 && {'WWW-Authenticate': 'Bearer'})});
      res.end(body ? JSON.stringify(body) : undefined);
    };
    try {
      if (req.url === '/healthz' && req.method === 'GET') return end(200, {ok: true});
      if (req.url !== '/mcp') return end(404);
      if (req.headers.origin !== undefined && req.headers.origin !== origin) return end(403);
      const auth = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.authorization ?? '');
      if (!auth) return end(401);
      if (req.method !== 'POST') return end(405);
      const version = req.headers['mcp-protocol-version'];
      if (version && !HANDSHAKE_VERSIONS.includes(version)) return end(400);
      if (req.headers['content-type']?.split(';')[0] !== 'application/json') return end(415);
      let size = 0;
      const chunks = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 16384) return end(413);
        chunks.push(chunk);
      }
      let request;
      try { request = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
      catch { return end(400); }
      // No await between the grant lookup, operation, audit commit and reply.
      const {status, body} = db.execute(auth[1], request);
      end(status, body);
    } catch {
      if (!res.headersSent) end(503);
      else res.destroy();
    }
  });
}
