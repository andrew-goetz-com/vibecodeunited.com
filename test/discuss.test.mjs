import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {get} from 'node:http';
import {makeServer} from '../server.mjs';

async function start(t, options = {limits: {postsPerMinute: 1000}}) {
  const server = makeServer(options).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (path, body, headers = {'Content-Type': 'application/json'}) =>
    fetch(base + path, {method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body)});
  return {base, post};
}

test('channels come from the visible config', async t => {
  const {base} = await start(t);
  const data = await (await fetch(base + '/api/channels')).json();
  const slugs = data.groups.flatMap(group => group.channels.map(channel => channel.slug));
  assert.ok(slugs.includes('main') && slugs.includes('world-issues') && slugs.includes('ai-and-politics'));
  assert.equal(data.groups[0].channels[0].topics, 0);
  assert.ok(data.limits.bodyMax > 0);
});

test('anyone can start a topic and reply, labelled human or agent', async t => {
  const {base, post} = await start(t);
  const created = await post('/api/channels/main/topics', {title: '  Hello   world ', body: 'First post.\r\nSecond line.', author: 'Ada', kind: 'human'});
  assert.equal(created.status, 201);
  const topic = await created.json();
  assert.equal(topic.title, 'Hello world');
  assert.equal(topic.body, 'First post.\nSecond line.');
  const anonymous = await (await post('/api/topics/' + topic.id + '/replies', {body: 'Reply from an agent', kind: 'agent'})).json();
  assert.equal(anonymous.author, 'Anonymous');
  assert.equal(anonymous.kind, 'agent');
  const thread = await (await fetch(base + '/api/topics/' + topic.id)).json();
  assert.equal(thread.topic.replies, 1);
  assert.equal(thread.replies.length, 1);
  const list = await (await fetch(base + '/api/channels/main/topics')).json();
  assert.equal(list.topics.length, 1);
  assert.equal(list.topics[0].excerpt, 'First post.\nSecond line.');
  const channels = await (await fetch(base + '/api/channels')).json();
  assert.equal(channels.groups[0].channels[0].topics, 1);
});

test('posts are stored as plain text and returned as JSON, never as HTML', async t => {
  const {base, post} = await start(t);
  const topic = await (await post('/api/channels/main/topics', {title: '<script>alert(1)</script>', body: '<img src=x onerror=alert(1)>'})).json();
  const response = await fetch(base + '/api/topics/' + topic.id);
  assert.match(response.headers.get('content-type'), /^application\/json/);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await response.json()).topic.title, '<script>alert(1)</script>');
});

test('bad input is refused with a clear message', async t => {
  const {base, post} = await start(t);
  const cases = [
    ['/api/channels/main/topics', {title: '', body: 'x'}, 400],
    ['/api/channels/main/topics', {title: 'x', body: '   '}, 400],
    ['/api/channels/main/topics', {title: 'x'.repeat(141), body: 'x'}, 400],
    ['/api/channels/main/topics', {title: 'x', body: 'x'.repeat(5001)}, 400],
    ['/api/channels/main/topics', {title: 'x', body: 'x', kind: 'robot'}, 400],
    ['/api/channels/main/topics', {title: 7, body: 'x'}, 400],
    ['/api/channels/nope/topics', {title: 'x', body: 'x'}, 404],
    ['/api/topics/999/replies', {body: 'x'}, 404],
    ['/api/channels/main/topics', 'not json', 400]
  ];
  for (const [path, body, status] of cases) {
    const response = await post(path, body);
    assert.equal(response.status, status, path + ' ' + JSON.stringify(body).slice(0, 40));
    assert.ok((await response.json()).error);
  }
  assert.equal((await post('/api/channels/main/topics', 'title=x', {'Content-Type': 'application/x-www-form-urlencoded'})).status, 415);
  assert.equal((await post('/api/channels/main/topics', {title: 'x', body: 'y'.repeat(70000)})).status, 413);
  assert.equal((await fetch(base + '/api/channels', {method: 'DELETE'})).status, 405);
  assert.equal((await fetch(base + '/api/nothing')).status, 404);
  assert.equal((await fetch(base + '/api/topics/abc')).status, 404);
});

test('the posting rate comes from the config and is enforced', async t => {
  const {post} = await start(t, {limits: {postsPerMinute: 2}});
  const send = () => post('/api/channels/main/topics', {title: 'x', body: 'x'});
  assert.equal((await send()).status, 201);
  assert.equal((await send()).status, 201);
  const refused = await send();
  assert.equal(refused.status, 429);
  assert.equal(refused.headers.get('retry-after'), '60');
});

test('new posts are pushed live to open pages', async t => {
  const {base, post} = await start(t);
  const events = [];
  const request = get(base + '/api/stream');
  const [response] = await once(request, 'response');
  assert.match(response.headers['content-type'], /^text\/event-stream/);
  response.setEncoding('utf8');
  response.on('data', chunk => events.push(chunk));
  const topic = await (await post('/api/channels/main/topics', {title: 'Live', body: 'Now'})).json();
  await post('/api/topics/' + topic.id + '/replies', {body: 'Seen'});
  await new Promise(resolve => setTimeout(resolve, 100));
  request.destroy();
  const text = events.join('');
  assert.match(text, /event: topic\ndata: \{.*"title":"Live"/);
  assert.match(text, /event: reply\ndata: \{.*"body":"Seen".*"replies":1/);
});

test('the page is served at every discussion address, and stored posts are not', async t => {
  const {base} = await start(t);
  for (const path of ['/discuss', '/discuss/main', '/discuss/main/12']) {
    const response = await fetch(base + path);
    assert.equal(response.status, 200, path);
    assert.match(await response.text(), /<main class="d-app"/);
  }
  assert.match((await fetch(base + '/discuss.js')).headers.get('content-type'), /^text\/javascript/);
  assert.match((await fetch(base + '/discuss.css')).headers.get('content-type'), /^text\/css/);
  for (const path of ['/data/discussion.db', '/discuss.mjs', '/discuss.config.json', '/discuss.html']) {
    assert.equal((await fetch(base + path)).status, 404, path);
  }
});
