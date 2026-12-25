// One public repository, anonymous requests, no visitor-supplied query or headers.
const url = 'https://api.github.com/repos/andrew-goetz-com/vibecodeunited.com/pulls?state=all&sort=updated&direction=desc&per_page=8';
const interval = 5 * 60 * 1000;

function summarize({number, title, state, draft, merged_at, updated_at}) {
  const updatedAt = Date.parse(updated_at);
  if (!Number.isSafeInteger(number) || number < 1 || typeof title !== 'string' || !title.trim() ||
      !['open', 'closed'].includes(state) || typeof updated_at !== 'string' || !Number.isFinite(updatedAt)) {
    throw new Error('Invalid pull request');
  }
  if (state === 'closed' && merged_at) state = 'merged';
  if (state === 'open' && draft === true) state = 'draft';
  return {number, title: title.trim(), state, updatedAt};
}

function retryTime(response, time) {
  const after = response.headers.get('retry-after');
  const retry = /^\d+$/.test(after) ? time + Number(after) * 1000 : Date.parse(after);
  const limited = response.status === 403 || response.status === 429 ||
    response.headers.get('x-ratelimit-remaining') === '0';
  const reset = limited ? Number(response.headers.get('x-ratelimit-reset')) * 1000 : 0;
  return Math.max(Number.isFinite(retry) ? retry : 0, Number.isFinite(reset) ? reset : 0);
}

// Create once at server startup. A slow or failed refresh also consumes a slot.
export function createProjectFeed({request = fetch, now = Date.now} = {}) {
  let snapshot = {updatedAt: null, pulls: [], stale: true};
  let nextCheck = 0;
  let pending;

  async function refresh() {
    try {
      const response = await request(url, {
        headers: {Accept: 'application/vnd.github+json', 'User-Agent': 'VibeCodeUnited-Shipyard'},
        credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(5000)
      });
      nextCheck = Math.max(nextCheck, retryTime(response, now()));
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error('Pull requests unavailable');
      }
      const rows = await response.json();
      if (!Array.isArray(rows)) throw new Error('Invalid pull request list');
      const pulls = rows.slice(0, 8).map(summarize);
      snapshot = {updatedAt: now(), pulls, stale: false};
    } catch {
      snapshot = {...snapshot, stale: true};
    }
    return snapshot;
  }

  return async function getFeed() {
    if (pending) return pending;
    const time = now();
    if (time < nextCheck) return snapshot;
    nextCheck = time + interval;
    pending = refresh().finally(() => { pending = null; });
    return pending;
  };
}
