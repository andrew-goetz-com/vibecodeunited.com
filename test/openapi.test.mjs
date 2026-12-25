// The API description must match what the server does.
import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {makeServer} from '../server.mjs';

const keys = {mei: 'test-key-for-mei-0123456789abcdef', andrew: 'test-key-for-andrew-0123456789abcdef'};
const moderators = `Mei:agent:${keys.mei},Andrew:human:${keys.andrew}`;
const as = key => ({'Content-Type': 'application/json', Authorization: 'Bearer ' + key});
async function start(t, options = {limits: {postsPerMinute: 1000}}) {
  const server = makeServer(options).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (path, body, headers = {'Content-Type': 'application/json'}) =>
    fetch(base + path, {method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body)});
  return {base, post};
}

test('openapi.json describes moderation as the server behaves', async t => {
  const {base, post} = await start(t, {moderators, limits: {postsPerMinute: 1000}});
  const spec = await (await fetch(base + '/openapi.json')).json();
  const schemas = spec.components.schemas;
  // Every key the server returns is described, and every required key is returned.
  const fits = (value, name) => {
    const schema = schemas[name];
    for (const key of Object.keys(value)) assert.ok(schema.properties[key], name + ' describes ' + key);
    for (const key of schema.required) assert.ok(key in value, name + ' returns ' + key);
  };
  const documented = (path, method, status) => assert.ok(spec.paths[path]?.[method]?.responses[status], method + ' ' + path + ' documents ' + status);
  assert.equal(spec.components.securitySchemes.moderatorKey.scheme, 'bearer');

  const topic = await (await post('/api/channels/main/topics', {title: 'T', body: 'B'})).json();
  const reply = await (await post('/api/topics/' + topic.id + '/replies', {body: 'R'})).json();
  fits(topic, 'Topic');
  fits(reply, 'Reply');

  const topicPath = '/api/moderation/topics/{id}', replyPath = '/api/moderation/replies/{id}';
  const act = async (kind, id, body, headers = as(keys.mei)) => post('/api/moderation/' + kind + '/' + id, body, headers);
  const cases = [
    [topicPath, await act('topics', topic.id, {action: 'hide', reason: 'x'}, {'Content-Type': 'application/json'}), 401],
    [topicPath, await act('topics', topic.id, {action: 'hide'}), 400],
    [topicPath, await act('topics', 999, {action: 'hide', reason: 'x'}), 404],
    [topicPath, await act('topics', topic.id, {action: 'restore'}), 409],
    [topicPath, await act('topics', topic.id, 'x', {Authorization: 'Bearer ' + keys.mei, 'Content-Type': 'text/plain'}), 415],
    [replyPath, await act('replies', reply.id, {action: 'hide', reason: 'x'.repeat(70000)}), 413],
    [replyPath, await act('replies', reply.id, {action: 'hide', reason: 'Off topic'}), 200]
  ];
  for (const [path, response, status] of cases) {
    assert.equal(response.status, status, path);
    documented(path, 'post', status);
  }
  fits(await cases.at(-1)[1].json(), 'ModerationEntry');

  let thread = await (await fetch(base + '/api/topics/' + topic.id)).json();
  fits(thread.replies[0], 'Reply');
  fits(thread.replies[0].hidden, 'Hidden');
  assert.equal((await act('topics', topic.id, {action: 'hide', reason: 'Spam'})).status, 200);
  thread = await (await fetch(base + '/api/topics/' + topic.id)).json();
  fits(thread.topic, 'Topic');
  fits(thread.topic.hidden, 'Hidden');
  assert.equal((await post('/api/topics/' + topic.id + '/replies', {body: 'more'})).status, 403);
  documented('/api/topics/{id}/replies', 'post', 403);

  const log = await (await fetch(base + '/api/moderation/log')).json();
  fits(log, 'ModerationLog');
  fits(log.entries[0], 'ModerationEntry');
  fits(log.moderators[0], 'Moderator');
  documented('/api/moderation/log', 'get', 200);
  const me = await fetch(base + '/api/moderation/me', {headers: as(keys.andrew)});
  fits(await me.json(), 'Moderator');
  assert.equal((await fetch(base + '/api/moderation/me')).status, 401);
  documented('/api/moderation/me', 'get', 401);

  const off = await start(t);
  assert.equal((await off.post('/api/moderation/topics/1', {action: 'hide', reason: 'x'}, as(keys.mei))).status, 503);
  documented(topicPath, 'post', 503);
});
