# Penilaian Guru

Beranda, Data Siswa (impor Excel/CSV), dan Input Nilai. Data disimpan di Firestore.

## Menjalankan di VS Code
1. Buka folder `penilaian-guru` di VS Code (File > Open Folder).
2. Pasang ekstensi **Live Server** (Ritwick Dey).
3. Klik kanan `index.html` > **Open with Live Server**.
   (Jangan buka dengan klik dua kali: modul JavaScript butuh http://, bukan file://.)

## Menyiapkan Firestore
1. Firebase Console > proyek `apk-penilaian-b61a6` > **Build > Firestore Database**.
2. Gunakan aturan keamanan yang sesuai dengan autentikasi aplikasi. Jangan memakai `allow read, write: if true` untuk penggunaan sekolah sebenarnya.
3. File `firestore (1).rules` saat ini masih mengizinkan baca dan create/update publik pada beberapa koleksi, serta menolak delete. Ini hanya konfigurasi sementara dan belum layak produksi. Sebelum dipakai dengan data siswa sungguhan, pasang Firebase Authentication dan Rules berbasis peran.

> Catatan: `js/firebase copy.js` adalah salinan lama dengan project ID berbeda (`apk-penilaian-264fd`). Aplikasi aktif memakai `js/firebase.js` dengan project ID `apk-penilaian-b61a6`. Jangan menukar keduanya tanpa memastikan proyek Firestore tujuan.

## Struktur
- `index.html`  halaman utama
- `css/style.css`  tampilan
- `js/firebase.js`  konfigurasi dan koneksi Firestore
- `js/app.js`  logika aplikasi

## Koleksi Firestore
- `sagu_siswa`: `{ nis, nama, kelas, jk }` (ID dokumen = NIS)
- `nilai`: `{ kelas, mapel, jenis, tp, nis, nama, nilai }`
