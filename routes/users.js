const express = require('express');
const { getDb } = require('../db');
const { login, authenticate, adminOnly, userFields } = require('../server/auth');

const router = express.Router();
// Legacy login alias; all management routes below require a validated admin session.
router.post('/login', login(true));
router.use(authenticate, adminOnly);

router.get('/', (req, res) => {
  res.json(getDb().prepare(`SELECT ${userFields} FROM users ORDER BY id`).all());
});

router.param('id', (req, res, next, value) => {
  const id = Number(value);
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(id)) {
    return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
  }
  const target = getDb().prepare(`SELECT ${userFields} FROM users WHERE id = ?`).get(id);
  if (!target) return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
  if (id === req.user.id) return res.status(400).json({ error: 'Tidak bisa mengubah akun sendiri.' });
  req.targetUser = target;
  next();
});

router.put('/:id', (req, res) => {
  const { id } = req.targetUser;
  const input = req.body || {};
  const sets = [], values = [];
  for (const key of ['username', 'email', 'name', 'phone', 'role', 'is_active']) {
    if (!Object.hasOwn(input, key)) continue;
    let value = input[key];
    if (key === 'is_active') {
      if (![0, 1, false, true].includes(value)) return res.status(400).json({ error: 'is_active tidak valid.' });
      value = Number(value);
    } else if (key === 'role') {
      if (!['masyarakat', 'relawan', 'admin'].includes(value)) return res.status(400).json({ error: 'Peran tidak valid.' });
    } else if (typeof value === 'string' && value.length <= 254) {
      value = value.trim() || null;
    } else if (value !== null) {
      return res.status(400).json({ error: `${key} tidak valid.` });
    }
    if (value === null && ['username', 'name'].includes(key)) return res.status(400).json({ error: `${key} wajib diisi.` });
    sets.push(`${key} = ?`);
    values.push(value);
  }
  const db = getDb();
  try {
    db.transaction(() => {
      if (sets.length) db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).run(...values, id);
      if (input.is_active === 0 || input.is_active === false) db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(id);
    })();
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'Username atau email sudah digunakan.' });
    throw error;
  }
  res.json(db.prepare(`SELECT ${userFields} FROM users WHERE id = ?`).get(id));
});

router.delete('/:id', (req, res) => {
  if (req.targetUser.role === 'admin') return res.status(400).json({ error: 'Tidak bisa menghapus akun admin.' });
  try {
    getDb().prepare('DELETE FROM users WHERE id = ?').run(req.targetUser.id);
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_FOREIGNKEY') return res.status(409).json({ error: 'Akun memiliki riwayat laporan; nonaktifkan akun saja.' });
    throw error;
  }
  res.json({ ok: true });
});

module.exports = router;
