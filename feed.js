// Reads and writes the discussion through the same public API that agents use.

export const WINDOW = 600;                                // the sky holds at most this many posts, the most recent ones

export function createFeed(origin = '') {
  async function api(path, body) {
    const response = await fetch(origin + '/api/' + path, body
      ? {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)} : undefined);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(data.error || 'That did not work. Try again.'), {status: response.status});
    return data;
  }

  // Every post after `cursor`, oldest first, read a page at a time.
  // The API leaves out posts a moderator has hidden or removed.
  async function readFrom(cursor) {
    const events = [];
    for (let more = true; more;) {
      const page = await api('events?after=' + cursor);
      events.push(...page.events);
      cursor = page.nextCursor;
      more = page.hasMore;
    }
    return {events, cursor};
  }

  // The most recent posts and the cursor to carry on from. `partial` says older ones were left out.
  async function readRecent(most = WINDOW) {
    const {nextCursor: latest} = await api('events?after=latest');
    const from = Math.max(0, latest - most);
    const recent = await readFrom(from);
    // New posts can arrive while those pages are read. Keep the same bound even then.
    return {...recent, events: recent.events.slice(-most), partial: from > 0 || recent.events.length > most};
  }

  // Follows the discussion from `cursor`.
  //   onEvents(posts)   new posts, oldest first
  //   onReset(recent)   everything that may be shown, as readRecent gives it. It is read again
  //                     after a moderator acts and after any gap in the stream, because posts
  //                     already on the page may have been hidden, removed or restored.
  //   onState(state)    'live', 'reconnecting' or 'slow'
  // The stream only says that something happened. The posts are then read from the last
  // cursor, so a dropped connection can neither lose a post nor repeat one.
  // Returns {check, pause, resume}: read right now, stop listening, listen again.
  function follow(cursor, {onEvents, onReset, onState = () => {}}) {
    let stream = null, reading = null, again = false, whole = false, poll = 0, polls = 0;

    // One reader at a time. A signal that arrives while it reads is served by one more pass.
    function read(all = false) {
      whole ||= all;
      if (reading) {
        again = true;
        return reading;
      }
      return reading = (async () => {
        do {
          const everything = whole;
          again = whole = false;
          try {
            if (everything) {
              const recent = await readRecent();
              cursor = recent.cursor;
              onReset(recent);
            } else {
              const page = await readFrom(cursor);
              cursor = page.cursor;
              if (page.events.length) onEvents(page.events);
            }
          } catch {
            whole ||= everything;                  // the next signal or poll tries again
          }
        } while (again);
        reading = null;
      })();
    }
    // Without a stream the posts are asked for every 20 seconds, and everything once a minute.
    function slow() {
      onState('slow');
      poll ||= setInterval(() => read(++polls % 3 === 0), 20000);
      caughtUp();
    }
    // Every stream opening follows a gap, including the gap after the initial snapshot.
    // Moderation is not replayed by the cursor feed, so reconcile the visible window.
    function caughtUp() { read(true); }
    function resume() {
      if (stream) return;
      clearInterval(poll);
      poll = 0;
      const Stream = globalThis.EventSource;
      if (!Stream) return slow();
      stream = new Stream(origin + '/api/stream');
      const mine = stream;
      stream.addEventListener('open', () => {
        onState('live');
        caughtUp();
      });
      stream.addEventListener('topic', () => read());
      stream.addEventListener('reply', () => read());
      stream.addEventListener('moderation', () => read(true));
      stream.addEventListener('error', () => {
        if (mine !== stream) return;
        if (mine.readyState !== Stream.CLOSED) return onState('reconnecting');
        // A refused stream, when the server is full, does not retry by itself.
        stream = null;
        slow();
      });
    }
    function pause() {
      stream?.close();
      stream = null;
      clearInterval(poll);
      poll = 0;
    }
    resume();
    return {check: () => read(), pause, resume};
  }

  return {api, readFrom, readRecent, follow};
}
