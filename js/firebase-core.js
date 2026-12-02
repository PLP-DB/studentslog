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
  doc, getDoc, getDocs, setDoc, deleteDoc, addDoc, writeBatch,
  collection, query, onSnapshot, serverTimestamp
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
  queryCache: {},

  setBridgeConfig(url, secret) {
    this.bridgeConfig = {
      url: String(url || '').trim(),
      secret: String(secret || 'PLP-BRIDGE-2569').trim()
    };
  },

  normalizeProfile(email, data) {
    const rawRoles = Array.isArray(data.roles) && data.roles.length
      ? data.roles
      : (data.role ? [data.role] : ['general']);
    const roles = [...new Set(rawRoles.filter(Boolean))];
    return {
      email,
      ...data,
      roles,
      role: roles[0] || 'general'
    };
  },

  async loginWithGoogle() {
    return signInWithPopup(auth, provider);
  },

  async logout() {
    this.clearListeners();
    this.queryCache = {};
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
        this.userProfile = this.normalizeProfile(email, snap.data());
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

  /* --- อ่านครั้งเดียว + แคชในหน่วยความจำ (ประหยัดโควตา Read สำหรับกราฟสถิติ) --- */
  async getCollectionOnce(cacheKey, colName, constraints = [], forceRefresh = false) {
    if (!forceRefresh && this.queryCache[cacheKey]) {
      return this.queryCache[cacheKey];
    }
    const q = query(collection(db, colName), ...constraints);
    const snap = await getDocs(q);
    const rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    this.queryCache[cacheKey] = rows;
    return rows;
  },

  invalidateCache(prefix = '') {
    if (!prefix) { this.queryCache = {}; return; }
    Object.keys(this.queryCache).forEach(k => {
      if (k.startsWith(prefix)) delete this.queryCache[k];
    });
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

  async callBridgePost(bodyObj) {
    const { url, secret } = this.bridgeConfig;
    if (!url) throw new Error('ยังไม่ได้ตั้งค่า GAS Web App URL');
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ secret, ...bodyObj })
    });
    const json = await res.json();
    if (json.status !== 'success') throw new Error(json.message || 'GAS ตอบกลับผิดพลาด');
    return json;
  },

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

  async importInfirmaryHistoryBatch(casesList) {
    const chunkSize = 400;
    for (let i = 0; i < casesList.length; i += chunkSize) {
      const batch = writeBatch(db);
      const chunk = casesList.slice(i, i + chunkSize);
      chunk.forEach(c => {
        batch.set(doc(db, 'infirmaryCases', c.id), {
          ...c,
          sheetSyncStatus: 'SYNCED',
          importedFromSheet: true,
          updatedAt: serverTimestamp()
        }, { merge: true });
      });
      await batch.commit();
    }
    this.invalidateCache('infirmary');
  },

  /* --- บันทึกเคสเรือนพยาบาลลง Firestore + ตรวจผลเขียนลงแท็บ "บันทึกเจ็บป่วย_App" --- */
  async saveInfirmaryCase(caseId, data) {
    const id = caseId || ('C' + Date.now());
    const actor = this.userProfile?.name || this.userProfile?.email || 'พยาบาล';
    const basePayload = {
      id,
      ...data,
      isLegacySheet: Boolean(data.isLegacySheet),
      sheetSyncStatus: 'PENDING',
      sheetSyncError: '',
      updatedBy: actor
    };

    await this.saveDocMerge(['infirmaryCases', id], basePayload);
    this.invalidateCache('infirmary');

    // หากเป็นเคสเก่าจากแท็บเดิม "บันทึกเจ็บป่วย" จะไม่เขียนทับชีตเดิม (ป้องกันกระทบ ARRAYFORMULA)
    if (basePayload.isLegacySheet) {
      await this.saveDocMerge(['infirmaryCases', id], { sheetSyncStatus: 'LEGACY_ONLY' });
      return { id, sheetOk: true, legacyOnly: true };
    }

    if (!this.bridgeConfig.url) {
      await this.saveDocMerge(['infirmaryCases', id], {
        sheetSyncStatus: 'FAILED',
        sheetSyncError: 'ยังไม่ได้ตั้งค่าลิงก์ GAS Web App URL'
      });
      return { id, sheetOk: false, error: 'ยังไม่ได้ตั้งค่าลิงก์ GAS Web App URL' };
    }

    try {
      const res = await this.callBridgePost({
        action: 'upsertInfirmaryCase',
        caseId: id,
        data: basePayload
      });
      await this.saveDocMerge(['infirmaryCases', id], {
        sheetSyncStatus: 'SYNCED',
        sheetRow: res.row || null,
        sheetSyncError: ''
      });
      return { id, sheetOk: true, row: res.row };
    } catch (err) {
      console.warn('Sheet sync failed:', err);
      await this.saveDocMerge(['infirmaryCases', id], {
        sheetSyncStatus: 'FAILED',
        sheetSyncError: err.message || 'ส่งข้อมูลลงชีตไม่สำเร็จ'
      });
      return { id, sheetOk: false, error: err.message };
    }
  },

  /* --- ลบเคสเรือนพยาบาล (ลบใน Firestore + ลบแถวในแท็บ "บันทึกเจ็บป่วย_App" หากไม่ใช่เคสเก่า) --- */
  async deleteInfirmaryCase(caseDoc) {
    if (!caseDoc || !caseDoc.id) throw new Error('ไม่พบรหัสเคส');
    await deleteDoc(doc(db, 'infirmaryCases', caseDoc.id));
    this.invalidateCache('infirmary');

    let sheetDeleted = false;
    let sheetNote = 'ไม่ได้ลบในชีตเดิม (เป็นประวัติเก่าจากแท็บ "บันทึกเจ็บป่วย")';

    if (!caseDoc.isLegacySheet && this.bridgeConfig.url) {
      try {
        const res = await this.callBridgePost({
          action: 'deleteInfirmaryCase',
          caseId: caseDoc.id
        });
        sheetDeleted = Boolean(res.deleted);
        sheetNote = sheetDeleted
          ? `ลบแถวที่ ${res.row} ในแท็บ "บันทึกเจ็บป่วย_App" เรียบร้อย`
          : 'ไม่พบแถวในแท็บ "บันทึกเจ็บป่วย_App" (ลบออกจากระบบเรียบร้อย)';
      } catch (err) {
        sheetNote = `ลบออกจากแอปแล้ว แต่ลบในชีตไม่สำเร็จ (${err.message})`;
      }
    }

    await this.logAudit(`ลบเคสเรือนพยาบาล: ${caseDoc.studentNameNoTitle || caseDoc.id} (${caseDoc.date || '-'}) · ${sheetNote}`, true);
    return { sheetDeleted, sheetNote };
  }
};
