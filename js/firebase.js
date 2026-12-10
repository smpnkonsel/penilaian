// Koneksi Firebase (Firestore) — SDK modular v9+
// `db`   : adapter lama (collection/doc/batch) — API SAMA, jadi modul lama tetap jalan,
//          tetapi di dalamnya sudah hemat: query dipaginasi (limit 100), di-cache, tanpa listener ganda,
//          batch dipecah otomatis per 500 operasi.
// `fsdb` : instance Firestore modular, dipakai app.js untuk query baru (where/limit/count).

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, setDoc, deleteDoc, onSnapshot, getDocs, getDoc, getCountFromServer,
  query, where, orderBy, limit, startAfter, documentId, writeBatch, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
// App Check (aktifkan setelah punya site key reCAPTCHA v3):
// import { initializeAppCheck, ReCaptchaV3Provider } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app-check.js";

const firebaseConfig = {
  apiKey: "AIzaSyC6Nr14ZCfmW2pqyhOWBUfIDYWL8e3pBfg",
  authDomain: "apk-penilaian-b61a6.firebaseapp.com",
  projectId: "apk-penilaian-b61a6",
  storageBucket: "apk-penilaian-b61a6.firebasestorage.app",
  messagingSenderId: "898713101497",
  appId: "1:898713101497:web:cb65681e2e6aea2f686768",
  measurementId: "G-R4110GPY23"
};

const app = initializeApp(firebaseConfig);

// Untuk localhost, set self.FIREBASE_APPCHECK_DEBUG_TOKEN = true sebelum baris ini.
// initializeAppCheck(app, { provider: new ReCaptchaV3Provider("SITE_KEY"), isTokenAutoRefreshEnabled: true });

// Cache offline + multi-tab
export const fsdb = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
});
const fs = fsdb;

/* ---------- pembaca ber-halaman + cache ---------- */

const UKURAN = 100;            // harus <= batas limit di firestore.rules
const TTL_ADAPTER = 5 * 60 * 1000;
const cache = new Map();       // kunci -> { t, janji }
const pendengar = new Map();   // kunci -> { nama, filter, fns:Set }
const pembungkus = d => ({ id: d.id, data: () => d.data() });

async function ambilHalaman(nama, filter) {
  const hasil = [];
  let kursor = null;
  for (let h = 0; h < 100; h++) {
    const q = query(
      collection(fs, nama),
      ...filter.map(f => where(f[0], f[1], f[2])),
      orderBy(documentId()),
      ...(kursor ? [startAfter(kursor)] : []),
      limit(UKURAN)
    );
    const snap = await getDocs(q);
    snap.docs.forEach(d => hasil.push(pembungkus(d)));
    if (snap.docs.length < UKURAN) break;
    kursor = snap.docs[snap.docs.length - 1];
  }
  return { docs: hasil };
}

const kunci = (nama, filter) => nama + "|" + JSON.stringify(filter);

function muatDocs(nama, filter, paksa) {
  const k = kunci(nama, filter);
  const c = cache.get(k);
  if (!paksa && c && Date.now() - c.t < TTL_ADAPTER) return c.janji;
  const janji = ambilHalaman(nama, filter);
  cache.set(k, { t: Date.now(), janji });
  janji.catch(() => cache.delete(k));
  return janji;
}

function bersihCache(nama) {
  [...cache.keys()].filter(k => k.startsWith(nama + "|")).forEach(k => cache.delete(k));
}

const semuaPerubahan = new Set(); // callback (nama, jenis) untuk app.js
let timerSegar = new Map();

// Setelah ada penulisan lewat adapter: hapus cache, beri tahu app.js, dan
// segarkan pendengar yang terdaftar (digabung 2 detik agar tidak boros read).
function saatTulis(nama, jenis) {
  bersihCache(nama);
  semuaPerubahan.forEach(f => f(nama, jenis));
  clearTimeout(timerSegar.get(nama));
  timerSegar.set(nama, setTimeout(() => {
    pendengar.forEach((p, k) => {
      if (p.nama !== nama) return;
      muatDocs(p.nama, p.filter, true).then(r => p.fns.forEach(fn => fn.next(r))).catch(e => p.fns.forEach(fn => fn.err && fn.err(e)));
    });
  }, 2000));
}

function bangunQuery(nama, filter) {
  return {
    where: (f, op, v) => bangunQuery(nama, [...filter, [f, op, v]]),

    // Tidak lagi realtime: satu kali baca ber-halaman (di-cache, dedupe),
    // lalu disegarkan otomatis setelah ada penulisan lewat adapter ini.
    onSnapshot: (next, err) => {
      const k = kunci(nama, filter);
      let p = pendengar.get(k);
      if (!p) pendengar.set(k, (p = { nama, filter, fns: new Set() }));
      const fn = { next, err };
      p.fns.add(fn);
      muatDocs(nama, filter).then(next).catch(e => err && err(e));
      return () => { // unsubscribe
        p.fns.delete(fn);
        if (!p.fns.size) pendengar.delete(k);
      };
    },

    get: () => muatDocs(nama, filter)
  };
}

/* ---------- ADAPTER (API lama dipertahankan) ---------- */

export const db = {
  collection: nama => bangunQuery(nama, []),

  batch: () => {
    const ops = [];
    return {
      set: (path, data, opt) => { ops.push(["set", path, data, opt]); },
      delete: path => { ops.push(["delete", path]); },
      // dipecah otomatis per 500 operasi (batas Firestore)
      commit: async () => {
        for (let i = 0; i < ops.length; i += 500) {
          const b = writeBatch(fs);
          ops.slice(i, i + 500).forEach(([jenis, path, data, opt]) => {
            const [k, id] = path.split("/");
            if (jenis === "set") b.set(doc(fs, k, id), data, opt || {});
            else b.delete(doc(fs, k, id));
          });
          await b.commit();
        }
        new Set(ops.map(o => o[1].split("/")[0])).forEach(n => saatTulis(n, "batch"));
      }
    };
  },

  doc: path => {
    const [kol, id] = path.split("/");
    const ref = doc(fs, kol, id);
    return {
      set: async (data, opt) => { await setDoc(ref, data, opt || {}); saatTulis(kol, "set"); },
      delete: async () => { await deleteDoc(ref); saatTulis(kol, "delete"); },
      get: async () => getDoc(ref)
    };
  },

  // dipakai app.js
  bersihCache,
  saatBerubah: fn => semuaPerubahan.add(fn)
};

export const stamp = () => serverTimestamp();

export {
  collection, doc, getDoc, getDocs, getCountFromServer, onSnapshot,
  query, where, orderBy, limit, startAfter, documentId, writeBatch, serverTimestamp
};
export default app;