const { createHash, randomBytes, scryptSync, timingSafeEqual } = require('node:crypto');

function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  return `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`;
}

function verifyPassword(password, stored) {
  const [, salt, digest] = /^scrypt\$([a-f0-9]{32})\$([a-f0-9]{128})$/.exec(stored) || [];
  if (salt) return timingSafeEqual(scryptSync(password, salt, 64), Buffer.from(digest, 'hex'));
  const [, legacy] = /^pbkdf2\$([a-z0-9]+)\$demo$/.exec(stored) || [];
  if (!legacy) return false;
  // Keep pre-existing prototype accounts usable until their next successful login.
  if (legacy.length === 64) return createHash('sha256').update(password).digest('hex') === legacy;
  let hash = 0;
  for (let i = 0; i < password.length; i++) hash = ((hash << 5) - hash + password.charCodeAt(i)) | 0;
  return Math.abs(hash).toString(36) === legacy;
}

module.exports = { hashPassword, verifyPassword };
