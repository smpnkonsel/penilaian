import { db as fdb, stamp } from "./firebase.js";
import { buatLjk } from "./ljk.js";

/* =====================================================================
   Penilaian Guru
   CATATAN: render(), kelasList(), dan modul LJK (rLjk / buatLjk) tidak
   ada di berkas ini. Pastikan masih didefinisikan di bagian lain.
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
let kelasTerbuka = "";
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
  q: ""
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

const num = x => {
  if (x === "" || x == null) return null;
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
};

const keyS = s => String(s.nis || s.nama || "");

const rapikan = s => String(s ?? "").replace(/\s+/g, " ").trim();

const hariIni = () => new Date().toISOString().slice(0, 10);

function toast(teks, galat) {
  const el = $("sub");
  el.textContent = teks;
  el.style.opacity = 1;
  el.style.color = galat ? "#c0392b" : "";
  setTimeout(() => {
    el.textContent = PESAN_DEFAULT;
    el.style.color = "";
  }, 3500);
}

/* ---------- database ---------- */

async function tulis(col, items, prog) {
  for (let i = 0; i < items.length; i += 20) {
    await Promise.all(
      items.slice(i, i + 20).map(x => db.doc(col + "/" + x.id).set(x.d))
    );
    if (prog) prog(Math.min(i + 20, items.length), items.length);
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

(function mulai() {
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
})();

/* ---------- navigasi sidebar ---------- */

const namaHalaman = {
  beranda: "Dashboard",
  siswa: "Data Siswa",
  nilai: "Input Nilai",
  ljk: "Koreksi LJK"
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
  if (p !== "siswa") kelasTerbuka = "";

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

const kelasList = () =>
  [...new Set(siswa.map(s => s.kelas))].sort((a, b) => a.localeCompare(b, "id", { numeric: true }));

// Modul Koreksi LJK (js/ljk.js) menerima helper dari berkas ini.
const rLjk = buatLjk({
  $, esc, slug, keyS, toast, tulis,
  daftarMapel: DAFTAR_MAPEL,
  siswa: () => siswa,
  nilai: () => nilai,
  kelasList,
  st: () => st
});

function render() {
  const v = $("view");

  if (!ready) {
    v.innerHTML = '<div class="card msg">Memuat data…</div>';
    return;
  }
  if (!db) {
    v.innerHTML = '<div class="card err">Firebase belum terhubung. Periksa js/firebase.js dan buka lewat Live Server.</div>';
    return;
  }

  const halaman = { beranda: rBeranda, siswa: rSiswa, nilai: rNilai, ljk: rLjk };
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
        <div class="m" data-go="nilai"><div class="i">✏️</div><b>Input Nilai</b><small>LM, TG, UH, STS, SAS</small></div>
        <div class="m" data-go="ljk"><div class="i">📷</div><b>Koreksi LJK</b><small>Pindai lembar jawaban</small></div>
        <div class="m soon"><div class="i">📊</div><b>Rekap Nilai</b><small>Segera</small></div>
        <div class="m soon"><div class="i">🏅</div><b>Nilai Akhir</b><small>Segera</small></div>
        <div class="m soon"><div class="i">📈</div><b>Ketuntasan</b><small>Segera</small></div>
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

/* ---------- data siswa: impor ---------- */

const SHEET = "Data Siswa";
const NAMA_TEMPLAT = "Template_Data_Siswa.xlsx";

const ALIAS = {
  nis: ["nis/nisn", "nis", "nisn", "no induk"],
  nama: ["nama lengkap", "nama", "nama siswa"],
  kelas: ["kelas", "rombel"],
  jk: ["l/p", "jk", "gender", "jenis kelamin", "kelamin"]
};
const URUTAN = ["nis", "nama", "kelas", "jk"];

const normKepala = s => rapikan(s).toLowerCase().replace(/\s*\/\s*/g, "/");
const kunciKelas = k => rapikan(k).toUpperCase().replace(/[.\-_\s]+/g, "");

function normJk(v) {
  const s = rapikan(v).toLowerCase();
  if (["l", "lk", "laki", "laki-laki", "laki laki", "pria", "male", "m"].includes(s)) return "L";
  if (["p", "pr", "perempuan", "wanita", "female", "f"].includes(s)) return "P";
  return "";
}

function parseCsv(teks) {
  const t = teks.replace(/^\uFEFF/, "");
  const barisPertama = t.split(/\r?\n/)[0] || "";
  const pemisah =
    (barisPertama.match(/;/g) || []).length > (barisPertama.match(/,/g) || []).length ? ";" : ",";

  const rows = [];
  let r = [];
  let c = "";
  let dalamKutip = false;

  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (dalamKutip) {
      if (ch === '"') {
        if (t[i + 1] === '"') { c += '"'; i++; }
        else dalamKutip = false;
      } else c += ch;
    } else if (ch === '"') {
      dalamKutip = true;
    } else if (ch === pemisah) {
      r.push(c);
      c = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && t[i + 1] === "\n") i++;
      r.push(c);
      rows.push(r);
      r = [];
      c = "";
    } else {
      c += ch;
    }
  }
  if (c !== "" || r.length) {
    r.push(c);
    rows.push(r);
  }
  return rows;
}

async function bacaTabel(f) {
  if (/\.xlsx?$/i.test(f.name)) {
    if (!window.XLSX) {
      throw new Error("Pembaca Excel belum termuat. Periksa koneksi internet atau pakai CSV.");
    }
    const wb = XLSX.read(await f.arrayBuffer());
    const ws = wb.Sheets[SHEET] || wb.Sheets[wb.SheetNames[0]];
    return XLSX.utils.sheet_to_json(ws, { header: 1, defval: "", raw: false });
  }
  return parseCsv(await f.text());
}

// Cari baris judul (10 baris pertama); bila tak ketemu, pakai urutan kolom bawaan.
function barisKeObjek(tabel) {
  const alias = Object.entries(ALIAS);
  let idxJudul = -1;
  let peta = {};

  for (let i = 0; i < Math.min(tabel.length, 10); i++) {
    const m = {};
    tabel[i].forEach((h, ci) => {
      const k = normKepala(h);
      for (const [field, daftar] of alias) {
        if (m[field] === undefined && daftar.includes(k)) m[field] = ci;
      }
    });
    if (m.nis !== undefined && m.nama !== undefined) {
      idxJudul = i;
      peta = m;
      break;
    }
  }
  if (idxJudul < 0) URUTAN.forEach((f, i) => (peta[f] = i));

  return tabel
    .map((r, i) => ({ nomor: i + 1, r }))
    .filter(x => x.nomor > idxJudul + 1 && x.r.some(c => rapikan(c)))
    .map(({ nomor, r }) => {
      const data = {};
      for (const f in peta) data[f] = r[peta[f]];
      return { nomor, data };
    });
}

function olahBaris(m, petaKelas) {
  const nis = rapikan(m.nis).replace(/\s/g, "").replace(/^'/, "");
  const nama = rapikan(m.nama);
  const km = rapikan(m.kelas);
  const jk = normJk(m.jk);

  if (!/^\d{4,20}$/.test(nis)) return { galat: "NIS/NISN harus angka 4–20 digit." };
  if (nama.length < 2) return { galat: "Nama lengkap wajib diisi." };
  if (!km) return { galat: "Kelas wajib diisi." };
  if (!jk) return { galat: "L/P harus L atau P." };

  return { rec: { nis, nama, kelas: petaKelas.get(kunciKelas(km)) || km.toUpperCase(), jk } };
}

function konfirmasi(judul, teks, daftar, oke) {
  return new Promise(resolve => {
    const el = document.createElement("div");
    el.className = "modal";
    el.innerHTML = `
      <div>
        <h3 style="margin:0 0 8px">${esc(judul)}</h3>
        <p class="msg" style="white-space:pre-line;margin:0">${esc(teks)}</p>
        ${daftar.length
          ? `<div class="msg" style="max-height:150px;overflow:auto;margin-top:8px">
               ${daftar.slice(0, 12).map(esc).join("<br>")}${daftar.length > 12 ? "<br>…" : ""}
             </div>`
          : ""}
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px">
          <button class="s" data-r="0">Batal</button>
          <button data-r="1">${esc(oke)}</button>
        </div>
      </div>`;
    el.onclick = e => {
      const b = e.target.closest("[data-r]");
      if (!b) return;
      el.remove();
      resolve(b.dataset.r === "1");
    };
    document.body.appendChild(el);
  });
}

async function imporBerkas(f) {
  const pv = $("pv");
  let tahap = "membaca berkas";
  pv.className = "msg";

  try {
    const tabel = await bacaTabel(f);
    if (!tabel.length) {
      pv.innerHTML = '<span class="err">Berkas kosong.</span>';
      return;
    }

    // Data yang sudah ada di Firestore
    tahap = "membaca data siswa dari Firestore";
    pv.textContent = "Memeriksa berkas…";
    const snap = await db.collection(KOLEKSI).get();
    const petaNis = new Map();
    const petaKelas = new Map();
    snap.docs.forEach(d => {
      const x = d.data();
      const nis = rapikan(x.nis ?? d.id).replace(/\s/g, "");
      if (nis) petaNis.set(nis, { id: d.id, d: x });
      if (x.kelas) petaKelas.set(kunciKelas(x.kelas), rapikan(x.kelas));
    });

    // Validasi isi berkas
    tahap = "memeriksa isi berkas";
    const sah = new Map();
    const lewat = [];
    barisKeObjek(tabel).forEach(({ nomor, data }) => {
      const { rec, galat } = olahBaris(data, petaKelas);
      if (galat) lewat.push(`Baris ${nomor}: ${galat}`);
      else sah.set(rec.nis, rec);
    });
    if (!sah.size) {
      pv.innerHTML = '<span class="err">Tidak ada baris valid. ' + esc(lewat[0] || "") + "</span>";
      return;
    }

    // Susun daftar tulis: siswa baru, diperbarui, atau tidak berubah
    const antrian = [];
    let baru = 0, diperbarui = 0, tetap = 0;

    sah.forEach(rec => {
      const ada = petaNis.get(rec.nis);
      if (!ada) {
        antrian.push({ id: rec.nis, data: rec });
        baru++;
        return;
      }

      const beda = Object.keys(rec).filter(k => String(ada.d[k] ?? "") !== String(rec[k] ?? ""));
      if (!beda.length) {
        tetap++;
        return;
      }

      const perubahan = {};
      beda.forEach(k => (perubahan[k] = rec[k]));

      // Simpan riwayat bila siswa pindah kelas
      if (perubahan.kelas && rapikan(ada.d.kelas) && rapikan(perubahan.kelas) !== rapikan(ada.d.kelas)) {
        perubahan.riwayatKelas = [
          ...(Array.isArray(ada.d.riwayatKelas) ? ada.d.riwayatKelas : []),
          { kelas: rapikan(ada.d.kelas), sampai: hariIni() }
        ];
      }
      antrian.push({ id: ada.id, data: perubahan });
      diperbarui++;
    });

    if (!antrian.length) {
      pv.innerHTML =
        `<span class="okc">Tidak ada perubahan: ${tetap} siswa sudah sesuai berkas.</span>` +
        (lewat.length ? ` ${lewat.length} baris dilewati.` : "");
      return;
    }

    pv.textContent = "";
    const ok = await konfirmasi(
      "Impor data siswa",
      `${baru} siswa baru, ${diperbarui} siswa yang sudah ada diperbarui` +
        (tetap ? `, ${tetap} sudah sesuai berkas (tidak ditulis ulang)` : "") +
        (lewat.length ? `.\n${lewat.length} baris tidak valid akan dilewati:` : ".") +
        "\nLanjutkan?",
      lewat,
      "Impor"
    );
    if (!ok) return;

    // Simpan per batch (maks 500 operasi, dipakai 400)
    tahap = "menyimpan ke Firestore";
    for (let i = 0; i < antrian.length; i += 400) {
      const batch = db.batch();
      antrian.slice(i, i + 400).forEach(({ id, data }) => {
        // Adapter db.batch().set (firebase.js) menerima path string "koleksi/id"
        batch.set(KOLEKSI + "/" + id, { ...data, diperbaruiPada: stamp() }, { merge: true });
      });
      pv.textContent = "Menyimpan " + Math.min(i + 400, antrian.length) + "/" + antrian.length + "…";
      await batch.commit();
    }

    pv.innerHTML =
      `<span class="okc">✓ ${baru} siswa baru, ${diperbarui} diperbarui` +
      (tetap ? `, ${tetap} tidak berubah` : "") +
      ".</span>" +
      (lewat.length ? ` ${lewat.length} baris dilewati.` : "");
  } catch (e) {
    pv.innerHTML = '<span class="err">Gagal saat ' + tahap + ": " + esc((e && (e.code || e.message)) || e) + "</span>";
  } finally {
    const input = $("fi");
    if (input) input.value = "";
  }
}

function unduhTemplat() {
  if (!window.XLSX) {
    toast("Pembaca Excel belum termuat.", true);
    return;
  }
  const ws = XLSX.utils.aoa_to_sheet([
    ["NIS/NISN", "Nama lengkap", "Kelas", "L/P"],
    ["1234567890", "Contoh Nama Siswa", "VII A", "L"]
  ]);
  ws["!cols"] = [{ wch: 18 }, { wch: 30 }, { wch: 10 }, { wch: 6 }];
  ws["A2"].t = "s";
  ws["A2"].z = "@";

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, SHEET);
  XLSX.writeFile(wb, NAMA_TEMPLAT);
}

/* ---------- data siswa: tampilan ---------- */

function htmlKartuKelas(kelasTampil, ks, jumlah) {
  if (!kelasTampil.length) {
    return `<div class="empty-state">Belum ada kelas atau tidak ada hasil pencarian.</div>`;
  }
  const terbesar = Math.max(1, ...ks.map(jumlah));

  return kelasTampil
    .map((k, i) => {
      const lebar = siswa.length ? Math.max(5, Math.round((jumlah(k) / terbesar) * 100)) : 0;
      return `
        <button type="button" class="class-card class-tone-${i % 4}" data-kelas="${esc(k)}">
          <div class="class-card-top">
            <span class="class-icon">🏫</span>
            <span class="class-arrow">↗</span>
          </div>
          <b>${esc(k)}</b>
          <div class="class-card-bottom">
            <span>${jumlah(k)} siswa</span>
            <span>Lihat siswa →</span>
          </div>
          <div class="class-progress"><i style="width:${lebar}%"></i></div>
        </button>`;
    })
    .join("");
}

function htmlBarisSiswa(daftar) {
  if (!daftar.length) {
    return `<div class="empty-state">Tidak ada siswa yang cocok dengan pencarian.</div>`;
  }
  const labelJk = jk => (jk === "L" ? "Laki-laki" : jk === "P" ? "Perempuan" : "JK belum diisi");

  return daftar
    .map(
      (s, i) => `
        <div class="student-row">
          <div class="student-number">${String(i + 1).padStart(2, "0")}</div>
          <div class="av">${esc(String(s.nama || "?").charAt(0).toUpperCase())}</div>
          <div class="student-identity">
            <b>${esc(s.nama || "Tanpa nama")}</b>
            <small>NIS: ${esc(s.nis || "Tidak tersedia")} · ${labelJk(s.jk)}</small>
          </div>
          <button class="d" data-del="${esc(s.id)}">Hapus</button>
        </div>`
    )
    .join("");
}

function rSiswa() {
  const ks = kelasList();
  const q = String(st.q || "").trim().toLowerCase();

  const jumlah = k => siswa.filter(s => s.kelas === k).length;
  const cocok = s => (String(s.nama || "") + " " + String(s.nis || "")).toLowerCase().includes(q);

  const kelasTampil = ks.filter(
    k => !q || k.toLowerCase().includes(q) || siswa.some(s => s.kelas === k && cocok(s))
  );
  const daftar = kelasTerbuka
    ? siswa.filter(s => s.kelas === kelasTerbuka && (!q || cocok(s)))
    : [];

  const totalL = siswa.filter(s => s.jk === "L").length;
  const totalP = siswa.filter(s => s.jk === "P").length;

  $("view").innerHTML = `
    <div class="student-heading">
      <div>
        <div class="eyebrow">PENGELOLAAN DATA</div>
        <h2>Data Siswa</h2>
        <p>Kelola data siswa berdasarkan rombongan belajar.</p>
      </div>
      <div class="student-total">
        <b>${siswa.length}</b>
        <span>Total siswa</span>
      </div>
    </div>

    <div class="student-summary">
      <div class="summary-box"><span class="summary-ico">🏫</span><div><b>${ks.length}</b><small>Jumlah Kelas</small></div></div>
      <div class="summary-box"><span class="summary-ico">👦</span><div><b>${totalL}</b><small>Laki-laki</small></div></div>
      <div class="summary-box"><span class="summary-ico">👧</span><div><b>${totalP}</b><small>Perempuan</small></div></div>
    </div>

    <!-- IMPOR SISWA -->
    <div class="card">
      <p class="t">Impor Data Siswa</p>
      <p class="msg">Impor Excel atau CSV. NIS yang sudah terdaftar akan diperbarui, bukan digandakan.</p>
      <div class="student-actions">
        <button class="s" id="bt">⬇ Unduh Templat Excel</button>
        <button id="bf">📄 Impor Excel / CSV</button>
      </div>
      <input type="file" id="fi" accept=".xlsx,.xls,.csv,text/csv" class="hide">
      <div id="pv" class="msg"></div>
    </div>

    <!-- TAMBAH SISWA -->
    <div class="card">
      <p class="t">Tambah Siswa</p>
      <div class="g3">
        <div>
          <label>NIS / NISN</label>
          <input id="mn" inputmode="numeric" placeholder="Masukkan NIS">
        </div>
        <div>
          <label>Nama Lengkap</label>
          <input id="mm" placeholder="Nama siswa">
        </div>
        <div>
          <label>Kelas</label>
          <input id="mk" list="daftarKelas" value="${esc(kelasTerbuka || st.fk)}" placeholder="Contoh: VII A">
          <datalist id="daftarKelas">${ks.map(k => `<option value="${esc(k)}">`).join("")}</datalist>
        </div>
      </div>
      <div class="student-add-bottom">
        <div class="gender-field">
          <label>Jenis Kelamin</label>
          <select id="mj">
            <option value="L">Laki-laki (L)</option>
            <option value="P">Perempuan (P)</option>
          </select>
        </div>
        <button id="ma">＋ Tambah Siswa</button>
      </div>
    </div>

    <!-- DAFTAR KELAS DAN SISWA -->
    <div class="card class-browser">
      <div class="class-browser-head">
        <div>
          <p class="t">${kelasTerbuka ? `Siswa Kelas ${esc(kelasTerbuka)}` : "Daftar Kelas"}</p>
          <p class="msg">${
            kelasTerbuka
              ? `${jumlah(kelasTerbuka)} siswa terdaftar di kelas ini.`
              : "Pilih kartu kelas untuk melihat daftar siswanya."
          }</p>
        </div>
        ${kelasTerbuka ? '<button class="s" id="backKelas">← Semua Kelas</button>' : ""}
      </div>

      <div class="student-search">
        <span>⌕</span>
        <input id="fq"
          placeholder="${kelasTerbuka ? "Cari nama atau NIS siswa..." : "Cari kelas, nama, atau NIS siswa..."}"
          value="${esc(st.q)}">
        ${st.q ? '<button class="clear-search" id="clearQ">×</button>' : ""}
      </div>

      ${
        kelasTerbuka
          ? `
        <div class="detail-class-banner">
          <div class="class-emblem">🏫</div>
          <div>
            <b>${esc(kelasTerbuka)}</b>
            <small>${jumlah(kelasTerbuka)} siswa · Daftar peserta didik</small>
          </div>
        </div>
        <div class="student-list-head">
          <b>Daftar Siswa</b>
          <span>${daftar.length} ditampilkan</span>
        </div>
        <div id="ls" class="student-list">${htmlBarisSiswa(daftar)}</div>`
          : `<div class="class-grid">${htmlKartuKelas(kelasTampil, ks, jumlah)}</div>`
      }
    </div>`;

  pasangEventSiswa();
}

function pasangEventSiswa() {
  /* Unduh & impor */
  $("bt").onclick = unduhTemplat;
  $("bf").onclick = () => $("fi").click();
  $("fi").onchange = e => {
    if (e.target.files[0]) imporBerkas(e.target.files[0]);
  };

  /* Tambah siswa */
  $("ma").onclick = async () => {
    const nis = $("mn").value.replace(/\s/g, "");
    const nama = rapikan($("mm").value);
    const kelas = rapikan($("mk").value).toUpperCase();

    if (!/^\d{4,20}$/.test(nis) || !nama || !kelas) {
      toast("NIS (angka), nama, dan kelas wajib diisi", true);
      return;
    }

    try {
      await db.doc(KOLEKSI + "/" + nis).set({ nis, nama, kelas, jk: $("mj").value }, { merge: true });
      st.fk = kelas;
      kelasTerbuka = kelas;
      st.q = "";
      toast("✓ Siswa ditambahkan");
      rSiswa();
    } catch (e) {
      toast("Gagal: " + e.message, true);
    }
  };

  /* Pencarian (pertahankan fokus & posisi kursor setelah render ulang) */
  $("fq").oninput = e => {
    st.q = e.target.value;
    const pos = e.target.selectionStart;
    rSiswa();
    const input = $("fq");
    input.focus();
    input.setSelectionRange(pos, pos);
  };

  if ($("clearQ")) {
    $("clearQ").onclick = () => {
      st.q = "";
      rSiswa();
      $("fq").focus();
    };
  }

  /* Kembali ke daftar kelas */
  if ($("backKelas")) {
    $("backKelas").onclick = () => {
      kelasTerbuka = "";
      st.q = "";
      rSiswa();
    };
  }

  /* Klik kartu kelas */
  document.querySelectorAll("[data-kelas]").forEach(b => {
    b.onclick = () => {
      kelasTerbuka = b.dataset.kelas;
      st.fk = kelasTerbuka;
      st.q = "";
      rSiswa();
      window.scrollTo({ top: 0, behavior: "smooth" });
    };
  });

  /* Hapus siswa (klik pertama = konfirmasi "Yakin?") */
  const ls = $("ls");
  if (ls) {
    ls.onclick = async e => {
      const b = e.target.closest("[data-del]");
      if (!b) return;

      if (!b.dataset.arm) {
        b.dataset.arm = "1";
        b.textContent = "Yakin?";
        return;
      }

      try {
        await db.doc(KOLEKSI + "/" + b.dataset.del).delete();
        toast("Siswa berhasil dihapus");
      } catch (x) {
        toast("Gagal menghapus: " + x.message, true);
      }
    };
  }
}

/* ---------- input nilai: konfigurasi kolom ---------- */

const kk = () => "kolom:" + slug(st.mp) + ":" + slug(st.kl);

const klamp = (n, min, max) => Math.max(min, Math.min(max, n));

function normK(k) {
  const x = { sumatif: 3, praktik: 1, ...(k || {}) };
  const lm = Array.isArray(x.lm) && x.lm.length ? x.lm : [2, 2, 2];
  x.lm = lm.slice(0, 20).map(n => klamp(parseInt(n, 10) || 1, 1, 10));
  x.sumatif = klamp(parseInt(x.sumatif, 10) || 3, 1, 20);
  x.praktik = klamp(parseInt(x.praktik, 10) || 1, 1, 20);
  return x;
}

function bacaK() {
  try {
    return normK(JSON.parse(localStorage.getItem(kk()) || "null"));
  } catch (e) {
    return normK(null);
  }
}

function simpanK() {
  try {
    localStorage.setItem(
      kk(),
      JSON.stringify({ ...st.konfig, praktikAktif: st.praktik, kktp: st.kktp })
    );
  } catch (e) {
    /* localStorage tidak tersedia: abaikan */
  }
}

const recsNow = () => nilai.filter(n => n.kelas === st.kl && n.mapel === st.mp);

// Perluas konfigurasi agar mencakup semua kolom yang sudah berisi nilai.
function sesuaikan(k, recs) {
  recs.forEach(n => {
    const tp = String(n.tp || "");
    let m;

    if (n.jenis === "Formatif" && (m = tp.match(/^LM (\d+) - TG (\d+)$/))) {
      const l = +m[1];
      const t = +m[2];
      if (l >= 1 && l <= 20 && t >= 1 && t <= 10) {
        while (k.lm.length < l) k.lm.push(1);
        k.lm[l - 1] = Math.max(k.lm[l - 1], t);
      }
    } else if (n.jenis === "Sumatif" && (m = tp.match(/^UH (\d+)$/))) {
      k.sumatif = Math.max(k.sumatif, Math.min(20, +m[1]));
    } else if (n.jenis === "Praktik" && (m = tp.match(/^Praktik (\d+)$/))) {
      k.praktik = Math.max(k.praktik, Math.min(20, +m[1]));
    }
  });
  return normK(k);
}

function kolom() {
  const c = [];

  st.konfig.lm.forEach((n, i) => {
    for (let t = 1; t <= n; t++) {
      c.push({
        id: `f${i + 1}_${t}`,
        jenis: "Formatif",
        tp: `LM ${i + 1} - TG ${t}`,
        grup: "formatif",
        label: "TG " + t,
        judul: `LM ${i + 1} - TG ${t}`
      });
    }
  });

  for (let i = 1; i <= st.konfig.sumatif; i++) {
    c.push({ id: "s" + i, jenis: "Sumatif", tp: "UH " + i, grup: "sumatif", label: "UH " + i });
  }

  c.push(
    { id: "sts", jenis: "STS", tp: "", grup: "ujian", label: "STS" },
    { id: "sas", jenis: "SAS", tp: "", grup: "ujian", label: "SAS" }
  );

  if (st.praktik) {
    for (let i = 1; i <= st.konfig.praktik; i++) {
      c.push({ id: "p" + i, jenis: "Praktik", tp: "Praktik " + i, grup: "praktik", label: "Praktik " + i });
    }
  }
  return c;
}

const nid = (col, s) => ["n", slug(st.kl), slug(st.mp), col.id, slug(keyS(s))].join("_");

/* ---------- input nilai: tampilan ---------- */

function rNilai() {
  const ks = kelasList();
  // Daftar bawaan lebih dulu, lalu mapel tambahan yang pernah diketik (urut abjad)
  const tambahan = [...new Set(nilai.map(n => n.mapel))]
    .filter(m => m && !DAFTAR_MAPEL.includes(m))
    .sort();
  const mps = [...DAFTAR_MAPEL, ...tambahan];

  $("view").innerHTML = `
    <div class="card">
      <div class="g3">
        <div>
          <label>Kelas</label>
          <select id="kl">
            <option value="">Pilih kelas</option>
            ${ks.map(k => `<option ${k === st.kl ? "selected" : ""}>${esc(k)}</option>`).join("")}
          </select>
        </div>
        <div>
          <label>Mata pelajaran (ketik baru atau pilih)</label>
          <input id="mp" list="mpl" value="${esc(st.mp)}" placeholder="Matematika">
          <datalist id="mpl">${mps.map(m => `<option value="${esc(m)}">`).join("")}</datalist>
        </div>
        <div>
          <label>KKTP</label>
          <input id="kt" type="number" min="0" max="100" value="${st.kktp}">
        </div>
      </div>
      ${ks.length ? "" : '<p class="msg err">Belum ada siswa. Impor dulu di menu Data Siswa.</p>'}
    </div>
    <div id="tb"></div>`;

  const ganti = async () => {
    if (draft.size && !(await guard())) {
      rNilai();
      return;
    }

    st.kl = $("kl").value;
    st.mp = $("mp").value.trim();
    st.kktp = num($("kt").value) ?? 75;
    draft.clear();

    if (st.kl && st.mp) {
      let raw = {};
      try { raw = JSON.parse(localStorage.getItem(kk()) || "{}"); } catch (e) { /* abaikan */ }

      st.konfig = sesuaikan(bacaK(), recsNow());
      st.praktik = !!raw.praktikAktif || recsNow().some(n => n.jenis === "Praktik");
      st.lmPilih = 0;
      if (raw.kktp && !$("kt").dataset.t) st.kktp = raw.kktp;
    }
    gTabel();
  };

  $("kl").onchange = ganti;
  $("mp").onchange = ganti;
  $("kt").oninput = () => {
    st.kktp = num($("kt").value) ?? 75;
    $("kt").dataset.t = 1;
    if (st.konfig) simpanK();
    gTabel();
  };

  if (st.kl && st.mp && !st.konfig) st.konfig = sesuaikan(bacaK(), recsNow());
  gTabel();
}

function htmlHeaderTabel(cols) {
  const grup = [["FORMATIF", "formatif"], ["SUMATIF", "sumatif"], ["UJIAN", "ujian"], ["PRAKTIK", "praktik"]]
    .map(([n, g]) => ({ n, j: cols.filter(x => x.grup === g).length }))
    .filter(x => x.j);

  let h = `<tr>
    <th rowspan="3" class="s1" style="top:0">No</th>
    <th rowspan="3" class="s2" style="top:0">Nama Siswa</th>
    ${grup.map(g => `<th colspan="${g.j}" style="top:0">${g.n}</th>`).join("")}
  </tr><tr>`;

  st.konfig.lm.forEach((n, i) => (h += `<th colspan="${n}" style="top:30px">LM ${i + 1}</th>`));
  cols
    .filter(c => c.grup !== "formatif")
    .forEach(c => (h += `<th rowspan="2" style="top:30px">${esc(c.label)}</th>`));

  h += "</tr><tr>";
  cols
    .filter(c => c.grup === "formatif")
    .forEach(c => (h += `<th style="top:60px">${esc(c.label)}</th>`));
  h += "</tr>";
  return h;
}

function gTabel() {
  const box = $("tb");
  if (!st.kl || !st.mp || !st.konfig) {
    box.innerHTML = '<div class="card msg">Pilih kelas dan isi mata pelajaran untuk menampilkan tabel nilai.</div>';
    return;
  }

  const sis = siswa.filter(s => s.kelas === st.kl);
  const cols = kolom();
  const recs = recsNow();

  const idx = new Map();
  recs.forEach(n => idx.set(`${n.jenis}|${n.tp || ""}|${keyS(n)}`, n));
  const cariLama = (c, s) => idx.get(`${c.jenis}|${c.tp}|${keyS(s)}`);
  const saved = (c, s) => {
    const n = cariLama(c, s);
    return n && n.nilai != null ? String(n.nilai) : "";
  };

  if (st.lmPilih >= st.konfig.lm.length) st.lmPilih = st.konfig.lm.length - 1;

  const body = sis
    .map((s, i) => {
      const sel = cols
        .map(c => {
          const k = c.id + "#" + s.id;
          const v = draft.has(k) ? draft.get(k) : saved(c, s);
          const kelas = "nl" + (v !== "" && +v < st.kktp ? " low" : "") + (draft.has(k) ? " dirty" : "");
          return `<td><input type="number" inputmode="decimal" min="0" max="100" step="any"
            class="${kelas}" data-c="${c.id}" data-s="${esc(s.id)}" value="${esc(v)}"
            aria-label="${esc(s.nama)} ${esc(c.tp || c.jenis)}"></td>`;
        })
        .join("");
      return `<tr><td class="s1">${i + 1}</td><td class="s2">${esc(s.nama)}</td>${sel}</tr>`;
    })
    .join("");

  const nd = draft.size;
  const K = st.konfig;

  box.innerHTML = `
    <div class="card">
      <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center">
        <div>
          <b>Daftar Nilai Siswa</b>
          <div class="msg" style="margin:0">${esc(st.mp)} · ${sis.length} siswa · ${cols.length} kolom · KKTP ${st.kktp}</div>
        </div>
        <button id="sv" ${nd ? "" : "disabled"}>${nd ? `Simpan Nilai (${nd})` : "Simpan Nilai"}</button>
      </div>

      <div class="bar" id="bar">
        <div class="grp">
          <b>FORMATIF</b>
          <button class="s sm" data-a="lm+">+ LM</button>
          <button class="s sm" data-a="lm-">− LM</button>
          <select id="pl">
            ${K.lm.map((n, i) => `<option value="${i}" ${i === st.lmPilih ? "selected" : ""}>LM ${i + 1} (${n} TG)</option>`).join("")}
          </select>
          <button class="s sm" data-a="tg+">+ TG</button>
          <button class="s sm" data-a="tg-">− TG</button>
        </div>
        <div class="grp">
          <b>SUMATIF</b>
          <button class="s sm" data-a="uh+">+ UH</button>
          <button class="s sm" data-a="uh-">− UH</button>
        </div>
        <div class="grp">
          <b>PRAKTIK</b>
          <button class="s sm" data-a="pt">${st.praktik ? "Nonaktifkan" : "Aktifkan"}</button>
          ${st.praktik ? '<button class="s sm" data-a="pr+">+</button><button class="s sm" data-a="pr-">−</button>' : ""}
        </div>
      </div>

      <div class="tw">
        <table>
          <thead>${htmlHeaderTabel(cols)}</thead>
          <tbody>${body || `<tr><td colspan="${cols.length + 2}">Belum ada siswa di kelas ini.</td></tr>`}</tbody>
        </table>
      </div>

      <p class="msg">LM = Lingkup Materi, TG = Tugas pada LM itu. Pilih LM di dropdown lalu tekan + TG.
        Nilai di bawah KKTP berwarna merah. Kolom yang sudah berisi nilai tidak bisa dikurangi.</p>
    </div>`;

  /* --- tombol tambah/kurang kolom --- */
  const ada = (jenis, tp) => recs.some(n => n.jenis === jenis && (n.tp || "") === tp);
  const buang = prefiks => [...draft.keys()].forEach(k => { if (k.startsWith(prefiks)) draft.delete(k); });
  const tolak = t => toast(t + " sudah berisi nilai, tidak bisa dikurangi", true);

  $("bar").onclick = e => {
    const b = e.target.closest("[data-a]");
    if (!b) return;
    const a = b.dataset.a;
    const L = st.lmPilih;

    if (a === "lm+" && K.lm.length < 20) {
      K.lm.push(1);
      st.lmPilih = K.lm.length - 1;
    } else if (a === "lm-" && K.lm.length > 1) {
      const no = K.lm.length;
      for (let t = 1; t <= K.lm[no - 1]; t++) {
        if (ada("Formatif", `LM ${no} - TG ${t}`)) return tolak("LM " + no);
      }
      for (let t = 1; t <= K.lm[no - 1]; t++) buang(`f${no}_${t}#`);
      K.lm.pop();
    } else if (a === "tg+" && K.lm[L] < 10) {
      K.lm[L]++;
    } else if (a === "tg-" && K.lm[L] > 1) {
      const n = K.lm[L];
      if (ada("Formatif", `LM ${L + 1} - TG ${n}`)) return tolak(`LM ${L + 1} - TG ${n}`);
      buang(`f${L + 1}_${n}#`);
      K.lm[L]--;
    } else if (a === "uh+" && K.sumatif < 20) {
      K.sumatif++;
    } else if (a === "uh-" && K.sumatif > 1) {
      if (ada("Sumatif", "UH " + K.sumatif)) return tolak("UH " + K.sumatif);
      buang(`s${K.sumatif}#`);
      K.sumatif--;
    } else if (a === "pt") {
      if (st.praktik && recs.some(n => n.jenis === "Praktik")) return tolak("Praktik");
      st.praktik = !st.praktik;
      if (!st.praktik) buang("p");
    } else if (a === "pr+" && K.praktik < 20) {
      K.praktik++;
    } else if (a === "pr-" && K.praktik > 1) {
      if (ada("Praktik", "Praktik " + K.praktik)) return tolak("Praktik " + K.praktik);
      buang(`p${K.praktik}#`);
      K.praktik--;
    } else {
      return;
    }

    st.konfig = normK(K);
    simpanK();
    gTabel();
  };

  $("pl").onchange = e => (st.lmPilih = parseInt(e.target.value, 10) || 0);

  /* --- input nilai --- */
  box.querySelector("tbody").oninput = e => {
    const input = e.target;
    if (!input.matches("input.nl")) return;

    const c = cols.find(x => x.id === input.dataset.c);
    const s = sis.find(x => x.id === input.dataset.s);
    if (!c || !s) return;

    const k = c.id + "#" + s.id;
    const v = input.value;
    input.classList.toggle("low", v !== "" && +v < st.kktp);

    if (v === saved(c, s)) {
      draft.delete(k);
      input.classList.remove("dirty");
    } else {
      draft.set(k, v);
      input.classList.add("dirty");
    }

    const tombol = $("sv");
    tombol.disabled = !draft.size;
    tombol.textContent = draft.size ? `Simpan Nilai (${draft.size})` : "Simpan Nilai";
  };

  /* --- simpan --- */
  $("sv").onclick = async () => {
    const items = [];

    for (const [k, v] of draft) {
      if (v === "") continue;
      const [cid, sid] = k.split("#");
      const c = cols.find(x => x.id === cid);
      const s = sis.find(x => x.id === sid);
      if (!c || !s) continue;

      const n = Number(v);
      if (!Number.isFinite(n) || n < 0 || n > 100) {
        toast("Nilai harus antara 0 sampai 100", true);
        return;
      }

      const lama = cariLama(c, s);
      items.push({
        id: lama ? lama.id : nid(c, s),
        d: { kelas: st.kl, mapel: st.mp, jenis: c.jenis, tp: c.tp, nis: s.nis || "", nama: s.nama, nilai: n }
      });
    }

    if (!items.length) {
      toast("Mengosongkan nilai tidak menghapus data yang tersimpan");
      draft.clear();
      gTabel();
      return;
    }

    const tombol = $("sv");
    tombol.disabled = true;

    try {
      await tulis("nilai", items, (a, n) => (tombol.textContent = "Menyimpan " + a + "/" + n + "…"));
      draft.clear();

      // Perbarui salinan lokal agar tabel langsung konsisten
      const idBaru = new Set(items.map(x => x.id));
      nilai = [...nilai.filter(n => !idBaru.has(n.id)), ...items.map(x => ({ id: x.id, ...x.d }))];

      gTabel();
      toast("✓ " + items.length + " nilai tersimpan");
    } catch (e) {
      toast("Gagal menyimpan: " + e.message + ". Perubahan masih ada.", true);
      tombol.disabled = false;
      tombol.textContent = `Simpan Nilai (${draft.size})`;
    }
  };
}