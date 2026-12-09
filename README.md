# Penilaian Guru

Beranda, Data Siswa (impor Excel/CSV), dan Input Nilai. Data disimpan di Firestore.

## Menjalankan di VS Code
1. Buka folder `penilaian-guru` di VS Code (File > Open Folder).
2. Pasang ekstensi **Live Server** (Ritwick Dey).
3. Klik kanan `index.html` > **Open with Live Server**.
   (Jangan buka dengan klik dua kali: modul JavaScript butuh http://, bukan file://.)

## Menyiapkan Firestore (sekali saja)
1. Firebase Console > proyek `apk-penilaian-264fd` > **Build > Firestore Database > Create database**.
2. Tab **Rules**. Untuk uji coba sementara:

       rules_version = '2';
       service cloud.firestore {
         match /databases/{database}/documents {
           match /{document=**} { allow read, write: if true; }
         }
       }

   Aturan ini membuka data untuk siapa saja yang tahu alamat proyek. Pakai hanya untuk uji coba,
   lalu ganti dengan aturan berbasis login (Firebase Authentication) sebelum dipakai sungguhan.

## Struktur
- `index.html`  halaman utama
- `css/style.css`  tampilan
- `js/firebase.js`  konfigurasi dan koneksi Firestore
- `js/app.js`  logika aplikasi

## Koleksi Firestore
- `sagu_siswa`: `{ nis, nama, kelas, jk }` (ID dokumen = NIS)
- `nilai`: `{ kelas, mapel, jenis, tp, nis, nama, nilai }`
