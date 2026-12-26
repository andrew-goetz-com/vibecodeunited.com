import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {once} from 'node:events';
import {get} from 'node:http';
import {makeServer} from '../server.mjs';

const key = 'synthetic-device-key-for-local-test';
const otherKey = 'another-synthetic-device-key-local';
const identitySecret = 'synthetic-local-identity-secret';
const codeFor = value => createHmac('sha256', identitySecret).update(value).digest('hex').slice(0, 8);
const blockedCode = codeFor(key);
const headers = {'Content-Type': 'application/json'};

async function start(t, options = {}) {
  const server = makeServer({identitySecret, limits: {postsPerMinute: 1000}, ...options}).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (path, body) => fetch(base + path, {method: 'POST', headers, body: JSON.stringify(body)});
  return {base, post};
}

test('a blocked derived code rejects topics and replies without inserts or events', {timeout: 5000}, async t => {
  const {base, post} = await start(t, {deviceBlocklist: [blockedCode]});
  const stream = get(base + '/api/stream');
  const [response] = await once(stream, 'response');
  let streamText = '';
  response.setEncoding('utf8');
  t.after(() => stream.destroy());

  const rejectedTopic = await post('/api/channels/main/topics', {
    title: 'Synthetic blocked topic', body: 'No write', key, code: codeFor(otherKey)
  });
  assert.equal(rejectedTopic.status, 403);
  assert.deepEqual(await rejectedTopic.json(), {error: 'This post cannot be published.'});
  assert.deepEqual((await (await fetch(base + '/api/events')).json()).events, []);
  assert.deepEqual((await (await fetch(base + '/api/channels/main/topics')).json()).topics, []);

  const allowedTopic = await (await post('/api/channels/main/topics', {
    title: 'Synthetic allowed topic', body: 'Anonymous'
  })).json();
  const rejectedReply = await post('/api/topics/' + allowedTopic.id + '/replies', {
    body: 'No write', key, code: codeFor(otherKey)
  });
  assert.equal(rejectedReply.status, 403);
  assert.deepEqual(await rejectedReply.json(), {error: 'This post cannot be published.'});

  const thread = await (await fetch(base + '/api/topics/' + allowedTopic.id)).json();
  assert.equal(thread.topic.replies, 0);
  assert.deepEqual(thread.replies, []);
  const feed = await (await fetch(base + '/api/events')).json();
  assert.deepEqual(feed.events.map(event => event.type), ['topic']);

  // An allowed reply gives us a barrier on the same ordered stream, without sleeps.
  const allowedReply = await post('/api/topics/' + allowedTopic.id + '/replies', {
    body: 'Allowed reply'
  });
  assert.equal(allowedReply.status, 201);
  for await (const chunk of response) {
    streamText += chunk;
    if (streamText.split('\n\n').slice(0, -1).some(frame => frame.startsWith('event: reply\n'))) break;
  }

  const eventFrames = streamText.split('\n\n').filter(frame => frame.startsWith('event: ')).map(frame => {
    const lines = frame.split('\n');
    return {type: lines.find(line => line.startsWith('event: ')).slice(7),
      data: JSON.parse(lines.find(line => line.startsWith('data: ')).slice(6))};
  });
  assert.deepEqual(eventFrames.map(({type, data}) =>
    type === 'topic' ? [type, data.title] : [type, data.reply.body]), [
    ['topic', 'Synthetic allowed topic'],
    ['reply', 'Allowed reply']
  ]);
});

test('anonymous and other-code posts work, and client-supplied codes are ignored', async t => {
  const {base, post} = await start(t, {deviceBlocklist: [blockedCode]});
  const anonymous = await post('/api/channels/main/topics', {
    title: 'Anonymous', body: 'No device key', code: blockedCode
  });
  assert.equal(anonymous.status, 201);
  assert.equal((await anonymous.json()).code, null);

  const topic = await (await fetch(base + '/api/channels/main/topics')).json();
  const reply = await post('/api/topics/' + topic.topics[0].id + '/replies', {
    body: 'Other device', key: otherKey
  });
  assert.equal(reply.status, 201);
  assert.equal((await reply.json()).code, codeFor(otherKey));

  const channels = await (await fetch(base + '/api/channels')).text();
  assert.equal(channels.includes(blockedCode), false);
});

test('blocklist config validation and 403 schema placement', async t => {
  for (const deviceBlocklist of ['', 'not-a-list', ['ABCDEF12'], ['1234567'], [123]]) {
    assert.throws(() => makeServer({identitySecret, deviceBlocklist}), {
      name: 'TypeError',
      message: 'deviceBlocklist must be an array of lowercase 8-character display codes.'
    });
  }

  const {base} = await start(t, {deviceBlocklist: [blockedCode]});
  const spec = await (await fetch(base + '/openapi.json')).json();
  assert.equal(spec.paths['/api/channels/{channel}/topics'].get.responses['403'], undefined);
  assert.ok(spec.paths['/api/channels/{channel}/topics'].post.responses['403']);
  assert.ok(spec.paths['/api/topics/{id}/replies'].post.responses['403']);
});

test('missing, null and empty blocklists leave posting enabled', async t => {
  for (const options of [{}, {deviceBlocklist: null}, {deviceBlocklist: []}]) {
    const {post} = await start(t, options);
    const response = await post('/api/channels/main/topics', {
      title: 'Disabled list', body: 'Synthetic local post', key
    });
    assert.equal(response.status, 201);
    assert.equal((await response.json()).code, blockedCode);
  }
});

test('a private deployment setting can block posts without publishing any codes', async t => {
  const previous = process.env.VCU_DEVICE_BLOCKLIST;
  t.after(() => {
    if (previous === undefined) delete process.env.VCU_DEVICE_BLOCKLIST;
    else process.env.VCU_DEVICE_BLOCKLIST = previous;
  });
  process.env.VCU_DEVICE_BLOCKLIST = ' , ' + blockedCode + ', ';
  const {base, post} = await start(t);
  const body = {title: 'Test', body: 'Synthetic local post', key};
  assert.equal((await post('/api/channels/main/topics', body)).status, 403);
  for (const path of ['/discuss.config.json', '/MODERATION.md', '/.env'])
    assert.equal((await fetch(base + path)).status, 404);
  process.env.VCU_DEVICE_BLOCKLIST = '';
  const restarted = await start(t);
  assert.equal((await restarted.post('/api/channels/main/topics', body)).status, 201);
});
