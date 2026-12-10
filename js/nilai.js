/* =====================================================================
   Modul Input Nilai
   Dipakai oleh app.js:  const rNilai = buatNilai({ ...helper });
   ===================================================================== */

const num = x => {
  if (x === "" || x == null) return null;
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
};

// "85,5" (format Indonesia) dibaca 85.5
const keAngka = t => num(t.replace(",", "."));

// Kosong (hapus nilai) atau angka 0 sampai 100
const sah = v => v === "" || (keAngka(v) !== null && keAngka(v) >= 0 && keAngka(v) <= 100);

// Dialog konfirmasi (gaya .ds-modal ada di css/datasiswa.css)
function konfirmasi(judul, teks, daftar, oke) {
  const esc = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
  return new Promise(resolve => {
    const el = document.createElement("div");
    el.className = "ds-modal";
    el.innerHTML = `
      <div class="ds-dialog" role="dialog" aria-modal="true">
        <h3>${esc(judul)}</h3>
        <p>${esc(teks)}</p>
        ${daftar.length
          ? `<div class="ds-rincian">${daftar.slice(0, 12).map(x => `<div>${esc(x)}</div>`).join("")}${daftar.length > 12 ? "<div>…</div>" : ""}</div>`
          : ""}
        <div class="ds-modal-aksi">
          <button type="button" class="ds-btn" data-r="0">Kembali</button>
          <button type="button" class="ds-btn ds-utama" data-r="1">${esc(oke)}</button>
        </div>
      </div>`;
    const jawab = ya => {
      el.remove();
      resolve(ya);
    };
    el.onclick = e => {
      const b = e.target.closest("[data-r]");
      if (b) jawab(b.dataset.r === "1");
    };
    el.onkeydown = e => {
      if (e.key === "Escape") jawab(false);
    };
    document.body.appendChild(el);
    el.querySelector('[data-r="1"]').focus();
  });
}

// Gaya kotak nilai
document.head.insertAdjacentHTML("beforeend", `<style>
  td input.nl { width: 64px; text-align: center; }
  td input.nl.salah { outline: 2px solid #c0392b; background: #c0392b22; }
</style>`);

const normNama = s => String(s ?? "").replace(/\s+/g, " ").trim().toLowerCase();

/* Ubah teks salinan menjadi daftar { siswa, sel[] }.
   - Bila salinan memuat nama siswa, baris dicocokkan berdasarkan nama.
   - Bila hanya angka, diisi berurutan ke bawah mulai dari kotak yang diklik. */
function susunTempel(teks, sis, mulaiBaris) {
  const tabel = teks.replace(/\r/g, "").replace(/\n+$/, "").split("\n")
    .map(r => r.split("\t").map(c => c.trim()));

  const peta = new Map();
  sis.forEach(s => {
    const k = normNama(s.nama);
    peta.set(k, peta.has(k) ? null : s); // null = nama ganda
  });

  const lebar = Math.max(...tabel.map(r => r.length));
  let kolNama = -1, terbanyak = 0;
  for (let i = 0; i < lebar; i++) {
    const n = tabel.filter(r => peta.has(normNama(r[i]))).length;
    if (n > terbanyak) { terbanyak = n; kolNama = i; }
  }

  const adaAngka = r => r.some(c => keAngka(c) !== null);
  const hasil = { baris: [], asing: [], lebih: 0 };

  if (kolNama >= 0) {
    tabel.forEach(r => {
      const nama = r[kolNama] || "";
      const s = peta.get(normNama(nama));
      if (s) hasil.baris.push({ s, sel: r.slice(kolNama + 1) });
      else if (nama && adaAngka(r.slice(kolNama + 1))) hasil.asing.push(nama);
    });
    return hasil;
  }

  // Buang baris judul di bagian atas
  while (tabel.length && !adaAngka(tabel[0]) && tabel[0].some(c => c)) tabel.shift();
  if (!tabel.length) return { galat: "Tidak ada angka pada data yang ditempel." };

  // Kolom berisi teks tetapi tak satu pun nama cocok: jangan tebak posisinya
  for (let i = 0; i < lebar; i++) {
    const berhuruf = tabel.filter(r => /[a-z]{3}/i.test(r[i] || "")).length;
    if (tabel.length > 1 && berhuruf > tabel.length / 2) {
      return { galat: "Nama pada salinan tidak cocok dengan siswa di kelas ini." };
    }
  }

  tabel.forEach((sel, i) => {
    const s = sis[mulaiBaris + i];
    if (s) hasil.baris.push({ s, sel });
    else hasil.lebih += sel.filter(c => c).length;
  });
  return hasil;
}

export function buatNilai(ctx) {
  const { $, esc, slug, keyS, toast, tulis, guard, draft, st, kelasList, db } = ctx;
  const DAFTAR_MAPEL = ctx.daftarMapel;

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

  function bacaMentah() {
    try {
      return JSON.parse(localStorage.getItem(kk()) || "null") || {};
    } catch (e) {
      return {};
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

  const recsNow = () => ctx.nilai().filter(n => n.kelas === st.kl && n.mapel === st.mp);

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

  // Muat pengaturan kolom & KKTP untuk kelas + mapel yang sedang dipilih.
  function muatKonfig() {
    const raw = bacaMentah();
    st.konfig = sesuaikan(normK(raw), recsNow());
    st.praktik = !!raw.praktikAktif || recsNow().some(n => n.jenis === "Praktik");
    st.kktp = num(raw.kktp) ?? 75;
    st.lmPilih = 0;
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

  // Jangan menimpa nilai siswa lain (mis. setelah NIS dikoreksi di Data Siswa)
  function idBebas(dasar) {
    const terpakai = new Set(ctx.nilai().map(x => x.id));
    let id = dasar;
    for (let i = 2; terpakai.has(id); i++) id = dasar + "_" + i;
    return id;
  }

  /* ---------- input nilai: tampilan ---------- */

  function rNilai() {
    const ks = kelasList();
    // Daftar bawaan lebih dulu, lalu mapel tambahan yang pernah diketik (urut abjad)
    const tambahan = [...new Set(ctx.nilai().map(n => n.mapel))]
      .filter(m => m && !DAFTAR_MAPEL.includes(m))
      .sort();
    const mps = [...DAFTAR_MAPEL, ...tambahan];

    if (st.kl && st.mp && !st.konfig) muatKonfig();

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
      const klBaru = $("kl").value;
      const mpBaru = $("mp").value.trim();

      if (draft.size && !(await guard())) {
        rNilai();
        return;
      }

      st.kl = klBaru;
      st.mp = mpBaru;
      draft.clear();

      if (st.kl && st.mp) {
        muatKonfig();
        $("kt").value = st.kktp;
      }
      gTabel();
    };

    $("kl").onchange = ganti;
    $("mp").onchange = ganti;
    $("kt").oninput = () => {
      st.kktp = num($("kt").value) ?? 75;
      if (st.kl && st.mp && st.konfig) simpanK();
      gTabel();
    };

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

    const sis = ctx.siswa().filter(s => s.kelas === st.kl);
    const cols = kolom();
    const recs = recsNow();

    const idx = new Map();
    recs.forEach(n => idx.set(`${n.jenis}|${n.tp || ""}|${keyS(n)}`, n));
    const cariLama = (c, s) => {
      const awal = `${c.jenis}|${c.tp}|`;
      const cocok = idx.get(awal + keyS(s)) || idx.get(awal + String(s.nis || s.nama || ""));
      if (cocok || !s.nis) return cocok;
      // Nilai yang disimpan saat siswa belum punya NIS tercatat atas namanya
      if (sis.some(x => !x.nis && x.nama === s.nama)) return undefined;
      return idx.get(awal + s.nama);
    };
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
            const kelas = "nl" + (keAngka(v) !== null && keAngka(v) < st.kktp ? " low" : "") +
            (draft.has(k) ? " dirty" : "") + (sah(v) ? "" : " salah");
            return `<td><input type="text" inputmode="decimal" enterkeyhint="next" autocomplete="off" maxlength="6"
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
          <div style="display:flex;gap:8px">
          <button class="s" id="bt-batal" ${nd ? "" : "disabled"}>Batalkan</button>
          <button id="sv" ${nd ? "" : "disabled"}>${nd ? `Simpan Nilai (${nd})` : "Simpan Nilai"}</button>
        </div>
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

        <div class="msg" id="info" role="status"></div>

        <div class="tw">
          <table>
            <thead>${htmlHeaderTabel(cols)}</thead>
            <tbody>${body || `<tr><td colspan="${cols.length + 2}">Belum ada siswa di kelas ini.</td></tr>`}</tbody>
          </table>
        </div>

        <p class="msg">LM = Lingkup Materi, TG = Tugas pada LM itu. Pilih LM di dropdown lalu tekan + TG.
          Enter atau ↓ pindah ke siswa berikutnya, ← → pindah kolom, Esc mengembalikan, Ctrl+S menyimpan.
        Kosongkan kotak untuk menghapus nilai. Untuk menempel dari Excel, salin selnya, klik kotak pertama, lalu Ctrl+V.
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

    /* --- tempel (paste) tabel dari Excel / Google Sheets --- */
    box.querySelector("tbody").onpaste = e => {
      const input = e.target;
      if (!input.matches("input.nl")) return;
      const teks = e.clipboardData.getData("text/plain");
      e.preventDefault();

      const baris = sis.findIndex(x => x.id === input.dataset.s);
      const kol = cols.findIndex(x => x.id === input.dataset.c);
      const hasil = susunTempel(teks, sis, baris);
      if (hasil.galat) return toast(hasil.galat, true);

      let isi = 0, salah = 0, lebih = hasil.lebih;
      hasil.baris.forEach(({ s, sel }) => {
        sel.forEach((mentah, i) => {
          if (mentah === "") return; // sel kosong tidak menimpa nilai yang ada
          const c = cols[kol + i];
          if (!c) return void lebih++;
          const n = keAngka(mentah);
          if (n === null || n < 0 || n > 100) return void salah++;

          const k = c.id + "#" + s.id;
          if (String(n) === saved(c, s)) draft.delete(k);
          else draft.set(k, String(n));
          isi++;
        });
      });

      const catatan = [`${isi} nilai ditempel. Periksa, lalu tekan Simpan Nilai.`];
      if (salah) catatan.push(`${salah} sel bukan angka 0–100, dilewati.`);
      if (lebih) catatan.push(`${lebih} sel melebihi tabel, dilewati (tambah kolom dulu bila perlu).`);
      if (hasil.asing.length) catatan.push("Nama tidak cocok atau ganda: " + hasil.asing.join(", ") + ".");

      gTabel();
      $("info").textContent = catatan.join(" ");
    };

    /* --- input nilai --- */
    const tbody = box.querySelector("tbody");

    const perbaruiTombol = () => {
      $("sv").disabled = !draft.size;
      $("sv").textContent = draft.size ? `Simpan Nilai (${draft.size})` : "Simpan Nilai";
      $("bt-batal").disabled = !draft.size;
    };

    const catat = input => {
      const c = cols.find(x => x.id === input.dataset.c);
      const s = sis.find(x => x.id === input.dataset.s);
      if (!c || !s) return;

      const k = c.id + "#" + s.id;
      const v = input.value.trim();
      const n = keAngka(v);
      const lama = saved(c, s);

      if (v === lama || (n !== null && String(n) === lama)) draft.delete(k);
      else draft.set(k, v);

      input.classList.toggle("dirty", draft.has(k));
      input.classList.toggle("low", n !== null && n < st.kktp);
      input.classList.toggle("salah", !sah(v));
      perbaruiTombol();
    };

    tbody.oninput = e => {
      if (e.target.matches("input.nl")) catat(e.target);
    };

    // Isi kotak langsung terpilih, jadi mengetik akan menimpa nilai lama
    // (tanpa jeda waktu, agar ketikan cepat tidak tertimpa)
    const pilih = e => {
      if (e.target.matches("input.nl")) e.target.select();
    };
    tbody.addEventListener("focusin", pilih);
    tbody.addEventListener("click", pilih); // klik mouse membatalkan pilihan dari focusin

    tbody.onkeydown = e => {
      const input = e.target;
      if (!input.matches("input.nl")) return;

      let baris = sis.findIndex(x => x.id === input.dataset.s);
      let kol = cols.findIndex(x => x.id === input.dataset.c);
      const semua = input.selectionStart === 0 && input.selectionEnd === input.value.length;

      if (e.key === "Enter") {
        baris += e.shiftKey ? -1 : 1;
        // Ujung kolom: lanjut ke kolom sebelah
        if (baris >= sis.length) { baris = 0; kol++; }
        if (baris < 0) { baris = sis.length - 1; kol--; }
      } else if (e.key === "ArrowDown") baris++;
      else if (e.key === "ArrowUp") baris--;
      else if (e.key === "ArrowRight" && (semua || input.selectionStart === input.value.length)) kol++;
      else if (e.key === "ArrowLeft" && (semua || input.selectionEnd === 0)) kol--;
      else if (e.key === "Escape") {
        input.value = saved(cols[kol], sis[baris]);
        catat(input);
        input.select();
        return;
      } else return;

      e.preventDefault();
      const tujuan = sis[baris] && cols[kol] &&
        [...tbody.querySelectorAll("input.nl")].find(
          x => x.dataset.s === sis[baris].id && x.dataset.c === cols[kol].id
        );
      if (tujuan) {
        tujuan.focus();
        tujuan.select();
      }
    };

    box.onkeydown = e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (!$("sv").disabled) $("sv").click();
      }
    };

    $("bt-batal").onclick = async () => {
      const ok = await konfirmasi(
        "Batalkan perubahan?", `${draft.size} isian yang belum disimpan akan dikembalikan.`, [], "Ya, batalkan"
      );
      if (!ok) return;
      draft.clear();
      gTabel();
    };

    /* --- simpan --- */
    $("sv").onclick = async () => {
      const items = [];
      const hapus = [];
      const rincian = []; // nilai lama yang diubah atau dihapus

      for (const [k, v] of draft) {
        const [cid, sid] = k.split("#");
        const c = cols.find(x => x.id === cid);
        const s = sis.find(x => x.id === sid);
        if (!c || !s) continue;

        if (!sah(v)) {
          toast(`Nilai ${s.nama} (${c.tp || c.jenis}) harus angka 0 sampai 100`, true);
          [...tbody.querySelectorAll("input.nl")]
            .find(x => x.dataset.s === sid && x.dataset.c === cid)?.focus();
          return;
        }

        const lama = cariLama(c, s);
        const sebelum = saved(c, s);
        if (v === "") {
          if (!lama) continue;
          hapus.push(lama.id);
          rincian.push(`${s.nama} · ${c.tp || c.jenis}: ${sebelum} → dihapus`);
          continue;
        }

        const n = keAngka(v);
        // Hemat write: lewati bila nilai tersimpan sudah sama
        if (lama && num(lama.nilai) === n) continue;
        if (sebelum !== "") rincian.push(`${s.nama} · ${c.tp || c.jenis}: ${sebelum} → ${n}`);
        items.push({
          id: lama ? lama.id : idBebas(nid(c, s)),
          d: { studentId: s.studentId || "", kelas: st.kl, mapel: st.mp, jenis: c.jenis, tp: c.tp, nis: s.nis || "", nama: s.nama, nilai: n }
        });
      }

      if (!items.length && !hapus.length) {
        draft.clear();
        gTabel();
        toast("Tidak ada perubahan untuk disimpan");
        return;
      }

      // Konfirmasi hanya bila ada nilai tersimpan yang berubah
      if (rincian.length) {
        const baru = items.length + hapus.length - rincian.length;
        const ok = await konfirmasi(
          "Simpan perubahan nilai?",
          `${rincian.length} nilai lama diubah atau dihapus` + (baru ? `, ${baru} nilai baru.` : "."),
          rincian, "Simpan"
        );
        if (!ok) return;
      }

      const tombol = $("sv");
      tombol.disabled = true;

      try {
        if (items.length) {
          await tulis("nilai", items, (a, n) => (tombol.textContent = "Menyimpan " + a + "/" + n + "…"));
        }

        // Penghapusan digabung dalam batch (maks. 500 operasi) bila db mendukungnya
        if (typeof db.batch === "function") {
          for (let i = 0; i < hapus.length; i += 500) {
            const batch = db.batch();
            hapus.slice(i, i + 500).forEach(id => batch.delete(db.doc("nilai/" + id)));
            await batch.commit();
          }
        } else {
          await Promise.all(hapus.map(id => db.doc("nilai/" + id).delete()));
        }
        draft.clear();

        // Perbarui salinan lokal agar tabel langsung konsisten
        const diganti = new Set([...items.map(x => x.id), ...hapus]);
        ctx.setNilai([...ctx.nilai().filter(n => !diganti.has(n.id)), ...items.map(x => ({ id: x.id, ...x.d }))]);

        gTabel();
        toast(`✓ ${items.length} nilai tersimpan` + (hapus.length ? `, ${hapus.length} dihapus` : ""));
      } catch (e) {
        toast("Gagal menyimpan: " + e.message + ". Perubahan masih ada.", true);
        perbaruiTombol();
      }
    };
  }

  return rNilai;
}