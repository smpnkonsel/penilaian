// js/siswa.js : skrip halaman Ketuntasan Belajar siswa (versi hemat kuota Firestore)
// Nilai diambil dari koleksi "rekap" (disimpan guru lewat menu Rekap Nilai).
//  - sagu_siswa : dibaca sekali, di-cache 6 jam
//  - pengaturan : dibaca sekali, di-cache 1 jam
//  - rekap      : hanya milik 1 siswa (where + limit) saat siswa dipilih
//  - remedial   : hanya dokumen untuk mapel yang belum tuntas
//
// ATURAN REMEDIAL
//  - Maksimal 3 kesempatan. Yang dipakai adalah hasil TERBAIK.
//  - Nilai akhir baru = min(KKTP, nilai awal + (skor/jumlah soal) x 50)
//  - Siswa yang mencapai target tepat mendapat nilai akhir = KKTP.
//  - Bila 3 kesempatan habis dan belum mencapai target: tetap Belum Tuntas.
import "./firebase.js"; // hanya untuk menginisialisasi app Firebase
import { naik, targetRemedial } from "./target.js";
import { getApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getFirestore, collection, doc, getDoc, getDocs, query, where, limit
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const fdb = getFirestore(getApp());

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const keyS = s => String(s.nis || s.nama || "");
const safeUrl = u => /^https?:\/\//i.test((u || "").trim()) ? u.trim() : "";
const fmt = v => v == null ? "–" : (Math.round(v * 10) / 10).toString();

const MAKS_REMEDIAL = 3;   // jumlah kesempatan remedial
const r2 = v => Math.round(v * 100) / 100;

// Jumlah percobaan yang sudah tercatat (dokumen lama tanpa "percobaan" dihitung 1)
const percobaan = h => !h ? 0 : (Number(h.percobaan) || (h.nilai != null ? 1 : 0));

// Hasil remedial terbaik dalam bentuk pecahan 0-1
const fracRem = h => !h ? null
  : h.skor != null && h.jumlahSoal ? h.skor / h.jumlahSoal
  : h.nilai != null ? h.nilai / 100 : null;

// Nilai akhir yang ditampilkan: bila di bawah KKTP tidak boleh tampil sama dengan KKTP
const tampil = r => {
  const n = Math.round(r.akhir);
  return r.akhir >= r.k ? n : Math.min(n, r.k - 1);
};

let siswa = [], rekap = [], cfg = {}, hasilRem = {}, cur = null, rows = [], all = false, sel = 0;
let ok = false;          // true setelah daftar siswa & pengaturan termuat
let tAkhir = 0;          // waktu terakhir remedial diperbarui
const siap = () => ok;
const badge = t => `<span class="badge ${t ? "ok" : "no"}">${t ? "Tuntas" : "Belum Tuntas"}</span>`;
const idRem = (s, mp) => [s.kelas, mp, keyS(s)].map(encodeURIComponent).join("|");

// Kartu "Perlu Peningkatan Belajar" diganti menjadi "Perlu Remedial"
function gantiJudul() {
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = w.nextNode())) {
    if (n.nodeValue.includes("Perlu Peningkatan Belajar")) {
      n.nodeValue = n.nodeValue.replace("Perlu Peningkatan Belajar", "Perlu Remedial");
    }
  }
}
gantiJudul();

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

// Baca satu dokumen. path berbentuk "koleksi/id"
const bacaDoc = path => getDoc(doc(fdb, ...path.split("/")));

// Alamat halaman pengerjaan remedial (remedial.html + js/kerjakan.js).
// Parameter: r = ID dokumen remedial, n = nama, nis, sid = ID siswa,
// a = nilai awal (sebelum remedial), k = KKTP.
function link(mp) {
  const key = cur.kelas + "|" + mp;
  const ada = cfg.soal?.[key] || cfg.paketSoal?.[key];
  if (!ada) return safeUrl(cfg.mapel?.[mp]) || safeUrl(cfg.umum);
  const u = new URL("remedial.html", location.href);
  u.searchParams.set("r", idRem(cur, mp));
  u.searchParams.set("n", cur.nama || "");
  if (cur.nis) u.searchParams.set("nis", cur.nis);
  if (cur.studentId) u.searchParams.set("sid", cur.studentId);
  const rr = rows.find(x => x.mp === mp);
  if (rr && rr.asli != null) {
    u.searchParams.set("a", rr.asli);
    u.searchParams.set("k", rr.k);
    u.searchParams.set("c", rr.rata.map(v => v ?? "").join(","));
  }
  return u.href;
}

const tombol = (mp, ke) =>
  `<a class="btn" href="${esc(link(mp))}" target="_blank" rel="noopener">${ke > 1 ? "🔁 Ulangi Remedial" : "📝 Kerjakan Remedial"} (kesempatan ${ke} dari ${MAKS_REMEDIAL})</a>`;

// Batas akhir mengerjakan (ms) yang diatur guru; 0 = tanpa batas
const batasMapel = mp => Number(cfg.paketSoal?.[cur.kelas + "|" + mp]?.batas) || 0;
const teksBatas = ms => new Date(ms).toLocaleString("id-ID", {
  day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit"
});

// Tombol remedial / keterangan kesempatan
function aksi(mp) {
  const h = hasilRem[idRem(cur, mp)];
  const p = percobaan(h);
  const r = rows.find(x => x.mp === mp);

  if (p >= MAKS_REMEDIAL) {
    return `<span class="dis">Kesempatan remedial sudah habis (${MAKS_REMEDIAL} dari ${MAKS_REMEDIAL}). Nilai akhir tetap ${r ? tampil(r) : "–"} dan belum tuntas. Hubungi guru jika perlu mengulang.</span>`;
  }
  // Setelah batas akhir lewat, tombol remedial tidak muncul lagi
  const b = batasMapel(mp);
  if (b && Date.now() > b) {
    return `<span class="dis">Batas waktu remedial sudah lewat (${esc(teksBatas(b))}). Hubungi guru jika perlu mengulang.</span>`;
  }

  if (!link(mp)) {
    return '<span class="dis">Soal remedial belum dipilih guru. Hubungi guru mata pelajaran.</span>';
  }
  const info = p
    ? `<span class="dis">Remedial ke-${p} belum mencapai target. Sisa kesempatan: ${MAKS_REMEDIAL - p}.</span><br>`
    : "";
  const batasInfo = b
    ? `<span class="dis">Batas mengerjakan: ${esc(teksBatas(b))}.</span><br>`
    : "";
  return info + batasInfo + tombol(mp, p + 1);
}

// Target poin: tambahan poin nilai akhir yang harus diperoleh agar tuntas (nilai awal -> KKTP).
// Jumlah soal yang harus benar TIDAK dihitung di sini, karena jumlah soal baru diketahui
// saat remedial dijalankan. Angkanya ditampilkan oleh kerjakan.js.
const fmtPoin = v => String(r2(v)).replace(".", ",");

// Tombol di dalam popup Detail (tanpa teks keterangan tambahan)
function aksiTombol(mp) {
  const p = percobaan(hasilRem[idRem(cur, mp)]);
  const b = batasMapel(mp);
  if (p >= MAKS_REMEDIAL) {
    return '<span class="dis">Kesempatan remedial sudah habis. Hubungi guru jika perlu mengulang.</span>';
  }
  if (b && Date.now() > b) {
    return '<span class="dis">Batas waktu remedial sudah lewat. Hubungi guru jika perlu mengulang.</span>';
  }
  if (!link(mp)) {
    return '<span class="dis">Soal remedial belum dipilih guru. Hubungi guru mata pelajaran.</span>';
  }
  return tombol(mp, p + 1);
}

// ---------- Tampilan popup Detail (berbeda dari kartu Perlu Remedial) ----------
const CSS_MODAL = `
.dm{display:grid;gap:16px}
.dm-top{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
.dm-nama{font-weight:600;font-size:15px}
.dm-bar{position:relative;height:12px;border-radius:999px;background:#e6edf7}
.dm-fill{height:100%;border-radius:999px;background:var(--bad,#dc2626);transition:width .6s ease}
.dm-fill.ok{background:var(--ok,#16a34a)}
.dm-mark{position:absolute;top:-5px;width:3px;height:22px;border-radius:2px;background:#0b2a5b}
.dm-skala{display:flex;justify-content:space-between;margin-top:8px;font-size:13px;color:#64748b}
.dm-skala b{color:#0b2a5b;font-size:15px}
.dm-box{display:flex;align-items:center;gap:14px;padding:14px 16px;border-radius:16px;border:1px solid}
.dm-box b{display:block;font-size:14px}
.dm-box small{display:block;margin-top:2px;font-size:12.5px;line-height:1.45;color:#475569}
.dm-box.target{background:#eff6ff;border-color:#bfdbfe}
.dm-box.ok{background:#ecfdf3;border-color:#a7f3d0}
.dm-box.warn{background:#fff7ed;border-color:#fed7aa}
.dm-angka{flex:none;min-width:72px;text-align:center;padding:8px 10px;border-radius:12px;background:#1d4ed8;color:#fff;font-size:24px;font-weight:700;line-height:1}
.dm-ic{font-size:26px;line-height:1}
.dm-baris{display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:13px;color:#64748b;padding:2px 2px}
.dm-baris>span:last-child{color:#0f172a;font-weight:600;text-align:right}
.dm-dots{display:inline-flex;align-items:center;gap:6px}
.dm-dots small{margin-left:4px;font-weight:500;color:#64748b}
.dm-dot{width:12px;height:12px;border-radius:50%;background:#dbe3ef;display:inline-block}
.dm-dot.pakai{background:#0b2a5b}
.dm-lewat{color:var(--bad,#dc2626)!important}
.dm-aksi{display:flex;flex-wrap:wrap;gap:8px;margin-top:2px}
`;
document.head.appendChild(Object.assign(document.createElement("style"), { textContent: CSS_MODAL }));

function modalHTML(r) {
  const t = r.akhir >= r.k;
  const pct = Math.max(0, Math.min(100, r.akhir));
  const kpct = Math.max(0, Math.min(100, r.k));
  const p = percobaan(hasilRem[idRem(cur, r.mp)]);
  const b = batasMapel(r.mp);
  const minimal = t ? null : targetRemedial(r.rata, r.asli, r.k);

  let kotak;
  if (t) {
    kotak = `<div class="dm-box ok"><span class="dm-ic">🎉</span><div><b>Sudah tuntas</b><small>Pertahankan prestasimu.</small></div></div>`;
  } else if (minimal == null) {
    kotak = `<div class="dm-box warn"><span class="dm-ic">⚠️</span><div><b>Target belum bisa dihitung</b><small>Hubungi gurumu.</small></div></div>`;
  } else {
    const terbaik = p && r.rem != null ? `<small>Nilai remedial terbaikmu: ${r.rem}.</small>` : "";
    kotak = `<div class="dm-box target"><span class="dm-angka">${minimal}</span><div><b>Target nilai remedial</b><small>Raih minimal ${minimal} agar nilai akhir mencapai ${r.k}.</small>${terbaik}</div></div>`;
  }

  let bawah = "";
  if (!t) {
    const dots = Array.from({ length: MAKS_REMEDIAL }, (_, i) =>
      `<i class="dm-dot ${i < p ? "pakai" : ""}"></i>`).join("");
    bawah = `<div class="dm-baris"><span>Kesempatan remedial</span><span class="dm-dots">${dots}<small>${p} dari ${MAKS_REMEDIAL} terpakai</small></span></div>`;
    if (b) {
      const lewat = Date.now() > b;
      bawah += `<div class="dm-baris"><span>Batas mengerjakan</span><span class="${lewat ? "dm-lewat" : ""}">${esc(teksBatas(b))}${lewat ? " (lewat)" : ""}</span></div>`;
    }
    bawah += `<div class="dm-aksi">${aksiTombol(r.mp)}</div>`;
  }

  return `<div class="dm">
    <div class="dm-top"><span class="dm-nama">${esc(cur.nama)}</span>${badge(t)}</div>
    <div>
      <div class="dm-bar"><div class="dm-fill ${t ? "ok" : ""}" style="width:${pct}%"></div><span class="dm-mark" style="left:calc(${kpct}% - 1px)"></span></div>
      <div class="dm-skala"><span>Nilai akhir <b>${tampil(r)}</b></span><span>KKTP <b>${r.k}</b></span></div>
    </div>
    ${kotak}
    ${bawah}
  </div>`;
}

// Susun daftar mapel siswa dari rekap yang disimpan guru.
// Nilai remedial terbaik (bila ada) menambah nilai akhir, paling tinggi sebesar KKTP.
function susun(s) {
  return rekap
    .filter(d => d.kelas === s.kelas && keyS(d) === keyS(s))
    .map(d => {
      const k = Number(d.kktp) || Number(cfg.kktp) || 75;
      const asli = d.asli ?? d.akhir;
      const h = hasilRem[idRem(s, d.mapel)];
      const rata = [d.formatif, d.sumatif, d.ujian];
      const frac = fracRem(h);
      const t = asli != null && asli < k && frac != null ? naik(rata, frac) : null;
      const akhir = t != null ? Math.min(k, r2(asli + t)) : asli;
      return {
        mp: d.mapel, formatif: d.formatif, sumatif: d.sumatif, ujian: d.ujian, praktik: d.praktik,
        rem: h?.nilai ?? null, tambah: t, asli, akhir, k, rata
      };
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
    ["Remedial (terbaik)", r.rem]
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
  $("tipx").textContent = !rows.length ? "Belum ada nilai yang masuk." : b ? "Ikuti remedial pada mata pelajaran yang belum tuntas." : "Hebat! Semua mata pelajaran sudah tuntas.";
  if (!rows[sel]) sel = Math.max(0, rows.findIndex(r => r.akhir < r.k));
  $("hasil").hidden = false;
  tabel(); komp(); remedial();
  gantiJudul();
}

function tabel() {
  $("tb").innerHTML = rows.map((r, i) => !all && i > 4 ? "" :
    `<tr><td>${i + 1}</td><td>${esc(r.mp)}</td><td>${tampil(r)}</td><td>${r.k}</td><td>${badge(r.akhir >= r.k)}</td><td><button class="det" type="button" data-i="${i}">Detail</button></td></tr>`).join("")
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
  baris.push(["<b>Nilai Akhir</b>", `<b>${tampil(r)}</b>`, r.k, badge(r.akhir >= r.k)]);
  $("kb").innerHTML = baris.map(([label, v, k, status], i) =>
    `<tr><td>${i + 1}</td><td>${label}</td><td>${v}</td><td>${k}</td><td>${status}</td></tr>`).join("");
}

// Semua mapel yang belum tuntas mendapat kotak dan tombolnya sendiri
function remedial() {
  $("remb").innerHTML = rows.filter(r => r.akhir < r.k).map(r =>
    `<div class="rem"><dl><dt>Mata Pelajaran</dt><dd>: ${esc(r.mp)}</dd><dt>Nilai Akhir</dt><dd>: ${tampil(r)} | KKTP : ${r.k}</dd><dt>Status</dt><dd>: <b style="color:var(--bad)">Perlu Remedial</b></dd></dl>${aksi(r.mp)}</div>`
  ).join("") || `<div class="empty">${rows.length ? "🎉 Tidak ada mata pelajaran yang perlu remedial." : "Belum ada nilai."}</div>`;
}

// ---------- Pengambilan data (hemat reads) ----------

// Nilai & remedial hanya diambil untuk satu siswa.
// limit(100) wajib: rules Firestore hanya mengizinkan list bila limit <= 100.
async function ambil(s) {
  const f = s.nis ? "nis" : "nama", v = s.nis || s.nama;
  const snap = await getDocs(query(collection(fdb, "rekap"), where(f, "==", v), limit(100)));
  rekap = snap.docs.map(x => x.data());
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
  const r = rows[sel];
  komp();
  $("dt").textContent = r.mp;
  $("db").innerHTML = modalHTML(r);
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
      // Kunci cache v2: daftar lama tidak punya studentId, jadi harus dibuang
      cached("c_siswa_v2", 6 * 3600e3, async () =>
        (await getDocs(collection(fdb, "sagu_siswa"))).docs.map(x => {
          const d = x.data();
          return { studentId: d.studentId || x.id, nis: d.nis, nama: d.nama, kelas: d.kelas };
        })),
      cached("c_cfg", 600e3, async () => {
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