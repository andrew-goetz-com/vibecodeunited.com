import {createHash, randomUUID} from 'node:crypto';
import {crc32, deflateSync} from 'node:zlib';

// Accept only packed RGB pixels. The server never parses an uploaded image
// container, stores filenames or republishes arbitrary metadata.
function uint(n) {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(n);
  return bytes;
}
function chunk(name, data) {
  const payload = Buffer.concat([Buffer.from(name), data]);
  return Buffer.concat([uint(data.length), payload, uint(crc32(payload))]);
}
function encode({width, height, rgb}, policy) {
  if (![width,height].every(n => Number.isSafeInteger(n) && n > 0 && n <= policy.maxSide)
      || typeof rgb !== 'string' || rgb.length !== width * height * 4) return;
  const pixels = Buffer.from(rgb, 'base64');
  if (pixels.toString('base64') !== rgb || pixels.length !== width * height * 3) return;
  const stride = width * 3;
  const rows = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; ++y) pixels.copy(rows, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([uint(width), uint(height), Buffer.from([8,2,0,0,0])])),
    chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))
  ]);
}

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const repository = 'andrew-goetz-com/vibecodeunited.com';

// The public issue is a receipt only. No authorization, post text or image
// data travels to GitHub. Moderators create the issue after inspecting the image.
export async function checkReceipt(number, marker) {
  const response = await fetch('https://api.github.com/repos/' + repository + '/issues/' + number, {
    headers: {'User-Agent':'VibeCodeUnited'}, signal:AbortSignal.timeout(5000), redirect:'error'
  });
  if (response.status === 404) return false;
  if (!response.ok) throw new Error('Receipt service unavailable.');
  const issue = await response.json();
  return issue.number === number && !issue.pull_request && issue.state === 'open'
    && issue.body?.trim() === marker;
}

export function eraseImages(db, target, id) {
  // Permanent removal must also work after the operator disables uploads.
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='forum_images'").get()) return;
  db.prepare("UPDATE forum_images SET bytes=NULL,status='removed' WHERE " +
    (target === 'topic' ? 'topic=?' : "target='reply' AND post=?")).run(id);
}

export function imageReview({db, policy, Problem, atomically, visible, reviewer, reviewers, check = checkReceipt}) {
  const {requiredApprovals, requiredRejections, maxSide, maxPending} = policy;
  if (![requiredApprovals, requiredRejections, maxSide, maxPending].every(n => Number.isSafeInteger(n) && n > 0))
    throw new Error('Invalid image review policy.');
  const snapshot = JSON.stringify({requiredApprovals, requiredRejections, maxSide, maxPending});
  db.exec(`
    CREATE TABLE IF NOT EXISTS forum_images (
      id TEXT PRIMARY KEY, target TEXT NOT NULL, post INTEGER NOT NULL, topic INTEGER NOT NULL,
      sha TEXT NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, bytes BLOB,
      policy TEXT NOT NULL, issue INTEGER UNIQUE, status TEXT NOT NULL, UNIQUE(target,post));
    CREATE INDEX IF NOT EXISTS image_status ON forum_images(status);
    CREATE INDEX IF NOT EXISTS image_topic ON forum_images(topic);
    CREATE TABLE IF NOT EXISTS image_votes (
      event TEXT PRIMARY KEY, image TEXT NOT NULL, reviewer TEXT NOT NULL,
      action TEXT NOT NULL, at INTEGER NOT NULL, UNIQUE(image,reviewer));
    CREATE TABLE IF NOT EXISTS refused_images (sha TEXT PRIMARY KEY);
  `);
  const get = db.prepare('SELECT * FROM forum_images WHERE id=?');
  const summary = db.prepare('SELECT id,status,issue FROM forum_images WHERE target=? AND post=?');
  const denied = sha => db.prepare('SELECT 1 FROM refused_images WHERE sha=?').get(sha);
  const votes = id => db.prepare('SELECT * FROM image_votes WHERE image=? ORDER BY rowid').all(id);
  function describe(row) {
    const {id, target, post, topic, sha, width, height, issue, status} = row;
    const marker = ['VCU image', id, sha, target, post, 'topic', topic, width + 'x' + height, row.bytes.length + ' bytes'].join(' ');
    return {id, target, post, topic, sha, width, height, issue, status, marker, decisions:votes(id)};
  }
  function requireVisible(id) {
    const row = get.get(id);
    if (!row?.bytes || !visible(row) || denied(row.sha) || hash(row.bytes) !== row.sha)
      throw new Problem(404, 'Image unavailable.');
    return row;
  }

  // Preserve hidden and paused records for restoration, but reserve queue
  // capacity only for decisions the current moderator team can still make.
  const pending = db.prepare("SELECT id,target,topic,post,policy FROM forum_images WHERE status='pending' ORDER BY rowid");
  function eligible(row) {
    if (row.policy !== snapshot || !visible(row)) return false;
    const prior = votes(row.id);
    if (prior.some(v => !reviewers.has(v.reviewer))) return false;
    const remaining = reviewers.size - prior.length;
    return prior.filter(v => v.action === 'approve').length + remaining >= requiredApprovals ||
      prior.filter(v => v.action === 'reject').length + remaining >= requiredRejections;
  }
  function stage(value, target, post, topic) {
    if (value === undefined) return;
    const bytes = value && encode(value, policy);
    if (!bytes) throw new Problem(400, 'Expected a bounded RGB image.');
    const sha = hash(bytes);
    if (denied(sha)) throw new Problem(403, 'Image refused.');
    if (reviewers.size < Math.max(requiredApprovals,requiredRejections))
      throw new Problem(503, 'Image review is not configured.');
    if (pending.all().filter(eligible).length >= maxPending)
      throw new Problem(429, 'Image review queue full.');
    db.prepare(`INSERT INTO forum_images(id,target,post,topic,sha,width,height,bytes,policy,status)
      VALUES(?,?,?,?,?,?,?,?,?,'pending')`).run(randomUUID(), target, post, topic, sha, value.width, value.height, bytes, snapshot);
  }

  async function decide(id, body, moderator) {
    const {action, event, sha, issue} = body;
    const who = reviewer(moderator);
    if (!['approve','reject'].includes(action) || typeof event !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(event)
        || typeof sha !== 'string' || !Number.isSafeInteger(issue) || issue < 1)
      throw new Problem(400, 'Supply action, decision ID, digest and review issue.');
    const replay = () => {
      const prior = db.prepare('SELECT * FROM image_votes WHERE event=?').get(event);
      if (!prior) return;
      const row = get.get(id);
      if (!row || prior.image !== id || prior.reviewer !== who || prior.action !== action || row.sha !== sha || row.issue !== issue)
        throw new Problem(409, 'Decision ID conflict.');
      return {event, status:row.status};
    };
    const previous = replay();
    if (previous) return previous;
    function current() {
      const row = requireVisible(id);
      if (row.status !== 'pending' || row.policy !== snapshot || row.sha !== sha ||
          (row.issue && row.issue !== issue) || votes(id).some(v => v.reviewer === who || !reviewers.has(v.reviewer)) ||
          db.prepare('SELECT 1 FROM forum_images WHERE issue=? AND id<>?').get(issue, id))
        throw new Problem(409, 'Review changed or already recorded.');
      return row;
    }
    const before = current();
    let valid;
    try { valid = await check(issue, describe(before).marker); }
    catch { throw new Problem(503, 'Review service unavailable. Retry with the same decision ID.'); }
    if (!valid) throw new Problem(409, 'Cannot confirm the metadata-only review issue.');
    return atomically(() => {
      const repeated = replay();
      if (repeated) return repeated;
      current();
      db.prepare('INSERT INTO image_votes VALUES(?,?,?,?,?)').run(event,id,who,action,Date.now());
      const all = votes(id);
      const approvals = all.filter(v => v.action === 'approve').length;
      const status = all.length - approvals >= requiredRejections ? 'rejected'
        : approvals >= requiredApprovals ? 'approved' : 'pending';
      db.prepare('UPDATE forum_images SET issue=?,status=? WHERE id=?').run(issue,status,id);
      if (status === 'rejected') {
        db.prepare('INSERT OR IGNORE INTO refused_images VALUES(?)').run(sha);
        db.prepare("UPDATE forum_images SET status='rejected',bytes=NULL WHERE sha=?").run(sha);
      }
      return {event,status};
    });
  }
  return {
    stage, decide,
    show(post, target) {
      if (post.hidden) return post;
      const row = summary.get(target, post.id);
      if (!row) return post;
      const image = {status:row.status};
      if (row.status === 'approved') image.url = '/api/images/' + row.id;
      if (row.issue) image.review = 'https://github.com/' + repository + '/issues/' + row.issue;
      return {...post, image};
    },
    queue() {
      return pending.all().filter(eligible).map(({id}) => describe(get.get(id)));
    },
    read(id, preview) {
      const row = requireVisible(id);
      if (!preview && row.status !== 'approved') throw new Problem(404, 'Image unavailable.');
      return row.bytes;
    }
  };
}
