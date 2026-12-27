import {createCipheriv, createDecipheriv, randomBytes} from 'node:crypto';

const algorithm = 'aes-256-gcm';
const options = {authTagLength: 16};

function context({project, env, name}, version) {
  const fields = [project, env, name];
  if (!fields.every(s => typeof s === 'string' && s.trim().length > 0) ||
      !Number.isSafeInteger(version) || version < 1) {
    throw new Error('Invalid vault context');
  }
  return Buffer.from(JSON.stringify(['vcu-vault-v1', version, ...fields]));
}

function decode(text, length) {
  if (typeof text !== 'string') throw new Error('Invalid field');
  const bytes = Buffer.from(text, 'base64url');
  if (bytes.toString('base64url') !== text || (length !== undefined && bytes.length !== length)) {
    throw new Error('Invalid field');
  }
  return bytes;
}

// Server-side only. Supply a trusted Map of version -> random 32-byte key.
// Callers must authorize the requested location before looking up a record.
export function createEnvelopeCodec(keys, activeVersion) {
  function keyFor(version) {
    const key = keys.get(version);
    if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error('Invalid vault key');
    return key;
  }
  if (!Number.isSafeInteger(activeVersion) || activeVersion < 1) throw new Error('Invalid key version');
  keyFor(activeVersion);

  return {
    seal(location, value) {
      if (typeof value !== 'string' || !value.isWellFormed()) throw new Error('Invalid secret text');
      const aad = context(location, activeVersion);
      const nonce = randomBytes(12);
      const cipher = createCipheriv(algorithm, keyFor(activeVersion), nonce, options);
      cipher.setAAD(aad);
      const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
      return {
        keyVersion: activeVersion,
        nonce: nonce.toString('base64url'),
        ciphertext: encrypted.toString('base64url'),
        tag: cipher.getAuthTag().toString('base64url'),
      };
    },

    // Derive location from the authorized request, independently of stored data.
    open(location, record) {
      try {
        const {keyVersion, nonce, ciphertext, tag} = record;
        const aad = context(location, keyVersion);
        const decipher = createDecipheriv(algorithm, keyFor(keyVersion), decode(nonce, 12), options);
        decipher.setAAD(aad);
        decipher.setAuthTag(decode(tag, options.authTagLength));
        return Buffer.concat([decipher.update(decode(ciphertext)), decipher.final()]).toString('utf8');
      } catch {
        throw new Error('Cannot open vault record');
      }
    },
  };
}
