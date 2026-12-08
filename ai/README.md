# Model lokal tim TRAFIS: baseline dan pelabelan

## Hasil yang tersedia

Baseline HOG + regresi logistik dilatih dari nol untuk membedakan potongan foto lubang dari potongan tanpa anotasi. Ini bukan detektor foto penuh atau model tingkat kerusakan. Kode tidak mengganti YOLOv8s di aplikasi.

Dari direktori proyek, setelah `npm ci`:

    node ai/train-patches.js train data/ai-starter data/ai-starter/baseline
    node ai/prepare-review.js data/ai-starter
    node --test tests/trafis-training.test.js

`baseline/model.json` berisi bobot hasil latihan. `baseline/metrics.json` berisi matriks kebingungan uji lintas negara. Model akhir memakai semua foto; angka evaluasi berasal dari dua model lipatan yang masing-masing tidak melihat foto negara uji. Data: RDD2022, subset dari mirror YOLO `ilyes2027/RDD2022`; asal tiap gambar, anotasi dan informasi lisensi tercatat pada `data/ai-starter/manifest.csv`.

Inferensi pada satu potongan, bukan satu foto jalan penuh:

    node ai/train-patches.js predict data/ai-starter/baseline/model.json data/ai-starter/review/India_002004_box1.jpg

Pakai nama potongan yang benar dari `label-review.csv`. Skor model bukan ukuran kerusakan atau probabilitas yang telah dikalibrasi.

## Panduan label tingkat kerusakan

Unit label: satu lubang, bukan ukuran kotak atau foto utuh. Buka potongan dan foto sumber untuk melihat konteks. Dua penilai mengisi `label_a` dan `label_b` secara independen. Koordinator mengisi `label_final` setelah meninjau perbedaan dan menulis alasan. Isian: `ringan`, `sedang`, `berat`, atau `tidak_dapat_dinilai`.

Gunakan tingkat yang didukung catatan lapangan atau rubrik tim yang telah disetujui dosen. Foto tanpa skala atau tanpa konteks yang cukup tidak boleh dipakai untuk mengarang lebar, kedalaman, atau urgensi. Beri `tidak_dapat_dinilai` bila buktinya kurang, foto terlalu kabur, atau lubang tertutup. Rubrik visual, jika dipakai untuk demonstrasi, harus dinamai estimasi visual, bukan pengukuran kondisi jalan. Jangan mengumpulkan foto dari badan jalan aktif; gunakan posisi aman.

Sebelum melatih model tingkat kerusakan, kumpulkan contoh yang dapat dinilai untuk ketiga kelas. Simpan semua potongan dari foto atau segmen jalan yang sama dalam satu kelompok; jangan membaginya antara latihan dan uji. Evaluasi pada lokasi baru, laporkan jumlah contoh per kelas dan kesalahan Berat → Ringan, lalu bandingkan dengan penilaian relawan. Tidak ada hasil akurasi tingkat kerusakan sebelum langkah tersebut dilakukan.
