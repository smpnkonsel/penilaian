# Sinkronisasi permanen berbasis `studentId`

## Perubahan pada versi ini

- Setiap siswa baru memperoleh `studentId` UUID saat dibuat.
- Saat siswa lama diedit atau diperbarui melalui impor, `studentId` lama dipertahankan; jika belum ada, ID dibuat satu kali.
- Dokumen nilai baru dari Input Nilai dan Koreksi LJK menyimpan `studentId`.
- Hasil rekap menyimpan `studentId` dan mempertahankan ID dokumen rekap lama yang sudah ditemukan agar tidak membuat duplikat hanya karena penambahan identitas.
- Hasil remedial yang dikirim dari halaman soal menyimpan `studentId` dari siswa yang membuka tautan.
- Kode tetap memiliki pencocokan cadangan berbasis NIS atau nama+kelas untuk dokumen lama yang belum dimigrasikan.
- `migrasi-id-siswa.html` menyediakan pratinjau lalu migrasi bertahap. Migrasi hanya menambahkan field `studentId`; tidak menghapus dokumen, tidak mengubah skor, dan tidak mengganti ID dokumen lama. Pencocokan nama+kelas hanya dilakukan bila hasilnya tepat satu siswa. Dokumen ambigu dilewati.

## Cara menjalankan migrasi data lama

1. Buat cadangan Firestore terlebih dahulu.
2. Amankan akses aplikasi dan halaman migrasi menggunakan Firebase Authentication serta aturan Firestore berbasis peran admin. Jangan mempublikasikan halaman migrasi selama aturan masih mengizinkan akses publik.
3. Unggah seluruh isi folder aplikasi, termasuk `migrasi-id-siswa.html`.
4. Buka halaman `migrasi-id-siswa.html` sebagai admin.
5. Tekan **Periksa & buat pratinjau**. Periksa jumlah siswa, dokumen tertaut, dan dokumen ambigu.
6. Jika hasilnya masuk akal dan cadangan tersedia, tekan **Terapkan migrasi aman**.
7. Setelah selesai, jalankan pratinjau lagi. Operasi aman yang tersisa seharusnya 0; dokumen ambigu perlu diperiksa manual.

## Batasan dan catatan penting

- Migrasi tidak pernah dijalankan otomatis oleh aplikasi saat halaman dibuka.
- Tidak ada akses ke Firestore aktif saat pembuatan ZIP ini. Karena itu belum ada klaim bahwa data produksi sudah dimigrasikan atau diverifikasi.
- Dokumen yang tidak memiliki NIS dan tidak memiliki pasangan nama+kelas yang unik akan dilewati, bukan ditebak.
- Migrasi memakai batch maksimum 450 operasi. Bila koneksi terputus setelah beberapa batch, jalankan pratinjau ulang; operasi hanya menambahkan field sehingga dapat dilanjutkan.
- `studentId` adalah identitas penghubung internal. NIS/NISN tetap disimpan sebagai identitas administrasi yang ditampilkan.
- Aturan Firestore yang ada di proyek harus ditinjau. Kode aplikasi ini tidak dapat mengamankan data dari akses publik tanpa Firebase Authentication dan rules yang sesuai.
- Adapter `onSnapshot` pada `js/firebase.js` adalah pembungkus berbasis cache/pembacaan ulang lokal, bukan listener native realtime lintas perangkat.

## Pemeriksaan teknis

Semua berkas JavaScript eksternal di `js/` diperiksa menggunakan `node --check`. Pemeriksaan sintaks tidak menggantikan uji integrasi di Firebase. Uji impor, edit siswa, input nilai, rekap, remedial, dan halaman ketuntasan tetap perlu dilakukan pada proyek uji/cadangan sebelum produksi.
