/**
 * js/firebase-core.js (v4.9.24 — Auto preEntry for Entry ATK Cases + Scoped Monthly Stats + Stable Session)
 * แกนกลางเชื่อมต่อระบบยืนยันตัวตน ฐานข้อมูล และ Google Sheets Bridge
 * - ป้องกัน initializeFirestore() ซ้ำด้วย getApps()/try-catch getFirestore()
 * - รองรับหลายตำแหน่ง (Multi-Role) และสิทธิ์ครูนอนหอแทนชั่วคราว (subDorm)
 * - ตรวจยืนยันการบันทึกลงตารางด้วย GET checkCase + เทียบ Fingerprint อัตโนมัติ
 * - คิวส่งซ้ำอัตโนมัติ (Auto-Retry Queue) เมื่อกลับมาออนไลน์
 * - เพิ่ม Wrapper (getDocsQuery / setDocPath / updateDocPath / deleteDocPath) สำหรับ Sandbox Safe Mode
 * - เพิ่ม renameHospitalInCases(oldName, newName) และรองรับ preEntry + idCardBookLogs
 */
import { initializeApp, getApps, getApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged,
  setPersistence, browserLocalPersistence
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  initializeFirestore, getFirestore,
  persistentLocalCache, persistentMultipleTabManager, memoryLocalCache,
  terminate, clearIndexedDbPersistence,
  doc, getDoc, getDocFromCache, getDocs, setDoc, updateDoc, deleteDoc, addDoc, writeBatch,
  collection, query, where, documentId, onSnapshot, serverTimestamp, Timestamp
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

// 1. นำค่า firebaseConfig จาก Firebase Console มาวางแทนตรงนี้ (หากวางในไฟล์เดิมแล้วให้ก๊อปค่ามาใส่)
const firebaseConfig = {
  apiKey: "AIzaSyBeX_pXlYU3iniRpR34crolCLAbCQIpXNc",
  authDomain: "plp-studentslog.firebaseapp.com",
  projectId: "plp-studentslog",
  storageBucket: "plp-studentslog.firebasestorage.app",
  messagingSenderId: "440101214551",
  appId: "1:440101214551:web:ce02ccf139150b82004612"
};

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);
// บังคับเก็บ Session ไว้บน localStorage เพื่อกันมือถือบางรุ่นล้าง IndexedDB แล้วเด้ง Log out
const _authPersistenceReady = setPersistence(auth, browserLocalPersistence).catch(() => {});
const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: 'select_account' });

const FS_HEAL_TS_KEY = 'plp_fs_heal_ts_v1';
const FS_FORCE_MEM_KEY = 'plp_fs_force_mem_v1';
const PROFILE_CACHE_PREFIX = 'plp_user_profile_v4_';

let _forceMemorySession = false;
try {
  _forceMemorySession = sessionStorage.getItem(FS_FORCE_MEM_KEY) === '1';
} catch (_) {}

let db;
let _fsCacheMode = 'persistent';
try {
  if (_forceMemorySession) {
    db = initializeFirestore(app, {
      localCache: memoryLocalCache(),
      experimentalAutoDetectLongPolling: true
    });
    _fsCacheMode = 'memory_fallback';
  } else {
    db = initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
      experimentalAutoDetectLongPolling: true
    });
    _fsCacheMode = 'persistent';
  }
} catch (_) {
  try {
    db = initializeFirestore(app, {
      localCache: memoryLocalCache(),
      experimentalAutoDetectLongPolling: true
    });
    _fsCacheMode = 'memory_fallback';
  } catch (__) {
    db = getFirestore(app);
  }
}

const RETRY_STORAGE_KEY = 'plp_sheet_retry_queue_v4';

function isFirestoreAssertionError(errLike) {
  const msg = String(
    (errLike && (errLike.message || errLike.reason?.message || errLike.reason || errLike)) || ''
  );
  return msg.includes('INTERNAL ASSERTION FAILED') || msg.includes('Unexpected state');
}

function isPermissionDeniedError(err) {
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  return code === 'permission-denied' || msg.includes('missing or insufficient permissions');
}

function isTransientNetworkError(err) {
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  return (
    !navigator.onLine ||
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    code === 'failed-precondition' ||
    msg.includes('client is offline') ||
    msg.includes('network') ||
    msg.includes('failed to fetch') ||
    msg.includes('internal assertion failed')
  );
}

async function wipeFirestoreIndexedDbOnly() {
  try { await terminate(db); } catch (_) {}
  try { await clearIndexedDbPersistence(db); } catch (_) {}
  // สำรองกรณี IndexedDB ค้างจน clearIndexedDbPersistence ปิดไม่ได้ (ลบเฉพาะ DB ของ Firestore ไม่แตะ Auth/localStorage)
  if (typeof indexedDB !== 'undefined') {
    const namesToDelete = new Set();
    if (firebaseConfig.projectId) {
      namesToDelete.add(`firestore/[DEFAULT]/${firebaseConfig.projectId}/main`);
    }
    try {
      if (typeof indexedDB.databases === 'function') {
        const dbs = await indexedDB.databases();
        (dbs || []).forEach(info => {
          if (info?.name && info.name.startsWith('firestore/')) namesToDelete.add(info.name);
        });
      }
    } catch (_) {}
    await Promise.all(Array.from(namesToDelete).map(name => new Promise(resolve => {
      try {
        const req = indexedDB.deleteDatabase(name);
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
        req.onblocked = () => resolve();
        setTimeout(resolve, 1500);
      } catch (_) { resolve(); }
    })));
  }
}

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

function cleanSymptomTextLocal(v) {
  const s = String(v ?? '')
    .replace(/[\[\]"'“”‘’`´]/g, '')
    .replace(/^[\s,;:\-]+|[\s,;:\-]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return (!s || s === '-' || s.toLowerCase() === 'null' || s.toLowerCase() === 'undefined') ? '' : s;
}

function parseSymptomsLocal(raw, symMaster = []) {
  if (Array.isArray(raw)) return raw.map(cleanSymptomTextLocal).filter(Boolean);
  let rem = cleanSymptomTextLocal(raw);
  if (!rem) return [];
  const found = [];
  const sorted = [...(symMaster || [])].map(cleanSymptomTextLocal).filter(Boolean).sort((a, b) => b.length - a.length);
  for (const term of sorted) {
    if (rem.includes(term)) { found.push(term); rem = rem.split(term).join(' '); }
  }
  rem.split(',').map(cleanSymptomTextLocal).filter(Boolean).forEach(x => found.push(x));
  return found;
}

function isEntryAtkSymptomLabel(sym) {
  const s = String(sym || '').replace(/\s+/g, ' ').trim().toLowerCase();
  if (!s) return false;
  return s.includes('รับเข้า') && (s.includes('atk') || s.includes('covid') || s.includes('โควิด'));
}

function isEntryAtkCaseLocal(c, symMaster = []) {
  if (!c || typeof c !== 'object') return false;
  if (c.preEntry === true) return true;
  const syms = parseSymptomsLocal(c.symptoms, symMaster);
  if (syms.some(isEntryAtkSymptomLabel)) return true;
  const rawSymStr = Array.isArray(c.symptoms) ? c.symptoms.join(' ') : String(c.symptoms || '');
  return isEntryAtkSymptomLabel(rawSymStr);
}

export const FB = {
  auth,
  db,
  Timestamp,
  cacheMode: _fsCacheMode,
  projectId: firebaseConfig.projectId || '',
  currentUser: null,
  userProfile: null,
  bridgeConfig: { url: '', secret: 'PLP-BRIDGE-2569' },
  unsubscribers: [],
  queryCache: {},
  _retryRunning: false,
  _healingFs: false,
  _onRetryFlushCallback: null,

  getCachedUserProfile(email) {
    if (!email) return null;
    try {
      const raw = localStorage.getItem(`${PROFILE_CACHE_PREFIX}${email.toLowerCase()}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return (parsed && parsed.active === true) ? parsed : null;
    } catch (_) {
      return null;
    }
  },

  saveCachedUserProfile(email, data) {
    if (!email || !data) return;
    try {
      localStorage.setItem(`${PROFILE_CACHE_PREFIX}${email.toLowerCase()}`, JSON.stringify({ ...data, _cachedAt: Date.now() }));
    } catch (_) {}
  },

  clearCachedUserProfile(email) {
    if (!email) return;
    try { localStorage.removeItem(`${PROFILE_CACHE_PREFIX}${email.toLowerCase()}`); } catch (_) {}
  },

  async handleFirestoreFatalError(errLike) {
    if (this._healingFs || !isFirestoreAssertionError(errLike)) return false;
    this._healingFs = true;
    console.warn('Detected Firestore INTERNAL ASSERTION FAILED — starting auto-recovery...');

    let prevHealAt = 0;
    try { prevHealAt = Number(sessionStorage.getItem(FS_HEAL_TS_KEY) || '0'); } catch (_) {}
    const recentlyHealed = prevHealAt > 0 && (Date.now() - prevHealAt) < 90000;

    try {
      sessionStorage.setItem(FS_HEAL_TS_KEY, String(Date.now()));
      if (recentlyHealed) {
        // หากเพิ่งล้างแคชแล้วยังติด Error ซ้ำใน 90 วินาที -> สลับเป็นโหมด Memory ชั่วคราวในรอบนี้กันลูปรีโหลด
        sessionStorage.setItem(FS_FORCE_MEM_KEY, '1');
      } else {
        sessionStorage.removeItem(FS_FORCE_MEM_KEY);
      }
    } catch (_) {}

    await Promise.race([
      wipeFirestoreIndexedDbOnly(),
      new Promise(r => setTimeout(r, 2500))
    ]);

    window.location.reload();
    return true;
  },

  async resetFirestoreCache() {
    this._healingFs = true;
    try {
      sessionStorage.removeItem(FS_FORCE_MEM_KEY);
      sessionStorage.setItem(FS_HEAL_TS_KEY, String(Date.now()));
    } catch (_) {}
    await Promise.race([
      wipeFirestoreIndexedDbOnly(),
      new Promise(r => setTimeout(r, 2500))
    ]);
    window.location.reload();
  },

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
    await _authPersistenceReady;
    await setPersistence(auth, browserLocalPersistence).catch(() => {});
    return signInWithPopup(auth, provider);
  },

  async logout() {
    const prevEmail = this.userProfile?.email || this.currentUser?.email || '';
    if (prevEmail) this.clearCachedUserProfile(prevEmail);
    this.clearListeners();
    this.queryCache = {};
    this.currentUser = null;
    this.userProfile = null;
    return signOut(auth);
  },

  async refreshAuthToken(force = true) {
    const u = auth.currentUser || this.currentUser;
    if (!u || typeof u.getIdToken !== 'function') return false;
    try {
      await u.getIdToken(Boolean(force));
      // ให้เวลา Firestore client รับ Token ชุดใหม่จาก Auth SDK
      await new Promise(r => setTimeout(r, 250));
      return true;
    } catch (_) {
      return false;
    }
  },

  watchAuth(onReady, onSignedOut, onUnauthorized) {
    let realUnsub = null;
    let disposed = false;

    const attach = () => {
      if (disposed) return;
      realUnsub = onAuthStateChanged(auth, async (user) => {
        this.clearListeners();
        if (!user || !user.email) {
          this.currentUser = null;
          this.userProfile = null;
          onSignedOut();
          return;
        }

        const email = user.email.toLowerCase();
        const userRef = doc(db, 'users', email);

        const loadUserDocWithFallback = async () => {
          // ตรวจสอบให้แน่ใจว่ามี ID Token พร้อมแนบไปกับคำขอแรก (กันอาการ PWA ซ้อนเบราว์เซอร์)
          if (navigator.onLine) {
            try { await user.getIdToken(false); } catch (_) {}
          }
          try {
            return await getDoc(userRef);
          } catch (firstErr) {
            if (await this.handleFirestoreFatalError(firstErr)) return null;

            // กรณีเปิดแอปซ้อนกับเบราว์เซอร์บนเครื่องเดียวกันแล้ว Token เก่า/ยังไม่ซิงก์ -> รีเฟรช Token ใหม่แล้วลองอ่านซ้ำ
            if (isPermissionDeniedError(firstErr) && navigator.onLine) {
              try {
                await user.getIdToken(true);
                await new Promise(r => setTimeout(r, 450));
                return await getDoc(userRef);
              } catch (retryPermErr) {
                if (await this.handleFirestoreFatalError(retryPermErr)) return null;
                throw retryPermErr;
              }
            }

            if (!isTransientNetworkError(firstErr)) throw firstErr;
            // ลองอ่านจากแคช Firestore ในเครื่องก่อนกรณีอยู่ในจุดอับสัญญาณ
            try {
              const cachedSnap = await getDocFromCache(userRef);
              if (cachedSnap.exists()) return cachedSnap;
            } catch (_) {}
            // ถ้าออนไลน์อยู่แต่เน็ตสะดุด ให้ลองดึงซ้ำอีก 1 รอบหลัง 800ms
            if (navigator.onLine) {
              await new Promise(r => setTimeout(r, 800));
              return await getDoc(userRef);
            }
            throw firstErr;
          }
        };

        try {
          const snap = await loadUserDocWithFallback();
          if (!snap) return; // กำลังรีโหลดซ่อมแคชอัตโนมัติ
          if (!snap.exists() || snap.data().active !== true) {
            this.clearCachedUserProfile(email);
            onUnauthorized(email);
            return;
          }
          const profileData = snap.data();
          this.saveCachedUserProfile(email, profileData);
          this.currentUser = user;
          this.userProfile = this.normalizeProfile(email, profileData);
          onReady(this.userProfile);
        } catch (err) {
          console.error('Auth profile error:', err);
          if (await this.handleFirestoreFatalError(err)) return;
          // หากอยู่ในจุดอับสัญญาณ/เน็ตหลุด แต่เคยยืนยันตัวตนผ่านเครื่องนี้แล้ว -> ใช้โปรไฟล์แคชเข้าแอปได้ทันที ไม่ดีดออก
          const cachedProfile = this.getCachedUserProfile(email);
          if (cachedProfile && isTransientNetworkError(err)) {
            this.currentUser = user;
            this.userProfile = this.normalizeProfile(email, cachedProfile);
            onReady(this.userProfile);
            return;
          }
          onUnauthorized(email, err.message);
        }
      });
    };

    // รอตั้งค่า persistence เสร็จก่อนผูก onAuthStateChanged เพื่อกัน Race Condition ระหว่าง PWA กับเบราว์เซอร์
    Promise.race([_authPersistenceReady, new Promise(r => setTimeout(r, 1000))]).then(attach);

    return () => {
      disposed = true;
      if (typeof realUnsub === 'function') {
        try { realUnsub(); } catch (_) {}
      }
    };
  },

  clearListeners() {
    const list = this.unsubscribers.slice();
    this.unsubscribers = [];
    list.forEach(fn => { try { fn(); } catch (_) {} });
  },

  watchDoc(pathSegments, callback) {
    const ref = doc(db, ...pathSegments);
    let active = true;
    const rawUnsub = onSnapshot(ref, (snap) => {
      if (!active) return;
      callback(snap.exists() ? snap.data() : null);
    }, (err) => {
      console.error('watchDoc error:', pathSegments.join('/'), err);
      this.handleFirestoreFatalError(err);
    });
    const safeUnsub = () => {
      if (!active) return;
      active = false;
      const idx = this.unsubscribers.indexOf(safeUnsub);
      if (idx !== -1) this.unsubscribers.splice(idx, 1);
      try { rawUnsub(); } catch (_) {}
    };
    this.unsubscribers.push(safeUnsub);
    return safeUnsub;
  },

  watchCollection(colName, constraints, callback) {
    const q = query(collection(db, colName), ...constraints);
    let active = true;
    const rawUnsub = onSnapshot(q, (snap) => {
      if (!active) return;
      callback(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    }, (err) => {
      console.error('watchCollection error:', colName, err);
      this.handleFirestoreFatalError(err);
    });
    const safeUnsub = () => {
      if (!active) return;
      active = false;
      const idx = this.unsubscribers.indexOf(safeUnsub);
      if (idx !== -1) this.unsubscribers.splice(idx, 1);
      try { rawUnsub(); } catch (_) {}
    };
    this.unsubscribers.push(safeUnsub);
    return safeUnsub;
  },

  async getDocOnce(pathSegments) {
    const snap = await getDoc(doc(db, ...pathSegments));
    return snap.exists() ? snap.data() : null;
  },

  async getDocsQuery(colName, constraints = []) {
    const q = query(collection(db, colName), ...constraints);
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
  },

  async setDocPath(pathSegments, payload, merge = false) {
    const ref = doc(db, ...pathSegments);
    const data = {
      ...payload,
      updatedAt: serverTimestamp(),
      updatedBy: this.userProfile?.name || this.userProfile?.email || 'system'
    };
    return merge ? setDoc(ref, data, { merge: true }) : setDoc(ref, data);
  },

  async updateDocPath(pathSegments, payload) {
    const ref = doc(db, ...pathSegments);
    return updateDoc(ref, {
      ...payload,
      updatedAt: serverTimestamp(),
      updatedBy: this.userProfile?.name || this.userProfile?.email || 'system'
    });
  },

  async deleteDocPath(pathSegments) {
    return deleteDoc(doc(db, ...pathSegments));
  },

  async addCollectionDoc(colName, payload) {
    return addDoc(collection(db, colName), {
      ...payload,
      createdAt: serverTimestamp()
    });
  },

  async renameHospitalInCases(oldName, newName) {
    const oldTrim = String(oldName || '').trim();
    const newTrim = String(newName || '').trim();
    if (!oldTrim || !newTrim || oldTrim === newTrim) return 0;

    const q = query(collection(db, 'infirmaryCases'), where('hospital', '==', oldTrim));
    const snap = await getDocs(q);
    if (snap.empty) return 0;

    const docs = snap.docs;
    const chunkSize = 400;
    const actor = this.userProfile?.name || this.userProfile?.email || 'admin';
    for (let i = 0; i < docs.length; i += chunkSize) {
      const batch = writeBatch(db);
      docs.slice(i, i + chunkSize).forEach(d => {
        batch.update(d.ref, {
          hospital: newTrim,
          updatedAt: serverTimestamp(),
          updatedBy: actor
        });
      });
      await batch.commit();
    }
    this.invalidateCache('infirmary');
    return docs.length;
  },

  async getStudentsBucketCached(bucketId, syncVersion = '') {
    const key = `plp_stu_v4_${bucketId}`;
    const ver = String(syncVersion || '').trim();
    if (ver) {
      try {
        const raw = localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.v === ver && parsed.data) {
            return parsed.data;
          }
        }
      } catch (_) {}
    }
    const snap = await getDoc(doc(db, 'students', bucketId));
    const data = snap.exists() ? snap.data() : { items: {} };
    if (ver) {
      try {
        localStorage.setItem(key, JSON.stringify({ v: ver, data }));
      } catch (_) {}
    }
    return data;
  },

  clearStudentLocalCache() {
    ['chai1', 'chai2', 'chai3', 'chai4', 'ying1', 'ying2', 'day', 'homeschool'].forEach(b => {
      try { localStorage.removeItem(`plp_stu_v4_${b}`); } catch (_) {}
    });
  },

  isEntryAtkCase(c, symMaster = []) {
    return isEntryAtkCaseLocal(c, symMaster);
  },

  buildMonthlyStatsDoc(ym, casesList, symMaster = []) {
    const [y, m] = ym.split('-').map(Number);
    const daysInMonth = (y && m) ? new Date(y, m, 0).getDate() : 31;
    const dormIds = ['chai1', 'chai2', 'chai3', 'chai4', 'ying1', 'ying2', 'day'];

    const computeBucket = (subsetList, maxReferCases = 45) => {
      const dormCnt = {};
      const dailyStack = {};
      const dailyTotal = Array(daysInMonth).fill(0);
      dormIds.forEach(id => { dormCnt[id] = 0; dailyStack[id] = Array(daysInMonth).fill(0); });

      const uniq = new Set();
      const symCnt = {};
      const diseaseCounts = {};
      const studentVisitCounts = {};
      const peakHours = { morning: 0, lateMorning: 0, noon: 0, afternoon: 0, afterHours: 0 };
      const refStats = { opd: 0, dormCare: 0, admit: 0, refer: 0, home: 0, referCases: [], referDurationTotalMins: 0, referDurationCount: 0 };
      let totalVisits = 0, symTotal = 0;

      (subsetList || []).forEach(c => {
        totalVisits++;
        const stuKey = c.studentId || c.studentNameNoTitle || c.id;
        uniq.add(stuKey);

        if (!studentVisitCounts[stuKey]) {
          studentVisitCounts[stuKey] = {
            id: c.studentId || '',
            name: c.studentNameNoTitle || stuKey,
            className: c.className || '',
            dormitory: c.dormitory || '-',
            count: 0
          };
        }
        studentVisitCounts[stuKey].count++;

        const dk = (c.dormId && dormCnt[c.dormId] !== undefined) ? c.dormId : 'day';
        dormCnt[dk]++;
        const dayIdx = Number(c.date.slice(8, 10)) - 1;
        if (dayIdx >= 0 && dayIdx < daysInMonth) {
          dailyStack[dk][dayIdx]++;
          dailyTotal[dayIdx]++;
        }

        const hhmm = String(c.time || '').trim();
        if (hhmm.includes(':')) {
          const hh = parseInt(hhmm.split(':')[0], 10);
          if (!isNaN(hh)) {
            if (hh >= 6 && hh < 9) peakHours.morning++;
            else if (hh >= 9 && hh < 12) peakHours.lateMorning++;
            else if (hh >= 12 && hh < 14) peakHours.noon++;
            else if (hh >= 14 && hh < 17) peakHours.afternoon++;
            else peakHours.afterHours++;
          }
        }

        const allDis = [
          ...(Array.isArray(c.atkDiseases) ? c.atkDiseases : []),
          ...(Array.isArray(c.contagiousDiseases) ? c.contagiousDiseases : []),
          ...(c.otherDisease ? [String(c.otherDisease).trim()] : [])
        ].filter(Boolean);
        allDis.forEach(dName => {
          diseaseCounts[dName] = (diseaseCounts[dName] || 0) + 1;
        });

        const syms = parseSymptomsLocal(c.symptoms, symMaster);
        const refStr = Array.isArray(c.referral) ? c.referral.join(', ') : String(c.referral || '');
        if (refStr.includes('ไป-กลับเรือนพยาบาล')) refStats.opd++;
        if (refStr.includes('ดูอาการที่เรือนนอน')) refStats.dormCare++;
        if (refStr.includes('นอนเรือนพยาบาล') || refStr.includes('พักสังเกตอาการ')) refStats.admit++;
        if (refStr.includes('ส่งกลับบ้าน')) refStats.home++;
        if (refStr.includes('ส่งต่อโรงพยาบาล')) {
          refStats.refer++;
          const durMins = Number(c.referDurationMins);
          if (!isNaN(durMins) && durMins > 0) {
            refStats.referDurationTotalMins += durMins;
            refStats.referDurationCount++;
          }
          if (refStats.referCases.length < maxReferCases) {
            refStats.referCases.push({
              date: c.date,
              studentNameNoTitle: c.studentNameNoTitle || '',
              hospital: c.hospital || 'โรงพยาบาล',
              dormitory: c.dormitory || '-',
              symptoms: syms,
              referOutTime: c.referOutTime || '',
              referBackTime: c.referBackTime || '',
              referDurationMins: (!isNaN(durMins) && durMins > 0) ? durMins : null
            });
          }
        }

        syms.forEach(s => { symCnt[s] = (symCnt[s] || 0) + 1; symTotal++; });
      });

      const frequentVisitors = Object.values(studentVisitCounts)
        .filter(x => x.count >= 2)
        .sort((a, b) => b.count - a.count)
        .slice(0, 30);

      return {
        totalVisits,
        uniqueCount: uniq.size,
        dormCnt,
        dailyStack,
        dailyTotal,
        symCnt,
        symTotal,
        diseaseCounts,
        peakHours,
        frequentVisitors,
        refStats
      };
    };

    const validCases = (casesList || []).filter(c => c && c.date && c.date.startsWith(ym));
    const inSchoolCases = [];
    const entryAtkCases = [];
    validCases.forEach(c => {
      if (isEntryAtkCaseLocal(c, symMaster)) entryAtkCases.push(c);
      else inSchoolCases.push(c);
    });

    const allAgg = computeBucket(validCases, 60);
    const inSchoolAgg = computeBucket(inSchoolCases, 45);
    const entryAtkAgg = computeBucket(entryAtkCases, 30);

    return {
      ym,
      daysInMonth,
      statsSchemaVersion: 2,
      ...allAgg,
      byScope: {
        inSchool: inSchoolAgg,
        entryAtk: entryAtkAgg
      }
    };
  },

  async recomputeMonthlyStatsForMonth(ym, symMaster = [], opts = {}) {
    if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return null;
    try {
      const q = query(
        collection(db, 'infirmaryCases'),
        where('date', '>=', `${ym}-01`),
        where('date', '<=', `${ym}-31`)
      );
      const snap = await getDocs(q);
      const rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));

      // ป้องกันการเขียนทับสถิติเดือนเก่าที่ถูกปิดปีการศึกษา (Year-End Archive) ไปแล้วจนกลายเป็น 0
      if (opts?.preserveIfEmpty && rows.length === 0) {
        const exSnap = await getDoc(doc(db, 'infirmaryMonthlyStats', ym)).catch(() => null);
        if (exSnap && exSnap.exists()) {
          const exData = exSnap.data();
          if ((exData?.totalVisits ?? exData?.totalCases ?? 0) > 0) {
            return { ...exData, _archivedLegacy: true };
          }
        }
      }

      const statsDoc = this.buildMonthlyStatsDoc(ym, rows, symMaster);
      await this.setDocPath(['infirmaryMonthlyStats', ym], statsDoc, false);
      await this.saveDocMerge(['infirmaryStats', 'trend'], {
        counts: { [ym]: statsDoc.totalVisits }
      });
      try { localStorage.setItem(`plp_mstats_${ym}`, JSON.stringify(statsDoc)); } catch (_) {}
      return statsDoc;
    } catch (err) {
      console.warn('recomputeMonthlyStatsForMonth warning:', err);
      return null;
    }
  },

  async rebuildAllInfirmaryMonthlyStats(symMaster = []) {
    const snap = await getDocs(collection(db, 'infirmaryCases'));
    const allRows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    const byYm = {};
    allRows.forEach(c => {
      if (!c.date || !/^\d{4}-\d{2}/.test(c.date)) return;
      const ym = c.date.slice(0, 7);
      if (!byYm[ym]) byYm[ym] = [];
      byYm[ym].push(c);
    });

    const ymKeys = Object.keys(byYm).sort();
    const trendCounts = {};
    const batch = writeBatch(db);
    const actor = this.userProfile?.name || this.userProfile?.email || 'admin';

    ymKeys.forEach(ym => {
      const docData = this.buildMonthlyStatsDoc(ym, byYm[ym], symMaster);
      trendCounts[ym] = docData.totalVisits;
      batch.set(doc(db, 'infirmaryMonthlyStats', ym), {
        ...docData,
        updatedAt: serverTimestamp(),
        updatedBy: actor
      });
      try { localStorage.setItem(`plp_mstats_${ym}`, JSON.stringify(docData)); } catch (_) {}
    });

    batch.set(doc(db, 'infirmaryStats', 'trend'), {
      counts: trendCounts,
      totalCases: allRows.length,
      monthsCount: ymKeys.length,
      updatedAt: serverTimestamp(),
      updatedBy: actor
    });

    await batch.commit();
    return { monthsCount: ymKeys.length, totalCases: allRows.length };
  },

  async getMonthlyStatsCached(ym, forceRefresh = false) {
    const curYm = localTodayISO().slice(0, 7);
    const cacheKey = `plp_mstats_${ym}`;
    if (!forceRefresh && ym < curYm) {
      try {
        const raw = localStorage.getItem(cacheKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.statsSchemaVersion === 2 && parsed.byScope) return parsed;
        }
      } catch (_) {}
    }
    const snap = await getDoc(doc(db, 'infirmaryMonthlyStats', ym));
    const data = snap.exists() ? snap.data() : null;
    if (data && ym < curYm && data.statsSchemaVersion === 2 && data.byScope) {
      try { localStorage.setItem(cacheKey, JSON.stringify(data)); } catch (_) {}
    }
    return data;
  },

  async getStudentIllnessHistoryCached(studentId, forceRefresh = false) {
    const sid = String(studentId || '').trim();
    if (!sid) return [];
    const cacheKey = `stu_hist_${sid}`;
    const cached = this.queryCache[cacheKey];
    if (!forceRefresh && cached && (Date.now() - cached.ts < 5 * 60 * 1000)) {
      return cached.rows;
    }
    const q = query(collection(db, 'infirmaryCases'), where('studentId', '==', sid));
    const snap = await getDocs(q);
    const rows = snap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => `${b.date || ''} ${b.time || ''}`.localeCompare(`${a.date || ''} ${a.time || ''}`));
    this.queryCache[cacheKey] = { ts: Date.now(), rows };
    return rows;
  },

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
    const data = {
      ...payload,
      updatedAt: serverTimestamp(),
      updatedBy: this.userProfile?.name || this.userProfile?.email || 'system'
    };
    try {
      return await setDoc(ref, data, { merge: true });
    } catch (err) {
      if (isPermissionDeniedError(err) && navigator.onLine && (auth.currentUser || this.currentUser)) {
        const refreshed = await this.refreshAuthToken(true);
        if (refreshed) {
          return await setDoc(ref, data, { merge: true });
        }
      }
      throw err;
    }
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

  async _pushCaseToSheetWithVerify(caseId, payload) {
    const expectedFp = buildCaseFingerprintLocal(payload);

    try {
      const pre = await this.callBridgeGet('checkCase', { caseId });
      if (pre.found && pre.fingerprint === expectedFp) {
        return { sheetOk: true, row: pre.row, verifiedBy: 'pre_check' };
      }
    } catch (_) {}

    try {
      const res = await this.callBridgePost({
        action: 'upsertInfirmaryCase',
        caseId,
        data: payload
      });
      return { sheetOk: true, row: res.row, mode: res.mode, verifiedBy: 'post' };
    } catch (postErr) {
      if (postErr.isBridgeAppError) {
        return { sheetOk: false, error: postErr.message };
      }

      const waitMsList = [1500, 2000, 2500];
      let lastErr = '';
      for (const waitMs of waitMsList) {
        await new Promise(r => setTimeout(r, waitMs));
        try {
          const verify = await this.callBridgeGet('checkCase', { caseId });
          if (verify.found && verify.fingerprint === expectedFp) {
            return { sheetOk: true, row: verify.row, verifiedBy: 'get_verify' };
          }
        } catch (verifyErr) {
          lastErr = verifyErr.message || '';
        }
      }

      return {
        sheetOk: false,
        error: lastErr || 'ข้อมูลยังส่งไปไม่ถึงตาราง (ระบบจะส่งซ้ำให้อัตโนมัติเมื่อเน็ตพร้อม)'
      };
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
    this.clearStudentLocalCache();
  },

  async updateStudentAppointmentToSheet(studentId, appointmentText) {
    if (!this.bridgeConfig.url) return { sheetOk: false, skipped: true };
    try {
      const res = await this.callBridgePost({
        action: 'updateStudentAppointment',
        studentId: String(studentId || '').trim(),
        appointmentText: String(appointmentText || '').trim()
      });
      return { sheetOk: Boolean(res.updated), row: res.row };
    } catch (err) {
      return { sheetOk: false, error: err.message || 'ส่งลงชีตไม่สำเร็จ' };
    }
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

  async saveInfirmaryCase(caseId, data) {
    const id = caseId || ('C' + Date.now());
    const actor = this.userProfile?.name || this.userProfile?.email || 'พยาบาล';
    const isEntryAtk = isEntryAtkCaseLocal(data);
    const basePayload = {
      id,
      ...data,
      preEntry: Boolean(data.preEntry || isEntryAtk),
      isLegacySheet: Boolean(data.isLegacySheet),
      sheetSyncStatus: 'PENDING',
      sheetSyncError: '',
      updatedBy: actor
    };

    await this.saveDocMerge(['infirmaryCases', id], basePayload);
    this.invalidateCache('infirmary');
    if (basePayload.studentId) this.invalidateCache(`stu_hist_${basePayload.studentId}`);
    if (basePayload.date && /^\d{4}-\d{2}/.test(basePayload.date)) {
      this.recomputeMonthlyStatsForMonth(basePayload.date.slice(0, 7)).catch(() => {});
    }

    const pathogenDocId = `case_${id}`;
    const combinedDiseases = [
      ...(basePayload.atkResult === 'POSITIVE' && Array.isArray(basePayload.atkDiseases) ? basePayload.atkDiseases : []),
      ...(Array.isArray(basePayload.contagiousDiseases) ? basePayload.contagiousDiseases : []),
      ...(basePayload.otherDisease && String(basePayload.otherDisease).trim() ? [String(basePayload.otherDisease).trim()] : [])
    ];
    if (combinedDiseases.length > 0) {
      await setDoc(doc(db, 'pathogenLogs', pathogenDocId), {
        date: basePayload.date || localTodayISO(),
        caseId: id,
        studentId: basePayload.studentId || '',
        studentName: `${basePayload.studentNameNoTitle || ''} (${basePayload.className || '-'})`,
        dormId: basePayload.dormId || '',
        className: basePayload.className || '',
        diseases: [...new Set(combinedDiseases)],
        preEntry: Boolean(basePayload.preEntry),
        source: basePayload.preEntry ? 'ตรวจพบก่อนเข้า รร. (รับเข้า)' : 'เรือนพยาบาล (จากเคส)',
        createdAt: serverTimestamp(),
        updatedBy: actor
      }, { merge: true }).catch(() => {});
    } else if (basePayload.atkResult !== undefined || basePayload.contagiousDiseases !== undefined) {
      await deleteDoc(doc(db, 'pathogenLogs', pathogenDocId)).catch(() => {});
    }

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
    await deleteDoc(doc(db, 'pathogenLogs', `case_${caseDoc.id}`)).catch(() => {});
    this.invalidateCache('infirmary');
    if (caseDoc.studentId) this.invalidateCache(`stu_hist_${caseDoc.studentId}`);
    if (caseDoc.date && /^\d{4}-\d{2}/.test(caseDoc.date)) {
      this.recomputeMonthlyStatsForMonth(caseDoc.date.slice(0, 7)).catch(() => {});
    }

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
      throw new Error('ข้อมูลยังส่งลงแท็บ StaffData ไม่ครบ (ตรวจสอบว่า Deploy Code.gs เป็น New version แล้ว)');
    }
  },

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

  _getArchiveTargets() {
    return [
      { col: 'infirmaryCases', label: 'เคสเรือนพยาบาลรายวัน (ต้นฉบับอยู่ใน Google Sheets)', mode: 'fieldDate' },
      { col: 'pathogenLogs', label: 'บันทึกพบเชื้อ ATK รายวัน (ต้นฉบับอยู่ใน PathogenLogs)', mode: 'fieldDate' },
      { col: 'dailyDormPublic', label: 'เช็คยอด/ไข้หอนอนรายวัน (ส่วนกลาง)', mode: 'docId' },
      { col: 'dailyDormPrivate', label: 'บันทึกยา/นอน/แม่บ้านหอนอนรายวัน', mode: 'docId' },
      { col: 'dailySummary', label: 'สรุปยอดนักเรียนรายวัน', mode: 'docId' },
      { col: 'dailyDuty', label: 'บันทึกรับ–ส่ง 6 หอนอน (ครูเวรประจำวัน)', mode: 'docId' },
      { col: 'dailyGate', label: 'บันทึกป้อมยามไป-กลับรายวัน', mode: 'docId' },
      { col: 'dailySport', label: 'บันทึกกีฬาเย็นรายวัน', mode: 'docId' },
      { col: 'nurseCalls', label: 'คิวเรียกตัวเรือนพยาบาลรายวัน', mode: 'docId' },
      { col: 'sleepLogs', label: 'บันทึกเวลานอนรายสัปดาห์', mode: 'docId' },
      { col: 'idCardBookLogs', label: 'บันทึกส่ง–รับคืนสมุดบัตร ปชช. รายวัน', mode: 'docId' }
    ];
  },

  async previewYearEndArchive(cutoffDateISO) {
    if (!cutoffDateISO || !/^\d{4}-\d{2}-\d{2}$/.test(cutoffDateISO)) {
      throw new Error('กรุณาเลือกวันที่ตัดรอบให้ถูกต้อง (YYYY-MM-DD)');
    }
    const targets = this._getArchiveTargets();
    const breakdown = [];
    let total = 0;

    for (const t of targets) {
      const q = t.mode === 'fieldDate'
        ? query(collection(db, t.col), where('date', '<', cutoffDateISO))
        : query(collection(db, t.col), where(documentId(), '<', cutoffDateISO));
      const snap = await getDocs(q);
      const count = snap.size;
      breakdown.push({ col: t.col, label: t.label, count });
      total += count;
    }
    return { cutoffDateISO, total, breakdown };
  },

  async executeYearEndArchive(cutoffDateISO, onProgress = null) {
    if (!cutoffDateISO || !/^\d{4}-\d{2}-\d{2}$/.test(cutoffDateISO)) {
      throw new Error('กรุณาเลือกวันที่ตัดรอบให้ถูกต้อง');
    }
    const targets = this._getArchiveTargets();
    const breakdown = [];
    let deletedTotal = 0;

    for (const t of targets) {
      const q = t.mode === 'fieldDate'
        ? query(collection(db, t.col), where('date', '<', cutoffDateISO))
        : query(collection(db, t.col), where(documentId(), '<', cutoffDateISO));
      const snap = await getDocs(q);
      const docs = snap.docs;
      const chunkSize = 400;

      for (let i = 0; i < docs.length; i += chunkSize) {
        const batch = writeBatch(db);
        const chunk = docs.slice(i, i + chunkSize);
        chunk.forEach(d => batch.delete(d.ref));
        await batch.commit();
        deletedTotal += chunk.length;
        if (typeof onProgress === 'function') {
          onProgress({ col: t.col, label: t.label, deletedTotal });
        }
      }
      breakdown.push({ col: t.col, label: t.label, deleted: docs.length });
    }

    this.invalidateCache('');
    await this.logAudit(`ปิดปีการศึกษา (Year-End Archive): ล้างข้อมูลรายวันก่อน ${cutoffDateISO} รวม ${deletedTotal} เอกสาร`, true);
    return { cutoffDateISO, deletedTotal, breakdown };
  },

  async resetDormCurrentStatuses() {
    const dorms = ['chai1', 'chai2', 'chai3', 'chai4', 'ying1', 'ying2'];
    const batch = writeBatch(db);
    const actor = this.userProfile?.name || this.userProfile?.email || 'admin';
    dorms.forEach(dormId => {
      batch.set(doc(db, 'dormCurrentStatus', dormId), {
        dormId,
        initialized: false,
        statuses: {},
        homeSince: {},
        updatedAt: serverTimestamp(),
        updatedBy: actor
      });
    });
    await batch.commit();
    await this.logAudit('รีเซ็ตสถานะตั้งต้นหอนอนทั้ง 6 หอ (เตรียมขึ้นปีการศึกษาใหม่)', true);
    return { count: dorms.length };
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

if (typeof window !== 'undefined') {
  // ดักจับ Firestore INTERNAL ASSERTION FAILED อัตโนมัติทั้งจาก Sync error และ Promise rejection
  window.addEventListener('error', (ev) => {
    if (isFirestoreAssertionError(ev?.error || ev?.message)) {
      ev.preventDefault?.();
      FB.handleFirestoreFatalError(ev.error || ev.message);
    }
  });
  window.addEventListener('unhandledrejection', (ev) => {
    if (isFirestoreAssertionError(ev?.reason)) {
      ev.preventDefault?.();
      FB.handleFirestoreFatalError(ev.reason);
    }
  });

  window.addEventListener('online', () => {
    FB.flushRetryQueue().catch(() => {});
  });
  setInterval(() => {
    if (navigator.onLine && FB.bridgeConfig.url && FB.getRetryQueue().length > 0) {
      FB.flushRetryQueue().catch(() => {});
    }
  }, 120000);
}