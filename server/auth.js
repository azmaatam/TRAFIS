const { createHash, randomBytes } = require('node:crypto');
const { getDb } = require('../db');
const { hashPassword, verifyPassword } = require('./passwords');

const userFields = 'id, username, email, role, name, phone, is_active, created_at';
const hashToken = token => createHash('sha256').update(token).digest('hex');
const SESSION_MS = 24 * 60 * 60 * 1000;

function login(adminOnly = false) {
  return (req, res) => {
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || !username.trim() || username.length > 254 ||
        typeof password !== 'string' || !password || password.length > 256) {
      return res.status(400).json({ error: 'Username dan password wajib diisi.' });
    }
    const db = getDb();
    const identifier = username.trim();
    let user = db.prepare('SELECT * FROM users WHERE username = ?').get(identifier);
    if (!user) {
      const matches = db.prepare('SELECT * FROM users WHERE email = ? COLLATE NOCASE OR phone = ? LIMIT 2').all(identifier, identifier);
      if (matches.length === 1) user = matches[0];
    }
    if (!user || (adminOnly && user.role !== 'admin') || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: 'Kredensial tidak valid.' });
    }
    if (!user.is_active) return res.status(403).json({ error: 'Akun dinonaktifkan. Hubungi admin.' });
    const { password_hash, ...safe } = user;
    const token = randomBytes(32).toString('hex');
    const now = Date.now();
    db.transaction(() => {
      if (!password_hash.startsWith('scrypt$')) {
        db.prepare('UPDATE users SET password_hash = ? WHERE id = ? AND password_hash = ?')
          .run(hashPassword(password), user.id, password_hash);
      }
      db.prepare('DELETE FROM auth_sessions WHERE expires_at <= ?').run(now);
      db.prepare('INSERT INTO auth_sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
        .run(hashToken(token), user.id, now + SESSION_MS);
    })();
    res.set('Cache-Control', 'no-store').json({ ...safe, token });
  };
}

function authenticate(req, res, next) {
  const match = /^Bearer ([a-f0-9]{64})$/i.exec(req.get('authorization') || '');
  if (match) {
    const tokenHash = hashToken(match[1]);
    const user = getDb().prepare(`SELECT ${userFields} FROM users
      WHERE id = (SELECT user_id FROM auth_sessions WHERE token_hash = ? AND expires_at > ?)
      AND is_active = 1`).get(tokenHash, Date.now());
    if (user) {
      req.user = user;
      req.tokenHash = tokenHash;
      res.set('Cache-Control', 'no-store');
      return next();
    }
  }
  res.set('WWW-Authenticate', 'Bearer').status(401).json({ error: 'Harus login.' });
}

function logout(req, res) {
  getDb().prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(req.tokenHash);
  res.json({ ok: true });
}

function adminOnly(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Hanya admin yang bisa mengakses.' });
  next();
}

module.exports = { login, authenticate, logout, adminOnly, userFields };
