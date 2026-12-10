# Audit dan perubahan sinkronisasi APK Penilaian

Versi ini menambahkan fondasi identitas siswa permanen berbasis `studentId`. Lihat `MIGRASI_ID_SISWA.md` untuk rincian perubahan, prosedur migrasi, batasan, dan keamanan.

Poin penting:
- `studentId` dipertahankan saat edit/impor; siswa baru mendapat ID permanen.
- Nilai, rekap, dan hasil remedial baru menyimpan `studentId`.
- Data lama tetap dapat dibaca melalui fallback NIS atau nama+kelas.
- Migrasi data lama bersifat manual, didahului pratinjau, hanya menambahkan field, dan melewati kecocokan ambigu.
- Tidak ada migrasi ke Firebase produksi yang dijalankan dari proses pembuatan ZIP ini.
- Aturan Firestore publik yang ada belum diperbaiki. Amankan dengan Firebase Authentication dan rules admin sebelum penggunaan produksi.
