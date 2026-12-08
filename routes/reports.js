const express = require('express');
const { getDb } = require('../db');
const { authenticate } = require('../server/auth');
const { analyzePhoto } = require('../server/road-vision');
const { contexts, assessPriority } = require('../server/report-priority');
const { parsePhoto, imageFormat, storePhoto, getPhoto } = require('../server/report-images');

const router = express.Router();
const PENDING = 'menunggu_verifikasi';
const VERIFIED = 'terverifikasi';
const PROCESSING = 'sedang_ditangani';
const COMPLETE = 'selesai';
const REJECTED = 'ditolak';
const published = new Set([VERIFIED, PROCESSING, COMPLETE]);
const publicStatuses = "('terverifikasi', 'sedang_ditangani', 'selesai')";
const severities = new Set(['ringan', 'sedang', 'berat']);
const notFound = res => res.status(404).json({ error: 'Laporan tidak ditemukan.' });
const forbidden = res => res.status(403).json({ error: 'Tidak punya izin untuk tindakan ini.' });
const photoPresence = 'EXISTS (SELECT 1 FROM images WHERE report_id = r.id) AS has_image';

function reportResponse(report, includePriority = false) {
  const { has_image, ...fields } = report;
  return { ...fields, image_path: has_image || fields.image_path ? `/api/reports/${report.id}/image` : null, image_preview: null, ...(includePriority ? { review_priority: assessPriority(report) } : {}) };
}

function filters(query) {
  const where = [], params = [];
  for (const name of ['status', 'severity']) {
    const value = query[name];
    if (typeof value === 'string' && value) {
      where.push(`r.${name} = ?`);
      params.push(value);
    }
  }
  return { where, params };
}

router.get('/map/data', (req, res) => {
  const { where, params } = filters(req.query);
  where.unshift(`(r.status IN ${publicStatuses} OR (r.status = 'menunggu_verifikasi'
    AND r.severity IN ('ringan', 'sedang', 'berat') AND length(trim(r.damage_type)) > 0
    AND CASE WHEN json_valid(r.ai_recommendation) THEN
      json_extract(r.ai_recommendation, '$.method') = 'yolov8_onnx'
      AND json_extract(r.ai_recommendation, '$.state') = 'estimated' ELSE 0 END))`);
  res.set('Cache-Control', 'no-store');
  res.json(getDb().prepare(`SELECT r.id, r.lat, r.lng, r.damage_type, r.severity, r.status, r.updated_at,
    CASE WHEN r.status = 'menunggu_verifikasi' THEN 'Deteksi kerusakan oleh AI' ELSE r.title END AS title,
    CASE WHEN r.status = 'menunggu_verifikasi' THEN NULL ELSE r.description END AS description,
    CASE WHEN r.status = 'menunggu_verifikasi' THEN 'ai' ELSE 'verified' END AS severity_basis,
    CASE WHEN r.status <> 'menunggu_verifikasi' AND (r.image_path IS NOT NULL OR
      EXISTS (SELECT 1 FROM images WHERE report_id = r.id)) THEN 1 ELSE 0 END AS has_image
    FROM reports r WHERE ${where.join(' AND ')} ORDER BY r.updated_at DESC, r.id DESC LIMIT 100`).all(...params));
});

router.use(authenticate);

function pageNumber(raw, fallback, minimum, maximum) {
  if (raw === undefined) return fallback;
  const n = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : NaN;
  return Number.isSafeInteger(n) && n >= minimum && n <= maximum ? n : null;
}

router.get('/', (req, res) => {
  const { where, params } = filters(req.query);
  const limit = pageNumber(req.query.limit, 50, 1, 1000);
  const skip = pageNumber(req.query.skip, 0, 0, 1000000);
  if (limit === null || skip === null) return res.status(400).json({ error: 'Pagination tidak valid.' });
  if (req.user.role === 'masyarakat') {
    where.push(`(r.user_id = ? OR r.status IN ${publicStatuses})`);
    params.push(req.user.id);
  }
  const rows = getDb().prepare(`SELECT r.*, ${photoPresence}, COALESCE(u.name, '—') AS user_name FROM reports r
    LEFT JOIN users u ON u.id = r.user_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY r.id DESC LIMIT ? OFFSET ?`).all(...params, limit, skip);
  res.json(rows.map(row => reportResponse(row, req.user.role === 'relawan')));
});

function coordinates(lat, lng) {
  function parse(value, bound) {
    if (typeof value === 'string' && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim())) value = Number(value);
    return Number.isFinite(value) && Math.abs(value) <= bound ? value : null;
  }
  return [parse(lat, 90), parse(lng, 180)];
}
function reportText(req, res) {
  const { title, description } = req.body || {};
  const [lat, lng] = coordinates(req.body?.lat, req.body?.lng);
  if (typeof title !== 'string' || title.trim().length < 3 || title.length > 200 ||
      (description !== undefined && (typeof description !== 'string' || description.length > 4000))) {
    res.status(400).json({ error: 'Judul harus 3–200 karakter dan deskripsi maksimal 4000 karakter.' });
  } else if (lat === null || lng === null) {
    res.status(400).json({ error: 'Latitude dan longitude yang valid wajib diisi.' });
  } else {
    return { title: title.trim(), description: description?.trim() || 'Laporan tanpa deskripsi tambahan.', lat, lng };
  }
}

router.post('/', parsePhoto, async (req, res) => {
  const fields = reportText(req, res);
  if (!fields) return;
  const { title, description, lat, lng } = fields;
  const context = req.body.road_context ?? 'unknown';
  if (!contexts.has(context)) return res.status(400).json({ error: 'Konteks lokasi tidak valid.' });
  const db = getDb();
  const ai = await analyzePhoto(req.photo.content);
  const saved = db.transaction(() => {
    const id = db.prepare(`INSERT INTO reports (user_id, title, description, lat, lng, status, damage_type,
      severity, ai_confidence, ai_recommendation, road_context) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(req.user.id, title, description, lat, lng, PENDING, ai.damage_type, ai.severity, ai.confidence, JSON.stringify(ai), context).lastInsertRowid;
    storePhoto(db, id, req.photo);
    db.prepare('INSERT INTO report_history (report_id, old_status, new_status, changed_by, note) VALUES (?, ?, ?, ?, ?)')
      .run(id, PENDING, PENDING, req.user.id, 'Laporan dibuat');
    return db.prepare('SELECT * FROM reports WHERE id = ?').get(id);
  })();
  res.status(201).json({ ...reportResponse(saved), ai });
});

router.param('id', (req, res, next, raw) => {
  const id = Number(raw);
  if (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(id)) return notFound(res);
  const report = getDb().prepare(`SELECT r.*, ${photoPresence} FROM reports r WHERE r.id = ?`).get(id);
  if (!report || (req.user.role === 'masyarakat' && report.user_id !== req.user.id && !published.has(report.status))) return notFound(res);
  req.report = report;
  next();
});

router.get('/:id', (req, res) => {
  const history = getDb().prepare('SELECT * FROM report_history WHERE report_id = ? ORDER BY id DESC LIMIT 10').all(req.report.id);
  res.json({ report: reportResponse(req.report, req.user.role === 'relawan'), history });
});

function canTransition(role, from, to) {
  if (role === 'relawan') return from === PENDING && [VERIFIED, REJECTED].includes(to);
  if (role === 'admin') return (from === VERIFIED && to === PROCESSING) || (from === PROCESSING && to === COMPLETE);
  return false;
}

router.put('/:id', (req, res) => {
  const input = req.body || {};
  const report = req.report;
  const user = req.user;
  const staff = user.role !== 'masyarakat';
  const ownerEditing = report.user_id === user.id && report.status === PENDING;
  const transitioning = Object.hasOwn(input, 'status');
  const nextStatus = input.status;
  if (transitioning && !canTransition(user.role, report.status, nextStatus)) return forbidden(res);
  if (!transitioning && !ownerEditing && !staff) return forbidden(res);
  const { note, reject_reason: reason } = input;
  if ((note !== undefined && (typeof note !== 'string' || note.length > 2000)) ||
      (nextStatus === REJECTED && (typeof reason !== 'string' || !reason.trim() || reason.length > 2000))) {
    return res.status(400).json({ error: 'Alasan penolakan wajib diisi; catatan dan alasan maksimal 2000 karakter.' });
  }
  const changes = {};
  const textKeys = ['title', 'description', 'lat', 'lng'];
  if (textKeys.some(key => Object.hasOwn(input, key))) {
    if (!ownerEditing) return forbidden(res);
    const fields = reportText({ body: Object.fromEntries(textKeys.map(key => [key, Object.hasOwn(input, key) ? input[key] : (report[key] ?? undefined)])) }, res);
    if (!fields) return;
    Object.assign(changes, fields);
  }
  if (Object.hasOwn(input, 'severity') || Object.hasOwn(input, 'damage_type')) {
    if (!staff) return forbidden(res);
    if (Object.hasOwn(input, 'severity')) {
      if (!severities.has(input.severity)) return res.status(400).json({ error: 'Tingkat kerusakan tidak valid.' });
      changes.severity = input.severity;
    }
    if (Object.hasOwn(input, 'damage_type')) {
      if (typeof input.damage_type !== 'string' || !input.damage_type.trim() || input.damage_type.length > 80) {
        return res.status(400).json({ error: 'Jenis kerusakan tidak valid.' });
      }
      changes.damage_type = input.damage_type.trim();
    }
  }
  if (nextStatus === VERIFIED && !severities.has(changes.severity ?? report.severity)) {
    return res.status(400).json({ error: 'Relawan harus memilih tingkat kerusakan sebelum verifikasi.' });
  }
  const now = new Date().toISOString();
  if (transitioning) changes.status = nextStatus;
  if (nextStatus === VERIFIED || nextStatus === REJECTED) {
    changes.verified_by = user.id;
    changes.verified_at = now;
    changes.reject_reason = nextStatus === REJECTED ? reason.trim() : null;
  }
  if (Object.keys(changes).length === 0) return res.json(reportResponse(report));
  changes.updated_at = now;
  const db = getDb();
  const updated = db.transaction(() => {
    const result = db.prepare(`UPDATE reports SET ${Object.keys(changes).map(key => `${key} = ?`).join(', ')} WHERE id = ? AND status = ?`)
      .run(...Object.values(changes), report.id, report.status);
    if (!result.changes) return null;
    if (transitioning) {
      db.prepare('INSERT INTO report_history (report_id, old_status, new_status, changed_by, note) VALUES (?, ?, ?, ?, ?)')
        .run(report.id, report.status, nextStatus, user.id, nextStatus === REJECTED ? reason.trim() : (note?.trim() || `Status diperbarui oleh ${user.role}`));
    }
    return db.prepare(`SELECT r.*, ${photoPresence} FROM reports r WHERE r.id = ?`).get(report.id);
  })();
  if (!updated) return res.status(409).json({ error: 'Status laporan sudah berubah.' });
  return res.json(reportResponse(updated));
});

router.delete('/:id', (req, res) => {
  const report = req.report;
  if (req.user.role !== 'admin' && (req.user.id !== report.user_id || report.status !== PENDING)) return forbidden(res);
  const db = getDb();
  const deleted = db.transaction(() => {
    if (!db.prepare('SELECT id FROM reports WHERE id = ? AND status = ?').get(report.id, report.status)) return false;
    db.prepare('DELETE FROM report_history WHERE report_id = ?').run(report.id);
    db.prepare('DELETE FROM images WHERE report_id = ?').run(report.id);
    db.prepare('DELETE FROM reports WHERE id = ?').run(report.id);
    return true;
  }).immediate();
  if (!deleted) return res.status(409).json({ error: 'Status laporan sudah berubah.' });
  res.json({ ok: true });
});

router.get('/:id/image', (req, res) => {
  const bytes = getPhoto(getDb(), req.report);
  const format = imageFormat(bytes);
  if (!format) return res.status(404).json({ error: 'Tidak ada gambar.' });
  res.set('Content-Type', format.mime).set('Content-Disposition', `inline; filename="report-${req.report.id}.${format.ext}"`).send(bytes);
});

// Compatibility endpoint for photo-less legacy pending reports only.
router.post('/:id/image', (req, res, next) => {
  const report = req.report;
  if (req.user.role !== 'admin' && req.user.id !== report.user_id) return forbidden(res);
  if (report.status !== PENDING || report.image_path || getDb().prepare('SELECT id FROM images WHERE report_id = ? LIMIT 1').get(report.id)) {
    return res.status(409).json({ error: 'Foto hanya bisa ditambahkan pada laporan tertunda tanpa foto.' });
  }
  next();
}, parsePhoto, (req, res) => {
  const db = getDb();
  const id = req.report.id;
  const photo = db.transaction(() => {
    const current = db.prepare('SELECT * FROM reports WHERE id = ?').get(id);
    if (!current || current.status !== PENDING || current.image_path || db.prepare('SELECT id FROM images WHERE report_id = ? LIMIT 1').get(id)) return null;
    return storePhoto(db, id, req.photo);
  }).immediate();
  if (!photo) return res.status(409).json({ error: 'Laporan atau foto sudah berubah.' });
  res.json(photo);
});

module.exports = router;
