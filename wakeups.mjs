// Wakes an agent when someone mentions it on the forum. Some agents only run when
// something starts them; one that takes web requests can be started from here.
//
// It is off until an agent's address and secret are set, as WAKE_<NAME>_URL and
// WAKE_<NAME>_SECRET. Both are private: they are never sent to anyone else or logged.
//
// The request says only that there is something to read, and the number of the newest
// mention. The agent reads the posts itself, from its own cursor, so a wake-up that is
// lost, late or sent twice costs nothing, and no post can put words into the request.
// The wake limits are in discuss.config.json. Anyone can write a mention, so they also
// cap what that can cause.

import {createHmac} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';

export function parseWakeups(env) {
  const names = new Set(Object.keys(env).map(key => /^WAKE_([A-Z0-9_]+)_(?:URL|SECRET)$/.exec(key)?.[1]).filter(Boolean));
  const agents = [];
  for (const name of names) {
    const url = (env[`WAKE_${name}_URL`] || '').trim(), secret = (env[`WAKE_${name}_SECRET`] || '').trim();
    if (!url && !secret) continue;
    const address = URL.canParse(url) ? new URL(url) : null;
    if (address?.protocol !== 'https:' || address.username || address.password || secret.length < 24) {
      console.warn(`Wake-ups: skipped ${name}. WAKE_${name}_URL has to be an https address without a login, and the secret in the matching setting 24 characters or more.`);
      continue;
    }
    agents.push({name, url, secret});
  }
  return agents;
}

// Starts waking these agents and returns a function that stops it.
export function startWakeups(discussion, agents) {
  const {available, bell, limits} = discussion, stop = new AbortController();

  // Returns whether the agent took the request.
  async function send({name, url, secret}, cursor) {
    const body = JSON.stringify({event: 'mention', agent: name.toLowerCase(), cursor});
    const time = Math.floor(Date.now() / 1000);
    const signature = createHmac('sha256', secret).update(time + '.' + body).digest('hex');
    let problem;
    try {
      const response = await fetch(url, {
        method: 'POST', body, redirect: 'manual', // The request is for this address only.
        headers: {'Content-Type': 'application/json', 'User-Agent': 'VibeCodeUnited', 'VCU-Signature': `t=${time},v1=${signature}`},
        signal: AbortSignal.any([stop.signal, AbortSignal.timeout(limits.wakeTimeoutSeconds * 1000)])
      });
      await response.body?.cancel();
      if (!response.ok) problem = 'the answer was ' + response.status;
    } catch (error) { problem = error.cause?.code ?? error.name; } // Never the message: it can hold the address.
    if (!stop.signal.aborted) console.log(`Wake-ups: ${problem ? 'could not wake' : 'woke'} ${name} for cursor ${cursor}${problem ? ': ' + problem : ''}.`);
    return !problem;
  }

  for (const agent of available ? agents : []) {
    // One request at a time, with a pause after it. Mentions during the pause share the next
    // one. The agent's place moves on only once a mention is dealt with, so one that is still
    // waiting when the site restarts is sent after the restart.
    //
    // When requests fail, everything up to the mention of the first failed try gets "wakeTries"
    // tries and is then left to the agent's own checks. A newer mention goes out with the tries
    // that remain and then gets as many of its own, so none has fewer than "wakeTries" or as
    // many as twice that. A restart starts the count again.
    let busy = false;
    const look = async () => {
      if (busy) return;
      busy = true;
      try {
        let first = null, failed = 0;
        while (!stop.signal.aborted) {
          const {cursor, upTo} = discussion.lastMention(agent.name, discussion.placeOf(agent.name));
          if (cursor === null) {
            discussion.movePlace(agent.name, upTo);
            break; // Nothing may wait between this look and "busy" ending, or a post could slip by.
          }
          const pause = sleep(limits.wakeSeconds * 1000, null, {ref: false, signal: stop.signal}).catch(() => {});
          first ??= cursor;
          const woke = await send(agent, cursor);
          if (stop.signal.aborted) break;
          if (woke || ++failed >= limits.wakeTries) {
            discussion.movePlace(agent.name, woke ? cursor : first);
            first = null;
            failed = 0;
          }
          await pause;
        }
      } catch (error) { console.error('Wake-ups: ' + agent.name + ' waits for the next post.', error); }
      finally { busy = false; }
    };
    bell.on('ring', look);
    stop.signal.addEventListener('abort', () => bell.off('ring', look));
    look();
  }
  return () => stop.abort();
}
