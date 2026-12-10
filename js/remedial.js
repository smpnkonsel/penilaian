// ================================================================
// MODUL REMEDIAL
// - Mendeteksi kotak LM/TG dan UH yang KOSONG.
// - Begitu nilai remedial siswa masuk, kotak kosong langsung diisi
//   otomatis (maksimal KKTP). Tidak ada tombol "Terapkan".
// - Kotak yang sudah terisi (termasuk yang di bawah KKTP) tidak diubah.
// - Tidak mengubah STS, SAS, dan Praktik.
// - Daftar siswa mencakup: yang punya kotak kosong, yang sudah punya
//   nilai remedial, dan yang nilai awalnya masih di bawah KKTP.
// - Nilai awal memakai rumus & bobot yang sama dengan Rekap Nilai.
// ================================================================

import { db } from "./firebase.js";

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

const DAFTAR_SOAL = [
  "Ujian matematika kelas 8.html",
  "Ujian matematika kelas 9.html",
  "remedial-informatika 8.html",
  "remedial-informatika 9.html",
];

const linkSoal = f =>
  new URL("soal-soal/" + encodeURIComponent(f), location.href).href;

let siswa = [];
let nilai = [];
let remedial = {};
let atur = {};
let bobotDoc = {};   // isi dokumen pengaturan/bobot_nilai_akhir (dari snapshot yang sama)
let pilihanSoal = null;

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
#viewRemedial .rf button {
  cursor:pointer;
  min-height:36px;
}
#viewRemedial button:disabled {
  opacity:.45;
  cursor:not-allowed;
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
    Soal remedial
    <select id="rSoal"></select>
  </label>

  <button type="button" id="rBagi">
    Bagikan soal
  </button>

  <a id="rLihat" target="_blank" rel="noopener">
    Pratinjau soal
  </a>
</div>

<p id="rInfo" role="status"></p>

<div style="overflow-x:auto">
<table>
  <thead>
    <tr>
      <th>Nama siswa</th>
      <th>Nilai awal</th>
      <th>Nilai remedial</th>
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
  Nilai remedial otomatis mengisi kotak Formatif (LM/TG) dan Sumatif (UH)
  yang masih kosong (maksimal KKTP). Kotak yang sudah terisi tidak diubah.
  STS, SAS, dan Praktik tidak diubah. Siswa yang nilainya masih di bawah KKTP
  tetap ditampilkan, termasuk setelah kotaknya terisi.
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
// PERHITUNGAN NILAI
// ------------------------------------------------

// Rumus sama dengan Rekap Nilai (nilai akhir sebelum remedial):
//   Ujian = (rata STS&SAS x bobot UjianTulis + Praktik x bobot UjianPraktik) / bobot yang ada nilainya
//   Nilai = (Formatif x bF + Sumatif x bS + Ujian x bU) / bobot yang ada nilainya
function nilaiAwal(s, kl, mp) {
  const w = bobotMapel(mp);

  const punya = nilai.filter(n =>
    n.kelas === kl && n.mapel === mp &&
    ((s.studentId && n.studentId === s.studentId) || (s.nis ? (n.nis ? n.nis === s.nis : n.nama === s.nama) : (!n.nis && n.nama === s.nama))) &&
    angka(n.nilai) !== null
  );

  const rataJenis = (...jenis) =>
    avg(punya.filter(n => jenis.includes(n.jenis)).map(n => angka(n.nilai)));

  const gabung = pasangan => {
    let jumlah = 0;
    let total = 0;

    pasangan.forEach(([v, b]) => {
      if (v == null || !b) return;
      jumlah += v * b;
      total += b;
    });

    return total ? jumlah / total : null;
  };

  const ujian = gabung([
    [rataJenis("STS", "SAS"), w.UjianTulis],
    [rataJenis("Praktik"), w.UjianPraktik]
  ]);

  const akhir = gabung([
    [rataJenis("Formatif"), w.Formatif],
    [rataJenis("Sumatif"), w.Sumatif],
    [ujian, w.Ujian]
  ]);

  return akhir == null ? null : Math.round(akhir);
}

// Daftar seluruh kotak LM/TG dan UH.
function daftarKomponen(kl, mp) {
  const konfig = bacaKonfigurasi(kl, mp);
  const hasil = [];

  konfig.lm.forEach((jumlah, i) => {
    for (let t = 1; t <= jumlah; t++) {
      hasil.push({
        jenis: "Formatif",
        tp: `LM ${i + 1} - TG ${t}`
      });
    }
  });

  for (let i = 1; i <= konfig.sumatif; i++) {
    hasil.push({
      jenis: "Sumatif",
      tp: `UH ${i}`
    });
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
    const cocok = punya.filter(n =>
      n.jenis === c.jenis && n.tp === c.tp
    );

    const n = cocok.length ? cocok[cocok.length - 1] : null;

    // Perlu remedial hanya jika kotak belum terisi.
    return !n || n.nilai == null || String(n.nilai).trim() === "";
  });
}

// Nilai akhir yang ditampilkan (remedial dibatasi KKTP).
function hitungAkhir(awal, r) {
  if (r == null || angka(r) === null) return awal;

  const hasil = Math.min(angka(r), kktp());

  return awal == null ? hasil : Math.max(awal, hasil);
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
      const akhir = hitungAkhir(awal, r);

      // belum    = nilai akhir sudah ada dan masih di bawah KKTP
      // menunggu = masih ada kotak kosong dan nilai remedial belum masuk
      // tuntas   = nilai akhir memenuhi KKTP
      let status;
      if (akhir != null && akhir < k) status = "belum";
      else if (target.length > 0 && angka(r) === null) status = "menunggu";
      else status = "tuntas";

      return { s, id, awal, target, r, akhir, status };
    })
    // Tampilkan: ada kotak kosong, sudah punya nilai remedial,
    // atau nilai akhirnya masih di bawah KKTP.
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

  const cocok = DAFTAR_SOAL.filter(f =>
    f.toLowerCase().includes(mp.toLowerCase())
  );

  const pilihan = cocok.length ? cocok : DAFTAR_SOAL;
  const soal = atur.soal?.[kl + "|" + mp] || "";

  $("rSoal").innerHTML =
    '<option value="">Pilih soal</option>' +
    pilihan.map(f =>
      `<option value="${esc(f)}">${esc(f.replace(/\.html$/, ""))}</option>`
    ).join("");

  $("rSoal").value = pilihanSoal ?? soal;

  $("rBagi").disabled = !kl || !mp || !$("rSoal").value;
  $("rLihat").hidden = !$("rSoal").value;
  $("rLihat").href = $("rSoal").value
    ? linkSoal($("rSoal").value)
    : "#";

  $("rSoal").disabled = !kl || !mp;

  const peserta = pesertaSekarang(kl, mp);

  let jumlahKotak = 0;

  $("rTb").innerHTML = peserta.map(d => {
    jumlahKotak += d.target.length;

    const target = d.target.length
      ? d.target.map(c => `<span>${esc(c.tp)}</span>`).join("")
      : "–";

    return `
      <tr>
        <td>${esc(d.s.nama)}</td>
        <td>${bulat(d.awal)}</td>
        <td>${d.r == null ? "–" : esc(d.r)}</td>
        <td><b>${bulat(d.akhir)}</b></td>
        <td class="target">${target}</td>
        <td>${LABEL_STATUS[d.status]}</td>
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

  // Isi otomatis kotak kosong bila nilai remedial sudah masuk.
  terapkanOtomatis();
}

// ------------------------------------------------
// EVENT PILIHAN
// ------------------------------------------------

$("rKl").onchange = $("rMp").onchange = () => {
  pilihanSoal = null;
  $("rMsg").textContent = "";
  render();
};

$("rSoal").onchange = () => {
  pilihanSoal = $("rSoal").value;
  $("rMsg").textContent = "";
  render();
};

// ------------------------------------------------
// BAGIKAN SOAL
// ------------------------------------------------

$("rBagi").onclick = async () => {
  const file = $("rSoal").value;
  const kl = $("rKl").value;
  const mp = $("rMp").value;

  if (!file || !kl || !mp) return;

  try {
    await db.doc("pengaturan/remedial").set({
      soal: { [kl + "|" + mp]: file }
    }, { merge: true });

    pilihanSoal = null;
    $("rMsg").textContent = "Link remedial sudah dibagikan.";
    $("rMsg").className = "msg-success";
  } catch (err) {
    $("rMsg").textContent = "Gagal membagikan: " + err.message;
    $("rMsg").className = "msg-error";
  }

  render();
};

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

    const skor = angka(r.nilai);
    const kl = r.kelas;
    const mp = r.mapel;
    if (skor === null || !kl || !mp) continue;

    const s = siswa.find(x => x.kelas === kl && idDoc(kl, mp, x) === rid);
    if (!s) continue;

    const target = komponenPerluRemedial(s, kl, mp);
    if (!target.length) continue;

    // KKTP harus mengikuti kelas + mapel masing-masing, bukan pilihan dropdown saat ini.
    const hasil = Math.min(skor, kktp(kl, mp));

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
    // Maksimal 450 operasi per batch (batas Firestore 500).
    for (let i = 0; i < perubahan.length; i += 450) {
      const batch = db.batch();

      for (const x of perubahan.slice(i, i + 450)) {
        batch.set(db.collection("nilai").doc(x.id), x.data, { merge: true });
      }

      await batch.commit();
    }

    // Tandai agar tidak diisi ulang jika guru mengosongkan kotak lagi.
    for (let i = 0; i < tandai.length; i += 450) {
      const batch = db.batch();

      for (const rid of tandai.slice(i, i + 450)) {
        batch.set(
          db.collection("remedial").doc(rid),
          { diterapkan: Date.now() },
          { merge: true }
        );
      }

      await batch.commit();
    }

    $("rMsg").textContent =
      `✓ Otomatis mengisi ${perubahan.length} kotak kosong ` +
      `untuk ${jumlahSiswa} siswa.`;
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