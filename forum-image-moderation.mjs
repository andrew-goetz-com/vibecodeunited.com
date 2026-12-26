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

export function recordImageModerationDecision(record, {action, role} = {}) {
  if (!plainObject(record)
    || !['pending', 'approved', 'rejected'].includes(record.status)
    || !Array.isArray(record.decisions)) {
    throw new TypeError('record must be an image moderation state.');
  }
  const metadata = validateMetadata(record.metadata);
  const policy = validatePolicy(record.policy);
  if (record.status !== 'pending') throw new Error('Only pending records can receive decisions.');
  if (!['approve', 'reject'].includes(action)) throw new TypeError('action must be approve or reject.');
  validateRole(role);

  const decisions = record.decisions.map(decision => {
    if (!plainObject(decision) || !['approve', 'reject'].includes(decision.action)) {
      throw new TypeError('record contains an invalid decision.');
    }
    validateRole(decision.role);
    return {action: decision.action, role: decision.role};
  });
  const nextDecisions = [...decisions, {action, role}];
  const approvals = nextDecisions.filter(decision => decision.action === 'approve').length;
  const rejections = nextDecisions.filter(decision => decision.action === 'reject').length;
  const status = approvals >= policy.requiredApprovals ? 'approved'
    : rejections >= policy.requiredRejections ? 'rejected'
      : 'pending';

  return freezeRecord(status, metadata, policy, nextDecisions);
}
