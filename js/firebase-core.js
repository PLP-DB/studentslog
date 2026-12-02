/**
 * js/firebase-core.js
 * แกนกลางเชื่อมต่อ Firebase Auth + Firestore (รองรับ Offline + Real-Time Sync)
 * ใช้งานผ่าน ES Module CDN โดยไม่ต้องติดตั้ง Node.js
 */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  doc, getDoc, setDoc, updateDoc, addDoc, collection, query, where, orderBy,
  onSnapshot, serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

// 1. นำค่า firebaseConfig จากขั้นที่ 1 มาวางแทนตรงนี้
const firebaseConfig = {
  apiKey: "AIzaSyBbR2t5pDSX0GydbWN64gE-lxu-FQXZHaU",
  authDomain: "plp-studentslog.firebaseapp.com",
  projectId: "plp-studentslog",
  storageBucket: "plp-studentslog.firebasestorage.app",
  messagingSenderId: "440101214551",
  appId: "1:440101214551:web:ce02ccf139150b82004612"
};

// (ทางเลือก) URL ของ GAS Webhook สำหรับเขียนเคสเรือนพยาบาลลงชีตเดิมอัตโนมัติ
const GAS_BRIDGE_URL = "";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: 'select_account' });

// เปิด Offline Persistence ให้ครูหอนอนจิ้มต่อได้แม้ Wi-Fi หอหลุดชั่วคราว
const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
});

export const FB = {
  auth,
  db,
  currentUser: null,
  userProfile: null,
  unsubscribers: [],

  /* --- ล็อกอิน / ล็อกเอาต์ --- */
  async loginWithGoogle() {
    return signInWithPopup(auth, provider);
  },

  async logout() {
    this.clearListeners();
    this.currentUser = null;
    this.userProfile = null;
    return signOut(auth);
  },

  /* --- ตรวจสถานะล็อกอิน + เช็กสิทธิ์ใน users/{email} --- */
  watchAuth(onReady, onSignedOut, onUnauthorized) {
    return onAuthStateChanged(auth, async (user) => {
      this.clearListeners();
      if (!user || !user.email) {
        this.currentUser = null;
        this.userProfile = null;
        onSignedOut();
        return;
      }

      const email = user.email.toLowerCase();
      try {
        const snap = await getDoc(doc(db, 'users', email));
        if (!snap.exists() || snap.data().active !== true) {
          await signOut(auth);
          onUnauthorized(email);
          return;
        }
        this.currentUser = user;
        this.userProfile = { email, ...snap.data() };
        onReady(this.userProfile);
      } catch (err) {
        console.error('Auth profile error:', err);
        onUnauthorized(email, err.message);
      }
    });
  },

  clearListeners() {
    this.unsubscribers.forEach(fn => { try { fn(); } catch (_) {} });
    this.unsubscribers = [];
  },

  /* --- ตัวช่วยฟังข้อมูลสด (Real-Time Listener) --- */
  watchDoc(pathSegments, callback) {
    const ref = doc(db, ...pathSegments);
    const unsub = onSnapshot(ref, (snap) => {
      callback(snap.exists() ? snap.data() : null);
    }, (err) => console.error('watchDoc error:', pathSegments.join('/'), err));
    this.unsubscribers.push(unsub);
    return unsub;
  },

  watchCollection(colName, constraints, callback) {
    const q = query(collection(db, colName), ...constraints);
    const unsub = onSnapshot(q, (snap) => {
      callback(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    }, (err) => console.error('watchCollection error:', colName, err));
    this.unsubscribers.push(unsub);
    return unsub;
  },

  /* --- บันทึกแบบ Merge (ปลอดภัย ไม่ทับข้อมูลของอีกฝ่ายที่แก้พร้อมกัน) --- */
  async saveDocMerge(pathSegments, payload) {
    const ref = doc(db, ...pathSegments);
    return setDoc(ref, {
      ...payload,
      updatedAt: serverTimestamp(),
      updatedBy: this.userProfile?.name || this.userProfile?.email || 'system'
    }, { merge: true });
  },

  /* --- บันทึกประวัติการแก้ไข (Audit Log) --- */
  async logAudit(action, flag = false) {
    return addDoc(collection(db, 'auditLogs'), {
      actor: this.userProfile?.name || this.userProfile?.email || 'unknown',
      role: this.userProfile?.role || '',
      action,
      flag,
      createdAt: serverTimestamp()
    });
  },

  /* --- บันทึกเคสเรือนพยาบาลลง Firestore + ส่งต่อไปเขียนลงชีตเดิมเบื้องหลัง --- */
  async saveInfirmaryCase(caseId, data) {
    const id = caseId || ('C' + Date.now());
    await this.saveDocMerge(['infirmaryCases', id], { id, ...data });

    // ส่งไปเขียนลง Google Sheet เดิมของเรือนพยาบาลแบบไม่บล็อกหน้าจอ
    if (GAS_BRIDGE_URL) {
      fetch(GAS_BRIDGE_URL, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'upsertInfirmaryCase', caseId: id, data })
      }).catch(err => console.warn('Sheet write-back warning:', err));
    }
    return id;
  }
};
