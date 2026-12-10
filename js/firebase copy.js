// Koneksi Firebase (Firestore). Dibuat sebagai adapter kecil supaya app.js tetap sederhana.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getFirestore, collection, doc, setDoc, deleteDoc, onSnapshot,
  getDocs, getDoc, writeBatch, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyB9kC1MVlRbwAMe8Xl4le9VHbNqShehYOs",
  authDomain: "apk-penilaian-264fd.firebaseapp.com",
  projectId: "apk-penilaian-264fd",
  storageBucket: "apk-penilaian-264fd.firebasestorage.app",
  messagingSenderId: "534943971614",
  appId: "1:534943971614:web:965526511ebc79b59af10f",
  measurementId: "G-D42Z9Q9S0K"
};

const app = initializeApp(firebaseConfig);
const fs = getFirestore(app);

export const db = {
  collection: nama => ({
    onSnapshot: (next, err) => onSnapshot(
      collection(fs, nama),
      snap => next({ docs: snap.docs.map(d => ({ id: d.id, data: () => d.data() })) }),
      err
    ),
    get: async () => {
      const snap = await getDocs(collection(fs, nama));
      return { docs: snap.docs.map(d => ({ id: d.id, data: () => d.data() })) };
    }
  }),
  batch: () => {
    const b = writeBatch(fs);
    return {
      set: (path, data, opt) => { const [k, i] = path.split("/"); b.set(doc(fs, k, i), data, opt || {}); },
      commit: () => b.commit()
    };
  },
  doc: path => {
    const [kol, id] = path.split("/");
    const ref = doc(fs, kol, id);
    return {
      set: (data, opt) => setDoc(ref, data, opt || {}),
      delete: () => deleteDoc(ref),
      get: () => getDoc(ref)          // BARU: baca 1 dokumen saja (1 read)
    };
  }
};

export const stamp = () => serverTimestamp();