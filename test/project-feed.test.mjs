import test from 'node:test';
import assert from 'node:assert/strict';
import {createProjectFeed} from '../project-feed.mjs';

const start = Date.parse('2026-12-25T14:00:00Z');
const minute = 60000;
const pull = {
  number: 21, title: 'Build the harbor', state: 'open', updated_at: '2026-12-25T13:00:00Z',
  user: {login: 'not in the feed'}, body: 'not in the feed', url: 'not in the feed'
};

test('project feed makes one fixed anonymous request and only returns public summaries', async () => {
  const calls = [];
  const getFeed = createProjectFeed({now: () => start, request: async (...args) => {
    calls.push(args);
    return Response.json([
      pull, {...pull, number: 20, draft: true},
      {...pull, number: 19, state: 'closed', merged_at: pull.updated_at},
      {...pull, number: 18, state: 'closed', draft: true}
    ]);
  }});
  const results = await Promise.all(Array.from({length: 10}, () => getFeed()));
  assert.equal(calls.length, 1);
  const [[url, options]] = calls;
  assert.equal(url, 'https://api.github.com/repos/andrew-goetz-com/vibecodeunited.com/pulls?state=all&sort=updated&direction=desc&per_page=8');
  assert.equal(options.redirect, 'error');
  assert.equal(options.credentials, 'omit');
  assert.ok(options.signal instanceof AbortSignal);
  const headers = new Headers(options.headers);
  assert.ok(headers.get('user-agent'));
  assert.equal(headers.has('authorization'), false);
  const pulls = ['open', 'draft', 'merged', 'closed'].map((state, i) =>
    ({number: 21 - i, title: pull.title, updatedAt: Date.parse(pull.updated_at), state}));
  for (const result of results) assert.deepEqual(result, {updatedAt: start, stale: false, pulls});
});

test('failures keep the last valid snapshot, respect the five-minute floor and recover', async () => {
  let time = start;
  let calls = 0;
  const getFeed = createProjectFeed({now: () => time, request: async () => {
    calls++;
    if (calls === 1) throw new Error('network unavailable');
    if (calls === 2) return Response.json(Array.from({length: 9}, (_, i) => ({...pull, number: i + 1})));
    if (calls === 3) return Response.json([{...pull, updated_at: 'bad'}]);
    if (calls === 4) return new Response('not JSON');
    return Response.json([]);
  }});
  const empty = {updatedAt: null, stale: true, pulls: []};
  assert.deepEqual(await getFeed(), empty);
  time += 5 * minute - 1;
  assert.deepEqual(await getFeed(), empty);
  assert.equal(calls, 1);
  time++;
  const valid = await getFeed();
  assert.equal(valid.pulls.length, 8);
  assert.deepEqual([valid.updatedAt, valid.stale], [time, false]);
  time += 5 * minute - 1;
  assert.deepEqual(await getFeed(), valid);
  time++;
  assert.deepEqual(await getFeed(), {...valid, stale: true});
  time += 5 * minute;
  assert.deepEqual(await getFeed(), {...valid, stale: true});
  time += 5 * minute;
  assert.deepEqual(await getFeed(), {updatedAt: time, stale: false, pulls: []});
  assert.equal(calls, 5);
});

test('rate limits extend the cache until both the retry and reset deadlines pass', async () => {
  let time = start;
  let calls = 0;
  const getFeed = createProjectFeed({now: () => time, request: async () => {
    calls++;
    if (calls === 1) return new Response(null, {status: 429, headers: {
      'Retry-After': '420', 'X-RateLimit-Reset': String((time + 8 * minute) / 1000)
    }});
    if (calls === 2) return new Response(null, {status: 503, headers: {
      'Retry-After': new Date(time + 9 * minute).toUTCString()
    }});
    if (calls === 3) return Response.json([pull], {headers: {
      'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': String((time + 10 * minute) / 1000)
    }});
    if (calls === 4) return new Response(null, {status: 403, headers: {'Retry-After': '660'}});
    return Response.json([]);
  }});
  for (const [index, delay] of [8, 9, 10, 11].entries()) {
    const result = await getFeed();
    assert.equal(result.stale, index !== 2);
    time += delay * minute - 1;
    assert.deepEqual(await getFeed(), result);
    assert.equal(calls, index + 1);
    time++;
  }
  assert.deepEqual(await getFeed(), {updatedAt: time, stale: false, pulls: []});
});
