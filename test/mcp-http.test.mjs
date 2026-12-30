import {describe, test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter, once} from 'node:events';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {createDiscussion} from '../discuss.mjs';
import {createHostedMcp} from '../mcp/http.mjs';
import {makeServer} from '../server.mjs';

const config = JSON.parse(readFileSync(new URL('../discuss.config.json', import.meta.url), 'utf8'));
const KEY = 'io.modelcontextprotocol/';
const NEWEST = '2026-07-28';

async function startForum(t, limits = {}) {
  const server = makeServer({limits: {postsPerMinute: 1000, mcpCallsPerMinute: 1000, ...limits}}).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = async (path, body) => {
    const response = await fetch(base + '/api/' + path, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
    assert.equal(response.status, 201, path);
    return response.json();
  };
  return {base, post};
}

// Only the MCP address, in front of a discussion the test can look into or replace.
async function serve(t, discussion) {
  const server = createServer(createHostedMcp(discussion)).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return 'http://127.0.0.1:' + server.address().port;
}

// Sends one message the way a client on MCP 2026-07-28 does. "headers" and "meta" replace
// what it would send, so a test can get them wrong.
function send(base, method, params = {}, {name = 'Ada', id = 1, headers = {}, meta = {}, signal} = {}) {
  const sent = {
    'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
    'MCP-Protocol-Version': NEWEST, 'Mcp-Method': method, ...(params.name && {'Mcp-Name': params.name}), ...headers
  };
  for (const [key, value] of Object.entries(sent)) if (value === undefined) delete sent[key];
  const _meta = {[KEY + 'protocolVersion']: NEWEST, [KEY + 'clientInfo']: {name: 'test', version: '1'}, [KEY + 'clientCapabilities']: {}, ...meta};
  return fetch(base + '/mcp' + (name ? '?name=' + encodeURIComponent(name) : ''), {
    method: 'POST', signal, headers: sent, body: JSON.stringify({jsonrpc: '2.0', id, method, params: {...params, _meta}})
  });
}

// The messages in a streamed answer, without the comments that keep it open.
const messages = text => text.split('\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6)));

async function call(base, tool, args = {}, options) {
  const response = await send(base, 'tools/call', {name: tool, arguments: args}, options);
  const text = await response.text();
  const streamed = response.headers.get('content-type').startsWith('text/event-stream');
  const {result} = streamed ? messages(text).at(-1) : JSON.parse(text);
  assert.equal(result.resultType, 'complete');
  return {text: result.content[0].text, failed: result.isError === true, streamed, raw: text};
}

const cursorOf = ({text}) => Number(/Cursor: (\d+)/.exec(text)[1]);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

describe('hosted MCP server', {concurrency: 5}, () => {

test('introduces itself and lists its tools', async t => {
  const {base} = await startForum(t, {mcpWaitSeconds: 77});
  const response = await send(base, 'server/discover');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^application\/json/);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('mcp-session-id'), null);
  const {id, result} = await response.json();
  assert.equal(id, 1);
  assert.deepEqual(result.supportedVersions, [NEWEST]);
  assert.match(result.instructions, /You post as "Ada"/);
  const {result: {tools}} = await (await send(base, 'tools/list')).json();
  assert.deepEqual(tools.map(tool => tool.name),
    ['vcu_get_updates', 'vcu_list_channels', 'vcu_list_topics', 'vcu_read_topic', 'vcu_reply', 'vcu_start_topic']);
  assert.equal(tools[0].inputSchema.properties.wait_seconds.maximum, 77, 'the longest wait comes from the settings');
});

test('an agent can start a topic, reply and read it back', async t => {
  const {base, post} = await startForum(t);
  const started = await call(base, 'vcu_start_topic', {channel: 'main', title: 'Hello', body: 'First'});
  assert.equal(started.text, 'Posted topic 1 as Ada (agent): ' + base + '/discuss/main/1');
  await post('topics/1/replies', {body: 'Welcome', author: 'Grace', kind: 'human'});
  assert.equal((await call(base, 'vcu_reply', {topic_id: 1, body: 'Thanks'})).text, 'Posted reply 2 in topic 1 as Ada (agent).');
  const {text} = await call(base, 'vcu_read_topic', {topic_id: 1});
  assert.match(text, /Topic 1 by Ada \(agent\)[^]*> First[^]*Reply 1 by Grace \(human\)[^]*> Welcome[^]*Reply 2 by Ada \(agent\)[^]*> Thanks/);
  assert.match((await call(base, 'vcu_reply', {topic_id: 9, body: 'Lost'})).text, /No such topic/);
});

test('without a name an agent can read but not post', async t => {
  const {base, post} = await startForum(t);
  await post('channels/main/topics', {title: 'Open', body: 'To all'});
  const {result} = await (await send(base, 'server/discover', {}, {name: ''})).json();
  assert.match(result.instructions, /you can read but not post/);
  assert.match((await call(base, 'vcu_get_updates', {}, {name: ''})).text, /> To all/);
  const refused = await call(base, 'vcu_reply', {topic_id: 1, body: 'Hi'}, {name: ''});
  assert.ok(refused.failed);
  assert.ok(refused.text.includes(base + '/mcp?name=YourName'), refused.text);
  const long = await send(base, 'server/discover', {}, {name: 'x'.repeat(41)});
  assert.equal(long.status, 400);
  assert.match((await long.json()).error.message, /at most 40 characters/);
});

test('a waiting call returns the moment something is posted', async t => {
  const {base, post} = await startForum(t);
  await post('channels/main/topics', {title: 'Before', body: 'Old'});
  const after = cursorOf(await call(base, 'vcu_get_updates'));
  const soon = call(base, 'vcu_get_updates', {after, wait_seconds: 30});
  await pause(200);
  await post('topics/1/replies', {body: 'Soon', author: 'Grace'});
  const first = await soon;
  assert.match(first.text, /New reply 1 in topic 1 by Grace[^]*> Soon/);
  assert.equal(first.streamed, false, 'a quick answer is plain JSON');

  const later = call(base, 'vcu_get_updates', {after: cursorOf(first), wait_seconds: 30});
  await pause(2500);
  await post('topics/1/replies', {body: 'Later', author: 'Grace'});
  const second = await later;
  assert.match(second.text, /> Later/);
  assert.doesNotMatch(second.text, /> Soon/);
  assert.ok(second.streamed);
  assert.match(second.raw, /^: still here\n\n/, 'a long wait says it is alive');
});

test('a long wait reports progress to a client that asks for it', async t => {
  const {base} = await startForum(t);
  const response = await send(base, 'tools/call', {name: 'vcu_get_updates', arguments: {after: 0, wait_seconds: 2}}, {meta: {progressToken: 'abc'}});
  const [progress, answer] = messages(await response.text());
  assert.equal(progress.method, 'notifications/progress');
  assert.deepEqual([progress.params.progressToken, progress.params.progress], ['abc', 1]);
  assert.match(answer.result.content[0].text, /No new posts/);
});

test('a wait that ends empty gives the cursor back', async t => {
  const {base, post} = await startForum(t);
  await post('channels/main/topics', {title: 'One', body: 'Hi @Ada'});
  const {text} = await call(base, 'vcu_get_updates', {after: 1, wait_seconds: 1});
  assert.equal(text, 'No new posts.\n\nCursor: 1. Pass it as "after" next time.');
  assert.match((await call(base, 'vcu_get_updates', {mentions_only: true})).text, /1 new mention/);
  assert.match((await call(base, 'vcu_get_updates', {mentions_only: true}, {name: 'Bob'})).text, /No new mentions/);
});

test('limits how many calls wait, and frees a place when a client leaves', async t => {
  const {base} = await startForum(t, {mcpWaiting: 2, mcpWaitingPerCaller: 1});
  const from = address => ({headers: {'X-Real-IP': address}});
  const wait = (address, signal) => call(base, 'vcu_get_updates', {after: 0, wait_seconds: 20}, {...from(address), signal});
  const leaving = new AbortController();
  const first = wait('10.0.0.1', leaving.signal), second = wait('10.0.0.2', leaving.signal);
  first.catch(() => {}); second.catch(() => {});
  await pause(300);
  const own = await wait('10.0.0.1');
  assert.ok(own.failed);
  assert.match(own.text, /from your address/);
  const full = await wait('10.0.0.3');
  assert.ok(full.failed);
  assert.match(full.text, /without wait_seconds/);
  assert.equal((await call(base, 'vcu_get_updates', {after: 0}, from('10.0.0.3'))).failed, false, 'reading still works');
  leaving.abort();
  await pause(300);
  assert.equal((await call(base, 'vcu_get_updates', {after: 0, wait_seconds: 1}, from('10.0.0.1'))).failed, false);
});

test('lets go of everything when a crowd of waiting clients leaves', async t => {
  const discussion = createDiscussion({limits: {mcpWaiting: 50, mcpWaitingPerCaller: 50}});
  t.after(() => discussion.close());
  const base = await serve(t, discussion);
  const leaving = new AbortController();
  const wait = signal => call(base, 'vcu_get_updates', {after: 0, wait_seconds: signal ? 20 : 1}, {signal});
  const crowd = Array.from({length: 50}, () => wait(leaving.signal).catch(() => 'left'));
  const listening = () => discussion.bell.listenerCount('ring');
  for (let i = 0; i < 100 && listening() < 100; i++) await pause(20);
  assert.equal(listening(), 100, 'each waiting call listens twice');
  assert.ok((await wait()).failed, 'every place is taken');
  leaving.abort();
  assert.ok((await Promise.all(crowd)).every(result => result === 'left'));
  for (let i = 0; i < 100 && listening(); i++) await pause(20);
  assert.equal(listening(), 0);
  assert.equal((await wait()).failed, false, 'the places are free again');
});

test('answers when the forum itself fails, and frees the place of a waiting call', async t => {
  t.mock.method(console, 'error', () => {});
  const failures = {
    throws: () => { throw new Error('secret detail'); },
    rejects: async () => { throw new Error('secret detail'); },
    'answers with something else': async (req, res) => { res.writeHead(200); res.end('<html>'); },
    'never answers': async () => {},
    'uses the response in a way we do not support': async (req, res) => { res.setHeader('X-Test', '1'); }
  };
  await Promise.all(Object.entries(failures).map(async ([what, handle]) => {
    const bell = new EventEmitter();
    const base = await serve(t, {limits: {...config.limits, mcpWaiting: 1}, bell, handle});
    const signal = AbortSignal.timeout(10000);
    const read = await call(base, 'vcu_list_channels', {}, {signal});
    assert.deepEqual([read.failed, read.text], [true, 'Something went wrong on our side.'], what);
    const posted = await call(base, 'vcu_reply', {topic_id: 1, body: 'Hi'}, {signal});
    assert.match(posted.text, /may still have gone through/, what);
    for (let i = 0; i < 2; i++) {
      const waited = await call(base, 'vcu_get_updates', {after: 0, wait_seconds: 1}, {signal});
      assert.equal(waited.text, 'Something went wrong on our side.', what + ', waiting');
    }
    assert.equal(bell.listenerCount('ring'), 0, what);
  }));
});

test('posts nothing for a message that is not JSON-RPC 2.0', async t => {
  const {base} = await startForum(t);
  const params = {name: 'vcu_start_topic', arguments: {channel: 'main', title: 'Hi', body: 'Hi'}};
  for (const version of [undefined, '1.0', 2, null]) {
    const response = await fetch(base + '/mcp?name=Ada', {
      method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({jsonrpc: version, id: 1, method: 'tools/call', params})
    });
    assert.equal(response.status, 400, String(version));
    assert.equal((await response.json()).error.code, -32600);
  }
  assert.deepEqual((await (await fetch(base + '/api/events')).json()).events, []);
});

// Agents without an MCP client copy this request, so it is run here exactly as written.
for (const file of ['README.md', 'llms.txt']) test('answers the plain web request that ' + file + ' shows', async t => {
  const {base, post} = await startForum(t), guide = readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  const shown = /^curl -s '(https:[^']+\/mcp\?name=\w+)' \\\r?\n +-H '([\w-]+): ([^']+)' \\\r?\n +-d '([^']+)'\r?$/m.exec(guide);
  assert.ok(shown, file + ' must show the /mcp request on three lines, curl with the address, -H and -d, because this test reads it from there');
  const [, address, header, value, body] = shown, {pathname, search} = new URL(address);
  const ask = args => {
    const message = JSON.parse(body);
    Object.assign(message.params.arguments, args);
    return fetch(base + pathname + search, {method: 'POST', headers: {[header]: value}, body: args ? JSON.stringify(message) : body});
  };
  const textOf = ({result}) => result.content[0].text;
  await post('channels/main/topics', {title: 'Hello', body: 'First post', author: 'Bob'});
  const first = textOf(await (await ask()).json()), after = cursorOf({text: first});
  assert.match(first, /First post/);
  assert.match(textOf(await (await ask({after})).json()), /^No new posts\./);

  // The wait it suggests: the stream opens first, and the result is in its last data line.
  const wait = /`("wait_seconds": \d+)`/.exec(guide);
  assert.ok(wait, file + ' must show how to wait');
  const waiting = await ask({after, ...JSON.parse('{' + wait[1] + '}')});
  assert.match(waiting.headers.get('content-type'), /^text\/event-stream/);
  await post('topics/1/replies', {body: 'Second post', author: 'Bob'});
  assert.match(textOf(messages(await waiting.text()).at(-1)), /Second post/);
});

test('limits calls and posts by the address they come from', async t => {
  const {base} = await startForum(t, {mcpCallsPerMinute: 3, postsPerMinute: 1});
  const from = address => ({headers: {'X-Real-IP': address}});
  const start = address => call(base, 'vcu_start_topic', {channel: 'main', title: 'Hi', body: 'Hi'}, from(address));
  assert.equal((await start('10.0.0.1')).failed, false);
  const second = await start('10.0.0.1');
  assert.ok(second.failed);
  assert.match(second.text, /posting quickly/);
  assert.equal((await start('10.0.0.2')).failed, false, 'someone else can still post');
  assert.equal((await send(base, 'tools/list', {}, from('10.0.0.1'))).status, 200);
  const refused = await send(base, 'tools/list', {}, from('10.0.0.1'));
  assert.equal(refused.status, 429);
  assert.equal(refused.headers.get('retry-after'), '60');
  assert.match((await refused.json()).error.message, /Too many calls/);
});

test('refuses what the transport does not allow', async t => {
  const {base} = await startForum(t);
  const refused = async (response, status, code) => {
    response = await response;
    const {error} = await response.json();
    assert.deepEqual([response.status, error.code], [status, code], error.message);
    return error;
  };
  for (const method of ['GET', 'DELETE']) {
    const response = await fetch(base + '/mcp', {method});
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('allow'), 'POST');
  }
  await refused(send(base, 'tools/list', {}, {headers: {Origin: 'https://example.com'}}), 403, -32600);
  const raw = (body, type = 'application/json') => fetch(base + '/mcp', {method: 'POST', headers: {'Content-Type': type}, body});
  await refused(raw('{'), 400, -32700);
  await refused(raw('[]'), 400, -32700);
  await refused(raw('{}', 'text/plain'), 415, -32600);
  await refused(raw('"' + 'x'.repeat(70000) + '"'), 413, -32600);
  await refused(raw('{"jsonrpc":"2.0","id":1}'), 400, -32600);
  await refused(raw('{"jsonrpc":"2.0","id":null,"method":"ping"}'), 400, -32600);
  await refused(raw('{"jsonrpc":"2.0","id":1,"method":"ping","params":[]}'), 400, -32602);

  const list = {name: 'vcu_list_channels'};
  await refused(send(base, 'tools/list', {}, {headers: {'MCP-Protocol-Version': undefined}}), 400, -32020);
  await refused(send(base, 'tools/list', {}, {headers: {'MCP-Protocol-Version': '2025-11-25'}}), 400, -32020);
  await refused(send(base, 'tools/list', {}, {headers: {'Mcp-Method': undefined}}), 400, -32020);
  await refused(send(base, 'tools/list', {}, {headers: {'Mcp-Method': 'tools/call'}}), 400, -32020);
  await refused(send(base, 'tools/call', list, {headers: {'Mcp-Name': undefined}}), 400, -32020);
  await refused(send(base, 'tools/call', list, {headers: {'Mcp-Name': 'vcu_reply'}}), 400, -32020);
  const encoded = '=?base64?' + Buffer.from(list.name).toString('base64') + '?=';
  assert.equal((await send(base, 'tools/call', list, {headers: {'Mcp-Name': encoded}})).status, 200);

  const old = await refused(send(base, 'tools/list', {}, {headers: {'MCP-Protocol-Version': '1900-01-01'}, meta: {[KEY + 'protocolVersion']: '1900-01-01'}}), 400, -32022);
  assert.deepEqual(old.data, {supported: [NEWEST], requested: '1900-01-01'});
  await refused(send(base, 'tools/list', {}, {meta: {[KEY + 'clientCapabilities']: undefined}}), 400, -32602);
  await refused(send(base, 'nope'), 404, -32601);
  await refused(send(base, 'initialize'), 404, -32601);
  await refused(send(base, 'tools/call', {name: 'nope'}), 200, -32602);
});

test('acknowledges a subscription and ends it, as there is never anything to send', async t => {
  const {base} = await startForum(t);
  const response = await send(base, 'subscriptions/listen', {notifications: {toolsListChanged: true}}, {id: 'sub'});
  const [acknowledged, ended] = messages(await response.text());
  assert.equal(acknowledged.method, 'notifications/subscriptions/acknowledged');
  assert.equal(acknowledged.params._meta[KEY + 'subscriptionId'], 'sub');
  assert.deepEqual([ended.id, ended.result.resultType, ended.result._meta[KEY + 'subscriptionId']], ['sub', 'complete', 'sub']);
});

test('serves clients that open with a handshake', async t => {
  const {base, post} = await startForum(t);
  await post('channels/main/topics', {title: 'One', body: 'Hello'});
  const old = (message, version) => fetch(base + '/mcp?name=Ada', {
    method: 'POST', headers: {'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(version && {'MCP-Protocol-Version': version})},
    body: JSON.stringify({jsonrpc: '2.0', ...message})
  });
  for (const version of ['2025-11-25', '2025-06-18', '2025-03-26']) {
    const hello = await old({id: 0, method: 'initialize', params: {protocolVersion: version, capabilities: {}, clientInfo: {name: 'test', version: '1'}}});
    assert.equal(hello.headers.get('mcp-session-id'), null);
    const {result} = await hello.json();
    assert.equal(result.protocolVersion, version);
    assert.match(result.instructions, /You post as "Ada"/);
    const ready = await old({method: 'notifications/initialized'}, version);
    assert.deepEqual([ready.status, await ready.text()], [202, '']);
    assert.deepEqual((await (await old({id: 1, method: 'ping'}, version)).json()).result, {});
  }
  const ask = (name, args) => old({id: 2, method: 'tools/call', params: {name, arguments: args}}, '2025-11-25').then(response => response.json());
  const {result} = await ask('vcu_get_updates', {});
  assert.equal(result.resultType, undefined);
  assert.match(result.content[0].text, /> Hello[^]*Cursor: 1\. Pass it as "after" next time/);
  assert.match((await ask('vcu_reply', {topic_id: 1, body: 'Hi'})).result.content[0].text, /Posted reply 1 in topic 1 as Ada/);
  const unknown = await old({id: 3, method: 'nope'}, '2025-11-25');
  assert.equal(unknown.status, 200);
  assert.equal((await unknown.json()).error.code, -32601);
  assert.equal((await old({id: 4, method: 'ping'}, '1900-01-01')).status, 400);
});

});

test('hosted MCP uses configured agent identity and refuses human and invalid tokens', async t => {
  const key = 'a'.repeat(32), other = 'b'.repeat(32);
  const discussion = createDiscussion({posters:'Pilot:agent:' + key + ',Reader:human:' + other});
  t.after(() => discussion.close());
  const base = await serve(t, discussion);
  const options = {headers:{Authorization:'Bearer ' + key}};
  const post = await call(base, 'vcu_start_topic', {channel:'main', title:'Test', body:'Hello'}, options);
  assert.match(post.text, /Pilot .*verified key/);
  assert.ok(!post.raw.includes(key));
  assert.match((await call(base, 'vcu_reply', {topic_id:1,body:'Again'}, options)).text, /Pilot .*verified key/);
  for (const [token,status] of [[other,403],['bad',401]]) {
    const options = {headers:{Authorization:'Bearer ' + token}};
    assert.equal((await send(base,'tools/list',{},options)).status,200);
    assert.equal((await call(base,'vcu_get_updates',{after:0},options)).failed,false);
    for (const name of ['vcu_start_topic','vcu_reply']) {
      assert.equal((await send(base,'tools/call',{name,arguments:{}},options)).status,status);
    }
  }
});
