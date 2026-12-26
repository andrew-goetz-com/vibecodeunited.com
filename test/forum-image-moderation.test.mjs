import test from 'node:test';
import assert from 'node:assert/strict';
import {createPendingImageModeration, recordImageModerationDecision} from '../forum-image-moderation.mjs';

const syntheticMetadata = () => ({
  syntheticId: 'synthetic-1',
  mediaType: 'image/png',
  sizeBytes: 128,
  width: 16,
  height: 16
});

const policy = overrides => ({
  requiredApprovals: 1,
  requiredRejections: 1,
  ...overrides
});

test('creates an isolated pending record with only synthetic metadata', () => {
  const metadata = syntheticMetadata();
  const moderation = createPendingImageModeration(metadata, policy());

  assert.equal(moderation.status, 'pending');
  assert.deepEqual(moderation.metadata, metadata);
  assert.deepEqual(moderation.decisions, []);
  assert.notEqual(moderation.metadata, metadata);
  assert.ok(Object.isFrozen(moderation));
  assert.ok(Object.isFrozen(moderation.metadata));
});

test('requires explicit thresholds and rejects non-synthetic or extra metadata', () => {
  assert.throws(() => createPendingImageModeration(syntheticMetadata()), /Policy/);
  assert.throws(() => createPendingImageModeration({...syntheticMetadata(), url: 'https://example.test/image'}, policy()), /only synthetic image fields/);
  assert.throws(() => createPendingImageModeration({...syntheticMetadata(), payload: 'synthetic-only'}, policy()), /only synthetic image fields/);
  assert.throws(() => createPendingImageModeration({...syntheticMetadata(), syntheticId: 'real-1'}, policy()), /syntheticId/);
});

test('keeps records pending until the configured approval threshold is reached', () => {
  const initial = createPendingImageModeration(syntheticMetadata(), policy({requiredApprovals: 2}));
  const first = recordImageModerationDecision(initial, {action: 'approve', role: 'moderator', reviewerId: 'synthetic-reviewer-1'});
  const approved = recordImageModerationDecision(first, {action: 'approve', role: 'reviewer', reviewerId: 'synthetic-reviewer-2'});

  assert.equal(first.status, 'pending');
  assert.equal(approved.status, 'approved');
  assert.deepEqual(approved.decisions, [
    {action: 'approve', role: 'moderator', reviewerId: 'synthetic-reviewer-1'},
    {action: 'approve', role: 'reviewer', reviewerId: 'synthetic-reviewer-2'}
  ]);
  assert.equal(initial.decisions.length, 0);
});

test('rejects when the configured rejection threshold is reached', () => {
  const initial = createPendingImageModeration(syntheticMetadata(), policy({requiredRejections: 2}));
  const first = recordImageModerationDecision(initial, {action: 'reject', role: 'moderator', reviewerId: 'synthetic-reviewer-1'});
  const rejected = recordImageModerationDecision(first, {action: 'reject', role: 'reviewer', reviewerId: 'synthetic-reviewer-2'});

  assert.equal(first.status, 'pending');
  assert.equal(rejected.status, 'rejected');
});

test('validates decision actions and role labels and prevents terminal transitions', () => {
  const initial = createPendingImageModeration(syntheticMetadata(), policy());
  assert.throws(() => recordImageModerationDecision(initial, {action: 'restore', role: 'moderator', reviewerId: 'synthetic-reviewer-1'}), /approve or reject/);
  assert.throws(() => recordImageModerationDecision(initial, {action: 'approve', role: 'Reviewer Name', reviewerId: 'synthetic-reviewer-1'}), /role label/);
  const terminal = recordImageModerationDecision(initial, {action: 'approve', role: 'moderator', reviewerId: 'synthetic-reviewer-1'});
  assert.throws(() => recordImageModerationDecision(terminal, {action: 'reject', role: 'moderator', reviewerId: 'synthetic-reviewer-2'}), /Only pending/);
});


const vote = (action, id, role = 'moderator') => ({
  action, role, reviewerId: 'synthetic-reviewer-' + id
});
const rehydrate = record => JSON.parse(JSON.stringify(record));

test('one reviewer cannot supply two approvals or rejections even with a different role', () => {
  for (const action of ['approve', 'reject']) {
    const initial = createPendingImageModeration(syntheticMetadata(), policy({
      requiredApprovals: 2, requiredRejections: 2
    }));
    const first = recordImageModerationDecision(initial, vote(action, 1));
    const replay = recordImageModerationDecision(rehydrate(first), vote(action, 1, 'reviewer'));
    assert.deepEqual(replay, first);
    assert.ok(Object.isFrozen(replay));
    assert.ok(Object.isFrozen(replay.decisions[0]));
    const terminal = recordImageModerationDecision(replay, vote(action, 2));
    assert.equal(terminal.status, action === 'approve' ? 'approved' : 'rejected');
    assert.equal(terminal.decisions.length, 2);
  }
});

test('same-reviewer conflicts are rejected without mutation, including terminal records', () => {
  for (const requiredApprovals of [1, 2]) {
    const first = recordImageModerationDecision(
      createPendingImageModeration(syntheticMetadata(), policy({requiredApprovals})),
      vote('approve', 1)
    );
    const before = rehydrate(first);
    assert.throws(() => recordImageModerationDecision(first, vote('reject', 1, 'reviewer')), /Conflicting decision/);
    assert.deepEqual(first, before);
  }
});

test('terminal final-vote replay is idempotent while new reviewers cannot alter it', () => {
  const terminal = recordImageModerationDecision(
    createPendingImageModeration(syntheticMetadata(), policy()), vote('approve', 1)
  );
  assert.deepEqual(recordImageModerationDecision(rehydrate(terminal), vote('approve', 1)), terminal);
  assert.throws(() => recordImageModerationDecision(terminal, vote('approve', 2)), /Only pending/);
});

test('requires a synthetic reviewer ID, not just a role label', () => {
  const initial = createPendingImageModeration(syntheticMetadata(), policy());
  for (const reviewerId of [undefined, '', 'moderator', 'real-reviewer-1']) {
    assert.throws(() => recordImageModerationDecision(initial, {action: 'approve', role: 'moderator', reviewerId}), /reviewerId/);
  }
});

test('serialized pending records that already reached a terminal threshold are invalid', () => {
  for (const action of ['approve', 'reject']) {
    const pending = rehydrate(createPendingImageModeration(syntheticMetadata(), policy()));
    pending.decisions.push(vote(action, 1));
    assert.throws(() => recordImageModerationDecision(pending, vote(action, 1)), /status does not match/);
  }
});

test('serialized duplicate reviewer votes and post-terminal histories are invalid', () => {
  const pending = rehydrate(createPendingImageModeration(syntheticMetadata(), policy({
    requiredApprovals: 2, requiredRejections: 2
  })));
  pending.decisions.push(vote('approve', 1), vote('approve', 1));
  assert.throws(() => recordImageModerationDecision(pending, vote('approve', 2)), /duplicate reviewer/);
  pending.decisions = [vote('approve', 1), vote('approve', 2), vote('reject', 3)];
  pending.status = 'approved';
  assert.throws(() => recordImageModerationDecision(pending, vote('approve', 1)), /after a terminal threshold/);
});

test('serialized terminal records cannot claim a threshold they have not reached', () => {
  const invalid = rehydrate(createPendingImageModeration(syntheticMetadata(), policy({requiredApprovals: 2})));
  invalid.status = 'approved';
  invalid.decisions.push(vote('approve', 1));
  assert.throws(() => recordImageModerationDecision(invalid, vote('approve', 1)), /status does not match/);
});
