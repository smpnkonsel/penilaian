/* =====================================================================
   Modul Data Siswa & Impor Excel/CSV
   Tampilannya ada di css/datasiswa.css.
   Dipakai oleh app.js:  const rSiswa = buatDataSiswa({ ...helper });
   ===================================================================== */

const rapikan = s => String(s ?? "").replace(/\s+/g, " ").trim();

// Tanggal lokal (bukan UTC) dengan format YYYY-MM-DD
const hariIni = () => {
  const d = new Date();
  const dua = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${dua(d.getMonth() + 1)}-${dua(d.getDate())}`;
};

const kunciKelas = k => rapikan(k).toUpperCase().replace(/[.\-_\s]+/g, "");
const kunciNama = (kelas, nama) => kunciKelas(kelas) + "|" + rapikan(nama).toLowerCase();

// Hindari menimpa dokumen siswa lain yang kebetulan ber-ID sama
function idUnik(dasar, terpakai) {
  let id = dasar;
  for (let i = 2; terpakai.has(id); i++) id = dasar + "_" + i;
  return id;
}

export function buatDataSiswa(ctx) {
  const { $, esc, slug, studentId, toast, st, db, stamp, kelasList } = ctx;

  // ID dokumen: NIS bila ada, jika tidak dibuat dari kelas + nama
  const idSiswa = r => r.nis || "tanpa_nis_" + slug(r.kelas + "_" + r.nama);

  /* ---------- data siswa: impor ---------- */

  const SHEET = "Data Siswa";
  const NAMA_TEMPLAT = "Template_Data_Siswa.xlsx";
  const KEPALA_BERKAS = ["NIS/NISN", "Nama lengkap", "Kelas", "L/P"];

  const ALIAS = {
    nis: ["nis/nisn", "nis", "nisn", "no induk"],
    nama: ["nama lengkap", "nama", "nama siswa"],
    kelas: ["kelas", "rombel"],
    jk: ["l/p", "jk", "gender", "jenis kelamin", "kelamin"]
  };
  const URUTAN = ["nis", "nama", "kelas", "jk"];

  const normKepala = s => rapikan(s).toLowerCase().replace(/\s*\/\s*/g, "/");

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

  function bukaModal(html, saatEsc) {
    const el = document.createElement("div");
    el.className = "ds-modal";
    el.innerHTML = `<div class="ds-dialog" role="dialog" aria-modal="true">${html}</div>`;
    el.tabIndex = -1;
    el.onkeydown = e => {
      if (e.key === "Escape") saatEsc();
    };
    document.body.appendChild(el);
    el.focus();
    return { el, tutup: () => el.remove() };
  }

  function konfirmasi(judul, teks, daftar, oke, bahaya) {
    return new Promise(resolve => {
      const jawab = ya => {
        tutup();
        resolve(ya);
      };
      const { el, tutup } = bukaModal(`
        <h3>${esc(judul)}</h3>
        <p>${esc(teks)}</p>
        ${daftar.length
          ? `<div class="ds-rincian">${daftar.slice(0, 12).map(x => `<div>${esc(x)}</div>`).join("")}${daftar.length > 12 ? "<div>…</div>" : ""}</div>`
          : ""}
        <div class="ds-modal-aksi">
          <button type="button" class="ds-btn" data-r="0">Batal</button>
          <button type="button" class="ds-btn ${bahaya ? "ds-bahaya" : "ds-utama"}" data-r="1">${esc(oke)}</button>
        </div>`, () => jawab(false));
      el.onclick = e => {
        const b = e.target.closest("[data-r]");
        if (b) jawab(b.dataset.r === "1");
      };
      el.querySelector('[data-r="0"]').focus();
    });
  }

  function olahBaris(m, petaKelas) {
    let nis = rapikan(m.nis).replace(/\s/g, "").replace(/^'/, "");
    if (/^[-–—]+$/.test(nis)) nis = ""; // tanda "-" = belum punya NIS
    const nama = rapikan(m.nama);
    const km = rapikan(m.kelas);
    const jk = normJk(m.jk);

    if (nis && !/^\d{4,20}$/.test(nis)) return { galat: "NIS/NISN harus angka 4–20 digit, atau - bila belum ada." };
    if (nama.length < 2) return { galat: "Nama lengkap wajib diisi." };
    if (!km) return { galat: "Kelas wajib diisi." };
    if (!jk) return { galat: "L/P harus L atau P." };

    return { rec: { nis, nama, kelas: petaKelas.get(kunciKelas(km)) || km.toUpperCase(), jk } };
  }

  // Pesan impor disimpan di st agar tidak hilang saat halaman dirender ulang.
  function infoImpor(html) {
    st.pesanImpor = html;
    const el = $("pv");
    if (el) el.innerHTML = html;
  }

  async function imporBerkas(f) {
    let tahap = "membaca berkas";

    try {
      const tabel = await bacaTabel(f);
      if (!tabel.length) {
        infoImpor('<span class="err">Berkas kosong.</span>');
        return;
      }

      // Data yang sudah ada di Firestore
      tahap = "membaca data siswa dari Firestore";
      infoImpor("Memeriksa berkas…");
      const snap = await db.collection(ctx.koleksi).get();
      const petaNis = new Map();
      const petaNama = new Map();
      const petaKelas = new Map();
      snap.docs.forEach(d => {
        const x = d.data();
        const nis = rapikan(x.nis ?? (d.id.startsWith("tanpa_nis_") ? "" : d.id)).replace(/\s/g, "");
        const entri = { id: d.id, nis, d: x };
        if (nis) petaNis.set(nis, entri);
        petaNama.set(kunciNama(x.kelas, x.nama), entri);
        if (x.kelas) petaKelas.set(kunciKelas(x.kelas), rapikan(x.kelas));
      });

      // Validasi isi berkas
      tahap = "memeriksa isi berkas";
      const sah = new Map();
      const lewat = [];
      barisKeObjek(tabel).forEach(({ nomor, data }) => {
        const { rec, galat } = olahBaris(data, petaKelas);
        if (galat) lewat.push(`Baris ${nomor}: ${galat}`);
        else sah.set(idSiswa(rec), rec);
      });
      if (!sah.size) {
        infoImpor('<span class="err">Tidak ada baris valid. ' + esc(lewat[0] || "") + "</span>");
        return;
      }

      // Susun daftar tulis: siswa baru, diperbarui, atau tidak berubah
      const antrian = [];
      const sinkronNilai = new Map();
      const perluRekap = [];
      let baru = 0, diperbarui = 0, tetap = 0;
      const terpakai = new Set(snap.docs.map(d => d.id));

      sah.forEach((rec, kunci) => {
        let ada = rec.nis ? petaNis.get(rec.nis) : undefined;
        const isi = { ...rec, studentId: ada?.d?.studentId || studentId() };

        // Cocokkan lewat kelas + nama bila salah satu pihak belum punya NIS
        if (!ada) {
          const mirip = petaNama.get(kunciNama(rec.kelas, rec.nama));
          if (mirip && (!rec.nis || !mirip.nis)) {
            ada = mirip;
            isi.studentId = mirip.d.studentId || isi.studentId;
            delete isi.nama; // nama dipertahankan agar nilai lama tetap terhubung
          }
        }

        if (!ada) {
          const id = idUnik(kunci, terpakai);
          terpakai.add(id);
          antrian.push({ id, data: { ...rec, studentId: studentId() } });
          baru++;
          return;
        }

        if (!isi.nis) delete isi.nis; // jangan hapus NIS yang sudah tersimpan

        const beda = Object.keys(isi).filter(k => String(ada.d[k] ?? "") !== String(isi[k] ?? ""));
        if (!beda.length) {
          tetap++;
          return;
        }

        const perubahan = {};
        beda.forEach(k => (perubahan[k] = isi[k]));

        // Jika identitas berubah, perbarui salinan identitas pada nilai mentah.
        // Kelas nilai lama sengaja tidak dipindah agar riwayat penilaian tetap utuh.
        if (beda.includes("nis") || beda.includes("nama")) {
          perluRekap.push({ lama: ada.d, baru: { ...ada.d, ...isi } });
          const nisLama = rapikan(ada.d.nis || ada.nis || "");
          ctx.nilai().forEach(n => {
            const terkait = (ada.d.studentId && n.studentId === ada.d.studentId) || (nisLama
              ? n.nis === nisLama || (!n.nis && n.nama === ada.d.nama && n.kelas === ada.d.kelas)
              : (!n.nis && n.nama === ada.d.nama && n.kelas === ada.d.kelas));
            if (terkait) sinkronNilai.set(n.id, {
              studentId: ada.d.studentId || isi.studentId,
              nis: isi.nis ?? ada.d.nis ?? "",
              nama: isi.nama ?? ada.d.nama ?? ""
            });
          });
        }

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
        infoImpor(
          `<span class="okc">Tidak ada perubahan: ${tetap} siswa sudah sesuai berkas.</span>` +
          (lewat.length ? ` ${lewat.length} baris dilewati.` : "")
        );
        return;
      }

      infoImpor("");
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

      // Sinkronkan identitas pada dokumen rekap yang terkait saja (query terarah).
      const sinkronRekap = new Map();
      await Promise.all(perluRekap.map(async ({ lama, baru: dataBaru }) => {
        const field = lama.nis ? "nis" : "nama";
        const value = lama.nis || lama.nama;
        if (!value) return;
        const snap = await db.collection("rekap").where(field, "==", value).get();
        snap.docs.forEach(d => {
          const r = d.data();
          if (!lama.nis && r.kelas !== lama.kelas) return;
          const oldKey = String(lama.nis || lama.nama || "");
          const newKey = String(dataBaru.nis || dataBaru.nama || "");
          const id = oldKey === newKey ? d.id : [r.kelas, r.mapel, newKey].map(encodeURIComponent).join("|");
          sinkronRekap.set(id, { ...r, studentId: dataBaru.studentId || lama.studentId || "", nis: dataBaru.nis || "", nama: dataBaru.nama || "" });
        });
      }));

      // Simpan data siswa, identitas nilai, dan rekap dalam batch.
      // Skor tidak ditulis ulang; hanya nis/nama yang berubah.
      tahap = "menyimpan ke Firestore";
      const operasi = [
        ...antrian.map(({ id, data }) => ({ path: ctx.koleksi + "/" + id, data: { ...data, diperbaruiPada: stamp() } })),
        ...[...sinkronNilai.entries()].map(([id, data]) => ({ path: "nilai/" + id, data })),
        ...[...sinkronRekap.entries()].map(([id, data]) => ({ path: "rekap/" + id, data }))
      ];
      for (let i = 0; i < operasi.length; i += 450) {
        const batch = db.batch();
        operasi.slice(i, i + 450).forEach(x => batch.set(x.path, x.data, { merge: true }));
        infoImpor("Menyimpan " + Math.min(i + 450, operasi.length) + "/" + operasi.length + " operasi…");
        await batch.commit();
      }

      infoImpor(
        `<span class="okc">✓ ${baru} siswa baru, ${diperbarui} diperbarui` +
        (tetap ? `, ${tetap} tidak berubah` : "") +
        ".</span>" +
        (lewat.length ? ` ${lewat.length} baris dilewati.` : "")
      );
    } catch (e) {
      infoImpor('<span class="err">Gagal saat ' + tahap + ": " + esc((e && (e.code || e.message)) || e) + "</span>");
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
      KEPALA_BERKAS,
      ["1234567890", "Contoh Nama Siswa", "VII A", "L"]
    ]);
    ws["!cols"] = [{ wch: 18 }, { wch: 30 }, { wch: 10 }, { wch: 6 }];
    ws["A2"].t = "s";
    ws["A2"].z = "@";

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, SHEET);
    XLSX.writeFile(wb, NAMA_TEMPLAT);
  }

  /* ---------- data siswa: unduh ---------- */

  // Hanya memakai data yang sudah ada di memori (ctx.siswa()): 0 baca Firestore.
  function unduhSiswa(kelas) {
    const urutKelas = kelasList();
    const peringkat = k => {
      const i = urutKelas.indexOf(k);
      return i < 0 ? urutKelas.length : i;
    };

    const daftar = ctx.siswa()
      .filter(s => !kelas || s.kelas === kelas)
      .slice()
      .sort((a, b) =>
        peringkat(a.kelas) - peringkat(b.kelas) ||
        String(a.kelas || "").localeCompare(String(b.kelas || ""), "id", { numeric: true }) ||
        String(a.nama || "").localeCompare(String(b.nama || ""), "id", { sensitivity: "base" })
      );

    if (!daftar.length) {
      toast("Belum ada data siswa untuk diunduh.", true);
      return;
    }

    const baris = daftar.map(s => [
      String(s.nis || ""),
      rapikan(s.nama),
      rapikan(s.kelas),
      s.jk === "L" || s.jk === "P" ? s.jk : ""
    ]);

    const label = kelas ? "_" + slug(kelas).toUpperCase() : "";
    const nama = `Data_Siswa${label}_${hariIni()}`;

    try {
      if (window.XLSX) {
        const ws = XLSX.utils.aoa_to_sheet([KEPALA_BERKAS, ...baris]);
        ws["!cols"] = [{ wch: 18 }, { wch: 30 }, { wch: 10 }, { wch: 6 }];
        // NIS disimpan sebagai teks agar angka 0 di depan tidak hilang
        for (let i = 0; i < baris.length; i++) {
          const sel = ws["A" + (i + 2)];
          if (sel) {
            sel.t = "s";
            sel.z = "@";
          }
        }
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, SHEET);
        XLSX.writeFile(wb, nama + ".xlsx");
      } else {
        // Cadangan bila pustaka Excel belum termuat: CSV (UTF-8 + BOM)
        const sel = v => '"' + String(v).replace(/"/g, '""') + '"';
        const csv = "\uFEFF" + [KEPALA_BERKAS, ...baris].map(r => r.map(sel).join(",")).join("\r\n");
        const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = nama + ".csv";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      toast(`✓ ${daftar.length} siswa diunduh`);
    } catch (e) {
      toast("Gagal mengunduh: " + ((e && e.message) || e), true);
    }
  }

  /* ---------- tampilan ---------- */

  const labelJk = jk => (jk === "L" ? "Laki-laki" : jk === "P" ? "Perempuan" : "Belum diisi");
  const inisial = nama =>
    rapikan(nama).split(" ").slice(0, 2).map(x => x.charAt(0)).join("").toUpperCase() || "?";

  const KUNCI_KONFIRMASI = "ds_konfirmasi";
  function pakaiKonfirmasi() {
    try {
      return localStorage.getItem(KUNCI_KONFIRMASI) !== "0";
    } catch (e) {
      return true;
    }
  }

  function htmlKelas(daftarKelas) {
    return `<div class="ds-grid">${daftarKelas.map((k, i) => {
      const anggota = ctx.siswa().filter(s => s.kelas === k);
      const l = anggota.filter(s => s.jk === "L").length;
      const p = anggota.filter(s => s.jk === "P").length;
      const persen = anggota.length ? Math.round((l / anggota.length) * 100) : 0;
      return `
        <button type="button" class="ds-kelas ds-warna-${i % 4}" data-kelas="${esc(k)}">
          <span class="ds-kelas-nama">${esc(k)}</span>
          <span class="ds-kelas-jumlah"><b>${anggota.length}</b> siswa</span>
          <span class="ds-rasio"><i style="width:${persen}%"></i></span>
          <span class="ds-kelas-kaki"><span>${l} laki-laki · ${p} perempuan</span><span aria-hidden="true">→</span></span>
        </button>`;
    }).join("")}</div>`;
  }

  function htmlSiswa(daftar) {
    return `<ul class="ds-daftar">${daftar.map((s, i) => `
      <li class="ds-baris">
        <span class="ds-no">${i + 1}</span>
        <span class="ds-avatar ds-${s.jk === "P" ? "p" : "l"}">${esc(inisial(s.nama))}</span>
        <span class="ds-nama">
          <b>${esc(s.nama || "Tanpa nama")}</b>
          <small>${s.nis ? "NIS " + esc(s.nis) : "Belum punya NIS"}${st.kelasTerbuka ? "" : " · " + esc(s.kelas)}</small>
        </span>
        <span class="ds-lencana ds-${s.jk === "P" ? "p" : "l"}">${labelJk(s.jk)}</span>
        <span class="ds-aksi">
          <button type="button" class="ds-btn ds-kecil" data-edit="${esc(s.id)}">Edit</button>
          <button type="button" class="ds-btn ds-kecil ds-bahaya-teks" data-del="${esc(s.id)}">Hapus</button>
        </span>
      </li>`).join("")}</ul>`;
  }

  const kosong = teks => `<div class="ds-kosong">${esc(teks)}</div>`;

  function gambarIsi() {
    const q = rapikan(st.q).toLowerCase();
    const kelas = st.kelasTerbuka;
    const cocok = s => (String(s.nama || "") + " " + String(s.nis || "")).toLowerCase().includes(q);
    let judul, isi;

    if (kelas) {
      const daftar = ctx.siswa().filter(s => s.kelas === kelas && (!q || cocok(s)));
      judul = `<button type="button" class="ds-btn ds-kecil" id="dsKembali">← Semua kelas</button>
               <h3>Kelas ${esc(kelas)}</h3><span class="ds-hitung">${daftar.length} siswa</span>
               <button type="button" class="ds-btn ds-kecil" id="dsUnduhKelas">Unduh kelas ini</button>`;
      isi = daftar.length ? htmlSiswa(daftar) : kosong("Tidak ada siswa yang cocok.");
    } else if (q) {
      const daftar = ctx.siswa().filter(s => cocok(s) || String(s.kelas).toLowerCase().includes(q));
      judul = `<h3>Hasil pencarian</h3><span class="ds-hitung">${daftar.length} siswa</span>`;
      isi = daftar.length ? htmlSiswa(daftar) : kosong("Tidak ada siswa yang cocok.");
    } else {
      const ks = kelasList();
      judul = `<h3>Daftar kelas</h3><span class="ds-hitung">${ks.length} kelas</span>`;
      isi = ks.length ? htmlKelas(ks) : kosong("Belum ada siswa. Impor berkas Excel atau tekan Tambah Siswa.");
    }

    $("dsIsi").innerHTML = `<div class="ds-judul">${judul}</div>${isi}`;
  }

  function rSiswa() {
    const semua = ctx.siswa();
    if (st.kelasTerbuka && !kelasList().includes(st.kelasTerbuka)) st.kelasTerbuka = "";

    const angka = [
      ["Total siswa", semua.length],
      ["Kelas", kelasList().length],
      ["Laki-laki", semua.filter(s => s.jk === "L").length],
      ["Perempuan", semua.filter(s => s.jk === "P").length]
    ];

    $("view").innerHTML = `
      <div class="ds">
        <section class="ds-kepala">
          <div>
            <h2>Data Siswa</h2>
            <p>Kelola peserta didik per rombongan belajar.</p>
          </div>
          <div class="ds-tombol">
            <button type="button" class="ds-btn ds-terang" id="bt">Unduh templat</button>
            <button type="button" class="ds-btn ds-terang" id="bd">Unduh data</button>
            <button type="button" class="ds-btn ds-terang" id="bf">Impor Excel / CSV</button>
            <button type="button" class="ds-btn ds-utama" id="ma">＋ Tambah siswa</button>
          </div>
          <input type="file" id="fi" accept=".xlsx,.xls,.csv,text/csv" hidden>
        </section>

        <div id="pv" class="ds-pesan" role="status">${st.pesanImpor}</div>

        <section class="ds-angka">
          ${angka.map(([n, v]) => `<div><b>${v}</b><span>${n}</span></div>`).join("")}
        </section>

        <section class="ds-panel">
          <div class="ds-alat">
            <input type="search" id="fq" placeholder="Cari nama, NIS, atau kelas…" value="${esc(st.q)}" aria-label="Cari siswa">
            <label class="ds-sakelar">
              <input type="checkbox" id="dsKonfirmasi" role="switch" ${pakaiKonfirmasi() ? "checked" : ""}>
              <span class="ds-rel" aria-hidden="true"></span>
              <span>Konfirmasi sebelum menyimpan</span>
            </label>
          </div>
          <div id="dsIsi"></div>
        </section>
      </div>`;

    gambarIsi();
    pasangEventSiswa();
  }

  function pasangEventSiswa() {
    $("bt").onclick = unduhTemplat;
    $("bd").onclick = () => unduhSiswa("");
    $("bf").onclick = () => $("fi").click();
    $("fi").onchange = e => {
      if (e.target.files[0]) imporBerkas(e.target.files[0]);
    };
    $("ma").onclick = () => formSiswa(null);

    $("fq").oninput = e => {
      st.q = e.target.value;
      gambarIsi();
    };

    $("dsKonfirmasi").onchange = e => {
      try {
        localStorage.setItem(KUNCI_KONFIRMASI, e.target.checked ? "1" : "0");
      } catch (x) {
        /* localStorage tidak tersedia: abaikan */
      }
      toast(e.target.checked ? "Konfirmasi diaktifkan" : "Konfirmasi dimatikan (hapus & impor tetap dikonfirmasi)");
    };

    $("dsIsi").onclick = e => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.id === "dsKembali") {
        st.kelasTerbuka = "";
        st.q = "";
        rSiswa();
      } else if (b.id === "dsUnduhKelas") {
        unduhSiswa(st.kelasTerbuka);
      } else if (b.dataset.kelas) {
        st.kelasTerbuka = st.fk = b.dataset.kelas;
        gambarIsi();
      } else if (b.dataset.edit) {
        const s = ctx.siswa().find(x => x.id === b.dataset.edit);
        if (s) formSiswa(s);
      } else if (b.dataset.del) {
        hapusSiswa(b.dataset.del);
      }
    };
  }

  /* ---------- tambah, edit, hapus ---------- */

  async function hapusSiswa(id) {
    const s = ctx.siswa().find(x => x.id === id);
    if (!s) return;
    const ok = await konfirmasi(
      "Hapus siswa?",
      `${s.nama} (kelas ${s.kelas}) akan dihapus dari daftar siswa.\nNilai yang sudah tersimpan tidak ikut terhapus.`,
      [], "Hapus", true
    );
    if (!ok) return;
    try {
      await db.doc(ctx.koleksi + "/" + id).delete();
      toast("Siswa berhasil dihapus");
    } catch (e) {
      toast("Gagal menghapus: " + e.message, true);
    }
  }

  // Nilai milik siswa ini, agar ikut diperbarui saat nama atau NIS diganti.
  function nilaiTerkait(s) {
    const kelasnya = new Set([s.kelas, ...(s.riwayatKelas || []).map(r => r.kelas)]);
    const namaGanda = ctx.siswa().some(
      x => x.id !== s.id && !x.nis && x.nama === s.nama && x.kelas === s.kelas
    );
    return ctx.nilai().filter(n =>
      (s.studentId && n.studentId === s.studentId) || (n.nis
        ? n.nis === s.nis
        : !namaGanda && n.nama === s.nama && kelasnya.has(n.kelas))
    );
  }

  // Periksa isian. Hasil: { galat } atau { data, lama, beda, terkait }
  function periksa(asal, isian) {
    let nis = isian.nis.replace(/\s/g, "");
    if (/^[-–—]+$/.test(nis)) nis = "";
    const nama = rapikan(isian.nama);
    const km = rapikan(isian.kelas);
    const kelas = kelasList().find(k => kunciKelas(k) === kunciKelas(km)) || km.toUpperCase();

    if (nis && !/^\d{4,20}$/.test(nis)) return { galat: "NIS harus angka 4–20 digit, atau - bila belum ada." };
    if (nama.length < 2) return { galat: "Nama lengkap wajib diisi." };
    if (!kelas) return { galat: "Kelas wajib diisi." };

    const data = { nis, nama, kelas, jk: isian.jk, studentId: asal?.studentId || "" };
    const samaNama = s => kunciNama(s.kelas, s.nama) === kunciNama(kelas, nama);

    // Saat menambah: bila sudah terdaftar, perbarui data yang ada
    const lama = asal ||
      (nis && ctx.siswa().find(s => String(s.nis || "") === nis)) ||
      ctx.siswa().find(s => samaNama(s) && (!nis || !s.nis)) ||
      null;

    if (asal) {
      const lain = ctx.siswa().filter(s => s.id !== asal.id);
      const pemilik = nis && lain.find(s => String(s.nis || "") === nis);
      if (pemilik) return { galat: `NIS ${nis} sudah dipakai ${pemilik.nama} (${pemilik.kelas}).` };
      if (!nis && lain.some(s => !s.nis && samaNama(s))) {
        return { galat: "Sudah ada siswa tanpa NIS dengan nama yang sama di kelas ini." };
      }
    } else if (lama) {
      if (!nis) data.nis = lama.nis || "";
      if (!(nis && String(lama.nis || "") === nis)) data.nama = lama.nama; // jaga kaitan nilai lama
    }

    if (lama) data.studentId = lama.studentId || studentId();
    else data.studentId = studentId();
    const beda = lama ? Object.keys(data).filter(k => String(lama[k] ?? "") !== data[k]) : [];
    const terkait = lama && (beda.includes("nama") || beda.includes("nis")) ? nilaiTerkait(lama) : [];
    return { data, lama, beda, terkait };
  }

  async function simpanSiswa({ data, lama, beda, terkait }) {
    const tulisan = [];

    if (lama) {
      const ubah = {};
      beda.forEach(k => (ubah[k] = data[k]));
      if (ubah.kelas && lama.kelas) {
        ubah.riwayatKelas = [...(lama.riwayatKelas || []), { kelas: lama.kelas, sampai: hariIni() }];
      }
      tulisan.push([ctx.koleksi + "/" + lama.id, ubah]);
      terkait.forEach(n => tulisan.push(["nilai/" + n.id, { studentId: lama.studentId || studentId(), nis: data.nis, nama: data.nama }]));
      if (beda.includes("nama") || beda.includes("nis")) {
        let snapRekap = { docs: [] };
        if (lama.nis) snapRekap = await db.collection("rekap").where("nis", "==", lama.nis).get();
        else if (lama.nama) snapRekap = await db.collection("rekap").where("nama", "==", lama.nama).get();
        snapRekap.docs.forEach(d => {
          const r = d.data();
          // Pastikan dokumen memang milik siswa ini, bukan siswa senama.
          if (lama.nis ? r.nis === lama.nis : (r.nama === lama.nama && r.kelas === lama.kelas)) {
            const kunciLama = String(lama.nis || lama.nama || "");
            const kunciBaru = String(data.nis || data.nama || "");
            if (kunciLama !== kunciBaru) {
              // Rekap memakai ID berbasis identitas siswa. Buat ID baru agar
              // pencarian dengan NIS/nama terbaru tetap menemukan rekapnya.
              const idBaru = [r.kelas, r.mapel, kunciBaru].map(encodeURIComponent).join("|");
              tulisan.push(["rekap/" + idBaru, { ...r, studentId: lama.studentId || studentId(), nis: data.nis, nama: data.nama }]);
            } else {
              tulisan.push(["rekap/" + d.id, { studentId: lama.studentId || studentId(), nis: data.nis, nama: data.nama }]);
            }
          }
        });
      }
    } else {
      const id = idUnik(idSiswa(data), new Set(ctx.siswa().map(s => s.id)));
      tulisan.push([ctx.koleksi + "/" + id, { ...data, studentId: data.studentId || studentId() }]);
    }

    for (let i = 0; i < tulisan.length; i += 400) {
      const batch = db.batch();
      tulisan.slice(i, i + 400).forEach(([path, isi]) =>
        batch.set(path, { ...isi, diperbaruiPada: stamp() }, { merge: true })
      );
      await batch.commit();
    }
  }

  function formSiswa(asal) {
    const awal = {
      nis: asal ? asal.nis || "" : "",
      nama: asal ? asal.nama || "" : "",
      kelas: asal ? asal.kelas || "" : st.kelasTerbuka || st.fk,
      jk: asal && asal.jk === "P" ? "P" : "L"
    };

    const { el, tutup } = bukaModal(`
      <form novalidate>
        <h3>${asal ? "Edit siswa" : "Tambah siswa"}</h3>
        <label>Nama lengkap<input name="nama" value="${esc(awal.nama)}" autocomplete="off"></label>
        <label>NIS / NISN<input name="nis" value="${esc(awal.nis)}" placeholder="Kosongkan bila belum ada" autocomplete="off"></label>
        <label>Kelas<input name="kelas" list="dsKelas" value="${esc(awal.kelas)}" placeholder="Contoh: VII A" autocomplete="off"></label>
        <datalist id="dsKelas">${kelasList().map(k => `<option value="${esc(k)}">`).join("")}</datalist>
        <label>Jenis kelamin
          <select name="jk">
            <option value="L" ${awal.jk === "L" ? "selected" : ""}>Laki-laki</option>
            <option value="P" ${awal.jk === "P" ? "selected" : ""}>Perempuan</option>
          </select>
        </label>
        <p class="ds-galat" role="alert"></p>
        <div class="ds-modal-aksi">
          <button type="button" class="ds-btn" data-batal>Batal</button>
          <button type="submit" class="ds-btn ds-utama">Simpan</button>
        </div>
      </form>`, () => batal());

    const form = el.querySelector("form");
    const baca = () => Object.fromEntries(new FormData(form));
    const mula = JSON.stringify(baca());
    const galat = teks => (form.querySelector(".ds-galat").textContent = teks);

    async function batal() {
      if (JSON.stringify(baca()) !== mula) {
        const buang = await konfirmasi("Buang perubahan?", "Isian yang belum disimpan akan hilang.", [], "Buang", true);
        if (!buang) return;
      }
      tutup();
    }
    el.querySelector("[data-batal]").onclick = batal;

    form.onsubmit = async e => {
      e.preventDefault();
      const hasil = periksa(asal, baca());
      if (hasil.galat) return galat(hasil.galat);
      const { data, lama, beda, terkait } = hasil;

      if (lama && !beda.length) {
        tutup();
        return toast("Tidak ada perubahan");
      }

      if (pakaiKonfirmasi()) {
        const nama = { nis: "NIS", nama: "Nama", kelas: "Kelas", jk: "Jenis kelamin" };
        const nilaiTeks = (k, v) => (k === "jk" ? labelJk(v) : v || "(kosong)");
        const rincian = lama
          ? beda.map(k => `${nama[k]}: ${nilaiTeks(k, lama[k])} → ${nilaiTeks(k, data[k])}`)
          : Object.keys(nama).map(k => `${nama[k]}: ${nilaiTeks(k, data[k])}`);
        if (terkait.length) rincian.push(`${terkait.length} data nilai ikut diperbarui.`);
        if (lama && beda.includes("kelas")) rincian.push("Nilai di kelas lama tetap berada di kelas lama.");

        const judul = !lama ? "Tambah siswa ini?" : asal ? "Simpan perubahan?" : "Siswa sudah terdaftar. Perbarui?";
        if (!(await konfirmasi(judul, lama ? lama.nama : "", rincian, "Simpan"))) return;
      }

      const tombol = form.querySelector("[type=submit]");
      tombol.disabled = true;
      try {
        await simpanSiswa(hasil);
        tutup();
        st.fk = st.kelasTerbuka = data.kelas;
        st.q = "";
        toast(lama ? "✓ Data siswa diperbarui" : "✓ Siswa ditambahkan");
        rSiswa();
      } catch (x) {
        tombol.disabled = false;
        galat("Gagal menyimpan: " + x.message);
      }
    };

    form.elements.nama.focus();
  }

  return rSiswa;
}