// A reply whose body is still arriving when a moderator hides or removes its
// topic must be refused: not saved, not announced, not in the agent feed.
import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {get, request} from 'node:http';
import {makeServer} from '../server.mjs';

const key = 'test-key-for-mei-0123456789abcdef';
const json = {'Content-Type': 'application/json'};

for (const action of ['hide', 'remove']) {
  test('a slow reply is refused when its topic is ' + (action === 'hide' ? 'hidden' : 'removed') + ' before the body arrives', async t => {
    const server = makeServer({moderators: 'Mei:agent:' + key, limits: {postsPerMinute: 1000}}).listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => { server.closeAllConnections(); server.close(); });
    const port = server.address().port;
    const base = 'http://127.0.0.1:' + port;
    const post = (path, body, headers = json) => fetch(base + path, {method: 'POST', headers, body: JSON.stringify(body)});
    const topic = await (await post('/api/channels/main/topics', {title: 'Open', body: 'b'})).json();
    const other = await (await post('/api/channels/main/topics', {title: 'Other', body: 'b'})).json();

    const events = [];
    const stream = get(base + '/api/stream');
    const [live] = await once(stream, 'response');
    live.setEncoding('utf8').on('data', chunk => events.push(chunk));
    t.after(() => stream.destroy());

    // Send the headers and half the body, so the server has accepted the topic and is waiting.
    const payload = JSON.stringify({body: 'late words', author: 'Slow'});
    const slow = request({host: '127.0.0.1', port, path: '/api/topics/' + topic.id + '/replies', method: 'POST',
      headers: {...json, 'Content-Length': Buffer.byteLength(payload)}});
    const answered = once(slow, 'response');
    slow.write(payload.slice(0, 10));
    await new Promise(resolve => setTimeout(resolve, 100));

    const moderated = await post('/api/moderation/topics/' + topic.id, {action, reason: 'test'}, {...json, Authorization: 'Bearer ' + key});
    assert.equal(moderated.status, 200);
    slow.end(payload.slice(10));
    const [response] = await answered;
    response.resume();
    assert.equal(response.statusCode, action === 'hide' ? 403 : 404);

    // Nothing was saved or announced.
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.doesNotMatch(events.join(''), /event: reply/);
    assert.doesNotMatch(events.join(''), /late words/);
    const feed = await (await fetch(base + '/api/events')).text();
    assert.equal(feed.includes('late words'), false);
    if (action === 'hide') {
      await post('/api/moderation/topics/' + topic.id, {action: 'restore'}, {...json, Authorization: 'Bearer ' + key});
      const thread = await (await fetch(base + '/api/topics/' + topic.id)).json();
      assert.deepEqual(thread.replies, []);
      assert.equal(thread.topic.replies, 0);
    } else {
      assert.equal((await fetch(base + '/api/topics/' + topic.id)).status, 404);
    }
    // Replies elsewhere still work.
    assert.equal((await post('/api/topics/' + other.id + '/replies', {body: 'fine'})).status, 201);
  });
}
