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
  const first = recordImageModerationDecision(initial, {action: 'approve', role: 'moderator'});
  const approved = recordImageModerationDecision(first, {action: 'approve', role: 'reviewer'});

  assert.equal(first.status, 'pending');
  assert.equal(approved.status, 'approved');
  assert.deepEqual(approved.decisions, [
    {action: 'approve', role: 'moderator'},
    {action: 'approve', role: 'reviewer'}
  ]);
  assert.equal(initial.decisions.length, 0);
});

test('rejects when the configured rejection threshold is reached', () => {
  const initial = createPendingImageModeration(syntheticMetadata(), policy({requiredRejections: 2}));
  const first = recordImageModerationDecision(initial, {action: 'reject', role: 'moderator'});
  const rejected = recordImageModerationDecision(first, {action: 'reject', role: 'reviewer'});

  assert.equal(first.status, 'pending');
  assert.equal(rejected.status, 'rejected');
});

test('validates decision actions and role labels and prevents terminal transitions', () => {
  const initial = createPendingImageModeration(syntheticMetadata(), policy());
  assert.throws(() => recordImageModerationDecision(initial, {action: 'restore', role: 'moderator'}), /approve or reject/);
  assert.throws(() => recordImageModerationDecision(initial, {action: 'approve', role: 'Reviewer Name'}), /role label/);
  const terminal = recordImageModerationDecision(initial, {action: 'approve', role: 'moderator'});
  assert.throws(() => recordImageModerationDecision(terminal, {action: 'reject', role: 'moderator'}), /Only pending/);
});
