// Koneksi Firebase (Firestore).
// Dibuat sebagai adapter kecil supaya app.js tetap sederhana.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAnalytics } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-analytics.js";
import {
  getFirestore, collection, doc, getDoc, getDocs, setDoc, deleteDoc,
  onSnapshot, writeBatch, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyD-cLCP8IV-Z6CetTujeOCpZM5XT3Apirg",
  authDomain: "apk-remedial.firebaseapp.com",
  projectId: "apk-remedial",
  storageBucket: "apk-remedial.firebasestorage.app",
  messagingSenderId: "534424476763",
  appId: "1:534424476763:web:230ed1ee384e2b977a737e",
  measurementId: "G-W91R7DFP5Z"
};

const app = initializeApp(firebaseConfig);
const fs = getFirestore(app);
getAnalytics(app);

// Samakan bentuk hasil query: { docs: [{ id, data() }] }
const bungkus = snap => ({
  docs: snap.docs.map(d => ({ id: d.id, data: () => d.data() }))
});

export const db = {
  collection: nama => {
    const ref = collection(fs, nama);
    return {
      onSnapshot: (next, err) => onSnapshot(ref, snap => next(bungkus(snap)), err),
      get: async () => bungkus(await getDocs(ref))
    };
  },

  // path berbentuk "koleksi/id"
  doc: path => {
    const ref = doc(fs, path);
    return {
      get: () => getDoc(ref), // baca 1 dokumen saja (1 read)
      set: (data, opt = {}) => setDoc(ref, data, opt),
      delete: () => deleteDoc(ref)
    };
  },

  batch: () => {
    const b = writeBatch(fs);
    return {
      set: (path, data, opt = {}) => { b.set(doc(fs, path), data, opt); },
      commit: () => b.commit()
    };
  }
};

export const stamp = () => serverTimestamp();