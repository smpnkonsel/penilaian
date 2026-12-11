import { db as fdb, stamp } from "./firebase.js";
import { buatDataSiswa } from "./datasiswa.js";
import { buatLjk } from "./ljk.js";
import { buatNilai } from "./nilai.js";
import { buatLaporan } from "./laporan.js";
import { buatBankSoal } from "./banksoal.js";

/* =====================================================================
   Penilaian Guru
   Input Nilai ada di nilai.js, laporan di laporan.js,
   Data Siswa di datasiswa.js, Koreksi LJK di ljk.js,
   koneksi database di firebase.js.
   ===================================================================== */

/* ---------- konstanta & state ---------- */

const KOLEKSI = "sagu_siswa"; // koleksi data siswa (sama dengan sistem SAGU)
const PESAN_DEFAULT = "Data siswa dan nilai tersimpan otomatis di database";

// Pilihan mata pelajaran bawaan (tetap bisa mengetik mapel lain)
const DAFTAR_MAPEL = [
  "Pendidikan Agama Islam",
  "Pendidikan Agama Hindu",
  "PKn",
  "Bahasa Indonesia",
  "Matematika",
  "Ilmu Pengetahuan Alam (IPA)",
  "Ilmu Pengetahuan Sosial (IPS)",
  "Bahasa Inggris",
  "Pendidikan Jasmani, Olahraga, dan Kesehatan (PJOK)",
  "Informatika",
  "Seni Budaya"
];
const db = fdb;
let siswa = [];
let nilai = [];
let page = "beranda";
let ready = false;
const draft = new Map();

const st = {
  kl: "",
  mp: "",
  kktp: 75,
  konfig: null,
  praktik: false,
  lmPilih: 0,
  imp: [],
  fk: "",
  q: "",
  kelasTerbuka: "",
  pesanImpor: ""
};

/* ---------- utilitas ---------- */

const $ = id => document.getElementById(id);

const ESC_MAP = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ESC_MAP[c]);

const slug = s =>
  String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 60);

const keyS = s => String(s.studentId || s.nis || s.nama || "");

// Identitas permanen siswa. NIS/nama tetap disimpan sebagai data tampilan,
// tetapi tidak lagi menjadi kunci utama hubungan antarkoleksi.
function buatStudentId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return "sid-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
}
const studentId = s => s?.studentId || buatStudentId();
const cocokSiswa = (a, b) => a?.studentId && b?.studentId
  ? a.studentId === b.studentId
  : !!(a && b && (a.nis && b.nis ? String(a.nis) === String(b.nis) :
      String(a.nama || "").trim().toLowerCase() === String(b.nama || "").trim().toLowerCase() && a.kelas === b.kelas));

let timerToast;
function toast(teks, galat) {
  const el = $("sub");
  el.textContent = teks;
  el.style.opacity = 1;
  el.style.color = galat ? "#c0392b" : "";
  clearTimeout(timerToast);
  timerToast = setTimeout(() => {
    el.textContent = PESAN_DEFAULT;
    el.style.color = "";
  }, 3500);
}

/* ---------- database ---------- */

async function tulis(col, items, prog) {
  // Satu commit batch per maksimal 450 nilai, bukan satu commit per siswa.
  for (let i = 0; i < items.length; i += 450) {
    const batch = db.batch();
    items.slice(i, i + 450).forEach(x => batch.set(col + "/" + x.id, x.d, { merge: true }));
    await batch.commit();
    if (prog) prog(Math.min(i + 450, items.length), items.length);
  }
}

let adaGalatMuat = false; // true bila salah satu listener Firestore sudah menampilkan galat

function tampilGalatMuat(judul, e) {
  adaGalatMuat = true;
  console.error(e);
  toast(judul + ": " + e.message, true);
  $("view").innerHTML =
    `<div class="card"><p class="t err">${esc(judul)}</p>` +
    `<p class="msg">${esc(e.code || "")} ${esc(e.message)}</p></div>`;
}

function mulai() {
  if (!db) {
    $("view").innerHTML =
      '<div class="card err">Firebase belum terhubung. Periksa js/firebase.js dan buka lewat Live Server.</div>';
    return;
  }

  const got = { siswa: false, nilai: false };

  // Bila Firestore tidak merespons dalam 8 detik, beri petunjuk.
  const tm = setTimeout(() => {
    if (ready || adaGalatMuat) return; // jangan timpa pesan galat yang lebih spesifik
    const belum = Object.keys(got).filter(k => !got[k]).join(", ");
    $("view").innerHTML =
      '<div class="card"><p class="t err">Firestore tidak merespons</p>' +
      '<p class="msg">Belum merespons: <b>' + esc(belum) + "</b>.</p>" +
      '<p class="msg">Kemungkinan penyebab: (1) database Firestore belum dibuat di Firebase Console ' +
      "(Build > Firestore Database > Create database), (2) aturan (Rules) belum mengizinkan baca/tulis, " +
      "atau (3) tidak ada koneksi internet. Buka Console browser (F12) untuk melihat pesan galatnya, " +
      "lalu muat ulang halaman.</p></div>";
  }, 8000);

  const siap = k => {
    got[k] = true;
    if (got.siswa && got.nilai) {
      ready = true;
      clearTimeout(tm);
    }
  };

  // Jangan render ulang tabel nilai saat ada perubahan yang belum disimpan.
  const segar = () => {
    if (ready && (page !== "nilai" || !draft.size)) render();
  };

  render();

  db.collection(KOLEKSI).onSnapshot(
    s => {
      siswa = s.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .sort((a, b) => String(a.nama).localeCompare(String(b.nama), "id"));
      siap("siswa");
      segar();
    },
    e => tampilGalatMuat("Gagal memuat data siswa", e)
  );

  db.collection("nilai").onSnapshot(
    s => {
      nilai = s.docs.map(d => ({ id: d.id, ...d.data() }));
      siap("nilai");
      segar();
    },
    e => tampilGalatMuat("Gagal memuat data nilai", e)
  );
}

/* ---------- navigasi sidebar ---------- */

const namaHalaman = {
  beranda: "Dashboard",
  siswa: "Data Siswa",
  banksoal: "Bank Soal",
  nilai: "Input Nilai",
  ljk: "Koreksi LJK",
  rekap: "Rekap Nilai",
  akhir: "Nilai Akhir",
  tuntas: "Ketuntasan"
};

// Resolve true bila boleh pindah halaman, false bila batal.
const guard = () =>
  new Promise(resolve => {
    if (page !== "nilai" || !draft.size) return resolve(true);

    $("mt").textContent =
      "Ada " + draft.size +
      " perubahan nilai yang belum disimpan. Jika pindah halaman, perubahan itu hilang.";
    $("modal").classList.remove("hide");

    $("mb").onclick = () => {
      $("modal").classList.add("hide");
      resolve(false);
    };
    $("mg").onclick = () => {
      $("modal").classList.add("hide");
      draft.clear();
      resolve(true);
    };
  });

async function go(p) {
  if (p === page) return;
  if (!(await guard())) return;

  page = p;
  st.pesanImpor = "";
  if (p !== "siswa") st.kelasTerbuka = "";

  document.querySelectorAll("[data-p]").forEach(b => {
    b.classList.toggle("on", b.dataset.p === p);
  });

  const title = $("pageTitle");
  if (title) title.textContent = namaHalaman[p] || "Penilaian Guru";

  render();
  window.scrollTo(0, 0);
}

document.querySelectorAll("[data-p]").forEach(b => {
  b.onclick = () => go(b.dataset.p);
});

window.addEventListener("beforeunload", e => {
  if (draft.size) {
    e.preventDefault();
    e.returnValue = "";
  }
});

/* ---------- render halaman ---------- */

// Tingkat kelas dari awalan angka ("7A") atau romawi ("VII A"), agar VII < VIII < IX
const ROMAWI = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];
const POLA_TINGKAT = /^(?:KELAS\s*)?(\d+|XII|XI|X|IX|VIII|VII|VI|V|IV|III|II|I)/i;

function tingkat(kelas) {
  const m = kelas.trim().match(POLA_TINGKAT);
  if (!m) return 99; // tanpa tingkat: taruh paling belakang
  return Number(m[1]) || ROMAWI.indexOf(m[1].toUpperCase()) + 1;
}

const kelasList = () =>
  [...new Set(siswa.map(s => String(s.kelas || "")).filter(Boolean))]
    .sort((a, b) => tingkat(a) - tingkat(b) || a.localeCompare(b, "id", { numeric: true }));

// Modul Koreksi LJK (js/ljk.js) menerima helper dari berkas ini.
const rLjk = buatLjk({
  $, esc, slug, keyS, studentId, cocokSiswa, toast, tulis,
  daftarMapel: DAFTAR_MAPEL,
  siswa: () => siswa,
  nilai: () => nilai,
  kelasList,
  st: () => st
});

// Modul Input Nilai (js/nilai.js)
const rNilai = buatNilai({
  $, esc, slug, keyS, toast, tulis, guard, draft, st, db,
  daftarMapel: DAFTAR_MAPEL,
  siswa: () => siswa,
  nilai: () => nilai,
  setNilai: v => (nilai = v),
  kelasList
});

// Modul Rekap Nilai, Nilai Akhir, Ketuntasan (js/laporan.js)
const laporan = buatLaporan({
  $, esc, slug, keyS, studentId, cocokSiswa, toast, st, db,
  daftarMapel: DAFTAR_MAPEL,
  siswa: () => siswa,
  nilai: () => nilai,
  kelasList
});

// Modul Data Siswa & impor (js/datasiswa.js)
const rSiswa = buatDataSiswa({
  $, esc, slug, studentId, toast, st, db, stamp, kelasList,
  koleksi: KOLEKSI,
  siswa: () => siswa,
  nilai: () => nilai
});

// Modul Bank Soal (js/banksoal.js)
const rBankSoal = buatBankSoal({
  $, esc, toast, db, stamp,
  daftarMapel: DAFTAR_MAPEL
});

function render() {
  if (!ready) {
    $("view").innerHTML = '<div class="card msg">Memuat data…</div>';
    return;
  }
const halaman = { beranda: rBeranda, siswa: rSiswa, nilai: rNilai, ljk: rLjk, banksoal: rBankSoal, ...laporan };
  halaman[page]();
}

/* ---------- beranda ---------- */

function rBeranda() {
  const jumlahMapel = new Set(nilai.map(n => n.mapel)).size;

  $("view").innerHTML = `
    <div class="stats">
      <div><b>${siswa.length}</b><span>Siswa</span></div>
      <div><b>${kelasList().length}</b><span>Kelas</span></div>
      <div><b>${jumlahMapel}</b><span>Mapel</span></div>
      <div><b>${nilai.length}</b><span>Nilai tercatat</span></div>
    </div>

    <div class="card">
      <p class="t">Menu</p>
      <div class="menu">
        <div class="m" data-go="siswa"><div class="i">👥</div><b>Data Siswa</b><small>Impor dan kelola</small></div>
        <div class="m" data-go="banksoal"><div class="i">📚</div><b>Bank Soal</b><small>Tambah dan lihat paket soal</small></div>
        <div class="m" data-go="nilai"><div class="i">✏️</div><b>Input Nilai</b><small>LM, TG, UH, STS, SAS</small></div>
        <div class="m" data-go="ljk"><div class="i">📷</div><b>Koreksi LJK</b><small>Pindai lembar jawaban</small></div>
        <div class="m" data-go="rekap"><div class="i">📊</div><b>Rekap Nilai</b><small>Semua nilai per kelas</small></div>
        <div class="m" data-go="akhir"><div class="i">🏅</div><b>Nilai Akhir</b><small>Hitung dengan bobot</small></div>
        <div class="m" data-go="tuntas"><div class="i">📈</div><b>Ketuntasan</b><small>Banding dengan KKTP</small></div>
      </div>
    </div>

    <div class="card">
      <p class="t">Mulai dari mana?</p>
      <p class="msg" style="margin:0">
        1) Impor data siswa di menu Data Siswa.
        2) Pilih kelas dan mapel di Input Nilai, isi nilai, lalu tekan Simpan Nilai.
      </p>
    </div>`;

  $("view").querySelectorAll("[data-go]").forEach(e => {
    e.onclick = () => go(e.dataset.go);
  });
}

/* ---------- jalankan (paling akhir, setelah semua deklarasi siap) ---------- */
mulai();