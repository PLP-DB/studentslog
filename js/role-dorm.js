/**
 * js/role-dorm.js (v4.9.26 — Animated Weather Hero Icons + Thai Waterlily Native UI)
 * หน้างานจริงของ ครูหอนอน (รองรับครูนอนหอแทน)
 * - Midnight Auto-Lock (00:00 น.): แก้ไขได้เฉพาะวันนี้ (ยกเว้น Admin / ปลดล็อก)
 * - Anti-Flicker: scheduleRender() Coalescing, Delayed Skeleton 180ms, Inline Weather SVG
 * - Hero Card โฉมใหม่: แคปซูล [🌅 เช้า | ☀️ | 🌙], Post-Action ปุ่มส่ง LINE, เตือนเลยเวลาในปุ่มหลัก
 * - ขั้น 2 ไร้ช่องว่างตอนพับ + ช่องอาการ Auto-grow Textarea + Friction Rescue + ซ่อนชิปที่เป็น 0
 * - สมุดรวมบัตรประชาชน 4 สถานะ (idCardBookLogs) + Pre-entry ATK (ล็อกช่องรับเข้า)
 */
import { FB } from './firebase-core.js?v=4.9.14';
import { where } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import {
  DORMS, FEVER_CARE_ACTIONS, FEVER_DANGER_SIGNS, DEFAULT_SYMPTOMS,
  esc, getDorm, todayISO, nowHHMM, addDaysISO, addMinutesHHMM, daysBetweenISO,
  isWeekendISO, formatThaiDate, formatThaiDateBE, getWeekId, calcSleepHours, minSleepByAge, calcParacetamolDose,
  avatarHTML, resolveActiveDormTeam, exportCardAsPng, parseKnownMultiSelect,
  updateDailySummaryDorm, updateMonthlyRollupDay, sortStudentsMap,
  showUndoToast, openEmergencyCardSheet,
  isSubDormActive, THAI_WEEKDAYS_SHORT, DOCTOR_SPECS, getWeekDatesISO, isRealAllergy, addMonthsISO, weekSwipeAttrs,
  normalizeCaseStatus, isDateLocked, renderReadOnlyBannerHTML, formatStudentLabel, formatStudentNameHTML,
  getAutoReportPeriodLabel, getSurveillanceConfig, openThaiDatePicker, openThaiTimePicker, renderSkeletonListHTML,
  plpAutoGrow, renderSearchBoxHTML, renderWeekDayRingHTML
} from './shared-utils.js?v=4.9.14';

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
const PICKUP_RELATIONS = ['พ่อ', 'แม่', 'ญาติ', 'อื่นๆ'];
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

const WEATHER_SVGS = {
  morning: `<svg class="w-28 h-28 drop-shadow-sm plp-weather-svg overflow-visible" viewBox="0 0 120 120" fill="none" aria-hidden="true">
    <g class="plp-w-morning-sun">
      <g class="plp-w-sun-rays" stroke="#F59E0B" stroke-width="4.5" stroke-linecap="round">
        <line x1="74" y1="16" x2="74" y2="25"/>
        <line x1="104" y1="46" x2="112" y2="46"/>
        <line x1="95" y1="25" x2="101" y2="19"/>
        <line x1="53" y1="25" x2="47" y2="19"/>
        <line x1="95" y1="67" x2="101" y2="73"/>
      </g>
      <circle class="plp-w-sun-core" cx="74" cy="46" r="21" fill="url(#plpSunGrad)"/>
    </g>
    <path class="plp-w-cloud" d="M22 86C14.8 86 9 80.2 9 73C9 66.5 13.8 61.1 20.1 60.2C22.4 49.8 31.7 42 42.8 42C55.6 42 66 52.4 66 65.2C66 65.6 66 66 65.9 66.4C71.7 67.3 76 72.3 76 78.3C76 82.6 72.5 86 68.2 86H22Z" fill="#FFFFFF" opacity="0.96"/>
    <defs>
      <linearGradient id="plpSunGrad" x1="58" y1="28" x2="92" y2="66" gradientUnits="userSpaceOnUse">
        <stop stop-color="#FDE047"/>
        <stop offset="1" stop-color="#F59E0B"/>
      </linearGradient>
    </defs>
  </svg>`,
  noon: `<svg class="w-28 h-28 drop-shadow-sm plp-weather-svg overflow-visible" viewBox="0 0 120 120" fill="none" aria-hidden="true">
    <g class="plp-w-noon-rays" stroke="#F97316" stroke-width="5" stroke-linecap="round" opacity="0.9">
      <line x1="64" y1="14" x2="64" y2="25"/>
      <line x1="64" y1="95" x2="64" y2="106"/>
      <line x1="18" y1="60" x2="29" y2="60"/>
      <line x1="99" y1="60" x2="110" y2="60"/>
      <line x1="31" y1="27" x2="39" y2="35"/>
      <line x1="89" y1="85" x2="97" y2="93"/>
      <line x1="97" y1="27" x2="89" y2="35"/>
      <line x1="39" y1="85" x2="31" y2="93"/>
    </g>
    <circle class="plp-w-noon-core" cx="64" cy="60" r="26" fill="url(#plpNoonGrad)"/>
    <defs>
      <linearGradient id="plpNoonGrad" x1="42" y1="36" x2="86" y2="86" gradientUnits="userSpaceOnUse">
        <stop stop-color="#FEF08A"/>
        <stop offset="1" stop-color="#F97316"/>
      </linearGradient>
    </defs>
  </svg>`,
  evening: `<svg class="w-28 h-28 drop-shadow-sm plp-weather-svg overflow-visible" viewBox="0 0 120 120" fill="none" aria-hidden="true">
    <path class="plp-w-moon" d="M84 74C70 77 56 68 53 54C50 42 56 30 66 24C49 23 34 36 33 54C32 72 46 87 64 88C75 89 85 83 91 74C88.7 74.4 86.3 74.4 84 74Z" fill="url(#plpMoonGrad)"/>
    <circle class="plp-w-star plp-w-star-1" cx="84" cy="34" r="3.5" fill="#FEF08A"/>
    <circle class="plp-w-star plp-w-star-2" cx="96" cy="48" r="2.5" fill="#FFFFFF" opacity="0.9"/>
    <circle class="plp-w-star plp-w-star-3" cx="72" cy="48" r="2" fill="#FFFFFF" opacity="0.85"/>
    <defs>
      <linearGradient id="plpMoonGrad" x1="40" y1="26" x2="84" y2="86" gradientUnits="userSpaceOnUse">
        <stop stop-color="#FEF9C3"/>
        <stop offset="1" stop-color="#FACC15"/>
      </linearGradient>
    </defs>
  </svg>`
};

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
  weekStatusMap: {},
  _loadedWeekKey: '',
  reportPeriod: 'morning', // 'morning' | 'evening'
  walletSubTab: 'belongings', // 'belongings' | 'repairs'
  walletSearch: '',
  walletFilter: 'all',
  walletExportPeriod: 'month',
  walletTxDraft: null,
  apptDraft: null,
  repairDraft: null,
  idBookDraft: null,
  search: '',
  eveningSearch: '',
  inOutSearch: '',
  handoverOpen: true,
  expandedSleepMap: {},
  expandedNoteMap: {},
  _loadingDaily: false,
  _showSkeleton: false,
  _skelTimer: null,
  _wizardAnimDir: '',

  dailyUnsubs: [],

  students: [],
  medicalMap: {},
  currentStatusDoc: null,
  currentStatusLoaded: false,

  pubDoc: null,
  privDoc: null,
  yesterdayPubDoc: null,
  yesterdayPrivDoc: null,
  sportDoc: null,
  dutyDoc: null,
  sleepDoc: null,
  idCardBookDoc: null,
  infirmaryAlerts: [],

  draftPub: null,
  draftPriv: null,
  dirty: false,
  inOutDraft: null,
  baselineDraft: null,
  reReportNotice: { morning: false, evening: false },
  _reReportTimer: null,

  getDormActorDisplay() {
    const p = this.app?.profile || {};
    const name = String(p.name || p.email || 'ครูหอนอน').trim();
    const sub = isSubDormActive(p.subDorm, this.dateISO) && p.subDorm.dormId === this.dormId ? p.subDorm : null;
    if (sub) {
      return sub.replacingName ? `${name} (แทน ${sub.replacingName})` : `${name} (นอนหอแทน)`;
    }
    return name;
  },

  getAutoPeriodNow() {
    const hh = nowHHMM();
    if (hh <= '08:30') return 'morning';
    if (hh < '15:00') return 'noon';
    return 'evening';
  },

  mount(app, dormId) {
    this.app = app;
    this.dormId = dormId || 'chai1';
    this.dateISO = todayISO();
    this.tab = 'daily';
    this.period = this.getAutoPeriodNow();
    this.dailyView = 'home';
    this.morningStep = 1;
    this.morningShowStatusList = false;
    this.eveningStep = 1;
    this.eveningShowStatus = false;
    this.morningFilter = 'all';
    this.eveningFilter = 'all';
    this.expandedSleepMap = {};
    this.expandedNoteMap = {};
    this.weekStatusMap = {};
    this._loadedWeekKey = '';
    this._wizardAnimDir = '';
    this.dirty = false;
    this.loadStaticDormData();
    this.subscribeDailyData();
  },

  clearDailyListeners() {
    this.dailyUnsubs.forEach(fn => { try { fn(); } catch (_) {} });
    this.dailyUnsubs = [];
    if (this._skelTimer) { clearTimeout(this._skelTimer); this._skelTimer = null; }
  },

  loadStaticDormData() {
    this.app.clearRoleListeners();
    this.clearDailyListeners();
    const dId = this.dormId;
    const syncVer = this.app.syncMeta?.lastStudentSyncIso || '';

    FB.getStudentsBucketCached(dId, syncVer).then((data) => {
      this.students = sortStudentsMap(data?.items);
      this.ensureDrafts();
      this.app.scheduleRender();
    }).catch(() => {});

    FB.getDocOnce(['studentMedical', dId]).then((data) => {
      this.medicalMap = data?.items || {};
      this.app.scheduleRender();
    }).catch(() => {});

    this.app.addRoleUnsub(FB.watchDoc(['dormCurrentStatus', dId], (data) => {
      this.currentStatusDoc = data;
      this.currentStatusLoaded = true;
      if (!this.dirty && !this.pubDoc) this.resetDraftsFromDocs();
      this.app.scheduleRender();
    }));
  },

  subscribeDailyData() {
    this.clearDailyListeners();
    this._loadingDaily = true;
    this._showSkeleton = false;
    this.idCardBookDoc = null;
    this.expandedSleepMap = {};
    this.expandedNoteMap = {};

    // Delayed Skeleton 180ms: ถ้าข้อมูลมาจากแคชไวกว่า 180ms จะไม่วาด Skeleton ให้กะพริบ
    this._skelTimer = setTimeout(() => {
      if (this._loadingDaily) {
        this._showSkeleton = true;
        this.app.scheduleRender();
      }
    }, 180);

    const markLoaded = () => {
      this._loadingDaily = false;
      this._showSkeleton = false;
      if (this._skelTimer) { clearTimeout(this._skelTimer); this._skelTimer = null; }
    };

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

    this.yesterdayPubDoc = null;
    this.yesterdayPrivDoc = null;
    Promise.all([
      FB.getDocOnce(['dailyDormPublic', yestKey]).catch(() => null),
      FB.getDocOnce(['dailyDormPrivate', yestKey]).catch(() => null)
    ]).then(([yPub, yPriv]) => {
      this.yesterdayPubDoc = yPub || null;
      this.yesterdayPrivDoc = yPriv || null;
      this.app.scheduleRender();
    });

    addDaily(FB.watchDoc(['dailyDormPublic', dateKey], (data) => {
      this.pubDoc = data;
      markLoaded();
      if (!this.dirty) this.resetDraftsFromDocs();
      this.app.scheduleRender();
    }));

    addDaily(FB.watchDoc(['dailyDormPrivate', dateKey], (data) => {
      this.privDoc = data;
      markLoaded();
      if (!this.dirty) this.resetDraftsFromDocs();
      this.app.scheduleRender();
    }));

    addDaily(FB.watchDoc(['dailySport', this.dateISO], (data) => {
      this.sportDoc = data;
      this.app.scheduleRender();
    }));

    addDaily(FB.watchDoc(['dailyDuty', this.dateISO], (data) => {
      this.dutyDoc = data || { date: this.dateISO, morning: {}, evening: {} };
      this.app.scheduleRender();
    }));

    addDaily(FB.watchDoc(['sleepLogs', weekKey], (data) => {
      this.sleepDoc = data;
      this.app.scheduleRender();
    }));

    addDaily(FB.watchDoc(['idCardBookLogs', this.dateISO], (data) => {
      this.idCardBookDoc = data || { date: this.dateISO, dorms: {} };
      this.app.scheduleRender();
    }));

    addDaily(FB.watchCollection('infirmaryCases', [where('date', '==', this.dateISO)], (rows) => {
      this.infirmaryAlerts = (rows || []).filter(c => {
        if (c.dormId !== dId) return false;
        const st = normalizeCaseStatus(c.status);
        return (
          st === 'รอกลับห้อง/หอ' ||
          st === 'พักสังเกตอาการ' ||
          Boolean(c.continuousCare && c.continuousCare.trim() !== '')
        );
      });
      this.app.scheduleRender();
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
      confirmedMorningBy: p.confirmedMorningBy || p.morningSnapshot?.by || '',
      confirmedEvening: Boolean(p.confirmedEvening),
      confirmedEveningAt: p.confirmedEveningAt || '',
      confirmedEveningBy: p.confirmedEveningBy || p.eveningSnapshot?.by || '',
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
      if (this.tab === 'daily' && this.dailyView === 'home') this.app.scheduleRender();
    });
  },

  canEditDate() {
    return !isDateLocked(this.dateISO, this.app, this.dormId);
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

  openCalendarPicker() {
    openThaiDatePicker({
      value: this.dateISO,
      title: `เลือกวันที่ · หอ${getDorm(this.dormId).short}`,
      onSelect: (iso) => this.pickDate(iso)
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

  /* ========================================================================
   * ระบบส่ง–รับคืนสมุดรวมบัตรประชาชน (เช้า 2 จังหวะ · เย็นจังหวะเดียว)
   * ======================================================================== */
  getExpectedIdCardCount() {
    const belongings = this.currentStatusDoc?.belongings || {};
    let cnt = 0;
    this.students.forEach(st => {
      const s = this.draftPub?.statuses?.[st.id] || 'IN_SCHOOL';
      if (s !== 'AT_HOME' && belongings[st.id]?.idCard) cnt++;
    });
    return cnt;
  },

  getIdBookRecord() {
    return this.idCardBookDoc?.dorms?.[this.dormId] || null;
  },

  openIdCardBookSheet(forcedMode = '') {
    const rec = this.getIdBookRecord() || {};
    const expected = this.getExpectedIdCardCount();
    const editable = this.canEditDate();
    const status = rec.status || 'NONE';

    const defaultMode = forcedMode || ((status === 'SENT_TO_NURSE' || status === 'NURSE_RECEIVED') ? 'return' : 'send');
    const nurseActual = typeof rec.nurseReceivedCount === 'number' ? rec.nurseReceivedCount : rec.sentCount;

    this.idBookDraft = {
      mode: defaultMode,
      count: status === 'NONE' ? expected : (rec.returnedCount ?? nurseActual ?? expected),
      note: status === 'NONE' ? (rec.sentNote || '') : (rec.returnNote || '')
    };

    const statusTextMap = {
      NONE: 'ยังไม่ส่งเรือนพยาบาล',
      SENT_TO_NURSE: `ส่งแล้ว ${rec.sentCount ?? 0} ใบ (${rec.sentAt || '-'} น.) · รอพยาบาลกดรับ`,
      NURSE_RECEIVED: `พยาบาลรับแล้ว ${nurseActual ?? 0} ใบ (${rec.nurseReceivedAt || '-'} น.)`,
      RETURNED_TO_DORM: `รับคืนครบแล้ว ${rec.returnedCount ?? nurseActual ?? 0} ใบ (${rec.returnedAt || '-'} น.)`
    };
    const isReturnMode = this.idBookDraft.mode === 'return';

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div>
          <h3 class="plp-t-section text-ink">สมุดรวมบัตรประชาชน · หอ${getDorm(this.dormId).short}</h3>
          <p class="text-xs text-muted tnums">${formatThaiDate(this.dateISO, true)}</p>
        </div>
        <button type="button" onclick="window.APP.requestCloseSheet()" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>

      <div class="p-4 space-y-4 overflow-y-auto flex-1 text-xs">
        <div class="p-3.5 rounded-2xl bg-[#F2F7FD] space-y-1.5 tnums">
          <div class="flex items-center justify-between">
            <span class="text-muted">ยอดบัตรที่ควรมี (เด็กอยู่หอที่มีบัตร ปชช.)</span>
            <b class="text-sm text-[#203A3C]">${expected} ใบ</b>
          </div>
          <div class="flex items-center justify-between pt-1 border-t border-line/60">
            <span class="text-muted">สถานะวันนี้</span>
            <b class="text-[#3F8897] text-right">${esc(statusTextMap[status] || '-')}</b>
          </div>
          ${(rec.sentBy || rec.nurseReceivedBy || rec.returnedBy) ? `
            <div class="pt-1 border-t border-line/60 text-[11px] text-muted space-y-0.5">
              ${rec.sentBy ? `<p>ครูหอผู้ส่ง: <b class="text-ink">${esc(rec.sentBy)}</b> (${esc(rec.sentAt || '-')} น.)</p>` : ''}
              ${rec.nurseReceivedBy ? `<p>พยาบาลผู้รับ: <b class="text-ink">${esc(rec.nurseReceivedBy)}</b> (${esc(rec.nurseReceivedAt || '-')} น.)</p>` : ''}
              ${rec.returnedBy ? `<p>ครูหอผู้รับคืน: <b class="text-ink">${esc(rec.returnedBy)}</b> (${esc(rec.returnedAt || '-')} น.)</p>` : ''}
            </div>
          ` : ''}
          ${rec.sentNote ? `<p class="text-[11px] text-muted">โน้ตตอนส่ง: ${esc(rec.sentNote)}</p>` : ''}
          ${rec.nurseNote ? `<p class="text-[11px] text-[#3F8897] font-semibold">โน้ตพยาบาล: ${esc(rec.nurseNote)}</p>` : ''}
          ${rec.returnNote ? `<p class="text-[11px] text-emerald-800">โน้ตตอนรับคืน: ${esc(rec.returnNote)}</p>` : ''}
        </div>

        ${editable ? `
          <div class="space-y-3">
            <div class="plp-field">
              <label class="plp-label">${isReturnMode ? 'จำนวนบัตรที่นับรับคืนจริง (ใบ)' : 'จำนวนบัตรที่ส่งเรือนพยาบาล (ใบ)'}</label>
              <input id="inpIdBookCount" type="number" min="0" inputmode="numeric" value="${esc(this.idBookDraft.count)}" oninput="window.ROLE_DORM.idBookDraft.count=this.value;" class="plp-input tnums font-bold text-base" />
              <p class="text-[11px] text-muted">ระบบคำนวณให้อัตโนมัติ (${expected} ใบ) แก้ไขได้หากมีบัตรติดตัวเด็กไป รพ.</p>
            </div>
            <div class="plp-field">
              <label class="plp-label">หมายเหตุ (ถ้ามี)</label>
              <input id="inpIdBookNote" type="text" value="${esc(this.idBookDraft.note)}" oninput="window.ROLE_DORM.idBookDraft.note=this.value;" placeholder="เช่น ขาด 1 ใบ ติดตัวน้องไป รพ.พุทธชินราช..." class="plp-input" />
            </div>
          </div>
        ` : ''}
      </div>

      ${editable ? `
        <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb flex gap-2">
          ${status === 'RETURNED_TO_DORM' ? `
            <button type="button" onclick="window.ROLE_DORM.submitIdBookAction('send', this)" class="plp-btn plp-btn-secondary flex-1">ส่งใหม่</button>
          ` : ''}
          <button type="button" onclick="window.ROLE_DORM.submitIdBookAction('${isReturnMode ? 'return' : 'send'}', this)" class="plp-btn flex-1 ${isReturnMode ? '!bg-[#059669] text-white' : 'plp-btn-primary'}">
            ${isReturnMode ? '✓ ยืนยันรับสมุดคืนแล้ว' : 'ส่งสมุดไปเรือนพยาบาล'}
          </button>
        </div>
      ` : ''}
    `, true, false, true);
  },

  async submitIdBookAction(mode, btnEl) {
    if (!this.canEditDate()) return;
    const cnt = Number(this.idBookDraft?.count);
    if (isNaN(cnt) || cnt < 0) {
      const inp = document.getElementById('inpIdBookCount');
      if (window.PLP?.setFieldError && inp) window.PLP.setFieldError(inp, 'กรุณากรอกจำนวนบัตรเป็นตัวเลขตั้งแต่ 0 ขึ้นไปค่ะ');
      else this.app.toast('จำนวนบัตรต้องไม่ติดลบค่ะ', 'error');
      return;
    }

    const run = async () => {
      const expected = this.getExpectedIdCardCount();
      const actor = this.app.profile?.name || this.app.profile?.email || 'ครูหอนอน';
      const nowT = nowHHMM();
      const prevRec = this.getIdBookRecord() ? JSON.parse(JSON.stringify(this.getIdBookRecord())) : null;

      const patch = mode === 'return'
        ? {
            status: 'RETURNED_TO_DORM',
            returnedCount: cnt,
            returnedAt: nowT,
            returnedBy: actor,
            returnNote: (this.idBookDraft?.note || '').trim(),
            expectedCount: expected
          }
        : {
            status: 'SENT_TO_NURSE',
            sentCount: cnt,
            sentAt: nowT,
            sentBy: actor,
            sentNote: (this.idBookDraft?.note || '').trim(),
            expectedCount: expected
          };

      await FB.saveDocMerge(['idCardBookLogs', this.dateISO], {
        date: this.dateISO,
        dorms: { [this.dormId]: patch }
      });
      this.app.closeSheet(true);
      showUndoToast(
        mode === 'return' ? `รับคืนสมุดบัตร ปชช. (${cnt} ใบ) แล้ว` : `ส่งสมุดบัตร ปชช. (${cnt} ใบ) ไปเรือนพยาบาลแล้ว`,
        async () => {
          await FB.saveDocMerge(['idCardBookLogs', this.dateISO], {
            date: this.dateISO,
            dorms: { [this.dormId]: prevRec || { status: 'NONE' } }
          });
          this.app.toast('ย้อนกลับสถานะสมุดบัตร ปชช. แล้วค่ะ', 'info');
        }
      );
    };

    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังบันทึก...');
    else await run();
  },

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
    this.expandedNoteMap[sid] = true;
    if (!this.draftPub.overnightFollowUp) this.draftPub.overnightFollowUp = {};
    this.draftPub.overnightFollowUp[sid] = 'PERSISTING';
    this.dirty = true;
    const inp = document.getElementById(`mNoteInp_${sid}`);
    if (inp) { inp.value = txt; plpAutoGrow(inp); }
    const col = document.getElementById(`mNoteCollapse_${sid}`);
    if (col) col.classList.add('is-open');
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
      this.expandedNoteMap[st.id] = true;
      if (!this.draftPub.overnightFollowUp) this.draftPub.overnightFollowUp = {};
      this.draftPub.overnightFollowUp[st.id] = 'PERSISTING';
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
    if (inp) { inp.value = txt; plpAutoGrow(inp); }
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
    const periodLbl = getAutoReportPeriodLabel();
    const lines = [
      `เรียนผู้บริหาร ครูหอนอน และครูเวรประจำวันทุกท่าน`,
      '',
      `หอนอน ${dm.full} ขออนุญาตแจ้งสรุปส่งมอบเวรและรายการเฝ้าระวัง (${periodLbl})`,
      `วันที่ ${formatThaiDate(this.dateISO, true)}`,
      ''
    ];
    if (ho.hospList.length) {
      lines.push(`• อยู่โรงพยาบาล (${ho.hospList.length} คน): ${ho.hospList.map(s => formatStudentLabel(s, 'line')).join(', ')}`);
    }
    if (ho.infList.length) {
      lines.push(`• พักเรือนพยาบาล (${ho.infList.length} คน): ${ho.infList.map(s => formatStudentLabel(s, 'line')).join(', ')}`);
    }
    if (ho.careList.length) {
      lines.push(`• เฝ้าระวังต่อเนื่องจากพยาบาล (${ho.careList.length} คน):`);
      ho.careList.forEach(c => {
        const st = this.students.find(x => x.id === c.studentId) || c;
        lines.push(`  - ${formatStudentLabel(st, 'line')}: ${c.continuousCare || normalizeCaseStatus(c.status)}`);
      });
    }
    if (ho.pendingList.length) {
      lines.push(`• ของค้างที่หอ รอส่งคืนผู้ปกครอง (${ho.pendingList.length} รายการ):`);
      ho.pendingList.forEach(p => lines.push(`  - ${p.name}: ${p.itemsText}`));
    }
    if (ho.total === 0) lines.push(`ไม่มีรายการเฝ้าระวังหรือของค้างส่งมอบ${particle}`);
    lines.push('', `ขอบคุณ${particle} 🙏🏻`);
    this.app.copyText(lines.join('\n'));
  },

  openEmergencyCard(sid) {
    const st = this.students.find(x => x.id === sid);
    if (!st) return;
    openEmergencyCardSheet(this.app, st, this.medicalMap[sid] || {});
  },

  async openStudentHistorySheet(sid, backToDetail = false) {
    const st = this.students.find(x => x.id === sid);
    if (!st) return;
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0 gap-2">
        <div class="flex items-center gap-2 min-w-0">
          ${backToDetail ? `<button type="button" onclick="window.ROLE_DORM.openStudentDetailSheet('${esc(sid)}')" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-ink flex items-center justify-center shrink-0" aria-label="ย้อนกลับ"><i data-lucide="arrow-left" class="w-4 h-4"></i></button>` : ''}
          <div class="min-w-0">
            <h3 class="plp-t-section text-ink truncate">ประวัติเจ็บป่วยย้อนหลัง</h3>
            <p class="text-xs text-muted truncate">${formatStudentNameHTML(st)}</p>
          </div>
        </div>
        <button onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div id="dormStuHistBody" class="p-4">${renderSkeletonListHTML(3)}</div>
    `, false, false, false);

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
        <div class="p-3 rounded-2xl bg-sky-50 space-y-1 text-left">
          <p class="font-display font-bold text-sm text-sky-950 tnums">พบประวัติทั้งหมด ${rows.length} ครั้ง</p>
          ${topSyms.length ? `<p class="text-sky-900">อาการที่พบบ่อย: ${topSyms.map(([k, v]) => `<b>${esc(k)}</b> (${v})`).join(' · ')}</p>` : ''}
        </div>
        <div class="space-y-2 text-left">
          ${rows.slice(0, 12).map(r => {
            const syms = parseKnownMultiSelect(r.symptoms, symMaster);
            return `
              <div class="p-3 rounded-2xl bg-[#F2F7FD] space-y-1">
                <div class="flex items-center justify-between gap-2">
                  <b class="text-ink tnums">${formatThaiDate(r.date)} ${r.time ? `· ${esc(r.time)} น.` : ''}</b>
                  <span class="plp-badge plp-badge-neutral !bg-white">${esc(normalizeCaseStatus(r.status) || '-')}</span>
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
      if (box) box.innerHTML = `<p class="text-rose-600 text-xs">โหลดประวัติไม่สำเร็จ: ${esc(err.message)}</p>`;
    }
  },

  /* ========================================================================
   * ตั้งต้นสถานะนักเรียนกลางเทอม (Baseline Setup)
   * ======================================================================== */
  openBaselineSetupSheet() {
    if (!this.canEditDate()) return this.app.toast('ข้อมูลย้อนหลังถูกล็อกการแก้ไขแล้วค่ะ', 'error');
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
          <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
        </div>
        <div class="flex gap-1 shrink-0">
          ${[['IN_SCHOOL','อยู่หอ'],['AT_HOME','อยู่บ้าน'],['HOSPITAL','อยู่ รพ.'],['INFIRMARY','เรือนพยบ.']].map(([k, lbl]) => `
            <button type="button" onclick="window.ROLE_DORM.setBaselineStudent('${esc(st.id)}','${k}')" class="px-2 py-1 rounded-full font-semibold transition active:scale-95 ${s === k ? 'text-white' : 'bg-[#EBF1F6] text-ink'}" style="${s === k ? `background:${dm.main};` : ''}">${lbl}</button>
          `).join('')}
        </div>
      </div>
      ${s === 'AT_HOME' ? `
        <div class="flex items-center justify-between gap-2 flex-wrap pt-1.5 border-t border-amber-200/70">
          <span class="text-amber-900 font-semibold text-[11px]">กลับบ้านตั้งแต่:</span>
          <div class="flex items-center gap-1.5">
            <button type="button" onclick="window.ROLE_DORM.pickBaselineDate('${esc(st.id)}')" class="plp-picker-btn !min-h-[32px] !py-1 !px-2.5 text-xs tnums ${isUnknown ? 'opacity-55' : ''}">${isUnknown ? 'ไม่ระบุ' : formatThaiDateBE(since)}</button>
            <button type="button" onclick="window.ROLE_DORM.toggleBaselineHomeUnknown('${esc(st.id)}')" class="h-8 px-2.5 rounded-full text-[11px] font-bold transition active:scale-95 ${isUnknown ? 'bg-[#203A3C] text-white' : 'bg-white text-amber-900'}">${isUnknown ? '✓ ไม่ทราบ' : 'ไม่ทราบ'}</button>
          </div>
        </div>
      ` : ''}
    `;
  },

  pickBaselineDate(sid) {
    const cur = this.baselineDraft?.homeSince?.[sid] || this.dateISO;
    openThaiDatePicker({
      value: cur,
      max: todayISO(),
      title: 'วันที่นักเรียนกลับบ้าน',
      onSelect: (iso) => this.setBaselineHomeSince(sid, iso)
    });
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
    el.className = `p-3 rounded-2xl ${s === 'IN_SCHOOL' ? 'bg-[#F2F7FD]' : 'bg-amber-50/75'} space-y-2`;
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
    this.app.sheetDirty = true;
    this.app.toast(`ตั้งสถานะทั้งหมดเป็น "${labelMap[status] || status}" แล้วค่ะ`, 'info');
  },

  setBaselineHomeSince(sid, val) {
    this.baselineDraft.homeSince[sid] = val || '';
    this.updateBaselineCardDom(sid);
    this.app.sheetDirty = true;
  },

  toggleBaselineHomeUnknown(sid) {
    const cur = this.baselineDraft.homeSince[sid];
    this.baselineDraft.homeSince[sid] = (cur === '') ? this.dateISO : '';
    this.updateBaselineCardDom(sid);
    this.app.sheetDirty = true;
  },

  renderBaselineSetupSheet() {
    const d = this.baselineDraft;
    const dm = getDorm(this.dormId);

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="plp-t-section text-ink truncate">ตั้งต้นสถานะนักเรียนปัจจุบัน · หอ${dm.short}</h3>
          <p class="text-xs text-muted">ค้นหาชื่อ หรือแตะเลือกสถานะทีละคน / ตั้งทั้งหมดได้เลยค่ะ</p>
        </div>
        <button type="button" onclick="window.APP.requestCloseSheet()" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>

      <div class="px-4 py-3 bg-[#F2F7FD] border-b border-line/70 space-y-2.5 shrink-0 text-xs">
        <div class="grid grid-cols-4 gap-1.5 text-center tnums">
          <div class="bg-white rounded-xl py-1.5 px-1"><b id="blCntIn" class="text-sm text-ink">0</b><p class="text-[10px] text-muted">อยู่หอ</p></div>
          <div class="bg-white rounded-xl py-1.5 px-1"><b id="blCntHome" class="text-sm text-amber-800">0</b><p class="text-[10px] text-muted">อยู่บ้าน</p></div>
          <div class="bg-white rounded-xl py-1.5 px-1"><b id="blCntHosp" class="text-sm text-rose-700">0</b><p class="text-[10px] text-muted">อยู่ รพ.</p></div>
          <div class="bg-white rounded-xl py-1.5 px-1"><b id="blCntInf" class="text-sm text-[#3F8897]">0</b><p class="text-[10px] text-muted">เรือนพยบ.</p></div>
        </div>

        ${renderSearchBoxHTML({
          id: 'baselineSearchInp',
          value: this.baselineSearch || '',
          oninputExpr: 'window.ROLE_DORM.filterBaselineDom(this.value)',
          placeholder: 'ค้นหาชื่อเล่น ชื่อจริง หรือห้องเรียน...',
          bgClass: 'bg-white',
          extraAttrs: 'data-no-dirty'
        })}

        <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          <span class="text-[11px] font-bold text-muted shrink-0">Apply ทั้งหมด:</span>
          ${[['IN_SCHOOL','อยู่หอ'],['AT_HOME','อยู่บ้าน'],['HOSPITAL','อยู่ รพ.'],['INFIRMARY','เรือนพยบ.']].map(([k, lbl]) => `
            <button type="button" onclick="window.ROLE_DORM.applyAllBaselineStatus('${k}')" class="shrink-0 h-7 px-2.5 rounded-full bg-white text-ink font-bold text-[11px] active:scale-95 transition">${lbl}</button>
          `).join('')}
        </div>
      </div>

      <div id="baselineListWrap" class="p-4 space-y-2.5 overflow-y-auto flex-1 text-xs">
        ${this.students.map(st => {
          const s = d.statuses[st.id] || 'IN_SCHOOL';
          const hay = `${st.nickname || ''} ${st.fullNameNoTitle || ''} ${st.fullName || ''} ${st.className || ''}`.toLowerCase();
          return `
            <div id="baselineCard_${esc(st.id)}" data-baseline-row data-hay="${esc(hay)}" class="p-3 rounded-2xl ${s === 'IN_SCHOOL' ? 'bg-[#F2F7FD]' : 'bg-amber-50/75'} space-y-2">
              ${this.buildBaselineCardInnerHTML(st, dm)}
            </div>
          `;
        }).join('')}
        <p id="baselineSearchEmpty" class="hidden text-center text-muted py-6">ไม่พบรายชื่อนักเรียนที่ตรงกับคำค้นหา</p>
      </div>

      <div class="p-4 bg-white border-t border-line shrink-0 sheet-safe-pb">
        <button type="button" onclick="window.ROLE_DORM.saveBaselineSetup(this)" class="plp-btn w-full text-white font-display font-bold text-sm" style="background:${dm.main};">
          บันทึกสถานะตั้งต้นและใช้ต่อเนื่องทุกวัน
        </button>
      </div>
    `, true, true, true);

    this.updateBaselineSummaryDom();
  },

  setBaselineStudent(sid, status) {
    this.baselineDraft.statuses[sid] = status;
    if (status === 'AT_HOME' && !Object.prototype.hasOwnProperty.call(this.baselineDraft.homeSince, sid)) {
      this.baselineDraft.homeSince[sid] = this.dateISO;
    }
    this.updateBaselineCardDom(sid);
    this.updateBaselineSummaryDom();
    this.app.sheetDirty = true;
  },

  async saveBaselineSetup(btnEl) {
    if (!this.canEditDate()) return;
    const run = async () => {
      const d = this.baselineDraft;
      const cleanHomeSince = {};
      this.students.forEach(st => {
        if ((d.statuses[st.id] || 'IN_SCHOOL') === 'AT_HOME') {
          cleanHomeSince[st.id] = Object.prototype.hasOwnProperty.call(d.homeSince, st.id) ? d.homeSince[st.id] : '';
        }
      });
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
    };
    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังบันทึก...');
    else await run();
  },

  /* ========================================================================
   * จัดการไข้และคำนวณพาราเซตามอล (.plp-collapse + Time Picker)
   * ======================================================================== */
  getFeverCareObj(periodType, sid, createIfMissing = false) {
    const mapKey = periodType === 'morning' ? 'morningFeverCare' : 'eveningFeverCare';
    if (!this.draftPub[mapKey]) this.draftPub[mapKey] = {};
    if (!this.draftPub[mapKey][sid] && createIfMissing) {
      this.draftPub[mapKey][sid] = { medTime: nowHHMM(), actions: [], weightOverride: '' };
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

  openFeverTimePicker(periodType, sid) {
    const care = this.getFeverCareObj(periodType, sid, true);
    openThaiTimePicker({
      value: care.medTime || nowHHMM(),
      title: 'เวลาที่ให้ยาลดไข้',
      presets: ['ตอนนี้', '07:00', '12:00', '18:00', '21:00'],
      onSelect: (hhmm) => {
        this.updateFeverMedTimeDom(periodType, sid, hhmm);
        const lbl = document.getElementById(`feverMedTimeLbl_${periodType}_${sid}`);
        if (lbl) lbl.textContent = `${hhmm} น.`;
      }
    });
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
        <div class="flex items-start justify-between gap-2 flex-wrap">
          <span class="font-bold text-sm text-ink">ดูแลไข้ & คำนวณยา</span>
          <span class="plp-badge ${hasAllergy ? 'plp-badge-red' : 'plp-badge-neutral'} leading-snug">
            ${hasAllergy ? `แพ้ยา: ${esc(rawAllergy)}` : 'ไม่แพ้ยา'}
          </span>
        </div>

        <div class="p-3.5 rounded-2xl bg-[#F2F7FD] space-y-2">
          <div class="flex items-center justify-between gap-2">
            <span class="font-semibold text-muted">น้ำหนักตัว</span>
            <div class="flex items-center gap-1 shrink-0">
              <input type="number" step="0.5" min="5" inputmode="decimal" ${editable ? '' : 'disabled'} value="${esc(weightVal)}" oninput="window.ROLE_DORM.updateFeverWeightDom('${periodType}','${esc(sid)}',this.value)" placeholder="กก." class="w-16 h-8 bg-white rounded-xl px-2 text-right font-bold text-ink outline-none tnums" />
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
          <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.openFeverTimePicker('${periodType}','${esc(sid)}')" class="p-2.5 text-left hover:bg-[#EBF1F6] transition">
            <span class="text-[10.5px] text-muted block">ให้ยา ✎</span>
            <b id="feverMedTimeLbl_${periodType}_${esc(sid)}" class="text-xs text-ink block mt-0.5">${esc(medTime)} น.</b>
          </button>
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
      btnEl.className = `px-3 py-1.5 rounded-full text-[11.5px] font-semibold transition ${nowOn ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}`;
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
    const periodLbl = getAutoReportPeriodLabel();

    const lines = [
      `เรียนผู้บริหาร ครูหอนอน และครูเวรประจำวันทุกท่าน`,
      '',
      `หอนอน ${dm.full} (${periodLbl} · วันที่ ${formatThaiDate(this.dateISO, true)})`,
      `${formatStudentLabel(st, 'line')}`,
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
      <div class="pt-2.5">
        <div class="p-3 rounded-2xl bg-rose-50/75 space-y-2.5 text-xs">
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
          <button type="button" onclick="window.ROLE_DORM.openFeverManageSheet('${periodType}','${esc(sid)}')" class="w-full h-10 rounded-xl bg-white text-rose-700 font-display font-bold text-xs flex items-center justify-center gap-1 active:scale-[0.98] transition">
            <span>จัดการไข้ & คัดลอกส่ง LINE</span>
            <i data-lucide="chevron-right" class="w-4 h-4"></i>
          </button>
        </div>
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
          <h3 class="plp-t-section text-rose-800 truncate">จัดการไข้ · ${esc(st.nickname)} (${esc(temp)}°C)</h3>
          <p class="text-xs text-muted truncate">${formatStudentNameHTML(st)}</p>
        </div>
        <button onclick="window.APP.closeSheet(true);window.ROLE_DORM.refreshFeverCompactDom('${periodType}','${esc(sid)}');" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 overflow-y-auto flex-1 sheet-safe-pb">
        ${this.renderFeverCareBoxInner(periodType, sid)}
      </div>
    `, false, false, false);
  },

  refreshFeverCompactDom(periodType, sid) {
    const wrap = document.getElementById(`feverBox_${periodType}_${sid}`);
    const inner = document.getElementById(`feverBoxInner_${periodType}_${sid}`);
    if (!wrap || !inner) return;
    const map = periodType === 'morning' ? this.draftPub.morningTemps : this.draftPub.eveningTemps;
    const feverTh = Number(this.app.getCfg().feverThreshold) || 37.5;
    const isFever = !isNaN(parseFloat(map[sid])) && parseFloat(map[sid]) >= feverTh;
    if (isFever) {
      inner.innerHTML = this.renderFeverCompactBoxInner(periodType, sid);
      wrap.classList.add('is-open');
      if (window.lucide) lucide.createIcons();
    } else {
      wrap.classList.remove('is-open');
    }
  },

  setTempValueDom(periodType, sid, valStr) {
    if (!this.canEditDate()) return this.app.toast('ข้อมูลย้อนหลังถูกล็อกการแก้ไขแล้วค่ะ', 'error');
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

    const feverWrap = document.getElementById(`feverBox_${periodType}_${sid}`);
    const feverInner = document.getElementById(`feverBoxInner_${periodType}_${sid}`);
    if (feverWrap && feverInner) {
      if (isFever) {
        feverInner.innerHTML = this.renderFeverCompactBoxInner(periodType, sid);
        feverWrap.classList.add('is-open');
        if (periodType === 'morning') {
          this.expandedNoteMap[sid] = true;
          const noteCol = document.getElementById(`mNoteCollapse_${sid}`);
          if (noteCol) noteCol.classList.add('is-open');
        }
        if (window.lucide) lucide.createIcons();
      } else {
        feverWrap.classList.remove('is-open');
      }
    }

    this.app.refreshChrome();
  },

  nudgeTemp(periodType, sid, delta) {
    const map = periodType === 'morning' ? this.draftPub.morningTemps : this.draftPub.eveningTemps;
    const cur = parseFloat(map[sid]);
    // ป้องกันเลขหลุดเป็น 0.1°C เมื่อช่องว่างหรือถูกกรอกค่าผิดปกติ
    const base = (isNaN(cur) || cur < 34.0 || cur > 43.0) ? 36.5 : cur;
    const next = Math.max(35.0, Math.min(42.0, Math.round((base + delta) * 10) / 10));
    this.setTempValueDom(periodType, sid, next.toFixed(1));
  },

  toggleSleepExpandDom(sid) {
    this.expandedSleepMap[sid] = !this.expandedSleepMap[sid];
    const col = document.getElementById(`sleepCollapse_${sid}`);
    if (col) col.classList.toggle('is-open', Boolean(this.expandedSleepMap[sid]));
  },

  toggleNoteExpandDom(sid) {
    this.expandedNoteMap[sid] = !this.expandedNoteMap[sid];
    const col = document.getElementById(`mNoteCollapse_${sid}`);
    if (col) col.classList.toggle('is-open', Boolean(this.expandedNoteMap[sid]));
    if (this.expandedNoteMap[sid]) {
      setTimeout(() => {
        const inp = document.getElementById(`mNoteInp_${sid}`);
        if (inp) { plpAutoGrow(inp); inp.focus(); }
      }, 140);
    }
  },

  openSleepTimePicker(sid, field) {
    if (!this.canEditDate()) return;
    this.ensureDrafts();
    const se = this.draftPriv.sleepEntries[sid] || this.getDefaultSleepTimes();
    openThaiTimePicker({
      value: se[field],
      title: field === 'bed' ? 'เวลาเข้านอนเมื่อคืน' : 'เวลาตื่นนอนเช้านี้',
      presets: field === 'bed' ? ['20:30', '21:00', '21:30', '22:00'] : ['05:30', '06:00', '06:30', '07:00'],
      onSelect: (hhmm) => {
        this.setSleepField(sid, field, hhmm);
        const btnLbl = document.getElementById(`sleep_${field}_lbl_${sid}`);
        if (btnLbl) btnLbl.textContent = `${hhmm} น.`;
      }
    });
  },

  setStudentField(bucket, sid, val) {
    if (!this.canEditDate()) return this.app.toast('ข้อมูลย้อนหลังถูกล็อกการแก้ไขแล้วค่ะ', 'error');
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
    else if (bucket === 'mood') this.draftPub.morningMoods[sid] = val;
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

    const st = this.students.find(x => x.id === sid);
    const low = next.hours !== null && st && next.hours < minSleepByAge(st.age);
    const sumEl = document.getElementById(`sleepLineSummary_${sid}`);
    if (sumEl) {
      sumEl.innerHTML = `นอน ${esc(next.bed)}–${esc(next.wake)} (${next.hours ?? '-'} ชม.${low ? ' · <span class="text-purple-700 font-bold">นอนน้อย</span>' : ''})`;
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

    const actorDisplay = this.getDormActorDisplay();
    if (confirmMorning) {
      this.draftPub.confirmedMorning = true;
      this.draftPub.confirmedAt = this.draftPub.confirmedAt || now;
      this.draftPub.confirmedMorningBy = actorDisplay;
      const snapStatuses = this.draftPub.morningSnapshot?.statuses
        ? { ...this.draftPub.morningSnapshot.statuses }
        : { ...this.draftPub.statuses };
      this.draftPub.morningSnapshot = {
        statuses: snapStatuses,
        counts: this.computeCountsFromStatuses(snapStatuses, this.draftPub.morningTemps),
        total: this.students.length,
        at: this.draftPub.confirmedAt,
        by: actorDisplay
      };
      this.reReportNotice.morning = false;
    }
    if (confirmEvening) {
      this.draftPub.confirmedEvening = true;
      this.draftPub.confirmedEveningAt = this.draftPub.confirmedEveningAt || now;
      this.draftPub.confirmedEveningBy = actorDisplay;
      this.draftPub.eveningSnapshot = {
        statuses: { ...this.draftPub.statuses },
        counts: this.computeCountsFromStatuses(this.draftPub.statuses, this.draftPub.eveningTemps),
        total: this.students.length,
        at: this.draftPub.confirmedEveningAt,
        by: actorDisplay
      };
      this.reReportNotice.evening = false;
    }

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
        confirmedBy: this.draftPub.confirmedMorningBy || '',
        confirmedEvening: Boolean(this.draftPub.confirmedEvening),
        confirmedEveningAt: this.draftPub.confirmedEveningAt || '',
        confirmedEveningBy: this.draftPub.confirmedEveningBy || '',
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

  render(root) {
    this.ensureDrafts();
    if (this._showSkeleton && this.tab === 'daily' && this.dailyView === 'home') {
      root.innerHTML = `<div class="space-y-4">${this.renderWeeklyStripHTML()}${renderSkeletonListHTML(3)}</div>`;
      return;
    }
    if (this.tab === 'daily') this.renderDailyWorkspace(root);
    else if (this.tab === 'inout') this.renderInOutTab(root);
    else if (this.tab === 'wallet') this.renderWalletTab(root);
    else this.renderReportTab(root);
  },

  openWizard(period, step = 1, filterMode = 'all') {
    const prevStep = this.period === 'morning' ? this.morningStep : this.period === 'evening' ? this.eveningStep : 1;
    if (this.dailyView === 'wizard' && (!period || period === this.period) && step !== prevStep) {
      this._wizardAnimDir = step > prevStep ? 'next' : 'prev';
    } else {
      this._wizardAnimDir = '';
    }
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
    this._wizardAnimDir = '';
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

  confirmAllMedsStep(meal) {
    if (!this.canEditDate()) return;
    const list = this.getMealStudents(meal);
    if (!list.length) return;
    if (!this.draftPriv.medLogs[meal]) this.draftPriv.medLogs[meal] = {};
    const allTaken = list.every(st => this.draftPriv.medLogs[meal][st.id] === 'กินแล้ว');
    const prevMealMap = { ...this.draftPriv.medLogs[meal] };

    if (allTaken) {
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
    const swipeDir = window.__wkSwipeDir || '';
    if (swipeDir) window.__wkSwipeDir = '';
    const animCls = swipeDir === 'next' ? 'plp-slide-next' : swipeDir === 'prev' ? 'plp-slide-prev' : '';

    return `
      <section ${weekSwipeAttrs('window.ROLE_DORM')} class="soft-card px-2.5 py-2 flex items-center gap-1 select-none overflow-hidden">
        <div class="grid grid-cols-7 gap-0.5 flex-1 text-center ${animCls}">
          ${days.map((iso, i) => {
            const st = this.weekStatusMap[iso] || {};
            const isSel = iso === this.dateISO;
            const isToday = iso === today;
            const dayNum = Number(iso.slice(8, 10));
            const ratio = (st.morning && st.evening) ? 1 : (st.morning || st.evening) ? 0.5 : 0;
            const ringColor = (st.morning && st.evening) ? '#059669' : dm.main;

            return `
              <button type="button" onclick="window.ROLE_DORM.pickDate('${iso}')" class="flex flex-col items-center gap-0.5 py-1 rounded-2xl transition ${isSel ? 'bg-[#EBF1F6]' : 'hover:bg-[#F2F7FD]'}">
                <span class="text-[10px] font-semibold ${isSel ? 'text-ink' : 'text-muted'}">${THAI_WEEKDAYS_SHORT[i]}</span>
                ${renderWeekDayRingHTML(dayNum, ratio, ringColor, isSel, isToday)}
              </button>
            `;
          }).join('')}
        </div>

        <div class="relative shrink-0 pl-1 border-l border-line/70">
          <button type="button" onclick="window.ROLE_DORM.openCalendarPicker()" class="w-9 h-12 rounded-2xl bg-[#EBF1F6] text-ink/80 flex items-center justify-center active:scale-95 transition" title="เลือกวันที่ (${formatThaiDateBE(this.dateISO)})">
            <i data-lucide="calendar" class="w-4 h-4"></i>
          </button>
        </div>
      </section>
    `;
  },

  /* ========================================================================
   * Hero Card โฉมใหม่ตามภาพที่ 1:
   * - แคปซูล [🌅 เช้า | ☀️ | 🌙] (แสดงข้อความเฉพาะช่วงที่เลือก)
   * - วันที่และหัวข้อใหญ่ขึ้น + Inline Weather SVG ขนาดใหญ่ด้านขวากลาง
   * - Post-Action: ส่งยอดแล้วปุ่มหลักเปลี่ยนเป็น "บันทึกภาพส่ง LINE" ทันที
   * ======================================================================== */
  renderTimeHeroCardHTML(counts) {
    const isMorning = this.period === 'morning';
    const isNoon = this.period === 'noon';
    const done = isMorning ? Boolean(this.draftPub.confirmedMorning) : isNoon ? false : Boolean(this.draftPub.confirmedEvening);
    const editable = this.canEditDate();
    const isToday = this.dateISO === todayISO();
    const hhmm = nowHHMM();
    const isLateMorning = editable && isToday && isMorning && hhmm >= this.getMorningCutoffTime() && !this.draftPub.confirmedMorning;
    const isLateEvening = editable && isToday && !isMorning && !isNoon && hhmm >= this.getEveningCutoffTime() && !this.draftPub.confirmedEvening;
    const isOverdue = isLateMorning || isLateEvening;

    const heroTheme = isMorning
      ? { bg: '#CDE59F', title: done ? `ส่งยอดเช้าแล้ว (${this.draftPub.confirmedAt || '-'} น.)` : 'บันทึกงานรอบเช้า', svg: WEATHER_SVGS.morning }
      : isNoon
        ? { bg: '#FAD564', title: 'ตรวจยามื้อกลางวัน', svg: WEATHER_SVGS.noon }
        : { bg: '#CABAEE', title: done ? `ส่งยอดเย็นแล้ว (${this.draftPub.confirmedEveningAt || '-'} น.)` : 'บันทึกงานรอบเย็น', svg: WEATHER_SVGS.evening };

    const periodPills = [
      { id: 'morning', icon: 'sunrise', label: 'เช้า' },
      { id: 'noon', icon: 'sun', label: 'กลางวัน' },
      { id: 'evening', icon: 'moon', label: 'เย็น' }
    ];

    const ctaBg = isOverdue ? '#DC2626' : '#203A3C';
    const ctaText = !editable
      ? (isMorning ? 'ดูข้อมูลรอบเช้า' : isNoon ? 'ดูยามื้อกลางวัน' : 'ดูข้อมูลรอบเย็น')
      : isLateMorning
        ? `เลย ${this.getMorningCutoffTime()} · กรอกเลย`
        : isLateEvening
          ? `เลย ${this.getEveningCutoffTime()} · กรอกเลย`
          : isMorning
            ? 'เริ่มกรอกรอบเช้า'
            : isNoon
              ? 'เช็กยามื้อกลางวัน'
              : 'เริ่มกรอกรอบเย็น';

    return `
      <section class="relative overflow-hidden rounded-[24px] p-4 plp-elevated space-y-3 text-[#203A3C]" style="background:${heroTheme.bg};">
        <div class="absolute right-2 top-6 pointer-events-none select-none opacity-95">${heroTheme.svg}</div>

        <!-- แคปซูลสลับช่วงเวลา: โชว์ชื่อเฉพาะช่วงที่เลือก + ไอคอนสำหรับอีก 2 ช่วง -->
        <div class="relative z-10 inline-flex items-center gap-1 p-1 rounded-full bg-white/60">
          ${periodPills.map(pp => {
            const on = this.period === pp.id;
            return `
              <button type="button" onclick="window.ROLE_DORM.period='${pp.id}';window.APP.render();" aria-label="${pp.label}" class="${on ? 'px-3 bg-[#203A3C] text-white' : 'w-8 text-[#203A3C]/75 hover:bg-white/60'} h-7 rounded-full text-xs font-bold flex items-center justify-center gap-1.5 transition">
                <i data-lucide="${pp.icon}" class="w-3.5 h-3.5 shrink-0"></i>
                ${on ? `<span>${pp.label}</span>` : ''}
              </button>
            `;
          }).join('')}
        </div>

        <div class="relative z-10 space-y-1 pr-24">
          <div class="flex items-center gap-1.5 text-[13px] font-bold text-[#203A3C]/85 tnums">
            ${done ? '<i data-lucide="check-circle-2" class="w-4 h-4 text-emerald-800 shrink-0"></i>' : ''}
            <span>${formatThaiDate(this.dateISO, true)}</span>
          </div>
          <h2 class="font-hero text-[24px] font-bold leading-snug text-[#203A3C]">${heroTheme.title}</h2>
          ${(() => {
            const byName = isMorning ? this.draftPub.confirmedMorningBy : (!isNoon ? this.draftPub.confirmedEveningBy : '');
            return (done && byName) ? `<p class="text-[11.5px] font-semibold text-[#203A3C]/80 truncate">ยืนยันโดย ${esc(byName)}</p>` : '';
          })()}
          <div class="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] font-semibold tnums text-[#203A3C]/85">
            <span>อยู่หอ ${counts.inSchool}/${counts.total}</span>
            <span>·</span>
            <span>ไข้ ${counts.fever}</span>
            <span>·</span>
            <span>กลับบ้าน ${counts.atHome}</span>
          </div>
        </div>

        <div class="relative z-10 flex items-center gap-2 pt-0.5">
          ${(done && !isNoon) ? `
            <button type="button" onclick="window.ROLE_DORM.reportPeriod='${isMorning ? 'morning' : 'evening'}';window.ROLE_DORM.tab='report';window.APP.render();" class="flex-1 min-h-[44px] px-4 rounded-2xl bg-[#203A3C] text-white font-bold text-sm flex items-center justify-center gap-1.5 active:scale-[0.98] transition">
              <i data-lucide="image" class="w-4 h-4"></i>
              <span>บันทึกภาพส่ง LINE</span>
              <i data-lucide="arrow-right" class="w-4 h-4"></i>
            </button>
            <button type="button" onclick="window.ROLE_DORM.openWizard('${this.period}', 1)" class="min-h-[44px] px-3.5 rounded-2xl bg-white/85 text-[#203A3C] font-bold text-xs flex items-center gap-1 active:scale-95 transition shrink-0">
              <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
              <span>แก้ไข</span>
            </button>
          ` : `
            <button type="button" onclick="window.ROLE_DORM.openWizard('${this.period}', 1)" class="flex-1 min-h-[44px] px-4 rounded-2xl text-white font-bold text-sm flex items-center justify-center gap-1.5 active:scale-[0.98] transition" style="background:${ctaBg};">
              ${isOverdue ? '<i data-lucide="bell-ring" class="w-4 h-4 shrink-0"></i>' : ''}
              <span class="truncate">${ctaText}</span>
              <i data-lucide="arrow-right" class="w-4 h-4 shrink-0"></i>
            </button>
            <button type="button" onclick="window.ROLE_DORM.reportPeriod='${isMorning ? 'morning' : 'evening'}';window.ROLE_DORM.tab='report';window.APP.render();" class="min-h-[44px] px-3.5 rounded-2xl bg-white/85 text-[#203A3C] font-bold text-xs flex items-center gap-1 active:scale-95 transition shrink-0">
              <i data-lucide="image" class="w-4 h-4"></i>
              <span>LINE</span>
            </button>
          `}
        </div>
      </section>
    `;
  },

  /* ========================================================================
   * ชั้นที่ 3: สมุดบัตร ปชช. (4 สถานะชัดเจน) คู่กับ วันนัดพบแพทย์
   * ======================================================================== */
  renderIdBookAndApptRowHTML() {
    const rec = this.getIdBookRecord() || {};
    const expected = this.getExpectedIdCardCount();
    const st = rec.status || 'NONE';
    const editable = this.canEditDate();
    const nurseCnt = typeof rec.nurseReceivedCount === 'number' ? rec.nurseReceivedCount : (rec.sentCount ?? 0);

    let idCardHtml = '';
    if (st === 'RETURNED_TO_DORM') {
      const retCnt = rec.returnedCount ?? nurseCnt;
      idCardHtml = `
        <button type="button" onclick="window.ROLE_DORM.openIdCardBookSheet()" class="soft-card p-3.5 bg-[#ECFDF5] text-left flex flex-col justify-between gap-2 active:scale-[0.98] transition">
          <div class="flex items-center justify-between gap-1.5">
            <span class="w-8 h-8 rounded-xl bg-white text-[#059669] flex items-center justify-center shrink-0"><i data-lucide="check-circle-2" class="w-4 h-4"></i></span>
            <span class="plp-badge plp-badge-green !bg-white tnums">${retCnt} ใบ</span>
          </div>
          <div>
            <p class="plp-t-card text-[#065F46] leading-snug">✓ รับคืนครบ (${retCnt} ใบ)</p>
            <p class="text-[11px] text-[#065F46]/80 tnums mt-0.5">รับคืน ${esc(rec.returnedAt || '-')} น.</p>
          </div>
        </button>
      `;
    } else if (st === 'NURSE_RECEIVED') {
      idCardHtml = `
        <div class="soft-card p-3.5 text-left flex flex-col justify-between gap-2">
          <div class="flex items-center justify-between gap-1.5">
            <span class="w-8 h-8 rounded-xl bg-[#E6F1F4] text-[#3F8897] flex items-center justify-center shrink-0"><i data-lucide="id-card" class="w-4 h-4"></i></span>
            <span class="plp-badge plp-badge-neutral tnums">ที่พยบ. ${nurseCnt} ใบ</span>
          </div>
          <div>
            <p class="plp-t-card text-ink leading-snug">สมุดบัตร ปชช.</p>
            ${editable ? `
              <button type="button" onclick="window.ROLE_DORM.openIdCardBookSheet('return')" class="mt-2 w-full h-9 rounded-xl bg-[#059669] text-white font-bold text-xs active:scale-95 transition">รับคืนแล้ว</button>
            ` : `<p class="text-[11px] text-muted mt-0.5">อยู่ที่เรือนพยาบาล</p>`}
          </div>
        </div>
      `;
    } else if (st === 'SENT_TO_NURSE') {
      idCardHtml = `
        <button type="button" onclick="window.ROLE_DORM.openIdCardBookSheet()" class="soft-card p-3.5 bg-sky-50 text-left flex flex-col justify-between gap-2 active:scale-[0.98] transition">
          <div class="flex items-center justify-between gap-1.5">
            <span class="w-8 h-8 rounded-xl bg-white text-sky-700 flex items-center justify-center shrink-0"><i data-lucide="send" class="w-4 h-4"></i></span>
            <span class="plp-badge !bg-white !text-sky-800 tnums">${rec.sentCount ?? 0} ใบ</span>
          </div>
          <div>
            <p class="plp-t-card text-sky-950 leading-snug">สมุดบัตร ปชช.</p>
            <p class="text-[11px] text-sky-800 font-semibold mt-0.5 tnums">ส่งแล้ว ${rec.sentCount ?? 0} ใบ · รอพยบ.รับ</p>
          </div>
        </button>
      `;
    } else {
      idCardHtml = `
        <div class="soft-card p-3.5 text-left flex flex-col justify-between gap-2">
          <div class="flex items-center justify-between gap-1.5">
            <span class="w-8 h-8 rounded-xl bg-[#EBF1F6] text-[#203A3C] flex items-center justify-center shrink-0"><i data-lucide="id-card" class="w-4 h-4"></i></span>
            <span class="plp-badge plp-badge-neutral tnums">${expected} ใบ</span>
          </div>
          <div>
            <p class="plp-t-card text-ink leading-snug">สมุดบัตร ปชช.</p>
            ${editable ? `
              <button type="button" onclick="window.ROLE_DORM.openIdCardBookSheet('send')" class="mt-2 w-full h-9 rounded-xl bg-[#203A3C] text-white font-bold text-xs active:scale-95 transition">ส่งเรือนพยบ.</button>
            ` : `<p class="text-[11px] text-muted mt-0.5">ยังไม่ส่งเรือนพยบ.</p>`}
          </div>
        </div>
      `;
    }

    const appts = this.currentStatusDoc?.appointments || {};
    const near = this.students
      .map(s => ({ st: s, ap: appts[s.id] }))
      .filter(({ ap }) => ap?.date && daysBetweenISO(this.dateISO, ap.date) >= 0 && daysBetweenISO(this.dateISO, ap.date) <= 7)
      .sort((a, b) => (a.ap.date || '').localeCompare(b.ap.date || ''));

    return `
      <div class="grid grid-cols-2 gap-3">
        ${idCardHtml}

        <button type="button" onclick="window.ROLE_DORM.openQuickApptPickerSheet()" class="soft-card p-3.5 text-left flex flex-col justify-between gap-2 active:scale-[0.98] transition">
          <div class="flex items-center justify-between gap-1.5">
            <span class="w-8 h-8 rounded-xl bg-[#EBF1F6] text-[#203A3C] flex items-center justify-center shrink-0"><i data-lucide="calendar-clock" class="w-4 h-4"></i></span>
            <span class="plp-badge ${near.length ? 'plp-badge-amber' : 'plp-badge-neutral'} tnums">${near.length} คนใน 7 วัน</span>
          </div>
          <div>
            <p class="plp-t-card text-[#203A3C] leading-snug">นัดพบแพทย์</p>
            <p class="text-[11px] text-[#5E7275] mt-0.5 line-clamp-2 tnums">${near.length ? esc(near.map(x => `${x.st.nickname} (${formatThaiDate(x.ap.date)})`).join(' · ')) : 'แตะเพื่อดูหรืออัปเดตใบนัด'}</p>
          </div>
        </button>
      </div>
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
    const needBaseline = editable && this.currentStatusLoaded && !this.currentStatusDoc?.initialized && this.students.length > 0;
    const ho = this.getHandoverItems();
    const sportDormPending = (this.sportDoc?.entries || []).filter(e => e.dormId === this.dormId && e.sentToDorm && !e.dormConfirmed);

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
          { step: 3, title: 'แม่บ้านเช้า & ส่งยอด', sub: morningLockedDone ? `ยืนยันแล้ว ${this.draftPub.confirmedAt || '-'} น.${this.draftPub.confirmedMorningBy ? ` · ${this.draftPub.confirmedMorningBy}` : ''}` : (this.draftPriv.hk?.morning ? `แม่บ้าน: ${this.draftPriv.hk.morning}` : 'รอยืนยันส่งยอดเช้า'), done: morningLockedDone }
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
              { step: 3, title: 'แม่บ้านกลางวัน–เย็น & ปิดวัน', sub: eveningLockedDone ? `ยืนยันแล้ว ${this.draftPub.confirmedEveningAt || '-'} น.${this.draftPub.confirmedEveningBy ? ` · ${this.draftPub.confirmedEveningBy}` : ''}` : 'รอยืนยันส่งยอดเย็น', done: eveningLockedDone }
            ];
          })();

    const teamMembersList = (team.displayNames && team.displayNames.length) ? team.displayNames : ['ยังไม่กำหนดชื่อครูเวร'];

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        <!-- ชั้น 1: แถบวันที่ 7 วัน -->
        ${this.renderWeeklyStripHTML()}
        ${!editable ? renderReadOnlyBannerHTML(this.dateISO) : ''}

        ${(this.reReportNotice?.morning || this.reReportNotice?.evening) ? (() => {
          const pLbl = [this.reReportNotice.morning ? 'รอบเช้า' : '', this.reReportNotice.evening ? 'รอบเย็น' : ''].filter(Boolean).join('และ');
          const targetP = this.reReportNotice.evening ? 'evening' : 'morning';
          return `
            <div class="rounded-2xl plp-elevated bg-sky-50 px-3.5 py-2.5 flex items-center justify-between gap-2 text-sky-950">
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

        ${needBaseline ? `
          <section class="soft-card plp-elevated p-4 bg-amber-50/95 space-y-2.5">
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

        ${!this.students.length ? `
          <div class="soft-card p-8 text-center text-muted">
            <p class="font-bold text-sm text-ink">ยังไม่มีรายชื่อนักเรียนในหอ${dm.short}</p>
            <p class="mt-1">กรุณาให้ผู้ดูแลระบบซิงก์รายชื่อนักเรียนก่อนนะคะ</p>
          </div>
        ` : `
          <!-- ชั้น 2: Hero Card + เช็กลิสต์ 3 ขั้นตอน -->
          ${this.renderTimeHeroCardHTML(counts)}

          <section class="soft-card overflow-hidden divide-y divide-line/60">
            ${checklistItems.map(it => `
              <button type="button" onclick="window.ROLE_DORM.openWizard('${this.period}', ${it.step})" class="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-canvas/50 active:bg-canvas transition">
                <div class="flex items-center gap-3 min-w-0">
                  <span class="w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-xs font-bold tnums ${it.done ? 'bg-[#ECFDF5] text-[#065F46]' : 'bg-[#EBF1F6] text-muted'}">
                    ${it.done ? '<i data-lucide="check" class="w-4 h-4"></i>' : it.step}
                  </span>
                  <div class="min-w-0">
                    <p class="plp-t-card text-ink truncate">${it.title}</p>
                    <p class="text-muted truncate tnums mt-0.5">${it.sub}</p>
                  </div>
                </div>
                <i data-lucide="chevron-right" class="w-4 h-4 text-muted shrink-0"></i>
              </button>
            `).join('')}
          </section>

          ${(() => {
            const mRec = this.dutyDoc?.morning?.[this.dormId];
            const eRec = this.dutyDoc?.evening?.[this.dormId];
            const showBar = this.period !== 'noon';
            if (!showBar) return '';
            const isM = this.period === 'morning';
            const rec = isM ? mRec : eRec;
            const doneDuty = Boolean(rec?.done);
            return `
              <div class="soft-card px-3.5 py-2.5 flex items-center justify-between gap-2 text-[11.5px]">
                <div class="flex items-center gap-2 min-w-0">
                  <span class="w-2 h-2 rounded-full shrink-0 ${doneDuty ? 'bg-[#059669]' : 'bg-slate-300'}"></span>
                  <span class="font-bold text-ink shrink-0">${isM ? 'ครูเวรรับเช้า' : 'ครูเวรส่งเย็น'}</span>
                  <span class="text-muted truncate tnums">${doneDuty ? `${esc(rec.time || '-')} น. · ${esc(rec.displayBy || rec.actorName || '-')}` : 'รอครูเวรประจำวันบันทึก'}</span>
                </div>
                <span class="plp-badge ${doneDuty ? 'plp-badge-green' : 'plp-badge-neutral'} !py-0.5 !px-2 text-[10px] shrink-0">${doneDuty ? 'เรียบร้อย ✓' : 'รอรับ–ส่ง'}</span>
              </div>
            `;
          })()}

          <!-- ช่วงบ่าย–เย็น: ดันการ์ดรับนักเรียนกีฬาเย็นขึ้นมาเด่นทันทีเมื่อครูกีฬาส่งกลับหอ -->
          ${sportDormPending.length ? `
            <section class="soft-card plp-elevated p-4 bg-amber-50/95 space-y-2">
              <div class="flex items-center justify-between gap-2">
                <p class="font-display font-bold text-sm text-amber-950 tnums">กีฬาเย็นส่งกลับหอ (${sportDormPending.length} คน)</p>
                ${editable ? `<button type="button" onclick="window.ROLE_DORM.confirmSportReturn()" class="px-3.5 py-1.5 rounded-full bg-amber-600 text-white font-display font-bold active:scale-95 transition">รับเข้าหอครบ</button>` : ''}
              </div>
              <p class="text-amber-900 leading-relaxed">${sportDormPending.map(e => `${esc(e.nickname)} (${esc(e.className)})`).join(', ')}</p>
            </section>
          ` : ''}

          <!-- ชั้น 3: สมุดบัตร ปชช. (4 สถานะ) คู่กับ วันนัดพบแพทย์ -->
          ${this.renderIdBookAndApptRowHTML()}

          <!-- ชั้น 4: การ์ดเฝ้าระวัง / ส่งมอบเวร -->
          ${ho.total > 0 ? `
            <section class="soft-card plp-elevated p-4">
              <div class="flex items-center justify-between gap-2">
                <button type="button" onclick="window.ROLE_DORM.handoverOpen=!window.ROLE_DORM.handoverOpen;const c=document.getElementById('dormHandoverCollapse');if(c)c.classList.toggle('is-open',window.ROLE_DORM.handoverOpen);const ic=document.getElementById('dormHandoverChev');if(ic)ic.style.transform=window.ROLE_DORM.handoverOpen?'rotate(180deg)':'';" class="flex items-center gap-1.5 font-bold text-sm text-[#203A3C]">
                  <span class="w-2.5 h-2.5 rounded-full bg-rose-500 shrink-0"></span>
                  <span class="tnums">เฝ้าระวัง / ส่งมอบเวร (${ho.total})</span>
                  <i id="dormHandoverChev" data-lucide="chevron-down" class="w-4 h-4 text-muted transition-transform duration-150" style="${this.handoverOpen ? 'transform:rotate(180deg);' : ''}"></i>
                </button>
                <button type="button" onclick="window.ROLE_DORM.copyHandoverSummary()" class="shrink-0 px-2.5 py-1 rounded-full bg-[#EBF1F6] text-ink font-semibold flex items-center gap-1">
                  <i data-lucide="copy" class="w-3 h-3"></i> คัดลอก
                </button>
              </div>
              <div id="dormHandoverCollapse" class="plp-collapse ${this.handoverOpen ? 'is-open' : ''}">
                <div class="space-y-1.5 pt-2.5">
                  ${ho.hospList.map(st => `
                    <div class="bg-[#F2F7FD] rounded-2xl p-2.5 flex items-center justify-between gap-2">
                      <div class="min-w-0 flex items-center gap-1.5 flex-wrap"><span class="plp-badge plp-badge-red !py-0.5 !px-2 text-[10px]">อยู่ รพ.</span> <span class="truncate">${formatStudentNameHTML(st)}</span></div>
                      <button onclick="window.ROLE_DORM.openEmergencyCard('${esc(st.id)}')" class="shrink-0 px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 font-semibold text-[11px]">ฉุกเฉิน</button>
                    </div>
                  `).join('')}
                  ${ho.infList.map(st => `
                    <div class="bg-[#F2F7FD] rounded-2xl p-2.5 flex items-center justify-between gap-2">
                      <div class="min-w-0 flex items-center gap-1.5 flex-wrap"><span class="plp-badge plp-badge-amber !py-0.5 !px-2 text-[10px]">เรือนพยบ.</span> <span class="truncate">${formatStudentNameHTML(st)}</span></div>
                      <button onclick="window.ROLE_DORM.openEmergencyCard('${esc(st.id)}')" class="shrink-0 px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 font-semibold text-[11px]">ฉุกเฉิน</button>
                    </div>
                  `).join('')}
                  ${ho.careList.map(c => {
                    const st = this.students.find(x => x.id === c.studentId) || c;
                    return `
                      <div class="bg-[#F2F7FD] rounded-2xl p-2.5 space-y-0.5">
                        <div class="flex justify-between gap-2"><span class="truncate">${formatStudentNameHTML(st)}</span><span class="plp-badge plp-badge-neutral !bg-white shrink-0 text-[10px]">${esc(normalizeCaseStatus(c.status))}</span></div>
                        ${c.continuousCare ? `<p class="text-rose-700 font-semibold leading-snug">เฝ้าระวัง: ${esc(c.continuousCare)}</p>` : ''}
                      </div>
                    `;
                  }).join('')}
                  ${ho.pendingList.map(p => `
                    <div class="bg-[#F2F7FD] rounded-2xl p-2.5 flex items-center justify-between gap-2">
                      <div class="min-w-0"><span class="plp-badge plp-badge-amber !py-0.5 !px-2 text-[10px]">ของค้างหอ</span> <b class="text-ink">${esc(p.name)}</b> · ${esc(p.itemsText)}</div>
                      <button onclick="window.ROLE_DORM.tab='inout';window.APP.render();" class="shrink-0 text-amber-800 font-semibold">จัดการ ›</button>
                    </div>
                  `).join('')}
                </div>
              </div>
            </section>
          ` : ''}
        `}

        <!-- ท้ายหน้า: รายชื่อครูเวรขึ้นบรรทัดใหม่ครบทุกคน ไม่โดนตัดคำ -->
        <section class="soft-card p-3.5 flex items-start justify-between gap-3 text-[11.5px]">
          <div class="space-y-0.5 text-muted">
            <p class="font-bold text-[#203A3C]">ครูเวร${esc(team.teamNo)}</p>
            ${teamMembersList.map(n => `<p class="text-[#203A3C]/85 leading-relaxed">• ${esc(n)}</p>`).join('')}
          </div>
          ${editable ? `<button type="button" onclick="window.ROLE_DORM.openBaselineSetupSheet()" class="shrink-0 px-3 py-1.5 rounded-full bg-[#EBF1F6] font-semibold text-ink">ตั้งต้นสถานะ</button>` : ''}
        </section>
      </div>
    `;
  },

  renderDailyWizard(root) {
    const dm = getDorm(this.dormId);
    const editable = this.canEditDate();
    const isMorning = this.period === 'morning';
    const isNoon = this.period === 'noon';
    const curStep = isMorning ? this.morningStep : isNoon ? 1 : this.eveningStep;
    const progress = isNoon ? 100 : Math.round((curStep / 3) * 100);
    const steps = isMorning
      ? [{ n: 1, label: 'ยอด·ยา' }, { n: 2, label: 'ไข้·อารมณ์' }, { n: 3, label: 'ปิดรอบ' }]
      : [{ n: 1, label: 'ยอด·ยา' }, { n: 2, label: 'ไข้·อาการ' }, { n: 3, label: 'ปิดวัน' }];

    const stepAnimCls = this._wizardAnimDir === 'next' ? 'plp-slide-next' : this._wizardAnimDir === 'prev' ? 'plp-slide-prev' : '';
    this._wizardAnimDir = '';

    root.innerHTML = `
      <div class="space-y-4">
        ${!editable ? renderReadOnlyBannerHTML(this.dateISO) : ''}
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
                      <span class="w-5 h-5 rounded-full text-[11px] flex items-center justify-center tnums ${active ? 'text-white' : done ? 'bg-[#ECFDF5] text-[#065F46]' : 'bg-[#EBF1F6] text-muted'}" style="${active ? `background:${dm.main};` : ''}">${done ? '✓' : s.n}</span>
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

        <div id="dormWizardBody" class="${stepAnimCls}"></div>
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
        <section class="soft-card p-4 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <p class="font-bold text-sm text-ink tnums">อยู่หอ ${counts.inSchool} · กลับบ้าน ${counts.atHome} · พยบ. ${counts.sick} · รพ. ${counts.hospital}</p>
            <button type="button" onclick="window.ROLE_DORM.morningShowStatusList=!window.ROLE_DORM.morningShowStatusList;window.APP.render();" class="shrink-0 px-3 py-1.5 rounded-full bg-[#EBF1F6] font-semibold text-ink">
              ${showList ? 'ซ่อนรายชื่อ' : 'แสดงรายชื่อ'}
            </button>
          </div>

          ${renderSearchBoxHTML({
            id: 'morningStep1SearchInp',
            value: this.search,
            oninputExpr: 'window.ROLE_DORM.filterMorningStep1Dom(this.value)',
            placeholder: 'ค้นหาชื่อเด็กที่ไม่มาหรือหาย เพื่อแก้สถานะ...',
            bgClass: 'bg-[#EBF1F6]'
          })}

          ${editable ? `
            <button type="button" onclick="window.ROLE_DORM.confirmAttendanceStep('morning')" class="plp-btn-checkall w-full ${this.attConfirmedMorning ? 'is-done' : ''}">
              <i data-lucide="${this.attConfirmedMorning ? 'check-circle-2' : 'check'}" class="w-4 h-4"></i>
              <span>${this.attConfirmedMorning ? 'ยืนยันยอดเช้าแล้ว ✓' : 'ยืนยันยอดเช้า'}</span>
            </button>
          ` : ''}

          ${showList ? `
            <div id="dormStep1List" class="divide-y divide-line/60 pt-1 max-h-96 overflow-y-auto">
              ${this.students.map(st => {
                const s = this.draftPub.statuses[st.id] || 'IN_SCHOOL';
                const hay = `${st.nickname} ${st.fullName || ''} ${st.fullNameNoTitle} ${st.className}`.toLowerCase();
                const hide = (q && !hay.includes(q)) ? 'style="display:none;"' : '';
                const appt = this.currentStatusDoc?.appointments?.[st.id];
                const nearAppt = appt?.date && daysBetweenISO(this.dateISO, appt.date) >= 0 && daysBetweenISO(this.dateISO, appt.date) <= 7;

                return `
                  <div data-stu-row data-hay="${esc(hay)}" ${hide} class="py-3 space-y-2.5">
                    <button type="button" onclick="window.ROLE_DORM.openStudentDetailSheet('${esc(st.id)}')" class="w-full flex items-center justify-between gap-2 text-left">
                      <div class="flex items-center gap-2.5 min-w-0">
                        ${avatarHTML(st, 'sm')}
                        <div class="min-w-0">
                          <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
                          <div class="flex flex-wrap items-center gap-1 mt-0.5">
                            ${nearAppt ? `<span class="plp-badge plp-badge-amber !py-0.5 !px-2 text-[10px]">นัดหมอ ${formatThaiDate(appt.date)}</span>` : ''}
                            ${st.foodAllergy ? `<span class="plp-badge plp-badge-red !py-0.5 !px-2 text-[10px]">แพ้: ${esc(st.foodAllergy)}</span>` : ''}
                          </div>
                        </div>
                      </div>
                      <i data-lucide="chevron-right" class="w-4 h-4 text-muted shrink-0"></i>
                    </button>
                    <div class="grid grid-cols-4 gap-1.5">
                      ${[['IN_SCHOOL','อยู่หอ'],['AT_HOME','กลับบ้าน'],['INFIRMARY','พยบ.'],['HOSPITAL','รพ.']].map(([k, lbl]) => `
                        <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.setStudentField('status','${esc(st.id)}','${k}')" class="h-10 rounded-2xl font-semibold transition ${s === k ? 'text-white' : 'bg-[#EBF1F6] text-ink'} ${editable ? '' : 'opacity-70'}" style="${s === k ? `background:${k==='AT_HOME'?'#475569':k==='HOSPITAL'?'#7E22CE':k==='INFIRMARY'?'#D97706':dm.main};` : ''}">${lbl}</button>
                      `).join('')}
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          ` : ''}
        </section>

        <section class="soft-card p-4 space-y-3">
          <h3 class="plp-t-card text-ink tnums">ยามื้อเช้า (${medDone}/${morningMeds.length} คน)</h3>
          ${morningMeds.length && editable ? `
            <button type="button" onclick="window.ROLE_DORM.confirmAllMedsStep('morning')" class="plp-btn-checkall w-full ${allMedsTaken ? 'is-done' : ''}">
              <i data-lucide="${allMedsTaken ? 'check-circle-2' : 'check'}" class="w-4 h-4"></i>
              <span>${allMedsTaken ? 'ยืนยันยาเช้าแล้ว ✓' : 'ยืนยันยาเช้าทั้งหมด'}</span>
            </button>
          ` : ''}
          <div class="divide-y divide-line/60">
            ${morningMeds.map(st => this.renderSimpleMedRow(st, 'morning')).join('') || '<p class="text-center text-muted py-4">ไม่มีนักเรียนที่ต้องรับประทานยามื้อเช้า</p>'}
          </div>
        </section>

        <button type="button" onclick="window.ROLE_DORM.openWizard('morning', 2)" class="plp-btn w-full text-white font-display font-bold text-sm" style="background:${dm.main};">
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
            <p class="plp-t-card ${isTaken ? 'opacity-60' : ''} truncate">${formatStudentNameHTML(st)}</p>
            <div class="text-xs text-muted mt-0.5 space-y-0.5">
              ${meds.map(m => `<p class="leading-snug">${esc(m.name)} · ${esc(m.doses[meal])} (${esc(m.timingLabel)})</p>`).join('')}
              ${prns.map(m => `<p class="text-purple-800 leading-snug">PRN · ${esc(m.name)}: ${esc(m.doses.prn)}</p>`).join('')}
            </div>
          </div>
        </button>
        <div class="flex items-center gap-2 shrink-0">
          ${allowWaitingBedtime ? `
            <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.markMed('${meal}','${esc(st.id)}','รอกินก่อนนอน')" class="h-9 px-2.5 rounded-full text-[11px] font-bold transition active:scale-95 ${isWait ? 'bg-indigo-600 text-white' : 'bg-[#EBF1F6] text-muted'}">รอกิน</button>
          ` : ''}
          <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.markMed('${meal}','${esc(st.id)}','กินแล้ว')" class="w-10 h-10 rounded-full flex items-center justify-center transition active:scale-90 ${isTaken ? 'bg-[#059669] text-white' : 'bg-[#E9EFF5] text-slate-400/75'}" title="${isTaken ? 'กินแล้ว' : 'แตะเมื่อกินแล้ว'}">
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

  /* ========================================================================
   * รอบเช้า ขั้น 2 (แก้ตามภาพที่ 2: ไร้ช่องว่างด้านล่าง + Auto-grow Textarea
   * + Friction Rescue + ซ่อนชิปตัวกรองที่เป็น 0)
   * ======================================================================== */
  renderMorningStep2(body) {
    const dm = getDorm(this.dormId);
    const editable = this.canEditDate();
    const feverTh = Number(this.app.getCfg().feverThreshold) || 37.5;
    const presentStudents = this.students.filter(st => (this.draftPub.statuses[st.id] || 'IN_SCHOOL') !== 'AT_HOME');
    const alertIds = new Set(this.infirmaryAlerts.map(c => c.studentId));
    const q = this.search.trim().toLowerCase();

    const unfilledCnt = presentStudents.filter(st => String(this.draftPub.morningTemps[st.id] || '').trim() === '').length;
    const filledRatio = presentStudents.length ? (presentStudents.length - unfilledCnt) / presentStudents.length : 0;
    const showFrictionRescue = presentStudents.length >= 3 && filledRatio >= 0.8 && unfilledCnt > 0 && this.morningFilter !== 'unfilled';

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

    const showUnfilledChip = unfilledCnt > 0 || this.morningFilter === 'unfilled';
    const showFeverChip = feverOrNoteCnt > 0 || this.morningFilter === 'fever';

    body.innerHTML = `
      <div class="space-y-4 text-xs">
        ${renderSearchBoxHTML({
          id: 'morningStep2SearchInp',
          value: this.search,
          oninputExpr: 'window.ROLE_DORM.filterMorningStep2Dom(this.value)',
          placeholder: 'ค้นหาชื่อเล่น หรือห้องเรียน...',
          bgClass: 'bg-white'
        })}

        ${(showUnfilledChip || showFeverChip || showFrictionRescue) ? `
          <div class="flex flex-wrap items-center gap-2">
            ${showFrictionRescue ? `
              <button type="button" onclick="window.ROLE_DORM.morningFilter='unfilled';window.APP.render();" class="px-3.5 h-9 rounded-full bg-amber-500 text-white font-display font-bold text-xs tnums plp-elevated active:scale-95 transition">
                เหลืออีก ${unfilledCnt} คน (แตะดู)
              </button>
            ` : showUnfilledChip ? `
              <button type="button" onclick="window.ROLE_DORM.morningFilter=window.ROLE_DORM.morningFilter==='unfilled'?'all':'unfilled';window.APP.render();" class="px-3.5 h-9 rounded-full font-display font-bold text-xs tnums transition ${this.morningFilter==='unfilled' ? 'bg-amber-500 text-white' : 'bg-white text-ink'}">
                ยังไม่กรอก (${unfilledCnt})
              </button>
            ` : ''}
            ${showFeverChip ? `
              <button type="button" onclick="window.ROLE_DORM.morningFilter=window.ROLE_DORM.morningFilter==='fever'?'all':'fever';window.APP.render();" class="px-3.5 h-9 rounded-full font-display font-bold text-xs tnums transition ${this.morningFilter==='fever' ? 'bg-rose-600 text-white' : 'bg-white text-ink'}">
                มีไข้/มีอาการ (${feverOrNoteCnt})
              </button>
            ` : ''}
          </div>
        ` : ''}

        ${(() => {
          const ovList = presentStudents.map(st => ({ st, ov: this.getOvernightIssue(st.id) })).filter(x => x.ov);
          if (!ovList.length) return '';
          return `
            <section class="soft-card plp-elevated p-3.5 bg-amber-50/90 space-y-2.5">
              <div class="flex items-center justify-between gap-2">
                <p class="font-bold text-sm text-amber-950">ติดตามอาการจากเมื่อคืน (${ovList.length} คน)</p>
                ${editable ? `<button type="button" onclick="window.ROLE_DORM.copyAllOvernightToMorning()" class="px-2.5 py-1 rounded-full bg-white text-amber-900 font-bold text-[11px] shrink-0">คัดลอกทั้งหมด</button>` : ''}
              </div>
              <div class="space-y-2">
                ${ovList.map(({ st, ov }) => {
                  const fu = this.draftPub.overnightFollowUp?.[st.id] || '';
                  const copied = fu === 'PERSISTING' && Boolean((this.draftPub.morningNotes[st.id] || '').trim());
                  return `
                    <div class="bg-white rounded-2xl p-2.5 space-y-1.5">
                      <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
                      <p class="text-[11px] text-rose-700 leading-snug">${esc(ov.summary)}</p>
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
            const isSleepOpen = Boolean(this.expandedSleepMap[st.id]);
            const isNoteOpen = Boolean(this.expandedNoteMap[st.id] || isFever || note.trim());
            const hay = `${st.nickname} ${st.fullName || ''} ${st.fullNameNoTitle} ${st.className}`.toLowerCase();
            const hide = (q && !hay.includes(q)) ? 'style="display:none;"' : '';

            return `
              <div data-stu-row data-hay="${esc(hay)}" ${hide} class="soft-card p-4 ${isFever ? 'ring-1 ring-rose-300' : ''}">
                <div class="space-y-2.5">
                  <div class="flex items-center justify-between gap-2">
                    <button type="button" onclick="window.ROLE_DORM.openStudentDetailSheet('${esc(st.id)}')" class="flex items-center gap-2.5 min-w-0 text-left">
                      ${avatarHTML(st, 'sm', isFever || Boolean(ov))}
                      <div class="min-w-0">
                        <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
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

                  <div class="space-y-1">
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
                    <p id="moodDesc_${esc(st.id)}" class="text-[11px] text-muted px-0.5">${esc(mv.desc)}</p>
                  </div>

                  <!-- แถวกระชับ 1 บรรทัด: เวลานอน–ตื่น + ปุ่ม + อาการ -->
                  <div class="flex items-center justify-between gap-2">
                    <button type="button" onclick="window.ROLE_DORM.toggleSleepExpandDom('${esc(st.id)}')" class="flex items-center gap-1.5 text-[11.5px] text-muted hover:text-ink transition tnums min-w-0">
                      <i data-lucide="moon" class="w-3.5 h-3.5 text-[#3F8897] shrink-0"></i>
                      <span id="sleepLineSummary_${esc(st.id)}" class="truncate">นอน ${esc(se.bed)}–${esc(se.wake)} (${sleepHrs ?? '-'} ชม.${lowSleep ? ' · <span class="text-purple-700 font-bold">นอนน้อย</span>' : ''})</span>
                      <span class="text-[#3F8897] font-bold shrink-0">· แก้</span>
                    </button>
                    <button type="button" onclick="window.ROLE_DORM.toggleNoteExpandDom('${esc(st.id)}')" class="shrink-0 px-2.5 py-1 rounded-full bg-[#EBF1F6] text-ink font-bold text-[11px] active:scale-95 transition">
                      + อาการ
                    </button>
                  </div>
                </div>

                <!-- กลุ่มกล่องพับแยกออกจาก space-y (ตอนพับกินพื้นที่ 0px ไม่มีช่องว่างด้านล่าง) -->
                <div class="plp-collapse-group">
                  <div id="sleepCollapse_${esc(st.id)}" class="plp-collapse ${isSleepOpen ? 'is-open' : ''}">
                    <div class="grid grid-cols-2 gap-2 pt-2.5">
                      <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.openSleepTimePicker('${esc(st.id)}','bed')" class="plp-picker-btn tnums">
                        <span class="text-[11px] text-muted font-normal">เข้านอน</span>
                        <span id="sleep_bed_lbl_${esc(st.id)}">${esc(se.bed)} น.</span>
                      </button>
                      <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.openSleepTimePicker('${esc(st.id)}','wake')" class="plp-picker-btn tnums">
                        <span class="text-[11px] text-muted font-normal">ตื่นนอน</span>
                        <span id="sleep_wake_lbl_${esc(st.id)}">${esc(se.wake)} น.</span>
                      </button>
                    </div>
                  </div>

                  <div id="mNoteCollapse_${esc(st.id)}" class="plp-collapse ${isNoteOpen ? 'is-open' : ''}">
                    <div class="pt-2.5">
                      <textarea rows="1" ${editable ? '' : 'disabled'} id="mNoteInp_${esc(st.id)}" oninput="window.plpAutoGrow(this);window.ROLE_DORM.setStudentField('note','${esc(st.id)}',this.value)" placeholder="พิมพ์อาการ / การดูแลส่งต่อพยาบาล..." class="plp-autogrow">${esc(note)}</textarea>
                    </div>
                  </div>

                  <div id="feverBox_morning_${esc(st.id)}" class="plp-collapse ${isFever ? 'is-open' : ''}">
                    <div id="feverBoxInner_morning_${esc(st.id)}">${isFever ? this.renderFeverCompactBoxInner('morning', st.id) : ''}</div>
                  </div>
                </div>
              </div>
            `;
          }).join('') || '<div class="soft-card p-8 text-center text-emerald-700 font-semibold">ไม่มีรายการในตัวกรองนี้ ✓</div>'}
        </div>

        <div class="grid grid-cols-3 gap-2 pt-1">
          <button type="button" onclick="window.ROLE_DORM.openWizard('morning', 1)" class="h-12 rounded-2xl bg-white font-semibold text-ink">← ย้อนกลับ</button>
          <button type="button" onclick="window.ROLE_DORM.openWizard('morning', 3)" class="col-span-2 h-12 rounded-2xl text-white font-display font-bold text-sm active:scale-[0.98] transition" style="background:${dm.main};">ถัดไป: ปิดรอบเช้า →</button>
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
    const editable = this.canEditDate();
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
          <h3 class="plp-t-section text-ink">สรุปความพร้อมก่อนส่งยอด</h3>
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
                <button type="button" onclick="window.ROLE_DORM.openWizard('morning', 2, 'fever')" class="px-3 py-1 rounded-full bg-white text-rose-800 font-display font-bold text-xs shrink-0">ดู/แก้ไข</button>
              </div>
              <div class="space-y-1 text-rose-950 leading-relaxed">
                ${feverOrNoteList.map(st => {
                  const t = this.draftPub.morningTemps[st.id];
                  const n = (this.draftPub.morningNotes[st.id] || '').trim();
                  return `<p>• ${formatStudentNameHTML(st)} — ${t ? `<b class="tnums">${esc(t)}°C</b>` : ''}${t && n ? ' · ' : ''}${esc(n)}</p>`;
                }).join('')}
              </div>
            </div>
          ` : ''}

          ${unfilledList.length ? `
            <div class="p-3.5 rounded-2xl bg-amber-50/90 space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <p class="font-display font-bold text-sm text-amber-950">ยังไม่กรอกอุณหภูมิ (${unfilledList.length} คน)</p>
                <button type="button" onclick="window.ROLE_DORM.openWizard('morning', 2, 'unfilled')" class="px-3 py-1 rounded-full bg-white text-amber-900 font-display font-bold text-xs shrink-0">ไปกรอก</button>
              </div>
              <div class="space-y-0.5 text-amber-950">
                ${unfilledList.map(st => `<p>• ${formatStudentNameHTML(st)}</p>`).join('')}
              </div>
            </div>
          ` : ''}

          ${unloggedMedList.length ? `
            <div class="p-3.5 rounded-2xl bg-amber-50/90 space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <p class="font-display font-bold text-sm text-amber-950">ยังไม่กินยามื้อเช้า (${unloggedMedList.length} คน)</p>
                <button type="button" onclick="window.ROLE_DORM.openWizard('morning', 1)" class="px-3 py-1 rounded-full bg-white text-amber-900 font-display font-bold text-xs shrink-0">ไปกรอก</button>
              </div>
              <div class="space-y-0.5 text-amber-950">
                ${unloggedMedList.map(st => `<p>• ${formatStudentNameHTML(st)}</p>`).join('')}
              </div>
            </div>
          ` : ''}
        </section>

        <section class="soft-card p-4 space-y-3">
          <h3 class="plp-t-section text-ink">ประเมินความสะอาดแม่บ้าน</h3>
          ${this.renderHkBlock('morning', 'ช่วงเช้า')}
        </section>

        <div class="grid ${editable ? 'grid-cols-3' : 'grid-cols-1'} gap-2 pt-1">
          <button type="button" onclick="window.ROLE_DORM.openWizard('morning', 2)" class="h-12 rounded-2xl bg-white font-semibold text-ink">← ย้อนกลับ</button>
          ${editable ? `
            <button type="button" onclick="window.ROLE_DORM.saveDaily(true, false)" class="col-span-2 h-12 rounded-2xl text-white font-display font-bold text-sm active:scale-[0.98] transition" style="background:${dm.main};">
              ✓ ยืนยันส่งรายงานเช้า
            </button>
          ` : ''}
        </div>
      </div>
    `;
  },

  renderNoonPeriod(body) {
    const dm = getDorm(this.dormId);
    const editable = this.canEditDate();
    const list = this.getMealStudents('afternoon');
    const done = list.filter(st => this.draftPriv.medLogs?.afternoon?.[st.id] === 'กินแล้ว').length;
    const allDone = list.length > 0 && done === list.length;

    body.innerHTML = `
      <div class="space-y-4 text-xs">
        <section class="soft-card p-4 space-y-3">
          <h3 class="plp-t-card text-ink tnums">ยามื้อกลางวัน (${done}/${list.length} คน)</h3>
          ${list.length && editable ? `
            <button type="button" onclick="window.ROLE_DORM.confirmAllMedsStep('afternoon')" class="plp-btn-checkall w-full ${allDone ? 'is-done' : ''}">
              <i data-lucide="${allDone ? 'check-circle-2' : 'check'}" class="w-4 h-4"></i>
              <span>${allDone ? 'ยืนยันยากลางวันแล้ว ✓' : 'ยืนยันยากลางวันทั้งหมด'}</span>
            </button>
          ` : ''}
          <div class="divide-y divide-line/60">
            ${list.map(st => this.renderSimpleMedRow(st, 'afternoon')).join('') || '<p class="text-center text-muted py-6">ไม่มีนักเรียนที่ต้องรับประทานยามื้อกลางวัน</p>'}
          </div>
        </section>

        ${editable ? `
          <button type="button" onclick="window.ROLE_DORM.saveDaily(false, false).then(() => window.ROLE_DORM.backToDailyHome())" class="w-full h-12 rounded-2xl text-white font-display font-bold text-sm" style="background:${dm.main};">
            ✓ บันทึกยามื้อกลางวัน
          </button>
        ` : ''}
      </div>
    `;
  },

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
          <section class="soft-card plp-elevated p-4 bg-amber-50/90 space-y-2">
            <div class="flex items-center justify-between gap-2">
              <p class="font-display font-bold text-sm text-amber-950">กีฬาเย็นส่งกลับหอ (${sportDorm.length} คน)</p>
              ${editable ? `<button type="button" onclick="window.ROLE_DORM.confirmSportReturn()" class="px-3 py-1.5 rounded-full bg-amber-600 text-white font-display font-bold">รับเข้าหอครบ</button>` : ''}
            </div>
            <p class="text-amber-900">${sportDorm.map(e => `${esc(e.nickname)} (${esc(e.className)})`).join(', ')}</p>
          </section>
        ` : ''}

        <section class="soft-card p-4 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <p class="font-bold text-sm text-ink tnums">อยู่หอ ${counts.inSchool} · กลับบ้าน ${counts.atHome} · พยบ. ${counts.sick} · รพ. ${counts.hospital}</p>
            <button type="button" onclick="window.ROLE_DORM.eveningShowStatus=!window.ROLE_DORM.eveningShowStatus;window.APP.render();" class="shrink-0 px-3 py-1.5 rounded-full bg-[#EBF1F6] font-semibold text-ink">
              ${showList ? 'ซ่อนรายชื่อ' : 'แสดงรายชื่อ'}
            </button>
          </div>
          ${renderSearchBoxHTML({
            id: 'eveningStep1SearchInp',
            value: this.eveningSearch,
            oninputExpr: 'window.ROLE_DORM.filterEveningStep1Dom(this.value)',
            placeholder: 'ค้นหาชื่อเด็กเพื่อแก้สถานะช่วงเย็น...',
            bgClass: 'bg-[#EBF1F6]'
          })}
          ${editable ? `
            <button type="button" onclick="window.ROLE_DORM.confirmAttendanceStep('evening')" class="plp-btn-checkall w-full ${this.attConfirmedEvening ? 'is-done' : ''}">
              <i data-lucide="${this.attConfirmedEvening ? 'check-circle-2' : 'check'}" class="w-4 h-4"></i>
              <span>${this.attConfirmedEvening ? 'ยืนยันยอดเย็นแล้ว ✓' : 'ยืนยันยอดเย็น'}</span>
            </button>
          ` : ''}

          ${showList ? `
            <div id="dormEveningStep1List" class="divide-y divide-line/60 pt-1 max-h-80 overflow-y-auto">
              ${this.students.map(st => {
                const s = this.draftPub.statuses[st.id] || 'IN_SCHOOL';
                const hay = `${st.nickname} ${st.fullName || ''} ${st.fullNameNoTitle} ${st.className}`.toLowerCase();
                const hide = (q && !hay.includes(q)) ? 'style="display:none;"' : '';
                return `
                  <div data-stu-row data-hay="${esc(hay)}" ${hide} class="py-2.5 space-y-2">
                    <button type="button" onclick="window.ROLE_DORM.openStudentDetailSheet('${esc(st.id)}')" class="w-full text-left">
                      <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
                    </button>
                    <div class="grid grid-cols-4 gap-1.5">
                      ${[['IN_SCHOOL','อยู่หอ'],['AT_HOME','กลับบ้าน'],['INFIRMARY','พยบ.'],['HOSPITAL','รพ.']].map(([k, lbl]) => `
                        <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.setStudentField('status','${esc(st.id)}','${k}')" class="h-10 rounded-2xl font-semibold transition ${s === k ? 'text-white' : 'bg-[#EBF1F6] text-ink'} ${editable ? '' : 'opacity-70'}" style="${s === k ? `background:${k==='AT_HOME'?'#475569':k==='HOSPITAL'?'#7E22CE':k==='INFIRMARY'?'#D97706':dm.main};` : ''}">${lbl}</button>
                      `).join('')}
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          ` : ''}
        </section>

        <section class="soft-card p-4 space-y-3">
          <h3 class="plp-t-card text-ink tnums">ยามื้อเย็น & ก่อนนอน (${combinedMedStudents.length} คน)</h3>
          ${(eveningMeds.length || bedtimeMeds.length) && editable ? `
            <div class="grid grid-cols-2 gap-2">
              <button type="button" onclick="window.ROLE_DORM.confirmAllMedsStep('evening')" ${eveningMeds.length ? '' : 'disabled'} class="plp-btn-checkall ${allEveTaken ? 'is-done' : ''}">
                ${allEveTaken ? 'ยืนยันยาเย็นแล้ว ✓' : 'ยืนยันยาเย็น'}
              </button>
              <button type="button" onclick="window.ROLE_DORM.confirmAllMedsStep('bedtime')" ${bedtimeMeds.length ? '' : 'disabled'} class="plp-btn-checkall ${allBedTaken ? 'is-done' : ''}">
                ${allBedTaken ? 'ยืนยันก่อนนอนแล้ว ✓' : 'ยืนยันก่อนนอน'}
              </button>
            </div>
          ` : ''}
          <div class="divide-y divide-line/60">
            ${combinedMedStudents.map(st => this.renderCombinedEveningBedtimeMedCard(st)).join('') || '<p class="text-center text-muted py-4">ไม่มีนักเรียนที่ต้องรับประทานยาเย็นหรือก่อนนอน</p>'}
          </div>
        </section>

        <button type="button" onclick="window.ROLE_DORM.openWizard('evening', 2)" class="plp-btn w-full text-white font-display font-bold text-sm" style="background:${dm.main};">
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
            <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
          </div>
        </button>
        ${hasEve ? `
          <div class="flex items-center justify-between gap-2">
            <p class="text-xs text-muted leading-snug"><b class="text-emerald-800">เย็น:</b> ${eveMeds.map(m => `${esc(m.name)} (${esc(m.doses.evening)})`).join(', ')}</p>
            <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.markMed('evening','${esc(st.id)}','กินแล้ว')" class="w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition active:scale-90 ${eveTaken ? 'bg-[#059669] text-white' : 'bg-[#E9EFF5] text-slate-400/75'}">
              <i data-lucide="check" class="w-4 h-4"></i>
            </button>
          </div>
        ` : ''}
        ${hasBed ? `
          <div class="flex items-center justify-between gap-2">
            <p class="text-xs text-muted leading-snug"><b class="text-indigo-800">ก่อนนอน:</b> ${[...bedMeds.map(m => `${esc(m.name)} (${esc(m.doses.bedtime)})`), ...prns.map(m => `PRN ${esc(m.name)}`)].join(', ')}</p>
            <div class="flex items-center gap-1.5 shrink-0">
              <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.markMed('bedtime','${esc(st.id)}','รอกินก่อนนอน')" class="h-9 px-2.5 rounded-full text-[11px] font-bold transition active:scale-95 ${bedWait ? 'bg-indigo-600 text-white' : 'bg-[#EBF1F6] text-muted'}">รอกิน</button>
              <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.markMed('bedtime','${esc(st.id)}','กินแล้ว')" class="w-10 h-10 rounded-full flex items-center justify-center transition active:scale-90 ${bedTaken ? 'bg-[#059669] text-white' : 'bg-[#E9EFF5] text-slate-400/75'}">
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
    const filledRatio = presentStudents.length ? (presentStudents.length - unfilledCnt) / presentStudents.length : 0;
    const showFrictionRescue = presentStudents.length >= 3 && filledRatio >= 0.8 && unfilledCnt > 0 && this.eveningFilter !== 'unfilled';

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

    const showUnfilledChip = unfilledCnt > 0 || this.eveningFilter === 'unfilled';
    const showFeverChip = feverOrNoteCnt > 0 || this.eveningFilter === 'fever';

    body.innerHTML = `
      <div class="space-y-4 text-xs">
        ${renderSearchBoxHTML({
          id: 'eveningStep2SearchInp',
          value: this.eveningSearch,
          oninputExpr: 'window.ROLE_DORM.filterEveningTempDom(this.value)',
          placeholder: 'ค้นหาชื่อเล่น หรือห้องเรียน...',
          bgClass: 'bg-white'
        })}

        ${(showUnfilledChip || showFeverChip || showFrictionRescue) ? `
          <div class="flex flex-wrap items-center gap-2">
            ${showFrictionRescue ? `
              <button type="button" onclick="window.ROLE_DORM.eveningFilter='unfilled';window.APP.render();" class="px-3.5 h-9 rounded-full bg-amber-500 text-white font-display font-bold text-xs tnums plp-elevated active:scale-95 transition">
                เหลืออีก ${unfilledCnt} คน (แตะดู)
              </button>
            ` : showUnfilledChip ? `
              <button type="button" onclick="window.ROLE_DORM.eveningFilter=window.ROLE_DORM.eveningFilter==='unfilled'?'all':'unfilled';window.APP.render();" class="px-3.5 h-9 rounded-full font-display font-bold text-xs tnums transition ${this.eveningFilter==='unfilled' ? 'bg-amber-500 text-white' : 'bg-white text-ink'}">
                ยังไม่กรอก (${unfilledCnt})
              </button>
            ` : ''}
            ${showFeverChip ? `
              <button type="button" onclick="window.ROLE_DORM.eveningFilter=window.ROLE_DORM.eveningFilter==='fever'?'all':'fever';window.APP.render();" class="px-3.5 h-9 rounded-full font-display font-bold text-xs tnums transition ${this.eveningFilter==='fever' ? 'bg-rose-600 text-white' : 'bg-white text-ink'}">
                มีไข้/มีอาการ (${feverOrNoteCnt})
              </button>
            ` : ''}
          </div>
        ` : ''}

        ${(() => {
          const mIssueList = presentStudents.map(st => {
            const mT = this.draftPub.morningTemps[st.id] || '';
            const mNote = (this.draftPub.morningNotes[st.id] || '').trim();
            const hasFev = !isNaN(parseFloat(mT)) && parseFloat(mT) >= feverTh;
            if (!hasFev && !mNote) return null;
            const summary = [hasFev ? `ไข้ ${mT}°C` : '', mNote].filter(Boolean).join(' · ');
            return { st, summary };
          }).filter(Boolean);
          if (!mIssueList.length) return '';
          return `
            <section class="soft-card plp-elevated p-3.5 bg-sky-50/90 space-y-2.5">
              <div class="flex items-center justify-between gap-2">
                <p class="font-bold text-sm text-sky-950">ติดตามอาการจากรอบเช้าวันนี้ (${mIssueList.length} คน)</p>
                ${editable ? `<button type="button" onclick="window.ROLE_DORM.copyAllMorningToEvening()" class="px-2.5 py-1 rounded-full bg-white text-sky-900 font-bold text-[11px] shrink-0">คัดลอกทั้งหมด</button>` : ''}
              </div>
              <div class="space-y-2">
                ${mIssueList.map(({ st, summary }) => {
                  const eVal = (this.draftPub.eveningNotes[st.id] || '').trim();
                  const copied = Boolean(eVal);
                  return `
                    <div class="bg-white rounded-2xl p-2.5 flex items-center justify-between gap-2">
                      <div class="min-w-0">
                        <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
                        <p class="text-[11px] text-rose-700 leading-snug">${esc(summary)}</p>
                      </div>
                      ${editable ? `<button id="btnCopyM2E_${esc(st.id)}" type="button" onclick="window.ROLE_DORM.copyMorningToEvening('${esc(st.id)}')" class="shrink-0 h-8 px-2.5 rounded-xl font-bold text-[11px] transition ${copied ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}">${copied ? '✓ คัดลอกแล้ว' : 'เหมือนเดิม (คัดลอก)'}</button>` : ''}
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
            const hay = `${st.nickname} ${st.fullName || ''} ${st.fullNameNoTitle} ${st.className}`.toLowerCase();
            const hide = (q && !hay.includes(q)) ? 'style="display:none;"' : '';

            return `
              <div data-stu-row data-hay="${esc(hay)}" ${hide} class="soft-card p-4 ${isFever ? 'ring-1 ring-rose-300' : ''}">
                <div class="space-y-2.5">
                  <div class="flex items-center justify-between gap-2">
                    <button type="button" onclick="window.ROLE_DORM.openStudentDetailSheet('${esc(st.id)}')" class="flex items-center gap-2.5 min-w-0 text-left">
                      ${avatarHTML(st, 'sm', isFever || hadMorningFever)}
                      <div class="min-w-0">
                        <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
                        <div class="flex flex-wrap gap-1 mt-0.5">
                          ${nurseAlert ? `<span class="plp-badge plp-badge-neutral !py-0.5 !px-2 text-[10px]">เฝ้าระวัง: ${esc(nurseAlert.continuousCare || normalizeCaseStatus(nurseAlert.status))}</span>` : ''}
                          ${hadMorningFever ? `<span class="plp-badge plp-badge-amber !py-0.5 !px-2 text-[10px] tnums">เช้ามีไข้ ${esc(mT)}°</span>` : ''}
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

                  <textarea rows="1" ${editable ? '' : 'disabled'} id="eNoteInp_${esc(st.id)}" oninput="window.plpAutoGrow(this);window.ROLE_DORM.setStudentField('eNote','${esc(st.id)}',this.value)" placeholder="พิมพ์อาการ / การดูแลเบื้องต้น..." class="plp-autogrow">${esc(eNote)}</textarea>
                </div>

                <div class="plp-collapse-group">
                  <div id="feverBox_evening_${esc(st.id)}" class="plp-collapse ${isFever ? 'is-open' : ''}">
                    <div id="feverBoxInner_evening_${esc(st.id)}">${isFever ? this.renderFeverCompactBoxInner('evening', st.id) : ''}</div>
                  </div>
                </div>
              </div>
            `;
          }).join('') || '<div class="soft-card p-8 text-center text-emerald-700 font-semibold">ไม่มีรายการในตัวกรองนี้ ✓</div>'}
        </div>

        <div class="grid grid-cols-3 gap-2 pt-1">
          <button type="button" onclick="window.ROLE_DORM.openWizard('evening', 1)" class="h-12 rounded-2xl bg-white font-semibold text-ink">← ย้อนกลับ</button>
          <button type="button" onclick="window.ROLE_DORM.openWizard('evening', 3)" class="col-span-2 h-12 rounded-2xl text-white font-display font-bold text-sm active:scale-[0.98] transition" style="background:${dm.main};">ถัดไป: ปิดวัน →</button>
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
          <h3 class="plp-t-section text-ink">สรุปความพร้อมก่อนปิดวัน</h3>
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
                <button type="button" onclick="window.ROLE_DORM.openWizard('evening', 2, 'fever')" class="px-3 py-1 rounded-full bg-white text-rose-800 font-display font-bold text-xs shrink-0">ดู/แก้ไข</button>
              </div>
              <div class="space-y-1 text-rose-950 leading-relaxed">
                ${feverOrNoteList.map(st => {
                  const t = this.draftPub.eveningTemps[st.id];
                  const n = (this.draftPub.eveningNotes[st.id] || '').trim();
                  return `<p>• ${formatStudentNameHTML(st)} — ${t ? `<b class="tnums">${esc(t)}°C</b>` : ''}${t && n ? ' · ' : ''}${esc(n)}</p>`;
                }).join('')}
              </div>
            </div>
          ` : ''}

          ${unfilledList.length ? `
            <div class="p-3.5 rounded-2xl bg-amber-50/90 space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <p class="font-display font-bold text-sm text-amber-950">ยังไม่กรอกอุณหภูมิ (${unfilledList.length} คน)</p>
                <button type="button" onclick="window.ROLE_DORM.openWizard('evening', 2, 'unfilled')" class="px-3 py-1 rounded-full bg-white text-amber-900 font-display font-bold text-xs shrink-0">ไปกรอก</button>
              </div>
              <div class="space-y-0.5 text-amber-950">
                ${unfilledList.map(st => `<p>• ${formatStudentNameHTML(st)}</p>`).join('')}
              </div>
            </div>
          ` : ''}
        </section>

        <section class="soft-card p-4 space-y-4">
          <h3 class="plp-t-section text-ink">ประเมินความสะอาดแม่บ้าน</h3>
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
            <textarea rows="2" ${editable ? '' : 'disabled'} oninput="window.plpAutoGrow(this);window.ROLE_DORM.draftPriv.dailyNote=this.value;window.ROLE_DORM.dirty=true;window.APP.refreshChrome();" placeholder="บันทึกประจำวันของหอนอน (ผู้บริหารเห็นในภาพรวม)..." class="plp-autogrow text-sm">${esc(this.draftPriv.dailyNote)}</textarea>
          </div>
        </section>

        <section class="soft-card p-4 flex items-center justify-between gap-2">
          <div>
            <p class="plp-t-card text-ink">แจ้งซ่อมอาคารหอนอน</p>
            <p class="text-muted">${openRepairs ? `รอซ่อม ${openRepairs} รายการ` : 'พบจุดชำรุดแจ้งได้ทันที'}</p>
          </div>
          ${editable ? `<button type="button" onclick="window.ROLE_DORM.openRepairSheet()" class="shrink-0 px-3.5 py-2 rounded-full bg-[#EBF1F6] font-display font-bold text-ink">+ แจ้งซ่อม</button>` : ''}
        </section>

        <div class="grid ${editable ? 'grid-cols-3' : 'grid-cols-1'} gap-2 pt-1">
          <button type="button" onclick="window.ROLE_DORM.openWizard('evening', 2)" class="h-12 rounded-2xl bg-white font-semibold text-ink">← ย้อนกลับ</button>
          ${editable ? `
            <button type="button" onclick="window.ROLE_DORM.saveDaily(false, true)" class="col-span-2 h-12 rounded-2xl text-white font-display font-bold text-sm active:scale-[0.98] transition" style="background:${dm.main};">
              ✓ ยืนยันส่งรายงานเย็น
            </button>
          ` : ''}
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
            <h3 class="plp-t-section truncate">${formatStudentNameHTML(st)}</h3>
            <p class="text-xs text-muted tnums">รหัส ${esc(st.id)}${weightVal ? ` · นน. ${weightVal} กก.` : ''}</p>
          </div>
        </div>
        <button onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3 overflow-y-auto flex-1 text-xs sheet-safe-pb">
        <div class="grid grid-cols-2 gap-2">
          <button onclick="window.ROLE_DORM.openStudentHistorySheet('${esc(st.id)}', true)" class="h-11 rounded-2xl bg-sky-50 text-sky-900 font-display font-bold text-xs flex items-center justify-center gap-1.5 active:scale-[0.98] transition">
            <i data-lucide="history" class="w-4 h-4"></i> ประวัติเจ็บป่วยย้อนหลัง
          </button>
          <button onclick="window.ROLE_DORM.openEmergencyCard('${esc(st.id)}')" class="h-11 rounded-2xl bg-rose-600 text-white font-display font-bold text-xs flex items-center justify-center gap-1.5 active:scale-[0.98] transition">
            <i data-lucide="ambulance" class="w-4 h-4"></i> การ์ดฉุกเฉินส่ง รพ.
          </button>
        </div>

        <div class="bg-[#F2F7FD] rounded-2xl p-3.5 space-y-2">
          <div class="flex items-center justify-between gap-2">
            <p class="font-bold text-sm text-ink flex items-center gap-1.5"><i data-lucide="calendar" class="w-4 h-4 text-muted"></i> วันนัดพบแพทย์</p>
            <button type="button" onclick="window.ROLE_DORM.openAppointmentSheet('${esc(st.id)}', true)" class="px-3 py-1 rounded-full bg-white text-ink font-bold text-xs">อัปเดตวันนัด</button>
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
          <div class="bg-[#EBF1F6] rounded-2xl p-3.5 space-y-1 leading-relaxed">
            <p class="font-display font-bold text-sm text-ink">ข้อมูลสุขภาพสำคัญ</p>
            ${med.drugAllergy ? `<p class="text-rose-700 font-semibold">แพ้ยา: ${esc(med.drugAllergy)}</p>` : ''}
            ${(med.medicalCondition || med.chronicDisease) ? `<p>โรคประจำตัว: ${esc(med.medicalCondition || med.chronicDisease)}</p>` : ''}
            ${(med.emergencyTel || med.guardianPhone) ? `<p class="tnums">เบอร์ฉุกเฉิน: ${esc(med.emergencyTel || med.guardianPhone)}</p>` : ''}
          </div>
        ` : ''}
      </div>
    `, false, false, false);
  },

  async confirmSportReturn() {
    if (!this.canEditDate()) return;
    const prevEntries = JSON.parse(JSON.stringify(this.sportDoc?.entries || []));
    const actorDisplay = this.getDormActorDisplay();
    const entries = prevEntries.map(e =>
      e.dormId === this.dormId && e.sentToDorm ? { ...e, dormConfirmed: true, dormConfirmedAt: nowHHMM(), dormConfirmedBy: actorDisplay } : e
    );
    await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries });
    showUndoToast('รับนักเรียนกีฬาเย็นเข้าหอครบแล้ว', async () => {
      await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries: prevEntries });
      this.app.toast('ยกเลิกการกดรับเข้าหอแล้วค่ะ', 'info');
    });
  },
/* ========================================================================
   * แท็บ 2: รับเข้า–ส่งออกหอนอน (Pre-entry ATK บนสุด + เว้นว่างของใช้ส่วนตัว)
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
    const editable = this.canEditDate();
    const q = (this.inOutSearch || '').trim().toLowerCase();
    const pendingEntries = Object.entries(this.draftPriv.pendingItems || {}).filter(([sid, item]) => {
      if (!q) return true;
      const st = this.students.find(x => x.id === sid);
      return `${item.name || ''} ${item.itemsText || ''} ${st?.className || ''}`.toLowerCase().includes(q);
    });
    const homeSinceMap = this.currentStatusDoc?.homeSince || {};
    const homeReasonsMap = this.currentStatusDoc?.homeReasons || {};
    const inOutLogs = Array.isArray(this.draftPub?.inOutLogs) ? this.draftPub.inOutLogs : [];
    const atkDaysLimit = Number(this.app.getCfg().atkReturnDays) || 7;
    const atHomeList = this.students.filter(st => (this.draftPub.statuses[st.id] || 'IN_SCHOOL') === 'AT_HOME');
    const inDormList = this.students.filter(st => (this.draftPub.statuses[st.id] || 'IN_SCHOOL') !== 'AT_HOME');

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        ${this.renderWeeklyStripHTML()}
        ${!editable ? renderReadOnlyBannerHTML(this.dateISO) : ''}

        ${renderSearchBoxHTML({
          id: 'dormInOutSearchInp',
          value: this.inOutSearch || '',
          oninputExpr: 'window.ROLE_DORM.filterInOutDom(this.value)',
          placeholder: 'ค้นหาชื่อเล่น ชื่อจริง หรือห้องเรียน...',
          bgClass: 'bg-white'
        })}

        ${pendingEntries.length ? `
          <section class="soft-card plp-elevated p-4 bg-amber-50/85 space-y-2.5">
            <h2 class="font-bold text-sm text-amber-950 tnums">ของค้างที่หอ (${pendingEntries.length})</h2>
            ${pendingEntries.map(([sid, item]) => `
              <div class="bg-white rounded-2xl p-3 flex items-center justify-between gap-2">
                <div class="min-w-0">
                  <p class="plp-t-card text-ink truncate">${esc(item.name)}</p>
                  <p class="text-amber-800 leading-snug">${esc(item.itemsText)} ${item.note ? `· ${esc(item.note)}` : ''}</p>
                </div>
                ${editable ? `<button type="button" onclick="window.ROLE_DORM.clearPendingItem('${esc(sid)}')" class="shrink-0 px-3 py-1.5 rounded-xl bg-[#203A3C] text-white font-semibold active:scale-95 transition">ส่งคืนแล้ว</button>` : ''}
              </div>
            `).join('')}
          </section>
        ` : ''}

        ${inOutLogs.length ? `
          <section class="soft-card p-4 space-y-2">
            <div class="flex items-center justify-between gap-2">
              <h3 class="plp-t-card text-ink tnums">เคลื่อนไหวระหว่างวัน (${formatThaiDate(this.dateISO)} · ${inOutLogs.length})</h3>
              <span class="text-[10.5px] text-muted tnums">ตัดรอบเช้า ${esc(this.getMorningCutoffTime())} น.</span>
            </div>
            <div class="space-y-1.5">
              ${inOutLogs.slice().sort((a, b) => String(a.time || '').localeCompare(String(b.time || ''))).map(lg => {
                const st = this.students.find(x => x.id === lg.studentId);
                const nameHtml = st ? formatStudentNameHTML(st) : `<b>${esc(lg.nickname || '-')}</b> <span class="text-muted">${esc(lg.className || '')}</span>`;
                return `
                  <div class="p-2.5 rounded-2xl bg-[#F2F7FD] flex items-center justify-between gap-2">
                    <div class="min-w-0">
                      <div class="flex items-center gap-1.5 flex-wrap">
                        <span class="plp-badge ${lg.action === 'IN' ? 'plp-badge-green' : 'plp-badge-amber'} !py-0.5 !px-2 text-[10px]">${lg.action === 'IN' ? 'รับเข้าหอ' : 'ส่งกลับบ้าน'}</span>
                        <b class="text-ink tnums">${esc(lg.time || '-')} น.</b>
                        <span class="truncate">${nameHtml}</span>
                      </div>
                      ${lg.reason ? `<p class="text-[11px] text-muted leading-snug mt-0.5">${esc(lg.reason)}</p>` : ''}
                      ${(lg.pickupRelation || lg.pickupName || lg.recordedBy) ? `
                        <p class="text-[10.5px] text-muted/90 mt-0.5 truncate">
                          ${(lg.pickupRelation || lg.pickupName) ? `ผู้มารับ: <b class="text-ink">${esc(lg.pickupRelation || '')}${lg.pickupName ? ` (${esc(lg.pickupName)})` : ''}</b>` : ''}${(lg.pickupRelation || lg.pickupName) && lg.recordedBy ? ' · ' : ''}${lg.recordedBy ? `บันทึกโดย ${esc(lg.recordedBy)}` : ''}
                        </p>
                      ` : ''}
                    </div>
                    ${editable ? `<button type="button" onclick="window.ROLE_DORM.confirmDeleteInOutLogSheet('${esc(lg.id)}')" class="w-8 h-8 rounded-xl bg-white text-muted hover:text-rose-600 flex items-center justify-center shrink-0" title="ลบรายการนี้">×</button>` : ''}
                  </div>
                `;
              }).join('')}
            </div>
          </section>
        ` : ''}

        <section class="soft-card p-4 space-y-2.5">
          <h3 class="plp-t-card text-ink tnums">รับกลับเข้าหอนอน (${atHomeList.length} คน)</h3>
          ${atHomeList.map(st => {
            const since = homeSinceMap[st.id] || '';
            const reason = homeReasonsMap[st.id] || '';
            const daysAway = since ? daysBetweenISO(since, this.dateISO) : 0;
            const needAtk = daysAway >= atkDaysLimit;
            const hay = `${st.nickname} ${st.fullName || ''} ${st.fullNameNoTitle} ${st.className} ${reason}`.toLowerCase();
            return `
              <div data-inout-row data-hay="${esc(hay)}" ${q && !hay.includes(q) ? 'style="display:none;"' : ''} class="p-3 rounded-2xl ${needAtk ? 'bg-amber-50/80' : 'bg-[#F2F7FD]'} flex items-center justify-between gap-2">
                <div class="flex items-center gap-2.5 min-w-0">
                  ${avatarHTML(st, 'sm')}
                  <div class="min-w-0">
                    <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
                    <p class="text-[11px] text-muted truncate tnums">${since ? `กลับตั้งแต่ ${formatThaiDateBE(since)}` : 'ไม่ทราบวันที่กลับ'}${reason ? ` · ${esc(reason)}` : ''}</p>
                    ${needAtk ? `<span class="inline-block mt-1 plp-badge plp-badge-red !py-0.5 !px-2 text-[10.5px] tnums">หยุด ${daysAway} วัน (ตรวจ ATK)</span>` : ''}
                  </div>
                </div>
                ${editable ? `
                  <div class="flex items-center gap-1.5 shrink-0">
                    <button type="button" onclick="window.ROLE_DORM.openEditHomeInfoSheet('${esc(st.id)}')" class="h-10 px-2.5 rounded-2xl bg-white text-ink font-semibold text-xs active:scale-95 transition">แก้ไข</button>
                    <button type="button" onclick="window.ROLE_DORM.openReceiveSheet('${esc(st.id)}', ${daysAway})" class="h-10 px-3 rounded-2xl bg-[#203A3C] text-white font-semibold active:scale-95 transition">รับเข้าหอ</button>
                  </div>
                ` : ''}
              </div>
            `;
          }).join('') || '<p class="text-center text-muted py-4">ไม่พบรายชื่อนักเรียนกลับบ้าน</p>'}
        </section>

        <section class="soft-card p-4 space-y-2.5">
          <h3 class="plp-t-card text-ink tnums">ส่งนักเรียนกลับบ้าน (${inDormList.length} คน)</h3>
          <div class="space-y-2 max-h-80 overflow-y-auto">
            ${inDormList.map(st => {
              const hay = `${st.nickname} ${st.fullName || ''} ${st.fullNameNoTitle} ${st.className}`.toLowerCase();
              return `
                <div data-inout-row data-hay="${esc(hay)}" ${q && !hay.includes(q) ? 'style="display:none;"' : ''} class="p-3 rounded-2xl bg-[#F2F7FD] flex items-center justify-between gap-2">
                  <div class="flex items-center gap-2.5 min-w-0">
                    ${avatarHTML(st, 'sm')}
                    <div class="min-w-0">
                      <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
                    </div>
                  </div>
                  ${editable ? `<button type="button" onclick="window.ROLE_DORM.openSendHomeSheet('${esc(st.id)}')" class="shrink-0 h-10 px-3.5 rounded-2xl bg-white text-ink font-semibold active:scale-95 transition">ส่งกลับบ้าน</button>` : ''}
                </div>
              `;
            }).join('') || '<p class="text-center text-muted py-4">ไม่พบรายชื่อนักเรียน</p>'}
          </div>
        </section>
      </div>
    `;
  },

  async clearPendingItem(sid) {
    if (!this.canEditDate()) return;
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
    if (!this.canEditDate()) return;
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
          <h3 class="plp-t-section text-ink">ยืนยันลบรายการเคลื่อนไหว?</h3>
          <p class="text-sm font-semibold text-ink">${lg.action === 'IN' ? 'รับเข้าหอ' : 'ส่งกลับบ้าน'} · ${esc(lg.nickname)} (${esc(lg.time || '-')} น.)</p>
          <p class="p-3 rounded-2xl bg-amber-50 text-amber-950 leading-relaxed">${impactMsg}</p>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <button type="button" onclick="window.ROLE_DORM.deleteInOutLog('${esc(lg.id)}')" class="plp-btn plp-btn-danger-soft">ยืนยันลบและคืนสถานะ</button>
          <button type="button" onclick="window.APP.closeSheet(true)" class="plp-btn plp-btn-primary">ยกเลิก</button>
        </div>
      </div>
    `, false, false, false);
  },

  async deleteInOutLog(logId) {
    if (!this.canEditDate()) return;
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
    if (!this.canEditDate()) return;
    const st = this.students.find(x => x.id === sid);
    if (!st) return;
    const curSince = this.currentStatusDoc?.homeSince?.[sid] || '';
    const curReason = this.currentStatusDoc?.homeReasons?.[sid] || '';
    this._homeInfoDraft = { sid, since: curSince, reason: curReason };
    this.renderEditHomeInfoSheet(st);
  },

  pickEditHomeSinceDate() {
    openThaiDatePicker({
      value: this._homeInfoDraft?.since || this.dateISO,
      max: todayISO(),
      title: 'วันที่นักเรียนกลับบ้าน',
      onSelect: (iso) => {
        if (!this._homeInfoDraft) return;
        this._homeInfoDraft.since = iso;
        const lbl = document.getElementById('editHomeSinceLbl');
        const unk = document.getElementById('editHomeUnkBtn');
        if (lbl) lbl.textContent = formatThaiDateBE(iso);
        if (unk) {
          unk.className = 'h-10 px-3 rounded-2xl font-bold transition bg-[#EBF1F6] text-ink';
          unk.textContent = 'ไม่ทราบ';
        }
        this.app.sheetDirty = true;
      }
    });
  },

  toggleEditHomeUnknownDom() {
    if (!this._homeInfoDraft) return;
    const nowUnk = this._homeInfoDraft.since !== '';
    this._homeInfoDraft.since = nowUnk ? '' : this.dateISO;
    const lbl = document.getElementById('editHomeSinceLbl');
    const unk = document.getElementById('editHomeUnkBtn');
    if (lbl) lbl.textContent = nowUnk ? 'ไม่ทราบวันที่' : formatThaiDateBE(this.dateISO);
    if (unk) {
      unk.className = `h-10 px-3 rounded-2xl font-bold transition ${nowUnk ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}`;
      unk.textContent = nowUnk ? '✓ ไม่ทราบ' : 'ไม่ทราบ';
    }
    this.app.sheetDirty = true;
  },

  renderEditHomeInfoSheet(st) {
    const d = this._homeInfoDraft;
    const isUnknown = d.since === '';
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="plp-t-section text-ink truncate">แก้ไขข้อมูลการกลับบ้าน · ${esc(st.nickname)}</h3>
          <p class="text-xs text-muted truncate">${formatStudentNameHTML(st)}</p>
        </div>
        <button type="button" onclick="window.APP.requestCloseSheet()" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-4 text-xs">
        <div class="space-y-1.5">
          <label class="plp-label">กลับบ้านตั้งแต่วันที่ (ใช้นับ 7 วันตรวจ ATK)</label>
          <div class="flex items-center gap-2">
            <button type="button" onclick="window.ROLE_DORM.pickEditHomeSinceDate()" class="plp-picker-btn flex-1 tnums">
              <span id="editHomeSinceLbl">${isUnknown ? 'ไม่ทราบวันที่' : formatThaiDateBE(d.since)}</span>
              <i data-lucide="calendar" class="w-4 h-4 text-[#3F8897]"></i>
            </button>
            <button id="editHomeUnkBtn" type="button" onclick="window.ROLE_DORM.toggleEditHomeUnknownDom()" class="h-10 px-3 rounded-2xl font-bold transition ${isUnknown ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}">${isUnknown ? '✓ ไม่ทราบ' : 'ไม่ทราบ'}</button>
          </div>
        </div>
        <div class="space-y-1.5">
          <label class="plp-label">สาเหตุที่กลับบ้าน</label>
          <div class="flex flex-wrap gap-1.5">
            ${SEND_HOME_REASONS.map(r => `
              <button type="button" onclick="window.ROLE_DORM._homeInfoDraft.reason='${esc(r)}';const inp=document.getElementById('inpEditHomeReason');if(inp)inp.value='${esc(r)}';window.APP.sheetDirty=true;" class="px-2.5 py-1.5 rounded-full text-[11px] font-semibold ${d.reason===r?'bg-[#203A3C] text-white':'bg-[#EBF1F6] text-ink'}">${esc(r)}</button>
            `).join('')}
          </div>
          <input id="inpEditHomeReason" type="text" value="${esc(d.reason)}" oninput="window.ROLE_DORM._homeInfoDraft.reason=this.value;" placeholder="ระบุสาเหตุเพิ่มเติม..." class="plp-input" />
        </div>
      </div>
      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb">
        <button type="button" onclick="window.ROLE_DORM.saveEditHomeInfo(this)" class="plp-btn plp-btn-primary w-full">บันทึกข้อมูลการกลับบ้าน</button>
      </div>
    `, true, false, true);
  },

  async saveEditHomeInfo(btnEl) {
    if (!this.canEditDate()) return;
    const d = this._homeInfoDraft;
    if (!d) return;
    const run = async () => {
      await FB.saveDocMerge(['dormCurrentStatus', this.dormId], {
        homeSince: { [d.sid]: d.since || '' },
        homeReasons: { [d.sid]: (d.reason || '').trim() }
      });
      this.app.closeSheet(true);
      this.app.toast('อัปเดตวันที่และสาเหตุการกลับบ้านแล้วค่ะ', 'success');
    };
    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังบันทึก...');
    else await run();
  },

  /* ========================================================================
   * หน้าตรวจรับเข้าหอ (ATK อยู่บนสุด + พบเชื้อล็อกช่องรับเข้าเป็น Pre-entry
   * + ค่าเริ่มต้นของใช้ติ๊ก 3 อย่าง เว้นว่าง "ของใช้ส่วนตัว")
   * ======================================================================== */
  openReceiveSheet(sid, daysAway = 0) {
    if (!this.canEditDate()) return;
    const st = this.students.find(x => x.id === sid);
    const atkDaysLimit = Number(this.app.getCfg().atkReturnDays) || 7;
    const needAtk = daysAway >= atkDaysLimit;
    this.inOutDraft = {
      sid, daysAway, needAtk,
      time: nowHHMM(),
      recvItems: { med: Boolean(st?.hasMed), idCard: true, disCard: true, items: false },
      atkStatus: needAtk ? 'PENDING' : 'PASS',
      positiveDiseases: []
    };
    this.renderReceiveSheet(st);
  },

  openInOutTimePicker(mode = 'in') {
    if (!this.inOutDraft) return;
    openThaiTimePicker({
      value: this.inOutDraft.time || nowHHMM(),
      title: mode === 'in' ? 'เวลารับเข้าหอจริง' : 'เวลาส่งกลับบ้านจริง',
      presets: ['ตอนนี้', '07:30', '08:00', '16:30', '18:00'],
      onSelect: (hhmm) => {
        this.inOutDraft.time = hhmm;
        const lbl = document.getElementById('inOutTimeValLbl');
        if (lbl) lbl.textContent = `${hhmm} น.`;
        this.app.sheetDirty = true;
      }
    });
  },

  setReceiveAtkStatusDom(k) {
    if (!this.inOutDraft) return;
    this.inOutDraft.atkStatus = k;
    const dm = getDorm(this.dormId);
    document.querySelectorAll('[data-recv-atk]').forEach(btn => {
      const cur = btn.getAttribute('data-recv-atk');
      const on = cur === k;
      btn.style.background = on ? (cur === 'POS' ? '#DC2626' : dm.main) : '#EBF1F6';
      btn.style.color = on ? '#FFFFFF' : '#203A3C';
    });
    const isPos = k === 'POS';
    const posCol = document.getElementById('recvPosCollapse');
    const bodyCol = document.getElementById('recvNormalBodyCollapse');
    const submitBtn = document.getElementById('btnConfirmReceive');
    if (posCol) posCol.classList.toggle('is-open', isPos);
    if (bodyCol) bodyCol.classList.toggle('is-open', !isPos);
    if (submitBtn) {
      submitBtn.style.background = isPos ? '#DC2626' : dm.main;
      submitBtn.textContent = isPos ? 'บันทึกผล ATK พบเชื้อ (ไม่รับเข้าหอ)' : 'ยืนยันรับเข้าหอนอน';
    }
    this.app.sheetDirty = true;
  },

  toggleReceiveDisDom(dis, btnEl) {
    const arr = this.inOutDraft.positiveDiseases;
    const i = arr.indexOf(dis);
    const nowOn = i === -1;
    if (nowOn) arr.push(dis); else arr.splice(i, 1);
    if (btnEl) {
      btnEl.className = `h-9 rounded-full font-bold text-xs transition ${nowOn ? 'bg-[#DC2626] text-white' : 'bg-white text-rose-700'}`;
      btnEl.textContent = `${nowOn ? '✓ พบ ' : ''}${dis}`;
    }
    this.app.sheetDirty = true;
  },

  toggleRecvItemDom(key, btnEl) {
    const d = this.inOutDraft;
    if (!d) return;
    d.recvItems[key] = !d.recvItems[key];
    const on = Boolean(d.recvItems[key]);
    if (btnEl) {
      btnEl.className = `h-11 px-3 rounded-2xl font-bold text-xs flex items-center justify-between transition ${on ? 'bg-[#059669] text-white' : 'bg-[#EBF1F6] text-ink'}`;
      const sp = btnEl.querySelector('[data-chk]');
      if (sp) sp.textContent = on ? '✓' : '—';
    }
    this.app.sheetDirty = true;
  },

  renderReceiveSheet(st) {
    if (!st) return;
    const d = this.inOutDraft;
    const dm = getDorm(this.dormId);
    const atkList = getSurveillanceConfig(this.app.getCfg()).atk;
    const isPos = d.atkStatus === 'POS';

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="plp-t-section text-ink truncate">ตรวจรับเข้าหอ · ${esc(st.nickname)}</h3>
          <p class="text-xs text-muted truncate">${formatStudentNameHTML(st)}</p>
        </div>
        <button onclick="window.APP.requestCloseSheet()" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-4 overflow-y-auto flex-1 text-xs">
        ${d.needAtk ? `<div class="p-3 rounded-2xl bg-amber-50 text-amber-950 font-semibold leading-relaxed">นักเรียนอยู่บ้านมา ${d.daysAway} วัน (ครบเกณฑ์ ${this.app.getCfg().atkReturnDays || 7} วัน) กรุณาตรวจคัดกรอง ATK ก่อนรับเข้าหอค่ะ</div>` : ''}

        <!-- 1. ผลตรวจ ATK (อยู่บนสุด) -->
        <div class="p-3.5 rounded-2xl bg-[#F2F7FD]">
          <div class="space-y-2.5">
            <p class="plp-t-card text-ink">1. ผลตรวจคัดกรอง ATK ก่อนเข้าหอ</p>
            <div class="grid grid-cols-3 gap-1.5">
              ${[['PASS','ผ่าน/ไม่ตรวจ'],['PENDING','รอตรวจ'],['POS','พบเชื้อ']].map(([k, lbl]) => {
                const on = d.atkStatus === k;
                const bg = on ? (k === 'POS' ? '#DC2626' : dm.main) : '#EBF1F6';
                const fg = on ? '#FFFFFF' : '#203A3C';
                return `<button type="button" data-recv-atk="${k}" onclick="window.ROLE_DORM.setReceiveAtkStatusDom('${k}')" class="h-10 rounded-2xl font-bold transition active:scale-95" style="background:${bg};color:${fg};">${lbl}</button>`;
              }).join('')}
            </div>
          </div>

          <div class="plp-collapse-group">
            <div id="recvPosCollapse" class="plp-collapse ${isPos ? 'is-open' : ''}">
              <div class="pt-3 space-y-2.5">
                <div class="p-3 rounded-2xl bg-rose-50 text-rose-900 space-y-1 leading-relaxed">
                  <p class="font-bold">พบเชื้อก่อนเข้า รร. (Pre-entry · ไม่รับเข้าหอ)</p>
                  <p class="text-[11px]">ระบบจะคงสถานะนักเรียนอยู่ที่บ้าน และส่งรายชื่อให้พยาบาลติดตามแยกหมวด (ไม่นับเข้ายอดหอนอน และไม่นับเป็นยอดระบาดภายในโรงเรียน)</p>
                </div>
                <div class="grid grid-cols-2 gap-1.5">
                  ${atkList.map(dis => {
                    const on = d.positiveDiseases.includes(dis);
                    return `<button type="button" onclick="window.ROLE_DORM.toggleReceiveDisDom('${esc(dis)}',this)" class="h-9 rounded-full font-bold text-xs transition ${on ? 'bg-[#DC2626] text-white' : 'bg-white text-rose-700'}">${on ? '✓ พบ ' : ''}${esc(dis)}</button>`;
                  }).join('')}
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- 2. ช่องรับเข้าหอ (ซ่อนอัตโนมัติเมื่อ ATK = พบเชื้อ) -->
        <div class="plp-collapse-group">
          <div id="recvNormalBodyCollapse" class="plp-collapse ${!isPos ? 'is-open' : ''}">
            <div class="space-y-4">
              <div class="bg-[#F2F7FD] rounded-2xl p-3.5 flex items-center justify-between gap-2">
                <div>
                  <p class="font-bold text-ink">2. เวลารับเข้าหอจริง</p>
                  <p class="text-[10.5px] text-muted tnums">หลัง ${esc(this.getMorningCutoffTime())} น. จะไม่นำไปรวมยอดเช้า</p>
                </div>
                <button type="button" onclick="window.ROLE_DORM.openInOutTimePicker('in')" class="plp-picker-btn !bg-white tnums shrink-0">
                  <i data-lucide="clock" class="w-3.5 h-3.5 text-[#3F8897]"></i>
                  <span id="inOutTimeValLbl">${esc(d.time || nowHHMM())} น.</span>
                </button>
              </div>

              <div class="space-y-2">
                <p class="font-bold text-ink">3. ตรวจรับของใช้เข้าหอ (เว้น "ของใช้ส่วนตัว" ให้ติ๊กตามจริง)</p>
                <div class="grid grid-cols-2 gap-2">
                  ${HANDOVER_ITEMS_4.map(it => {
                    const noMed = it.key === 'med' && !st.hasMed;
                    const on = !noMed && Boolean(d.recvItems?.[it.key]);
                    return `
                      <button type="button" ${noMed ? 'disabled' : ''} onclick="window.ROLE_DORM.toggleRecvItemDom('${it.key}',this)" class="h-11 px-3 rounded-2xl font-bold text-xs flex items-center justify-between transition ${noMed ? 'bg-[#EBF1F6]/50 text-muted' : on ? 'bg-[#059669] text-white' : 'bg-[#EBF1F6] text-ink'}">
                        <span class="truncate">${it.label}</span>
                        <span data-chk>${noMed ? 'ไม่มี' : on ? '✓' : '—'}</span>
                      </button>
                    `;
                  }).join('')}
                </div>
              </div>

              <button type="button" onclick="window.ROLE_DORM.openAppointmentSheet('${esc(st.id)}', 'receive')" class="w-full h-10 rounded-2xl bg-[#EBF1F6] text-[#203A3C] font-bold text-xs flex items-center justify-center gap-1.5">
                <i data-lucide="calendar-plus" class="w-3.5 h-3.5 text-[#3F8897]"></i> + อัปเดตใบนัดแพทย์ (ถ้ามี)
              </button>
            </div>
          </div>
        </div>
      </div>
      <div class="p-4 bg-white border-t border-line shrink-0 sheet-safe-pb">
        <button id="btnConfirmReceive" type="button" onclick="window.ROLE_DORM.confirmReceive(this)" class="plp-btn w-full text-white font-display font-bold text-sm" style="background:${isPos ? '#DC2626' : dm.main};">${isPos ? 'บันทึกผล ATK พบเชื้อ (ไม่รับเข้าหอ)' : 'ยืนยันรับเข้าหอนอน'}</button>
      </div>
    `, true, false, true);
  },

  async confirmReceive(btnEl) {
    if (!this.canEditDate()) return;
    const d = this.inOutDraft;
    const st = this.students.find(x => x.id === d.sid);

    if (d.atkStatus === 'POS') {
      if (!d.positiveDiseases.length) {
        return this.app.toast('กรุณาเลือกชนิดเชื้อที่พบอย่างน้อย 1 โรคก่อนบันทึกค่ะ', 'error');
      }
      const runPreEntry = async () => {
        await FB.addCollectionDoc('pathogenLogs', {
          date: this.dateISO,
          studentId: st.id,
          studentName: formatStudentLabel(st, 'dropdown'),
          dormId: this.dormId,
          className: st.className || '',
          diseases: [...d.positiveDiseases],
          pathogen: d.positiveDiseases.join(', '),
          preEntry: true,
          source: 'ตรวจแรกรับเข้าหอ (ก่อนเข้า รร.)'
        });
        await FB.logAudit(`บันทึก ATK พบเชื้อก่อนเข้า รร. (Pre-entry): ${formatStudentLabel(st, 'dropdown')} — ${d.positiveDiseases.join('+')}`, true);
        this.app.closeSheet(true);
        this.app.toast(`บันทึกพบเชื้อก่อนเข้า รร. (${d.positiveDiseases.join(' + ')}) ส่งให้พยาบาลติดตามแยกหมวดแล้วค่ะ`, 'info');
      };
      if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, runPreEntry, 'กำลังบันทึก...');
      else await runPreEntry();
      return;
    }

    const selectedTime = d.time || nowHHMM();
    if (this.dateISO === todayISO() && selectedTime > nowHHMM()) {
      return this.app.toast('ไม่สามารถเลือกเวลาล่วงหน้าเกินเวลาปัจจุบันได้ค่ะ', 'error');
    }

    const run = async () => {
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

      this.draftPub.statuses[st.id] = 'IN_SCHOOL';
      if (isBeforeMorningCutoff && this.draftPub.morningSnapshot?.statuses) {
        this.draftPub.morningSnapshot.statuses[st.id] = 'IN_SCHOOL';
        this.draftPub.morningSnapshot.counts = this.computeCountsFromStatuses(this.draftPub.morningSnapshot.statuses, this.draftPub.morningTemps);
      }
      if (!isEveningLocked && this.draftPub.eveningSnapshot?.statuses) {
        this.draftPub.eveningSnapshot.statuses[st.id] = 'IN_SCHOOL';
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
        reason: 'รับกลับเข้าหอนอน',
        recordedBy: this.getDormActorDisplay(),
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

      showUndoToast(`รับ ${st.nickname} กลับเข้าหอแล้ว`, async () => {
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
    };

    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังบันทึก...');
    else await run();
  },

  openSendHomeSheet(sid) {
    if (!this.canEditDate()) return;
    const st = this.students.find(x => x.id === sid);
    const b = this.currentStatusDoc?.belongings?.[sid] || {};
    this.inOutDraft = {
      sid,
      time: nowHHMM(),
      reason: SEND_HOME_REASONS[0],
      pickupRelation: '',
      pickupName: '',
      handed: {
        med: st.hasMed ? Boolean(b.med) : true,
        idCard: Boolean(b.idCard),
        disCard: Boolean(b.disCard),
        items: Boolean(b.items)
      }
    };
    this.renderSendHomeSheet(st);
  },

  setSendHomePickupDom(rel, btnEl) {
    this.inOutDraft.pickupRelation = this.inOutDraft.pickupRelation === rel ? '' : rel;
    const cur = this.inOutDraft.pickupRelation;
    document.querySelectorAll('[data-sh-pickup]').forEach(el => {
      const on = el.getAttribute('data-sh-pickup') === cur;
      el.className = `h-9 rounded-2xl text-xs font-bold transition ${on ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}`;
    });
    this.app.sheetDirty = true;
  },

  setSendHomeReasonDom(r, btnEl) {
    this.inOutDraft.reason = r;
    const inp = document.getElementById('inpSendHomeReason');
    if (inp) inp.value = r;
    document.querySelectorAll('[data-sh-reason]').forEach(el => {
      const on = el === btnEl;
      el.className = `px-2.5 py-1.5 rounded-full text-[11px] font-semibold transition ${on ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}`;
    });
    this.app.sheetDirty = true;
  },

  toggleSendHomeItemDom(k, sid, btnEl) {
    const st = this.students.find(x => x.id === sid);
    this.inOutDraft.handed[k] = !this.inOutDraft.handed[k];
    const on = Boolean(this.inOutDraft.handed[k]);
    if (btnEl) {
      btnEl.className = `h-11 px-3 rounded-2xl font-semibold text-xs flex items-center justify-between transition ${on ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}`;
      const sp = btnEl.querySelector('[data-chk]');
      if (sp) sp.textContent = on ? '✓' : 'ค้าง';
    }
    const pending = HANDOVER_ITEMS_4
      .filter(it => !(it.key === 'med' && !st?.hasMed) && !this.inOutDraft.handed[it.key])
      .map(it => it.label);
    const warn = document.getElementById('sendHomePendingWarn');
    if (warn) {
      if (pending.length) {
        warn.textContent = `ค้างที่หอ: ${pending.join(' · ')}`;
        warn.classList.remove('hidden');
      } else {
        warn.classList.add('hidden');
      }
    }
    this.app.sheetDirty = true;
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
            <h3 class="plp-t-section text-ink truncate">ส่งกลับบ้าน · ${esc(st.nickname)}</h3>
            <p class="text-xs text-muted truncate">${formatStudentNameHTML(st)}</p>
          </div>
        </div>
        <button onclick="window.APP.requestCloseSheet()" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-4 overflow-y-auto flex-1 text-xs">
        <div class="bg-[#F2F7FD] rounded-2xl p-3.5 flex items-center justify-between gap-2">
          <div>
            <p class="font-bold text-ink">เวลาส่งกลับบ้านจริง</p>
            <p class="text-[10.5px] text-muted tnums">หลัง ${esc(this.getMorningCutoffTime())} น. จะไม่นำไปหักจากยอดเช้า</p>
          </div>
          <button type="button" onclick="window.ROLE_DORM.openInOutTimePicker('out')" class="plp-picker-btn !bg-white tnums shrink-0">
            <i data-lucide="clock" class="w-3.5 h-3.5 text-[#3F8897]"></i>
            <span id="inOutTimeValLbl">${esc(d.time || nowHHMM())} น.</span>
          </button>
        </div>
        <div class="space-y-1.5">
          <label class="plp-label">เหตุผล</label>
          <div class="flex flex-wrap gap-1.5">
            ${SEND_HOME_REASONS.map(r => {
              const on = d.reason === r;
              return `<button type="button" data-sh-reason onclick="window.ROLE_DORM.setSendHomeReasonDom('${esc(r)}',this)" class="px-2.5 py-1.5 rounded-full text-[11px] font-semibold transition ${on ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}">${esc(r)}</button>`;
            }).join('')}
          </div>
          <input id="inpSendHomeReason" type="text" value="${esc(d.reason)}" oninput="window.ROLE_DORM.inOutDraft.reason=this.value;" placeholder="ระบุเหตุผลเพิ่มเติม..." class="plp-input" />
        </div>

        <div class="space-y-1.5">
          <label class="plp-label">ผู้มารับนักเรียน (ไม่บังคับ)</label>
          <div class="grid grid-cols-4 gap-1.5">
            ${PICKUP_RELATIONS.map(rel => {
              const on = d.pickupRelation === rel;
              return `<button type="button" data-sh-pickup="${esc(rel)}" onclick="window.ROLE_DORM.setSendHomePickupDom('${esc(rel)}',this)" class="h-9 rounded-2xl text-xs font-bold transition ${on ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}">${esc(rel)}</button>`;
            }).join('')}
          </div>
          <input id="inpSendHomePickupName" type="text" value="${esc(d.pickupName || '')}" oninput="window.ROLE_DORM.inOutDraft.pickupName=this.value;" placeholder="ชื่อ–สกุลผู้มารับ (ถ้ามี)..." class="plp-input" />
        </div>

        <div class="space-y-1.5">
          <label class="plp-label">การส่งมอบของใช้</label>
          <div class="grid grid-cols-2 gap-2">
            ${HANDOVER_ITEMS_4.map(it => {
              const noMed = it.key === 'med' && !st.hasMed;
              const on = noMed || Boolean(d.handed[it.key]);
              return `
                <button type="button" ${noMed ? 'disabled' : ''} onclick="window.ROLE_DORM.toggleSendHomeItemDom('${it.key}','${esc(st.id)}',this)" class="h-11 px-3 rounded-2xl font-semibold text-xs flex items-center justify-between transition ${noMed ? 'bg-[#EBF1F6]/50 text-muted' : on ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}">
                  <span class="truncate">${it.label}</span>
                  <span data-chk class="text-[11px] shrink-0">${noMed ? 'ไม่มี' : on ? '✓' : 'ค้าง'}</span>
                </button>
              `;
            }).join('')}
          </div>
        </div>

        <p id="sendHomePendingWarn" class="${pending.length ? '' : 'hidden'} px-3.5 py-2.5 rounded-2xl bg-amber-50 text-amber-900 font-semibold">${pending.length ? `ค้างที่หอ: ${esc(pending.join(' · '))}` : ''}</p>
      </div>
      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb">
        <button type="button" onclick="window.ROLE_DORM.confirmSendHome(this)" class="plp-btn plp-btn-primary w-full">ยืนยันและสร้างข้อความ LINE</button>
      </div>
    `, true, false, true);
  },

  async confirmSendHome(btnEl) {
    if (!this.canEditDate()) return;
    const d = this.inOutDraft;
    if (!String(d.reason || '').trim()) {
      const inp = document.getElementById('inpSendHomeReason');
      if (window.PLP?.setFieldError && inp) window.PLP.setFieldError(inp, 'กรุณาระบุเหตุผลการกลับบ้านก่อนบันทึกค่ะ');
      else this.app.toast('กรุณาระบุเหตุผลการกลับบ้านก่อนบันทึกค่ะ', 'error');
      return;
    }
    const st = this.students.find(x => x.id === d.sid);
    const selectedTime = d.time || nowHHMM();
    if (this.dateISO === todayISO() && selectedTime > nowHHMM()) {
      return this.app.toast('ไม่สามารถเลือกเวลาล่วงหน้าเกินเวลาปัจจุบันได้ค่ะ', 'error');
    }

    const run = async () => {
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
        pickupRelation: (d.pickupRelation || '').trim(),
        pickupName: (d.pickupName || '').trim(),
        recordedBy: this.getDormActorDisplay(),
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
        this.draftPriv.pendingItems[st.id] = { name: formatStudentLabel(st, 'dropdown'), itemsText: `ค้างคืน${pending.join(' · ')}`, pendingKeys, note: formatThaiDate(this.dateISO) };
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
      const periodLbl = getAutoReportPeriodLabel(selectedTime);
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

      const pickupStr = d.pickupRelation
        ? `\nผู้มารับ: ${d.pickupRelation}${d.pickupName?.trim() ? ` (${d.pickupName.trim()})` : ''}`
        : (d.pickupName?.trim() ? `\nผู้มารับ: ${d.pickupName.trim()}` : '');
      const msg = `เรียนผู้บริหาร ครูเวรประจำวัน และครูหอนอนทุกท่าน\n\nหอนอน ${dm.full} (${periodLbl} · วันที่ ${formatThaiDate(this.dateISO, true)})\nขออนุญาตแจ้งส่งนักเรียน\n\n${formatStudentLabel(st, 'line')}\n\nเวลา ${selectedTime} น. เนื่องจาก ${d.reason}${pickupStr}${extraHealthLine}\n\nขอบคุณ${particle} 🙏🏻`;
      this.app.openSheet(`
        <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
          <h3 class="plp-t-section text-ink">ข้อความแจ้งในกลุ่ม LINE</h3>
          <button onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
        </div>
        <div class="p-4"><textarea id="dormLineMsgBox" rows="9" class="w-full text-sm bg-emerald-50/40 border border-emerald-200 rounded-2xl p-3.5 outline-none leading-relaxed">${esc(msg)}</textarea></div>
        <div class="p-4 bg-white border-t border-line sheet-safe-pb">
          <button onclick="window.APP.copyText(document.getElementById('dormLineMsgBox').value)" class="plp-btn w-full !bg-[#059669] text-white">คัดลอกข้อความส่ง LINE</button>
        </div>
      `, true, false, false);
    };

    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังบันทึก...');
    else await run();
  },

  /* ========================================================================
   * อัปเดตวันนัดพบแพทย์ (มีปุ่ม ← ย้อนกลับแทนการซ้อน Sheet) & จัดการของใช้ทั้งหอ
   * ======================================================================== */
  openQuickApptPickerSheet() {
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <h3 class="plp-t-section text-ink">เลือกนักเรียนเพื่ออัปเดตใบนัด</h3>
        <button type="button" onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="px-4 pt-3 pb-2 bg-white shrink-0">
        ${renderSearchBoxHTML({
          id: 'quickApptSearchInp',
          value: '',
          oninputExpr: `const q=this.value.trim().toLowerCase();document.querySelectorAll('[data-appt-pick]').forEach(el=>{el.style.display=(!q||(el.getAttribute('data-hay')||'').includes(q))?'':'none';});`,
          placeholder: 'พิมพ์ชื่อเล่น หรือห้อง...',
          bgClass: 'bg-[#EBF1F6]',
          extraAttrs: 'data-no-dirty'
        })}
      </div>
      <div class="p-4 space-y-2 overflow-y-auto flex-1 text-xs sheet-safe-pb">
        ${this.students.map(st => {
          const ap = this.currentStatusDoc?.appointments?.[st.id];
          const hay = `${st.nickname} ${st.fullName || ''} ${st.fullNameNoTitle} ${st.className}`.toLowerCase();
          return `
            <button type="button" data-appt-pick data-hay="${esc(hay)}" onclick="window.ROLE_DORM.openAppointmentSheet('${esc(st.id)}', 'picker')" class="w-full p-3 rounded-2xl bg-[#F2F7FD] flex items-center justify-between text-left active:scale-[0.99] transition">
              <div class="min-w-0">
                <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
                ${ap?.date ? `<p class="text-[11px] text-[#3F8897] font-semibold tnums">นัดเดิม ${formatThaiDateBE(ap.date)}</p>` : ''}
              </div>
              <span class="px-2.5 py-1 rounded-full bg-white text-[#203A3C] font-bold shrink-0">เลือก ›</span>
            </button>
          `;
        }).join('')}
      </div>
    `, false, true, false);
  },

  isBelongingsIncomplete(st, b) {
    const hasMed = Boolean(st.hasMed);
    if (hasMed && !b?.med) return true;
    if (!b?.idCard) return true;
    if (!b?.disCard) return true;
    return false;
  },

  openBatchBelongingsSheet() {
    if (!this.canEditDate()) return;
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div>
          <h3 class="plp-t-section text-ink">จัดการของใช้ทั้งหอ (Batch Fill)</h3>
          <p class="text-xs text-muted">ของจำเป็น: ยา (ถ้ามี) · บัตร ปชช. · บัตรคนพิการ</p>
        </div>
        <button type="button" onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-2.5 text-xs sheet-safe-pb">
        <button type="button" onclick="window.ROLE_DORM.applyBatchBelongings('all_required')" class="plp-btn-checkall w-full">✓ ติ๊กครบของจำเป็นทุกคน (เฉพาะเด็กอยู่หอ)</button>
        <div class="grid grid-cols-2 gap-2 pt-1">
          <button type="button" onclick="window.ROLE_DORM.applyBatchBelongings('med')" class="h-10 rounded-2xl bg-[#F2F7FD] text-ink font-bold">ยาประจำตัว (คนมียา)</button>
          <button type="button" onclick="window.ROLE_DORM.applyBatchBelongings('idCard')" class="h-10 rounded-2xl bg-[#F2F7FD] text-ink font-bold">บัตรประชาชน ครบทุกคน</button>
          <button type="button" onclick="window.ROLE_DORM.applyBatchBelongings('disCard')" class="h-10 rounded-2xl bg-[#F2F7FD] text-ink font-bold">บัตรคนพิการ ครบทุกคน</button>
          <button type="button" onclick="window.ROLE_DORM.applyBatchBelongings('items')" class="h-10 rounded-2xl bg-[#F2F7FD] text-ink font-bold">ของใช้ส่วนตัว ครบทุกคน</button>
        </div>
        <button type="button" onclick="window.ROLE_DORM.applyBatchBelongings('clear_all')" class="plp-btn plp-btn-danger-soft w-full mt-2">ล้างติ๊กของใช้ทั้งหมดทั้งหอ</button>
      </div>
    `, false, false, false);
  },

  async applyBatchBelongings(mode) {
    if (!this.canEditDate()) return;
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

  openAppointmentSheet(sid, backTarget = '') {
    const st = this.students.find(x => x.id === sid);
    if (!st) return;
    const cur = this.currentStatusDoc?.appointments?.[sid] || {};
    this.apptDraft = {
      sid,
      backTarget: backTarget === true ? 'detail' : (backTarget || ''),
      date: cur.date || todayISO(),
      doctor: cur.doctor || '',
      hospital: cur.hospital || (this.app.getCfg().hospitals?.[0] || '')
    };
    this.renderAppointmentSheet(st);
  },

  backFromAppointmentSheet() {
    const bt = this.apptDraft?.backTarget || '';
    const sid = this.apptDraft?.sid || '';
    this.app.sheetDirty = false;
    if (bt === 'detail' && sid) return this.openStudentDetailSheet(sid);
    if (bt === 'picker') return this.openQuickApptPickerSheet();
    if (bt === 'receive' && sid) {
      const st = this.students.find(x => x.id === sid);
      if (st && this.inOutDraft) return this.renderReceiveSheet(st);
    }
    this.app.closeSheet(true);
  },

  pickApptDate() {
    openThaiDatePicker({
      value: this.apptDraft?.date || todayISO(),
      title: 'วันที่นัดพบแพทย์',
      onSelect: (iso) => {
        if (!this.apptDraft) return;
        this.apptDraft.date = iso;
        const lbl = document.getElementById('dormApptDateLbl');
        if (lbl) lbl.textContent = formatThaiDateBE(iso);
        this.app.sheetDirty = true;
      }
    });
  },

  setApptQuickMonths(m) {
    if (!this.apptDraft) return;
    this.apptDraft.date = addMonthsISO(todayISO(), m);
    const lbl = document.getElementById('dormApptDateLbl');
    if (lbl) lbl.textContent = formatThaiDateBE(this.apptDraft.date);
    this.app.sheetDirty = true;
  },

  renderAppointmentSheet(st) {
    const d = this.apptDraft;
    const hospitals = this.app.getCfg().hospitals || [];
    const hasBack = Boolean(d.backTarget);
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0 gap-2">
        <div class="flex items-center gap-2 min-w-0">
          ${hasBack ? `<button type="button" onclick="window.ROLE_DORM.backFromAppointmentSheet()" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-ink flex items-center justify-center shrink-0" aria-label="ย้อนกลับ"><i data-lucide="arrow-left" class="w-4 h-4"></i></button>` : ''}
          <div class="min-w-0">
            <h3 class="plp-t-section text-[#203A3C] truncate">อัปเดตวันนัดพบแพทย์</h3>
            <p class="text-xs text-muted truncate">${formatStudentNameHTML(st)}</p>
          </div>
        </div>
        <button onclick="window.APP.requestCloseSheet()" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-4 overflow-y-auto flex-1 text-xs">
        <div class="space-y-1.5">
          <label class="plp-label">1. วันที่นัดพบแพทย์</label>
          <div class="grid grid-cols-4 gap-1.5">
            ${[1, 2, 3, 6].map(m => `<button type="button" onclick="window.ROLE_DORM.setApptQuickMonths(${m})" class="h-8 rounded-full bg-[#EBF1F6] text-[#203A3C] font-bold text-[11px] active:scale-95 transition">+${m} เดือน</button>`).join('')}
          </div>
          <button type="button" onclick="window.ROLE_DORM.pickApptDate()" class="plp-picker-btn w-full tnums">
            <span id="dormApptDateLbl">${formatThaiDateBE(d.date)}</span>
            <i data-lucide="calendar" class="w-4 h-4 text-[#3F8897]"></i>
          </button>
        </div>
        <div class="space-y-1.5">
          <label class="plp-label">2. แพทย์ / คลินิกที่พบ</label>
          <div class="flex flex-wrap gap-1.5">
            ${DOCTOR_SPECS.map(sp => `<button type="button" onclick="window.ROLE_DORM.apptDraft.doctor='${sp}';const inp=document.getElementById('dormApptDocInp');if(inp)inp.value='${sp}';window.APP.sheetDirty=true;" class="px-2.5 py-1.5 rounded-full font-semibold ${d.doctor===sp?'bg-[#203A3C] text-white':'bg-[#EBF1F6] text-ink'}">${sp}</button>`).join('')}
          </div>
          <input id="dormApptDocInp" type="text" value="${esc(d.doctor)}" oninput="window.ROLE_DORM.apptDraft.doctor=this.value;" placeholder="หรือพิมพ์ระบุแพทย์/คลินิกเอง..." class="plp-input" />
        </div>
        <div class="plp-field">
          <label class="plp-label">3. โรงพยาบาลที่พบ (เลือกหรือพิมพ์ชื่อใหม่ได้)</label>
          <input type="text" list="dormHospitalDatalist" value="${esc(d.hospital)}" oninput="window.ROLE_DORM.apptDraft.hospital=this.value;" placeholder="เลือกหรือพิมพ์ชื่อโรงพยาบาล..." class="plp-input font-semibold" />
          <datalist id="dormHospitalDatalist">
            ${hospitals.map(h => `<option value="${esc(h)}"></option>`).join('')}
          </datalist>
        </div>
      </div>
      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb">
        <button type="button" onclick="window.ROLE_DORM.saveAppointment(this)" class="plp-btn plp-btn-primary w-full">บันทึกวันนัดพบแพทย์</button>
      </div>
    `, true, false, true);
  },

  async saveAppointment(btnEl) {
    const d = this.apptDraft;
    if (!d.doctor.trim()) {
      const inp = document.getElementById('dormApptDocInp');
      if (window.PLP?.setFieldError && inp) window.PLP.setFieldError(inp, 'กรุณาระบุชื่อแพทย์หรือคลินิกที่นัดพบค่ะ');
      else this.app.toast('กรุณาเลือกวันที่และระบุแพทย์ที่พบค่ะ', 'error');
      return;
    }
    const run = async () => {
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
      this.app.toast(sheetRes.sheetOk ? 'บันทึกวันนัดและเขียนทับลง StudentData เรียบร้อยแล้วค่ะ' : 'บันทึกวันนัดในระบบแล้วค่ะ', 'success');
      if (d.backTarget === 'receive' && st && this.inOutDraft) {
        this.renderReceiveSheet(st);
      } else {
        this.app.closeSheet(true);
      }
    };
    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังบันทึก...');
    else await run();
  },

  /* ========================================================================
   * แท็บ 3: ทะเบียนของใช้ ค่าขนมนักเรียน และแจ้งซ่อมหอนอน (ซ่อนชิปตัวกรองที่เป็น 0)
   * ======================================================================== */
  renderWalletTab(root) {
    const dm = getDorm(this.dormId);
    const editable = this.canEditDate();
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
      if (this.walletFilter === 'debt') return (Number(wallets[st.id]?.balance) || 0) < 0;
      if (this.walletFilter === 'incomplete') return this.isBelongingsIncomplete(st, belongings[st.id]);
      return true;
    });

    const filterChips = [
      { key: 'all', label: `ทั้งหมด (${this.students.length})`, show: true },
      { key: 'debt', label: `ค้างหอ/ติดลบ (${debtCount})`, show: debtCount > 0 || this.walletFilter === 'debt' },
      { key: 'incomplete', label: `ของจำเป็นไม่ครบ (${incompleteCount})`, show: incompleteCount > 0 || this.walletFilter === 'incomplete' }
    ].filter(c => c.show);

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        ${!editable ? renderReadOnlyBannerHTML(this.dateISO) : ''}

        <div class="bg-[#EBF1F6] p-1 rounded-2xl grid grid-cols-2 gap-1">
          <button type="button" onclick="window.ROLE_DORM.walletSubTab='belongings';window.APP.render();" class="py-2 rounded-xl font-bold transition ${this.walletSubTab==='belongings'?'bg-white text-ink plp-elevated':'text-muted'}">ของใช้ & ค่าขนม</button>
          <button type="button" onclick="window.ROLE_DORM.walletSubTab='repairs';window.APP.render();" class="py-2 rounded-xl font-bold transition ${this.walletSubTab==='repairs'?'bg-white text-ink plp-elevated':'text-muted'}">แจ้งซ่อมหอ${openRepairs.length ? ` (${openRepairs.length})` : ''}</button>
        </div>

        ${this.walletSubTab === 'belongings' ? `
          <section class="soft-card p-4 space-y-3">
            <div class="grid grid-cols-2 gap-2.5 tnums">
              <div class="p-3 rounded-2xl bg-[#ECFDF5]">
                <p class="text-[11px] text-[#065F46] font-semibold">เงินฝากเด็กรวม</p>
                <p class="font-bold text-xl text-[#059669] leading-tight mt-0.5">${totalDeposit.toLocaleString()} <span class="text-xs font-normal">฿</span></p>
              </div>
              <div class="p-3 rounded-2xl ${totalDebt > 0 ? 'bg-[#FEF2F2]' : 'bg-[#F2F7FD]'}">
                <p class="text-[11px] ${totalDebt > 0 ? 'text-[#991B1B]' : 'text-muted'} font-semibold">สำรองจ่าย / ค้างหอ</p>
                <p class="font-bold text-xl ${totalDebt > 0 ? 'text-[#DC2626]' : 'text-ink'} leading-tight mt-0.5">${totalDebt.toLocaleString()} <span class="text-xs font-normal">฿</span></p>
              </div>
            </div>

            <div class="flex items-center gap-1.5">
              ${editable ? `
                <button type="button" onclick="window.ROLE_DORM.openBatchBelongingsSheet()" class="flex-1 h-10 rounded-2xl bg-[#EBF1F6] text-ink font-bold flex items-center justify-center gap-1 active:scale-95 transition">
                  <i data-lucide="list-checks" class="w-3.5 h-3.5 text-[#3F8897]"></i> จัดการทั้งหอ
                </button>
              ` : '<div class="flex-1"></div>'}
              <select onchange="window.ROLE_DORM.walletExportPeriod=this.value;" class="h-10 bg-[#EBF1F6] rounded-2xl px-2.5 font-semibold text-ink outline-none">
                <option value="week" ${this.walletExportPeriod==='week'?'selected':''}>สัปดาห์</option>
                <option value="month" ${this.walletExportPeriod==='month'?'selected':''}>เดือน</option>
                <option value="term" ${this.walletExportPeriod==='term'?'selected':''}>ภาคเรียน</option>
              </select>
              <button type="button" onclick="window.ROLE_DORM.exportWalletExcel()" class="h-10 px-3 rounded-2xl bg-[#203A3C] text-white font-bold flex items-center gap-1 shrink-0">
                <i data-lucide="file-spreadsheet" class="w-3.5 h-3.5"></i> Excel
              </button>
            </div>

            ${renderSearchBoxHTML({
              id: 'dormWalletSearchInp',
              value: this.walletSearch,
              oninputExpr: 'window.ROLE_DORM.filterWalletDom(this.value)',
              placeholder: 'ค้นหาชื่อเล่นหรือห้องเรียน...',
              bgClass: 'bg-[#EBF1F6]'
            })}

            ${filterChips.length > 1 ? `
              <div class="flex gap-1.5 overflow-x-auto no-scrollbar">
                ${filterChips.map(fc => `
                  <button type="button" onclick="window.ROLE_DORM.walletFilter='${fc.key}';window.APP.render();" class="shrink-0 h-8 px-3 rounded-full font-bold text-[11px] transition ${this.walletFilter===fc.key?'bg-[#203A3C] text-white':'bg-[#EBF1F6] text-ink'}">${fc.label}</button>
                `).join('')}
              </div>
            ` : ''}
          </section>

          <section class="soft-card overflow-hidden divide-y divide-line/60">
            ${filteredStudents.map(st => {
              const b = belongings[st.id] || {};
              const w = wallets[st.id] || { balance: 0, logs: [] };
              const bal = Number(w.balance) || 0;
              const pillCls = bal > 0 ? 'bg-[#ECFDF5] text-[#065F46]' : bal < 0 ? 'bg-[#FEF2F2] text-[#991B1B]' : 'bg-[#EBF1F6] text-ink';
              const pillTxt = bal < 0 ? `${bal.toLocaleString()} ฿ · ค้างหอ` : `${bal.toLocaleString()} ฿`;
              const hay = `${st.nickname} ${st.fullName || ''} ${st.fullNameNoTitle} ${st.className}`.toLowerCase();

              return `
                <div data-wallet-row data-hay="${esc(hay)}" ${q && !hay.includes(q) ? 'style="display:none;"' : ''} class="p-3.5 bg-white space-y-2.5">
                  <div class="flex items-center justify-between gap-2">
                    <button type="button" onclick="window.ROLE_DORM.openWalletTxSheet('${esc(st.id)}')" class="flex items-center gap-2.5 min-w-0 text-left">
                      ${avatarHTML(st, 'sm')}
                      <div class="min-w-0">
                        <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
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
                      return `<button type="button" ${(noMed || !editable) ? 'disabled' : ''} onclick="window.ROLE_DORM.toggleBelonging('${esc(st.id)}','${bk.key}')" class="px-2.5 py-1 rounded-full text-[11px] font-semibold transition active:scale-95 ${noMed ? 'bg-[#EBF1F6]/45 text-muted/60' : on ? 'bg-[#059669] text-white' : 'bg-[#EBF1F6] text-muted'}">${noMed ? 'ไม่มียา' : `${on ? '✓ ' : ''}${bk.label}`}</button>`;
                    }).join('')}
                  </div>
                </div>
              `;
            }).join('') || '<div class="p-8 text-center text-muted bg-white">ไม่พบรายชื่อในตัวกรองนี้</div>'}
          </section>
        ` : `
          <div class="space-y-3">
            <div class="grid ${editable ? 'grid-cols-2' : 'grid-cols-1'} gap-2">
              ${editable ? `
                <button type="button" onclick="window.ROLE_DORM.openRepairSheet()" class="h-11 rounded-2xl text-white font-bold text-xs flex items-center justify-center gap-1.5 active:scale-95 transition" style="background:${dm.main};">
                  <i data-lucide="wrench" class="w-4 h-4"></i> + แจ้งซ่อมใหม่
                </button>
              ` : ''}
              <button type="button" onclick="window.ROLE_DORM.copyRepairsSummary()" class="h-11 rounded-2xl bg-white text-ink font-bold text-xs flex items-center justify-center gap-1.5 active:scale-95 transition">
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
                          <span class="plp-badge plp-badge-neutral">${esc(r.category)}</span>
                          ${r.urgent ? '<span class="plp-badge !bg-[#DC2626] !text-white text-[10px]">ด่วน</span>' : ''}
                          <span class="text-muted tnums">${formatThaiDate(r.date)}</span>
                        </div>
                        <p class="plp-t-card text-ink mt-1 leading-snug">${esc(r.detail)}</p>
                        <p class="text-[11px] text-muted">ผู้แจ้ง: ${esc(r.reporter || '-')}</p>
                      </div>
                      <span class="plp-badge shrink-0 ${isDone ? 'plp-badge-green' : r.status==='กำลังดำเนินการ' ? 'plp-badge-amber' : 'plp-badge-red'}">${esc(r.status)}</span>
                    </div>
                    ${editable ? `
                      <div class="grid grid-cols-3 gap-1.5">
                        ${['รอซ่อม','กำลังดำเนินการ','ซ่อมเสร็จแล้ว'].map(stLbl => `
                          <button type="button" onclick="window.ROLE_DORM.updateRepairStatus('${esc(r.id)}','${stLbl}')" class="h-9 rounded-xl font-bold text-[11px] ${r.status===stLbl ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}">${stLbl}</button>
                        `).join('')}
                      </div>
                    ` : ''}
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
    if (!this.canEditDate()) return;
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

  setWalletTxTypeDom(type) {
    this.walletTxDraft.type = type;
    const btnIn = document.getElementById('wTxBtnIn');
    const btnOut = document.getElementById('wTxBtnOut');
    const btnSub = document.getElementById('wTxSubmitBtn');
    if (btnIn) btnIn.className = `h-10 rounded-2xl font-bold ${type==='IN'?'bg-[#059669] text-white':'bg-[#EBF1F6] text-ink'}`;
    if (btnOut) btnOut.className = `h-10 rounded-2xl font-bold ${type==='OUT'?'bg-[#DC2626] text-white':'bg-[#EBF1F6] text-ink'}`;
    if (btnSub) btnSub.textContent = `บันทึกรายการ${type==='IN'?'ฝากเงิน':'ถอนเงิน'}`;
    this.app.sheetDirty = true;
  },

  fillRepayFull(sid, debtAmt) {
    this.walletTxDraft.type = 'IN';
    this.walletTxDraft.amount = String(debtAmt);
    this.walletTxDraft.note = 'ผู้ปกครองคืนเงินยืม';
    this.setWalletTxTypeDom('IN');
    const amtInp = document.getElementById('walletAmtInp');
    const noteInp = document.getElementById('walletNoteInp');
    if (amtInp) amtInp.value = String(debtAmt);
    if (noteInp) noteInp.value = 'ผู้ปกครองคืนเงินยืม';
  },

  renderWalletTxSheet(st) {
    const d = this.walletTxDraft;
    const editable = this.canEditDate();
    const w = this.currentStatusDoc?.wallets?.[st.id] || { balance: 0, logs: [] };
    const bal = Number(w.balance) || 0;
    const logs = Array.isArray(w.logs) ? w.logs.slice().reverse() : [];

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div>
          <h3 class="plp-t-section text-ink">บัญชีค่าขนม · ${esc(st.nickname)}</h3>
          <p class="text-xs text-muted tnums">${bal < 0 ? `ยอดค้างหอ (สำรองจ่าย): <b class="text-rose-700">${bal.toLocaleString()} บาท</b>` : `คงเหลือปัจจุบัน: <b class="text-emerald-700">${bal.toLocaleString()} บาท</b>`}</p>
        </div>
        <button type="button" onclick="window.APP.requestCloseSheet()" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-4 overflow-y-auto flex-1 text-xs sheet-safe-pb">
        ${editable ? `
          ${bal < 0 ? `
            <button type="button" onclick="window.ROLE_DORM.fillRepayFull('${esc(st.id)}', ${Math.abs(bal)})" class="w-full h-10 rounded-2xl bg-[#ECFDF5] text-[#065F46] font-bold flex items-center justify-center gap-1.5 active:scale-[0.98] transition">
              <i data-lucide="check-circle-2" class="w-4 h-4"></i> รับคืนครบ ${Math.abs(bal).toLocaleString()} ฿ (กรอกอัตโนมัติ)
            </button>
          ` : ''}

          <div class="grid grid-cols-2 gap-2">
            <button id="wTxBtnIn" type="button" onclick="window.ROLE_DORM.setWalletTxTypeDom('IN')" class="h-10 rounded-2xl font-bold ${d.type==='IN'?'bg-[#059669] text-white':'bg-[#EBF1F6] text-ink'}">ฝาก</button>
            <button id="wTxBtnOut" type="button" onclick="window.ROLE_DORM.setWalletTxTypeDom('OUT')" class="h-10 rounded-2xl font-bold ${d.type==='OUT'?'bg-[#DC2626] text-white':'bg-[#EBF1F6] text-ink'}">ถอน</button>
          </div>

          <div class="flex gap-1.5">
            ${[20, 50, 100, 200].map(v => `
              <button type="button" onclick="window.ROLE_DORM.walletTxDraft.amount='${v}';const inp=document.getElementById('walletAmtInp');if(inp)inp.value='${v}';window.APP.sheetDirty=true;" class="flex-1 h-8 rounded-full bg-[#EBF1F6] text-ink font-bold tnums">${v} ฿</button>
            `).join('')}
          </div>

          <div class="grid grid-cols-2 gap-2">
            <div class="plp-field"><label class="plp-label">จำนวนเงิน (บาท)</label><input id="walletAmtInp" type="number" min="1" inputmode="numeric" value="${esc(d.amount)}" oninput="window.ROLE_DORM.walletTxDraft.amount=this.value;" placeholder="0" class="plp-input text-base font-bold tnums" /></div>
            <div class="plp-field"><label class="plp-label">หมายเหตุ</label><input id="walletNoteInp" type="text" value="${esc(d.note)}" oninput="window.ROLE_DORM.walletTxDraft.note=this.value;" placeholder="เช่น ซื้อขนม" class="plp-input" /></div>
          </div>
          <button id="wTxSubmitBtn" type="button" onclick="window.ROLE_DORM.saveWalletTx(this)" class="plp-btn plp-btn-primary w-full">บันทึกรายการ${d.type==='IN'?'ฝากเงิน':'ถอนเงิน'}</button>
        ` : ''}

        <div class="pt-2 border-t border-line/70 space-y-2">
          <div class="flex items-center justify-between">
            <p class="font-bold text-sm text-ink tnums">ประวัติล่าสุด (${logs.length})</p>
            <button type="button" onclick="window.ROLE_DORM.copyStudentWalletLine('${esc(st.id)}')" class="px-3 py-1 rounded-full bg-[#ECFDF5] text-[#065F46] font-bold">แจ้งผู้ปกครอง</button>
          </div>
          ${logs.slice(0, 15).map(l => `
            <div class="p-2.5 rounded-2xl bg-[#F2F7FD] flex items-center justify-between gap-2">
              <div class="min-w-0">
                <p class="font-semibold text-ink truncate">${esc(l.note || (l.type==='IN'?'ฝากเงิน':'ถอนเงิน'))}</p>
                <p class="text-[10.5px] text-muted tnums">${formatThaiDate(l.date)} · ${esc(l.by || '-')}</p>
              </div>
              <b class="${l.type==='IN'?'text-emerald-700':'text-rose-700'} shrink-0 tnums">${l.type==='IN'?'+':'-'}${(Number(l.amount)||0).toLocaleString()} ฿</b>
            </div>
          `).join('') || '<p class="text-center text-muted py-3">ยังไม่มีประวัติฝาก–ถอน</p>'}
        </div>
      </div>
    `, true, false, editable);
  },

  async saveWalletTx(btnEl) {
    if (!this.canEditDate()) return;
    const d = this.walletTxDraft;
    const amt = Number(d.amount);
    if (isNaN(amt) || amt <= 0) {
      const inp = document.getElementById('walletAmtInp');
      if (window.PLP?.setFieldError && inp) window.PLP.setFieldError(inp, 'กรุณากรอกจำนวนเงินมากกว่า 0 บาทค่ะ');
      else this.app.toast('กรุณากรอกจำนวนเงินให้ถูกต้องค่ะ', 'error');
      return;
    }

    const run = async () => {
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
    };
    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังบันทึก...');
    else await run();
  },

  copyStudentWalletLine(sid) {
    const st = this.students.find(x => x.id === sid);
    if (!st) return;
    const dm = getDorm(this.dormId);
    const w = this.currentStatusDoc?.wallets?.[sid] || { balance: 0, logs: [] };
    const bal = Number(w.balance) || 0;
    const logs = (w.logs || []).slice(-5);
    const particle = this.app.profile?.particle || 'ค่ะ';
    const periodLbl = getAutoReportPeriodLabel();
    const balLine = bal < 0
      ? `มียอดสำรองจ่ายจากหอนอน (ค้างชำระ) จำนวน ${Math.abs(bal).toLocaleString()} บาท`
      : `ยอดเงินคงเหลือปัจจุบัน: ${bal.toLocaleString()} บาท`;

    const lines = [
      `เรียนผู้ปกครองของ ${formatStudentLabel(st, 'line')}`,
      '',
      `หอนอน ${dm.full} ขออนุญาตแจ้งสรุปยอดเงินค่าขนม (${periodLbl})`,
      `ประจำวันที่ ${formatThaiDate(todayISO(), true)}`,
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
      summaryRows.push([i + 1, st.fullName || st.fullNameNoTitle, st.nickname, st.className, sumIn, sumOut, Number(w.balance) || 0]);
      periodLogs.forEach(l => {
        logRows.push([formatThaiDate(l.date), st.fullName || st.fullNameNoTitle, st.nickname, l.type === 'IN' ? 'ฝากเข้า' : 'ถอนใช้', Number(l.amount) || 0, l.note || '-', l.by || '-']);
      });
    });

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryRows), `สรุปยอด_${periodLbl}`);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(logRows), 'ประวัติฝากถอน');
    XLSX.writeFile(wb, `บัญชีค่าขนม_${dm.sheetKey}_${this.walletExportPeriod}_${today}.xlsx`);
    this.app.toast(`ส่งออกบัญชีค่าขนม (${periodLbl}) เรียบร้อยแล้วค่ะ`, 'success');
  },

  openRepairSheet() {
    if (!this.canEditDate()) return;
    this.repairDraft = { category: REPAIR_CATS[0], detail: '', urgent: false };
    this.renderRepairSheet();
  },

  setRepairCatDom(c, btnEl) {
    this.repairDraft.category = c;
    document.querySelectorAll('[data-rep-cat]').forEach(el => {
      const on = el === btnEl;
      el.className = `px-3 py-1.5 rounded-full font-semibold transition ${on ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}`;
    });
    this.app.sheetDirty = true;
  },

  renderRepairSheet() {
    const d = this.repairDraft;
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
        <h3 class="plp-t-section text-ink">แจ้งซ่อมอาคารหอนอน</h3>
        <button onclick="window.APP.requestCloseSheet()" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-4 text-xs">
        <div class="space-y-1.5">
          <label class="plp-label">หมวดหมู่</label>
          <div class="flex flex-wrap gap-1.5">
            ${REPAIR_CATS.map(c => `<button type="button" data-rep-cat onclick="window.ROLE_DORM.setRepairCatDom('${c}',this)" class="px-3 py-1.5 rounded-full font-semibold transition ${d.category===c?'bg-[#203A3C] text-white':'bg-[#EBF1F6] text-ink'}">${c}</button>`).join('')}
          </div>
        </div>
        <div class="plp-field">
          <label class="plp-label">รายละเอียดจุดที่ชำรุด</label>
          <textarea id="inpRepairDetail" rows="2" oninput="window.plpAutoGrow(this);window.ROLE_DORM.repairDraft.detail=this.value;" placeholder="เช่น หลอดไฟห้องน้ำชั้น 2 ขาด, ก๊อกน้ำอ่างล้างหน้ารั่ว..." class="plp-autogrow text-sm">${esc(d.detail)}</textarea>
        </div>
        <label class="flex items-center justify-between p-3.5 rounded-2xl bg-rose-50/80 font-semibold text-rose-900">
          <span>เร่งด่วน (กระทบความปลอดภัยนักเรียน)</span>
          <input type="checkbox" ${d.urgent?'checked':''} onchange="window.ROLE_DORM.repairDraft.urgent=this.checked;" class="w-5 h-5 accent-[#DC2626]" />
        </label>
      </div>
      <div class="p-4 bg-white border-t border-line sheet-safe-pb">
        <button type="button" onclick="window.ROLE_DORM.saveRepair(this)" class="plp-btn plp-btn-primary w-full">บันทึกรายการแจ้งซ่อม</button>
      </div>
    `, true, false, true);
  },

  async saveRepair(btnEl) {
    if (!this.canEditDate()) return;
    const d = this.repairDraft;
    if (!d.detail.trim()) {
      const inp = document.getElementById('inpRepairDetail');
      if (window.PLP?.setFieldError && inp) window.PLP.setFieldError(inp, 'กรุณากรอกรายละเอียดจุดที่ชำรุดก่อนบันทึกค่ะ');
      else this.app.toast('กรุณากรอกรายละเอียดจุดที่ชำรุดค่ะ', 'error');
      return;
    }
    const run = async () => {
      const cur = [...(this.currentStatusDoc?.repairs || [])];
      cur.push({
        id: 'rep_' + Date.now(), date: todayISO(), category: d.category,
        detail: d.detail.trim(), urgent: Boolean(d.urgent),
        status: 'รอซ่อม', reporter: this.app.profile?.name || 'ครูหอนอน'
      });
      await FB.saveDocMerge(['dormCurrentStatus', this.dormId], { repairs: cur.slice(-50) });
      this.app.closeSheet(true);
      this.app.toast('บันทึกรายการแจ้งซ่อมเรียบร้อยแล้วค่ะ', 'success');
    };
    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังบันทึก...');
    else await run();
  },

  async updateRepairStatus(repId, nextStatus) {
    if (!this.canEditDate()) return;
    const next = (this.currentStatusDoc?.repairs || []).map(r => r.id === repId ? { ...r, status: nextStatus } : r);
    await FB.saveDocMerge(['dormCurrentStatus', this.dormId], { repairs: next });
    this.app.toast(`อัปเดตสถานะเป็น "${nextStatus}" แล้วค่ะ`, 'success');
  },

  copyRepairsSummary() {
    const dm = getDorm(this.dormId);
    const open = (this.currentStatusDoc?.repairs || []).filter(r => r.status !== 'ซ่อมเสร็จแล้ว');
    const particle = this.app.profile?.particle || 'ค่ะ';
    const periodLbl = getAutoReportPeriodLabel();
    const lines = [
      `เรียนผู้บริหาร และฝ่ายอาคารสถานที่`,
      '',
      `หอนอน ${dm.full} ขออนุญาตแจ้งรายการซ่อมบำรุงอาคารหอนอน (${periodLbl})`,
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
   * แท็บ 4: ภาพรายงานส่ง LINE (กรองรายชื่อกลับบ้านเฉพาะช่วงเวลาของรอบนั้น)
   * ======================================================================== */
  renderReportTab(root) {
    const dm = getDorm(this.dormId);
    const editable = this.canEditDate();
    const isMorning = this.reportPeriod === 'morning';
    const isConfirmed = isMorning ? Boolean(this.draftPub?.confirmedMorning) : Boolean(this.draftPub?.confirmedEvening);

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        <div class="bg-[#EBF1F6] p-1 rounded-2xl grid grid-cols-2 gap-1">
          <button onclick="window.ROLE_DORM.reportPeriod='morning';window.APP.render();" class="py-2 rounded-xl font-bold transition ${isMorning?'bg-white text-ink plp-elevated':'text-muted'}">รอบเช้า</button>
          <button onclick="window.ROLE_DORM.reportPeriod='evening';window.APP.render();" class="py-2 rounded-xl font-bold transition ${!isMorning?'bg-white text-ink plp-elevated':'text-muted'}">รอบเย็น</button>
        </div>

        ${!isConfirmed ? `
          <section class="soft-card plp-elevated p-4 bg-amber-50/90 flex items-center justify-between gap-3 text-amber-950">
            <p class="font-semibold">ยังไม่ได้ยืนยันยอด${isMorning ? 'รอบเช้า' : 'รอบเย็น'}</p>
            ${editable ? `<button onclick="window.ROLE_DORM.tab='daily';window.ROLE_DORM.openWizard('${isMorning?'morning':'evening'}', 3);" class="shrink-0 h-9 px-3.5 rounded-2xl bg-[#203A3C] text-white font-bold text-xs">ไปยืนยันยอด</button>` : ''}
          </section>
        ` : ''}

        <section class="soft-card p-4 space-y-3">
          <div>
            <h2 class="plp-t-section text-ink">ภาพรายงาน${isMorning ? 'รอบเช้า' : 'รอบเย็น'}ส่ง LINE</h2>
            <p class="text-muted">หอ${dm.full} · ${formatThaiDate(this.dateISO, true)}</p>
          </div>
          <div class="rounded-2xl overflow-hidden bg-[#F2F7FD]">${this.buildDormReportCardHTML()}</div>
          <button onclick="window.ROLE_DORM.downloadReportPng()" ${isConfirmed ? '' : 'disabled'} class="plp-btn w-full ${isConfirmed ? 'plp-btn-primary' : 'plp-btn-secondary'}">
            <i data-lucide="${isConfirmed ? 'download' : 'lock'}" class="w-4 h-4"></i> <span>${isConfirmed ? 'บันทึกภาพส่ง LINE' : 'ยืนยันยอดก่อนบันทึกภาพ'}</span>
          </button>
        </section>
      </div>
    `;
  },

  getPeriodHomeStudentIds(isMorning) {
    const mCut = this.getMorningCutoffTime();
    const todayLogs = Array.isArray(this.draftPub?.inOutLogs) ? this.draftPub.inOutLogs : [];
    const yestLogs = Array.isArray(this.yesterdayPubDoc?.inOutLogs) ? this.yesterdayPubDoc.inOutLogs : [];
    const ids = new Set();

    if (isMorning) {
      yestLogs.forEach(lg => {
        if (lg.action === 'OUT' && lg.afterEveningLock && lg.studentId) ids.add(lg.studentId);
      });
      todayLogs.forEach(lg => {
        if (lg.action === 'OUT' && (lg.time || '00:00') <= mCut && lg.studentId) ids.add(lg.studentId);
      });
    } else {
      todayLogs.forEach(lg => {
        if (lg.action === 'OUT' && (lg.time || '00:00') > mCut && !lg.afterEveningLock && lg.studentId) ids.add(lg.studentId);
      });
    }
    return ids;
  },

  buildDormReportCardHTML() {
    const dm = getDorm(this.dormId);
    const cfg = this.app.getCfg();
    const isMorning = this.reportPeriod === 'morning';
    const stMap = isMorning
      ? (this.draftPub.morningSnapshot?.statuses || this.draftPub.statuses)
      : (this.draftPub.eveningSnapshot?.statuses || this.draftPub.statuses);
    const counts = isMorning ? this.getMorningCounts() : this.getEveningCounts();
    const tempMap = isMorning ? this.draftPub.morningTemps : this.draftPub.eveningTemps;
    const feverTh = Number(cfg.feverThreshold) || 37.5;
    const feverCnt = this.students.filter(st => !isNaN(parseFloat(tempMap?.[st.id])) && parseFloat(tempMap[st.id]) >= feverTh).length;
    const team = resolveActiveDormTeam(this.app.roster, this.dormId, this.dateISO, nowHHMM(), cfg.sundayShiftTime);

    const periodHomeIds = this.getPeriodHomeStudentIds(isMorning);
    const healthTrackList = this.students.filter(st => {
      const s = stMap[st.id] || 'IN_SCHOOL';
      const t = parseFloat(tempMap?.[st.id]);
      return s === 'HOSPITAL' || s === 'INFIRMARY' || (!isNaN(t) && t >= feverTh);
    });
    const periodHomeList = this.students.filter(st => stMap[st.id] === 'AT_HOME' && periodHomeIds.has(st.id));

    const inOutLogs = Array.isArray(this.draftPub?.inOutLogs) ? this.draftPub.inOutLogs : [];
    const inCnt = inOutLogs.filter(x => x.action === 'IN').length;
    const outCnt = inOutLogs.filter(x => x.action === 'OUT').length;
    const homeWindowTitle = isMorning
      ? `กลับบ้านช่วงหลังเย็นเมื่อวาน–${this.getMorningCutoffTime()} น. (${periodHomeList.length} คน)`
      : `กลับบ้านระหว่างวันวันนี้ (${periodHomeList.length} คน)`;

    return `
      <div style="font-family:'Google Sans','Sarabun',sans-serif;background:#fff;color:#203A3C;width:100%;box-sizing:border-box;">
        <div style="background:linear-gradient(145deg,${dm.main},${dm.dark});color:#fff;padding:16px 18px;">
          <div style="font-size:11px;line-height:1.5;opacity:.9;">รายงานยอด${isMorning ? 'รอบเช้า' : 'รอบเย็น'} · ${esc(cfg.schoolName)}</div>
          <div style="font-family:'Playpen Sans Thai',sans-serif;font-size:19px;font-weight:700;line-height:1.45;margin-top:4px;">หอ${dm.full}</div>
          <div style="font-size:12px;line-height:1.5;opacity:.92;margin-top:4px;">${formatThaiDate(this.dateISO, true)}</div>
        </div>
        <div style="padding:14px 18px;display:flex;flex-direction:column;gap:10px;font-size:12px;">
          <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;text-align:center;font-variant-numeric:tabular-nums;">
            <div style="background:#F2F7FD;border-radius:10px;padding:8px 4px;"><b style="font-size:17px;color:${dm.main};">${counts.inSchool}</b><div style="font-size:10px;color:#5E7275;">อยู่ รร.</div></div>
            <div style="background:#F2F7FD;border-radius:10px;padding:8px 4px;"><b style="font-size:17px;color:#B84343;">${feverCnt}</b><div style="font-size:10px;color:#5E7275;">มีไข้</div></div>
            <div style="background:#F2F7FD;border-radius:10px;padding:8px 4px;"><b style="font-size:17px;color:#C86A2B;">${counts.sick+counts.hospital}</b><div style="font-size:10px;color:#5E7275;">พยบ./รพ.</div></div>
            <div style="background:#F2F7FD;border-radius:10px;padding:8px 4px;"><b style="font-size:17px;color:#5E7275;">${counts.atHome}</b><div style="font-size:10px;color:#5E7275;">กลับบ้านรวม</div></div>
          </div>
          ${healthTrackList.length ? `
            <div style="background:#FEF2F2;border-radius:12px;padding:10px 12px;">
              <div style="font-weight:700;color:#991B1B;margin-bottom:4px;">เฝ้าระวังไข้ / ป่วย (${healthTrackList.length} คน)</div>
              ${healthTrackList.slice(0, 12).map(st => {
                const s = stMap[st.id] || 'IN_SCHOOL';
                const t = tempMap?.[st.id];
                const lbl = s === 'HOSPITAL' ? 'ส่งต่อ รพ.' : s === 'INFIRMARY' ? 'เรือนพยบ.' : `ไข้ ${t}°C`;
                return `<div>• ${esc(formatStudentLabel(st, 'dropdown'))} — <b>${lbl}</b></div>`;
              }).join('')}
            </div>
          ` : ''}
          ${periodHomeList.length ? `
            <div style="background:#F2F7FD;border-radius:12px;padding:10px 12px;">
              <div style="font-weight:700;margin-bottom:4px;">${esc(homeWindowTitle)}</div>
              ${periodHomeList.slice(0, 12).map(st => `<div>• ${esc(formatStudentLabel(st, 'dropdown'))}</div>`).join('')}
            </div>
          ` : ''}
          ${!isMorning && inOutLogs.length ? `<div style="background:#E6F1F4;border-radius:10px;padding:7px 10px;font-size:11px;color:#203A3C;font-weight:600;">เคลื่อนไหวระหว่างวัน: รับเข้าหอ ${inCnt} · ส่งกลับบ้าน ${outCnt}</div>` : ''}
          <div style="border-top:1px solid #DCE7F0;padding-top:8px;font-size:11px;color:#5E7275;line-height:1.5;">
            <div style="font-weight:700;color:#203A3C;margin-bottom:2px;">ครูเวร${esc(team.teamNo)}</div>
            ${(team.displayNames || ['ยังไม่กำหนดชื่อครูเวร']).map(n => `<div>${esc(n)}</div>`).join('')}
            ${(() => {
              const cAt = isMorning ? this.draftPub.confirmedAt : this.draftPub.confirmedEveningAt;
              const cBy = isMorning ? this.draftPub.confirmedMorningBy : this.draftPub.confirmedEveningBy;
              if (!cAt && !cBy) return '';
              return `<div style="margin-top:4px;font-size:10.5px;color:#3F8897;font-weight:600;">ยืนยันยอด${isMorning ? 'เช้า' : 'เย็น'} ${esc(cAt || '-')} น.${cBy ? ` · โดย ${esc(cBy)}` : ''}</div>`;
            })()}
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