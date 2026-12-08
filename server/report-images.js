const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const multer = require('multer');
const { dbPath } = require('../db');

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: 5, fieldSize: 8192, parts: 7, headerPairs: 100 },
}).single('image');

function parsePhoto(req, res, next) {
  if (!req.is('multipart/form-data')) return res.status(400).json({ error: 'Gunakan multipart/form-data dengan kolom image.' });
  upload(req, res, error => {
    if (error instanceof multer.MulterError) return next(error);
    if (error) return res.status(400).json({ error: 'Unggahan gambar tidak valid.' });
    const content = req.file?.buffer;
    const format = imageFormat(content);
    if (!format) return res.status(400).json({ error: 'Foto JPEG, PNG, atau WebP wajib diunggah.' });
    req.photo = { ...format, content, hash: createHash('sha256').update(content).digest('hex') };
    next();
  });
}

function imageFormat(bytes) {
  if (!bytes || bytes.length < 16) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff && bytes.at(-2) === 0xff && bytes.at(-1) === 0xd9) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (bytes.length >= 33 && bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) &&
      bytes.toString('ascii', 12, 16) === 'IHDR' && bytes.subarray(-8, -4).toString('ascii') === 'IEND') {
    return { ext: 'png', mime: 'image/png' };
  }
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.readUInt32LE(4) + 8 === bytes.length &&
      bytes.toString('ascii', 8, 12) === 'WEBP' && ['VP8 ', 'VP8L', 'VP8X'].includes(bytes.toString('ascii', 12, 16))) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

function storePhoto(db, reportId, photo) {
  const url = `/api/reports/${reportId}/image`;
  const filename = `${reportId}.${photo.ext}`;
  const id = db.prepare('INSERT INTO images (report_id, filename, path, mime_type, size) VALUES (?, ?, ?, ?, ?)')
    .run(reportId, filename, url, photo.mime, photo.content.length).lastInsertRowid;
  db.prepare('INSERT INTO image_contents (image_id, content) VALUES (?, ?)').run(id, photo.content);
  db.prepare('UPDATE reports SET image_path = ?, image_hash = ?, image_preview = NULL WHERE id = ?').run(url, photo.hash, reportId);
  return { id: reportId, path: url, filename, size: photo.content.length, mime: photo.mime };
}

function getPhoto(db, report) {
  const row = db.prepare(`SELECT i.filename, c.content FROM images i
    LEFT JOIN image_contents c ON c.image_id = i.id WHERE i.report_id = ? ORDER BY i.id DESC LIMIT 1`).get(report.id);
  if (row?.content) return row.content;
  // Legacy metadata referred to files under data/uploads; only resolve local, simple filenames.
  const filename = row?.filename || /^(?:\/?uploads\/)?([\w.-]+)$/.exec(report.image_path || '')?.[1];
  if (!filename || !/^[a-z0-9_-]+\.(?:jpe?g|png|webp)$/i.test(filename)) return null;
  let fd;
  try {
    fd = fs.openSync(path.join(path.dirname(dbPath), 'uploads', filename), fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.size > MAX_IMAGE_BYTES) return null;
    const bytes = Buffer.alloc(stat.size);
    return fs.readSync(fd, bytes, 0, bytes.length, 0) === bytes.length ? bytes : null;
  } catch (error) {
    if (!['ENOENT', 'ELOOP'].includes(error.code)) throw error;
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

module.exports = { parsePhoto, imageFormat, storePhoto, getPhoto };
