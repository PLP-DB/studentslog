/**
 * js/sandbox-mode.js (v4.9.14 — Live Pub/Sub Safe Sandbox Mode)
 * โหมดทดลองใช้งานระบบแบบไหลเชื่อมกันสดๆ ระหว่างหอนอน ↔ พยาบาล ↔ ป้อมยาม ↔ ประจำชั้น ↔ ผู้บริหาร
 * - ใช้ import ?v=4.9.14 ตรงกันทั้งระบบ ป้องกัน initializeFirestore() ซ้ำ
 * - รองรับ idCardBookLogs (ระบบส่ง–รับคืนสมุดบัตร ปชช.) และโรคเฝ้าระวังคัสตอม
 */
import { FB } from './firebase-core.js?v=4.9.14';
import { DEFAULT_CONFIG, DEFAULT_SYMPTOMS } from './shared-utils.js?v=4.9.14';

function pad2(n) { return String(n).padStart(2, '0'); }
function localToday() {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}
function localOffsetISO(deltaDays) {
  const d = new Date();
  d.setDate(d.getDate() + deltaDays);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
function cloneObj(v) { return JSON.parse(JSON.stringify(v)); }

function deepMergeInto(target, patch) {
  const out = { ...(target || {}) };
  Object.keys(patch || {}).forEach(k => {
    const pv = patch[k];
    if (pv && typeof pv === 'object' && !Array.isArray(pv) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k])) {
      out[k] = deepMergeInto(out[k], pv);
    } else {
      out[k] = cloneObj(pv);
    }
  });
  return out;
}

function createInitialSandboxStore() {
  const today = localToday();
  const yest = localOffsetISO(-1);
  const ym = today.slice(0, 7);

  const stuItems = {
    'SBX-001': {
      id: 'SBX-001', active: true, title: 'ด.ช.', firstName: 'กล้า', lastName: 'ใจดี',
      fullName: 'ด.ช.กล้า ใจดี', fullNameNoTitle: 'กล้า ใจดี', nickname: 'กล้า',
      className: 'ป.2/1', studentType: 'ประจำ', dormitory: 'ชาย 1', dormId: 'chai1',
      photo: '', photoUrl: '', citizenId: '1659900011221', birthDate: '12 พ.ค. 2559',
      age: 10, weight: 16.5, height: 122, foodAllergy: 'ถั่วลิสง', hasMed: true, noonMeds: []
    },
    'SBX-002': {
      id: 'SBX-002', active: true, title: 'ด.ช.', firstName: 'ต้น', lastName: 'รักษ์เรียน',
      fullName: 'ด.ช.ต้น รักษ์เรียน', fullNameNoTitle: 'ต้น รักษ์เรียน', nickname: 'ต้น',
      className: 'ป.4/1', studentType: 'ประจำ', dormitory: 'ชาย 1', dormId: 'chai1',
      photo: '', photoUrl: '', citizenId: '1659900011222', birthDate: '04 ก.พ. 2557',
      age: 12, weight: 34, height: 145, foodAllergy: '', hasMed: true, noonMeds: []
    },
    'SBX-003': {
      id: 'SBX-003', active: true, title: 'ด.ญ.', firstName: 'มุก', lastName: 'สุขสันต์',
      fullName: 'ด.ญ.มุก สุขสันต์', fullNameNoTitle: 'มุก สุขสันต์', nickname: 'มุก',
      className: 'ป.3/1', studentType: 'ประจำ', dormitory: 'หญิง 1', dormId: 'ying1',
      photo: '', photoUrl: '', citizenId: '1659900011223', birthDate: '19 ส.ค. 2558',
      age: 11, weight: 28, height: 138, foodAllergy: '', hasMed: true, noonMeds: []
    },
    'SBX-004': {
      id: 'SBX-004', active: true, title: 'ด.ช.', firstName: 'วิน', lastName: 'มีสุข',
      fullName: 'ด.ช.วิน มีสุข', fullNameNoTitle: 'วิน มีสุข', nickname: 'วิน',
      className: 'ป.5/1', studentType: 'ไป-กลับ', dormitory: 'ไป-กลับ', dormId: '',
      photo: '', photoUrl: '', citizenId: '1659900011224', birthDate: '09 มี.ค. 2556',
      age: 13, weight: 42, height: 152, foodAllergy: 'นมวัว', hasMed: true,
      noonMeds: [{ name: 'วิตามินรวม', dose: '1 เม็ด', timing: 'หลังอาหาร' }]
    },
    'SBX-005': {
      id: 'SBX-005', active: true, title: 'ด.ญ.', firstName: 'พลอย', lastName: 'งามตา',
      fullName: 'ด.ญ.พลอย งามตา', fullNameNoTitle: 'พลอย งามตา', nickname: 'พลอย',
      className: 'ป.1/1', studentType: 'เรียนตามบ้าน', dormitory: 'เรียนบ้าน', dormId: '',
      photo: '', photoUrl: '', citizenId: '1659900011225', birthDate: '25 ต.ค. 2561',
      age: 8, weight: 22, height: 118, foodAllergy: '', hasMed: false, noonMeds: []
    }
  };

  const medItems = {
    'SBX-001': {
      id: 'SBX-001', citizenId: '1659900011221', birthDate: '12 พ.ค. 2559',
      weight: 16.5, height: 122, hn: '66-0142', coverage: 'บัตรทอง',
      drugAllergy: '', medicalCondition: 'สมาธิสั้น', disability: 'บกพร่องทางการเรียนรู้',
      hospital: 'รพ.พุทธชินราช พิษณุโลก', appointment: '15 ธ.ค. 2569 · จิตเวช · รพ.พุทธชินราช พิษณุโลก',
      emergencyTel: '081-234-5678',
      activeMeds: [
        { name: 'Methylphenidate 10 mg', timingLabel: 'หลังอาหาร', doses: { morning: '1 เม็ด', afternoon: '', evening: '', bedtime: '', prn: '' } }
      ]
    },
    'SBX-002': {
      id: 'SBX-002', citizenId: '1659900011222', birthDate: '04 ก.พ. 2557',
      weight: 34, height: 145, hn: '65-0891', coverage: 'บัตรทอง',
      drugAllergy: 'เพนิซิลลิน', medicalCondition: '', disability: '',
      hospital: 'รพ.พุทธชินราช พิษณุโลก', appointment: '',
      emergencyTel: '089-876-5432',
      activeMeds: [
        { name: 'Risperidone 2 mg', timingLabel: 'หลังอาหาร', doses: { morning: '', afternoon: '', evening: '', bedtime: '0.5 เม็ด', prn: '' } }
      ]
    },
    'SBX-003': {
      id: 'SBX-003', citizenId: '1659900011223', birthDate: '19 ส.ค. 2558',
      weight: 28, height: 138, hn: '66-0310', coverage: 'บัตรทอง',
      drugAllergy: '', medicalCondition: 'หอบหืด', disability: '',
      hospital: 'รพ.มหาวิทยาลัยนเรศวร', appointment: '',
      emergencyTel: '086-555-1122',
      activeMeds: [
        { name: 'ยาพ่นขยายหลอดลม', timingLabel: 'ตามอาการ', doses: { morning: '', afternoon: '', evening: '', bedtime: '', prn: 'พ่น 2 พัฟ เมื่อมีอาการแน่นหน้าอก' } }
      ]
    },
    'SBX-004': {
      id: 'SBX-004', citizenId: '1659900011224', birthDate: '09 มี.ค. 2556',
      weight: 42, height: 152, hn: '', coverage: 'บัตรทอง',
      drugAllergy: '', medicalCondition: '', disability: '',
      hospital: '', appointment: '',
      emergencyTel: '082-333-4455',
      activeMeds: [
        { name: 'วิตามินรวม', timingLabel: 'หลังอาหาร', doses: { morning: '', afternoon: '1 เม็ด', evening: '', bedtime: '', prn: '' } }
      ]
    },
    'SBX-005': {
      id: 'SBX-005', citizenId: '1659900011225', birthDate: '25 ต.ค. 2561',
      weight: 22, height: 118, hn: '', coverage: 'บัตรทอง',
      drugAllergy: '', medicalCondition: '', disability: '',
      hospital: '', appointment: '',
      emergencyTel: '084-999-0011',
      activeMeds: []
    }
  };

  const buckets = {
    chai1: { 'SBX-001': stuItems['SBX-001'], 'SBX-002': stuItems['SBX-002'] },
    chai2: {}, chai3: {}, chai4: {},
    ying1: { 'SBX-003': stuItems['SBX-003'] },
    ying2: {},
    day: { 'SBX-004': stuItems['SBX-004'] },
    homeschool: { 'SBX-005': stuItems['SBX-005'] }
  };

  const medBuckets = {
    chai1: { 'SBX-001': medItems['SBX-001'], 'SBX-002': medItems['SBX-002'] },
    chai2: {}, chai3: {}, chai4: {},
    ying1: { 'SBX-003': medItems['SBX-003'] },
    ying2: {},
    day: { 'SBX-004': medItems['SBX-004'] },
    homeschool: { 'SBX-005': medItems['SBX-005'] }
  };

  const initialCases = [
    {
      id: 'SBX_CASE_1', date: today, time: '08:30', studentId: 'SBX-001',
      nickname: 'กล้า', studentName: 'ด.ช.กล้า ใจดี', studentNameNoTitle: 'กล้า ใจดี',
      className: 'ป.2/1', dormitory: 'ชาย 1', dormId: 'chai1',
      sender: 'ครูสมชาย ใจกว้าง', referrer: 'ครู: ครูสมชาย ใจกว้าง',
      symptoms: ['ไข้'], service: 'เช็ดตัวลดไข้และให้ยาน้ำพาราฯ 3.5 ซีซี',
      status: 'พักสังเกตอาการ', continuousCare: 'วัดไข้ซ้ำทุก 2 ชม.',
      referral: ['ไป-กลับเรือนพยาบาล'], careActions: ['ไป-กลับเรือนพยาบาล'],
      hospital: '', note: 'เคสจำลองสำหรับทดลองใช้งาน',
      atkResult: 'NONE', atkDiseases: [], contagiousDiseases: [], otherDisease: '', atkText: '', pathogen: '',
      sheetSyncStatus: 'SYNCED'
    }
  ];

  const yNum = Number(ym.split('-')[0]);
  const initialStats = FB.buildMonthlyStatsDoc(ym, initialCases, DEFAULT_SYMPTOMS);

  const docs = {
    'config/main': {
      ...cloneObj(DEFAULT_CONFIG),
      gasBridgeUrl: 'SANDBOX_MODE_BLOCKED',
      holidays: [{ date: `${yNum}-12-05`, label: 'วันพ่อแห่งชาติ' }, { date: `${yNum}-12-10`, label: 'วันรัฐธรรมนูญ' }]
    },
    'config/syncMeta': {
      lastStudentSyncIso: new Date().toISOString(),
      lastStudentSyncBy: 'Sandbox จำลองข้อมูล',
      lastStudentSyncMode: 'manual',
      summary: { chai1: 2, chai2: 0, chai3: 0, chai4: 0, ying1: 1, ying2: 0, day: 1, homeschool: 1, total: 5 }
    },
    'config/staffDirectory': {
      names: ['ครูสมชาย ใจกว้าง', 'ครูวิไล สุขใจ', 'พยาบาลนิดา ดูแล'],
      staff: [
        { name: 'ครูสมชาย ใจกว้าง', particle: 'ครับ', roles: ['dorm'], hasEmail: true },
        { name: 'ครูวิไล สุขใจ', particle: 'ค่ะ', roles: ['homeroom'], hasEmail: true },
        { name: 'พยาบาลนิดา ดูแล', particle: 'ค่ะ', roles: ['nurse'], hasEmail: true }
      ],
      noEmailStaff: []
    },
    'config/unlocks': { items: {} },
    'dormCurrentStatus/chai1': {
      dormId: 'chai1', initialized: true,
      statuses: { 'SBX-001': 'IN_SCHOOL', 'SBX-002': 'IN_SCHOOL' },
      homeSince: {},
      appointments: {
        'SBX-001': { date: localOffsetISO(3), doctor: 'จิตเวช', hospital: 'รพ.พุทธชินราช พิษณุโลก' }
      },
      belongings: {
        'SBX-001': { med: true, idCard: true, disCard: false, items: true },
        'SBX-002': { med: true, idCard: true, disCard: false, items: true }
      },
      wallets: {
        'SBX-001': { balance: 250, logs: [{ id: 't1', date: today, type: 'IN', amount: 300, note: 'ผู้ปกครองฝากค่าขนม', by: 'ครูหอทดลอง' }, { id: 't2', date: today, type: 'OUT', amount: 50, note: 'ซื้อขนม', by: 'ครูหอทดลอง' }] },
        'SBX-002': { balance: 180, logs: [] }
      },
      repairs: [
        { id: 'r_sbx1', date: today, category: 'ไฟฟ้า/พัดลม', detail: 'พัดลมเพดานห้องนอน 1 หมุนช้า', urgent: false, status: 'รอซ่อม', reporter: 'ครูหอทดลอง' }
      ]
    },
    'dormCurrentStatus/ying1': {
      dormId: 'ying1', initialized: true,
      statuses: { 'SBX-003': 'IN_SCHOOL' },
      homeSince: {}, appointments: {},
      belongings: { 'SBX-003': { med: true, idCard: true, disCard: true, items: false } },
      wallets: {}, repairs: []
    },
    [`dailyDormPublic/${today}_chai1`]: {
      date: today, dormId: 'chai1', confirmedMorning: true, confirmedAt: '07:40', confirmedEvening: false,
      statuses: { 'SBX-001': 'IN_SCHOOL', 'SBX-002': 'IN_SCHOOL' },
      morningTemps: { 'SBX-001': '38.2', 'SBX-002': '36.5' },
      morningMoods: { 'SBX-001': 'อ่อนเพลีย', 'SBX-002': 'ปกติ' },
      morningNotes: { 'SBX-001': 'ตัวรุมๆ ตอนเช้า' },
      counts: { total: 2, inSchool: 2, sick: 0, hospital: 0, atHome: 0, fever: 1 }
    },
    [`dailyDormPublic/${yest}_chai1`]: {
      date: yest, dormId: 'chai1',
      eveningTemps: { 'SBX-001': '37.9' },
      eveningNotes: { 'SBX-001': 'ไอเล็กน้อยเมื่อคืน' }
    },
    [`dailyDormPrivate/${today}_chai1`]: {
      date: today, dormId: 'chai1',
      medLogs: { morning: { 'SBX-001': 'กินแล้ว' }, evening: {}, bedtime: {} },
      hk: { morning: 'ดีมาก', noon: '', evening: '' },
      hkNotes: { morning: '', noon: '', evening: '' },
      dailyNote: ''
    },
    [`dailyGate/${today}`]: {
      date: today,
      records: { 'SBX-004': { status: 'PRESENT', arrivedAt: '07:50', medReceived: true, bagOk: true, bodyOk: true, atkStatus: 'PASS' } }
    },
    [`dailySport/${today}`]: { date: today, entries: [] },
    [`nurseCalls/${today}`]: { date: today, items: [], queue: [], ackIds: {} },
    [`idCardBookLogs/${today}`]: { date: today, dorms: {} },
    [`dailySummary/${today}`]: {
      date: today,
      dorms: { chai1: { confirmed: true, confirmedAt: '07:40', total: 2, inSchool: 2, sick: 0, hospital: 0, atHome: 0, fever: 1 } },
      day: { total: 1, present: 1, late: 0, absent: 0 }
    },
    'infirmaryStats/trend': { counts: { [ym]: initialStats.totalVisits } },
    [`infirmaryMonthlyStats/${ym}`]: initialStats
  };

  const collections = {
    infirmaryCases: initialCases,
    pathogenLogs: [
      {
        id: 'SBX_PATH_1', date: today, caseId: 'SBX_CASE_1', studentId: 'SBX-001',
        studentName: 'กล้า · ด.ช.กล้า ใจดี (ป.2/1)', dormId: 'chai1', className: 'ป.2/1',
        diseases: ['Flu A'], preEntry: false, source: 'เรือนพยาบาล (จำลอง)'
      }
    ],
    auditLogs: [],
    profileRequests: []
  };

  return { buckets, medBuckets, docs, collections };
}

export const SANDBOX = {
  active: false,
  store: null,
  _orig: null,
  _app: null,
  _savedViewRole: null,
  _docSubs: {},
  _colSubs: {},

  init(app) {
    this._app = app;
  },

  _readDoc(pathSegments) {
    const key = pathSegments.join('/');
    if (pathSegments[0] === 'students' && pathSegments[1]) {
      return { items: cloneObj(this.store.buckets[pathSegments[1]] || {}) };
    }
    if (pathSegments[0] === 'studentMedical' && pathSegments[1]) {
      return { items: cloneObj(this.store.medBuckets[pathSegments[1]] || {}) };
    }
    return this.store.docs[key] !== undefined ? cloneObj(this.store.docs[key]) : null;
  },

  _notifyDoc(key) {
    const subs = this._docSubs[key];
    if (!subs || !subs.size) return;
    const val = this._readDoc(key.split('/'));
    subs.forEach(cb => { try { cb(cloneObj(val)); } catch (_) {} });
  },

  _notifyCol(colName) {
    const subs = this._colSubs[colName];
    if (!subs || !subs.size) return;
    const list = cloneObj(this.store.collections[colName] || []);
    subs.forEach(cb => { try { cb(cloneObj(list)); } catch (_) {} });
  },

  _recomputeSandboxStatsForYM(ym) {
    if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return null;
    const rows = (this.store.collections.infirmaryCases || []).filter(c => (c.date || '').startsWith(ym));
    const stats = FB.buildMonthlyStatsDoc(ym, rows, DEFAULT_SYMPTOMS);
    this.store.docs[`infirmaryMonthlyStats/${ym}`] = stats;
    const trend = this.store.docs['infirmaryStats/trend'] || { counts: {} };
    trend.counts = { ...(trend.counts || {}), [ym]: stats.totalVisits };
    this.store.docs['infirmaryStats/trend'] = trend;
    this._notifyDoc(`infirmaryMonthlyStats/${ym}`);
    this._notifyDoc('infirmaryStats/trend');
    return stats;
  },

  enter(roleId = 'nurse') {
    if (this.active) {
      this._app?.switchActiveViewRole(roleId, true);
      return;
    }
    this._savedViewRole = this._app?.viewRole || null;
    this._docSubs = {};
    this._colSubs = {};
    this.store = createInitialSandboxStore();
    this.installHooks();
    this.active = true;
    this.renderBanner();
    if (this._app) {
      this._app.switchActiveViewRole(roleId, true);
      this._app.toast('เข้าสู่โหมดทดลอง (Sandbox) แล้ว — ข้อมูลไหลเชื่อมกันสดๆ แต่ไม่กระทบข้อมูลจริงค่ะ', 'info');
    }
  },

  reset() {
    if (!this.active) return;
    this.store = createInitialSandboxStore();
    if (this._app?.viewRole) {
      this._app.switchActiveViewRole(this._app.viewRole, true);
    }
    this._app?.toast('รีเซ็ตข้อมูลทดลองกลับเป็นค่าเริ่มต้นแล้วค่ะ', 'success');
  },

  exit() {
    if (!this.active) return;
    this.active = false;
    this._docSubs = {};
    this._colSubs = {};
    this.uninstallHooks();
    this.store = null;
    this.renderBanner();
    if (this._app) {
      const target = this._savedViewRole || 'admin';
      this._app.switchActiveViewRole(target, true);
      this._app.toast('ออกจากโหมดทดลอง กลับสู่ข้อมูลจริงเรียบร้อยแล้วค่ะ', 'info');
    }
  },

  renderBanner() {
    const bar = document.getElementById('sandboxBanner');
    const inner = document.getElementById('sandboxBannerInner');
    if (!bar || !inner) return;
    if (!this.active) {
      bar.classList.add('hidden');
      inner.innerHTML = '';
      return;
    }
    bar.classList.remove('hidden');
    const curRole = this._app?.viewRole || 'nurse';
    const quickRoles = [
      ['dorm', 'หอนอน'],
      ['nurse', 'พยาบาล'],
      ['duty', 'เวร/ป้อมยาม'],
      ['homeroom', 'ประจำชั้น'],
      ['exec', 'ผู้บริหาร'],
      ['general', 'ครูทั่วไป'],
      ['admin', 'แอดมิน']
    ];
    inner.innerHTML = `
      <div class="flex items-center justify-between gap-2 mb-1.5">
        <span class="font-display font-bold text-xs flex items-center gap-1.5">
          <i data-lucide="flask-conical" class="w-3.5 h-3.5 shrink-0"></i>
          <span>โหมดทดลอง (Sandbox) — เชื่อมไหลสด ปลอดภัย 100%</span>
        </span>
        <div class="flex items-center gap-1.5 shrink-0">
          <button type="button" onclick="SANDBOX.reset()" class="px-2 py-0.5 rounded-lg bg-white/20 hover:bg-white/30 text-[11px] font-semibold">รีเซ็ต</button>
          <button type="button" onclick="SANDBOX.exit()" class="px-2.5 py-0.5 rounded-lg bg-white text-amber-950 text-[11px] font-bold">ออก</button>
        </div>
      </div>
      <div class="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
        ${quickRoles.map(([rid, lbl]) => `
          <button type="button" onclick="SANDBOX.enter('${rid}')" class="shrink-0 px-2.5 py-0.5 rounded-lg text-[11px] font-semibold transition ${curRole === rid ? 'bg-white text-amber-950 shadow-2xs' : 'bg-black/15 text-white hover:bg-black/25'}">${lbl}</button>
        `).join('')}
      </div>
    `;
    if (window.lucide) lucide.createIcons();
  },

  installHooks() {
    if (this._orig) return;
    this._orig = {
      watchDoc: FB.watchDoc.bind(FB),
      watchCollection: FB.watchCollection.bind(FB),
      getDocOnce: FB.getDocOnce.bind(FB),
      getDocsQuery: FB.getDocsQuery.bind(FB),
      setDocPath: FB.setDocPath.bind(FB),
      updateDocPath: FB.updateDocPath.bind(FB),
      deleteDocPath: FB.deleteDocPath.bind(FB),
      addCollectionDoc: FB.addCollectionDoc.bind(FB),
      renameHospitalInCases: FB.renameHospitalInCases.bind(FB),
      getStudentsBucketCached: FB.getStudentsBucketCached.bind(FB),
      saveDocMerge: FB.saveDocMerge.bind(FB),
      saveInfirmaryCase: FB.saveInfirmaryCase.bind(FB),
      deleteInfirmaryCase: FB.deleteInfirmaryCase.bind(FB),
      updateStudentAppointmentToSheet: FB.updateStudentAppointmentToSheet.bind(FB),
      getStudentIllnessHistoryCached: FB.getStudentIllnessHistoryCached.bind(FB),
      getMonthlyStatsCached: FB.getMonthlyStatsCached.bind(FB),
      recomputeMonthlyStatsForMonth: FB.recomputeMonthlyStatsForMonth.bind(FB),
      logAudit: FB.logAudit.bind(FB),
      callBridgeGet: FB.callBridgeGet.bind(FB),
      callBridgePost: FB.callBridgePost.bind(FB)
    };

    const self = this;

    FB.getStudentsBucketCached = async (bucketId) => {
      if (!self.active) return self._orig.getStudentsBucketCached(bucketId);
      return { items: cloneObj(self.store.buckets[bucketId] || {}) };
    };

    FB.getDocOnce = async (pathSegments) => {
      if (!self.active) return self._orig.getDocOnce(pathSegments);
      return self._readDoc(pathSegments);
    };

    FB.getDocsQuery = async (colName) => {
      if (!self.active) return self._orig.getDocsQuery(...arguments);
      return cloneObj(self.store.collections[colName] || []);
    };

    FB.setDocPath = async (pathSegments, payload, merge = false) => {
      if (!self.active) return self._orig.setDocPath(pathSegments, payload, merge);
      const key = pathSegments.join('/');
      if (merge) return FB.saveDocMerge(pathSegments, payload);
      self.store.docs[key] = cloneObj(payload || {});
      self._notifyDoc(key);
    };

    FB.updateDocPath = async (pathSegments, payload) => {
      if (!self.active) return self._orig.updateDocPath(pathSegments, payload);
      const [colName, docId] = pathSegments;
      if (self.store.collections[colName]) {
        const list = self.store.collections[colName];
        const idx = list.findIndex(x => x.id === docId);
        if (idx >= 0) {
          list[idx] = deepMergeInto(list[idx], payload);
          self._notifyCol(colName);
          return;
        }
      }
      return FB.saveDocMerge(pathSegments, payload);
    };

    FB.deleteDocPath = async (pathSegments) => {
      if (!self.active) return self._orig.deleteDocPath(pathSegments);
      const [colName, docId] = pathSegments;
      if (self.store.collections[colName]) {
        self.store.collections[colName] = self.store.collections[colName].filter(x => x.id !== docId);
        self._notifyCol(colName);
        return;
      }
      const key = pathSegments.join('/');
      delete self.store.docs[key];
      self._notifyDoc(key);
    };

    FB.addCollectionDoc = async (colName, payload) => {
      if (!self.active) return self._orig.addCollectionDoc(colName, payload);
      const id = `sbx_${colName}_${Date.now()}`;
      if (!self.store.collections[colName]) self.store.collections[colName] = [];
      self.store.collections[colName].unshift({ id, ...cloneObj(payload) });
      self._notifyCol(colName);
      return { id };
    };

    FB.renameHospitalInCases = async (oldName, newName) => {
      if (!self.active) return self._orig.renameHospitalInCases(oldName, newName);
      let cnt = 0;
      (self.store.collections.infirmaryCases || []).forEach(c => {
        if (c.hospital === oldName) { c.hospital = newName; cnt++; }
      });
      if (cnt > 0) self._notifyCol('infirmaryCases');
      return cnt;
    };

    FB.watchDoc = (pathSegments, cb) => {
      if (!self.active) return self._orig.watchDoc(pathSegments, cb);
      const key = pathSegments.join('/');
      if (!self._docSubs[key]) self._docSubs[key] = new Set();
      self._docSubs[key].add(cb);
      const val = self._readDoc(pathSegments);
      setTimeout(() => { if (self.active && self._docSubs[key]?.has(cb)) cb(val); }, 0);
      return () => { self._docSubs[key]?.delete(cb); };
    };

    FB.watchCollection = (colName, constraints, cb) => {
      if (!self.active) return self._orig.watchCollection(colName, constraints, cb);
      if (!self._colSubs[colName]) self._colSubs[colName] = new Set();
      self._colSubs[colName].add(cb);
      const list = cloneObj(self.store.collections[colName] || []);
      setTimeout(() => { if (self.active && self._colSubs[colName]?.has(cb)) cb(list); }, 0);
      return () => { self._colSubs[colName]?.delete(cb); };
    };

    FB.saveDocMerge = async (pathSegments, payload) => {
      if (!self.active) return self._orig.saveDocMerge(pathSegments, payload);
      const key = pathSegments.join('/');
      if (pathSegments[0] === 'studentMedical' && pathSegments[1]) {
        const bKey = pathSegments[1];
        self.store.medBuckets[bKey] = self.store.medBuckets[bKey] || {};
        if (payload.items) {
          Object.keys(payload.items).forEach(sid => {
            self.store.medBuckets[bKey][sid] = deepMergeInto(self.store.medBuckets[bKey][sid] || {}, payload.items[sid]);
          });
        }
        self._notifyDoc(key);
        return;
      }
      self.store.docs[key] = deepMergeInto(self.store.docs[key] || {}, payload);
      self._notifyDoc(key);
    };

    FB.saveInfirmaryCase = async (caseId, data) => {
      if (!self.active) return self._orig.saveInfirmaryCase(caseId, data);
      const id = caseId || ('SBX_C_' + Date.now());
      const rec = { id, ...cloneObj(data), sheetSyncStatus: 'SYNCED' };
      const list = self.store.collections.infirmaryCases;
      const idx = list.findIndex(x => x.id === id);
      if (idx >= 0) list[idx] = rec;
      else list.unshift(rec);

      const pId = `case_${id}`;
      const combinedDis = [
        ...(rec.atkResult === 'POSITIVE' && Array.isArray(rec.atkDiseases) ? rec.atkDiseases : []),
        ...(Array.isArray(rec.contagiousDiseases) ? rec.contagiousDiseases : []),
        ...(rec.otherDisease && String(rec.otherDisease).trim() ? [String(rec.otherDisease).trim()] : [])
      ];
      const pList = self.store.collections.pathogenLogs;
      const pIdx = pList.findIndex(x => x.id === pId);
      if (combinedDis.length > 0) {
        const pRec = {
          id: pId, date: rec.date || localToday(), caseId: id,
          studentId: rec.studentId || '',
          studentName: `${rec.studentNameNoTitle || ''} (${rec.className || '-'})`,
          dormId: rec.dormId || '', className: rec.className || '',
          diseases: [...new Set(combinedDis)], preEntry: Boolean(rec.preEntry), source: 'เรือนพยาบาล (จำลอง)'
        };
        if (pIdx >= 0) pList[pIdx] = pRec;
        else pList.unshift(pRec);
      } else if (pIdx >= 0) {
        pList.splice(pIdx, 1);
      }

      self._notifyCol('infirmaryCases');
      self._notifyCol('pathogenLogs');
      if (rec.date && /^\d{4}-\d{2}/.test(rec.date)) {
        self._recomputeSandboxStatsForYM(rec.date.slice(0, 7));
      }
      return { id, sheetOk: true, sandbox: true };
    };

    FB.deleteInfirmaryCase = async (caseDoc) => {
      if (!self.active) return self._orig.deleteInfirmaryCase(caseDoc);
      const cid = caseDoc?.id;
      self.store.collections.infirmaryCases = self.store.collections.infirmaryCases.filter(x => x.id !== cid);
      self.store.collections.pathogenLogs = self.store.collections.pathogenLogs.filter(x => x.id !== `case_${cid}`);
      self._notifyCol('infirmaryCases');
      self._notifyCol('pathogenLogs');
      if (caseDoc?.date && /^\d{4}-\d{2}/.test(caseDoc.date)) {
        self._recomputeSandboxStatsForYM(caseDoc.date.slice(0, 7));
      }
      return { sheetDeleted: true, sheetNote: 'ลบในโหมดทดลองเรียบร้อย (ไม่กระทบชีตจริง)' };
    };

    FB.updateStudentAppointmentToSheet = async () => {
      if (!self.active) return self._orig.updateStudentAppointmentToSheet(...arguments);
      return { sheetOk: true, sandbox: true };
    };

    FB.getStudentIllnessHistoryCached = async (studentId) => {
      if (!self.active) return self._orig.getStudentIllnessHistoryCached(studentId);
      return cloneObj(self.store.collections.infirmaryCases.filter(c => c.studentId === studentId));
    };

    FB.getMonthlyStatsCached = async (ym) => {
      if (!self.active) return self._orig.getMonthlyStatsCached(ym);
      return cloneObj(self.store.docs[`infirmaryMonthlyStats/${ym}`] || null);
    };

    FB.recomputeMonthlyStatsForMonth = async (ym) => {
      if (!self.active) return self._orig.recomputeMonthlyStatsForMonth(ym);
      return cloneObj(self._recomputeSandboxStatsForYM(ym));
    };

    FB.logAudit = async () => {
      if (!self.active) return self._orig.logAudit(...arguments);
    };

    FB.callBridgeGet = async () => {
      if (!self.active) return self._orig.callBridgeGet(...arguments);
      return { status: 'success', sandbox: true, message: 'โหมดทดลอง (ไม่ยิง Google Sheets จริง)' };
    };

    FB.callBridgePost = async () => {
      if (!self.active) return self._orig.callBridgePost(...arguments);
      return { status: 'success', sandbox: true };
    };
  },

  uninstallHooks() {
    if (!this._orig) return;
    Object.assign(FB, this._orig);
    this._orig = null;
  }
};

window.SANDBOX = SANDBOX;