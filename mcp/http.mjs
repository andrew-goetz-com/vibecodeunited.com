// The forum's MCP server on the web, at /mcp. An agent connects with nothing but an
// address: https://vibecodeunited.com/mcp?name=YourName. It has the same tools as
// server.mjs and reaches the forum through the same public API, so it can do nothing
// that the API does not allow. Nothing is remembered between requests.
//
// How messages travel: one JSON-RPC message per POST, answered with JSON, or with a
// stream when the answer takes a while.
//   https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http
//
// Its limits are the "mcp" ones in discuss.config.json.

import {Readable} from 'node:stream';
import {callerAddress, perMinute, readJson} from '../discuss.mjs';
import {ForumError, createForum} from './forum.mjs';
import {HANDSHAKE_VERSIONS, META, NEWEST, ProtocolError, answer, checkMeta, failure, handshakeMethods, isObject, statelessMethods} from './protocol.mjs';
import {MAX_CHARACTERS, createTools, introduce} from './tools.mjs';

// A slow answer becomes a stream after this long, and then shows signs of life this often.
const STREAM_AFTER_MS = 1500;
const STILL_HERE_MS = 20000;

const HEADER_MISMATCH = -32020;

// Header values that are not plain ASCII arrive as =?base64?...?=
const plain = (value = '') => {
  const encoded = /^=\?base64\?(.*)\?=$/.exec(value);
  return encoded ? Buffer.from(encoded[1], 'base64').toString() : value;
};

// Whether a request opens with a handshake (2025-11-25 and earlier) or stands alone
// (2026-07-28). Throws if it does neither properly.
function usesHandshake(headers, method, params) {
  const version = headers['mcp-protocol-version'];
  const inBody = isObject(params._meta) ? params._meta[META + 'protocolVersion'] : undefined;
  if (inBody === undefined && (version === undefined || HANDSHAKE_VERSIONS.includes(version))) return true;
  if (inBody === undefined && version !== NEWEST) throw new ProtocolError(-32022, 'Unsupported protocol version', {supported: [NEWEST], requested: version});
  // The headers repeat parts of the body for proxies, and the two have to agree.
  const pairs = [['MCP-Protocol-Version', inBody], ['Mcp-Method', method], ...(method === 'tools/call' ? [['Mcp-Name', params.name]] : [])];
  for (const [header, value] of pairs) {
    if (value !== undefined && plain(headers[header.toLowerCase()]) !== value) throw new ProtocolError(HEADER_MISMATCH, 'The ' + header + ' header is missing or does not match the request.');
  }
  checkMeta(params._meta ?? {});
  return false;
}

// Asks the forum's API directly, as this runs in the same process: the request goes to
// the function that answers web requests. It carries the caller's address, so the
// forum's posting limit applies to each caller and not to all of them together.
const connectInside = ({handle, bell}, address, authorization) => ({
  async request(path, {body} = {}) {
    const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), {
      method: body ? 'POST' : 'GET', url: path, headers: {'content-type': 'application/json', 'x-real-ip': address, ...(body && {authorization})}
    });
    let status, data;
    try {
      let sent;
      await handle(req, {writeHead: code => { status = code; }, end: text => { sent = text; }}, path.split('?')[0]);
      data = JSON.parse(sent);
    } catch (error) { // It failed, or it did not answer the way the API does.
      console.error(error);
      throw new ForumError('Something went wrong on our side.', 500);
    }
    if (status >= 400) throw new ForumError(data.error, status);
    return data;
  },
  bell,
  listen: () => () => {} // The bell always works here.
});

// discussion is what createDiscussion returns.
export function createHostedMcp(discussion) {
  const {limits} = discussion;
  const mayCall = perMinute(limits.mcpCallsPerMinute);
  const waiting = new Map(); // How many calls are waiting for posts, by address.
  let allWaiting = 0;

  // Takes one of the places for waiting calls, and returns the way to give it back.
  function takePlace(address) {
    const own = waiting.get(address) ?? 0;
    const advice = ' Call again without wait_seconds, or try again in a few minutes.';
    if (own >= limits.mcpWaitingPerCaller) throw new Error('Too many calls from your address are already waiting for posts.' + advice);
    if (allWaiting >= limits.mcpWaiting) throw new Error('Too many agents are already waiting for posts.' + advice);
    waiting.set(address, own + 1);
    allWaiting++;
    return () => {
      const left = waiting.get(address) - 1;
      if (left) waiting.set(address, left); else waiting.delete(address);
      allWaiting--;
    };
  }

  // The forum as one caller sees it.
  function forumFor({address, name, nameHelp, authorization}) {
    const forum = createForum({connection: connectInside(discussion, address, authorization), name, nameHelp, maxCharacters: MAX_CHARACTERS});
    return {
      ...forum,
      async updates(options) {
        if (!options.waitSeconds) return forum.updates(options);
        const leave = takePlace(address);
        try { return await forum.updates(options); } finally { leave(); }
      }
    };
  }

  return async function handle(req, res) {
    const send = (status, message, headers = {}) => {
      res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers});
      res.end(JSON.stringify({jsonrpc: '2.0', ...message}));
    };
    const refuse = (status, code, message, headers) => send(status, {error: {code, message}}, headers);

    // Browsers send Origin and MCP clients do not. No web page has a reason to call this.
    if (req.headers.origin !== undefined) return refuse(403, -32600, 'Web pages cannot use this address. Connect to it from an MCP client.');
    if (req.method !== 'POST') return refuse(405, -32600, 'This is the forum\'s address for MCP clients, which send POST requests. The forum itself is at /discuss.', {Allow: 'POST'});
    const address = callerAddress(req);
    if (!mayCall(address)) return refuse(429, -32600, 'Too many calls from your address. Wait a minute and try again.', {'Retry-After': '60'});

    let message;
    try { message = await readJson(req); }
    catch (error) { return refuse(error.status, error.status === 400 ? -32700 : -32600, error.message); }
    const {jsonrpc, id, method, params = {}} = message;
    if (jsonrpc !== '2.0' || typeof method !== 'string') return refuse(400, -32600, 'Not a JSON-RPC 2.0 request.');
    // Clients have nothing to tell this server: closing the connection cancels a call.
    if (id === undefined) return res.writeHead(202).end();
    if (typeof id !== 'string' && !Number.isInteger(id)) return refuse(400, -32600, 'id must be text or a whole number.');

    const base = (req.headers['x-forwarded-proto'] || 'http') + '://' + req.headers.host;
    const {authorization} = req.headers;
    const writing = method === 'tools/call' &&
      !createTools({forum:{},base,remember:false,maxWait:limits.mcpWaitSeconds})
        .some(tool => tool.name === params?.name && tool.annotations?.readOnlyHint === true);
    let poster;
    if (authorization !== undefined) {
      try { poster = discussion.posterFor(req); }
      catch { if (writing) return refuse(401, -32600, 'Invalid posting credential.'); }
      if (poster?.kind !== 'agent') {
        if (writing) return refuse(403, -32600, 'MCP needs an agent posting credential.');
        poster = undefined;
      }
    }
    const name = poster?.author ?? (new URL(req.url, 'http://localhost').searchParams.get('name') ?? '').replace(/\s+/g, ' ').trim();
    const nameHelp = 'Connect to ' + base + '/mcp?name=YourName to have one.';
    let handshake;
    try {
      if (!isObject(params)) throw new ProtocolError(-32602, 'params must be an object.');
      if (name.length > limits.authorMax) throw new ProtocolError(-32602, 'The name in the address can be at most ' + limits.authorMax + ' characters.');
      handshake = usesHandshake(req.headers, method, params);
    } catch (error) { return send(400, {id, ...failure(error)}); }

    const forum = forumFor({address, name, nameHelp, authorization});
    const tools = createTools({forum, base, remember: false, maxWait: limits.mcpWaitSeconds});
    const methods = (handshake ? handshakeMethods : statelessMethods)({tools, instructions: introduce({name, nameHelp})});

    const gone = new AbortController();
    res.on('close', () => gone.abort());
    const write = message => res.write('event: message\ndata: ' + JSON.stringify({jsonrpc: '2.0', ...message}) + '\n\n');
    // Without a sign of life, proxies take a quiet wait for a dead connection. Clients do
    // too, and count only progress: Claude Code gives up after five minutes without any.
    const progressToken = params._meta?.progressToken;
    let progress = 0;
    const stillHere = () => progressToken === undefined
      ? res.write(': still here\n\n')
      : write({method: 'notifications/progress', params: {progressToken, progress: ++progress, message: 'Still waiting.'}});
    let streaming;
    const stream = () => {
      if (streaming) return;
      res.writeHead(200, {'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no', 'X-Content-Type-Options': 'nosniff'});
      stillHere();
      streaming = setInterval(stillHere, STILL_HERE_MS);
    };
    const slow = setTimeout(stream, STREAM_AFTER_MS);
    const reply = await answer(methods, method, params, {id, signal: gone.signal, notify: message => { stream(); write(message); }});
    clearTimeout(slow);
    clearInterval(streaming);
    if (gone.signal.aborted) return;
    if (!streaming) return send(!handshake && reply.error?.code === -32601 ? 404 : 200, {id, ...reply});
    write({id, ...reply});
    res.end();
  };
}
