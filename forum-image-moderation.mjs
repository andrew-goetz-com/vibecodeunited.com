const metadataFields = ['syntheticId', 'mediaType', 'sizeBytes', 'width', 'height'];

function plainObject(value) {
  return value !== null && typeof value === 'object'
    && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function validateMetadata(metadata) {
  if (!plainObject(metadata)
    || Object.keys(metadata).some(key => !metadataFields.includes(key))
    || metadataFields.some(key => !Object.hasOwn(metadata, key))) {
    throw new TypeError('Metadata must contain only synthetic image fields.');
  }
  if (typeof metadata.syntheticId !== 'string' || !/^synthetic-[a-z0-9-]+$/.test(metadata.syntheticId)) {
    throw new TypeError('syntheticId must use the synthetic- prefix.');
  }
  if (typeof metadata.mediaType !== 'string' || !/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(metadata.mediaType)) {
    throw new TypeError('mediaType must be a media type.');
  }
  for (const field of ['sizeBytes', 'width', 'height']) {
    if (!Number.isSafeInteger(metadata[field]) || metadata[field] < 1) {
      throw new TypeError(field + ' must be a positive safe integer.');
    }
  }
  return Object.freeze(Object.fromEntries(metadataFields.map(field => [field, metadata[field]])));
}

function validatePolicy(policy) {
  const fields = ['requiredApprovals', 'requiredRejections'];
  if (!plainObject(policy)
    || Object.keys(policy).some(key => !fields.includes(key))
    || fields.some(key => !Object.hasOwn(policy, key))) {
    throw new TypeError('Policy must configure approval and rejection thresholds.');
  }
  for (const field of fields) {
    if (!Number.isSafeInteger(policy[field]) || policy[field] < 1) {
      throw new TypeError(field + ' must be a positive safe integer.');
    }
  }
  return Object.freeze({requiredApprovals: policy.requiredApprovals, requiredRejections: policy.requiredRejections});
}

function validateRole(role) {
  if (typeof role !== 'string' || !/^[a-z][a-z0-9-]*$/.test(role)) {
    throw new TypeError('role must be a lowercase role label.');
  }
}

// Synthetic fixture IDs are stable opaque labels, not authenticated identities.
function validateReviewerId(reviewerId) {
  if (typeof reviewerId !== 'string' || !/^synthetic-reviewer-[a-z0-9-]+$/.test(reviewerId)) {
    throw new TypeError('reviewerId must use the synthetic-reviewer- prefix.');
  }
}

function validateDecision(decision) {
  if (!plainObject(decision) || !['approve', 'reject'].includes(decision.action)) {
    throw new TypeError('action must be approve or reject.');
  }
  validateRole(decision.role);
  validateReviewerId(decision.reviewerId);
  return {action: decision.action, role: decision.role, reviewerId: decision.reviewerId};
}

function freezeRecord(status, metadata, policy, decisions) {
  return Object.freeze({
    status,
    metadata,
    policy,
    decisions: Object.freeze(decisions.map(decision => Object.freeze({...decision})))
  });
}

export function createPendingImageModeration(metadata, policy) {
  return freezeRecord('pending', validateMetadata(metadata), validatePolicy(policy), []);
}

// Verify the chronological history, including records rehydrated from JSON.
// The first threshold reached is terminal; no subsequent votes may exist.
function tally(decisions, policy) {
  const reviewers = new Map();
  let approvals = 0;
  let rejections = 0;
  let status = 'pending';
  for (const decision of decisions) {
    if (reviewers.has(decision.reviewerId)) {
      throw new Error('record contains duplicate reviewer votes.');
    }
    if (status !== 'pending') {
      throw new Error('record contains decisions after a terminal threshold.');
    }
    reviewers.set(decision.reviewerId, decision);
    if (decision.action === 'approve') approvals++;
    else rejections++;
    status = approvals >= policy.requiredApprovals ? 'approved'
      : rejections >= policy.requiredRejections ? 'rejected'
        : 'pending';
  }
  return {status, reviewers};
}

export function recordImageModerationDecision(record, vote = {}) {
  if (!plainObject(record)
    || !['pending', 'approved', 'rejected'].includes(record.status)
    || !Array.isArray(record.decisions)) {
    throw new TypeError('record must be an image moderation state.');
  }
  const metadata = validateMetadata(record.metadata);
  const policy = validatePolicy(record.policy);
  const decision = validateDecision(vote);
  const decisions = Array.from(record.decisions, validateDecision);
  const history = tally(decisions, policy);
  if (history.status !== record.status) {
    throw new Error('record status does not match its decision history.');
  }

  const previous = history.reviewers.get(decision.reviewerId);
  if (previous) {
    // A repeated action is an idempotent replay, even after the final vote.
    // Keep the original role label; changing labels cannot earn another vote.
    if (previous.action !== decision.action) {
      throw new Error('Conflicting decision from the same reviewer.');
    }
    return freezeRecord(history.status, metadata, policy, decisions);
  }
  if (history.status !== 'pending') throw new Error('Only pending records can receive decisions.');

  const nextDecisions = [...decisions, decision];
  return freezeRecord(tally(nextDecisions, policy).status, metadata, policy, nextDecisions);
}
