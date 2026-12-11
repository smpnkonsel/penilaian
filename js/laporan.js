/* =====================================================================
   Modul Laporan: Rekap Nilai, Nilai Akhir, Ketuntasan (+ hasil remedial)
   Dipakai oleh app.js:  const laporan = buatLaporan({ ...helper });

   Semua perhitungan ada di sini. Input Nilai hanya menyimpan nilai mentah.
   Hasil perhitungan disimpan ke koleksi "rekap" (tombol Simpan Rekap di
   menu Rekap Nilai) dan itulah yang dibaca halaman siswa.

   Bobot diatur HANYA di menu Rekap Nilai (per mapel), disimpan di dokumen
   Firestore pengaturan/bobot_nilai_akhir (dibaca 1x per sesi, ditulis hanya
   saat berubah). Menu Nilai Akhir dan Ketuntasan hanya membaca bobot itu.

   ATURAN KOTAK KOSONG: kolom (TG, UH, STS, SAS, Praktik) dianggap ada bila
   minimal satu siswa di kelas/mapel itu memiliki nilainya. Siswa yang
   kotaknya kosong pada kolom yang ada dianggap belum mengumpulkan,
   dan nilainya dihitung 0. Pembagi rata-rata = jumlah seluruh kolom di
   kelompok itu, sama untuk semua siswa.

   Rumus:
     Ujian       = (rata STS&SAS x bobot UjianTulis + Praktik x bobot UjianPraktik)
                   / jumlah bobot yang ada nilainya
                   (tanpa praktik: Ujian = rata-rata STS dan SAS)
     Nilai akhir = (Formatif x bF + Sumatif x bS + Ujian x bU) / jumlah bobot
   ===================================================================== */
import { db } from "./firebase.js";
import { akhirRemedial } from "./target.js";

// Komponen nilai akhir. Ujian = STS, SAS, dan Praktik (bila ada).
const KOMPONEN = [
  { id: "Formatif", label: "Formatif (TG)", bobot: 20 },
  { id: "Sumatif", label: "Sumatif (UH)", bobot: 30 },
  { id: "Ujian", label: "Ujian", bobot: 50 }
];
// Pembagian di dalam Ujian
const BAGIAN_UJIAN = [
  { id: "UjianTulis", label: "STS & SAS (dalam Ujian)", bobot: 70 },
  { id: "UjianPraktik", label: "Praktik (dalam Ujian)", bobot: 30 }
];
const SEMUA_BOBOT = [...KOMPONEN, ...BAGIAN_UJIAN];

const JENIS = ["Formatif", "Sumatif", "STS", "SAS", "Praktik"]; // urutan kolom
// Kelompok untuk perhitungan di dalam komponen
const grup = jenis =>
  jenis === "STS" || jenis === "SAS" ? "UjianTulis" : jenis === "Praktik" ? "Praktik" : jenis;
// Komponen nilai akhir tempat sebuah jenis nilai masuk
const komponen = jenis => (grup(jenis) === "UjianTulis" || jenis === "Praktik" ? "Ujian" : jenis);

const KUNCI_BOBOT = "bobot_nilai_akhir";            // lama (localStorage, global)
const KUNCI_CACHE = "bobot_nilai_akhir_cache";       // cache salinan Firestore
const DOK_BOBOT = "pengaturan/bobot_nilai_akhir";    // Firestore
const CEK_REKAP = ["formatif", "sumatif", "ujian", "praktik", "asli", "remedial", "akhir", "kktp", "rencana"];

const rata = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const tampil = n => (n == null ? "-" : String(Math.round(n * 100) / 100));
const bulat = v => (v == null ? null : Math.round(v * 100) / 100);

function bacaSimpanan(kunci) {
  try {
    return JSON.parse(localStorage.getItem(kunci) || "null") || {};
  } catch (e) {
    return {};
  }
}

const labelKolom = c => c.tp || c.jenis;

// Urutan kolom: Formatif (LM, TG), Sumatif, STS, SAS, Praktik
function urutKolom(a, b) {
  const ja = JENIS.indexOf(a.jenis);
  const jb = JENIS.indexOf(b.jenis);
  return ja - jb || a.tp.localeCompare(b.tp, "id", { numeric: true });
}

export function buatLaporan(ctx) {
  const { $, esc, slug, keyS, toast, st, kelasList } = ctx;

  let hasilRem = {};        // nilai remedial dari Firebase
  let rekapTersimpan = {};  // rekap yang sudah tersimpan di Firebase
  let gambarUlang = null;   // laporan yang terakhir dibuka

  // Bobot per mapel: { [slug mapel]: { Formatif, Sumatif, Ujian, UjianTulis, UjianPraktik } }
  let bobotCache = bacaSimpanan(KUNCI_CACHE);
  let bobotSiap = false;
  let bobotJanji = null;

  const segarkan = () => {
    if ($("lap") && gambarUlang) gambarUlang();
  };

  if (db) {
    db.collection("remedial").onSnapshot(
      s => {
        hasilRem = Object.fromEntries(s.docs.map(d => [d.id, d.data()]));
        segarkan();
      },
      e => toast("Gagal memuat nilai remedial: " + e.message, true)
    );
    db.collection("rekap").onSnapshot(
      s => {
        rekapTersimpan = Object.fromEntries(s.docs.map(d => [d.id, d.data()]));
        segarkan();
      },
      e => toast("Gagal memuat rekap: " + e.message, true)
    );
  }

  /* ---------- bobot (Firestore, dibaca sekali per sesi) ---------- */

  const kunciMapel = () => slug(st.mp).replace(/\./g, "_");

  function muatBobot() {
    if (bobotSiap) return Promise.resolve();
    if (!bobotJanji) {
      bobotJanji = (async () => {
        try {
          if (db) {
            const d = await db.doc(DOK_BOBOT).get(); // 1 read per sesi
            if (d.exists) {
              bobotCache = d.data() || {};
              try { localStorage.setItem(KUNCI_CACHE, JSON.stringify(bobotCache)); } catch (e) {}
            }
          }
        } catch (e) {
          toast("Gagal memuat bobot, memakai salinan di browser: " + e.message, true);
        }
        bobotSiap = true;
      })();
    }
    return bobotJanji;
  }

  async function simpanBobot(baru) {
    const kunci = kunciMapel();
    const lama = bobotCache[kunci] || {};
    // Tulis hanya jika ada yang berubah
    if (SEMUA_BOBOT.every(k => lama[k.id] === baru[k.id])) return;
    bobotCache = { ...bobotCache, [kunci]: baru };
    try { localStorage.setItem(KUNCI_CACHE, JSON.stringify(bobotCache)); } catch (e) {}
    try {
      await db.doc(DOK_BOBOT).set({ [kunci]: baru }, { merge: true });
    } catch (e) {
      toast("Bobot belum tersimpan di database: " + e.message, true);
    }
  }

  // Urutan: bobot mapel ini di Firestore -> bobot lama di browser (Formatif/Sumatif/Ujian) -> bawaan
  const bobot = () => {
    const own = bobotCache[kunciMapel()] || {};
    const lama = bacaSimpanan(KUNCI_BOBOT);
    return Object.fromEntries(
      SEMUA_BOBOT.map(k => [
        k.id,
        own[k.id] ?? (KOMPONEN.some(x => x.id === k.id) ? lama[k.id] : undefined) ?? k.bobot
      ])
    );
  };

  const kktp = () => {
    const x = Number(bacaSimpanan("kolom:" + slug(st.mp) + ":" + slug(st.kl)).kktp ?? 75);
    return Number.isFinite(x) ? x : 75;
  };

  // ID dokumen sama dengan ID remedial: kelas|mapel|nis
  const idDoc = s => [st.kl, st.mp, keyS(s)].map(encodeURIComponent).join("|");
  const idDocLama = s => [st.kl, st.mp, String(s.nis || s.nama || "")].map(encodeURIComponent).join("|");
  const idRekap = s => rekapTersimpan[idDoc(s)] ? idDoc(s) : (rekapTersimpan[idDocLama(s)] ? idDocLama(s) : idDoc(s));

  /* ---------- perhitungan ---------- */

  function hitung() {
    const sis = ctx.siswa().filter(s => s.kelas === st.kl);
    const recs = ctx.nilai().filter(
      n => n.kelas === st.kl && n.mapel === st.mp && typeof n.nilai === "number"
    );

    const idx = new Map();
    const kolomMap = new Map();
    let asing = 0;
    recs.forEach(n => {
      if (!JENIS.includes(n.jenis)) return void asing++;
      const kol = n.jenis + "|" + (n.tp || "");
      kolomMap.set(kol, { kunci: kol, jenis: n.jenis, tp: String(n.tp || "") });
      idx.set(kol + "|" + keyS(n), n.nilai);
      if (n.nis || n.nama) idx.set(kol + "|" + String(n.nis || n.nama), n.nilai);
    });
    const kolom = [...kolomMap.values()].sort(urutKolom);
    const adaPraktik = kolom.some(c => c.jenis === "Praktik");

    const ambil = (c, s) => {
      const v = idx.get(c.kunci + "|" + keyS(s)) ?? idx.get(c.kunci + "|" + String(s.nis || s.nama || ""));
      if (v !== undefined || !s.nis) return v ?? null;
      // Nilai yang disimpan saat siswa belum punya NIS tercatat atas namanya
      if (sis.some(x => !x.nis && x.nama === s.nama)) return null;
      return idx.get(c.kunci + "|" + s.nama) ?? null;
    };

    const w = bobot();
    const kk = kktp();

    // Bobot sebuah kolom nilai (0 = tidak dihitung)
    const bobotKolom = jenis => {
      const g = grup(jenis);
      if (g === "Formatif" || g === "Sumatif") return w[g];
      return w.Ujian && (g === "UjianTulis" ? w.UjianTulis : w.UjianPraktik);
    };

    const baris = sis.map(s => {
      const sel = kolom.map(c => ambil(c, s));

      const rinci = sel => {
      // Rata-rata satu kelompok kolom: kotak kosong dihitung 0 (belum dikumpulkan).
      // Pembagi = jumlah seluruh kolom di kelompok itu. Bila kelompok tidak punya
      // kolom sama sekali, hasilnya null (komponen tidak dihitung).
      const rataGrup = g =>
        rata(sel.filter((v, i) => grup(kolom[i].jenis) === g).map(v => v ?? 0));

      const per = {
        Formatif: rataGrup("Formatif"),
        Sumatif: rataGrup("Sumatif"),
        UjianTulis: rataGrup("UjianTulis"),
        Praktik: rataGrup("Praktik")
      };

      // Ujian = STS&SAS (70) + Praktik (30); bagian yang tidak punya kolom tidak dihitung,
      // sehingga tanpa praktik Ujian = rata-rata STS dan SAS.
      let ju = 0, tu = 0;
      [["UjianTulis", "UjianTulis"], ["Praktik", "UjianPraktik"]].forEach(([nilai, kunciW]) => {
        if (per[nilai] == null || !w[kunciW]) return;
        ju += per[nilai] * w[kunciW];
        tu += w[kunciW];
      });
      per.Ujian = tu ? ju / tu : null;

      let jumlah = 0, total = 0;
      KOMPONEN.forEach(k => {
        if (per[k.id] == null || !w[k.id]) return;
        jumlah += per[k.id] * w[k.id];
        total += w[k.id];
      });

      return { per, mentah: total ? jumlah / total : null };
      };
      const { per, mentah } = rinci(sel);

      // asli = nilai akhir tanpa remedial; akhir = setelah remedial (bila ada)
      const asli = mentah == null ? null : Math.round(mentah);
      let akhir = asli;

      // Remedial menaikkan nilai akhir, paling tinggi sebesar KKTP
      const h = hasilRem[idDocLama(s)] || hasilRem[idDoc(s)];
      const rem = h?.nilai ?? null;
      akhir = akhirRemedial(asli, [per.Formatif, per.Sumatif, per.Ujian], h, kk);

      // Kolom berbobot yang kosong untuk siswa ini (dihitung 0). Hanya sebagai informasi.
      const kurang = kolom.filter((c, i) => bobotKolom(c.jenis) && sel[i] == null).map(labelKolom);
      const cekStatus = v => (v == null ? "Belum ada nilai" : v >= kk ? "Tuntas" : "Belum tuntas");

      // Rencana isian kotak kosong, dijalankan kerjakan.js bila siswa tuntas
      let rencana = null;
      const kosong = kolom.map((c, i) => i).filter(i =>
        sel[i] == null && ["Formatif", "Sumatif"].includes(kolom[i].jenis));
      if (asli != null && asli < kk && kosong.length) {
        const isi = v => sel.map((x, i) => kosong.includes(i) ? v : x);
        const a0 = rinci(isi(0)).mentah, a1 = rinci(isi(100)).mentah;
        const v = a1 > a0 ? Math.ceil((kk - a0) / (a1 - a0) * 10000) / 100 : 101;
        if (v >= 0 && v <= 100) {
          const p = rinci(isi(v)).per;
          rencana = JSON.stringify({
            nilai: v,
            kotak: kosong.map(i => [kolom[i].jenis, kolom[i].tp]),
            formatif: bulat(p.Formatif),
            sumatif: bulat(p.Sumatif)
          });
        }
      }

      return { s, sel, per, rencana, asli, akhir, rem, kurang, status: cekStatus(akhir), statusAsli: cekStatus(asli) };
    });

    return { kolom, baris, kk, w, asing, adaPraktik };
  }

  /* ---------- simpan rekap untuk halaman siswa ---------- */

  const dataRekap = (b, kk) => ({
    studentId: b.s.studentId || "",
    kelas: st.kl,
    mapel: st.mp,
    nis: b.s.nis || "",
    nama: b.s.nama || "",
    formatif: bulat(b.per.Formatif),
    sumatif: bulat(b.per.Sumatif),
    ujian: bulat(b.per.Ujian),
    praktik: bulat(b.per.Praktik),
    asli: b.asli,
    remedial: b.rem,
    akhir: b.akhir,
    kktp: kk,
    rencana: b.rencana
  });

  function beda(b, kk) {
    const lama = rekapTersimpan[idRekap(b.s)];
    if (b.akhir == null) return !!lama;
    if (!lama) return true;
    const baru = dataRekap(b, kk);
    return CEK_REKAP.some(k => (lama[k] ?? null) !== (baru[k] ?? null));
  }

  async function simpanRekap(baris, kk) {
    const tombol = $("sr");
    tombol.disabled = true;
    tombol.textContent = "Menyimpan…";
    try {
      const tulis = [], hapus = [];
      baris.forEach(b => {
        const id = idRekap(b.s);
        if (b.akhir == null) {
          if (rekapTersimpan[id]) hapus.push(id);
        } else if (beda(b, kk)) {
          tulis.push({ id, data: { ...dataRekap(b, kk), diperbarui: Date.now() } });
        }
      });
      // Satu batch mengurangi jumlah commit dan mencegah rekap parsial per siswa.
      const operasi = [...tulis.map(x => ["set", x.id, x.data]), ...hapus.map(id => ["delete", id])];
      for (let i = 0; i < operasi.length; i += 450) {
        const batch = db.batch();
        operasi.slice(i, i + 450).forEach(([jenis, id, data]) => {
          if (jenis === "set") batch.set("rekap/" + id, data, { merge: true });
          else batch.delete("rekap/" + id);
        });
        await batch.commit();
      }
      // Perbarui cache lokal segera; tidak menunggu snapshot berikutnya.
      tulis.forEach(x => { rekapTersimpan[x.id] = x.data; });
      hapus.forEach(id => { delete rekapTersimpan[id]; });
      toast(`✓ Rekap ${operasi.length} perubahan tersimpan`);
    } catch (e) {
      toast("Gagal menyimpan rekap: " + e.message, true);
      tombol.disabled = false;
      tombol.textContent = "💾 Simpan Rekap";
    }
  }

  /* ---------- tampilan bersama ---------- */

  function kerangka(gambar) {
    const mps = [...new Set([...ctx.daftarMapel, ...ctx.nilai().map(n => n.mapel).filter(Boolean)])];
    const opsi = (daftar, pilih, kosong) =>
      `<option value="">${kosong}</option>` +
      daftar.map(x => `<option ${x === pilih ? "selected" : ""}>${esc(x)}</option>`).join("");

    $("view").innerHTML = `
      <div class="card">
        <div class="g3">
          <div><label>Kelas</label><select id="lk">${opsi(kelasList(), st.kl, "Pilih kelas")}</select></div>
          <div><label>Mata pelajaran</label><select id="lm">${opsi(mps, st.mp, "Pilih mapel")}</select></div>
        </div>
      </div>
      <div id="lap"></div>`;

    const isi = async () => {
      if (!st.kl || !st.mp) {
        $("lap").innerHTML = '<div class="card msg">Pilih kelas dan mata pelajaran.</div>';
        return;
      }
      if (!bobotSiap) {
        $("lap").innerHTML = '<div class="card msg">Memuat bobot…</div>';
        await muatBobot();
        if (!$("lap") || !st.kl || !st.mp) return;
      }
      gambar();
    };
    gambarUlang = isi;

    const ganti = () => {
      st.kl = $("lk").value;
      st.mp = $("lm").value;
      st.konfig = null; // agar Input Nilai memuat ulang pengaturan kolomnya
      isi();
    };
    $("lk").onchange = ganti;
    $("lm").onchange = ganti;
    isi();
  }

  function htmlTabel(kepala, isi) {
    const baris = isi
      .map(r => `<tr>${r.map((v, i) =>
        `<td class="${i === 0 ? "s1" : i === 1 ? "s2" : ""}">${esc(v)}</td>`).join("")}</tr>`)
      .join("");
    return `
      <div class="tw">
        <table>
          <thead><tr>${kepala.map((h, i) =>
            `<th class="${i === 0 ? "s1" : i === 1 ? "s2" : ""}" style="top:0">${esc(h)}</th>`).join("")}</tr></thead>
          <tbody>${baris || `<tr><td colspan="${kepala.length}">Tidak ada data.</td></tr>`}</tbody>
        </table>
      </div>`;
  }

  function unduh(judul, kepala, isi) {
    if (!window.XLSX) return toast("Pembaca Excel belum termuat.", true);
    const angka = v => (v !== "" && v !== "-" && !isNaN(v) ? Number(v) : v);
    const ws = XLSX.utils.aoa_to_sheet([kepala, ...isi.map(r => r.map(angka))]);
    ws["!cols"] = kepala.map((h, i) => ({ wch: i === 1 ? 30 : Math.max(6, h.length + 2) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, judul);
    XLSX.writeFile(wb, `${judul}_${slug(st.kl)}_${slug(st.mp)}.xlsx`);
  }

  function kartu(judul, keterangan, kepala, isi, atas = "") {
    $("lap").innerHTML = `
      ${atas}
      <div class="card">
        <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center">
          <div><b>${esc(judul)}</b><div class="msg" style="margin:0">${esc(keterangan)}</div></div>
          <button class="s" id="un">⬇ Unduh Excel</button>
        </div>
        ${htmlTabel(kepala, isi)}
      </div>`;
    $("un").onclick = () => unduh(judul, kepala, isi);
  }

  // Ringkasan bobot yang sedang dipakai, mis. "Formatif 20 · Sumatif 30 · Ujian 50 (STS & SAS 70 + Praktik 30)"
  const ringkasBobot = (w, adaPraktik) => {
    const bagian = [];
    KOMPONEN.forEach(k => {
      if (!w[k.id]) return;
      let t = `${k.id} ${w[k.id]}`;
      if (k.id === "Ujian") {
        t += adaPraktik && w.UjianPraktik
          ? ` (STS & SAS ${w.UjianTulis} + Praktik ${w.UjianPraktik})`
          : " (STS & SAS)";
      }
      bagian.push(t);
    });
    return bagian.join(" · ") || "belum ada komponen";
  };

  /* ---------- 1) Rekap Nilai (tempat mengatur bobot) ---------- */

  function rRekap() {
    kerangka(() => {
      const { kolom, baris, kk, asing, w, adaPraktik } = hitung();
      const rerata = KOMPONEN.map(k => k.id).filter(id => kolom.some(c => komponen(c.jenis) === id));

      // Kolom: nilai mentah, Rata Formatif / Sumatif / Ujian, Remedial, Nilai Akhir
      const angka = ["No", "Nama Siswa", ...kolom.map(labelKolom), ...rerata.map(j => "Rata " + j)];
      const kepala = [...angka, "Remedial", "Nilai Akhir", "Keterangan"];
      const isi = baris.map((b, i) => [
        String(i + 1), b.s.nama,
        ...b.sel.map(tampil),
        ...rerata.map(j => tampil(b.per[j])),
        tampil(b.rem), tampil(b.akhir), b.status
      ]);

      if (isi.length) {
        const bawah = ["", "Rata-rata kelas"];
        for (let c = 2; c < kepala.length - 1; c++) {
          bawah.push(tampil(rata(isi.filter(r => r[c] !== "-").map(r => Number(r[c])))));
        }
        bawah.push("");
        isi.push(bawah);
      }

      // Input bobot: 3 komponen + (bila ada praktik) pembagian di dalam Ujian
      const inputBobot = [...KOMPONEN, ...(adaPraktik ? BAGIAN_UJIAN : [])];
      const totalBobot = KOMPONEN.reduce((a, k) => a + (Number(w[k.id]) || 0), 0);

      const perlu = baris.filter(b => beda(b, kk)).length;
      const atas = `
        <div class="card">
          <p class="t">Bobot Nilai Akhir · ${esc(st.mp)}</p>
          <div class="g3">
            ${inputBobot.map(k => `<div><label>${k.label}</label>
              <input type="number" min="0" max="100" data-bobot="${k.id}" value="${w[k.id]}"></div>`).join("")}
          </div>
          <p class="msg"><b>Total bobot Formatif + Sumatif + Ujian: ${totalBobot}</b> (tidak harus 100, hasilnya dibagi total bobot).
            ${adaPraktik
              ? "Ujian = STS &amp; SAS dan Praktik sesuai bobot di dalam Ujian."
              : "Mapel ini tidak punya nilai praktik, jadi Ujian = rata-rata STS dan SAS."}
            Bobot berlaku untuk mapel ini di semua kelas. Isi 0 untuk mengabaikan komponen.
            <b>Kotak yang kosong (tanda -) dihitung 0 karena dianggap belum dikumpulkan.</b></p>
        </div>
        <div class="card">
          <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center">
            <div>
              <b>Rekap untuk halaman siswa</b>
              <div class="msg" style="margin:0">${perlu
                ? perlu + " siswa belum diperbarui di database. Tekan Simpan Rekap agar siswa melihat nilai terbaru."
                : "Rekap sudah tersimpan. Siswa melihat nilai yang sama dengan tabel ini."}</div>
            </div>
            <button id="sr" ${perlu ? "" : "disabled"}>💾 Simpan Rekap</button>
          </div>
        </div>`;

      const ket = `${st.mp} · ${st.kl} · ${baris.length} siswa · KKTP ${kk}` +
        (asing ? ` · ${asing} nilai dengan jenis lain tidak ditampilkan` : "");
      kartu("Rekap Nilai", ket, kepala, isi, atas);
      $("sr").onclick = () => simpanRekap(baris, kk);

      $("lap").querySelectorAll("[data-bobot]").forEach(input => {
        input.onchange = async () => {
          const baru = bobot();
          baru[input.dataset.bobot] = Math.max(0, Math.min(100, Number(input.value) || 0));
          await simpanBobot(baru); // menulis ke Firestore hanya bila berbeda
          rRekap();
        };
      });
    });
  }

  /* ---------- 2) Nilai Akhir (tanpa remedial, hanya tampilan) ---------- */

  function rAkhir() {
    kerangka(() => {
      const { kolom, baris, kk, w, adaPraktik } = hitung();
      const dipakai = KOMPONEN.filter(k => kolom.some(c => komponen(c.jenis) === k.id));

      const atas = `
        <div class="card">
          <p class="t">Bobot Nilai Akhir</p>
          <p class="msg" style="margin:0"><b>${esc(ringkasBobot(w, adaPraktik))}</b></p>
          <p class="msg">Bobot hanya ditampilkan di sini. Untuk mengubahnya, buka menu Rekap Nilai.
            Nilai remedial tidak dihitung di sini, hanya muncul di Rekap Nilai.</p>
        </div>`;

      const kepala = ["No", "Nama Siswa", ...dipakai.map(k => "Rata " + k.id), "Nilai Akhir", "Keterangan"];
      const isi = baris.map((b, i) => [
        String(i + 1), b.s.nama,
        ...dipakai.map(k => tampil(b.per[k.id])),
        tampil(b.asli), b.statusAsli
      ]);

      kartu("Nilai Akhir", `${st.mp} · ${st.kl} · KKTP ${kk}`, kepala, isi, atas);
    });
  }

  /* ---------- 3) Ketuntasan ---------- */

  function rTuntas() {
    kerangka(() => {
      const { baris, kk } = hitung();
      const hitungStatus = x => baris.filter(b => b.status === x).length;
      const tuntas = hitungStatus("Tuntas");
      const belum = hitungStatus("Belum tuntas");
      const persen = tuntas + belum ? Math.round((tuntas / (tuntas + belum)) * 100) + "%" : "-";

      const atas = `
        <div class="stats">
          <div><b>${tuntas}</b><span>Tuntas</span></div>
          <div><b>${belum}</b><span>Belum tuntas</span></div>
          <div><b>${hitungStatus("Belum ada nilai")}</b><span>Belum ada nilai</span></div>
          <div><b>${persen}</b><span>Ketuntasan</span></div>
        </div>`;

      const urut = { "Belum tuntas": 0, "Belum ada nilai": 1, "Tuntas": 2 };
      const kepala = ["No", "Nama Siswa", "Remedial", "Nilai Akhir", "Keterangan", "Kotak kosong (dihitung 0)"];
      const isi = [...baris]
        .sort((a, b) => urut[a.status] - urut[b.status])
        .map((b, i) => [String(i + 1), b.s.nama, tampil(b.rem), tampil(b.akhir), b.status, b.kurang.join(", ")]);

      kartu("Ketuntasan", `${st.mp} · ${st.kl} · KKTP ${kk} · kotak kosong dihitung 0`,
        kepala, isi, atas);
    });
  }

  return { rekap: rRekap, akhir: rAkhir, tuntas: rTuntas };
}