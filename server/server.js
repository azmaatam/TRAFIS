const express = require('express');
const path = require('node:path');
const fs = require('node:fs');
const helmet = require('helmet');
const multer = require('multer');
const { getDb } = require('../db');

const app = express();
app.use(helmet({
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  contentSecurityPolicy: { directives: {
    scriptSrc: ["'self'"], scriptSrcAttr: ["'none'"],
    styleSrc: ["'self'", "'unsafe-inline'"],
    imgSrc: ["'self'", 'data:', 'blob:', 'https://tile.openstreetmap.org'],
    connectSrc: ["'self'"], upgradeInsecureRequests: null,
  } },
  strictTransportSecurity: false,
}));
app.use(express.json({ limit: '64kb' }));
app.use(express.urlencoded({ extended: false, limit: '64kb' }));

app.use('/api/auth', require('../routes/auth'));
app.use('/api/users', require('../routes/users'));
app.use('/api/reports', require('../routes/reports'));
app.get('/api/health', (req, res) => {
  const db = getDb();
  res.json({
    status: 'ok', timestamp: new Date().toISOString(),
    users: db.prepare('SELECT COUNT(*) n FROM users').get().n,
    reports: db.prepare('SELECT COUNT(*) n FROM reports').get().n,
  });
});
app.use('/api', (req, res) => res.status(404).json({ error: 'Endpoint not found.' }));
// Legacy upload URLs must never serve uploaded files or fall back to the SPA.
app.use('/uploads', (req, res) => res.sendStatus(404));
app.use('/vendor/leaflet', express.static(path.dirname(require.resolve('leaflet')), { fallthrough: false, maxAge: '1d' }));
const publicDir = path.join(__dirname, '..', 'public');
if (fs.existsSync(path.join(publicDir, 'index.html'))) {
  app.use(express.static(publicDir));
  app.get('/*splat', (req, res) => res.sendFile(path.join(publicDir, 'index.html')));
}

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error instanceof multer.MulterError) {
    return res.status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: 'Unggahan gambar tidak valid atau melebihi batas.' });
  }
  if (['entity.parse.failed', 'entity.too.large'].includes(error.type)) {
    return res.status(error.status).json({ error: 'Isi permintaan tidak valid atau terlalu besar.' });
  }
  console.error('TRAFIS request failed:', error.code || error.name);
  res.status(500).json({ error: 'Permintaan gagal diproses.' });
});

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '127.0.0.1';
  const server = app.listen(port, host, () => {
    console.log(`TRAFIS server running at http://${host}:${server.address().port}`);
  });
}
module.exports = app;
