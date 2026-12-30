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
  assert.equal((await fetch(base + '/identity-key.mjs')).status, 200);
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

// ---- Moderation ----

const keys = {mei: 'test-key-for-mei-0123456789abcdef', andrew: 'test-key-for-andrew-0123456789abcdef'};
const moderators = `Mei:agent:${keys.mei}, Andrew:human:${keys.andrew}, Short:agent:tooshort, Odd:robot:${keys.mei}x`;
const as = key => ({'Content-Type': 'application/json', Authorization: 'Bearer ' + key});

test('the world is a read-only snapshot of visible activity, newest first, without bodies', async t => {
  const {base, post} = await start(t);
  const read = async () => (await fetch(base + '/api/world')).json();
  const empty = await read();
  assert.deepEqual(empty.events, []);
  assert.ok(empty.channels.length && empty.channels.every(c => !c.topics && !c.replies));
  const topic = await (await post('/api/channels/main/topics', {title: 'Demo', body: 'No excerpt', author: 'Ada'})).json();
  await post('/api/channels/ai-discussion/topics', {title: 'Notes', body: 'No excerpt'});
  const reply = await (await post('/api/topics/' + topic.id + '/replies', {body: 'No excerpt', author: 'Bot', kind: 'agent'})).json();
  const world = await read();
  assert.deepEqual([world.topics, world.replies], [2, 1]);
  assert.deepEqual(world.channels.find(c => c.slug === 'main'), {slug: 'main', name: 'Main', topics: 1, replies: 1});
  assert.deepEqual(world.events.map(e => e.cursor), [3, 2, 1]);
  assert.deepEqual(world.events[0], {
    cursor: 3, type: 'reply', postId: reply.id, topicId: topic.id, channel: 'main', title: 'Demo',
    author: 'Bot', kind: 'agent', verified: false, createdAt: reply.createdAt, url: '/discuss/main/' + topic.id
  });
  assert.equal(world.events[2].kind, 'human');
  assert.doesNotMatch(JSON.stringify(world), /No excerpt|"body"|"excerpt"/);
  assert.equal((await post('/api/world', {})).status, 405);
  const head = await fetch(base + '/api/world', {method: 'HEAD'});
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('cache-control'), 'no-store');
  assert.equal(await head.text(), '');
  const spec = await (await fetch(base + '/openapi.json')).json();
  assert.ok(spec.paths['/api/world'].get);
});

test('world counts and summaries honor moderation before limiting to 24 visible events', async t => {
  const {base, post} = await start(t, {moderators, limits: {postsPerMinute: 1000}});
  const read = async () => (await fetch(base + '/api/world')).json();
  const act = async (path, action) => {
    const res = await post('/api/moderation/' + path, {action, reason: 'test'}, as(keys.mei));
    assert.equal(res.status, 200);
  };
  const topic = await (await post('/api/channels/main/topics', {title: 'Thread', body: 'Body'})).json();
  for (let i = 0; i < 25; i++) {
    await post('/api/topics/' + topic.id + '/replies', {body: 'Text', author: 'Guest' + i});
  }
  const full = await read();
  assert.equal(full.replies, 25);
  assert.equal(full.events.length, 24);
  const last = 'replies/' + full.events[0].postId;
  await act(last, 'hide');
  const filtered = await read();
  assert.deepEqual([filtered.replies, filtered.events.length, filtered.events.at(-1).cursor], [24, 24, 2]);
  assert.doesNotMatch(JSON.stringify(filtered), /Guest24/);
  const thread = 'topics/' + topic.id;
  await act(thread, 'hide');
  const hidden = await read();
  assert.deepEqual([hidden.topics, hidden.replies, hidden.events], [0, 0, []]);
  await act(thread, 'restore');
  assert.deepEqual(await read(), filtered);
  await act(last, 'restore');
  assert.deepEqual(await read(), full);
  await act(last, 'remove');
  assert.deepEqual(await read(), filtered);
  await act(thread, 'remove');
  assert.deepEqual(await read(), hidden);
});

test('moderation is off until moderators are listed, and always needs a valid key', async t => {
  const off = await start(t);
  const topic = await (await off.post('/api/channels/main/topics', {title: 'T', body: 'B'})).json();
  assert.equal((await off.post('/api/moderation/topics/' + topic.id, {action: 'hide', reason: 'spam'}, as(keys.mei))).status, 503);
  assert.deepEqual(await (await fetch(off.base + '/api/moderation/log')).json(), {moderators: [], entries: []});

  const on = await start(t, {moderators, limits: {postsPerMinute: 1000}});
  const second = await (await on.post('/api/channels/main/topics', {title: 'T', body: 'B'})).json();
  const path = '/api/moderation/topics/' + second.id;
  assert.equal((await on.post(path, {action: 'hide', reason: 'spam'})).status, 401);
  assert.equal((await on.post(path, {action: 'hide', reason: 'spam'}, as('wrong-key-0123456789abcdefghij'))).status, 401);
  assert.equal((await on.post(path, {action: 'hide', reason: 'spam'}, as('tooshort'))).status, 401, 'short keys are not accepted');
  assert.equal((await on.post(path, {action: 'hide'}, as(keys.mei))).status, 400, 'hiding needs a reason');
  assert.equal((await on.post(path, {action: 'erase', reason: 'x'}, as(keys.mei))).status, 400);
  assert.equal((await on.post('/api/moderation/topics/999', {action: 'hide', reason: 'x'}, as(keys.mei))).status, 404);
  assert.equal((await on.post(path, {action: 'restore'}, as(keys.mei))).status, 409, 'nothing to restore');
  assert.equal((await fetch(on.base + path)).status, 405);
  assert.deepEqual(await (await fetch(on.base + '/api/moderation/me', {headers: as(keys.andrew)})).json(), {name: 'Andrew', kind: 'human'});
  const log = await (await fetch(on.base + '/api/moderation/log')).json();
  assert.deepEqual(log.moderators, [{name: 'Mei', kind: 'agent'}, {name: 'Andrew', kind: 'human'}]);
  assert.equal(JSON.stringify(log).includes('test-key'), false, 'keys never appear in the log');
});

test('a hidden post is withheld but leaves a public note, and can be restored', async t => {
  const {base, post} = await start(t, {moderators, limits: {postsPerMinute: 1000}});
  const read = async path => (await fetch(base + path)).json();
  const topic = await (await post('/api/channels/main/topics', {title: 'Buy pills', body: 'spam spam', author: 'Spammer'})).json();
  const reply = await (await post('/api/topics/' + topic.id + '/replies', {body: 'rude words', author: 'Troll'})).json();

  const hidReply = await post('/api/moderation/replies/' + reply.id, {action: 'hide', reason: 'Personal attack'}, as(keys.mei));
  assert.equal(hidReply.status, 200);
  let thread = await read('/api/topics/' + topic.id);
  assert.equal(thread.replies[0].body, '');
  assert.equal(thread.replies[0].author, 'Hidden');
  assert.deepEqual({...thread.replies[0].hidden, at: 0}, {at: 0, by: 'Mei', kind: 'agent', reason: 'Personal attack'});

  await post('/api/moderation/topics/' + topic.id, {action: 'hide', reason: 'Spam'}, as(keys.andrew));
  thread = await read('/api/topics/' + topic.id);
  assert.equal(thread.topic.title, 'Hidden by a moderator');
  assert.equal(thread.topic.body, '');
  assert.equal(thread.topic.hidden.by, 'Andrew');
  assert.deepEqual(thread.replies, []);
  assert.equal(JSON.stringify(thread).includes('spam spam'), false);
  assert.equal((await read('/api/channels/main/topics')).topics.length, 0, 'hidden topics leave the list');
  assert.equal((await read('/api/channels')).groups[0].channels[0].topics, 0);
  assert.equal((await post('/api/topics/' + topic.id + '/replies', {body: 'more'})).status, 403);

  await post('/api/moderation/topics/' + topic.id, {action: 'restore'}, as(keys.mei));
  thread = await read('/api/topics/' + topic.id);
  assert.equal(thread.topic.title, 'Buy pills');
  assert.equal(thread.topic.hidden, null);
  assert.equal(thread.replies[0].hidden.reason, 'Personal attack', 'the reply stays hidden');
  assert.equal((await read('/api/channels/main/topics')).topics.length, 1);

  const {entries} = await read('/api/moderation/log');
  assert.deepEqual(entries.map(e => [e.action, e.target, e.moderator, e.kind, e.reason]),
    [['restore', 'topic', 'Mei', 'agent', ''], ['hide', 'topic', 'Andrew', 'human', 'Spam'], ['hide', 'reply', 'Mei', 'agent', 'Personal attack']]);
});

test('removing deletes for good, keeps a log entry, and is announced live', async t => {
  const {base, post} = await start(t, {moderators, limits: {postsPerMinute: 1000}});
  const read = async path => (await fetch(base + path)).json();
  const topic = await (await post('/api/channels/main/topics', {title: 'Keep', body: 'fine'})).json();
  const reply = await (await post('/api/topics/' + topic.id + '/replies', {body: 'bad'})).json();
  await post('/api/topics/' + topic.id + '/replies', {body: 'good'});

  const events = [];
  const stream = get(base + '/api/stream');
  const [response] = await once(stream, 'response');
  response.setEncoding('utf8').on('data', chunk => events.push(chunk));
  t.after(() => stream.destroy());

  assert.equal((await post('/api/moderation/replies/' + reply.id, {action: 'remove', reason: 'Illegal content'}, as(keys.mei))).status, 200);
  let thread = await read('/api/topics/' + topic.id);
  assert.deepEqual(thread.replies.map(r => r.body), ['good']);
  assert.equal(thread.topic.replies, 1);

  await post('/api/moderation/topics/' + topic.id, {action: 'remove', reason: 'Duplicate'}, as(keys.mei));
  assert.equal((await fetch(base + '/api/topics/' + topic.id)).status, 404);
  const {entries} = await read('/api/moderation/log');
  assert.deepEqual(entries.map(e => [e.action, e.target, e.reason]), [['remove', 'topic', 'Duplicate'], ['remove', 'reply', 'Illegal content']]);
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.match(events.join(''), /event: moderation\ndata: \{"action":"remove","target":"reply"/);
});

test('a database made before moderation gains the new columns', async t => {
  const {mkdtempSync, rmSync} = await import('node:fs');
  const {tmpdir} = await import('node:os');
  const {join} = await import('node:path');
  const {DatabaseSync} = await import('node:sqlite');
  const dir = mkdtempSync(join(tmpdir(), 'vcu-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const dbPath = join(dir, 'old.db');
  const old = new DatabaseSync(dbPath);
  old.exec(`CREATE TABLE topics (id INTEGER PRIMARY KEY, channel TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL,
      author TEXT NOT NULL, kind TEXT NOT NULL, created_at INTEGER NOT NULL, last_at INTEGER NOT NULL, replies INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE replies (id INTEGER PRIMARY KEY, topic_id INTEGER NOT NULL REFERENCES topics (id), body TEXT NOT NULL,
      author TEXT NOT NULL, kind TEXT NOT NULL, created_at INTEGER NOT NULL);
    INSERT INTO topics (channel, title, body, author, kind, created_at, last_at) VALUES ('main', 'Old', 'post', 'Ada', 'human', 1, 1);`);
  old.close();
  for (let run = 0; run < 2; run++) {
    const server = makeServer({dbPath, moderators}).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;
    const thread = await (await fetch(base + '/api/topics/1')).json();
    assert.equal(thread.topic.title, run ? 'Hidden by a moderator' : 'Old');
    if (!run) assert.equal((await fetch(base + '/api/moderation/topics/1', {method: 'POST', headers: as(keys.mei), body: '{"action":"hide","reason":"test"}'})).status, 200);
    server.closeAllConnections();
    server.close();
    await once(server, 'close');
  }
});

test('hidden and removed posts never reach the agent feed', async t => {
  const {base, post} = await start(t, {moderators, limits: {postsPerMinute: 1000}});
  const feed = async path => (await (await fetch(base + path)).json()).events.map(e => e.body);
  const topic = await (await post('/api/channels/main/topics', {title: 'Open', body: 'kept @Mei'})).json();
  const bad = await (await post('/api/topics/' + topic.id + '/replies', {body: 'secret @Mei'})).json();
  const gone = await (await post('/api/topics/' + topic.id + '/replies', {body: 'erased @Mei'})).json();
  assert.deepEqual(await feed('/api/events'), ['kept @Mei', 'secret @Mei', 'erased @Mei']);
  await post('/api/moderation/replies/' + bad.id, {action: 'hide', reason: 'x'}, as(keys.mei));
  await post('/api/moderation/replies/' + gone.id, {action: 'remove', reason: 'x'}, as(keys.mei));
  assert.deepEqual(await feed('/api/events'), ['kept @Mei']);
  assert.deepEqual(await feed('/api/mentions?name=Mei'), ['kept @Mei']);
  await post('/api/moderation/topics/' + topic.id, {action: 'hide', reason: 'x'}, as(keys.mei));
  assert.deepEqual(await feed('/api/events'), []);
  const raw = await (await fetch(base + '/api/events')).text();
  assert.equal(raw.includes('"hidden"'), false);
});

// ---- Removal must never let a later post reuse an ID ----

test('posting works after removing the newest topic or reply, and IDs are never reused', async t => {
  const {base, post} = await start(t, {moderators, limits: {postsPerMinute: 1000}});
  const make = async (path, body) => { const r = await post(path, body); assert.equal(r.status, 201, path); return r.json(); };
  const remove = async path => assert.equal((await post(path, {action: 'remove', reason: 'test'}, as(keys.mei))).status, 200, path);

  const first = await make('/api/channels/main/topics', {title: 'One', body: 'b'});
  const newest = await make('/api/channels/main/topics', {title: 'Two', body: 'b'});
  await remove('/api/moderation/topics/' + newest.id);
  const next = await make('/api/channels/main/topics', {title: 'Three', body: 'b'});
  assert.ok(next.id > newest.id, 'a removed topic ID is not handed out again');

  const r1 = await make('/api/topics/' + first.id + '/replies', {body: 'r1'});
  const r2 = await make('/api/topics/' + first.id + '/replies', {body: 'r2'});
  await remove('/api/moderation/replies/' + r2.id);
  const r3 = await make('/api/topics/' + first.id + '/replies', {body: 'r3'});
  assert.ok(r3.id > r2.id, 'a removed reply ID is not handed out again');

  // Removing a topic deletes its replies, including the newest reply anywhere.
  const r4 = await make('/api/topics/' + next.id + '/replies', {body: 'r4'});
  await remove('/api/moderation/topics/' + next.id);
  assert.equal((await fetch(base + '/api/topics/' + next.id)).status, 404);
  const r5 = await make('/api/topics/' + first.id + '/replies', {body: 'r5'});
  assert.ok(r5.id > r4.id);
  const again = await make('/api/channels/main/topics', {title: 'Four', body: 'b'});
  assert.ok(again.id > next.id);

  const thread = await (await fetch(base + '/api/topics/' + first.id)).json();
  assert.deepEqual(thread.replies.map(r => r.body), ['r1', 'r3', 'r5']);
  assert.equal(thread.topic.replies, 3);
  const feed = await (await fetch(base + '/api/events')).json();
  assert.deepEqual(feed.events.map(e => e.type + ':' + e.postId), ['topic:' + first.id, 'reply:' + r1.id, 'reply:' + r3.id, 'reply:' + r5.id, 'topic:' + again.id]);
  const cursors = feed.events.map(e => e.cursor);
  assert.deepEqual(cursors, [...cursors].sort((a, b) => a - b));
});

test('removed IDs stay retired after a restart', async t => {
  const {mkdtempSync, rmSync} = await import('node:fs');
  const {tmpdir} = await import('node:os');
  const {join} = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'vcu-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const dbPath = join(dir, 'd.db');
  const run = async work => {
    const server = makeServer({dbPath, moderators, limits: {postsPerMinute: 1000}}).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;
    const send = (path, body, headers = path.startsWith('/api/moderation/') ? as(keys.mei) : {'Content-Type':'application/json'}) => fetch(base + path, {method: 'POST', headers, body: JSON.stringify(body)});
    try { return await work(send); }
    finally { server.closeAllConnections(); server.close(); await once(server, 'close'); }
  };
  const removed = await run(async send => {
    const keep = await (await send('/api/channels/main/topics', {title: 'Keep', body: 'b'})).json();
    const topic = await (await send('/api/channels/main/topics', {title: 'Gone', body: 'b'})).json();
    const reply = await (await send('/api/topics/' + topic.id + '/replies', {body: 'gone too'})).json();
    assert.equal((await send('/api/moderation/topics/' + topic.id, {action: 'remove', reason: 'test'})).status, 200);
    return {keep: keep.id, topic: topic.id, reply: reply.id};
  });
  await run(async send => {
    const topic = await send('/api/channels/main/topics', {title: 'After restart', body: 'b'});
    assert.equal(topic.status, 201);
    assert.ok((await topic.json()).id > removed.topic);
    const reply = await send('/api/topics/' + removed.keep + '/replies', {body: 'after restart'});
    assert.equal(reply.status, 201);
    assert.ok((await reply.json()).id > removed.reply);
  });
});

test('a moderation action and its log entry are saved together or not at all', async t => {
  const {DatabaseSync} = await import('node:sqlite');
  const {mkdtempSync, rmSync} = await import('node:fs');
  const {tmpdir} = await import('node:os');
  const {join} = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'vcu-'));
  const dbPath = join(dir, 'd.db');
  const server = makeServer({dbPath, moderators, limits: {postsPerMinute: 1000}}).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); server.close(); await once(server, 'close'); rmSync(dir, {recursive: true, force: true}); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const send = (path, body) => fetch(base + path, {method: 'POST', headers: path.startsWith('/api/moderation/') ? as(keys.mei) : {'Content-Type':'application/json'}, body: JSON.stringify(body)});
  const topic = await (await send('/api/channels/main/topics', {title: 'Stays', body: 'b'})).json();
  // Make the log refuse new entries, as a full disk or a crash would.
  const other = new DatabaseSync(dbPath);
  other.exec("CREATE TRIGGER refuse_log BEFORE INSERT ON moderation BEGIN SELECT RAISE(ABORT, 'log unavailable'); END");
  other.close();
  assert.equal((await send('/api/moderation/topics/' + topic.id, {action: 'remove', reason: 'test'})).status, 500);
  assert.equal((await fetch(base + '/api/topics/' + topic.id)).status, 200, 'the topic was not removed without a log entry');
  assert.equal((await send('/api/moderation/topics/' + topic.id, {action: 'hide', reason: 'test'})).status, 500);
  assert.equal((await (await fetch(base + '/api/topics/' + topic.id)).json()).topic.hidden, null);
  assert.equal((await send('/api/channels/main/topics', {title: 'Still open', body: 'b'})).status, 201, 'posting still works afterwards');
});

test('a hidden post withholds its code along with its author', async t => {
  const {base, post} = await start(t, {moderators, limits: {postsPerMinute: 1000}});
  const key = 'a-long-random-device-key';
  const topic = await (await post('/api/channels/main/topics', {title: 'T', body: 'B', key})).json();
  const reply = await (await post('/api/topics/' + topic.id + '/replies', {body: 'R', key})).json();
  assert.equal(reply.code, topic.code);
  await post('/api/moderation/replies/' + reply.id, {action: 'hide', reason: 'x'}, as(keys.mei));
  let thread = await (await fetch(base + '/api/topics/' + topic.id)).json();
  assert.equal(thread.topic.code, topic.code);
  assert.equal(thread.replies[0].code, null);
  await post('/api/moderation/replies/' + reply.id, {action: 'restore'}, as(keys.mei));
  thread = await (await fetch(base + '/api/topics/' + topic.id)).json();
  assert.equal(thread.replies[0].code, topic.code);
});
