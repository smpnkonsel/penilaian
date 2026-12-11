/* =========================================================
   REMEDIAL SISWA — soal dari Bank Soal (tanpa token & jadwal)
   Alur:
   1. siswa.js membuka remedial.html?r=<id>&n=<nama>&nis=<nis>&sid=<studentId>&a=<nilai awal>&k=<KKTP>
   2. Soal dan WAKTU MENGERJAKAN diambil dari pengaturan/remedial
      → paketSoal["kelas|mapel"] (disimpan saat guru menekan
      "Bagikan soal"), lalu DOCX dibaca dari Drive.
   3. Jawaban tersimpan sementara di localStorage (aman bila halaman dimuat ulang).
   4. Saat dikumpulkan: hasil disimpan ke remedial/<id>
      (dibaca remedial.js dan siswa.js).

   ATURAN
   - Maksimal 3 kesempatan (MAKS). Yang dipakai adalah hasil TERBAIK.
   - Nilai akhir baru = min(KKTP, nilai awal + komponen di bawah nilai remedial diganti)
   - Berhenti bila sudah tuntas (nilai akhir mencapai KKTP) atau kesempatan habis.
========================================================= */

import { db } from './firebase.js';
import { ambilDokumen } from './storage.js';
import { parseSoalBaru } from './parser.js';
import { naik, akhirRemedial } from './target.js';

window.__ujianJalan = true;

const KEY = 'remedial-kw-v1';
const HURUF = 'ABCDE';
const HURUF2 = 'ABCDEF';
const RING = 339.3;
const MENIT_BAWAAN = 30;   // dipakai hanya bila guru belum mengatur waktu
const MAKS = 3;            // jumlah kesempatan remedial

// Waktu dari pengaturan: 5–240 menit, selain itu memakai bawaan
const menitDari = v => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 5 && n <= 240 ? n : MENIT_BAWAAN;
};

const $ = id => document.getElementById(id);
const panel = $('panel');
const ng = $('ng');

const esc = s => String(s ?? '').replace(/[&<>"']/g,
  c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const show = id => $(id)?.classList.remove('hidden');
const hide = id => $(id)?.classList.add('hidden');

const CEK = `<svg viewBox="0 0 24 24" fill="none" stroke="#16a34a" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`;

/* ---------- Identitas dari alamat halaman ---------- */

const param = new URLSearchParams(location.search);
const rid = param.get('r') || '';
const nama = param.get('n') || '';
const nis = param.get('nis') || '';
const sid = param.get('sid') || '';

// Nilai awal (a) dan KKTP (k) dikirim dari halaman Ketuntasan Belajar
const a0 = param.get('a') !== null ? Number(param.get('a')) : NaN;
const k0 = param.get('k') !== null ? Number(param.get('k')) : NaN;
const rata = (param.get('c') || '').split(',');
const adaTarget = param.has('c') && Number.isFinite(a0) && Number.isFinite(k0);

const pecahan = (skor, jumlah) => jumlah ? skor / jumlah : 0;
const fmtPoin = v => String(Math.round(v * 100) / 100).replace('.', ',');
let targetRingkas = '';   // ringkasan target, tampil di tiap soal
const lulus = frac => a0 + naik(rata, frac) + 1e-9 >= k0;
const akhirDari = frac =>
  adaTarget ? Math.min(k0, Math.round((a0 + naik(rata, frac)) * 100) / 100) : null;
const benarMin = n => {
  for (let b = 0; b <= n; b++) if (lulus(b / n)) return b;
  return null;
};

const tglBatas = ms => new Date(ms).toLocaleString('id-ID', {
  day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit'
});

const dekode = p => { try { return decodeURIComponent(p); } catch { return p; } };
const [kelas = '', mapel = ''] = rid.split('|').map(dekode);

/* ---------- Model jawaban ---------- */

const kosongJawab = q =>
  q.t === 'pgk' ? [] :
  q.t === 'jd'  ? q.l.map(() => '') :
  null;

const terjawab = (q, a) =>
  q.t === 'pgk' ? a.length > 0 :
  q.t === 'jd'  ? a.every(v => v !== '') :
  a !== null;

const baru = list => ({
  cur: 0,
  ans: list.map(kosongJawab),
  flag: list.map(() => false),
  done: false,
  saved: false
});

let S = null;
let Q = [];
let state = baru([]);
let endAt = 0;
let tick = null;
let running = false;
let pelanggaran = 0;

/* ---------- Firestore ---------- */

// Baca satu dokumen (tahan terhadap firebase.js versi lama tanpa get)
async function bacaDoc(path) {
  const r = db.doc(path);
  if (typeof r.get === 'function') return r.get();
  const [{ default: app }, { getFirestore, doc, getDoc }] = await Promise.all([
    import('./firebase.js'),
    import('https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js')
  ]);
  return getDoc(doc(getFirestore(app), ...path.split('/')));
}

/* ---------- Timer & penyimpanan lokal ---------- */

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify({
      rid, S, endAt,
      ans: state.ans, flag: state.flag,
      cur: state.cur, done: state.done, saved: state.saved,
      pelanggaran
    }));
  } catch (e) { console.warn('Sesi tidak dapat disimpan:', e); }
}

function clearSave() {
  try { localStorage.removeItem(KEY); } catch (e) {}
}

function fmtT(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor(seconds % 3600 / 60);
  const c = seconds % 60;
  return h + ':' + String(m).padStart(2, '0') + ':' + String(c).padStart(2, '0');
}

const sudahDiingatkan = new Set();

function pengingat(teks) {
  document.querySelectorAll('.pengingat-waktu').forEach(e => e.remove());
  const el = document.createElement('div');
  el.className = 'pengingat-waktu';
  el.setAttribute('role', 'status');
  el.textContent = teks;
  el.style.cssText = 'position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:9999;' +
    'background:#b45309;color:#fff;padding:10px 18px;border-radius:12px;font:600 14px Poppins,sans-serif;' +
    'box-shadow:0 8px 24px rgba(0,0,0,.3);max-width:90vw;text-align:center';
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 5000);
}

function tickFn() {
  const remaining = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
  $('tv').textContent = fmtT(remaining);
  $('tmr').className = 'timer' + (remaining <= 300 ? ' crit' : remaining <= 600 ? ' warn' : '');

  [[600, 'Sisa waktu 10 menit.'], [300, 'Sisa waktu 5 menit.'], [60, 'Sisa waktu 1 menit! Segera kumpulkan.']].forEach(([batas, teks]) => {
    if (remaining <= batas && remaining > 0 && !sudahDiingatkan.has(batas)) {
      sudahDiingatkan.add(batas);
      if (remaining > batas - 30) pengingat(teks);
    }
  });

  if (remaining <= 0) {
    hide('mo');
    state.otomatis = true;
    selesai();
  }
}

function startTimer(resume) {
  if (!resume) endAt = Date.now() + S.menit * 60 * 1000;
  running = true;
  save();
  clearInterval(tick);
  tick = setInterval(tickFn, 250);
  tickFn();
}

/* ---------- Event halaman ---------- */

$('qs').onclick = () => sheet(!$('side').classList.contains('open'));
$('scrim').onclick = () => sheet(false);
$('okb').onclick = () => { hide('intro'); startTimer(); };
$('fin').onclick = () => keluar();

addEventListener('beforeunload', event => {
  if (running) {
    event.preventDefault();
    event.returnValue = '';
  }
});

document.addEventListener('visibilitychange', () => {
  if (!running || !document.hidden) return;
  pelanggaran++;
  save();
});

addEventListener('keydown', event => {
  if (!running) return;

  if (event.key === 'F5' ||
      ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'r')) {
    event.preventDefault();
    return;
  }

  if (document.querySelector('.mo:not(.hidden)') || !Q.length) return;

  const key = 'abcdef'.indexOf(event.key.toLowerCase());

  if (event.key.length === 1 && key >= 0 &&
      !event.ctrlKey && !event.metaKey && !event.altKey) {
    const o = Q[state.cur].opts;
    if (o && key < o.length) pilih(key);
    return;
  }

  if (['radio', 'checkbox', 'select-one'].includes(document.activeElement?.type)) return;

  if (event.key === 'ArrowRight' && state.cur < Q.length - 1) { state.cur++; render(); }
  if (event.key === 'ArrowLeft' && state.cur > 0) { state.cur--; render(); }
});

function sheet(open) {
  $('side').classList.toggle('open', open);
  $('scrim').classList.toggle('on', open);
}

/* =========================================================
   LAYAR PESAN
========================================================= */

function statusMuat(teks) {
  $('sub').textContent = teks;
  panel.innerHTML = `<p class="muat">${esc(teks)}</p>`;
}

function tampilPesan(pesan, judul = 'Remedial belum dapat dimulai', ulang = true) {
  running = false;
  clearInterval(tick);

  S = null;
  Q = [];

  sheet(false);
  ['side', 'tmr', 'fin', 'qs', 'intro', 'mo', 'hasil'].forEach(hide);

  $('ttl').textContent = 'Remedial';
  $('sub').textContent = '';

  panel.innerHTML = `
    <div class="gate">
      <h2>${esc(judul)}</h2>
      <p>${esc(pesan)}</p>
      <div class="acts2">
        ${ulang ? '<button class="bp" id="ulang" type="button">Coba lagi</button>' : ''}
        <a class="bg" href="index.html" style="display:inline-grid;place-items:center;text-decoration:none">Kembali ke Ketuntasan Belajar</a>
      </div>
    </div>`;

  if (ulang) $('ulang').onclick = () => location.reload();
}

/* ---------- Memeriksa tautan lalu membuka petunjuk ---------- */

async function masuk() {
  if (!rid || !kelas || !mapel) {
    return tampilPesan(
      'Tautan remedial tidak valid. Buka kembali dari halaman Ketuntasan Belajar.',
      'Data remedial belum lengkap', false);
  }

  statusMuat('Mengambil soal...');

  try {
    // Dua dokumen dibaca bersamaan agar lebih cepat
    const [lama, cfg] = await Promise.all([
      bacaDoc('remedial/' + rid),
      bacaDoc('pengaturan/remedial')
    ]);

    // Maksimal 3 kesempatan; berhenti bila sudah tuntas
    let prev = 0, prevFrac = 0;
    if (lama.exists()) {
      const d = lama.data();
      prev = Number(d.percobaan) || (d.nilai != null ? 1 : 0);
      prevFrac = d.skor != null && d.jumlahSoal
        ? d.skor / d.jumlahSoal
        : (Number(d.nilai) || 0) / 100;

      if (d.tuntas === true) {
        return tampilPesan(
          'Nilai akhirmu sudah mencapai KKTP. Remedial tidak perlu diulang.',
          'Sudah tuntas', false);
      }
      if (prev >= MAKS) {
        return tampilPesan(
          'Kesempatan remedial sudah habis (' + MAKS + ' dari ' + MAKS +
          '). Hubungi guru jika perlu mengulang.',
          'Kesempatan habis', false);
      }
    }

    const paket = cfg.exists() ? cfg.data().paketSoal?.[kelas + '|' + mapel] : null;

    if (!paket || !paket.file) {
      return tampilPesan('Soal remedial belum dipilih guru. Hubungi guru mata pelajaran.',
        'Soal belum tersedia', false);
    }

    // Batas akhir yang diatur guru: setelah lewat, soal tidak bisa dibuka lagi
    const batas = Number(paket.batas) || 0;
    if (batas && Date.now() > batas) {
      return tampilPesan(
        'Batas waktu mengerjakan remedial sudah lewat (' + tglBatas(batas) +
        '). Hubungi guru jika perlu mengulang.',
        'Waktu remedial berakhir', false);
    }

    S = {
      nama: nama || '-',
      nis, sid,
      kelas, mapel,
      paketId: paket.id || '',
      paketNama: [paket.jenis, paket.nama].filter(Boolean).join(' ') || ('Remedial ' + mapel),
      sumber: paket.sumber || 'drive',
      file: paket.file,
      menit: menitDari(paket.menit),   // waktu dari pengaturan guru
      ke: prev + 1,                    // kesempatan ke berapa
      prevFrac                         // hasil terbaik sebelumnya (0–1)
    };

  } catch (error) {
    console.error(error);
    return tampilPesan('Tidak dapat terhubung ke server. Periksa koneksi internet.');
  }

  statusMuat('Memuat soal...');

  const error = await loadSoal();
  if (error) return tampilPesan(error);

  show('intro');
}

/* ---------- Mengubah hasil parser.js ke model ujian ---------- */

function keModelUjian(s) {
  const dasar = { q: s.q, no: s.no };

  if (s.jenis === 'kompleks') {
    return {
      ...dasar,
      t: 'pgk',
      opts: s.opts,
      correct: Array.isArray(s.correctSet) && s.correctSet.length ? s.correctSet : null
    };
  }

  if (s.jenis === 'bs') {
    return { ...dasar, t: 'bs', opts: ['Benar', 'Salah'], correct: s.correct };
  }

  if (s.jenis === 'jodoh') {
    const r = s.kanan.map(k => k.l + '. ' + k.h);
    const correct = s.kiri.map(k =>
      s.kanan.findIndex(x => x.l === (s.pasangan || {})[k.no])
    );

    return {
      ...dasar,
      t: 'jd',
      q: s.q || 'Jodohkan pasangan berikut.',
      l: s.kiri.map(k => k.h),
      r,
      correct: correct.every(i => i >= 0) ? correct : null
    };
  }

  return { ...s, t: 'pg' };
}

/* ---------- Memuat soal dari Drive ---------- */

async function loadSoal(saved) {
  try {
    if (!S || !S.file) throw new Error('Informasi file soal tidak ditemukan. Hubungi guru.');

    const buffer = await ambilDokumen(
      { sumber: S.sumber || 'drive', file: S.file },
      { utamakanCache: !!saved }
    );

    if (typeof mammoth === 'undefined') throw new Error('Library pembaca soal belum dimuat. Muat ulang halaman.');

    const hasil = await mammoth.convertToHtml({ arrayBuffer: buffer });
    const html = hasil.value;

    // Dokumen dengan penanda "# PGK / # BS / # JODOH" dibaca parser-khusus.js (bila ada)
    const idx = html.search(/<p[^>]*>(?:\s*<[^>]+>)*\s*#\s*(?:PGK|BS|JODOH)\b/i);

    if (idx >= 0) {
      let parserKhusus;
      try {
        parserKhusus = await import('./parser-khusus.js');
      } catch {
        throw new Error('Berkas parser-khusus.js tidak ditemukan di folder js/.');
      }

      let pg = [];
      try { pg = parseSoalBaru(html.slice(0, idx), ''); } catch (e) { /* bagian pilihan ganda kosong */ }

      Q = pg.map(q => ({ ...q, t: 'pg' }));
      Q = Q.concat(parserKhusus.parseKhusus(html.slice(idx), Q.length));
    } else {
      Q = parseSoalBaru(html, '').map(keModelUjian);
    }

    Q.forEach(q => {
      if (q.t === 'pg' && q.opts.length > HURUF.length) {
        q.opts = q.opts.slice(0, HURUF.length);
        if (q.correct !== null && q.correct >= HURUF.length) q.correct = null;
      }
    });

    // Hanya soal yang punya kunci jawaban yang diberikan dan dinilai
    const semua = Q.length;
    Q = Q.filter(q => q.correct !== null && q.correct !== undefined);

    if (!semua) throw new Error('Tidak ada soal yang terbaca.');
    if (!Q.length) throw new Error('Soal belum siap (kunci jawaban tidak ditemukan). Hubungi guru.');
    if (Q.length < semua) console.warn((semua - Q.length) + ' soal dilewati karena belum punya kunci jawaban.');

  } catch (error) {
    console.error('Gagal memuat soal:', error);
    return error.message || 'Gagal memuat dokumen soal.';
  }

  state = baru(Q);

  ng.innerHTML = '';

  Q.forEach((q, index) => {
    const button = document.createElement('button');
    button.className = 'nc';
    button.textContent = index + 1;
    button.setAttribute('aria-label', 'Soal ' + (index + 1));
    button.onclick = () => { state.cur = index; render(); sheet(false); };
    ng.appendChild(button);
  });

  // Target: jumlah soal yang harus benar agar nilai akhir = KKTP
  const bm = adaTarget && a0 < k0 ? benarMin(Q.length) : null;
  targetRingkas = bm != null
    ? '🎯 Target tuntas: benar minimal ' + bm + ' dari ' + Q.length + ' soal.' : '';
  const targetTeks = targetRingkas ? ' ' + targetRingkas : '';

  $('ttl').textContent = S.paketNama;
  $('sub').textContent = Q.length + ' soal · waktu ' + S.menit + ' menit · kesempatan ke-' +
    (S.ke || 1) + ' dari ' + MAKS + '.' + targetTeks +
    ' Jawaban bisa diubah sebelum dikumpulkan.';

  $('wn').textContent = S.nama;
  $('wk').textContent = 'Kelas ' + S.kelas + (S.nis ? ' · NIS ' + S.nis : '');

  $('im').textContent = S.mapel || '-';
  $('ik').textContent = S.kelas || '-';
  $('ir').textContent = S.nama || '-';
  $('ip').textContent = S.menit + ' menit';
  $('jq').textContent = Q.length;
  $('dm').textContent = S.menit;

  $('tv').textContent = fmtT(S.menit * 60);
  $('tmr').className = 'timer';

  show('side');
  show('tmr');
  show('qs');
  hide('fin');

  if (saved && Array.isArray(saved.ans) && saved.ans.length === Q.length) {
    state.ans = saved.ans;
    state.cur = Math.min(Math.max(0, saved.cur || 0), Q.length - 1);
    state.saved = !!saved.saved;
    pelanggaran = Number(saved.pelanggaran) || 0;
    endAt = saved.endAt;

    if (Array.isArray(saved.flag) && saved.flag.length === Q.length) state.flag = saved.flag;

    if (saved.done || Date.now() >= endAt) {
      if (!saved.done) state.otomatis = true;
      selesai();
      return null;
    }

    startTimer(true);

  } else if (saved) {
    return 'Sesi sebelumnya tidak cocok dengan soal saat ini. Buka ulang tautan remedial.';
  }

  render();
  return null;
}

/* ---------- Status navigasi ---------- */

function upd() {
  const answered = Q.filter((q, i) => terjawab(q, state.ans[i])).length;
  const flagged = state.flag.filter(Boolean).length;

  $('pf').style.width = Math.round(answered / Q.length * 100) + '%';
  $('pl').textContent = answered + ' dari ' + Q.length + ' soal terjawab' +
    (flagged ? ' · ' + flagged + ' ditandai' : '');

  ng.querySelectorAll('.nc').forEach((button, index) => {
    button.classList.toggle('a', terjawab(Q[index], state.ans[index]));
    button.classList.toggle('f', state.flag[index]);
    button.classList.toggle('cur', index === state.cur && !state.done);
  });
}

function pilih(index) {
  const q = Q[state.cur];
  if (q.t === 'jd') return;

  const el = panel.querySelectorAll('input[name=o]')[index];
  if (!el) return;

  el.checked = q.t === 'pgk' ? !el.checked : true;
  el.dispatchEvent(new Event('change'));
}

/* ---------- Tampilan soal ---------- */

function opsiHTML(q, a) {
  if (q.t === 'jd') {
    return q.l.map((l, j) => `
      <div class="jrow">
        <div class="jl">${l}</div>
        <select class="pj" data-j="${j}" aria-label="Pasangan untuk ${esc(l.replace(/<[^>]+>/g, ''))}">
          <option value="">Pilih pasangan…</option>
          ${q.r.map((r, k) =>
            `<option value="${k}" ${String(a[j]) === String(k) ? 'selected' : ''}>${r.replace(/<[^>]+>/g, '')}</option>`
          ).join('')}
        </select>
      </div>`).join('');
  }

  const tipe = q.t === 'pgk' ? 'checkbox' : 'radio';
  const huruf = q.t === 'pg' ? HURUF : HURUF2;

  return q.opts.map((option, k) => {
    const on = q.t === 'pgk' ? a.includes(k) : a === k;
    return `
      <label class="opt ${on ? 'sel' : ''}">
        <input type="${tipe}" name="o" value="${k}" ${on ? 'checked' : ''}>
        <span class="ol">${q.t === 'pgk' ? (on ? '✓' : '') : huruf[k]}</span>
        <span>${option}</span>
      </label>`;
  }).join('');
}

function question() {
  const index = state.cur;
  const q = Q[index];
  const answer = state.ans[index];
  const flagged = state.flag[index];

  panel.innerHTML = `
    <div class="card">
      <div class="qh">
        <span class="qn">Soal ${index + 1} <small>dari ${Q.length}</small></span>

        <button type="button" class="flag ${flagged ? 'on' : ''}" id="fl"
          role="switch" aria-checked="${flagged}">
          <span class="sw"><i></i></span>
          <span id="flt">${flagged ? 'Ditandai ragu-ragu' : 'Tandai ragu-ragu'}</span>
        </button>
      </div>

      ${targetRingkas ? '<p class="petunjuk">' + esc(targetRingkas) + '</p>' : ''}
      <p class="qt">${q.q}</p>

      ${q.t === 'pgk' ? '<p class="petunjuk">Pilih semua jawaban yang benar.</p>' : ''}
      ${q.t === 'jd' ? '<p class="petunjuk">Pilih pasangan yang tepat untuk setiap pernyataan.</p>' : ''}

      <fieldset>
        <legend class="sr">Pilihan jawaban</legend>
        ${opsiHTML(q, answer)}
      </fieldset>

      <div class="nb">
        <button class="bg" id="pv" ${index ? '' : 'disabled'}>Sebelumnya</button>
        <button class="bp" id="nx">${index === Q.length - 1 ? 'Ke ringkasan' : 'Berikutnya'}</button>
      </div>
    </div>`;

  panel.querySelectorAll('input[name=o]').forEach(input => {
    input.onchange = () => {
      if (q.t === 'pgk') {
        state.ans[index] = [...panel.querySelectorAll('input[name=o]:checked')]
          .map(x => Number(x.value))
          .sort((a, b) => a - b);
      } else {
        state.ans[index] = Number(input.value);
      }

      upd();
      save();

      panel.querySelectorAll('.opt').forEach((label, k) => {
        const on = q.t === 'pgk' ? state.ans[index].includes(k) : state.ans[index] === k;
        label.classList.toggle('sel', on);
        if (q.t === 'pgk') label.querySelector('.ol').textContent = on ? '✓' : '';
      });
    };
  });

  panel.querySelectorAll('select.pj').forEach(sel => {
    sel.onchange = () => {
      state.ans[index][Number(sel.dataset.j)] = sel.value;
      upd();
      save();
    };
  });

  $('fl').onclick = () => {
    state.flag[index] = !state.flag[index];
    const on = state.flag[index];
    $('fl').classList.toggle('on', on);
    $('fl').setAttribute('aria-checked', on);
    $('flt').textContent = on ? 'Ditandai ragu-ragu' : 'Tandai ragu-ragu';
    upd();
    save();
  };

  $('pv').onclick = () => { state.cur--; render(); };

  $('nx').onclick = () => {
    if (index === Q.length - 1) submit();
    else { state.cur++; render(); }
  };
}

function render() {
  if (state.done) return;
  question();
  upd();
  if (running) save();
  panel.scrollTo({ top: 0 });
}

/* ---------- Kotak konfirmasi ---------- */

function confirmBox(message, callback, o = {}) {
  $('mjudul').textContent = o.judul || 'Kumpulkan jawaban?';
  $('mm').textContent = message;
  $('yes').textContent = o.ya || 'Ya, kumpulkan';
  $('no').textContent = o.tidak || 'Kembali';

  show('mo');

  const yes = $('yes');
  const no = $('no');

  const off = () => {
    hide('mo');
    yes.onclick = null;
    no.onclick = null;
  };

  yes.onclick = () => { off(); callback(); };
  no.onclick = off;
}

function submit() {
  const unanswered = Q.filter((q, i) => !terjawab(q, state.ans[i])).length;
  const flagged = state.flag.filter(Boolean).length;
  const messages = [];

  if (unanswered) messages.push('masih ada ' + unanswered + ' soal belum dijawab');
  if (flagged) messages.push(flagged + ' soal ditandai ragu-ragu');

  confirmBox(
    messages.length
      ? 'Perhatian: ' + messages.join(' dan ') + '. Tetap kumpulkan jawaban?'
      : 'Semua soal sudah dijawab. Kumpulkan sekarang? Jawaban tidak bisa diubah lagi.',
    selesai
  );
}

$('bs').onclick = submit;

/* ---------- Menghitung nilai ---------- */

function skor(q, a) {
  if (q.correct === null || q.correct === undefined) return null;

  if (q.t === 'pgk') {
    const benar = a.filter(v => q.correct.includes(v)).length;
    return Math.max(0, benar - (a.length - benar)) / q.correct.length;
  }

  if (q.t === 'jd') {
    return q.l.filter((_, j) => a[j] !== '' && Number(a[j]) === q.correct[j]).length / q.l.length;
  }

  return a === q.correct ? 1 : 0;
}

function hitung() {
  let total = 0, benar = 0, salah = 0, kosong = 0;

  Q.forEach((q, index) => {
    const answer = state.ans[index];
    const dijawab = terjawab(q, answer);

    if (!dijawab) kosong++;

    const s = skor(q, answer) ?? 0;
    total += s;

    if (s === 1) benar++;
    else if (dijawab) salah++;
  });

  return {
    ben: benar, sal: salah, kos: kosong, tot: Q.length,
    skor: Math.round(total * 100) / 100,   // jumlah skor soal (boleh pecahan)
    sc: Q.length ? Math.round(total / Q.length * 100) : 0
  };
}

/* ---------- Selesai ---------- */

function selesai() {
  if (state.done && !running) return;

  clearInterval(tick);
  running = false;
  state.done = true;

  sheet(false);
  ['tmr', 'side', 'qs'].forEach(hide);
  show('fin');
  save();

  panel.innerHTML = `
    <div class="gate">
      <div class="logo">${CEK}</div>
      <h2>Remedial selesai</h2>
      <p>Jawabanmu sudah dikumpulkan.</p>
      <div class="sv note"></div>
      <div class="acts2">
        <button class="bg" id="lh">Lihat hasil</button>
        <button class="bp" id="kx">Selesai &amp; keluar</button>
      </div>
    </div>`;

  $('lh').onclick = showHasil;
  $('kx').onclick = keluar;

  showHasil();

  if (state.saved) setSv('ok', 'Hasil tersimpan.');
  else kirim();
}

/* ---------- Keluar ---------- */

function keluar() {
  const out = () => {
    hide('hasil');
    hide('mo');
    clearSave();
    tampilPesan('Jawabanmu sudah dikumpulkan. Nilai akhir di Ketuntasan Belajar diperbarui otomatis. Buka kembali halaman Ketuntasan Belajar untuk melihatnya.',
      'Terima kasih', false);
  };

  if (!state.saved) {
    confirmBox('Hasil belum tersimpan ke server. Tetap keluar?', out,
      { judul: 'Keluar sekarang?', ya: 'Ya, keluar', tidak: 'Batal' });
    return;
  }

  out();
}

/* ---------- Modal hasil ---------- */

function showHasil() {
  const h = hitung();

  // Hasil terbaik dari semua percobaan
  const frac = Math.max(pecahan(h.skor, h.tot), S.prevFrac || 0);
  const akhirBaru = akhirDari(frac);
  const tuntas = adaTarget ? lulus(frac) : h.sc >= 75;
  const sisa = MAKS - (S.ke || 1);

  // Angka di cincin: nilai akhir (bila belum tuntas tidak boleh tampil sama dengan KKTP)
  const angka = adaTarget
    ? (tuntas ? Math.round(akhirBaru) : Math.min(Math.round(akhirBaru), Math.round(k0) - 1))
    : h.sc;

  const color = tuntas ? '#16a34a' : angka >= 50 ? '#f59e0b' : '#dc2626';

  let message;
  if (tuntas) {
    message = adaTarget
      ? 'Nilai akhir naik dari ' + Math.round(a0) + ' menjadi ' + Math.round(akhirBaru) + '. Tuntas!'
      : 'Hebat! Hasil yang sangat baik.';
  } else if (sisa > 0) {
    message = 'Belum mencapai target. Kamu masih punya ' + sisa +
      ' kesempatan. Buka lagi dari halaman Ketuntasan Belajar.';
  } else {
    message = 'Kesempatan remedial sudah habis dan belum mencapai target. Hubungi guru.';
  }

  $('hs').innerHTML = `
    <h3 id="hh">Hasil remedial</h3>
    <p class="who2">${esc(S.nama)} · Kelas ${esc(S.kelas)} · ${esc(S.mapel)} · Kesempatan ${S.ke || 1} dari ${MAKS}</p>
    <svg class="ring" viewBox="0 0 132 132" role="img" aria-label="Nilai akhir ${angka}">
      <circle class="rb" cx="66" cy="66" r="54"/>
      <circle class="rf" id="rg" cx="66" cy="66" r="54"
        style="stroke:${color};stroke-dasharray:${RING};stroke-dashoffset:${RING}"/>
      <text class="rn" x="66" y="74" text-anchor="middle" fill="${color}">${angka}</text>
      <text class="rl" x="66" y="94" text-anchor="middle">${adaTarget ? 'NILAI AKHIR' : 'NILAI'}</text>
    </svg>
    <p class="pesan">${message}</p>
    <div class="stats3">
      <div><b>${h.ben}</b><span>Benar</span></div>
      <div><b>${h.sal}</b><span>Salah</span></div>
      <div><b>${h.kos}</b><span>Kosong</span></div>
    </div>
    <p class="catatan">Yang dipakai adalah hasil remedial terbaik. Nilai akhir paling tinggi sebesar KKTP.</p>
    <div class="sv note"></div>
    <div class="ma">
      <button class="bg hidden" id="rt">Kirim ulang</button>
      <button class="bg" id="tp">Tutup</button>
      <button class="bp" id="kl">Selesai</button>
    </div>`;

  $('tp').onclick = () => hide('hasil');
  $('kl').onclick = keluar;
  $('rt').onclick = kirim;

  if (state.saved) setSv('ok', 'Hasil tersimpan.');

  show('hasil');
  $('kl').focus();

  requestAnimationFrame(() => requestAnimationFrame(() => {
    const ring = $('rg');
    if (ring) ring.style.strokeDashoffset = RING * (1 - Math.min(100, Math.max(0, angka)) / 100);
  }));
}

function setSv(kind, message, retry) {
  document.querySelectorAll('.sv').forEach(element => {
    element.className = 'sv note ' + kind;
    element.textContent = message;
  });

  const retryButton = $('rt');
  if (retryButton) retryButton.classList.toggle('hidden', !retry);
}

/* ---------- Simpan hasil ke remedial/<id> ---------- */

let mengirim = false;
let timerUlang = null;

function jadwalkanUlang() {
  clearTimeout(timerUlang);
  timerUlang = setTimeout(() => { if (S && state.done && !state.saved) kirim(); }, 20000);
}
addEventListener('online', () => { if (S && state.done && !state.saved) kirim(); });

async function kirim() {
  if (mengirim) return;
  mengirim = true;
  clearTimeout(timerUlang);
  setSv('', 'Menyimpan hasil...');

  const h = hitung();
  const lama = Math.max(0, Math.min(S.menit * 60,
    Math.round((Date.now() - (endAt - S.menit * 60000)) / 1000)));
  const ke = S.ke || 1;

  try {
    // Cek ulang tepat sebelum menyimpan
    const ada = await bacaDoc('remedial/' + rid);
    const d = ada.exists() ? ada.data() : {};
    const prev = Number(d.percobaan) || (d.nilai != null ? 1 : 0);

    // Percobaan ini sudah tercatat (mis. pengiriman ganda)
    if (prev >= ke) {
      state.saved = true;
      save();
      setSv('ok', 'Percobaan ini sudah tercatat sebelumnya.');
      mengirim = false;
      return;
    }

    const fracBaru = pecahan(h.skor, h.tot);
    const fracLama = d.skor != null && d.jumlahSoal
      ? d.skor / d.jumlahSoal
      : (d.nilai != null ? Number(d.nilai) / 100 : -1);
    const terbaik = fracBaru >= fracLama;
    const fracPakai = Math.max(fracBaru, fracLama, 0);
    const tuntas = adaTarget ? lulus(fracPakai) : false;

    const riwayat = [
      ...(Array.isArray(d.riwayat) ? d.riwayat : []),
      { ke, nilai: h.sc, skor: h.skor, jumlahSoal: h.tot, benar: h.ben, waktu: Date.now() }
    ];

    const data = {
      kelas, mapel,
      nis: S.nis || '',
      nama: S.nama || '',
      studentId: S.sid || '',
      percobaan: ke,
      riwayat,
      tuntas,
      waktu: Date.now()
    };

    // Kolom hasil utama hanya diganti bila percobaan ini sama atau lebih baik
    if (terbaik) {
      Object.assign(data, {
        paketId: S.paketId || '',
        paketNama: S.paketNama || '',
        nilai: h.sc,
        skor: h.skor,
        benar: h.ben,
        salah: h.sal,
        kosong: h.kos,
        jumlahSoal: h.tot,
        durasi: lama,
        waktuDiberikan: S.menit,
        pelanggaran,
        status: state.otomatis ? 'waktu-habis' : 'selesai'
      });
    }

    await db.doc('remedial/' + rid).set(data, { merge: true });

    // Perbarui rekap milik siswa ini saja (1 baca, 1 tulis)
    try {
      const snap = await bacaDoc('rekap/' + rid);
      if (snap.exists()) {
        const r = snap.data();
        const best = { ...d, ...data };
        if (r.asli != null && r.asli < r.kktp) {
          const baruRekap = {
            remedial: best.nilai,
            akhir: akhirRemedial(r.asli, [r.formatif, r.sumatif, r.ujian], best, r.kktp),
            diperbarui: Date.now()
          };

          // Tuntas: isi kotak kosong milik siswa ini sesuai rencana dari Simpan Rekap
          const p = data.tuntas && r.rencana ? JSON.parse(r.rencana) : null;
          if (p) {
            const kunci = String(data.nis || data.nama);
            await Promise.all(p.kotak.map(([jenis, tp]) => {
              const id = ['remedial', kelas, mapel, jenis, tp, kunci]
                .map(encodeURIComponent).join('|');
              return db.doc('nilai/' + id).set({
                studentId: data.studentId, kelas, mapel, jenis, tp,
                nis: data.nis, nama: data.nama, nilai: p.nilai
              }, { merge: true });
            }));
            Object.assign(baruRekap, {
              asli: r.kktp, akhir: r.kktp,
              formatif: p.formatif, sumatif: p.sumatif, rencana: null
            });
          }

          await db.doc('rekap/' + rid).set(baruRekap, { merge: true });
          if (p) await db.doc('remedial/' + rid).set({ diterapkan: Date.now() }, { merge: true });
        }
      }
    } catch (e) {
      console.warn('Rekap belum diperbarui:', e);
    }

    state.saved = true;
    save();
    setSv('ok', 'Hasil tersimpan.');

  } catch (error) {
    console.error('Gagal menyimpan hasil:', error);
    setSv('err', 'Hasil belum terkirim ke server. Mencoba lagi otomatis; periksa internet bila masih gagal.', true);
    jadwalkanUlang();
  }

  mengirim = false;
}

/* ---------- Memulai ---------- */

async function mulai() {
  statusMuat('Menyiapkan remedial...');

  let dataSesi = null;
  try {
    dataSesi = JSON.parse(localStorage.getItem(KEY) || 'null');
  } catch (error) {
    dataSesi = null;
  }

  // Sesi tersimpan milik remedial lain: dibuang
  if (dataSesi && dataSesi.rid !== rid) {
    clearSave();
    dataSesi = null;
  }

  // Lanjutkan sesi yang terputus (halaman dimuat ulang).
  // Soal diambil dari salinan di perangkat, jadi cepat.
  if (dataSesi && dataSesi.S) {
    S = dataSesi.S;
    S.menit = menitDari(S.menit);

    statusMuat('Melanjutkan remedial...');

    const sesi = dataSesi;
    const error = await loadSoal(sesi).catch(e => e.message);

    if (error) {
      // Jawaban TIDAK dihapus karena koneksi lambat;
      // "Coba lagi" akan melanjutkan sesi yang sama.
      if (error.startsWith('Sesi sebelumnya tidak cocok')) clearSave();
      tampilPesan(error);
    }
    return;
  }

  clearSave();
  await masuk();
}

mulai().catch(error => {
  console.error('Gagal memulai remedial:', error);
  tampilPesan(error.message || 'Terjadi kesalahan saat memulai.');
});