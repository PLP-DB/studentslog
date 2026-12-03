/**
 * js/firebase-core.js (v4)
 * แกนกลางเชื่อมต่อระบบยืนยันตัวตน ฐานข้อมูล และ Google Sheets Bridge
 * - รองรับหลายตำแหน่ง (Multi-Role) และสิทธิ์ครูนอนหอแทนชั่วคราว (subDorm)
 * - ตรวจยืนยันการบันทึกลงตารางด้วย GET checkCase + เทียบ Fingerprint อัตโนมัติ (แก้ปัญหาเบราว์เซอร์แจ้งส่งไม่สำเร็จทั้งที่ลงชีตแล้ว)
 * - คิวส่งซ้ำอัตโนมัติ (Auto-Retry Queue) เมื่อกลับมาออนไลน์
 * - รองรับคำขอแก้ไขข้อมูลส่วนตัว/ตำแหน่ง (profileRequests) และการนำเข้าบุคลากรแบบ Smart Merge
 */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  doc, getDoc, getDocs, setDoc, deleteDoc, addDoc, writeBatch,
  collection, query, onSnapshot, serverTimestamp, Timestamp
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

const RETRY_STORAGE_KEY = 'plp_sheet_retry_queue_v4';

function localTodayISO() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function buildCaseFingerprintLocal(obj) {
  const syms = Array.isArray(obj.symptoms) ? obj.symptoms.join(', ') : String(obj.symptoms || '');
  const refs = Array.isArray(obj.referral) ? obj.referral.join(', ') : String(obj.referral || '');
  return [
    String(obj.sender || '').trim(),
    syms.trim(),
    String(obj.service || '').trim(),
    String(obj.status || '').trim(),
    String(obj.continuousCare || '').trim(),
    refs.trim(),
    String(obj.hospital || '').trim(),
    String(obj.note || '').trim()
  ].join('|');
}

function buildStaffFingerprintLocal(obj) {
  const name = String(obj.name || '').trim();
  const rawEmail = String(obj.email || '').trim().toLowerCase();
  const email = rawEmail.includes('@') ? rawEmail : '';
  const roles = Array.isArray(obj.roles) && obj.roles.length
    ? [...new Set(obj.roles.map(r => String(r || '').trim()).filter(Boolean))]
    : ['general'];
  const dormId = roles.includes('dorm') ? String(obj.dormId || '').trim() : '';
  const className = roles.includes('homeroom') ? String(obj.className || '').trim() : '';
  const particle = (obj.particle === 'ครับ' || obj.particle === 'ค่ะ') ? obj.particle : 'ค่ะ';
  const active = obj.active === false ? '0' : '1';
  return [name, email, roles.slice().sort().join(','), dormId, className, particle, active].join('|');
}

export const FB = {
  auth,
  db,
  Timestamp,
  currentUser: null,
  userProfile: null,
  bridgeConfig: { url: '', secret: 'PLP-BRIDGE-2569' },
  unsubscribers: [],
  queryCache: {},
  _retryRunning: false,
  _onRetryFlushCallback: null,

  setBridgeConfig(url, secret) {
    this.bridgeConfig = {
      url: String(url || '').trim(),
      secret: String(secret || 'PLP-BRIDGE-2569').trim()
    };
  },

  setRetryCallback(fn) {
    this._onRetryFlushCallback = typeof fn === 'function' ? fn : null;
  },

  isSubDormActiveToday(subDorm, refDateISO = localTodayISO()) {
    if (!subDorm || subDorm.active !== true || !subDorm.dormId) return false;
    if (subDorm.startDate && refDateISO < subDorm.startDate) return false;
    if (subDorm.endDate && refDateISO > subDorm.endDate) return false;
    return true;
  },

  normalizeProfile(email, data) {
    const rawRoles = Array.isArray(data.roles) && data.roles.length
      ? data.roles
      : (data.role ? [data.role] : ['general']);
    const roles = [...new Set(rawRoles.filter(Boolean))];
    const subDorm = data.subDorm || null;
    const subActive = this.isSubDormActiveToday(subDorm);
    const effectiveRoles = subActive && !roles.includes('dorm') ? [...roles, 'dorm'] : [...roles];

    return {
      email,
      ...data,
      roles,
      effectiveRoles,
      activeSubDorm: subActive ? subDorm : null,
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

  /* --- อ่านครั้งเดียว + แคชในหน่วยความจำ (ประหยัดโควตาสำหรับกราฟสถิติ) --- */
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

  async callBridgeGet(action, extraParams = {}) {
    const { url, secret } = this.bridgeConfig;
    if (!url) throw new Error('ยังไม่ได้ใส่ลิงก์เชื่อมต่อ Google Sheets');
    const sep = url.includes('?') ? '&' : '?';
    const qs = new URLSearchParams({ action, secret, ...extraParams }).toString();
    const res = await fetch(`${url}${sep}${qs}`, { method: 'GET' });
    const json = await res.json();
    if (json.status !== 'success') throw new Error(json.message || 'ระบบเชื่อมชีตตอบกลับผิดพลาด');
    return json;
  },

  async callBridgePost(bodyObj) {
    const { url, secret } = this.bridgeConfig;
    if (!url) throw new Error('ยังไม่ได้ตั้งค่าลิงก์เชื่อมต่อ Google Sheets');
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ secret, ...bodyObj })
    });
    const json = await res.json();
    if (json.status !== 'success') {
      const err = new Error(json.message || 'ระบบเชื่อมชีตตอบกลับผิดพลาด');
      err.isBridgeAppError = true;
      throw err;
    }
    return json;
  },

  /* ========================================================================
   * คิวส่งซ้ำอัตโนมัติ (Auto-Retry Queue) เมื่อสัญญาณอินเทอร์เน็ตกลับมา
   * ======================================================================== */
  getRetryQueue() {
    try {
      const raw = localStorage.getItem(RETRY_STORAGE_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  },

  saveRetryQueue(list) {
    try {
      localStorage.setItem(RETRY_STORAGE_KEY, JSON.stringify(list || []));
    } catch (_) {}
  },

  enqueueSheetRetry(caseId, payload) {
    const list = this.getRetryQueue().filter(x => x.caseId !== caseId);
    list.push({ caseId, payload, queuedAt: Date.now() });
    this.saveRetryQueue(list);
  },

  dequeueSheetRetry(caseId) {
    const list = this.getRetryQueue().filter(x => x.caseId !== caseId);
    this.saveRetryQueue(list);
  },

  async flushRetryQueue() {
    if (this._retryRunning || !navigator.onLine || !this.bridgeConfig.url) return { synced: 0, remaining: this.getRetryQueue().length };
    const queue = this.getRetryQueue();
    if (!queue.length) return { synced: 0, remaining: 0 };

    this._retryRunning = true;
    let syncedCount = 0;
    try {
      for (const item of queue) {
        const res = await this._pushCaseToSheetWithVerify(item.caseId, item.payload);
        if (res.sheetOk) {
          this.dequeueSheetRetry(item.caseId);
          await this.saveDocMerge(['infirmaryCases', item.caseId], {
            sheetSyncStatus: 'SYNCED',
            sheetRow: res.row || null,
            sheetSyncError: ''
          });
          syncedCount++;
        }
      }
      if (syncedCount > 0 && this._onRetryFlushCallback) {
        this._onRetryFlushCallback(syncedCount, this.getRetryQueue().length);
      }
    } finally {
      this._retryRunning = false;
    }
    return { synced: syncedCount, remaining: this.getRetryQueue().length };
  },

  /* --- ส่งเคสขึ้น GAS POST + ตรวจยืนยันผ่าน GET checkCase หาก POST ติด Redirect/CORS --- */
  async _pushCaseToSheetWithVerify(caseId, payload) {
    const expectedFp = buildCaseFingerprintLocal(payload);

    // 1. ตรวจก่อนว่าในชีตมีข้อมูลตรงกันอยู่แล้วหรือไม่ (ป้องกันส่งซ้ำตอน Retry)
    try {
      const pre = await this.callBridgeGet('checkCase', { caseId });
      if (pre.found && pre.fingerprint === expectedFp) {
        return { sheetOk: true, row: pre.row, verifiedBy: 'pre_check' };
      }
    } catch (_) {}

    // 2. ยิง POST เขียนลงแท็บ "บันทึกเจ็บป่วย_App"
    try {
      const res = await this.callBridgePost({
        action: 'upsertInfirmaryCase',
        caseId,
        data: payload
      });
      return { sheetOk: true, row: res.row, mode: res.mode, verifiedBy: 'post' };
    } catch (postErr) {
      // 3. หาก POST ติดปัญหา Redirect/CORS บนคอมหรือมือถือ -> รอ 800ms แล้วตรวจยืนยันด้วย GET checkCase
      await new Promise(r => setTimeout(r, 800));
      try {
        const verify = await this.callBridgeGet('checkCase', { caseId });
        if (verify.found && verify.fingerprint === expectedFp) {
          return { sheetOk: true, row: verify.row, verifiedBy: 'get_verify' };
        }
        return { sheetOk: false, error: 'ข้อมูลยังส่งไปไม่ถึงตาราง (ระบบจะส่งซ้ำให้อัตโนมัติเมื่อเน็ตพร้อม)' };
      } catch (verifyErr) {
        return { sheetOk: false, error: verifyErr.message || postErr.message || 'ไม่สามารถเชื่อมต่อตารางได้' };
      }
    }
  },

  async writeSyncedStudents(publicBuckets, medicalBuckets, summary, mode = 'manual') {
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
      lastStudentSyncIso: new Date().toISOString(),
      lastStudentSyncBy: syncedBy,
      lastStudentSyncMode: mode,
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

  /* --- บันทึกเคสเรือนพยาบาลลงระบบ + ตรวจยืนยันลงตารางจริง --- */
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

    if (basePayload.isLegacySheet) {
      await this.saveDocMerge(['infirmaryCases', id], { sheetSyncStatus: 'LEGACY_ONLY' });
      return { id, sheetOk: true, legacyOnly: true };
    }

    if (!this.bridgeConfig.url) {
      await this.saveDocMerge(['infirmaryCases', id], {
        sheetSyncStatus: 'FAILED',
        sheetSyncError: 'ยังไม่ได้ตั้งค่าลิงก์เชื่อมต่อชีต'
      });
      return { id, sheetOk: false, error: 'ยังไม่ได้ตั้งค่าลิงก์เชื่อมต่อชีต' };
    }

    if (!navigator.onLine) {
      this.enqueueSheetRetry(id, basePayload);
      await this.saveDocMerge(['infirmaryCases', id], {
        sheetSyncStatus: 'FAILED',
        sheetSyncError: 'ไม่มีสัญญาณอินเทอร์เน็ต (เข้าคิวส่งอัตโนมัติแล้ว)'
      });
      return { id, sheetOk: false, queued: true, error: 'ไม่มีสัญญาณอินเทอร์เน็ต ระบบจะส่งลงตารางให้อัตโนมัติเมื่อเน็ตกลับมา' };
    }

    const res = await this._pushCaseToSheetWithVerify(id, basePayload);
    if (res.sheetOk) {
      this.dequeueSheetRetry(id);
      await this.saveDocMerge(['infirmaryCases', id], {
        sheetSyncStatus: 'SYNCED',
        sheetRow: res.row || null,
        sheetSyncError: ''
      });
      return { id, sheetOk: true, row: res.row };
    } else {
      this.enqueueSheetRetry(id, basePayload);
      await this.saveDocMerge(['infirmaryCases', id], {
        sheetSyncStatus: 'FAILED',
        sheetSyncError: res.error || 'ส่งข้อมูลลงตารางไม่สำเร็จ'
      });
      return { id, sheetOk: false, queued: true, error: res.error };
    }
  },

  async deleteInfirmaryCase(caseDoc) {
    if (!caseDoc || !caseDoc.id) throw new Error('ไม่พบรหัสเคส');
    this.dequeueSheetRetry(caseDoc.id);
    await deleteDoc(doc(db, 'infirmaryCases', caseDoc.id));
    this.invalidateCache('infirmary');

    let sheetDeleted = false;
    let sheetNote = 'ไม่ได้ลบในตารางเดิม (เป็นข้อมูลประวัติเก่า)';

    if (!caseDoc.isLegacySheet && this.bridgeConfig.url) {
      try {
        const res = await this.callBridgePost({
          action: 'deleteInfirmaryCase',
          caseId: caseDoc.id
        });
        sheetDeleted = Boolean(res.deleted);
        sheetNote = sheetDeleted
          ? 'ลบข้อมูลออกจากตารางเรียบร้อย'
          : 'ไม่พบแถวในตาราง (ลบออกจากระบบเรียบร้อย)';
      } catch (err) {
        // ตรวจยืนยันด้วย GET checkCase เผื่อ POST ลบเสร็จแล้วแต่ติด Redirect
        await new Promise(r => setTimeout(r, 700));
        try {
          const chk = await this.callBridgeGet('checkCase', { caseId: caseDoc.id });
          if (!chk.found) {
            sheetDeleted = true;
            sheetNote = 'ลบข้อมูลออกจากตารางเรียบร้อย';
          } else {
            sheetNote = 'ลบออกจากระบบแล้ว แต่ลบในตารางไม่สำเร็จ';
          }
        } catch (_) {
          sheetNote = 'ลบออกจากระบบแล้ว แต่ไม่สามารถยืนยันการลบในตารางได้';
        }
      }
    }

    await this.logAudit(`ลบเคสเรือนพยาบาล: ${caseDoc.studentNameNoTitle || caseDoc.id} (${caseDoc.date || '-'}) · ${sheetNote}`, true);
    return { sheetDeleted, sheetNote };
  },

  /* ========================================================================
   * ซิงก์บุคลากรสองทางกับแท็บ StaffData (ระบบ → ชีต + ตรวจยืนยันด้วย GET checkStaff)
   * ======================================================================== */
  async syncStaffRowToSheet(staffData, matchMeta = {}) {
    if (!this.bridgeConfig.url) {
      return { sheetOk: false, skipped: true, error: 'ยังไม่ได้ตั้งค่าลิงก์ GAS Web App URL' };
    }
    const expectedFp = buildStaffFingerprintLocal(staffData);
    try {
      const res = await this.callBridgePost({
        action: 'upsertStaffRow',
        data: staffData,
        match: matchMeta
      });
      return { sheetOk: true, mode: res.mode, row: res.row };
    } catch (postErr) {
      if (postErr.isBridgeAppError) return { sheetOk: false, error: postErr.message };
      await new Promise(r => setTimeout(r, 750));
      try {
        const chk = await this.callBridgeGet('checkStaff', {
          email: staffData.email || '',
          name: staffData.name || ''
        });
        if (chk.found && chk.fingerprint === expectedFp) {
          return { sheetOk: true, row: chk.row, verifiedBy: 'get_verify' };
        }
        return { sheetOk: false, error: postErr.message || 'ส่งข้อมูลลง StaffData ไม่สำเร็จ' };
      } catch (verifyErr) {
        return { sheetOk: false, error: verifyErr.message || postErr.message };
      }
    }
  },

  async deleteStaffRowFromSheet(name, email = '') {
    if (!this.bridgeConfig.url) return { sheetOk: false, skipped: true };
    try {
      const res = await this.callBridgePost({ action: 'deleteStaffRow', name, email });
      return { sheetOk: true, deleted: Boolean(res.deleted), row: res.row };
    } catch (postErr) {
      await new Promise(r => setTimeout(r, 700));
      try {
        const chk = await this.callBridgeGet('checkStaff', { email, name });
        return { sheetOk: !chk.found, deleted: !chk.found };
      } catch (_) {
        return { sheetOk: false, error: postErr.message };
      }
    }
  },

  async pushAllStaffToSheet(staffArray) {
    if (!this.bridgeConfig.url) throw new Error('ยังไม่ได้ตั้งค่าลิงก์ GAS Web App URL');
    const list = (staffArray || []).filter(x => x && String(x.name || '').trim());
    try {
      const res = await this.callBridgePost({
        action: 'pushAllStaff',
        staff: list
      });
      return { sheetOk: true, ...res };
    } catch (postErr) {
      if (postErr.isBridgeAppError) throw postErr;
      await new Promise(r => setTimeout(r, 1200));
      const check = await this.callBridgeGet('pullStaff');
      const sheetFps = new Set((check.staff || []).map(r => buildStaffFingerprintLocal(r)));
      const allMatched = list.length > 0 && list.every(r => sheetFps.has(buildStaffFingerprintLocal(r)));
      if (allMatched) {
        return { sheetOk: true, total: list.length, verifiedBy: 'pull_verify' };
      }
      throw new Error('ข้อมูลยังส่งลงแท็บ StaffData ไม่ครบ (ตรวจสอบว่า Deploy Code.gs v4.1 เป็น New version และตั้งชื่อแท็บ StaffData ตรงแล้ว)');
    }
  },

  /* ========================================================================
   * คำขอแก้ไขข้อมูลส่วนตัวและตำแหน่ง (รออนุมัติจากผู้ดูแลระบบ)
   * ======================================================================== */
  async submitProfileRequest(reqPayload) {
    return addDoc(collection(db, 'profileRequests'), {
      ...reqPayload,
      requesterEmail: this.userProfile?.email || '',
      status: 'PENDING',
      createdAt: serverTimestamp()
    });
  },

  async approveProfileRequest(reqDoc, existingUserDoc) {
    const oldEmail = String(reqDoc.requesterEmail || '').toLowerCase();
    const newEmail = String(reqDoc.requestedEmail || oldEmail).trim().toLowerCase();
    const roles = Array.isArray(reqDoc.requestedRoles) && reqDoc.requestedRoles.length
      ? reqDoc.requestedRoles
      : (existingUserDoc?.roles || ['general']);

    const mergedUser = {
      ...(existingUserDoc || {}),
      name: String(reqDoc.requestedName || existingUserDoc?.name || '').trim(),
      role: roles[0],
      roles,
      dormId: roles.includes('dorm') ? (reqDoc.requestedDormId || existingUserDoc?.dormId || 'chai1') : '',
      className: roles.includes('homeroom') ? (reqDoc.requestedClassName || existingUserDoc?.className || '') : '',
      particle: reqDoc.requestedParticle || existingUserDoc?.particle || 'ค่ะ',
      active: true
    };
    delete mergedUser.id;

    // กรณีเปลี่ยนอีเมล: สร้างเอกสารอีเมลใหม่และปิดใช้งานอีเมลเก่า
    await this.saveDocMerge(['users', newEmail], mergedUser);
    if (newEmail !== oldEmail && oldEmail) {
      await this.saveDocMerge(['users', oldEmail], {
        active: false,
        migratedTo: newEmail
      });
    }

    await this.saveDocMerge(['profileRequests', reqDoc.id], {
      status: 'APPROVED',
      reviewedBy: this.userProfile?.name || this.userProfile?.email || 'admin',
      reviewedAt: serverTimestamp()
    });

    await this.logAudit(`อนุมัติคำขอแก้ไขข้อมูล: ${mergedUser.name} (${oldEmail}${newEmail !== oldEmail ? ' → ' + newEmail : ''})`);
    return { email: newEmail, ...mergedUser };
  },

  async rejectProfileRequest(reqId, reason = '') {
    await this.saveDocMerge(['profileRequests', reqId], {
      status: 'REJECTED',
      rejectReason: String(reason || '').trim(),
      reviewedBy: this.userProfile?.name || this.userProfile?.email || 'admin',
      reviewedAt: serverTimestamp()
    });
    await this.logAudit(`ไม่อนุมัติคำขอแก้ไขข้อมูล (${reqId}): ${reason || 'ไม่ระบุเหตุผล'}`);
  }
};

// สั่งล้างคิวส่งซ้ำอัตโนมัติทันทีเมื่ออุปกรณ์กลับมาออนไลน์
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    FB.flushRetryQueue().catch(() => {});
  });
  setInterval(() => {
    if (navigator.onLine && FB.bridgeConfig.url && FB.getRetryQueue().length > 0) {
      FB.flushRetryQueue().catch(() => {});
    }
  }, 120000);
}
