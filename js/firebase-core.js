/**
 * js/firebase-core.js (Round 2)
 * แกนกลางเชื่อมต่อ Firebase Auth + Cloud Firestore + GAS Bridge (2 ชีต)
 */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  doc, getDoc, setDoc, addDoc, writeBatch, collection, query, onSnapshot, serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

// 1. นำค่า firebaseConfig จาก Firebase Console มาวางแทนตรงนี้ (หากวางในไฟล์เดิมแล้วให้ก๊อปค่ามาใส่)
const firebaseConfig = {
  apiKey: "AIzaSyBbR2t5pDSX0GydbWN64gE-lxu-FQXZHaU",
  authDomain: "plp-studentslog.firebaseapp.com",
  projectId: "plp-studentslog",
  storageBucket: "plp-studentslog.firebasestorage.app",
  messagingSenderId: "440101214551",
  appId: "1:440101214551:web:ce02ccf139150b82004612"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: 'select_account' });

const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
});

export const FB = {
  auth,
  db,
  currentUser: null,
  userProfile: null,
  bridgeConfig: { url: '', secret: 'PLP-BRIDGE-2569' },
  unsubscribers: [],

  setBridgeConfig(url, secret) {
    this.bridgeConfig = {
      url: String(url || '').trim(),
      secret: String(secret || 'PLP-BRIDGE-2569').trim()
    };
  },

  async loginWithGoogle() {
    return signInWithPopup(auth, provider);
  },

  async logout() {
    this.clearListeners();
    this.currentUser = null;
    this.userProfile = null;
    return signOut(auth);
  },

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

  async saveDocMerge(pathSegments, payload) {
    const ref = doc(db, ...pathSegments);
    return setDoc(ref, {
      ...payload,
      updatedAt: serverTimestamp(),
      updatedBy: this.userProfile?.name || this.userProfile?.email || 'system'
    }, { merge: true });
  },

  async logAudit(action, flag = false) {
    return addDoc(collection(db, 'auditLogs'), {
      actor: this.userProfile?.name || this.userProfile?.email || 'unknown',
      role: this.userProfile?.role || '',
      action,
      flag,
      createdAt: serverTimestamp()
    });
  },

  /* --- เรียกคำสั่ง GET ไปยัง GAS Bridge --- */
  async callBridgeGet(action) {
    const { url, secret } = this.bridgeConfig;
    if (!url) throw new Error('ยังไม่ได้ใส่ลิงก์ GAS Web App URL');
    const sep = url.includes('?') ? '&' : '?';
    const fullUrl = `${url}${sep}action=${encodeURIComponent(action)}&secret=${encodeURIComponent(secret)}`;
    const res = await fetch(fullUrl, { method: 'GET' });
    const json = await res.json();
    if (json.status !== 'success') throw new Error(json.message || 'GAS Bridge ตอบกลับผิดพลาด');
    return json;
  },

  /* --- เขียนข้อมูลนักเรียนและยาที่ดึงจาก StudentData ลง Firestore --- */
  async writeSyncedStudents(publicBuckets, medicalBuckets, summary) {
    const batch = writeBatch(db);
    const buckets = ['chai1', 'chai2', 'chai3', 'chai4', 'ying1', 'ying2', 'day', 'homeschool'];
    const syncedBy = this.userProfile?.name || this.userProfile?.email || 'admin';

    buckets.forEach(bKey => {
      batch.set(doc(db, 'students', bKey), {
        items: publicBuckets[bKey] || {},
        updatedAt: serverTimestamp(),
        updatedBy: syncedBy
      });
      batch.set(doc(db, 'studentMedical', bKey), {
        items: medicalBuckets[bKey] || {},
        updatedAt: serverTimestamp(),
        updatedBy: syncedBy
      });
    });

    batch.set(doc(db, 'config', 'syncMeta'), {
      lastStudentSyncAt: serverTimestamp(),
      lastStudentSyncBy: syncedBy,
      summary: summary || {}
    }, { merge: true });

    await batch.commit();
  },

  /* --- นำเข้าประวัติเจ็บป่วยเก่าจากชีต "บันทึกเจ็บป่วย" ลง Firestore --- */
  async importInfirmaryHistoryBatch(casesList) {
    const chunkSize = 400;
    for (let i = 0; i < casesList.length; i += chunkSize) {
      const batch = writeBatch(db);
      const chunk = casesList.slice(i, i + chunkSize);
      chunk.forEach(c => {
        batch.set(doc(db, 'infirmaryCases', c.id), {
          ...c,
          importedFromSheet: true,
          updatedAt: serverTimestamp()
        }, { merge: true });
      });
      await batch.commit();
    }
  },

  /* --- บันทึกเคสเรือนพยาบาลลง Firestore + ส่งไปเขียนลงชีต "บันทึกเจ็บป่วย" A–Q --- */
  async saveInfirmaryCase(caseId, data) {
    const id = caseId || ('C' + Date.now());
    const actor = this.userProfile?.name || this.userProfile?.email || 'พยาบาล';
    const payload = { id, ...data, updatedBy: actor };

    await this.saveDocMerge(['infirmaryCases', id], payload);

    const { url, secret } = this.bridgeConfig;
    if (url) {
      fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          secret,
          action: 'upsertInfirmaryCase',
          caseId: id,
          data: payload
        })
      }).catch(err => console.warn('Sheet write-back warning:', err));
    }
    return id;
  }
};
