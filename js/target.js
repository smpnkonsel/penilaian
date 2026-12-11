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
