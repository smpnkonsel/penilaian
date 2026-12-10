// Koneksi Firebase — satu adapter kompatibel untuk modul aplikasi.
// Pembacaan get() dipaginasi dan di-cache; listener identik digabung.
// Batch menerima path string maupun DocumentReference (API modular Firestore).
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, setDoc, deleteDoc, onSnapshot, getDocs, getDoc,
  query, where, orderBy, limit, startAfter, documentId, writeBatch, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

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
export const fsdb = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
});
const fs = fsdb;

const UKURAN = 100;
const TTL_ADAPTER = 60 * 1000;
const cache = new Map();
const pendengar = new Map();
const semuaPerubahan = new Set();
const timerSegar = new Map();
const pembungkus = d => ({ id: d.id, data: () => d.data() });

async function ambilHalaman(nama, filter) {
  const hasil = [];
  let kursor = null;
  for (let h = 0; h < 100; h++) {
    const q = query(collection(fs, nama), ...filter.map(f => where(f[0], f[1], f[2])),
      orderBy(documentId()), ...(kursor ? [startAfter(kursor)] : []), limit(UKURAN));
    const snap = await getDocs(q);
    snap.docs.forEach(d => hasil.push(pembungkus(d)));
    if (snap.docs.length < UKURAN) break;
    kursor = snap.docs[snap.docs.length - 1];
  }
  return { docs: hasil };
}
const kunci = (nama, filter) => nama + "|" + JSON.stringify(filter);
function muatDocs(nama, filter, paksa = false) {
  const key = kunci(nama, filter), c = cache.get(key);
  if (!paksa && c && Date.now() - c.t < TTL_ADAPTER) return c.janji;
  const janji = ambilHalaman(nama, filter);
  cache.set(key, { t: Date.now(), janji });
  janji.catch(() => cache.delete(key));
  return janji;
}
function bersihCache(nama) {
  for (const key of cache.keys()) if (key.startsWith(nama + "|")) cache.delete(key);
}
function saatTulis(nama, jenis) {
  bersihCache(nama);
  semuaPerubahan.forEach(fn => { try { fn(nama, jenis); } catch (e) { console.error(e); } });
  clearTimeout(timerSegar.get(nama));
  timerSegar.set(nama, setTimeout(() => {
    pendengar.forEach(p => {
      if (p.nama !== nama) return;
      muatDocs(p.nama, p.filter, true)
        .then(r => p.fns.forEach(fn => fn.next(r)))
        .catch(e => p.fns.forEach(fn => fn.err?.(e)));
    });
  }, 250));
}
function pathDokumen(refOrPath) {
  if (typeof refOrPath === "string") {
    const parts = refOrPath.split("/").filter(Boolean);
    if (parts.length !== 2) throw new Error("Path dokumen harus berbentuk koleksi/id: " + refOrPath);
    return doc(fs, parts[0], parts[1]);
  }
  if (refOrPath && typeof refOrPath.path === "string") return refOrPath;
  if (refOrPath?.ref && typeof refOrPath.ref.path === "string") return refOrPath.ref;
  throw new Error("Referensi dokumen tidak valid.");
}
function bungkusDoc(ref, nama) {
  return {
    ref,
    set: async (data, opt) => { await setDoc(ref, data, opt || {}); saatTulis(nama, "set"); },
    delete: async () => { await deleteDoc(ref); saatTulis(nama, "delete"); },
    get: () => getDoc(ref)
  };
}
function bangunQuery(nama, filter) {
  return {
    where: (field, op, value) => bangunQuery(nama, [...filter, [field, op, value]]),
    doc: id => bungkusDoc(doc(fs, nama, String(id)), nama),
    onSnapshot: (next, err) => {
      const key = kunci(nama, filter);
      let p = pendengar.get(key);
      if (!p) pendengar.set(key, p = { nama, filter, fns: new Set() });
      const fn = { next, err };
      p.fns.add(fn);
      muatDocs(nama, filter).then(next).catch(e => err?.(e));
      return () => { p.fns.delete(fn); if (!p.fns.size) pendengar.delete(key); };
    },
    get: () => muatDocs(nama, filter)
  };
}

export const db = {
  collection: nama => bangunQuery(nama, []),
  doc: path => {
    const ref = pathDokumen(path);
    return bungkusDoc(ref, ref.parent.id);
  },
  batch: () => {
    const ops = [];
    return {
      set: (refOrPath, data, opt) => { ops.push(["set", pathDokumen(refOrPath), data, opt]); },
      delete: refOrPath => { ops.push(["delete", pathDokumen(refOrPath)]); },
      commit: async () => {
        for (let i = 0; i < ops.length; i += 450) {
          const batch = writeBatch(fs);
          ops.slice(i, i + 450).forEach(([kind, ref, data, opt]) => {
            if (kind === "set") batch.set(ref, data, opt || {});
            else batch.delete(ref);
          });
          await batch.commit();
        }
        [...new Set(ops.map(([, ref]) => ref.parent.id))].forEach(n => saatTulis(n, "batch"));
      }
    };
  },
  bersihCache,
  saatBerubah: fn => { semuaPerubahan.add(fn); return () => semuaPerubahan.delete(fn); }
};
export const stamp = () => serverTimestamp();
export {
  collection, doc, getDoc, getDocs, onSnapshot, query, where, orderBy,
  limit, startAfter, documentId, writeBatch, serverTimestamp
};
export default app;
