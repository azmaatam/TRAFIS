const express = require('express');
const { getDb } = require('../db');
const { hashPassword } = require('../server/passwords');
const { login, authenticate, logout } = require('../server/auth');

const router = express.Router();
router.post('/register', (req, res) => {
  const { username, email, password, name, phone } = req.body || {};
  if (typeof username !== 'string' || !username.trim() || username.length > 254 ||
      typeof password !== 'string' || password.length < 4 || password.length > 256 ||
      [email, name, phone].some(value => value != null && (typeof value !== 'string' || value.length > 254))) {
    return res.status(400).json({ error: 'Username dan password (4–256 karakter) wajib diisi.' });
  }
  const handle = username.trim();
  const address = email?.trim() || null;
  const displayName = name?.trim() || handle;
  const phoneNumber = phone?.trim() || null;
  try {
    const id = getDb().prepare(`INSERT INTO users (username, email, password_hash, role, name, phone)
      VALUES (?, ?, ?, 'masyarakat', ?, ?)`).run(handle, address, hashPassword(password), displayName, phoneNumber).lastInsertRowid;
    res.status(201).json({ id, username: handle, email: address, role: 'masyarakat', name: displayName, phone: phoneNumber });
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'Username atau email sudah digunakan.' });
    throw error;
  }
});
router.post('/login', login());
router.get('/me', authenticate, (req, res) => res.json(req.user));
router.post('/logout', authenticate, logout);

module.exports = router;
