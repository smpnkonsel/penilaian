/* =========================================================
   PAKET.JS — Tambah Paket Soal (versi sederhana)
   - Tanpa login, tanpa token, tanpa jadwal
   - Paket disimpan di koleksi "paketGuru" (Firebase apk-remedial)
   - Guru mengetik namanya; daftar disaring menurut nama itu
========================================================= */

import { db, stamp } from './firebase.js';
import { $, esc, toast, konfirmasi, S } from './util.js';
import { muatSidebar } from './sidebar.js';
import { ambilDokumen } from './storage.js';
import { parseSoalBaru } from './parser.js?v=6';
import { htmlSoal } from './pratinjau.js';
import * as C from './cache.js';

const KOLEKSI_PAKET = 'paketGuru';
const KUNCI_CACHE = 'paketGuru';
const KUNCI_NAMA = 'kw_nama_guru';

// "dibuat" bisa berupa Timestamp Firestore, hasil cache ({seconds}), atau angka
const ms = v => v && typeof v.toMillis === 'function' ? v.toMillis()
  : v && v.seconds ? v.seconds * 1000
  : Number(v) || 0;

/* ---------- Kelas ---------- */

const TINGKAT = ['VII', 'VIII', 'IX'];
const PARALEL = ['A', 'B'];
const DAFTAR_KELAS = TINGKAT.flatMap(t => [t, ...PARALEL.map(p => t + ' ' + p)]);
const ANGKA_KE_ROMAWI = { '7': 'VII', '8': 'VIII', '9': 'IX' };
const labelKelas = k => ANGKA_KE_ROMAWI[String(k || '').trim()] || String(k || '').trim();

function isiPilihanKelas() {
  const sel = $('pkelas');
  if (!sel) return;
  sel.innerHTML = '<option value="">Pilih kelas</option>' +
    DAFTAR_KELAS.map(k => `<option value="${k}">Kelas ${k}</option>`).join('');
}

/* ---------- Format nama ---------- */

const SINGKATAN = new Set([
  'IPA', 'IPS', 'PAS', 'PAT', 'PTS', 'UTS', 'UAS', 'SAS', 'PKN', 'PPKN', 'TIK',
  'PJOK', 'SBK', 'MTK', 'BK', 'PAI', 'UH', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'
]);
const KATA_SAMBUNG = new Set(['dan', 'di', 'ke', 'dari', 'yang', 'untuk']);

function formatNama(teks) {
  return String(teks || '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/\p{L}[\p{L}']*/gu, (kata, posisi) => {
      if (SINGKATAN.has(kata.toUpperCase())) return kata.toUpperCase();
      if (posisi > 0 && KATA_SAMBUNG.has(kata)) return kata;
      return kata.charAt(0).toUpperCase() + kata.slice(1);
    });
}

const kunci = t => formatNama(t).toLowerCase();

/* ---------- Peringatan ---------- */

function peringatan(teks) {
  const w = $('cfgwarn');
  if (!w) { console.warn(teks); return; }
  w.classList.remove('hidden');
  const p = document.createElement('div');
  p.textContent = teks;
  w.appendChild(p);
}

/* ---------- Input tambahan: nama guru dan jenis ujian ---------- */

const DAFTAR_JENIS = [
  ['SAS', 'SAS – Sumatif Akhir Semester'],
  ['PTS', 'PTS – Penilaian Tengah Semester'],
  ['UH', 'UH – Ulangan Harian']
];

function sisipkanSebelumMapel(id, labelTeks, elemen) {
  const mapel = $('pnama');
  if (!mapel || $(id)) return;
  const labelMapel = mapel.previousElementSibling && mapel.previousElementSibling.tagName === 'LABEL'
    ? mapel.previousElementSibling : null;
  const awal = labelMapel || mapel;

  elemen.id = id;
  elemen.className = mapel.className;

  if (labelMapel) {
    const lb = document.createElement('label');
    lb.className = labelMapel.className;
    lb.htmlFor = id;
    lb.textContent = labelTeks;
    awal.before(lb);
  }
  awal.before(elemen);
}

function pasangInputTambahan() {
  // Nama guru
  const nama = document.createElement('input');
  nama.type = 'text';
  nama.placeholder = 'Ketik nama Anda';
  nama.autocomplete = 'off';
  sisipkanSebelumMapel('pguru', 'Nama guru', nama);
  try { nama.value = localStorage.getItem(KUNCI_NAMA) || ''; } catch {}
  nama.addEventListener('input', () => {
    try { localStorage.setItem(KUNCI_NAMA, formatNama(nama.value)); } catch {}
    drawPakets();
  });
  nama.addEventListener('blur', () => { nama.value = formatNama(nama.value); });

  // Jenis ujian
  const jenis = document.createElement('select');
  jenis.innerHTML = DAFTAR_JENIS.map(([k, t]) => `<option value="${esc(k)}">${esc(t)}</option>`).join('');
  sisipkanSebelumMapel('pjenis', 'Jenis ujian', jenis);
}

const namaGuru = () => ($('pguru') ? formatNama($('pguru').value) : '');

/* ---------- Daftar paket ---------- */

const LABEL_SUMBER = { lokal: 'File proyek', github: 'GitHub', drive: 'Google Drive' };
const semuaPaket = () => Array.isArray(S.PAKET) ? S.PAKET : [];

// Hanya paket dengan nama guru yang sama dengan yang diketik
const daftarPaket = () => {
  const n = kunci(namaGuru());
  if (!n) return [];
  return semuaPaket().filter(p => kunci(p.guruNama) === n);
};

/* ---------- Pratinjau ---------- */

function tutupModal() {
  const m = $('pmodal');
  if (!m) return;
  m.classList.add('hidden');
  document.body.style.overflow = '';
}

function bukaModal(judul) {
  let m = $('pmodal');
  if (!m) {
    m = document.createElement('div');
    m.id = 'pmodal';
    m.className = 'pmodal hidden';
    m.innerHTML = `
      <div class="pbox" role="dialog" aria-modal="true" aria-labelledby="pjudul">
        <div class="phead">
          <h3 id="pjudul"></h3>
          <button class="btn" type="button" id="ptutup" aria-label="Tutup">✕</button>
        </div>
        <div class="prev" id="pisi"></div>
      </div>`;
    $('mn').appendChild(m);
    m.addEventListener('click', e => { if (e.target === m) tutupModal(); });
    $('ptutup').onclick = tutupModal;
    document.addEventListener('keydown', e => { if (e.key === 'Escape') tutupModal(); });
  }
  $('pjudul').textContent = judul;
  m.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  return $('pisi');
}

async function preview(i) {
  const paket = daftarPaket()[i];
  const judul = paket ? ((paket.jenis ? paket.jenis + ' ' : '') + (paket.nama || 'Paket soal')) : 'Paket soal';
  const box = bukaModal(judul);
  box.textContent = 'Memuat soal...';

  try {
    if (!paket) throw new Error('Paket soal tidak ditemukan.');
    const buffer = await ambilDokumen(paket);
    if (typeof mammoth === 'undefined') throw new Error('Library Mammoth belum dimuat.');
    const hasil = await mammoth.convertToHtml({ arrayBuffer: buffer });
    const qs = parseSoalBaru(hasil.value);
    if (!qs.length) throw new Error('Tidak ada soal yang terbaca. Periksa format DOCX.');
    box.innerHTML = htmlSoal(qs);
    box.scrollTop = 0;
  } catch (error) {
    console.error('Gagal membaca paket:', error);
    box.innerHTML = `<div class="msg err" style="margin:0">${esc(error.message || 'Gagal membaca dokumen.')}</div>`;
  }
}

/* ---------- Hapus ---------- */

async function hapusPaket(i) {
  const paket = daftarPaket()[i];
  if (!paket || !paket.id) return;

  const yakin = await konfirmasi({
    judul: 'Hapus paket soal?',
    pesan: 'Paket "' + ((paket.jenis ? paket.jenis + ' ' : '') + (paket.nama || 'paket ini')) + '" akan dihapus permanen.',
    ya: 'Hapus', batal: 'Batal', bahaya: true
  });
  if (!yakin) return;

  try {
    await db.doc(KOLEKSI_PAKET + '/' + paket.id).delete();
    S.PAKET = semuaPaket().filter(p => p.id !== paket.id);
    C.tulisCache(KUNCI_CACHE, S.PAKET);
    drawPakets();
    toast('Paket soal dihapus.');
  } catch (error) {
    console.error('Gagal menghapus paket:', error);
    toast('Gagal menghapus: ' + (error.message || error.code || 'Kesalahan Firestore'));
  }
}

/* ---------- Gambar daftar ---------- */

function drawPakets() {
  const container = $('pakets');
  if (!container) return;

  if (!namaGuru()) {
    container.innerHTML = '<div class="empty">Ketik nama guru untuk melihat paket Anda.</div>';
    return;
  }

  const list = daftarPaket();
  if (!list.length) {
    container.innerHTML = '<div class="empty">Belum ada paket soal.</div>';
    return;
  }

  container.innerHTML = list.map((p, i) => `
    <div class="card">
      <div class="pk">
        <div>
          <b>${esc(formatNama(p.nama) || 'Paket Tanpa Nama')}</b>
          <small>${p.jenis ? '<b>' + esc(p.jenis) + '</b> · ' : ''}${p.kelas ? 'Kelas ' + esc(labelKelas(p.kelas)) + ' · ' : ''}${esc(LABEL_SUMBER[p.sumber || 'drive'] || p.sumber)}</small>
        </div>
        <div class="acts">
          <button class="btn" type="button" data-v="${i}">Lihat soal</button>
          <button class="btn d" type="button" data-h="${i}" ${S.ok ? '' : 'disabled'}>Hapus</button>
        </div>
      </div>
    </div>`).join('');

  container.querySelectorAll('[data-v]').forEach(b => { b.onclick = () => preview(Number(b.dataset.v)); });
  container.querySelectorAll('[data-h]').forEach(b => { b.onclick = () => hapusPaket(Number(b.dataset.h)); });
}

/* ---------- Form ---------- */

function tampilError(pesan) {
  const box = $('perr');
  if (!box) return;
  box.textContent = pesan;
  box.classList.remove('hidden');
}

function bersihkanError() {
  const box = $('perr');
  if (!box) return;
  box.textContent = '';
  box.classList.add('hidden');
}

function ambilIdDrive(teks) {
  const t = String(teks || '').trim();
  if (!t) return '';
  let m = t.match(/\/d\/([a-zA-Z0-9_-]{10,})/);
  if (m) return m[1];
  m = t.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (m) return m[1];
  if (/^[a-zA-Z0-9_-]{10,}$/.test(t)) return t;
  return '';
}

function buatId(nama, kelas) {
  const slug = (kelas + '-' + nama)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30) || 'paket';
  return slug + '-' + Date.now().toString(36);
}

async function simpanPaket() {
  bersihkanError();

  const file = ambilIdDrive($('pid').value);
  const guruNama = namaGuru();
  const jenis = $('pjenis') ? $('pjenis').value : '';
  const mapel = formatNama($('pnama').value);
  const kelas = $('pkelas').value;

  if (!file) return tampilError('Link atau ID Google Drive tidak valid.');
  if (!guruNama) return tampilError('Nama guru wajib diisi.');
  if (!jenis) return tampilError('Jenis ujian wajib dipilih.');
  if (!mapel) return tampilError('Nama mapel wajib diisi.');
  if (!DAFTAR_KELAS.includes(kelas)) return tampilError('Kelas wajib dipilih.');

  const tombol = $('psimpan');
  tombol.disabled = true;

  try {
    const id = buatId(jenis + ' ' + mapel, kelas);
    const data = { nama: mapel, jenis, mapel, kelas, sumber: 'drive', file, guruNama };

    await db.doc(KOLEKSI_PAKET + '/' + id).set({ ...data, dibuat: stamp() });

    S.PAKET = [{ id, ...data, dibuat: Date.now() }, ...semuaPaket()];
    C.tulisCache(KUNCI_CACHE, S.PAKET);
    drawPakets();

    $('pid').value = '';
    $('pnama').value = '';
    $('pjenis').value = 'SAS';
    $('pkelas').value = '';
    document.dispatchEvent(new Event('paket:tersimpan'));
    toast('Paket soal berhasil disimpan.');

  } catch (error) {
    console.error('Gagal menyimpan paket soal:', error);
    tampilError('Gagal menyimpan paket: ' + (error.message || error.code || 'Kesalahan Firestore'));
  } finally {
    tombol.disabled = false;
  }
}

/* ---------- Muat dari Firestore (sekali, cache 15 menit) ---------- */

async function muatPaket() {
  try {
    let data = C.bacaCache(KUNCI_CACHE, 15);
    if (!data) {
      const snap = await db.collection(KOLEKSI_PAKET).get();
      data = snap.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .sort((a, b) => ms(b.dibuat) - ms(a.dibuat));
      C.tulisCache(KUNCI_CACHE, data);
    }
    S.PAKET = data;
    S.ok = true;
  } catch (error) {
    console.error('Gagal memuat paket:', error);
    S.ok = false;
    peringatan('Gagal memuat paket dari server: ' + (error.message || error.code || error));
  }
  drawPakets();
}

/* ---------- Mulai ---------- */

S.PAKET = [];
S.ok = false;

isiPilihanKelas();
pasangInputTambahan();

const tombolSimpan = $('psimpan');
if (tombolSimpan) tombolSimpan.addEventListener('click', simpanPaket);

const inputNama = $('pnama');
if (inputNama) inputNama.addEventListener('blur', () => { inputNama.value = formatNama(inputNama.value); });

try { await muatSidebar(); }
catch (error) { peringatan('Sidebar gagal dimuat: ' + (error.message || error)); }

drawPakets();
muatPaket();