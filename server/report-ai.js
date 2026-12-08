function simulateAI(imageHash, location) {
  // Deterministic pseudo-random seed from image hash + lat/lng
  let seed = 0;
  for (let i = 0; i < imageHash.length; i++) seed = (seed * 31 + imageHash.charCodeAt(i)) | 0;
  const lat = location?.lat || 0;
  seed = (seed * 31 + (lat * 10000) | 0) & 0x7fffffff;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return (seed >>> 16) / 65536;
  };

  const types = [
    { id: "lubang", label: "Lubang", color: "#e63946", desc: "Bentuk tekuk/daha di permukaan jalan" },
    { id: "retak", label: "Retak", color: "#f4a261", desc: "Pecahan aspal/keraksaan merenggang" },
    { id: "besitumpul", label: "Besi tumpul", color: "#e76f51", desc: "Besi/logam terkubur/terlekat jalan" },
    { id: "longsor", label: "Longsor", color: "#2a9d8f", desc: "Mendorong/mendorong permukaan jalan" },
    { id: "pavemen", label: "Pavemen retak", color: "#e9c46a", desc: "Kerusakan pavemen/aspal" },
    { id: "tanah", label: "Longgar/hilang aspal", color: "#8ab4f8", desc: "Aspal/aspal hilang, aspal longgar" },
    { id: "objek", label: "Objek tersangkut", color: "#e9c46a", desc: "Benda terhalang/tersangkut jalan" },
  ];

  const damageTypes = [
    "lubang", "retak", "besitumpul", "longsor", "pavemen", "tanah", "objek"
  ];

  const severity = ["ringan", "sedang", "berat"];

  const typeIdx = Math.abs(seed % damageTypes.length);
  const severityIdx = Math.min(2, Math.floor(rand() * 3));
  const confidence = 0.40 + rand() * 0.35; // 0.40 – 0.75

  const recommendations = {
    lubang: ["Segera tutup lubang atau utama pena đểan aman", "Golongir kendaraan melewati area rawan", "Lapisi lubang dengan material darurat"],
    retak: ["Lapisi retak agar permukaan halus", "Waspada ketika berkendara di area tersebut", "Lapisi saat jalan kosong"],
    besitumpul: ["Arahkan ke lokasi aman", "Lapisi bagian yang menonjol", "Laporkan ke kepolisian jika membahayakan"],
    longsor: ["Monitor area, hindari berkendara", "Lapisi bantalan", "Cari rute alternatif"],
    pavemen: ["Ganti pavemen yang rusak", "Buat jalur alternatif sementara", "Lapisi area yang mungil"],
    tanah: ["Perkuat aspal dengan material penahan", "Lapisi area longgar", "Beri informasi jalan"],
    objek: ["Hapus objek dari jalan", "Arahkan kendaraan", "Laporkan ke pejabat jika berat"],
  };

  const r = recommendations[damageTypes[typeIdx]] || recommendations.lubang;

  return {
    damage_type: damageTypes[typeIdx],
    damage_label: types.find(t => t.id === damageTypes[typeIdx])?.label || "Kerusakan lain",
    color: types.find(t => t.id === damageTypes[typeIdx])?.color || "#94a3b8",
    severity: severity[severityIdx],
    severity_label: severity[severityIdx].toUpperCase(),
    confidence: Math.round(confidence * 100),
    confidence_pct: Math.round(confidence * 100),
    recommendation: r,
    method: "SIMULASI_STATIS",
    disclaimer: "Hasil di atas adalah ESTIMATE AWAL dari SIMULASI. Bukan keputusan resmi dan HARUS diverifikasi oleh tenaga terlatih sebelum tindakan."
  };
}

module.exports = { simulateAI };
