'use strict';
const contexts = new Set(['unknown', 'active_lane', 'roadside']);
function assessPriority(report) {
  if (report.status && report.status !== 'menunggu_verifikasi') return null;
  let ai;
  try { ai = JSON.parse(report.ai_recommendation); } catch { /* legacy or absent */ }
  const context = report.road_context;
  const usable = ai?.method === 'yolov8_onnx' && ai.state === 'estimated' && Boolean(ai.damage_type);
  if (!usable || !contexts.has(context) || context === 'unknown') {
    return { key: 'manual', rank: 1, label: 'Perlu cek manual', reason: !usable ? 'AI belum memberikan deteksi yang dapat dipakai. Periksa foto dan konteks lokasi.' : 'Posisi kerusakan terhadap lajur belum jelas.' };
  }
  if (ai.damage_type === 'Lubang jalan' && context === 'active_lane') {
    return { key: 'priority', rank: 0, label: 'Tinjau lebih dulu', reason: 'AI mendeteksi lubang dan pelapor menandai lokasi di lajur aktif. Konfirmasi keduanya.' };
  }
  return { key: 'standard', rank: 2, label: 'Antrean reguler', reason: 'Tidak memenuhi kombinasi lubang terdeteksi dan lajur aktif. Tetap periksa; ini bukan penilaian risiko rendah.' };
}
module.exports = { contexts, assessPriority };
