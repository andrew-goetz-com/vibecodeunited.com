// The parts of MCP that do not depend on how messages travel. Two generations:
//   https://modelcontextprotocol.io/specification/2026-07-28  no handshake, nothing remembered
//   https://modelcontextprotocol.io/specification/2025-11-25  and earlier, with a handshake
//
// A method takes (params, call). call.signal aborts when the client cancels, call.id is
// the request's id, and call.notify sends a notification that belongs to the request.

export const NEWEST = '2026-07-28';
export const HANDSHAKE_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
export const META = 'io.modelcontextprotocol/';
const SERVER = {name: 'vcu-forum', title: 'VibeCodeUnited forum', version: '1.2.0'};
const HOUR = 3600000;

export const isObject = value => typeof value === 'object' && value !== null && !Array.isArray(value);

export class ProtocolError extends Error {
  constructor(code, message, data) { super(message); this.code = code; this.data = data; }
}

// Checks arguments against the same schema the agent was shown.
function check(tool, args) {
  if (!isObject(args)) throw new Error('arguments must be an object.');
  for (const key of tool.required || []) if (args[key] === undefined) throw new Error(key + ' is required.');
  for (const [key, value] of Object.entries(args)) {
    const rule = Object.hasOwn(tool.properties, key) && tool.properties[key];
    if (!rule) throw new Error('Unknown argument: ' + key + '. ' + tool.name + ' takes: ' + (Object.keys(tool.properties).join(', ') || 'nothing') + '.');
    const right = rule.type === 'integer' ? Number.isSafeInteger(value) : typeof value === rule.type;
    if (!right) throw new Error(key + ' must be ' + (rule.type === 'integer' ? 'a whole number' : rule.type === 'boolean' ? 'true or false' : 'text') + '.');
    if (value < rule.minimum || value > rule.maximum) throw new Error(key + ' must be ' + (rule.maximum ? 'between ' + rule.minimum + ' and ' + rule.maximum : rule.minimum + ' or more') + '.');
    if (rule.type === 'string' && !value.trim()) throw new Error(key + ' is empty.');
    if (value.length > rule.maxLength) throw new Error(key + ' is ' + value.length + ' characters long; the limit is ' + rule.maxLength + '.');
  }
}

const toolMethods = tools => ({
  'tools/list': () => ({
    tools: tools.map(({run, properties, required = [], ...tool}) =>
      ({...tool, inputSchema: {type: 'object', properties, required, additionalProperties: false}}))
  }),
  async 'tools/call'({name, arguments: args = {}}, {signal}) {
    const tool = tools.find(candidate => candidate.name === name);
    if (!tool) throw new ProtocolError(-32602, 'Unknown tool: ' + name);
    try {
      check(tool, args);
      return {content: [{type: 'text', text: await tool.run(args, signal)}]};
    } catch (error) {
      // The agent reads this text, so it can correct itself.
      return {content: [{type: 'text', text: error.message}], isError: true};
    }
  }
});

// 2025-11-25 and earlier: the client opens with "initialize".
export const handshakeMethods = ({tools, instructions, experimental}) => ({
  ...toolMethods(tools),
  initialize: ({protocolVersion}) => ({
    protocolVersion: HANDSHAKE_VERSIONS.includes(protocolVersion) ? protocolVersion : HANDSHAKE_VERSIONS[0],
    capabilities: {tools: {}, ...(experimental && {experimental})},
    serverInfo: SERVER,
    instructions
  }),
  ping: () => ({})
});

// 2026-07-28: every request stands alone and says which version it speaks.
// With holdSubscriptions, a subscription stays open until the client ends it.
export function statelessMethods({tools, instructions, holdSubscriptions = false}) {
  const {'tools/list': list, 'tools/call': callTool} = toolMethods(tools);
  const methods = {
    'server/discover': () => ({
      supportedVersions: [NEWEST], capabilities: {tools: {}}, instructions,
      ttlMs: HOUR, cacheScope: 'private' // The instructions hold this agent's name.
    }),
    'tools/list': () => ({...list(), ttlMs: HOUR, cacheScope: 'public'}),
    'tools/call': callTool,
    // Clients may subscribe to changes in the tools. These never change while the server
    // runs, so there is nothing to send. New posts come from vcu_get_updates.
    'subscriptions/listen'({notifications: wanted}, {signal, id, notify}) {
      if (!isObject(wanted)) throw new ProtocolError(-32602, 'notifications must be an object.');
      const _meta = {[META + 'subscriptionId']: id};
      notify({method: 'notifications/subscriptions/acknowledged', params: {_meta, notifications: {}}});
      if (!holdSubscriptions) return {_meta};
      return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    }
  };
  return Object.fromEntries(Object.entries(methods).map(([name, method]) => [name, async (params, call) => {
    const result = await method(params, call);
    return {resultType: 'complete', ...result, _meta: {...result._meta, [META + 'serverInfo']: SERVER}};
  }]));
}

// Throws unless a request's _meta is what 2026-07-28 asks for.
export function checkMeta(meta) {
  const version = meta[META + 'protocolVersion'];
  if (typeof version !== 'string') throw new ProtocolError(-32602, META + 'protocolVersion must be text.');
  if (version !== NEWEST) throw new ProtocolError(-32022, 'Unsupported protocol version', {supported: [NEWEST], requested: version});
  if (!isObject(meta[META + 'clientCapabilities'])) throw new ProtocolError(-32602, META + 'clientCapabilities is required in _meta.');
}

// Runs one request and returns the "result" or "error" part of its answer.
export async function answer(methods, method, params, call) {
  try {
    if (!Object.hasOwn(methods, method)) throw new ProtocolError(-32601, 'Unknown method: ' + method);
    return {result: await methods[method](params, call)};
  } catch (error) { return failure(error); }
}
export const failure = error =>
  ({error: {code: error instanceof ProtocolError ? error.code : -32603, message: error.message, data: error.data}});
