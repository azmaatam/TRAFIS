# TRAFIS — Traffic Issue Information System

Demo perkuliahan berbahasa Indonesia. Jalankan dari direktori ini menggunakan Node.js dan npm. Pengujian pengembangan menggunakan Node.js 25.9.0.

```sh
ONNXRUNTIME_NODE_INSTALL=skip npm ci
npm start
```

Buka http://127.0.0.1:3000. Jangan membuka `index.html` langsung dari disk: aplikasi yang dipakai dilayani dari `public/` dan memerlukan API lokal. Jika port 3000 terpakai, jalankan `PORT=3001 npm start`.

## Pemeriksaan sebelum presentasi

- Jalankan server lokal dan cek `/api/health`. Untuk demo tanpa menyentuh database utama, gunakan file SQLite baru: `TRAFIS_DB_PATH=./data/demo-kelas.sqlite PORT=3460 npm start`, lalu buka http://127.0.0.1:3460/. Jalankan hanya satu proses pada port tersebut.
- Pasang bobot model sesuai panduan AI di bawah sebelum mencoba inferensi. Siapkan foto berizin secara terpisah; paket sumber tidak berisi foto, unggahan, kunci, atau database.
- Untuk menonjolkan antrean prioritas, pakai foto yang sebelumnya berhasil terdeteksi sebagai lubang. Jika foto contoh RDD2022 sudah ada di komputer ini, `data/ai-starter/India_002004.jpg` berhasil pada uji rilis. Tandai lajur aktif hanya sebagai skenario data demo. Pada laporan sungguhan, jangan masuk ke badan jalan untuk mengambil foto atau mengecek lokasi.
- Masuk bergantian sebagai masyarakat, relawan, dan admin. Gunakan satu laporan sepanjang demo agar foto, alasan prioritas, titik peta, dan riwayat mudah diikuti. Jika internet tidak tersedia, gunakan daftar titik dan koordinat manual.

## Akun dan demonstrasi

Pada database demo baru, akun `masyarakat`, `relawan`, dan `admin` memakai sandi demo `demo123`. Gunakan hanya pada server lokal. Jangan pakai sandi demo pada instalasi yang dapat diakses publik.

1. Masuk sebagai masyarakat, buka Beranda → Laporkan jalan rusak. Unggah JPEG, PNG, atau WebP (maks. 8 MiB). Masukkan judul dan deskripsi, lalu ambil GPS atau konfirmasi koordinat manual.
2. Kirim. Jika bobot model tersedia, AI lokal menganalisis foto dan memberi estimasi visual. Jika tidak bisa menilai, laporan tetap tersimpan untuk diperiksa relawan. Buka Riwayat untuk melihat hasil dan status.
3. Masuk sebagai relawan. Buka laporan, periksa, lalu verifikasi atau tolak dengan alasan.
4. Laporan dengan deteksi AI yang berhasil langsung muncul di peta publik dengan pin ungu dan status Menunggu verifikasi. Foto, judul asli, dan deskripsi belum ditampilkan pada peta publik. Jika AI tidak mendeteksi atau tidak tersedia, laporan baru tampil setelah disetujui relawan. Laporan ditolak tidak tampil. Sebagai admin, ubah status menjadi Sedang ditangani, lalu Selesai. Masuk kembali sebagai masyarakat dan buka linimasa laporan. Penanganan ini simulasi, bukan integrasi dengan pemerintah.

## AI lokal: deteksi kerusakan dan estimasi visual

TRAFIS menjalankan model YOLOv8s pihak ketiga melalui ONNX Runtime pada CPU. Foto tidak dikirim ke layanan AI eksternal. Bobot model tidak masuk repositori; pada instalasi baru, dari folder proyek jalankan:

```sh
mkdir -p data
curl -fL 'https://huggingface.co/vinothvikas1987/pothole-detection-yolov8/resolve/b001687443175e43442f63bef4691c3546629def/best.onnx' -o data/trafis-pothole.onnx
printf '%s\n' '590a20e8c4a7bcbdb32e8a3b7b3a3c1d57d1fa8a7dde5c83fcec8928a4aa753f  data/trafis-pothole.onnx' | sha256sum -c -
```

Restart server setelah memasang bobot. Bila perlu, atur `TRAFIS_MODEL_PATH` ke lokasi bobot yang sama. Skor minimal deteksi: 40%. Untuk deteksi dengan skor tertinggi, ukuran kotak relatif terhadap foto dibagi menjadi ringan (<4%), sedang (4% sampai <15%), dan berat (≥15%). Ambang ini heuristik demo, bukan standar penilaian jalan; jarak kamera dapat mengubah hasil. Skor deteksi bukan akurasi atau keyakinan tingkat kerusakan. Tingkat akhir dikonfirmasi relawan sebelum publikasi. Bila foto tidak dapat dinilai atau model tidak tersedia/sibuk, laporan tetap disimpan tanpa estimasi tingkat. Model belum divalidasi pada foto warga di Indonesia; contoh dari pembuat model hanya menguji jalur inferensi, bukan akurasi.

## Prioritas verifikasi

Warga boleh menandai posisi kerusakan di lajur aktif, bahu/tepi jalan, atau tidak tahu. Relawan melihat antrean **Tinjau lebih dulu** (AI mendeteksi lubang + pelapor menyebut lajur aktif), **Perlu cek manual** (deteksi atau konteks belum cukup), lalu **Antrean reguler**. Posisi dari pelapor belum terverifikasi; pilih “Waktu masuk” untuk membandingkan urutan. Hasil ini bukan skor risiko, PCI, atau instruksi berkendara. Relawan tetap meninjau foto dan menetapkan tingkat akhir sebelum menerbitkan laporan.

Untuk evaluasi kelas: siapkan paket laporan yang sama, minta relawan menandai laporan penting dengan urutan waktu dan dengan antrean prioritas, lalu catat waktu dan laporan penting yang terlewat. Belum ada klaim bahwa fitur menghemat waktu sebelum diuji dengan relawan.

## Peta Leaflet dan OpenStreetMap

Peta tidak membutuhkan API key. Leaflet dilayani oleh server TRAFIS; tile OpenStreetMap dimuat melalui internet, dengan atribusi langsung pada peta. Jika tile gagal dimuat, daftar dan detail titik publik tetap tersedia. Formulir masih menerima titik dari GPS atau koordinat manual. Saat peta tersedia, pilih lokasi dengan klik/ketuk atau geser pin. Posisi awal peta tidak pernah dianggap sebagai lokasi laporan.

Popup menampilkan jenis kerusakan, status, dan deskripsi. Foto hanya dimuat untuk pengguna yang masuk dan berhak membukanya; laporan lama tanpa foto menampilkan keterangan. Pencarian alamat otomatis dari Google tidak lagi digunakan. Jangan mengunggah konfigurasi Google lokal lama.

## Data dan pengujian

Skema SQLite ada di `db.js`; data aplikasi ada di `data/trafis.db` secara default. Pengguna, sesi, laporan, foto, dan riwayat status disimpan di sisi server. Perangkat yang mengakses server yang sama memakai database yang sama. Server demo hanya bind ke loopback secara default. Untuk pengujian terpisah, atur `TRAFIS_DB_PATH` ke file baru; jangan hapus database utama untuk reset demo.

```sh
npm test
```

Suite memakai database sementara dan mencakup sesi, hak akses admin, kompatibilitas akun prototipe, pemuatan Leaflet dan kebijakan akses tile, penyimpanan foto atomik, akses data publik, dan perubahan status yang tercatat. Pemeriksaan browser dilakukan terpisah dengan database uji. Pemilihan titik manual diuji di browser; pengguna juga mengonfirmasi satu percobaan GPS berhasil pada HP Android melalui USB. Hasil tersebut bukan jaminan akurasi di lokasi, browser, atau perangkat lain.
