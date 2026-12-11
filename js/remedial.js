// ================================================================
// MODUL REMEDIAL
// - Mendeteksi kotak LM/TG dan UH yang KOSONG.
// - Siswa punya maksimal 3 kesempatan remedial; yang dipakai hasil TERBAIK.
// - Nilai akhir baru = min(KKTP, nilai awal + kenaikan dari rumus di target.js).
// - Begitu target tuntas tercapai, kotak kosong diisi otomatis dengan
//   nilai yang dihitung mundur dari bobot Formatif/Sumatif/Ujian,
//   sehingga nilai akhir di Rekap tepat sama dengan KKTP.
// - Bila target belum tercapai, kotak TIDAK diisi (siswa tetap belum tuntas).
// - Kotak yang sudah terisi (termasuk yang di bawah KKTP) tidak diubah.
// - Tidak mengubah STS, SAS, dan Praktik.
// - Daftar siswa mencakup: yang punya kotak kosong, yang sudah punya
//   nilai remedial, dan yang nilai awalnya masih di bawah KKTP.
// - Nilai awal memakai rumus & bobot yang sama dengan Rekap Nilai.
// - Soal remedial diambil dari Bank Soal (koleksi "paketGuru").
// - Waktu mengerjakan diatur guru di sini dan disimpan bersama soal
//   di pengaturan/remedial → paketSoal["kelas|mapel"].menit
// ================================================================

import { db } from "./firebase.js";
import { lihatPaket } from "./pratinjau-paket.js";
import { naik, akhirRemedial } from "./target.js";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const keyS = s => String(s.nis || s.nama || "");
const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const bulat = v => v == null ? "–" : Math.round(v);
const idDoc = (kl, mp, s) => [kl, mp, keyS(s)].map(encodeURIComponent).join("|");
const lokal = (k, d) => {
  try { return JSON.parse(localStorage.getItem(k)) ?? d; }
  catch { return d; }
};

const angka = v => {
  if (v === "" || v == null) return null;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
};

// Waktu mengerjakan remedial
const MENIT_BAWAAN = 30;
const MENIT_MIN = 5;
const MENIT_MAKS = 240;

// Jumlah kesempatan remedial (harus sama dengan kerjakan.js dan siswa.js)
const MAKS_REMEDIAL = 3;
const percobaan = d => !d ? 0 : (Number(d.percobaan) || (d.nilai != null ? 1 : 0));

let siswa = [];
let nilai = [];
let remedial = {};
let atur = {};
let bobotDoc = {};   // isi dokumen pengaturan/bobot_nilai_akhir (dari snapshot yang sama)
let pilihanSoal = null;
let pilihanMenit = null;   // nilai yang sedang diketik guru (belum dibagikan)
let pilihanBatas = null;   // batas akhir yang sedang diketik guru (belum dibagikan)
let membagikan = false;

let paketBank = [];        // isi koleksi paketGuru (Bank Soal)
let paketDimuat = false;

// Penanda: data baru boleh diproses setelah semua koleksi
// selesai dimuat dari server (mencegah menimpa nilai yang belum terbaca).
const muat = { siswa: false, nilai: false, remedial: false, atur: false };
const sudahCoba = new Set();
let sedangTerapkan = false;

// ------------------------------------------------
// TAMPILAN
// ------------------------------------------------

const view = document.getElementById("view");
const title = document.getElementById("pageTitle");

const menu = document.createElement("button");
menu.className = "side-link";
menu.innerHTML = '<span class="side-icon">🔁</span><span>Remedial</span>';

document.querySelector('.side-link[data-p="nilai"]').after(menu);

const page = document.createElement("main");
page.id = "viewRemedial";
page.className = "content";
page.style.display = "none";

page.innerHTML = `
<style>
#viewRemedial .rf {
  display:flex;
  gap:12px;
  flex-wrap:wrap;
  align-items:end;
  margin-bottom:12px;
}
#viewRemedial label {
  display:grid;
  gap:4px;
}
#viewRemedial select,
#viewRemedial input,
#viewRemedial .rf button {
  font:inherit;
  color:inherit;
  background:transparent;
  border:1px solid #8886;
  border-radius:8px;
  padding:7px 10px;
}
#viewRemedial #rMenit {
  width:110px;
}
#viewRemedial #rBatas {
  width:210px;
}
#viewRemedial .rf button {
  cursor:pointer;
  min-height:36px;
}
#viewRemedial button:disabled {
  opacity:.45;
  cursor:not-allowed;
}
#viewRemedial .rf button.sudah,
#viewRemedial .rf button.sudah:disabled {
  opacity:1;
  color:#087f5b;
  border-color:#087f5b;
  background:#087f5b14;
  font-weight:600;
  cursor:default;
}
#viewRemedial .rbagi-info {
  margin:-4px 0 12px;
  font-size:13px;
  opacity:.85;
}
#viewRemedial table {
  width:100%;
  min-width:850px;
  border-collapse:collapse;
}
#viewRemedial th,
#viewRemedial td {
  text-align:left;
  padding:9px;
  border-bottom:1px solid #8884;
  vertical-align:top;
}
#viewRemedial .target {
  font-size:12px;
  line-height:1.8;
}
#viewRemedial .target span {
  display:inline-block;
  margin:2px;
  padding:2px 6px;
  border-radius:5px;
  background:#d9770620;
}
#viewRemedial .msg-success {
  color:#087f5b;
  font-weight:600;
}
#viewRemedial .msg-error {
  color:#dc2626;
}
[data-theme="dark"] #viewRemedial {
  color-scheme:dark;
}
</style>

<div class="rf">
  <label>
    Kelas
    <select id="rKl"></select>
  </label>

  <label>
    Mata pelajaran
    <select id="rMp"></select>
  </label>

  <label>
    Soal remedial (dari Bank Soal)
    <select id="rSoal"></select>
  </label>

  <label>
    Waktu (menit)
    <input type="number" id="rMenit" min="${MENIT_MIN}" max="${MENIT_MAKS}" step="5" inputmode="numeric">
  </label>

  <label>
    Batas akhir mengerjakan (kosong = tanpa batas)
    <input type="datetime-local" id="rBatas">
  </label>

  <button type="button" id="rBagi">
    Bagikan soal
  </button>

  <button type="button" id="rLihat">
    Pratinjau soal
  </button>
</div>

<p class="rbagi-info" id="rBagiInfo"></p>

<p id="rInfo" role="status"></p>

<div style="overflow-x:auto">
<table>
  <thead>
    <tr>
      <th>Nama siswa</th>
      <th>Nilai awal</th>
      <th>Nilai remedial (terbaik)</th>
      <th>Nilai akhir</th>
      <th>Kotak kosong yang akan diisi</th>
      <th>Status</th>
    </tr>
  </thead>
  <tbody id="rTb"></tbody>
</table>
</div>

<p id="rMsg" role="alert"></p>

<p class="msg">
  Setiap siswa punya maksimal ${MAKS_REMEDIAL} kesempatan remedial dan yang dipakai adalah hasil terbaik.
  Nilai akhir baru = nilai awal + kenaikan komponen yang di bawah nilai remedial (bobot 20/30/50), paling tinggi sebesar KKTP.
  Begitu target tuntas tercapai, kotak Formatif (LM/TG) dan Sumatif (UH) yang masih kosong
  terisi otomatis dengan nilai yang disesuaikan dengan bobot, sehingga nilai akhir sama dengan KKTP.
  Bila target belum tercapai, kotak tidak diisi. Kotak yang sudah terisi tidak diubah.
  STS, SAS, dan Praktik tidak diubah.
</p>
`;

view.after(page);

const $ = id => page.querySelector("#" + id);

let judulLama = "";
let menuLama = null;

menu.onclick = () => {
  if (page.style.display === "none") {
    judulLama = title.textContent;
    menuLama = document.querySelector(".side-link.on");
  }

  menuLama?.classList.remove("on");
  menu.classList.add("on");

  view.style.display = "none";
  page.style.display = "";

  title.textContent = "Remedial";

  document.getElementById("sidebar").classList.remove("open");
  document.getElementById("sidebarOverlay").classList.remove("show");

  render();
  muatPaket().then(render);   // Bank Soal dibaca saat halaman Remedial dibuka
};

document.addEventListener("click", e => {
  if (
    !e.target.closest(".side-link[data-p]") ||
    page.style.display === "none"
  ) return;

  page.style.display = "none";
  view.style.display = "";

  title.textContent = judulLama;

  menu.classList.remove("on");
  menuLama?.classList.add("on");
}, true);

// ------------------------------------------------
// PENGATURAN
// ------------------------------------------------

const slug = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 60);
const kktp = (kl = $("rKl")?.value, mp = $("rMp")?.value) => {
  // Samakan persis dengan Input Nilai dan Rekap: KKTP tersimpan per kelas + mapel.
  const cfg = lokal("kolom:" + slug(mp) + ":" + slug(kl), {});
  const k = Number(cfg.kktp ?? atur.kktp ?? lokal("hn-kktp", 75));
  return Number.isFinite(k) && k >= 0 && k <= 100 ? k : 75;
};

const normal = s => String(s ?? "")
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .toLowerCase()
  .replace(/[^a-z0-9]/g, "");

// Bobot nilai akhir per mapel, sama dengan yang dipakai Rekap Nilai.
// Urutan: dokumen pengaturan/bobot_nilai_akhir -> bobot lama di browser -> bawaan.
function bobotMapel(mp) {
  const kunci = Object.keys(bobotDoc).find(k => normal(k) === normal(mp));
  const own = (kunci && bobotDoc[kunci]) || {};
  const lama = lokal("bobot_nilai_akhir", {});

  const ambil = (id, bawaan, pakaiLama) => {
    const v = own[id] ?? (pakaiLama ? lama[id] : undefined);
    const n = Number(v);
    return v != null && Number.isFinite(n) ? n : bawaan;
  };

  return {
    Formatif: ambil("Formatif", 20, true),
    Sumatif: ambil("Sumatif", 30, true),
    Ujian: ambil("Ujian", 50, true),
    UjianTulis: ambil("UjianTulis", 70, false),
    UjianPraktik: ambil("UjianPraktik", 30, false)
  };
}

// Membaca konfigurasi kolom yang dipakai oleh nilai.js.
function bacaKonfigurasi(kl, mp) {
  const target = "kolom" + normal(mp) + normal(kl);

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (normal(key) !== target) continue;

      const raw = JSON.parse(localStorage.getItem(key) || "{}");

      if (Array.isArray(raw.lm)) {
        return {
          lm: raw.lm.map(n =>
            Math.max(1, Math.min(10, Number(n) || 1))
          ).slice(0, 20),
          sumatif: Math.max(1, Math.min(20, Number(raw.sumatif) || 3))
        };
      }
    }
  } catch (e) {
    console.warn("Konfigurasi kolom tidak dapat dibaca:", e);
  }

  // Jika konfigurasi belum ditemukan, gunakan default nilai.js.
  const recs = nilai.filter(n => n.kelas === kl && n.mapel === mp);

  const lm = [2, 2, 2];
  let sumatif = 3;

  recs.forEach(n => {
    let m;

    if (n.jenis === "Formatif" &&
        (m = String(n.tp || "").match(/^LM (\d+) - TG (\d+)$/))) {
      const l = Number(m[1]);
      const t = Number(m[2]);

      if (l >= 1 && l <= 20 && t >= 1 && t <= 10) {
        while (lm.length < l) lm.push(1);
        lm[l - 1] = Math.max(lm[l - 1], t);
      }
    }

    if (n.jenis === "Sumatif" &&
        (m = String(n.tp || "").match(/^UH (\d+)$/))) {
      sumatif = Math.max(sumatif, Math.min(20, Number(m[1])));
    }
  });

  return { lm, sumatif };
}

// ------------------------------------------------
// WAKTU MENGERJAKAN
// ------------------------------------------------

// Waktu yang sudah tersimpan untuk kelas|mapel (yang dibaca halaman siswa).
// Data lama tanpa "menit" dianggap 30 menit, sama seperti di halaman siswa.
function menitTersimpan(kunci) {
  if (!atur.paketSoal?.[kunci]) return null;
  const n = Math.round(Number(atur.paketSoal[kunci].menit));
  return n >= MENIT_MIN && n <= MENIT_MAKS ? n : MENIT_BAWAAN;
}

// Waktu awal untuk paket baru: dari Bank Soal bila ada, selain itu 30 menit.
function menitPaket(p) {
  const n = Math.round(Number(p?.menit ?? p?.durasi ?? p?.waktu));
  return n >= MENIT_MIN && n <= MENIT_MAKS ? n : MENIT_BAWAAN;
}

// Nilai di kotak input (null bila tidak valid).
function nilaiMenit() {
  const v = $("rMenit").value;
  if (v === "") return null;
  const n = Math.round(Number(v));
  return n >= MENIT_MIN && n <= MENIT_MAKS ? n : null;
}

// ------------------------------------------------
// BATAS AKHIR MENGERJAKAN
// ------------------------------------------------
// Disimpan dalam milidetik di paketSoal["kelas|mapel"].batas (0 = tanpa batas).
// Setelah lewat, tombol remedial hilang di halaman siswa dan soal tidak bisa dibuka.

const dua = n => String(n).padStart(2, "0");

const keInput = ms => {
  if (!ms) return "";
  const d = new Date(ms);
  return d.getFullYear() + "-" + dua(d.getMonth() + 1) + "-" + dua(d.getDate()) +
    "T" + dua(d.getHours()) + ":" + dua(d.getMinutes());
};

const teksTanggal = ms => new Date(ms).toLocaleString("id-ID", {
  day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit"
});

const batasTersimpan = kunci => Number(atur.paketSoal?.[kunci]?.batas) || 0;

// 0 = kosong (tanpa batas), null = tidak valid
function nilaiBatas() {
  const v = $("rBatas").value;
  if (!v) return 0;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : null;
}

// Tombol Bagikan: "Bagikan soal" / "Bagikan ulang" / "✓ Sudah dibagikan"
function aturTombol() {
  const kl = $("rKl").value;
  const mp = $("rMp").value;
  const id = $("rSoal").value;
  const kunci = kl + "|" + mp;
  const menit = nilaiMenit();
  const soalLama = atur.soal?.[kunci] || "";
  const batas = nilaiBatas();
  const sudah = !!id && soalLama === id && menitTersimpan(kunci) === menit &&
    batasTersimpan(kunci) === batas;

  const b = $("rBagi");
  b.disabled = membagikan || sudah || !kl || !mp || !id || menit === null || batas === null;
  b.classList.toggle("sudah", sudah && !membagikan);
  b.textContent = membagikan ? "Membagikan…"
    : sudah ? "✓ Sudah dibagikan"
    : soalLama ? "Bagikan ulang"
    : "Bagikan soal";
  b.title = menit === null && id
    ? `Isi waktu ${MENIT_MIN}–${MENIT_MAKS} menit`
    : batas === null && id ? "Tanggal batas tidak valid" : "";

  // Keterangan soal yang sedang aktif untuk siswa
  const p = atur.paketSoal?.[kunci];
  $("rBagiInfo").textContent = kl && mp && soalLama
    ? "Sedang dibagikan ke siswa: " +
      ([p?.jenis, p?.nama].filter(Boolean).join(" ") || "soal remedial") +
      " · " + menitTersimpan(kunci) + " menit" +
      (batasTersimpan(kunci)
        ? " · batas " + teksTanggal(batasTersimpan(kunci)) +
          (Date.now() > batasTersimpan(kunci) ? " (sudah lewat, siswa tidak bisa mengerjakan)" : "")
        : " · tanpa batas tanggal") +
      (!sudah && id ? " (ada perubahan yang belum dibagikan)" : "")
    : "";
}

// ------------------------------------------------
// BANK SOAL (koleksi paketGuru)
// ------------------------------------------------

const msWaktu = v => (v && typeof v.toMillis === "function" ? v.toMillis()
  : v && v.seconds ? v.seconds * 1000 : Number(v) || 0);

async function muatPaket() {
  try {
    const snap = await db.collection("paketGuru").get();
    paketBank = snap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => msWaktu(b.dibuat) - msWaktu(a.dibuat));
    paketDimuat = true;
  } catch (e) {
    console.error(e);
    $("rMsg").textContent = "Gagal memuat Bank Soal: " + (e.message || e);
    $("rMsg").className = "msg-error";
  }
}

// "7A", "VIII B", "Kelas 9" -> 7, 8, 9
function tingkatKelas(k) {
  const m = String(k || "").trim().match(/^(?:kelas\s*)?(\d+|VIII|VII|IX)/i);
  if (!m) return null;
  const v = m[1].toUpperCase();
  return Number(v) || { VII: 7, VIII: 8, IX: 9 }[v] || null;
}

// Paket yang cocok dengan kelas dan mapel; bila tidak ada yang cocok, tampilkan semua.
function paketUntuk(kl, mp) {
  if (!kl || !mp) return [];

  const t = tingkatKelas(kl);
  const mpN = normal(mp);

  const cocok = paketBank.filter(p => {
    const pm = normal(p.mapel || p.nama);
    const mapelOk = pm && (pm === mpN || pm.includes(mpN) || mpN.includes(pm));
    const tp = tingkatKelas(p.kelas);
    return mapelOk && (!t || !tp || tp === t);
  });

  const hasil = (cocok.length ? cocok : paketBank).slice();

  // Paket berjenis REM (remedial) diurutkan paling atas
  return hasil.sort((a, b) => (b.jenis === "REM") - (a.jenis === "REM"));
}

const labelPaket = p =>
  [p.jenis, p.nama].filter(Boolean).join(" ") +
  (p.kelas ? " · Kelas " + p.kelas : "") +
  (p.guruNama ? " · " + p.guruNama : "");

// ------------------------------------------------
// PERHITUNGAN NILAI
// ------------------------------------------------

// Rumus sama dengan Rekap Nilai (nilai akhir sebelum remedial):
//   Ujian = (rata STS&SAS x bobot UjianTulis + Praktik x bobot UjianPraktik) / bobot yang ada nilainya
//   Nilai = (Formatif x bF + Sumatif x bS + Ujian x bU) / bobot yang ada nilainya
function nilaiAwal(s, kl, mp, rinci = false) {
  const w = bobotMapel(mp);

  const cocokSiswa = n =>
    (s.studentId && n.studentId === s.studentId) ||
    (s.nis ? (n.nis ? n.nis === s.nis : n.nama === s.nama) : (!n.nis && n.nama === s.nama));

  const semua = nilai.filter(n => n.kelas === kl && n.mapel === mp && angka(n.nilai) !== null);
  const milik = semua.filter(cocokSiswa);

  // Kolom dianggap ada bila minimal satu siswa di kelas ini punya nilainya
  // (sama dengan Rekap Nilai). Kotak kosong siswa ini dihitung 0.
  const kolom = new Map();
  semua.forEach(n => kolom.set(n.jenis + "|" + (n.tp || ""), { jenis: n.jenis, tp: n.tp || "" }));

  const rataJenis = (...jenis) => {
    const daftar = [...kolom.values()].filter(c => jenis.includes(c.jenis));
    if (!daftar.length) return null;
    return avg(daftar.map(c => {
      const ada = milik.filter(n => n.jenis === c.jenis && (n.tp || "") === c.tp);
      return ada.length ? angka(ada[ada.length - 1].nilai) : 0;
    }));
  };

  const gabung = pasangan => {
    let jumlah = 0, total = 0;
    pasangan.forEach(([v, b]) => {
      if (v == null || !b) return;
      jumlah += v * b;
      total += b;
    });
    return total ? jumlah / total : null;
  };

  // rinci = true: kembalikan rata Formatif, Sumatif, Ujian (untuk rumus remedial)
  const ujian = gabung([
    [rataJenis("STS", "SAS"), w.UjianTulis],
    [rataJenis("Praktik"), w.UjianPraktik]
  ]);

  // rinci = true: rata Formatif, Sumatif, Ujian (sama dengan Rekap)
  if (rinci) return [rataJenis("Formatif"), rataJenis("Sumatif"), ujian]
    .map(v => v == null ? null : Math.round(v * 100) / 100);

  const akhir = gabung([
    [rataJenis("Formatif"), w.Formatif],
    [rataJenis("Sumatif"), w.Sumatif],
    [ujian, w.Ujian]
  ]);

  return akhir == null ? null : Math.round(akhir);
}

// Rincian nilai akhir mapel, dengan kotak target dianggap ikut menjadi kolom.
// akhirDengan(v) = nilai akhir mentah (belum dibulatkan) bila semua kotak target diisi v.
function rincianAwal(s, kl, mp, target = []) {
  const w = bobotMapel(mp);

  const cocokSiswa = n =>
    (s.studentId && n.studentId === s.studentId) ||
    (s.nis ? (n.nis ? n.nis === s.nis : n.nama === s.nama) : (!n.nis && n.nama === s.nama));

  const semua = nilai.filter(n => n.kelas === kl && n.mapel === mp && angka(n.nilai) !== null);
  const milik = semua.filter(cocokSiswa);

  const kolom = new Map();
  semua.forEach(n => kolom.set(n.jenis + "|" + (n.tp || ""), { jenis: n.jenis, tp: n.tp || "" }));
  target.forEach(c => kolom.set(c.jenis + "|" + c.tp, { jenis: c.jenis, tp: c.tp }));
  const adaTarget = new Set(target.map(c => c.jenis + "|" + c.tp));

  // sum = jumlah nilai kotak yang sudah ada, n = jumlah kotak target, N = jumlah kolom
  const bagian = (...jenis) => {
    const daftar = [...kolom.entries()].filter(([, c]) => jenis.includes(c.jenis));
    let sum = 0, n = 0;

    daftar.forEach(([k, c]) => {
      if (adaTarget.has(k)) { n++; return; }
      const ada = milik.filter(x => x.jenis === c.jenis && (x.tp || "") === c.tp);
      sum += ada.length ? angka(ada[ada.length - 1].nilai) : 0;
    });

    return { sum, n, N: daftar.length };
  };

  const rata = (b, v) => b.N ? (b.sum + b.n * v) / b.N : null;

  const gabung = pasangan => {
    let j = 0, t = 0;
    pasangan.forEach(([v, b]) => {
      if (v == null || !b) return;
      j += v * b;
      t += b;
    });
    return t ? j / t : null;
  };

  const tulis = bagian("STS", "SAS");
  const praktik = bagian("Praktik");
  const U = gabung([
    [rata(tulis, 0), w.UjianTulis],
    [rata(praktik, 0), w.UjianPraktik]
  ]);

  const F = bagian("Formatif");
  const Sm = bagian("Sumatif");

  const akhirDengan = v => gabung([
    [rata(F, v), w.Formatif],
    [rata(Sm, v), w.Sumatif],
    [U, w.Ujian]
  ]);

  return { w, akhirDengan };
}

// Mencari nilai isian v untuk semua kotak kosong agar nilai akhir = targetAkhir.
// v dibulatkan ke atas 2 desimal supaya setelah pembulatan di Rekap hasilnya tepat.
function nilaiIsian(s, kl, mp, target, targetAkhir) {
  const d = rincianAwal(s, kl, mp, target);
  const a0 = d.akhirDengan(0);
  const a1 = d.akhirDengan(100);

  if (a0 == null || a1 == null || a1 <= a0) return null;
  if (a0 >= targetAkhir) return { a0, v: 0 };

  const v = (targetAkhir - a0) / ((a1 - a0) / 100);
  return { a0, v: Math.min(100, Math.ceil(v * 100) / 100) };
}

// Daftar seluruh kotak LM/TG dan UH.
function daftarKomponen(kl, mp) {
  const konfig = bacaKonfigurasi(kl, mp);
  const hasil = [];

  konfig.lm.forEach((jumlah, i) => {
    for (let t = 1; t <= jumlah; t++) {
      hasil.push({ jenis: "Formatif", tp: `LM ${i + 1} - TG ${t}` });
    }
  });

  for (let i = 1; i <= konfig.sumatif; i++) {
    hasil.push({ jenis: "Sumatif", tp: `UH ${i}` });
  }

  return hasil;
}

// Mencari kotak LM/TG dan UH yang masih KOSONG.
function komponenPerluRemedial(s, kl, mp) {
  const komponen = daftarKomponen(kl, mp);

  const punya = nilai.filter(n =>
    n.kelas === kl && n.mapel === mp &&
    ((s.studentId && n.studentId === s.studentId) || (s.nis ? (n.nis ? n.nis === s.nis : n.nama === s.nama) : (!n.nis && n.nama === s.nama)))
  );

  return komponen.filter(c => {
    const cocok = punya.filter(n => n.jenis === c.jenis && n.tp === c.tp);
    const n = cocok.length ? cocok[cocok.length - 1] : null;

    // Perlu remedial hanya jika kotak belum terisi.
    return !n || n.nilai == null || String(n.nilai).trim() === "";
  });
}

// Nilai akhir yang ditampilkan: nilai awal + tambahan dari remedial terbaik, maksimal KKTP.
function hitungAkhir(awal, doc, k, rata) {
  return akhirRemedial(awal, rata, doc, k);
}

// ------------------------------------------------
// DAFTAR SISWA
// ------------------------------------------------

function isi(el, daftar, label) {
  const lama = el.value;

  el.innerHTML =
    `<option value="">${label}</option>` +
    daftar.map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join("");

  el.value = daftar.includes(lama) ? lama : "";
}

const URUT_STATUS = { belum: 0, menunggu: 1, tuntas: 2 };

function pesertaSekarang(kl, mp) {
  if (!kl || !mp) return [];

  const k = kktp();

  return siswa
    .filter(s => s.kelas === kl)
    .map(s => {
      const id = idDoc(kl, mp, s);
      const awal = nilaiAwal(s, kl, mp);
      const target = komponenPerluRemedial(s, kl, mp);
      const r = remedial[id]?.nilai ?? null;
      const akhir = hitungAkhir(awal, remedial[id], k, nilaiAwal(s, kl, mp, true));
      const p = percobaan(remedial[id]);

      // belum    = nilai akhir sudah ada dan masih di bawah KKTP
      // menunggu = masih ada kotak kosong dan nilai remedial belum masuk
      // tuntas   = nilai akhir memenuhi KKTP
      let status;
      if (akhir != null && akhir < k) status = "belum";
      else if (target.length > 0 && angka(r) === null) status = "menunggu";
      else status = "tuntas";

      return { s, id, awal, target, r, akhir, p, status };
    })
    .filter(d => d.target.length > 0 || d.r != null || d.status === "belum")
    .sort((a, b) =>
      URUT_STATUS[a.status] - URUT_STATUS[b.status] ||
      String(a.s.nama).localeCompare(String(b.s.nama), "id")
    );
}

// ------------------------------------------------
// RENDER
// ------------------------------------------------

const LABEL_STATUS = {
  belum: "❌ Belum tuntas (di bawah KKTP)",
  menunggu: "⏳ Menunggu nilai remedial",
  tuntas: "✅ Nilai akhir memenuhi KKTP"
};

function render() {
  const unik = a => [...new Set(a.filter(Boolean))]
    .sort((x, y) =>
      String(x).localeCompare(String(y), "id", { numeric: true })
    );

  isi($("rKl"), unik(siswa.map(s => s.kelas)), "Pilih kelas");

  const kl = $("rKl").value;

  isi(
    $("rMp"),
    unik(nilai.filter(n => n.kelas === kl).map(n => n.mapel)),
    "Pilih mapel"
  );

  const mp = $("rMp").value;
  const k = kktp();
  const kunci = kl + "|" + mp;

  // Soal remedial dari Bank Soal
  const kandidat = paketUntuk(kl, mp);
  const soal = atur.soal?.[kunci] || "";

  // Paket yang sudah dibagikan tetap muncul walau tidak lolos penyaringan
  const tersimpan = paketBank.find(p => p.id === soal);
  if (tersimpan && !kandidat.includes(tersimpan)) kandidat.unshift(tersimpan);

  $("rSoal").innerHTML =
    '<option value="">' +
    (!kl || !mp ? "Pilih soal"
      : !paketDimuat ? "Memuat Bank Soal…"
      : kandidat.length ? "Pilih soal" : "Bank Soal masih kosong") +
    "</option>" +
    kandidat.map(p =>
      `<option value="${esc(p.id)}">${esc(labelPaket(p))}</option>`
    ).join("");

  $("rSoal").value = pilihanSoal ?? soal;
  $("rSoal").disabled = !kl || !mp;

  // Waktu mengerjakan: ketikan guru > waktu tersimpan > waktu dari Bank Soal > 30
  const idSoal = $("rSoal").value;
  $("rMenit").disabled = !kl || !mp;

  if (pilihanMenit !== null) {
    $("rMenit").value = pilihanMenit;
  } else if (!kl || !mp || !idSoal) {
    $("rMenit").value = "";
  } else if (idSoal === soal) {
    $("rMenit").value = menitTersimpan(kunci);
  } else {
    $("rMenit").value = menitPaket(paketBank.find(p => p.id === idSoal));
  }

  // Batas akhir: ketikan guru > batas tersimpan > kosong
  $("rBatas").disabled = !kl || !mp;

  if (pilihanBatas !== null) {
    $("rBatas").value = pilihanBatas;
  } else if (!kl || !mp || !idSoal || idSoal !== soal) {
    $("rBatas").value = "";
  } else {
    $("rBatas").value = keInput(batasTersimpan(kunci));
  }

  $("rLihat").hidden = !idSoal;
  aturTombol();

  const peserta = pesertaSekarang(kl, mp);

  let jumlahKotak = 0;

  $("rTb").innerHTML = peserta.map(d => {
    jumlahKotak += d.target.length;

    const target = d.target.length
      ? d.target.map(c => `<span>${esc(c.tp)}</span>`).join("")
      : "–";

    const kesempatan = d.p
      ? ` · remedial ${d.p}/${MAKS_REMEDIAL}${d.status === "belum" && d.p >= MAKS_REMEDIAL ? " (habis)" : ""}`
      : "";

    return `
      <tr>
        <td>${esc(d.s.nama)}</td>
        <td>${bulat(d.awal)}</td>
        <td>${d.r == null ? "–" : esc(d.r)}</td>
        <td><b>${bulat(d.akhir)}</b></td>
        <td class="target">${target}</td>
        <td>${LABEL_STATUS[d.status]}${kesempatan}</td>
      </tr>
    `;
  }).join("");

  const belum = peserta.filter(d => d.status === "belum").length;
  const menunggu = peserta.filter(d => d.status === "menunggu").length;
  const siap = peserta.filter(d => angka(d.r) !== null).length;

  $("rInfo").textContent = !kl || !mp
    ? "Pilih kelas dan mata pelajaran."
    : peserta.length
      ? `KKTP ${k} | ${peserta.length} siswa ditampilkan | ${belum} belum tuntas | ${menunggu} menunggu remedial | ${jumlahKotak} kotak kosong | ${siap} siswa sudah memiliki nilai remedial.`
      : "Semua siswa sudah tuntas dan tidak ada kotak LM/TG atau UH yang kosong.";

  // Isi otomatis kotak kosong bila target tuntas sudah tercapai.
  terapkanOtomatis();
}

// ------------------------------------------------
// EVENT PILIHAN
// ------------------------------------------------

$("rKl").onchange = $("rMp").onchange = () => {
  pilihanSoal = null;
  pilihanMenit = null;
  pilihanBatas = null;
  $("rMsg").textContent = "";
  render();
};

$("rSoal").onchange = () => {
  pilihanSoal = $("rSoal").value;
  pilihanMenit = null;
  pilihanBatas = null;
  $("rMsg").textContent = "";
  render();
};

// Mengetik waktu hanya memperbarui tombol (tidak menggambar ulang tabel)
$("rMenit").oninput = () => {
  pilihanMenit = $("rMenit").value;
  $("rMsg").textContent = "";
  aturTombol();
};

$("rBatas").oninput = () => {
  pilihanBatas = $("rBatas").value;
  $("rMsg").textContent = "";
  aturTombol();
};

// ------------------------------------------------
// BAGIKAN SOAL
// ------------------------------------------------

$("rBagi").onclick = async () => {
  const kl = $("rKl").value;
  const mp = $("rMp").value;
  const p = paketBank.find(x => x.id === $("rSoal").value);
  const menit = nilaiMenit();

  if (!p || !kl || !mp || membagikan) return;

  if (menit === null) {
    $("rMsg").textContent = `Waktu mengerjakan harus ${MENIT_MIN}–${MENIT_MAKS} menit.`;
    $("rMsg").className = "msg-error";
    $("rMenit").focus();
    return;
  }

  const batas = nilaiBatas();

  if (batas === null) {
    $("rMsg").textContent = "Tanggal batas akhir tidak valid.";
    $("rMsg").className = "msg-error";
    $("rBatas").focus();
    return;
  }

  if (batas && batas <= Date.now()) {
    $("rMsg").textContent = "Batas akhir harus berupa waktu yang akan datang.";
    $("rMsg").className = "msg-error";
    $("rBatas").focus();
    return;
  }

  const kunci = kl + "|" + mp;
  const salinan = {
    id: p.id,
    file: p.file,
    sumber: p.sumber || "drive",
    nama: p.nama || "",
    jenis: p.jenis || "",
    mapel: p.mapel || "",
    menit,                    // waktu mengerjakan, dibaca halaman siswa
    batas,                    // batas akhir (ms); 0 = tanpa batas
    dibagikan: Date.now()
  };

  membagikan = true;
  aturTombol();

  try {
    await db.doc("pengaturan/remedial").set({
      soal: { [kunci]: p.id },
      // Salinan data yang dibutuhkan halaman siswa untuk memuat soal dari Drive
      paketSoal: { [kunci]: salinan }
    }, { merge: true });

    // Perbarui tampilan langsung tanpa menunggu snapshot
    atur = {
      ...atur,
      soal: { ...(atur.soal || {}), [kunci]: p.id },
      paketSoal: { ...(atur.paketSoal || {}), [kunci]: salinan }
    };

    pilihanSoal = null;
    pilihanMenit = null;
    pilihanBatas = null;
    $("rMsg").textContent = `Soal remedial sudah dibagikan (${menit} menit` +
      (batas ? `, batas ${teksTanggal(batas)}` : ", tanpa batas tanggal") + ").";
    $("rMsg").className = "msg-success";
  } catch (err) {
    $("rMsg").textContent = "Gagal membagikan: " + err.message;
    $("rMsg").className = "msg-error";
  } finally {
    membagikan = false;
  }

  render();
};

$("rLihat").onclick = () =>
  lihatPaket(paketBank.find(x => x.id === $("rSoal").value));

// ------------------------------------------------
// PENERAPAN OTOMATIS NILAI REMEDIAL
// ------------------------------------------------

function idNilaiBaru(kl, mp, s, c) {
  return ["remedial", kl, mp, c.jenis, c.tp, keyS(s)]
    .map(encodeURIComponent).join("|");
}

async function terapkanOtomatis() {
  if (sedangTerapkan ||
      !muat.siswa || !muat.nilai || !muat.remedial || !muat.atur) return;

  const perubahan = [];   // kotak kosong yang akan diisi
  const tandai = [];      // dokumen remedial yang sudah diterapkan
  let jumlahSiswa = 0;

  for (const [rid, r] of Object.entries(remedial)) {
    if (r.diterapkan || sudahCoba.has(rid)) continue;

    const kl = r.kelas;
    const mp = r.mapel;
    if (!kl || !mp || angka(r.nilai) === null) continue;

    const s = siswa.find(x => x.kelas === kl && idDoc(kl, mp, x) === rid);
    if (!s) continue;

    // Hanya isi kolom yang sudah dipakai di kelas ini, agar nilai siswa lain tidak turun
    const target = komponenPerluRemedial(s, kl, mp).filter(c => nilai.some(n =>
      n.kelas === kl && n.mapel === mp && n.jenis === c.jenis && n.tp === c.tp &&
      angka(n.nilai) !== null));
    if (!target.length) continue;

    // KKTP dan bobot mengikuti kelas + mapel masing-masing, bukan pilihan dropdown saat ini.
    const k = kktp(kl, mp);

    // Tambahan poin dari hasil remedial TERBAIK
    const frac = r.skor != null && r.jumlahSoal
      ? r.skor / r.jumlahSoal
      : angka(r.nilai) / 100;
    const tambah = naik(nilaiAwal(s, kl, mp, true), frac);

    // Nilai awal sama dengan yang tampil di Rekap (dibulatkan)
    const awalTampil = nilaiAwal(s, kl, mp);
    if (awalTampil == null) continue;
    if (awalTampil >= k) { sudahCoba.add(rid); continue; }

    // Target belum tercapai: kotak TIDAK diisi, tunggu percobaan berikutnya.
    // (Sengaja tidak masuk sudahCoba agar diperiksa lagi saat data baru masuk.)
    if (awalTampil + tambah + 1e-9 < k) continue;

    // Target tercapai: hitung isian agar nilai akhir tepat KKTP.
    const isian = nilaiIsian(s, kl, mp, target, k);
    if (!isian) { sudahCoba.add(rid); continue; }
    const hasil = isian.v;

    target.forEach(c => {
      // Pakai dokumen lama jika kotak sudah ada tetapi kosong,
      // supaya tidak muncul dokumen ganda.
      const ada = nilai.filter(n =>
        n.kelas === kl && n.mapel === mp &&
        n.jenis === c.jenis && n.tp === c.tp &&
        ((s.studentId && n.studentId === s.studentId) || (s.nis ? (n.nis ? n.nis === s.nis : n.nama === s.nama) : (!n.nis && n.nama === s.nama)))
      );
      const docId = ada.length
        ? ada[ada.length - 1].id
        : idNilaiBaru(kl, mp, s, c);

      perubahan.push({
        id: docId,
        data: {
          studentId: s.studentId || "",
          kelas: kl,
          mapel: mp,
          jenis: c.jenis,
          tp: c.tp,
          nis: s.nis || "",
          nama: s.nama,
          nilai: hasil
        }
      });
    });

    tandai.push(rid);
    sudahCoba.add(rid);   // cegah pengulangan sebelum snapshot berikutnya
    jumlahSiswa++;
  }

  if (!perubahan.length) return;

  sedangTerapkan = true;

  try {
    // Pembungkus db hanya menyediakan db.doc("koleksi/id"), jadi simpan satu per satu
    // (dalam kelompok kecil agar tidak membebani koneksi).
    for (let i = 0; i < perubahan.length; i += 20) {
      await Promise.all(perubahan.slice(i, i + 20).map(x =>
        db.doc("nilai/" + x.id).set(x.data, { merge: true })
      ));
    }

    // Tandai agar tidak diisi ulang jika guru mengosongkan kotak lagi.
    for (let i = 0; i < tandai.length; i += 20) {
      await Promise.all(tandai.slice(i, i + 20).map(rid =>
        db.doc("remedial/" + rid).set({ diterapkan: Date.now() }, { merge: true })
      ));
    }

    $("rMsg").textContent =
      `✓ Otomatis mengisi ${perubahan.length} kotak kosong ` +
      `untuk ${jumlahSiswa} siswa (nilai akhir = KKTP).`;
    $("rMsg").className = "msg-success";

  } catch (err) {
    // Izinkan percobaan ulang setelah kegagalan jaringan/Firestore.
    tandai.forEach(rid => sudahCoba.delete(rid));
    $("rMsg").textContent = "Gagal menerapkan nilai otomatis: " + err.message;
    $("rMsg").className = "msg-error";

  } finally {
    sedangTerapkan = false;
  }
}

// ------------------------------------------------
// FIRESTORE LISTENER
// ------------------------------------------------

const gagal = e => {
  $("rMsg").textContent = "Gagal memuat data: " + e.message;
  $("rMsg").className = "msg-error";
};

// Beberapa pembungkus db tidak menyediakan s.metadata.
// Jika tidak ada, data dianggap sudah dari server.
const dariServer = s => !(s.metadata?.fromCache);

db.collection("sagu_siswa").onSnapshot(s => {
  siswa = s.docs.map(d => ({ id: d.id, ...d.data() }));
  muat.siswa = muat.siswa || dariServer(s);
  render();
}, gagal);

db.collection("nilai").onSnapshot(s => {
  nilai = s.docs.map(d => ({ id: d.id, ...d.data() }));
  muat.nilai = muat.nilai || dariServer(s);
  render();
}, gagal);

db.collection("remedial").onSnapshot(s => {
  remedial = Object.fromEntries(s.docs.map(d => [d.id, d.data()]));
  muat.remedial = muat.remedial || dariServer(s);
  render();
}, gagal);

db.collection("pengaturan").onSnapshot(s => {
  atur = s.docs.find(d => d.id === "remedial")?.data() || {};
  bobotDoc = s.docs.find(d => d.id === "bobot_nilai_akhir")?.data() || {};
  muat.atur = muat.atur || dariServer(s);
  render();
}, gagal);