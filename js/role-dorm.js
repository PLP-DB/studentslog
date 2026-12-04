/**
 * js/role-dorm.js (v4.3B)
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
  userHasRole, isSubDormActive
} from './shared-utils.js';

const HK_LEVELS = ['ดีมาก', 'ดี', 'ควรปรับปรุง'];
const QUICK_TEMPS = ['36.5', '37.5', '38.0', '38.5'];
const BELONGING_KEYS = [
  { key: 'med', label: 'ยาประจำตัว' },
  { key: 'idCard', label: 'บัตรประชาชน' },
  { key: 'disCard', label: 'บัตรคนพิการ' },
  { key: 'items', label: 'ของใช้ส่วนตัว' }
];
const REPAIR_CATS = ['ไฟฟ้า/พัดลม', 'ประปา/ห้องน้ำ', 'ประตู/หน้าต่าง/มุ้งลวด', 'เตียง/ตู้/ครุภัณฑ์', 'อื่นๆ'];
const DOCTOR_SPECS = ['แพทย์พัฒนาการ', 'จิตเวช', 'ลมชัก/ระบบประสาท', 'ไทรอยด์/ต่อมไร้ท่อ', 'โรคหัวใจ', 'ตา/หูคอจมูก'];

export const DormRole = {
  app: null,
  dormId: 'chai1',
  dateISO: todayISO(),
  tab: 'daily',            // 'daily' | 'inout' | 'report'
  period: 'morning',       // 'morning' | 'noon' | 'evening'
  morningStep: 1,          // 1 | 2 | 3
  morningShowStatusList: false, // พับรายชื่อเด็กตอนเช้าไว้ก่อน (Fold by default)
  eveningStep: 1,          // 1 | 2 | 3
  eveningShowStatus: false,
  reportPeriod: 'morning', // 'morning' | 'evening'
  walletSubTab: 'belongings', // 'belongings' | 'repairs'
  walletSearch: '',
  walletExportPeriod: 'month', // 'week' | 'month' | 'term'
  walletTxDraft: null,
  apptDraft: null,
  repairDraft: null,
  statusFilter: 'all',
  search: '',
  eveningSearch: '',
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

  mount(app, dormId) {
    this.app = app;
    this.dormId = dormId || 'chai1';
    this.dateISO = todayISO();
    this.tab = 'daily';
    const hh = nowHHMM();
    this.period = hh < '11:30' ? 'morning' : hh < '15:30' ? 'noon' : 'evening';
    this.morningStep = 1;
    this.morningShowStatusList = false;
    this.eveningStep = 1;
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
      eveningFeverCare: JSON.parse(JSON.stringify(p.eveningFeverCare || {}))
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
    this.dirty = false;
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
    const counts = this.computeCounts();
    const isMorning = this.period === 'morning';
    const isNoon = this.period === 'noon';
    const stepTxt = isMorning
      ? `รอบเช้า · ขั้น ${this.morningStep}/3`
      : isNoon
        ? 'รอบกลางวัน'
        : `เย็นและก่อนนอน · ขั้น ${this.eveningStep}/3`;
    return {
      dirty: this.dirty,
      sub: this.dirty ? 'มีการแก้ไขที่ยังไม่บันทึก' : `อยู่หอ/มาเรียน ${counts.inSchool} จาก ${counts.total} คน`,
      title: `หอ${getDorm(this.dormId).short} · ${stepTxt}`,
      btnLabel: isMorning
        ? (this.draftPub?.confirmedMorning ? 'บันทึกอัปเดตเช้า' : 'ยืนยันส่งรายงานเช้า')
        : (isNoon ? 'บันทึกยามื้อกลางวัน' : (this.draftPub?.confirmedEvening ? 'บันทึกอัปเดตเย็น' : 'ยืนยันส่งรายงานเย็น')),
      onClick: isMorning ? 'window.ROLE_DORM.saveDaily(true, false)' : (isNoon ? 'window.ROLE_DORM.saveDaily(false, false)' : 'window.ROLE_DORM.saveDaily(false, true)')
    };
  },

  computeCounts() {
    const stMap = this.draftPub?.statuses || {};
    const tMap = this.draftPub?.morningTemps || {};
    const feverTh = Number(this.app.getCfg().feverThreshold) || 37.5;
    let total = this.students.length, inSchool = 0, sick = 0, hospital = 0, atHome = 0, fever = 0;

    this.students.forEach(st => {
      const s = stMap[st.id] || 'IN_SCHOOL';
      const t = parseFloat(tMap[st.id]);
      if (!isNaN(t) && t >= feverTh) fever++;
      if (s === 'AT_HOME') atHome++;
      else if (s === 'HOSPITAL') hospital++;
      else if (s === 'INFIRMARY') sick++;
      else inSchool++;
    });
    return { total, inSchool, sick, hospital, atHome, fever };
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
   * ======================================================================== */
  openBaselineSetupSheet() {
    const curMap = { ...(this.draftPub?.statuses || {}) };
    const homeSinceMap = { ...(this.currentStatusDoc?.homeSince || {}) };
    this.baselineDraft = { statuses: {}, homeSince: {} };
    this.students.forEach(st => {
      const s = curMap[st.id] || 'IN_SCHOOL';
      this.baselineDraft.statuses[st.id] = s;
      if (s === 'AT_HOME') this.baselineDraft.homeSince[st.id] = homeSinceMap[st.id] || this.dateISO;
    });
    this.renderBaselineSetupSheet();
  },

  renderBaselineSetupSheet() {
    const d = this.baselineDraft;
    const dm = getDorm(this.dormId);
    const awayCnt = this.students.filter(st => (d.statuses[st.id] || 'IN_SCHOOL') !== 'IN_SCHOOL').length;

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
        <div>
          <h3 class="font-display font-bold text-base text-ink">ตั้งต้นสถานะนักเรียนปัจจุบัน · หอ${dm.short}</h3>
          <p class="text-xs text-muted">ทุกคนตั้งไว้เป็น "อยู่หอ" แล้ว แตะเลือกเฉพาะคนที่ไม่อยู่หอวันนี้ค่ะ</p>
        </div>
        <button onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>

      <div class="p-4 space-y-2.5 overflow-y-auto flex-1 text-xs">
        <div class="p-3 rounded-2xl bg-sky-50 border border-sky-200 text-sky-950 flex items-center justify-between">
          <span>อยู่หอปกติ: <b>${this.students.length - awayCnt} คน</b></span>
          <span>ไม่อยู่หอ: <b class="text-amber-800">${awayCnt} คน</b></span>
        </div>

        ${this.students.map(st => {
          const s = d.statuses[st.id] || 'IN_SCHOOL';
          const since = d.homeSince[st.id] || this.dateISO;
          return `
            <div class="p-3 rounded-2xl border ${s === 'IN_SCHOOL' ? 'bg-white border-line' : 'bg-amber-50/50 border-amber-200'} space-y-2">
              <div class="flex items-center justify-between gap-2">
                <div class="min-w-0">
                  <p class="font-semibold text-sm text-ink truncate">${esc(st.nickname)} · ${esc(st.fullNameNoTitle)}</p>
                  <p class="text-muted">${esc(st.className)}</p>
                </div>
                <div class="flex gap-1 shrink-0">
                  ${[['IN_SCHOOL','อยู่หอ'],['AT_HOME','อยู่บ้าน'],['HOSPITAL','อยู่ รพ.'],['INFIRMARY','เรือนพยบ.']].map(([k, lbl]) => `
                    <button type="button" onclick="window.ROLE_DORM.setBaselineStudent('${esc(st.id)}','${k}')" class="px-2 py-1 rounded-lg font-semibold border ${s === k ? 'text-white border-transparent' : 'bg-canvas text-ink border-line'}" style="${s === k ? `background:${dm.main};` : ''}">${lbl}</button>
                  `).join('')}
                </div>
              </div>
              ${s === 'AT_HOME' ? `
                <div class="flex items-center justify-between gap-2 pt-1 border-t border-amber-200/70">
                  <span class="text-amber-900 font-semibold">กลับบ้านตั้งแต่วันที่ (ไว้นับ 7 วันตรวจ ATK):</span>
                  <input type="date" value="${since}" onchange="window.ROLE_DORM.baselineDraft.homeSince['${esc(st.id)}']=this.value;" class="h-8 bg-white border border-amber-200 rounded-lg px-2 outline-none" />
                </div>
              ` : ''}
            </div>
          `;
        }).join('')}
      </div>

      <div class="p-4 bg-white border-t border-line shrink-0 sheet-safe-pb">
        <button onclick="window.ROLE_DORM.saveBaselineSetup()" class="w-full h-12 rounded-2xl text-white font-display font-bold text-sm" style="background:${dm.main};">
          บันทึกสถานะตั้งต้นและใช้ต่อเนื่องทุกวัน
        </button>
      </div>
    `, false, true);
  },

  setBaselineStudent(sid, status) {
    this.baselineDraft.statuses[sid] = status;
    if (status === 'AT_HOME' && !this.baselineDraft.homeSince[sid]) {
      this.baselineDraft.homeSince[sid] = this.dateISO;
    }
    this.renderBaselineSetupSheet();
  },

  async saveBaselineSetup() {
    const d = this.baselineDraft;
    await FB.saveDocMerge(['dormCurrentStatus', this.dormId], {
      dormId: this.dormId,
      initialized: true,
      statuses: d.statuses,
      homeSince: d.homeSince
    });
    this.draftPub.statuses = { ...d.statuses };
    this.app.closeSheet(true);
    await this.saveDaily(false);
    this.app.toast('บันทึกสถานะตั้งต้นเรียบร้อยแล้ว ระบบจะส่งต่อสถานะให้อัตโนมัติทุกวันค่ะ', 'success');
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
    const hasAllergy = Boolean(med.drugAllergy && med.drugAllergy !== '-' && med.drugAllergy !== 'ไม่มี');

    return `
      <div class="mt-2 p-3 rounded-2xl bg-amber-50/90 border border-rose-300 space-y-2.5 text-xs">
        <div class="flex items-center justify-between gap-2">
          <span class="font-display font-bold text-rose-800 flex items-center gap-1">
            <i data-lucide="thermometer-sun" class="w-4 h-4 text-rose-600"></i> ผู้ช่วยดูแลเด็กมีไข้ & คำนวณยา
          </span>
          <span class="px-2 py-0.5 rounded-lg text-[10.5px] font-bold ${hasAllergy ? 'bg-rose-600 text-white' : 'bg-emerald-100 text-emerald-800'}">
            ${hasAllergy ? `แพ้ยา: ${esc(med.drugAllergy)}` : 'ไม่มีประวัติแพ้ยา'}
          </span>
        </div>

        <!-- คำนวณพาราฯ 325/500 ตามน้ำหนักตัว -->
        <div class="bg-white rounded-xl p-2.5 border border-amber-200 space-y-1.5">
          <div class="flex items-center justify-between gap-2">
            <span class="font-semibold text-ink">น้ำหนักตัว (จาก StudentData / แก้ได้):</span>
            <div class="flex items-center gap-1 shrink-0">
              <input type="number" step="0.5" inputmode="decimal" ${editable ? '' : 'disabled'} value="${esc(weightVal)}" oninput="window.ROLE_DORM.updateFeverWeightDom('${periodType}','${esc(sid)}',this.value)" placeholder="กก." class="w-16 h-7 bg-canvas border border-line rounded-lg px-2 text-right font-bold text-ink outline-none" />
              <span class="text-muted">กก.</span>
            </div>
          </div>
          <div id="feverDose_${periodType}_${esc(sid)}" class="pt-1 border-t border-line/60">
            <p class="font-display font-bold text-sm ${dose.valid ? (dose.isLiquid ? 'text-amber-800' : 'text-sky-900') : 'text-rose-700'}">${esc(dose.primary)}</p>
            ${dose.alt ? `<p class="text-[11px] text-muted">${esc(dose.alt)}</p>` : ''}
            <p class="text-[10.5px] text-amber-900 mt-0.5">${esc(dose.note)}</p>
          </div>
        </div>

        <!-- เวลาให้ยาลดไข้ -> คำนวณวัดไข้ซ้ำ (+30 นาที) & ยารอบถัดไป (+4 ชม.) -->
        <div class="grid grid-cols-3 gap-1.5">
          <div class="bg-white rounded-xl p-2 border border-amber-200">
            <label class="text-[10px] text-muted block">เวลาให้ยาลดไข้</label>
            <input type="time" ${editable ? '' : 'disabled'} value="${esc(medTime)}" onchange="window.ROLE_DORM.updateFeverMedTimeDom('${periodType}','${esc(sid)}',this.value)" class="w-full font-display font-bold text-sm bg-transparent text-ink outline-none mt-0.5" />
          </div>
          <div class="bg-sky-50 rounded-xl p-2 border border-sky-200 text-center">
            <span class="text-[10px] text-sky-800 block">วัดไข้ซ้ำ (+30 น.)</span>
            <b id="feverRecheck_${periodType}_${esc(sid)}" class="font-display text-sm text-sky-950">${recheckTime} น.</b>
          </div>
          <div class="bg-rose-50 rounded-xl p-2 border border-rose-200 text-center">
            <span class="text-[10px] text-rose-800 block">ยารอบถัดไป (+4 ชม.)</span>
            <b id="feverNextMed_${periodType}_${esc(sid)}" class="font-display text-sm text-rose-950">${nextMedTime} น.</b>
          </div>
        </div>

        <!-- ปุ่มติ๊กการดูแลเบื้องต้น -->
        <div class="space-y-1">
          <p class="text-[11px] font-semibold text-ink">แตะการดูแลที่ทำไปแล้ว:</p>
          <div class="flex flex-wrap gap-1.5">
            ${FEVER_CARE_ACTIONS.map(act => {
              const on = (care.actions || []).includes(act);
              return `<button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.toggleFeverActionDom('${periodType}','${esc(sid)}','${esc(act)}',this)" class="px-2.5 py-1 rounded-xl text-[11px] font-semibold border transition ${on ? 'bg-emerald-600 text-white border-transparent' : 'bg-white text-ink border-line'}">${on ? '✓ ' : ''}${esc(act)}</button>`;
            }).join('')}
          </div>
        </div>

        <!-- สัญญาณอันตราย -->
        <div class="p-2 rounded-xl bg-rose-100/70 border border-rose-200 text-[10.5px] text-rose-950 leading-snug">
          <b>สัญญาณอันตราย (แจ้งพยาบาลทันที):</b> ${esc(FEVER_DANGER_SIGNS)}
        </div>

        <!-- ปุ่มคัดลอกแจ้งไลน์กลุ่มสุขภาพ -->
        <button type="button" onclick="window.ROLE_DORM.copyFeverAlertLine('${periodType}','${esc(sid)}')" class="w-full h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-display font-bold text-xs flex items-center justify-center gap-1.5 shadow-2xs active:scale-[0.98] transition">
          <i data-lucide="copy" class="w-3.5 h-3.5"></i> คัดลอกแจ้งไลน์กลุ่มสุขภาพ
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
    const feverTh = Number(this.app.getCfg().feverThreshold) || 37.5;
    const num = parseFloat(clean);
    const isFever = !isNaN(num) && num >= feverTh;
    if (inp) {
      if (inp.value !== clean) inp.value = clean;
      inp.classList.toggle('text-rose-600', isFever);
      inp.classList.toggle('text-ink', !isFever);
    }

    // ไฮไลต์ปุ่ม Quick Chip ตัวที่ตรงค่า
    document.querySelectorAll(`[data-qtemp="${periodType}_${sid}"]`).forEach(btn => {
      const v = btn.getAttribute('data-val');
      const on = clean !== '' && parseFloat(clean) === parseFloat(v);
      const isHot = parseFloat(v) >= feverTh;
      btn.className = `px-2 py-1 rounded-lg text-[11px] font-bold border transition ${on ? (isHot ? 'bg-rose-600 text-white border-transparent' : 'bg-emerald-600 text-white border-transparent') : 'bg-white text-ink border-line'}`;
    });

    // กาง/ซ่อนกล่องดูแลไข้และคำนวณยาอัตโนมัติ (Inline Auto-Expand)
    const feverMount = document.getElementById(`feverBox_${periodType}_${sid}`);
    if (feverMount) {
      if (isFever) {
        if (!feverMount.innerHTML.trim()) {
          feverMount.innerHTML = this.renderFeverCareBoxInner(periodType, sid);
          if (window.lucide) lucide.createIcons();
        }
        feverMount.classList.remove('hidden');
      } else {
        feverMount.classList.add('hidden');
      }
    }

    // อัปเดตแถบตัวนับความคืบหน้า (วัดแล้ว X/Y คน)
    this.updateTempProgressDom(periodType);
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
    }
    if (confirmEvening) {
      this.draftPub.confirmedEvening = true;
      this.draftPub.confirmedEveningAt = this.draftPub.confirmedEveningAt || now;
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

      await updateMonthlyRollupDay(
        this.dateISO, this.dormId, this.students,
        this.draftPub.statuses, this.draftPub.morningTemps,
        Number(this.app.getCfg().feverThreshold) || 37.5
      );

      await FB.logAudit(`บันทึกข้อมูลหอ${getDorm(this.dormId).full} วันที่ ${formatThaiDate(this.dateISO)} (อยู่ รร. ${counts.inSchool}/${counts.total})`);
      this.dirty = false;
      this.app.toast('บันทึกข้อมูลหอนอนและอัปเดตยอดเรียบร้อยแล้วค่ะ', 'success');
      this.app.render();
    } catch (err) {
      console.error(err);
      this.app.toast(`บันทึกไม่สำเร็จ: ${err.message}`, 'error');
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

  renderDailyWorkspace(root) {
    const dm = getDorm(this.dormId);
    const counts = this.computeCounts();
    const editable = this.canEditDate();
    const cfg = this.app.getCfg();
    const team = resolveActiveDormTeam(this.app.roster, this.dormId, this.dateISO, nowHHMM(), cfg.sundayShiftTime);
    const needBaseline = this.currentStatusLoaded && !this.currentStatusDoc?.initialized && this.students.length > 0;
    const ho = this.getHandoverItems();

    root.innerHTML = `
      <div class="space-y-4">
        ${renderDatePickerBarHTML({
          dateISO: this.dateISO,
          onDeltaCall: 'window.ROLE_DORM.changeDate',
          onPickCall: 'window.ROLE_DORM.pickDate',
          subtitle: editable ? `เวร${team.teamNo}: ${esc(team.namesText)}` : 'อ่านอย่างเดียว (ย้อนหลังเกิน 1 วัน)',
          subtitleClass: editable ? 'text-muted' : 'text-rose-600 font-semibold',
          accentColor: dm.main
        })}

        ${needBaseline ? `
          <section class="bg-amber-50 border-2 border-amber-300 rounded-3xl p-4 shadow-card space-y-2.5 text-xs">
            <div class="flex items-start gap-2.5">
              <span class="w-9 h-9 rounded-2xl bg-amber-600 text-white flex items-center justify-center shrink-0"><i data-lucide="users-round" class="w-4 h-4"></i></span>
              <div>
                <h2 class="font-display font-bold text-sm text-amber-950">ตั้งต้นสถานะนักเรียนหอ${dm.short} (ทำครั้งแรก)</h2>
                <p class="text-amber-900 mt-0.5 leading-relaxed">แตะติ๊กเฉพาะนักเรียนที่ <b>ไม่อยู่หอในวันนี้</b> (อยู่บ้าน / อยู่ รพ.) เพื่อให้ระบบจำสถานะต่อเนื่องไปทุกวันค่ะ</p>
              </div>
            </div>
            <button onclick="window.ROLE_DORM.openBaselineSetupSheet()" class="w-full h-11 rounded-2xl bg-amber-600 text-white font-display font-bold text-sm">กำหนดสถานะนักเรียนปัจจุบัน</button>
          </section>
        ` : ''}

        <!-- การ์ดสรุปยอดหอนอน -->
        <section class="text-white rounded-[26px] p-4 shadow-card space-y-3" style="background:linear-gradient(145deg,${dm.main},${dm.dark});">
          <div class="flex items-start justify-between gap-2">
            <div>
              <span class="inline-flex items-center gap-1.5 text-xs font-semibold bg-white/15 px-2.5 py-1 rounded-full">
                <i data-lucide="home" class="w-3.5 h-3.5"></i> หอ${dm.full}
              </span>
              <h2 class="font-display font-bold text-2xl pt-1.5 leading-none">${counts.inSchool} <span class="text-sm font-sans font-normal text-white/85">/ ${counts.total} คน อยู่ รร.</span></h2>
              <p class="text-xs text-white/85 mt-1">${this.draftPub.confirmedMorning ? `ยืนยันรอบเช้าแล้ว (${this.draftPub.confirmedAt} น.)` : 'ยังไม่ยืนยันส่งรายงานรอบเช้า'}</p>
            </div>
            <div class="flex flex-col gap-1.5 shrink-0">
              <button onclick="window.ROLE_DORM.tab='report';window.APP.render();" class="h-9 px-3 rounded-xl bg-white text-ink font-display font-bold text-xs flex items-center gap-1.5 active:scale-95 transition">
                <i data-lucide="image" class="w-3.5 h-3.5" style="color:${dm.main};"></i> ภาพส่ง LINE
              </button>
              <button onclick="window.ROLE_DORM.openBaselineSetupSheet()" class="h-7 px-2.5 rounded-lg bg-white/15 text-white/90 text-[11px] font-semibold">ตั้งต้นสถานะ</button>
            </div>
          </div>

          <div class="grid grid-cols-4 gap-1.5 text-center">
            <div class="bg-white/15 rounded-2xl py-1.5"><p class="font-display font-bold text-base leading-none">${counts.inSchool}</p><p class="text-[10.5px] text-white/85 mt-0.5">อยู่ รร.</p></div>
            <div class="bg-white/15 rounded-2xl py-1.5"><p class="font-display font-bold text-base leading-none">${counts.fever}</p><p class="text-[10.5px] text-white/85 mt-0.5">มีไข้</p></div>
            <div class="bg-white/15 rounded-2xl py-1.5"><p class="font-display font-bold text-base leading-none">${counts.sick + counts.hospital}</p><p class="text-[10.5px] text-white/85 mt-0.5">พยบ./รพ.</p></div>
            <div class="bg-white/15 rounded-2xl py-1.5"><p class="font-display font-bold text-base leading-none">${counts.atHome}</p><p class="text-[10.5px] text-white/85 mt-0.5">กลับบ้าน</p></div>
          </div>
        </section>

        <!-- การ์ดสรุปส่งมอบเวร (Shift Handover Summary) -->
        ${ho.total > 0 ? `
          <section class="bg-purple-50/80 border border-purple-200 rounded-3xl p-3.5 shadow-card space-y-2 text-xs">
            <div class="flex items-center justify-between gap-2">
              <button type="button" onclick="window.ROLE_DORM.handoverOpen=!window.ROLE_DORM.handoverOpen;window.APP.render();" class="flex items-center gap-1.5 font-display font-bold text-sm text-purple-950">
                <i data-lucide="clipboard-list" class="w-4 h-4 text-purple-700"></i>
                <span>สรุปส่งมอบเวร / เฝ้าระวัง (${ho.total} รายการ)</span>
                <i data-lucide="${this.handoverOpen ? 'chevron-up' : 'chevron-down'}" class="w-4 h-4 text-purple-700"></i>
              </button>
              <button type="button" onclick="window.ROLE_DORM.copyHandoverSummary()" class="shrink-0 px-2.5 py-1 rounded-xl bg-white border border-purple-200 text-purple-800 font-semibold flex items-center gap-1">
                <i data-lucide="copy" class="w-3 h-3"></i> คัดลอก
              </button>
            </div>
            ${this.handoverOpen ? `
              <div class="space-y-1.5 pt-1">
                ${ho.hospList.map(st => `
                  <div class="bg-white rounded-2xl p-2.5 border border-purple-200/70 flex items-center justify-between gap-2">
                    <div class="min-w-0"><span class="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-bold">อยู่ รพ.</span> <b class="text-ink">${esc(st.nickname)}</b> (${esc(st.className)})</div>
                    <button onclick="window.ROLE_DORM.openEmergencyCard('${esc(st.id)}')" class="shrink-0 px-2 py-1 rounded-lg bg-rose-50 text-rose-700 font-semibold text-[11px]">ข้อมูลฉุกเฉิน</button>
                  </div>
                `).join('')}
                ${ho.infList.map(st => `
                  <div class="bg-white rounded-2xl p-2.5 border border-purple-200/70 flex items-center justify-between gap-2">
                    <div class="min-w-0"><span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">เรือนพยบ.</span> <b class="text-ink">${esc(st.nickname)}</b> (${esc(st.className)})</div>
                    <button onclick="window.ROLE_DORM.openEmergencyCard('${esc(st.id)}')" class="shrink-0 px-2 py-1 rounded-lg bg-rose-50 text-rose-700 font-semibold text-[11px]">ข้อมูลฉุกเฉิน</button>
                  </div>
                `).join('')}
                ${ho.careList.map(c => `
                  <div class="bg-white rounded-2xl p-2.5 border border-purple-200/70 space-y-0.5">
                    <div class="flex justify-between gap-2"><b class="text-ink">${esc(c.studentNameNoTitle)}</b><span class="px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 text-[10px] font-bold shrink-0">${esc(c.status)}</span></div>
                    ${c.continuousCare ? `<p class="text-rose-700 font-semibold">เฝ้าระวัง: ${esc(c.continuousCare)}</p>` : ''}
                  </div>
                `).join('')}
                ${ho.pendingList.map(p => `
                  <div class="bg-white rounded-2xl p-2.5 border border-amber-200 flex items-center justify-between gap-2">
                    <div class="min-w-0"><span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">ของค้างหอ</span> <b class="text-ink">${esc(p.name)}</b> · ${esc(p.itemsText)}</div>
                    <button onclick="window.ROLE_DORM.tab='inout';window.APP.render();" class="shrink-0 text-amber-800 font-semibold">จัดการ ›</button>
                  </div>
                `).join('')}
              </div>
            ` : ''}
          </section>
        ` : ''}

        <!-- ตัวสลับ 3 ช่วงเวลา -->
        <div class="bg-white p-1.5 rounded-2xl border border-line grid grid-cols-3 gap-1 shadow-2xs text-xs">
          ${[
            ['morning', 'ช่วงเช้า', 'sunrise'],
            ['noon', 'ช่วงกลางวัน', 'sun'],
            ['evening', 'เย็นและก่อนนอน', 'moon']
          ].map(([pk, lbl, ic]) => {
            const on = this.period === pk;
            return `
              <button onclick="window.ROLE_DORM.period='${pk}';window.APP.render();" class="py-2 px-1 rounded-xl font-display font-bold flex items-center justify-center gap-1 transition ${on ? 'text-white shadow-2xs' : 'text-muted hover:text-ink'}" style="${on ? `background:${dm.main};` : ''}">
                <i data-lucide="${ic}" class="w-3.5 h-3.5 shrink-0"></i>
                <span class="truncate">${lbl}</span>
              </button>
            `;
          }).join('')}
        </div>

        <div id="dormPeriodContent"></div>
      </div>
    `;

    const slot = document.getElementById('dormPeriodContent');
    if (!this.students.length) {
      slot.innerHTML = `<div class="bg-white rounded-3xl border border-dashed border-slate-300 p-8 text-center text-xs text-muted"><p class="font-bold text-sm text-ink">ยังไม่มีรายชื่อนักเรียนในหอ${dm.short}</p><p class="mt-1">กรุณาให้ผู้ดูแลระบบซิงก์รายชื่อนักเรียนเข้าสู่ระบบก่อนนะคะ</p></div>`;
      return;
    }

    if (this.period === 'morning') this.renderMorningWizard(slot);
    else if (this.period === 'noon') this.renderNoonPeriod(slot);
    else this.renderEveningWizard(slot);
  },

  /* ========================================================================
   * ช่วงเช้า: Wizard 3 ขั้นตอน (1. ยอดเด็ก & ยาเช้า · 2. ไข้·อารมณ์·เมื่อคืน · 3. แม่บ้าน & ส่งยอด)
   * ======================================================================== */
  renderMorningWizard(slot) {
    const dm = getDorm(this.dormId);
    const step = this.morningStep;
    const steps = [
      { n: 1, label: '1. ยอด & ยาเช้า' },
      { n: 2, label: '2. ไข้·อารมณ์' },
      { n: 3, label: '3. ปิดรอบเช้า' }
    ];

    slot.innerHTML = `
      <div class="space-y-4">
        <div class="grid grid-cols-3 gap-1.5 text-xs">
          ${steps.map(s => {
            const active = step === s.n;
            const done = step > s.n;
            return `
              <button onclick="window.ROLE_DORM.morningStep=${s.n};window.APP.render();" class="py-2.5 px-2 rounded-2xl border font-display font-bold text-center transition ${active ? 'text-white border-transparent shadow-2xs' : done ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-white border-line text-muted'}" style="${active ? `background:${dm.main};` : ''}">
                ${done ? '✓ ' : ''}${s.label}
              </button>
            `;
          }).join('')}
        </div>
        <div id="morningWizardBody"></div>
      </div>
    `;

    const body = document.getElementById('morningWizardBody');
    if (step === 1) this.renderMorningStep1(body);
    else if (step === 2) this.renderMorningStep2(body);
    else this.renderMorningStep3(body);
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
    const f = this.statusFilter;
    const morningMeds = this.getMealStudents('morning');
    const medDone = morningMeds.filter(st => this.draftPriv.medLogs?.morning?.[st.id]).length;
    const showList = this.morningShowStatusList || Boolean(q) || f !== 'all';

    body.innerHTML = `
      <div class="space-y-4 text-xs">
        <!-- ส่วนที่ 1: สรุปยอดเด็ก (พับรายชื่อไว้ก่อน ให้เสิร์ชหรือกางเฉพาะตอนยอดไม่ครบ) -->
        <section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-3">
          <div class="flex items-center justify-between gap-2">
            <div>
              <h3 class="font-display font-bold text-sm text-ink">1. เช็คยอดนักเรียน (${counts.inSchool}/${counts.total} คน อยู่หอ)</h3>
              <p class="text-muted mt-0.5">หากอยู่ครบปกติไม่ต้องกางรายชื่อ พิมพ์ค้นหาเฉพาะคนที่หายหรือมีปัญหาค่ะ</p>
            </div>
            <button type="button" onclick="window.ROLE_DORM.morningShowStatusList=!window.ROLE_DORM.morningShowStatusList;window.APP.render();" class="shrink-0 px-3 py-1.5 rounded-xl bg-canvas border border-line font-semibold text-ink">
              ${showList ? 'พับรายชื่อ ▲' : 'กางรายชื่อ ▼'}
            </button>
          </div>

          <div class="relative">
            <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2"></i>
            <input id="morningStep1SearchInp" type="text" value="${esc(this.search)}" oninput="window.ROLE_DORM.filterMorningStep1Dom(this.value)" placeholder="ค้นหาชื่อเล่น ชื่อจริง เพื่อแก้สถานะ..." class="w-full h-11 bg-canvas border border-line rounded-2xl pl-10 pr-4 text-sm outline-none" />
          </div>

          <div class="flex gap-1.5 overflow-x-auto no-scrollbar">
            ${[['all','ทั้งหมด',counts.total],['present','อยู่หอ/มาเรียน',counts.inSchool],['sick','พยบ./รพ.',counts.sick+counts.hospital],['home','กลับบ้าน',counts.atHome]].map(([k,lbl,n]) => `
              <button onclick="window.ROLE_DORM.statusFilter='${k}';if('${k}'!=='all')window.ROLE_DORM.morningShowStatusList=true;window.APP.render();" class="shrink-0 px-3 py-1.5 rounded-xl font-semibold border" style="${f===k?`background:${dm.main};color:#fff;border-color:transparent;`:'background:#fff;color:#1E2530;border-color:#E6E3DC;'}">${lbl} (${n})</button>
            `).join('')}
          </div>

          ${showList ? `
            <div id="dormStep1List" class="space-y-2 pt-1 max-h-96 overflow-y-auto">
              ${this.students.map(st => {
                const s = this.draftPub.statuses[st.id] || 'IN_SCHOOL';
                if (f === 'present' && s !== 'IN_SCHOOL') return '';
                if (f === 'sick' && s !== 'INFIRMARY' && s !== 'HOSPITAL') return '';
                if (f === 'home' && s !== 'AT_HOME') return '';

                const hay = `${st.nickname} ${st.fullNameNoTitle} ${st.className}`.toLowerCase();
                const hide = (q && !hay.includes(q)) ? 'style="display:none;"' : '';
                const appt = this.currentStatusDoc?.appointments?.[st.id];
                const nearAppt = appt?.date && daysBetweenISO(this.dateISO, appt.date) >= 0 && daysBetweenISO(this.dateISO, appt.date) <= 7;

                return `
                  <div data-stu-row data-hay="${esc(hay)}" ${hide} class="bg-canvas/70 rounded-2xl border border-line p-3 space-y-2">
                    <div class="flex items-center justify-between gap-2">
                      <div class="flex items-center gap-2.5 min-w-0">
                        ${avatarHTML(st, 'sm')}
                        <div class="min-w-0">
                          <p class="font-semibold text-sm text-ink truncate">${esc(st.nickname)} <span class="font-normal text-xs text-muted">${esc(st.fullNameNoTitle)}</span></p>
                          <div class="flex flex-wrap items-center gap-1 text-muted">
                            <span>${esc(st.className)}</span>
                            ${st.hasMed ? '<span class="px-1.5 py-0.2 rounded bg-sky-50 text-sky-700 text-[10.5px] font-semibold">มียา</span>' : ''}
                            ${nearAppt ? `<span class="px-1.5 py-0.2 rounded bg-purple-100 text-purple-800 text-[10px] font-bold">นัดหมอ ${formatThaiDate(appt.date)}</span>` : ''}
                            ${st.foodAllergy ? `<span class="px-1.5 py-0.2 rounded bg-rose-50 text-rose-700 text-[10.5px] font-semibold">แพ้: ${esc(st.foodAllergy)}</span>` : ''}
                          </div>
                        </div>
                      </div>
                      <button onclick="window.ROLE_DORM.openStudentDetailSheet('${esc(st.id)}')" class="w-8 h-8 rounded-xl bg-white border border-line text-muted flex items-center justify-center shrink-0" title="ข้อมูลเด็ก/วันนัด/ประวัติ/ฉุกเฉิน"><i data-lucide="info" class="w-4 h-4"></i></button>
                    </div>

                    <div class="grid grid-cols-4 gap-1.5">
                      ${[['IN_SCHOOL','อยู่หอ'],['AT_HOME','กลับบ้าน'],['INFIRMARY','เรือนพยบ.'],['HOSPITAL','ส่ง รพ.']].map(([k, lbl]) => `
                        <button ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.setStudentField('status','${esc(st.id)}','${k}')" class="h-9 rounded-xl font-semibold border transition ${s === k ? 'text-white border-transparent' : 'bg-white text-ink border-line'}" style="${s === k ? `background:${k==='AT_HOME'?'#475569':k==='HOSPITAL'?'#7E22CE':k==='INFIRMARY'?'#D97706':dm.main};` : ''}">${lbl}</button>
                      `).join('')}
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          ` : ''}
        </section>

        <!-- ส่วนที่ 2: ยามื้อเช้า (วางต่อในหน้าเดียวกันเลย เพื่อไม่ให้เผลอข้ามไปขั้น 2) -->
        <section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-3">
          <div class="flex items-center justify-between gap-2">
            <div>
              <h3 class="font-display font-bold text-sm text-ink">2. ยามื้อเช้า (${medDone}/${morningMeds.length} คน)</h3>
              <p class="text-muted">กดปุ่มด้านล่างหากรับประทานยาครบทุกคน แล้วแก้ไขเฉพาะคนที่ไม่ครบค่ะ</p>
            </div>
          </div>
          ${morningMeds.length ? `
            <button onclick="window.ROLE_DORM.markAllMedsInMeal('morning')" class="w-full h-11 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-display font-bold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition">
              <i data-lucide="check-check" class="w-4 h-4"></i> กินยามื้อเช้าทั้งหมดแล้ว (${morningMeds.length} คน)
            </button>
          ` : ''}
          <div class="space-y-2.5">
            ${morningMeds.map(st => this.renderMedStudentCard(st, 'morning')).join('') || '<p class="text-center text-muted py-3">ไม่มีนักเรียนที่ต้องรับประทานยามื้อเช้าค่ะ</p>'}
          </div>
        </section>

        <button onclick="window.ROLE_DORM.morningStep=2;window.APP.render();window.scrollTo({top:0,behavior:'smooth'});" class="w-full h-12 rounded-2xl text-white font-display font-bold text-sm flex items-center justify-center gap-2 shadow-sm" style="background:${dm.main};">
          <span>ถัดไป: วัดไข้เช้า อารมณ์ และเวลานอน–ตื่น</span>
          <i data-lucide="arrow-right" class="w-4 h-4"></i>
        </button>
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
    const cfg = this.app.getCfg();
    const feverTh = Number(cfg.feverThreshold) || 37.5;
    const presentStudents = this.students.filter(st => (this.draftPub.statuses[st.id] || 'IN_SCHOOL') !== 'AT_HOME');
    const filledCnt = presentStudents.filter(st => String(this.draftPub.morningTemps[st.id] || '').trim() !== '').length;
    const alertIds = new Set(this.infirmaryAlerts.map(c => c.studentId));
    const q = this.search.trim().toLowerCase();

    // จัดลำดับ: คนมีอาการเมื่อคืน / เฝ้าระวังพยาบาล -> คนมีไข้เช้านี้ -> คนปกติ
    const sorted = [...presentStudents].sort((a, b) => {
      const aOv = this.getOvernightIssue(a.id) || alertIds.has(a.id) ? 0 : 1;
      const bOv = this.getOvernightIssue(b.id) || alertIds.has(b.id) ? 0 : 1;
      if (aOv !== bOv) return aOv - bOv;
      const aFev = !isNaN(parseFloat(this.draftPub.morningTemps[a.id])) && parseFloat(this.draftPub.morningTemps[a.id]) >= feverTh ? 0 : 1;
      const bFev = !isNaN(parseFloat(this.draftPub.morningTemps[b.id])) && parseFloat(this.draftPub.morningTemps[b.id]) >= feverTh ? 0 : 1;
      return aFev - bFev;
    });

    const visible = this.onlyUnfilledMorning
      ? sorted.filter(st => String(this.draftPub.morningTemps[st.id] || '').trim() === '')
      : sorted;

    const overnightCnt = presentStudents.filter(st => Boolean(this.getOvernightIssue(st.id))).length;

    body.innerHTML = `
      <div class="space-y-3 text-xs">
        <div class="bg-white rounded-3xl border border-line p-3.5 shadow-card space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <div>
              <p id="tempProgress_morning" class="font-display font-bold text-sm text-ink">วัดแล้ว ${filledCnt}/${presentStudents.length} คน</p>
              ${overnightCnt ? `<p class="text-rose-700 font-semibold">มีอาการเมื่อคืนรอเช็กซ้ำ ${overnightCnt} คน (อยู่บนสุด)</p>` : '<p class="text-muted">กรอกไข้ ≥ ' + feverTh + '°C กล่องคำนวณยาจะกางอัตโนมัติค่ะ</p>'}
            </div>
            <button type="button" onclick="window.ROLE_DORM.moodGuideOpen=!window.ROLE_DORM.moodGuideOpen;window.APP.render();" class="shrink-0 px-2.5 py-1.5 rounded-xl bg-sky-50 border border-sky-200 text-sky-900 font-semibold">? เกณฑ์สังเกตอารมณ์</button>
          </div>

          ${this.moodGuideOpen ? `
            <div class="p-3 rounded-2xl bg-sky-50/70 border border-sky-200 space-y-1.5 text-[11.5px]">
              <p class="font-display font-bold text-sky-950">เกณฑ์กลางสังเกตอารมณ์ตอนตื่น (ใช้เหมือนกันทั้ง 6 หอ)</p>
              ${MOOD_CRITERIA.map(m => `
                <div class="flex items-start gap-2">
                  <span class="px-2 py-0.5 rounded-lg border font-bold shrink-0 ${m.badgeCls}">${m.key}</span>
                  <span class="text-ink leading-snug">${m.desc}</span>
                </div>
              `).join('')}
            </div>
          ` : ''}

          <div class="grid grid-cols-3 gap-1.5">
            ${editable ? `
              <button type="button" onclick="window.ROLE_DORM.fillNormalTempAllEmpty('morning')" class="h-9 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-display font-bold flex items-center justify-center gap-1 active:scale-[0.98] transition text-[11px]">
                <i data-lucide="thermometer" class="w-3.5 h-3.5"></i> 36.5 ที่ว่าง
              </button>
              <button type="button" onclick="window.ROLE_DORM.clearAllTemps('morning')" class="h-9 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold text-[11px]">เคลียร์ไข้</button>
            ` : '<div></div><div></div>'}
            <button type="button" onclick="window.ROLE_DORM.onlyUnfilledMorning=!window.ROLE_DORM.onlyUnfilledMorning;window.APP.render();" class="h-9 rounded-xl font-semibold border transition text-[11px] ${this.onlyUnfilledMorning ? 'bg-amber-600 text-white border-transparent' : 'bg-canvas text-ink border-line'}">
              ${this.onlyUnfilledMorning ? 'ยังไม่กรอก ✓' : 'ยังไม่กรอก'}
            </button>
          </div>
        </div>

        <div class="relative">
          <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2"></i>
          <input type="text" value="${esc(this.search)}" oninput="window.ROLE_DORM.filterMorningStep2Dom(this.value)" placeholder="ค้นหาชื่อเล่นหรือห้องเรียน..." class="w-full h-11 bg-white border border-line rounded-2xl pl-10 pr-4 text-sm outline-none" />
        </div>

        <div id="dormStep2List" class="space-y-2.5">
          ${visible.map(st => {
            const ov = this.getOvernightIssue(st.id);
            const fu = this.draftPub.overnightFollowUp?.[st.id] || '';
            const mood = this.draftPub.morningMoods[st.id] || 'ปกติ';
            const moodMeta = getMoodMeta(mood);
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
              <div data-stu-row data-hay="${esc(hay)}" ${hide} class="bg-white rounded-3xl border ${isFever ? 'border-rose-300 bg-rose-50/15' : ov ? 'border-amber-300' : 'border-line'} p-3.5 shadow-card space-y-2.5">
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-2.5 min-w-0">
                    ${avatarHTML(st, 'sm', isFever || Boolean(ov))}
                    <div class="min-w-0">
                      <p class="font-semibold text-sm text-ink truncate">${esc(st.nickname)} <span class="font-normal text-xs text-muted">${esc(st.className)}</span></p>
                    </div>
                  </div>
                  <span id="moodBadge_${esc(st.id)}" class="px-2 py-0.5 rounded-lg border text-[10.5px] font-bold shrink-0 ${moodMeta.badgeCls}">${esc(mood)}</span>
                </div>

                ${ov ? `
                  <div class="p-2.5 rounded-2xl bg-amber-50 border border-amber-200 space-y-2">
                    <p class="text-amber-950 leading-snug"><b class="text-rose-700">เมื่อคืน:</b> ${esc(ov.summary)}</p>
                    <div class="grid grid-cols-2 gap-1.5">
                      <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.setOvernightFollowUp('${esc(st.id)}','IMPROVED')" class="h-8 rounded-xl font-bold border transition ${fu === 'IMPROVED' ? 'bg-emerald-600 text-white border-transparent' : 'bg-white text-emerald-800 border-emerald-200'}">${fu === 'IMPROVED' ? '✓ ' : ''}ดีขึ้น / ปกติแล้ว</button>
                      <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.setOvernightFollowUp('${esc(st.id)}','PERSISTING')" class="h-8 rounded-xl font-bold border transition ${fu === 'PERSISTING' ? 'bg-rose-600 text-white border-transparent' : 'bg-white text-rose-700 border-rose-200'}">${fu === 'PERSISTING' ? '✓ ' : ''}ยังมีอาการ</button>
                    </div>
                  </div>
                ` : ''}

                <div class="grid grid-cols-2 gap-1.5">
                  <div id="moodBox_${esc(st.id)}" class="rounded-xl px-2.5 py-1.5 border transition ${moodMeta.badgeCls}">
                    <label class="text-[10px] opacity-80 block">อารมณ์ตอนตื่น</label>
                    <select ${editable ? '' : 'disabled'} onchange="window.ROLE_DORM.setStudentField('mood','${esc(st.id)}',this.value)" class="w-full font-bold bg-transparent outline-none">
                      ${MOOD_CRITERIA.map(m => `<option value="${m.key}" ${mood === m.key ? 'selected' : ''}>${m.key}</option>`).join('')}
                    </select>
                  </div>
                  <div class="bg-canvas rounded-xl px-2.5 py-1.5 border border-line">
                    <label class="text-[10px] text-muted block">อุณหภูมิเช้า (°C)</label>
                    <input id="tempInp_morning_${esc(st.id)}" type="number" step="0.1" inputmode="decimal" ${editable ? '' : 'disabled'} value="${esc(mT)}" oninput="window.ROLE_DORM.setTempValueDom('morning','${esc(st.id)}',this.value)" placeholder="36.5" class="w-full font-bold bg-transparent outline-none ${isFever ? 'text-rose-600' : 'text-ink'}" />
                  </div>
                </div>

                ${this.renderTempQuickChips('morning', st.id, mT)}

                <!-- กล่องดูแลไข้และคำนวณพาราฯ กางอัตโนมัติเมื่อไข้ >= เกณฑ์ -->
                <div id="feverBox_morning_${esc(st.id)}" class="${isFever ? '' : 'hidden'}">${isFever ? this.renderFeverCareBoxInner('morning', st.id) : ''}</div>

                <!-- เวลานอน–ตื่นเมื่อคืน (รวมในการ์ดเดียวกับอารมณ์และอุณหภูมิ) -->
                <div class="p-2 rounded-xl ${lowSleep ? 'bg-purple-50/70 border border-purple-200' : 'bg-canvas/70 border border-line'} space-y-1.5">
                  <div class="flex items-center justify-between gap-2">
                    <span class="text-[10.5px] font-semibold text-muted">เวลานอน–ตื่นเมื่อคืน</span>
                    <span id="sleepBadge_${esc(st.id)}" class="px-2 py-0.5 rounded-lg text-[10.5px] font-bold ${lowSleep ? 'bg-purple-100 text-purple-800' : 'bg-white text-muted'}">${sleepHrs ?? '-'} ชม. ${lowSleep ? '(นอนน้อย)' : ''}</span>
                  </div>
                  <div class="grid grid-cols-2 gap-1.5">
                    <div class="bg-white rounded-lg px-2 py-1 border border-line flex items-center justify-between">
                      <span class="text-[10.5px] text-muted">นอน</span>
                      <input type="time" ${editable ? '' : 'disabled'} value="${esc(se.bed)}" onchange="window.ROLE_DORM.setSleepField('${esc(st.id)}','bed',this.value)" class="font-bold bg-transparent outline-none text-ink" />
                    </div>
                    <div class="bg-white rounded-lg px-2 py-1 border border-line flex items-center justify-between">
                      <span class="text-[10.5px] text-muted">ตื่น</span>
                      <input type="time" ${editable ? '' : 'disabled'} value="${esc(se.wake)}" onchange="window.ROLE_DORM.setSleepField('${esc(st.id)}','wake',this.value)" class="font-bold bg-transparent outline-none text-ink" />
                    </div>
                  </div>
                </div>

                <input type="text" ${editable ? '' : 'disabled'} value="${esc(note)}" oninput="window.ROLE_DORM.setStudentField('note','${esc(st.id)}',this.value)" placeholder="อาการผิดปกติ / ข้อความถึงพยาบาล (ถ้ามี)..." class="w-full h-9 bg-canvas border border-line rounded-xl px-3 text-xs outline-none" />
              </div>
            `;
          }).join('') || '<div class="bg-white rounded-3xl border border-line p-8 text-center text-emerald-700 font-semibold">กรอกอุณหภูมิครบทุกคนแล้วค่ะ ✓</div>'}
        </div>

        <div class="grid grid-cols-3 gap-2">
          <button onclick="window.ROLE_DORM.morningStep=1;window.APP.render();" class="h-12 rounded-2xl bg-white border border-line font-semibold text-ink">← ย้อนกลับ</button>
          <button onclick="window.ROLE_DORM.morningStep=3;window.APP.render();window.scrollTo({top:0,behavior:'smooth'});" class="col-span-2 h-12 rounded-2xl text-white font-display font-bold text-sm" style="background:${dm.main};">ถัดไป: ปิดรอบเช้าและส่งยอด →</button>
        </div>
      </div>
    `;
  },

  renderMorningStep3(body) {
    const dm = getDorm(this.dormId);
    const counts = this.computeCounts();
    const morningMeds = this.getMealStudents('morning');
    const medDone = morningMeds.filter(st => this.draftPriv.medLogs?.morning?.[st.id]).length;
    const unloggedMeds = Math.max(0, morningMeds.length - medDone);

    body.innerHTML = `
      <div class="space-y-3.5 text-xs">
        <section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-2.5">
          <h3 class="font-display font-bold text-sm text-ink">สรุปความพร้อมรอบเช้า</h3>
          <div class="grid grid-cols-2 gap-2">
            <div class="p-2.5 rounded-2xl bg-canvas border border-line"><span class="text-muted">อยู่หอ/ไปเรียน</span><p class="font-display font-bold text-lg text-ink">${counts.inSchool}/${counts.total} คน</p></div>
            <div class="p-2.5 rounded-2xl ${counts.fever ? 'bg-rose-50 border border-rose-200' : 'bg-canvas border border-line'}"><span class="text-muted">มีไข้เช้านี้</span><p class="font-display font-bold text-lg ${counts.fever ? 'text-rose-700' : 'text-ink'}">${counts.fever} คน</p></div>
          </div>
          ${unloggedMeds > 0 ? `
            <div class="p-2.5 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-2 text-amber-950">
              <span>ยังไม่ได้ติ๊กยามื้อเช้าอีก <b>${unloggedMeds} คน</b></span>
              <button onclick="window.ROLE_DORM.morningStep=1;window.APP.render();" class="px-2.5 py-1 rounded-lg bg-amber-600 text-white font-semibold shrink-0">ไปติ๊กยา</button>
            </div>
          ` : '<p class="text-emerald-700 font-semibold">ยามื้อเช้าบันทึกครบแล้ว ✓</p>'}
        </section>

        <!-- ประเมินแม่บ้าน (เฉพาะช่วงเช้า) -->
        <section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-3">
          <div>
            <h3 class="font-display font-bold text-sm text-ink">ประเมินความสะอาดแม่บ้าน (ช่วงเช้า)</h3>
            <p class="text-muted">รอบกลางวันและรอบเย็นจะไปรวมอยู่ในช่วงเย็นค่ะ</p>
          </div>
          ${[['morning','ช่วงเช้า']].map(([pk, plbl]) => `
            <div class="py-1.5 border-b border-line/60 last:border-b-0 space-y-2">
              <div class="flex items-center justify-between gap-2">
                <span class="font-semibold text-ink">${plbl}</span>
                <div class="flex gap-1">
                  ${HK_LEVELS.map(lv => `
                    <button onclick="window.ROLE_DORM.setHk('${pk}','${lv}')" class="px-2.5 py-1.5 rounded-xl font-semibold border transition ${this.draftPriv.hk[pk] === lv ? 'text-white border-transparent' : 'bg-canvas text-ink border-line'}" style="${this.draftPriv.hk[pk] === lv ? `background:${dm.main};` : ''}">${lv}</button>
                  `).join('')}
                </div>
              </div>
              <input type="text" ${this.canEditDate() ? '' : 'disabled'} value="${esc(this.draftPriv.hkNotes?.[pk] || '')}" oninput="window.ROLE_DORM.setHkNote('${pk}',this.value)" placeholder="โน้ตประเมินแม่บ้าน${plbl} (ถ้ามี)..." class="w-full h-9 bg-canvas border border-line rounded-xl px-3 text-xs outline-none" />
            </div>
          `).join('')}
        </section>

        <div class="grid grid-cols-3 gap-2">
          <button onclick="window.ROLE_DORM.morningStep=2;window.APP.render();" class="h-12 rounded-2xl bg-white border border-line font-semibold text-ink">← ย้อนกลับ</button>
          <button onclick="window.ROLE_DORM.saveDaily(true, false)" class="col-span-2 h-12 rounded-2xl text-white font-display font-bold text-sm shadow-sm" style="background:${dm.main};">
            ✓ ยืนยันส่งรายงานเช้า
          </button>
        </div>

        <button onclick="window.ROLE_DORM.tab='report';window.APP.render();" class="w-full h-11 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-display font-bold text-xs flex items-center justify-center gap-1.5">
          <i data-lucide="image" class="w-4 h-4"></i> ไปหน้าบันทึกภาพรายงานส่ง LINE
        </button>
      </div>
    `;
  },

  /* ========================================================================
   * ช่วงกลางวัน: ยามื้อกลางวัน
   * ======================================================================== */
  renderNoonPeriod(slot) {
    const list = this.getMealStudents('afternoon');
    slot.innerHTML = `
      <div class="space-y-3.5 text-xs">
        <section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-3">
          <div>
            <h3 class="font-display font-bold text-sm text-ink">ยามื้อกลางวัน (${list.length} คน)</h3>
            <p class="text-muted mt-0.5">สำหรับวันหยุดเสาร์–อาทิตย์ หรือนักเรียนที่พักดูแลอาการอยู่ที่หอนอน</p>
          </div>

          ${list.length ? `
            <button onclick="window.ROLE_DORM.markAllMedsInMeal('afternoon')" class="w-full h-11 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-display font-bold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition">
              <i data-lucide="check-check" class="w-4 h-4"></i> กินยามื้อกลางวันทั้งหมดแล้ว (${list.length} คน)
            </button>
          ` : ''}

          <div class="space-y-2.5">
            ${list.map(st => this.renderMedStudentCard(st, 'afternoon')).join('') || '<p class="text-center text-muted py-6">ไม่มีนักเรียนที่ต้องรับประทานยามื้อกลางวันค่ะ</p>'}
          </div>
        </section>
      </div>
    `;
  },

  /* ========================================================================
   * ช่วงเย็นและก่อนนอน: Wizard 3 ขั้นตอน (สอดคล้องกับช่วงเช้า)
   * 1. ยอดกลับหอ & ยาเย็น/ก่อนนอนวางคู่กัน
   * 2. วัดไข้เย็น + กล่องคำนวณยา + อาการผิดปกติส่งพยาบาล
   * 3. เวลานอน–ตื่นรายวัน + แม่บ้าน 3 ช่วง + ปิดวัน
   * ======================================================================== */
  renderEveningWizard(slot) {
    const dm = getDorm(this.dormId);
    const step = this.eveningStep;
    const steps = [
      { n: 1, label: '1. ยอด & ยาเย็น' },
      { n: 2, label: '2. ไข้·อาการเย็น' },
      { n: 3, label: '3. แม่บ้าน·ปิดวัน' }
    ];

    slot.innerHTML = `
      <div class="space-y-4">
        <div class="grid grid-cols-3 gap-1.5 text-xs">
          ${steps.map(s => {
            const active = step === s.n;
            const done = step > s.n;
            return `
              <button onclick="window.ROLE_DORM.eveningStep=${s.n};window.APP.render();" class="py-2.5 px-2 rounded-2xl border font-display font-bold text-center transition ${active ? 'text-white border-transparent shadow-2xs' : done ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-white border-line text-muted'}" style="${active ? `background:${dm.main};` : ''}">
                ${done ? '✓ ' : ''}${s.label}
              </button>
            `;
          }).join('')}
        </div>
        <div id="eveningWizardBody"></div>
      </div>
    `;

    const body = document.getElementById('eveningWizardBody');
    if (step === 1) this.renderEveningStep1(body);
    else if (step === 2) this.renderEveningStep2(body);
    else this.renderEveningStep3(body);
  },

  renderEveningStep1(body) {
    const dm = getDorm(this.dormId);
    const editable = this.canEditDate();
    const counts = this.computeCounts();
    const sportDorm = (this.sportDoc?.entries || []).filter(e => e.dormId === this.dormId && e.sentToDorm && !e.dormConfirmed);
    const eveningMeds = this.getMealStudents('evening');
    const bedtimeMeds = this.getMealStudents('bedtime');

    // รวมรายชื่อนักเรียนที่มียาเย็นหรือยาก่อนนอนไว้ในการ์ดเดียว วาง 2 คอลัมน์คู่กัน
    const medStuMap = new Map();
    [...eveningMeds, ...bedtimeMeds].forEach(st => medStuMap.set(st.id, st));
    const combinedMedStudents = Array.from(medStuMap.values());

    body.innerHTML = `
      <div class="space-y-3.5 text-xs">
        ${sportDorm.length ? `
          <section class="bg-amber-50 border border-amber-200 rounded-3xl p-4 space-y-2.5">
            <div class="flex items-center justify-between gap-2">
              <p class="font-display font-bold text-sm text-amber-950">กีฬาเย็นส่งกลับหอแล้ว (${sportDorm.length} คน)</p>
              <button onclick="window.ROLE_DORM.confirmSportReturn()" class="px-3 py-1.5 rounded-xl bg-amber-600 text-white font-semibold">รับเข้าหอครบ</button>
            </div>
            <p class="text-amber-900">${sportDorm.map(e => `${esc(e.nickname)} (${esc(e.className)})`).join(', ')}</p>
          </section>
        ` : ''}

        <!-- ยามื้อเย็น & มื้อก่อนนอน วางปุ่มคู่กัน -->
        <section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-3">
          <div>
            <h3 class="font-display font-bold text-sm text-ink">ยามื้อเย็น & ก่อนนอน (${combinedMedStudents.length} คน)</h3>
            <p class="text-muted mt-0.5">วางปุ่มยาเย็นและยาก่อนนอนคู่กัน หากยังไม่ถึงเวลานอนเลือก "รอกินก่อนนอน" ไว้ก่อนได้ค่ะ</p>
          </div>

          ${(eveningMeds.length || bedtimeMeds.length) ? `
            <div class="grid grid-cols-2 gap-2">
              <button onclick="window.ROLE_DORM.markAllMedsInMeal('evening')" ${eveningMeds.length ? '' : 'disabled'} class="h-11 rounded-2xl font-display font-bold text-xs flex items-center justify-center gap-1.5 active:scale-[0.98] transition ${eveningMeds.length ? 'bg-emerald-600 text-white' : 'bg-canvas text-muted border border-line'}">
                <i data-lucide="check-check" class="w-4 h-4"></i> ยาเย็นทั้งหมด (${eveningMeds.length})
              </button>
              <button onclick="window.ROLE_DORM.markAllMedsInMeal('bedtime')" ${bedtimeMeds.length ? '' : 'disabled'} class="h-11 rounded-2xl font-display font-bold text-xs flex items-center justify-center gap-1.5 active:scale-[0.98] transition ${bedtimeMeds.length ? 'bg-indigo-600 text-white' : 'bg-canvas text-muted border border-line'}">
                <i data-lucide="check-check" class="w-4 h-4"></i> ก่อนนอนทั้งหมด (${bedtimeMeds.length})
              </button>
            </div>
          ` : ''}

          <div class="space-y-2.5">
            ${combinedMedStudents.map(st => this.renderCombinedEveningBedtimeMedCard(st)).join('') || '<p class="text-center text-muted py-4">ไม่มีนักเรียนที่ต้องรับประทานยาเย็นหรือก่อนนอนค่ะ</p>'}
          </div>
        </section>

        <!-- พับเก็บได้: ตรวจ/แก้สถานะนักเรียนอยู่หอตอนเย็น -->
        <section class="bg-white rounded-3xl border border-line p-3.5 shadow-card space-y-2.5">
          <button type="button" onclick="window.ROLE_DORM.eveningShowStatus=!window.ROLE_DORM.eveningShowStatus;window.APP.render();" class="w-full flex items-center justify-between text-left">
            <div>
              <p class="font-display font-bold text-sm text-ink">ตรวจยอดอยู่หอช่วงเย็น (${counts.inSchool}/${counts.total} คน)</p>
              <p class="text-muted">แตะกางเฉพาะกรณีมีการเปลี่ยนสถานะระหว่างวัน</p>
            </div>
            <i data-lucide="${this.eveningShowStatus ? 'chevron-up' : 'chevron-down'}" class="w-4 h-4 text-muted shrink-0"></i>
          </button>
          ${this.eveningShowStatus ? `
            <div class="space-y-2 pt-2 border-t border-line max-h-80 overflow-y-auto">
              ${this.students.map(st => {
                const s = this.draftPub.statuses[st.id] || 'IN_SCHOOL';
                return `
                  <div class="p-2.5 rounded-2xl bg-canvas border border-line space-y-1.5">
                    <div class="flex items-center justify-between">
                      <span class="font-semibold text-ink">${esc(st.nickname)} <span class="text-muted font-normal">${esc(st.className)}</span></span>
                      <button onclick="window.ROLE_DORM.openStudentDetailSheet('${esc(st.id)}')" class="text-muted"><i data-lucide="info" class="w-3.5 h-3.5"></i></button>
                    </div>
                    <div class="grid grid-cols-4 gap-1">
                      ${[['IN_SCHOOL','อยู่หอ'],['AT_HOME','กลับบ้าน'],['INFIRMARY','เรือนพยบ.'],['HOSPITAL','ส่ง รพ.']].map(([k, lbl]) => `
                        <button ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.setStudentField('status','${esc(st.id)}','${k}')" class="h-8 rounded-lg font-semibold border text-[11px] ${s === k ? 'text-white border-transparent' : 'bg-white text-ink border-line'}" style="${s === k ? `background:${k==='AT_HOME'?'#475569':k==='HOSPITAL'?'#7E22CE':k==='INFIRMARY'?'#D97706':dm.main};` : ''}">${lbl}</button>
                      `).join('')}
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          ` : ''}
        </section>

        <button onclick="window.ROLE_DORM.eveningStep=2;window.APP.render();window.scrollTo({top:0,behavior:'smooth'});" class="w-full h-12 rounded-2xl text-white font-display font-bold text-sm flex items-center justify-center gap-2 shadow-sm" style="background:${dm.main};">
          <span>ถัดไป: วัดไข้เย็น และบันทึกอาการผิดปกติ</span>
          <i data-lucide="arrow-right" class="w-4 h-4"></i>
        </button>
      </div>
    `;
  },

  /* การ์ดยาเย็น & ยาก่อนนอน: วางบน–ล่างให้อ่านง่ายบนมือถือ และซ่อนมื้อที่ไม่มี */
  renderCombinedEveningBedtimeMedCard(st) {
    const activeMeds = this.medicalMap[st.id]?.activeMeds || [];
    const eveMeds = activeMeds.filter(m => m.doses && m.doses.evening);
    const bedMeds = activeMeds.filter(m => m.doses && m.doses.bedtime);
    const prns = activeMeds.filter(m => m.doses && m.doses.prn);
    const eveStatus = this.draftPriv.medLogs?.evening?.[st.id] || '';
    const bedStatus = this.draftPriv.medLogs?.bedtime?.[st.id] || '';
    const hasEve = eveMeds.length > 0;
    const hasBed = bedMeds.length > 0 || prns.length > 0;
    if (!hasEve && !hasBed) return '';

    return `
      <div class="bg-canvas/70 rounded-2xl border border-line p-3 space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2 min-w-0">
            ${avatarHTML(st, 'sm')}
            <div class="min-w-0">
              <p class="font-semibold text-sm text-ink truncate">${esc(st.nickname)} · ${esc(st.fullNameNoTitle)}</p>
              <p class="text-muted">${esc(st.className)}</p>
            </div>
          </div>
          <button onclick="window.ROLE_DORM.openStudentDetailSheet('${esc(st.id)}')" class="w-7 h-7 rounded-lg bg-white border border-line text-muted flex items-center justify-center shrink-0"><i data-lucide="info" class="w-3.5 h-3.5"></i></button>
        </div>

        <div class="space-y-2">
          ${hasEve ? `
            <div class="bg-white rounded-xl p-2.5 border border-line space-y-1.5">
              <div class="flex items-center justify-between">
                <span class="font-display font-bold text-xs text-emerald-800">ยามื้อเย็น</span>
                ${eveStatus ? `<span class="px-2 py-0.5 rounded-lg text-[10.5px] font-bold ${eveStatus==='กินแล้ว'?'bg-emerald-50 text-emerald-700':'bg-rose-100 text-rose-700'}">${esc(eveStatus)}</span>` : ''}
              </div>
              <div class="text-[11px] text-ink space-y-0.5">
                ${eveMeds.map(m => `<p>• <b>${esc(m.name)}</b>: ${esc(m.doses.evening)} <span class="text-muted">(${esc(m.timingLabel)})</span></p>`).join('')}
              </div>
              <div class="grid grid-cols-3 gap-1.5 pt-0.5">
                <button onclick="window.ROLE_DORM.markMed('evening','${esc(st.id)}','กินแล้ว')" class="h-9 rounded-xl font-bold border transition ${eveStatus==='กินแล้ว'?'bg-emerald-600 text-white border-transparent':'bg-canvas text-ink border-line'}">กินแล้ว</button>
                <button onclick="window.ROLE_DORM.markMed('evening','${esc(st.id)}','ไม่ครบ')" class="h-9 rounded-xl font-semibold border transition ${eveStatus==='ไม่ครบ'?'bg-rose-600 text-white border-transparent':'bg-white text-ink border-line'}">ไม่ครบ</button>
                <button onclick="window.ROLE_DORM.markMed('evening','${esc(st.id)}','ไม่กิน')" class="h-9 rounded-xl font-semibold border transition ${eveStatus==='ไม่กิน'?'bg-rose-600 text-white border-transparent':'bg-white text-ink border-line'}">ไม่กิน</button>
              </div>
            </div>
          ` : ''}

          ${hasBed ? `
            <div class="bg-white rounded-xl p-2.5 border border-line space-y-1.5">
              <div class="flex items-center justify-between">
                <span class="font-display font-bold text-xs text-indigo-800">ยามื้อก่อนนอน</span>
                ${bedStatus ? `<span class="px-2 py-0.5 rounded-lg text-[10.5px] font-bold ${bedStatus==='กินแล้ว'?'bg-emerald-50 text-emerald-700':bedStatus==='รอกินก่อนนอน'?'bg-indigo-50 text-indigo-700':'bg-rose-100 text-rose-700'}">${esc(bedStatus)}</span>` : ''}
              </div>
              <div class="text-[11px] text-ink space-y-0.5">
                ${bedMeds.map(m => `<p>• <b>${esc(m.name)}</b>: ${esc(m.doses.bedtime)} <span class="text-muted">(${esc(m.timingLabel)})</span></p>`).join('')}
                ${prns.map(m => `<p class="text-purple-800">PRN · <b>${esc(m.name)}</b>: ${esc(m.doses.prn)}</p>`).join('')}
              </div>
              <div class="grid grid-cols-2 gap-1.5 pt-0.5">
                <button onclick="window.ROLE_DORM.markMed('bedtime','${esc(st.id)}','กินแล้ว')" class="h-9 rounded-xl font-bold border transition ${bedStatus==='กินแล้ว'?'bg-emerald-600 text-white border-transparent':'bg-canvas text-ink border-line'}">กินแล้ว</button>
                <button onclick="window.ROLE_DORM.markMed('bedtime','${esc(st.id)}','รอกินก่อนนอน')" class="h-9 rounded-xl font-bold border transition ${bedStatus==='รอกินก่อนนอน'?'bg-indigo-600 text-white border-transparent':'bg-indigo-50 text-indigo-800 border-indigo-200'}">รอกินก่อนนอน</button>
                <button onclick="window.ROLE_DORM.markMed('bedtime','${esc(st.id)}','ไม่ครบ')" class="h-8 rounded-xl font-semibold border transition ${bedStatus==='ไม่ครบ'?'bg-rose-600 text-white border-transparent':'bg-white text-ink border-line'}">ไม่ครบ</button>
                <button onclick="window.ROLE_DORM.markMed('bedtime','${esc(st.id)}','ไม่กิน')" class="h-8 rounded-xl font-semibold border transition ${bedStatus==='ไม่กิน'?'bg-rose-600 text-white border-transparent':'bg-white text-ink border-line'}">ไม่กิน</button>
              </div>
            </div>
          ` : ''}
        </div>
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
    const filledCnt = presentStudents.filter(st => String(this.draftPub.eveningTemps[st.id] || '').trim() !== '').length;
    const alertMap = {};
    this.infirmaryAlerts.forEach(c => { alertMap[c.studentId] = c; });
    const q = this.eveningSearch.trim().toLowerCase();

    // ดันเด็กที่มีเฝ้าระวังจากพยาบาล / มีไข้เมื่อเช้า / มีไข้เย็นนี้ขึ้นบนสุด
    const sorted = [...presentStudents].sort((a, b) => {
      const aPri = (alertMap[a.id] || (!isNaN(parseFloat(this.draftPub.morningTemps[a.id])) && parseFloat(this.draftPub.morningTemps[a.id]) >= feverTh)) ? 0 : 1;
      const bPri = (alertMap[b.id] || (!isNaN(parseFloat(this.draftPub.morningTemps[b.id])) && parseFloat(this.draftPub.morningTemps[b.id]) >= feverTh)) ? 0 : 1;
      if (aPri !== bPri) return aPri - bPri;
      const aEF = !isNaN(parseFloat(this.draftPub.eveningTemps[a.id])) && parseFloat(this.draftPub.eveningTemps[a.id]) >= feverTh ? 0 : 1;
      const bEF = !isNaN(parseFloat(this.draftPub.eveningTemps[b.id])) && parseFloat(this.draftPub.eveningTemps[b.id]) >= feverTh ? 0 : 1;
      return aEF - bEF;
    });

    const visible = this.onlyUnfilledEvening
      ? sorted.filter(st => String(this.draftPub.eveningTemps[st.id] || '').trim() === '')
      : sorted;

    body.innerHTML = `
      <div class="space-y-3 text-xs">
        <div class="bg-white rounded-3xl border border-line p-3.5 shadow-card space-y-2.5">
          <div>
            <p id="tempProgress_evening" class="font-display font-bold text-sm text-ink">วัดแล้ว ${filledCnt}/${presentStudents.length} คน</p>
            <p class="text-muted">อาการผิดปกติและการดูแลตอนเย็นจะถูกส่งไปให้เช็กซ้ำตอนเช้าและแจ้งครูพยาบาลค่ะ</p>
          </div>
          <div class="grid grid-cols-3 gap-1.5">
            ${editable ? `
              <button type="button" onclick="window.ROLE_DORM.fillNormalTempAllEmpty('evening')" class="h-9 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-display font-bold flex items-center justify-center gap-1 active:scale-[0.98] transition text-[11px]">
                <i data-lucide="thermometer" class="w-3.5 h-3.5"></i> 36.5 ที่ว่าง
              </button>
              <button type="button" onclick="window.ROLE_DORM.clearAllTemps('evening')" class="h-9 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold text-[11px]">เคลียร์ไข้</button>
            ` : '<div></div><div></div>'}
            <button type="button" onclick="window.ROLE_DORM.onlyUnfilledEvening=!window.ROLE_DORM.onlyUnfilledEvening;window.APP.render();" class="h-9 rounded-xl font-semibold border transition text-[11px] ${this.onlyUnfilledEvening ? 'bg-amber-600 text-white border-transparent' : 'bg-canvas text-ink border-line'}">
              ${this.onlyUnfilledEvening ? 'ยังไม่กรอก ✓' : 'ยังไม่กรอก'}
            </button>
          </div>
        </div>

        <div class="relative">
          <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2"></i>
          <input type="text" value="${esc(this.eveningSearch)}" oninput="window.ROLE_DORM.filterEveningTempDom(this.value)" placeholder="ค้นหาชื่อเล่นหรือห้องเรียน..." class="w-full h-11 bg-white border border-line rounded-2xl pl-10 pr-4 text-sm outline-none" />
        </div>

        <div id="dormEveningTempList" class="space-y-2.5">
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
              <div data-stu-row data-hay="${esc(hay)}" ${hide} class="bg-white rounded-3xl border ${isFever ? 'border-rose-300 bg-rose-50/15' : (nurseAlert || hadMorningFever) ? 'border-purple-300' : 'border-line'} p-3.5 shadow-card space-y-2.5">
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-2.5 min-w-0">
                    ${avatarHTML(st, 'sm', isFever || hadMorningFever)}
                    <div class="min-w-0">
                      <p class="font-semibold text-sm text-ink truncate">${esc(st.nickname)} <span class="font-normal text-xs text-muted">${esc(st.className)}</span></p>
                      <div class="flex flex-wrap gap-1 mt-0.5">
                        ${nurseAlert ? `<span class="px-1.5 py-0.2 rounded bg-purple-100 text-purple-800 text-[10px] font-bold">เฝ้าระวัง: ${esc(nurseAlert.continuousCare || nurseAlert.status)}</span>` : ''}
                        ${hadMorningFever ? `<span class="px-1.5 py-0.2 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">เมื่อเช้ามีไข้ ${esc(mT)}°C</span>` : ''}
                      </div>
                    </div>
                  </div>
                  <div class="flex items-center gap-1 shrink-0">
                    <input id="tempInp_evening_${esc(st.id)}" type="number" step="0.1" inputmode="decimal" ${editable ? '' : 'disabled'} value="${esc(eT)}" oninput="window.ROLE_DORM.setTempValueDom('evening','${esc(st.id)}',this.value)" placeholder="36.5" class="w-20 h-9 bg-canvas border border-line rounded-xl px-2 text-right font-bold outline-none ${isFever ? 'text-rose-600' : 'text-ink'}" />
                    <span class="text-muted">°C</span>
                  </div>
                </div>

                ${this.renderTempQuickChips('evening', st.id, eT)}

                <!-- กล่องดูแลไข้และคำนวณพาราฯ กางอัตโนมัติเมื่อไข้ >= เกณฑ์ -->
                <div id="feverBox_evening_${esc(st.id)}" class="${isFever ? '' : 'hidden'}">${isFever ? this.renderFeverCareBoxInner('evening', st.id) : ''}</div>

                <input type="text" ${editable ? '' : 'disabled'} value="${esc(eNote)}" oninput="window.ROLE_DORM.setStudentField('eNote','${esc(st.id)}',this.value)" placeholder="อาการผิดปกติและการดูแลเบื้องต้น (ส่งไปเช็กซ้ำตอนเช้าและหน้าพยาบาล)..." class="w-full h-9 bg-canvas border border-line rounded-xl px-3 text-xs outline-none" />
              </div>
            `;
          }).join('') || '<div class="bg-white rounded-3xl border border-line p-8 text-center text-emerald-700 font-semibold">กรอกอุณหภูมิเย็นครบทุกคนแล้วค่ะ ✓</div>'}
        </div>

        <div class="grid grid-cols-3 gap-2">
          <button onclick="window.ROLE_DORM.eveningStep=1;window.APP.render();" class="h-12 rounded-2xl bg-white border border-line font-semibold text-ink">← ย้อนกลับ</button>
          <button onclick="window.ROLE_DORM.eveningStep=3;window.APP.render();window.scrollTo({top:0,behavior:'smooth'});" class="col-span-2 h-12 rounded-2xl text-white font-display font-bold text-sm" style="background:${dm.main};">ถัดไป: เวลานอน แม่บ้าน และปิดวัน →</button>
        </div>
      </div>
    `;
  },

  filterSleepDom(qVal) {
    this.sleepSearch = qVal;
    const q = qVal.trim().toLowerCase();
    const box = document.getElementById('dormDailySleepList');
    if (!box) return;
    box.querySelectorAll('[data-sleep-row]').forEach(el => {
      const hay = el.getAttribute('data-hay') || '';
      el.style.display = (!q || hay.includes(q)) ? '' : 'none';
    });
  },

  renderDailySleepSectionHTML(presentStudents) {
    const editable = this.canEditDate();
    const def = this.getDefaultSleepTimes();
    const q = this.sleepSearch.trim().toLowerCase();
    const customSleepList = presentStudents.filter(st => {
      const se = this.draftPriv.sleepEntries[st.id] || def;
      const hrs = se.hours ?? calcSleepHours(se.bed, se.wake);
      return se.bed !== def.bed || se.wake !== def.wake || (hrs !== null && hrs < minSleepByAge(st.age));
    });
    const sleepRows = this.sleepFilterExceptions ? customSleepList : presentStudents;

    return `
      <section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-3">
        <div class="flex items-start justify-between gap-2">
          <div>
            <h3 class="font-display font-bold text-sm text-ink">เวลานอน–ตื่นเมื่อคืน (${presentStudents.length} คน)</h3>
            <p class="text-muted mt-0.5">ตั้งค่าเริ่มต้น <b>${def.bed} – ${def.wake} น.</b> ไว้ให้ทุกคนแล้ว แก้เฉพาะคนที่นอนดึกหรือตื่นสายค่ะ</p>
          </div>
          <button type="button" onclick="window.ROLE_DORM.sleepFilterExceptions=!window.ROLE_DORM.sleepFilterExceptions;window.APP.render();" class="shrink-0 px-2.5 py-1.5 rounded-xl font-semibold border ${this.sleepFilterExceptions ? 'bg-purple-700 text-white border-transparent' : 'bg-canvas text-ink border-line'}">
            ${this.sleepFilterExceptions ? `เฉพาะคนมีประเด็น (${customSleepList.length})` : `มีประเด็น ${customSleepList.length} คน`}
          </button>
        </div>

        <div class="relative">
          <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2"></i>
          <input type="text" value="${esc(this.sleepSearch)}" oninput="window.ROLE_DORM.filterSleepDom(this.value)" placeholder="ค้นหาชื่อเด็กที่ต้องการแก้เวลานอน..." class="w-full h-10 bg-canvas border border-line rounded-xl pl-9 pr-3 text-sm outline-none" />
        </div>

        <div id="dormDailySleepList" class="space-y-2 max-h-64 overflow-y-auto">
          ${sleepRows.map(st => {
            const se = this.draftPriv.sleepEntries[st.id] || { bed: def.bed, wake: def.wake, hours: calcSleepHours(def.bed, def.wake) };
            const hrs = se.hours ?? calcSleepHours(se.bed, se.wake);
            const lowSleep = hrs !== null && hrs < minSleepByAge(st.age);
            const hay = `${st.nickname} ${st.fullNameNoTitle} ${st.className}`.toLowerCase();
            const hide = (q && !hay.includes(q)) ? 'style="display:none;"' : '';
            return `
              <div data-sleep-row data-hay="${esc(hay)}" ${hide} class="p-2.5 rounded-2xl ${lowSleep ? 'bg-purple-50/70 border border-purple-200' : 'bg-canvas border border-line'} space-y-1.5">
                <div class="flex items-center justify-between gap-2">
                  <span class="font-semibold text-ink truncate">${esc(st.nickname)} <span class="text-muted font-normal">${esc(st.className)}</span></span>
                  <span id="sleepBadge_${esc(st.id)}" class="px-2 py-0.5 rounded-lg font-bold ${lowSleep ? 'bg-purple-100 text-purple-800' : 'bg-white text-muted'}">${hrs ?? '-'} ชม. ${lowSleep ? '(นอนน้อย)' : ''}</span>
                </div>
                <div class="grid grid-cols-2 gap-1.5">
                  <div class="bg-white rounded-xl px-2 py-1 border border-line flex items-center justify-between">
                    <span class="text-[10.5px] text-muted">นอน</span>
                    <input type="time" ${editable ? '' : 'disabled'} value="${esc(se.bed)}" onchange="window.ROLE_DORM.setSleepField('${esc(st.id)}','bed',this.value)" class="font-bold bg-transparent outline-none text-ink" />
                  </div>
                  <div class="bg-white rounded-xl px-2 py-1 border border-line flex items-center justify-between">
                    <span class="text-[10.5px] text-muted">ตื่น</span>
                    <input type="time" ${editable ? '' : 'disabled'} value="${esc(se.wake)}" onchange="window.ROLE_DORM.setSleepField('${esc(st.id)}','wake',this.value)" class="font-bold bg-transparent outline-none text-ink" />
                  </div>
                </div>
              </div>
            `;
          }).join('') || '<p class="text-center text-muted py-4">ทุกคนนอนตามเวลามาตรฐานปกติค่ะ ✓</p>'}
        </div>
      </section>
    `;
  },

  renderEveningStep3(body) {
    const dm = getDorm(this.dormId);
    const editable = this.canEditDate();
    const pendingEntries = Object.entries(this.draftPriv.pendingItems || {});
    const openRepairs = (this.currentStatusDoc?.repairs || []).filter(r => r.status !== 'ซ่อมเสร็จแล้ว').length;

    body.innerHTML = `
      <div class="space-y-4 text-xs">
        <!-- ประเมินแม่บ้าน (ช่วงกลางวัน + ช่วงเย็น) -->
        <section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-3">
          <div>
            <h3 class="font-display font-bold text-sm text-ink">ประเมินความสะอาดแม่บ้าน (กลางวัน & เย็น)</h3>
            <p class="text-muted">รวมรอบกลางวันและรอบเย็นไว้ด้วยกันค่ะ</p>
          </div>
          ${[['noon','ช่วงกลางวัน'],['evening','ช่วงเย็น']].map(([pk, plbl]) => `
            <div class="py-1.5 border-b border-line/60 last:border-b-0 space-y-2">
              <div class="flex items-center justify-between gap-2">
                <span class="font-semibold text-ink">${plbl}</span>
                <div class="flex gap-1">
                  ${HK_LEVELS.map(lv => `
                    <button onclick="window.ROLE_DORM.setHk('${pk}','${lv}')" class="px-2.5 py-1.5 rounded-xl font-semibold border transition ${this.draftPriv.hk[pk] === lv ? 'text-white border-transparent' : 'bg-canvas text-ink border-line'}" style="${this.draftPriv.hk[pk] === lv ? `background:${dm.main};` : ''}">${lv}</button>
                  `).join('')}
                </div>
              </div>
              <input type="text" ${editable ? '' : 'disabled'} value="${esc(this.draftPriv.hkNotes?.[pk] || '')}" oninput="window.ROLE_DORM.setHkNote('${pk}',this.value)" placeholder="โน้ตประเมินแม่บ้าน${plbl} (ถ้ามี)..." class="w-full h-9 bg-canvas border border-line rounded-xl px-3 text-xs outline-none" />
            </div>
          `).join('')}
          <textarea rows="2" ${editable ? '' : 'disabled'} oninput="window.ROLE_DORM.draftPriv.dailyNote=this.value;window.ROLE_DORM.dirty=true;window.APP.refreshChrome();" placeholder="บันทึกประจำวันของหอนอน (ผู้บริหารเห็นในภาพรวม)..." class="w-full bg-canvas border border-line rounded-2xl p-3 text-sm outline-none">${esc(this.draftPriv.dailyNote)}</textarea>
        </section>

        <!-- ทางลัดแจ้งซ่อมอาคารหอนอน -->
        <section class="bg-white rounded-3xl border border-line p-3.5 shadow-card flex items-center justify-between gap-2">
          <div>
            <p class="font-display font-bold text-sm text-ink">แจ้งซ่อม / ความเรียบร้อยอาคารหอ</p>
            <p class="text-muted">${openRepairs ? `มีรายการรอซ่อม ${openRepairs} รายการ` : 'พบหลอดไฟดับ ก๊อกรั่ว มุ้งลวดขาด แจ้งได้ทันที'}</p>
          </div>
          <button type="button" onclick="window.ROLE_DORM.openRepairSheet()" class="shrink-0 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-display font-bold">+ แจ้งซ่อม</button>
        </section>

        ${pendingEntries.length ? `
          <div class="p-3 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-2 text-amber-950">
            <span>มีของค้างที่หอรอคืนผู้ปกครอง <b>${pendingEntries.length} รายการ</b></span>
            <button onclick="window.ROLE_DORM.tab='inout';window.APP.render();" class="px-2.5 py-1 rounded-lg bg-amber-600 text-white font-semibold shrink-0">จัดการ ›</button>
          </div>
        ` : ''}

        <div class="grid grid-cols-3 gap-2">
          <button onclick="window.ROLE_DORM.eveningStep=2;window.APP.render();" class="h-12 rounded-2xl bg-white border border-line font-semibold text-ink">← ย้อนกลับ</button>
          <button onclick="window.ROLE_DORM.saveDaily(false, true)" class="col-span-2 h-12 rounded-2xl text-white font-display font-bold text-sm shadow-sm" style="background:${dm.main};">
            ✓ ยืนยันส่งรายงานเย็น
          </button>
        </div>

        <button onclick="window.ROLE_DORM.reportPeriod='evening';window.ROLE_DORM.tab='report';window.APP.render();" class="w-full h-11 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-display font-bold text-xs flex items-center justify-center gap-1.5">
          <i data-lucide="image" class="w-4 h-4"></i> ไปหน้าบันทึกภาพรายงานเย็นส่ง LINE
        </button>
      </div>
    `;
  },

  renderMedStudentCard(st, meal, allowWaitingBedtime = false) {
    const meds = (this.medicalMap[st.id]?.activeMeds || []).filter(m => m.doses && m.doses[meal]);
    const prns = (meal === 'morning' || meal === 'bedtime')
      ? (this.medicalMap[st.id]?.activeMeds || []).filter(m => m.doses && m.doses.prn)
      : [];
    const curStatus = this.draftPriv.medLogs?.[meal]?.[st.id] || '';
    const options = allowWaitingBedtime ? ['รอกินก่อนนอน', 'กินแล้ว', 'ไม่ครบ', 'ไม่กิน'] : ['กินแล้ว', 'ไม่ครบ', 'ไม่กิน'];

    const badgeCls = curStatus === 'กินแล้ว'
      ? 'bg-emerald-50 text-emerald-700'
      : curStatus === 'รอกินก่อนนอน'
        ? 'bg-indigo-50 text-indigo-700'
        : 'bg-rose-100 text-rose-800';

    return `
      <div class="bg-canvas/70 rounded-2xl border border-line p-3 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2 min-w-0">
            ${avatarHTML(st, 'sm')}
            <div class="min-w-0">
              <p class="font-semibold text-sm text-ink truncate">${esc(st.nickname)} · ${esc(st.fullNameNoTitle)}</p>
              <p class="text-muted">${esc(st.className)}</p>
            </div>
          </div>
          ${curStatus ? `<span class="px-2 py-0.5 rounded-lg font-semibold shrink-0 ${badgeCls}">${esc(curStatus)}</span>` : ''}
        </div>

        <div class="bg-white rounded-xl p-2 space-y-1 border border-line/70">
          ${meds.map(m => `<p class="text-ink">• <b>${esc(m.name)}</b>: ${esc(m.doses[meal])} <span class="text-muted">(${esc(m.timingLabel)})</span></p>`).join('') || '<p class="text-muted">ไม่มียาประจำมื้อนี้ (มีเฉพาะยา PRN)</p>'}
          ${prns.map(m => `<p class="text-purple-800 pt-1 border-t border-line/60">PRN · <b>${esc(m.name)}</b>: ${esc(m.doses.prn)}</p>`).join('')}
        </div>

        <div class="grid ${allowWaitingBedtime ? 'grid-cols-2' : 'grid-cols-3'} gap-1.5">
          ${options.map(stLbl => {
            const on = curStatus === stLbl;
            const activeStyle = stLbl === 'กินแล้ว'
              ? 'bg-emerald-600 text-white border-transparent'
              : stLbl === 'รอกินก่อนนอน'
                ? 'bg-indigo-600 text-white border-transparent'
                : 'bg-rose-600 text-white border-transparent';
            return `<button onclick="window.ROLE_DORM.markMed('${meal}','${esc(st.id)}','${stLbl}')" class="h-9 rounded-xl font-semibold border transition ${on ? activeStyle : 'bg-white text-ink border-line'}">${stLbl}</button>`;
          }).join('')}
        </div>
      </div>
    `;
  },

  openStudentDetailSheet(sid) {
    const st = this.students.find(x => x.id === sid);
    if (!st) return;
    const med = this.medicalMap[sid] || {};
    const curNote = this.draftPub.morningNotes[sid] || '';
    const weightVal = st.weight ?? med.weight ?? '';

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
        <div class="flex items-center gap-2.5 min-w-0">
          ${avatarHTML(st, 'sm')}
          <div class="min-w-0">
            <h3 class="font-display font-bold text-base text-ink truncate">${esc(st.nickname)} · ${esc(st.fullNameNoTitle)}</h3>
            <p class="text-xs text-muted">${esc(st.className)} · รหัส ${esc(st.id)}${weightVal ? ` · นน. ${weightVal} กก.` : ''}</p>
          </div>
        </div>
        <button onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3 overflow-y-auto flex-1 text-xs sheet-safe-pb">
        <div class="grid grid-cols-2 gap-2">
          <button onclick="window.ROLE_DORM.openStudentHistorySheet('${esc(st.id)}')" class="h-11 rounded-2xl bg-sky-50 border border-sky-200 text-sky-900 font-display font-bold text-xs flex items-center justify-center gap-1.5 active:scale-[0.98] transition">
            <i data-lucide="history" class="w-4 h-4"></i> ประวัติเจ็บป่วยย้อนหลัง
          </button>
          <button onclick="window.ROLE_DORM.openEmergencyCard('${esc(st.id)}')" class="h-11 rounded-2xl bg-rose-600 text-white font-display font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] transition">
            <i data-lucide="ambulance" class="w-4 h-4"></i> การ์ดฉุกเฉินส่ง รพ.
          </button>
        </div>

        <div>
          <label class="font-bold text-sm text-ink block mb-1">อาการผิดปกติ / ข้อความถึงพยาบาล (เช้านี้)</label>
          <textarea rows="2" oninput="window.ROLE_DORM.setStudentField('note','${esc(sid)}',this.value)" placeholder="เช่น ไอมีเสมหะ มีแผลถลอกที่เข่า..." class="w-full bg-canvas border border-line rounded-2xl p-3 text-sm outline-none">${esc(curNote)}</textarea>
        </div>
        <!-- วันนัดพบแพทย์ (ดึงข้อความเดิมให้อ่าน + ปุ่มอัปเดตวันนัดแบบมีโครงสร้าง) -->
        <div class="bg-purple-50/70 rounded-2xl p-3 border border-purple-200 space-y-2">
          <div class="flex items-center justify-between gap-2">
            <p class="font-display font-bold text-purple-950">วันนัดพบแพทย์</p>
            <button type="button" onclick="window.ROLE_DORM.openAppointmentSheet('${esc(st.id)}')" class="px-2.5 py-1 rounded-xl bg-purple-700 text-white font-semibold text-[11px]">อัปเดตวันนัด</button>
          </div>
          ${this.currentStatusDoc?.appointments?.[sid]?.date ? `
            <div class="bg-white rounded-xl p-2 border border-purple-200/80 text-ink">
              <p class="font-bold text-purple-900">นัดล่าสุด: ${formatThaiDate(this.currentStatusDoc.appointments[sid].date, true)}</p>
              <p>${esc(this.currentStatusDoc.appointments[sid].doctor || '-')} · ${esc(this.currentStatusDoc.appointments[sid].hospital || '-')}</p>
            </div>
          ` : ''}
          ${(med.appointment || med.nextAppointment || st.appointment) ? `<p class="text-[11px] text-muted">ข้อมูลเดิมจาก StudentData: ${esc(med.appointment || med.nextAppointment || st.appointment)}</p>` : (!this.currentStatusDoc?.appointments?.[sid]?.date ? '<p class="text-muted">ยังไม่มีข้อมูลวันนัดพบแพทย์</p>' : '')}
        </div>

        ${(med.drugAllergy || med.medicalCondition || med.chronicDisease || med.emergencyTel || med.guardianPhone) ? `
          <div class="bg-canvas rounded-2xl p-3 border border-line space-y-1">
            <p class="font-bold text-ink">ข้อมูลสุขภาพสำคัญ</p>
            ${med.drugAllergy ? `<p class="text-rose-700 font-semibold">แพ้ยา: ${esc(med.drugAllergy)}</p>` : ''}
            ${(med.medicalCondition || med.chronicDisease) ? `<p>โรคประจำตัว: ${esc(med.medicalCondition || med.chronicDisease)}</p>` : ''}
            ${(med.emergencyTel || med.guardianPhone) ? `<p>เบอร์ฉุกเฉิน: ${esc(med.emergencyTel || med.guardianPhone)}</p>` : ''}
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
  renderInOutTab(root) {
    const dm = getDorm(this.dormId);
    const pendingEntries = Object.entries(this.draftPriv.pendingItems || {});
    const homeSinceMap = this.currentStatusDoc?.homeSince || {};
    const atkDaysLimit = Number(this.app.getCfg().atkReturnDays) || 7;
    const atHomeList = this.students.filter(st => (this.draftPub.statuses[st.id] || 'IN_SCHOOL') === 'AT_HOME');
    const inDormList = this.students.filter(st => (this.draftPub.statuses[st.id] || 'IN_SCHOOL') !== 'AT_HOME');

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        ${pendingEntries.length ? `
          <section class="bg-amber-50/80 border border-amber-200 rounded-3xl p-4 space-y-2.5 shadow-card">
            <h2 class="font-display font-bold text-sm text-amber-950 flex items-center gap-1.5">
              <i data-lucide="package" class="w-4 h-4 text-amber-700"></i> ของค้างที่หอ รอส่งคืนผู้ปกครอง (${pendingEntries.length})
            </h2>
            ${pendingEntries.map(([sid, item]) => `
              <div class="bg-white rounded-2xl p-3 border border-amber-200 flex items-center justify-between gap-2">
                <div class="min-w-0">
                  <p class="font-bold text-sm text-ink truncate">${esc(item.name)}</p>
                  <p class="text-amber-800">${esc(item.itemsText)} · ${esc(item.note || '')}</p>
                </div>
                <button onclick="window.ROLE_DORM.clearPendingItem('${esc(sid)}')" class="shrink-0 px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-semibold">ส่งคืนแล้ว</button>
              </div>
            `).join('')}
          </section>
        ` : ''}

        <section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-2.5">
          <h3 class="font-display font-bold text-sm text-ink">รับกลับเข้าหอนอน (อยู่บ้าน ${atHomeList.length} คน)</h3>
          ${atHomeList.map(st => {
            const since = homeSinceMap[st.id] || '';
            const daysAway = since ? daysBetweenISO(since, this.dateISO) : 0;
            const needAtk = daysAway >= atkDaysLimit;
            return `
              <div class="p-3 rounded-2xl ${needAtk ? 'bg-amber-50/60 border border-amber-300' : 'bg-canvas border border-line'} flex items-center justify-between gap-2">
                <div class="flex items-center gap-2.5 min-w-0">
                  ${avatarHTML(st, 'sm')}
                  <div class="min-w-0">
                    <p class="font-semibold text-sm text-ink truncate">${esc(st.nickname)} · ${esc(st.fullNameNoTitle)}</p>
                    <p class="text-muted">${esc(st.className)} ${since ? `· อยู่บ้าน ${daysAway} วัน` : ''}</p>
                    ${needAtk ? `<span class="inline-block mt-0.5 px-2 py-0.5 rounded bg-amber-600 text-white text-[10.5px] font-bold">หยุดครบ ${atkDaysLimit} วัน (ต้องตรวจ ATK)</span>` : ''}
                  </div>
                </div>
                <button onclick="window.ROLE_DORM.openReceiveSheet('${esc(st.id)}', ${daysAway})" class="shrink-0 px-3 py-1.5 rounded-xl text-white font-semibold" style="background:${dm.main};">รับเข้าหอ</button>
              </div>
            `;
          }).join('') || '<p class="text-center text-muted py-4">ไม่มีนักเรียนกลับบ้านในวันนี้ค่ะ</p>'}
        </section>

        <section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-2.5">
          <h3 class="font-display font-bold text-sm text-ink">ส่งนักเรียนกลับบ้าน (${inDormList.length} คน)</h3>
          <div class="space-y-2 max-h-80 overflow-y-auto">
            ${inDormList.map(st => `
              <div class="p-3 rounded-2xl bg-canvas border border-line flex items-center justify-between gap-2">
                <div class="flex items-center gap-2.5 min-w-0">
                  ${avatarHTML(st, 'sm')}
                  <div class="min-w-0">
                    <p class="font-semibold text-sm text-ink truncate">${esc(st.nickname)} · ${esc(st.fullNameNoTitle)}</p>
                    <p class="text-muted">${esc(st.className)}</p>
                  </div>
                </div>
                <button onclick="window.ROLE_DORM.openSendHomeSheet('${esc(st.id)}')" class="shrink-0 px-3 py-1.5 rounded-xl bg-white border border-line font-semibold text-ink">ส่งกลับบ้าน</button>
              </div>
            `).join('')}
          </div>
        </section>
      </div>
    `;
  },

  async clearPendingItem(sid) {
    const prevItem = this.draftPriv.pendingItems[sid];
    delete this.draftPriv.pendingItems[sid];
    await this.saveDaily(false);
    showUndoToast(`เคลียร์ของค้าง (${prevItem?.name || ''}) แล้ว`, async () => {
      if (prevItem) {
        this.draftPriv.pendingItems[sid] = prevItem;
        await this.saveDaily(false);
        this.app.toast('นำรายการของค้างกลับมาแล้วค่ะ', 'info');
      }
    });
  },

  openReceiveSheet(sid, daysAway = 0) {
    const st = this.students.find(x => x.id === sid);
    const atkDaysLimit = Number(this.app.getCfg().atkReturnDays) || 7;
    const needAtk = daysAway >= atkDaysLimit;
    this.inOutDraft = {
      sid, daysAway, needAtk, medOk: true, cardOk: true, bagOk: true,
      atkStatus: needAtk ? 'PENDING' : 'PASS', positiveDiseases: []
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
        ${d.needAtk ? `<div class="p-3 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 font-semibold">นักเรียนอยู่บ้านมา ${d.daysAway} วัน (ครบเกณฑ์ ${this.app.getCfg().atkReturnDays || 7} วัน) กรุณาระบุผลตรวจ ATK แรกรับค่ะ</div>` : ''}
        <div class="grid grid-cols-3 gap-2">
          ${[['medOk','ยาครบ'],['cardOk','บัตรครบ'],['bagOk','ของใช้ครบ']].map(([k, lbl]) => `
            <button onclick="window.ROLE_DORM.inOutDraft.${k}=!window.ROLE_DORM.inOutDraft.${k};window.ROLE_DORM.renderReceiveSheet(window.ROLE_DORM.students.find(x=>x.id==='${esc(st.id)}'));" class="h-11 rounded-2xl font-semibold border ${d[k] ? 'bg-emerald-50 border-emerald-500 text-emerald-800' : 'bg-canvas border-line text-muted'}">${d[k] ? '✓ ' : ''}${lbl}</button>
          `).join('')}
        </div>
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
    if (d.atkStatus === 'POS' && d.positiveDiseases.length) {
      await FB.addCollectionDoc('pathogenLogs', {
        date: this.dateISO, studentId: st.id,
        studentName: `${st.nickname} · ${st.fullNameNoTitle} (${st.className})`,
        dormId: this.dormId, className: st.className || '',
        diseases: [...d.positiveDiseases], source: 'ตรวจแรกรับเข้าหอ'
      });
      this.app.closeSheet(true);
      this.app.toast(`บันทึกพบเชื้อ ${d.positiveDiseases.join(' + ')} แจ้งเตือนพยาบาลแล้วค่ะ`, 'error');
      return;
    }
    const prevStatus = this.draftPub.statuses[st.id] || 'AT_HOME';
    this.draftPub.statuses[st.id] = 'IN_SCHOOL';
    this.app.closeSheet(true);
    await this.saveDaily(false);
    showUndoToast(`รับ ${st.nickname} กลับเข้าหอแล้ว`, async () => {
      this.draftPub.statuses[st.id] = prevStatus;
      await this.saveDaily(false);
      this.app.toast(`ยกเลิกการรับเข้าหอ (${st.nickname}) แล้วค่ะ`, 'info');
    });
  },

  openSendHomeSheet(sid) {
    const st = this.students.find(x => x.id === sid);
    this.inOutDraft = { sid, reason: 'ผู้ปกครองมารับกลับบ้าน', medHanded: !st.hasMed, cardHanded: true };
    this.renderSendHomeSheet(st);
  },

  renderSendHomeSheet(st) {
    const d = this.inOutDraft;
    const pending = [];
    if (st.hasMed && !d.medHanded) pending.push('ยาประจำตัว');
    if (!d.cardHanded) pending.push('บัตรประจำตัว');

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
        <div>
          <h3 class="font-display font-bold text-base text-ink">ส่งกลับบ้าน · ${esc(st.nickname)}</h3>
          <p class="text-xs text-muted">${esc(st.fullNameNoTitle)} (${esc(st.className)})</p>
        </div>
        <button onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3.5 overflow-y-auto flex-1 text-xs">
        <div>
          <label class="font-bold text-sm text-ink block mb-1">เหตุผล</label>
          <input type="text" value="${esc(d.reason)}" oninput="window.ROLE_DORM.inOutDraft.reason=this.value;" class="w-full h-11 bg-canvas border border-line rounded-2xl px-3.5 text-sm outline-none" />
        </div>
        <div class="grid grid-cols-2 gap-2.5">
          ${st.hasMed ? `
            <button onclick="window.ROLE_DORM.inOutDraft.medHanded=!window.ROLE_DORM.inOutDraft.medHanded;window.ROLE_DORM.renderSendHomeSheet(window.ROLE_DORM.students.find(x=>x.id==='${esc(st.id)}'));" class="p-3.5 rounded-2xl border-2 text-center ${d.medHanded ? 'bg-emerald-50 border-emerald-500 text-emerald-800' : 'bg-white border-line text-ink'}">
              <p class="font-display font-bold text-sm">ส่งมอบยา</p>
              <p class="text-[11px] mt-0.5">${d.medHanded ? 'ส่งมอบแล้ว ✓' : 'ยังค้างที่หอ'}</p>
            </button>
          ` : `<div class="p-3.5 rounded-2xl border border-line bg-canvas text-center opacity-70"><p class="font-display font-bold text-sm text-muted">ส่งมอบยา</p><p class="text-[11px] text-muted">ไม่มียาประจำตัว</p></div>`}
          <button onclick="window.ROLE_DORM.inOutDraft.cardHanded=!window.ROLE_DORM.inOutDraft.cardHanded;window.ROLE_DORM.renderSendHomeSheet(window.ROLE_DORM.students.find(x=>x.id==='${esc(st.id)}'));" class="p-3.5 rounded-2xl border-2 text-center ${d.cardHanded ? 'bg-emerald-50 border-emerald-500 text-emerald-800' : 'bg-white border-line text-ink'}">
            <p class="font-display font-bold text-sm">ส่งมอบบัตร</p>
            <p class="text-[11px] mt-0.5">${d.cardHanded ? 'ส่งมอบแล้ว ✓' : 'ยังค้างที่หอ'}</p>
          </button>
        </div>
        <p class="px-3 py-2 rounded-xl font-semibold ${pending.length ? 'bg-amber-50 text-amber-900 border border-amber-200' : 'bg-emerald-50 text-emerald-800'}">
          ${pending.length ? `จะบันทึกค้างที่หอ: ${pending.join('และ')}` : 'ส่งมอบครบแล้ว ไม่มีของค้างที่หอค่ะ'}
        </p>
      </div>
      <div class="p-4 bg-white border-t border-line shrink-0 sheet-safe-pb">
        <button onclick="window.ROLE_DORM.confirmSendHome()" class="w-full h-12 rounded-2xl bg-emerald-600 text-white font-display font-bold text-sm">ยืนยันและสร้างข้อความ LINE</button>
      </div>
    `, false);
  },

  async confirmSendHome() {
    const d = this.inOutDraft;
    const st = this.students.find(x => x.id === d.sid);
    const prevStatus = this.draftPub.statuses[st.id] || 'IN_SCHOOL';
    this.draftPub.statuses[st.id] = 'AT_HOME';
    const pending = [];
    if (st.hasMed && !d.medHanded) pending.push('ยาประจำตัว');
    if (!d.cardHanded) pending.push('บัตรประจำตัว');
    if (pending.length) {
      this.draftPriv.pendingItems[st.id] = { name: `${st.nickname} · ${st.fullNameNoTitle}`, itemsText: `ค้างคืน${pending.join('และ')}`, note: formatThaiDate(this.dateISO) };
    }
    await this.saveDaily(false);

    showUndoToast(`ส่ง ${st.nickname} กลับบ้านแล้ว`, async () => {
      this.draftPub.statuses[st.id] = prevStatus;
      delete this.draftPriv.pendingItems[st.id];
      this.app.closeSheet(true);
      await this.saveDaily(false);
      this.app.toast(`ยกเลิกการส่งกลับบ้าน (${st.nickname}) แล้วค่ะ`, 'info');
    });

    const dm = getDorm(this.dormId);
    const particle = this.app.profile?.particle || 'ค่ะ';
    const msg = `เรียนผู้บริหาร ครูเวรประจำวัน และครูหอนอนทุกท่าน\n\nหอนอน ${dm.full}\nขออนุญาตแจ้งส่งนักเรียน\n\n${st.fullName} (${st.nickname}) ห้อง ${st.className}\n\nเนื่องจาก ${d.reason}\n\nขอบคุณ${particle}`;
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
        <div>
          <label class="font-bold text-ink block mb-1">1. วันที่นัดพบแพทย์</label>
          <input type="date" value="${esc(d.date)}" onchange="window.ROLE_DORM.apptDraft.date=this.value;" class="w-full h-11 bg-canvas border border-line rounded-2xl px-3 text-sm outline-none font-semibold" />
        </div>
        <div class="space-y-1.5">
          <label class="font-bold text-ink block">2. แพทย์ / คลินิกที่พบ</label>
          <div class="flex flex-wrap gap-1.5">
            ${DOCTOR_SPECS.map(sp => `<button type="button" onclick="window.ROLE_DORM.apptDraft.doctor='${sp}';document.getElementById('dormApptDocInp').value='${sp}';" class="px-2.5 py-1 rounded-xl border font-semibold ${d.doctor===sp?'bg-purple-700 text-white border-transparent':'bg-canvas text-ink border-line'}">${sp}</button>`).join('')}
          </div>
          <input id="dormApptDocInp" type="text" value="${esc(d.doctor)}" oninput="window.ROLE_DORM.apptDraft.doctor=this.value;" placeholder="หรือพิมพ์ระบุแพทย์/คลินิกเอง..." class="w-full h-10 bg-canvas border border-line rounded-xl px-3 text-sm outline-none" />
        </div>
        <div>
          <label class="font-bold text-ink block mb-1">3. โรงพยาบาลที่พบ</label>
          <select onchange="window.ROLE_DORM.apptDraft.hospital=this.value;" class="w-full h-11 bg-canvas border border-line rounded-2xl px-3 text-sm outline-none">
            ${hospitals.map(h => `<option value="${esc(h)}" ${d.hospital===h?'selected':''}>${esc(h)}</option>`).join('')}
            <option value="อื่นๆ" ${!hospitals.includes(d.hospital) && d.hospital ? 'selected' : ''}>อื่นๆ</option>
          </select>
        </div>
      </div>
      <div class="p-4 bg-white border-t border-line shrink-0 sheet-safe-pb">
        <button onclick="window.ROLE_DORM.saveAppointment()" class="w-full h-12 rounded-2xl bg-purple-700 text-white font-display font-bold text-sm">บันทึกวันนัดพบแพทย์</button>
      </div>
    `, false);
  },

  async saveAppointment() {
    const d = this.apptDraft;
    if (!d.date || !d.doctor.trim()) return this.app.toast('กรุณาเลือกวันที่และระบุแพทย์ที่พบค่ะ', 'error');
    const st = this.students.find(x => x.id === d.sid);
    const apptText = `${formatThaiDate(d.date)} · ${d.doctor.trim()} · ${d.hospital || '-'}`;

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
    const totalCash = this.students.reduce((sum, st) => sum + (Number(wallets[st.id]?.balance) || 0), 0);
    const q = this.walletSearch.trim().toLowerCase();

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        <div class="bg-white p-1.5 rounded-2xl border border-line grid grid-cols-2 gap-1 shadow-2xs">
          <button onclick="window.ROLE_DORM.walletSubTab='belongings';window.APP.render();" class="py-2 rounded-xl font-display font-bold transition ${this.walletSubTab==='belongings'?'text-white':'text-muted'}" style="${this.walletSubTab==='belongings'?`background:${dm.main};`:''}">ของใช้ & ค่าขนม</button>
          <button onclick="window.ROLE_DORM.walletSubTab='repairs';window.APP.render();" class="py-2 rounded-xl font-display font-bold transition ${this.walletSubTab==='repairs'?'text-white':'text-muted'}" style="${this.walletSubTab==='repairs'?`background:${dm.main};`:''}">แจ้งซ่อมหอ (${openRepairs.length})</button>
        </div>

        ${this.walletSubTab === 'belongings' ? `
          <section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-3">
            <div class="flex items-start justify-between gap-2">
              <div>
                <p class="text-muted">ยอดเงินค่าขนมคงเหลือรวมทั้งหอ</p>
                <p class="font-display font-bold text-2xl text-emerald-700 leading-tight">${totalCash.toLocaleString()} <span class="text-xs font-sans font-normal text-muted">บาท</span></p>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                <select onchange="window.ROLE_DORM.walletExportPeriod=this.value;" class="h-9 bg-canvas border border-line rounded-xl px-2 font-semibold outline-none">
                  <option value="week" ${this.walletExportPeriod==='week'?'selected':''}>รายวีค</option>
                  <option value="month" ${this.walletExportPeriod==='month'?'selected':''}>รายเดือน</option>
                  <option value="term" ${this.walletExportPeriod==='term'?'selected':''}>รายเทอม</option>
                </select>
                <button onclick="window.ROLE_DORM.exportWalletExcel()" class="h-9 px-3 rounded-xl bg-emerald-600 text-white font-display font-bold flex items-center gap-1">
                  <i data-lucide="file-spreadsheet" class="w-3.5 h-3.5"></i> Excel
                </button>
              </div>
            </div>
            <div class="relative">
              <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2"></i>
              <input type="text" value="${esc(this.walletSearch)}" oninput="window.ROLE_DORM.walletSearch=this.value;window.APP.render();" placeholder="ค้นหาชื่อเล่นหรือห้องเรียน..." class="w-full h-10 bg-canvas border border-line rounded-2xl pl-10 pr-4 text-sm outline-none" />
            </div>
          </section>

          <div class="space-y-2.5">
            ${this.students.filter(st => !q || `${st.nickname} ${st.fullNameNoTitle} ${st.className}`.toLowerCase().includes(q)).map(st => {
              const b = belongings[st.id] || {};
              const w = wallets[st.id] || { balance: 0, logs: [] };
              return `
                <div class="bg-white rounded-3xl border border-line p-3.5 shadow-card space-y-2.5">
                  <div class="flex items-center justify-between gap-2">
                    <div class="flex items-center gap-2 min-w-0">
                      ${avatarHTML(st, 'sm')}
                      <div class="min-w-0">
                        <p class="font-semibold text-sm text-ink truncate">${esc(st.nickname)} · ${esc(st.fullNameNoTitle)}</p>
                        <p class="text-muted">${esc(st.className)}</p>
                      </div>
                    </div>
                    <div class="text-right shrink-0">
                      <p class="font-display font-bold text-base text-emerald-700">${(Number(w.balance)||0).toLocaleString()} ฿</p>
                      <button onclick="window.ROLE_DORM.openWalletTxSheet('${esc(st.id)}')" class="text-[11px] font-bold text-sky-700 underline">ฝาก/ถอน · ประวัติ</button>
                    </div>
                  </div>
                  <div class="flex flex-wrap gap-1.5">
                    ${BELONGING_KEYS.map(bk => {
                      const on = Boolean(b[bk.key]);
                      return `<button type="button" onclick="window.ROLE_DORM.toggleBelonging('${esc(st.id)}','${bk.key}')" class="px-2.5 py-1 rounded-xl text-[11px] font-semibold border transition ${on ? 'bg-emerald-50 border-emerald-400 text-emerald-800' : 'bg-canvas border-line text-muted'}">${on ? '✓ ' : ''}${bk.label}</button>`;
                    }).join('')}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        ` : `
          <div class="space-y-3">
            <div class="grid grid-cols-2 gap-2">
              <button onclick="window.ROLE_DORM.openRepairSheet()" class="h-11 rounded-2xl text-white font-display font-bold text-xs flex items-center justify-center gap-1.5" style="background:${dm.main};">
                <i data-lucide="wrench" class="w-4 h-4"></i> + แจ้งซ่อมใหม่
              </button>
              <button onclick="window.ROLE_DORM.copyRepairsSummary()" class="h-11 rounded-2xl bg-white border border-line text-ink font-display font-bold text-xs flex items-center justify-center gap-1.5">
                <i data-lucide="copy" class="w-4 h-4 text-emerald-700"></i> คัดลอกส่งฝ่ายอาคาร
              </button>
            </div>
            <div class="space-y-2.5">
              ${repairs.slice().reverse().map(r => {
                const isDone = r.status === 'ซ่อมเสร็จแล้ว';
                return `
                  <div class="bg-white rounded-3xl border ${r.urgent && !isDone ? 'border-rose-300 bg-rose-50/20' : 'border-line'} p-3.5 shadow-card space-y-2">
                    <div class="flex items-start justify-between gap-2">
                      <div class="min-w-0">
                        <div class="flex items-center gap-1.5 flex-wrap">
                          <span class="px-2 py-0.5 rounded-lg bg-canvas border border-line font-bold text-ink">${esc(r.category)}</span>
                          ${r.urgent ? '<span class="px-2 py-0.5 rounded-lg bg-rose-600 text-white text-[10px] font-bold">ด่วน</span>' : ''}
                          <span class="text-muted">${formatThaiDate(r.date)}</span>
                        </div>
                        <p class="font-semibold text-sm text-ink mt-1">${esc(r.detail)}</p>
                        <p class="text-[11px] text-muted">ผู้แจ้ง: ${esc(r.reporter || '-')}</p>
                      </div>
                      <span class="px-2 py-0.5 rounded-lg text-[10.5px] font-bold shrink-0 ${isDone ? 'bg-emerald-50 text-emerald-700' : r.status==='กำลังดำเนินการ' ? 'bg-amber-50 text-amber-800' : 'bg-rose-50 text-rose-700'}">${esc(r.status)}</span>
                    </div>
                    <div class="grid grid-cols-3 gap-1.5">
                      ${['รอซ่อม','กำลังดำเนินการ','ซ่อมเสร็จแล้ว'].map(stLbl => `
                        <button onclick="window.ROLE_DORM.updateRepairStatus('${esc(r.id)}','${stLbl}')" class="h-8 rounded-xl font-semibold border text-[11px] ${r.status===stLbl ? 'bg-brand text-white border-transparent' : 'bg-canvas text-ink border-line'}">${stLbl}</button>
                      `).join('')}
                    </div>
                  </div>
                `;
              }).join('') || '<div class="bg-white rounded-3xl border border-line p-8 text-center text-muted">ยังไม่มีรายการแจ้งซ่อมในหอนอนนี้ค่ะ</div>'}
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

  renderWalletTxSheet(st) {
    const d = this.walletTxDraft;
    const w = this.currentStatusDoc?.wallets?.[st.id] || { balance: 0, logs: [] };
    const logs = Array.isArray(w.logs) ? w.logs.slice().reverse() : [];

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
        <div>
          <h3 class="font-display font-bold text-base text-ink">บัญชีค่าขนม · ${esc(st.nickname)}</h3>
          <p class="text-xs text-muted">คงเหลือปัจจุบัน: <b class="text-emerald-700">${(Number(w.balance)||0).toLocaleString()} บาท</b></p>
        </div>
        <button onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3.5 overflow-y-auto flex-1 text-xs sheet-safe-pb">
        <div class="grid grid-cols-2 gap-2">
          <button type="button" onclick="window.ROLE_DORM.walletTxDraft.type='IN';window.ROLE_DORM.renderWalletTxSheet(window.ROLE_DORM.students.find(x=>x.id==='${esc(st.id)}'));" class="h-10 rounded-xl font-display font-bold border ${d.type==='IN'?'bg-emerald-600 text-white border-transparent':'bg-canvas text-ink border-line'}">+ ฝากเข้า</button>
          <button type="button" onclick="window.ROLE_DORM.walletTxDraft.type='OUT';window.ROLE_DORM.renderWalletTxSheet(window.ROLE_DORM.students.find(x=>x.id==='${esc(st.id)}'));" class="h-10 rounded-xl font-display font-bold border ${d.type==='OUT'?'bg-rose-600 text-white border-transparent':'bg-canvas text-ink border-line'}">- ถอนใช้</button>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <div><label class="text-muted block mb-1">จำนวนเงิน (บาท)</label><input type="number" min="1" inputmode="numeric" value="${esc(d.amount)}" oninput="window.ROLE_DORM.walletTxDraft.amount=this.value;" placeholder="0" class="w-full h-11 bg-canvas border border-line rounded-2xl px-3 text-base font-bold outline-none" /></div>
          <div><label class="text-muted block mb-1">หมายเหตุ</label><input type="text" value="${esc(d.note)}" oninput="window.ROLE_DORM.walletTxDraft.note=this.value;" placeholder="เช่น ซื้อขนม / แม่ฝากไว้" class="w-full h-11 bg-canvas border border-line rounded-2xl px-3 text-sm outline-none" /></div>
        </div>
        <button onclick="window.ROLE_DORM.saveWalletTx()" class="w-full h-11 rounded-2xl bg-brand text-white font-display font-bold text-sm">บันทึกรายการ${d.type==='IN'?'ฝากเงิน':'ถอนเงิน'}</button>

        <div class="pt-2 border-t border-line space-y-2">
          <div class="flex items-center justify-between">
            <p class="font-display font-bold text-sm text-ink">ประวัติล่าสุด (${logs.length})</p>
            <button type="button" onclick="window.ROLE_DORM.copyStudentWalletLine('${esc(st.id)}')" class="px-2.5 py-1 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold">คัดลอกแจ้งผู้ปกครอง</button>
          </div>
          ${logs.slice(0, 15).map(l => `
            <div class="p-2.5 rounded-xl bg-canvas border border-line flex items-center justify-between gap-2">
              <div class="min-w-0">
                <p class="font-semibold text-ink truncate">${esc(l.note || (l.type==='IN'?'ฝากเงิน':'ถอนเงิน'))}</p>
                <p class="text-[10.5px] text-muted">${formatThaiDate(l.date)} · ${esc(l.by || '-')}</p>
              </div>
              <b class="${l.type==='IN'?'text-emerald-700':'text-rose-700'} shrink-0">${l.type==='IN'?'+':'-'}${(Number(l.amount)||0).toLocaleString()} ฿</b>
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
    const nextBal = d.type === 'IN' ? (Number(curW.balance) || 0) + amt : Math.max(0, (Number(curW.balance) || 0) - amt);
    const nextLogs = [...(curW.logs || []), {
      id: 'tx_' + Date.now(), date: todayISO(), type: d.type, amount: amt,
      note: d.note.trim() || (d.type === 'IN' ? 'ฝากเงิน' : 'ถอนใช้'),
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
    const logs = (w.logs || []).slice(-5);
    const particle = this.app.profile?.particle || 'ค่ะ';
    const lines = [
      `เรียนผู้ปกครองของ ${st.fullName || st.fullNameNoTitle} (${st.nickname})`,
      '',
      `หอนอน ${dm.full} ขออนุญาตแจ้งสรุปยอดเงินค่าขนมประจำวันที่ ${formatThaiDate(todayISO())}`,
      `ยอดเงินคงเหลือปัจจุบัน: ${(Number(w.balance)||0).toLocaleString()} บาท`,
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
        <div class="bg-white p-1.5 rounded-2xl border border-line grid grid-cols-2 gap-1 shadow-2xs">
          <button onclick="window.ROLE_DORM.reportPeriod='morning';window.APP.render();" class="py-2 rounded-xl font-display font-bold transition ${isMorning?'text-white':'text-muted'}" style="${isMorning?`background:${dm.main};`:''}">ภาพรายงานช่วงเช้า</button>
          <button onclick="window.ROLE_DORM.reportPeriod='evening';window.APP.render();" class="py-2 rounded-xl font-display font-bold transition ${!isMorning?'text-white':'text-muted'}" style="${!isMorning?`background:${dm.main};`:''}">ภาพรายงานช่วงเย็น</button>
        </div>

        ${!isConfirmed ? `
          <section class="bg-amber-50 border-2 border-amber-300 rounded-3xl p-4 shadow-card space-y-2.5 text-amber-950">
            <p class="font-display font-bold text-sm">ยังไม่ได้ยืนยันยอด${isMorning ? 'รอบเช้า' : 'รอบเย็น'}ค่ะ</p>
            <p class="leading-relaxed">กรุณากดปุ่ม <b>ยืนยันส่งรายงาน${isMorning ? 'เช้า' : 'เย็น'}</b> ก่อน เพื่อให้ข้อมูลในระบบตรงกับภาพที่จะส่งในกลุ่ม LINE ค่ะ</p>
            <button onclick="window.ROLE_DORM.period='${isMorning?'morning':'evening'}';window.ROLE_DORM.${isMorning?'morningStep':'eveningStep'}=3;window.ROLE_DORM.tab='daily';window.APP.render();" class="w-full h-11 rounded-2xl bg-amber-600 text-white font-display font-bold text-sm">ไปหน้ายืนยันยอด${isMorning ? 'รอบเช้า' : 'รอบเย็น'}</button>
          </section>
        ` : ''}

        <section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-3">
          <div>
            <h2 class="font-display font-bold text-base text-ink">บันทึกภาพรายงาน${isMorning ? 'ช่วงเช้า' : 'ช่วงเย็น'}ส่ง LINE</h2>
            <p class="text-muted">รวมยอดนักเรียน หอ${dm.full} รายชื่อเด็กป่วย/กลับบ้าน และชื่อครูเวรชุดปัจจุบัน</p>
          </div>
          <div class="rounded-2xl border border-line overflow-hidden">${this.buildDormReportCardHTML()}</div>
          <button onclick="window.ROLE_DORM.downloadReportPng()" ${isConfirmed ? '' : 'disabled'} class="w-full h-12 rounded-2xl font-display font-bold text-sm flex items-center justify-center gap-2 transition ${isConfirmed ? 'bg-emerald-600 text-white active:scale-[0.98]' : 'bg-line text-muted cursor-not-allowed'}">
            <i data-lucide="${isConfirmed ? 'download' : 'lock'}" class="w-4 h-4"></i> ${isConfirmed ? `บันทึกภาพรายงาน${isMorning?'ช่วงเช้า':'ช่วงเย็น'}ลงเครื่อง` : 'กรุณายืนยันยอดก่อนบันทึกภาพ'}
          </button>
        </section>
      </div>
    `;
  },

  buildDormReportCardHTML() {
    const dm = getDorm(this.dormId);
    const counts = this.computeCounts();
    const cfg = this.app.getCfg();
    const isMorning = this.reportPeriod === 'morning';
    const tempMap = isMorning ? this.draftPub.morningTemps : this.draftPub.eveningTemps;
    const feverTh = Number(cfg.feverThreshold) || 37.5;
    const feverCnt = this.students.filter(st => !isNaN(parseFloat(tempMap?.[st.id])) && parseFloat(tempMap[st.id]) >= feverTh).length;
    const team = resolveActiveDormTeam(this.app.roster, this.dormId, this.dateISO, nowHHMM(), cfg.sundayShiftTime);
    const specialList = this.students.filter(st => {
      const s = this.draftPub.statuses[st.id] || 'IN_SCHOOL';
      const t = parseFloat(tempMap?.[st.id]);
      return s !== 'IN_SCHOOL' || (!isNaN(t) && t >= feverTh);
    });

    return `
      <div style="font-family:'Google Sans','Sarabun',sans-serif;background:#fff;color:#1E2530;width:100%;box-sizing:border-box;">
        <div style="background:linear-gradient(145deg,${dm.main},${dm.dark});color:#fff;padding:16px 18px;">
          <div style="font-size:11px;opacity:.9;">รายงานยอดประจำวัน (${isMorning ? 'ช่วงเช้า' : 'ช่วงเย็น'}) · ${esc(cfg.schoolName)}</div>
          <div style="font-family:'Playpen Sans Thai',sans-serif;font-size:19px;font-weight:700;margin-top:4px;">หอ${dm.full}</div>
          <div style="font-size:12px;opacity:.92;">${formatThaiDate(this.dateISO, true)}</div>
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
                const s = this.draftPub.statuses[st.id] || 'IN_SCHOOL';
                const t = tempMap?.[st.id];
                const lbl = s === 'AT_HOME' ? 'กลับบ้าน' : s === 'HOSPITAL' ? 'ส่งต่อ รพ.' : s === 'INFIRMARY' ? 'เรือนพยบ.' : `ไข้ ${t}°C`;
                return `<div>• ${esc(st.nickname)} (${esc(st.className)}) — <b>${lbl}</b></div>`;
              }).join('')}
            </div>
          ` : ''}
          <div style="border-top:1px solid #E6E3DC;padding-top:8px;font-size:11px;color:#647082;">
            ครูเวร${team.teamNo}: ${esc(team.namesText)}
          </div>
        </div>
      </div>
    `;
  },

  async downloadReportPng() {
    const isMorning = this.reportPeriod === 'morning';
    const isConfirmed = isMorning ? Boolean(this.draftPub?.confirmedMorning) : Boolean(this.draftPub?.confirmedEvening);
    if (!isConfirmed) return this.app.toast('กรุณากดยืนยันยอดก่อนบันทึกภาพส่ง LINE ค่ะ', 'error');
    await exportCardAsPng(this.buildDormReportCardHTML(), `รายงานหอ_${this.dormId}_${this.reportPeriod}_${this.dateISO}.png`, (m, t) => this.app.toast(m, t));
  }
};
