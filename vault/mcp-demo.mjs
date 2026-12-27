// Internal stdio demo only. Never connect this entry point to a real vault.
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {HANDSHAKE_VERSIONS, isObject} from '../mcp/protocol.mjs';
import {grantVaultAccess} from './access.mjs';
import {openVaultStore} from './store.mjs';

const writable = process.argv.length === 3 && process.argv[2] === '--demo-write';
if (!writable && process.argv.length !== 2) {
  console.error('Usage: node vault/mcp-demo.mjs [--demo-write]');
  process.exit(1);
}

const names = ['DEMO_TOKEN', 'DEMO_NOTE'];
const scope = {project: 'demo', env: 'sandbox', names,
  actions: writable ? ['list', 'get', 'put'] : ['list', 'get']};
const key = randomBytes(32);
const store = openVaultStore(':memory:', new Map([[1, key]]), 1);
store.put({...scope, name: names[0]}, 'synthetic-example');
const {access, revoke} = grantVaultAccess(store, scope);

const name = {type: 'string', enum: names};
const value = {type: 'string', pattern: '^synthetic-', maxLength: 1024};
function tool(name, description, properties) {
  return {name, description, inputSchema: {
    type: 'object', properties, required: Object.keys(properties), additionalProperties: false,
  }};
}
const tools = [
  tool('list_secrets', 'List available demo names only.', {}),
  tool('get_secret', 'Return one synthetic value to the client.', {name}),
];
if (writable) tools.push(tool('set_secret', 'Set one synthetic value for this session only.', {name, value}));

// Only fixed labels cross into diagnostics. No request IDs, arguments, results or exceptions.
function receipt(action, outcome) {
  console.error(JSON.stringify({time: new Date().toISOString(), actor: 'demo-stdio',
    project: scope.project, env: scope.env, action, outcome}));
}
function callTool(params) {
  const selected = tools.find(t => t.name === params.name);
  const args = params.arguments === undefined ? {} : params.arguments;
  const action = selected?.name ?? 'unknown';
  const content = text => ({content: [{type: 'text', text}]});
  try {
    if (!selected || !isObject(args)) throw new Error();
    const required = selected.inputSchema.required;
    if (Object.keys(args).length !== required.length ||
        required.some(field => !Object.hasOwn(args, field))) throw new Error();
    let text;
    switch (action) {
      case 'list_secrets':
        text = JSON.stringify(access.list());
        break;
      case 'get_secret':
        text = access.get(args.name);
        if (text === null) throw new Error();
        break;
      case 'set_secret':
        if (typeof args.value !== 'string' || !args.value.startsWith('synthetic-') ||
            args.value.length > value.maxLength) throw new Error();
        access.put(args.name, args.value);
        text = 'Saved for this demo session.';
        break;
      default:
        throw new Error();
    }
    receipt(action, 'ok');
    return content(text);
  } catch {
    receipt(action, 'failed');
    return {...content('Demo operation unavailable.'), isError: true};
  }
}

let phase = 'new';
const fail = (id, code, message) => ({id, error: {code, message}});
function receive(line) {
  let request;
  try { request = JSON.parse(line); }
  catch { return fail(null, -32700, 'Invalid JSON'); }
  const {jsonrpc, id, method, params = {}} = request ?? {};
  if (jsonrpc !== '2.0' || typeof method !== 'string') return fail(null, -32600, 'Invalid request');
  if (id === undefined) {
    if (phase === 'starting' && method === 'notifications/initialized' && isObject(params)) phase = 'ready';
    return;
  }
  if (typeof id !== 'string' && !Number.isSafeInteger(id)) return fail(null, -32600, 'Invalid request');
  if (!isObject(params)) return fail(id, -32602, 'Invalid parameters');
  if (method === 'ping') return {id, result: {}};
  if (method === 'initialize' && phase === 'new') {
    if (typeof params.protocolVersion !== 'string' || !isObject(params.clientInfo) ||
        !isObject(params.capabilities)) return fail(id, -32602, 'Invalid initialization');
    phase = 'starting';
    return {id, result: {
      protocolVersion: HANDSHAKE_VERSIONS.includes(params.protocolVersion)
        ? params.protocolVersion : HANDSHAKE_VERSIONS[0],
      serverInfo: {name: 'vcu-vault-demo', version: '0.1.0'}, capabilities: {tools: {}},
      instructions: 'Synthetic examples only. Never send real credentials. Values reset on exit.',
    }};
  }
  if (phase !== 'ready') return fail(id, -32002, 'Initialize first');
  if (method === 'tools/list') return {id, result: {tools}};
  if (method === 'tools/call') return {id, result: callTool(params)};
  return fail(id, -32601, 'Method unavailable');
}

// One complete synchronous operation per line. Bound partial lines before parsing.
process.stdin.setEncoding('utf8');
let pending = '';
try {
  for await (const chunk of process.stdin) {
    const lines = (pending + chunk).split('\n');
    pending = lines.pop();
    for (const line of lines) {
      if (line.length > 16384) throw new Error();
      const reply = receive(line);
      if (reply && !process.stdout.write(JSON.stringify({jsonrpc: '2.0', ...reply}) + '\n')) {
        await once(process.stdout, 'drain');
      }
    }
    if (pending.length > 16384) throw new Error();
  }
} catch {
  console.error('Demo input or output failed.');
  process.exitCode = 1;
} finally {
  revoke();
  store.close();
  key.fill(0);
}
