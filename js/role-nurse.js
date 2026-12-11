/**
 * js/role-nurse.js (v4.9.14 — Thai Waterlily Native UI)
 * หน้างานจริงของ ครูพยาบาล (งานส่งเสริมสุขภาพ)
 * - Midnight Auto-Lock: ล็อกแก้ไขย้อนหลังอัตโนมัติเมื่อ dateISO < todayISO() (ยกเว้น Admin / ปลดล็อก)
 * - แถบรับสมุดบัตร ปชช. 6 หอ (idCardBookLogs) ด้านบนสุด กดรับและเทียบยอดกับฝั่งหอได้ทันที
 * - คัสตอมโรคเฝ้าระวัง & เกณฑ์ระบาดเองได้ (หมวด ATK / สังเกตอาการ, เปิด–ปิด, เกณฑ์ X คนใน Y วัน, ขอบเขต, มาตรการเตือน)
 * - แยกเคส ATK พบเชื้อก่อนเข้า รร. (preEntry) ออกจากยอดระบาดในโรงเรียน
 * - ปฏิทิน พ.ศ. สไตล์ Samsung Health, Custom Time Picker, Skeleton Shimmer, Undo 6 วิ, Student Name Rule 3 แบบ
 * - เรียกฐานข้อมูลผ่าน FB.* ทั้งหมด รองรับ Sandbox Mode 100%
 */
import { FB } from './firebase-core.js?v=4.9.14';
import { where } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import {
  DORMS, DAY_STUDENT_COLOR, DEFAULT_SYMPTOMS, DEFAULT_SURVEILLANCE_RULES, getSurveillanceConfig,
  esc, getDorm, todayISO, nowHHMM, addDaysISO, daysBetweenISO,
  formatThaiDate, formatThaiDateBE, getWeekId, calcParacetamolDose, avatarHTML, exportCardAsPng,
  parseKnownMultiSelect, updateMonthlyRollupCase,
  sortStudentsMap, showUndoToast, openEmergencyCardSheet,
  THAI_WEEKDAYS_SHORT, THAI_MONTHS_FULL, THAI_MONTHS_SHORT, isHolidayOrWeekend, getWeekDatesISO, formatDurationThai,
  normalizeCaseStatus, DOCTOR_SPECS, addMonthsISO, weekSwipeAttrs,
  isDateLocked, renderReadOnlyBannerHTML, formatStudentLabel, formatStudentNameHTML,
  getAutoReportPeriodLabel, openThaiDatePicker, openThaiTimePicker, renderSkeletonListHTML
} from './shared-utils.js?v=4.9.14';

const ACTIVE_STATUSES = [
  { key: 'รอตรวจ', label: 'รอตรวจ', barBg: '#EAF5D3', barText: '#203A3C', dot: '#65A30D' },
  { key: 'พักสังเกตอาการ', label: 'พักสังเกตอาการ', barBg: '#FEF0C3', barText: '#203A3C', dot: '#D97706' },
  { key: 'รอกลับห้อง/หอ', label: 'รอกลับห้อง/หอ', barBg: '#DCF0F3', barText: '#203A3C', dot: '#3F8897' },
  { key: 'รอส่งต่อบ้าน', label: 'รอส่งต่อบ้าน', barBg: '#EDE6FA', barText: '#203A3C', dot: '#7C3AED' },
  { key: 'รอส่งต่อ รพ.', label: 'รอส่งต่อ รพ.', barBg: '#FFE4E8', barText: '#9F1239', dot: '#E11D48' }
];
const CLOSED_STATUS_META = [
  { key: 'ครูรับกลับแล้ว', label: 'ครูรับกลับแล้ว', barBg: '#D5E2EC', barText: '#203A3C', dot: '#475569' },
  { key: 'ผู้ปกครองรับกลับแล้ว', label: 'ผู้ปกครองรับกลับแล้ว', barBg: '#D5E2EC', barText: '#203A3C', dot: '#475569' }
];
const CLOSED_STATUSES = CLOSED_STATUS_META.map(s => s.key);
const ALL_STATUS_META = [...ACTIVE_STATUSES, ...CLOSED_STATUS_META];

const CARE_OPTIONS = [
  'ไป-กลับเรือนพยาบาล',
  'ดูอาการที่เรือนนอน (วันหยุด, ยามวิกาล)',
  'นอนเรือนพยาบาล',
  'ส่งต่อโรงพยาบาล (เจ็บป่วย)',
  'ส่งต่อโรงพยาบาล (นัดหมาย)',
  'ส่งต่อโรงพยาบาล (อุบัติเหตุฉุกเฉิน)',
  'ส่งกลับบ้าน',
  'ดูแลนอกเวลาราชการ (ยามวิกาล)'
];

const COMMON_SYMPTOMS_QUICK = ['ไข้', 'ไข้ร่วมกับอาการระบบทางเดินหายใจ', 'ปวดศีรษะ', 'ปวดท้อง , ท้องเสีย', 'อาเจียน', 'อุบัติเหตุ'];
const REFERRER_TYPES = ['นักเรียน', 'ผู้ปกครอง', 'ครู'];

const SCOPE_LABELS = {
  class: 'ห้องเรียนเดียวกัน',
  dorm: 'หอนอนเดียวกัน',
  dorm_or_class: 'ห้องเรียนหรือหอนอนเดียวกัน',
  school: 'ทั้งโรงเรียน'
};

export const NurseRole = {
  app: null,
  dateISO: todayISO(),
  tab: 'infirmary',        // 'screening' | 'infirmary' | 'pathogen' | 'history' | 'stats'
  infirmarySearch: '',
  infirmarySearchOpen: false,
  dashFilter: 'all',
  groupSearchMap: {},
  closedOpenMap: { 'ครูรับกลับแล้ว': false, 'ผู้ปกครองรับกลับแล้ว': false },
  monthlyStatsCache: {},
  statsLoading: false,
  exportingExcel: false,
  weekCaseMap: {},
  _loadedNurseWeek: '',
  syncingToday: false,
  _loadingDaily: false,

  // Screening state
  screeningSearch: '',
  dormPubTodayMap: {},
  gateTodayDoc: null,
  customCallDraft: { studentId: '', reason: '' },

  // ID Card Book state (6 หอ)
  idCardBookDoc: null,
  _idBookNotesDraft: {},

  // Pathogen & Custom Surveillance state
  pathogenSearch: '',
  pathogenDiseaseFilter: 'ทั้งหมด',
  pathogenGroupByDisease: false,
  _diseaseRuleDraft: null,

  // History tab state
  historySearch: '',
  historyDormFilter: 'all',
  historyClassFilter: 'all',
  historySelectedSid: '',
  historyRowsCache: [],
  historyLoading: false,

  // Stats tab state
  statsSubTab: 'sar',
  statsGranularity: 'month',
  statsMonthIdx: new Date().getMonth(),
  statsYearBE: new Date().getFullYear() + 543,
  statsTerm: '1',
  medsFilterType: 'all',

  // Case modal draft
  caseDraft: null,
  savingCase: false,
  apptDraft: null,
  symptomFilter: '',
  showAllSymptoms: false,
  allStudentsIndex: [],
  _allStudentsLoaded: false,
  allMedicalMap: {},
  _allMedicalLoaded: false,

  // Listeners & data
  unsbs: [],
  cases: [],
  nurseCallDoc: null,
  pathogenLogs: [],
  monthlyStatsDoc: null,
  monthlyStatsMonthKey: '',
  sleepWeekDocs: {},
  dormPrivWeekDocs: {},
  _medsWeekLoaded: '',

  // Chart instances
  dormChart: null,
  dailyChart: null,
  trendChart: null,

  mount(app) {
    this.app = app;
    this.dateISO = todayISO();
    this.tab = 'infirmary';
    this.infirmarySearch = '';
    this.infirmarySearchOpen = false;
    this.dashFilter = 'all';
    this.groupSearchMap = {};
    this._loadedNurseWeek = '';
    this.ensureAllStudentsLoaded();
    this.subscribeAll();
  },

  isReadOnly() {
    return isDateLocked(this.dateISO, this.app, 'nurse');
  },

  destroyCharts() {
    [this.dormChart, this.dailyChart, this.trendChart].forEach(ch => {
      try { if (ch) ch.destroy(); } catch (_) {}
    });
    this.dormChart = null;
    this.dailyChart = null;
    this.trendChart = null;
  },

  getTheme() {
    return {
      main: '#203A3C',
      dark: '#152729',
      soft: '#E6F1F4',
      border: '#C3DCE2',
      title: 'งานส่งเสริมสุขภาพ',
      icon: 'heart-pulse'
    };
  },

  getNavItems() {
    const careCnt = this.cases.filter(c => Boolean((c.continuousCare || '').trim()) && !CLOSED_STATUSES.includes(normalizeCaseStatus(c.status))).length;
    const activeCnt = this.cases.filter(c => !CLOSED_STATUSES.includes(normalizeCaseStatus(c.status))).length;
    return [
      { id: 'screening', label: 'คัดกรอง', icon: 'clipboard-check', badge: (this.nurseCallDoc?.items || []).filter(it => !it.arrived).length },
      { id: 'infirmary', label: 'เรือนพยบ.', icon: 'heart-pulse', badge: activeCnt },
      { id: 'pathogen', label: 'เฝ้าระวัง', icon: 'shield-alert', badge: careCnt, red: careCnt > 0 },
      { id: 'history', label: 'ประวัติ', icon: 'user-search', badge: 0 },
      { id: 'stats', label: 'สถิติ', icon: 'bar-chart-3', badge: 0 }
    ];
  },

  getFixedBarConfig() {
    return null;
  },

  clearListeners() {
    this.unsbs.forEach(fn => { try { fn(); } catch (_) {} });
    this.unsbs = [];
  },

  async ensureAllStudentsLoaded() {
    if (this._allStudentsLoaded && this.allStudentsIndex.length) return this.allStudentsIndex;
    const syncVer = this.app.syncMeta?.lastStudentSyncIso || '';
    const list = [];
    const buckets = [...DORMS, { id: 'day', short: 'ไป-กลับ', full: 'ไป-กลับ', main: '#3F8897', soft: '#E6F1F4' }];
    for (const dm of buckets) {
      try {
        const data = await FB.getStudentsBucketCached(dm.id, syncVer);
        const arr = sortStudentsMap(data?.items);
        arr.forEach(st => {
          list.push({
            ...st,
            dormId: st.dormId || dm.id,
            dormShort: dm.short,
            dormFull: dm.full,
            dormColor: dm.main,
            dormSoft: dm.soft,
            isDayStudent: dm.id === 'day'
          });
        });
      } catch (_) {}
    }
    this.allStudentsIndex = list;
    this._allStudentsLoaded = true;
    return list;
  },

  async ensureAllMedicalLoaded() {
    if (this._allMedicalLoaded && Object.keys(this.allMedicalMap).length) return this.allMedicalMap;
    const map = {};
    await Promise.all(DORMS.map(async dm => {
      try {
        const docData = await FB.getDocOnce(['studentMedical', dm.id]);
        Object.assign(map, docData?.items || {});
      } catch (_) {}
    }));
    this.allMedicalMap = map;
    this._allMedicalLoaded = true;
    return map;
  },

  findStudentById(sid) {
    return this.allStudentsIndex.find(x => x.id === sid) || null;
  },

  getWeekDatesISO(refISO) {
    return getWeekDatesISO(refISO);
  },

  loadWeekCaseDots(refISO) {
    const days = this.getWeekDatesISO(refISO);
    const key = days[0];
    if (this._loadedNurseWeek === key) return;
    this._loadedNurseWeek = key;
    Promise.all(days.map(iso =>
      FB.getDocsQuery('infirmaryCases', [where('date', '==', iso)])
        .then(rows => {
          let total = 0, urgent = 0;
          (rows || []).forEach(v => {
            if (v.date && v.date !== iso) return;
            total++;
            const st = normalizeCaseStatus(v.status);
            if (st === 'รอส่งต่อ รพ.' || (v.pathogen || '').trim()) urgent++;
          });
          return { iso, total, urgent };
        })
        .catch(() => ({ iso, total: 0, urgent: 0 }))
    )).then(rows => {
      rows.forEach(r => { this.weekCaseMap[r.iso] = { total: r.total, urgent: r.urgent }; });
      if (this.tab === 'infirmary') this.app.render();
    });
  },

  loadScreeningSourcesForDate(iso) {
    Promise.all([
      ...DORMS.map(dm => FB.getDocOnce(['dailyDormPublic', `${iso}_${dm.id}`]).then(d => ({ dormId: dm.id, data: d || {} })).catch(() => ({ dormId: dm.id, data: {} }))),
      FB.getDocOnce(['dailyGate', iso]).catch(() => null)
    ]).then(res => {
      const gDoc = res.pop();
      const map = {};
      res.forEach(x => { map[x.dormId] = x.data; });
      this.dormPubTodayMap = map;
      this.gateTodayDoc = gDoc || { records: {} };
      if (this.tab === 'screening') this.app.render();
    });
  },

  subscribeAll() {
    this.clearListeners();
    this.destroyCharts();
    this._loadingDaily = true;
    this.idCardBookDoc = null;
    this.app.render();

    this.loadWeekCaseDots(this.dateISO);
    this.loadScreeningSourcesForDate(this.dateISO);

    const u1 = FB.watchCollection('infirmaryCases', [where('date', '==', this.dateISO)], (rows) => {
      this._loadingDaily = false;
      this.cases = rows
        .filter(r => !r.date || r.date === this.dateISO)
        .map(r => ({ ...r, status: normalizeCaseStatus(r.status) }))
        .sort((a, b) => String(b.time || '').localeCompare(String(a.time || '')));
      const curDay = this.dateISO;
      const careCnt = this.cases.filter(c => Boolean((c.continuousCare || '').trim()) && !CLOSED_STATUSES.includes(c.status)).length;
      const urgentCnt = this.cases.filter(c => c.status === 'รอส่งต่อ รพ.' || (c.pathogen || '').trim()).length;
      this.weekCaseMap[curDay] = { total: this.cases.length, urgent: urgentCnt + careCnt };
      this.app.render();
      if (this.tab === 'stats' && this.statsSubTab === 'sar') this.renderSarCharts();
    });

    const u2 = FB.watchCollection('pathogenLogs', [], (rows) => {
      this.pathogenLogs = rows.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
      this.app.render();
    });

    const u3 = FB.watchDoc(['nurseCalls', this.dateISO], (data) => {
      this.nurseCallDoc = data || { date: this.dateISO, items: [] };
      if (this.tab === 'screening') this.app.render();
    });

    const u4 = FB.watchDoc(['idCardBookLogs', this.dateISO], (data) => {
      this.idCardBookDoc = data || { date: this.dateISO, dorms: {} };
      if (this.tab === 'infirmary' || this.tab === 'screening') this.app.render();
    });

    this.unsbs.push(u1, u2, u3, u4);
    this.loadStatsForCurrentPeriod();
  },

  changeDate(delta) {
    this.pickDate(addDaysISO(this.dateISO, delta));
  },

  pickDate(newISO) {
    if (!newISO || newISO === this.dateISO) return;
    this.dateISO = newISO;
    this.dashFilter = 'all';
    this.infirmarySearch = '';
    this.subscribeAll();
  },

  openCalendarPicker() {
    openThaiDatePicker({
      value: this.dateISO,
      title: 'เลือกวันที่เรือนพยาบาล',
      onSelect: (iso) => this.pickDate(iso)
    });
  },

  async syncTodayFromSheet() {
    if (this.syncingToday) return;
    const cfg = this.app.getCfg();
    if (!cfg.gasBridgeUrl) return this.app.toast('ยังไม่ได้ตั้งค่าลิงก์เชื่อมชีตในหน้าผู้ดูแลระบบค่ะ', 'error');
    this.syncingToday = true;
    this.app.showLoadingOverlay?.('กำลังดึงข้อมูลจากชีต', 'กรุณารอสักครู่...');
    this.app.render();
    try {
      FB.setBridgeConfig(cfg.gasBridgeUrl, cfg.gasBridgeSecret || 'PLP-BRIDGE-2569');
      const params = this.dateISO === todayISO()
        ? { mode: 'today' }
        : { mode: 'range', start: this.dateISO, end: this.dateISO };
      const res = await FB.callBridgeGet('pullInfirmary', params);
      if (res.cases?.length) {
        await FB.importInfirmaryHistoryBatch(res.cases);
        const symMaster = cfg.symptomsList?.length ? cfg.symptomsList : DEFAULT_SYMPTOMS;
        await FB.recomputeMonthlyStatsForMonth(this.dateISO.slice(0, 7), symMaster).catch(() => {});
        this.app.toast(`ซิงก์ข้อมูลจากชีตเรียบร้อย (${res.cases.length} เคส)`, 'success');
      } else {
        this.app.toast('ข้อมูลในวันนี้ตรงกับชีตแล้วค่ะ', 'info');
      }
    } catch (err) {
      this.app.toast(`ซิงก์ไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.syncingToday = false;
      this.app.hideLoadingOverlay?.();
      this.app.render();
    }
  },

  renderWeeklyStripHTML() {
    const days = this.getWeekDatesISO(this.dateISO);
    const today = todayISO();

    return `
      <section ${weekSwipeAttrs('window.ROLE_NURSE')} class="soft-card px-2.5 py-2 flex items-center gap-1 select-none">
        <div class="grid grid-cols-7 gap-0.5 flex-1 text-center">
          ${days.map((iso, i) => {
            const info = this.weekCaseMap[iso] || { total: 0, urgent: 0 };
            const isSel = iso === this.dateISO;
            const isToday = iso === today;
            const dayNum = Number(iso.slice(8, 10));
            const dotCls = info.urgent > 0 ? 'bg-rose-500' : info.total > 0 ? 'bg-[#3F8897]' : 'bg-transparent';

            return `
              <button type="button" onclick="window.ROLE_NURSE.pickDate('${iso}')" class="flex flex-col items-center gap-0.5 py-1.5 rounded-2xl transition ${isSel ? 'bg-[#EBF1F6]' : 'hover:bg-[#F2F7FD]'}">
                <span class="text-[10px] font-semibold ${isSel ? 'text-ink' : 'text-muted'}">${THAI_WEEKDAYS_SHORT[i]}</span>
                <div class="w-8 h-7 flex flex-col items-center justify-center">
                  <span class="text-[12px] font-bold tnums leading-none ${isSel ? 'text-ink' : isToday ? 'text-[#3F8897]' : 'text-ink/85'}">${dayNum}</span>
                  <span class="w-1.5 h-1.5 rounded-full mt-1 ${dotCls}"></span>
                </div>
              </button>
            `;
          }).join('')}
        </div>

        <div class="relative shrink-0 pl-1 border-l border-line/70">
          <button type="button" onclick="window.ROLE_NURSE.openCalendarPicker()" class="w-9 h-12 rounded-2xl bg-[#EBF1F6] text-ink/80 flex items-center justify-center active:scale-95 transition" title="เลือกวันที่ (${formatThaiDateBE(this.dateISO)})">
            <i data-lucide="calendar" class="w-4 h-4"></i>
          </button>
        </div>
      </section>
    `;
  },

  /* ========================================================================
   * แถบรับสมุดรวมบัตรประชาชน 6 หอ (ด้านบนสุดของหน้าพยาบาล)
   * ======================================================================== */
  renderIdCardBookTopBarHTML() {
    const dormsMap = this.idCardBookDoc?.dorms || {};
    let sentWaiting = 0, received = 0, returned = 0;
    DORMS.forEach(dm => {
      const st = dormsMap[dm.id]?.status || 'NONE';
      if (st === 'SENT_TO_NURSE') sentWaiting++;
      else if (st === 'NURSE_RECEIVED') received++;
      else if (st === 'RETURNED_TO_DORM') returned++;
    });
    const badgeCls = sentWaiting > 0 ? 'plp-badge-amber' : (received + returned) === 6 ? 'plp-badge-green' : 'plp-badge-neutral';
    const badgeTxt = sentWaiting > 0
      ? `รอรับ ${sentWaiting} หอ`
      : `รับแล้ว ${received + returned}/6 หอ`;

    return `
      <button type="button" onclick="window.ROLE_NURSE.openIdCardBookReceiveSheet()" class="soft-card w-full px-4 py-3 flex items-center justify-between gap-2 text-left active:scale-[0.99] transition">
        <div class="flex items-center gap-2.5 min-w-0">
          <span class="w-8 h-8 rounded-xl bg-[#EBF1F6] text-[#203A3C] flex items-center justify-center shrink-0">
            <i data-lucide="id-card" class="w-4 h-4"></i>
          </span>
          <div class="min-w-0">
            <p class="plp-t-card text-ink truncate">สมุดบัตร ปชช. 6 หอนอน</p>
            <p class="text-[11px] text-muted truncate tnums">รับแล้ว ${received} · คืนหอแล้ว ${returned} · ยังไม่ส่ง ${6 - sentWaiting - received - returned} หอ</p>
          </div>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          <span class="plp-badge ${badgeCls} tnums">${badgeTxt}</span>
          <i data-lucide="chevron-right" class="w-4 h-4 text-muted"></i>
        </div>
      </button>
    `;
  },

  openIdCardBookReceiveSheet() {
    const dormsMap = this.idCardBookDoc?.dorms || {};
    const locked = this.isReadOnly();
    const waitingDorms = DORMS.filter(dm => dormsMap[dm.id]?.status === 'SENT_TO_NURSE');
    this._idBookNotesDraft = {};
    DORMS.forEach(dm => {
      this._idBookNotesDraft[dm.id] = dormsMap[dm.id]?.nurseNote || '';
    });

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div>
          <h3 class="plp-t-section text-ink">รับสมุดรวมบัตรประชาชน 6 หอนอน</h3>
          <p class="text-xs text-muted tnums">${formatThaiDate(this.dateISO, true)}</p>
        </div>
        <button type="button" onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>

      <div class="p-4 space-y-3 overflow-y-auto flex-1 text-xs sheet-safe-pb">
        ${!locked && waitingDorms.length > 1 ? `
          <button type="button" onclick="window.ROLE_NURSE.confirmReceiveAllSentIdBooks(this)" class="plp-btn-checkall w-full">✓ กดรับสมุดทั้งหมดที่ส่งมาแล้ว (${waitingDorms.length} หอ)</button>
        ` : ''}

        ${DORMS.map(dm => {
          const rec = dormsMap[dm.id] || {};
          const st = rec.status || 'NONE';
          const sentCnt = rec.sentCount ?? 0;
          const expCnt = rec.expectedCount;
          const mismatch = st !== 'NONE' && typeof expCnt === 'number' && sentCnt !== expCnt;

          const badge = st === 'RETURNED_TO_DORM'
            ? { cls: 'plp-badge-green', txt: `หอรับคืนแล้ว (${rec.returnedAt || '-'})` }
            : st === 'NURSE_RECEIVED'
              ? { cls: 'plp-badge-green', txt: `รับแล้ว (${rec.nurseReceivedAt || '-'})` }
              : st === 'SENT_TO_NURSE'
                ? { cls: 'plp-badge-amber', txt: `รอรับ (${rec.sentAt || '-'})` }
                : { cls: 'plp-badge-neutral', txt: 'ยังไม่ส่ง' };

          return `
            <div class="p-3.5 rounded-2xl bg-[#F2F7FD] space-y-2">
              <div class="flex items-center justify-between gap-2">
                <div class="flex items-center gap-2 min-w-0">
                  <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${dm.main};"></span>
                  <b class="text-sm text-ink truncate">หอ${dm.full}</b>
                </div>
                <span class="plp-badge ${badge.cls} tnums shrink-0">${badge.txt}</span>
              </div>

              ${st !== 'NONE' ? `
                <div class="flex items-center justify-between gap-2 text-[11.5px] tnums">
                  <span>จำนวนที่ส่ง: <b class="text-ink">${sentCnt} ใบ</b>${typeof expCnt === 'number' ? ` (ยอดควรมี ${expCnt} ใบ)` : ''}</span>
                  ${mismatch ? '<span class="plp-badge plp-badge-red !py-0.5 !px-2 text-[10px]">ยอดไม่ตรง</span>' : ''}
                </div>
                ${rec.sentNote ? `<p class="text-[11px] text-amber-900 bg-amber-50 rounded-xl px-2.5 py-1.5">โน้ตหอ: ${esc(rec.sentNote)}</p>` : ''}
                ${rec.returnNote ? `<p class="text-[11px] text-emerald-900 bg-emerald-50 rounded-xl px-2.5 py-1.5">โน้ตตอนรับคืน: ${esc(rec.returnNote)}</p>` : ''}
              ` : '<p class="text-[11px] text-muted">ยังไม่มีการกดส่งสมุดจากหอนอนนี้</p>'}

              ${!locked && st === 'SENT_TO_NURSE' ? `
                <div class="flex items-center gap-2 pt-1">
                  <input type="text" data-no-dirty value="${esc(this._idBookNotesDraft[dm.id] || '')}" oninput="window.ROLE_NURSE._idBookNotesDraft['${dm.id}']=this.value;" placeholder="โน้ตพยาบาล (ถ้ามี)..." class="flex-1 h-9 bg-white rounded-xl px-3 text-xs outline-none" />
                  <button type="button" onclick="window.ROLE_NURSE.confirmReceiveIdBook('${dm.id}', this)" class="shrink-0 h-9 px-3.5 rounded-xl bg-[#059669] text-white font-bold text-xs active:scale-95 transition">✓ รับสมุดแล้ว</button>
                </div>
              ` : ''}
            </div>
          `;
        }).join('')}
      </div>
    `, false, true, false);
  },

  async confirmReceiveIdBook(dormId, btnEl) {
    if (this.isReadOnly()) return;
    const run = async () => {
      const actor = this.app.profile?.name || this.app.profile?.email || 'พยาบาล';
      const nowT = nowHHMM();
      const note = (this._idBookNotesDraft[dormId] || '').trim();
      await FB.saveDocMerge(['idCardBookLogs', this.dateISO], {
        date: this.dateISO,
        dorms: {
          [dormId]: {
            status: 'NURSE_RECEIVED',
            nurseReceivedAt: nowT,
            nurseReceivedBy: actor,
            nurseNote: note
          }
        }
      });
      this.app.toast(`รับสมุดบัตร ปชช. หอ${getDorm(dormId).short} เรียบร้อยแล้วค่ะ`, 'success');
      setTimeout(() => this.openIdCardBookReceiveSheet(), 120);
    };
    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังรับ...');
    else await run();
  },

  async confirmReceiveAllSentIdBooks(btnEl) {
    if (this.isReadOnly()) return;
    const dormsMap = this.idCardBookDoc?.dorms || {};
    const waitingDorms = DORMS.filter(dm => dormsMap[dm.id]?.status === 'SENT_TO_NURSE');
    if (!waitingDorms.length) return;
    const run = async () => {
      const actor = this.app.profile?.name || this.app.profile?.email || 'พยาบาล';
      const nowT = nowHHMM();
      const patchDorms = {};
      waitingDorms.forEach(dm => {
        patchDorms[dm.id] = {
          status: 'NURSE_RECEIVED',
          nurseReceivedAt: nowT,
          nurseReceivedBy: actor,
          nurseNote: (this._idBookNotesDraft[dm.id] || '').trim()
        };
      });
      await FB.saveDocMerge(['idCardBookLogs', this.dateISO], { date: this.dateISO, dorms: patchDorms });
      this.app.closeSheet(true);
      this.app.toast(`รับสมุดบัตร ปชช. ครบทั้ง ${waitingDorms.length} หอแล้วค่ะ`, 'success');
    };
    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังรับ...');
    else await run();
  },

  getStudentMetaForCase(c) {
    const st = this.findStudentById(c.studentId) || {
      id: c.studentId || '',
      nickname: c.nickname || c.studentNameNoTitle || '-',
      fullNameNoTitle: c.studentNameNoTitle || c.studentName || '-',
      fullName: c.studentName || c.studentNameNoTitle || '-',
      className: c.className || '',
      dormId: c.dormId || '',
      weight: c.weight || ''
    };
    const dormId = c.dormId || st.dormId || '';
    const dm = dormId && dormId !== 'day' ? getDorm(dormId) : null;
    const isDay = dormId === 'day' || (c.className || '').includes('ไป-กลับ');
    const houseBadge = isDay
      ? `<span class="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5E7275]"><i data-lucide="backpack" class="w-3 h-3 text-[#3F8897]"></i><span>ไป-กลับ</span></span>`
      : dm
        ? `<span class="inline-flex items-center gap-1 text-[11px] font-semibold text-ink"><i data-lucide="home" class="w-3 h-3" style="color:${dm.main};"></i><span>${esc(dm.short)}</span></span>`
        : '';
    const weightVal = st.weight || c.weight || '';
    return { st, dormId, dm, houseBadge, weightVal };
  },

  /* ========================================================================
   * แท็บ 2 (หน้าหลัก): เรือนพยาบาล
   * ======================================================================== */
  render(root) {
    if (this.tab === 'screening') this.renderScreeningTab(root);
    else if (this.tab === 'pathogen') this.renderPathogenTab(root);
    else if (this.tab === 'history') this.renderHistoryTab(root);
    else if (this.tab === 'stats') this.renderStatsTab(root);
    else this.renderInfirmaryTab(root);
  },

  filterGlobalInfirmaryDom(qVal) {
    this.infirmarySearch = qVal;
    const q = qVal.trim().toLowerCase();
    const resBox = document.getElementById('nurseGlobalSearchResults');
    const secWrap = document.getElementById('nurseStatusSectionsWrap');
    if (!resBox || !secWrap) return;

    if (!q) {
      resBox.classList.add('hidden');
      resBox.innerHTML = '';
      secWrap.classList.remove('hidden');
      return;
    }

    const symMaster = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;
    const matched = this.cases.filter(c => {
      const hay = `${c.nickname || ''} ${c.studentNameNoTitle || ''} ${c.studentName || ''} ${c.className || ''} ${c.symptoms || ''} ${c.service || ''} ${c.note || ''} ${c.status || ''}`.toLowerCase();
      return hay.includes(q);
    });

    secWrap.classList.add('hidden');
    resBox.classList.remove('hidden');
    resBox.innerHTML = `
      <div class="px-4 py-2.5 bg-[#EBF1F6] flex items-center justify-between gap-2">
        <span class="font-bold text-sm text-ink tnums">ผลการค้นหา (${matched.length} เคส)</span>
        <button type="button" onclick="window.ROLE_NURSE.clearGlobalSearch()" class="text-xs font-semibold text-[#3F8897]">ล้างคำค้นหา</button>
      </div>
      <div class="divide-y divide-line/60 bg-white">
        ${matched.map(c => this.renderCaseCardHTML(c, symMaster, '', true)).join('') || '<div class="p-5 text-center text-muted">ไม่พบเคสที่ตรงกับคำค้นหา</div>'}
      </div>
    `;
    if (window.lucide) lucide.createIcons();
  },

  clearGlobalSearch() {
    this.infirmarySearch = '';
    const inp = document.getElementById('nurseGlobalSearchInp');
    if (inp) inp.value = '';
    this.filterGlobalInfirmaryDom('');
  },

  filterGroupDom(statusKey, qVal) {
    this.groupSearchMap[statusKey] = qVal;
    const q = qVal.trim().toLowerCase();
    const box = document.getElementById(`groupCards_${encodeURIComponent(statusKey)}`);
    if (!box) return;
    box.querySelectorAll('[data-case-card]').forEach(el => {
      const hay = el.getAttribute('data-hay') || '';
      el.style.display = (!q || hay.includes(q)) ? '' : 'none';
    });
  },

  toggleGroupSearch(statusKey) {
    if (this.groupSearchMap[statusKey] === undefined) {
      this.groupSearchMap[statusKey] = '';
      if (CLOSED_STATUSES.includes(statusKey)) this.closedOpenMap[statusKey] = true;
    } else {
      delete this.groupSearchMap[statusKey];
    }
    this.app.render();
    if (this.groupSearchMap[statusKey] !== undefined) {
      const inp = document.getElementById(`grpSearchInp_${encodeURIComponent(statusKey)}`);
      if (inp) inp.focus();
    }
  },

  getCaseActionButtonsHTML(c) {
    if (this.isReadOnly()) return '';
    const st = normalizeCaseStatus(c.status);
    if (CLOSED_STATUSES.includes(st)) return '';

    const btns = [];
    const addBtn = (nextStatus, label, primary = false) => {
      btns.push(`
        <button type="button" onclick="window.ROLE_NURSE.transitionCaseStatus('${esc(c.id)}','${nextStatus}')" class="h-9 px-3 rounded-2xl text-xs font-bold transition active:scale-[0.98] ${primary ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}">${label}</button>
      `);
    };

    if (st === 'รอตรวจ') {
      addBtn('พักสังเกตอาการ', 'พักสังเกตอาการ', true);
      addBtn('รอกลับห้อง/หอ', 'รอกลับห้อง/หอ', false);
      addBtn('รอส่งต่อ รพ.', 'รอส่งต่อ รพ.', false);
    } else if (st === 'พักสังเกตอาการ') {
      addBtn('รอกลับห้อง/หอ', 'รอกลับห้อง/หอ', true);
      addBtn('รอส่งต่อบ้าน', 'รอส่งต่อบ้าน', false);
      addBtn('รอส่งต่อ รพ.', 'รอส่งต่อ รพ.', false);
    } else if (st === 'รอส่งต่อ รพ.') {
      addBtn('รอกลับห้อง/หอ', 'รอกลับห้อง/หอ', true);
      addBtn('ผู้ปกครองรับกลับแล้ว', 'ผู้ปกครองรับกลับแล้ว', false);
    } else if (st === 'รอกลับห้อง/หอ') {
      addBtn('ครูรับกลับแล้ว', 'ครูรับกลับแล้ว', true);
    } else if (st === 'รอส่งต่อบ้าน') {
      addBtn('ผู้ปกครองรับกลับแล้ว', 'ผู้ปกครองรับกลับแล้ว', true);
    }

    return btns.length ? `<div class="flex flex-wrap gap-1.5 pt-1">${btns.join('')}</div>` : '';
  },

  renderStatusGroupCardHTML(g, list, symMaster, collapsible = false) {
    const gKeyEnc = encodeURIComponent(g.key);
    const gQ = (this.groupSearchMap[g.key] || '').trim().toLowerCase();
    const showGrpSearch = this.groupSearchMap[g.key] !== undefined;
    const isExpanded = !collapsible || this.dashFilter === 'รับกลับแล้ว' || Boolean(this.closedOpenMap[g.key]) || showGrpSearch;

    return `
      <section class="soft-card overflow-hidden">
        <div class="px-3.5 py-2.5 flex items-center justify-between gap-2" style="background:${g.barBg};color:${g.barText};">
          <div class="flex items-center gap-2 min-w-0 flex-1 ${collapsible ? 'cursor-pointer' : ''}" ${collapsible ? `onclick="window.ROLE_NURSE.closedOpenMap['${esc(g.key)}']=!window.ROLE_NURSE.closedOpenMap['${esc(g.key)}'];window.APP.render();"` : ''}>
            <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${g.dot};"></span>
            <h3 class="font-bold text-sm shrink-0">${g.label}</h3>
            <span class="px-2 py-0.5 rounded-full bg-white/75 text-xs font-bold tnums shrink-0">${list.length}</span>
            ${showGrpSearch ? `
              <input id="grpSearchInp_${gKeyEnc}" type="search" value="${esc(this.groupSearchMap[g.key] || '')}" onclick="event.stopPropagation()" oninput="window.ROLE_NURSE.filterGroupDom('${esc(g.key)}',this.value)" placeholder="ค้นหาในกลุ่ม..." class="flex-1 min-w-0 h-7 bg-white/85 rounded-xl px-2.5 text-xs text-ink outline-none" />
            ` : ''}
          </div>
          <div class="flex items-center gap-0.5 shrink-0">
            <button type="button" onclick="window.ROLE_NURSE.toggleGroupSearch('${esc(g.key)}')" class="w-8 h-8 rounded-xl hover:bg-black/5 text-ink flex items-center justify-center" title="ค้นหาในกลุ่มนี้">
              <i data-lucide="${showGrpSearch ? 'x' : 'search'}" class="w-4 h-4"></i>
            </button>
            <button type="button" onclick="window.ROLE_NURSE.copyStatusGroupText('${esc(g.key)}')" class="w-8 h-8 rounded-xl hover:bg-black/5 text-ink flex items-center justify-center" title="คัดลอก">
              <i data-lucide="copy" class="w-4 h-4"></i>
            </button>
            <button type="button" onclick="window.ROLE_NURSE.downloadStatusGroupPng('${esc(g.key)}')" class="w-8 h-8 rounded-xl hover:bg-black/5 text-ink flex items-center justify-center" title="บันทึกภาพ">
              <i data-lucide="image" class="w-4 h-4"></i>
            </button>
            ${collapsible ? `
              <button type="button" onclick="window.ROLE_NURSE.closedOpenMap['${esc(g.key)}']=!window.ROLE_NURSE.closedOpenMap['${esc(g.key)}'];window.APP.render();" class="w-8 h-8 rounded-xl hover:bg-black/5 text-muted flex items-center justify-center">
                <i data-lucide="${isExpanded ? 'chevron-up' : 'chevron-down'}" class="w-4 h-4"></i>
              </button>
            ` : ''}
          </div>
        </div>

        ${isExpanded ? `
          <div id="groupCards_${gKeyEnc}" class="divide-y divide-line/60 bg-white">
            ${list.map(c => this.renderCaseCardHTML(c, symMaster, gQ)).join('') || `<div class="p-4 text-center text-muted">ไม่มีเคสในสถานะ${g.label}</div>`}
          </div>
        ` : ''}
      </section>
    `;
  },

  renderInfirmaryTab(root) {
    const locked = this.isReadOnly();
    if (this._loadingDaily) {
      root.innerHTML = `<div class="space-y-4 text-xs">${this.renderWeeklyStripHTML()}${renderSkeletonListHTML(3)}</div>`;
      return;
    }

    const symMaster = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;
    const careCases = this.cases.filter(c => Boolean((c.continuousCare || '').trim()) && !CLOSED_STATUSES.includes(c.status));
    const waitExamCnt = this.cases.filter(c => c.status === 'รอตรวจ').length;
    const obsCnt = this.cases.filter(c => c.status === 'พักสังเกตอาการ').length;
    const referCnt = this.cases.filter(c => ['รอส่งต่อบ้าน', 'รอส่งต่อ รพ.'].includes(c.status)).length;
    const closedCnt = this.cases.filter(c => CLOSED_STATUSES.includes(c.status)).length;
    const curMonthKey = this.dateISO.slice(0, 7);
    const curMonthDoc = this.monthlyStatsCache[curMonthKey] || this.monthlyStatsDoc;
    const monthTotal = curMonthDoc?.totalVisits ?? curMonthDoc?.totalCases ?? this.cases.length;

    const globalQ = (this.infirmarySearch || '').trim().toLowerCase();
    const filteredAll = this.cases.filter(c => {
      if (this.dashFilter === 'care') return Boolean((c.continuousCare || '').trim()) && !CLOSED_STATUSES.includes(c.status);
      if (this.dashFilter === 'ส่งต่อ') return ['รอส่งต่อบ้าน', 'รอส่งต่อ รพ.'].includes(c.status);
      if (this.dashFilter === 'รับกลับแล้ว') return CLOSED_STATUSES.includes(c.status);
      if (this.dashFilter !== 'all') return c.status === this.dashFilter;
      return true;
    });

    const dashCards = [
      { key: 'care', label: 'เฝ้าระวัง', cnt: careCases.length, bg: '#EDE6FA', fg: '#5B21B6' },
      { key: 'รอตรวจ', label: 'รอตรวจ', cnt: waitExamCnt, bg: '#EAF5D3', fg: '#203A3C' },
      { key: 'พักสังเกตอาการ', label: 'สังเกต', cnt: obsCnt, bg: '#FEF0C3', fg: '#203A3C' },
      { key: 'ส่งต่อ', label: 'ส่งต่อ', cnt: referCnt, bg: '#FFE4E8', fg: '#9F1239' },
      { key: 'รับกลับแล้ว', label: 'รับกลับแล้ว', cnt: closedCnt, bg: '#EBF1F6', fg: '#203A3C' }
    ];

    const groupsToShow = this.dashFilter === 'รับกลับแล้ว'
      ? []
      : ACTIVE_STATUSES.filter(g => this.dashFilter === 'all' || this.dashFilter === g.key || (this.dashFilter === 'ส่งต่อ' && ['รอส่งต่อบ้าน', 'รอส่งต่อ รพ.'].includes(g.key)));
    const showClosedGroups = (this.dashFilter === 'all' || this.dashFilter === 'รับกลับแล้ว');

    root.innerHTML = `
      <div class="space-y-4 text-xs plp-fade-enter">
        <!-- แถบรับสมุดบัตร ปชช. 6 หอ ด้านบนสุด -->
        ${this.renderIdCardBookTopBarHTML()}
        ${this.renderWeeklyStripHTML()}
        ${locked ? renderReadOnlyBannerHTML(this.dateISO) : ''}

        <section class="soft-card plp-elevated p-4 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <div class="min-w-0">
              <div class="flex items-baseline gap-2">
                <span class="font-bold text-lg text-ink tnums">${this.cases.length} เคส</span>
                <span class="text-[11px] text-muted tnums">· ${formatThaiDate(this.dateISO)}</span>
              </div>
              <p class="text-[11px] text-muted tnums">สะสมเดือนนี้ ${monthTotal} เคส</p>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button type="button" onclick="window.ROLE_NURSE.syncTodayFromSheet()" ${this.syncingToday ? 'disabled' : ''} class="w-9 h-9 rounded-2xl bg-[#EBF1F6] text-ink flex items-center justify-center active:scale-95 transition" title="ดึงข้อมูลจากชีต">
                <i data-lucide="refresh-cw" class="w-4 h-4 ${this.syncingToday ? 'animate-spin' : ''}"></i>
              </button>
              <button type="button" onclick="window.ROLE_NURSE.infirmarySearchOpen=!window.ROLE_NURSE.infirmarySearchOpen;if(!window.ROLE_NURSE.infirmarySearchOpen)window.ROLE_NURSE.infirmarySearch='';window.APP.render();setTimeout(()=>document.getElementById('nurseGlobalSearchInp')?.focus(),40);" class="w-9 h-9 rounded-2xl ${this.infirmarySearchOpen ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'} flex items-center justify-center active:scale-95 transition" title="ค้นหาทั้งหมด">
                <i data-lucide="search" class="w-4 h-4"></i>
              </button>
              ${!locked ? `
                <button type="button" onclick="window.ROLE_NURSE.openCaseSheet(null)" class="h-9 px-3.5 rounded-2xl bg-[#203A3C] text-white font-bold text-xs flex items-center gap-1 active:scale-95 transition">
                  <i data-lucide="plus" class="w-4 h-4"></i> <span>เปิดเคส</span>
                </button>
              ` : ''}
            </div>
          </div>

          ${this.infirmarySearchOpen ? `
            <div class="relative">
              <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2"></i>
              <input id="nurseGlobalSearchInp" type="search" value="${esc(this.infirmarySearch)}" oninput="window.ROLE_NURSE.filterGlobalInfirmaryDom(this.value)" placeholder="ค้นหาชื่อเล่น ชื่อจริง ห้อง หรืออาการ..." class="w-full h-10 bg-[#EBF1F6] rounded-2xl pl-9 pr-3 text-xs text-ink outline-none" />
            </div>
          ` : ''}

          <div class="grid grid-cols-5 gap-1 text-center tnums">
            ${dashCards.map(dc => {
              const on = this.dashFilter === dc.key;
              return `
                <button type="button" onclick="window.ROLE_NURSE.dashFilter=window.ROLE_NURSE.dashFilter==='${dc.key}'?'all':'${dc.key}';window.APP.render();" class="py-2 px-1 rounded-2xl transition ${on ? 'ring-2 ring-[#203A3C]' : ''}" style="background:${dc.bg};color:${dc.fg};">
                  <p class="font-bold text-sm leading-none">${dc.cnt}</p>
                  <p class="text-[10px] font-semibold mt-1 truncate">${dc.label}</p>
                </button>
              `;
            }).join('')}
          </div>
        </section>

        <section id="nurseGlobalSearchResults" class="soft-card overflow-hidden hidden"></section>

        <div id="nurseStatusSectionsWrap" class="space-y-4">
          ${careCases.length ? `
            <section class="soft-card plp-elevated overflow-hidden">
              <div class="px-4 py-2.5 bg-[#EDE6FA] flex items-center justify-between gap-2">
                <div class="flex items-center gap-2 min-w-0">
                  <span class="w-2.5 h-2.5 rounded-full bg-[#7C3AED] shrink-0"></span>
                  <h2 class="font-bold text-sm text-ink truncate tnums">ดูแลต่อเนื่อง / เฝ้าระวัง (${careCases.length})</h2>
                </div>
                <div class="flex items-center gap-1 shrink-0">
                  <button type="button" onclick="window.ROLE_NURSE.copyCareListText()" class="w-8 h-8 rounded-xl hover:bg-black/5 text-ink flex items-center justify-center" title="คัดลอก">
                    <i data-lucide="copy" class="w-4 h-4"></i>
                  </button>
                  <button type="button" onclick="window.ROLE_NURSE.downloadCareListPng()" class="w-8 h-8 rounded-xl hover:bg-black/5 text-ink flex items-center justify-center" title="บันทึกภาพ">
                    <i data-lucide="image" class="w-4 h-4"></i>
                  </button>
                </div>
              </div>
              <div class="divide-y divide-line/60 bg-white">
                ${careCases.map(c => {
                  const { st, houseBadge } = this.getStudentMetaForCase(c);
                  return `
                    <div class="p-3.5 flex items-center gap-2.5">
                      ${avatarHTML(st, 'sm')}
                      <div class="min-w-0">
                        <div class="flex items-center gap-1.5 flex-wrap">
                          <span class="plp-t-card truncate">${formatStudentNameHTML(st)}</span>
                          ${houseBadge}
                        </div>
                        <p class="text-rose-700 font-semibold mt-0.5">${esc(c.continuousCare)}</p>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            </section>
          ` : ''}

          ${groupsToShow.map(g => this.renderStatusGroupCardHTML(g, filteredAll.filter(c => c.status === g.key), symMaster, false)).join('')}

          ${showClosedGroups ? CLOSED_STATUS_META.map(g => {
            const list = filteredAll.filter(c => c.status === g.key);
            if (!list.length && this.dashFilter !== 'รับกลับแล้ว') return '';
            return this.renderStatusGroupCardHTML(g, list, symMaster, true);
          }).join('') : ''}
        </div>
      </div>
    `;

    if (globalQ) this.filterGlobalInfirmaryDom(this.infirmarySearch);
  },

  renderCaseCardHTML(c, symMaster, localQ = '', showStatusBadge = false) {
    const locked = this.isReadOnly();
    const { st, houseBadge } = this.getStudentMetaForCase(c);
    const syms = parseKnownMultiSelect(c.symptoms, symMaster);
    const careList = parseKnownMultiSelect(c.careActions || c.referral, CARE_OPTIONS);
    const pathogenTxt = c.pathogen || c.atkText || '';
    const hay = `${st.nickname || ''} ${st.fullNameNoTitle || ''} ${st.fullName || ''} ${c.className || ''} ${c.symptoms || ''} ${c.service || ''}`.toLowerCase();
    const hide = (localQ && !hay.includes(localQ)) ? 'style="display:none;"' : '';

    return `
      <article data-case-card data-hay="${esc(hay)}" ${hide} class="p-4 space-y-2">
        <div class="flex items-start justify-between gap-2">
          <button type="button" onclick="window.ROLE_NURSE.openStudentProfileSheet('${esc(c.studentId || '')}','${esc(c.id)}')" class="flex items-center gap-2.5 min-w-0 text-left">
            ${avatarHTML(st, 'sm')}
            <div class="min-w-0">
              <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
              <div class="flex items-center gap-1.5 flex-wrap mt-0.5">${houseBadge}</div>
            </div>
          </button>

          <div class="flex items-center gap-1.5 shrink-0">
            ${!locked ? `<button type="button" onclick="window.ROLE_NURSE.openCaseSheet('${esc(c.id)}')" class="h-8 px-3 rounded-xl bg-[#EBF1F6] text-ink font-semibold text-xs">แก้ไข</button>` : ''}
            <button type="button" onclick="window.ROLE_NURSE.openCaseMoreSheet('${esc(c.id)}')" class="w-8 h-8 rounded-xl bg-[#EBF1F6] text-ink flex items-center justify-center" title="เพิ่มเติม">
              <i data-lucide="more-horizontal" class="w-4 h-4"></i>
            </button>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted tnums">
          ${showStatusBadge ? `<span class="plp-badge plp-badge-neutral">${esc(c.status || '-')}</span>` : ''}
          <span>${esc(c.time || '-')} น.${c.closedTime ? ` – ${esc(c.closedTime)} น.` : ''}</span>
          ${(c.referrer || c.sender) ? `<span>· ผู้ส่งต่อ: ${esc(c.referrer || c.sender)}</span>` : ''}
          ${c.temp ? `<span class="text-rose-700 font-semibold">· ${esc(c.temp)}°C</span>` : ''}
          ${(c._syncPending || c.sheetSyncStatus === 'FAILED') ? '<span class="text-amber-700 font-semibold">· รอส่งชีต</span>' : ''}
        </div>

        ${syms.length ? `<p class="text-[13.5px] font-bold text-ink leading-snug">${esc(syms.join(' · '))}</p>` : ''}
        ${c.service ? `<p class="text-[13px] text-ink/90 whitespace-pre-line leading-relaxed">การดูแล: ${esc(c.service)}</p>` : ''}
        ${pathogenTxt ? `<p class="text-[13px] font-bold text-rose-700">โรค/ATK: ${esc(pathogenTxt)}</p>` : ''}
        ${careList.length ? `<p class="text-[12px] text-[#3F8897] font-semibold">การดูแลและส่งต่อ: ${esc(careList.join(' · '))}</p>` : ''}
        ${c.hospital ? `<p class="text-[12px] text-muted">สถานพยาบาล: ${esc(c.hospital)}${c.referralReason ? ` (${esc(c.referralReason)})` : ''}</p>` : ''}
        ${c.continuousCare ? `<p class="text-[13px] font-semibold text-rose-700">เฝ้าระวัง: ${esc(c.continuousCare)}</p>` : ''}
        ${c.note ? `<p class="text-[12.5px] text-muted whitespace-pre-line">หมายเหตุ: ${esc(c.note)}</p>` : ''}

        ${this.getCaseActionButtonsHTML(c)}
      </article>
    `;
  },

  formatStatusTimeline(logs = []) {
    if (!Array.isArray(logs) || !logs.length) return '';
    return logs.map(l => `${l.time || '-'} ${l.status || '-'}`).join(' → ');
  },

  openCaseTimelineSheet(caseId) {
    const c = this.cases.find(x => x.id === caseId);
    if (!c) return;
    const { st } = this.getStudentMetaForCase(c);
    const logs = Array.isArray(c.statusLogs) && c.statusLogs.length
      ? c.statusLogs
      : [{ status: normalizeCaseStatus(c.status), time: c.time || '-', by: c.updatedBy || 'พยาบาล' }];

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="plp-t-section text-ink truncate">ไทม์ไลน์สถานะ · ${esc(st.nickname)}</h3>
          <p class="text-xs text-muted truncate">${formatStudentNameHTML(st)}</p>
        </div>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3 overflow-y-auto flex-1 text-xs sheet-safe-pb">
        <div class="relative pl-5 space-y-4 before:content-[''] before:absolute before:left-[7px] before:top-2 before:bottom-2 before:w-0.5 before:bg-line">
          ${logs.map((l, idx) => {
            const isLast = idx === logs.length - 1;
            return `
              <div class="relative">
                <span class="absolute -left-5 top-1 w-3.5 h-3.5 rounded-full border-2 border-white ${isLast ? 'bg-[#3F8897]' : 'bg-slate-400'}"></span>
                <div class="p-3 rounded-2xl ${isLast ? 'bg-[#E6F1F4]/70' : 'bg-[#F2F7FD]'} space-y-0.5">
                  <div class="flex items-center justify-between gap-2">
                    <b class="text-sm text-ink">${esc(l.status || '-')}</b>
                    <span class="font-bold text-xs text-[#3F8897] tnums">${esc(l.time || '-')} น.</span>
                  </div>
                  <p class="text-[11px] text-muted">ผู้บันทึก: ${esc(l.by || '-')}</p>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `, false, false, false);
  },

  openCaseMoreSheet(caseId) {
    const c = this.cases.find(x => x.id === caseId);
    if (!c) return;
    const locked = this.isReadOnly();
    const { st } = this.getStudentMetaForCase(c);
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="plp-t-section truncate">${formatStudentNameHTML(st)}</h3>
          <p class="text-xs text-muted">${esc(c.status || '')}</p>
        </div>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-2 text-xs sheet-safe-pb">
        <button type="button" onclick="APP.closeSheet(true);window.ROLE_NURSE.openCaseTimelineSheet('${esc(c.id)}');" class="w-full h-11 px-4 rounded-2xl bg-[#E6F1F4] text-[#203A3C] font-bold flex items-center justify-between">
          <span>ดูไทม์ไลน์การเปลี่ยนสถานะ</span><i data-lucide="clock" class="w-4 h-4 text-[#3F8897]"></i>
        </button>
        <button type="button" onclick="APP.closeSheet(true);window.ROLE_NURSE.openStudentHistoryById('${esc(c.studentId || '')}');" class="w-full h-11 px-4 rounded-2xl bg-[#F2F7FD] text-ink font-semibold flex items-center justify-between">
          <span>ประวัติเจ็บป่วยย้อนหลัง</span><i data-lucide="chevron-right" class="w-4 h-4 text-muted"></i>
        </button>
        <button type="button" onclick="APP.closeSheet(true);window.ROLE_NURSE.openEmergencyById('${esc(c.studentId || '')}');" class="w-full h-11 px-4 rounded-2xl bg-rose-50 text-rose-800 font-semibold flex items-center justify-between">
          <span>การ์ดฉุกเฉินส่ง รพ.</span><i data-lucide="chevron-right" class="w-4 h-4 text-rose-700"></i>
        </button>
        ${(c._syncPending || c.sheetSyncStatus === 'FAILED') ? `
          <button type="button" onclick="APP.closeSheet(true);window.ROLE_NURSE.retrySyncCase('${esc(c.id)}');" class="w-full h-11 px-4 rounded-2xl bg-[#EBF1F6] text-ink font-semibold flex items-center justify-between">
            <span>ส่งลงตารางซ้ำ</span><i data-lucide="refresh-cw" class="w-4 h-4 text-muted"></i>
          </button>
        ` : ''}
        ${!locked ? `
          <button type="button" onclick="APP.closeSheet(true);window.ROLE_NURSE.confirmDeleteCaseSheet('${esc(c.id)}');" class="w-full h-11 px-4 rounded-2xl bg-rose-50/70 text-rose-700 font-bold flex items-center justify-between mt-3">
            <span>ลบเคสนี้</span><i data-lucide="trash-2" class="w-4 h-4"></i>
          </button>
        ` : ''}
      </div>
    `, false, false, false);
  },

  confirmDeleteCaseSheet(caseId) {
    const c = this.cases.find(x => x.id === caseId);
    if (!c) return;
    const { st } = this.getStudentMetaForCase(c);
    this.app.openSheet(`
      <div class="p-5 space-y-4 sheet-safe-pb text-xs">
        <div class="space-y-1">
          <h3 class="plp-t-section text-rose-800">ยืนยันการลบเคสเรือนพยาบาล?</h3>
          <p class="text-sm text-ink">${formatStudentNameHTML(st)}</p>
          <p class="text-muted">การลบเคสจะลบออกจากระบบและชีต (ไม่สามารถกู้คืนได้)</p>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <button type="button" onclick="APP.closeSheet(true)" class="plp-btn plp-btn-secondary">ยกเลิก</button>
          <button type="button" onclick="APP.closeSheet(true);window.ROLE_NURSE.deleteCase('${esc(c.id)}');" class="plp-btn plp-btn-danger">ยืนยันลบเคส</button>
        </div>
      </div>
    `, false, false, false);
  },

  openStudentProfileSheet(sid, caseId = '') {
    const st = this.findStudentById(sid);
    if (!st) return this.isReadOnly() ? null : this.openCaseSheet(caseId || null);
    const locked = this.isReadOnly();
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="flex items-center gap-2.5 min-w-0">
          ${avatarHTML(st, 'sm')}
          <div class="min-w-0">
            <h3 class="plp-t-section truncate">${formatStudentNameHTML(st)}</h3>
            <p class="text-xs text-muted tnums">${st.isDayStudent ? 'ไป-กลับ' : `หอ${esc(st.dormShort || '-')}`}</p>
          </div>
        </div>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-2.5 text-xs sheet-safe-pb">
        <div class="grid grid-cols-3 gap-2">
          <button type="button" onclick="APP.closeSheet(true);window.ROLE_NURSE.openStudentHistoryById('${esc(st.id)}');" class="h-11 rounded-2xl bg-[#F2F7FD] text-ink font-bold flex items-center justify-center gap-1 text-[11px]">
            <i data-lucide="history" class="w-3.5 h-3.5 text-[#3F8897]"></i> ประวัติ
          </button>
          <button type="button" onclick="APP.closeSheet(true);window.ROLE_NURSE.openAppointmentSheet('${esc(st.id)}');" class="h-11 rounded-2xl bg-[#EBF1F6] text-[#203A3C] font-bold flex items-center justify-center gap-1 text-[11px]">
            <i data-lucide="calendar" class="w-3.5 h-3.5 text-[#3F8897]"></i> วันนัดแพทย์
          </button>
          <button type="button" onclick="APP.closeSheet(true);window.ROLE_NURSE.openEmergencyById('${esc(st.id)}');" class="h-11 rounded-2xl bg-[#DC2626] text-white font-bold flex items-center justify-center gap-1 text-[11px]">
            <i data-lucide="ambulance" class="w-3.5 h-3.5"></i> ฉุกเฉิน
          </button>
        </div>
        ${caseId && !locked ? `
          <button type="button" onclick="APP.closeSheet(true);window.ROLE_NURSE.openCaseSheet('${esc(caseId)}');" class="plp-btn plp-btn-primary w-full">แก้ไขรายละเอียดเคสนี้</button>
        ` : ''}
      </div>
    `, false, false, false);
  },

  async openEmergencyById(sid) {
    const st = this.findStudentById(sid);
    if (!st) return this.app.toast('ไม่พบข้อมูลนักเรียนค่ะ', 'error');
    const medDoc = st.dormId ? await FB.getDocOnce(['studentMedical', st.dormId]).catch(() => null) : null;
    openEmergencyCardSheet(this.app, st, medDoc?.items?.[sid] || {});
  },

  async openAppointmentSheet(sid) {
    await this.ensureAllStudentsLoaded();
    const st = this.findStudentById(sid);
    if (!st) return this.app.toast('ไม่พบข้อมูลนักเรียนค่ะ', 'error');
    let cur = {};
    if (st.dormId && st.dormId !== 'day') {
      const ds = await FB.getDocOnce(['dormCurrentStatus', st.dormId]).catch(() => null);
      cur = ds?.appointments?.[sid] || {};
    }
    this.apptDraft = {
      sid,
      dormId: st.dormId || 'day',
      date: cur.date || todayISO(),
      doctor: cur.doctor || '',
      hospital: cur.hospital || (this.app.getCfg().hospitals?.[0] || '')
    };
    this.renderAppointmentSheet(st);
  },

  pickNurseApptDate() {
    openThaiDatePicker({
      value: this.apptDraft?.date || todayISO(),
      title: 'วันที่นัดพบแพทย์',
      onSelect: (iso) => {
        if (!this.apptDraft) return;
        this.apptDraft.date = iso;
        const lbl = document.getElementById('nurseApptDateLbl');
        if (lbl) lbl.textContent = formatThaiDateBE(iso);
        this.app.sheetDirty = true;
      }
    });
  },

  setApptQuickMonths(m) {
    if (!this.apptDraft) return;
    this.apptDraft.date = addMonthsISO(todayISO(), m);
    const lbl = document.getElementById('nurseApptDateLbl');
    if (lbl) lbl.textContent = formatThaiDateBE(this.apptDraft.date);
    this.app.sheetDirty = true;
  },

  renderAppointmentSheet(st) {
    const d = this.apptDraft;
    const hospitals = this.app.getCfg().hospitals || [];
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="plp-t-section text-[#203A3C] truncate">อัปเดตวันนัดพบแพทย์</h3>
          <p class="text-xs text-muted truncate">${formatStudentNameHTML(st)}</p>
        </div>
        <button type="button" onclick="APP.requestCloseSheet()" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-4 overflow-y-auto flex-1 text-xs">
        <div class="space-y-1.5">
          <label class="plp-label">1. วันที่นัดพบแพทย์</label>
          <div class="grid grid-cols-4 gap-1.5">
            ${[1, 2, 3, 6].map(m => `<button type="button" onclick="window.ROLE_NURSE.setApptQuickMonths(${m})" class="h-8 rounded-full bg-[#EBF1F6] text-[#203A3C] font-bold text-[11px] active:scale-95 transition">+${m} เดือน</button>`).join('')}
          </div>
          <button type="button" onclick="window.ROLE_NURSE.pickNurseApptDate()" class="plp-picker-btn w-full tnums">
            <span id="nurseApptDateLbl">${formatThaiDateBE(d.date)}</span>
            <i data-lucide="calendar" class="w-4 h-4 text-[#3F8897]"></i>
          </button>
        </div>
        <div class="space-y-1.5">
          <label class="plp-label">2. แพทย์ / คลินิกที่พบ</label>
          <div class="flex flex-wrap gap-1.5">
            ${DOCTOR_SPECS.map(sp => `<button type="button" onclick="window.ROLE_NURSE.apptDraft.doctor='${sp}';const inp=document.getElementById('nurseApptDocInp');if(inp)inp.value='${sp}';window.APP.sheetDirty=true;" class="px-2.5 py-1.5 rounded-full font-semibold ${d.doctor===sp?'bg-[#203A3C] text-white':'bg-[#EBF1F6] text-ink'}">${sp}</button>`).join('')}
          </div>
          <input id="nurseApptDocInp" type="text" value="${esc(d.doctor)}" oninput="window.ROLE_NURSE.apptDraft.doctor=this.value;" placeholder="ระบุแพทย์/คลินิก..." class="plp-input" />
        </div>
        <div class="plp-field">
          <label class="plp-label">3. โรงพยาบาล (เลือกหรือพิมพ์ชื่อใหม่ได้)</label>
          <input type="text" list="nurseApptHospDatalist" value="${esc(d.hospital)}" oninput="window.ROLE_NURSE.apptDraft.hospital=this.value;" placeholder="เลือกหรือพิมพ์ชื่อโรงพยาบาล..." class="plp-input font-semibold" />
          <datalist id="nurseApptHospDatalist">
            ${hospitals.map(h => `<option value="${esc(h)}"></option>`).join('')}
          </datalist>
        </div>
      </div>
      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb">
        <button type="button" onclick="window.ROLE_NURSE.saveAppointment(this)" class="plp-btn plp-btn-primary w-full">บันทึกวันนัดพบแพทย์</button>
      </div>
    `, true, false, true);
  },

  async saveAppointment(btnEl) {
    const d = this.apptDraft;
    if (!d.date || !d.doctor.trim()) {
      const inp = document.getElementById('nurseApptDocInp');
      if (window.PLP?.setFieldError && inp) window.PLP.setFieldError(inp, 'กรุณาระบุชื่อแพทย์หรือคลินิกที่นัดพบค่ะ');
      else this.app.toast('กรุณาเลือกวันที่และระบุแพทย์ที่พบค่ะ', 'error');
      return;
    }
    const run = async () => {
      const st = this.findStudentById(d.sid);
      const hospName = (d.hospital || '').trim();
      if (hospName) {
        const curHosp = this.app.getCfg().hospitals || [];
        if (!curHosp.includes(hospName)) {
          await FB.saveDocMerge(['config', 'main'], { hospitals: [...curHosp, hospName] }).catch(() => {});
        }
      }
      const apptText = `${formatThaiDate(d.date)} · ${d.doctor.trim()} · ${hospName || '-'}`;

      if (d.dormId && d.dormId !== 'day') {
        await FB.saveDocMerge(['dormCurrentStatus', d.dormId], {
          appointments: {
            [d.sid]: { date: d.date, doctor: d.doctor.trim(), hospital: d.hospital || '-', text: apptText, updatedAt: todayISO() }
          }
        }).catch(() => {});
      }
      await FB.saveDocMerge(['studentMedical', d.dormId || 'day'], {
        items: { [d.sid]: { appointment: apptText } }
      }).catch(() => {});

      const sheetRes = await FB.updateStudentAppointmentToSheet(d.sid, apptText);
      await FB.logAudit(`อัปเดตวันนัดพบแพทย์ (พยาบาล): ${st?.nickname || d.sid} (${apptText})`);
      this.app.closeSheet(true);
      this.app.toast(sheetRes?.sheetOk ? 'บันทึกวันนัดและลงชีตเรียบร้อยแล้วค่ะ' : 'บันทึกวันนัดเรียบร้อยแล้วค่ะ', 'success');
    };
    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังบันทึก...');
    else await run();
  },

  async openStudentHistoryById(sid) {
    if (!sid) return;
    this.tab = 'history';
    this.historySelectedSid = sid;
    this.app.render();
    await this.loadHistoryForStudent(sid);
  },

  computeSuggestedCareActions(d, prevStatus = '') {
    const set = new Set(Array.isArray(d.careActions) ? d.careActions : []);
    const st = d.status || '';
    const hhmm = d.time || nowHHMM();
    const isNightOrHoliday = hhmm < '08:00' || hhmm >= '16:30' || isHolidayOrWeekend(this.dateISO, this.app?.getCfg()?.holidays);

    if (st === 'พักสังเกตอาการ') {
      set.add('นอนเรือนพยาบาล');
      set.delete('ไป-กลับเรือนพยาบาล');
    } else if (st === 'รอกลับห้อง/หอ' || st === 'ครูรับกลับแล้ว') {
      if (!set.has('นอนเรือนพยาบาล') && prevStatus !== 'พักสังเกตอาการ') {
        set.add('ไป-กลับเรือนพยาบาล');
      }
    } else if (st === 'รอส่งต่อบ้าน' || st === 'ผู้ปกครองรับกลับแล้ว') {
      set.add('ส่งกลับบ้าน');
    } else if (st === 'รอส่งต่อ รพ.') {
      const hasRef = [...set].some(x => x.startsWith('ส่งต่อโรงพยาบาล'));
      if (!hasRef) set.add('ส่งต่อโรงพยาบาล (เจ็บป่วย)');
    }

    if (isNightOrHoliday) {
      set.add('ดูแลนอกเวลาราชการ (ยามวิกาล)');
    }
    return Array.from(set);
  },

  async refreshDormSummaryForDate(dateISO, dormId) {
    if (!dateISO || !dormId) return;
    try {
      const rows = await FB.getDocsQuery('infirmaryCases', [where('date', '==', dateISO), where('dormId', '==', dormId)]);
      let sick = 0, hospital = 0, fever = 0;
      const feverTh = Number(this.app?.getCfg()?.feverThreshold) || 37.5;
      (rows || []).forEach(v => {
        if (v.date !== dateISO || v.dormId !== dormId) return;
        const st = normalizeCaseStatus(v.status);
        if (!CLOSED_STATUSES.includes(st)) {
          if (st === 'รอส่งต่อ รพ.') hospital++;
          else sick++;
        }
        const t = parseFloat(v.temp);
        if (!isNaN(t) && t >= feverTh) fever++;
      });
      await FB.saveDocMerge(['dailySummary', dateISO], {
        date: dateISO,
        dorms: { [dormId]: { sick, hospital, fever } }
      });
    } catch (_) {}
  },

  async transitionCaseStatus(caseId, nextStatus) {
    if (this.isReadOnly()) return this.app.toast('ข้อมูลย้อนหลังถูกล็อกการแก้ไขแล้วค่ะ', 'error');
    const c = this.cases.find(x => x.id === caseId);
    if (!c) return;
    const prevStatus = c.status || 'รอตรวจ';
    const isClosing = CLOSED_STATUSES.includes(nextStatus);
    const closedTime = isClosing ? (c.closedTime || nowHHMM()) : (c.closedTime || '');
    const mergedDraft = { ...c, status: nextStatus, closedTime };
    const nextCare = this.computeSuggestedCareActions(mergedDraft, prevStatus);

    this.app.showSavingPill?.('กำลังอัปเดตสถานะ...');
    try {
      const actor = this.app.profile?.name || this.app.profile?.email || 'พยาบาล';
      const prevLogs = Array.isArray(c.statusLogs) && c.statusLogs.length
        ? [...c.statusLogs]
        : [{ status: prevStatus, time: c.time || nowHHMM(), by: c.updatedBy || actor }];
      const nextLogs = [...prevLogs, { status: nextStatus, time: nowHHMM(), by: actor }];
      const mergedPayload = {
        ...c,
        status: nextStatus,
        statusLogs: nextLogs,
        statusTimeline: this.formatStatusTimeline(nextLogs),
        careActions: nextCare,
        referral: nextCare,
        ...(isClosing ? { closedTime } : {})
      };
      delete mergedPayload.id;
      const res = await FB.saveInfirmaryCase(caseId, mergedPayload);
      this.refreshDormSummaryForDate(this.dateISO, c.dormId).catch(() => {});
      updateMonthlyRollupCase(this.dateISO, c.dormId, c.studentId, c.studentNameNoTitle, c.className, nextStatus, c.temp, Number(this.app.getCfg().feverThreshold) || 37.5).catch(() => {});
      this.app.toast(res?.sheetOk ? `เปลี่ยนสถานะเป็น "${nextStatus}" แล้วค่ะ` : `เปลี่ยนสถานะแล้ว (รอซิงก์ชีต)`, 'success');
    } catch (err) {
      this.app.toast(`เปลี่ยนสถานะไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.app.hideSavingPill?.();
    }
  },

  async retrySyncCase(caseId) {
    const c = this.cases.find(x => x.id === caseId);
    if (!c) return;
    this.app.showSavingPill?.('กำลังส่งข้อมูลลงชีต...');
    try {
      const payload = { ...c };
      delete payload.id;
      const res = await FB.saveInfirmaryCase(caseId, payload);
      if (res?.sheetOk) {
        await FB.updateDocPath(['infirmaryCases', caseId], { _syncPending: false }).catch(() => {});
        this.app.toast('ส่งข้อมูลลงตารางสำเร็จแล้วค่ะ', 'success');
      } else {
        this.app.toast(res?.error || 'ยังส่งลงชีตไม่สำเร็จค่ะ', 'error');
      }
    } catch (err) {
      this.app.toast(`ส่งซ้ำไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.app.hideSavingPill?.();
    }
  },

  async deleteCase(caseId) {
    if (this.isReadOnly()) return this.app.toast('ข้อมูลย้อนหลังถูกล็อกการลบแล้วค่ะ', 'error');
    const c = this.cases.find(x => x.id === caseId);
    if (!c) return;
    this.app.showSavingPill?.('กำลังลบเคส...');
    try {
      const res = await FB.deleteInfirmaryCase(c);
      const qItems = Array.isArray(this.nurseCallDoc?.items) ? this.nurseCallDoc.items : [];
      if (qItems.some(it => it.caseId === caseId)) {
        const nextItems = qItems.filter(it => it.caseId !== caseId);
        await FB.saveDocMerge(['nurseCalls', this.dateISO], { date: this.dateISO, items: nextItems }).catch(() => {});
      }
      this.refreshDormSummaryForDate(this.dateISO, c.dormId).catch(() => {});
      this.app.toast(`ลบเคสเรียบร้อย (${res?.sheetNote || ''})`, 'info');
    } catch (err) {
      this.app.toast(`ลบเคสไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.app.hideSavingPill?.();
    }
  },

  /* ========================================================================
   * หน้าต่างเปิดเคสใหม่ / แก้ไขเคส (ใช้รายชื่อโรคเฝ้าระวังคัสตอม + Time Picker)
   * ======================================================================== */
  async openCaseSheet(caseId = null) {
    if (this.isReadOnly()) return this.app.toast('ข้อมูลย้อนหลังถูกล็อกการแก้ไขแล้วค่ะ', 'error');
    await this.ensureAllStudentsLoaded();
    this.symptomFilter = '';
    this.showAllSymptoms = false;
    const symMaster = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;
    const surv = getSurveillanceConfig(this.app.getCfg());
    const allKnownDiseases = [...surv.atk, ...surv.symptom];

    if (caseId) {
      const ex = this.cases.find(x => x.id === caseId);
      if (!ex) return;
      const st = this.findStudentById(ex.studentId);
      const refRaw = ex.referrer || ex.sender || '';
      const refParts = String(refRaw).split(':');
      const refType = REFERRER_TYPES.includes(refParts[0]) ? refParts[0] : (refRaw ? 'ครู' : 'นักเรียน');
      const refName = refParts.length > 1 ? refParts.slice(1).join(':').trim() : (refType === 'ครู' ? refRaw : '');
      const existingPathogens = parseKnownMultiSelect(ex.pathogen || ex.atkText, allKnownDiseases);

      this.caseDraft = {
        id: ex.id,
        sheetRowKey: ex.sheetRowKey || '',
        date: ex.date || this.dateISO,
        time: ex.time || nowHHMM(),
        closedTime: ex.closedTime || '',
        studentId: ex.studentId || '',
        studentSearch: st ? formatStudentLabel(st, 'dropdown') : (ex.studentName || ex.studentNameNoTitle || ''),
        dormId: ex.dormId || st?.dormId || '',
        className: ex.className || st?.className || '',
        studentNameNoTitle: ex.studentNameNoTitle || st?.fullNameNoTitle || '',
        studentName: ex.studentName || st?.fullName || '',
        nickname: ex.nickname || st?.nickname || '',
        weight: ex.weight || st?.weight || '',
        temp: ex.temp || '',
        referrerType: refType,
        referrerName: refName,
        symptoms: parseKnownMultiSelect(ex.symptoms, symMaster),
        service: ex.service || '',
        status: normalizeCaseStatus(ex.status),
        careActions: parseKnownMultiSelect(ex.careActions || ex.referral, CARE_OPTIONS),
        hospital: ex.hospital || '',
        referralReason: ex.referralReason || 'เจ็บป่วย',
        pathogens: existingPathogens.filter(p => allKnownDiseases.includes(p)),
        otherPathogen: existingPathogens.filter(p => !allKnownDiseases.includes(p)).join(', '),
        continuousCare: ex.continuousCare || '',
        note: ex.note || ''
      };
    } else {
      const defTime = nowHHMM();
      const base = {
        id: '',
        sheetRowKey: '',
        date: this.dateISO,
        time: defTime,
        closedTime: '',
        studentId: '',
        studentSearch: '',
        dormId: '',
        className: '',
        studentNameNoTitle: '',
        studentName: '',
        nickname: '',
        weight: '',
        temp: '',
        referrerType: 'นักเรียน',
        referrerName: '',
        symptoms: [],
        service: '',
        status: '',
        careActions: [],
        hospital: '',
        referralReason: 'เจ็บป่วย',
        pathogens: [],
        otherPathogen: '',
        continuousCare: '',
        note: ''
      };
      base.careActions = this.computeSuggestedCareActions(base, '');
      this.caseDraft = base;
    }
    this.renderCaseSheet();
  },

  openCaseTimePicker() {
    if (!this.caseDraft) return;
    openThaiTimePicker({
      value: this.caseDraft.time || nowHHMM(),
      title: 'เวลาที่รับเคส',
      presets: ['ตอนนี้', '08:00', '12:00', '15:00', '20:00'],
      onSelect: (hhmm) => {
        this.caseDraft.time = hhmm;
        const lbl = document.getElementById('caseTimeValLbl');
        if (lbl) lbl.textContent = `${hhmm} น.`;
        this.app.sheetDirty = true;
      }
    });
  },

  shouldShowParacetamolHint(d) {
    const feverTh = Number(this.app.getCfg().feverThreshold) || 37.5;
    const t = parseFloat(d.temp);
    const hasHighTemp = !isNaN(t) && t >= feverTh;
    const hasFeverSym = (d.symptoms || []).some(s => s === 'ไข้' || s === 'ไข้ร่วมกับอาการระบบทางเดินหายใจ');
    return hasHighTemp || hasFeverSym;
  },

  updateParacetamolHintDom() {
    const col = document.getElementById('caseParaHintCollapse');
    const box = document.getElementById('caseParaHintBox');
    if (!col || !box || !this.caseDraft) return;
    const d = this.caseDraft;
    if (!this.shouldShowParacetamolHint(d)) {
      col.classList.remove('is-open');
      return;
    }
    const dose = calcParacetamolDose(d.weight);
    box.innerHTML = `
      <div class="p-3 rounded-2xl bg-rose-50/85 text-xs">
        <p class="font-bold text-rose-900">คำแนะนำขนาดยาพาราเซตามอล ${d.weight ? `(นน. ${esc(d.weight)} กก.)` : ''}</p>
        <p class="text-rose-800 mt-0.5">${esc(dose.primary || 'ยังไม่มีข้อมูลน้ำหนักตัว')}</p>
        ${dose.alt ? `<p class="text-[11px] text-rose-800/80">${esc(dose.alt)}</p>` : ''}
      </div>
    `;
    col.classList.add('is-open');
  },

  onCaseStudentSearchDom(val) {
    this.caseDraft.studentId = '';
    this.caseDraft.studentSearch = val;
    const listBox = document.getElementById('caseStuMatchList');
    const clearBtn = document.getElementById('caseStuClearBtn');
    if (clearBtn) clearBtn.classList.add('hidden');
    if (!listBox) return;
    const q = val.trim().toLowerCase();
    if (!q) {
      listBox.classList.add('hidden');
      listBox.innerHTML = '';
      return;
    }
    const matched = this.allStudentsIndex.filter(st => `${st.nickname} ${st.fullName} ${st.fullNameNoTitle} ${st.className} ${st.dormShort}`.toLowerCase().includes(q)).slice(0, 8);
    if (!matched.length) {
      listBox.classList.remove('hidden');
      listBox.innerHTML = `<div class="p-3 text-center text-xs text-rose-700 bg-rose-50/70 font-semibold">ไม่พบรายชื่อนักเรียนในระบบ — กรุณาแจ้งผู้ดูแลระบบเพื่อเพิ่มชื่อนักเรียนค่ะ</div>`;
      return;
    }
    listBox.classList.remove('hidden');
    listBox.innerHTML = matched.map(st => `
      <button type="button" onclick="window.ROLE_NURSE.selectCaseStudent('${esc(st.id)}')" class="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-white/70">
        <div class="flex items-center gap-2 min-w-0">
          ${avatarHTML(st, 'sm')}
          <div class="min-w-0">
            <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
            <p class="text-[11px] text-muted">${esc(st.dormShort || '-')}</p>
          </div>
        </div>
      </button>
    `).join('');
  },

  selectCaseStudent(sid) {
    const st = this.findStudentById(sid);
    if (!st) return;
    this.caseDraft.studentId = st.id;
    this.caseDraft.studentSearch = formatStudentLabel(st, 'dropdown');
    this.caseDraft.dormId = st.dormId || (st.isDayStudent ? 'day' : '');
    this.caseDraft.className = st.className || '';
    this.caseDraft.studentNameNoTitle = st.fullNameNoTitle || '';
    this.caseDraft.studentName = st.fullName || st.fullNameNoTitle || '';
    this.caseDraft.nickname = st.nickname || '';
    if (st.weight) this.caseDraft.weight = st.weight;

    const inp = document.getElementById('caseStuSearchInp');
    if (inp) {
      inp.value = this.caseDraft.studentSearch;
      window.PLP?.clearFieldError?.(inp);
    }
    const listBox = document.getElementById('caseStuMatchList');
    if (listBox) { listBox.classList.add('hidden'); listBox.innerHTML = ''; }
    const clearBtn = document.getElementById('caseStuClearBtn');
    if (clearBtn) clearBtn.classList.remove('hidden');
    this.app.sheetDirty = true;
    this.updateParacetamolHintDom();
  },

  clearCaseStudentDom() {
    this.caseDraft.studentId = '';
    this.caseDraft.studentSearch = '';
    this.caseDraft.weight = '';
    const inp = document.getElementById('caseStuSearchInp');
    if (inp) { inp.value = ''; inp.focus(); }
    const clearBtn = document.getElementById('caseStuClearBtn');
    if (clearBtn) clearBtn.classList.add('hidden');
    this.updateParacetamolHintDom();
  },

  setCaseReferrerTypeDom(rt) {
    this.caseDraft.referrerType = rt;
    document.querySelectorAll('[data-ref-type]').forEach(btn => {
      const on = btn.getAttribute('data-ref-type') === rt;
      btn.className = `h-9 rounded-2xl font-bold text-xs transition ${on ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}`;
    });
    const col = document.getElementById('caseTeacherRefCollapse');
    if (col) col.classList.toggle('is-open', rt === 'ครู');
    this.app.sheetDirty = true;
  },

  renderSymptomsChipsDom() {
    const box = document.getElementById('caseSymChipsWrap');
    const lbl = document.getElementById('caseSymCountLbl');
    const toggleBtn = document.getElementById('caseSymToggleBtn');
    if (!box) return;
    const d = this.caseDraft;
    const symMaster = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;
    const qSym = (this.symptomFilter || '').trim().toLowerCase();
    const visibleSymptoms = qSym
      ? symMaster.filter(s => s.toLowerCase().includes(qSym))
      : this.showAllSymptoms
        ? symMaster
        : [...new Set([...COMMON_SYMPTOMS_QUICK.filter(s => symMaster.includes(s)), ...d.symptoms])];

    if (lbl) lbl.textContent = `อาการ (${d.symptoms.length} ข้อ)`;
    if (toggleBtn) toggleBtn.textContent = this.showAllSymptoms ? 'ย่อรายการ' : `ดูทั้งหมด (${symMaster.length})`;

    box.innerHTML = visibleSymptoms.map(sym => {
      const on = d.symptoms.includes(sym);
      return `<button type="button" onclick="window.ROLE_NURSE.toggleCaseSymptomDom('${esc(sym)}')" class="px-2.5 py-1.5 rounded-full text-[11.5px] font-semibold transition ${on ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}">${on ? '✓ ' : ''}${esc(sym)}</button>`;
    }).join('');
  },

  toggleCaseSymptomDom(sym) {
    const arr = this.caseDraft.symptoms;
    const i = arr.indexOf(sym);
    if (i === -1) arr.push(sym);
    else arr.splice(i, 1);
    this.app.sheetDirty = true;
    this.renderSymptomsChipsDom();
    this.updateParacetamolHintDom();
  },

  setCaseStatusInSheetDom(nextSt) {
    const prevSt = this.caseDraft.status;
    this.caseDraft.status = nextSt;
    if (CLOSED_STATUSES.includes(nextSt) && !this.caseDraft.closedTime) {
      this.caseDraft.closedTime = nowHHMM();
    }
    this.caseDraft.careActions = this.computeSuggestedCareActions(this.caseDraft, prevSt);

    document.querySelectorAll('[data-case-status-btn]').forEach(btn => {
      const k = btn.getAttribute('data-case-status-btn');
      const on = k === nextSt;
      btn.classList.toggle('ring-2', on);
      btn.classList.toggle('ring-[#203A3C]', on);
      btn.classList.toggle('opacity-85', !on);
    });
    this.app.sheetDirty = true;
    this.renderCareChipsDom();
    this.updateHospitalBoxVisibilityDom();
  },

  renderCareChipsDom() {
    const box = document.getElementById('caseCareChipsWrap');
    if (!box) return;
    const d = this.caseDraft;
    box.innerHTML = CARE_OPTIONS.map(act => {
      const on = d.careActions.includes(act);
      return `<button type="button" onclick="window.ROLE_NURSE.toggleCaseCareActionDom('${esc(act)}')" class="px-2.5 py-1.5 rounded-full text-[11px] font-semibold transition ${on ? 'bg-[#3F8897] text-white' : 'bg-[#EBF1F6] text-ink'}">${on ? '✓ ' : ''}${esc(act)}</button>`;
    }).join('');
  },

  toggleCaseCareActionDom(act) {
    const arr = this.caseDraft.careActions;
    const i = arr.indexOf(act);
    if (i === -1) arr.push(act);
    else arr.splice(i, 1);
    this.app.sheetDirty = true;
    this.renderCareChipsDom();
    this.updateHospitalBoxVisibilityDom();
  },

  updateHospitalBoxVisibilityDom() {
    const col = document.getElementById('caseHospitalCollapse');
    if (!col) return;
    const d = this.caseDraft;
    const show = d.status === 'รอส่งต่อ รพ.' || d.careActions.some(x => x.startsWith('ส่งต่อโรงพยาบาล'));
    col.classList.toggle('is-open', show);
  },

  setCaseReferralReasonDom(rr) {
    this.caseDraft.referralReason = rr;
    document.querySelectorAll('[data-ref-reason]').forEach(btn => {
      const on = btn.getAttribute('data-ref-reason') === rr;
      btn.className = `h-8 rounded-full font-semibold text-[11px] ${on ? 'bg-[#203A3C] text-white' : 'bg-white text-ink'}`;
    });
    this.app.sheetDirty = true;
  },

  toggleCasePathogenDom(dis, btnEl) {
    const arr = this.caseDraft.pathogens;
    const i = arr.indexOf(dis);
    const nowOn = i === -1;
    if (nowOn) arr.push(dis);
    else arr.splice(i, 1);
    if (btnEl) {
      btnEl.className = `px-2.5 py-1.5 rounded-full text-[11px] font-semibold transition ${nowOn ? 'bg-[#DC2626] text-white' : 'bg-[#EBF1F6] text-ink'}`;
      btnEl.textContent = `${nowOn ? '✓ ' : ''}${dis}`;
    }
    this.app.sheetDirty = true;
  },

  renderCaseSheet() {
    const d = this.caseDraft;
    const symMaster = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;
    const hospitals = this.app.getCfg().hospitals || [];
    const surv = getSurveillanceConfig(this.app.getCfg());
    const showHospitalBox = d.status === 'รอส่งต่อ รพ.' || d.careActions.some(x => x.startsWith('ส่งต่อโรงพยาบาล'));

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <h3 class="plp-t-section text-ink">${d.id ? 'แก้ไขเคสเรือนพยาบาล' : 'เปิดเคสเรือนพยาบาล'}</h3>
        <button type="button" onclick="APP.requestCloseSheet()" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>

      <div class="p-4 space-y-4 overflow-y-auto flex-1 text-xs">
        <div class="grid grid-cols-2 gap-2.5">
          <div class="bg-[#F2F7FD] rounded-2xl p-2.5">
            <label class="text-[11px] text-muted block">เวลาที่รับเคส</label>
            <button type="button" onclick="window.ROLE_NURSE.openCaseTimePicker()" class="w-full text-left font-bold text-sm text-ink mt-0.5 flex items-center justify-between tnums">
              <span id="caseTimeValLbl">${esc(d.time)} น.</span>
              <i data-lucide="clock" class="w-3.5 h-3.5 text-[#3F8897]"></i>
            </button>
          </div>
          <div class="bg-[#F2F7FD] rounded-2xl p-2.5">
            <label class="text-[11px] text-muted block">อุณหภูมิ (°C)</label>
            <input type="number" step="0.1" min="34" max="43" inputmode="decimal" value="${esc(d.temp)}" oninput="window.ROLE_NURSE.caseDraft.temp=this.value;window.ROLE_NURSE.updateParacetamolHintDom();" placeholder="เช่น 36.5" class="w-full font-bold text-sm text-ink bg-transparent outline-none mt-0.5 tnums" />
          </div>
        </div>

        <div class="space-y-1.5">
          <div class="flex items-center justify-between">
            <label class="plp-label">นักเรียน <span class="text-rose-600">*</span></label>
            <button id="caseStuClearBtn" type="button" onclick="window.ROLE_NURSE.clearCaseStudentDom()" class="${d.studentId ? '' : 'hidden'} text-[11px] text-[#3F8897] font-semibold">เปลี่ยนคน</button>
          </div>
          <input id="caseStuSearchInp" type="text" value="${esc(d.studentSearch)}" oninput="window.ROLE_NURSE.onCaseStudentSearchDom(this.value)" placeholder="พิมพ์ค้นหาชื่อเล่น ชื่อจริง หรือห้อง..." class="plp-input" />
          <div id="caseStuMatchList" class="hidden bg-[#F2F7FD] rounded-2xl divide-y divide-line/60 overflow-hidden"></div>
        </div>

        <div id="caseParaHintCollapse" class="plp-collapse">
          <div id="caseParaHintBox"></div>
        </div>

        <div class="space-y-1.5">
          <label class="plp-label">ผู้ส่งต่อ</label>
          <div class="grid grid-cols-3 gap-1.5">
            ${REFERRER_TYPES.map(rt => {
              const on = d.referrerType === rt;
              return `<button type="button" data-ref-type="${rt}" onclick="window.ROLE_NURSE.setCaseReferrerTypeDom('${rt}')" class="h-9 rounded-2xl font-bold text-xs transition ${on ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}">${rt}</button>`;
            }).join('')}
          </div>
          <div id="caseTeacherRefCollapse" class="plp-collapse ${d.referrerType === 'ครู' ? 'is-open' : ''}">
            <div class="pt-1">
              <input id="caseTeacherRefInp" type="text" list="staffNameDatalist" value="${esc(d.referrerName)}" oninput="window.ROLE_NURSE.caseDraft.referrerName=this.value;" placeholder="พิมพ์ค้นหาชื่อครูผู้ส่งต่อ..." class="plp-input" />
            </div>
          </div>
        </div>

        <div class="space-y-1.5">
          <div class="flex items-center justify-between">
            <label id="caseSymCountLbl" class="plp-label">อาการ (${d.symptoms.length} ข้อ)</label>
            <button id="caseSymToggleBtn" type="button" onclick="window.ROLE_NURSE.showAllSymptoms=!window.ROLE_NURSE.showAllSymptoms;window.ROLE_NURSE.renderSymptomsChipsDom();" class="text-[11px] font-semibold text-[#3F8897]">
              ${this.showAllSymptoms ? 'ย่อรายการ' : `ดูทั้งหมด (${symMaster.length})`}
            </button>
          </div>
          <input type="search" data-no-dirty value="${esc(this.symptomFilter)}" oninput="window.ROLE_NURSE.symptomFilter=this.value;window.ROLE_NURSE.renderSymptomsChipsDom();" placeholder="ค้นหาอาการ..." class="w-full h-9 bg-[#EBF1F6] rounded-2xl px-3.5 text-xs text-ink outline-none" />
          <div id="caseSymChipsWrap" class="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto pt-0.5"></div>
        </div>

        <div class="plp-field">
          <label class="plp-label">การดูแล / รักษา</label>
          <textarea rows="3" oninput="window.ROLE_NURSE.caseDraft.service=this.value;" placeholder="เช่น ล้างแผล เช็ดตัวลดไข้ จ่ายยา... (กด Enter ขึ้นบรรทัดใหม่ได้)" class="plp-textarea resize-y">${esc(d.service)}</textarea>
        </div>

        <div class="space-y-1.5">
          <label class="plp-label">สถานะเคส <span class="text-rose-600">*</span></label>
          <div class="grid grid-cols-2 gap-1.5">
            ${ALL_STATUS_META.map(stCfg => {
              const on = d.status === stCfg.key;
              return `<button type="button" data-case-status-btn="${stCfg.key}" onclick="window.ROLE_NURSE.setCaseStatusInSheetDom('${stCfg.key}')" class="h-10 px-3 rounded-2xl font-bold text-xs flex items-center justify-start gap-2 transition ${on ? 'ring-2 ring-[#203A3C]' : 'opacity-85'}" style="background:${stCfg.barBg};color:${stCfg.barText};"><span class="w-2 h-2 rounded-full shrink-0" style="background:${stCfg.dot};"></span><span class="truncate">${stCfg.label}</span></button>`;
            }).join('')}
          </div>
        </div>

        <div class="space-y-1.5">
          <label class="plp-label">การดูแลและส่งต่อ</label>
          <div id="caseCareChipsWrap" class="flex flex-wrap gap-1.5"></div>
        </div>

        <div id="caseHospitalCollapse" class="plp-collapse ${showHospitalBox ? 'is-open' : ''}">
          <div class="p-3.5 rounded-2xl bg-[#F2F7FD] space-y-2.5">
            <label class="plp-label">สถานพยาบาล (เลือกหรือพิมพ์ชื่อใหม่ได้)</label>
            <input type="text" list="nurseHospitalDatalist" value="${esc(d.hospital)}" oninput="window.ROLE_NURSE.caseDraft.hospital=this.value;" placeholder="ชื่อโรงพยาบาล..." class="plp-input !bg-white" />
            <datalist id="nurseHospitalDatalist">
              ${hospitals.map(h => `<option value="${esc(h)}"></option>`).join('')}
            </datalist>
            <div class="grid grid-cols-3 gap-1.5">
              ${['เจ็บป่วย', 'นัดหมาย', 'อุบัติเหตุฉุกเฉิน'].map(rr => `
                <button type="button" data-ref-reason="${rr}" onclick="window.ROLE_NURSE.setCaseReferralReasonDom('${rr}')" class="h-8 rounded-full font-semibold text-[11px] ${d.referralReason===rr ? 'bg-[#203A3C] text-white' : 'bg-white text-ink'}">${rr}</button>
              `).join('')}
            </div>
            <button type="button" onclick="if(!window.ROLE_NURSE.caseDraft.studentId){window.APP.toast('กรุณาเลือกนักเรียนก่อนค่ะ','error');return;}window.ROLE_NURSE.openAppointmentSheet(window.ROLE_NURSE.caseDraft.studentId);" class="w-full h-9 rounded-2xl bg-white text-[#203A3C] font-bold text-xs flex items-center justify-center gap-1">
              <i data-lucide="calendar-plus" class="w-3.5 h-3.5 text-[#3F8897]"></i> + อัปเดตวันนัดครั้งถัดไป
            </button>
          </div>
        </div>

        <!-- โรคติดต่อ / เฝ้าระวัง (ดึงจากรายการคัสตอมอัตโนมัติ) -->
        <div class="p-3.5 rounded-2xl bg-rose-50/55 space-y-2.5">
          <label class="font-bold text-rose-950 block">โรคติดต่อ / เฝ้าระวัง (ถ้ามี)</label>
          <div class="space-y-1.5">
            <p class="text-[11px] text-rose-900 font-semibold">ตรวจยืนยัน ATK (${surv.atk.length} โรค)</p>
            <div class="flex flex-wrap gap-1.5">
              ${surv.atk.map(dis => {
                const on = d.pathogens.includes(dis);
                return `<button type="button" onclick="window.ROLE_NURSE.toggleCasePathogenDom('${esc(dis)}',this)" class="px-2.5 py-1.5 rounded-full text-[11px] font-semibold transition ${on ? 'bg-[#DC2626] text-white' : 'bg-[#EBF1F6] text-ink'}">${on ? '✓ ' : ''}${esc(dis)}</button>`;
              }).join('')}
            </div>
          </div>
          <div class="space-y-1.5 pt-1">
            <p class="text-[11px] text-rose-900 font-semibold">โรคติดต่อสังเกตอาการ (${surv.symptom.length} โรค)</p>
            <div class="flex flex-wrap gap-1.5">
              ${surv.symptom.map(dis => {
                const on = d.pathogens.includes(dis);
                return `<button type="button" onclick="window.ROLE_NURSE.toggleCasePathogenDom('${esc(dis)}',this)" class="px-2.5 py-1.5 rounded-full text-[11px] font-semibold transition ${on ? 'bg-[#DC2626] text-white' : 'bg-[#EBF1F6] text-ink'}">${on ? '✓ ' : ''}${esc(dis)}</button>`;
              }).join('')}
            </div>
          </div>
          <input type="text" value="${esc(d.otherPathogen)}" oninput="window.ROLE_NURSE.caseDraft.otherPathogen=this.value;" placeholder="โรคติดต่ออื่นๆ (ถ้ามี)..." class="w-full h-10 bg-white rounded-2xl px-3.5 text-xs text-ink outline-none" />
        </div>

        <div class="space-y-2.5">
          <input type="text" value="${esc(d.continuousCare)}" oninput="window.ROLE_NURSE.caseDraft.continuousCare=this.value;" placeholder="ดูแลต่อเนื่อง / เฝ้าระวัง..." class="plp-input" />
          <input type="text" value="${esc(d.note)}" oninput="window.ROLE_NURSE.caseDraft.note=this.value;" placeholder="หมายเหตุ..." class="plp-input" />
        </div>
      </div>

      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb">
        <button id="btnSaveNurseCase" type="button" onclick="window.ROLE_NURSE.saveCaseForm(this)" class="plp-btn plp-btn-primary w-full">บันทึกเคส</button>
      </div>
    `, true, true, true);

    this.renderSymptomsChipsDom();
    this.renderCareChipsDom();
    this.updateParacetamolHintDom();
  },

  async saveCaseForm(btnEl) {
    if (this.savingCase || this.isReadOnly()) return;
    const d = this.caseDraft;
    if (!d) return;
    if (!d.studentId) {
      const inp = document.getElementById('caseStuSearchInp');
      if (window.PLP?.setFieldError && inp) window.PLP.setFieldError(inp, 'กรุณาแตะเลือกรายชื่อนักเรียนจากรายการที่ค้นหาค่ะ');
      else this.app.toast('กรุณากดเลือกนักเรียนจากรายการค่ะ', 'error');
      return;
    }
    if (!d.status) {
      return this.app.toast('กรุณาเลือกสถานะเคสก่อนบันทึกค่ะ', 'error');
    }

    const run = async () => {
      this.savingCase = true;
      this.app.showSavingPill?.('กำลังบันทึกและส่งลงชีต...');
      try {
        const surv = getSurveillanceConfig(this.app.getCfg());
        const careActions = this.computeSuggestedCareActions(d, '');
        const isHospitalRefer = d.status === 'รอส่งต่อ รพ.' || careActions.some(x => x.startsWith('ส่งต่อโรงพยาบาล'));
        const hospName = isHospitalRefer ? (d.hospital || '').trim() : '';
        if (hospName) {
          const curHosp = this.app.getCfg().hospitals || [];
          if (!curHosp.includes(hospName)) {
            FB.saveDocMerge(['config', 'main'], { hospitals: [...curHosp, hospName] }).catch(() => {});
          }
        }

        const referrerStr = d.referrerType === 'ครู'
          ? (d.referrerName.trim() ? `ครู: ${d.referrerName.trim()}` : 'ครู')
          : d.referrerType;

        const atkDis = (d.pathogens || []).filter(p => surv.atk.includes(p));
        const contDis = (d.pathogens || []).filter(p => surv.symptom.includes(p));
        const otherDis = (d.otherPathogen || '').trim();
        const allDiseases = [...atkDis, ...contDis, ...(otherDis ? [otherDis] : [])];
        const pathogenStr = allDiseases.join(', ');
        const matchedStu = d.studentId ? this.findStudentById(d.studentId) : null;
        const finalDormId = matchedStu ? (matchedStu.dormId || (matchedStu.isDayStudent ? 'day' : '')) : (d.dormId || '');
        const isKnownDorm = DORMS.some(dm => dm.id === finalDormId);
        const dormName = isKnownDorm ? getDorm(finalDormId).short : (finalDormId === 'day' ? 'ไป-กลับ' : '-');

        const record = {
          date: d.date || this.dateISO,
          time: d.time || nowHHMM(),
          closedTime: CLOSED_STATUSES.includes(d.status) ? (d.closedTime || nowHHMM()) : (d.closedTime || ''),
          studentId: d.studentId || '',
          dormId: finalDormId,
          dormitory: dormName,
          className: d.className || '',
          studentNameNoTitle: d.studentNameNoTitle || '',
          studentName: d.studentName || d.studentNameNoTitle || '',
          nickname: d.nickname || '',
          weight: d.weight || '',
          temp: d.temp || '',
          referrer: referrerStr,
          sender: referrerStr,
          symptoms: [...(d.symptoms || [])],
          service: (d.service || '').trim(),
          status: d.status,
          careActions,
          referral: careActions,
          hospital: hospName,
          referralReason: isHospitalRefer ? (d.referralReason || 'เจ็บป่วย') : '',
          pathogen: pathogenStr,
          atkResult: atkDis.length ? 'POSITIVE' : '',
          atkDiseases: atkDis,
          contagiousDiseases: contDis,
          otherDisease: otherDis,
          continuousCare: (d.continuousCare || '').trim(),
          note: (d.note || '').trim()
        };

        const existingCase = d.id ? this.cases.find(x => x.id === d.id) : null;
        const actor = this.app.profile?.name || this.app.profile?.email || 'พยาบาล';
        let statusLogs = Array.isArray(existingCase?.statusLogs) ? [...existingCase.statusLogs] : [];
        if (!statusLogs.length) {
          statusLogs.push({ status: d.status, time: record.time || nowHHMM(), by: actor });
        } else if (statusLogs[statusLogs.length - 1]?.status !== d.status) {
          statusLogs.push({ status: d.status, time: nowHHMM(), by: actor });
        }
        record.statusLogs = statusLogs;
        record.statusTimeline = this.formatStatusTimeline(statusLogs);

        const docId = d.id || ('C' + Date.now());
        this.app.closeSheet(true);

        const res = await FB.saveInfirmaryCase(docId, record);
        this.refreshDormSummaryForDate(record.date, record.dormId).catch(() => {});
        updateMonthlyRollupCase(record.date, record.dormId, record.studentId, record.studentNameNoTitle, record.className, record.status, record.temp, Number(this.app.getCfg().feverThreshold) || 37.5).catch(() => {});

        if (res?.sheetOk) {
          this.app.toast('บันทึกเคสและลงตารางเรียบร้อยแล้วค่ะ', 'success');
        } else {
          this.app.toast(res?.queued ? 'บันทึกในระบบแล้ว (ค้างส่งชีตอัตโนมัติ)' : `บันทึกในระบบแล้ว (${res?.error || 'รอส่งชีต'})`, 'info');
        }
      } catch (err) {
        this.app.toast(`บันทึกไม่สำเร็จ: ${err.message}`, 'error');
      } finally {
        this.savingCase = false;
        this.app.hideSavingPill?.();
      }
    };

    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังบันทึก...');
    else await run();
  },

  copyCareListText() {
    const careCases = this.cases.filter(c => Boolean((c.continuousCare || '').trim()) && !CLOSED_STATUSES.includes(c.status));
    const particle = this.app.profile?.particle || 'ค่ะ';
    const periodLbl = getAutoReportPeriodLabel();
    const lines = [
      `ดูแลต่อเนื่อง / เฝ้าระวัง (${periodLbl})`,
      `วันที่ ${formatThaiDate(this.dateISO, true)} · จำนวน ${careCases.length} คน`,
      ''
    ];
    careCases.forEach((c, i) => {
      const { st } = this.getStudentMetaForCase(c);
      lines.push(`${i + 1}. ${formatStudentLabel(st, 'line')} — ${c.continuousCare}`);
    });
    lines.push('', `ขอบคุณ${particle} 🙏🏻`);
    this.app.copyText(lines.join('\n'));
  },

  buildPolishedNursePngHTML({ title, subtitle, count, gradFrom, gradTo, itemsHtml, emptyText }) {
    const schoolName = this.app.getCfg().schoolName || 'โรงเรียนพิษณุโลกปัญญานุกูล';
    return `
      <div style="font-family:'Google Sans','Sarabun',sans-serif;background:#ffffff;color:#203A3C;width:100%;box-sizing:border-box;">
        <div style="background:linear-gradient(145deg,${gradFrom},${gradTo});color:#ffffff;padding:18px 20px;">
          <div style="font-size:11px;opacity:.92;line-height:1.4;">${esc(schoolName)} · งานส่งเสริมสุขภาพ</div>
          <div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin-top:4px;">
            <div style="font-family:'Playpen Sans Thai',sans-serif;font-size:20px;font-weight:700;line-height:1.35;">${esc(title)}</div>
            <div style="background:rgba(255,255,255,0.22);padding:3px 10px;border-radius:999px;font-size:12px;font-weight:700;white-space:nowrap;">${count} คน</div>
          </div>
          <div style="font-size:12px;opacity:.92;margin-top:4px;">${esc(subtitle)}</div>
        </div>
        <div style="padding:14px 18px 18px;background:#F2F7FD;display:flex;flex-direction:column;gap:8px;">
          ${itemsHtml || `<div style="background:#ffffff;border-radius:14px;padding:18px;text-align:center;font-size:12px;color:#5E7275;">${esc(emptyText)}</div>`}
        </div>
      </div>
    `;
  },

  async downloadCareListPng() {
    const careCases = this.cases.filter(c => Boolean((c.continuousCare || '').trim()) && !CLOSED_STATUSES.includes(c.status));
    const itemsHtml = careCases.map((c, idx) => {
      const { st, dm } = this.getStudentMetaForCase(c);
      const loc = dm ? `หอ${dm.short}` : 'ไป-กลับ';
      return `
        <div style="background:#ffffff;border-radius:14px;padding:11px 13px;font-size:12px;">
          <div style="display:flex;justify-content:space-between;gap:8px;">
            <b style="font-size:13.5px;color:#203A3C;">${idx + 1}. ${esc(formatStudentLabel(st, 'dropdown'))}</b>
            <span style="color:#5E7275;font-size:11px;white-space:nowrap;">${esc(loc)}</span>
          </div>
          <div style="color:#B91C1C;font-weight:700;margin-top:4px;">เฝ้าระวัง: ${esc(c.continuousCare)}</div>
        </div>
      `;
    }).join('');
    const html = this.buildPolishedNursePngHTML({
      title: 'ดูแลต่อเนื่อง / เฝ้าระวัง',
      subtitle: `${formatThaiDate(this.dateISO, true)} · ${getAutoReportPeriodLabel()}`,
      count: careCases.length,
      gradFrom: '#7C3AED',
      gradTo: '#5B21B6',
      itemsHtml,
      emptyText: 'ไม่มีรายการเฝ้าระวังต่อเนื่อง'
    });
    await exportCardAsPng(html, `ดูแลต่อเนื่อง_${this.dateISO}.png`, (m, t) => this.app.toast(m, t));
  },

  copyStatusGroupText(statusKey) {
    const list = this.cases.filter(c => c.status === statusKey);
    const particle = this.app.profile?.particle || 'ค่ะ';
    const periodLbl = getAutoReportPeriodLabel();
    const lines = [
      `${statusKey} (${periodLbl})`,
      `วันที่ ${formatThaiDate(this.dateISO, true)} · จำนวน ${list.length} คน`,
      ''
    ];
    list.forEach((c, i) => {
      const { st } = this.getStudentMetaForCase(c);
      const symTxt = Array.isArray(c.symptoms) ? c.symptoms.join(', ') : (c.symptoms || '');
      lines.push(`${i + 1}. ${formatStudentLabel(st, 'line')}${symTxt ? ` — ${symTxt}` : ''}`);
    });
    lines.push('', `ขอบคุณ${particle} 🙏🏻`);
    this.app.copyText(lines.join('\n'));
  },

  async downloadStatusGroupPng(statusKey) {
    const list = this.cases.filter(c => c.status === statusKey);
    const paletteMap = {
      'รอตรวจ': ['#4D7C0F', '#365314'],
      'พักสังเกตอาการ': ['#D97706', '#B45309'],
      'รอกลับห้อง/หอ': ['#3F8897', '#203A3C'],
      'รอส่งต่อบ้าน': ['#7C3AED', '#5B21B6'],
      'รอส่งต่อ รพ.': ['#E11D48', '#9F1239'],
      'ครูรับกลับแล้ว': ['#475569', '#334155'],
      'ผู้ปกครองรับกลับแล้ว': ['#475569', '#334155']
    };
    const [gradFrom, gradTo] = paletteMap[statusKey] || ['#203A3C', '#152729'];
    const itemsHtml = list.map((c, idx) => {
      const { st, dm } = this.getStudentMetaForCase(c);
      const loc = dm ? `หอ${dm.short}` : 'ไป-กลับ';
      const symTxt = Array.isArray(c.symptoms) ? c.symptoms.join(', ') : (c.symptoms || '');
      return `
        <div style="background:#ffffff;border-radius:14px;padding:11px 13px;font-size:12px;">
          <div style="display:flex;justify-content:space-between;gap:8px;">
            <b style="font-size:13.5px;color:#203A3C;">${idx + 1}. ${esc(formatStudentLabel(st, 'dropdown'))}</b>
            <span style="color:#5E7275;font-size:11px;white-space:nowrap;">${esc(loc)}</span>
          </div>
          ${symTxt ? `<div style="color:#203A3C;margin-top:3px;">อาการ: ${esc(symTxt)}</div>` : ''}
          ${c.hospital ? `<div style="color:#9F1239;font-weight:700;margin-top:2px;">ส่งต่อ: ${esc(c.hospital)}</div>` : ''}
        </div>
      `;
    }).join('');
    const html = this.buildPolishedNursePngHTML({
      title: statusKey,
      subtitle: `${formatThaiDate(this.dateISO, true)} · ${getAutoReportPeriodLabel()}`,
      count: list.length,
      gradFrom,
      gradTo,
      itemsHtml,
      emptyText: `ไม่มีเคสในสถานะ${statusKey}`
    });
    await exportCardAsPng(html, `สถานะ_${statusKey}_${this.dateISO}.png`, (m, t) => this.app.toast(m, t));
  },
/* ========================================================================
   * แท็บ 1: คัดกรองเช้า (ดึงไข้/อาการจากหอนอน 6 หอ และป้อมยามจริง)
   * ======================================================================== */
  getMorningScreeningFlaggedList() {
    const feverTh = Number(this.app.getCfg().feverThreshold) || 37.5;
    const flagged = [];

    this.allStudentsIndex.forEach(st => {
      if (st.isDayStudent) {
        const gRec = this.gateTodayDoc?.records?.[st.id];
        if (!gRec) return;
        const bodyAbnormal = gRec.bodyOk === false;
        const atkPos = gRec.atkStatus === 'POS';
        if (bodyAbnormal || atkPos) {
          const reasonParts = [];
          if (atkPos) reasonParts.push(`ATK พบเชื้อ (${(gRec.positiveDiseases || []).join('+')})`);
          if (bodyAbnormal) reasonParts.push(gRec.bodyNote || 'ตรวจร่างกายพบความผิดปกติ');
          flagged.push({
            st,
            sourceLabel: 'ป้อมยาม',
            temp: '',
            detail: reasonParts.join(' · '),
            urgent: atkPos
          });
        }
        return;
      }

      const pub = this.dormPubTodayMap[st.dormId] || {};
      if ((pub.statuses?.[st.id] || 'IN_SCHOOL') === 'AT_HOME') return;
      const mTemp = pub.morningTemps?.[st.id] || '';
      const tVal = parseFloat(mTemp);
      const isFever = !isNaN(tVal) && tVal >= feverTh;
      const mNote = (pub.morningNotes?.[st.id] || '').trim();
      const ovStatus = pub.overnightFollowUp?.[st.id] || '';

      if (isFever || mNote || ovStatus === 'PERSISTING') {
        const parts = [];
        if (isFever) parts.push(`ไข้ ${mTemp}°C`);
        if (ovStatus === 'PERSISTING') parts.push('อาการต่อเนื่องจากเมื่อคืน');
        if (mNote) parts.push(mNote);
        flagged.push({
          st,
          sourceLabel: `หอ${st.dormShort || ''}`,
          temp: mTemp,
          detail: parts.join(' · '),
          urgent: isFever || ovStatus === 'PERSISTING'
        });
      }
    });

    return flagged.sort((a, b) => (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0));
  },

  renderScreeningTab(root) {
    const locked = this.isReadOnly();
    const q = (this.screeningSearch || '').trim().toLowerCase();
    const queueItems = Array.isArray(this.nurseCallDoc?.items) ? this.nurseCallDoc.items : [];
    const pendingQueue = queueItems.filter(it => !it.arrived);
    const arrivedQueue = queueItems.filter(it => it.arrived);
    const queuedIds = new Set(queueItems.map(it => it.studentId));
    const flagged = this.getMorningScreeningFlaggedList();

    root.innerHTML = `
      <div class="space-y-4 text-xs plp-fade-enter">
        ${this.renderIdCardBookTopBarHTML()}
        ${this.renderWeeklyStripHTML()}
        ${locked ? renderReadOnlyBannerHTML(this.dateISO) : ''}

        <section class="relative overflow-hidden rounded-[24px] p-5 plp-elevated space-y-3 text-[#203A3C]" style="background:#CDE59F;">
          <div class="flex items-start justify-between gap-2">
            <div>
              <span class="inline-block px-2.5 py-0.5 rounded-full bg-white/75 text-[11px] font-bold tnums">${formatThaiDate(this.dateISO, true)}</span>
              <h2 class="font-hero plp-t-hero mt-1.5">คิวเรียกมาเรือนพยาบาล</h2>
              <p class="text-[11px] text-[#203A3C]/80 mt-0.5 tnums">รอมาถึง ${pendingQueue.length} · มาถึงแล้ว ${arrivedQueue.length} คน</p>
            </div>
            <div class="flex items-center gap-1 shrink-0">
              <button type="button" onclick="window.ROLE_NURSE.copyCallQueueText()" class="w-9 h-9 rounded-2xl bg-white/80 text-ink flex items-center justify-center active:scale-95 transition" title="คัดลอกคิวส่ง LINE">
                <i data-lucide="copy" class="w-4 h-4"></i>
              </button>
              <button type="button" onclick="window.ROLE_NURSE.downloadCallQueuePng()" class="w-9 h-9 rounded-2xl bg-white/80 text-ink flex items-center justify-center active:scale-95 transition" title="บันทึกภาพคิวส่ง LINE">
                <i data-lucide="image" class="w-4 h-4"></i>
              </button>
            </div>
          </div>
          ${!locked ? `
            <button type="button" onclick="window.ROLE_NURSE.openManualCallSheet()" class="plp-btn plp-btn-primary w-full text-xs">
              <i data-lucide="user-plus" class="w-4 h-4"></i> <span>เพิ่มคิวเรียกตัว</span>
            </button>
          ` : ''}
        </section>

        <div class="relative">
          <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2"></i>
          <input type="search" value="${esc(this.screeningSearch)}" oninput="window.ROLE_NURSE.filterScreeningDom(this.value)" placeholder="ค้นหานักเรียน..." class="w-full h-11 bg-white rounded-2xl pl-10 pr-4 text-sm text-ink outline-none" />
        </div>

        <section class="soft-card p-4 space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <h3 class="plp-t-card text-ink tnums">รายการคิวเรียกตัววันนี้ (${queueItems.length})</h3>
            <span class="text-[11px] text-muted">ยังไม่ส่งเข้ารอตรวจจนกว่าจะกดมาถึง</span>
          </div>
          ${queueItems.map(it => {
            const st = this.findStudentById(it.studentId) || { id: it.studentId, nickname: it.nickname, fullName: it.fullName || it.fullNameNoTitle, fullNameNoTitle: it.fullNameNoTitle, className: it.className, dormId: it.dormId };
            const hay = `${it.nickname} ${st.fullName || ''} ${it.fullNameNoTitle} ${it.className} ${it.dormShort || ''} ${it.reason || ''}`.toLowerCase();
            return `
              <div data-scr-row data-hay="${esc(hay)}" ${q && !hay.includes(q) ? 'style="display:none;"' : ''} class="p-3 rounded-2xl ${it.arrived ? 'bg-[#E6F1F4]/75' : 'bg-[#F2F7FD]'} space-y-2">
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-2.5 min-w-0">
                    ${avatarHTML(st, 'sm')}
                    <div class="min-w-0">
                      <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
                      <p class="text-[11px] text-muted">${esc(it.dormShort || 'ไป-กลับ')}</p>
                      <p class="text-[#3F8897] font-semibold mt-0.5">${esc(it.reason || 'เรียกพบพยาบาล')} <span class="text-[10.5px] font-normal text-muted tnums">(${esc(it.addedAt || '-')})</span></p>
                    </div>
                  </div>
                  ${!locked ? `
                    <button type="button" onclick="window.ROLE_NURSE.removeCallQueueItem('${esc(it.id)}')" class="w-8 h-8 rounded-xl bg-white text-rose-600 flex items-center justify-center shrink-0" title="ลบออกจากคิว">
                      <i data-lucide="trash-2" class="w-4 h-4"></i>
                    </button>
                  ` : ''}
                </div>
                <div class="flex gap-1.5">
                  ${it.arrived ? `
                    <span class="flex-1 h-9 rounded-2xl bg-[#DCF0F3] text-[#203A3C] font-bold flex items-center justify-center gap-1 text-xs">✓ มาถึงแล้ว (รอตรวจ)</span>
                    ${!locked ? `<button type="button" onclick="window.ROLE_NURSE.undoArriveCallQueueItem('${esc(it.id)}')" class="h-9 px-3 rounded-2xl bg-white text-muted font-bold text-xs active:scale-95 transition">ย้อนกลับ</button>` : ''}
                    ${it.caseId && !locked ? `<button type="button" onclick="window.ROLE_NURSE.openCaseSheet('${esc(it.caseId)}')" class="h-9 px-3 rounded-2xl bg-[#203A3C] text-white font-bold text-xs active:scale-95 transition">ดูเคส</button>` : ''}
                  ` : (!locked ? `
                    <button type="button" onclick="window.ROLE_NURSE.arriveCallQueueItem('${esc(it.id)}')" class="flex-1 h-9 rounded-2xl bg-[#203A3C] text-white font-bold active:scale-[0.98] transition">มาถึงแล้ว → ส่งเข้ารอตรวจ</button>
                  ` : '<span class="flex-1 h-9 rounded-2xl bg-white text-muted font-semibold flex items-center justify-center text-xs">รอมาถึง</span>')}
                </div>
              </div>
            `;
          }).join('') || '<p class="text-center text-muted py-4">ยังไม่มีคิวเรียกตัววันนี้</p>'}
        </section>

        ${flagged.length ? `
          <section class="soft-card p-4 space-y-2.5">
            <h3 class="plp-t-card text-ink tnums">พบอาการหรือไข้จากรายงานเช้า (${flagged.length})</h3>
            ${flagged.map(({ st, sourceLabel, detail }) => {
              const alreadyQueued = queuedIds.has(st.id);
              const hay = `${st.nickname} ${st.fullName || ''} ${st.fullNameNoTitle} ${st.className} ${sourceLabel} ${detail}`.toLowerCase();
              return `
                <div data-scr-row data-hay="${esc(hay)}" ${q && !hay.includes(q) ? 'style="display:none;"' : ''} class="p-3 rounded-2xl bg-[#F2F7FD] flex items-center justify-between gap-2">
                  <div class="flex items-center gap-2.5 min-w-0">
                    ${avatarHTML(st, 'sm')}
                    <div class="min-w-0">
                      <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
                      <p class="text-[11px] text-muted">${esc(sourceLabel)}</p>
                      <p class="text-rose-700 font-semibold mt-0.5">${esc(detail)}</p>
                    </div>
                  </div>
                  ${!locked ? `
                    <button type="button" onclick="window.ROLE_NURSE.toggleCallStudent('${esc(st.id)}','${esc(detail)}')" class="shrink-0 h-9 px-3 rounded-2xl font-semibold ${alreadyQueued ? 'bg-[#ECFDF5] text-[#065F46]' : 'bg-[#203A3C] text-white'}">${alreadyQueued ? 'อยู่ในคิว ✓' : '+ เข้าคิว'}</button>
                  ` : ''}
                </div>
              `;
            }).join('')}
          </section>
        ` : ''}
      </div>
    `;
  },

  async openManualCallSheet() {
    if (this.isReadOnly()) return this.app.toast('ข้อมูลย้อนหลังถูกล็อกแล้วค่ะ', 'error');
    await this.ensureAllStudentsLoaded();
    this.customCallDraft = { studentId: '', studentLabel: '', reason: '' };
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <h3 class="plp-t-section text-ink">เพิ่มคิวเรียกมาเรือนพยาบาล</h3>
        <button type="button" onclick="APP.requestCloseSheet()" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-4 overflow-y-auto flex-1 text-xs">
        <div class="space-y-1.5">
          <div class="flex items-center justify-between">
            <label class="plp-label">ค้นหานักเรียน <span class="text-rose-600">*</span></label>
            <button id="callStuClearBtn" type="button" onclick="window.ROLE_NURSE.clearCallStudentDom()" class="hidden text-[11px] text-[#3F8897] font-semibold">เปลี่ยนคน</button>
          </div>
          <input id="callStuSearchInp" type="text" value="" oninput="window.ROLE_NURSE.filterManualCallStudentDom(this.value)" placeholder="พิมพ์ชื่อเล่น ชื่อจริง หรือห้อง..." class="plp-input" />
          <div id="callStuMatchList" class="bg-[#F2F7FD] rounded-2xl divide-y divide-line/60 overflow-hidden max-h-48 overflow-y-auto"></div>
        </div>
        <div class="plp-field">
          <label class="plp-label">เหตุผลที่เรียก</label>
          <input type="text" value="" oninput="window.ROLE_NURSE.customCallDraft.reason=this.value;" placeholder="เช่น วัดไข้ซ้ำ ทำแผล ตรวจ ATK..." class="plp-input" />
        </div>
      </div>
      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb">
        <button type="button" onclick="window.ROLE_NURSE.confirmManualCall(this)" class="plp-btn plp-btn-primary w-full">เพิ่มเข้าคิวเรียกตัว</button>
      </div>
    `, true, true, true);
    this.filterManualCallStudentDom('');
  },

  filterManualCallStudentDom(qVal) {
    const box = document.getElementById('callStuMatchList');
    if (!box) return;
    const q = (qVal || '').trim().toLowerCase();
    const list = this.allStudentsIndex.filter(st => !q || `${st.nickname} ${st.fullName || ''} ${st.fullNameNoTitle} ${st.className} ${st.dormShort || ''}`.toLowerCase().includes(q)).slice(0, 12);
    box.classList.remove('hidden');
    box.innerHTML = list.map(st => `
      <button type="button" onclick="window.ROLE_NURSE.selectManualCallStudent('${esc(st.id)}')" class="w-full px-3 py-2 flex items-center gap-2 text-left hover:bg-white/80">
        ${avatarHTML(st, 'sm')}
        <div class="min-w-0">
          <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
          <p class="text-[11px] text-muted">${esc(st.dormShort || 'ไป-กลับ')}</p>
        </div>
      </button>
    `).join('') || '<p class="p-3 text-center text-muted">ไม่พบรายชื่อนักเรียน</p>';
  },

  selectManualCallStudent(sid) {
    const st = this.findStudentById(sid);
    if (!st) return;
    this.customCallDraft.studentId = st.id;
    this.customCallDraft.studentLabel = formatStudentLabel(st, 'dropdown');
    const inp = document.getElementById('callStuSearchInp');
    if (inp) {
      inp.value = this.customCallDraft.studentLabel;
      window.PLP?.clearFieldError?.(inp);
    }
    const box = document.getElementById('callStuMatchList');
    if (box) box.classList.add('hidden');
    const clr = document.getElementById('callStuClearBtn');
    if (clr) clr.classList.remove('hidden');
    this.app.sheetDirty = true;
  },

  clearCallStudentDom() {
    this.customCallDraft.studentId = '';
    this.customCallDraft.studentLabel = '';
    const inp = document.getElementById('callStuSearchInp');
    if (inp) { inp.value = ''; inp.focus(); }
    const clr = document.getElementById('callStuClearBtn');
    if (clr) clr.classList.add('hidden');
    this.filterManualCallStudentDom('');
  },

  async confirmManualCall(btnEl) {
    if (this.isReadOnly()) return;
    const d = this.customCallDraft;
    const st = this.findStudentById(d.studentId);
    if (!st) {
      const inp = document.getElementById('callStuSearchInp');
      if (window.PLP?.setFieldError && inp) window.PLP.setFieldError(inp, 'กรุณาแตะเลือกรายชื่อนักเรียนจากรายการด้านล่างก่อนค่ะ');
      else this.app.toast('กรุณาเลือกนักเรียนจากรายการก่อนค่ะ', 'error');
      return;
    }

    const run = async () => {
      const prevItems = Array.isArray(this.nurseCallDoc?.items) ? [...this.nurseCallDoc.items] : [];
      const nextItems = [
        ...prevItems.filter(it => it.studentId !== st.id),
        {
          id: 'call_' + Date.now(),
          studentId: st.id,
          nickname: st.nickname || '',
          fullName: st.fullName || st.fullNameNoTitle || '',
          fullNameNoTitle: st.fullNameNoTitle || st.fullName || '',
          className: st.className || '',
          dormId: st.dormId || 'day',
          dormShort: st.dormShort || 'ไป-กลับ',
          reason: (d.reason || '').trim() || 'เรียกพบพยาบาล',
          addedAt: nowHHMM(),
          arrived: false,
          caseId: ''
        }
      ];
      await FB.saveDocMerge(['nurseCalls', this.dateISO], { date: this.dateISO, items: nextItems });
      this.app.closeSheet(true);
      this.app.toast(`เพิ่ม ${st.nickname} เข้าคิวเรียกตัวแล้วค่ะ`, 'success');
    };
    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังบันทึก...');
    else await run();
  },

  async removeCallQueueItem(callId) {
    if (this.isReadOnly()) return;
    const prevItems = Array.isArray(this.nurseCallDoc?.items) ? [...this.nurseCallDoc.items] : [];
    const removed = prevItems.find(it => it.id === callId);
    const nextItems = prevItems.filter(it => it.id !== callId);
    await FB.saveDocMerge(['nurseCalls', this.dateISO], { date: this.dateISO, items: nextItems });
    showUndoToast(`ลบ ${removed?.nickname || ''} ออกจากคิวแล้ว`, async () => {
      await FB.saveDocMerge(['nurseCalls', this.dateISO], { date: this.dateISO, items: prevItems });
    });
  },

  async arriveCallQueueItem(callId) {
    if (this.isReadOnly()) return;
    const items = Array.isArray(this.nurseCallDoc?.items) ? [...this.nurseCallDoc.items] : [];
    const it = items.find(x => x.id === callId);
    if (!it || it.arrived) return;
    const st = this.findStudentById(it.studentId);
    const actor = this.app.profile?.name || this.app.profile?.email || 'พยาบาล';
    const nowT = nowHHMM();
    const caseId = 'C' + Date.now();
    const statusLogs = [{ status: 'รอตรวจ', time: nowT, by: actor }];

    this.app.showSavingPill?.('กำลังส่งเข้ารอตรวจ...');
    try {
      const record = {
        date: this.dateISO,
        time: nowT,
        closedTime: '',
        studentId: it.studentId || '',
        dormId: it.dormId || st?.dormId || '',
        dormitory: it.dormShort || 'ไป-กลับ',
        className: it.className || st?.className || '',
        studentNameNoTitle: it.fullNameNoTitle || st?.fullNameNoTitle || '',
        studentName: st?.fullName || it.fullName || it.fullNameNoTitle || '',
        nickname: it.nickname || st?.nickname || '',
        weight: st?.weight || '',
        temp: '',
        referrer: 'ครู',
        sender: 'ครู',
        symptoms: [],
        service: '',
        status: 'รอตรวจ',
        statusLogs,
        statusTimeline: this.formatStatusTimeline(statusLogs),
        careActions: [],
        referral: [],
        hospital: '',
        referralReason: '',
        pathogen: '',
        continuousCare: '',
        fromCallQueue: true,
        note: it.reason ? `เรียกคิว: ${it.reason}` : ''
      };
      await FB.saveInfirmaryCase(caseId, record);
      const nextItems = items.map(x => x.id === callId ? { ...x, arrived: true, arrivedAt: nowT, caseId } : x);
      await FB.saveDocMerge(['nurseCalls', this.dateISO], { date: this.dateISO, items: nextItems });
      showUndoToast(`รับ ${it.nickname} เข้ารอตรวจแล้ว`, () => this.undoArriveCallQueueItem(callId));
    } catch (err) {
      this.app.toast(`ส่งเข้ารอตรวจไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.app.hideSavingPill?.();
    }
  },

  async undoArriveCallQueueItem(callId) {
    if (this.isReadOnly()) return;
    const items = Array.isArray(this.nurseCallDoc?.items) ? [...this.nurseCallDoc.items] : [];
    const it = items.find(x => x.id === callId);
    if (!it || !it.arrived) return;
    this.app.showSavingPill?.('กำลังย้อนกลับสถานะคิว...');
    try {
      if (it.caseId) {
        const targetCase = this.cases.find(c => c.id === it.caseId) || { id: it.caseId, date: this.dateISO, dormId: it.dormId, studentId: it.studentId, studentNameNoTitle: it.fullNameNoTitle };
        await FB.deleteInfirmaryCase(targetCase).catch(() => {});
        this.refreshDormSummaryForDate(this.dateISO, it.dormId).catch(() => {});
      }
      const nextItems = items.map(x => x.id === callId ? { ...x, arrived: false, arrivedAt: '', caseId: '' } : x);
      await FB.saveDocMerge(['nurseCalls', this.dateISO], { date: this.dateISO, items: nextItems });
      this.app.toast(`ย้อนกลับคิว ${it.nickname} เป็นยังไม่มาถึงแล้วค่ะ`, 'info');
    } catch (err) {
      this.app.toast(`ย้อนกลับไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.app.hideSavingPill?.();
    }
  },

  async toggleCallStudent(sid, reasonHint = '') {
    if (this.isReadOnly()) return;
    const st = this.findStudentById(sid);
    if (!st) return;
    const prevItems = Array.isArray(this.nurseCallDoc?.items) ? [...this.nurseCallDoc.items] : [];
    const exists = prevItems.find(it => it.studentId === sid);
    if (exists) {
      await this.removeCallQueueItem(exists.id);
      return;
    }
    const nextItems = [
      ...prevItems,
      {
        id: 'call_' + Date.now(),
        studentId: st.id,
        nickname: st.nickname || '',
        fullName: st.fullName || st.fullNameNoTitle || '',
        fullNameNoTitle: st.fullNameNoTitle || st.fullName || '',
        className: st.className || '',
        dormId: st.dormId || 'day',
        dormShort: st.dormShort || 'ไป-กลับ',
        reason: reasonHint || 'คัดกรองเช้า',
        addedAt: nowHHMM(),
        arrived: false,
        caseId: ''
      }
    ];
    await FB.saveDocMerge(['nurseCalls', this.dateISO], { date: this.dateISO, items: nextItems });
    this.app.toast(`เพิ่ม ${st.nickname} เข้าคิวเรียกตัวแล้วค่ะ`, 'success');
  },

  copyCallQueueText() {
    const items = (this.nurseCallDoc?.items || []).filter(it => !it.arrived);
    const particle = this.app.profile?.particle || 'ค่ะ';
    const periodLbl = getAutoReportPeriodLabel();
    const lines = [
      `เรียนคุณครูประจำชั้น และครูหอนอนทุกท่าน`,
      '',
      `เรือนพยาบาลขออนุญาตเรียกนักเรียนมาตรวจ/ติดตามอาการ (${periodLbl})`,
      `วันที่ ${formatThaiDate(this.dateISO, true)} · จำนวน ${items.length} คน`,
      ...items.map((it, i) => {
        const st = this.findStudentById(it.studentId) || it;
        return `${i + 1}. ${formatStudentLabel(st, 'line')} · ${it.dormShort || 'ไป-กลับ'} — ${it.reason || 'พบพยาบาล'}`;
      }),
      '',
      `ขอบคุณ${particle} 🙏🏻`
    ];
    this.app.copyText(lines.join('\n'));
  },

  async downloadCallQueuePng() {
    const items = (this.nurseCallDoc?.items || []).filter(it => !it.arrived);
    const itemsHtml = items.map((it, idx) => {
      const st = this.findStudentById(it.studentId) || it;
      return `
        <div style="background:#ffffff;border-radius:14px;padding:11px 13px;font-size:12px;">
          <div style="display:flex;justify-content:space-between;gap:8px;">
            <b style="font-size:13.5px;color:#203A3C;">${idx + 1}. ${esc(formatStudentLabel(st, 'dropdown'))}</b>
            <span style="color:#5E7275;font-size:11px;white-space:nowrap;">${esc(it.dormShort || 'ไป-กลับ')}</span>
          </div>
          <div style="color:#B91C1C;font-weight:600;margin-top:3px;">เหตุผล: ${esc(it.reason || 'เรียกพบพยาบาล')}</div>
        </div>
      `;
    }).join('');

    const html = this.buildPolishedNursePngHTML({
      title: 'คิวเรียกมาเรือนพยาบาล',
      subtitle: `${formatThaiDate(this.dateISO, true)} · ${getAutoReportPeriodLabel()}`,
      count: items.length,
      gradFrom: '#3F8897',
      gradTo: '#203A3C',
      itemsHtml,
      emptyText: 'ไม่มีนักเรียนในคิวเรียกตัว'
    });
    await exportCardAsPng(html, `คิวเรียกเรือนพยาบาล_${this.dateISO}.png`, (m, t) => this.app.toast(m, t));
  },

  /* ========================================================================
   * แท็บ 3: เฝ้าระวังโรค + คัสตอมโรค/เกณฑ์ระบาดเอง + แยก Pre-entry ATK
   * ======================================================================== */
  computeOutbreakClusters(inSchoolLogs) {
    const surv = getSurveillanceConfig(this.app.getCfg());
    const refISO = todayISO();
    const clusters = [];

    surv.rules.forEach(rule => {
      if (rule.enabled === false) return;
      const winDays = Math.max(1, Number(rule.windowDays) || 7);
      const limit = Math.max(1, Number(rule.threshold) || 2);
      const scope = rule.scope || 'dorm_or_class';

      const matchingLogs = inSchoolLogs.filter(p => {
        if (p.preEntry) return false;
        const disList = p.diseases || (p.pathogen ? [p.pathogen] : []);
        if (!disList.includes(rule.name)) return false;
        const diff = daysBetweenISO(p.date || '', refISO);
        return diff >= 0 && diff < winDays;
      });

      if (!matchingLogs.length) return;

      const bucketMap = {};
      const addToBucket = (bKey, locLabel, log) => {
        if (!bucketMap[bKey]) bucketMap[bKey] = { loc: locLabel, dis: rule.name, rule, items: [], stuSet: new Set() };
        const stuKey = log.studentId || log.studentName || log.id;
        if (!bucketMap[bKey].stuSet.has(stuKey)) {
          bucketMap[bKey].stuSet.add(stuKey);
          bucketMap[bKey].items.push(log);
        }
      };

      matchingLogs.forEach(log => {
        const cls = (log.className || '').trim();
        const dmLbl = log.dormId && log.dormId !== 'day' ? `หอ${getDorm(log.dormId).short}` : '';
        if (scope === 'school') {
          addToBucket('school', 'ทั้งโรงเรียน', log);
        } else if (scope === 'class') {
          if (cls) addToBucket(`c_${cls}`, `ห้อง ${cls}`, log);
        } else if (scope === 'dorm') {
          if (dmLbl) addToBucket(`d_${log.dormId}`, dmLbl, log);
        } else {
          if (cls) addToBucket(`c_${cls}`, `ห้อง ${cls}`, log);
          if (dmLbl) addToBucket(`d_${log.dormId}`, dmLbl, log);
          if (!cls && !dmLbl) addToBucket('other', 'ไม่ระบุห้อง/หอ', log);
        }
      });

      Object.values(bucketMap).forEach(grp => {
        if (grp.items.length >= limit) {
          clusters.push({
            loc: grp.loc,
            dis: rule.name,
            threshold: limit,
            windowDays: winDays,
            measure: rule.measure || '',
            items: grp.items
          });
        }
      });
    });

    return clusters;
  },

  renderPathogenTab(root) {
    const locked = this.isReadOnly();
    const surv = getSurveillanceConfig(this.app.getCfg());
    const diseases = [...new Set(['ทั้งหมด', ...surv.atk, ...surv.symptom, ...this.pathogenLogs.flatMap(p => p.diseases || (p.pathogen ? [p.pathogen] : []))])];

    // แยกเคส Pre-entry (พบเชื้อก่อนเข้า รร.) ออกจากเคสในโรงเรียน
    const preEntryLogs = this.pathogenLogs.filter(p => Boolean(p.preEntry));
    const inSchoolLogs = this.pathogenLogs.filter(p => !p.preEntry);

    const filterByDis = (arr) => arr.filter(p => {
      const disList = p.diseases || (p.pathogen ? [p.pathogen] : []);
      if (this.pathogenDiseaseFilter !== 'ทั้งหมด' && !disList.includes(this.pathogenDiseaseFilter)) return false;
      return true;
    });

    const filteredInSchool = filterByDis(inSchoolLogs);
    const filteredPreEntry = filterByDis(preEntryLogs);
    const clusters = this.computeOutbreakClusters(inSchoolLogs);

    root.innerHTML = `
      <div class="space-y-4 text-xs plp-fade-enter">
        ${locked ? renderReadOnlyBannerHTML(this.dateISO) : ''}

        <!-- แถบเครื่องมือ: บันทึกพบเชื้อ + ตั้งค่าโรคและเกณฑ์ระบาด -->
        <div class="grid ${locked ? 'grid-cols-1' : 'grid-cols-2'} gap-2">
          ${!locked ? `
            <button type="button" onclick="window.ROLE_NURSE.openPathogenAddSheet()" class="plp-btn plp-btn-primary text-xs">
              <i data-lucide="plus" class="w-4 h-4"></i> <span>บันทึก ATK / โรคติดต่อ</span>
            </button>
          ` : ''}
          <button type="button" onclick="window.ROLE_NURSE.openSurveillanceSettingsSheet()" class="plp-btn plp-btn-secondary !bg-white text-xs">
            <i data-lucide="sliders-horizontal" class="w-4 h-4 text-[#3F8897]"></i> <span>ตั้งค่าโรค & เกณฑ์ระบาด</span>
          </button>
        </div>

        <!-- การ์ดแจ้งเตือนการระบาดในโรงเรียน (ตามเกณฑ์คัสตอม · ไม่รวม Pre-entry) -->
        ${clusters.length ? `
          <section class="soft-card plp-elevated p-4 bg-rose-50/90 space-y-2.5 text-rose-950">
            <div class="flex items-center justify-between gap-2">
              <p class="font-bold text-sm text-rose-800 tnums">แจ้งเตือนเฝ้าระวังการระบาดใน รร. (${clusters.length} จุด)</p>
              <span class="plp-badge plp-badge-red !bg-white text-[10px]">ไม่นับ Pre-entry</span>
            </div>
            ${clusters.map(cl => `
              <div class="bg-white rounded-2xl p-3 space-y-1">
                <div class="flex items-center justify-between gap-2">
                  <p class="font-bold text-rose-900">${esc(cl.loc)} · ${esc(cl.dis)}</p>
                  <span class="plp-badge plp-badge-red tnums">${cl.items.length} ราย (เกณฑ์ ≥${cl.threshold}/${cl.windowDays}วัน)</span>
                </div>
                ${cl.measure ? `<p class="text-[11px] text-amber-900 bg-amber-50 rounded-xl px-2.5 py-1.5 leading-snug"><b>มาตรการ:</b> ${esc(cl.measure)}</p>` : ''}
                ${cl.items.slice(0, 6).map(it => `<p class="text-[11px] text-ink">• ${esc(it.studentName || '-')} (${formatThaiDate(it.date)})</p>`).join('')}
              </div>
            `).join('')}
          </section>
        ` : ''}

        <div class="space-y-2">
          <div class="flex items-center gap-2">
            <div class="relative flex-1">
              <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2"></i>
              <input type="search" value="${esc(this.pathogenSearch)}" oninput="window.ROLE_NURSE.filterPathogenDom(this.value)" placeholder="ค้นหาชื่อ ห้อง หรือโรค..." class="w-full h-11 bg-white rounded-2xl pl-10 pr-4 text-sm text-ink outline-none" />
            </div>
            <button type="button" onclick="window.ROLE_NURSE.pathogenGroupByDisease=!window.ROLE_NURSE.pathogenGroupByDisease;window.APP.render();" class="shrink-0 h-11 px-3 rounded-2xl bg-white text-ink font-semibold">
              ${this.pathogenGroupByDisease ? 'เรียงตามวัน' : 'จัดกลุ่มโรค'}
            </button>
          </div>

          <div class="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            ${diseases.map(dis => {
              const on = this.pathogenDiseaseFilter === dis;
              return `<button type="button" onclick="window.ROLE_NURSE.pathogenDiseaseFilter='${esc(dis)}';window.APP.render();" class="shrink-0 h-8 px-3 rounded-full text-[11px] font-bold transition ${on ? 'bg-[#203A3C] text-white' : 'bg-white text-ink'}">${esc(dis)}</button>`;
            }).join('')}
          </div>
        </div>

        <!-- หมวด 1: รายการเฝ้าระวังโรคภายในโรงเรียน -->
        <section class="soft-card p-4 space-y-2.5">
          <div class="flex items-center justify-between">
            <h3 class="plp-t-card text-ink tnums">เฝ้าระวังโรคภายในโรงเรียน (${filteredInSchool.length})</h3>
          </div>
          ${this.pathogenGroupByDisease ? this.renderPathogenGroupedHTML(filteredInSchool) : this.renderPathogenFlatHTML(filteredInSchool)}
        </section>

        <!-- หมวด 2: แยกเคส ATK พบเชื้อก่อนเข้า รร. (Pre-entry) -->
        <section class="soft-card p-4 space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <div>
              <h3 class="plp-t-card text-ink tnums">ATK พบเชื้อก่อนเข้า รร. · Pre-entry (${filteredPreEntry.length})</h3>
              <p class="text-[11px] text-muted">ติดตามอาการที่บ้านแยกหมวด · ไม่นับเข้ายอดระบาดในโรงเรียน</p>
            </div>
          </div>
          ${filteredPreEntry.length ? this.renderPathogenFlatHTML(filteredPreEntry, true) : '<p class="text-center text-muted py-3">ไม่มีรายการพบเชื้อก่อนเข้า รร.</p>'}
        </section>
      </div>
    `;
    if (this.pathogenSearch.trim()) this.filterPathogenDom(this.pathogenSearch);
  },

  renderPathogenFlatHTML(list, isPreEntry = false) {
    if (!list.length) return '<p class="text-center text-muted py-4">ไม่พบรายการตรวจพบเชื้อ</p>';
    return list.map(p => {
      const disList = p.diseases || (p.pathogen ? [p.pathogen] : []);
      return `
        <div data-path-row data-hay="${esc(`${p.studentName || ''} ${p.className || ''} ${disList.join(' ')} ${p.source || ''}`.toLowerCase())}" class="p-3 rounded-2xl ${isPreEntry ? 'bg-amber-50/75' : 'bg-[#F2F7FD]'} flex items-center justify-between gap-2">
          <div class="min-w-0">
            <p class="font-bold text-sm text-ink truncate">${esc(p.studentName || '-')} <span class="font-normal text-xs text-muted">${esc(p.className || '')}</span></p>
            <p class="text-[11px] text-muted tnums">${formatThaiDate(p.date)} · ${esc(p.source || 'เรือนพยาบาล')}</p>
          </div>
          <div class="flex flex-wrap gap-1 shrink-0">
            ${disList.map(d => `<span class="plp-badge ${isPreEntry ? 'plp-badge-amber' : 'plp-badge-red'}">${esc(d)}</span>`).join('')}
          </div>
        </div>
      `;
    }).join('');
  },

  renderPathogenGroupedHTML(list) {
    if (!list.length) return '<p class="text-center text-muted py-4">ไม่พบรายการตรวจพบเชื้อ</p>';
    const map = {};
    list.forEach(p => {
      const disList = p.diseases || (p.pathogen ? [p.pathogen] : ['ไม่ระบุ']);
      disList.forEach(d => {
        if (!map[d]) map[d] = [];
        map[d].push(p);
      });
    });
    return Object.entries(map).map(([dis, items]) => `
      <div class="space-y-1.5">
        <div class="flex items-center justify-between px-1">
          <span class="font-bold text-sm text-rose-800">${esc(dis)}</span>
          <span class="text-muted tnums">${items.length} ราย</span>
        </div>
        ${items.map(it => `
          <div data-path-row data-hay="${esc(`${it.studentName || ''} ${it.className || ''} ${dis} ${it.source || ''}`.toLowerCase())}" class="p-2.5 rounded-2xl bg-[#F2F7FD] flex items-center justify-between gap-2">
            <span class="font-semibold text-ink truncate">${esc(it.studentName || '-')} (${esc(it.className || '-')})</span>
            <span class="text-[11px] text-muted shrink-0 tnums">${formatThaiDate(it.date)}</span>
          </div>
        `).join('')}
      </div>
    `).join('');
  },

  /* ========================================================================
   * หน้าตั้งค่าคัสตอมโรคเฝ้าระวังและเกณฑ์ระบาด (พยาบาลจัดการเองได้ทันที)
   * ======================================================================== */
  openSurveillanceSettingsSheet() {
    const surv = getSurveillanceConfig(this.app.getCfg());
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="plp-t-section text-ink truncate">ตั้งค่าโรคเฝ้าระวัง & เกณฑ์ระบาด</h3>
          <p class="text-xs text-muted">อัปเดตตัวเลือกในฟอร์มเปิดเคสและหน้ารับเข้าหอทันที</p>
        </div>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>

      <div class="p-4 space-y-3 overflow-y-auto flex-1 text-xs sheet-safe-pb">
        <button type="button" onclick="window.ROLE_NURSE.openDiseaseRuleEditorSheet(null)" class="plp-btn plp-btn-primary w-full text-xs">
          <i data-lucide="plus" class="w-4 h-4"></i> + เพิ่มโรคเฝ้าระวังใหม่
        </button>

        <div class="space-y-2.5">
          ${surv.rules.map(r => `
            <div class="p-3.5 rounded-2xl bg-[#F2F7FD] space-y-2 ${r.enabled === false ? 'opacity-60' : ''}">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <div class="flex items-center gap-1.5 flex-wrap">
                    <b class="text-sm text-ink">${esc(r.name)}</b>
                    <span class="plp-badge ${r.category === 'atk' ? 'plp-badge-red' : 'plp-badge-amber'} !py-0.5 !px-2 text-[10px]">${r.category === 'atk' ? 'ตรวจ ATK' : 'สังเกตอาการ'}</span>
                  </div>
                  <p class="text-[11px] text-muted mt-0.5 tnums">เตือนเมื่อพบ ≥ ${r.threshold || 2} คน ใน ${r.windowDays || 7} วัน · ${esc(SCOPE_LABELS[r.scope] || SCOPE_LABELS.dorm_or_class)}</p>
                  ${r.measure ? `<p class="text-[11px] text-ink/85 mt-0.5 line-clamp-2">มาตรการ: ${esc(r.measure)}</p>` : ''}
                </div>
                <label class="inline-flex items-center gap-1.5 shrink-0 cursor-pointer">
                  <input type="checkbox" ${r.enabled !== false ? 'checked' : ''} onchange="window.ROLE_NURSE.toggleDiseaseRuleEnabled('${esc(r.id)}',this.checked)" class="w-4 h-4 accent-[#059669]" />
                  <span class="text-[11px] font-bold">${r.enabled !== false ? 'เปิด' : 'ปิด'}</span>
                </label>
              </div>
              <div class="flex gap-2 pt-1">
                <button type="button" onclick="window.ROLE_NURSE.openDiseaseRuleEditorSheet('${esc(r.id)}')" class="flex-1 h-8 rounded-xl bg-white text-ink font-bold text-[11px]">แก้ไขเกณฑ์ / มาตรการ</button>
                <button type="button" onclick="window.ROLE_NURSE.deleteDiseaseRule('${esc(r.id)}')" class="h-8 px-3 rounded-xl bg-rose-50 text-rose-700 font-bold text-[11px]">ลบ</button>
              </div>
            </div>
          `).join('')}
        </div>

        <button type="button" onclick="window.ROLE_NURSE.resetSurveillanceRulesToDefault()" class="w-full h-9 rounded-2xl bg-[#EBF1F6] text-muted font-semibold text-[11px]">คืนค่ารายการโรคมาตรฐาน (10 โรค)</button>
      </div>
    `, false, true, false);
  },

  openDiseaseRuleEditorSheet(ruleId = null) {
    const surv = getSurveillanceConfig(this.app.getCfg());
    const ex = ruleId ? surv.rules.find(r => r.id === ruleId) : null;
    this._diseaseRuleDraft = ex
      ? { ...ex }
      : {
          id: '',
          name: '',
          category: 'atk',
          enabled: true,
          threshold: 2,
          windowDays: 7,
          scope: 'dorm_or_class',
          measure: 'แยกกักตัว ทำความสะอาดพื้นที่ และประสานผู้ปกครอง'
        };
    const d = this._diseaseRuleDraft;

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <h3 class="plp-t-section text-ink">${d.id ? 'แก้ไขโรคเฝ้าระวัง' : 'เพิ่มโรคเฝ้าระวังใหม่'}</h3>
        <button type="button" onclick="window.ROLE_NURSE.openSurveillanceSettingsSheet()" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-4 overflow-y-auto flex-1 text-xs">
        <div class="plp-field">
          <label class="plp-label">ชื่อโรค <span class="text-rose-600">*</span></label>
          <input id="inpDisRuleName" type="text" value="${esc(d.name)}" oninput="window.ROLE_NURSE._diseaseRuleDraft.name=this.value;" placeholder="เช่น โนโรไวรัส, ไข้หวัดใหญ่สายพันธุ์ใหม่..." class="plp-input" />
        </div>

        <div class="space-y-1.5">
          <label class="plp-label">หมวดหมู่</label>
          <div class="grid grid-cols-2 gap-2">
            <button type="button" onclick="window.ROLE_NURSE._diseaseRuleDraft.category='atk';document.getElementById('catBtnAtk').className='h-10 rounded-2xl font-bold bg-[#DC2626] text-white';document.getElementById('catBtnSym').className='h-10 rounded-2xl font-bold bg-[#EBF1F6] text-ink';" id="catBtnAtk" class="h-10 rounded-2xl font-bold ${d.category==='atk'?'bg-[#DC2626] text-white':'bg-[#EBF1F6] text-ink'}">ตรวจยืนยัน ATK</button>
            <button type="button" onclick="window.ROLE_NURSE._diseaseRuleDraft.category='symptom';document.getElementById('catBtnSym').className='h-10 rounded-2xl font-bold bg-[#203A3C] text-white';document.getElementById('catBtnAtk').className='h-10 rounded-2xl font-bold bg-[#EBF1F6] text-ink';" id="catBtnSym" class="h-10 rounded-2xl font-bold ${d.category!=='atk'?'bg-[#203A3C] text-white':'bg-[#EBF1F6] text-ink'}">โรคติดต่อสังเกตอาการ</button>
          </div>
        </div>

        <div class="grid grid-cols-2 gap-2.5">
          <div class="plp-field">
            <label class="plp-label">เกณฑ์แจ้งเตือน (≥ คน)</label>
            <input id="inpDisRuleThreshold" type="number" min="1" max="50" inputmode="numeric" value="${esc(d.threshold)}" oninput="window.ROLE_NURSE._diseaseRuleDraft.threshold=this.value;" class="plp-input tnums font-bold" />
          </div>
          <div class="plp-field">
            <label class="plp-label">ภายในระยะเวลา (วัน)</label>
            <input id="inpDisRuleDays" type="number" min="1" max="60" inputmode="numeric" value="${esc(d.windowDays)}" oninput="window.ROLE_NURSE._diseaseRuleDraft.windowDays=this.value;" class="plp-input tnums font-bold" />
          </div>
        </div>

        <div class="plp-field">
          <label class="plp-label">ขอบเขตการนับระบาด</label>
          <select onchange="window.ROLE_NURSE._diseaseRuleDraft.scope=this.value;" class="plp-select">
            ${Object.entries(SCOPE_LABELS).map(([k, lbl]) => `<option value="${k}" ${d.scope===k?'selected':''}>${lbl}</option>`).join('')}
          </select>
        </div>

        <div class="plp-field">
          <label class="plp-label">ข้อความมาตรการแจ้งเตือน</label>
          <textarea rows="3" oninput="window.ROLE_NURSE._diseaseRuleDraft.measure=this.value;" placeholder="ระบุแนวทางปฏิบัติเมื่อพบการระบาดเกินเกณฑ์..." class="plp-textarea">${esc(d.measure || '')}</textarea>
        </div>
      </div>
      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb flex gap-2">
        <button type="button" onclick="window.ROLE_NURSE.openSurveillanceSettingsSheet()" class="plp-btn plp-btn-secondary flex-1">ย้อนกลับ</button>
        <button type="button" onclick="window.ROLE_NURSE.saveDiseaseRule(this)" class="plp-btn plp-btn-primary flex-[1.5]">บันทึกการตั้งค่าโรค</button>
      </div>
    `, true, false, true);
  },

  async saveDiseaseRule(btnEl) {
    const d = this._diseaseRuleDraft;
    const name = String(d?.name || '').trim();
    const threshold = Number(d?.threshold);
    const windowDays = Number(d?.windowDays);
    if (!name) {
      const inp = document.getElementById('inpDisRuleName');
      if (window.PLP?.setFieldError && inp) window.PLP.setFieldError(inp, 'กรุณากรอกชื่อโรคก่อนบันทึกค่ะ');
      return;
    }
    if (isNaN(threshold) || threshold < 1) {
      const inp = document.getElementById('inpDisRuleThreshold');
      if (window.PLP?.setFieldError && inp) window.PLP.setFieldError(inp, 'กรุณากรอกจำนวนคนตั้งแต่ 1 ขึ้นไปค่ะ');
      return;
    }
    if (isNaN(windowDays) || windowDays < 1) {
      const inp = document.getElementById('inpDisRuleDays');
      if (window.PLP?.setFieldError && inp) window.PLP.setFieldError(inp, 'กรุณากรอกจำนวนวันตั้งแต่ 1 ขึ้นไปค่ะ');
      return;
    }

    const run = async () => {
      const surv = getSurveillanceConfig(this.app.getCfg());
      const curRules = [...surv.rules];
      const nextItem = {
        id: d.id || `dis_${Date.now()}`,
        name,
        category: d.category === 'atk' ? 'atk' : 'symptom',
        enabled: d.enabled !== false,
        threshold,
        windowDays,
        scope: d.scope || 'dorm_or_class',
        measure: String(d.measure || '').trim()
      };
      const idx = curRules.findIndex(r => r.id === nextItem.id);
      if (idx >= 0) curRules[idx] = nextItem;
      else curRules.push(nextItem);

      await FB.saveDocMerge(['config', 'main'], { surveillanceDiseases: curRules });
      if (this.app.config) this.app.config.surveillanceDiseases = curRules;
      await FB.logAudit(`อัปเดตโรคเฝ้าระวัง (พยาบาล): ${name} (≥${threshold} คน/${windowDays} วัน)`);
      this.app.toast(`บันทึก "${name}" เรียบร้อยแล้วค่ะ`, 'success');
      this.openSurveillanceSettingsSheet();
    };
    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังบันทึก...');
    else await run();
  },

  async toggleDiseaseRuleEnabled(ruleId, enabled) {
    const surv = getSurveillanceConfig(this.app.getCfg());
    const nextRules = surv.rules.map(r => r.id === ruleId ? { ...r, enabled: Boolean(enabled) } : r);
    await FB.saveDocMerge(['config', 'main'], { surveillanceDiseases: nextRules });
    if (this.app.config) this.app.config.surveillanceDiseases = nextRules;
    this.openSurveillanceSettingsSheet();
  },

  async deleteDiseaseRule(ruleId) {
    const surv = getSurveillanceConfig(this.app.getCfg());
    const target = surv.rules.find(r => r.id === ruleId);
    if (!target) return;
    const prevRules = [...surv.rules];
    const nextRules = surv.rules.filter(r => r.id !== ruleId);
    await FB.saveDocMerge(['config', 'main'], { surveillanceDiseases: nextRules });
    if (this.app.config) this.app.config.surveillanceDiseases = nextRules;
    this.openSurveillanceSettingsSheet();
    showUndoToast(`ลบโรค "${target.name}" แล้ว`, async () => {
      await FB.saveDocMerge(['config', 'main'], { surveillanceDiseases: prevRules });
      if (this.app.config) this.app.config.surveillanceDiseases = prevRules;
      this.app.toast('คืนค่ารายการโรคเดิมแล้วค่ะ', 'info');
    });
  },

  async resetSurveillanceRulesToDefault() {
    await FB.saveDocMerge(['config', 'main'], { surveillanceDiseases: DEFAULT_SURVEILLANCE_RULES });
    if (this.app.config) this.app.config.surveillanceDiseases = DEFAULT_SURVEILLANCE_RULES;
    this.app.toast('คืนค่ารายการโรคเฝ้าระวังมาตรฐานเรียบร้อยแล้วค่ะ', 'success');
    this.openSurveillanceSettingsSheet();
  },

  async openPathogenAddSheet() {
    if (this.isReadOnly()) return this.app.toast('ข้อมูลย้อนหลังถูกล็อกแล้วค่ะ', 'error');
    await this.ensureAllStudentsLoaded();
    const surv = getSurveillanceConfig(this.app.getCfg());
    this._pathogenForm = {
      studentId: this.allStudentsIndex[0]?.id || '',
      date: this.dateISO,
      diseases: [surv.atk[0] || 'COVID-19'],
      preEntry: false,
      source: 'เรือนพยาบาล'
    };
    this.renderPathogenAddSheet();
  },

  pickPathogenFormDate() {
    openThaiDatePicker({
      value: this._pathogenForm?.date || this.dateISO,
      max: todayISO(),
      title: 'วันที่ตรวจพบเชื้อ',
      onSelect: (iso) => {
        if (!this._pathogenForm) return;
        this._pathogenForm.date = iso;
        const lbl = document.getElementById('pathogenFormDateLbl');
        if (lbl) lbl.textContent = formatThaiDateBE(iso);
        this.app.sheetDirty = true;
      }
    });
  },

  renderPathogenAddSheet() {
    const f = this._pathogenForm;
    const surv = getSurveillanceConfig(this.app.getCfg());
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <h3 class="plp-t-section text-ink">บันทึกผลตรวจ ATK / โรคติดต่อ</h3>
        <button type="button" onclick="APP.requestCloseSheet()" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-4 text-xs overflow-y-auto flex-1">
        <div class="plp-field">
          <label class="plp-label">นักเรียน</label>
          <select onchange="window.ROLE_NURSE._pathogenForm.studentId=this.value;" class="plp-select">
            ${this.allStudentsIndex.map(st => `<option value="${esc(st.id)}" ${f.studentId===st.id?'selected':''}>${esc(formatStudentLabel(st, 'dropdown'))}</option>`).join('')}
          </select>
        </div>
        <div class="plp-field">
          <label class="plp-label">วันที่ตรวจ</label>
          <button type="button" onclick="window.ROLE_NURSE.pickPathogenFormDate()" class="plp-picker-btn w-full tnums">
            <span id="pathogenFormDateLbl">${formatThaiDateBE(f.date)}</span>
            <i data-lucide="calendar" class="w-4 h-4 text-[#3F8897]"></i>
          </button>
        </div>
        <div class="space-y-1.5">
          <label class="plp-label">ตรวจยืนยัน ATK (${surv.atk.length} โรค)</label>
          <div class="flex flex-wrap gap-1.5">
            ${surv.atk.map(dis => {
              const on = f.diseases.includes(dis);
              return `<button type="button" onclick="window.ROLE_NURSE.togglePathogenFormDisDom('${esc(dis)}',this)" class="px-3 py-1.5 rounded-full font-bold ${on ? 'bg-[#DC2626] text-white' : 'bg-[#EBF1F6] text-ink'}">${on ? '✓ ' : ''}${esc(dis)}</button>`;
            }).join('')}
          </div>
          <label class="plp-label pt-1">โรคติดต่อสังเกตอาการ (${surv.symptom.length} โรค)</label>
          <div class="flex flex-wrap gap-1.5">
            ${surv.symptom.map(dis => {
              const on = f.diseases.includes(dis);
              return `<button type="button" onclick="window.ROLE_NURSE.togglePathogenFormDisDom('${esc(dis)}',this)" class="px-3 py-1.5 rounded-full font-bold ${on ? 'bg-[#DC2626] text-white' : 'bg-[#EBF1F6] text-ink'}">${on ? '✓ ' : ''}${esc(dis)}</button>`;
            }).join('')}
          </div>
        </div>
        <label class="flex items-center justify-between p-3.5 rounded-2xl bg-amber-50 text-amber-950 font-semibold">
          <span>พบเชื้อก่อนเข้า รร. (Pre-entry · ไม่นับระบาดใน รร.)</span>
          <input type="checkbox" ${f.preEntry ? 'checked' : ''} onchange="window.ROLE_NURSE._pathogenForm.preEntry=this.checked;" class="w-5 h-5 accent-amber-600" />
        </label>
      </div>
      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb">
        <button type="button" onclick="window.ROLE_NURSE.savePathogenForm(this)" class="plp-btn plp-btn-primary w-full">บันทึกผลตรวจ</button>
      </div>
    `, true, false, true);
  },

  togglePathogenFormDisDom(dis, btnEl) {
    const arr = this._pathogenForm.diseases;
    const i = arr.indexOf(dis);
    if (i === -1) {
      arr.push(dis);
      if (btnEl) {
        btnEl.className = 'px-3 py-1.5 rounded-full font-bold bg-[#DC2626] text-white';
        btnEl.textContent = `✓ ${dis}`;
      }
    } else if (arr.length > 1) {
      arr.splice(i, 1);
      if (btnEl) {
        btnEl.className = 'px-3 py-1.5 rounded-full font-bold bg-[#EBF1F6] text-ink';
        btnEl.textContent = dis;
      }
    }
    this.app.sheetDirty = true;
  },

  async savePathogenForm(btnEl) {
    if (this.isReadOnly()) return;
    const f = this._pathogenForm;
    const st = this.findStudentById(f.studentId);
    if (!st) return;
    const run = async () => {
      await FB.addCollectionDoc('pathogenLogs', {
        date: f.date || this.dateISO,
        studentId: st.id,
        studentName: formatStudentLabel(st, 'dropdown'),
        dormId: st.dormId || '',
        className: st.className || '',
        diseases: [...f.diseases],
        pathogen: f.diseases.join(', '),
        preEntry: Boolean(f.preEntry),
        source: f.preEntry ? 'คัดกรองก่อนเข้า รร. (พยาบาล)' : (f.source || 'เรือนพยาบาล')
      });
      this.app.closeSheet(true);
      this.app.toast('บันทึกผลตรวจเรียบร้อยแล้วค่ะ', 'success');
    };
    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังบันทึก...');
    else await run();
  },

  /* ========================================================================
   * แท็บ 4: ประวัติรายบุคคล (พร้อม Skeleton Shimmer)
   * ======================================================================== */
  renderHistoryTab(root) {
    const sel = this.findStudentById(this.historySelectedSid);
    if (sel) {
      root.innerHTML = `
        <div class="space-y-4 text-xs plp-fade-enter">
          <section class="soft-card p-4 space-y-3">
            <div class="flex items-center justify-between gap-2">
              <button type="button" onclick="window.ROLE_NURSE.historySelectedSid='';window.APP.render();" class="h-9 px-3 rounded-2xl bg-[#EBF1F6] text-ink font-bold flex items-center gap-1">
                <i data-lucide="arrow-left" class="w-3.5 h-3.5"></i> <span>เปลี่ยนคน</span>
              </button>
              <div class="flex items-center gap-1.5">
                <button type="button" onclick="window.ROLE_NURSE.openAppointmentSheet('${esc(sel.id)}')" class="h-9 px-3 rounded-2xl bg-[#EBF1F6] text-[#203A3C] font-bold">วันนัดแพทย์</button>
                <button type="button" onclick="window.ROLE_NURSE.openEmergencyById('${esc(sel.id)}')" class="h-9 px-3 rounded-2xl bg-rose-50 text-rose-800 font-bold">การ์ดฉุกเฉิน</button>
              </div>
            </div>

            <div class="flex items-center gap-3 p-3 rounded-2xl bg-[#F2F7FD]">
              ${avatarHTML(sel, 'sm')}
              <div class="min-w-0">
                <h3 class="plp-t-card truncate">${formatStudentNameHTML(sel)}</h3>
                <p class="text-[11px] text-muted tnums">${sel.isDayStudent ? 'ไป-กลับ' : `หอ${esc(sel.dormShort || '')}`}</p>
              </div>
            </div>

            ${this.historyLoading ? renderSkeletonListHTML(3) : `
              <div class="space-y-2 plp-fade-enter">
                ${this.historyRowsCache.map(r => `
                  <div class="p-3 rounded-2xl bg-[#F2F7FD] space-y-0.5">
                    <div class="flex items-center justify-between gap-2">
                      <b class="text-ink tnums">${formatThaiDate(r.date)} ${r.time ? `· ${esc(r.time)} น.` : ''}</b>
                      <span class="plp-badge plp-badge-neutral !bg-white">${esc(normalizeCaseStatus(r.status) || '-')}</span>
                    </div>
                    ${(() => {
                      const symMaster = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;
                      const cleaned = parseKnownMultiSelect(r.symptoms, symMaster).filter(s => s && s !== '-' && !/^["'\s,]+$/.test(s));
                      return cleaned.length ? `<p class="font-semibold text-ink">${esc(cleaned.join(' · '))}</p>` : '';
                    })()}
                    ${r.service ? `<p class="text-muted whitespace-pre-line">การดูแล: ${esc(r.service)}</p>` : ''}
                    ${r.hospital ? `<p class="text-rose-700 font-semibold">ส่งต่อ รพ.: ${esc(r.hospital)}</p>` : ''}
                  </div>
                `).join('') || '<p class="text-center text-muted py-4">ไม่พบประวัติย้อนหลัง</p>'}
              </div>
            `}
          </section>
        </div>
      `;
      return;
    }

    const classOptions = [...new Set(this.allStudentsIndex.map(s => s.className).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th'));

    root.innerHTML = `
      <div class="space-y-4 text-xs plp-fade-enter">
        <section class="soft-card p-4 space-y-2.5">
          <h2 class="plp-t-card text-ink">ค้นหาประวัติการเจ็บป่วยรายบุคคล</h2>
          <div class="relative">
            <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2"></i>
            <input type="search" value="${esc(this.historySearch)}" oninput="window.ROLE_NURSE.filterHistoryDom(this.value)" placeholder="พิมพ์ชื่อเล่น ชื่อจริง หรือห้อง..." class="w-full h-11 bg-[#EBF1F6] rounded-2xl pl-10 pr-4 text-sm text-ink outline-none" />
          </div>
          <div class="grid grid-cols-2 gap-2">
            <select onchange="window.ROLE_NURSE.historyDormFilter=this.value;window.ROLE_NURSE.filterHistoryDom(window.ROLE_NURSE.historySearch);" class="plp-select !min-h-[40px] !py-1.5 text-xs font-semibold">
              <option value="all" ${this.historyDormFilter==='all'?'selected':''}>ทุกหอนอน</option>
              ${DORMS.map(dm => `<option value="${dm.id}" ${this.historyDormFilter===dm.id?'selected':''}>หอ${dm.short}</option>`).join('')}
              <option value="day" ${this.historyDormFilter==='day'?'selected':''}>ไป-กลับ</option>
            </select>
            <select onchange="window.ROLE_NURSE.historyClassFilter=this.value;window.ROLE_NURSE.filterHistoryDom(window.ROLE_NURSE.historySearch);" class="plp-select !min-h-[40px] !py-1.5 text-xs font-semibold">
              <option value="all" ${this.historyClassFilter==='all'?'selected':''}>ทุกห้องเรียน</option>
              ${classOptions.map(cn => `<option value="${esc(cn)}" ${this.historyClassFilter===cn?'selected':''}>${esc(cn)}</option>`).join('')}
            </select>
          </div>
        </section>

        <section id="nurseHistoryListBox" class="soft-card overflow-hidden divide-y divide-line/60"></section>
      </div>
    `;
    this.filterHistoryDom(this.historySearch);
  },

  filterScreeningDom(qVal) {
    this.screeningSearch = qVal;
    const q = qVal.trim().toLowerCase();
    document.querySelectorAll('[data-scr-row]').forEach(el => {
      const hay = el.getAttribute('data-hay') || '';
      el.style.display = (!q || hay.includes(q)) ? '' : 'none';
    });
  },

  filterPathogenDom(qVal) {
    this.pathogenSearch = qVal;
    const q = qVal.trim().toLowerCase();
    document.querySelectorAll('[data-path-row]').forEach(el => {
      const hay = el.getAttribute('data-hay') || '';
      el.style.display = (!q || hay.includes(q)) ? '' : 'none';
    });
  },

  filterHistoryDom(qVal) {
    this.historySearch = qVal || '';
    const box = document.getElementById('nurseHistoryListBox');
    if (!box) return;
    const q = this.historySearch.trim().toLowerCase();
    const list = this.allStudentsIndex.filter(st => {
      if (this.historyDormFilter !== 'all' && st.dormId !== this.historyDormFilter) return false;
      if (this.historyClassFilter !== 'all' && st.className !== this.historyClassFilter) return false;
      if (q && !`${st.nickname} ${st.fullName || ''} ${st.fullNameNoTitle} ${st.className} ${st.dormShort || ''}`.toLowerCase().includes(q)) return false;
      return true;
    }).slice(0, 50);

    box.innerHTML = list.map(st => `
      <button type="button" onclick="window.ROLE_NURSE.openStudentHistoryById('${esc(st.id)}')" class="w-full py-3 px-4 bg-white flex items-center justify-between gap-2 text-left hover:bg-[#F2F7FD] transition">
        <div class="flex items-center gap-2.5 min-w-0">
          ${avatarHTML(st, 'sm')}
          <div class="min-w-0">
            <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
            <p class="text-[11px] text-muted truncate">${st.isDayStudent ? 'ไป-กลับ' : `หอ${esc(st.dormShort || '')}`}</p>
          </div>
        </div>
        <i data-lucide="chevron-right" class="w-4 h-4 text-muted shrink-0"></i>
      </button>
    `).join('') || '<p class="text-center text-muted py-6 bg-white">ไม่พบรายชื่อนักเรียนที่ตรงกับตัวกรอง</p>';
    if (window.lucide) lucide.createIcons();
  },

  async loadHistoryForStudent(sid) {
    this.historyLoading = true;
    this.app.render();
    try {
      this.historyRowsCache = await FB.getStudentIllnessHistoryCached(sid, false);
    } catch (_) {
      this.historyRowsCache = [];
    } finally {
      this.historyLoading = false;
      this.app.render();
    }
  },

  /* ========================================================================
   * แท็บ 5: สถิติ และ การกินยาและนอน (เช็กมื้อยาตามเวลาจริง)
   * ======================================================================== */
  getStatsMonthKey() {
    const yCE = (Number(this.statsYearBE) || 2569) - 543;
    const mStr = String((Number(this.statsMonthIdx) || 0) + 1).padStart(2, '0');
    return `${yCE}-${mStr}`;
  },

  getPeriodMonthKeys() {
    const yCE = (Number(this.statsYearBE) || 2569) - 543;
    if (this.statsGranularity === 'month') {
      return [this.getStatsMonthKey()];
    }
    if (this.statsGranularity === 'term') {
      if (this.statsTerm === '1') {
        return [5, 6, 7, 8, 9, 10].map(m => `${yCE}-${String(m).padStart(2, '0')}`);
      }
      return [
        `${yCE}-11`, `${yCE}-12`,
        `${yCE + 1}-01`, `${yCE + 1}-02`, `${yCE + 1}-03`, `${yCE + 1}-04`
      ];
    }
    return [
      ...[5, 6, 7, 8, 9, 10, 11, 12].map(m => `${yCE}-${String(m).padStart(2, '0')}`),
      ...[1, 2, 3, 4].map(m => `${yCE + 1}-${String(m).padStart(2, '0')}`)
    ];
  },

  getStatsRangeISO() {
    const yms = this.getPeriodMonthKeys();
    const firstYm = yms[0];
    const lastYm = yms[yms.length - 1];
    const [ly, lm] = lastYm.split('-').map(Number);
    const lastDay = new Date(ly, lm, 0).getDate();
    const label = this.statsGranularity === 'month'
      ? `${THAI_MONTHS_FULL[this.statsMonthIdx]} ${this.statsYearBE}`
      : this.statsGranularity === 'term'
        ? `ภาคเรียนที่ ${this.statsTerm} ปีการศึกษา ${this.statsYearBE}`
        : `ปีการศึกษา ${this.statsYearBE}`;
    return { start: `${firstYm}-01`, end: `${lastYm}-${String(lastDay).padStart(2, '0')}`, label };
  },

  async loadStatsForCurrentPeriod(forceRefresh = false) {
    const yms = this.getPeriodMonthKeys();
    const missing = forceRefresh ? yms : yms.filter(ym => !this.monthlyStatsCache[ym]);
    if (missing.length) {
      this.statsLoading = true;
      if (this.tab === 'stats') this.app.render();
      const symMaster = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;

      await Promise.all(missing.map(async ym => {
        try {
          let data = typeof FB.getMonthlyStatsCached === 'function'
            ? await FB.getMonthlyStatsCached(ym, forceRefresh)
            : await FB.getDocOnce(['infirmaryMonthlyStats', ym]);
          if (!data && forceRefresh && typeof FB.recomputeMonthlyStatsForMonth === 'function') {
            data = await FB.recomputeMonthlyStatsForMonth(ym, symMaster);
          }
          this.monthlyStatsCache[ym] = data || { ym, _empty: true };
        } catch (_) {
          this.monthlyStatsCache[ym] = { ym, _empty: true };
        }
      }));
      this.statsLoading = false;
    }

    const curYm = this.getStatsMonthKey();
    this.monthlyStatsMonthKey = curYm;
    this.monthlyStatsDoc = this.monthlyStatsCache[curYm] || null;

    if (this.tab === 'stats') {
      this.app.render();
      if (this.statsSubTab === 'sar') this.renderSarCharts();
      else this.loadMedsAndSleepStats();
    }
  },

  aggregateStatsForPeriod() {
    const yms = this.getPeriodMonthKeys();
    const holidays = this.app.getCfg().holidays || [];
    const dormIds = [...DORMS.map(d => d.id), 'day'];
    const dormCnt = {};
    dormIds.forEach(id => { dormCnt[id] = 0; });
    const symCnt = {};
    const diseaseCounts = {};
    const peakHours = { morning: 0, lateMorning: 0, noon: 0, afternoon: 0, afterHours: 0 };
    const freqMap = {};
    const refStats = { opd: 0, dormCare: 0, admit: 0, refer: 0, home: 0, referDurationTotalMins: 0, referDurationCount: 0 };

    let totalVisits = 0, uniqueSum = 0;
    let workDayVisits = 0, workDaysWithData = 0, totalCalendarWorkdays = 0;
    let holidayVisits = 0, holidaysWithData = 0, totalCalendarHolidays = 0;
    let peakDayCount = 0, peakDayISO = '';

    const monthlySeries = yms.map(ym => {
      const [yy, mm] = ym.split('-').map(Number);
      const row = { ym, label: `${THAI_MONTHS_SHORT[mm - 1]} ${String(yy + 543).slice(-2)}`, counts: {} };
      dormIds.forEach(id => { row.counts[id] = 0; });
      return row;
    });

    yms.forEach((ym, mIdx) => {
      const [yy, mm] = ym.split('-').map(Number);
      const dLen = new Date(yy, mm, 0).getDate();
      for (let d = 1; d <= dLen; d++) {
        const iso = `${ym}-${String(d).padStart(2, '0')}`;
        if (isHolidayOrWeekend(iso, holidays)) totalCalendarHolidays++;
        else totalCalendarWorkdays++;
      }

      const stDoc = this.monthlyStatsCache[ym];
      if (!stDoc || stDoc._empty) return;

      totalVisits += (stDoc.totalVisits ?? stDoc.totalCases ?? 0);
      uniqueSum += (stDoc.uniqueCount || 0);

      dormIds.forEach(id => {
        const v = stDoc.dormCnt?.[id] || 0;
        dormCnt[id] += v;
        monthlySeries[mIdx].counts[id] = v;
      });

      Object.entries(stDoc.symCnt || {}).forEach(([k, v]) => {
        const ck = String(k || '').replace(/[\[\]"'“”‘’\x60´]/g, '').replace(/^[\s,;:\-]+|[\s,;:\-]+$/g, '').trim();
        if (!ck || ck === '-') return;
        symCnt[ck] = (symCnt[ck] || 0) + v;
      });

      Object.entries(stDoc.diseaseCounts || {}).forEach(([k, v]) => {
        diseaseCounts[k] = (diseaseCounts[k] || 0) + v;
      });

      Object.keys(peakHours).forEach(k => {
        peakHours[k] += (stDoc.peakHours?.[k] || 0);
      });

      (stDoc.frequentVisitors || []).forEach(fv => {
        const key = fv.id || fv.name;
        if (!freqMap[key]) freqMap[key] = { ...fv, count: 0 };
        freqMap[key].count += (fv.count || 0);
      });

      const r = stDoc.refStats || {};
      refStats.opd += (r.opd || 0);
      refStats.dormCare += (r.dormCare || 0);
      refStats.admit += (r.admit || 0);
      refStats.refer += (r.refer || 0);
      refStats.home += (r.home || 0);
      refStats.referDurationTotalMins += (r.referDurationTotalMins || 0);
      refStats.referDurationCount += (r.referDurationCount || 0);

      for (let d = 1; d <= dLen; d++) {
        let dayCnt = Array.isArray(stDoc.dailyTotal) ? (stDoc.dailyTotal[d - 1] || 0) : 0;
        if (!Array.isArray(stDoc.dailyTotal) && stDoc.dailyStack) {
          dormIds.forEach(id => { dayCnt += (stDoc.dailyStack[id]?.[d - 1] || 0); });
        }
        if (dayCnt > 0) {
          const iso = `${ym}-${String(d).padStart(2, '0')}`;
          if (dayCnt > peakDayCount) { peakDayCount = dayCnt; peakDayISO = iso; }
          if (isHolidayOrWeekend(iso, holidays)) {
            holidayVisits += dayCnt;
            holidaysWithData++;
          } else {
            workDayVisits += dayCnt;
            workDaysWithData++;
          }
        }
      }
    });

    const topStudentsList = Object.values(freqMap).sort((a, b) => b.count - a.count).slice(0, 3);
    const peakDayLabel = peakDayISO ? `${formatThaiDate(peakDayISO)} (${peakDayCount} ครั้ง)` : '-';
    const refAvgMins = refStats.referDurationCount ? Math.round(refStats.referDurationTotalMins / refStats.referDurationCount) : 0;

    return {
      yms,
      totalVisits,
      uniqueCount: uniqueSum,
      dormCnt,
      symCnt,
      diseaseCounts,
      peakHours,
      refStats,
      refAvgMins,
      workDayVisits,
      workDaysWithData,
      totalCalendarWorkdays,
      holidayVisits,
      holidaysWithData,
      totalCalendarHolidays,
      peakDayLabel,
      topStudentsList,
      monthlySeries,
      singleDoc: yms.length === 1 ? (this.monthlyStatsCache[yms[0]] || null) : null
    };
  },

  async loadMedsAndSleepStats() {
    if (this._medsWeekLoaded === this.dateISO) return;
    this._medsWeekLoaded = this.dateISO;
    await this.ensureAllMedicalLoaded();
    const wkId = getWeekId(this.dateISO);
    const sleepMap = {};
    const privMap = {};
    await Promise.all(DORMS.map(async dm => {
      const [sDoc, pDoc] = await Promise.all([
        FB.getDocOnce(['sleepLogs', `${wkId}_${dm.id}`]).catch(() => null),
        FB.getDocOnce(['dailyDormPrivate', `${this.dateISO}_${dm.id}`]).catch(() => null)
      ]);
      if (sDoc) sleepMap[dm.id] = sDoc;
      if (pDoc) privMap[dm.id] = pDoc;
    }));
    this.sleepWeekDocs = sleepMap;
    this.dormPrivWeekDocs = privMap;
    if (this.tab === 'stats' && this.statsSubTab === 'meds') this.app.render();
  },

  renderStatsTab(root) {
    const isMonth = this.statsGranularity === 'month';
    const range = this.getStatsRangeISO();
    const agg = this.aggregateStatsForPeriod();

    const avgWorkOpen = agg.workDaysWithData ? (agg.workDayVisits / agg.workDaysWithData).toFixed(2) : '0.00';
    const avgHolOpen = agg.holidaysWithData ? (agg.holidayVisits / agg.holidaysWithData).toFixed(2) : '0.00';
    const avgWorkAll = agg.totalCalendarWorkdays ? (agg.workDayVisits / agg.totalCalendarWorkdays).toFixed(2) : '0.00';
    const avgHolAll = agg.totalCalendarHolidays ? (agg.holidayVisits / agg.totalCalendarHolidays).toFixed(2) : '0.00';

    const peakSlots = [
      { lbl: 'เช้า', sub: '06.00-09.00', cnt: agg.peakHours.morning || 0 },
      { lbl: 'สาย', sub: '09.00-12.00', cnt: agg.peakHours.lateMorning || 0 },
      { lbl: 'เที่ยง', sub: '12.00-14.00', cnt: agg.peakHours.noon || 0 },
      { lbl: 'บ่าย', sub: '14.00-17.00', cnt: agg.peakHours.afternoon || 0 },
      { lbl: 'นอกเวลา', sub: 'หลัง 17.00', cnt: agg.peakHours.afterHours || 0 }
    ];
    const maxPeak = Math.max(1, ...peakSlots.map(p => p.cnt));

    const topSymRows = Object.entries(agg.symCnt).sort((a, b) => b[1] - a[1]).slice(0, 8);
    const maxSymCnt = Math.max(1, ...topSymRows.map(x => x[1]));

    const pathogenMap = { ...agg.diseaseCounts };
    this.pathogenLogs.filter(p => !p.preEntry && (p.date || '') >= range.start && (p.date || '') <= range.end).forEach(p => {
      const arr = p.diseases || (p.pathogen ? [p.pathogen] : []);
      arr.forEach(d => { if (!pathogenMap[d]) pathogenMap[d] = 0; pathogenMap[d] = Math.max(pathogenMap[d], 1); });
    });
    const pathogenEntries = Object.entries(pathogenMap).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);

    root.innerHTML = `
      <div class="space-y-4 text-xs plp-fade-enter">
        <div class="bg-[#EBF1F6] p-1 rounded-2xl grid grid-cols-2 gap-1">
          <button type="button" onclick="window.ROLE_NURSE.statsSubTab='sar';window.APP.render();window.ROLE_NURSE.renderSarCharts();" class="py-2 rounded-xl font-bold transition ${this.statsSubTab==='sar'?'bg-white text-ink plp-elevated':'text-muted'}">สถิติ</button>
          <button type="button" onclick="window.ROLE_NURSE.statsSubTab='meds';window.ROLE_NURSE.loadMedsAndSleepStats();window.APP.render();" class="py-2 rounded-xl font-bold transition ${this.statsSubTab==='meds'?'bg-white text-ink plp-elevated':'text-muted'}">การกินยาและนอน</button>
        </div>

        ${this.statsSubTab === 'meds' ? this.renderMedsAndSleepSubTabHTML() : `
          <section class="soft-card p-3.5 space-y-2.5">
            <div class="bg-[#EBF1F6] p-1 rounded-2xl grid grid-cols-3 gap-1">
              ${[['month','รายเดือน'],['term','รายภาคเรียน'],['year','รายปีการศึกษา']].map(([gk, glbl]) => {
                const on = this.statsGranularity === gk;
                return `<button type="button" onclick="window.ROLE_NURSE.statsGranularity='${gk}';window.ROLE_NURSE.loadStatsForCurrentPeriod();" class="py-1.5 rounded-xl font-bold transition ${on ? 'bg-white text-ink plp-elevated' : 'text-muted'}">${glbl}</button>`;
              }).join('')}
            </div>

            <div class="flex items-center gap-1.5">
              ${this.statsGranularity === 'month' ? `
                <select onchange="window.ROLE_NURSE.statsMonthIdx=Number(this.value);window.ROLE_NURSE.loadStatsForCurrentPeriod();" class="flex-1 h-10 bg-[#EBF1F6] rounded-2xl px-3 font-semibold text-ink outline-none">
                  ${THAI_MONTHS_FULL.map((mn, idx) => `<option value="${idx}" ${this.statsMonthIdx===idx?'selected':''}>${mn}</option>`).join('')}
                </select>
                <input type="number" value="${this.statsYearBE}" onchange="window.ROLE_NURSE.statsYearBE=Number(this.value)||2569;window.ROLE_NURSE.loadStatsForCurrentPeriod();" class="w-20 h-10 bg-[#EBF1F6] rounded-2xl px-2 font-semibold text-ink outline-none tnums text-center" />
              ` : this.statsGranularity === 'term' ? `
                <select onchange="window.ROLE_NURSE.statsTerm=this.value;window.ROLE_NURSE.loadStatsForCurrentPeriod();" class="flex-1 h-10 bg-[#EBF1F6] rounded-2xl px-3 font-semibold text-ink outline-none">
                  <option value="1" ${this.statsTerm==='1'?'selected':''}>ภาคเรียนที่ 1</option>
                  <option value="2" ${this.statsTerm==='2'?'selected':''}>ภาคเรียนที่ 2</option>
                </select>
                <input type="number" value="${this.statsYearBE}" onchange="window.ROLE_NURSE.statsYearBE=Number(this.value)||2569;window.ROLE_NURSE.loadStatsForCurrentPeriod();" class="w-20 h-10 bg-[#EBF1F6] rounded-2xl px-2 font-semibold text-ink outline-none tnums text-center" />
              ` : `
                <input type="number" value="${this.statsYearBE}" onchange="window.ROLE_NURSE.statsYearBE=Number(this.value)||2569;window.ROLE_NURSE.loadStatsForCurrentPeriod();" class="flex-1 h-10 bg-[#EBF1F6] rounded-2xl px-3 font-semibold text-ink outline-none tnums" />
              `}
              <button type="button" onclick="window.ROLE_NURSE.loadStatsForCurrentPeriod(true)" ${this.statsLoading ? 'disabled' : ''} class="shrink-0 w-10 h-10 rounded-2xl bg-[#EBF1F6] text-ink flex items-center justify-center" title="อัปเดตสถิติล่าสุด">
                <i data-lucide="refresh-cw" class="w-4 h-4 ${this.statsLoading ? 'animate-spin' : ''}"></i>
              </button>
              <button type="button" onclick="window.ROLE_NURSE.exportNurseExcel()" ${this.exportingExcel ? 'disabled' : ''} class="shrink-0 h-10 px-3 rounded-2xl bg-[#203A3C] text-white font-bold text-xs flex items-center gap-1">
                <i data-lucide="file-spreadsheet" class="w-3.5 h-3.5"></i> <span>${this.exportingExcel ? '...' : 'Excel'}</span>
              </button>
            </div>
          </section>

          ${this.statsLoading ? renderSkeletonListHTML(3) : `
            <div class="grid grid-cols-2 gap-3 tnums">
              <div class="rounded-[24px] p-4 bg-[#203A3C] text-white plp-elevated">
                <p class="text-[11.5px] text-white/75">${isMonth ? 'เจ็บป่วย (รายคน)' : 'สะสมรายคน'}</p>
                <p class="font-bold text-2xl mt-1">${agg.uniqueCount} <span class="text-xs font-normal text-white/75">คน</span></p>
              </div>
              <div class="rounded-[24px] p-4 bg-[#3F8897] text-white plp-elevated">
                <p class="text-[11.5px] text-white/80">รับบริการทั้งหมด</p>
                <p class="font-bold text-2xl mt-1">${agg.totalVisits} <span class="text-xs font-normal text-white/80">ครั้ง</span></p>
              </div>
            </div>

            <div class="grid grid-cols-2 gap-3 tnums">
              <div class="soft-card p-4">
                <p class="text-[11.5px] text-muted">วันทำการ (${agg.workDaysWithData} วัน)</p>
                <p class="font-bold text-2xl text-[#2B79AE] mt-1">${agg.workDayVisits} <span class="text-xs font-normal text-muted">ครั้ง</span></p>
                <p class="text-[11px] text-muted mt-1">เฉลี่ยวันเปิด ${avgWorkOpen} · ทุกวัน ${avgWorkAll}</p>
              </div>
              <div class="soft-card p-4">
                <p class="text-[11.5px] text-muted">วันหยุด (${agg.holidaysWithData} วัน)</p>
                <p class="font-bold text-2xl text-[#B35C16] mt-1">${agg.holidayVisits} <span class="text-xs font-normal text-muted">ครั้ง</span></p>
                <p class="text-[11px] text-muted mt-1">เฉลี่ยวันเปิด ${avgHolOpen} · ทุกวัน ${avgHolAll}</p>
              </div>
            </div>

            <section class="soft-card p-4 space-y-2.5 tnums">
              <div class="flex justify-between gap-2"><span class="text-muted">วันที่มีเคสมากสุด</span><b class="text-[#2B79AE] text-right">${esc(agg.peakDayLabel)}</b></div>
              <div class="pt-1 border-t border-line/60 space-y-1">
                <p class="text-muted font-semibold">นักเรียนใช้บริการมากสุด (Top 3)</p>
                ${(agg.topStudentsList || []).length ? agg.topStudentsList.map((s, idx) => `
                  <div class="flex justify-between gap-2">
                    <span class="text-ink truncate">${idx + 1}. ${esc(s.name)} <span class="text-muted">${esc(s.className || '')}</span></span>
                    <b class="text-[#203A3C] shrink-0">${s.count} ครั้ง</b>
                  </div>
                `).join('') : '<p class="text-muted">-</p>'}
              </div>
            </section>

            <section class="soft-card p-4 bg-rose-50/55 space-y-2">
              <h3 class="plp-t-card text-rose-900">สรุปโรคระบาด / โรคติดต่อในโรงเรียน</h3>
              ${pathogenEntries.length ? `
                <div class="flex flex-wrap gap-1.5">
                  ${pathogenEntries.map(([k, v]) => `<span class="plp-badge plp-badge-red !bg-white tnums">${esc(k)}: ${v} ราย</span>`).join('')}
                </div>
              ` : '<p class="text-muted">ไม่พบรายงานโรคระบาด/โรคติดต่อในช่วงเวลานี้</p>'}
            </section>

            <section class="soft-card p-4 space-y-2">
              <h3 class="plp-t-card text-ink">รายหอนอน</h3>
              <div class="h-48"><canvas id="nurseDormChart"></canvas></div>
            </section>

            <section class="soft-card p-4 space-y-2">
              <h3 class="plp-t-card text-ink">${isMonth ? 'รายวัน (จำแนกตามหอ)' : 'รายเดือน (จำแนกตามหอ)'}</h3>
              <div class="h-52"><canvas id="nurseDailyChart"></canvas></div>
            </section>

            <section class="soft-card p-4 space-y-2.5 tnums">
              <h3 class="plp-t-card text-ink">ข้อมูลการดูแลและส่งต่อ</h3>
              <div class="grid grid-cols-2 gap-2">
                <div class="p-3 rounded-2xl bg-[#F2F7FD] flex items-center justify-between"><span class="text-ink">ไป-กลับเรือนพยบ.</span><b class="text-sm text-[#2B79AE]">${agg.refStats.opd || 0}</b></div>
                <div class="p-3 rounded-2xl bg-[#FCF2E8] flex items-center justify-between"><span class="text-ink">ดูแลที่เรือนนอน</span><b class="text-sm text-[#B35C16]">${agg.refStats.dormCare || 0}</b></div>
                <div class="p-3 rounded-2xl bg-[#F2F7FD] flex items-center justify-between"><span class="text-ink">นอน/พักสังเกต</span><b class="text-sm text-ink">${agg.refStats.admit || 0}</b></div>
                <div class="p-3 rounded-2xl bg-[#F2EFFB] flex items-center justify-between"><span class="text-ink">ส่งกลับบ้าน</span><b class="text-sm text-[#7A5EC2]">${agg.refStats.home || 0}</b></div>
              </div>
              <button type="button" onclick="window.ROLE_NURSE.openReferListSheet()" class="w-full p-3 rounded-2xl bg-[#FCEEEF] flex items-center justify-between text-[#9A313F] font-semibold active:scale-[0.99] transition">
                <span>ส่งต่อโรงพยาบาล</span>
                <span class="flex items-center gap-1"><b class="text-sm tnums">${agg.refStats.refer || 0} ครั้ง</b><i data-lucide="chevron-right" class="w-4 h-4"></i></span>
              </button>
              ${agg.refStats.referDurationCount ? `
                <p class="text-[11px] text-muted">เวลาส่งต่อ รพ. เฉลี่ย ${formatDurationThai(agg.refAvgMins)} · รวม ${formatDurationThai(agg.refStats.referDurationTotalMins)}</p>
              ` : ''}
            </section>

            <section class="soft-card p-4 space-y-2.5 tnums">
              <h3 class="plp-t-card text-ink">ช่วงเวลาที่เคสหนาแน่น</h3>
              <div class="grid grid-cols-5 gap-1 text-center">
                ${peakSlots.map(ps => {
                  const ratio = ps.cnt / maxPeak;
                  const bg = ps.cnt === 0 ? '#F2F7FD' : ratio >= 0.75 ? '#203A3C' : ratio >= 0.4 ? '#3F8897' : '#CDE59F';
                  const fg = ratio >= 0.4 ? '#FFFFFF' : '#203A3C';
                  return `
                    <div class="py-2 px-1 rounded-2xl" style="background:${bg};color:${fg};">
                      <p class="font-bold text-base leading-none">${ps.cnt}</p>
                      <p class="text-[10px] font-semibold mt-1">${ps.lbl}</p>
                      <p class="text-[8.5px] opacity-80 leading-tight mt-0.5">${ps.sub}</p>
                    </div>
                  `;
                }).join('')}
              </div>
            </section>

            <section class="soft-card p-4 space-y-2.5 tnums">
              <h3 class="plp-t-card text-ink">อันดับกลุ่มอาการ</h3>
              ${topSymRows.map(([sym, cnt], idx) => {
                const pct = Math.max(8, Math.round((cnt / maxSymCnt) * 100));
                const barCol = idx === 0 ? '#203A3C' : idx === 1 ? '#3F8897' : '#7AAAB4';
                return `
                  <div class="space-y-1">
                    <div class="flex justify-between text-xs"><span class="font-semibold text-ink">${idx + 1}. ${esc(sym)}</span><b>${cnt}</b></div>
                    <div class="w-full h-2 rounded-full bg-[#EBF1F6] overflow-hidden"><div class="h-full rounded-full" style="width:${pct}%;background:${barCol};"></div></div>
                  </div>
                `;
              }).join('') || '<p class="text-muted">ยังไม่มีข้อมูลอาการในช่วงเวลานี้</p>'}
            </section>
          `}
        `}
      </div>
    `;

    if (this.statsSubTab === 'sar' && !this.statsLoading) {
      setTimeout(() => this.renderSarCharts(), 40);
    }
  },

  renderMedsAndSleepSubTabHTML() {
    const incompleteMeds = [];
    const lowSleepList = [];
    const isPastDay = this.dateISO < todayISO();
    const curHHMM = nowHHMM();

    const mealsToCheck = [];
    if (isPastDay || curHHMM >= '09:00') mealsToCheck.push({ key: 'morning', label: 'เช้า' });
    if (isPastDay || curHHMM >= '13:30') mealsToCheck.push({ key: 'afternoon', label: 'กลางวัน' });
    if (isPastDay || curHHMM >= '19:00') mealsToCheck.push({ key: 'evening', label: 'เย็น' });
    if (isPastDay || curHHMM >= '21:30') mealsToCheck.push({ key: 'bedtime', label: 'ก่อนนอน' });

    this.allStudentsIndex.forEach(st => {
      if (st.isDayStudent) return;
      const pub = this.dormPubTodayMap[st.dormId] || {};
      if ((pub.statuses?.[st.id] || 'IN_SCHOOL') === 'AT_HOME') return;

      const priv = this.dormPrivWeekDocs[st.dormId] || {};
      const meds = priv.medLogs || {};
      const activeMeds = this.allMedicalMap[st.id]?.activeMeds || [];
      const missedMeals = [];

      mealsToCheck.forEach(m => {
        const hasScheduledDose = activeMeds.some(am => am.doses && am.doses[m.key]);
        if (hasScheduledDose && meds[m.key]?.[st.id] !== 'กินแล้ว') {
          missedMeals.push(m.label);
        }
      });

      if (missedMeals.length) {
        incompleteMeds.push({ st, detail: `ยังไม่กินมื้อ${missedMeals.join(', ')}` });
      }

      const sl = this.sleepWeekDocs[st.dormId]?.entries?.[st.id];
      if (sl && typeof sl.hours === 'number' && sl.hours < 8) {
        lowSleepList.push({ st, detail: `นอน ${sl.hours} ชม.` });
      }
    });

    const showMed = this.medsFilterType === 'all' || this.medsFilterType === 'med';
    const showSleep = this.medsFilterType === 'all' || this.medsFilterType === 'sleep';

    return `
      <div class="space-y-4">
        <div class="flex gap-1.5">
          ${[['all','ทั้งหมด'],['med','กินยาไม่ครบ'],['sleep','นอนต่ำกว่าเกณฑ์']].map(([k, l]) => `
            <button type="button" onclick="window.ROLE_NURSE.medsFilterType='${k}';window.APP.render();" class="h-8 px-3 rounded-full text-[11px] font-bold transition ${this.medsFilterType===k ? 'bg-[#203A3C] text-white' : 'bg-white text-ink'}">${l}</button>
          `).join('')}
        </div>

        ${showMed ? `
          <section class="soft-card p-4 space-y-2.5">
            <div class="flex items-center justify-between gap-2">
              <h3 class="plp-t-card text-ink tnums">นักเรียนกินยาไม่ครบ (${incompleteMeds.length})</h3>
              <span class="text-[10.5px] text-muted">${mealsToCheck.length ? `เช็กมื้อ: ${mealsToCheck.map(m => m.label).join('·')}` : 'ยังไม่ถึงเวลาเช็กมื้อเช้า'}</span>
            </div>
            ${incompleteMeds.map(({ st, detail }) => `
              <div class="p-3 rounded-2xl bg-[#F2F7FD] flex items-center justify-between gap-2">
                <div class="flex items-center gap-2.5 min-w-0">
                  ${avatarHTML(st, 'sm')}
                  <div class="min-w-0">
                    <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
                    <p class="text-[11px] text-muted truncate">หอ${esc(st.dormShort || '')}</p>
                  </div>
                </div>
                <span class="plp-badge plp-badge-red shrink-0">${esc(detail)}</span>
              </div>
            `).join('') || '<p class="text-center text-muted py-3">ครบทุกคน ✓</p>'}
          </section>
        ` : ''}

        ${showSleep ? `
          <section class="soft-card p-4 space-y-2.5">
            <h3 class="plp-t-card text-ink tnums">นักเรียนนอนต่ำกว่าเกณฑ์ (${lowSleepList.length})</h3>
            ${lowSleepList.map(({ st, detail }) => `
              <div class="p-3 rounded-2xl bg-[#F2F7FD] flex items-center justify-between gap-2">
                <div class="flex items-center gap-2.5 min-w-0">
                  ${avatarHTML(st, 'sm')}
                  <div class="min-w-0">
                    <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
                    <p class="text-[11px] text-muted truncate">หอ${esc(st.dormShort || '')}</p>
                  </div>
                </div>
                <span class="plp-badge plp-badge-amber shrink-0 tnums">${esc(detail)}</span>
              </div>
            `).join('') || '<p class="text-center text-muted py-3">ไม่มีรายการ</p>'}
          </section>
        ` : ''}
      </div>
    `;
  },

  async openReferListSheet() {
    const range = this.getStatsRangeISO();
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div>
          <h3 class="plp-t-section text-[#9A313F]">รายการส่งต่อโรงพยาบาล</h3>
          <p class="text-xs text-muted">${esc(range.label)}</p>
        </div>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div id="nurseReferListBody" class="p-4">${renderSkeletonListHTML(3)}</div>
    `, false, false, false);

    try {
      const allRows = await FB.getDocsQuery('infirmaryCases', [
        where('date', '>=', range.start),
        where('date', '<=', range.end)
      ]);
      const rows = (allRows || [])
        .filter(c => {
          if (c.date && (c.date < range.start || c.date > range.end)) return false;
          const st = normalizeCaseStatus(c.status);
          const care = Array.isArray(c.careActions || c.referral) ? (c.careActions || c.referral).join(' ') : String(c.careActions || c.referral || '');
          return st === 'รอส่งต่อ รพ.' || Boolean((c.hospital || '').trim()) || care.includes('ส่งต่อโรงพยาบาล');
        })
        .sort((a, b) => `${b.date || ''} ${b.time || ''}`.localeCompare(`${a.date || ''} ${a.time || ''}`));

      const box = document.getElementById('nurseReferListBody');
      if (!box) return;
      box.className = 'p-4 space-y-2.5 overflow-y-auto flex-1 text-xs sheet-safe-pb text-left plp-fade-enter';
      box.innerHTML = rows.length ? rows.map(c => {
        const { st } = this.getStudentMetaForCase(c);
        return `
          <div class="p-3 rounded-2xl bg-[#F2F7FD] space-y-1">
            <div class="flex items-center justify-between gap-2">
              <span class="plp-t-card truncate">${formatStudentNameHTML(st)}</span>
              <span class="text-[11px] text-muted tnums shrink-0">${formatThaiDate(c.date)} ${c.time ? `· ${esc(c.time)} น.` : ''}</span>
            </div>
            ${c.hospital ? `<p class="font-bold text-[#9A313F]">${esc(c.hospital)}${c.referralReason ? ` (${esc(c.referralReason)})` : ''}</p>` : ''}
            ${c.symptoms ? `<p class="text-ink">อาการ: ${esc(Array.isArray(c.symptoms) ? c.symptoms.join(', ') : c.symptoms)}</p>` : ''}
            ${c.service ? `<p class="text-muted">การดูแล: ${esc(c.service)}</p>` : ''}
          </div>
        `;
      }).join('') : '<p class="text-center text-muted py-8">ไม่มีรายการส่งต่อโรงพยาบาลในช่วงเวลานี้</p>';
    } catch (err) {
      const box = document.getElementById('nurseReferListBody');
      if (box) box.innerHTML = `<p class="text-rose-600 text-xs">โหลดข้อมูลไม่สำเร็จ: ${esc(err.message)}</p>`;
    }
  },

  renderSarCharts() {
    if (!window.Chart) return;
    this.destroyCharts();
    const agg = this.aggregateStatsForPeriod();
    const isMonth = this.statsGranularity === 'month';

    const chartBuckets = [
      ...DORMS.map(dm => ({ id: dm.id, label: dm.short, color: dm.main })),
      { id: 'day', label: 'ไป-กลับ', color: DAY_STUDENT_COLOR }
    ];

    const dormCtx = document.getElementById('nurseDormChart');
    if (dormCtx) {
      this.dormChart = new Chart(dormCtx, {
        type: 'bar',
        data: {
          labels: chartBuckets.map(b => b.label),
          datasets: [{ data: chartBuckets.map(b => agg.dormCnt[b.id] || 0), backgroundColor: chartBuckets.map(b => b.color), borderRadius: 8 }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } }
        }
      });
    }

    const dailyCtx = document.getElementById('nurseDailyChart');
    if (dailyCtx) {
      if (isMonth) {
        const mk = this.getStatsMonthKey();
        const [yy, mm] = mk.split('-').map(Number);
        const daysInMonth = new Date(yy, mm, 0).getDate();
        const dailyStack = agg.singleDoc?.dailyStack || {};
        this.dailyChart = new Chart(dailyCtx, {
          type: 'bar',
          data: {
            labels: Array.from({ length: daysInMonth }, (_, i) => i + 1),
            datasets: chartBuckets.map(b => ({
              label: b.label,
              data: dailyStack[b.id] || Array(daysInMonth).fill(0),
              backgroundColor: b.color,
              borderColor: '#FFFFFF',
              borderWidth: 1.5,
              borderRadius: 2
            })).filter(ds => ds.data.some(v => v > 0))
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 10 } } } },
            scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true, ticks: { stepSize: 1 } } }
          }
        });
      } else {
        this.dailyChart = new Chart(dailyCtx, {
          type: 'bar',
          data: {
            labels: agg.monthlySeries.map(m => m.label),
            datasets: chartBuckets.map(b => ({
              label: b.label,
              data: agg.monthlySeries.map(m => m.counts[b.id] || 0),
              backgroundColor: b.color,
              borderColor: '#FFFFFF',
              borderWidth: 1.5,
              borderRadius: 3
            })).filter(ds => ds.data.some(v => v > 0))
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 10 } } } },
            scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true, ticks: { stepSize: 1 } } }
          }
        });
      }
    }
  },

  async exportNurseExcel() {
    if (!window.XLSX) return this.app.toast('กำลังโหลดตัวสร้างไฟล์ Excel ค่ะ', 'error');
    if (this.exportingExcel) return;
    this.exportingExcel = true;
    this.app.showLoadingOverlay?.('กำลังสร้างไฟล์ Excel', 'กำลังรวบรวมรายการเคส...');
    this.app.render();

    try {
      const range = this.getStatsRangeISO();
      const agg = this.aggregateStatsForPeriod();
      const rawCases = await FB.getDocsQuery('infirmaryCases', [
        where('date', '>=', range.start),
        where('date', '<=', range.end)
      ]);
      const allCases = (rawCases || [])
        .filter(c => !c.date || (c.date >= range.start && c.date <= range.end))
        .sort((a, b) => `${a.date || ''} ${a.time || ''}`.localeCompare(`${b.date || ''} ${b.time || ''}`));

      const summaryRows = [
        ['รายงานสถิติเรือนพยาบาล', range.label],
        ['โรงเรียน', this.app.getCfg().schoolName || ''],
        [],
        ['รายการ', 'จำนวน'],
        ['รับบริการทั้งหมด (ครั้ง)', agg.totalVisits],
        ['วันทำการ (ครั้ง)', agg.workDayVisits],
        ['วันหยุด (ครั้ง)', agg.holidayVisits],
        [],
        ['จำแนกรายหอนอน', 'จำนวน (ครั้ง)'],
        ...DORMS.map(dm => [`หอ${dm.full}`, agg.dormCnt[dm.id] || 0]),
        ['นักเรียนไป-กลับ', agg.dormCnt.day || 0]
      ];

      const detailRows = [['วันที่', 'เวลา', 'ชื่อเล่น', 'ชื่อ–สกุล', 'ห้องเรียน', 'หอนอน', 'อาการ', 'การดูแล', 'สถานะ', 'สถานพยาบาล']];
      allCases.forEach(c => {
        const dm = c.dormId && c.dormId !== 'day' ? getDorm(c.dormId).short : 'ไป-กลับ';
        const symTxt = Array.isArray(c.symptoms) ? c.symptoms.join(', ') : (c.symptoms || '');
        detailRows.push([
          c.date || '', c.time || '', c.nickname || '', c.studentName || c.studentNameNoTitle || '',
          c.className || '', dm, symTxt, c.service || '', normalizeCaseStatus(c.status), c.hospital || ''
        ]);
      });

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryRows), 'สรุปสถิติ');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(detailRows), 'รายการเคสทั้งหมด');
      XLSX.writeFile(wb, `สถิติเรือนพยาบาล_${range.start}_${range.end}.xlsx`);
      this.app.toast(`ส่งออก Excel เรียบร้อยแล้ว (${allCases.length} เคส)`, 'success');
    } catch (err) {
      this.app.toast(`ส่งออก Excel ไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.exportingExcel = false;
      this.app.hideLoadingOverlay?.();
      this.app.render();
      if (this.tab === 'stats' && this.statsSubTab === 'sar') this.renderSarCharts();
    }
  }
};