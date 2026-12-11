/* =========================================================
   BANKSOAL.JS — Bank Soal (tambah, lihat, hapus paket soal)
   - Paket disimpan di koleksi "paketGuru"
   - Dibaca sekali (tanpa listener), diperbarui lokal setelah simpan/hapus
   - Pratinjau soal memakai storage.js, parser.js, pratinjau.js, dan Mammoth
========================================================= */

const KOLEKSI_PAKET = "paketGuru";
const KUNCI_NAMA = "kw_nama_guru";

const TINGKAT = ["VII", "VIII", "IX"];
const ROMBEL = ["A", "B"];
const DAFTAR_KELAS = TINGKAT.flatMap(t => [t, ...ROMBEL.map(r => t + " " + r)]);

const DAFTAR_JENIS = [
  ["SAS", "SAS – Sumatif Akhir Semester"],
  ["PTS", "PTS – Penilaian Tengah Semester"],
  ["UH", "UH – Ulangan Harian"],
  ["RM", "RM – Remedial"]
];

const SINGKATAN = new Set([
  "IPA", "IPS", "PKN", "PJOK", "PAI", "SAS", "PTS", "UH", "TIK",
  "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"
]);
const KATA_SAMBUNG = new Set(["dan", "di", "ke", "dari", "yang", "untuk"]);

function formatNama(teks) {
  return String(teks || "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
    .replace(/\p{L}[\p{L}']*/gu, (kata, posisi) => {
      if (SINGKATAN.has(kata.toUpperCase())) return kata.toUpperCase();
      if (posisi > 0 && KATA_SAMBUNG.has(kata)) return kata;
      return kata.charAt(0).toUpperCase() + kata.slice(1);
    });
}

const kunci = t => formatNama(t).toLowerCase();

// "dibuat" bisa berupa Timestamp Firestore atau angka
const ms = v => (v && typeof v.toMillis === "function" ? v.toMillis()
  : v && v.seconds ? v.seconds * 1000
  : Number(v) || 0);

function ambilIdDrive(teks) {
  const t = String(teks || "").trim();
  if (!t) return "";
  let m = t.match(/\/d\/([a-zA-Z0-9_-]{10,})/);
  if (m) return m[1];
  m = t.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (m) return m[1];
  return /^[a-zA-Z0-9_-]{10,}$/.test(t) ? t : "";
}

function buatId(nama, kelas) {
  const slug = (kelas + "-" + nama)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30) || "paket";
  return slug + "-" + Date.now().toString(36);
}

const GAYA = `
.bs-row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
.bs-in{flex:1 1 200px;min-width:0;padding:11px 14px;border-radius:10px;border:1px solid rgba(128,128,128,.4);background:transparent;color:inherit;font:inherit}
.bs-btn{padding:10px 18px;border-radius:10px;border:1px solid rgba(128,128,128,.45);background:transparent;color:inherit;font:inherit;font-weight:600;cursor:pointer}
.bs-btn:hover{background:rgba(128,128,128,.12)}
.bs-btn:disabled{opacity:.5;cursor:not-allowed}
.bs-btn.d{color:#c0392b}
.bs-lbl{display:block;font-size:12px;font-weight:600;margin:12px 0 6px;opacity:.75;text-transform:uppercase;letter-spacing:.04em}
.bs-item{display:flex;justify-content:space-between;gap:12px;align-items:center;flex-wrap:wrap}
.bs-item>div:first-child{min-width:0;flex:1 1 220px}
.bs-item small{display:block;opacity:.7;word-break:break-all}
.bs-modal{position:fixed;inset:0;z-index:200;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:12px}
.bs-box{background:var(--card,#fff);color:inherit;width:min(820px,100%);max-height:88vh;display:flex;flex-direction:column;border-radius:16px;padding:16px 18px;box-shadow:0 10px 40px rgba(0,0,0,.35)}
.bs-box .isi{margin-top:12px;overflow:auto;flex:1;min-height:0}
@media(max-width:600px){.bs-btn{flex:1}}
`;

export function buatBankSoal({ $, esc, toast, db, stamp, daftarMapel }) {
  let paket = [];
  let dimuat = false;
  let memuat = false;
  let galat = "";
  let formTerbuka = false;

  const namaGuru = () => ($("bsGuru") ? formatNama($("bsGuru").value) : "");

  function pasangGaya() {
    if (document.getElementById("bs-gaya")) return;
    const s = document.createElement("style");
    s.id = "bs-gaya";
    s.textContent = GAYA;
    document.head.appendChild(s);
  }

  /* ---------- data ---------- */

  async function muat(paksa) {
    if (memuat || (dimuat && !paksa)) return;
    memuat = true;
    try {
      const snap = await db.collection(KOLEKSI_PAKET).get();
      paket = snap.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .sort((a, b) => ms(b.dibuat) - ms(a.dibuat));
      dimuat = true;
      galat = "";
    } catch (e) {
      console.error(e);
      galat = (e.code || "") + " " + (e.message || e);
    }
    memuat = false;
    gambarDaftar();
  }

  const daftarSaya = () => {
    const n = kunci(namaGuru());
    return n ? paket.filter(p => kunci(p.guruNama) === n) : [];
  };

  /* ---------- daftar ---------- */

  function gambarDaftar() {
    const box = $("bsDaftar");
    if (!box) return;

    if (galat) {
      box.innerHTML = `<div class="card"><p class="t err">Gagal memuat bank soal</p><p class="msg">${esc(galat)}</p></div>`;
      return;
    }
    if (!dimuat) {
      box.innerHTML = '<div class="card msg">Memuat bank soal…</div>';
      return;
    }
    if (!namaGuru()) {
      box.innerHTML = '<div class="card msg">Ketik nama guru untuk melihat paket soal Anda.</div>';
      return;
    }

    const list = daftarSaya();
    if (!list.length) {
      box.innerHTML = '<div class="card msg">Belum ada paket soal.</div>';
      return;
    }

    box.innerHTML = list.map((p, i) => `
      <div class="card">
        <div class="bs-item">
          <div>
            <b>${esc(formatNama(p.nama) || "Paket Tanpa Nama")}</b>
            <small>${p.jenis ? "<b>" + esc(p.jenis) + "</b> · " : ""}${p.kelas ? "Kelas " + esc(p.kelas) + " · " : ""}Google Drive</small>
          </div>
          <div class="bs-row">
            <button class="bs-btn" data-v="${i}">Lihat soal</button>
            <button class="bs-btn d" data-h="${i}">Hapus</button>
          </div>
        </div>
      </div>`).join("");

    box.querySelectorAll("[data-v]").forEach(b => { b.onclick = () => lihat(Number(b.dataset.v)); });
    box.querySelectorAll("[data-h]").forEach(b => { b.onclick = () => hapus(Number(b.dataset.h)); });
  }

  /* ---------- lihat soal ---------- */

  function bukaModal(judul) {
    tutupModal();
    const m = document.createElement("div");
    m.id = "bsModal";
    m.className = "bs-modal";
    m.innerHTML = `
      <div class="bs-box" role="dialog" aria-modal="true">
        <div class="bs-row" style="justify-content:space-between;flex-wrap:nowrap">
          <b style="min-width:0;overflow-wrap:anywhere">${esc(judul)}</b>
          <button class="bs-btn" id="bsTutup" style="flex:none" aria-label="Tutup">✕</button>
        </div>
        <div class="isi" id="bsIsi"></div>
      </div>`;
    document.body.appendChild(m);
    document.body.style.overflow = "hidden";
    m.addEventListener("click", e => { if (e.target === m) tutupModal(); });
    $("bsTutup").onclick = tutupModal;
    return $("bsIsi");
  }

  function tutupModal() {
    const m = document.getElementById("bsModal");
    if (m) m.remove();
    document.body.style.overflow = "";
  }

  function muatMammoth() {
    if (typeof mammoth !== "undefined") return Promise.resolve();
    return new Promise((ok, gagal) => {
      const s = document.createElement("script");
      s.src = "https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js";
      s.onload = ok;
      s.onerror = () => gagal(new Error("Library Mammoth gagal dimuat."));
      document.head.appendChild(s);
    });
  }

  async function lihat(i) {
    const p = daftarSaya()[i];
    const box = bukaModal(p ? (p.jenis ? p.jenis + " " : "") + (p.nama || "Paket soal") : "Paket soal");
    box.textContent = "Memuat soal...";

    try {
      if (!p) throw new Error("Paket soal tidak ditemukan.");

      // Berkas pendukung dari proyek KW Learning (salin ke folder js/ yang sama)
      let storage, parser, pratinjau;
      try {
        [storage, parser, pratinjau] = await Promise.all([
          import("./storage.js"), import("./parser.js"), import("./pratinjau.js")
        ]);
      } catch {
        throw new Error("Berkas storage.js, parser.js, dan pratinjau.js belum ada di folder js/. Salin dari proyek KW Learning.");
      }

      await muatMammoth();
      const buffer = await storage.ambilDokumen(p);
      const hasil = await mammoth.convertToHtml({ arrayBuffer: buffer });
      const qs = parser.parseSoalBaru(hasil.value);
      if (!qs.length) throw new Error("Tidak ada soal yang terbaca. Periksa format DOCX.");

      box.innerHTML = pratinjau.htmlSoal(qs);
      box.scrollTop = 0;
    } catch (e) {
      console.error(e);
      box.innerHTML = `<p class="err">${esc(e.message || "Gagal membaca dokumen.")}</p>`;
    }
  }

  /* ---------- hapus ---------- */

  async function hapus(i) {
    const p = daftarSaya()[i];
    if (!p || !p.id) return;
    if (!confirm('Hapus paket "' + ((p.jenis ? p.jenis + " " : "") + (p.nama || "ini")) + '" secara permanen?')) return;

    try {
      await db.doc(KOLEKSI_PAKET + "/" + p.id).delete();
      paket = paket.filter(x => x.id !== p.id);
      gambarDaftar();
      toast("Paket soal dihapus.");
    } catch (e) {
      console.error(e);
      toast("Gagal menghapus: " + (e.message || e.code), true);
    }
  }

  /* ---------- simpan ---------- */

  function tampilError(teks) {
    const e = $("bsErr");
    e.textContent = teks;
    e.style.display = teks ? "block" : "none";
  }

  async function simpan() {
    tampilError("");

    const file = ambilIdDrive($("bsLink").value);
    const guruNama = namaGuru();
    const jenis = $("bsJenis").value;
    const mapel = formatNama($("bsMapel").value);
    const kelas = $("bsKelas").value;

    if (!guruNama) return tampilError("Nama guru wajib diisi (kolom di bagian atas).");
    if (!file) return tampilError("Link atau ID Google Drive tidak valid.");
    if (!mapel) return tampilError("Nama mapel wajib diisi.");
    if (!DAFTAR_KELAS.includes(kelas)) return tampilError("Kelas wajib dipilih.");

    const tombol = $("bsSimpan");
    tombol.disabled = true;

    try {
      const id = buatId(jenis + " " + mapel, kelas);
      const data = { nama: mapel, jenis, mapel, kelas, sumber: "drive", file, guruNama };

      await db.doc(KOLEKSI_PAKET + "/" + id).set({ ...data, dibuat: stamp() });

      paket.unshift({ id, ...data, dibuat: Date.now() });
      gambarDaftar();

      $("bsLink").value = "";
      $("bsMapel").value = "";
      $("bsKelas").value = "";
      $("bsJenis").value = "SAS";
      formTerbuka = false;
      $("bsForm").style.display = "none";
      toast("Paket soal berhasil disimpan.");
    } catch (e) {
      console.error(e);
      tampilError("Gagal menyimpan paket: " + (e.message || e.code || "Kesalahan Firestore"));
    } finally {
      tombol.disabled = false;
    }
  }

  /* ---------- halaman ---------- */

  return function rBankSoal() {
    pasangGaya();

    let nama = "";
    try { nama = localStorage.getItem(KUNCI_NAMA) || ""; } catch {}

    $("view").innerHTML = `
      <div class="card">
        <p class="t">Bank Soal</p>
        <div class="bs-row">
          <input id="bsGuru" class="bs-in" type="text" autocomplete="off"
                 placeholder="Ketik nama guru" value="${esc(nama)}">
          <button class="bs-btn" id="bsTambah">+ Tambah Soal</button>
        </div>
        <p class="msg" style="margin:10px 0 0">Daftar di bawah hanya menampilkan paket soal dengan nama guru di atas.</p>
      </div>

      <div class="card" id="bsForm" style="display:${formTerbuka ? "block" : "none"}">
        <p class="t">Tambah paket soal</p>
        <p class="msg" style="margin:0 0 4px">
          Soal diambil dari dokumen DOCX di Google Drive (akses: siapa saja yang memiliki link).
          Tulis soal memakai templat Word, lengkap dengan baris <b>Kunci: X</b> di bawah tiap soal.
        </p>

        <label class="bs-lbl" for="bsLink">Link Google Drive</label>
        <input id="bsLink" class="bs-in" style="width:100%" type="text" autocomplete="off"
               placeholder="https://drive.google.com/file/d/ID/view">

        <label class="bs-lbl" for="bsJenis">Jenis ujian</label>
        <select id="bsJenis" class="bs-in" style="width:100%">
          ${DAFTAR_JENIS.map(([k, t]) => `<option value="${esc(k)}">${esc(t)}</option>`).join("")}
        </select>

        <label class="bs-lbl" for="bsMapel">Nama mapel</label>
        <input id="bsMapel" class="bs-in" style="width:100%" type="text" autocomplete="off"
               list="bsMapelList" placeholder="Contoh: Matematika">
        <datalist id="bsMapelList">
          ${daftarMapel.map(m => `<option value="${esc(m)}"></option>`).join("")}
        </datalist>

        <label class="bs-lbl" for="bsKelas">Kelas</label>
        <select id="bsKelas" class="bs-in" style="width:100%">
          <option value="">Pilih kelas</option>
          ${TINGKAT.map(t => `
            <option value="${t}">Kelas ${t} (semua kelas)</option>
            ${ROMBEL.map(r => `<option value="${t} ${r}">Kelas ${t} ${r}</option>`).join("")}
          `).join("")}
        </select>

        <p id="bsErr" class="err" style="display:none;margin:12px 0 0"></p>

        <div class="bs-row" style="margin-top:16px">
          <button class="bs-btn" id="bsSimpan">Simpan paket soal</button>
          <button class="bs-btn" id="bsBatal">Batal</button>
        </div>
      </div>

      <div id="bsDaftar"></div>`;

    const guru = $("bsGuru");
    guru.addEventListener("input", () => {
      try { localStorage.setItem(KUNCI_NAMA, formatNama(guru.value)); } catch {}
      gambarDaftar();
    });
    guru.addEventListener("blur", () => { guru.value = formatNama(guru.value); });

    $("bsTambah").onclick = () => {
      formTerbuka = !formTerbuka;
      $("bsForm").style.display = formTerbuka ? "block" : "none";
      if (formTerbuka) $("bsLink").focus();
    };
    $("bsBatal").onclick = () => {
      formTerbuka = false;
      $("bsForm").style.display = "none";
      tampilError("");
    };
    $("bsSimpan").onclick = simpan;

    gambarDaftar();
    muat();   // hanya membaca Firestore sekali
  };
}