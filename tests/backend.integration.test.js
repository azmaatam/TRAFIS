const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const Database = require('better-sqlite3');

const root = path.resolve(__dirname, '..');
let sandbox, child, origin, dbPath;
let output = '';
before(async () => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'trafis-backend-'));
  for (const entry of ['server', 'routes', 'db.js', 'public']) {
    fs.cpSync(path.join(root, entry), path.join(sandbox, entry), {
      recursive: true, filter: source => source !== path.join(root, 'server', 'data'),
    });
  }
  fs.mkdirSync(path.join(sandbox, 'config'));
  fs.writeFileSync(path.join(sandbox, 'config', 'config.local.json'), JSON.stringify({ googleMapsApiKey: 'local-fixture', unpublished: 'private' }));
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(sandbox, 'node_modules'), 'dir');
  dbPath = path.join(sandbox, 'data', 'trafis.db');
  child = spawn(process.execPath, ['server/server.js'], {
    cwd: sandbox,
    env: { ...process.env, PORT: '0', HOST: '', TRAFIS_DB_PATH: dbPath, GOOGLE_MAPS_API_KEY: 'integration-maps-key' },
  });
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { output += chunk; });
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline && child.exitCode === null) {
    const address = output.match(/http:\/\/127\.0\.0\.1:([1-9]\d*)/);
    if (address) {
      origin = `http://127.0.0.1:${address[1]}`;
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error(`Backend did not start: ${output}`);
});
after(async () => {
  if (child?.exitCode === null && child.signalCode === null) {
    child.kill();
    await once(child, 'exit');
  }
  if (sandbox) fs.rmSync(sandbox, { recursive: true, force: true });
});

function request(url, { token, json, ...options } = {}) {
  const headers = { ...options.headers };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (json) headers['Content-Type'] = 'application/json';
  return fetch(origin + '/api' + url, {
    ...options, headers, body: json ? JSON.stringify(json) : options.body,
    signal: AbortSignal.timeout(3000),
  });
}
async function login(username = 'masyarakat', endpoint = '/auth/login') {
  const response = await request(endpoint, { method: 'POST', json: { username, password: 'demo123' } });
  assert.equal(response.status, 200);
  return response.json();
}

test('Bearer session is required, returns the flat profile, and is revoked on logout', async () => {
  assert.equal((await request('/auth/me')).status, 401);
  const user = await login('masyarakat@example.com');
  assert.equal(user.username, 'masyarakat');
  assert.equal(user.role, 'masyarakat');
  assert.equal(user.password_hash, undefined);
  assert.match(user.token, /^[\da-f]{64}$/);
  const me = await request('/auth/me', { token: user.token });
  assert.equal(me.status, 200);
  assert.equal((await me.json()).id, user.id);
  assert.equal((await login('08123456789')).id, user.id);
  assert.equal((await request('/auth/logout', { method: 'POST', token: user.token })).status, 200);
  assert.equal((await request('/auth/me', { token: user.token })).status, 401);
});

test('admin endpoints require admin privileges and update only the target account', async () => {
  assert.equal((await request('/users')).status, 401);
  const citizen = await login();
  assert.equal((await request('/users', { token: citizen.token })).status, 403);
  assert.equal((await request('/users/login', { method: 'POST', json: { username: 'masyarakat', password: 'demo123' } })).status, 401);
  const admin = await login('admin', '/users/login');
  const created = await request('/auth/register', { method: 'POST', json: { username: 'new-user', password: 'new-pass', role: 'admin' } });
  assert.equal(created.status, 201);
  const target = await created.json();
  assert.equal(target.role, 'masyarakat');
  const targetLogin = await request('/auth/login', { method: 'POST', json: { username: 'new-user', password: 'new-pass' } });
  assert.equal(targetLogin.status, 200);
  const targetToken = (await targetLogin.json()).token;
  const updated = await request(`/users/${target.id}`, { token: admin.token, method: 'PUT', json: { name: 'Updated', is_active: 0 } });
  assert.equal(updated.status, 200);
  assert.equal((await updated.json()).name, 'Updated');
  assert.equal((await request('/auth/me', { token: targetToken })).status, 401);
  assert.equal((await (await request('/auth/me', { token: admin.token })).json()).name, admin.name);
  assert.equal((await request(`/users/${target.id}`, { token: admin.token, method: 'DELETE' })).status, 200);
});

test('existing prototype passwords still log in and are upgraded in place', async () => {
  await login(); // Initialize the sandbox schema and seed before inserting a legacy fixture.
  const db = new Database(dbPath);
  try {
    let legacy = 0;
    for (const c of 'demo123') legacy = ((legacy << 5) - legacy + c.charCodeAt(0)) | 0;
    const id = db.prepare("INSERT INTO users (username, name, password_hash, role) VALUES ('legacy-user', 'Legacy Name', ?, 'masyarakat')")
      .run(`pbkdf2$${Math.abs(legacy).toString(36)}$demo`).lastInsertRowid;
    const account = await login('legacy-user');
    assert.equal(account.id, id);
    assert.equal(account.name, 'Legacy Name');
    assert.match(db.prepare('SELECT password_hash FROM users WHERE id = ?').get(id).password_hash, /^scrypt\$/);
  } finally { db.close(); }
});

test('map assets load locally and CSP allows OpenStreetMap tiles without Google keys', async () => {
  assert.equal((await request('/config')).status, 404);
  const response = await request('/health');
  const csp = response.headers.get('content-security-policy');
  assert.match(csp, /img-src[^;]*https:\/\/tile\.openstreetmap\.org/);
  assert.doesNotMatch(csp, /googleapis|unsafe-eval|upgrade-insecure-requests/);
  for (const asset of ['leaflet.js', 'leaflet.css']) {
    const result = await fetch(new URL('/vendor/leaflet/' + asset, origin));
    assert.equal(result.status, 200);
    assert.notEqual((await result.text()).length, 0);
  }
});

test('report creation commits the photo with the report, and rolls back on a failed image insert', async () => {
  const { token } = await login();
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRU0AAAAASUVORK5CYII=', 'base64');
  const form = (coords = { lat: '0', lng: '0' }, photo = png) => {
    const body = new FormData();
    for (const [key, value] of Object.entries({ title: 'Photo test', description: 'A test report', ...coords })) body.set(key, value);
    body.set('road_context', 'active_lane');
    if (photo) body.set('image', new Blob([photo], { type: 'image/png' }), 'photo.png');
    return body;
  };
  const create = body => request('/reports', { method: 'POST', token, body });
  const list = async () => (await request('/reports', { token })).json();
  const count = (await list()).length;
  for (const body of [form({lng:'0'}), form({lat:'0', lng:'181'}), form({lat:'1abc', lng:'2'}), form(undefined, null), form(undefined, Buffer.from('not a photo'))]) {
    assert.equal((await create(body)).status, 400);
  }
  assert.equal((await list()).length, count);
  const isolatedDb = new Database(dbPath);
  try {
    isolatedDb.exec("CREATE TRIGGER force_image_error BEFORE INSERT ON images BEGIN SELECT RAISE(ABORT,'test rollback'); END");
    assert.equal((await create(form())).status, 500);
    assert.equal((await list()).length, count);
    assert.equal(isolatedDb.prepare('SELECT COUNT(*) AS n FROM images').get().n, 0);
    assert.equal(isolatedDb.prepare('SELECT COUNT(*) AS n FROM image_contents').get().n, 0);
    isolatedDb.exec('DROP TRIGGER force_image_error');
  } finally {
    isolatedDb.close();
  }
  const response = await create(form());
  assert.equal(response.status, 201);
  const saved = await response.json();
  assert.equal(saved.ai.method, 'yolov8_onnx');
  assert.equal(saved.ai.state, 'unavailable');
  assert.equal(saved.severity, null);
  assert.equal(saved.road_context, 'active_lane');
  assert.equal(saved.lat, 0);
  assert.equal(saved.lng, 0);
  assert.equal(saved.status, 'menunggu_verifikasi');
  assert.equal(saved.image_path, `/api/reports/${saved.id}/image`);
  assert.equal((await request(`/reports/${saved.id}/image`)).status, 401);
  const photo = await request(`/reports/${saved.id}/image`, { token });
  assert.equal(photo.status, 200);
  assert.equal(photo.headers.get('Content-Type'), 'image/png');
  assert.deepEqual(Buffer.from(await photo.arrayBuffer()), png);
  const volunteer = await login('relawan');
  assert.equal((await request(`/reports/${saved.id}/image`, { token: volunteer.token })).status, 200);
  const detail = await (await request(`/reports/${saved.id}`, { token })).json();
  assert.equal(detail.history[0].changed_by, saved.user_id);
  assert.equal(detail.report.review_priority, undefined);
  const triage = await (await request(`/reports/${saved.id}`, { token: volunteer.token })).json();
  assert.equal(triage.report.road_context, 'active_lane');
  assert.equal(triage.report.review_priority.key, 'manual');
  const invalidContext = form();
  invalidContext.set('road_context', 'invalid');
  assert.equal((await create(invalidContext)).status, 400);
});

test('dashboard and map show only allowed reports and staff transitions are audited', async () => {
  const citizen = await login();
  const admin = await login('admin');
  const volunteer = await login('relawan');
  const db = new Database(dbPath);
  let privateId;
  try {
    privateId = db.prepare("INSERT INTO reports (user_id,title,lat,lng,status,severity) VALUES (?, 'Private report', 0, 0, 'menunggu_verifikasi', 'berat')").run(admin.id).lastInsertRowid;
  } finally { db.close(); }
  assert.equal((await request('/reports')).status, 401);
  const list = await (await request('/reports', { token: citizen.token })).json();
  assert(list.some(report => report.user_id === citizen.id && report.status === 'menunggu_verifikasi'));
  assert(!list.some(report => report.id === privateId));
  assert.equal((await request(`/reports/${privateId}`, { token: citizen.token })).status, 404);
  assert.equal((await request(`/reports/${privateId}/image`, { token: citizen.token })).status, 404);
  const publicList = await (await request('/reports/map/data?severity=berat')).json();
  assert(publicList.length > 0);
  assert(publicList.every(report => report.severity === 'berat' && ['terverifikasi', 'sedang_ditangani', 'selesai'].includes(report.status)));
  assert.deepEqual(await (await request('/reports/map/data?status=menunggu_verifikasi')).json(), []);
  const change = (id, token, status, extra = {}) => request(`/reports/${id}`, { method: 'PUT', token, json: { status, ...extra } });
  assert.equal((await change(1, citizen.token, 'terverifikasi')).status, 403);
  assert.equal((await change(1, admin.token, 'terverifikasi')).status, 403);
  assert.equal((await change(1, volunteer.token, 'ditolak')).status, 400);
  const rejected = await change(1, volunteer.token, 'ditolak', { reject_reason: 'Lokasi tidak tepat' });
  assert.equal(rejected.status, 200);
  assert.equal((await rejected.json()).reject_reason, 'Lokasi tidak tepat');
  const approved = await change(privateId, volunteer.token, 'terverifikasi', { severity: 'sedang' });
  assert.equal(approved.status, 200);
  assert.equal((await approved.json()).verified_by, volunteer.id);
  const verified = await (await request('/reports/map/data?status=terverifikasi&severity=sedang')).json();
  assert(verified.some(report => report.id === privateId));
  assert.equal((await change(privateId, volunteer.token, 'sedang_ditangani')).status, 403);
  assert.equal((await change(privateId, admin.token, 'selesai')).status, 403);
  assert.equal((await change(privateId, admin.token, 'sedang_ditangani')).status, 200);
  assert.equal((await change(privateId, admin.token, 'selesai')).status, 200);
  const detail = await (await request(`/reports/${privateId}`, { token: citizen.token })).json();
  assert.equal(detail.report.status, 'selesai');
  assert.deepEqual(detail.history.map(item => item.changed_by), [admin.id, admin.id, volunteer.id]);
});


test('only successful AI detections appear provisionally and rejection removes the pin', async () => {
  const citizen = await login(), volunteer = await login('relawan'), db = new Database(dbPath);
  let ids;
  try {
    const insert = db.prepare(`INSERT INTO reports (user_id,title,description,lat,lng,status,damage_type,severity,ai_recommendation)
      VALUES (?, 'Private title', 'Private notes', 0, 0, 'menunggu_verifikasi', 'Lubang jalan', 'berat', ?)`);
    ids = ['estimated','no_detection','unavailable','unassessable','legacy','invalid','estimated'].map(state => insert.run(volunteer.id,
      state === 'invalid' ? '{' : JSON.stringify({ method: state === 'legacy' ? 'SIMULASI_STATIS' : 'yolov8_onnx', state, damage_type: 'Lubang jalan' })).lastInsertRowid);
  } finally { db.close(); }
  const pending = async () => (await request('/reports/map/data?status=menunggu_verifikasi')).json();
  const rows = await pending();
  assert.deepEqual(rows.map(r => r.id).sort(), [ids[0],ids[6]].sort());
  const item = rows.find(r => r.id === ids[0]);
  assert.equal(item.status, 'menunggu_verifikasi'); assert.equal(item.severity_basis, 'ai');
  assert(!JSON.stringify(item).includes('Private')); assert.equal(item.user_name, undefined);
  assert.equal((await request(`/reports/${ids[0]}`, {token:citizen.token})).status, 404);
  assert.equal((await request(`/reports/${ids[0]}/image`, {token:citizen.token})).status, 404);
  const change = (id,json) => request(`/reports/${id}`, { method:'PUT',token:volunteer.token,json });
  assert.equal((await change(ids[0], {status:'terverifikasi',severity:'sedang'})).status,200);
  assert.equal((await change(ids[6], {status:'ditolak',reject_reason:'Foto tidak sesuai'})).status,200);
  assert.deepEqual(await pending(), []);
  const after = await (await request('/reports/map/data')).json();
  assert(after.some(r => r.id === ids[0] && r.status === 'terverifikasi' && r.severity === 'sedang'));
  assert(!after.some(r => r.id === ids[6]));
});
