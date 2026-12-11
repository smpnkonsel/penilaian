// Rumus remedial, dipakai siswa.js dan kerjakan.js
const BOBOT = [20, 30, 50]; // formatif, sumatif, ujian

// Tambahan nilai akhir: komponen di bawah nilai remedial diganti nilai itu
export function naik(rata, frac) {
  let total = 0, bobot = 0;
  BOBOT.forEach((b, i) => {
    const v = rata[i];
    if (v == null || v === "" || isNaN(v)) return;
    bobot += b;
    total += b * Math.max(0, frac * 100 - Number(v));
  });
  return bobot ? total / bobot : 0;
}

// Nilai remedial minimal agar nilai akhir mencapai KKTP
export function targetRemedial(rata, asli, k) {
  for (let x = 0; x <= 100; x++) {
    if (asli + naik(rata, x / 100) + 1e-9 >= k) return x;
  }
  return null;
}

// Satu-satunya rumus nilai akhir setelah remedial (maksimal KKTP)
export function akhirRemedial(asli, rata, doc, k) {
  if (asli == null || !doc || doc.nilai == null || asli >= k) return asli;
  const frac = doc.skor != null && doc.jumlahSoal
    ? doc.skor / doc.jumlahSoal
    : Number(doc.nilai) / 100;
  const r = rata.map(v => v == null ? v : Math.round(v * 100) / 100);
  return Math.min(k, Math.round((asli + naik(r, frac)) * 100) / 100);
}