// js/siswa.js : skrip halaman Ketuntasan Belajar siswa (versi hemat kuota Firestore)
// Nilai diambil dari koleksi "rekap" (disimpan guru lewat menu Rekap Nilai).
// Perubahan utama: tidak ada lagi onSnapshot ke seluruh koleksi.
//  - sagu_siswa : dibaca sekali, di-cache 6 jam
//  - pengaturan : dibaca sekali, di-cache 1 jam
//  - rekap      : hanya milik 1 siswa (where) saat siswa dipilih
//  - remedial   : hanya dokumen untuk mapel yang belum tuntas
import { db } from "./firebase.js";

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const keyS = s => String(s.nis || s.nama || "");
const safeUrl = u => /^https?:\/\//i.test((u || "").trim()) ? u.trim() : "";
const fmt = v => v == null ? "–" : (Math.round(v * 10) / 10).toString();

let siswa = [], rekap = [], cfg = {}, hasilRem = {}, cur = null, rows = [], all = false, sel = 0;
let ok = false;          // true setelah daftar siswa & pengaturan termuat
let tAkhir = 0;          // waktu terakhir remedial diperbarui
const siap = () => ok;
const badge = t => `<span class="badge ${t ? "ok" : "no"}">${t ? "Tuntas" : "Belum Tuntas"}</span>`;
const idRem = (s, mp) => [s.kelas, mp, keyS(s)].map(encodeURIComponent).join("|");

// Cache sederhana di localStorage (ttl dalam milidetik)
async function cached(key, ttl, fetcher) {
  try {
    const c = JSON.parse(localStorage.getItem(key) || "null");
    if (c && Date.now() - c.t < ttl) return c.v;
  } catch {}
  const v = await fetcher();
  try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), v })); } catch {}
  return v;
}


// Baca satu dokumen. Memakai db.doc().get bila ada; bila firebase.js di server masih versi lama
// (tanpa get), pakai Firestore modular langsung dari instance yang sama.
async function bacaDoc(path) {
  const r = db.doc(path);
  if (typeof r.get === "function") return r.get();
  const [{ default: app }, { getFirestore, doc, getDoc }] = await Promise.all([
    import("./firebase.js"),
    import("https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js")
  ]);
  return getDoc(doc(getFirestore(app), ...path.split("/")));
}

function link(mp) {
  const f = cfg.soal?.[cur.kelas + "|" + mp];
  if (!f) return safeUrl(cfg.mapel?.[mp]) || safeUrl(cfg.umum);
  const u = new URL("soal-soal/" + encodeURIComponent(f), location.href);
  u.searchParams.set("r", idRem(cur, mp));
  if (cur.studentId) u.searchParams.set("sid", cur.studentId);
  return u.href;
}
const tombol = mp => `<a class="btn" href="${esc(link(mp))}" target="_blank" rel="noopener">📝 Kerjakan Remedial</a>`;
// Remedial hanya sekali: setelah nilai tercatat, tombol diganti keterangan
function aksi(mp) {
  const x = hasilRem[idRem(cur, mp)]?.nilai;
  if (x != null) return `<span class="dis">Nilai remedial: ${esc(x)}. Hubungi guru jika perlu mengulang.</span>`;
  return link(mp) ? tombol(mp) : '<span class="dis">Soal remedial belum dipilih guru. Hubungi guru mata pelajaran.</span>';
}

// Susun daftar mapel siswa dari rekap yang disimpan guru.
// Nilai remedial (bila sudah dikerjakan) ikut dihitung: menaikkan nilai akhir paling tinggi sebesar KKTP.
function susun(s) {
  return rekap
    .filter(d => d.kelas === s.kelas && keyS(d) === keyS(s))
    .map(d => {
      const k = Number(d.kktp) || Number(cfg.kktp) || 75;
      const asli = d.asli ?? d.akhir;
      const x = hasilRem[idRem(s, d.mapel)]?.nilai ?? d.remedial ?? null;
      const rem = asli != null && asli < k ? x : null;
      const akhir = rem != null ? Math.max(asli, Math.min(rem, k)) : asli;
      return { mp: d.mapel, formatif: d.formatif, sumatif: d.sumatif, ujian: d.ujian, praktik: d.praktik, rem, akhir, k };
    })
    .filter(r => r.akhir != null)
    .sort((a, b) => String(a.mp).localeCompare(String(b.mp), "id"));
}

// Rincian: hanya komponen yang ada nilainya. Remedial muncul bila sudah dikerjakan.
function rincian(r) {
  return [
    ["Rata Formatif", r.formatif],
    ["Rata Sumatif", r.sumatif],
    ["Rata Ujian", r.ujian],
    ["Rata Praktik", r.praktik],
    ["Remedial", r.rem]
  ].filter(([, v]) => v != null);
}

function load(s) {
  if (!cur || keyS(cur) !== keyS(s)) { all = false; sel = -1; }
  cur = s;
  rows = susun(s);
  const t = rows.filter(r => r.akhir >= r.k).length, b = rows.length - t, p = rows.length ? Math.round(t / rows.length * 100) : 0;
  const d = new Date(), y = d.getFullYear() - (d.getMonth() >= 6 ? 0 : 1), th = y + "/" + (y + 1);
  $("ini").textContent = String(s.nama || "?").trim().charAt(0).toUpperCase();
  $("nama").textContent = s.nama || "";
  $("nis").textContent = "NIS : " + (s.nis || "–");
  $("kelas").textContent = "Kelas : " + (s.kelas || "–");
  $("thn").textContent = "Tahun Pelajaran : " + th;
  $("ft").textContent = "Tahun Pelajaran " + th;
  $("tot").textContent = rows.length; $("tun").textContent = t; $("bel").textContent = b;
  $("pct").textContent = $("rp").textContent = p + "%";
  $("ring").style.background = rows.length ? `conic-gradient(var(--ok) 0 ${p}%,var(--bad) ${p}% 100%)` : "#dfe7f3";
  $("lt").innerHTML = `Tuntas<br>(${t} Mapel)`;
  $("lb").innerHTML = `Belum Tuntas<br>(${b} Mapel)`;
  $("tipx").textContent = !rows.length ? "Belum ada nilai yang masuk." : b ? "Tingkatkan lagi pada mata pelajaran yang belum tuntas." : "Hebat! Semua mata pelajaran sudah tuntas.";
  if (!rows[sel]) sel = Math.max(0, rows.findIndex(r => r.akhir < r.k));
  $("hasil").hidden = false;
  tabel(); komp(); remedial();
}

function tabel() {
  $("tb").innerHTML = rows.map((r, i) => !all && i > 4 ? "" :
    `<tr><td>${i + 1}</td><td>${esc(r.mp)}</td><td>${Math.round(r.akhir)}</td><td>${r.k}</td><td>${badge(r.akhir >= r.k)}</td><td><button class="det" type="button" data-i="${i}">Detail</button></td></tr>`).join("")
    || '<tr><td colspan="6" class="empty">Belum ada nilai.</td></tr>';
  $("more").hidden = rows.length <= 5;
  $("more").textContent = all ? "Tampilkan lebih sedikit ↑" : `Lihat Semua Mata Pelajaran (${rows.length}) →`;
}

// Hanya Nilai Akhir yang dibandingkan dengan KKTP; komponen lain ditampilkan sebagai informasi.
function komp() {
  const r = rows[sel];
  $("kh").textContent = "🎯 Rincian Komponen Nilai" + (r ? " – " + r.mp : "");
  if (!r) {
    $("kb").innerHTML = '<tr><td colspan="5" class="empty">Belum ada nilai.</td></tr>';
    return;
  }
  const baris = rincian(r).map(([label, v]) => [label, fmt(v), "–", "–"]);
  baris.push(["<b>Nilai Akhir</b>", `<b>${Math.round(r.akhir)}</b>`, r.k, badge(r.akhir >= r.k)]);
  $("kb").innerHTML = baris.map(([label, v, k, status], i) =>
    `<tr><td>${i + 1}</td><td>${label}</td><td>${v}</td><td>${k}</td><td>${status}</td></tr>`).join("");
}

// Semua mapel yang belum tuntas mendapat kotak dan tombolnya sendiri
function remedial() {
  $("remb").innerHTML = rows.filter(r => r.akhir < r.k).map(r =>
    `<div class="rem"><dl><dt>Mata Pelajaran</dt><dd>: ${esc(r.mp)}</dd><dt>Nilai Akhir</dt><dd>: ${Math.round(r.akhir)} | KKTP : ${r.k}</dd><dt>Status</dt><dd>: <b style="color:var(--bad)">Perlu Remedial</b></dd></dl>${aksi(r.mp)}</div>`
  ).join("") || `<div class="empty">${rows.length ? "🎉 Tidak ada mata pelajaran yang perlu remedial." : "Belum ada nilai."}</div>`;
}

// ---------- Pengambilan data (hemat reads) ----------

// Nilai & remedial hanya diambil untuk satu siswa
async function ambil(s) {
  const f = s.nis ? "nis" : "nama", v = s.nis || s.nama;
  rekap = (await db.collection("rekap").where(f, "==", v).get()).docs.map(x => x.data());
  await ambilRem(s);
}

// Hanya cek dokumen remedial untuk mapel yang belum tuntas
async function ambilRem(s) {
  const ids = rekap
    .filter(d => {
      const asli = d.asli ?? d.akhir;
      return d.kelas === s.kelas && asli != null && asli < (Number(d.kktp) || Number(cfg.kktp) || 75);
    })
    .map(d => idRem(s, d.mapel));
  const docs = await Promise.all(ids.map(id => bacaDoc("remedial/" + id)));
  hasilRem = {};
  docs.forEach(d => { if (d.exists()) hasilRem[d.id] = d.data(); });
}

async function pilih(s) {
  $("sug").hidden = true;
  $("msg").textContent = "Memuat nilai…";
  try {
    await ambil(s);
    $("msg").textContent = "";
    tAkhir = Date.now();
    load(s);
    $("hasil").scrollIntoView({ behavior: "smooth" });
  } catch (e) {
    $("msg").textContent = "Gagal memuat nilai: " + e.message;
  }
}

// ---------- Event ----------

$("f").addEventListener("submit", e => {
  e.preventDefault();
  $("sug").hidden = true;
  const q = $("q").value.trim().toLowerCase();
  if (!siap()) return void ($("msg").textContent = "Data masih dimuat, coba lagi sebentar.");
  if (!q) return void ($("msg").textContent = "Ketik NIS atau nama terlebih dahulu.");
  let r = siswa.filter(s => String(s.nis || "").toLowerCase() === q);
  if (!r.length && q.length >= 3) r = siswa.filter(s => String(s.nama || "").toLowerCase().includes(q));
  if (!r.length) return void ($("msg").textContent = "Data tidak ditemukan. Periksa NIS atau ejaan nama, lalu coba lagi.");
  if (r.length === 1) return void pilih(r[0]);
  $("msg").textContent = r.length + " siswa ditemukan, pilih salah satu:";
  $("sug").hidden = false;
  $("sug").replaceChildren(...r.slice(0, 20).map(s => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = `${s.nama} – Kelas ${s.kelas || "–"}`;
    b.onclick = () => pilih(s);
    return b;
  }));
});
$("more").onclick = () => { all = !all; tabel(); };
$("cl").onclick = () => $("dlg").close();
$("tb").addEventListener("click", e => {
  const btn = e.target.closest(".det");
  if (!btn) return;
  sel = +btn.dataset.i;
  const r = rows[sel], t = r.akhir >= r.k;
  komp();
  $("dt").textContent = r.mp;
  $("db").innerHTML = `<p>Siswa: <b>${esc(cur.nama)}</b></p><p>Nilai akhir: <b>${Math.round(r.akhir)}</b> (KKTP ${r.k})</p><p>Status: ${badge(t)}</p>` +
    (t ? "<p>Pertahankan prestasimu.</p>" : `<p>Kurang ${Math.ceil(r.k - r.akhir)} poin dari KKTP.</p><p>${aksi(r.mp)}</p>`);
  $("dlg").showModal();
});

// Setelah siswa kembali dari tab soal remedial, perbarui nilai remedialnya (maks. 1x per 30 detik)
document.addEventListener("visibilitychange", async () => {
  if (document.hidden || !cur || Date.now() - tAkhir < 30000) return;
  tAkhir = Date.now();
  try { await ambilRem(cur); load(cur); } catch {}
});

// ---------- Muat awal: daftar siswa & pengaturan (sekali, dengan cache) ----------
(async function init() {
  $("msg").textContent = "Memuat data…";
  try {
    [siswa, cfg] = await Promise.all([
      cached("c_siswa", 60 * 1000, async () =>
        (await db.collection("sagu_siswa").get()).docs.map(x => {
          const d = x.data();
          return { nis: d.nis, nama: d.nama, kelas: d.kelas };
        })),
      cached("c_cfg", 3600e3, async () => {
        const d = await bacaDoc("pengaturan/remedial");
        return d.exists() ? d.data() : {};
      })
    ]);
    ok = true;
    $("msg").textContent = "";
  } catch (e) {
    $("msg").textContent = "Gagal memuat data: " + e.message;
  }
})();