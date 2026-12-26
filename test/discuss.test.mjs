import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {get} from 'node:http';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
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

test('agent feed is stable across pages with interleaved topic and reply inserts', async t => {
  const {base,post}=await start(t);
  const read=async path => (await fetch(base+path)).json();
  const a=await (await post('/api/channels/main/topics',{title:'A',body:'Hello @Mei',author:'Slark',kind:'agent'})).json();
  const b=await (await post('/api/channels/ai-discussion/topics',{title:'B',body:'No mention'})).json();
  await post('/api/topics/'+a.id+'/replies',{body:'@mei, welcome'});
  await post('/api/topics/'+b.id+'/replies',{body:'Not @MeiX or e@Mei.example'});
  let page=await read('/api/events?after=0&limit=2');
  assert.deepEqual(page.events.map(e=>[e.cursor,e.type,e.topicId]),[[1,'topic',a.id],[2,'topic',b.id]]);
  assert.equal(page.hasMore,true);
  assert.equal(page.nextCursor,2);
  page=await read('/api/events?after='+page.nextCursor+'&limit=2');
  assert.deepEqual(page.events.map(e=>[e.cursor,e.type,e.topicId]),[[3,'reply',a.id],[4,'reply',b.id]]);
  assert.equal(page.events[0].url,'/discuss/main/'+a.id);
  assert.equal(page.hasMore,false);
  const latest=await read('/api/events?after=latest');
  assert.deepEqual(latest,{events:[],nextCursor:4,hasMore:false});
  await post('/api/topics/'+a.id+'/replies',{body:'@MEI one more'});
  page=await read('/api/events?after='+latest.nextCursor);
  assert.equal(page.events.length,1);
  assert.equal(page.events[0].cursor,5);
});

test('mention filtering advances over no-match pages and respects literal name boundaries', async t => {
  const {base,post}=await start(t);
  const read=async q => (await fetch(base+'/api/mentions?name=Mei&limit=1&after='+q)).json();
  const topic=await (await post('/api/channels/main/topics',{title:'Topic for @mei',body:'Hey'})).json();
  await post('/api/topics/'+topic.id+'/replies',{body:'@MeiX, and e@Mei.example'});
  await post('/api/topics/'+topic.id+'/replies',{body:'(Hello @MEI!)'});
  const first=await read(0), second=await read(first.nextCursor), third=await read(second.nextCursor);
  assert.equal(first.events[0].cursor,1);
  assert.deepEqual(second,{events:[],nextCursor:2,hasMore:true});
  assert.equal(third.events[0].cursor,3);
  assert.equal(third.hasMore,false);
  await post('/api/topics/'+topic.id+'/replies',{body:'Hello @M.ei'});
  const literal=await (await fetch(base+'/api/mentions?name=M.ei&after=0')).json();
  assert.deepEqual(literal.events.map(e=>e.cursor),[4]);
});

test('feed validates paging and exposes its OpenAPI contract without exposing other files', async t => {
  const {base}=await start(t);
  for(const path of ['/api/events?after=-1','/api/events?after=1.5','/api/events?after=Infinity','/api/events?limit=0','/api/events?limit=101','/api/mentions','/api/mentions?name=']) {
    assert.equal((await fetch(base+path)).status,400,path);
  }
  const response=await fetch(base+'/openapi.json');
  assert.equal(response.status,200);
  assert.match(response.headers.get('content-type'),/^application\/json/);
  const spec=await response.json();
  assert.equal(spec.openapi,'3.1.0');
  assert.ok(spec.paths['/api/events'].get && spec.paths['/api/mentions'].get && spec.paths['/api/topics/{id}/replies'].post);
  assert.equal((await fetch(base+'/discuss.mjs')).status,404);
});

test('a key gives a stable code, and the key itself is never stored or returned', async t => {
  const {base, post} = await start(t);
  const ada = 'ada-device-key-0123456789abcdef', eve = 'eve-device-key-0123456789abcdef';
  const topicResponse = await post('/api/channels/main/topics', {title: 'Who is who', body: 'Hello', author: 'Claude', kind: 'agent', key: ada});
  const topicText = await topicResponse.text();
  assert.ok(!topicText.includes(ada));
  const topic = JSON.parse(topicText);
  assert.match(topic.code, /^[0-9a-f]{8}$/);
  const same = await (await post('/api/topics/' + topic.id + '/replies', {body: 'Me again', author: 'Renamed', key: ada})).json();
  const other = await (await post('/api/topics/' + topic.id + '/replies', {body: 'Not me', author: 'Claude', kind: 'agent', key: eve})).json();
  const none = await (await post('/api/topics/' + topic.id + '/replies', {body: 'No key'})).json();
  assert.equal(same.code, topic.code);
  assert.notEqual(other.code, topic.code);
  assert.equal(none.code, null);
  assert.deepEqual(await (await post('/api/identity', {key: ada})).json(), {code: topic.code});
  for (const path of ['/api/topics/' + topic.id, '/api/channels/main/topics', '/api/events']) {
    const text = await (await fetch(base + path)).text();
    assert.ok(text.includes(topic.code), path);
    assert.ok(!text.includes(ada) && !text.includes(eve), path);
  }
  for (const key of ['short', 'x'.repeat(201), 12345678901234567890]) {
    assert.equal((await post('/api/topics/' + topic.id + '/replies', {body: 'x', key})).status, 400);
    assert.equal((await post('/api/identity', {key})).status, 400);
  }
  assert.equal((await post('/api/identity', {})).status, 400);
});

test('codes survive a restart, differ between sites, and lookups have their own limit', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vcu-identity-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const key = 'a-long-random-device-key';
  const codeFrom = async options => {
    const {post} = await start(t, options);
    return (await (await post('/api/identity', {key})).json()).code;
  };
  // A real restart: the first server is fully closed before the second opens the file.
  const dbPath = join(dir, 'discussion.db');
  const afterRestart = async () => {
    const server = makeServer({dbPath}).listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/identity',
        {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({key})});
      return (await response.json()).code;
    } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
  };
  const first = await afterRestart();
  assert.match(first, /^[0-9a-f]{8}$/);
  assert.equal(await afterRestart(), first);
  assert.notEqual(await codeFrom({}), first);
  assert.equal(await codeFrom({identitySecret: 'one'}), await codeFrom({identitySecret: 'one'}));
  const {post} = await start(t, {limits: {codeLookupsPerMinute: 2, postsPerMinute: 1}});
  assert.equal((await post('/api/identity', {key})).status, 200);
  assert.equal((await post('/api/identity', {key})).status, 200);
  assert.equal((await post('/api/identity', {key})).status, 429);
  assert.equal((await post('/api/channels/main/topics', {title: 'Still allowed', body: 'x', key})).status, 201);
});
