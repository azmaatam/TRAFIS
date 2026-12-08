// db.js — SQLite schema & seed data for TRAFIS
const Database = require("better-sqlite3");
const fs = require("fs");
const path = require("path");
const { hashPassword } = require("./server/passwords");

const dbPath = path.resolve(process.env.TRAFIS_DB_PATH || path.join(__dirname, "data", "trafis.db"));

let db = null;

function getDb() {
  if (!db) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    db = new Database(dbPath);
    db.pragma("journal_mode = WAL");
    migrate(db);
    db.transaction(() => seed(db)).immediate();
  }
  return db;
}

function migrate(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('masyarakat','relawan','admin')),
      name TEXT NOT NULL,
      phone TEXT,
      avatar TEXT,
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      description TEXT,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      damage_type TEXT,
      severity TEXT CHECK(severity IN ('ringan','sedang','berat')),
      ai_confidence REAL,
      ai_recommendation TEXT,
      image_path TEXT,
      image_hash TEXT,
      image_preview TEXT,
      status TEXT NOT NULL CHECK(status IN ('menunggu_verifikasi','terverifikasi','sedang_ditangani','selesai','ditolak')),
      verified_by INTEGER,
      verified_at TEXT,
      reject_reason TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (verified_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS report_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_id INTEGER NOT NULL,
      old_status TEXT,
      new_status TEXT,
      changed_by INTEGER,
      note TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (report_id) REFERENCES reports(id),
      FOREIGN KEY (changed_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS images (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_id INTEGER NOT NULL,
      filename TEXT NOT NULL,
      path TEXT,
      mime_type TEXT,
      size INTEGER,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (report_id) REFERENCES reports(id)
    );

    CREATE TABLE IF NOT EXISTS auth_sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS image_contents (
      image_id INTEGER PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE,
      content BLOB NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_auth_sessions_expiry ON auth_sessions(expires_at);
    CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status);
    CREATE INDEX IF NOT EXISTS idx_reports_lat_lng ON reports(lat, lng);
    CREATE INDEX IF NOT EXISTS idx_report_history_report ON report_history(report_id);
    CREATE INDEX IF NOT EXISTS idx_images_report ON images(report_id);
  `);

  if (!db.prepare("PRAGMA table_info(reports)").all().some(column => column.name === "road_context")) {
    db.exec("ALTER TABLE reports ADD COLUMN road_context TEXT NOT NULL DEFAULT 'unknown' CHECK(road_context IN ('unknown', 'active_lane', 'roadside'))");
  }

  // Indexes for history and queries
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_report_history_changed ON report_history(changed_by, created_at);
  `);
}

function seed(db) {
  // Check if already seeded
  const count = db.prepare("SELECT COUNT(*) AS n FROM users").get();
  if (count.n > 0) return;


  // Demo users: masyarakat, relawan, admin
  const stmt = db.prepare(
    "INSERT INTO users (username, email, password_hash, role, name, phone, is_active) VALUES (?, ?, ?, ?, ?, ?, ?)"
  );

  const users = [
    ["masyarakat", "masyarakat@example.com", hashPassword("demo123"), "masyarakat", "Budi Masyarakat", "08123456789", 1],
    ["relawan",    "relawan@example.com",    hashPassword("demo123"), "relawan",    "Sari Relawan",    "08234567890", 1],
    ["admin",      "admin@example.com",      hashPassword("demo123"), "admin",      "Admin TRAFIS",    "08345678901", 1],
  ];
  for (const u of users) stmt.run(...u);

  // Seed reports in various statuses and locations
  const rStmt = db.prepare(`
    INSERT INTO reports (user_id, title, description, lat, lng, damage_type, severity,
      ai_confidence, ai_recommendation, status, verified_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const iso = (d) => new Date(d).toISOString();

  const seedReports = [
    // 1. Menunggu verifikasi — berat, jalan tipis
    [1, "Lubang besar di tikungan jalan", "Lubang setinggi 30cm di tikungan jalan depansekolah", -6.9175, 107.6191, "lubang", "berat", 0.82, "Segera tutup lubang atau kurangi kecepatan", "menunggu_verifikasi", null, iso("2026-11-24T08:00:00"), iso("2026-11-24T08:00:00")],
    // 2. Sedang ditangani
    [1, "Retak aspal di jalan utama", "Retak panjang ±2m di sisi kiri jalan", -6.9123, 107.6050, "retak", "sedang", 0.74, "Lapisi retak untuk kenyamanan berkendara", "sedang_ditangani", 2, iso("2026-11-24T09:30:00"), iso("2026-11-24T11:00:00")],
    // 3. Terverifikasi → selesai
    [1, "Besi tumpul mengganggu kalung", "Besi tumpul kelokan di tengah pekarangan", -6.9201, 107.6210, "besitumpul", "sedang", 0.68, "Arahkan ke lokasi aman dan lapisi", "selesai", 2, iso("2026-11-23T14:20:00"), iso("2026-11-25T07:15:00")],
    // 4. Sudah ditolak
    [1, "Longsor ringan", "Longsor kecil di tepi jalan yang mengganggu", -6.9150, 107.6155, "longsor", "ringan", 0.55, "Monitor dan lapisi area yang longsor", "ditolak", 2, iso("2026-11-23T07:45:00"), iso("2026-11-23T09:30:00")],
    // 5. Sudah selesai, baru
    [2, "Potongan rumput di trotoar", "Agar trotoar aman dari tanah, turun rumput", -6.9100, 107.6020, "tanah", "ringan", 0.45, "Tarik rumput dari trotoar", "selesai", 2, iso("2026-11-22T16:10:00"), iso("2026-11-25T08:00:00")],
    // 6. Sedang ditangani, baru
    [3, "Torak jalan retak", "Retak di laluan utama akibat beban kendaraan", -6.9180, 107.6180, "retak", "berat", 0.79, "Lapisi retak segera; beri information jalan", "sedang_ditangani", 2, iso("2026-11-24T13:00:00"), iso("2026-11-24T13:30:00")],
    // 7. Menunggu verifikasi, ringan
    [1, "Tebalan pavemen hancur", "Tebalan pavemen rusak dan membuat air menggenang", -6.9135, 107.6080, "pavemen", "ringan", 0.60, "Ganti pavemen yang retak", "menunggu_verifikasi", null, iso("2026-11-24T15:00:00"), iso("2026-11-24T15:00:00")],
  ];

  for (const r of seedReports) rStmt.run(...r);

  // Seed some history entries
  const hStmt = db.prepare(`
    INSERT INTO report_history (report_id, old_status, new_status, changed_by, note, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const nowIso = iso("2026-11-24T11:00:00");
  const history = [
    [2, "menunggu_verifikasi", "terverifikasi", 2, "Disetujui oleh relawan", nowIso],
    [2, "terverifikasi", "sedang_ditangani", 2, "Dialihkan ke Tim Pekerjaan Umum", nowIso],
    [6, "menunggu_verifikasi", "terverifikasi", 2, "Disetujui oleh relawan", nowIso],
    [6, "terverifikasi", "sedang_ditangani", 3, "Dialihkan ke Tim Jalan", nowIso],
  ];
  for (const h of history) hStmt.run(...h);
}

module.exports = { getDb, dbPath };
