/**
 * js/role-dorm.js (v4.9.13)
 * หน้างานจริงของ ครูหอนอน (รองรับครูนอนหอแทน)
 * - Wizard 3 ขั้นตอนสอดคล้องกันทั้งช่วงเช้าและช่วงเย็น–ก่อนนอน
 * - ขั้นที่ 1: ยอดเด็ก & ยา (ตอนเย็นวางยาเย็นและยาก่อนนอนคู่กันในแถวเดียว)
 * - ขั้นที่ 2: วัดไข้ + ตัวกรองยังไม่กรอก + กล่องดูแลไข้/คำนวณพาราฯ 325/500 กางอัตโนมัติ + คัดลอกแจ้งไลน์กลุ่มสุขภาพ
 * - เช็กซ้ำอาการจากเมื่อคืนในตอนเช้า เชื่อมตรงไปจัดลำดับความเร่งด่วนหน้าพยาบาล
 * - เกณฑ์กลางสังเกตอารมณ์ตอนตื่น, เวลานอน–ตื่นรายวัน (ค่าเริ่มต้นเวลามาตรฐานหอ), ประวัติเจ็บป่วยย้อนหลังรายบุคคล
 * - แคชรายชื่อนักเรียน (0 Reads) และแยกการเปลี่ยนวันที่ไม่ให้โหลดข้อมูลคงที่ซ้ำ
 */
import { FB } from './firebase-core.js';
import { addDoc, collection, doc, getDoc, serverTimestamp, where } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import {
  DORMS, ATK_DISEASES, MOOD_CRITERIA, FEVER_CARE_ACTIONS, FEVER_DANGER_SIGNS, DEFAULT_SYMPTOMS,
  esc, getDorm, getMoodMeta, todayISO, nowHHMM, addDaysISO, addMinutesHHMM, daysBetweenISO,
  isWeekendISO, formatThaiDate, getWeekId, calcSleepHours, minSleepByAge, calcParacetamolDose,
  avatarHTML, resolveActiveDormTeam, exportCardAsPng, parseKnownMultiSelect,
  updateDailySummaryDorm, updateMonthlyRollupDay, sortStudentsMap,
  renderDatePickerBarHTML, showUndoToast, openEmergencyCardSheet,
  userHasRole, isSubDormActive, THAI_WEEKDAYS_SHORT, DOCTOR_SPECS, getWeekDatesISO, isRealAllergy, addMonthsISO, weekSwipeAttrs
} from './shared-utils.js';

const HK_LEVELS = ['ดีมาก', 'ดี', 'ควรปรับปรุง'];
const QUICK_TEMPS = ['36.5', '37.5', '38.0', '38.5'];
const MOOD_VISUALS = [
  { key: 'สดชื่น', short: 'สดชื่น', emoji: '😄', desc: 'ตื่นมาแจ่มใส กระปรี้กระเปร่า พร้อมทำกิจวัตรและพูดคุยร่าเริง' },
  { key: 'ปกติ', short: 'ปกติ', emoji: '🙂', desc: 'ทำกิจวัตรประจำวันได้ตามปกติ สื่อสารโต้ตอบได้' },
  { key: 'อ่อนเพลีย', short: 'เพลีย', emoji: '🥱', desc: 'ลุกช้า เดินช้า หาวบ่อย ฟุบหลับ หรือดูไม่มีแรง' },
  { key: 'หงุดหงิด', short: 'หงุดหงิด', emoji: '😠', desc: 'ฉุนเฉียวง่าย ร้องโวยวาย หรือต่อต้านเมื่อปลุกให้ทำกิจวัตร' },
  { key: 'มึนงง', short: 'มึนงง', emoji: '😵‍💫', desc: 'ตอบสนองช้า สับสน ทรงตัวไม่มั่นคง หรือดูง่วงซึมจากยา' }
];
const HK_OPTIONS = [
  { key: 'ดีมาก', emoji: '😄', label: 'ดีมาก' },
  { key: 'ดี', emoji: '🙂', label: 'ดี' },
  { key: 'ควรปรับปรุง', emoji: '😟', label: 'ควรปรับปรุง' }
];
const BELONGING_KEYS = [
  { key: 'med', label: 'ยาประจำตัว' },
  { key: 'idCard', label: 'บัตรประชาชน' },
  { key: 'disCard', label: 'บัตรคนพิการ' },
  { key: 'items', label: 'ของใช้ส่วนตัว' }
];
const REPAIR_CATS = ['ไฟฟ้า/พัดลม', 'ประปา/ห้องน้ำ', 'ประตู/หน้าต่าง/มุ้งลวด', 'เตียง/ตู้/ครุภัณฑ์', 'อื่นๆ'];
const SEND_HOME_REASONS = [
  'ผู้ปกครองประสงค์รับกลับไปดูแลที่บ้าน',
  'ผู้ปกครองรับกลับไปพบแพทย์',
  'กลับบ้านวันหยุด'
];
const HANDOVER_ITEMS_4 = [
  { key: 'med', label: 'ยาประจำตัว' },
  { key: 'idCard', label: 'บัตรประชาชน' },
  { key: 'disCard', label: 'บัตรคนพิการ' },
  { key: 'items', label: 'ของใช้ส่วนตัว' }
];

export const DormRole = {
  app: null,
  dormId: 'chai1',
  dateISO: todayISO(),
  tab: 'daily',            // 'daily' | 'inout' | 'wallet' | 'report'
  dailyView: 'home',       // 'home' | 'wizard'
  period: 'morning',       // 'morning' | 'noon' | 'evening'
  morningStep: 1,          // 1 | 2 | 3
  morningShowStatusList: false,
  eveningStep: 1,          // 1 | 2 | 3
  eveningShowStatus: false,
  morningFilter: 'all',    // 'all' | 'unfilled' | 'fever'
  eveningFilter: 'all',    // 'all' | 'unfilled' | 'fever'
  attConfirmedMorning: false,
  attConfirmedEvening: false,
  medConfirmedMorning: false,
  medConfirmedNoon: false,
  medConfirmedEvening: false,
  medConfirmedBedtime: false,
  weekStatusMap: {},
  _loadedWeekKey: '',
  reportPeriod: 'morning', // 'morning' | 'evening'
  walletSubTab: 'belongings', // 'belongings' | 'repairs'
  walletSearch: '',
  walletFilter: 'all',
  walletExportPeriod: 'month', // 'week' | 'month' | 'term'
  walletTxDraft: null,
  apptDraft: null,
  repairDraft: null,
  statusFilter: 'all',
  search: '',
  eveningSearch: '',
  inOutSearch: '',
  sleepSearch: '',
  sleepFilterExceptions: false,
  onlyUnfilledMorning: false,
  onlyUnfilledEvening: false,
  moodGuideOpen: false,
  handoverOpen: true,

  // แยก Listener รายวันออกจากการโหลดข้อมูลคงที่ (ประหยัด Reads ตอนเปลี่ยนวัน)
  dailyUnsubs: [],

  // ข้อมูลคงที่ของหอ
  students: [],
  medicalMap: {},
  currentStatusDoc: null,
  currentStatusLoaded: false,

  // ข้อมูลรายวัน
  pubDoc: null,
  privDoc: null,
  yesterdayPubDoc: null,
  yesterdayPrivDoc: null,
  sportDoc: null,
  sleepDoc: null,
  infirmaryAlerts: [],

  // Drafts
  draftPub: null,
  draftPriv: null,
  dirty: false,
  inOutDraft: null,
  baselineDraft: null,
  reReportNotice: { morning: false, evening: false },
  _reReportTimer: null,

  mount(app, dormId) {
    this.app = app;
    this.dormId = dormId || 'chai1';
    this.dateISO = todayISO();
    this.tab = 'daily';
    const hh = nowHHMM();
    this.period = hh < '11:30' ? 'morning' : hh < '15:30' ? 'noon' : 'evening';
    this.dailyView = 'home';
    this.morningStep = 1;
    this.morningShowStatusList = false;
    this.eveningStep = 1;
    this.eveningShowStatus = false;
    this.morningFilter = 'all';
    this.eveningFilter = 'all';
    this.weekStatusMap = {};
    this._loadedWeekKey = '';
    this.dirty = false;
    this.loadStaticDormData();
    this.subscribeDailyData();
  },

  clearDailyListeners() {
    this.dailyUnsubs.forEach(fn => { try { fn(); } catch (_) {} });
    this.dailyUnsubs = [];
  },

  /* --- โหลดข้อมูลคงที่ของหอครั้งเดียวตอนเข้าหอ (ใช้ Cache 0 Reads สำหรับรายชื่อเด็ก) --- */
  loadStaticDormData() {
    this.app.clearRoleListeners();
    this.clearDailyListeners();
    const dId = this.dormId;
    const syncVer = this.app.syncMeta?.lastStudentSyncIso || '';

    FB.getStudentsBucketCached(dId, syncVer).then((data) => {
      this.students = sortStudentsMap(data?.items);
      this.ensureDrafts();
      this.app.render();
    }).catch(() => {});

    // โหลดข้อมูลยา/สุขภาพของหอ 1 ครั้ง (1 Read)
    FB.getDocOnce(['studentMedical', dId]).then((data) => {
      this.medicalMap = data?.items || {};
      this.app.render();
    }).catch(() => {});

    this.app.addRoleUnsub(FB.watchDoc(['dormCurrentStatus', dId], (data) => {
      this.currentStatusDoc = data;
      this.currentStatusLoaded = true;
      if (!this.dirty && !this.pubDoc) this.resetDraftsFromDocs();
      this.app.render();
    }));
  },

  /* --- โหลดเฉพาะข้อมูลรายวัน (เปลี่ยนวันที่จะไม่โหลดรายชื่อเด็ก/ข้อมูลยาซ้ำ) --- */
  subscribeDailyData() {
    this.clearDailyListeners();
    const dId = this.dormId;
    const dateKey = `${this.dateISO}_${dId}`;
    const yestISO = addDaysISO(this.dateISO, -1);
    const yestKey = `${yestISO}_${dId}`;
    const weekKey = `${getWeekId(this.dateISO)}_${dId}`;
    const addDaily = (unsub) => {
      if (typeof unsub === 'function') {
        this.dailyUnsubs.push(unsub);
        this.app.addRoleUnsub(unsub);
      }
    };

    this.loadWeekStatusForDate(this.dateISO);

    // ดึงข้อมูลเมื่อคืน 1 ครั้ง (getDoc ไม่เปิดฟังสด ประหยัด Reads) สำหรับเช็กซ้ำตอนเช้า
    this.yesterdayPubDoc = null;
    this.yesterdayPrivDoc = null;
    Promise.all([
      FB.getDocOnce(['dailyDormPublic', yestKey]).catch(() => null),
      FB.getDocOnce(['dailyDormPrivate', yestKey]).catch(() => null)
    ]).then(([yPub, yPriv]) => {
      this.yesterdayPubDoc = yPub || null;
      this.yesterdayPrivDoc = yPriv || null;
      this.app.render();
    });

    addDaily(FB.watchDoc(['dailyDormPublic', dateKey], (data) => {
      this.pubDoc = data;
      if (!this.dirty) this.resetDraftsFromDocs();
      this.app.render();
    }));

    addDaily(FB.watchDoc(['dailyDormPrivate', dateKey], (data) => {
      this.privDoc = data;
      if (!this.dirty) this.resetDraftsFromDocs();
      this.app.render();
    }));

    addDaily(FB.watchDoc(['dailySport', this.dateISO], (data) => {
      this.sportDoc = data;
      this.app.render();
    }));

    addDaily(FB.watchDoc(['sleepLogs', weekKey], (data) => {
      this.sleepDoc = data;
      this.app.render();
    }));

    addDaily(FB.watchCollection('infirmaryCases', [where('date', '==', this.dateISO)], (rows) => {
      this.infirmaryAlerts = rows.filter(c =>
        c.dormId === dId && (
          c.status === 'ตรวจ/รักษาแล้ว - รอกลับห้อง/หอ' ||
          c.status === 'ดูแลต่อเนื่อง' ||
          (c.continuousCare && c.continuousCare.trim() !== '')
        )
      );
      this.app.render();
    }));
  },

  getDefaultSleepTimes() {
    const cfg = this.app ? this.app.getCfg() : {};
    const wknd = isWeekendISO(this.dateISO);
    return {
      bed: wknd ? (cfg.weekendBed || '22:00') : (cfg.weekdayBed || '21:00'),
      wake: wknd ? (cfg.weekendWake || '07:00') : (cfg.weekdayWake || '06:00')
    };
  },

  ensureDrafts() {
    if (!this.draftPub || !this.draftPriv) this.resetDraftsFromDocs();
    const def = this.getDefaultSleepTimes();
    if (!this.draftPriv.sleepEntries) this.draftPriv.sleepEntries = {};
    this.students.forEach(st => {
      if (!this.draftPriv.sleepEntries[st.id]) {
        this.draftPriv.sleepEntries[st.id] = {
          bed: def.bed,
          wake: def.wake,
          hours: calcSleepHours(def.bed, def.wake)
        };
      }
    });
  },

  resetDraftsFromDocs() {
    const p = this.pubDoc || {};
    const pr = this.privDoc || {};
    const carryStatuses = (this.currentStatusDoc && this.currentStatusDoc.statuses) || {};
    const baseStatuses = p.statuses ? { ...p.statuses } : { ...carryStatuses };

    this.draftPub = {
      confirmedMorning: Boolean(p.confirmedMorning),
      confirmedAt: p.confirmedAt || '',
      confirmedEvening: Boolean(p.confirmedEvening),
      confirmedEveningAt: p.confirmedEveningAt || '',
      statuses: baseStatuses,
      morningTemps: { ...(p.morningTemps || {}) },
      morningMoods: { ...(p.morningMoods || {}) },
      morningNotes: { ...(p.morningNotes || {}) },
      morningFeverCare: JSON.parse(JSON.stringify(p.morningFeverCare || {})),
      overnightFollowUp: { ...(p.overnightFollowUp || {}) },
      eveningTemps: { ...(p.eveningTemps || pr.eveningTemps || {}) },
      eveningNotes: { ...(p.eveningNotes || {}) },
      eveningFeverCare: JSON.parse(JSON.stringify(p.eveningFeverCare || {})),
      morningSnapshot: p.morningSnapshot ? JSON.parse(JSON.stringify(p.morningSnapshot)) : null,
      eveningSnapshot: p.eveningSnapshot ? JSON.parse(JSON.stringify(p.eveningSnapshot)) : null,
      inOutLogs: Array.isArray(p.inOutLogs) ? JSON.parse(JSON.stringify(p.inOutLogs)) : []
    };

    const def = this.getDefaultSleepTimes();
    const sleepEntries = JSON.parse(JSON.stringify(pr.sleepEntries || {}));
    this.students.forEach(st => {
      if (!sleepEntries[st.id]) {
        sleepEntries[st.id] = { bed: def.bed, wake: def.wake, hours: calcSleepHours(def.bed, def.wake) };
      }
    });

    this.draftPriv = {
      sleepEntries,
      eveningTemps: { ...(pr.eveningTemps || p.eveningTemps || {}) },
      medLogs: JSON.parse(JSON.stringify(pr.medLogs || {})),
      pendingItems: JSON.parse(JSON.stringify(pr.pendingItems || {})),
      hk: { morning: pr.hk?.morning || '', noon: pr.hk?.noon || '', evening: pr.hk?.evening || '' },
      hkNotes: { morning: pr.hkNotes?.morning || '', noon: pr.hkNotes?.noon || '', evening: pr.hkNotes?.evening || '' },
      dailyNote: pr.dailyNote || ''
    };
    this.attConfirmedMorning = Boolean(p.confirmedMorning);
    this.attConfirmedEvening = Boolean(p.confirmedEvening);
    this.medConfirmedMorning = false;
    this.medConfirmedNoon = false;
    this.medConfirmedEvening = false;
    this.medConfirmedBedtime = false;
    if (this.dateISO) {
      this.weekStatusMap[this.dateISO] = {
        morning: Boolean(p.confirmedMorning),
        evening: Boolean(p.confirmedEvening)
      };
    }
    this.dirty = false;
  },

  getWeekDatesISO(refISO) {
    return getWeekDatesISO(refISO);
  },

  loadWeekStatusForDate(refISO) {
    const days = this.getWeekDatesISO(refISO);
    const wkKey = `${this.dormId}_${days[0]}`;
    if (this._loadedWeekKey === wkKey) return;
    this._loadedWeekKey = wkKey;
    Promise.all(days.map(iso =>
      FB.getDocOnce(['dailyDormPublic', `${iso}_${this.dormId}`])
        .then(data => ({ iso, morning: Boolean(data?.confirmedMorning), evening: Boolean(data?.confirmedEvening) }))
        .catch(() => ({ iso, morning: false, evening: false }))
    )).then(rows => {
      rows.forEach(r => { this.weekStatusMap[r.iso] = { morning: r.morning, evening: r.evening }; });
      if (this.tab === 'daily' && this.dailyView === 'home') this.app.render();
    });
  },

  canEditDate() {
    const today = todayISO();
    const yesterday = addDaysISO(today, -1);
    if (this.dateISO === today || this.dateISO === yesterday) return true;
    if (userHasRole(this.app.profile, 'admin')) return true;
    const key = `${this.dateISO}_${this.dormId}`;
    return Boolean(this.app.unlocks && this.app.unlocks[key]);
  },

  changeDate(delta) {
    this.pickDate(addDaysISO(this.dateISO, delta));
  },

  pickDate(newISO) {
    if (!newISO || newISO === this.dateISO) return;
    this.app.guardUnsaved(() => {
      this.dateISO = newISO;
      this.dirty = false;
      this.pubDoc = null;
      this.privDoc = null;
      this.subscribeDailyData();
    });
  },

  getTheme() {
    const dm = getDorm(this.dormId);
    const sub = isSubDormActive(this.app?.profile?.subDorm, this.dateISO) && this.app.profile.subDorm.dormId === this.dormId;
    return {
      main: dm.main, dark: dm.dark, soft: dm.soft, border: dm.border,
      title: sub ? `หอ${dm.full} (นอนหอแทน)` : `หอ${dm.full}`,
      icon: 'home'
    };
  },

  getNavItems() {
    const pendingCnt = Object.keys(this.draftPriv?.pendingItems || {}).length;
    const openRepairs = (this.currentStatusDoc?.repairs || []).filter(r => r.status !== 'ซ่อมเสร็จแล้ว').length;
    return [
      { id: 'daily', label: 'งานประจำวัน', icon: 'clipboard-check', badge: this.infirmaryAlerts.length },
      { id: 'inout', label: 'รับเข้า–ออก', icon: 'arrow-left-right', badge: pendingCnt },
      { id: 'wallet', label: 'ของใช้·เงิน', icon: 'wallet', badge: openRepairs },
      { id: 'report', label: 'ภาพส่ง LINE', icon: 'image', badge: 0 }
    ];
  },

  getFixedBarConfig() {
    if (!this.canEditDate() || this.tab !== 'daily') return null;
    if (this.dailyView !== 'wizard' || !this.dirty) return null;
    return {
      dirty: true,
      compact: true,
      title: 'ยังไม่บันทึก',
      btnLabel: 'บันทึก',
      onClick: 'window.ROLE_DORM.saveDaily(false, false)'
    };
  },

  getMorningCutoffTime() {
    return this.app?.getCfg()?.morningCutoffTime || '08:00';
  },

  getEveningCutoffTime() {
    return this.app?.getCfg()?.eveningCutoffTime || '20:00';
  },

  cancelReReportTimer() {
    if (this._reReportTimer) {
      clearTimeout(this._reReportTimer);
      this._reReportTimer = null;
    }
  },

  scheduleReReportNotice(periods = [], delayMs = 6200) {
    const valid = periods.filter(p => p === 'morning' || p === 'evening');
    if (!valid.length) return;
    this.cancelReReportTimer();
    const trigger = () => {
      valid.forEach(p => { this.reReportNotice[p] = true; });
      const lbl = valid.map(p => p === 'morning' ? 'รอบเช้า' : 'รอบเย็น').join('และ');
      this.app.toast(`ยอด${lbl}มีการเปลี่ยนแปลง กรุณาพิจารณาส่งภาพรายงานใน LINE ใหม่อีกครั้ง`, 'info');
      this.app.render();
    };
    if (delayMs <= 0) trigger();
    else this._reReportTimer = setTimeout(trigger, delayMs);
  },

  computeCountsFromStatuses(stMap = {}, tMap = null) {
    const tempSource = tMap || this.draftPub?.morningTemps || {};
    const feverTh = Number(this.app.getCfg().feverThreshold) || 37.5;
    let total = this.students.length, inSchool = 0, sick = 0, hospital = 0, atHome = 0, fever = 0;

    this.students.forEach(st => {
      const s = stMap[st.id] || 'IN_SCHOOL';
      const t = parseFloat(tempSource[st.id]);
      if (!isNaN(t) && t >= feverTh) fever++;
      if (s === 'AT_HOME') atHome++;
      else if (s === 'HOSPITAL') hospital++;
      else if (s === 'INFIRMARY') sick++;
      else inSchool++;
    });
    return { total, inSchool, sick, hospital, atHome, fever };
  },

  computeCounts() {
    return this.computeCountsFromStatuses(this.draftPub?.statuses || {}, this.draftPub?.morningTemps || {});
  },

  getMorningCounts() {
    if (this.draftPub?.morningSnapshot?.counts) return this.draftPub.morningSnapshot.counts;
    return this.computeCounts();
  },

  getEveningCounts() {
    if (this.draftPub?.eveningSnapshot?.counts) return this.draftPub.eveningSnapshot.counts;
    return this.computeCounts();
  },

  /* --- ดึงสรุปอาการตั้งแต่เมื่อคืนของเด็กแต่ละคน (สำหรับเช็กซ้ำตอนเช้า) --- */
  getOvernightIssue(sid) {
    const feverTh = Number(this.app.getCfg().feverThreshold) || 37.5;
    const yPub = this.yesterdayPubDoc || {};
    const yPriv = this.yesterdayPrivDoc || {};
    const eTemp = yPub.eveningTemps?.[sid] || yPriv.eveningTemps?.[sid] || '';
    const isFever = !isNaN(parseFloat(eTemp)) && parseFloat(eTemp) >= feverTh;
    const eNote = (yPub.eveningNotes?.[sid] || '').trim();
    const eCare = yPub.eveningFeverCare?.[sid] || null;
    if (!isFever && !eNote && !eCare) return null;

    const parts = [];
    if (isFever) parts.push(`ไข้ ${eTemp}°C`);
    if (eCare?.actions?.length) {
      const timeStr = eCare.medTime ? ` (${eCare.medTime} น.)` : '';
      parts.push(`${eCare.actions.join(', ')}${timeStr}`);
    }
    if (eNote) parts.push(eNote);
    return { temp: eTemp, isFever, note: eNote, care: eCare, summary: parts.join(' · ') };
  },

  setOvernightFollowUp(sid, statusVal) {
    if (!this.canEditDate()) return;
    if (!this.draftPub.overnightFollowUp) this.draftPub.overnightFollowUp = {};
    this.draftPub.overnightFollowUp[sid] = this.draftPub.overnightFollowUp[sid] === statusVal ? '' : statusVal;
    this.dirty = true;
    this.app.render();
  },

  copyOvernightToMorning(sid) {
    if (!this.canEditDate()) return;
    const ov = this.getOvernightIssue(sid);
    if (!ov) return;
    const txt = ov.note || ov.summary;
    this.draftPub.morningNotes[sid] = txt;
    if (!this.draftPub.overnightFollowUp) this.draftPub.overnightFollowUp = {};
    this.draftPub.overnightFollowUp[sid] = 'PERSISTING';
    this.dirty = true;
    const inp = document.getElementById(`mNoteInp_${sid}`);
    if (inp) inp.value = txt;
    this.app.toast('คัดลอกอาการจากเมื่อคืนลงรอบเช้าแล้วค่ะ', 'success');
    this.app.refreshChrome();
  },

  copyAllOvernightToMorning() {
    if (!this.canEditDate()) return;
    let cnt = 0;
    this.students.forEach(st => {
      if ((this.draftPub.statuses[st.id] || 'IN_SCHOOL') === 'AT_HOME') return;
      const ov = this.getOvernightIssue(st.id);
      if (!ov) return;
      const txt = ov.note || ov.summary;
      this.draftPub.morningNotes[st.id] = txt;
      if (!this.draftPub.overnightFollowUp) this.draftPub.overnightFollowUp = {};
      this.draftPub.overnightFollowUp[st.id] = 'PERSISTING';
      const inp = document.getElementById(`mNoteInp_${st.id}`);
      if (inp) inp.value = txt;
      cnt++;
    });
    if (cnt) {
      this.dirty = true;
      this.app.render();
      this.app.toast(`คัดลอกอาการจากเมื่อคืนแล้ว ${cnt} คนค่ะ`, 'success');
    }
  },

  copyMorningToEvening(sid) {
    if (!this.canEditDate()) return;
    const feverTh = Number(this.app.getCfg().feverThreshold) || 37.5;
    const mT = this.draftPub.morningTemps[sid] || '';
    const mNote = (this.draftPub.morningNotes[sid] || '').trim();
    const hasFev = !isNaN(parseFloat(mT)) && parseFloat(mT) >= feverTh;
    const txt = mNote || (hasFev ? `มีไข้ต่อเนื่องจากเช้า (${mT}°C)` : '');
    if (!txt) return;
    this.draftPub.eveningNotes[sid] = txt;
    this.dirty = true;
    const inp = document.getElementById(`eNoteInp_${sid}`);
    if (inp) inp.value = txt;
    const btn = document.getElementById(`btnCopyM2E_${sid}`);
    if (btn) {
      btn.className = 'shrink-0 h-8 px-2.5 rounded-xl font-bold text-[11px] transition bg-[#203A3C] text-white';
      btn.textContent = '✓ คัดลอกแล้ว';
    }
    this.app.toast('คัดลอกอาการจากรอบเช้าลงรอบเย็นแล้วค่ะ', 'success');
    this.app.refreshChrome();
  },

  copyAllMorningToEvening() {
    if (!this.canEditDate()) return;
    const feverTh = Number(this.app.getCfg().feverThreshold) || 37.5;
    let cnt = 0;
    this.students.forEach(st => {
      if ((this.draftPub.statuses[st.id] || 'IN_SCHOOL') === 'AT_HOME') return;
      const mT = this.draftPub.morningTemps[st.id] || '';
      const mNote = (this.draftPub.morningNotes[st.id] || '').trim();
      const hasFev = !isNaN(parseFloat(mT)) && parseFloat(mT) >= feverTh;
      const txt = mNote || (hasFev ? `มีไข้ต่อเนื่องจากเช้า (${mT}°C)` : '');
      if (!txt) return;
      this.draftPub.eveningNotes[st.id] = txt;
      cnt++;
    });
    if (cnt) {
      this.dirty = true;
      this.app.render();
      this.app.toast(`คัดลอกอาการจากรอบเช้าลงรอบเย็นแล้ว ${cnt} คนค่ะ`, 'success');
    }
  },

  /* ========================================================================
   * การ์ดสรุปส่งมอบเวร (Shift Handover Summary)
   * ======================================================================== */
  getHandoverItems() {
    const hospList = this.students.filter(st => this.draftPub.statuses[st.id] === 'HOSPITAL');
    const infList = this.students.filter(st => this.draftPub.statuses[st.id] === 'INFIRMARY');
    const pendingList = Object.entries(this.draftPriv.pendingItems || {}).map(([sid, item]) => ({ sid, ...item }));
    const careList = this.infirmaryAlerts || [];
    const total = hospList.length + infList.length + pendingList.length + careList.length;
    return { hospList, infList, pendingList, careList, total };
  },

  copyHandoverSummary() {
    const dm = getDorm(this.dormId);
    const ho = this.getHandoverItems();
    const particle = this.app.profile?.particle || 'ค่ะ';
    const lines = [
      `เรียนผู้บริหาร ครูหอนอน และครูเวรประจำวันทุกท่าน`,
      '',
      `หอนอน ${dm.full} ขออนุญาตแจ้งสรุปส่งมอบเวรและรายการเฝ้าระวัง`,
      `วันที่ ${formatThaiDate(this.dateISO, true)}`,
      ''
    ];
    if (ho.hospList.length) {
      lines.push(`• อยู่โรงพยาบาล (${ho.hospList.length} คน): ${ho.hospList.map(s => `${s.nickname} (${s.className})`).join(', ')}`);
    }
    if (ho.infList.length) {
      lines.push(`• พักเรือนพยาบาล (${ho.infList.length} คน): ${ho.infList.map(s => `${s.nickname} (${s.className})`).join(', ')}`);
    }
    if (ho.careList.length) {
      lines.push(`• เฝ้าระวังต่อเนื่องจากพยาบาล (${ho.careList.length} คน):`);
      ho.careList.forEach(c => lines.push(`  - ${c.studentNameNoTitle}: ${c.continuousCare || c.status}`));
    }
    if (ho.pendingList.length) {
      lines.push(`• ของค้างที่หอ รอส่งคืนผู้ปกครอง (${ho.pendingList.length} รายการ):`);
      ho.pendingList.forEach(p => lines.push(`  - ${p.name}: ${p.itemsText}`));
    }
    if (ho.total === 0) lines.push(`ไม่มีรายการเฝ้าระวังหรือของค้างส่งมอบ${particle}`);
    lines.push('', `ขอบคุณ${particle} 🙏🏻`);
    this.app.copyText(lines.join('\n'));
  },

  /* ========================================================================
   * การ์ดข้อมูลฉุกเฉิน & ประวัติเจ็บป่วยย้อนหลังรายบุคคล
   * ======================================================================== */
  openEmergencyCard(sid) {
    const st = this.students.find(x => x.id === sid);
    if (!st) return;
    openEmergencyCardSheet(this.app, st, this.medicalMap[sid] || {});
  },

  async openStudentHistorySheet(sid) {
    const st = this.students.find(x => x.id === sid);
    if (!st) return;
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="font-display font-bold text-base text-ink truncate">ประวัติเจ็บป่วยย้อนหลัง</h3>
          <p class="text-xs text-muted truncate">${esc(st.nickname)} · ${esc(st.fullNameNoTitle)} (${esc(st.className)})</p>
        </div>
        <button onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div id="dormStuHistBody" class="p-4 text-xs text-center text-muted py-10">กำลังโหลดประวัติย้อนหลัง...</div>
    `, false);

    try {
      const rows = await FB.getStudentIllnessHistoryCached(sid, false);
      const symMaster = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;
      const symFreq = {};
      rows.forEach(r => {
        parseKnownMultiSelect(r.symptoms, symMaster).forEach(s => { symFreq[s] = (symFreq[s] || 0) + 1; });
      });
      const topSyms = Object.entries(symFreq).sort((a, b) => b[1] - a[1]).slice(0, 3);
      const box = document.getElementById('dormStuHistBody');
      if (!box) return;
      box.className = 'p-4 space-y-3 overflow-y-auto flex-1 text-xs sheet-safe-pb';
      box.innerHTML = `
        <div class="p-3 rounded-2xl bg-sky-50 border border-sky-200 space-y-1 text-left">
          <p class="font-display font-bold text-sm text-sky-950">พบประวัติทั้งหมด ${rows.length} ครั้ง</p>
          ${topSyms.length ? `<p class="text-sky-900">อาการที่พบบ่อย: ${topSyms.map(([k, v]) => `<b>${esc(k)}</b> (${v})`).join(' · ')}</p>` : ''}
        </div>
        <div class="space-y-2 text-left">
          ${rows.slice(0, 12).map(r => {
            const syms = parseKnownMultiSelect(r.symptoms, symMaster);
            return `
              <div class="p-3 rounded-2xl bg-white border border-line space-y-1">
                <div class="flex items-center justify-between gap-2">
                  <b class="text-ink">${formatThaiDate(r.date)} ${r.time ? `· ${esc(r.time)} น.` : ''}</b>
                  <span class="px-2 py-0.5 rounded-lg bg-canvas text-muted text-[10.5px]">${esc(r.status || '-')}</span>
                </div>
                ${syms.length ? `<p class="text-sky-900 font-semibold">อาการ: ${esc(syms.join(', '))}</p>` : ''}
                ${r.atkText ? `<p class="text-rose-700 font-bold">ATK: ${esc(r.atkText)}</p>` : ''}
                ${r.service ? `<p class="text-ink">การดูแล: ${esc(r.service)}</p>` : ''}
                ${r.hospital ? `<p class="text-purple-800 font-semibold">ส่งต่อ รพ.: ${esc(r.hospital)}</p>` : ''}
              </div>
            `;
          }).join('') || '<p class="text-center text-muted py-6">ยังไม่พบประวัติการรับบริการในระบบค่ะ</p>'}
        </div>
      `;
    } catch (err) {
      const box = document.getElementById('dormStuHistBody');
      if (box) box.innerHTML = `<p class="text-rose-600">โหลดประวัติไม่สำเร็จ: ${esc(err.message)}</p>`;
    }
  },

  /* ========================================================================
   * ตั้งต้นสถานะนักเรียนกลางเทอม (Baseline Setup)
   * - ค้นหาชื่อได้แบบสด (ไม่หลุดโฟกัส)
   * - คลิกชิปอัปเดตเฉพาะการ์ดเดิม ไม่เด้งกลับบนสุด
   * - มีปุ่ม Apply ทั้งหมด และเลือก "ไม่ทราบ" ในช่องกลับบ้านตั้งแต่วันที่ได้
   * ======================================================================== */
  openBaselineSetupSheet() {
    const curMap = { ...(this.draftPub?.statuses || {}) };
    const homeSinceMap = { ...(this.currentStatusDoc?.homeSince || {}) };
    this.baselineDraft = { statuses: {}, homeSince: {} };
    this.baselineSearch = '';
    this.students.forEach(st => {
      const s = curMap[st.id] || 'IN_SCHOOL';
      this.baselineDraft.statuses[st.id] = s;
      if (s === 'AT_HOME') {
        this.baselineDraft.homeSince[st.id] = Object.prototype.hasOwnProperty.call(homeSinceMap, st.id)
          ? homeSinceMap[st.id]
          : this.dateISO;
      }
    });
    this.renderBaselineSetupSheet();
  },

  buildBaselineCardInnerHTML(st, dm) {
    const d = this.baselineDraft;
    const s = d.statuses[st.id] || 'IN_SCHOOL';
    const hasSinceKey = Object.prototype.hasOwnProperty.call(d.homeSince, st.id);
    const since = hasSinceKey ? d.homeSince[st.id] : this.dateISO;
    const isUnknown = since === '';

    return `
      <div class="flex items-center justify-between gap-2">
        <div class="min-w-0">
          <p class="font-semibold text-sm text-ink truncate">${esc(st.nickname)} · ${esc(st.fullNameNoTitle)}</p>
          <p class="text-muted">${esc(st.className)}</p>
        </div>
        <div class="flex gap-1 shrink-0">
          ${[['IN_SCHOOL','อยู่หอ'],['AT_HOME','อยู่บ้าน'],['HOSPITAL','อยู่ รพ.'],['INFIRMARY','เรือนพยบ.']].map(([k, lbl]) => `
            <button type="button" onclick="window.ROLE_DORM.setBaselineStudent('${esc(st.id)}','${k}')" class="px-2 py-1 rounded-lg font-semibold border transition active:scale-95 ${s === k ? 'text-white border-transparent' : 'bg-canvas text-ink border-line'}" style="${s === k ? `background:${dm.main};` : ''}">${lbl}</button>
          `).join('')}
        </div>
      </div>
      ${s === 'AT_HOME' ? `
        <div class="flex items-center justify-between gap-2 flex-wrap pt-1.5 border-t border-amber-200/70">
          <span class="text-amber-900 font-semibold text-[11px]">กลับบ้านตั้งแต่ (นับ 7 วันตรวจ ATK):</span>
          <div class="flex items-center gap-1.5">
            <input type="date" value="${esc(since)}" onchange="window.ROLE_DORM.setBaselineHomeSince('${esc(st.id)}',this.value)" class="h-8 bg-white border border-amber-200 rounded-lg px-2 text-xs outline-none ${isUnknown ? 'opacity-55' : ''}" />
            <button type="button" onclick="window.ROLE_DORM.toggleBaselineHomeUnknown('${esc(st.id)}')" class="h-8 px-2.5 rounded-lg text-[11px] font-bold border transition active:scale-95 ${isUnknown ? 'bg-[#203A3C] text-white border-transparent' : 'bg-white text-amber-900 border-amber-200'}">${isUnknown ? '✓ ไม่ทราบ' : 'ไม่ทราบ'}</button>
          </div>
        </div>
      ` : ''}
    `;
  },

  updateBaselineSummaryDom() {
    const d = this.baselineDraft;
    if (!d) return;
    let inCnt = 0, homeCnt = 0, hospCnt = 0, infCnt = 0;
    this.students.forEach(st => {
      const s = d.statuses[st.id] || 'IN_SCHOOL';
      if (s === 'AT_HOME') homeCnt++;
      else if (s === 'HOSPITAL') hospCnt++;
      else if (s === 'INFIRMARY') infCnt++;
      else inCnt++;
    });
    const elIn = document.getElementById('blCntIn');
    const elHome = document.getElementById('blCntHome');
    const elHosp = document.getElementById('blCntHosp');
    const elInf = document.getElementById('blCntInf');
    if (elIn) elIn.textContent = inCnt;
    if (elHome) elHome.textContent = homeCnt;
    if (elHosp) elHosp.textContent = hospCnt;
    if (elInf) elInf.textContent = infCnt;
  },

  updateBaselineCardDom(sid) {
    const st = this.students.find(x => x.id === sid);
    const el = document.getElementById(`baselineCard_${sid}`);
    if (!st || !el) return;
    const dm = getDorm(this.dormId);
    const s = this.baselineDraft.statuses[sid] || 'IN_SCHOOL';
    el.className = `p-3 rounded-2xl border ${s === 'IN_SCHOOL' ? 'bg-white border-line' : 'bg-amber-50/55 border-amber-200'} space-y-2`;
    el.innerHTML = this.buildBaselineCardInnerHTML(st, dm);
  },

  filterBaselineDom(qVal) {
    this.baselineSearch = qVal || '';
    const q = this.baselineSearch.trim().toLowerCase();
    let visible = 0;
    document.querySelectorAll('[data-baseline-row]').forEach(el => {
      const hay = el.getAttribute('data-hay') || '';
      const show = !q || hay.includes(q);
      el.style.display = show ? '' : 'none';
      if (show) visible++;
    });
    const emptyEl = document.getElementById('baselineSearchEmpty');
    if (emptyEl) emptyEl.classList.toggle('hidden', visible > 0);
  },

  applyAllBaselineStatus(status) {
    const labelMap = { IN_SCHOOL: 'อยู่หอ', AT_HOME: 'อยู่บ้าน', HOSPITAL: 'อยู่ รพ.', INFIRMARY: 'เรือนพยบ.' };
    this.students.forEach(st => {
      this.baselineDraft.statuses[st.id] = status;
      if (status === 'AT_HOME' && !Object.prototype.hasOwnProperty.call(this.baselineDraft.homeSince, st.id)) {
        this.baselineDraft.homeSince[st.id] = this.dateISO;
      }
      this.updateBaselineCardDom(st.id);
    });
    this.updateBaselineSummaryDom();
    this.app.toast(`ตั้งสถานะทั้งหมดเป็น "${labelMap[status] || status}" แล้วค่ะ`, 'info');
  },

  setBaselineHomeSince(sid, val) {
    this.baselineDraft.homeSince[sid] = val || '';
    this.updateBaselineCardDom(sid);
  },

  toggleBaselineHomeUnknown(sid) {
    const cur = this.baselineDraft.homeSince[sid];
    this.baselineDraft.homeSince[sid] = (cur === '') ? this.dateISO : '';
    this.updateBaselineCardDom(sid);
  },

  renderBaselineSetupSheet() {
    const d = this.baselineDraft;
    const dm = getDorm(this.dormId);

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="font-display font-bold text-base text-ink truncate">ตั้งต้นสถานะนักเรียนปัจจุบัน · หอ${dm.short}</h3>
          <p class="text-xs text-muted">ค้นหาชื่อ หรือแตะเลือกสถานะทีละคน / ตั้งทั้งหมดได้เลยค่ะ</p>
        </div>
        <button type="button" onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>

      <!-- แถบควบคุมตรึงด้านบน (สรุปยอด + ค้นหา + Apply ทั้งหมด) -->
      <div class="px-4 py-3 bg-[#F2F7FD] border-b border-line/70 space-y-2.5 shrink-0 text-xs">
        <div class="grid grid-cols-4 gap-1.5 text-center tnums">
          <div class="bg-white rounded-xl py-1.5 px-1"><b id="blCntIn" class="text-sm text-ink">0</b><p class="text-[10px] text-muted">อยู่หอ</p></div>
          <div class="bg-white rounded-xl py-1.5 px-1"><b id="blCntHome" class="text-sm text-amber-800">0</b><p class="text-[10px] text-muted">อยู่บ้าน</p></div>
          <div class="bg-white rounded-xl py-1.5 px-1"><b id="blCntHosp" class="text-sm text-rose-700">0</b><p class="text-[10px] text-muted">อยู่ รพ.</p></div>
          <div class="bg-white rounded-xl py-1.5 px-1"><b id="blCntInf" class="text-sm text-[#3F8897]">0</b><p class="text-[10px] text-muted">เรือนพยบ.</p></div>
        </div>

        <div class="relative">
          <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2"></i>
          <input type="text" value="${esc(this.baselineSearch || '')}" oninput="window.ROLE_DORM.filterBaselineDom(this.value)" placeholder="ค้นหาชื่อเล่น ชื่อจริง หรือห้องเรียน..." class="w-full h-9 bg-white rounded-xl pl-9 pr-3 text-xs text-ink outline-none" />
        </div>

        <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          <span class="text-[11px] font-bold text-muted shrink-0">Apply ทั้งหมด:</span>
          ${[['IN_SCHOOL','อยู่หอ'],['AT_HOME','อยู่บ้าน'],['HOSPITAL','อยู่ รพ.'],['INFIRMARY','เรือนพยบ.']].map(([k, lbl]) => `
            <button type="button" onclick="window.ROLE_DORM.applyAllBaselineStatus('${k}')" class="shrink-0 h-7 px-2.5 rounded-full bg-white text-ink font-bold text-[11px] border border-line active:scale-95 transition">${lbl}</button>
          `).join('')}
        </div>
      </div>

      <div id="baselineListWrap" class="p-4 space-y-2.5 overflow-y-auto flex-1 text-xs">
        ${this.students.map(st => {
          const s = d.statuses[st.id] || 'IN_SCHOOL';
          const hay = `${st.nickname || ''} ${st.fullNameNoTitle || ''} ${st.fullName || ''} ${st.className || ''}`.toLowerCase();
          return `
            <div id="baselineCard_${esc(st.id)}" data-baseline-row data-hay="${esc(hay)}" class="p-3 rounded-2xl border ${s === 'IN_SCHOOL' ? 'bg-white border-line' : 'bg-amber-50/55 border-amber-200'} space-y-2">
              ${this.buildBaselineCardInnerHTML(st, dm)}
            </div>
          `;
        }).join('')}
        <p id="baselineSearchEmpty" class="hidden text-center text-muted py-6">ไม่พบรายชื่อนักเรียนที่ตรงกับคำค้นหา</p>
      </div>

      <div class="p-4 bg-white border-t border-line shrink-0 sheet-safe-pb">
        <button type="button" onclick="window.ROLE_DORM.saveBaselineSetup()" class="w-full h-12 rounded-2xl text-white font-display font-bold text-sm active:scale-[0.99] transition" style="background:${dm.main};">
          บันทึกสถานะตั้งต้นและใช้ต่อเนื่องทุกวัน
        </button>
      </div>
    `, false, true);

    this.updateBaselineSummaryDom();
  },

  setBaselineStudent(sid, status) {
    this.baselineDraft.statuses[sid] = status;
    if (status === 'AT_HOME' && !Object.prototype.hasOwnProperty.call(this.baselineDraft.homeSince, sid)) {
      this.baselineDraft.homeSince[sid] = this.dateISO;
    }
    this.updateBaselineCardDom(sid);
    this.updateBaselineSummaryDom();
  },

  async saveBaselineSetup() {
    const d = this.baselineDraft;
    const cleanHomeSince = {};
    this.students.forEach(st => {
      if ((d.statuses[st.id] || 'IN_SCHOOL') === 'AT_HOME') {
        cleanHomeSince[st.id] = Object.prototype.hasOwnProperty.call(d.homeSince, st.id) ? d.homeSince[st.id] : '';
      }
    });
    this.app.showSavingPill?.('กำลังบันทึกสถานะตั้งต้น...');
    try {
      await FB.saveDocMerge(['dormCurrentStatus', this.dormId], {
        dormId: this.dormId,
        initialized: true,
        statuses: d.statuses,
        homeSince: cleanHomeSince
      });
      this.draftPub.statuses = { ...d.statuses };
      this.app.closeSheet(true);
      await this.saveDaily(false);
      this.app.toast('บันทึกสถานะตั้งต้นเรียบร้อยแล้ว ระบบจะส่งต่อสถานะให้อัตโนมัติทุกวันค่ะ', 'success');
    } catch (err) {
      this.app.toast(`บันทึกสถานะตั้งต้นไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.app.hideSavingPill?.();
    }
  },

  /* ========================================================================
   * Quick Menu อุณหภูมิ + กล่องดูแลไข้และคำนวณพาราฯ กางอัตโนมัติ (Inline Auto-Expand)
   * ไม่ re-render ทั้งหน้า ไม่หลุดโฟกัสขณะพิมพ์
   * ======================================================================== */
  getFeverCareObj(periodType, sid, createIfMissing = false) {
    const mapKey = periodType === 'morning' ? 'morningFeverCare' : 'eveningFeverCare';
    if (!this.draftPub[mapKey]) this.draftPub[mapKey] = {};
    if (!this.draftPub[mapKey][sid] && createIfMissing) {
      this.draftPub[mapKey][sid] = {
        medTime: nowHHMM(),
        actions: [],
        weightOverride: ''
      };
    }
    return this.draftPub[mapKey][sid] || null;
  },

  getStudentWeight(periodType, sid) {
    const care = this.getFeverCareObj(periodType, sid, false);
    if (care && care.weightOverride !== '' && care.weightOverride !== undefined && care.weightOverride !== null) {
      return care.weightOverride;
    }
    const st = this.students.find(x => x.id === sid);
    const med = this.medicalMap[sid] || {};
    return st?.weight ?? med?.weight ?? '';
  },

  renderFeverCareBoxInner(periodType, sid) {
    const st = this.students.find(x => x.id === sid);
    if (!st) return '';
    const med = this.medicalMap[sid] || {};
    const editable = this.canEditDate();
    const care = this.getFeverCareObj(periodType, sid, true);
    const weightVal = this.getStudentWeight(periodType, sid);
    const dose = calcParacetamolDose(weightVal);
    const medTime = care.medTime || nowHHMM();
    const recheckTime = addMinutesHHMM(medTime, 30);
    const nextMedTime = addMinutesHHMM(medTime, 240);
    const rawAllergy = String(med.drugAllergy || '').trim();
    const hasAllergy = isRealAllergy(rawAllergy);

    return `
      <div class="space-y-3 text-xs">
        <div class="flex items-center justify-between gap-2">
          <span class="font-bold text-sm text-ink">ดูแลไข้ & คำนวณยา</span>
          <span class="px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${hasAllergy ? 'bg-rose-100 text-rose-800' : 'bg-[#EBF1F6] text-muted'}">
            ${hasAllergy ? `แพ้ยา: ${esc(rawAllergy)}` : 'ไม่แพ้ยา'}
          </span>
        </div>

        <div class="p-3.5 rounded-2xl bg-[#F2F7FD] space-y-2">
          <div class="flex items-center justify-between gap-2">
            <span class="font-semibold text-muted">น้ำหนักตัว</span>
            <div class="flex items-center gap-1 shrink-0">
              <input type="number" step="0.5" inputmode="decimal" ${editable ? '' : 'disabled'} value="${esc(weightVal)}" oninput="window.ROLE_DORM.updateFeverWeightDom('${periodType}','${esc(sid)}',this.value)" placeholder="กก." class="w-16 h-8 bg-white rounded-xl px-2 text-right font-bold text-ink outline-none tnums" />
              <span class="text-muted">กก.</span>
            </div>
          </div>
          <div id="feverDose_${periodType}_${esc(sid)}" class="pt-1.5 border-t border-line/70">
            <p class="font-bold text-sm ${dose.valid ? 'text-ink' : 'text-rose-700'}">${esc(this.formatCompactDoseLabel(dose))}</p>
            ${dose.alt ? `<p class="text-[11px] text-muted mt-0.5">${esc(dose.alt)}</p>` : ''}
            <p class="text-[11px] text-muted mt-0.5">${esc(dose.note)}</p>
          </div>
        </div>

        <div class="rounded-2xl bg-[#F2F7FD] grid grid-cols-3 divide-x divide-line/80 overflow-hidden tnums">
          <div class="p-2.5">
            <span class="text-[10.5px] text-muted block">ให้ยา</span>
            <input type="time" ${editable ? '' : 'disabled'} value="${esc(medTime)}" onchange="window.ROLE_DORM.updateFeverMedTimeDom('${periodType}','${esc(sid)}',this.value)" class="w-full font-bold text-xs text-ink bg-transparent outline-none mt-0.5" />
          </div>
          <div class="p-2.5">
            <span class="text-[10.5px] text-muted block">วัดซ้ำ</span>
            <b id="feverRecheck_${periodType}_${esc(sid)}" class="text-xs text-ink block mt-0.5">${recheckTime} น.</b>
          </div>
          <div class="p-2.5">
            <span class="text-[10.5px] text-muted block">รอบถัดไป</span>
            <b id="feverNextMed_${periodType}_${esc(sid)}" class="text-xs text-[#3F8897] block mt-0.5">${nextMedTime} น.</b>
          </div>
        </div>

        <div class="space-y-1.5">
          <p class="font-semibold text-muted">การดูแลที่ทำแล้ว</p>
          <div class="flex flex-wrap gap-1.5">
            ${FEVER_CARE_ACTIONS.map(act => {
              const on = (care.actions || []).includes(act);
              return `<button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.toggleFeverActionDom('${periodType}','${esc(sid)}','${esc(act)}',this)" class="px-3 py-1.5 rounded-full text-[11.5px] font-semibold transition ${on ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}">${on ? '✓ ' : ''}${esc(act)}</button>`;
            }).join('')}
          </div>
        </div>

        <div class="p-3 rounded-2xl bg-rose-50/80 text-[11px] text-rose-900 leading-snug">
          <b>สัญญาณอันตราย:</b> ${esc(FEVER_DANGER_SIGNS)}
        </div>

        <button type="button" onclick="window.ROLE_DORM.copyFeverAlertLine('${periodType}','${esc(sid)}')" class="w-full h-11 rounded-2xl bg-[#203A3C] text-white font-bold text-xs flex items-center justify-center gap-1.5 active:scale-[0.98] transition">
          <i data-lucide="copy" class="w-3.5 h-3.5"></i> คัดลอกส่ง LINE
        </button>
      </div>
    `;
  },

  updateFeverWeightDom(periodType, sid, val) {
    const care = this.getFeverCareObj(periodType, sid, true);
    care.weightOverride = val;
    this.dirty = true;
    const dose = calcParacetamolDose(this.getStudentWeight(periodType, sid));
    const el = document.getElementById(`feverDose_${periodType}_${sid}`);
    if (el) {
      el.innerHTML = `
        <p class="font-display font-bold text-sm ${dose.valid ? (dose.isLiquid ? 'text-amber-800' : 'text-sky-900') : 'text-rose-700'}">${esc(dose.primary)}</p>
        ${dose.alt ? `<p class="text-[11px] text-muted">${esc(dose.alt)}</p>` : ''}
        <p class="text-[10.5px] text-amber-900 mt-0.5">${esc(dose.note)}</p>
      `;
    }
    this.app.refreshChrome();
  },

  updateFeverMedTimeDom(periodType, sid, hhmm) {
    const care = this.getFeverCareObj(periodType, sid, true);
    care.medTime = hhmm || nowHHMM();
    this.dirty = true;
    const rc = document.getElementById(`feverRecheck_${periodType}_${sid}`);
    const nm = document.getElementById(`feverNextMed_${periodType}_${sid}`);
    if (rc) rc.textContent = `${addMinutesHHMM(care.medTime, 30)} น.`;
    if (nm) nm.textContent = `${addMinutesHHMM(care.medTime, 240)} น.`;
    this.app.refreshChrome();
  },

  toggleFeverActionDom(periodType, sid, act, btnEl) {
    const care = this.getFeverCareObj(periodType, sid, true);
    if (!Array.isArray(care.actions)) care.actions = [];
    const i = care.actions.indexOf(act);
    const nowOn = i === -1;
    if (nowOn) care.actions.push(act);
    else care.actions.splice(i, 1);
    this.dirty = true;
    if (btnEl) {
      btnEl.className = `px-2.5 py-1 rounded-xl text-[11px] font-semibold border transition ${nowOn ? 'bg-emerald-600 text-white border-transparent' : 'bg-white text-ink border-line'}`;
      btnEl.textContent = `${nowOn ? '✓ ' : ''}${act}`;
    }
    this.app.refreshChrome();
  },

  copyFeverAlertLine(periodType, sid) {
    const st = this.students.find(x => x.id === sid);
    if (!st) return;
    const dm = getDorm(this.dormId);
    const temp = periodType === 'morning' ? (this.draftPub.morningTemps[sid] || '-') : (this.draftPub.eveningTemps[sid] || '-');
    const note = periodType === 'morning' ? (this.draftPub.morningNotes[sid] || '').trim() : (this.draftPub.eveningNotes[sid] || '').trim();
    const care = this.getFeverCareObj(periodType, sid, true);
    const medTime = care.medTime || nowHHMM();
    const recheckTime = addMinutesHHMM(medTime, 30);
    const nextMedTime = addMinutesHHMM(medTime, 240);
    const actionsTxt = (care.actions || []).length ? care.actions.join(', ') : 'เช็ดตัวลดไข้และเฝ้าสังเกตอาการ';
    const particle = this.app.profile?.particle || 'ค่ะ';

    const lines = [
      `เรียนผู้บริหาร ครูหอนอน และครูเวรประจำวันทุกท่าน`,
      '',
      `หอนอน ${dm.full}`,
      `${st.fullName || st.fullNameNoTitle} (${st.nickname}) ห้อง ${st.className}`,
      `มีอาการ ${note || 'มีไข้'} วัดอุณหภูมิได้ ${temp} °C เบื้องต้นได้ดูแลโดย ${actionsTxt}`,
      `เวลา ${medTime} น. นัดวัดไข้ซ้ำเวลา ${recheckTime} น. และสามารถรับประทานยาอีกครั้งเวลา ${nextMedTime} น. ทั้งนี้ได้ประสานผู้ปกครองเรียบร้อยแล้ว${particle}`,
      '',
      `ขอบคุณ${particle} 🙏🏻`
    ];
    this.app.copyText(lines.join('\n'));
  },

  formatCompactDoseLabel(dose) {
    if (!dose || !dose.valid) return dose?.primary || 'กรุณาระบุน้ำหนักเพื่อคำนวณยา';
    return String(dose.primary || '').replace(/\(ประมาณ\s+/g, '(').replace(/ประมาณ\s+/g, '');
  },

  renderFeverCompactBoxInner(periodType, sid) {
    const weightVal = this.getStudentWeight(periodType, sid);
    const dose = calcParacetamolDose(weightVal);
    const care = this.getFeverCareObj(periodType, sid, true);
    const medTime = care.medTime || nowHHMM();
    const recheckTime = addMinutesHHMM(medTime, 30);
    const nextMedTime = addMinutesHHMM(medTime, 240);
    const doseTxt = this.formatCompactDoseLabel(dose);

    return `
      <div class="mt-2.5 p-3 rounded-2xl bg-rose-50/75 space-y-2.5 text-xs">
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0">
            <p class="font-display font-bold text-[13px] text-rose-900 leading-snug">${esc(doseTxt)}</p>
            <p class="text-[11.5px] text-rose-800/80 tnums mt-0.5">${weightVal ? `นน. ${esc(weightVal)} กก.` : 'ยังไม่ระบุน้ำหนัก'}</p>
          </div>
          <div class="text-right shrink-0 tnums">
            <p class="font-display font-bold text-[13px] text-rose-700 leading-snug">วัดซ้ำ ${recheckTime} น.</p>
            <p class="text-[11.5px] text-rose-800/80 mt-0.5">ยาถัดไป ${nextMedTime} น.</p>
          </div>
        </div>
        <button type="button" onclick="window.ROLE_DORM.openFeverManageSheet('${periodType}','${esc(sid)}')" class="w-full h-10 rounded-xl bg-white text-rose-700 font-display font-bold text-xs flex items-center justify-center gap-1 shadow-2xs active:scale-[0.98] transition">
          <span>จัดการไข้ & คัดลอกส่ง LINE</span>
          <i data-lucide="chevron-right" class="w-4 h-4"></i>
        </button>
      </div>
    `;
  },

  openFeverManageSheet(periodType, sid) {
    const st = this.students.find(x => x.id === sid);
    if (!st) return;
    const temp = periodType === 'morning' ? (this.draftPub.morningTemps[sid] || '-') : (this.draftPub.eveningTemps[sid] || '-');
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="font-display font-bold text-base text-rose-800 truncate">จัดการไข้ · ${esc(st.nickname)} (${esc(temp)}°C)</h3>
          <p class="text-xs text-muted truncate">${esc(st.fullNameNoTitle)} · ${esc(st.className)}</p>
        </div>
        <button onclick="window.APP.closeSheet(true);window.ROLE_DORM.refreshFeverCompactDom('${periodType}','${esc(sid)}');" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 overflow-y-auto flex-1 sheet-safe-pb">
        ${this.renderFeverCareBoxInner(periodType, sid)}
      </div>
    `, false);
  },

  refreshFeverCompactDom(periodType, sid) {
    const mount = document.getElementById(`feverBox_${periodType}_${sid}`);
    if (!mount) return;
    const map = periodType === 'morning' ? this.draftPub.morningTemps : this.draftPub.eveningTemps;
    const feverTh = Number(this.app.getCfg().feverThreshold) || 37.5;
    const isFever = !isNaN(parseFloat(map[sid])) && parseFloat(map[sid]) >= feverTh;
    if (isFever) {
      mount.innerHTML = this.renderFeverCompactBoxInner(periodType, sid);
      mount.classList.remove('hidden');
      if (window.lucide) lucide.createIcons();
    } else {
      mount.classList.add('hidden');
    }
  },

  setTempValueDom(periodType, sid, valStr) {
    if (!this.canEditDate()) return this.app.toast('ไม่สามารถแก้ไขข้อมูลย้อนหลังเกิน 1 วันได้ค่ะ', 'error');
    const clean = String(valStr ?? '').trim();
    if (periodType === 'morning') {
      this.draftPub.morningTemps[sid] = clean;
    } else {
      this.draftPub.eveningTemps[sid] = clean;
      this.draftPriv.eveningTemps[sid] = clean;
    }
    this.dirty = true;

    const inp = document.getElementById(`tempInp_${periodType}_${sid}`);
    const wrap = document.getElementById(`tempWrap_${periodType}_${sid}`);
    const feverTh = Number(this.app.getCfg().feverThreshold) || 37.5;
    const num = parseFloat(clean);
    const isFever = !isNaN(num) && num >= feverTh;
    if (inp) {
      if (inp.value !== clean) inp.value = clean;
      inp.classList.toggle('text-rose-600', isFever);
      inp.classList.toggle('text-ink', !isFever);
    }
    if (wrap) {
      wrap.classList.toggle('bg-rose-50', isFever);
      wrap.classList.toggle('ring-1', isFever);
      wrap.classList.toggle('ring-rose-300', isFever);
      wrap.classList.toggle('bg-[#EBF1F6]', !isFever);
    }

    const feverMount = document.getElementById(`feverBox_${periodType}_${sid}`);
    if (feverMount) {
      if (isFever) {
        feverMount.innerHTML = this.renderFeverCompactBoxInner(periodType, sid);
        feverMount.classList.remove('hidden');
        if (window.lucide) lucide.createIcons();
      } else {
        feverMount.classList.add('hidden');
      }
    }

    this.app.refreshChrome();
  },

  updateTempProgressDom(periodType) {
    const present = this.students.filter(st => (this.draftPub.statuses[st.id] || 'IN_SCHOOL') !== 'AT_HOME');
    const map = periodType === 'morning' ? this.draftPub.morningTemps : this.draftPub.eveningTemps;
    const filled = present.filter(st => String(map[st.id] || '').trim() !== '').length;
    const el = document.getElementById(`tempProgress_${periodType}`);
    if (el) el.textContent = `วัดแล้ว ${filled}/${present.length} คน`;
  },

  nudgeTemp(periodType, sid, delta) {
    const map = periodType === 'morning' ? this.draftPub.morningTemps : this.draftPub.eveningTemps;
    const cur = parseFloat(map[sid]);
    const base = isNaN(cur) ? 36.5 : cur;
    const next = Math.max(35.0, Math.min(42.0, Math.round((base + delta) * 10) / 10));
    this.setTempValueDom(periodType, sid, next.toFixed(1));
  },

  fillNormalTempAllEmpty(periodType) {
    if (!this.canEditDate()) return;
    const map = periodType === 'morning' ? this.draftPub.morningTemps : this.draftPub.eveningTemps;
    const prevSnapshot = { ...map };
    const presentStudents = this.students.filter(st => (this.draftPub.statuses[st.id] || 'IN_SCHOOL') !== 'AT_HOME');
    let filled = 0;

    presentStudents.forEach(st => {
      if (!String(map[st.id] || '').trim()) {
        map[st.id] = '36.5';
        if (periodType === 'evening') this.draftPriv.eveningTemps[st.id] = '36.5';
        filled++;
      }
    });

    if (filled === 0) return this.app.toast('กรอกอุณหภูมิครบทุกคนแล้วค่ะ', 'info');
    this.dirty = true;
    this.app.render();

    showUndoToast(`กรอก 36.5°C ให้ ${filled} คนที่ยังว่างแล้ว`, () => {
      if (periodType === 'morning') {
        this.draftPub.morningTemps = prevSnapshot;
      } else {
        this.draftPub.eveningTemps = prevSnapshot;
        this.draftPriv.eveningTemps = { ...prevSnapshot };
      }
      this.app.render();
      this.app.toast('ย้อนกลับค่าอุณหภูมิเดิมแล้วค่ะ', 'info');
    });
  },

  clearAllTemps(periodType) {
    if (!this.canEditDate()) return;
    const map = periodType === 'morning' ? this.draftPub.morningTemps : this.draftPub.eveningTemps;
    const prevSnapshot = { ...map };
    const count = Object.values(map).filter(v => String(v || '').trim() !== '').length;
    if (count === 0) return this.app.toast('ยังไม่มีค่าอุณหภูมิที่กรอกไว้ค่ะ', 'info');

    if (periodType === 'morning') {
      this.draftPub.morningTemps = {};
    } else {
      this.draftPub.eveningTemps = {};
      this.draftPriv.eveningTemps = {};
    }
    this.dirty = true;
    this.app.render();

    showUndoToast(`เคลียร์ค่าอุณหภูมิทั้งหมดแล้ว (${count} คน)`, () => {
      if (periodType === 'morning') {
        this.draftPub.morningTemps = prevSnapshot;
      } else {
        this.draftPub.eveningTemps = prevSnapshot;
        this.draftPriv.eveningTemps = { ...prevSnapshot };
      }
      this.app.render();
      this.app.toast('นำค่าอุณหภูมิเดิมกลับมาแล้วค่ะ', 'info');
    });
  },

  renderTempQuickChips(periodType, sid, curVal) {
    const editable = this.canEditDate();
    const feverTh = Number(this.app.getCfg().feverThreshold) || 37.5;
    return `
      <div class="flex items-center gap-1 flex-wrap">
        ${QUICK_TEMPS.map(v => {
          const on = curVal !== '' && parseFloat(curVal) === parseFloat(v);
          const isHot = parseFloat(v) >= feverTh;
          return `<button type="button" ${editable ? '' : 'disabled'} data-qtemp="${periodType}_${esc(sid)}" data-val="${v}" onclick="window.ROLE_DORM.setTempValueDom('${periodType}','${esc(sid)}','${v}')" class="px-2 py-1 rounded-lg text-[11px] font-bold border transition ${on ? (isHot ? 'bg-rose-600 text-white border-transparent' : 'bg-emerald-600 text-white border-transparent') : 'bg-white text-ink border-line'}">${v}</button>`;
        }).join('')}
        <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.nudgeTemp('${periodType}','${esc(sid)}',-0.1)" class="px-2 py-1 rounded-lg text-[11px] font-bold bg-canvas border border-line text-ink">-0.1</button>
        <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.nudgeTemp('${periodType}','${esc(sid)}',0.1)" class="px-2 py-1 rounded-lg text-[11px] font-bold bg-canvas border border-line text-ink">+0.1</button>
        <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.setTempValueDom('${periodType}','${esc(sid)}','')" class="px-2 py-1 rounded-lg text-[11px] font-semibold bg-rose-50 border border-rose-200 text-rose-700">ล้าง</button>
      </div>
    `;
  },

  /* ========================================================================
   * อัปเดตข้อมูลรายคน + บันทึกข้อมูลลงระบบ
   * ======================================================================== */
  setStudentField(bucket, sid, val) {
    if (!this.canEditDate()) return this.app.toast('ไม่สามารถแก้ไขข้อมูลย้อนหลังเกิน 1 วันได้ กรุณาแจ้งผู้ดูแลระบบปลดล็อกค่ะ', 'error');
    if (bucket === 'status') {
      this.draftPub.statuses[sid] = val;
      if (this.period === 'morning' && this.draftPub.morningSnapshot?.statuses) {
        this.draftPub.morningSnapshot.statuses[sid] = val;
        this.draftPub.morningSnapshot.counts = this.computeCountsFromStatuses(this.draftPub.morningSnapshot.statuses, this.draftPub.morningTemps);
        if (this.draftPub.confirmedMorning) this.reReportNotice.morning = true;
      } else if (this.period === 'evening' && this.draftPub.eveningSnapshot?.statuses) {
        this.draftPub.eveningSnapshot.statuses[sid] = val;
        this.draftPub.eveningSnapshot.counts = this.computeCountsFromStatuses(this.draftPub.eveningSnapshot.statuses, this.draftPub.eveningTemps);
        if (this.draftPub.confirmedEvening) this.reReportNotice.evening = true;
      }
      this.dirty = true;
      this.app.render();
      return;
    }
    if (bucket === 'mTemp') this.draftPub.morningTemps[sid] = val;
    else if (bucket === 'eTemp') { this.draftPub.eveningTemps[sid] = val; this.draftPriv.eveningTemps[sid] = val; }
    else if (bucket === 'mood') {
      this.draftPub.morningMoods[sid] = val;
      const meta = getMoodMeta(val);
      const badge = document.getElementById(`moodBadge_${sid}`);
      if (badge) {
        badge.className = `px-2 py-0.5 rounded-lg border text-[10.5px] font-bold ${meta.badgeCls}`;
        badge.textContent = val;
      }
      const box = document.getElementById(`moodBox_${sid}`);
      if (box) {
        box.className = `rounded-xl px-2.5 py-1.5 border transition ${meta.badgeCls}`;
      }
    }
    else if (bucket === 'note') this.draftPub.morningNotes[sid] = val;
    else if (bucket === 'eNote') this.draftPub.eveningNotes[sid] = val;
    this.dirty = true;
    this.app.refreshChrome();
  },

  setSleepField(sid, field, val) {
    if (!this.canEditDate()) return;
    this.ensureDrafts();
    const cur = this.draftPriv.sleepEntries[sid] || this.getDefaultSleepTimes();
    const next = { ...cur, [field]: val };
    next.hours = calcSleepHours(next.bed, next.wake);
    this.draftPriv.sleepEntries[sid] = next;
    this.dirty = true;

    const badge = document.getElementById(`sleepBadge_${sid}`);
    const st = this.students.find(x => x.id === sid);
    if (badge && st) {
      const low = next.hours !== null && next.hours < minSleepByAge(st.age);
      badge.className = `px-2 py-0.5 rounded-lg font-bold ${low ? 'bg-purple-100 text-purple-800' : 'bg-canvas text-muted'}`;
      badge.textContent = `${next.hours ?? '-'} ชม. ${low ? '(นอนน้อย)' : ''}`;
    }
    this.app.refreshChrome();
  },

  setHk(period, val) {
    if (!this.canEditDate()) return;
    this.draftPriv.hk[period] = this.draftPriv.hk[period] === val ? '' : val;
    this.dirty = true;
    this.app.render();
  },

  setHkNote(period, val) {
    if (!this.canEditDate()) return;
    if (!this.draftPriv.hkNotes) this.draftPriv.hkNotes = { morning: '', noon: '', evening: '' };
    this.draftPriv.hkNotes[period] = val;
    this.dirty = true;
    this.app.refreshChrome();
  },

  markMed(meal, sid, status) {
    if (!this.canEditDate()) return;
    if (!this.draftPriv.medLogs[meal]) this.draftPriv.medLogs[meal] = {};
    if (this.draftPriv.medLogs[meal][sid] === status) {
      delete this.draftPriv.medLogs[meal][sid];
    } else {
      this.draftPriv.medLogs[meal][sid] = status;
    }
    this.dirty = true;
    this.app.render();
  },

  markAllMedsInMeal(meal) {
    if (!this.canEditDate()) return;
    const list = this.getMealStudents(meal);
    if (!list.length) return;
    const prevMealMap = { ...(this.draftPriv.medLogs[meal] || {}) };
    if (!this.draftPriv.medLogs[meal]) this.draftPriv.medLogs[meal] = {};
    list.forEach(st => { this.draftPriv.medLogs[meal][st.id] = 'กินแล้ว'; });
    this.dirty = true;
    this.app.render();

    const mealNames = { morning: 'มื้อเช้า', afternoon: 'มื้อกลางวัน', evening: 'มื้อเย็น', bedtime: 'มื้อก่อนนอน' };
    showUndoToast(`ติ๊กกินยา${mealNames[meal] || ''}ทั้งหมดแล้ว (${list.length} คน)`, () => {
      this.draftPriv.medLogs[meal] = prevMealMap;
      this.app.render();
      this.app.toast('ย้อนกลับรายการยาเดิมแล้วค่ะ', 'info');
    });
  },

  getMealStudents(meal) {
    return this.students.filter(st => {
      if ((this.draftPub.statuses[st.id] || 'IN_SCHOOL') === 'AT_HOME') return false;
      const meds = this.medicalMap[st.id]?.activeMeds || [];
      if (meal === 'morning' || meal === 'bedtime') {
        return meds.some(m => m.doses && (m.doses[meal] || m.doses.prn));
      }
      return meds.some(m => m.doses && m.doses[meal]);
    });
  },

  async saveDaily(confirmMorning = false, confirmEvening = false) {
    if (!this.canEditDate()) return this.app.toast('วันที่นี้ถูกล็อกการแก้ไขแล้วค่ะ', 'error');
    const dateKey = `${this.dateISO}_${this.dormId}`;
    const counts = this.computeCounts();
    const now = nowHHMM();

    if (confirmMorning) {
      this.draftPub.confirmedMorning = true;
      this.draftPub.confirmedAt = this.draftPub.confirmedAt || now;
      const snapStatuses = this.draftPub.morningSnapshot?.statuses
        ? { ...this.draftPub.morningSnapshot.statuses }
        : { ...this.draftPub.statuses };
      this.draftPub.morningSnapshot = {
        statuses: snapStatuses,
        counts: this.computeCountsFromStatuses(snapStatuses, this.draftPub.morningTemps),
        total: this.students.length,
        at: this.draftPub.confirmedAt
      };
    }
    if (confirmMorning) {
      this.reReportNotice.morning = false;
    }
    if (confirmEvening) {
      this.draftPub.confirmedEvening = true;
      this.draftPub.confirmedEveningAt = this.draftPub.confirmedEveningAt || now;
      this.draftPub.eveningSnapshot = {
        statuses: { ...this.draftPub.statuses },
        counts: this.computeCountsFromStatuses(this.draftPub.statuses, this.draftPub.eveningTemps),
        total: this.students.length,
        at: this.draftPub.confirmedEveningAt
      };
      this.reReportNotice.evening = false;
    }

    // sync eveningTemps mirror
    this.draftPriv.eveningTemps = { ...(this.draftPub.eveningTemps || {}) };

    const lowSleepMap = {};
    this.students.forEach(st => {
      const se = this.draftPriv.sleepEntries?.[st.id];
      if (se && se.hours !== null && se.hours < minSleepByAge(st.age)) {
        lowSleepMap[st.id] = se.hours;
      }
    });

    this.app.showSavingPill?.(confirmMorning ? 'กำลังส่งรายงานเช้า...' : confirmEvening ? 'กำลังส่งรายงานเย็น...' : 'กำลังบันทึกข้อมูล...');
    try {
      await FB.saveDocMerge(['dailyDormPublic', dateKey], {
        date: this.dateISO,
        dormId: this.dormId,
        ...this.draftPub,
        lowSleepMap,
        counts
      });

      await FB.saveDocMerge(['dailyDormPrivate', dateKey], {
        date: this.dateISO,
        dormId: this.dormId,
        ...this.draftPriv
      });

      const weekId = getWeekId(this.dateISO);
      await FB.saveDocMerge(['sleepLogs', `${weekId}_${this.dormId}`], {
        weekId,
        dormId: this.dormId,
        entries: this.draftPriv.sleepEntries || {},
        entriesByDate: { [this.dateISO]: this.draftPriv.sleepEntries || {} }
      });

      if (this.dateISO === todayISO()) {
        const nextHomeSince = { ...(this.currentStatusDoc?.homeSince || {}) };
        this.students.forEach(st => {
          const s = this.draftPub.statuses[st.id] || 'IN_SCHOOL';
          if (s === 'AT_HOME') {
            if (!nextHomeSince[st.id]) nextHomeSince[st.id] = this.dateISO;
          } else {
            delete nextHomeSince[st.id];
          }
        });
        await FB.saveDocMerge(['dormCurrentStatus', this.dormId], {
          dormId: this.dormId,
          initialized: true,
          statuses: { ...this.draftPub.statuses },
          homeSince: nextHomeSince
        });
      }

      await updateDailySummaryDorm(this.dateISO, this.dormId, {
        confirmed: Boolean(this.draftPub.confirmedMorning),
        confirmedAt: this.draftPub.confirmedAt || now,
        total: counts.total,
        inSchool: counts.inSchool,
        sick: counts.sick,
        hospital: counts.hospital,
        atHome: counts.atHome,
        fever: counts.fever
      });

      const rollupStatuses = this.draftPub.morningSnapshot?.statuses || this.draftPub.statuses;
      await updateMonthlyRollupDay(
        this.dateISO, this.dormId, this.students,
        rollupStatuses, this.draftPub.morningTemps,
        Number(this.app.getCfg().feverThreshold) || 37.5
      );

      await FB.logAudit(`บันทึกข้อมูลหอ${getDorm(this.dormId).full} วันที่ ${formatThaiDate(this.dateISO)} (อยู่ รร. ${counts.inSchool}/${counts.total})`);
      this.dirty = false;
      this.weekStatusMap[this.dateISO] = {
        morning: Boolean(this.draftPub.confirmedMorning),
        evening: Boolean(this.draftPub.confirmedEvening)
      };
      if (confirmMorning || confirmEvening) {
        this.dailyView = 'home';
      }
      this.app.toast(confirmMorning ? 'ยืนยันส่งรายงานเช้าเรียบร้อยแล้วค่ะ' : confirmEvening ? 'ยืนยันส่งรายงานเย็นเรียบร้อยแล้วค่ะ' : 'บันทึกข้อมูลเรียบร้อยแล้วค่ะ', 'success');
      this.app.render();
      if (confirmMorning || confirmEvening) window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      console.error(err);
      this.app.toast(`บันทึกไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.app.hideSavingPill?.();
    }
  },

  /* ========================================================================
   * เรนเดอร์หลักของครูหอนอน
   * ======================================================================== */
  render(root) {
    this.ensureDrafts();
    if (this.tab === 'daily') this.renderDailyWorkspace(root);
    else if (this.tab === 'inout') this.renderInOutTab(root);
    else if (this.tab === 'wallet') this.renderWalletTab(root);
    else this.renderReportTab(root);
  },

  openWizard(period, step = 1, filterMode = 'all') {
    if (period) this.period = period;
    this.dailyView = 'wizard';
    if (this.period === 'morning') {
      this.morningStep = step;
      this.morningFilter = filterMode;
    } else if (this.period === 'evening') {
      this.eveningStep = step;
      this.eveningFilter = filterMode;
    }
    this.app.render();
    window.scrollTo({ top: 0, behavior: 'instant' });
  },

  backToDailyHome() {
    this.dailyView = 'home';
    this.app.render();
    window.scrollTo({ top: 0, behavior: 'instant' });
  },

  confirmAttendanceStep(period) {
    if (!this.canEditDate()) return;
    if (period === 'morning') this.attConfirmedMorning = !this.attConfirmedMorning;
    else this.attConfirmedEvening = !this.attConfirmedEvening;
    this.dirty = true;
    this.app.render();
  },

  openNativeDatePicker() {
    const inp = document.getElementById('dormCompactDateInput');
    if (!inp) return;
    if (typeof inp.showPicker === 'function') {
      try { inp.showPicker(); return; } catch (_) {}
    }
    inp.focus();
    inp.click();
  },

  confirmAllMedsStep(meal) {
    if (!this.canEditDate()) return;
    const list = this.getMealStudents(meal);
    if (!list.length) return;
    if (!this.draftPriv.medLogs[meal]) this.draftPriv.medLogs[meal] = {};
    const allTaken = list.every(st => this.draftPriv.medLogs[meal][st.id] === 'กินแล้ว');
    const prevMealMap = { ...this.draftPriv.medLogs[meal] };

    if (allTaken) {
      // กดซ้ำเพื่อยกเลิก
      list.forEach(st => { delete this.draftPriv.medLogs[meal][st.id]; });
      this.dirty = true;
      this.app.render();
      return;
    }

    list.forEach(st => { this.draftPriv.medLogs[meal][st.id] = 'กินแล้ว'; });
    this.dirty = true;
    this.app.render();

    const mealNames = { morning: 'มื้อเช้า', afternoon: 'มื้อกลางวัน', evening: 'มื้อเย็น', bedtime: 'มื้อก่อนนอน' };
    showUndoToast(`ยืนยันยา${mealNames[meal] || ''}ครบทุกคนแล้ว (${list.length} คน)`, () => {
      this.draftPriv.medLogs[meal] = prevMealMap;
      this.app.render();
    });
  },

  selectMoodDom(sid, moodKey) {
    if (!this.canEditDate()) return;
    this.draftPub.morningMoods[sid] = moodKey;
    this.dirty = true;
    const dm = getDorm(this.dormId);
    document.querySelectorAll(`[data-mood-btn="${sid}"]`).forEach(btn => {
      const k = btn.getAttribute('data-mood-key');
      const on = k === moodKey;
      btn.style.borderColor = on ? dm.main : 'transparent';
      btn.style.backgroundColor = on ? dm.soft : '#EBF1F6';
      btn.style.color = on ? dm.main : '#1E2530';
    });
    const descEl = document.getElementById(`moodDesc_${sid}`);
    const mv = MOOD_VISUALS.find(m => m.key === moodKey) || MOOD_VISUALS[0];
    if (descEl) descEl.textContent = mv.desc;
    this.app.refreshChrome();
  },

  renderWeeklyStripHTML() {
    const dm = getDorm(this.dormId);
    const days = this.getWeekDatesISO(this.dateISO);
    const today = todayISO();
    const r = 13.5;
    const circ = 2 * Math.PI * r;

    return `
      <section ${weekSwipeAttrs('window.ROLE_DORM')} class="soft-card px-2.5 py-2 flex items-center gap-1 select-none">
        <div class="grid grid-cols-7 gap-0.5 flex-1 text-center">
          ${days.map((iso, i) => {
            const st = this.weekStatusMap[iso] || {};
            const pct = (st.morning && st.evening) ? 1 : (st.morning || st.evening) ? 0.5 : 0;
            const isSel = iso === this.dateISO;
            const isToday = iso === today;
            const dayNum = Number(iso.slice(8, 10));
            const ringColor = pct === 1 ? '#059669' : pct > 0 ? dm.main : 'transparent';
            const offset = circ * (1 - pct);

            return `
              <button type="button" onclick="window.ROLE_DORM.pickDate('${iso}')" class="flex flex-col items-center gap-0.5 py-1 rounded-2xl transition ${isSel ? 'bg-[#EBF1F6]' : 'hover:bg-canvas/70'}">
                <span class="text-[10px] font-semibold ${isSel ? 'text-ink' : 'text-muted'}">${THAI_WEEKDAYS_SHORT[i]}</span>
                <div class="relative w-8 h-8 flex items-center justify-center">
                  <svg class="w-8 h-8 -rotate-90" viewBox="0 0 34 34">
                    <circle cx="17" cy="17" r="${r}" fill="none" stroke="#D7E3EC" stroke-width="2.4"></circle>
                    ${pct > 0 ? `<circle cx="17" cy="17" r="${r}" fill="none" stroke="${ringColor}" stroke-width="2.6" stroke-linecap="round" stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"></circle>` : ''}
                  </svg>
                  <span class="absolute text-[11.5px] font-bold tnums ${isSel ? 'text-ink' : isToday ? 'text-sky-700' : 'text-ink/80'}">${dayNum}</span>
                </div>
              </button>
            `;
          }).join('')}
        </div>

        <div class="relative shrink-0 pl-1 border-l border-line/70">
          <button type="button" onclick="window.ROLE_DORM.openNativeDatePicker()" class="w-9 h-12 rounded-2xl bg-[#EBF1F6] text-ink/80 flex items-center justify-center active:scale-95 transition" title="เลือกวันที่จากปฏิทิน">
            <i data-lucide="calendar" class="w-4 h-4"></i>
          </button>
          <input id="dormCompactDateInput" type="date" value="${esc(this.dateISO)}" onchange="window.ROLE_DORM.pickDate(this.value)" class="sr-only" />
        </div>
      </section>
    `;
  },

  renderTimeHeroCardHTML(counts) {
    const isMorning = this.period === 'morning';
    const isNoon = this.period === 'noon';
    const done = isMorning ? Boolean(this.draftPub.confirmedMorning) : isNoon ? false : Boolean(this.draftPub.confirmedEvening);

    const heroTheme = isMorning
      ? {
          bg: '#CDE59F',
          title: done ? `ส่งยอดเช้าแล้ว (${this.draftPub.confirmedAt || '-'} น.)` : 'บันทึกงานรอบเช้า',
          cta: done ? 'ดู / แก้ไขรอบเช้า' : 'เริ่มกรอกรอบเช้า',
          svg: `<img src="./icons/weather/partly-cloudy-day.svg" alt="" class="w-24 h-24 object-contain" onerror="this.style.display='none';this.nextElementSibling.style.display='block';" /><svg style="display:none;" class="w-24 h-24" viewBox="0 0 100 100" fill="none"><circle cx="58" cy="50" r="20" fill="#FBBF24"/><path d="M22 72C22 66 27 62 33 62C35 57 40 54 46 55C51 55 55 58 56 63C61 63 65 66 65 72H22Z" fill="#FFFFFF" opacity="0.94"/></svg>`
        }
      : isNoon
        ? {
            bg: '#FAD564',
            title: 'ตรวจยามื้อกลางวัน',
            cta: 'เช็กยามื้อกลางวัน',
            svg: `<img src="./icons/weather/clear-day.svg" alt="" class="w-24 h-24 object-contain" onerror="this.style.display='none';this.nextElementSibling.style.display='block';" /><svg style="display:none;" class="w-24 h-24" viewBox="0 0 100 100" fill="none"><circle cx="56" cy="48" r="20" fill="#F97316"/></svg>`
          }
        : {
            bg: '#CABAEE',
            title: done ? `ส่งยอดเย็นแล้ว (${this.draftPub.confirmedEveningAt || '-'} น.)` : 'บันทึกงานรอบเย็น',
            cta: done ? 'ดู / แก้ไขรอบเย็น' : 'เริ่มกรอกรอบเย็น',
            svg: `<img src="./icons/weather/starry-night.svg" alt="" class="w-24 h-24 object-contain" onerror="this.style.display='none';this.nextElementSibling.style.display='block';" /><svg style="display:none;" class="w-24 h-24" viewBox="0 0 100 100" fill="none"><path d="M69 58A22 22 0 1 1 51 23a17 17 0 0 0 18 35z" fill="#FDE047"/></svg>`
          };

    return `
      <section class="relative overflow-hidden rounded-[28px] p-5 shadow-card space-y-4 text-[#203A3C]" style="background:${heroTheme.bg};">
        <div class="absolute -right-2 -top-2 pointer-events-none">${heroTheme.svg}</div>
        <div class="relative z-10 space-y-1.5 pr-14">
          <span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white/75 text-[#203A3C]">
            ${done ? '<i data-lucide="check-circle-2" class="w-3.5 h-3.5 text-emerald-700"></i>' : ''}
            <span>${formatThaiDate(this.dateISO)}</span>
          </span>
          <h2 class="font-hero font-bold text-xl leading-snug text-[#203A3C]">${heroTheme.title}</h2>
          <div class="flex items-center gap-3 text-xs font-semibold tnums text-[#203A3C]/80 pt-0.5">
            <span>อยู่หอ ${counts.inSchool}/${counts.total}</span>
            <span>·</span>
            <span>ไข้ ${counts.fever}</span>
            <span>·</span>
            <span>กลับบ้าน ${counts.atHome}</span>
          </div>
        </div>

        <div class="relative z-10 flex items-center gap-2">
          <button type="button" onclick="window.ROLE_DORM.openWizard('${this.period}', 1)" class="flex-1 h-11 rounded-2xl bg-[#203A3C] text-white font-bold text-sm flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] transition">
            <span>${heroTheme.cta}</span>
            <i data-lucide="arrow-right" class="w-4 h-4"></i>
          </button>
          <button type="button" onclick="window.ROLE_DORM.reportPeriod='${isMorning ? 'morning' : 'evening'}';window.ROLE_DORM.tab='report';window.APP.render();" class="h-11 px-3.5 rounded-2xl bg-white/85 text-[#203A3C] font-bold text-xs flex items-center gap-1 active:scale-95 transition shrink-0">
            <i data-lucide="image" class="w-4 h-4"></i>
            <span>LINE</span>
          </button>
        </div>
      </section>
    `;
  },

  renderDailyWorkspace(root) {
    if (this.dailyView === 'wizard') {
      this.renderDailyWizard(root);
      return;
    }

    const dm = getDorm(this.dormId);
    const counts = this.computeCounts();
    const editable = this.canEditDate();
    const cfg = this.app.getCfg();
    const team = resolveActiveDormTeam(this.app.roster, this.dormId, this.dateISO, nowHHMM(), cfg.sundayShiftTime);
    const needBaseline = this.currentStatusLoaded && !this.currentStatusDoc?.initialized && this.students.length > 0;
    const ho = this.getHandoverItems();
    const isToday = this.dateISO === todayISO();
    const hhmm = nowHHMM();
    const showMorningNudge = isToday && hhmm >= '08:00' && !this.draftPub.confirmedMorning;
    const showEveningNudge = isToday && hhmm >= '20:00' && !this.draftPub.confirmedEvening;

    const presentStudents = this.students.filter(st => (this.draftPub.statuses[st.id] || 'IN_SCHOOL') !== 'AT_HOME');
    const mTempsFilled = presentStudents.filter(st => String(this.draftPub.morningTemps[st.id] || '').trim() !== '').length;
    const eTempsFilled = presentStudents.filter(st => String(this.draftPub.eveningTemps[st.id] || '').trim() !== '').length;
    const mMeds = this.getMealStudents('morning');
    const mMedsDone = mMeds.filter(st => this.draftPriv.medLogs?.morning?.[st.id]).length;
    const nMeds = this.getMealStudents('afternoon');
    const nMedsDone = nMeds.filter(st => this.draftPriv.medLogs?.afternoon?.[st.id]).length;
    const eMeds = this.getMealStudents('evening');
    const bMeds = this.getMealStudents('bedtime');
    const eMedsDone = eMeds.filter(st => this.draftPriv.medLogs?.evening?.[st.id]).length;
    const bMedsDone = bMeds.filter(st => this.draftPriv.medLogs?.bedtime?.[st.id]).length;

    const mCounts = this.getMorningCounts();
    const morningLockedDone = Boolean(this.draftPub.confirmedMorning);
    const checklistItems = this.period === 'morning'
      ? [
          { step: 1, title: 'ยอดนักเรียน & ยามื้อเช้า', sub: `อยู่หอ ${mCounts.inSchool}/${mCounts.total} · ยา ${mMedsDone}/${mMeds.length}`, done: morningLockedDone || (this.attConfirmedMorning && (mMeds.length === 0 || mMedsDone === mMeds.length)) },
          { step: 2, title: 'ไข้ · อารมณ์ · การนอน', sub: `วัดไข้ ${mTempsFilled}/${presentStudents.length}${mCounts.fever ? ` · มีไข้ ${mCounts.fever}` : ''}`, done: morningLockedDone || (presentStudents.length > 0 && mTempsFilled === presentStudents.length) },
          { step: 3, title: 'แม่บ้านเช้า & ส่งยอด', sub: morningLockedDone ? `ยืนยันแล้ว (${this.draftPub.confirmedAt} น.)` : (this.draftPriv.hk?.morning ? `แม่บ้าน: ${this.draftPriv.hk.morning}` : 'รอยืนยันส่งยอดเช้า'), done: morningLockedDone }
        ]
      : this.period === 'noon'
        ? [
            { step: 1, title: 'ยามื้อกลางวัน', sub: nMeds.length ? `เช็กแล้ว ${nMedsDone}/${nMeds.length} คน` : 'ไม่มีรายการยามื้อกลางวัน', done: nMeds.length === 0 || nMedsDone === nMeds.length }
          ]
        : (() => {
            const eveningLockedDone = Boolean(this.draftPub.confirmedEvening);
            return [
              { step: 1, title: 'ยอดกลับหอ & ยาเย็น/ก่อนนอน', sub: `ยาเย็น ${eMedsDone}/${eMeds.length} · ก่อนนอน ${bMedsDone}/${bMeds.length}`, done: eveningLockedDone || (this.attConfirmedEvening && (eMedsDone === eMeds.length) && (bMedsDone === bMeds.length)) },
              { step: 2, title: 'ไข้ · อาการ', sub: `วัดไข้ ${eTempsFilled}/${presentStudents.length}`, done: eveningLockedDone || (presentStudents.length > 0 && eTempsFilled === presentStudents.length) },
              { step: 3, title: 'แม่บ้านกลางวัน–เย็น & ปิดวัน', sub: eveningLockedDone ? `ยืนยันแล้ว (${this.draftPub.confirmedEveningAt} น.)` : 'รอยืนยันส่งยอดเย็น', done: eveningLockedDone }
            ];
          })();

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        ${this.renderWeeklyStripHTML()}

        ${(this.reReportNotice?.morning || this.reReportNotice?.evening) ? (() => {
          const pLbl = [this.reReportNotice.morning ? 'รอบเช้า' : '', this.reReportNotice.evening ? 'รอบเย็น' : ''].filter(Boolean).join('และ');
          const targetP = this.reReportNotice.evening ? 'evening' : 'morning';
          return `
            <div class="rounded-2xl bg-sky-50 border border-sky-200 px-3.5 py-2.5 flex items-center justify-between gap-2 text-sky-950">
              <div class="min-w-0">
                <p class="font-bold text-xs">ยอด${pLbl}มีการเปลี่ยนแปลง</p>
                <p class="text-[11px] text-sky-900/85">กรุณาพิจารณาส่งภาพรายงานใน LINE ใหม่อีกครั้ง</p>
              </div>
              <div class="flex items-center gap-1 shrink-0">
                <button type="button" onclick="window.ROLE_DORM.reportPeriod='${targetP}';window.ROLE_DORM.tab='report';window.APP.render();" class="px-2.5 py-1.5 rounded-xl bg-[#203A3C] text-white font-bold text-[11px]">ไปส่งภาพ</button>
                <button type="button" onclick="window.ROLE_DORM.reReportNotice={morning:false,evening:false};window.APP.render();" class="w-7 h-7 rounded-xl bg-white text-muted font-bold flex items-center justify-center">×</button>
              </div>
            </div>
          `;
        })() : ''}

        ${showMorningNudge ? `
          <div class="rounded-2xl bg-amber-50 px-3.5 py-2.5 flex items-center justify-between gap-2 text-amber-950">
            <div class="flex items-center gap-2 min-w-0">
              <i data-lucide="bell-ring" class="w-4 h-4 text-amber-600 shrink-0"></i>
              <span class="font-semibold truncate">เลย 08:00 น. · ยังไม่ได้ยืนยันส่งยอดเช้า</span>
            </div>
            <button type="button" onclick="window.ROLE_DORM.openWizard('morning', 1)" class="shrink-0 px-3 py-1 rounded-xl bg-amber-600 text-white font-display font-bold">กรอกเลย</button>
          </div>
        ` : showEveningNudge ? `
          <div class="rounded-2xl bg-indigo-50 px-3.5 py-2.5 flex items-center justify-between gap-2 text-indigo-950">
            <div class="flex items-center gap-2 min-w-0">
              <i data-lucide="bell-ring" class="w-4 h-4 text-indigo-600 shrink-0"></i>
              <span class="font-semibold truncate">เลย 20:00 น. · ยังไม่ได้ยืนยันส่งยอดเย็น</span>
            </div>
            <button type="button" onclick="window.ROLE_DORM.openWizard('evening', 1)" class="shrink-0 px-3 py-1 rounded-xl bg-indigo-600 text-white font-display font-bold">กรอกเลย</button>
          </div>
        ` : ''}

        ${needBaseline ? `
          <section class="soft-card p-4 bg-amber-50/90 space-y-2.5">
            <div class="flex items-start gap-2.5">
              <span class="w-9 h-9 rounded-2xl bg-amber-600 text-white flex items-center justify-center shrink-0"><i data-lucide="users-round" class="w-4 h-4"></i></span>
              <div>
                <h2 class="font-display font-bold text-sm text-amber-950">ตั้งต้นสถานะนักเรียนหอ${dm.short}</h2>
                <p class="text-amber-900 mt-0.5">แตะเลือกเฉพาะนักเรียนที่ไม่อยู่หอวันนี้ เพื่อให้ระบบจำสถานะต่อเนื่องทุกวัน</p>
              </div>
            </div>
            <button onclick="window.ROLE_DORM.openBaselineSetupSheet()" class="w-full h-10 rounded-2xl bg-amber-600 text-white font-display font-bold text-xs">กำหนดสถานะนักเรียนปัจจุบัน</button>
          </section>
        ` : ''}

        <!-- Segmented Control 3 ช่วงเวลา (แบบ iOS) -->
        <div class="bg-[#EBF1F6] p-1 rounded-2xl grid grid-cols-3 gap-1">
          ${[['morning','เช้า'],['noon','กลางวัน'],['evening','เย็น']].map(([pk, lbl]) => {
            const on = this.period === pk;
            return `
              <button type="button" onclick="window.ROLE_DORM.period='${pk}';window.APP.render();" class="py-2 rounded-xl font-display font-bold text-xs transition ${on ? 'bg-white text-ink shadow-2xs' : 'text-muted hover:text-ink'}">
                ${lbl}
              </button>
            `;
          }).join('')}
        </div>

        ${!this.students.length ? `
          <div class="soft-card p-8 text-center text-muted">
            <p class="font-bold text-sm text-ink">ยังไม่มีรายชื่อนักเรียนในหอ${dm.short}</p>
            <p class="mt-1">กรุณาให้ผู้ดูแลระบบซิงก์รายชื่อนักเรียนก่อนนะคะ</p>
          </div>
        ` : `
          ${this.renderTimeHeroCardHTML(counts)}
          ${this.renderNearAppointmentsCardHTML()}

          <!-- การ์ดเด็กเฝ้าระวัง / ส่งมอบเวร (วางเหนือเช็กลิสต์) -->
          ${ho.total > 0 ? `
            <section class="soft-card p-4 bg-purple-50/50 space-y-2.5">
              <div class="flex items-center justify-between gap-2">
                <button type="button" onclick="window.ROLE_DORM.handoverOpen=!window.ROLE_DORM.handoverOpen;window.APP.render();" class="flex items-center gap-1.5 font-bold text-sm text-purple-950">
                  <i data-lucide="clipboard-list" class="w-4 h-4 text-purple-700"></i>
                  <span>เฝ้าระวัง / ส่งมอบเวร (${ho.total})</span>
                  <i data-lucide="${this.handoverOpen ? 'chevron-up' : 'chevron-down'}" class="w-4 h-4 text-purple-700"></i>
                </button>
                <button type="button" onclick="window.ROLE_DORM.copyHandoverSummary()" class="shrink-0 px-2.5 py-1 rounded-xl bg-white text-purple-800 font-semibold flex items-center gap-1 shadow-2xs">
                  <i data-lucide="copy" class="w-3 h-3"></i> คัดลอก
                </button>
              </div>
              ${this.handoverOpen ? `
                <div class="space-y-1.5 pt-1">
                  ${ho.hospList.map(st => `
                    <div class="bg-white rounded-2xl p-2.5 flex items-center justify-between gap-2">
                      <div class="min-w-0"><span class="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-bold">อยู่ รพ.</span> <b class="text-ink">${esc(st.nickname)}</b> (${esc(st.className)})</div>
                      <button onclick="window.ROLE_DORM.openEmergencyCard('${esc(st.id)}')" class="shrink-0 px-2.5 py-1 rounded-xl bg-rose-50 text-rose-700 font-semibold text-[11px]">ฉุกเฉิน</button>
                    </div>
                  `).join('')}
                  ${ho.infList.map(st => `
                    <div class="bg-white rounded-2xl p-2.5 flex items-center justify-between gap-2">
                      <div class="min-w-0"><span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">เรือนพยบ.</span> <b class="text-ink">${esc(st.nickname)}</b> (${esc(st.className)})</div>
                      <button onclick="window.ROLE_DORM.openEmergencyCard('${esc(st.id)}')" class="shrink-0 px-2.5 py-1 rounded-xl bg-rose-50 text-rose-700 font-semibold text-[11px]">ฉุกเฉิน</button>
                    </div>
                  `).join('')}
                  ${ho.careList.map(c => `
                    <div class="bg-white rounded-2xl p-2.5 space-y-0.5">
                      <div class="flex justify-between gap-2"><b class="text-ink">${esc(c.studentNameNoTitle)}</b><span class="px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 text-[10px] font-bold shrink-0">${esc(c.status)}</span></div>
                      ${c.continuousCare ? `<p class="text-rose-700 font-semibold">เฝ้าระวัง: ${esc(c.continuousCare)}</p>` : ''}
                    </div>
                  `).join('')}
                  ${ho.pendingList.map(p => `
                    <div class="bg-white rounded-2xl p-2.5 flex items-center justify-between gap-2">
                      <div class="min-w-0"><span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">ของค้างหอ</span> <b class="text-ink">${esc(p.name)}</b> · ${esc(p.itemsText)}</div>
                      <button onclick="window.ROLE_DORM.tab='inout';window.APP.render();" class="shrink-0 text-amber-800 font-semibold">จัดการ ›</button>
                    </div>
                  `).join('')}
                </div>
              ` : ''}
            </section>
          ` : ''}

          <!-- เช็กลิสต์งานตามช่วงเวลา -->
          <section class="soft-card overflow-hidden divide-y divide-line/60">
            ${checklistItems.map(it => `
              <button type="button" onclick="window.ROLE_DORM.openWizard('${this.period}', ${it.step})" class="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-canvas/50 active:bg-canvas transition">
                <div class="flex items-center gap-3 min-w-0">
                  <span class="w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-xs font-bold tnums ${it.done ? 'bg-emerald-100 text-emerald-700' : 'bg-[#EBF1F6] text-muted'}">
                    ${it.done ? '<i data-lucide="check" class="w-4 h-4"></i>' : it.step}
                  </span>
                  <div class="min-w-0">
                    <p class="font-bold text-sm text-ink truncate">${it.title}</p>
                    <p class="text-muted truncate tnums mt-0.5">${it.sub}</p>
                  </div>
                </div>
                <i data-lucide="chevron-right" class="w-4 h-4 text-muted shrink-0"></i>
              </button>
            `).join('')}
          </section>
        `}

        <!-- ข้อมูลครูเวรและปุ่มตั้งต้นสถานะ -->
        <div class="flex items-center justify-between gap-2 px-1 text-[11.5px] text-muted">
          <span class="truncate">${editable ? `ครูเวร${esc(team.teamNo)}: ${esc(team.namesText)}` : 'อ่านอย่างเดียว (ย้อนหลังเกิน 1 วัน)'}</span>
          <button type="button" onclick="window.ROLE_DORM.openBaselineSetupSheet()" class="shrink-0 font-semibold text-ink/80 hover:text-ink">ตั้งต้นสถานะ</button>
        </div>
      </div>
    `;
  },

  /* ========================================================================
   * Wizard ต่อเนื่อง 1 → 2 → 3 (เช้า / กลางวัน / เย็น) พร้อม Linear Progress Bar
   * ======================================================================== */
  renderDailyWizard(root) {
    const dm = getDorm(this.dormId);
    const isMorning = this.period === 'morning';
    const isNoon = this.period === 'noon';
    const curStep = isMorning ? this.morningStep : isNoon ? 1 : this.eveningStep;
    const progress = isNoon ? 100 : Math.round((curStep / 3) * 100);
    const steps = isMorning
      ? [{ n: 1, label: 'ยอด·ยา' }, { n: 2, label: 'ไข้·อารมณ์' }, { n: 3, label: 'ปิดรอบ' }]
      : [{ n: 1, label: 'ยอด·ยา' }, { n: 2, label: 'ไข้·อาการ' }, { n: 3, label: 'ปิดวัน' }];

    root.innerHTML = `
      <div class="space-y-4">
        <!-- Sticky Stepper Header -->
        <div class="soft-card overflow-hidden">
          <div class="p-3.5 space-y-3">
            <div class="flex items-center justify-between gap-2">
              <button type="button" onclick="window.ROLE_DORM.backToDailyHome()" class="w-9 h-9 rounded-full bg-[#EBF1F6] text-ink flex items-center justify-center active:scale-95 transition shrink-0">
                <i data-lucide="chevron-left" class="w-5 h-5"></i>
              </button>
              <div class="text-center min-w-0">
                <p class="font-display font-bold text-sm text-ink truncate">${isMorning ? 'รอบเช้า' : isNoon ? 'รอบกลางวัน' : 'รอบเย็น'} · หอ${dm.short}</p>
                <p class="text-[11px] text-muted tnums">${isNoon ? 'ตรวจยามื้อกลางวัน' : `ขั้นที่ ${curStep} จาก 3`}</p>
              </div>
              <div class="w-9 shrink-0"></div>
            </div>

            ${!isNoon ? `
              <div class="grid grid-cols-3 gap-1.5 text-xs">
                ${steps.map(s => {
                  const active = curStep === s.n;
                  const done = curStep > s.n;
                  return `
                    <button type="button" onclick="window.ROLE_DORM.openWizard('${this.period}', ${s.n})" class="h-9 rounded-full font-display font-bold flex items-center justify-center gap-1.5 transition ${active ? '' : done ? 'text-emerald-700' : 'text-muted'}" style="${active ? `background:${dm.soft};color:${dm.main};` : ''}">
                      <span class="w-5 h-5 rounded-full text-[11px] flex items-center justify-center tnums ${active ? 'text-white' : done ? 'bg-emerald-100 text-emerald-700' : 'bg-[#EBF1F6] text-muted'}" style="${active ? `background:${dm.main};` : ''}">${done ? '✓' : s.n}</span>
                      <span>${s.label}</span>
                    </button>
                  `;
                }).join('')}
              </div>
            ` : ''}
          </div>
          <div class="w-full h-[3px] bg-line/60">
            <div class="h-full transition-all duration-300" style="width:${progress}%;background:${dm.main};"></div>
          </div>
        </div>

        <div id="dormWizardBody"></div>
      </div>
    `;

    const body = document.getElementById('dormWizardBody');
    if (isMorning) {
      if (curStep === 1) this.renderMorningStep1(body);
      else if (curStep === 2) this.renderMorningStep2(body);
      else this.renderMorningStep3(body);
    } else if (isNoon) {
      this.renderNoonPeriod(body);
    } else {
      if (curStep === 1) this.renderEveningStep1(body);
      else if (curStep === 2) this.renderEveningStep2(body);
      else this.renderEveningStep3(body);
    }
  },

  filterMorningStep1Dom(qVal) {
    this.search = qVal;
    const q = qVal.trim().toLowerCase();
    if (q && !this.morningShowStatusList) {
      this.morningShowStatusList = true;
      this.app.render();
      const inp = document.getElementById('morningStep1SearchInp');
      if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
      return;
    }
    const box = document.getElementById('dormStep1List');
    if (!box) return;
    box.querySelectorAll('[data-stu-row]').forEach(el => {
      const hay = el.getAttribute('data-hay') || '';
      el.style.display = (!q || hay.includes(q)) ? '' : 'none';
    });
  },

  renderMorningStep1(body) {
    const dm = getDorm(this.dormId);
    const editable = this.canEditDate();
    const counts = this.computeCounts();
    const q = this.search.trim().toLowerCase();
    const morningMeds = this.getMealStudents('morning');
    const medDone = morningMeds.filter(st => this.draftPriv.medLogs?.morning?.[st.id] === 'กินแล้ว').length;
    const allMedsTaken = morningMeds.length > 0 && medDone === morningMeds.length;
    const showList = this.morningShowStatusList || Boolean(q);

    body.innerHTML = `
      <div class="space-y-4 text-xs">
        <!-- 1. เช็คยอดนักเรียน -->
        <section class="soft-card p-4 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <p class="font-bold text-sm text-ink tnums">อยู่หอ ${counts.inSchool} · กลับบ้าน ${counts.atHome} · พยบ. ${counts.sick} · รพ. ${counts.hospital}</p>
            <button type="button" onclick="window.ROLE_DORM.morningShowStatusList=!window.ROLE_DORM.morningShowStatusList;window.APP.render();" class="shrink-0 px-3 py-1.5 rounded-full bg-[#EBF1F6] font-semibold text-ink">
              ${showList ? 'ซ่อนรายชื่อ' : 'แสดงรายชื่อ'}
            </button>
          </div>

          <div class="relative">
            <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2"></i>
            <input id="morningStep1SearchInp" type="text" value="${esc(this.search)}" oninput="window.ROLE_DORM.filterMorningStep1Dom(this.value)" placeholder="ค้นหาชื่อเด็กที่ไม่มาหรือหาย เพื่อแก้สถานะ..." class="w-full h-11 bg-[#EBF1F6] rounded-2xl pl-10 pr-4 text-sm outline-none" />
          </div>

          <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.confirmAttendanceStep('morning')" class="w-full h-11 rounded-2xl font-bold text-xs flex items-center justify-center gap-1.5 transition ${this.attConfirmedMorning ? 'bg-emerald-50 text-emerald-700' : 'bg-emerald-600 text-white'}">
            <i data-lucide="${this.attConfirmedMorning ? 'check-circle-2' : 'check'}" class="w-4 h-4"></i>
            <span>${this.attConfirmedMorning ? 'ยืนยันยอดเช้าแล้ว ✓' : 'ยืนยันยอดเช้า'}</span>
          </button>

          ${showList ? `
            <div id="dormStep1List" class="divide-y divide-line/60 pt-1 max-h-96 overflow-y-auto">
              ${this.students.map(st => {
                const s = this.draftPub.statuses[st.id] || 'IN_SCHOOL';
                const hay = `${st.nickname} ${st.fullNameNoTitle} ${st.className}`.toLowerCase();
                const hide = (q && !hay.includes(q)) ? 'style="display:none;"' : '';
                const appt = this.currentStatusDoc?.appointments?.[st.id];
                const nearAppt = appt?.date && daysBetweenISO(this.dateISO, appt.date) >= 0 && daysBetweenISO(this.dateISO, appt.date) <= 7;

                return `
                  <div data-stu-row data-hay="${esc(hay)}" ${hide} class="py-3 space-y-2.5">
                    <button type="button" onclick="window.ROLE_DORM.openStudentDetailSheet('${esc(st.id)}')" class="w-full flex items-center justify-between gap-2 text-left">
                      <div class="flex items-center gap-2.5 min-w-0">
                        ${avatarHTML(st, 'sm')}
                        <div class="min-w-0">
                          <p class="font-semibold text-sm text-ink truncate">${esc(st.nickname)} <span class="font-normal text-xs text-muted">${esc(st.className)} ›</span></p>
                          <p class="text-[11.5px] text-muted truncate">${esc(st.fullNameNoTitle || st.fullName || '')}</p>
                          <div class="flex flex-wrap items-center gap-1 mt-0.5">
                            ${nearAppt ? `<span class="px-1.5 py-0.2 rounded bg-purple-100 text-purple-800 text-[10px] font-bold">นัดหมอ ${formatThaiDate(appt.date)}</span>` : ''}
                            ${st.foodAllergy ? `<span class="px-1.5 py-0.2 rounded bg-rose-50 text-rose-700 text-[10px] font-semibold">แพ้: ${esc(st.foodAllergy)}</span>` : ''}
                          </div>
                        </div>
                      </div>
                    </button>
                    <div class="grid grid-cols-4 gap-1.5">
                      ${[['IN_SCHOOL','อยู่หอ'],['AT_HOME','กลับบ้าน'],['INFIRMARY','พยบ.'],['HOSPITAL','รพ.']].map(([k, lbl]) => `
                        <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.setStudentField('status','${esc(st.id)}','${k}')" class="h-9 rounded-xl font-semibold transition ${s === k ? 'text-white' : 'bg-[#EBF1F6] text-ink'}" style="${s === k ? `background:${k==='AT_HOME'?'#475569':k==='HOSPITAL'?'#7E22CE':k==='INFIRMARY'?'#D97706':dm.main};` : ''}">${lbl}</button>
                      `).join('')}
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          ` : ''}
        </section>

        <!-- 2. ยามื้อเช้า (ปุ่มยืนยันขนาดเท่ากัน + Checkbox วงกลม) -->
        <section class="soft-card p-4 space-y-3">
          <h3 class="font-bold text-sm text-ink tnums">ยามื้อเช้า (${medDone}/${morningMeds.length} คน)</h3>
          ${morningMeds.length ? `
            <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.confirmAllMedsStep('morning')" class="w-full h-11 rounded-2xl font-bold text-xs flex items-center justify-center gap-1.5 transition ${allMedsTaken ? 'bg-emerald-50 text-emerald-700' : 'bg-emerald-600 text-white'}">
              <i data-lucide="${allMedsTaken ? 'check-circle-2' : 'check'}" class="w-4 h-4"></i>
              <span>${allMedsTaken ? 'ยืนยันยาเช้าแล้ว ✓' : 'ยืนยันยาเช้า'}</span>
            </button>
          ` : ''}
          <div class="divide-y divide-line/60">
            ${morningMeds.map(st => this.renderSimpleMedRow(st, 'morning')).join('') || '<p class="text-center text-muted py-4">ไม่มีนักเรียนที่ต้องรับประทานยามื้อเช้า</p>'}
          </div>
        </section>

        <button type="button" onclick="window.ROLE_DORM.openWizard('morning', 2)" class="w-full h-12 rounded-2xl text-white font-display font-bold text-sm flex items-center justify-center gap-2 shadow-sm active:scale-[0.98] transition" style="background:${dm.main};">
          <span>ถัดไป: ไข้ · อารมณ์ · การนอน</span>
          <i data-lucide="arrow-right" class="w-4 h-4"></i>
        </button>
      </div>
    `;
  },

  renderSimpleMedRow(st, meal, allowWaitingBedtime = false) {
    const editable = this.canEditDate();
    const meds = (this.medicalMap[st.id]?.activeMeds || []).filter(m => m.doses && m.doses[meal]);
    const prns = (meal === 'morning' || meal === 'bedtime')
      ? (this.medicalMap[st.id]?.activeMeds || []).filter(m => m.doses && m.doses.prn)
      : [];
    const cur = this.draftPriv.medLogs?.[meal]?.[st.id] || '';
    const isTaken = cur === 'กินแล้ว';
    const isWait = cur === 'รอกินก่อนนอน';

    return `
      <div class="py-3 flex items-center justify-between gap-3">
        <button type="button" onclick="window.ROLE_DORM.openStudentDetailSheet('${esc(st.id)}')" class="flex-1 min-w-0 flex items-center gap-2.5 text-left">
          ${avatarHTML(st, 'sm')}
          <div class="min-w-0 flex-1">
          <p class="font-semibold text-sm ${isTaken ? 'text-muted' : 'text-ink'} truncate">${esc(st.nickname)} <span class="font-normal text-xs text-muted">${esc(st.className)} ›</span></p>
          <p class="text-[11px] text-muted truncate">${esc(st.fullNameNoTitle || st.fullName || '')}</p>
          <div class="text-xs text-muted mt-0.5 space-y-0.5">
            ${meds.map(m => `<p class="truncate">${esc(m.name)} · ${esc(m.doses[meal])} (${esc(m.timingLabel)})</p>`).join('')}
            ${prns.map(m => `<p class="text-purple-800 truncate">PRN · ${esc(m.name)}: ${esc(m.doses.prn)}</p>`).join('')}
          </div>
          </div>
        </button>
        <div class="flex items-center gap-2 shrink-0">
          ${allowWaitingBedtime ? `
            <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.markMed('${meal}','${esc(st.id)}','รอกินก่อนนอน')" class="h-8 px-2.5 rounded-full text-[11px] font-bold transition ${isWait ? 'bg-indigo-600 text-white' : 'bg-[#EBF1F6] text-muted'}">รอกิน</button>
          ` : ''}
          <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.markMed('${meal}','${esc(st.id)}','กินแล้ว')" class="w-9 h-9 rounded-full flex items-center justify-center transition ${isTaken ? 'bg-emerald-600 text-white' : 'bg-[#E9EFF5] text-slate-400/75'}" title="${isTaken ? 'กินแล้ว (แตะเพื่อยกเลิก)' : 'แตะเมื่อกินแล้ว'}">
            <i data-lucide="check" class="w-4 h-4"></i>
          </button>
        </div>
      </div>
    `;
  },

  filterMorningStep2Dom(qVal) {
    this.search = qVal;
    const q = qVal.trim().toLowerCase();
    const box = document.getElementById('dormStep2List');
    if (!box) return;
    box.querySelectorAll('[data-stu-row]').forEach(el => {
      const hay = el.getAttribute('data-hay') || '';
      el.style.display = (!q || hay.includes(q)) ? '' : 'none';
    });
  },

  renderMorningStep2(body) {
    const dm = getDorm(this.dormId);
    const editable = this.canEditDate();
    const feverTh = Number(this.app.getCfg().feverThreshold) || 37.5;
    const presentStudents = this.students.filter(st => (this.draftPub.statuses[st.id] || 'IN_SCHOOL') !== 'AT_HOME');
    const alertIds = new Set(this.infirmaryAlerts.map(c => c.studentId));
    const q = this.search.trim().toLowerCase();

    const unfilledCnt = presentStudents.filter(st => String(this.draftPub.morningTemps[st.id] || '').trim() === '').length;
    const feverOrNoteCnt = presentStudents.filter(st => {
      const t = parseFloat(this.draftPub.morningTemps[st.id]);
      return (!isNaN(t) && t >= feverTh) || Boolean((this.draftPub.morningNotes[st.id] || '').trim());
    }).length;

    const sorted = [...presentStudents].sort((a, b) => {
      const aOv = this.getOvernightIssue(a.id) || alertIds.has(a.id) ? 0 : 1;
      const bOv = this.getOvernightIssue(b.id) || alertIds.has(b.id) ? 0 : 1;
      if (aOv !== bOv) return aOv - bOv;
      const aFev = !isNaN(parseFloat(this.draftPub.morningTemps[a.id])) && parseFloat(this.draftPub.morningTemps[a.id]) >= feverTh ? 0 : 1;
      const bFev = !isNaN(parseFloat(this.draftPub.morningTemps[b.id])) && parseFloat(this.draftPub.morningTemps[b.id]) >= feverTh ? 0 : 1;
      return aFev - bFev;
    });

    const visible = sorted.filter(st => {
      if (this.morningFilter === 'unfilled') return String(this.draftPub.morningTemps[st.id] || '').trim() === '';
      if (this.morningFilter === 'fever') {
        const t = parseFloat(this.draftPub.morningTemps[st.id]);
        return (!isNaN(t) && t >= feverTh) || Boolean((this.draftPub.morningNotes[st.id] || '').trim());
      }
      return true;
    });

    body.innerHTML = `
      <div class="space-y-3 text-xs">
        <div class="relative">
          <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2"></i>
          <input type="text" value="${esc(this.search)}" oninput="window.ROLE_DORM.filterMorningStep2Dom(this.value)" placeholder="ค้นหาชื่อเล่น หรือห้องเรียน..." class="w-full h-11 bg-white rounded-2xl pl-10 pr-4 text-sm outline-none shadow-2xs" />
        </div>

        <div class="flex items-center gap-2">
          <button type="button" onclick="window.ROLE_DORM.morningFilter=window.ROLE_DORM.morningFilter==='unfilled'?'all':'unfilled';window.APP.render();" class="px-3.5 h-9 rounded-full font-display font-bold text-xs tnums transition ${this.morningFilter==='unfilled' ? 'bg-amber-500 text-white' : 'bg-white text-ink shadow-2xs'}">
            ยังไม่กรอก (${unfilledCnt})
          </button>
          <button type="button" onclick="window.ROLE_DORM.morningFilter=window.ROLE_DORM.morningFilter==='fever'?'all':'fever';window.APP.render();" class="px-3.5 h-9 rounded-full font-display font-bold text-xs tnums transition ${this.morningFilter==='fever' ? 'bg-rose-600 text-white' : 'bg-white text-ink shadow-2xs'}">
            มีไข้/มีอาการ (${feverOrNoteCnt})
          </button>
        </div>

        ${(() => {
          const ovList = presentStudents.map(st => ({ st, ov: this.getOvernightIssue(st.id) })).filter(x => x.ov);
          if (!ovList.length) return '';
          return `
            <section class="soft-card p-3.5 bg-amber-50/85 space-y-2.5">
              <div class="flex items-center justify-between gap-2">
                <p class="font-bold text-sm text-amber-950">ติดตามอาการจากเมื่อคืน (${ovList.length} คน)</p>
                <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.copyAllOvernightToMorning()" class="px-2.5 py-1 rounded-xl bg-white text-amber-900 font-bold text-[11px] shadow-2xs shrink-0">คัดลอกทั้งหมด</button>
              </div>
              <div class="space-y-2">
                ${ovList.map(({ st, ov }) => {
                  const fu = this.draftPub.overnightFollowUp?.[st.id] || '';
                  const copied = fu === 'PERSISTING' && Boolean((this.draftPub.morningNotes[st.id] || '').trim());
                  return `
                    <div class="bg-white rounded-2xl p-2.5 space-y-1.5">
                      <p class="font-bold text-xs text-ink">${esc(st.nickname)} <span class="font-normal text-muted">${esc(st.className)}</span></p>
                      <p class="text-[11px] text-rose-700">${esc(ov.summary)}</p>
                      <div class="grid grid-cols-2 gap-1.5">
                        <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.copyOvernightToMorning('${esc(st.id)}')" class="h-8 rounded-xl font-bold text-[11px] transition ${copied ? 'bg-rose-600 text-white' : 'bg-rose-50 text-rose-800'}">${copied ? '✓ คัดลอกแล้ว' : 'อาการเหมือนเดิม (คัดลอก)'}</button>
                        <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.setOvernightFollowUp('${esc(st.id)}','IMPROVED')" class="h-8 rounded-xl font-bold text-[11px] transition ${fu === 'IMPROVED' ? 'bg-emerald-600 text-white' : 'bg-emerald-50 text-emerald-800'}">${fu === 'IMPROVED' ? '✓ ดีขึ้นแล้ว' : 'ดีขึ้นแล้ว'}</button>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            </section>
          `;
        })()}

        <div id="dormStep2List" class="space-y-3">
          ${visible.map(st => {
            const ov = this.getOvernightIssue(st.id);
            const fu = this.draftPub.overnightFollowUp?.[st.id] || '';
            const mood = this.draftPub.morningMoods[st.id] || 'ปกติ';
            const mv = MOOD_VISUALS.find(m => m.key === mood) || MOOD_VISUALS[0];
            const mT = this.draftPub.morningTemps[st.id] || '';
            const note = this.draftPub.morningNotes[st.id] || '';
            const isFever = !isNaN(parseFloat(mT)) && parseFloat(mT) >= feverTh;
            const defSleep = this.getDefaultSleepTimes();
            const se = this.draftPriv.sleepEntries?.[st.id] || { bed: defSleep.bed, wake: defSleep.wake, hours: calcSleepHours(defSleep.bed, defSleep.wake) };
            const sleepHrs = se.hours ?? calcSleepHours(se.bed, se.wake);
            const lowSleep = sleepHrs !== null && sleepHrs < minSleepByAge(st.age);
            const hay = `${st.nickname} ${st.fullNameNoTitle} ${st.className}`.toLowerCase();
            const hide = (q && !hay.includes(q)) ? 'style="display:none;"' : '';

            return `
              <div data-stu-row data-hay="${esc(hay)}" ${hide} class="soft-card p-4 space-y-3 ${isFever ? 'ring-1 ring-rose-300' : ''}">
                <!-- แถวบน: ชื่อเด็ก (แตะดูประวัติ/ฉุกเฉินได้) + Horizontal Stepper อุณหภูมิ -->
                <div class="flex items-center justify-between gap-2">
                  <button type="button" onclick="window.ROLE_DORM.openStudentDetailSheet('${esc(st.id)}')" class="flex items-center gap-2.5 min-w-0 text-left">
                    ${avatarHTML(st, 'sm', isFever || Boolean(ov))}
                    <div class="min-w-0">
                      <p class="font-bold text-sm text-ink truncate">${esc(st.nickname)} <span class="font-normal text-xs text-muted">${esc(st.className)} ›</span></p>
                      <p class="text-[11.5px] text-muted truncate">${esc(st.fullNameNoTitle || st.fullName || '')}</p>
                    </div>
                  </button>

                  <div id="tempWrap_morning_${esc(st.id)}" class="shrink-0 flex items-center rounded-full p-0.5 transition ${isFever ? 'bg-rose-50 ring-1 ring-rose-300' : 'bg-[#EBF1F6]'}">
                    <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.nudgeTemp('morning','${esc(st.id)}',-0.1)" class="w-8 h-8 rounded-full text-ink font-bold text-base flex items-center justify-center active:scale-90 transition">−</button>
                    <div class="flex items-center justify-center px-1">
                      <input id="tempInp_morning_${esc(st.id)}" type="number" step="0.1" inputmode="decimal" ${editable ? '' : 'disabled'} value="${esc(mT)}" oninput="window.ROLE_DORM.setTempValueDom('morning','${esc(st.id)}',this.value)" placeholder="36.5" class="w-12 text-center font-display font-bold text-sm bg-transparent outline-none tnums ${isFever ? 'text-rose-600' : 'text-ink'}" />
                      <span class="text-xs font-bold text-muted -ml-0.5">°</span>
                    </div>
                    <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.nudgeTemp('morning','${esc(st.id)}',0.1)" class="w-8 h-8 rounded-full text-ink font-bold text-base flex items-center justify-center active:scale-90 transition">+</button>
                  </div>
                </div>

                ${ov ? `
                  <div class="p-2.5 rounded-2xl bg-amber-50 space-y-2">
                    <p class="text-amber-950 leading-snug"><b class="text-rose-700">เมื่อคืน:</b> ${esc(ov.summary)}</p>
                    <div class="grid grid-cols-2 gap-1.5">
                      <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.setOvernightFollowUp('${esc(st.id)}','IMPROVED')" class="h-8 rounded-xl font-bold transition ${fu === 'IMPROVED' ? 'bg-emerald-600 text-white' : 'bg-white text-emerald-800'}">${fu === 'IMPROVED' ? '✓ ' : ''}ดีขึ้นแล้ว</button>
                      <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.setOvernightFollowUp('${esc(st.id)}','PERSISTING')" class="h-8 rounded-xl font-bold transition ${fu === 'PERSISTING' ? 'bg-rose-600 text-white' : 'bg-white text-rose-700'}">${fu === 'PERSISTING' ? '✓ ' : ''}ยังมีอาการ</button>
                    </div>
                  </div>
                ` : ''}

                <!-- อารมณ์ 5 ไอคอน + คำอธิบายสด (ไม่ซ้ำชื่ออารมณ์) -->
                <div class="space-y-1.5">
                  <div class="grid grid-cols-5 gap-1.5">
                    ${MOOD_VISUALS.map(m => {
                      const on = m.key === mood;
                      return `
                        <button type="button" ${editable ? '' : 'disabled'} data-mood-btn="${esc(st.id)}" data-mood-key="${m.key}" onclick="window.ROLE_DORM.selectMoodDom('${esc(st.id)}','${m.key}')" class="py-1.5 rounded-2xl border flex flex-col items-center justify-center gap-0.5 transition active:scale-95" style="border-color:${on ? dm.main : 'transparent'};background:${on ? dm.soft : '#EBF1F6'};color:${on ? dm.main : '#1E2530'};">
                          <span class="text-base leading-none">${m.emoji}</span>
                          <span class="text-[10.5px] font-bold leading-tight">${m.short}</span>
                        </button>
                      `;
                    }).join('')}
                  </div>
                  <p id="moodDesc_${esc(st.id)}" class="text-[11.5px] text-muted px-0.5">${esc(mv.desc)}</p>
                </div>

                <!-- เวลานอน–ตื่นเมื่อคืน (ไม่มีกรอบครอบด้านนอก พอดีจอมือถือไม่ล้น) -->
                <div class="space-y-1.5">
                  <div class="flex items-center justify-between gap-2">
                    <span class="text-[11.5px] font-semibold text-muted">เวลานอน–ตื่นเมื่อคืน</span>
                    <span id="sleepBadge_${esc(st.id)}" class="px-2 py-0.5 rounded-full text-[11px] font-bold tnums ${lowSleep ? 'bg-purple-100 text-purple-800' : 'bg-[#EBF1F6] text-muted'}">${sleepHrs ?? '-'} ชม.${lowSleep ? ' · นอนน้อย' : ''}</span>
                  </div>
                  <div class="grid grid-cols-2 gap-2">
                    <div class="h-10 bg-[#EBF1F6] rounded-2xl px-3 flex items-center justify-between gap-1">
                      <span class="text-[11px] text-muted shrink-0">นอน</span>
                      <input type="time" ${editable ? '' : 'disabled'} value="${esc(se.bed)}" onchange="window.ROLE_DORM.setSleepField('${esc(st.id)}','bed',this.value)" class="font-bold bg-transparent outline-none text-ink text-xs tnums min-w-0" />
                    </div>
                    <div class="h-10 bg-[#EBF1F6] rounded-2xl px-3 flex items-center justify-between gap-1">
                      <span class="text-[11px] text-muted shrink-0">ตื่น</span>
                      <input type="time" ${editable ? '' : 'disabled'} value="${esc(se.wake)}" onchange="window.ROLE_DORM.setSleepField('${esc(st.id)}','wake',this.value)" class="font-bold bg-transparent outline-none text-ink text-xs tnums min-w-0" />
                    </div>
                  </div>
                </div>

                <!-- ช่องพิมพ์อาการ / การดูแล -->
                <input type="text" ${editable ? '' : 'disabled'} value="${esc(note)}" id="mNoteInp_${esc(st.id)}" oninput="window.ROLE_DORM.setStudentField('note','${esc(st.id)}',this.value)" placeholder="พิมพ์อาการ / การดูแลส่งต่อพยาบาล..." class="w-full h-10 bg-[#EBF1F6] rounded-2xl px-3.5 text-xs outline-none" />

                <!-- กล่องจัดการไข้แบบ 2 ชั้น (กางอัตโนมัติเมื่อไข้ >= เกณฑ์) -->
                <div id="feverBox_morning_${esc(st.id)}" class="${isFever ? '' : 'hidden'}">${isFever ? this.renderFeverCompactBoxInner('morning', st.id) : ''}</div>
              </div>
            `;
          }).join('') || '<div class="soft-card p-8 text-center text-emerald-700 font-semibold">ไม่มีรายการในตัวกรองนี้ ✓</div>'}
        </div>

        <div class="grid grid-cols-3 gap-2 pt-1">
          <button type="button" onclick="window.ROLE_DORM.openWizard('morning', 1)" class="h-12 rounded-2xl bg-white font-semibold text-ink shadow-2xs">← ย้อนกลับ</button>
          <button type="button" onclick="window.ROLE_DORM.openWizard('morning', 3)" class="col-span-2 h-12 rounded-2xl text-white font-display font-bold text-sm shadow-sm active:scale-[0.98] transition" style="background:${dm.main};">ถัดไป: ปิดรอบเช้า →</button>
        </div>
      </div>
    `;
  },

  renderHkBlock(pk, plbl) {
    const dm = getDorm(this.dormId);
    const editable = this.canEditDate();
    return `
      <div class="space-y-2.5">
        <p class="font-bold text-sm text-ink">${plbl}</p>
        <div class="grid grid-cols-3 gap-2">
          ${HK_OPTIONS.map(opt => {
            const on = this.draftPriv.hk[pk] === opt.key;
            return `
              <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.setHk('${pk}','${opt.key}')" class="py-2.5 rounded-2xl border flex flex-col items-center justify-center gap-0.5 transition active:scale-95" style="border-color:${on ? dm.main : 'transparent'};background:${on ? dm.soft : '#EBF1F6'};color:${on ? dm.main : '#1E2530'};">
                <span class="text-xl leading-none">${opt.emoji}</span>
                <span class="text-[11px] font-bold">${opt.label}</span>
              </button>
            `;
          }).join('')}
        </div>
        <input type="text" ${editable ? '' : 'disabled'} value="${esc(this.draftPriv.hkNotes?.[pk] || '')}" oninput="window.ROLE_DORM.setHkNote('${pk}',this.value)" placeholder="โน้ตประเมินแม่บ้าน${plbl} (ถ้ามี)..." class="w-full h-10 bg-[#EBF1F6] rounded-2xl px-3.5 text-xs outline-none" />
      </div>
    `;
  },

  renderMorningStep3(body) {
    const dm = getDorm(this.dormId);
    const counts = this.computeCounts();
    const feverTh = Number(this.app.getCfg().feverThreshold) || 37.5;
    const presentStudents = this.students.filter(st => (this.draftPub.statuses[st.id] || 'IN_SCHOOL') !== 'AT_HOME');
    const feverOrNoteList = presentStudents.filter(st => {
      const t = parseFloat(this.draftPub.morningTemps[st.id]);
      return (!isNaN(t) && t >= feverTh) || Boolean((this.draftPub.morningNotes[st.id] || '').trim());
    });
    const unfilledList = presentStudents.filter(st => String(this.draftPub.morningTemps[st.id] || '').trim() === '');
    const unloggedMedList = this.getMealStudents('morning').filter(st => this.draftPriv.medLogs?.morning?.[st.id] !== 'กินแล้ว');

    body.innerHTML = `
      <div class="space-y-4 text-xs">
        <section class="soft-card p-4 space-y-3">
          <h3 class="font-display font-bold text-base text-ink">สรุปความพร้อมก่อนส่งยอด</h3>
          <div class="grid grid-cols-4 gap-2 text-center tnums">
            <div class="py-2.5 rounded-2xl bg-[#EBF1F6]"><p class="font-display font-bold text-lg text-ink leading-none">${counts.inSchool}</p><p class="text-[11px] text-muted mt-1">อยู่หอ</p></div>
            <div class="py-2.5 rounded-2xl bg-[#EBF1F6]"><p class="font-display font-bold text-lg text-ink leading-none">${counts.atHome}</p><p class="text-[11px] text-muted mt-1">กลับบ้าน</p></div>
            <div class="py-2.5 rounded-2xl bg-[#EBF1F6]"><p class="font-display font-bold text-lg text-ink leading-none">${counts.sick}</p><p class="text-[11px] text-muted mt-1">พยบ.</p></div>
            <div class="py-2.5 rounded-2xl bg-[#EBF1F6]"><p class="font-display font-bold text-lg text-ink leading-none">${counts.hospital}</p><p class="text-[11px] text-muted mt-1">รพ.</p></div>
          </div>

          ${feverOrNoteList.length ? `
            <div class="p-3.5 rounded-2xl bg-rose-50/80 space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <p class="font-display font-bold text-sm text-rose-900">มีไข้ / อาการผิดปกติ (${feverOrNoteList.length} คน)</p>
                <button type="button" onclick="window.ROLE_DORM.openWizard('morning', 2, 'fever')" class="px-3 py-1 rounded-full bg-white text-rose-800 font-display font-bold text-xs shadow-2xs shrink-0">ดู/แก้ไข</button>
              </div>
              <div class="space-y-1 text-rose-950">
                ${feverOrNoteList.map(st => {
                  const t = this.draftPub.morningTemps[st.id];
                  const n = (this.draftPub.morningNotes[st.id] || '').trim();
                  return `<p>• <b>${esc(st.nickname)}</b> (${esc(st.className)}) — ${t ? `${esc(t)}°C` : ''}${t && n ? ' · ' : ''}${esc(n)}</p>`;
                }).join('')}
              </div>
            </div>
          ` : ''}

          ${unfilledList.length ? `
            <div class="p-3.5 rounded-2xl bg-amber-50/90 space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <p class="font-display font-bold text-sm text-amber-950">ยังไม่กรอกอุณหภูมิ (${unfilledList.length} คน)</p>
                <button type="button" onclick="window.ROLE_DORM.openWizard('morning', 2, 'unfilled')" class="px-3 py-1 rounded-full bg-white text-amber-900 font-display font-bold text-xs shadow-2xs shrink-0">ไปกรอก</button>
              </div>
              <div class="space-y-0.5 text-amber-950">
                ${unfilledList.map(st => `<p>• ${esc(st.nickname)} (${esc(st.className)})</p>`).join('')}
              </div>
            </div>
          ` : ''}

          ${unloggedMedList.length ? `
            <div class="p-3.5 rounded-2xl bg-amber-50/90 space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <p class="font-display font-bold text-sm text-amber-950">ยังไม่กินยามื้อเช้า (${unloggedMedList.length} คน)</p>
                <button type="button" onclick="window.ROLE_DORM.openWizard('morning', 1)" class="px-3 py-1 rounded-full bg-white text-amber-900 font-display font-bold text-xs shadow-2xs shrink-0">ไปกรอก</button>
              </div>
              <div class="space-y-0.5 text-amber-950">
                ${unloggedMedList.map(st => `<p>• ${esc(st.nickname)} (${esc(st.className)})</p>`).join('')}
              </div>
            </div>
          ` : ''}
        </section>

        <section class="soft-card p-4 space-y-3">
          <h3 class="font-display font-bold text-base text-ink">ประเมินความสะอาดแม่บ้าน</h3>
          ${this.renderHkBlock('morning', 'ช่วงเช้า')}
        </section>

        <div class="grid grid-cols-3 gap-2 pt-1">
          <button type="button" onclick="window.ROLE_DORM.openWizard('morning', 2)" class="h-12 rounded-2xl bg-white font-semibold text-ink shadow-2xs">← ย้อนกลับ</button>
          <button type="button" onclick="window.ROLE_DORM.saveDaily(true, false)" class="col-span-2 h-12 rounded-2xl text-white font-display font-bold text-sm shadow-sm active:scale-[0.98] transition" style="background:${dm.main};">
            ✓ ยืนยันส่งรายงานเช้า
          </button>
        </div>
      </div>
    `;
  },

  /* ========================================================================
   * ช่วงกลางวัน: ยามื้อกลางวัน
   * ======================================================================== */
  renderNoonPeriod(body) {
    const dm = getDorm(this.dormId);
    const editable = this.canEditDate();
    const list = this.getMealStudents('afternoon');
    const done = list.filter(st => this.draftPriv.medLogs?.afternoon?.[st.id] === 'กินแล้ว').length;
    const allDone = list.length > 0 && done === list.length;

    body.innerHTML = `
      <div class="space-y-4 text-xs">
        <section class="soft-card p-4 space-y-3">
          <h3 class="font-bold text-sm text-ink tnums">ยามื้อกลางวัน (${done}/${list.length} คน)</h3>
          ${list.length ? `
            <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.confirmAllMedsStep('afternoon')" class="w-full h-11 rounded-2xl font-bold text-xs flex items-center justify-center gap-1.5 transition ${allDone ? 'bg-emerald-50 text-emerald-700' : 'bg-emerald-600 text-white'}">
              <i data-lucide="${allDone ? 'check-circle-2' : 'check'}" class="w-4 h-4"></i>
              <span>${allDone ? 'ยืนยันยากลางวันแล้ว ✓' : 'ยืนยันยากลางวัน'}</span>
            </button>
          ` : ''}
          <div class="divide-y divide-line/60">
            ${list.map(st => this.renderSimpleMedRow(st, 'afternoon')).join('') || '<p class="text-center text-muted py-6">ไม่มีนักเรียนที่ต้องรับประทานยามื้อกลางวัน</p>'}
          </div>
        </section>

        <button type="button" onclick="window.ROLE_DORM.saveDaily(false, false).then(() => window.ROLE_DORM.backToDailyHome())" class="w-full h-12 rounded-2xl text-white font-display font-bold text-sm shadow-sm" style="background:${dm.main};">
          ✓ บันทึกยามื้อกลางวัน
        </button>
      </div>
    `;
  },

  /* ========================================================================
   * ช่วงเย็นและก่อนนอน: ขั้น 1 (ยอด & ยา) · ขั้น 2 (ไข้ · อาการ) · ขั้น 3 (แม่บ้าน & ปิดวัน)
   * ======================================================================== */
  filterEveningStep1Dom(qVal) {
    this.eveningSearch = qVal;
    const q = qVal.trim().toLowerCase();
    if (q && !this.eveningShowStatus) {
      this.eveningShowStatus = true;
      this.app.render();
      const inp = document.getElementById('eveningStep1SearchInp');
      if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
      return;
    }
    const box = document.getElementById('dormEveningStep1List');
    if (!box) return;
    box.querySelectorAll('[data-stu-row]').forEach(el => {
      const hay = el.getAttribute('data-hay') || '';
      el.style.display = (!q || hay.includes(q)) ? '' : 'none';
    });
  },

  renderEveningStep1(body) {
    const dm = getDorm(this.dormId);
    const editable = this.canEditDate();
    const counts = this.computeCounts();
    const q = this.eveningSearch.trim().toLowerCase();
    const showList = this.eveningShowStatus || Boolean(q);
    const sportDorm = (this.sportDoc?.entries || []).filter(e => e.dormId === this.dormId && e.sentToDorm && !e.dormConfirmed);
    const eveningMeds = this.getMealStudents('evening');
    const bedtimeMeds = this.getMealStudents('bedtime');
    const eveDone = eveningMeds.filter(st => this.draftPriv.medLogs?.evening?.[st.id] === 'กินแล้ว').length;
    const bedDone = bedtimeMeds.filter(st => this.draftPriv.medLogs?.bedtime?.[st.id] === 'กินแล้ว').length;
    const allEveTaken = eveningMeds.length > 0 && eveDone === eveningMeds.length;
    const allBedTaken = bedtimeMeds.length > 0 && bedDone === bedtimeMeds.length;

    const medStuMap = new Map();
    [...eveningMeds, ...bedtimeMeds].forEach(st => medStuMap.set(st.id, st));
    const combinedMedStudents = Array.from(medStuMap.values());

    body.innerHTML = `
      <div class="space-y-4 text-xs">
        ${sportDorm.length ? `
          <section class="soft-card p-4 bg-amber-50/90 space-y-2">
            <div class="flex items-center justify-between gap-2">
              <p class="font-display font-bold text-sm text-amber-950">กีฬาเย็นส่งกลับหอ (${sportDorm.length} คน)</p>
              <button type="button" onclick="window.ROLE_DORM.confirmSportReturn()" class="px-3 py-1.5 rounded-full bg-amber-600 text-white font-display font-bold">รับเข้าหอครบ</button>
            </div>
            <p class="text-amber-900">${sportDorm.map(e => `${esc(e.nickname)} (${esc(e.className)})`).join(', ')}</p>
          </section>
        ` : ''}

        <!-- 1. ยอดกลับหอช่วงเย็น -->
        <section class="soft-card p-4 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <p class="font-bold text-sm text-ink tnums">อยู่หอ ${counts.inSchool} · กลับบ้าน ${counts.atHome} · พยบ. ${counts.sick} · รพ. ${counts.hospital}</p>
            <button type="button" onclick="window.ROLE_DORM.eveningShowStatus=!window.ROLE_DORM.eveningShowStatus;window.APP.render();" class="shrink-0 px-3 py-1.5 rounded-full bg-[#EBF1F6] font-semibold text-ink">
              ${showList ? 'ซ่อนรายชื่อ' : 'แสดงรายชื่อ'}
            </button>
          </div>
          <div class="relative">
            <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2"></i>
            <input id="eveningStep1SearchInp" type="text" value="${esc(this.eveningSearch)}" oninput="window.ROLE_DORM.filterEveningStep1Dom(this.value)" placeholder="ค้นหาชื่อเด็กเพื่อแก้สถานะช่วงเย็น..." class="w-full h-11 bg-[#EBF1F6] rounded-2xl pl-10 pr-4 text-sm outline-none" />
          </div>
          <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.confirmAttendanceStep('evening')" class="w-full h-11 rounded-2xl font-bold text-xs flex items-center justify-center gap-1.5 transition ${this.attConfirmedEvening ? 'bg-emerald-50 text-emerald-700' : 'bg-emerald-600 text-white'}">
            <i data-lucide="${this.attConfirmedEvening ? 'check-circle-2' : 'check'}" class="w-4 h-4"></i>
            <span>${this.attConfirmedEvening ? 'ยืนยันยอดเย็นแล้ว ✓' : 'ยืนยันยอดเย็น'}</span>
          </button>

          ${showList ? `
            <div id="dormEveningStep1List" class="divide-y divide-line/60 pt-1 max-h-80 overflow-y-auto">
              ${this.students.map(st => {
                const s = this.draftPub.statuses[st.id] || 'IN_SCHOOL';
                const hay = `${st.nickname} ${st.fullNameNoTitle} ${st.className}`.toLowerCase();
                const hide = (q && !hay.includes(q)) ? 'style="display:none;"' : '';
                return `
                  <div data-stu-row data-hay="${esc(hay)}" ${hide} class="py-2.5 space-y-2">
                    <button type="button" onclick="window.ROLE_DORM.openStudentDetailSheet('${esc(st.id)}')" class="w-full text-left">
                      <p class="font-semibold text-sm text-ink truncate">${esc(st.nickname)} <span class="text-muted font-normal text-xs">${esc(st.className)} ›</span></p>
                      <p class="text-[11.5px] text-muted truncate">${esc(st.fullNameNoTitle || st.fullName || '')}</p>
                    </button>
                    <div class="grid grid-cols-4 gap-1.5">
                      ${[['IN_SCHOOL','อยู่หอ'],['AT_HOME','กลับบ้าน'],['INFIRMARY','พยบ.'],['HOSPITAL','รพ.']].map(([k, lbl]) => `
                        <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.setStudentField('status','${esc(st.id)}','${k}')" class="h-9 rounded-xl font-semibold transition ${s === k ? 'text-white' : 'bg-[#EBF1F6] text-ink'}" style="${s === k ? `background:${k==='AT_HOME'?'#475569':k==='HOSPITAL'?'#7E22CE':k==='INFIRMARY'?'#D97706':dm.main};` : ''}">${lbl}</button>
                      `).join('')}
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          ` : ''}
        </section>

        <!-- 2. ยามื้อเย็น & ก่อนนอน -->
        <section class="soft-card p-4 space-y-3">
          <h3 class="font-bold text-sm text-ink tnums">ยามื้อเย็น & ก่อนนอน (${combinedMedStudents.length} คน)</h3>
          ${(eveningMeds.length || bedtimeMeds.length) ? `
            <div class="grid grid-cols-2 gap-2">
              <button type="button" onclick="window.ROLE_DORM.confirmAllMedsStep('evening')" ${eveningMeds.length ? '' : 'disabled'} class="h-11 rounded-2xl font-bold text-xs transition ${allEveTaken ? 'bg-emerald-50 text-emerald-700' : eveningMeds.length ? 'bg-emerald-600 text-white' : 'bg-canvas text-muted'}">
                ${allEveTaken ? 'ยืนยันยาเย็นแล้ว ✓' : 'ยืนยันยาเย็น'}
              </button>
              <button type="button" onclick="window.ROLE_DORM.confirmAllMedsStep('bedtime')" ${bedtimeMeds.length ? '' : 'disabled'} class="h-11 rounded-2xl font-bold text-xs transition ${allBedTaken ? 'bg-emerald-50 text-emerald-700' : bedtimeMeds.length ? 'bg-emerald-600 text-white' : 'bg-canvas text-muted'}">
                ${allBedTaken ? 'ยืนยันก่อนนอนแล้ว ✓' : 'ยืนยันก่อนนอน'}
              </button>
            </div>
          ` : ''}
          <div class="divide-y divide-line/60">
            ${combinedMedStudents.map(st => this.renderCombinedEveningBedtimeMedCard(st)).join('') || '<p class="text-center text-muted py-4">ไม่มีนักเรียนที่ต้องรับประทานยาเย็นหรือก่อนนอน</p>'}
          </div>
        </section>

        <button type="button" onclick="window.ROLE_DORM.openWizard('evening', 2)" class="w-full h-12 rounded-2xl text-white font-display font-bold text-sm flex items-center justify-center gap-2 shadow-sm active:scale-[0.98] transition" style="background:${dm.main};">
          <span>ถัดไป: ไข้ · อาการ</span>
          <i data-lucide="arrow-right" class="w-4 h-4"></i>
        </button>
      </div>
    `;
  },

  renderCombinedEveningBedtimeMedCard(st) {
    const activeMeds = this.medicalMap[st.id]?.activeMeds || [];
    const eveMeds = activeMeds.filter(m => m.doses && m.doses.evening);
    const bedMeds = activeMeds.filter(m => m.doses && m.doses.bedtime);
    const prns = activeMeds.filter(m => m.doses && m.doses.prn);
    const hasEve = eveMeds.length > 0;
    const hasBed = bedMeds.length > 0 || prns.length > 0;
    if (!hasEve && !hasBed) return '';

    const eveCur = this.draftPriv.medLogs?.evening?.[st.id] || '';
    const bedCur = this.draftPriv.medLogs?.bedtime?.[st.id] || '';
    const eveTaken = eveCur === 'กินแล้ว';
    const bedTaken = bedCur === 'กินแล้ว';
    const bedWait = bedCur === 'รอกินก่อนนอน';
    const editable = this.canEditDate();

    return `
      <div class="py-3 space-y-2">
        <button type="button" onclick="window.ROLE_DORM.openStudentDetailSheet('${esc(st.id)}')" class="w-full flex items-center gap-2.5 text-left">
          ${avatarHTML(st, 'sm')}
          <div class="min-w-0">
            <p class="font-semibold text-sm text-ink truncate">${esc(st.nickname)} <span class="font-normal text-xs text-muted">${esc(st.className)} ›</span></p>
            <p class="text-[11px] text-muted truncate">${esc(st.fullNameNoTitle || st.fullName || '')}</p>
          </div>
        </button>
        ${hasEve ? `
          <div class="flex items-center justify-between gap-2">
            <p class="text-xs text-muted truncate"><b class="text-emerald-800">เย็น:</b> ${eveMeds.map(m => `${esc(m.name)} (${esc(m.doses.evening)})`).join(', ')}</p>
            <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.markMed('evening','${esc(st.id)}','กินแล้ว')" class="w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition ${eveTaken ? 'bg-emerald-600 text-white' : 'bg-[#E9EFF5] text-slate-400/75'}">
              <i data-lucide="check" class="w-4 h-4"></i>
            </button>
          </div>
        ` : ''}
        ${hasBed ? `
          <div class="flex items-center justify-between gap-2">
            <p class="text-xs text-muted truncate"><b class="text-indigo-800">ก่อนนอน:</b> ${[...bedMeds.map(m => `${esc(m.name)} (${esc(m.doses.bedtime)})`), ...prns.map(m => `PRN ${esc(m.name)}`)].join(', ')}</p>
            <div class="flex items-center gap-1.5 shrink-0">
              <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.markMed('bedtime','${esc(st.id)}','รอกินก่อนนอน')" class="h-8 px-2.5 rounded-full text-[11px] font-bold transition ${bedWait ? 'bg-indigo-600 text-white' : 'bg-[#EBF1F6] text-muted'}">รอกิน</button>
              <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.markMed('bedtime','${esc(st.id)}','กินแล้ว')" class="w-9 h-9 rounded-full flex items-center justify-center transition ${bedTaken ? 'bg-emerald-600 text-white' : 'bg-[#E9EFF5] text-slate-400/75'}">
                <i data-lucide="check" class="w-4 h-4"></i>
              </button>
            </div>
          </div>
        ` : ''}
      </div>
    `;
  },

  filterEveningTempDom(qVal) {
    this.eveningSearch = qVal;
    const q = qVal.trim().toLowerCase();
    const box = document.getElementById('dormEveningTempList');
    if (!box) return;
    box.querySelectorAll('[data-stu-row]').forEach(el => {
      const hay = el.getAttribute('data-hay') || '';
      el.style.display = (!q || hay.includes(q)) ? '' : 'none';
    });
  },

  renderEveningStep2(body) {
    const dm = getDorm(this.dormId);
    const editable = this.canEditDate();
    const feverTh = Number(this.app.getCfg().feverThreshold) || 37.5;
    const presentStudents = this.students.filter(st => (this.draftPub.statuses[st.id] || 'IN_SCHOOL') !== 'AT_HOME');
    const alertMap = {};
    this.infirmaryAlerts.forEach(c => { alertMap[c.studentId] = c; });
    const q = this.eveningSearch.trim().toLowerCase();

    const unfilledCnt = presentStudents.filter(st => String(this.draftPub.eveningTemps[st.id] || '').trim() === '').length;
    const feverOrNoteCnt = presentStudents.filter(st => {
      const t = parseFloat(this.draftPub.eveningTemps[st.id]);
      return (!isNaN(t) && t >= feverTh) || Boolean((this.draftPub.eveningNotes[st.id] || '').trim());
    }).length;

    const sorted = [...presentStudents].sort((a, b) => {
      const aPri = (alertMap[a.id] || (!isNaN(parseFloat(this.draftPub.morningTemps[a.id])) && parseFloat(this.draftPub.morningTemps[a.id]) >= feverTh)) ? 0 : 1;
      const bPri = (alertMap[b.id] || (!isNaN(parseFloat(this.draftPub.morningTemps[b.id])) && parseFloat(this.draftPub.morningTemps[b.id]) >= feverTh)) ? 0 : 1;
      if (aPri !== bPri) return aPri - bPri;
      const aEF = !isNaN(parseFloat(this.draftPub.eveningTemps[a.id])) && parseFloat(this.draftPub.eveningTemps[a.id]) >= feverTh ? 0 : 1;
      const bEF = !isNaN(parseFloat(this.draftPub.eveningTemps[b.id])) && parseFloat(this.draftPub.eveningTemps[b.id]) >= feverTh ? 0 : 1;
      return aEF - bEF;
    });

    const visible = sorted.filter(st => {
      if (this.eveningFilter === 'unfilled') return String(this.draftPub.eveningTemps[st.id] || '').trim() === '';
      if (this.eveningFilter === 'fever') {
        const t = parseFloat(this.draftPub.eveningTemps[st.id]);
        return (!isNaN(t) && t >= feverTh) || Boolean((this.draftPub.eveningNotes[st.id] || '').trim());
      }
      return true;
    });

    body.innerHTML = `
      <div class="space-y-3 text-xs">
        <div class="relative">
          <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2"></i>
          <input type="text" value="${esc(this.eveningSearch)}" oninput="window.ROLE_DORM.filterEveningTempDom(this.value)" placeholder="ค้นหาชื่อเล่น หรือห้องเรียน..." class="w-full h-11 bg-white rounded-2xl pl-10 pr-4 text-sm outline-none shadow-2xs" />
        </div>

        <div class="flex items-center gap-2">
          <button type="button" onclick="window.ROLE_DORM.eveningFilter=window.ROLE_DORM.eveningFilter==='unfilled'?'all':'unfilled';window.APP.render();" class="px-3.5 h-9 rounded-full font-display font-bold text-xs tnums transition ${this.eveningFilter==='unfilled' ? 'bg-amber-500 text-white' : 'bg-white text-ink shadow-2xs'}">
            ยังไม่กรอก (${unfilledCnt})
          </button>
          <button type="button" onclick="window.ROLE_DORM.eveningFilter=window.ROLE_DORM.eveningFilter==='fever'?'all':'fever';window.APP.render();" class="px-3.5 h-9 rounded-full font-display font-bold text-xs tnums transition ${this.eveningFilter==='fever' ? 'bg-rose-600 text-white' : 'bg-white text-ink shadow-2xs'}">
            มีไข้/มีอาการ (${feverOrNoteCnt})
          </button>
        </div>

        ${(() => {
          const mIssueList = presentStudents.map(st => {
            const mT = this.draftPub.morningTemps[st.id] || '';
            const mNote = (this.draftPub.morningNotes[st.id] || '').trim();
            const hasFev = !isNaN(parseFloat(mT)) && parseFloat(mT) >= feverTh;
            if (!hasFev && !mNote) return null;
            const summary = [hasFev ? `ไข้ ${mT}°C` : '', mNote].filter(Boolean).join(' · ');
            return { st, summary, mNote: mNote || (hasFev ? `มีไข้ตั้งแต่เช้า (${mT}°C)` : '') };
          }).filter(Boolean);
          if (!mIssueList.length) return '';
          return `
            <section class="soft-card p-3.5 bg-sky-50/85 space-y-2.5">
              <div class="flex items-center justify-between gap-2">
                <p class="font-bold text-sm text-sky-950">ติดตามอาการจากรอบเช้าวันนี้ (${mIssueList.length} คน)</p>
                <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.copyAllMorningToEvening()" class="px-2.5 py-1 rounded-xl bg-white text-sky-900 font-bold text-[11px] shadow-2xs shrink-0">คัดลอกทั้งหมด</button>
              </div>
              <div class="space-y-2">
                ${mIssueList.map(({ st, summary }) => {
                  const eVal = (this.draftPub.eveningNotes[st.id] || '').trim();
                  const copied = Boolean(eVal);
                  return `
                    <div class="bg-white rounded-2xl p-2.5 flex items-center justify-between gap-2">
                      <div class="min-w-0">
                        <p class="font-bold text-xs text-ink truncate">${esc(st.nickname)} <span class="font-normal text-muted">${esc(st.className)}</span></p>
                        <p class="text-[11px] text-rose-700 truncate">${esc(summary)}</p>
                      </div>
                      <button id="btnCopyM2E_${esc(st.id)}" type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.copyMorningToEvening('${esc(st.id)}')" class="shrink-0 h-8 px-2.5 rounded-xl font-bold text-[11px] transition ${copied ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}">${copied ? '✓ คัดลอกแล้ว' : 'เหมือนเดิม (คัดลอก)'}</button>
                    </div>
                  `;
                }).join('')}
              </div>
            </section>
          `;
        })()}

        <div id="dormEveningTempList" class="space-y-3">
          ${visible.map(st => {
            const eT = this.draftPub.eveningTemps[st.id] || '';
            const eNote = this.draftPub.eveningNotes[st.id] || '';
            const mT = this.draftPub.morningTemps[st.id] || '';
            const hadMorningFever = !isNaN(parseFloat(mT)) && parseFloat(mT) >= feverTh;
            const nurseAlert = alertMap[st.id];
            const isFever = !isNaN(parseFloat(eT)) && parseFloat(eT) >= feverTh;
            const hay = `${st.nickname} ${st.fullNameNoTitle} ${st.className}`.toLowerCase();
            const hide = (q && !hay.includes(q)) ? 'style="display:none;"' : '';

            return `
              <div data-stu-row data-hay="${esc(hay)}" ${hide} class="soft-card p-4 space-y-2.5 ${isFever ? 'ring-1 ring-rose-300' : ''}">
                <div class="flex items-center justify-between gap-2">
                  <button type="button" onclick="window.ROLE_DORM.openStudentDetailSheet('${esc(st.id)}')" class="flex items-center gap-2.5 min-w-0 text-left">
                    ${avatarHTML(st, 'sm', isFever || hadMorningFever)}
                    <div class="min-w-0">
                      <p class="font-bold text-sm text-ink truncate">${esc(st.nickname)} <span class="font-normal text-xs text-muted">${esc(st.className)} ›</span></p>
                      <p class="text-[11.5px] text-muted truncate">${esc(st.fullNameNoTitle || st.fullName || '')}</p>
                      <div class="flex flex-wrap gap-1 mt-0.5">
                        ${nurseAlert ? `<span class="px-1.5 py-0.2 rounded bg-purple-100 text-purple-800 text-[10px] font-bold">เฝ้าระวัง: ${esc(nurseAlert.continuousCare || nurseAlert.status)}</span>` : ''}
                        ${hadMorningFever ? `<span class="px-1.5 py-0.2 rounded bg-amber-100 text-amber-900 text-[10px] font-bold tnums">เช้ามีไข้ ${esc(mT)}°</span>` : ''}
                      </div>
                    </div>
                  </button>

                  <div id="tempWrap_evening_${esc(st.id)}" class="shrink-0 flex items-center rounded-full p-0.5 transition ${isFever ? 'bg-rose-50 ring-1 ring-rose-300' : 'bg-[#EBF1F6]'}">
                    <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.nudgeTemp('evening','${esc(st.id)}',-0.1)" class="w-8 h-8 rounded-full text-ink font-bold text-base flex items-center justify-center active:scale-90 transition">−</button>
                    <div class="flex items-center justify-center px-1">
                      <input id="tempInp_evening_${esc(st.id)}" type="number" step="0.1" inputmode="decimal" ${editable ? '' : 'disabled'} value="${esc(eT)}" oninput="window.ROLE_DORM.setTempValueDom('evening','${esc(st.id)}',this.value)" placeholder="36.5" class="w-12 text-center font-display font-bold text-sm bg-transparent outline-none tnums ${isFever ? 'text-rose-600' : 'text-ink'}" />
                      <span class="text-xs font-bold text-muted -ml-0.5">°</span>
                    </div>
                    <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.nudgeTemp('evening','${esc(st.id)}',0.1)" class="w-8 h-8 rounded-full text-ink font-bold text-base flex items-center justify-center active:scale-90 transition">+</button>
                  </div>
                </div>

                <input type="text" ${editable ? '' : 'disabled'} value="${esc(eNote)}" id="eNoteInp_${esc(st.id)}" oninput="window.ROLE_DORM.setStudentField('eNote','${esc(st.id)}',this.value)" placeholder="พิมพ์อาการ / การดูแลเบื้องต้น..." class="w-full h-10 bg-[#EBF1F6] rounded-2xl px-3.5 text-xs outline-none" />

                <div id="feverBox_evening_${esc(st.id)}" class="${isFever ? '' : 'hidden'}">${isFever ? this.renderFeverCompactBoxInner('evening', st.id) : ''}</div>
              </div>
            `;
          }).join('') || '<div class="soft-card p-8 text-center text-emerald-700 font-semibold">ไม่มีรายการในตัวกรองนี้ ✓</div>'}
        </div>

        <div class="grid grid-cols-3 gap-2 pt-1">
          <button type="button" onclick="window.ROLE_DORM.openWizard('evening', 1)" class="h-12 rounded-2xl bg-white font-semibold text-ink shadow-2xs">← ย้อนกลับ</button>
          <button type="button" onclick="window.ROLE_DORM.openWizard('evening', 3)" class="col-span-2 h-12 rounded-2xl text-white font-display font-bold text-sm shadow-sm active:scale-[0.98] transition" style="background:${dm.main};">ถัดไป: ปิดวัน →</button>
        </div>
      </div>
    `;
  },

  renderEveningStep3(body) {
    const dm = getDorm(this.dormId);
    const editable = this.canEditDate();
    const counts = this.computeCounts();
    const feverTh = Number(this.app.getCfg().feverThreshold) || 37.5;
    const presentStudents = this.students.filter(st => (this.draftPub.statuses[st.id] || 'IN_SCHOOL') !== 'AT_HOME');
    const feverOrNoteList = presentStudents.filter(st => {
      const t = parseFloat(this.draftPub.eveningTemps[st.id]);
      return (!isNaN(t) && t >= feverTh) || Boolean((this.draftPub.eveningNotes[st.id] || '').trim());
    });
    const unfilledList = presentStudents.filter(st => String(this.draftPub.eveningTemps[st.id] || '').trim() === '');
    const openRepairs = (this.currentStatusDoc?.repairs || []).filter(r => r.status !== 'ซ่อมเสร็จแล้ว').length;

    body.innerHTML = `
      <div class="space-y-4 text-xs">
        <section class="soft-card p-4 space-y-3">
          <h3 class="font-display font-bold text-base text-ink">สรุปความพร้อมก่อนปิดวัน</h3>
          <div class="grid grid-cols-4 gap-2 text-center tnums">
            <div class="py-2.5 rounded-2xl bg-[#EBF1F6]"><p class="font-display font-bold text-lg text-ink leading-none">${counts.inSchool}</p><p class="text-[11px] text-muted mt-1">อยู่หอ</p></div>
            <div class="py-2.5 rounded-2xl bg-[#EBF1F6]"><p class="font-display font-bold text-lg text-ink leading-none">${counts.atHome}</p><p class="text-[11px] text-muted mt-1">กลับบ้าน</p></div>
            <div class="py-2.5 rounded-2xl bg-[#EBF1F6]"><p class="font-display font-bold text-lg text-ink leading-none">${counts.sick}</p><p class="text-[11px] text-muted mt-1">พยบ.</p></div>
            <div class="py-2.5 rounded-2xl bg-[#EBF1F6]"><p class="font-display font-bold text-lg text-ink leading-none">${counts.hospital}</p><p class="text-[11px] text-muted mt-1">รพ.</p></div>
          </div>

          ${feverOrNoteList.length ? `
            <div class="p-3.5 rounded-2xl bg-rose-50/80 space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <p class="font-display font-bold text-sm text-rose-900">มีไข้ / อาการผิดปกติ (${feverOrNoteList.length} คน)</p>
                <button type="button" onclick="window.ROLE_DORM.openWizard('evening', 2, 'fever')" class="px-3 py-1 rounded-full bg-white text-rose-800 font-display font-bold text-xs shadow-2xs shrink-0">ดู/แก้ไข</button>
              </div>
              <div class="space-y-1 text-rose-950">
                ${feverOrNoteList.map(st => {
                  const t = this.draftPub.eveningTemps[st.id];
                  const n = (this.draftPub.eveningNotes[st.id] || '').trim();
                  return `<p>• <b>${esc(st.nickname)}</b> (${esc(st.className)}) — ${t ? `${esc(t)}°C` : ''}${t && n ? ' · ' : ''}${esc(n)}</p>`;
                }).join('')}
              </div>
            </div>
          ` : ''}

          ${unfilledList.length ? `
            <div class="p-3.5 rounded-2xl bg-amber-50/90 space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <p class="font-display font-bold text-sm text-amber-950">ยังไม่กรอกอุณหภูมิ (${unfilledList.length} คน)</p>
                <button type="button" onclick="window.ROLE_DORM.openWizard('evening', 2, 'unfilled')" class="px-3 py-1 rounded-full bg-white text-amber-900 font-display font-bold text-xs shadow-2xs shrink-0">ไปกรอก</button>
              </div>
              <div class="space-y-0.5 text-amber-950">
                ${unfilledList.map(st => `<p>• ${esc(st.nickname)} (${esc(st.className)})</p>`).join('')}
              </div>
            </div>
          ` : ''}
        </section>

        <!-- ประเมินแม่บ้าน (ดึงช่วงเช้ามาให้ด้วยหากยังไม่ได้ประเมิน) -->
        <section class="soft-card p-4 space-y-4">
          <h3 class="font-display font-bold text-base text-ink">ประเมินความสะอาดแม่บ้าน</h3>
          ${!this.draftPriv.hk?.morning ? `
            <div class="p-3 rounded-2xl bg-amber-50/75 space-y-2">
              ${this.renderHkBlock('morning', 'ช่วงเช้า (ยังไม่ได้ประเมิน)')}
            </div>
            <div class="border-t border-line/70 pt-3"></div>
          ` : ''}
          ${this.renderHkBlock('noon', 'ช่วงกลางวัน')}
          <div class="border-t border-line/70 pt-4">
            ${this.renderHkBlock('evening', 'ช่วงเย็น')}
          </div>
          <div class="border-t border-line/70 pt-3">
            <textarea rows="2" ${editable ? '' : 'disabled'} oninput="window.ROLE_DORM.draftPriv.dailyNote=this.value;window.ROLE_DORM.dirty=true;window.APP.refreshChrome();" placeholder="บันทึกประจำวันของหอนอน (ผู้บริหารเห็นในภาพรวม)..." class="w-full bg-[#EBF1F6] rounded-2xl p-3 text-sm outline-none">${esc(this.draftPriv.dailyNote)}</textarea>
          </div>
        </section>

        <section class="soft-card p-4 flex items-center justify-between gap-2">
          <div>
            <p class="font-display font-bold text-sm text-ink">แจ้งซ่อมอาคารหอนอน</p>
            <p class="text-muted">${openRepairs ? `รอซ่อม ${openRepairs} รายการ` : 'พบจุดชำรุดแจ้งได้ทันที'}</p>
          </div>
          <button type="button" onclick="window.ROLE_DORM.openRepairSheet()" class="shrink-0 px-3.5 py-2 rounded-full bg-[#EBF1F6] font-display font-bold text-ink">+ แจ้งซ่อม</button>
        </section>

        <div class="grid grid-cols-3 gap-2 pt-1">
          <button type="button" onclick="window.ROLE_DORM.openWizard('evening', 2)" class="h-12 rounded-2xl bg-white font-semibold text-ink shadow-2xs">← ย้อนกลับ</button>
          <button type="button" onclick="window.ROLE_DORM.saveDaily(false, true)" class="col-span-2 h-12 rounded-2xl text-white font-display font-bold text-sm shadow-sm active:scale-[0.98] transition" style="background:${dm.main};">
            ✓ ยืนยันส่งรายงานเย็น
          </button>
        </div>
      </div>
    `;
  },

  openStudentDetailSheet(sid) {
    const st = this.students.find(x => x.id === sid);
    if (!st) return;
    const med = this.medicalMap[sid] || {};
    const weightVal = st.weight ?? med.weight ?? '';

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
        <div class="flex items-center gap-2.5 min-w-0">
          ${avatarHTML(st, 'sm')}
          <div class="min-w-0">
            <h3 class="font-display font-bold text-base text-ink truncate">${esc(st.nickname)} · ${esc(st.fullNameNoTitle)}</h3>
            <p class="text-xs text-muted tnums">${esc(st.className)} · รหัส ${esc(st.id)}${weightVal ? ` · นน. ${weightVal} กก.` : ''}</p>
          </div>
        </div>
        <button onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3 overflow-y-auto flex-1 text-xs sheet-safe-pb">
        <div class="grid grid-cols-2 gap-2">
          <button onclick="window.ROLE_DORM.openStudentHistorySheet('${esc(st.id)}')" class="h-11 rounded-2xl bg-sky-50 text-sky-900 font-display font-bold text-xs flex items-center justify-center gap-1.5 active:scale-[0.98] transition">
            <i data-lucide="history" class="w-4 h-4"></i> ประวัติเจ็บป่วยย้อนหลัง
          </button>
          <button onclick="window.ROLE_DORM.openEmergencyCard('${esc(st.id)}')" class="h-11 rounded-2xl bg-rose-600 text-white font-display font-bold text-xs flex items-center justify-center gap-1.5 shadow-2xs active:scale-[0.98] transition">
            <i data-lucide="ambulance" class="w-4 h-4"></i> การ์ดฉุกเฉินส่ง รพ.
          </button>
        </div>

        <div class="bg-[#F2F7FD] rounded-2xl p-3.5 space-y-2">
          <div class="flex items-center justify-between gap-2">
            <p class="font-bold text-sm text-ink flex items-center gap-1.5"><i data-lucide="calendar" class="w-4 h-4 text-muted"></i> วันนัดพบแพทย์</p>
            <button type="button" onclick="window.ROLE_DORM.openAppointmentSheet('${esc(st.id)}')" class="px-3 py-1 rounded-full bg-white text-ink font-bold text-xs shadow-2xs">อัปเดตวันนัด</button>
          </div>
          ${this.currentStatusDoc?.appointments?.[sid]?.date ? `
            <div class="bg-white rounded-xl p-2.5 text-ink">
              <p class="font-bold text-ink">นัดล่าสุด: ${formatThaiDate(this.currentStatusDoc.appointments[sid].date, true)}</p>
              <p class="text-muted">${esc(this.currentStatusDoc.appointments[sid].doctor || '-')} · ${esc(this.currentStatusDoc.appointments[sid].hospital || '-')}</p>
            </div>
          ` : ''}
          ${(med.appointment || med.nextAppointment || st.appointment) ? `<p class="text-[11px] text-muted">ข้อมูลเดิมจาก StudentData: ${esc(med.appointment || med.nextAppointment || st.appointment)}</p>` : (!this.currentStatusDoc?.appointments?.[sid]?.date ? '<p class="text-muted">ยังไม่มีข้อมูลวันนัดพบแพทย์</p>' : '')}
        </div>

        ${(med.drugAllergy || med.medicalCondition || med.chronicDisease || med.emergencyTel || med.guardianPhone) ? `
          <div class="bg-[#EBF1F6] rounded-2xl p-3.5 space-y-1">
            <p class="font-display font-bold text-sm text-ink">ข้อมูลสุขภาพสำคัญ</p>
            ${med.drugAllergy ? `<p class="text-rose-700 font-semibold">แพ้ยา: ${esc(med.drugAllergy)}</p>` : ''}
            ${(med.medicalCondition || med.chronicDisease) ? `<p>โรคประจำตัว: ${esc(med.medicalCondition || med.chronicDisease)}</p>` : ''}
            ${(med.emergencyTel || med.guardianPhone) ? `<p class="tnums">เบอร์ฉุกเฉิน: ${esc(med.emergencyTel || med.guardianPhone)}</p>` : ''}
          </div>
        ` : ''}
      </div>
    `, false);
  },

  async confirmSportReturn() {
    const prevEntries = JSON.parse(JSON.stringify(this.sportDoc?.entries || []));
    const entries = prevEntries.map(e =>
      e.dormId === this.dormId && e.sentToDorm ? { ...e, dormConfirmed: true, dormConfirmedAt: nowHHMM() } : e
    );
    await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries });
    showUndoToast('รับนักเรียนกีฬาเย็นเข้าหอครบแล้ว', async () => {
      await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries: prevEntries });
      this.app.toast('ยกเลิกการกดรับเข้าหอแล้วค่ะ', 'info');
    });
  },

  /* ========================================================================
   * แท็บ 2: รับเข้า–ส่งออกหอนอน (พร้อม Undo)
   * ======================================================================== */

  filterInOutDom(qVal) {
    this.inOutSearch = qVal;
    const q = qVal.trim().toLowerCase();
    document.querySelectorAll('[data-inout-row]').forEach(el => {
      const hay = el.getAttribute('data-hay') || '';
      el.style.display = (!q || hay.includes(q)) ? '' : 'none';
    });
  },

  filterWalletDom(qVal) {
    this.walletSearch = qVal;
    const q = qVal.trim().toLowerCase();
    document.querySelectorAll('[data-wallet-row]').forEach(el => {
      const hay = el.getAttribute('data-hay') || '';
      el.style.display = (!q || hay.includes(q)) ? '' : 'none';
    });
  },

  renderInOutTab(root) {
    const q = (this.inOutSearch || '').trim().toLowerCase();
    const matchQ = () => true;
    const pendingEntries = Object.entries(this.draftPriv.pendingItems || {}).filter(([sid, item]) => {
      if (!q) return true;
      const st = this.students.find(x => x.id === sid);
      return `${item.name || ''} ${item.itemsText || ''} ${st?.className || ''}`.toLowerCase().includes(q);
    });
    const homeSinceMap = this.currentStatusDoc?.homeSince || {};
    const homeReasonsMap = this.currentStatusDoc?.homeReasons || {};
    const inOutLogs = Array.isArray(this.draftPub?.inOutLogs) ? this.draftPub.inOutLogs : [];
    const atkDaysLimit = Number(this.app.getCfg().atkReturnDays) || 7;
    const atHomeList = this.students.filter(st => (this.draftPub.statuses[st.id] || 'IN_SCHOOL') === 'AT_HOME' && matchQ(st));
    const inDormList = this.students.filter(st => (this.draftPub.statuses[st.id] || 'IN_SCHOOL') !== 'AT_HOME' && matchQ(st));

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        <div class="relative">
          <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2"></i>
          <input type="text" value="${esc(this.inOutSearch || '')}" oninput="window.ROLE_DORM.filterInOutDom(this.value)" placeholder="ค้นหาชื่อเล่น ชื่อจริง หรือห้องเรียน..." class="w-full h-11 bg-white rounded-2xl pl-10 pr-4 text-sm text-ink outline-none shadow-2xs" />
        </div>

        ${pendingEntries.length ? `
          <section class="soft-card p-4 bg-amber-50/75 space-y-2.5">
            <h2 class="font-bold text-sm text-amber-950">ของค้างที่หอ (${pendingEntries.length})</h2>
            ${pendingEntries.map(([sid, item]) => `
              <div class="bg-white rounded-2xl p-3 flex items-center justify-between gap-2">
                <div class="min-w-0">
                  <p class="font-bold text-sm text-ink truncate">${esc(item.name)}</p>
                  <p class="text-amber-800 truncate">${esc(item.itemsText)} ${item.note ? `· ${esc(item.note)}` : ''}</p>
                </div>
                <button type="button" onclick="window.ROLE_DORM.clearPendingItem('${esc(sid)}')" class="shrink-0 px-3 py-1.5 rounded-xl bg-[#203A3C] text-white font-semibold">ส่งคืนแล้ว</button>
              </div>
            `).join('')}
          </section>
        ` : ''}

        ${inOutLogs.length ? `
          <section class="soft-card p-4 space-y-2">
            <div class="flex items-center justify-between gap-2">
              <h3 class="font-bold text-sm text-ink tnums">เคลื่อนไหวระหว่างวัน (${formatThaiDate(this.dateISO)} · ${inOutLogs.length})</h3>
              <span class="text-[10.5px] text-muted tnums">ตัดรอบเช้า ${esc(this.getMorningCutoffTime())} น.</span>
            </div>
            <div class="space-y-1.5">
              ${inOutLogs.slice().sort((a, b) => String(a.time || '').localeCompare(String(b.time || ''))).map(lg => `
                <div class="p-2.5 rounded-2xl bg-[#F2F7FD] flex items-center justify-between gap-2">
                  <div class="min-w-0">
                    <div class="flex items-center gap-1.5 flex-wrap">
                      <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${lg.action === 'IN' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}">${lg.action === 'IN' ? 'รับเข้าหอ' : 'ส่งกลับบ้าน'}</span>
                      <b class="text-ink tnums">${esc(lg.time || '-')} น.</b>
                      <span class="font-semibold text-ink truncate">${esc(lg.nickname || '-')} (${esc(lg.className || '-')})</span>
                    </div>
                    ${lg.reason ? `<p class="text-[11px] text-muted truncate mt-0.5">${esc(lg.reason)}</p>` : ''}
                  </div>
                  <button type="button" onclick="window.ROLE_DORM.confirmDeleteInOutLogSheet('${esc(lg.id)}')" class="w-7 h-7 rounded-lg bg-white text-muted hover:text-rose-600 flex items-center justify-center shrink-0" title="ลบรายการนี้">×</button>
                </div>
              `).join('')}
            </div>
          </section>
        ` : ''}

        <section class="soft-card p-4 space-y-2.5">
          <h3 class="font-bold text-sm text-ink tnums">รับกลับเข้าหอนอน (${atHomeList.length} คน)</h3>
          ${atHomeList.map(st => {
            const since = homeSinceMap[st.id] || '';
            const reason = homeReasonsMap[st.id] || '';
            const daysAway = since ? daysBetweenISO(since, this.dateISO) : 0;
            const needAtk = daysAway >= atkDaysLimit;
            return `
              <div data-inout-row data-hay="${esc(`${st.nickname} ${st.fullNameNoTitle} ${st.className} ${reason}`.toLowerCase())}" ${q && !`${st.nickname} ${st.fullNameNoTitle} ${st.className} ${reason}`.toLowerCase().includes(q) ? 'style="display:none;"' : ''} class="p-3 rounded-2xl ${needAtk ? 'bg-amber-50/80' : 'bg-[#F2F7FD]'} flex items-center justify-between gap-2">
                <div class="flex items-center gap-2.5 min-w-0">
                  ${avatarHTML(st, 'sm')}
                  <div class="min-w-0">
                    <p class="font-semibold text-sm text-ink truncate">${esc(st.nickname)} <span class="font-normal text-xs text-muted">${esc(st.className)}</span></p>
                    <p class="text-[11px] text-muted truncate">${since ? `กลับตั้งแต่ ${formatThaiDate(since)}` : 'ไม่ทราบวันที่กลับ'}${reason ? ` · ${esc(reason)}` : ''}</p>
                    ${needAtk ? `<span class="inline-block mt-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10.5px] font-bold">หยุด ${daysAway} วัน (ตรวจ ATK)</span>` : ''}
                  </div>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  <button type="button" onclick="window.ROLE_DORM.openEditHomeInfoSheet('${esc(st.id)}')" class="h-9 px-2.5 rounded-xl bg-white text-ink font-semibold text-xs shadow-2xs">แก้ไข</button>
                  <button type="button" onclick="window.ROLE_DORM.openReceiveSheet('${esc(st.id)}', ${daysAway})" class="h-9 px-3 rounded-xl bg-[#203A3C] text-white font-semibold">รับเข้าหอ</button>
                </div>
              </div>
            `;
          }).join('') || '<p class="text-center text-muted py-4">ไม่พบรายชื่อนักเรียนกลับบ้าน</p>'}
        </section>

        <section class="soft-card p-4 space-y-2.5">
          <h3 class="font-bold text-sm text-ink tnums">ส่งนักเรียนกลับบ้าน (${inDormList.length} คน)</h3>
          <div class="space-y-2 max-h-80 overflow-y-auto">
            ${inDormList.map(st => `
              <div data-inout-row data-hay="${esc(`${st.nickname} ${st.fullNameNoTitle} ${st.className}`.toLowerCase())}" ${q && !`${st.nickname} ${st.fullNameNoTitle} ${st.className}`.toLowerCase().includes(q) ? 'style="display:none;"' : ''} class="p-3 rounded-2xl bg-[#F2F7FD] flex items-center justify-between gap-2">
                <div class="flex items-center gap-2.5 min-w-0">
                  ${avatarHTML(st, 'sm')}
                  <div class="min-w-0">
                    <p class="font-semibold text-sm text-ink truncate">${esc(st.nickname)} <span class="font-normal text-xs text-muted">${esc(st.className)}</span></p>
                    <p class="text-[11px] text-muted truncate">${esc(st.fullNameNoTitle || st.fullName || '')}</p>
                  </div>
                </div>
                <button type="button" onclick="window.ROLE_DORM.openSendHomeSheet('${esc(st.id)}')" class="shrink-0 px-3.5 py-2 rounded-xl bg-white text-ink font-semibold shadow-2xs">ส่งกลับบ้าน</button>
              </div>
            `).join('') || '<p class="text-center text-muted py-4">ไม่พบรายชื่อนักเรียน</p>'}
          </div>
        </section>
      </div>
    `;
  },

  async clearPendingItem(sid) {
    const prevItem = this.draftPriv.pendingItems[sid];
    delete this.draftPriv.pendingItems[sid];
    if (prevItem?.pendingKeys?.length) {
      const patch = {};
      prevItem.pendingKeys.forEach(k => { patch[k] = false; });
      await FB.saveDocMerge(['dormCurrentStatus', this.dormId], { belongings: { [sid]: patch } });
    }
    await this.saveDaily(false);
    showUndoToast(`เคลียร์ของค้าง (${prevItem?.name || ''}) แล้ว`, async () => {
      if (prevItem) {
        this.draftPriv.pendingItems[sid] = prevItem;
        await this.saveDaily(false);
        this.app.toast('นำรายการของค้างกลับมาแล้วค่ะ', 'info');
      }
    });
  },

  getInOutLogImpact(lg) {
    const mCut = this.getMorningCutoffTime();
    const eCut = this.getEveningCutoffTime();
    const t = lg.time || '12:00';
    const affectsMorning = t <= mCut;
    const affectsEvening = !lg.afterEveningLock && t <= eCut;
    const hasNewer = (this.draftPub.inOutLogs || []).some(
      x => x.id !== lg.id && x.studentId === lg.studentId && String(x.time || '') >= String(t)
    );
    return { affectsMorning, affectsEvening, hasNewer };
  },

  confirmDeleteInOutLogSheet(logId) {
    const lg = (this.draftPub.inOutLogs || []).find(x => x.id === logId);
    if (!lg) return;
    const imp = this.getInOutLogImpact(lg);
    let impactMsg = 'จะคืนสถานะปัจจุบันสำหรับ <b>ยอดเช้าวันพรุ่งนี้</b> (ไม่กระทบยอดเช้าและยอดเย็นวันนี้)';
    if (imp.hasNewer) {
      impactMsg = 'พบรายการใหม่กว่าของเด็กคนนี้ในวันเดียวกัน ระบบจะลบเฉพาะบรรทัดประวัติโดย <b>ไม่เปลี่ยนสถานะปัจจุบัน</b>';
    } else if (imp.affectsMorning && imp.affectsEvening) {
      impactMsg = 'รายการนี้เกิดช่วงเช้า การลบจะส่งผลต่อ <b>ยอดเช้า</b> และ <b>ยอดเย็น</b>';
    } else if (imp.affectsEvening) {
      impactMsg = 'การลบรายการนี้จะส่งผลต่อ <b>ยอดเย็น</b> (ไม่กระทบยอดเช้า)';
    }

    this.app.openSheet(`
      <div class="p-5 space-y-4 sheet-safe-pb text-xs">
        <div class="space-y-1.5">
          <h3 class="font-display font-bold text-base text-ink">ยืนยันลบรายการเคลื่อนไหว?</h3>
          <p class="text-sm font-semibold text-ink">${lg.action === 'IN' ? 'รับเข้าหอ' : 'ส่งกลับบ้าน'} · ${esc(lg.nickname)} (${esc(lg.time || '-')} น.)</p>
          <p class="p-3 rounded-2xl bg-amber-50 text-amber-950 leading-relaxed">${impactMsg}</p>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <button type="button" onclick="window.APP.closeSheet(true)" class="h-11 rounded-2xl bg-[#EBF1F6] text-ink font-bold">ยกเลิก</button>
          <button type="button" onclick="window.ROLE_DORM.deleteInOutLog('${esc(lg.id)}')" class="h-11 rounded-2xl bg-rose-600 text-white font-bold">ยืนยันลบและคืนสถานะ</button>
        </div>
      </div>
    `, false);
  },

  async deleteInOutLog(logId) {
    const lg = (this.draftPub.inOutLogs || []).find(x => x.id === logId);
    if (!lg) return;
    const imp = this.getInOutLogImpact(lg);
    this.draftPub.inOutLogs = (this.draftPub.inOutLogs || []).filter(x => x.id !== logId);

    const affectedConfirmed = [];
    if (!imp.hasNewer && lg.studentId) {
      const prevSt = lg.prevStatus || (lg.action === 'IN' ? 'AT_HOME' : 'IN_SCHOOL');
      this.draftPub.statuses[lg.studentId] = prevSt;

      if (imp.affectsMorning && this.draftPub.morningSnapshot?.statuses) {
        this.draftPub.morningSnapshot.statuses[lg.studentId] = prevSt;
        this.draftPub.morningSnapshot.counts = this.computeCountsFromStatuses(this.draftPub.morningSnapshot.statuses, this.draftPub.morningTemps);
        if (this.draftPub.confirmedMorning) affectedConfirmed.push('morning');
      }
      if (imp.affectsEvening && this.draftPub.eveningSnapshot?.statuses) {
        this.draftPub.eveningSnapshot.statuses[lg.studentId] = prevSt;
        this.draftPub.eveningSnapshot.counts = this.computeCountsFromStatuses(this.draftPub.eveningSnapshot.statuses, this.draftPub.eveningTemps);
        if (this.draftPub.confirmedEvening) affectedConfirmed.push('evening');
      }

      if (prevSt === 'AT_HOME') {
        await FB.saveDocMerge(['dormCurrentStatus', this.dormId], {
          homeSince: { [lg.studentId]: lg.prevHomeSince || '' },
          homeReasons: { [lg.studentId]: lg.prevHomeReason || '' }
        });
      } else {
        await FB.saveDocMerge(['dormCurrentStatus', this.dormId], {
          homeSince: { [lg.studentId]: '' },
          homeReasons: { [lg.studentId]: '' }
        });
      }
    }

    this.app.closeSheet(true);
    await this.saveDaily(false);
    if (affectedConfirmed.length) {
      this.scheduleReReportNotice(affectedConfirmed, 0);
    } else {
      this.app.toast('ลบรายการและคืนสถานะเรียบร้อยแล้วค่ะ', 'info');
    }
  },

  openEditHomeInfoSheet(sid) {
    const st = this.students.find(x => x.id === sid);
    if (!st) return;
    const curSince = this.currentStatusDoc?.homeSince?.[sid] || '';
    const curReason = this.currentStatusDoc?.homeReasons?.[sid] || '';
    this._homeInfoDraft = { sid, since: curSince, reason: curReason };
    this.renderEditHomeInfoSheet(st);
  },

  renderEditHomeInfoSheet(st) {
    const d = this._homeInfoDraft;
    const isUnknown = d.since === '';
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="font-bold text-base text-ink truncate">แก้ไขข้อมูลการกลับบ้าน · ${esc(st.nickname)}</h3>
          <p class="text-xs text-muted truncate">${esc(st.fullNameNoTitle)} (${esc(st.className)})</p>
        </div>
        <button type="button" onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3.5 text-xs">
        <div class="space-y-1.5">
          <label class="font-bold text-ink block">กลับบ้านตั้งแต่วันที่ (ใช้นับ 7 วันตรวจ ATK)</label>
          <div class="flex items-center gap-2">
            <input type="date" value="${esc(d.since)}" onchange="window.ROLE_DORM._homeInfoDraft.since=this.value;window.ROLE_DORM.renderEditHomeInfoSheet(window.ROLE_DORM.students.find(x=>x.id==='${esc(st.id)}'));" class="flex-1 h-10 bg-[#EBF1F6] rounded-xl px-3 font-semibold outline-none ${isUnknown ? 'opacity-55' : ''}" />
            <button type="button" onclick="window.ROLE_DORM._homeInfoDraft.since=(window.ROLE_DORM._homeInfoDraft.since===''?'${this.dateISO}':'');window.ROLE_DORM.renderEditHomeInfoSheet(window.ROLE_DORM.students.find(x=>x.id==='${esc(st.id)}'));" class="h-10 px-3 rounded-xl font-bold transition ${isUnknown ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}">${isUnknown ? '✓ ไม่ทราบ' : 'ไม่ทราบ'}</button>
          </div>
        </div>
        <div class="space-y-1.5">
          <label class="font-bold text-ink block">สาเหตุที่กลับบ้าน (โน้ตเตือนความจำ)</label>
          <div class="flex flex-wrap gap-1.5">
            ${SEND_HOME_REASONS.map(r => `
              <button type="button" onclick="window.ROLE_DORM._homeInfoDraft.reason='${esc(r)}';document.getElementById('inpEditHomeReason').value='${esc(r)}';" class="px-2.5 py-1.5 rounded-full text-[11px] font-semibold ${d.reason===r?'bg-[#203A3C] text-white':'bg-[#EBF1F6] text-ink'}">${esc(r)}</button>
            `).join('')}
          </div>
          <input id="inpEditHomeReason" type="text" value="${esc(d.reason)}" oninput="window.ROLE_DORM._homeInfoDraft.reason=this.value;" placeholder="ระบุสาเหตุเพิ่มเติม..." class="w-full h-10 bg-[#EBF1F6] rounded-2xl px-3.5 text-sm outline-none" />
        </div>
      </div>
      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb">
        <button type="button" onclick="window.ROLE_DORM.saveEditHomeInfo()" class="w-full h-11 rounded-2xl bg-[#203A3C] text-white font-bold text-sm">บันทึกข้อมูลการกลับบ้าน</button>
      </div>
    `, false);
  },

  async saveEditHomeInfo() {
    const d = this._homeInfoDraft;
    if (!d) return;
    this.app.showSavingPill?.('กำลังบันทึกข้อมูลการกลับบ้าน...');
    try {
      await FB.saveDocMerge(['dormCurrentStatus', this.dormId], {
        homeSince: { [d.sid]: d.since || '' },
        homeReasons: { [d.sid]: (d.reason || '').trim() }
      });
      this.app.closeSheet(true);
      this.app.toast('อัปเดตวันที่และสาเหตุการกลับบ้านแล้วค่ะ', 'success');
    } catch (err) {
      this.app.toast(`บันทึกไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.app.hideSavingPill?.();
    }
  },

  openReceiveSheet(sid, daysAway = 0) {
    const st = this.students.find(x => x.id === sid);
    const atkDaysLimit = Number(this.app.getCfg().atkReturnDays) || 7;
    const needAtk = daysAway >= atkDaysLimit;
    this.inOutDraft = {
      sid, daysAway, needAtk,
      time: nowHHMM(),
      recvItems: { med: Boolean(st?.hasMed), idCard: true, disCard: true, items: true },
      atkStatus: needAtk ? 'PENDING' : 'PASS', atkAction: 'INFIRMARY', positiveDiseases: []
    };
    this.renderReceiveSheet(st);
  },

  renderReceiveSheet(st) {
    const d = this.inOutDraft;
    const dm = getDorm(this.dormId);
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
        <div>
          <h3 class="font-display font-bold text-base text-ink">ตรวจรับเข้าหอ · ${esc(st.nickname)}</h3>
          <p class="text-xs text-muted">${esc(st.fullNameNoTitle)} (${esc(st.className)})</p>
        </div>
        <button onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3 overflow-y-auto flex-1 text-xs">
        <div class="bg-[#F2F7FD] rounded-2xl p-3 flex items-center justify-between gap-2">
          <div>
            <p class="font-bold text-ink">เวลารับเข้าหอจริง (ย้อนเวลาในวันนี้ได้)</p>
            <p class="text-[10.5px] text-muted tnums">หลัง ${esc(this.getMorningCutoffTime())} น. จะไม่นำไปรวมยอดเช้า</p>
          </div>
          <input type="time" value="${esc(d.time || nowHHMM())}" onchange="window.ROLE_DORM.inOutDraft.time=this.value;" class="h-9 bg-white rounded-xl px-2.5 font-bold text-ink outline-none tnums" />
        </div>
        ${d.needAtk ? `<div class="p-3 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 font-semibold">นักเรียนอยู่บ้านมา ${d.daysAway} วัน (ครบเกณฑ์ ${this.app.getCfg().atkReturnDays || 7} วัน) กรุณาระบุผลตรวจ ATK แรกรับค่ะ</div>` : ''}
        <div class="grid grid-cols-2 gap-2">
          ${HANDOVER_ITEMS_4.map(it => {
            const noMed = it.key === 'med' && !st.hasMed;
            const on = !noMed && Boolean(d.recvItems?.[it.key]);
            return `
              <button type="button" ${noMed ? 'disabled' : ''} onclick="window.ROLE_DORM.inOutDraft.recvItems['${it.key}']=!window.ROLE_DORM.inOutDraft.recvItems['${it.key}'];window.ROLE_DORM.renderReceiveSheet(window.ROLE_DORM.students.find(x=>x.id==='${esc(st.id)}'));" class="h-10 px-3 rounded-2xl font-bold text-xs flex items-center justify-between transition ${noMed ? 'bg-[#EBF1F6]/50 text-muted' : on ? 'bg-emerald-600 text-white' : 'bg-[#EBF1F6] text-ink'}">
                <span class="truncate">${it.label}</span>
                <span>${noMed ? 'ไม่มี' : on ? '✓' : '—'}</span>
              </button>
            `;
          }).join('')}
        </div>
        <button type="button" onclick="window.ROLE_DORM.openAppointmentSheet('${esc(st.id)}')" class="w-full h-9 rounded-2xl bg-[#EDE6FA] text-[#5B21B6] font-bold text-xs flex items-center justify-center gap-1">
          <i data-lucide="calendar-plus" class="w-3.5 h-3.5"></i> + อัปเดตใบนัดแพทย์ (ถ้ามี)
        </button>
        <div class="space-y-1.5">
          <p class="font-bold text-sm text-ink">ผลตรวจ ATK</p>
          <div class="grid grid-cols-3 gap-1.5">
            ${[['PASS','ผ่าน/ไม่ตรวจ'],['PENDING','รอตรวจ'],['POS','พบเชื้อ']].map(([k, lbl]) => `
              <button onclick="window.ROLE_DORM.inOutDraft.atkStatus='${k}';window.ROLE_DORM.renderReceiveSheet(window.ROLE_DORM.students.find(x=>x.id==='${esc(st.id)}'));" class="h-10 rounded-xl font-semibold border ${d.atkStatus===k ? (k==='POS'?'bg-rose-600 text-white border-transparent':'text-white border-transparent') : 'bg-canvas text-ink border-line'}" style="${d.atkStatus===k && k!=='POS' ? `background:${dm.main};` : ''}">${lbl}</button>
            `).join('')}
          </div>
          ${d.atkStatus === 'POS' ? `
            <div class="grid grid-cols-2 gap-1.5 pt-1">
              ${ATK_DISEASES.map(dis => {
                const on = d.positiveDiseases.includes(dis);
                return `<button onclick="window.ROLE_DORM.toggleInOutDis('${dis}','${esc(st.id)}')" class="h-10 rounded-xl font-bold border ${on ? 'bg-rose-600 text-white border-transparent' : 'bg-white text-rose-700 border-rose-200'}">${on ? 'พบ ' : ''}${dis}</button>`;
              }).join('')}
            </div>
            <div class="pt-1.5 space-y-1">
              <p class="font-bold text-rose-900">การดูแลหลังพบเชื้อ</p>
              <div class="grid grid-cols-1 gap-1.5">
                <button type="button" onclick="window.ROLE_DORM.inOutDraft.atkAction='INFIRMARY';window.ROLE_DORM.renderReceiveSheet(window.ROLE_DORM.students.find(x=>x.id==='${esc(st.id)}'));" class="h-10 px-3 rounded-xl font-bold text-left border transition ${d.atkAction==='INFIRMARY' ? 'bg-amber-600 text-white border-transparent' : 'bg-white text-ink border-line'}">${d.atkAction==='INFIRMARY' ? '✓ ' : ''}แยกกักตัวเรือนพยาบาล/เวรวิกาลฯ (นับเข้ายอดเย็น)</button>
                <button type="button" onclick="window.ROLE_DORM.inOutDraft.atkAction='AT_HOME';window.ROLE_DORM.renderReceiveSheet(window.ROLE_DORM.students.find(x=>x.id==='${esc(st.id)}'));" class="h-10 px-3 rounded-xl font-bold text-left border transition ${d.atkAction==='AT_HOME' ? 'bg-slate-700 text-white border-transparent' : 'bg-white text-ink border-line'}">${d.atkAction==='AT_HOME' ? '✓ ' : ''}ผู้ปกครองรับกลับบ้านทันที (ไม่นับเข้ายอดเย็น)</button>
              </div>
            </div>
          ` : ''}
        </div>
      </div>
      <div class="p-4 bg-white border-t border-line shrink-0 sheet-safe-pb">
        <button onclick="window.ROLE_DORM.confirmReceive()" class="w-full h-12 rounded-2xl text-white font-display font-bold text-sm" style="background:${dm.main};">ยืนยันรับเข้าหอนอน</button>
      </div>
    `, false);
  },

  toggleInOutDis(dis, sid) {
    const arr = this.inOutDraft.positiveDiseases;
    const i = arr.indexOf(dis);
    if (i === -1) arr.push(dis); else arr.splice(i, 1);
    this.renderReceiveSheet(this.students.find(x => x.id === sid));
  },

  async confirmReceive() {
    const d = this.inOutDraft;
    const st = this.students.find(x => x.id === d.sid);
    const selectedTime = d.time || nowHHMM();
    if (this.dateISO === todayISO() && selectedTime > nowHHMM()) {
      return this.app.toast('ไม่สามารถเลือกเวลาล่วงหน้าเกินเวลาปัจจุบันได้ค่ะ', 'error');
    }

    let nextStatus = 'IN_SCHOOL';
    let logReason = 'รับกลับเข้าหอนอน';
    if (d.atkStatus === 'POS' && d.positiveDiseases.length) {
      await FB.addCollectionDoc('pathogenLogs', {
        date: this.dateISO, studentId: st.id,
        studentName: `${st.nickname} · ${st.fullNameNoTitle} (${st.className})`,
        dormId: this.dormId, className: st.className || '',
        diseases: [...d.positiveDiseases], source: 'ตรวจแรกรับเข้าหอ'
      });
      if (d.atkAction === 'AT_HOME') {
        this.app.closeSheet(true);
        this.app.toast(`บันทึกพบเชื้อ ${d.positiveDiseases.join(' + ')} (ผู้ปกครองรับกลับบ้านแล้ว)`, 'error');
        return;
      }
      nextStatus = 'INFIRMARY';
      logReason = `ATK พบเชื้อ (${d.positiveDiseases.join('+')}) · แยกกักตัวเรือนพยาบาล/เวรวิกาลฯ`;
    }

    const mCut = this.getMorningCutoffTime();
    const eCut = this.getEveningCutoffTime();
    const isBeforeMorningCutoff = selectedTime <= mCut;
    const isEveningLocked = Boolean(this.draftPub.confirmedEvening) || (selectedTime > eCut);

    const prevStatus = this.draftPub.statuses[st.id] || 'AT_HOME';
    const prevHomeSince = this.currentStatusDoc?.homeSince?.[st.id] || '';
    const prevHomeReason = this.currentStatusDoc?.homeReasons?.[st.id] || '';
    const prevMSnap = this.draftPub.morningSnapshot ? JSON.parse(JSON.stringify(this.draftPub.morningSnapshot)) : null;
    const prevESnap = this.draftPub.eveningSnapshot ? JSON.parse(JSON.stringify(this.draftPub.eveningSnapshot)) : null;

    if (!isBeforeMorningCutoff && !this.draftPub.morningSnapshot) {
      this.draftPub.morningSnapshot = {
        statuses: { ...this.draftPub.statuses },
        counts: this.computeCounts(),
        total: this.students.length,
        at: this.draftPub.confirmedAt || mCut
      };
    }
    if (isEveningLocked && !this.draftPub.eveningSnapshot) {
      this.draftPub.eveningSnapshot = {
        statuses: { ...this.draftPub.statuses },
        counts: this.computeCountsFromStatuses(this.draftPub.statuses, this.draftPub.eveningTemps),
        total: this.students.length,
        at: this.draftPub.confirmedEveningAt || eCut
      };
    }

    this.draftPub.statuses[st.id] = nextStatus;
    if (isBeforeMorningCutoff && this.draftPub.morningSnapshot?.statuses) {
      this.draftPub.morningSnapshot.statuses[st.id] = nextStatus;
      this.draftPub.morningSnapshot.counts = this.computeCountsFromStatuses(this.draftPub.morningSnapshot.statuses, this.draftPub.morningTemps);
    }
    if (!isEveningLocked && this.draftPub.eveningSnapshot?.statuses) {
      this.draftPub.eveningSnapshot.statuses[st.id] = nextStatus;
      this.draftPub.eveningSnapshot.counts = this.computeCountsFromStatuses(this.draftPub.eveningSnapshot.statuses, this.draftPub.eveningTemps);
    }

    const logId = 'io_' + Date.now();
    if (!Array.isArray(this.draftPub.inOutLogs)) this.draftPub.inOutLogs = [];
    this.draftPub.inOutLogs.push({
      id: logId,
      time: selectedTime,
      recordedAt: nowHHMM(),
      studentId: st.id,
      nickname: st.nickname || '',
      className: st.className || '',
      action: 'IN',
      reason: logReason,
      prevStatus,
      prevHomeSince,
      prevHomeReason,
      afterEveningLock: isEveningLocked
    });

    const curB = this.currentStatusDoc?.belongings?.[st.id] || {};
    const nextB = {
      ...curB,
      ...(st.hasMed ? { med: Boolean(d.recvItems?.med) } : {}),
      idCard: Boolean(d.recvItems?.idCard),
      disCard: Boolean(d.recvItems?.disCard),
      items: Boolean(d.recvItems?.items)
    };
    await FB.saveDocMerge(['dormCurrentStatus', this.dormId], {
      belongings: { [st.id]: nextB },
      homeSince: { [st.id]: '' },
      homeReasons: { [st.id]: '' }
    });
    this.app.closeSheet(true);
    await this.saveDaily(false);

    const affected = [];
    if (isBeforeMorningCutoff && this.draftPub.confirmedMorning) affected.push('morning');
    if (!isEveningLocked && this.draftPub.confirmedEvening) affected.push('evening');
    if (affected.length) this.scheduleReReportNotice(affected, 6200);

    showUndoToast(nextStatus === 'INFIRMARY' ? `รับ ${st.nickname} แยกกักตัวเรือนพยาบาล/เวรวิกาลฯ แล้ว` : `รับ ${st.nickname} กลับเข้าหอแล้ว`, async () => {
      this.cancelReReportTimer();
      this.draftPub.statuses[st.id] = prevStatus;
      this.draftPub.morningSnapshot = prevMSnap;
      this.draftPub.eveningSnapshot = prevESnap;
      this.draftPub.inOutLogs = (this.draftPub.inOutLogs || []).filter(x => x.id !== logId);
      await FB.saveDocMerge(['dormCurrentStatus', this.dormId], {
        homeSince: { [st.id]: prevHomeSince },
        homeReasons: { [st.id]: prevHomeReason }
      });
      await this.saveDaily(false);
      this.app.toast(`ยกเลิกการรับเข้าหอ (${st.nickname}) แล้วค่ะ`, 'info');
    });
  },

  openSendHomeSheet(sid) {
    const st = this.students.find(x => x.id === sid);
    const b = this.currentStatusDoc?.belongings?.[sid] || {};
    this.inOutDraft = {
      sid,
      time: nowHHMM(),
      reason: SEND_HOME_REASONS[0],
      handed: {
        med: st.hasMed ? Boolean(b.med) : true,
        idCard: Boolean(b.idCard),
        disCard: Boolean(b.disCard),
        items: Boolean(b.items)
      }
    };
    this.renderSendHomeSheet(st);
  },

  toggleSendHomeItem(k, sid) {
    this.inOutDraft.handed[k] = !this.inOutDraft.handed[k];
    this.renderSendHomeSheet(this.students.find(x => x.id === sid));
  },

  renderSendHomeSheet(st) {
    const d = this.inOutDraft;
    const pending = HANDOVER_ITEMS_4
      .filter(it => !(it.key === 'med' && !st.hasMed) && !d.handed[it.key])
      .map(it => it.label);

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="flex items-center gap-2.5 min-w-0">
          ${avatarHTML(st, 'sm')}
          <div class="min-w-0">
            <h3 class="font-bold text-base text-ink truncate">ส่งกลับบ้าน · ${esc(st.nickname)}</h3>
            <p class="text-xs text-muted truncate">${esc(st.fullNameNoTitle)} (${esc(st.className)})</p>
          </div>
        </div>
        <button onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3.5 overflow-y-auto flex-1 text-xs">
        <div class="bg-[#F2F7FD] rounded-2xl p-3 flex items-center justify-between gap-2">
          <div>
            <p class="font-bold text-ink">เวลาส่งกลับบ้านจริง (ย้อนเวลาในวันนี้ได้)</p>
            <p class="text-[10.5px] text-muted tnums">หลัง ${esc(this.getMorningCutoffTime())} น. จะไม่นำไปหักจากยอดเช้า</p>
          </div>
          <input type="time" value="${esc(d.time || nowHHMM())}" onchange="window.ROLE_DORM.inOutDraft.time=this.value;" class="h-9 bg-white rounded-xl px-2.5 font-bold text-ink outline-none tnums" />
        </div>
        <div class="space-y-1.5">
          <label class="font-bold text-ink block">เหตุผล</label>
          <div class="flex flex-wrap gap-1.5">
            ${SEND_HOME_REASONS.map(r => {
              const on = d.reason === r;
              return `<button type="button" onclick="window.ROLE_DORM.inOutDraft.reason='${esc(r)}';window.ROLE_DORM.renderSendHomeSheet(window.ROLE_DORM.students.find(x=>x.id==='${esc(st.id)}'));" class="px-2.5 py-1.5 rounded-full text-[11px] font-semibold transition ${on ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}">${esc(r)}</button>`;
            }).join('')}
          </div>
          <input type="text" value="${esc(d.reason)}" oninput="window.ROLE_DORM.inOutDraft.reason=this.value;" placeholder="ระบุเหตุผลเพิ่มเติม..." class="w-full h-10 bg-[#EBF1F6] rounded-2xl px-3.5 text-sm text-ink outline-none" />
        </div>

        <div class="space-y-1.5">
          <label class="font-bold text-ink block">การส่งมอบของใช้</label>
          <div class="grid grid-cols-2 gap-2">
            ${HANDOVER_ITEMS_4.map(it => {
              const noMed = it.key === 'med' && !st.hasMed;
              const on = noMed || Boolean(d.handed[it.key]);
              return `
                <button type="button" ${noMed ? 'disabled' : ''} onclick="window.ROLE_DORM.toggleSendHomeItem('${it.key}','${esc(st.id)}')" class="h-11 px-3 rounded-2xl font-semibold text-xs flex items-center justify-between transition ${noMed ? 'bg-[#EBF1F6]/50 text-muted' : on ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}">
                  <span class="truncate">${it.label}</span>
                  <span class="text-[11px] shrink-0">${noMed ? 'ไม่มี' : on ? '✓' : 'ค้าง'}</span>
                </button>
              `;
            }).join('')}
          </div>
        </div>

        ${pending.length ? `
          <p class="px-3.5 py-2.5 rounded-2xl bg-amber-50 text-amber-900 font-semibold">ค้างที่หอ: ${esc(pending.join(' · '))}</p>
        ` : ''}
      </div>
      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb">
        <button onclick="window.ROLE_DORM.confirmSendHome()" class="w-full h-11 rounded-2xl bg-[#203A3C] text-white font-bold text-sm">ยืนยันและสร้างข้อความ LINE</button>
      </div>
    `, false);
  },

  async confirmSendHome() {
    const d = this.inOutDraft;
    const st = this.students.find(x => x.id === d.sid);
    const selectedTime = d.time || nowHHMM();
    if (this.dateISO === todayISO() && selectedTime > nowHHMM()) {
      return this.app.toast('ไม่สามารถเลือกเวลาล่วงหน้าเกินเวลาปัจจุบันได้ค่ะ', 'error');
    }
    const mCut = this.getMorningCutoffTime();
    const eCut = this.getEveningCutoffTime();
    const isBeforeMorningCutoff = selectedTime <= mCut;
    const isEveningLocked = Boolean(this.draftPub.confirmedEvening) || (selectedTime > eCut);

    const prevStatus = this.draftPub.statuses[st.id] || 'IN_SCHOOL';
    const prevHomeSince = this.currentStatusDoc?.homeSince?.[st.id] || '';
    const prevHomeReason = this.currentStatusDoc?.homeReasons?.[st.id] || '';
    const prevMSnap = this.draftPub.morningSnapshot ? JSON.parse(JSON.stringify(this.draftPub.morningSnapshot)) : null;
    const prevESnap = this.draftPub.eveningSnapshot ? JSON.parse(JSON.stringify(this.draftPub.eveningSnapshot)) : null;

    if (!isBeforeMorningCutoff && !this.draftPub.morningSnapshot) {
      this.draftPub.morningSnapshot = {
        statuses: { ...this.draftPub.statuses },
        counts: this.computeCounts(),
        total: this.students.length,
        at: this.draftPub.confirmedAt || mCut
      };
    }
    if (isEveningLocked && !this.draftPub.eveningSnapshot) {
      this.draftPub.eveningSnapshot = {
        statuses: { ...this.draftPub.statuses },
        counts: this.computeCountsFromStatuses(this.draftPub.statuses, this.draftPub.eveningTemps),
        total: this.students.length,
        at: this.draftPub.confirmedEveningAt || eCut
      };
    }

    this.draftPub.statuses[st.id] = 'AT_HOME';
    if (isBeforeMorningCutoff && this.draftPub.morningSnapshot?.statuses) {
      this.draftPub.morningSnapshot.statuses[st.id] = 'AT_HOME';
      this.draftPub.morningSnapshot.counts = this.computeCountsFromStatuses(this.draftPub.morningSnapshot.statuses, this.draftPub.morningTemps);
    }
    if (!isEveningLocked && this.draftPub.eveningSnapshot?.statuses) {
      this.draftPub.eveningSnapshot.statuses[st.id] = 'AT_HOME';
      this.draftPub.eveningSnapshot.counts = this.computeCountsFromStatuses(this.draftPub.eveningSnapshot.statuses, this.draftPub.eveningTemps);
    }

    const logId = 'io_' + Date.now();
    if (!Array.isArray(this.draftPub.inOutLogs)) this.draftPub.inOutLogs = [];
    this.draftPub.inOutLogs.push({
      id: logId,
      time: selectedTime,
      recordedAt: nowHHMM(),
      studentId: st.id,
      nickname: st.nickname || '',
      className: st.className || '',
      action: 'OUT',
      reason: (d.reason || '').trim(),
      prevStatus,
      prevHomeSince,
      prevHomeReason,
      afterEveningLock: isEveningLocked
    });

    const pending = HANDOVER_ITEMS_4
      .filter(it => !(it.key === 'med' && !st.hasMed) && !d.handed[it.key])
      .map(it => it.label);
    const pendingKeys = HANDOVER_ITEMS_4
      .filter(it => !(it.key === 'med' && !st.hasMed) && !d.handed[it.key])
      .map(it => it.key);
    if (pending.length) {
      this.draftPriv.pendingItems[st.id] = { name: `${st.nickname} · ${st.fullNameNoTitle}`, itemsText: `ค้างคืน${pending.join(' · ')}`, pendingKeys, note: formatThaiDate(this.dateISO) };
    }
    const curB = this.currentStatusDoc?.belongings?.[st.id] || {};
    const nextB = {
      ...curB,
      ...(st.hasMed ? { med: !d.handed.med } : {}),
      idCard: !d.handed.idCard,
      disCard: !d.handed.disCard,
      items: !d.handed.items
    };
    await FB.saveDocMerge(['dormCurrentStatus', this.dormId], {
      belongings: { [st.id]: nextB },
      homeSince: { [st.id]: this.dateISO },
      homeReasons: { [st.id]: (d.reason || '').trim() }
    });
    await this.saveDaily(false);

    const affected = [];
    if (isBeforeMorningCutoff && this.draftPub.confirmedMorning) affected.push('morning');
    if (!isEveningLocked && this.draftPub.confirmedEvening) affected.push('evening');
    if (affected.length) this.scheduleReReportNotice(affected, 6200);

    showUndoToast(`ส่ง ${st.nickname} กลับบ้านแล้ว`, async () => {
      this.cancelReReportTimer();
      this.draftPub.statuses[st.id] = prevStatus;
      this.draftPub.morningSnapshot = prevMSnap;
      this.draftPub.eveningSnapshot = prevESnap;
      this.draftPub.inOutLogs = (this.draftPub.inOutLogs || []).filter(x => x.id !== logId);
      delete this.draftPriv.pendingItems[st.id];
      await FB.saveDocMerge(['dormCurrentStatus', this.dormId], {
        homeSince: { [st.id]: prevHomeSince },
        homeReasons: { [st.id]: prevHomeReason }
      });
      this.app.closeSheet(true);
      await this.saveDaily(false);
      this.app.toast(`ยกเลิกการส่งกลับบ้าน (${st.nickname}) แล้วค่ะ`, 'info');
    });

    const dm = getDorm(this.dormId);
    const particle = this.app.profile?.particle || 'ค่ะ';
    const tookEveMed = this.draftPriv.medLogs?.evening?.[st.id] === 'กินแล้ว';
    const tookBedMed = this.draftPriv.medLogs?.bedtime?.[st.id] === 'กินแล้ว';
    const eveTemp = String(this.draftPub.eveningTemps?.[st.id] || '').trim();
    const medParts = [];
    if (tookEveMed && tookBedMed) medParts.push('รับประทานยาเย็นและยาก่อนนอนเรียบร้อยแล้ว');
    else if (tookEveMed) medParts.push('รับประทานยาเย็นเรียบร้อยแล้ว');
    else if (tookBedMed) medParts.push('รับประทานยาก่อนนอนเรียบร้อยแล้ว');
    const tempPart = eveTemp ? `อุณหภูมิตอนเย็น ${eveTemp}°C` : '';
    let extraHealthLine = '';
    if (medParts.length && tempPart) extraHealthLine = `\nทั้งนี้นักเรียน${medParts[0]} (${tempPart})`;
    else if (medParts.length) extraHealthLine = `\nทั้งนี้นักเรียน${medParts[0]}`;
    else if (tempPart) extraHealthLine = `\nทั้งนี้นักเรียนมี${tempPart}`;

    const msg = `เรียนผู้บริหาร ครูเวรประจำวัน และครูหอนอนทุกท่าน\n\nหอนอน ${dm.full}\nขออนุญาตแจ้งส่งนักเรียน\n\n${st.fullName} (${st.nickname}) ห้อง ${st.className}\n\nเวลา ${selectedTime} น. เนื่องจาก ${d.reason}${extraHealthLine}\n\nขอบคุณ${particle}`;
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
        <h3 class="font-display font-bold text-base text-ink">ข้อความแจ้งในกลุ่ม LINE</h3>
        <button onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4"><textarea id="dormLineMsgBox" rows="9" class="w-full text-sm bg-emerald-50/40 border border-emerald-200 rounded-2xl p-3.5 outline-none">${esc(msg)}</textarea></div>
      <div class="p-4 bg-white border-t border-line sheet-safe-pb">
        <button onclick="window.APP.copyText(document.getElementById('dormLineMsgBox').value)" class="w-full h-12 rounded-2xl bg-emerald-600 text-white font-display font-bold text-sm">คัดลอกข้อความส่ง LINE</button>
      </div>
    `, true);
  },

  /* ========================================================================
   * อัปเดตวันนัดพบแพทย์ (3 ช่องมาตรฐาน: วันที่ · แพทย์/คลินิก · โรงพยาบาล)
   * ======================================================================== */

  renderNearAppointmentsCardHTML() {
    const appts = this.currentStatusDoc?.appointments || {};
    const near = this.students
      .map(st => ({ st, ap: appts[st.id] }))
      .filter(({ ap }) => ap?.date && daysBetweenISO(this.dateISO, ap.date) >= 0 && daysBetweenISO(this.dateISO, ap.date) <= 7)
      .sort((a, b) => (a.ap.date || '').localeCompare(b.ap.date || ''));

    return `
      <section class="soft-card p-3.5 flex items-center justify-between gap-2.5 bg-[#F2EFFB]/85">
        <div class="min-w-0">
          <p class="font-bold text-xs text-[#4A2D82] tnums">${near.length ? `นัดพบแพทย์ใน 7 วัน (${near.length} คน)` : 'วันนัดพบแพทย์'}</p>
          <p class="text-[11px] text-[#4A2D82]/80 truncate mt-0.5">${near.length ? near.map(x => `${x.st.nickname} (${formatThaiDate(x.ap.date)})`).join(' · ') : 'แตะปุ่มขวาเพื่ออัปเดตใบนัดได้ทันที'}</p>
        </div>
        <button type="button" onclick="window.ROLE_DORM.openQuickApptPickerSheet()" class="shrink-0 h-8 px-3 rounded-full bg-[#203A3C] text-white font-bold text-[11px] active:scale-95 transition">+ อัปเดตใบนัด</button>
      </section>
    `;
  },

  openQuickApptPickerSheet() {
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <h3 class="font-bold text-base text-ink">เลือกนักเรียนเพื่ออัปเดตใบนัด</h3>
        <button type="button" onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="px-4 pt-3 pb-2 bg-white shrink-0">
        <input type="text" oninput="const q=this.value.trim().toLowerCase();document.querySelectorAll('[data-appt-pick]').forEach(el=>{el.style.display=(!q||(el.getAttribute('data-hay')||'').includes(q))?'':'none';});" placeholder="พิมพ์ชื่อเล่น หรือห้อง..." class="w-full h-10 bg-[#EBF1F6] rounded-2xl px-3.5 text-sm outline-none" />
      </div>
      <div class="p-4 space-y-2 overflow-y-auto flex-1 text-xs sheet-safe-pb">
        ${this.students.map(st => {
          const ap = this.currentStatusDoc?.appointments?.[st.id];
          const hay = `${st.nickname} ${st.fullNameNoTitle} ${st.className}`.toLowerCase();
          return `
            <button type="button" data-appt-pick data-hay="${esc(hay)}" onclick="window.ROLE_DORM.openAppointmentSheet('${esc(st.id)}')" class="w-full p-3 rounded-2xl bg-[#F2F7FD] flex items-center justify-between text-left active:scale-[0.99] transition">
              <div class="min-w-0">
                <p class="font-bold text-sm text-ink truncate">${esc(st.nickname)} · ${esc(st.fullNameNoTitle)}</p>
                <p class="text-[11px] text-muted">${esc(st.className)}${ap?.date ? ` · นัดเดิม ${formatThaiDate(ap.date)}` : ''}</p>
              </div>
              <span class="px-2.5 py-1 rounded-xl bg-white text-[#5B21B6] font-bold shrink-0">เลือก ›</span>
            </button>
          `;
        }).join('')}
      </div>
    `, false, true);
  },

  isBelongingsIncomplete(st, b) {
    const hasMed = Boolean(st.hasMed);
    if (hasMed && !b?.med) return true;
    if (!b?.idCard) return true;
    if (!b?.disCard) return true;
    return false; // ของใช้ส่วนตัว (items) ไม่บังคับ
  },

  openBatchBelongingsSheet() {
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div>
          <h3 class="font-bold text-base text-ink">จัดการของใช้ทั้งหอ (Batch Fill)</h3>
          <p class="text-xs text-muted">ของจำเป็น: ยา (ถ้ามี) · บัตร ปชช. · บัตรคนพิการ</p>
        </div>
        <button type="button" onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-2.5 text-xs sheet-safe-pb">
        <button type="button" onclick="window.ROLE_DORM.applyBatchBelongings('all_required')" class="w-full h-11 rounded-2xl bg-[#203A3C] text-white font-bold text-sm">✓ ติ๊กครบของจำเป็นทุกคน (เฉพาะเด็กอยู่หอ)</button>
        <div class="grid grid-cols-2 gap-2 pt-1">
          <button type="button" onclick="window.ROLE_DORM.applyBatchBelongings('med')" class="h-10 rounded-2xl bg-[#F2F7FD] text-ink font-bold">ยาประจำตัว (คนมียา)</button>
          <button type="button" onclick="window.ROLE_DORM.applyBatchBelongings('idCard')" class="h-10 rounded-2xl bg-[#F2F7FD] text-ink font-bold">บัตรประชาชน ครบทุกคน</button>
          <button type="button" onclick="window.ROLE_DORM.applyBatchBelongings('disCard')" class="h-10 rounded-2xl bg-[#F2F7FD] text-ink font-bold">บัตรคนพิการ ครบทุกคน</button>
          <button type="button" onclick="window.ROLE_DORM.applyBatchBelongings('items')" class="h-10 rounded-2xl bg-[#F2F7FD] text-ink font-bold">ของใช้ส่วนตัว ครบทุกคน</button>
        </div>
        <button type="button" onclick="window.ROLE_DORM.applyBatchBelongings('clear_all')" class="w-full h-10 rounded-2xl bg-rose-50 text-rose-700 font-bold mt-2">ล้างติ๊กของใช้ทั้งหมดทั้งหอ</button>
      </div>
    `, false);
  },

  async applyBatchBelongings(mode) {
    const prevBelongings = JSON.parse(JSON.stringify(this.currentStatusDoc?.belongings || {}));
    const nextBelongings = JSON.parse(JSON.stringify(prevBelongings));
    const inDormStudents = this.students.filter(st => (this.draftPub?.statuses?.[st.id] || 'IN_SCHOOL') !== 'AT_HOME');

    if (mode === 'clear_all') {
      this.students.forEach(st => {
        nextBelongings[st.id] = { med: false, idCard: false, disCard: false, items: false };
      });
    } else if (mode === 'all_required') {
      inDormStudents.forEach(st => {
        const cur = nextBelongings[st.id] || {};
        nextBelongings[st.id] = { ...cur, med: st.hasMed ? true : Boolean(cur.med), idCard: true, disCard: true };
      });
    } else {
      inDormStudents.forEach(st => {
        if (mode === 'med' && !st.hasMed) return;
        const cur = nextBelongings[st.id] || {};
        nextBelongings[st.id] = { ...cur, [mode]: true };
      });
    }

    await FB.saveDocMerge(['dormCurrentStatus', this.dormId], { belongings: nextBelongings });
    this.app.closeSheet(true);
    const lbl = mode === 'clear_all' ? 'ล้างของใช้ทั้งหอแล้ว' : mode === 'all_required' ? 'ติ๊กครบของจำเป็นทั้งหอแล้ว' : 'อัปเดตของใช้ทั้งหอแล้ว';
    showUndoToast(lbl, async () => {
      await FB.saveDocMerge(['dormCurrentStatus', this.dormId], { belongings: prevBelongings });
      this.app.toast('ย้อนกลับสถานะของใช้เดิมแล้วค่ะ', 'info');
    });
  },

  openAppointmentSheet(sid) {
    const st = this.students.find(x => x.id === sid);
    if (!st) return;
    const cur = this.currentStatusDoc?.appointments?.[sid] || {};
    this.apptDraft = {
      sid,
      date: cur.date || todayISO(),
      doctor: cur.doctor || '',
      hospital: cur.hospital || (this.app.getCfg().hospitals?.[0] || '')
    };
    this.renderAppointmentSheet(st);
  },

  setApptQuickMonths(m) {
    if (!this.apptDraft) return;
    this.apptDraft.date = addMonthsISO(todayISO(), m);
    const inp = document.getElementById('dormApptDateInp');
    if (inp) inp.value = this.apptDraft.date;
  },

  renderAppointmentSheet(st) {
    const d = this.apptDraft;
    const hospitals = this.app.getCfg().hospitals || [];
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
        <div>
          <h3 class="font-display font-bold text-base text-purple-900">อัปเดตวันนัดพบแพทย์</h3>
          <p class="text-xs text-muted">${esc(st.nickname)} · ${esc(st.fullNameNoTitle)} (${esc(st.className)})</p>
        </div>
        <button onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3 overflow-y-auto flex-1 text-xs">
        <div class="space-y-1.5">
          <label class="font-bold text-ink block">1. วันที่นัดพบแพทย์</label>
          <div class="grid grid-cols-4 gap-1.5">
            ${[1, 2, 3, 6].map(m => `<button type="button" onclick="const v=window.ROLE_DORM.setApptQuickMonths(${m});" class="h-8 rounded-xl bg-[#EDE6FA] text-[#5B21B6] font-bold text-[11px] active:scale-95 transition">+${m} เดือน</button>`).join('')}
          </div>
          <input id="dormApptDateInp" type="date" value="${esc(d.date)}" onchange="window.ROLE_DORM.apptDraft.date=this.value;" class="w-full h-11 bg-[#EBF1F6] rounded-2xl px-3 text-sm outline-none font-bold" />
        </div>
        <div class="space-y-1.5">
          <label class="font-bold text-ink block">2. แพทย์ / คลินิกที่พบ</label>
          <div class="flex flex-wrap gap-1.5">
            ${DOCTOR_SPECS.map(sp => `<button type="button" onclick="window.ROLE_DORM.apptDraft.doctor='${sp}';document.getElementById('dormApptDocInp').value='${sp}';" class="px-2.5 py-1 rounded-xl border font-semibold ${d.doctor===sp?'bg-purple-700 text-white border-transparent':'bg-canvas text-ink border-line'}">${sp}</button>`).join('')}
          </div>
          <input id="dormApptDocInp" type="text" value="${esc(d.doctor)}" oninput="window.ROLE_DORM.apptDraft.doctor=this.value;" placeholder="หรือพิมพ์ระบุแพทย์/คลินิกเอง..." class="w-full h-10 bg-canvas border border-line rounded-xl px-3 text-sm outline-none" />
        </div>
        <div>
          <label class="font-bold text-ink block mb-1">3. โรงพยาบาลที่พบ (เลือกหรือพิมพ์ชื่อใหม่ได้)</label>
          <input type="text" list="dormHospitalDatalist" value="${esc(d.hospital)}" oninput="window.ROLE_DORM.apptDraft.hospital=this.value;" placeholder="เลือกหรือพิมพ์ชื่อโรงพยาบาล..." class="w-full h-11 bg-[#EBF1F6] rounded-2xl px-3.5 text-sm font-semibold text-ink outline-none" />
          <datalist id="dormHospitalDatalist">
            ${hospitals.map(h => `<option value="${esc(h)}"></option>`).join('')}
          </datalist>
        </div>
      </div>
      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb">
        <button type="button" onclick="window.ROLE_DORM.saveAppointment()" class="w-full h-12 rounded-2xl bg-[#203A3C] text-white font-bold text-sm">บันทึกวันนัดพบแพทย์</button>
      </div>
    `, false);
  },

  async saveAppointment() {
    const d = this.apptDraft;
    if (!d.date || !d.doctor.trim()) return this.app.toast('กรุณาเลือกวันที่และระบุแพทย์ที่พบค่ะ', 'error');
    const st = this.students.find(x => x.id === d.sid);
    const hospName = (d.hospital || '').trim();
    if (hospName) {
      const curHosp = this.app.getCfg().hospitals || [];
      if (!curHosp.includes(hospName)) {
        await FB.saveDocMerge(['config', 'main'], { hospitals: [...curHosp, hospName] }).catch(() => {});
      }
    }
    const apptText = `${formatThaiDate(d.date)} · ${d.doctor.trim()} · ${hospName || '-'}`;

    await FB.saveDocMerge(['dormCurrentStatus', this.dormId], {
      appointments: {
        [d.sid]: { date: d.date, doctor: d.doctor.trim(), hospital: d.hospital || '-', text: apptText, updatedAt: todayISO() }
      }
    });
    await FB.saveDocMerge(['studentMedical', this.dormId], {
      items: { [d.sid]: { appointment: apptText } }
    }).catch(() => {});
    if (this.medicalMap[d.sid]) this.medicalMap[d.sid].appointment = apptText;

    const sheetRes = await FB.updateStudentAppointmentToSheet(d.sid, apptText);
    await FB.logAudit(`อัปเดตวันนัดพบแพทย์: ${st?.nickname || d.sid} (${apptText})`);
    this.app.closeSheet(true);
    this.app.toast(sheetRes.sheetOk ? 'บันทึกวันนัดและเขียนทับลง StudentData เรียบร้อยแล้วค่ะ' : 'บันทึกวันนัดในระบบแล้วค่ะ', 'success');
  },

  /* ========================================================================
   * แท็บ 3: ทะเบียนของใช้ ค่าขนมนักเรียน (ฝาก–ถอน + Export Excel) และแจ้งซ่อมหอนอน
   * ======================================================================== */
  renderWalletTab(root) {
    const dm = getDorm(this.dormId);
    const belongings = this.currentStatusDoc?.belongings || {};
    const wallets = this.currentStatusDoc?.wallets || {};
    const repairs = this.currentStatusDoc?.repairs || [];
    const openRepairs = repairs.filter(r => r.status !== 'ซ่อมเสร็จแล้ว');

    let totalDeposit = 0, totalDebt = 0, debtCount = 0, incompleteCount = 0;
    this.students.forEach(st => {
      const bal = Number(wallets[st.id]?.balance) || 0;
      if (bal > 0) totalDeposit += bal;
      else if (bal < 0) { totalDebt += Math.abs(bal); debtCount++; }
      if (this.isBelongingsIncomplete(st, belongings[st.id])) incompleteCount++;
    });

    const q = this.walletSearch.trim().toLowerCase();
    const filteredStudents = this.students.filter(st => {
      // filter via DOM
      if (this.walletFilter === 'debt') return (Number(wallets[st.id]?.balance) || 0) < 0;
      if (this.walletFilter === 'incomplete') return this.isBelongingsIncomplete(st, belongings[st.id]);
      return true;
    });

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        <div class="bg-[#EBF1F6] p-1 rounded-2xl grid grid-cols-2 gap-1">
          <button type="button" onclick="window.ROLE_DORM.walletSubTab='belongings';window.APP.render();" class="py-2 rounded-xl font-bold transition ${this.walletSubTab==='belongings'?'bg-white text-ink shadow-2xs':'text-muted'}">ของใช้ & ค่าขนม</button>
          <button type="button" onclick="window.ROLE_DORM.walletSubTab='repairs';window.APP.render();" class="py-2 rounded-xl font-bold transition ${this.walletSubTab==='repairs'?'bg-white text-ink shadow-2xs':'text-muted'}">แจ้งซ่อมหอ (${openRepairs.length})</button>
        </div>

        ${this.walletSubTab === 'belongings' ? `
          <section class="soft-card p-4 space-y-3">
            <div class="grid grid-cols-2 gap-2.5 tnums">
              <div class="p-3 rounded-2xl bg-emerald-50/80">
                <p class="text-[11px] text-emerald-900 font-semibold">เงินฝากเด็กรวม</p>
                <p class="font-bold text-xl text-emerald-700 leading-tight mt-0.5">${totalDeposit.toLocaleString()} <span class="text-xs font-normal">฿</span></p>
              </div>
              <div class="p-3 rounded-2xl ${totalDebt > 0 ? 'bg-rose-50/90' : 'bg-[#F2F7FD]'}">
                <p class="text-[11px] ${totalDebt > 0 ? 'text-rose-900' : 'text-muted'} font-semibold">สำรองจ่าย / ค้างหอ</p>
                <p class="font-bold text-xl ${totalDebt > 0 ? 'text-rose-700' : 'text-ink'} leading-tight mt-0.5">${totalDebt.toLocaleString()} <span class="text-xs font-normal">฿</span></p>
              </div>
            </div>

            <div class="flex items-center gap-1.5">
              <button type="button" onclick="window.ROLE_DORM.openBatchBelongingsSheet()" class="flex-1 h-9 rounded-xl bg-[#EBF1F6] text-ink font-bold flex items-center justify-center gap-1 active:scale-95 transition">
                <i data-lucide="list-checks" class="w-3.5 h-3.5 text-[#3F8897]"></i> จัดการทั้งหอ
              </button>
              <select onchange="window.ROLE_DORM.walletExportPeriod=this.value;" class="h-9 bg-[#EBF1F6] rounded-xl px-2 font-semibold text-ink outline-none">
                <option value="week" ${this.walletExportPeriod==='week'?'selected':''}>สัปดาห์</option>
                <option value="month" ${this.walletExportPeriod==='month'?'selected':''}>เดือน</option>
                <option value="term" ${this.walletExportPeriod==='term'?'selected':''}>ภาคเรียน</option>
              </select>
              <button type="button" onclick="window.ROLE_DORM.exportWalletExcel()" class="h-9 px-3 rounded-xl bg-[#203A3C] text-white font-bold flex items-center gap-1 shrink-0">
                <i data-lucide="file-spreadsheet" class="w-3.5 h-3.5"></i> Excel
              </button>
            </div>

            <div class="relative">
              <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2"></i>
              <input type="text" value="${esc(this.walletSearch)}" oninput="window.ROLE_DORM.filterWalletDom(this.value)" placeholder="ค้นหาชื่อเล่นหรือห้องเรียน..." class="w-full h-10 bg-[#EBF1F6] rounded-2xl pl-10 pr-4 text-sm outline-none" />
            </div>

            <div class="flex gap-1.5 overflow-x-auto no-scrollbar">
              ${[
                ['all', `ทั้งหมด (${this.students.length})`],
                ['debt', `ค้างหอ/ติดลบ (${debtCount})`],
                ['incomplete', `ของจำเป็นไม่ครบ (${incompleteCount})`]
              ].map(([fk, flbl]) => `
                <button type="button" onclick="window.ROLE_DORM.walletFilter='${fk}';window.APP.render();" class="shrink-0 h-8 px-3 rounded-full font-bold text-[11px] transition ${this.walletFilter===fk?'bg-[#203A3C] text-white':'bg-[#EBF1F6] text-ink'}">${flbl}</button>
              `).join('')}
            </div>
          </section>

          <section class="soft-card overflow-hidden divide-y divide-line/60">
            ${filteredStudents.map(st => {
              const b = belongings[st.id] || {};
              const w = wallets[st.id] || { balance: 0, logs: [] };
              const bal = Number(w.balance) || 0;
              const pillCls = bal > 0 ? 'bg-emerald-50 text-emerald-700' : bal < 0 ? 'bg-rose-100 text-rose-800' : 'bg-[#EBF1F6] text-ink';
              const pillTxt = bal < 0 ? `${bal.toLocaleString()} ฿ · ค้างหอ` : `${bal.toLocaleString()} ฿`;

              return `
                <div data-wallet-row data-hay="${esc(`${st.nickname} ${st.fullNameNoTitle} ${st.className}`.toLowerCase())}" ${q && !`${st.nickname} ${st.fullNameNoTitle} ${st.className}`.toLowerCase().includes(q) ? 'style="display:none;"' : ''} class="p-3.5 bg-white space-y-2.5">
                  <div class="flex items-center justify-between gap-2">
                    <button type="button" onclick="window.ROLE_DORM.openWalletTxSheet('${esc(st.id)}')" class="flex items-center gap-2.5 min-w-0 text-left">
                      ${avatarHTML(st, 'sm')}
                      <div class="min-w-0">
                        <p class="font-bold text-sm text-ink truncate">${esc(st.nickname)} · ${esc(st.fullNameNoTitle)}</p>
                        <p class="text-[11px] text-muted">${esc(st.className)}</p>
                      </div>
                    </button>
                    <button type="button" onclick="window.ROLE_DORM.openWalletTxSheet('${esc(st.id)}')" class="shrink-0 h-8 px-3 rounded-full font-bold text-xs tnums flex items-center gap-1 active:scale-95 transition ${pillCls}">
                      <span>${pillTxt}</span>
                      <i data-lucide="chevron-right" class="w-3.5 h-3.5 opacity-70"></i>
                    </button>
                  </div>
                  <div class="flex flex-wrap gap-1.5">
                    ${BELONGING_KEYS.map(bk => {
                      const noMed = bk.key === 'med' && !st.hasMed;
                      const on = !noMed && Boolean(b[bk.key]);
                      return `<button type="button" ${noMed ? 'disabled' : ''} onclick="window.ROLE_DORM.toggleBelonging('${esc(st.id)}','${bk.key}')" class="px-2.5 py-1 rounded-full text-[11px] font-semibold transition ${noMed ? 'bg-[#EBF1F6]/45 text-muted/60' : on ? 'bg-emerald-600 text-white' : 'bg-[#EBF1F6] text-muted'}">${noMed ? 'ไม่มียา' : `${on ? '✓ ' : ''}${bk.label}`}</button>`;
                    }).join('')}
                  </div>
                </div>
              `;
            }).join('') || '<div class="p-8 text-center text-muted bg-white">ไม่พบรายชื่อในตัวกรองนี้</div>'}
          </section>
        ` : `
          <div class="space-y-3">
            <div class="grid grid-cols-2 gap-2">
              <button type="button" onclick="window.ROLE_DORM.openRepairSheet()" class="h-11 rounded-2xl text-white font-bold text-xs flex items-center justify-center gap-1.5" style="background:${dm.main};">
                <i data-lucide="wrench" class="w-4 h-4"></i> + แจ้งซ่อมใหม่
              </button>
              <button type="button" onclick="window.ROLE_DORM.copyRepairsSummary()" class="h-11 rounded-2xl bg-white text-ink font-bold text-xs flex items-center justify-center gap-1.5 shadow-2xs">
                <i data-lucide="copy" class="w-4 h-4 text-emerald-700"></i> คัดลอกส่งอาคาร
              </button>
            </div>
            <div class="space-y-2.5">
              ${repairs.slice().reverse().map(r => {
                const isDone = r.status === 'ซ่อมเสร็จแล้ว';
                return `
                  <div class="soft-card p-3.5 space-y-2 ${r.urgent && !isDone ? 'ring-1 ring-rose-300' : ''}">
                    <div class="flex items-start justify-between gap-2">
                      <div class="min-w-0">
                        <div class="flex items-center gap-1.5 flex-wrap">
                          <span class="px-2 py-0.5 rounded-full bg-[#EBF1F6] font-bold text-ink">${esc(r.category)}</span>
                          ${r.urgent ? '<span class="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold">ด่วน</span>' : ''}
                          <span class="text-muted">${formatThaiDate(r.date)}</span>
                        </div>
                        <p class="font-bold text-sm text-ink mt-1">${esc(r.detail)}</p>
                        <p class="text-[11px] text-muted">ผู้แจ้ง: ${esc(r.reporter || '-')}</p>
                      </div>
                      <span class="px-2.5 py-0.5 rounded-full text-[10.5px] font-bold shrink-0 ${isDone ? 'bg-emerald-50 text-emerald-700' : r.status==='กำลังดำเนินการ' ? 'bg-amber-50 text-amber-800' : 'bg-rose-50 text-rose-700'}">${esc(r.status)}</span>
                    </div>
                    <div class="grid grid-cols-3 gap-1.5">
                      ${['รอซ่อม','กำลังดำเนินการ','ซ่อมเสร็จแล้ว'].map(stLbl => `
                        <button type="button" onclick="window.ROLE_DORM.updateRepairStatus('${esc(r.id)}','${stLbl}')" class="h-8 rounded-xl font-bold text-[11px] ${r.status===stLbl ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}">${stLbl}</button>
                      `).join('')}
                    </div>
                  </div>
                `;
              }).join('') || '<div class="soft-card p-8 text-center text-muted">ยังไม่มีรายการแจ้งซ่อม</div>'}
            </div>
          </div>
        `}
      </div>
    `;
  },

  async toggleBelonging(sid, bKey) {
    const cur = this.currentStatusDoc?.belongings?.[sid]?.[bKey] || false;
    await FB.saveDocMerge(['dormCurrentStatus', this.dormId], {
      belongings: { [sid]: { [bKey]: !cur } }
    });
  },

  openWalletTxSheet(sid) {
    const st = this.students.find(x => x.id === sid);
    if (!st) return;
    this.walletTxDraft = { sid, type: 'OUT', amount: '', note: '' };
    this.renderWalletTxSheet(st);
  },

  fillRepayFull(sid, debtAmt) {
    this.walletTxDraft = { sid, type: 'IN', amount: String(debtAmt), note: 'ผู้ปกครองคืนเงินยืม' };
    this.renderWalletTxSheet(this.students.find(x => x.id === sid));
  },

  renderWalletTxSheet(st) {
    const d = this.walletTxDraft;
    const w = this.currentStatusDoc?.wallets?.[st.id] || { balance: 0, logs: [] };
    const bal = Number(w.balance) || 0;
    const logs = Array.isArray(w.logs) ? w.logs.slice().reverse() : [];

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div>
          <h3 class="font-bold text-base text-ink">บัญชีค่าขนม · ${esc(st.nickname)}</h3>
          <p class="text-xs text-muted tnums">${bal < 0 ? `ยอดค้างหอ (สำรองจ่าย): <b class="text-rose-700">${bal.toLocaleString()} บาท</b>` : `คงเหลือปัจจุบัน: <b class="text-emerald-700">${bal.toLocaleString()} บาท</b>`}</p>
        </div>
        <button type="button" onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3.5 overflow-y-auto flex-1 text-xs sheet-safe-pb">
        ${bal < 0 ? `
          <button type="button" onclick="window.ROLE_DORM.fillRepayFull('${esc(st.id)}', ${Math.abs(bal)})" class="w-full h-10 rounded-2xl bg-emerald-50 text-emerald-800 font-bold flex items-center justify-center gap-1.5 active:scale-[0.98] transition">
            <i data-lucide="check-circle-2" class="w-4 h-4"></i> รับคืนครบ ${Math.abs(bal).toLocaleString()} ฿ (กรอกอัตโนมัติ)
          </button>
        ` : ''}

        <div class="grid grid-cols-2 gap-2">
          <button type="button" onclick="window.ROLE_DORM.walletTxDraft.type='IN';window.ROLE_DORM.renderWalletTxSheet(window.ROLE_DORM.students.find(x=>x.id==='${esc(st.id)}'));" class="h-10 rounded-xl font-bold ${d.type==='IN'?'bg-emerald-600 text-white':'bg-[#EBF1F6] text-ink'}">ฝาก</button>
          <button type="button" onclick="window.ROLE_DORM.walletTxDraft.type='OUT';window.ROLE_DORM.renderWalletTxSheet(window.ROLE_DORM.students.find(x=>x.id==='${esc(st.id)}'));" class="h-10 rounded-xl font-bold ${d.type==='OUT'?'bg-rose-600 text-white':'bg-[#EBF1F6] text-ink'}">ถอน</button>
        </div>

        <div class="flex gap-1.5">
          ${[20, 50, 100, 200].map(v => `
            <button type="button" onclick="window.ROLE_DORM.walletTxDraft.amount='${v}';const inp=document.getElementById('walletAmtInp');if(inp)inp.value='${v}';" class="flex-1 h-8 rounded-xl bg-[#EBF1F6] text-ink font-bold tnums">${v} ฿</button>
          `).join('')}
        </div>

        <div class="grid grid-cols-2 gap-2">
          <div><label class="text-muted block mb-1">จำนวนเงิน (บาท)</label><input id="walletAmtInp" type="number" min="1" inputmode="numeric" value="${esc(d.amount)}" oninput="window.ROLE_DORM.walletTxDraft.amount=this.value;" placeholder="0" class="w-full h-11 bg-[#EBF1F6] rounded-2xl px-3 text-base font-bold outline-none tnums" /></div>
          <div><label class="text-muted block mb-1">หมายเหตุ</label><input type="text" value="${esc(d.note)}" oninput="window.ROLE_DORM.walletTxDraft.note=this.value;" placeholder="เช่น ซื้อขนม / ยืมเงินหอ" class="w-full h-11 bg-[#EBF1F6] rounded-2xl px-3 text-sm outline-none" /></div>
        </div>
        <button type="button" onclick="window.ROLE_DORM.saveWalletTx()" class="w-full h-11 rounded-2xl bg-[#203A3C] text-white font-bold text-sm">บันทึกรายการ${d.type==='IN'?'ฝากเงิน':'ถอนเงิน'}</button>

        <div class="pt-2 border-t border-line/70 space-y-2">
          <div class="flex items-center justify-between">
            <p class="font-bold text-sm text-ink">ประวัติล่าสุด (${logs.length})</p>
            <button type="button" onclick="window.ROLE_DORM.copyStudentWalletLine('${esc(st.id)}')" class="px-3 py-1 rounded-full bg-emerald-50 text-emerald-800 font-bold">แจ้งผู้ปกครอง</button>
          </div>
          ${logs.slice(0, 15).map(l => `
            <div class="p-2.5 rounded-2xl bg-[#F2F7FD] flex items-center justify-between gap-2">
              <div class="min-w-0">
                <p class="font-semibold text-ink truncate">${esc(l.note || (l.type==='IN'?'ฝากเงิน':'ถอนเงิน'))}</p>
                <p class="text-[10.5px] text-muted">${formatThaiDate(l.date)} · ${esc(l.by || '-')}</p>
              </div>
              <b class="${l.type==='IN'?'text-emerald-700':'text-rose-700'} shrink-0 tnums">${l.type==='IN'?'+':'-'}${(Number(l.amount)||0).toLocaleString()} ฿</b>
            </div>
          `).join('') || '<p class="text-center text-muted py-3">ยังไม่มีประวัติฝาก–ถอน</p>'}
        </div>
      </div>
    `, false);
  },

  async saveWalletTx() {
    const d = this.walletTxDraft;
    const amt = Number(d.amount);
    if (isNaN(amt) || amt <= 0) return this.app.toast('กรุณากรอกจำนวนเงินให้ถูกต้องค่ะ', 'error');
    const curW = this.currentStatusDoc?.wallets?.[d.sid] || { balance: 0, logs: [] };
    const nextBal = d.type === 'IN' ? (Number(curW.balance) || 0) + amt : (Number(curW.balance) || 0) - amt;
    const nextLogs = [...(curW.logs || []), {
      id: 'tx_' + Date.now(), date: todayISO(), type: d.type, amount: amt,
      note: d.note.trim() || (d.type === 'IN' ? 'ฝากเงิน' : (nextBal < 0 ? 'ยืมเงินหอ' : 'ถอนใช้')),
      by: this.app.profile?.name || 'ครูหอนอน'
    }].slice(-120);

    await FB.saveDocMerge(['dormCurrentStatus', this.dormId], {
      wallets: { [d.sid]: { balance: nextBal, logs: nextLogs } }
    });
    this.app.closeSheet(true);
    this.app.toast(`บันทึก${d.type==='IN'?'ฝากเงิน':'ถอนเงิน'} ${amt.toLocaleString()} บาท เรียบร้อยแล้วค่ะ`, 'success');
  },

  copyStudentWalletLine(sid) {
    const st = this.students.find(x => x.id === sid);
    if (!st) return;
    const dm = getDorm(this.dormId);
    const w = this.currentStatusDoc?.wallets?.[sid] || { balance: 0, logs: [] };
    const bal = Number(w.balance) || 0;
    const logs = (w.logs || []).slice(-5);
    const particle = this.app.profile?.particle || 'ค่ะ';
    const balLine = bal < 0
      ? `มียอดสำรองจ่ายจากหอนอน (ค้างชำระ) จำนวน ${Math.abs(bal).toLocaleString()} บาท`
      : `ยอดเงินคงเหลือปัจจุบัน: ${bal.toLocaleString()} บาท`;

    const lines = [
      `เรียนผู้ปกครองของ ${st.fullName || st.fullNameNoTitle} (${st.nickname})`,
      '',
      `หอนอน ${dm.full} ขออนุญาตแจ้งสรุปยอดเงินค่าขนมประจำวันที่ ${formatThaiDate(todayISO())}`,
      balLine,
      ''
    ];
    if (logs.length) {
      lines.push('รายการล่าสุด:');
      logs.forEach(l => lines.push(`• ${formatThaiDate(l.date)} ${l.type==='IN'?'ฝาก +':'ถอน -'}${Number(l.amount).toLocaleString()} บาท (${l.note || '-'})`));
      lines.push('');
    }
    lines.push(`ขอบคุณ${particle} 🙏🏻`);
    this.app.copyText(lines.join('\n'));
  },

  exportWalletExcel() {
    if (!window.XLSX) return this.app.toast('กำลังโหลดตัวสร้างไฟล์ Excel กรุณาลองอีกครั้งค่ะ', 'error');
    const dm = getDorm(this.dormId);
    const wallets = this.currentStatusDoc?.wallets || {};
    const today = todayISO();
    const daysBack = this.walletExportPeriod === 'week' ? 7 : this.walletExportPeriod === 'month' ? 31 : 180;
    const cutoffISO = addDaysISO(today, -daysBack);
    const periodLbl = this.walletExportPeriod === 'week' ? 'รายสัปดาห์' : this.walletExportPeriod === 'month' ? 'รายเดือน' : 'รายภาคเรียน';

    const summaryRows = [['ที่', 'ชื่อ–สกุล', 'ชื่อเล่น', 'ห้องเรียน', 'ฝากเข้าช่วงนี้ (บาท)', 'ถอนใช้ช่วงนี้ (บาท)', 'ยอดคงเหลือปัจจุบัน (บาท)']];
    const logRows = [['วันที่', 'ชื่อ–สกุล', 'ชื่อเล่น', 'ประเภท', 'จำนวนเงิน (บาท)', 'หมายเหตุ', 'ผู้บันทึก']];

    this.students.forEach((st, i) => {
      const w = wallets[st.id] || { balance: 0, logs: [] };
      const periodLogs = (w.logs || []).filter(l => (l.date || '') >= cutoffISO);
      const sumIn = periodLogs.filter(l => l.type === 'IN').reduce((s, l) => s + (Number(l.amount) || 0), 0);
      const sumOut = periodLogs.filter(l => l.type === 'OUT').reduce((s, l) => s + (Number(l.amount) || 0), 0);
      summaryRows.push([i + 1, st.fullNameNoTitle || st.fullName, st.nickname, st.className, sumIn, sumOut, Number(w.balance) || 0]);
      periodLogs.forEach(l => {
        logRows.push([formatThaiDate(l.date), st.fullNameNoTitle || st.fullName, st.nickname, l.type === 'IN' ? 'ฝากเข้า' : 'ถอนใช้', Number(l.amount) || 0, l.note || '-', l.by || '-']);
      });
    });

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryRows), `สรุปยอด_${periodLbl}`);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(logRows), 'ประวัติฝากถอน');
    XLSX.writeFile(wb, `บัญชีค่าขนม_${dm.sheetKey}_${this.walletExportPeriod}_${today}.xlsx`);
    this.app.toast(`ส่งออกบัญชีค่าขนม (${periodLbl}) เรียบร้อยแล้วค่ะ`, 'success');
  },

  openRepairSheet() {
    this.repairDraft = { category: REPAIR_CATS[0], detail: '', urgent: false };
    this.renderRepairSheet();
  },

  renderRepairSheet() {
    const d = this.repairDraft;
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
        <h3 class="font-display font-bold text-base text-ink">แจ้งซ่อมอาคารหอนอน</h3>
        <button onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3 text-xs">
        <div class="space-y-1.5">
          <label class="font-bold text-ink block">หมวดหมู่</label>
          <div class="flex flex-wrap gap-1.5">
            ${REPAIR_CATS.map(c => `<button type="button" onclick="window.ROLE_DORM.repairDraft.category='${c}';window.ROLE_DORM.renderRepairSheet();" class="px-2.5 py-1.5 rounded-xl font-semibold border ${d.category===c?'bg-brand text-white border-transparent':'bg-canvas text-ink border-line'}">${c}</button>`).join('')}
          </div>
        </div>
        <div>
          <label class="font-bold text-ink block mb-1">รายละเอียดจุดที่ชำรุด</label>
          <textarea rows="2" oninput="window.ROLE_DORM.repairDraft.detail=this.value;" placeholder="เช่น หลอดไฟห้องน้ำชั้น 2 ขาด, ก๊อกน้ำอ่างล้างหน้ารั่ว..." class="w-full bg-canvas border border-line rounded-2xl p-3 text-sm outline-none">${esc(d.detail)}</textarea>
        </div>
        <label class="flex items-center justify-between p-3 rounded-2xl bg-rose-50/70 border border-rose-200 font-semibold text-rose-900">
          <span>เร่งด่วน (กระทบความปลอดภัยนักเรียน)</span>
          <input type="checkbox" ${d.urgent?'checked':''} onchange="window.ROLE_DORM.repairDraft.urgent=this.checked;" class="w-5 h-5 accent-rose-600" />
        </label>
      </div>
      <div class="p-4 bg-white border-t border-line sheet-safe-pb">
        <button onclick="window.ROLE_DORM.saveRepair()" class="w-full h-12 rounded-2xl bg-brand text-white font-display font-bold text-sm">บันทึกรายการแจ้งซ่อม</button>
      </div>
    `, false);
  },

  async saveRepair() {
    const d = this.repairDraft;
    if (!d.detail.trim()) return this.app.toast('กรุณากรอกรายละเอียดจุดที่ชำรุดค่ะ', 'error');
    const cur = [...(this.currentStatusDoc?.repairs || [])];
    cur.push({
      id: 'rep_' + Date.now(), date: todayISO(), category: d.category,
      detail: d.detail.trim(), urgent: Boolean(d.urgent),
      status: 'รอซ่อม', reporter: this.app.profile?.name || 'ครูหอนอน'
    });
    await FB.saveDocMerge(['dormCurrentStatus', this.dormId], { repairs: cur.slice(-50) });
    this.app.closeSheet(true);
    this.app.toast('บันทึกรายการแจ้งซ่อมเรียบร้อยแล้วค่ะ', 'success');
  },

  async updateRepairStatus(repId, nextStatus) {
    const next = (this.currentStatusDoc?.repairs || []).map(r => r.id === repId ? { ...r, status: nextStatus } : r);
    await FB.saveDocMerge(['dormCurrentStatus', this.dormId], { repairs: next });
    this.app.toast(`อัปเดตสถานะเป็น "${nextStatus}" แล้วค่ะ`, 'success');
  },

  copyRepairsSummary() {
    const dm = getDorm(this.dormId);
    const open = (this.currentStatusDoc?.repairs || []).filter(r => r.status !== 'ซ่อมเสร็จแล้ว');
    const particle = this.app.profile?.particle || 'ค่ะ';
    const lines = [
      `เรียนผู้บริหาร และฝ่ายอาคารสถานที่`,
      '',
      `หอนอน ${dm.full} ขออนุญาตแจ้งรายการซ่อมบำรุงอาคารหอนอน`,
      `วันที่ ${formatThaiDate(todayISO(), true)} (จำนวน ${open.length} รายการ)`,
      ''
    ];
    if (open.length) {
      open.forEach((r, i) => lines.push(`${i + 1}. [${r.category}] ${r.detail}${r.urgent ? ' (ด่วน)' : ''} — สถานะ: ${r.status}`));
    } else {
      lines.push(`ไม่มีรายการแจ้งซ่อมค้างอยู่${particle}`);
    }
    lines.push('', `ขอบคุณ${particle} 🙏🏻`);
    this.app.copyText(lines.join('\n'));
  },

  /* ========================================================================
   * แท็บ 4: ภาพรายงานส่ง LINE (แยกช่วงเช้า / ช่วงเย็น + ล็อกจนกว่าจะยืนยันยอด)
   * ======================================================================== */
  renderReportTab(root) {
    const dm = getDorm(this.dormId);
    const isMorning = this.reportPeriod === 'morning';
    const isConfirmed = isMorning ? Boolean(this.draftPub?.confirmedMorning) : Boolean(this.draftPub?.confirmedEvening);

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        <div class="bg-[#EBF1F6] p-1 rounded-2xl grid grid-cols-2 gap-1">
          <button onclick="window.ROLE_DORM.reportPeriod='morning';window.APP.render();" class="py-2 rounded-xl font-bold transition ${isMorning?'bg-white text-ink shadow-2xs':'text-muted'}">รอบเช้า</button>
          <button onclick="window.ROLE_DORM.reportPeriod='evening';window.APP.render();" class="py-2 rounded-xl font-bold transition ${!isMorning?'bg-white text-ink shadow-2xs':'text-muted'}">รอบเย็น</button>
        </div>

        ${!isConfirmed ? `
          <section class="soft-card p-4 bg-amber-50/80 flex items-center justify-between gap-3 text-amber-950">
            <p class="font-semibold">ยังไม่ได้ยืนยันยอด${isMorning ? 'รอบเช้า' : 'รอบเย็น'}</p>
            <button onclick="window.ROLE_DORM.tab='daily';window.ROLE_DORM.openWizard('${isMorning?'morning':'evening'}', 3);" class="shrink-0 h-9 px-3.5 rounded-xl bg-[#203A3C] text-white font-bold text-xs">ไปยืนยันยอด</button>
          </section>
        ` : ''}

        <section class="soft-card p-4 space-y-3">
          <div>
            <h2 class="font-bold text-base text-ink">ภาพรายงาน${isMorning ? 'รอบเช้า' : 'รอบเย็น'}ส่ง LINE</h2>
            <p class="text-muted">หอ${dm.full} · ${formatThaiDate(this.dateISO, true)}</p>
          </div>
          <div class="rounded-2xl overflow-hidden bg-[#F2F7FD]">${this.buildDormReportCardHTML()}</div>
          <button onclick="window.ROLE_DORM.downloadReportPng()" ${isConfirmed ? '' : 'disabled'} class="w-full h-11 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 transition ${isConfirmed ? 'bg-[#203A3C] text-white active:scale-[0.98]' : 'bg-[#EBF1F6] text-muted cursor-not-allowed'}">
            <i data-lucide="${isConfirmed ? 'download' : 'lock'}" class="w-4 h-4"></i> <span>${isConfirmed ? 'บันทึกภาพส่ง LINE' : 'ยืนยันยอดก่อนบันทึกภาพ'}</span>
          </button>
        </section>
      </div>
    `;
  },

  buildDormReportCardHTML() {
    const dm = getDorm(this.dormId);
    const cfg = this.app.getCfg();
    const isMorning = this.reportPeriod === 'morning';
    const stMap = isMorning
      ? (this.draftPub.morningSnapshot?.statuses || this.draftPub.statuses)
      : (this.draftPub.eveningSnapshot?.statuses || this.draftPub.statuses);
    const counts = isMorning
      ? this.getMorningCounts()
      : this.getEveningCounts();
    const tempMap = isMorning ? this.draftPub.morningTemps : this.draftPub.eveningTemps;
    const feverTh = Number(cfg.feverThreshold) || 37.5;
    const feverCnt = this.students.filter(st => !isNaN(parseFloat(tempMap?.[st.id])) && parseFloat(tempMap[st.id]) >= feverTh).length;
    const team = resolveActiveDormTeam(this.app.roster, this.dormId, this.dateISO, nowHHMM(), cfg.sundayShiftTime);
    const specialList = this.students.filter(st => {
      const s = stMap[st.id] || 'IN_SCHOOL';
      const t = parseFloat(tempMap?.[st.id]);
      return s !== 'IN_SCHOOL' || (!isNaN(t) && t >= feverTh);
    });
    const inOutLogs = Array.isArray(this.draftPub?.inOutLogs) ? this.draftPub.inOutLogs : [];
    const inCnt = inOutLogs.filter(x => x.action === 'IN').length;
    const outCnt = inOutLogs.filter(x => x.action === 'OUT').length;

    return `
      <div style="font-family:'Google Sans','Sarabun',sans-serif;background:#fff;color:#203A3C;width:100%;box-sizing:border-box;">
        <div style="background:linear-gradient(145deg,${dm.main},${dm.dark});color:#fff;padding:16px 18px;">
          <div style="font-size:11px;line-height:1.5;opacity:.9;">รายงานยอด${isMorning ? 'รอบเช้า' : 'รอบเย็น'} · ${esc(cfg.schoolName)}</div>
          <div style="font-family:'Playpen Sans Thai',sans-serif;font-size:19px;font-weight:700;line-height:1.45;margin-top:4px;">หอ${dm.full}</div>
          <div style="font-size:12px;line-height:1.5;opacity:.92;margin-top:4px;">${formatThaiDate(this.dateISO, true)}</div>
        </div>
        <div style="padding:14px 18px;display:flex;flex-direction:column;gap:10px;font-size:12px;">
          <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;text-align:center;">
            <div style="background:#F7F6F2;border-radius:10px;padding:8px 4px;"><b style="font-size:17px;color:${dm.main};">${counts.inSchool}</b><div style="font-size:10px;color:#647082;">อยู่ รร.</div></div>
            <div style="background:#F7F6F2;border-radius:10px;padding:8px 4px;"><b style="font-size:17px;color:#B84343;">${feverCnt}</b><div style="font-size:10px;color:#647082;">มีไข้</div></div>
            <div style="background:#F7F6F2;border-radius:10px;padding:8px 4px;"><b style="font-size:17px;color:#C86A2B;">${counts.sick+counts.hospital}</b><div style="font-size:10px;color:#647082;">พยบ./รพ.</div></div>
            <div style="background:#F7F6F2;border-radius:10px;padding:8px 4px;"><b style="font-size:17px;color:#647082;">${counts.atHome}</b><div style="font-size:10px;color:#647082;">กลับบ้าน</div></div>
          </div>
          ${specialList.length ? `
            <div style="background:#F7F6F2;border-radius:12px;padding:10px 12px;">
              <div style="font-weight:700;margin-bottom:4px;">รายการติดตาม (${specialList.length} คน)</div>
              ${specialList.slice(0, 12).map(st => {
                const s = stMap[st.id] || 'IN_SCHOOL';
                const t = tempMap?.[st.id];
                const lbl = s === 'AT_HOME' ? 'กลับบ้าน' : s === 'HOSPITAL' ? 'ส่งต่อ รพ.' : s === 'INFIRMARY' ? 'เรือนพยบ.' : `ไข้ ${t}°C`;
                return `<div>• ${esc(st.nickname)} (${esc(st.className)}) — <b>${lbl}</b></div>`;
              }).join('')}
            </div>
          ` : ''}
          ${!isMorning && inOutLogs.length ? `<div style="background:#E6F1F4;border-radius:10px;padding:7px 10px;font-size:11px;color:#203A3C;font-weight:600;">เคลื่อนไหวระหว่างวัน: รับเข้าหอ ${inCnt} · ส่งกลับบ้าน ${outCnt}</div>` : ''}
          <div style="border-top:1px solid #DCE7F0;padding-top:8px;font-size:11px;color:#5E7275;line-height:1.5;">
            <div style="font-weight:700;color:#203A3C;margin-bottom:2px;">ครูเวร${esc(team.teamNo)}</div>
            ${(team.namesText || '-').split(/[,·\n]+/).map(n => n.trim()).filter(Boolean).map(n => `<div>${esc(n)}</div>`).join('') || '<div>-</div>'}
          </div>
        </div>
      </div>
    `;
  },

  async downloadReportPng() {
    const isMorning = this.reportPeriod === 'morning';
    const isConfirmed = isMorning ? Boolean(this.draftPub?.confirmedMorning) : Boolean(this.draftPub?.confirmedEvening);
    if (!isConfirmed) return this.app.toast('กรุณากดยืนยันยอดก่อนบันทึกภาพส่ง LINE ค่ะ', 'error');
    this.app.showLoadingOverlay?.('กำลังสร้างภาพส่ง LINE', 'กรุณารอสักครู่...');
    try {
      await exportCardAsPng(this.buildDormReportCardHTML(), `รายงานหอ_${this.dormId}_${this.reportPeriod}_${this.dateISO}.png`, (m, t) => this.app.toast(m, t));
      if (isMorning) this.reReportNotice.morning = false;
      else this.reReportNotice.evening = false;
    } finally {
      this.app.hideLoadingOverlay?.();
    }
  }
};
