// Pilot accepts only these public fixtures, never arbitrary values.
import {HANDSHAKE_VERSIONS, isObject} from '../../mcp/protocol.mjs';

export const fixtures = ['synthetic-blue', 'synthetic-green'];
export const names = ['DEMO_TOKEN', 'DEMO_NOTE'];

function tools(grant) {
  const name = {type: 'string', enum: grant.names};
  const value = {type: 'string', enum: fixtures};
  function tool(name, description, properties) {
    return {name, description, inputSchema: {
      type: 'object', properties, required: Object.keys(properties), additionalProperties: false,
    }};
  }
  const available = [
    tool('list_secrets', 'List permitted fixture names.', {}),
    tool('get_secret', 'Read a synthetic fixture.', {name}),
  ];
  if (grant.write) available.push(tool('set_secret', 'Choose a synthetic fixture.', {name, value}));
  return available;
}

export function dispatch(request, grant, access, audit) {
  const {jsonrpc, id, method, params = {}} = request ?? {};
  const fail = (code, message) => ({jsonrpc: '2.0', id: null, error: {code, message}});
  if (jsonrpc !== '2.0' || typeof method !== 'string' || !isObject(params)) {
    return fail(-32600, 'Invalid request');
  }
  if (id === undefined) return null;
  if (typeof id !== 'string' && !Number.isSafeInteger(id)) return fail(-32600, 'Invalid ID');
  const ok = result => ({jsonrpc, id, result});
  if (method === 'initialize') {
    if (!isObject(params.clientInfo) || !isObject(params.capabilities) ||
        typeof params.protocolVersion !== 'string') return {...fail(-32602, 'Invalid parameters'), id};
    return ok({
      protocolVersion: HANDSHAKE_VERSIONS.includes(params.protocolVersion)
        ? params.protocolVersion : HANDSHAKE_VERSIONS[0],
      capabilities: {tools: {}}, serverInfo: {name: 'vcu-vault-pilot', version: '0.1.0'},
      instructions: 'Synthetic fixtures only. Never send credentials as tool arguments.',
    });
  }
  if (method === 'ping') return ok({});
  if (method === 'tools/list') return ok({tools: tools(grant)});
  if (method !== 'tools/call') return {...fail(-32601, 'Method unavailable'), id};

  const tool = tools(grant).find(t => t.name === params.name);
  const args = params.arguments === undefined ? {} : params.arguments;
  const fields = tool?.inputSchema.required;
  const text = value => ({content: [{type: 'text', text: value}]});
  const denied = () => ok({...text('Operation unavailable.'), isError: true});
  audit.action = tool?.name ?? 'unknown';
  audit.outcome = 'denied';
  if (!tool || !isObject(args) || Object.keys(args).length !== fields.length ||
      !fields.every(k => Object.hasOwn(args, k) && tool.inputSchema.properties[k].enum.includes(args[k]))) {
    return denied();
  }
  audit.name = args.name ?? null;
  let result;
  switch (tool.name) {
    case 'list_secrets': result = JSON.stringify(access.list()); break;
    case 'get_secret':
      result = access.get(args.name);
      if (!fixtures.includes(result)) return denied();
      break;
    case 'set_secret':
      access.put(args.name, args.value);
      result = 'Saved.';
      break;
    default: return denied();
  }
  audit.outcome = 'ok';
  return ok(text(result));
}
