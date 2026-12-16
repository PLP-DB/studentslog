/**
 * js/role-nurse.js (v4.9.14 — Thai Waterlily Native UI · Anti-Flicker & Bugfix Edition)
 * หน้างานจริงของ ครูพยาบาล (งานส่งเสริมสุขภาพ)
 * - Anti-Flicker: scheduleRender() Coalescing, Delayed Skeleton 180ms, ตรึงแถบสมุดบัตร ปชช. + แถบวันไม่กระโดด
 * - สมุดบัตร ปชช. 6 หอ: แถบสรุป 1 บรรทัดด้านบนสุด + ช่องแก้จำนวนบัตรที่นับได้จริง + โน้ตพยาบาล
 * - เรือนพยาบาล: เฝ้าระวังค้างจนกว่าผู้ปกครองรับกลับหรือกดจบเฝ้าระวัง + กล่องโรคติดต่อเฉพาะ
 *   + แทรกเวลาอาการระหว่างพัก + ถามเวลารับเคสย้อนหลังเมื่อเปิดเคสข้ามสถานะ
 * - Formal LINE & Export PNG: แสดงช่อง "การดูแล / รักษา" แทนอาการเสมอ + การ์ด PNG โฉมเว็บแอปพร้อมรูปนักเรียน + เลือกชื่อได้
 * - คัดกรอง: ไม่บันทึกเวลาตอนเรียกคิว เริ่มจับเวลาเมื่อมาถึงจริง + ดึงไข้/อาการเช้า–เย็น 6 หอ & ป้อมยาม + ปุ่มย้อนกลับ
 * - เฝ้าระวังโรค: ใช้โครงสร้าง Array surveillanceDiseases (threshold/windowDays) ตรงกับ shared-utils + ตัวกรองสถิติโปร่ง 2 แถว + Co-infection
 * - สถิติ: คืนหน้าสถิติ SAR เต็มรูปแบบ (รายเดือน/ภาคเรียน/ปีการศึกษา + กราฟซ้อน + Top 3 + ส่งต่อ รพ. + เช็กมื้อยาตามเวลาจริง)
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
  openThaiDatePicker, openThaiTimePicker, renderSkeletonListHTML,
  plpAutoGrow, renderSearchBoxHTML, renderWeekDayRingHTML, resolveStudyRoom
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
const DOWNSTREAM_STATUSES = ['รอกลับห้อง/หอ', 'รอส่งต่อบ้าน', 'รอส่งต่อ รพ.', 'ครูรับกลับแล้ว', 'ผู้ปกครองรับกลับแล้ว'];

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

function shiftHHMM(hhmm, deltaMins) {
  const parts = String(hhmm || nowHHMM()).split(':').map(Number);
  const h = isNaN(parts[0]) ? 8 : parts[0];
  const m = isNaN(parts[1]) ? 0 : parts[1];
  let total = (h * 60 + m + deltaMins) % 1440;
  if (total < 0) total += 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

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
  _showSkeleton: false,
  _skelTimer: null,

  // Screening state
  screeningSearch: '',
  dormPubTodayMap: {},
  gateTodayDoc: null,
  customCallDraft: { studentId: '', reason: '' },

  // ID Card Book state (6 หอ)
  idCardBookDoc: null,
  _idBookCountsDraft: {},
  _idBookNotesDraft: {},

  // Pathogen & Surveillance Analytics state
  pathogenSubTab: 'list',          // 'list' | 'analytics'
  pathogenSearch: '',
  pathogenDiseaseFilter: 'ทั้งหมด',
  pathogenGroupByDisease: false,
  pathogenStatsPreset: '14d',      // '7d' | '14d' | 'month' | 'term' | 'custom'
  pathogenStatsStart: addDaysISO(todayISO(), -13),
  pathogenStatsEnd: todayISO(),
  pathogenStatsScope: 'in_school', // 'in_school' | 'pre_entry' | 'all'
  pathogenStatsDisease: 'ทั้งหมด',
  pathogenStatsDorm: 'all',
  pathogenStatsClass: 'all',
  pathogenFiltersOpen: false,
  pathogenExpandedDisease: {},
  _diseaseRuleDraft: null,
  _pathogenForm: null,

  // Export Selection state
  _exportSelectState: null,

  // History tab state
  historySearch: '',
  historyDormFilter: 'all',
  historyClassFilter: 'all',
  historySelectedSid: '',
  historyRowsCache: [],
  historyLoading: false,

  // Stats tab state (SAR เต็มรูปแบบ)
  statsSubTab: 'sar',
  statsGranularity: 'month',       // 'month' | 'term' | 'year'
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

  scheduleAppRender() {
    if (!this.app) return;
    if (typeof this.app.scheduleRender === 'function') this.app.scheduleRender();
    else this.app.render();
  },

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

  getContinuousCareCases() {
    return this.cases.filter(c => {
      if (!String(c.continuousCare || '').trim()) return false;
      if (c.careResolved) return false;
      return normalizeCaseStatus(c.status) !== 'ผู้ปกครองรับกลับแล้ว';
    });
  },

  getContagiousCasesToday() {
    return this.cases.filter(c => this.getCaseDiseasesList(c).length > 0);
  },

  getCaseDiseasesList(c) {
    const set = new Set();
    const add = (v) => {
      const s = String(v || '').trim();
      if (s && s !== '-') set.add(s);
    };
    if (Array.isArray(c.atkDiseases)) c.atkDiseases.forEach(add);
    if (Array.isArray(c.contagiousDiseases)) c.contagiousDiseases.forEach(add);
    if (c.otherDisease) String(c.otherDisease).split(',').forEach(add);
    if (!set.size && (c.pathogen || c.atkText)) {
      String(c.pathogen || c.atkText).split(',').forEach(add);
    }
    return Array.from(set);
  },

  getNavItems() {
    const careCnt = this.getContinuousCareCases().length;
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
    if (this._skelTimer) { clearTimeout(this._skelTimer); this._skelTimer = null; }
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
            isDayStudent: dm.id === 'day',
            studyRoom: String(st.studyRoom || '').trim()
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
      if (this.tab === 'infirmary') this.scheduleAppRender();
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
      if (this.tab === 'screening' || this.tab === 'infirmary' || this.tab === 'stats') this.scheduleAppRender();
    });
  },

  subscribeAll() {
    this.clearListeners();
    this.destroyCharts();
    this._loadingDaily = true;
    this._showSkeleton = false;

    this._skelTimer = setTimeout(() => {
      if (this._loadingDaily) {
        this._showSkeleton = true;
        this.scheduleAppRender();
      }
    }, 180);

    const markLoaded = () => {
      this._loadingDaily = false;
      this._showSkeleton = false;
      if (this._skelTimer) { clearTimeout(this._skelTimer); this._skelTimer = null; }
    };

    this.loadWeekCaseDots(this.dateISO);
    this.loadScreeningSourcesForDate(this.dateISO);

    const u1 = FB.watchCollection('infirmaryCases', [where('date', '==', this.dateISO)], (rows) => {
      markLoaded();
      this.cases = rows
        .filter(r => !r.date || r.date === this.dateISO)
        .map(r => ({ ...r, status: normalizeCaseStatus(r.status) }))
        .sort((a, b) => String(b.time || '').localeCompare(String(a.time || '')));
      const curDay = this.dateISO;
      const careCnt = this.getContinuousCareCases().length;
      const urgentCnt = this.cases.filter(c => c.status === 'รอส่งต่อ รพ.' || this.getCaseDiseasesList(c).length > 0).length;
      this.weekCaseMap[curDay] = { total: this.cases.length, urgent: urgentCnt + careCnt };
      this.scheduleAppRender();
      if (this.tab === 'stats' && this.statsSubTab === 'sar') setTimeout(() => this.renderSarCharts(), 50);
    });

    const u2 = FB.watchCollection('pathogenLogs', [], (rows) => {
      this.pathogenLogs = rows.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
      this.scheduleAppRender();
    });

    const u3 = FB.watchDoc(['nurseCalls', this.dateISO], (data) => {
      this.nurseCallDoc = data || { date: this.dateISO, items: [] };
      if (this.tab === 'screening') this.scheduleAppRender();
    });

    const u4 = FB.watchDoc(['idCardBookLogs', this.dateISO], (data) => {
      this.idCardBookDoc = data || { date: this.dateISO, dorms: {} };
      if (this.tab === 'infirmary' || this.tab === 'screening') this.scheduleAppRender();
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
    this._medsWeekLoaded = '';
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

  /* ========================================================================
   * แถบเลือกวันที่ 7 วัน (SVG Ring + สไลด์ตามทิศปัด)
   * ======================================================================== */
  renderWeeklyStripHTML() {
    const days = this.getWeekDatesISO(this.dateISO);
    const today = todayISO();
    const swipeDir = window.__wkSwipeDir || '';
    if (swipeDir) window.__wkSwipeDir = '';
    const animCls = swipeDir === 'next' ? 'plp-slide-next' : swipeDir === 'prev' ? 'plp-slide-prev' : '';

    return `
      <section ${weekSwipeAttrs('window.ROLE_NURSE')} class="soft-card px-2.5 py-2 flex items-center gap-1 select-none overflow-hidden">
        <div class="grid grid-cols-7 gap-0.5 flex-1 text-center ${animCls}">
          ${days.map((iso, i) => {
            const info = this.weekCaseMap[iso] || { total: 0, urgent: 0 };
            const isSel = iso === this.dateISO;
            const isToday = iso === today;
            const dayNum = Number(iso.slice(8, 10));
            const ratio = info.total > 0 ? 1 : 0;
            const ringColor = info.urgent > 0 ? '#E11D48' : '#3F8897';

            return `
              <button type="button" onclick="window.ROLE_NURSE.pickDate('${iso}')" class="flex flex-col items-center gap-0.5 py-1 rounded-2xl transition ${isSel ? 'bg-[#EBF1F6]' : 'hover:bg-[#F2F7FD]'}">
                <span class="text-[10px] font-semibold ${isSel ? 'text-ink' : 'text-muted'}">${THAI_WEEKDAYS_SHORT[i]}</span>
                ${renderWeekDayRingHTML(dayNum, ratio, ringColor, isSel, isToday)}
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
   * แถบรับสมุดรวมบัตรประชาชน 6 หอ (1 บรรทัดกระชับ + แก้ยอดนับจริงได้)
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
    const doneCnt = received + returned;
    const summaryTxt = sentWaiting > 0
      ? `สมุดบัตร ปชช. รอรับ ${sentWaiting} หอ · รับแล้ว ${doneCnt}/6 หอ`
      : `สมุดบัตร ปชช. รับแล้ว ${doneCnt}/6 หอ`;
    const badgeCls = sentWaiting > 0 ? 'plp-badge-amber' : doneCnt === 6 ? 'plp-badge-green' : 'plp-badge-neutral';

    return `
      <button type="button" onclick="window.ROLE_NURSE.openIdCardBookReceiveSheet()" class="soft-card w-full h-11 px-3.5 flex items-center justify-between gap-2 text-left active:scale-[0.99] transition">
        <div class="flex items-center gap-2 min-w-0">
          <i data-lucide="id-card" class="w-4 h-4 text-[#3F8897] shrink-0"></i>
          <span class="font-bold text-xs text-ink truncate tnums">${summaryTxt}</span>
        </div>
        <div class="flex items-center gap-1 shrink-0">
          ${sentWaiting > 0 ? `<span class="plp-badge ${badgeCls} !py-0.5 !px-2 text-[10.5px] tnums">รอรับ ${sentWaiting}</span>` : ''}
          <i data-lucide="chevron-right" class="w-4 h-4 text-muted"></i>
        </div>
      </button>
    `;
  },

  openIdCardBookReceiveSheet() {
    const dormsMap = this.idCardBookDoc?.dorms || {};
    const locked = this.isReadOnly();
    const waitingDorms = DORMS.filter(dm => dormsMap[dm.id]?.status === 'SENT_TO_NURSE');
    this._idBookCountsDraft = {};
    this._idBookNotesDraft = {};
    DORMS.forEach(dm => {
      const rec = dormsMap[dm.id] || {};
      this._idBookCountsDraft[dm.id] = rec.nurseReceivedCount ?? rec.sentCount ?? rec.expectedCount ?? 0;
      this._idBookNotesDraft[dm.id] = rec.nurseNote || '';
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
          const nurseCnt = typeof rec.nurseReceivedCount === 'number' ? rec.nurseReceivedCount : sentCnt;
          const expCnt = rec.expectedCount;
          const mismatch = st !== 'NONE' && ((typeof expCnt === 'number' && sentCnt !== expCnt) || (st === 'NURSE_RECEIVED' && nurseCnt !== sentCnt));

          const badge = st === 'RETURNED_TO_DORM'
            ? { cls: 'plp-badge-green', txt: `หอรับคืนแล้ว (${rec.returnedAt || '-'})` }
            : st === 'NURSE_RECEIVED'
              ? { cls: 'plp-badge-green', txt: `รับแล้ว ${nurseCnt} ใบ (${rec.nurseReceivedAt || '-'})` }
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
                  <span>หอส่งมา: <b class="text-ink">${sentCnt} ใบ</b>${typeof expCnt === 'number' ? ` (ยอดควรมี ${expCnt} ใบ)` : ''}</span>
                  ${mismatch ? '<span class="plp-badge plp-badge-red !py-0.5 !px-2 text-[10px]">ยอดไม่ตรง</span>' : ''}
                </div>
                ${rec.sentNote ? `<p class="text-[11px] text-amber-900 bg-amber-50 rounded-xl px-2.5 py-1.5">โน้ตหอ: ${esc(rec.sentNote)}</p>` : ''}
                ${rec.nurseNote && st !== 'SENT_TO_NURSE' ? `<p class="text-[11px] text-[#203A3C] bg-[#E6F1F4] rounded-xl px-2.5 py-1.5">โน้ตพยาบาล: ${esc(rec.nurseNote)}</p>` : ''}
                ${rec.returnNote ? `<p class="text-[11px] text-emerald-900 bg-emerald-50 rounded-xl px-2.5 py-1.5">โน้ตตอนรับคืน: ${esc(rec.returnNote)}</p>` : ''}
              ` : '<p class="text-[11px] text-muted">ยังไม่มีการกดส่งสมุดจากหอนอนนี้</p>'}

              ${!locked && st === 'SENT_TO_NURSE' ? `
                <div class="space-y-1.5 pt-1">
                  <div class="flex items-center gap-1.5">
                    <div class="flex items-center gap-1 bg-white rounded-xl px-2.5 h-9 shrink-0">
                      <span class="text-[11px] text-muted">นับได้</span>
                      <input type="number" min="0" inputmode="numeric" data-no-dirty value="${esc(this._idBookCountsDraft[dm.id])}" oninput="window.ROLE_NURSE._idBookCountsDraft['${dm.id}']=this.value;" class="w-11 text-center font-bold text-xs text-ink outline-none tnums" />
                      <span class="text-[11px] text-muted">ใบ</span>
                    </div>
                    <input type="text" data-no-dirty value="${esc(this._idBookNotesDraft[dm.id] || '')}" oninput="window.ROLE_NURSE._idBookNotesDraft['${dm.id}']=this.value;" placeholder="โน้ตแจ้งกลับหอ (ถ้ามี)..." class="flex-1 min-w-0 h-9 bg-white rounded-xl px-2.5 text-xs outline-none" />
                  </div>
                  <button type="button" onclick="window.ROLE_NURSE.confirmReceiveIdBook('${dm.id}', this)" class="w-full h-9 rounded-xl bg-[#059669] text-white font-bold text-xs active:scale-95 transition">✓ รับสมุดหอ${dm.short}แล้ว</button>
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
    const rawCnt = Number(this._idBookCountsDraft[dormId]);
    if (isNaN(rawCnt) || rawCnt < 0) return this.app.toast('กรุณากรอกจำนวนบัตรที่นับได้ให้ถูกต้องค่ะ', 'error');
    const run = async () => {
      const actor = this.app.profile?.name || this.app.profile?.email || 'พยาบาล';
      const nowT = nowHHMM();
      const note = (this._idBookNotesDraft[dormId] || '').trim();
      await FB.saveDocMerge(['idCardBookLogs', this.dateISO], {
        date: this.dateISO,
        dorms: {
          [dormId]: {
            status: 'NURSE_RECEIVED',
            nurseReceivedCount: rawCnt,
            nurseReceivedAt: nowT,
            nurseReceivedBy: actor,
            nurseNote: note
          }
        }
      });
      this.app.toast(`รับสมุดบัตร ปชช. หอ${getDorm(dormId).short} (${rawCnt} ใบ) เรียบร้อยแล้วค่ะ`, 'success');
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
        const cntVal = Number(this._idBookCountsDraft[dm.id]);
        patchDorms[dm.id] = {
          status: 'NURSE_RECEIVED',
          nurseReceivedCount: isNaN(cntVal) ? (dormsMap[dm.id]?.sentCount ?? 0) : cntVal,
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

  /* ========================================================================
   * Formal LINE Formatter + Export PNG โฉมการ์ดหน้าเว็บแอปเป๊ะ (มีรูป นร. + ใช้ช่อง การดูแล/รักษา แทนอาการเสมอ)
   * ======================================================================== */
  formatFormalThaiDate(iso) {
    if (!iso || iso.length < 10) return '-';
    const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    const wd = THAI_WEEKDAYS_SHORT[dt.getDay()] || '';
    const monthFull = THAI_MONTHS_FULL[m - 1] || '';
    return `${wd}. ${d} ${monthFull} ${y + 543}`;
  },

  formatFormalStudentPrefix(st) {
    const full = String(st?.fullName || st?.studentName || st?.fullNameNoTitle || st?.studentNameNoTitle || '-').trim();
    const nick = String(st?.nickname || '').trim();
    const cls = String(st?.className || '').trim();
    const nickPart = (nick && !full.includes(nick)) ? ` ${nick}` : '';
    const clsPart = cls ? ` ห้อง ${cls}` : '';
    return `${full}${nickPart}${clsPart}`;
  },

_photoDataUrlCache: {},

  extractDriveFileId(url) {
    const s = String(url || '').trim();
    if (!s) return '';
    const m1 = s.match(/\/d\/([a-zA-Z0-9_-]{15,})/);
    if (m1) return m1[1];
    const m2 = s.match(/[?&]id=([a-zA-Z0-9_-]{15,})/);
    if (m2) return m2[1];
    return '';
  },

  async preloadExportPhotos(items = []) {
    const cfg = this.app.getCfg();
    if (!cfg.gasBridgeUrl) return;
    const missingIds = [];
    items.forEach(it => {
      const fid = this.extractDriveFileId(it.st?.photoUrl || it.st?.photo);
      if (fid && !this._photoDataUrlCache[fid] && !missingIds.includes(fid)) {
        missingIds.push(fid);
      }
    });
    if (!missingIds.length) return;
    try {
      FB.setBridgeConfig(cfg.gasBridgeUrl, cfg.gasBridgeSecret || 'PLP-BRIDGE-2569');
      const res = await FB.callBridgeGet('getPhotosBase64', { ids: missingIds.join(',') });
      if (res?.photos) Object.assign(this._photoDataUrlCache, res.photos);
    } catch (_) {}
  },

  buildExportAvatarHTML(st, dormColor = '#3F8897') {
    const nick = String(st?.nickname || st?.fullNameNoTitle || '?').trim();
    const initials = nick.slice(0, 2);
    const rawPhoto = st?.photoUrl || st?.photo || '';
    const fid = this.extractDriveFileId(rawPhoto);
    const cachedDataUrl = fid ? this._photoDataUrlCache[fid] : (rawPhoto.startsWith('data:image/') ? rawPhoto : '');

    if (cachedDataUrl) {
      return `
        <div style="width:40px;height:40px;border-radius:999px;background:#EBF1F6;border:2px solid #FFFFFF;box-shadow:0 1px 3px rgba(32,58,60,0.12);overflow:hidden;flex-shrink:0;">
          <img src="${cachedDataUrl}" style="width:40px;height:40px;object-fit:cover;display:block;" />
        </div>
      `;
    }
    return `
      <div style="width:40px;height:40px;border-radius:999px;background:#EBF1F6;border:2px solid #FFFFFF;box-shadow:0 1px 3px rgba(32,58,60,0.12);flex-shrink:0;text-align:center;line-height:36px;font-weight:700;font-size:13px;color:${dormColor};">
        ${esc(initials)}
      </div>
    `;
  },

  buildFormalLineText({ heading, dateISO, items }) {
    const particle = this.app.profile?.particle || 'ค่ะ';
    const lines = [
      heading,
      `วันที่ ${this.formatFormalThaiDate(dateISO || this.dateISO)} จำนวน ${items.length} คน`,
      ''
    ];
    items.forEach((it, idx) => {
      lines.push(`${idx + 1}. ${it.formalLine}`);
    });
    if (!items.length) lines.push('ไม่มีรายชื่อนักเรียน');
    lines.push('', `ขอบคุณ${particle} 🙏🏻`);
    return lines.join('\n');
  },

buildUILikeExportPngHTML({ heading, dateISO, barBg, barText, dot, items, emptyText }) {
    const schoolName = this.app.getCfg().schoolName || 'โรงเรียนพิษณุโลกปัญญานุกูล';
    return `
      <div style="font-family:'Sarabun',sans-serif;background:#F2F7FD;color:#203A3C;width:100%;box-sizing:border-box;padding:14px;line-height:1.45;">
        <div style="background:#FFFFFF;border-radius:22px;overflow:hidden;box-shadow:0 6px 20px rgba(32,58,60,0.08);border:1px solid #E4EDF2;">
          <div style="background:${barBg || '#DCF0F3'};color:${barText || '#203A3C'};padding:12px 16px 13px;">
            <div style="font-size:11px;opacity:0.8;font-weight:600;line-height:1.3;margin-bottom:5px;">
              ${esc(schoolName)} · งานส่งเสริมสุขภาพ · วันที่ ${esc(this.formatFormalThaiDate(dateISO || this.dateISO))}
            </div>
            <table style="width:100%;border-collapse:collapse;">
              <tr>
                <td style="vertical-align:middle;width:16px;padding:0;">
                  <span style="display:inline-block;width:10px;height:10px;border-radius:999px;background:${dot || '#3F8897'};position:relative;top:1px;"></span>
                </td>
                <td style="vertical-align:middle;padding:0 8px 0 4px;">
                  <span style="font-size:16.5px;font-weight:700;line-height:1.25;display:inline-block;">${esc(heading)}</span>
                </td>
                <td style="vertical-align:middle;text-align:right;white-space:nowrap;padding:0;">
                  <span style="display:inline-block;background:rgba(255,255,255,0.88);color:#203A3C;padding:2px 11px 4px;border-radius:999px;font-size:12.5px;font-weight:700;line-height:1.2;">${items.length} คน</span>
                </td>
              </tr>
            </table>
          </div>

          <div style="background:#FFFFFF;">
            ${items.map((it, idx) => `
              <div style="padding:13px 15px;${idx > 0 ? 'border-top:1px solid #E6EEF2;' : ''}">
                <table style="width:100%;border-collapse:collapse;">
                  <tr>
                    <td style="vertical-align:top;width:50px;padding:2px 10px 0 0;">
                      ${this.buildExportAvatarHTML(it.st, it.dormColor || '#3F8897')}
                    </td>
                    <td style="vertical-align:top;padding:0;">
                      <div style="line-height:1.4;">
                        <span style="font-weight:700;font-size:14.5px;color:#203A3C;">${esc(it.st?.nickname || it.cardTitle)}</span>
                        <span style="font-size:13px;color:#334E52;margin-left:5px;">${esc(it.st?.fullNameNoTitle || '')}</span>
                        ${it.st?.className ? `<span style="font-size:12px;color:#5E7275;margin-left:4px;">(${esc(it.st.className)})</span>` : ''}
                      </div>
                      <div style="margin-top:2px;font-size:11.5px;color:#5E7275;line-height:1.4;">
                        ${it.locTag ? `<span style="font-weight:700;color:${it.dormColor || '#203A3C'};margin-right:6px;">● ${esc(it.locTag)}</span>` : ''}
                        ${it.metaLine ? `<span>${esc(it.metaLine)}</span>` : ''}
                        ${it.temp ? `<span style="color:#BE123C;font-weight:700;margin-left:4px;">· ${esc(it.temp)}°C</span>` : ''}
                      </div>
                      ${it.serviceLine ? `<div style="margin-top:6px;font-size:13px;color:#203A3C;white-space:pre-line;line-height:1.45;"><b style="color:#3F8897;">การดูแล:</b> ${esc(it.serviceLine)}</div>` : ''}
                      ${it.diseaseLine ? `<div style="margin-top:4px;font-size:12.5px;font-weight:700;color:#BE123C;">โรคติดต่อ/ATK: ${esc(it.diseaseLine)}</div>` : ''}
                      ${it.careActionLine ? `<div style="margin-top:3px;font-size:12px;font-weight:600;color:#3F8897;">การดูแลและส่งต่อ: ${esc(it.careActionLine)}</div>` : ''}
                      ${it.hospitalLine ? `<div style="margin-top:3px;font-size:12px;font-weight:700;color:#9F1239;">สถานพยาบาล: ${esc(it.hospitalLine)}</div>` : ''}
                      ${it.continuousCareLine ? `<div style="margin-top:4px;font-size:13px;font-weight:700;color:#6D28D9;">เฝ้าระวัง: ${esc(it.continuousCareLine)}</div>` : ''}
                      ${it.queueReasonLine ? `<div style="margin-top:5px;font-size:13px;font-weight:600;color:#203A3C;">เหตุผลที่เรียก: ${esc(it.queueReasonLine)}</div>` : ''}
                      ${it.noteLine ? `<div style="margin-top:3px;font-size:12px;color:#5E7275;white-space:pre-line;">หมายเหตุ: ${esc(it.noteLine)}</div>` : ''}
                    </td>
                  </tr>
                </table>
              </div>
            `).join('') || `<div style="padding:20px;text-align:center;font-size:12.5px;color:#5E7275;">${esc(emptyText || 'ไม่มีรายชื่อนักเรียน')}</div>`}
          </div>
        </div>
      </div>
    `;
  },

  openExportSelectSheet({ heading, filenamePrefix, barBg, barText, dot, items, emptyText }) {
    if (!items.length) return this.app.toast(emptyText || 'ไม่มีรายชื่อให้ส่งออกค่ะ', 'info');
    this._exportSelectState = {
      heading,
      filenamePrefix,
      barBg,
      barText,
      dot,
      items,
      emptyText,
      selectedIds: new Set(items.map(it => it.id))
    };
    this.renderExportSelectSheet();
  },

  toggleExportItemDom(itemId, checked) {
    const st = this._exportSelectState;
    if (!st) return;
    if (checked) st.selectedIds.add(itemId);
    else st.selectedIds.delete(itemId);
    this.updateExportSelectButtonsDom();
  },

  toggleExportSelectAll(all) {
    const st = this._exportSelectState;
    if (!st) return;
    st.selectedIds = all ? new Set(st.items.map(it => it.id)) : new Set();
    document.querySelectorAll('[data-exp-chk]').forEach(cb => { cb.checked = all; });
    this.updateExportSelectButtonsDom();
  },

  updateExportSelectButtonsDom() {
    const st = this._exportSelectState;
    if (!st) return;
    const cnt = st.selectedIds.size;
    const bCopy = document.getElementById('btnExpCopySel');
    const bPng = document.getElementById('btnExpPngSel');
    if (bCopy) { bCopy.disabled = cnt === 0; bCopy.textContent = `คัดลอกข้อความ (${cnt})`; }
    if (bPng) { bPng.disabled = cnt === 0; bPng.textContent = `บันทึกภาพ PNG (${cnt})`; }
  },

  renderExportSelectSheet() {
    const st = this._exportSelectState;
    if (!st) return;
    const cnt = st.selectedIds.size;
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="plp-t-section text-ink truncate">เลือกรายชื่อที่จะส่งออก</h3>
          <p class="text-xs text-muted truncate">${esc(st.heading)} (${st.items.length} คน)</p>
        </div>
        <button type="button" onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="px-4 py-2.5 bg-[#F2F7FD] border-b border-line/60 flex items-center justify-between text-xs shrink-0">
        <span class="font-semibold text-muted">ติ๊กเลือกเฉพาะคนที่ต้องการส่ง LINE</span>
        <div class="flex items-center gap-2">
          <button type="button" onclick="window.ROLE_NURSE.toggleExportSelectAll(true)" class="font-bold text-[#3F8897]">เลือกทั้งหมด</button>
          <span class="text-muted">·</span>
          <button type="button" onclick="window.ROLE_NURSE.toggleExportSelectAll(false)" class="font-bold text-muted">ล้างทั้งหมด</button>
        </div>
      </div>
      <div class="p-4 space-y-2 overflow-y-auto flex-1 text-xs">
        ${st.items.map((it, idx) => `
          <label class="p-3 rounded-2xl bg-[#F2F7FD] flex items-start gap-2.5 cursor-pointer">
            <input type="checkbox" data-exp-chk checked onchange="window.ROLE_NURSE.toggleExportItemDom('${esc(it.id)}',this.checked)" class="w-4 h-4 mt-1 accent-[#203A3C] shrink-0" />
            ${avatarHTML(it.st, 'sm')}
            <div class="min-w-0 flex-1">
              <p class="font-bold text-ink">${idx + 1}. ${esc(it.cardTitle)}</p>
              ${it.serviceLine ? `<p class="text-[11px] text-ink/85 line-clamp-2">การดูแล: ${esc(it.serviceLine)}</p>` : ''}
              ${it.continuousCareLine ? `<p class="text-[11px] font-semibold text-purple-800">เฝ้าระวัง: ${esc(it.continuousCareLine)}</p>` : ''}
              ${it.diseaseLine ? `<p class="text-[11px] font-semibold text-rose-700">โรคติดต่อ: ${esc(it.diseaseLine)}</p>` : ''}
              ${it.queueReasonLine ? `<p class="text-[11px] text-muted">${esc(it.queueReasonLine)}</p>` : ''}
            </div>
          </label>
        `).join('')}
      </div>
      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb grid grid-cols-2 gap-2">
        <button id="btnExpCopySel" type="button" onclick="window.ROLE_NURSE.executeSelectedExport('copy')" class="plp-btn plp-btn-secondary text-xs">คัดลอกข้อความ (${cnt})</button>
        <button id="btnExpPngSel" type="button" onclick="window.ROLE_NURSE.executeSelectedExport('png', this)" class="plp-btn plp-btn-primary text-xs">บันทึกภาพ PNG (${cnt})</button>
      </div>
    `, false, true, false);
  },

  async executeSelectedExport(mode, btnEl) {
    const st = this._exportSelectState;
    if (!st) return;
    const picked = st.items.filter(it => st.selectedIds.has(it.id));
    if (!picked.length) return this.app.toast('กรุณาเลือกอย่างน้อย 1 รายชื่อค่ะ', 'error');

    if (mode === 'copy') {
      const txt = this.buildFormalLineText({ heading: st.heading, dateISO: this.dateISO, items: picked });
      this.app.closeSheet(true);
      this.app.copyText(txt);
      return;
    }

    const run = async () => {
      await this.preloadExportPhotos(picked);
      const html = this.buildUILikeExportPngHTML({
        heading: st.heading,
        dateISO: this.dateISO,
        barBg: st.barBg,
        barText: st.barText,
        dot: st.dot,
        items: picked,
        emptyText: st.emptyText
      });
      this.app.closeSheet(true);
      await exportCardAsPng(html, `${st.filenamePrefix}_${this.dateISO}.png`, (m, t) => this.app.toast(m, t));
    };
    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังเตรียมรูป...');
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
      const hay = `${c.nickname || ''} ${c.studentNameNoTitle || ''} ${c.studentName || ''} ${c.className || ''} ${c.symptoms || ''} ${c.service || ''} ${c.pathogen || ''} ${c.note || ''} ${c.status || ''}`.toLowerCase();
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
    if (inp) {
      inp.value = '';
      const cb = document.getElementById('nurseGlobalSearchInp_clr');
      if (cb) cb.classList.add('hidden');
    }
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
        <button type="button" onclick="window.ROLE_NURSE.transitionCaseStatus('${esc(c.id)}','${nextStatus}')" class="h-10 px-3 rounded-2xl text-xs font-bold transition active:scale-[0.98] ${primary ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}">${label}</button>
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
            <button type="button" onclick="window.ROLE_NURSE.copyStatusGroupText('${esc(g.key)}')" class="w-8 h-8 rounded-xl hover:bg-black/5 text-ink flex items-center justify-center" title="คัดลอกข้อความ">
              <i data-lucide="copy" class="w-4 h-4"></i>
            </button>
            <button type="button" onclick="window.ROLE_NURSE.openStatusGroupExportSheet('${esc(g.key)}')" class="w-8 h-8 rounded-xl hover:bg-black/5 text-ink flex items-center justify-center" title="เลือกรายชื่อ / บันทึกภาพ PNG">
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
    if (this._showSkeleton) {
      root.innerHTML = `<div class="space-y-4 text-xs">${this.renderIdCardBookTopBarHTML()}${this.renderWeeklyStripHTML()}${renderSkeletonListHTML(3)}</div>`;
      return;
    }

    const symMaster = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;
    const careCases = this.getContinuousCareCases();
    const contagiousCases = this.getContagiousCasesToday();
    const waitExamCnt = this.cases.filter(c => c.status === 'รอตรวจ').length;
    const obsCnt = this.cases.filter(c => c.status === 'พักสังเกตอาการ').length;
    const referCnt = this.cases.filter(c => ['รอส่งต่อบ้าน', 'รอส่งต่อ รพ.'].includes(c.status)).length;
    const closedCnt = this.cases.filter(c => CLOSED_STATUSES.includes(c.status)).length;
    const curMonthKey = this.dateISO.slice(0, 7);
    const curMonthDoc = this.monthlyStatsCache[curMonthKey] || this.monthlyStatsDoc;
    const monthTotal = curMonthDoc?.totalVisits ?? curMonthDoc?.totalCases ?? this.cases.length;

    const globalQ = (this.infirmarySearch || '').trim().toLowerCase();
    const filteredAll = this.cases.filter(c => {
      if (this.dashFilter === 'care') return careCases.some(x => x.id === c.id);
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
      <div class="space-y-4 text-xs">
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
              <button type="button" onclick="window.ROLE_NURSE.syncTodayFromSheet()" ${this.syncingToday ? 'disabled' : ''} class="w-10 h-10 rounded-2xl bg-[#EBF1F6] text-ink flex items-center justify-center active:scale-95 transition" title="ดึงข้อมูลจากชีต">
                <i data-lucide="refresh-cw" class="w-4 h-4 ${this.syncingToday ? 'animate-spin' : ''}"></i>
              </button>
              <button type="button" onclick="window.ROLE_NURSE.infirmarySearchOpen=!window.ROLE_NURSE.infirmarySearchOpen;if(!window.ROLE_NURSE.infirmarySearchOpen)window.ROLE_NURSE.infirmarySearch='';window.APP.render();setTimeout(()=>document.getElementById('nurseGlobalSearchInp')?.focus(),40);" class="w-10 h-10 rounded-2xl ${this.infirmarySearchOpen ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'} flex items-center justify-center active:scale-95 transition" title="ค้นหาทั้งหมด">
                <i data-lucide="search" class="w-4 h-4"></i>
              </button>
              ${!locked ? `
                <button type="button" onclick="window.ROLE_NURSE.openCaseSheet(null)" class="h-10 px-3.5 rounded-2xl bg-[#203A3C] text-white font-bold text-xs flex items-center gap-1 active:scale-95 transition">
                  <i data-lucide="plus" class="w-4 h-4"></i> <span>เปิดเคส</span>
                </button>
              ` : ''}
            </div>
          </div>

          ${this.infirmarySearchOpen ? renderSearchBoxHTML({
            id: 'nurseGlobalSearchInp',
            value: this.infirmarySearch,
            oninputExpr: 'window.ROLE_NURSE.filterGlobalInfirmaryDom(this.value)',
            placeholder: 'ค้นหาชื่อเล่น ชื่อจริง ห้อง โรค หรืออาการ...',
            bgClass: 'bg-[#EBF1F6]'
          }) : ''}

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
                  <button type="button" onclick="window.ROLE_NURSE.copyCareListText()" class="w-8 h-8 rounded-xl hover:bg-black/5 text-ink flex items-center justify-center" title="คัดลอกข้อความ">
                    <i data-lucide="copy" class="w-4 h-4"></i>
                  </button>
                  <button type="button" onclick="window.ROLE_NURSE.openCareListExportSheet()" class="w-8 h-8 rounded-xl hover:bg-black/5 text-ink flex items-center justify-center" title="เลือกรายชื่อ / บันทึกภาพ PNG">
                    <i data-lucide="image" class="w-4 h-4"></i>
                  </button>
                </div>
              </div>
              <div class="divide-y divide-line/60 bg-white">
                ${careCases.map(c => {
                  const { st, houseBadge, dormId } = this.getStudentMetaForCase(c);
                  const stNorm = normalizeCaseStatus(c.status);
                  const backInRoom = stNorm === 'ครูรับกลับแล้ว';
                  const dormMarkedHome = dormId && dormId !== 'day' && this.dormPubTodayMap?.[dormId]?.statuses?.[c.studentId] === 'AT_HOME';
                  return `
                    <div class="p-3.5 flex items-start justify-between gap-2">
                      <div class="flex items-start gap-2.5 min-w-0">
                        ${avatarHTML(st, 'sm')}
                        <div class="min-w-0">
                          <div class="flex items-center gap-1.5 flex-wrap">
                            <span class="plp-t-card truncate">${formatStudentNameHTML(st)}</span>
                            ${houseBadge}
                          </div>
                          <div class="flex flex-wrap items-center gap-1 mt-1">
                            <span class="plp-badge ${backInRoom ? 'plp-badge-neutral' : 'plp-badge-amber'} !py-0.5 !px-2 text-[10px]">${backInRoom ? 'กลับห้อง/หอแล้ว' : esc(stNorm)}</span>
                            ${dormMarkedHome ? '<span class="plp-badge plp-badge-green !py-0.5 !px-2 text-[10px]">หอแจ้งกลับบ้านแล้ว</span>' : ''}
                          </div>
                          <p class="text-rose-700 font-semibold mt-1 leading-snug">${esc(c.continuousCare)}</p>
                        </div>
                      </div>
                      ${!locked ? `
                        <button type="button" onclick="window.ROLE_NURSE.resolveContinuousCare('${esc(c.id)}')" class="shrink-0 h-8 px-2.5 rounded-xl bg-[#EBF1F6] text-ink font-bold text-[11px] active:scale-95 transition">จบเฝ้าระวัง</button>
                      ` : ''}
                    </div>
                  `;
                }).join('')}
              </div>
            </section>
          ` : ''}

          ${contagiousCases.length ? `
            <section class="soft-card plp-elevated overflow-hidden">
              <div class="px-4 py-2.5 bg-[#FFE4E8] flex items-center justify-between gap-2">
                <div class="flex items-center gap-2 min-w-0">
                  <span class="w-2.5 h-2.5 rounded-full bg-[#E11D48] shrink-0"></span>
                  <h2 class="font-bold text-sm text-[#9F1239] truncate tnums">นักเรียนมีอาการโรคติดต่อ (${contagiousCases.length})</h2>
                </div>
                <div class="flex items-center gap-1 shrink-0">
                  <button type="button" onclick="window.ROLE_NURSE.copyContagiousListText()" class="w-8 h-8 rounded-xl hover:bg-black/5 text-[#9F1239] flex items-center justify-center" title="คัดลอกข้อความ">
                    <i data-lucide="copy" class="w-4 h-4"></i>
                  </button>
                  <button type="button" onclick="window.ROLE_NURSE.openContagiousExportSheet()" class="w-8 h-8 rounded-xl hover:bg-black/5 text-[#9F1239] flex items-center justify-center" title="เลือกรายชื่อ / บันทึกภาพ PNG">
                    <i data-lucide="image" class="w-4 h-4"></i>
                  </button>
                </div>
              </div>
              <div class="divide-y divide-line/60 bg-white">
                ${contagiousCases.map(c => {
                  const { st, houseBadge } = this.getStudentMetaForCase(c);
                  const disList = this.getCaseDiseasesList(c);
                  return `
                    <div class="p-3.5 flex items-start justify-between gap-2">
                      <div class="flex items-start gap-2.5 min-w-0">
                        ${avatarHTML(st, 'sm')}
                        <div class="min-w-0">
                          <div class="flex items-center gap-1.5 flex-wrap">
                            <span class="plp-t-card truncate">${formatStudentNameHTML(st)}</span>
                            ${houseBadge}
                          </div>
                          <div class="flex flex-wrap gap-1 mt-1">
                            ${disList.map(dis => `<span class="plp-badge plp-badge-red !py-0.5 !px-2 text-[10.5px]">${esc(dis)}</span>`).join('')}
                            <span class="plp-badge plp-badge-neutral !py-0.5 !px-2 text-[10px]">${esc(normalizeCaseStatus(c.status))}</span>
                          </div>
                        </div>
                      </div>
                      ${!locked ? `<button type="button" onclick="window.ROLE_NURSE.openCaseSheet('${esc(c.id)}')" class="shrink-0 h-8 px-2.5 rounded-xl bg-[#EBF1F6] text-ink font-semibold text-[11px]">แก้ไข</button>` : ''}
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
    const disList = this.getCaseDiseasesList(c);
    const hay = `${st.nickname || ''} ${st.fullNameNoTitle || ''} ${st.fullName || ''} ${c.className || ''} ${c.symptoms || ''} ${c.service || ''} ${disList.join(' ')}`.toLowerCase();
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
            ${!locked ? `<button type="button" onclick="window.ROLE_NURSE.openCaseSheet('${esc(c.id)}')" class="h-9 px-3 rounded-xl bg-[#EBF1F6] text-ink font-semibold text-xs">แก้ไข</button>` : ''}
            <button type="button" onclick="window.ROLE_NURSE.openCaseMoreSheet('${esc(c.id)}')" class="w-9 h-9 rounded-xl bg-[#EBF1F6] text-ink flex items-center justify-center" title="เพิ่มเติม">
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
        ${disList.length ? `<p class="text-[13px] font-bold text-rose-700 leading-snug">โรคติดต่อ/ATK: ${esc(disList.join(', '))}</p>` : ''}
        ${careList.length ? `<p class="text-[12px] text-[#3F8897] font-semibold leading-snug">การดูแลและส่งต่อ: ${esc(careList.join(' · '))}</p>` : ''}
        ${c.hospital ? `<p class="text-[12px] text-muted">สถานพยาบาล: ${esc(c.hospital)}${c.referralReason ? ` (${esc(c.referralReason)})` : ''}</p>` : ''}
        ${c.continuousCare ? `<p class="text-[13px] font-semibold text-rose-700 leading-snug">เฝ้าระวัง: ${esc(c.continuousCare)}${c.careResolved ? ' (จบเฝ้าระวังแล้ว)' : ''}</p>` : ''}
        ${c.note ? `<p class="text-[12.5px] text-muted whitespace-pre-line leading-relaxed">หมายเหตุ: ${esc(c.note)}</p>` : ''}

        ${this.getCaseActionButtonsHTML(c)}
      </article>
    `;
  },

  async resolveContinuousCare(caseId) {
    if (this.isReadOnly()) return;
    const c = this.cases.find(x => x.id === caseId);
    if (!c) return;
    await FB.updateDocPath(['infirmaryCases', caseId], { careResolved: true, careResolvedAt: nowHHMM() });
    showUndoToast(`จบการเฝ้าระวังของ ${c.nickname || 'นักเรียน'} แล้ว`, async () => {
      await FB.updateDocPath(['infirmaryCases', caseId], { careResolved: false, careResolvedAt: '' });
      this.app.toast('นำกลับเข้ากล่องเฝ้าระวังแล้วค่ะ', 'info');
    });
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
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0 gap-2">
        <div class="flex items-center gap-2 min-w-0">
          <button type="button" onclick="window.ROLE_NURSE.openCaseMoreSheet('${esc(c.id)}')" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-ink flex items-center justify-center shrink-0" aria-label="ย้อนกลับ"><i data-lucide="arrow-left" class="w-4 h-4"></i></button>
          <div class="min-w-0">
            <h3 class="plp-t-section text-ink truncate">ไทม์ไลน์สถานะ · ${esc(st.nickname)}</h3>
            <p class="text-xs text-muted truncate">${formatStudentNameHTML(st)}</p>
          </div>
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
        <button type="button" onclick="window.ROLE_NURSE.openCaseTimelineSheet('${esc(c.id)}');" class="w-full h-11 px-4 rounded-2xl bg-[#E6F1F4] text-[#203A3C] font-bold flex items-center justify-between">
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
          <button type="button" onclick="window.ROLE_NURSE.confirmDeleteCaseSheet('${esc(c.id)}');" class="w-full h-11 px-4 rounded-2xl bg-rose-50/70 text-rose-700 font-bold flex items-center justify-between mt-3">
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
          <button type="button" onclick="APP.closeSheet(true);window.ROLE_NURSE.deleteCase('${esc(c.id)}');" class="plp-btn plp-btn-danger-soft">ยืนยันลบเคส</button>
          <button type="button" onclick="APP.closeSheet(true)" class="plp-btn plp-btn-primary">ยกเลิก</button>
        </div>
      </div>
    `, false, false, false);
  },

  openStudentProfileSheet(sid, caseId = '') {
    const st = this.findStudentById(sid);
    if (!st) return this.isReadOnly() ? null : this.openCaseSheet(caseId || null);
    const locked = this.isReadOnly();
    this._lastProfileContext = { sid, caseId };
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
          <button type="button" onclick="window.ROLE_NURSE.openAppointmentSheet('${esc(st.id)}', 'profile');" class="h-11 rounded-2xl bg-[#EBF1F6] text-[#203A3C] font-bold flex items-center justify-center gap-1 text-[11px]">
            <i data-lucide="calendar" class="w-3.5 h-3.5 text-[#3F8897]"></i> วันนัดแพทย์
          </button>
          <button type="button" onclick="APP.closeSheet(true);window.ROLE_NURSE.openEmergencyById('${esc(st.id)}');" class="h-11 rounded-2xl bg-[#DC2626] text-white font-bold flex items-center justify-center gap-1 text-[11px]">
            <i data-lucide="ambulance" class="w-3.5 h-3.5"></i> ฉุกเฉิน
          </button>
        </div>
        ${caseId && !locked ? `
          <button type="button" onclick="window.ROLE_NURSE.openCaseSheet('${esc(caseId)}');" class="plp-btn plp-btn-primary w-full">แก้ไขรายละเอียดเคสนี้</button>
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

  async openAppointmentSheet(sid, backTarget = '') {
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
      backTarget: backTarget || '',
      dormId: st.dormId || 'day',
      date: cur.date || todayISO(),
      doctor: cur.doctor || '',
      hospital: cur.hospital || (this.app.getCfg().hospitals?.[0] || '')
    };
    this.renderAppointmentSheet(st);
  },

  backFromAppointmentSheet() {
    const bt = this.apptDraft?.backTarget || '';
    this.app.sheetDirty = false;
    if (bt === 'profile' && this._lastProfileContext) {
      return this.openStudentProfileSheet(this._lastProfileContext.sid, this._lastProfileContext.caseId);
    }
    if (bt === 'case' && this.caseDraft) {
      return this.renderCaseSheet();
    }
    this.app.closeSheet(true);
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
    const hasBack = Boolean(d.backTarget);
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0 gap-2">
        <div class="flex items-center gap-2 min-w-0">
          ${hasBack ? `<button type="button" onclick="window.ROLE_NURSE.backFromAppointmentSheet()" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-ink flex items-center justify-center shrink-0" aria-label="ย้อนกลับ"><i data-lucide="arrow-left" class="w-4 h-4"></i></button>` : ''}
          <div class="min-w-0">
            <h3 class="plp-t-section text-[#203A3C] truncate">อัปเดตวันนัดพบแพทย์</h3>
            <p class="text-xs text-muted truncate">${formatStudentNameHTML(st)}</p>
          </div>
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
      this.app.toast(sheetRes?.sheetOk ? 'บันทึกวันนัดและลงชีตเรียบร้อยแล้วค่ะ' : 'บันทึกวันนัดเรียบร้อยแล้วค่ะ', 'success');
      if (d.backTarget === 'case' && this.caseDraft) this.renderCaseSheet();
      else this.app.closeSheet(true);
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
   * หน้าต่างเปิดเคสใหม่ / แก้ไขเคส (แทรกเวลาอาการระหว่างพัก + ถามเวลารับเคสย้อนหลัง)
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
      const existingPathogens = this.getCaseDiseasesList(ex);

      this.caseDraft = {
        id: ex.id,
        sheetRowKey: ex.sheetRowKey || '',
        date: ex.date || this.dateISO,
        time: ex.time || nowHHMM(),
        timeEdited: true,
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
        timeEdited: false,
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
      presets: ['ตอนนี้', '08:00', '10:30', '13:00', '15:00'],
      onSelect: (hhmm) => {
        this.caseDraft.time = hhmm;
        this.caseDraft.timeEdited = true;
        const lbl = document.getElementById('caseTimeValLbl');
        if (lbl) lbl.textContent = `${hhmm} น.`;
        this.app.sheetDirty = true;
      }
    });
  },

  appendTimestampedCareNote() {
    if (!this.caseDraft) return;
    const ta = document.getElementById('caseServiceTextarea');
    const stamp = `[${nowHHMM()} น.] `;
    const cur = String(this.caseDraft.service || '').trimEnd();
    const nextVal = cur ? `${cur}\n${stamp}` : stamp;
    this.caseDraft.service = nextVal;
    if (ta) {
      ta.value = nextVal;
      plpAutoGrow(ta);
      ta.focus();
      ta.setSelectionRange(nextVal.length, nextVal.length);
    }
    this.app.sheetDirty = true;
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

    const openSameDay = !this.caseDraft.id
      ? this.cases.find(c => c.studentId === st.id && !CLOSED_STATUSES.includes(normalizeCaseStatus(c.status)))
      : null;
    const warnBox = document.getElementById('caseActiveDuplicateHint');
    if (warnBox) {
      if (openSameDay) {
        warnBox.classList.remove('hidden');
        warnBox.innerHTML = `
          <div class="p-3 rounded-2xl bg-amber-50 text-amber-950 flex items-center justify-between gap-2">
            <p class="text-[11.5px] leading-snug"><b>${esc(st.nickname)}</b> กำลังพักอยู่ที่เรือนพยาบาลอยู่แล้ว (${esc(openSameDay.status)}) หากมีอาการใหม่ระหว่างพักแนะนำให้บันทึกต่อในเคสเดิมค่ะ</p>
            <button type="button" onclick="window.ROLE_NURSE.openCaseSheet('${esc(openSameDay.id)}')" class="shrink-0 h-8 px-2.5 rounded-xl bg-[#203A3C] text-white font-bold text-[11px]">เปิดเคสเดิม</button>
          </div>
        `;
      } else {
        warnBox.classList.add('hidden');
        warnBox.innerHTML = '';
      }
    }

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
    const warnBox = document.getElementById('caseActiveDuplicateHint');
    if (warnBox) { warnBox.classList.add('hidden'); warnBox.innerHTML = ''; }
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
          <div id="caseActiveDuplicateHint" class="hidden"></div>
        </div>

        <div class="plp-collapse-group">
          <div id="caseParaHintCollapse" class="plp-collapse">
            <div id="caseParaHintBox"></div>
          </div>
        </div>

        <div class="space-y-1.5">
          <label class="plp-label">ผู้ส่งต่อ</label>
          <div class="grid grid-cols-3 gap-1.5">
            ${REFERRER_TYPES.map(rt => {
              const on = d.referrerType === rt;
              return `<button type="button" data-ref-type="${rt}" onclick="window.ROLE_NURSE.setCaseReferrerTypeDom('${rt}')" class="h-9 rounded-2xl font-bold text-xs transition ${on ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}">${rt}</button>`;
            }).join('')}
          </div>
          <div class="plp-collapse-group">
            <div id="caseTeacherRefCollapse" class="plp-collapse ${d.referrerType === 'ครู' ? 'is-open' : ''}">
              <div class="pt-1.5">
                <input id="caseTeacherRefInp" type="text" list="staffNameDatalist" value="${esc(d.referrerName)}" oninput="window.ROLE_NURSE.caseDraft.referrerName=this.value;" placeholder="พิมพ์ค้นหาชื่อครูผู้ส่งต่อ..." class="plp-input" />
              </div>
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
          ${renderSearchBoxHTML({
            id: 'caseSymSearchInp',
            value: this.symptomFilter,
            oninputExpr: 'window.ROLE_NURSE.symptomFilter=this.value;window.ROLE_NURSE.renderSymptomsChipsDom();',
            placeholder: 'ค้นหาอาการ...',
            bgClass: 'bg-[#EBF1F6]',
            extraAttrs: 'data-no-dirty'
          })}
          <div id="caseSymChipsWrap" class="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto pt-0.5"></div>
        </div>

        <div class="plp-field">
          <div class="flex items-center justify-between gap-2">
            <label class="plp-label">การดูแล / รักษา</label>
            <button type="button" onclick="window.ROLE_NURSE.appendTimestampedCareNote()" class="px-2.5 py-1 rounded-full bg-[#E6F1F4] text-[#203A3C] font-bold text-[11px] active:scale-95 transition">+ แทรกเวลา/อาการระหว่างพัก</button>
          </div>
          <textarea id="caseServiceTextarea" rows="2" oninput="window.plpAutoGrow(this);window.ROLE_NURSE.caseDraft.service=this.value;" placeholder="เช่น ล้างแผล เช็ดตัวลดไข้ จ่ายยา... (กด + แทรกเวลาเมื่อเกิดอาการใหม่ระหว่างพัก)" class="plp-autogrow">${esc(d.service)}</textarea>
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

        <div class="plp-collapse-group">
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
              <button type="button" onclick="if(!window.ROLE_NURSE.caseDraft.studentId){window.APP.toast('กรุณาเลือกนักเรียนก่อนค่ะ','error');return;}window.ROLE_NURSE.openAppointmentSheet(window.ROLE_NURSE.caseDraft.studentId,'case');" class="w-full h-9 rounded-2xl bg-white text-[#203A3C] font-bold text-xs flex items-center justify-center gap-1">
                <i data-lucide="calendar-plus" class="w-3.5 h-3.5 text-[#3F8897]"></i> + อัปเดตวันนัดครั้งถัดไป
              </button>
            </div>
          </div>
        </div>

        <div class="p-3.5 rounded-2xl bg-rose-50/55 space-y-2.5">
          <label class="font-bold text-rose-950 block">โรคติดต่อ / เฝ้าระวัง (เลือกได้หลายโรคหากพบเชื้อร่วม)</label>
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
          <input type="text" value="${esc(d.otherPathogen)}" oninput="window.ROLE_NURSE.caseDraft.otherPathogen=this.value;" placeholder="โรคติดต่ออื่นๆ (ถ้ามี คั่นด้วยเครื่องหมายจุลภาค)..." class="w-full h-10 bg-white rounded-2xl px-3.5 text-xs text-ink outline-none" />
        </div>

        <div class="space-y-2.5">
          <input type="text" value="${esc(d.continuousCare)}" oninput="window.ROLE_NURSE.caseDraft.continuousCare=this.value;" placeholder="ดูแลต่อเนื่อง / เฝ้าระวัง (จะค้างจนกว่าผู้ปกครองรับกลับหรือจบเฝ้าระวัง)..." class="plp-input" />
          <textarea rows="1" oninput="window.plpAutoGrow(this);window.ROLE_NURSE.caseDraft.note=this.value;" placeholder="หมายเหตุ..." class="plp-autogrow">${esc(d.note)}</textarea>
        </div>
      </div>

      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb">
        <button id="btnSaveNurseCase" type="button" onclick="window.ROLE_NURSE.saveCaseForm(this, false)" class="plp-btn plp-btn-primary w-full">บันทึกเคส</button>
      </div>
    `, true, true, true);

    this.renderSymptomsChipsDom();
    this.renderCareChipsDom();
    this.updateParacetamolHintDom();
    setTimeout(() => {
      document.querySelectorAll('#sheetPanel textarea.plp-autogrow').forEach(el => plpAutoGrow(el));
    }, 30);
  },

  openRetroactiveTimeDialog() {
    const d = this.caseDraft;
    if (!d) return;
    const isClosed = CLOSED_STATUSES.includes(d.status);
    const curNow = nowHHMM();
    if (isClosed && !d.closedTime) d.closedTime = curNow;

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="flex items-center gap-2 min-w-0">
          <button type="button" onclick="window.ROLE_NURSE.renderCaseSheet()" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-ink flex items-center justify-center shrink-0" aria-label="ย้อนกลับ"><i data-lucide="arrow-left" class="w-4 h-4"></i></button>
          <div class="min-w-0">
            <h3 class="plp-t-section text-amber-900 truncate">ระบุเวลารับเคสจริงก่อนบันทึก</h3>
            <p class="text-xs text-muted truncate">บันทึกเคสใหม่ในสถานะ "${esc(d.status)}"</p>
          </div>
        </div>
        <button type="button" onclick="window.ROLE_NURSE.renderCaseSheet()" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-4 text-xs">
        <p class="p-3 rounded-2xl bg-amber-50 text-amber-950 leading-relaxed">
          เพื่อคำนวณระยะเวลาการให้บริการและช่วงเวลาที่เคสหนาแน่นได้ถูกต้อง <b>${esc(d.nickname || 'นักเรียน')}</b> มารับบริการที่เรือนพยาบาลตั้งแต่กี่โมงคะ?
        </p>

        <div class="space-y-2">
          <label class="plp-label">เวลารับเคสเข้าเรือนพยาบาล</label>
          <div class="grid grid-cols-4 gap-1.5">
            ${[[-15,'-15 นาที'],[-30,'-30 นาที'],[-60,'-1 ชม.'],[0,'ตอนนี้']].map(([mins, lbl]) => `
              <button type="button" onclick="window.ROLE_NURSE.setRetroCaseTimeOffset(${mins})" class="h-9 rounded-full bg-[#EBF1F6] text-ink font-bold text-[11px] active:scale-95 transition">${lbl}</button>
            `).join('')}
          </div>
          <button type="button" onclick="window.ROLE_NURSE.pickRetroTime('time')" class="plp-picker-btn w-full tnums">
            <span id="retroTimeInLbl">${esc(d.time)} น.</span>
            <i data-lucide="clock" class="w-4 h-4 text-[#3F8897]"></i>
          </button>
        </div>

        ${isClosed ? `
          <div class="space-y-1.5">
            <label class="plp-label">เวลาปิดเคส / รับกลับ</label>
            <button type="button" onclick="window.ROLE_NURSE.pickRetroTime('closedTime')" class="plp-picker-btn w-full tnums">
              <span id="retroTimeOutLbl">${esc(d.closedTime || curNow)} น.</span>
              <i data-lucide="clock" class="w-4 h-4 text-[#3F8897]"></i>
            </button>
          </div>
        ` : ''}
      </div>
      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb flex gap-2">
        <button type="button" onclick="window.ROLE_NURSE.renderCaseSheet()" class="plp-btn plp-btn-secondary flex-1">กลับไปแก้ฟอร์ม</button>
        <button type="button" onclick="window.ROLE_NURSE.saveCaseForm(this, true)" class="plp-btn plp-btn-primary flex-[1.5]">ยืนยันเวลาและบันทึกเคส</button>
      </div>
    `, false, false, true);
  },

  setRetroCaseTimeOffset(deltaMins) {
    if (!this.caseDraft) return;
    const t = deltaMins === 0 ? nowHHMM() : shiftHHMM(nowHHMM(), deltaMins);
    this.caseDraft.time = t;
    this.caseDraft.timeEdited = true;
    const lbl = document.getElementById('retroTimeInLbl');
    if (lbl) lbl.textContent = `${t} น.`;
  },

  pickRetroTime(field) {
    if (!this.caseDraft) return;
    openThaiTimePicker({
      value: this.caseDraft[field] || nowHHMM(),
      title: field === 'closedTime' ? 'เวลาปิดเคส / รับกลับ' : 'เวลารับเคสเข้าเรือนพยาบาล',
      presets: ['ตอนนี้', '08:30', '10:30', '13:00', '15:00'],
      onSelect: (hhmm) => {
        this.caseDraft[field] = hhmm;
        if (field === 'time') this.caseDraft.timeEdited = true;
        const lbl = document.getElementById(field === 'closedTime' ? 'retroTimeOutLbl' : 'retroTimeInLbl');
        if (lbl) lbl.textContent = `${hhmm} น.`;
      }
    });
  },

  async saveCaseForm(btnEl, bypassRetroCheck = false) {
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

    if (!bypassRetroCheck && !d.id && !d.timeEdited && DOWNSTREAM_STATUSES.includes(d.status)) {
      this.openRetroactiveTimeDialog();
      return;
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
        const otherList = String(d.otherPathogen || '').split(',').map(s => s.trim()).filter(Boolean);
        const allDiseases = [...new Set([...atkDis, ...contDis, ...otherList])];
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
          otherDisease: otherList.join(', '),
          continuousCare: (d.continuousCare || '').trim(),
          careResolved: false,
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

        if (allDiseases.length) {
          const logPayload = {
            date: record.date,
            studentId: record.studentId,
            studentName: matchedStu ? formatStudentLabel(matchedStu, 'dropdown') : (record.studentName || record.studentNameNoTitle),
            dormId: record.dormId,
            className: resolveStudyRoom(matchedStu, record.className) || record.className,
            diseases: allDiseases,
            pathogen: pathogenStr,
            preEntry: false,
            caseId: docId,
            source: 'เรือนพยาบาล'
          };
          await FB.saveDocMerge(['pathogenLogs', `case_${docId}`], logPayload).catch(() => {});
          this.checkAndShowOutbreakAlertModal(allDiseases, { id: `case_${docId}`, ...logPayload });
        }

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

  /* ========================================================================
   * Export Helpers: บังคับใช้ช่อง "การดูแล / รักษา" (service) แทนอาการเสมอ
   * ======================================================================== */
  mapCaseToExportItem(c, mode = 'status') {
    const { st, dm } = this.getStudentMetaForCase(c);
    const locTag = dm ? `หอ${dm.short}` : 'ไป-กลับ';
    const dormColor = dm ? dm.main : '#3F8897';
    const prefix = this.formatFormalStudentPrefix(st);
    const serviceTxt = String(c.service || '').trim();
    const serviceSingleLine = serviceTxt.replace(/\s*\n+\s*/g, ' / ');
    const disList = this.getCaseDiseasesList(c);
    const careList = parseKnownMultiSelect(c.careActions || c.referral, CARE_OPTIONS);
    const refStr = c.referrer || c.sender || '';
    const timePart = `${c.time || '-'} น.${c.closedTime ? ` – ${c.closedTime} น.` : ''}`;
    const metaLine = [timePart, refStr ? `ผู้ส่งต่อ: ${refStr}` : ''].filter(Boolean).join(' · ');

    const baseCard = {
      id: c.id,
      st,
      cardTitle: prefix,
      locTag,
      dormColor,
      metaLine,
      temp: c.temp || '',
      serviceLine: serviceTxt,
      diseaseLine: disList.join(', '),
      careActionLine: careList.join(' · '),
      hospitalLine: c.hospital ? `${c.hospital}${c.referralReason ? ` (${c.referralReason})` : ''}` : '',
      continuousCareLine: String(c.continuousCare || '').trim(),
      noteLine: String(c.note || '').trim()
    };

    if (mode === 'care') {
      return {
        ...baseCard,
        formalLine: `${prefix} เฝ้าระวัง ${c.continuousCare || '-'}${serviceSingleLine ? ` การดูแล ${serviceSingleLine}` : ''}`
      };
    }

    if (mode === 'contagious') {
      const disStr = disList.join(' , ');
      return {
        ...baseCard,
        formalLine: `${prefix} โรคติดต่อ ${disStr}${serviceSingleLine ? ` การดูแล ${serviceSingleLine}` : ''}`
      };
    }

    const extraParts = [];
    if (serviceSingleLine) extraParts.push(`การดูแล ${serviceSingleLine}`);
    if (c.hospital) extraParts.push(`ส่งต่อ ${c.hospital}`);
    return {
      ...baseCard,
      formalLine: `${prefix}${extraParts.length ? ` ${extraParts.join(' ')}` : ''}`
    };
  },

  copyCareListText() {
    const items = this.getContinuousCareCases().map(c => this.mapCaseToExportItem(c, 'care'));
    this.app.copyText(this.buildFormalLineText({
      heading: 'รายชื่อนักเรียนที่ต้องดูแลต่อเนื่องและเฝ้าระวัง',
      dateISO: this.dateISO,
      items
    }));
  },

  openCareListExportSheet() {
    const items = this.getContinuousCareCases().map(c => this.mapCaseToExportItem(c, 'care'));
    this.openExportSelectSheet({
      heading: 'ดูแลต่อเนื่อง / เฝ้าระวัง',
      filenamePrefix: 'ดูแลต่อเนื่อง',
      barBg: '#EDE6FA',
      barText: '#203A3C',
      dot: '#7C3AED',
      items,
      emptyText: 'ไม่มีรายการเฝ้าระวังต่อเนื่อง'
    });
  },

  copyContagiousListText() {
    const items = this.getContagiousCasesToday().map(c => this.mapCaseToExportItem(c, 'contagious'));
    this.app.copyText(this.buildFormalLineText({
      heading: 'รายชื่อนักเรียนที่มีอาการโรคติดต่อ',
      dateISO: this.dateISO,
      items
    }));
  },

  openContagiousExportSheet() {
    const items = this.getContagiousCasesToday().map(c => this.mapCaseToExportItem(c, 'contagious'));
    this.openExportSelectSheet({
      heading: 'นักเรียนมีอาการโรคติดต่อ',
      filenamePrefix: 'โรคติดต่อ',
      barBg: '#FFE4E8',
      barText: '#9F1239',
      dot: '#E11D48',
      items,
      emptyText: 'ไม่มีรายชื่อนักเรียนที่มีอาการโรคติดต่อ'
    });
  },

  getStatusFormalHeading(statusKey) {
    const map = {
      'รอตรวจ': 'รายชื่อนักเรียนที่รอตรวจเรือนพยาบาล',
      'พักสังเกตอาการ': 'รายชื่อนักเรียนที่พักสังเกตอาการเรือนพยาบาล',
      'รอกลับห้อง/หอ': 'รายชื่อนักเรียนที่รอกลับห้องเรียนและหอนอน',
      'รอส่งต่อบ้าน': 'รายชื่อนักเรียนที่รอผู้ปกครองรับกลับบ้าน',
      'รอส่งต่อ รพ.': 'รายชื่อนักเรียนที่รอส่งต่อโรงพยาบาล',
      'ครูรับกลับแล้ว': 'รายชื่อนักเรียนที่ครูรับกลับแล้ว',
      'ผู้ปกครองรับกลับแล้ว': 'รายชื่อนักเรียนที่ผู้ปกครองรับกลับแล้ว'
    };
    return map[statusKey] || `รายชื่อนักเรียนสถานะ ${statusKey}`;
  },

  copyStatusGroupText(statusKey) {
    const items = this.cases.filter(c => c.status === statusKey).map(c => this.mapCaseToExportItem(c, 'status'));
    this.app.copyText(this.buildFormalLineText({
      heading: this.getStatusFormalHeading(statusKey),
      dateISO: this.dateISO,
      items
    }));
  },

  openStatusGroupExportSheet(statusKey) {
    const meta = ALL_STATUS_META.find(m => m.key === statusKey) || { barBg: '#DCF0F3', barText: '#203A3C', dot: '#3F8897' };
    const items = this.cases.filter(c => c.status === statusKey).map(c => this.mapCaseToExportItem(c, 'status'));
    this.openExportSelectSheet({
      heading: statusKey,
      filenamePrefix: `สถานะ_${statusKey}`,
      barBg: meta.barBg,
      barText: meta.barText,
      dot: meta.dot,
      items,
      emptyText: `ไม่มีเคสในสถานะ${statusKey}`
    });
  },

/* ========================================================================
   * แท็บ 1: คัดกรองและคิวเรียกพบ (ไม่เก็บเวลาตอนเรียก · เช้า–เย็น 6 หอ + ป้อมยาม + ปุ่มย้อนกลับ)
   * ======================================================================== */
  getDormScreeningFlaggedList() {
    const feverTh = Number(this.app?.getCfg()?.feverThreshold) || 37.5;
    const flagged = [];
    const seen = new Set();

    DORMS.forEach(dm => {
      const pub = this.dormPubTodayMap?.[dm.id] || {};
      const mTemps = pub.morningTemps || {};
      const mNotes = pub.morningNotes || {};
      const eTemps = pub.eveningTemps || {};
      const eNotes = pub.eveningNotes || {};
      const ovMap = pub.overnightFollowUp || {};
      const stMap = pub.statuses || {};

      const stuIds = new Set([
        ...Object.keys(mTemps),
        ...Object.keys(mNotes),
        ...Object.keys(eTemps),
        ...Object.keys(eNotes),
        ...Object.keys(ovMap)
      ]);

      stuIds.forEach(sid => {
        if (stMap[sid] === 'AT_HOME') return;
        const mT = parseFloat(mTemps[sid]);
        const eT = parseFloat(eTemps[sid]);
        const mFever = !isNaN(mT) && mT >= feverTh;
        const eFever = !isNaN(eT) && eT >= feverTh;
        const mNote = String(mNotes[sid] || '').trim();
        const eNote = String(eNotes[sid] || '').trim();
        const isPersisting = ovMap[sid] === 'PERSISTING';

        if (!mFever && !eFever && !mNote && !eNote && !isPersisting) return;
        const st = this.findStudentById(sid);
        if (!st) return;

        const reasons = [];
        if (mFever) reasons.push(`ไข้เช้า ${mTemps[sid]}°C`);
        if (isPersisting) reasons.push('อาการต่อเนื่องจากเมื่อคืน');
        if (mNote) reasons.push(`เช้า: ${mNote}`);
        if (eFever) reasons.push(`ไข้เย็น ${eTemps[sid]}°C`);
        if (eNote) reasons.push(`เย็น: ${eNote}`);

        seen.add(sid);
        flagged.push({
          studentId: sid,
          st,
          dormId: dm.id,
          dormShort: dm.short,
          dormColor: dm.main,
          temp: eFever ? eTemps[sid] : (mFever ? mTemps[sid] : ''),
          reason: reasons.join(' · '),
          urgent: mFever || eFever || isPersisting
        });
      });
    });

    // รวมเด็กไป-กลับที่ป้อมยามแจ้งไข้ / ตรวจร่างกายผิดปกติ / ATK พบเชื้อ
    const gateRecs = this.gateTodayDoc?.records || {};
    Object.entries(gateRecs).forEach(([sid, rec]) => {
      if (!rec || seen.has(sid)) return;
      const gT = parseFloat(rec.temp);
      const gFever = !isNaN(gT) && gT >= feverTh;
      const bodyAbnormal = rec.bodyOk === false;
      const atkPos = rec.atkStatus === 'POS';
      const gNote = String(rec.note || rec.symptom || '').trim();
      if (!gFever && !bodyAbnormal && !atkPos && !gNote) return;

      const st = this.findStudentById(sid);
      if (!st) return;

      const parts = [];
      if (atkPos) parts.push(`ATK พบเชื้อ (${(rec.positiveDiseases || []).join('+') || 'บวก'})`);
      if (gFever) parts.push(`ป้อมยาม ${rec.temp}°C`);
      if (bodyAbnormal) parts.push(rec.bodyNote || 'ตรวจร่างกายพบความผิดปกติ');
      if (gNote) parts.push(gNote);

      flagged.push({
        studentId: sid,
        st,
        dormId: 'day',
        dormShort: 'ไป-กลับ',
        dormColor: DAY_STUDENT_COLOR || '#3F8897',
        temp: gFever ? rec.temp : '',
        reason: parts.join(' · '),
        urgent: atkPos || gFever || bodyAbnormal
      });
    });

    return flagged.sort((a, b) => Number(b.urgent) - Number(a.urgent));
  },

  renderScreeningTab(root) {
    const locked = this.isReadOnly();
    const queueItems = Array.isArray(this.nurseCallDoc?.items) ? this.nurseCallDoc.items : [];
    const waitingQueue = queueItems.filter(it => !it.arrived);
    const arrivedQueue = queueItems.filter(it => it.arrived);
    const queuedIds = new Set(queueItems.map(it => it.studentId));
    const activeCaseIds = new Set(this.cases.map(c => c.studentId));
    const flaggedList = this.getDormScreeningFlaggedList();
    const q = (this.screeningSearch || '').trim().toLowerCase();

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        ${this.renderIdCardBookTopBarHTML()}
        ${this.renderWeeklyStripHTML()}
        ${locked ? renderReadOnlyBannerHTML(this.dateISO) : ''}

        <!-- กล่องบน: คิวเรียกพบเรือนพยาบาล (ไม่จับเวลาตอนเรียก เริ่มจับเวลาจริงเมื่อกดมาถึงแล้ว + มีปุ่มย้อนกลับ) -->
        <section class="soft-card plp-elevated overflow-hidden">
          <div class="px-4 py-3 bg-[#DCF0F3] flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 min-w-0">
              <span class="w-2.5 h-2.5 rounded-full bg-[#3F8897] shrink-0"></span>
              <h2 class="font-bold text-sm text-ink truncate tnums">คิวเรียกพบเรือนพยาบาล (${waitingQueue.length})</h2>
            </div>
            <div class="flex items-center gap-1 shrink-0">
              ${!locked ? `
                <button type="button" onclick="window.ROLE_NURSE.openAddQueueSheet()" class="h-8 px-2.5 rounded-xl bg-[#203A3C] text-white font-bold text-[11px] flex items-center gap-1">
                  <i data-lucide="plus" class="w-3.5 h-3.5"></i> เพิ่มชื่อ
                </button>
              ` : ''}
              <button type="button" onclick="window.ROLE_NURSE.copyScreeningQueueText()" class="w-8 h-8 rounded-xl hover:bg-black/5 text-ink flex items-center justify-center" title="คัดลอกข้อความ">
                <i data-lucide="copy" class="w-4 h-4"></i>
              </button>
              <button type="button" onclick="window.ROLE_NURSE.openScreeningQueueExportSheet()" class="w-8 h-8 rounded-xl hover:bg-black/5 text-ink flex items-center justify-center" title="เลือกรายชื่อ / บันทึกภาพ PNG">
                <i data-lucide="image" class="w-4 h-4"></i>
              </button>
            </div>
          </div>

          <div class="divide-y divide-line/60 bg-white">
            ${waitingQueue.map(it => {
              const st = this.findStudentById(it.studentId) || it;
              const dm = it.dormId && it.dormId !== 'day' ? getDorm(it.dormId) : null;
              return `
                <div class="p-3.5 space-y-2">
                  <div class="flex items-start justify-between gap-2">
                    <div class="flex items-center gap-2.5 min-w-0">
                      ${avatarHTML(st, 'sm')}
                      <div class="min-w-0">
                        <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
                        <p class="text-[11px] text-muted">${dm ? `หอ${esc(dm.short)}` : 'ไป-กลับ'}${it.reason ? ` · ${esc(it.reason)}` : ''}</p>
                      </div>
                    </div>
                    ${!locked ? `
                      <button type="button" onclick="window.ROLE_NURSE.removeQueueItem('${esc(it.id)}')" class="w-8 h-8 rounded-xl bg-[#EBF1F6] text-muted hover:text-rose-600 flex items-center justify-center shrink-0" title="นำออกจากคิว">×</button>
                    ` : ''}
                  </div>
                  ${!locked ? `
                    <button type="button" onclick="window.ROLE_NURSE.markQueueArrived('${esc(it.id)}', this)" class="w-full h-10 rounded-2xl bg-[#203A3C] text-white font-bold text-xs flex items-center justify-center gap-1.5 active:scale-[0.98] transition">
                      <i data-lucide="check-circle-2" class="w-4 h-4"></i> มาถึงแล้ว → ส่งเข้ารอตรวจ (เริ่มจับเวลาจริง)
                    </button>
                  ` : ''}
                </div>
              `;
            }).join('') || '<div class="p-6 text-center text-muted">ยังไม่มีนักเรียนรอเรียกมาเรือนพยาบาล</div>'}
          </div>

          ${arrivedQueue.length ? `
            <div class="p-3.5 bg-[#F2F7FD] border-t border-line/60 space-y-2">
              <p class="text-[11px] font-bold text-muted tnums">มาถึงเรือนพยาบาลแล้ว (${arrivedQueue.length} คน)</p>
              <div class="space-y-1.5">
                ${arrivedQueue.map(it => {
                  const st = this.findStudentById(it.studentId) || it;
                  return `
                    <div class="p-2.5 rounded-2xl bg-white flex items-center justify-between gap-2">
                      <div class="flex items-center gap-2 min-w-0">
                        ${avatarHTML(st, 'sm')}
                        <div class="min-w-0">
                          <p class="font-bold text-ink truncate">${esc(st.nickname || it.nickname || '-')} <span class="font-normal text-muted tnums">(${esc(it.arrivedAt || '-')} น.)</span></p>
                          <p class="text-[10.5px] text-emerald-700 font-semibold">✓ เข้ารอตรวจแล้ว</p>
                        </div>
                      </div>
                      ${!locked ? `
                        <div class="flex items-center gap-1 shrink-0">
                          <button type="button" onclick="window.ROLE_NURSE.undoQueueArrived('${esc(it.id)}')" class="h-8 px-2.5 rounded-xl bg-[#EBF1F6] text-muted font-bold text-[11px]">ย้อนกลับ</button>
                          ${it.caseId ? `<button type="button" onclick="window.ROLE_NURSE.openCaseSheet('${esc(it.caseId)}')" class="h-8 px-2.5 rounded-xl bg-[#203A3C] text-white font-bold text-[11px]">ดูเคส</button>` : ''}
                        </div>
                      ` : ''}
                    </div>
                  `;
                }).join('')}
              </div>
            </div>
          ` : ''}
        </section>

        <!-- กล่องล่าง: แจ้งเตือนไข้/อาการจากหอนอน 6 หอ (เช้า+เย็น) และป้อมยาม -->
        <section class="soft-card overflow-hidden">
          <div class="px-4 py-3 bg-[#FEF0C3] flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 min-w-0">
              <span class="w-2.5 h-2.5 rounded-full bg-[#D97706] shrink-0"></span>
              <h2 class="font-bold text-sm text-ink truncate tnums">แจ้งเตือนไข้/อาการจากหอนอนและป้อมยาม (${flaggedList.length})</h2>
            </div>
          </div>

          <div class="p-3 bg-white border-b border-line/60">
            ${renderSearchBoxHTML({
              id: 'nurseScreenFlagSearch',
              value: this.screeningSearch,
              oninputExpr: 'window.ROLE_NURSE.filterScreeningFlagDom(this.value)',
              placeholder: 'ค้นหาชื่อเล่น หอนอน หรืออาการ...',
              bgClass: 'bg-[#EBF1F6]'
            })}
          </div>

          <div id="nurseScreeningFlagList" class="divide-y divide-line/60 bg-white">
            ${flaggedList.map(item => {
              const inQueue = queuedIds.has(item.studentId);
              const inCase = activeCaseIds.has(item.studentId);
              const hay = `${item.st.nickname || ''} ${item.st.fullNameNoTitle || ''} ${item.st.className || ''} ${item.dormShort || ''} ${item.reason || ''}`.toLowerCase();
              return `
                <div data-flag-row data-hay="${esc(hay)}" ${q && !hay.includes(q) ? 'style="display:none;"' : ''} class="p-3.5 flex items-start justify-between gap-2">
                  <div class="flex items-start gap-2.5 min-w-0">
                    ${avatarHTML(item.st, 'sm', item.urgent)}
                    <div class="min-w-0">
                      <p class="plp-t-card truncate">${formatStudentNameHTML(item.st)}</p>
                      <p class="text-[11px] font-semibold mt-0.5" style="color:${item.dormColor};">${item.dormId === 'day' ? 'ไป-กลับ (ป้อมยาม)' : `หอ${esc(item.dormShort)}`}</p>
                      <p class="text-[12px] ${item.urgent ? 'text-rose-700 font-semibold' : 'text-ink/85'} leading-snug mt-0.5">${esc(item.reason)}</p>
                    </div>
                  </div>
                  <div class="shrink-0">
                    ${inCase ? `
                      <span class="plp-badge plp-badge-green">เปิดเคสแล้ว</span>
                    ` : inQueue ? `
                      <span class="plp-badge plp-badge-neutral">อยู่ในคิวแล้ว</span>
                    ` : !locked ? `
                      <button type="button" onclick="window.ROLE_NURSE.addStudentToQueue('${esc(item.studentId)}','${esc(item.reason)}','${esc(item.temp || '')}')" class="h-9 px-3 rounded-2xl bg-[#203A3C] text-white font-bold text-xs active:scale-95 transition">+ ดึงเข้าคิว</button>
                    ` : ''}
                  </div>
                </div>
              `;
            }).join('') || '<div class="p-6 text-center text-muted">ยังไม่มีรายการแจ้งเตือนไข้หรืออาการวันนี้ ✓</div>'}
          </div>
        </section>
      </div>
    `;
  },

  filterScreeningFlagDom(qVal) {
    this.screeningSearch = qVal;
    const q = qVal.trim().toLowerCase();
    const box = document.getElementById('nurseScreeningFlagList');
    if (!box) return;
    box.querySelectorAll('[data-flag-row]').forEach(el => {
      const hay = el.getAttribute('data-hay') || '';
      el.style.display = (!q || hay.includes(q)) ? '' : 'none';
    });
  },

  async addStudentToQueue(sid, reason = '', temp = '') {
    if (this.isReadOnly()) return;
    const st = this.findStudentById(sid);
    if (!st) return;
    const cur = Array.isArray(this.nurseCallDoc?.items) ? [...this.nurseCallDoc.items] : [];
    if (cur.some(x => x.studentId === sid && !x.arrived)) {
      return this.app.toast('นักเรียนอยู่ในคิวเรียกแล้วค่ะ', 'info');
    }
    // ไม่บันทึกเวลาตอนเรียกคิวตาม requirement
    cur.push({
      id: 'q_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
      studentId: st.id,
      nickname: st.nickname || '',
      studentName: st.fullName || st.fullNameNoTitle || '',
      studentNameNoTitle: st.fullNameNoTitle || '',
      className: st.className || '',
      dormId: st.dormId || (st.isDayStudent ? 'day' : ''),
      temp: temp || '',
      reason: String(reason || '').trim(),
      arrived: false
    });
    await FB.saveDocMerge(['nurseCalls', this.dateISO], { date: this.dateISO, items: cur });
    this.app.toast(`เพิ่ม ${st.nickname} เข้าคิวเรียกแล้วค่ะ`, 'success');
  },

  async openAddQueueSheet() {
    if (this.isReadOnly()) return;
    await this.ensureAllStudentsLoaded();
    this.customCallDraft = { studentId: '', studentSearch: '', reason: '' };
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <h3 class="plp-t-section text-ink">เพิ่มรายชื่อเข้าคิวเรียกพบ</h3>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3 text-xs">
        <div class="space-y-1.5">
          <label class="plp-label">เลือกนักเรียน</label>
          <input id="qStuSearchInp" type="text" oninput="window.ROLE_NURSE.onQueueStudentSearchDom(this.value)" placeholder="พิมพ์ชื่อเล่น ชื่อจริง หรือห้อง..." class="plp-input" />
          <div id="qStuMatchList" class="hidden bg-[#F2F7FD] rounded-2xl divide-y divide-line/60 overflow-hidden max-h-48 overflow-y-auto"></div>
        </div>
        <div class="plp-field">
          <label class="plp-label">เหตุผลที่เรียก (ถ้ามี)</label>
          <input type="text" oninput="window.ROLE_NURSE.customCallDraft.reason=this.value;" placeholder="เช่น นัดทำแผล, ติดตามอาการไข้..." class="plp-input" />
        </div>
      </div>
      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb">
        <button type="button" onclick="window.ROLE_NURSE.submitCustomQueueItem(this)" class="plp-btn plp-btn-primary w-full">เพิ่มเข้าคิวเรียกพบ</button>
      </div>
    `, false, false, false);
  },

  onQueueStudentSearchDom(val) {
    this.customCallDraft.studentId = '';
    const box = document.getElementById('qStuMatchList');
    if (!box) return;
    const q = val.trim().toLowerCase();
    if (!q) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    const matched = this.allStudentsIndex.filter(st => `${st.nickname} ${st.fullName} ${st.fullNameNoTitle} ${st.className} ${st.dormShort}`.toLowerCase().includes(q)).slice(0, 8);
    box.classList.remove('hidden');
    box.innerHTML = matched.map(st => `
      <button type="button" onclick="window.ROLE_NURSE.selectQueueStudentDom('${esc(st.id)}')" class="w-full px-3 py-2 text-left flex items-center justify-between gap-2 hover:bg-white">
        <span class="font-bold text-ink truncate">${formatStudentNameHTML(st)}</span>
        <span class="text-[11px] text-muted shrink-0">${esc(st.dormShort || '-')}</span>
      </button>
    `).join('') || '<div class="p-3 text-center text-muted">ไม่พบรายชื่อนักเรียน</div>';
  },

  selectQueueStudentDom(sid) {
    const st = this.findStudentById(sid);
    if (!st) return;
    this.customCallDraft.studentId = st.id;
    const inp = document.getElementById('qStuSearchInp');
    if (inp) inp.value = formatStudentLabel(st, 'dropdown');
    const box = document.getElementById('qStuMatchList');
    if (box) { box.classList.add('hidden'); box.innerHTML = ''; }
  },

  async submitCustomQueueItem(btnEl) {
    const sid = this.customCallDraft?.studentId;
    if (!sid) {
      const inp = document.getElementById('qStuSearchInp');
      if (window.PLP?.setFieldError && inp) window.PLP.setFieldError(inp, 'กรุณาแตะเลือกนักเรียนจากรายการค่ะ');
      else this.app.toast('กรุณาเลือกนักเรียนก่อนค่ะ', 'error');
      return;
    }
    const run = async () => {
      await this.addStudentToQueue(sid, this.customCallDraft.reason || '');
      this.app.closeSheet(true);
    };
    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังเพิ่ม...');
    else await run();
  },

  async removeQueueItem(qId) {
    if (this.isReadOnly()) return;
    const prev = Array.isArray(this.nurseCallDoc?.items) ? [...this.nurseCallDoc.items] : [];
    const removed = prev.find(x => x.id === qId);
    const next = prev.filter(x => x.id !== qId);
    await FB.saveDocMerge(['nurseCalls', this.dateISO], { date: this.dateISO, items: next });
    showUndoToast(`นำ ${removed?.nickname || 'นักเรียน'} ออกจากคิวแล้ว`, async () => {
      await FB.saveDocMerge(['nurseCalls', this.dateISO], { date: this.dateISO, items: prev });
    });
  },

  async markQueueArrived(qId, btnEl) {
    if (this.isReadOnly()) return;
    const cur = Array.isArray(this.nurseCallDoc?.items) ? [...this.nurseCallDoc.items] : [];
    const target = cur.find(x => x.id === qId);
    if (!target || target.arrived) return;

    const run = async () => {
      const arrivedTime = nowHHMM(); // เริ่มจับเวลาจริงเมื่อมาถึงเรือนพยาบาลเท่านั้น
      const st = this.findStudentById(target.studentId);
      const docId = 'C' + Date.now();
      const dormId = target.dormId || st?.dormId || 'day';
      const isKnownDorm = DORMS.some(dm => dm.id === dormId);
      const actor = this.app.profile?.name || this.app.profile?.email || 'พยาบาล';
      const statusLogs = [{ status: 'รอตรวจ', time: arrivedTime, by: actor }];

      const record = {
        date: this.dateISO,
        time: arrivedTime,
        closedTime: '',
        studentId: target.studentId || '',
        dormId,
        dormitory: isKnownDorm ? getDorm(dormId).short : 'ไป-กลับ',
        className: target.className || st?.className || '',
        studentNameNoTitle: target.studentNameNoTitle || st?.fullNameNoTitle || '',
        studentName: target.studentName || st?.fullName || '',
        nickname: target.nickname || st?.nickname || '',
        weight: st?.weight || '',
        temp: target.temp || '',
        referrer: 'ครู',
        sender: 'ครู',
        symptoms: [],
        service: '',
        status: 'รอตรวจ',
        statusLogs,
        statusTimeline: this.formatStatusTimeline(statusLogs),
        careActions: this.computeSuggestedCareActions({ status: 'รอตรวจ', time: arrivedTime }, ''),
        referral: [],
        hospital: '',
        referralReason: '',
        pathogen: '',
        continuousCare: '',
        careResolved: false,
        fromCallQueue: true,
        note: target.reason ? `เรียกคิว: ${target.reason}` : ''
      };

      await FB.saveInfirmaryCase(docId, record);
      const nextQueue = cur.map(x => x.id === qId ? { ...x, arrived: true, arrivedAt: arrivedTime, caseId: docId } : x);
      await FB.saveDocMerge(['nurseCalls', this.dateISO], { date: this.dateISO, items: nextQueue });
      this.refreshDormSummaryForDate(this.dateISO, dormId).catch(() => {});
      showUndoToast(`รับ ${target.nickname} เข้ารอตรวจเวลา ${arrivedTime} น. แล้ว`, () => this.undoQueueArrived(qId));
    };

    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังรับเข้าตรวจ...');
    else await run();
  },

  async undoQueueArrived(qId) {
    if (this.isReadOnly()) return;
    const cur = Array.isArray(this.nurseCallDoc?.items) ? [...this.nurseCallDoc.items] : [];
    const target = cur.find(x => x.id === qId);
    if (!target || !target.arrived) return;
    this.app.showSavingPill?.('กำลังย้อนกลับสถานะคิว...');
    try {
      if (target.caseId) {
        const targetCase = this.cases.find(c => c.id === target.caseId) || {
          id: target.caseId, date: this.dateISO, dormId: target.dormId, studentId: target.studentId, studentNameNoTitle: target.studentNameNoTitle
        };
        await FB.deleteInfirmaryCase(targetCase).catch(() => {});
        this.refreshDormSummaryForDate(this.dateISO, target.dormId).catch(() => {});
      }
      const nextQueue = cur.map(x => x.id === qId ? { ...x, arrived: false, arrivedAt: '', caseId: '' } : x);
      await FB.saveDocMerge(['nurseCalls', this.dateISO], { date: this.dateISO, items: nextQueue });
      this.app.toast(`ย้อนกลับคิว ${target.nickname} เป็นยังไม่มาถึงแล้วค่ะ`, 'info');
    } catch (err) {
      this.app.toast(`ย้อนกลับไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.app.hideSavingPill?.();
    }
  },

  mapQueueToExportItems() {
    const waiting = (this.nurseCallDoc?.items || []).filter(it => !it.arrived);
    return waiting.map(it => {
      const st = this.findStudentById(it.studentId) || {
        id: it.studentId, nickname: it.nickname, fullName: it.studentName, fullNameNoTitle: it.studentNameNoTitle, className: it.className
      };
      const dm = it.dormId && it.dormId !== 'day' ? getDorm(it.dormId) : null;
      const prefix = this.formatFormalStudentPrefix(st);
      const reasonTxt = String(it.reason || '').trim();
      return {
        id: it.id,
        st,
        cardTitle: prefix,
        locTag: dm ? `หอ${dm.short}` : 'ไป-กลับ',
        dormColor: dm ? dm.main : '#3F8897',
        queueReasonLine: reasonTxt || 'เรียกพบพยาบาล',
        formalLine: `${prefix}${reasonTxt ? ` ${reasonTxt}` : ''}`
      };
    });
  },

  copyScreeningQueueText() {
    const items = this.mapQueueToExportItems();
    this.app.copyText(this.buildFormalLineText({
      heading: 'รายชื่อนักเรียนที่เรียกพบเรือนพยาบาล',
      dateISO: this.dateISO,
      items
    }));
  },

  openScreeningQueueExportSheet() {
    const items = this.mapQueueToExportItems();
    this.openExportSelectSheet({
      heading: 'คิวเรียกพบเรือนพยาบาล',
      filenamePrefix: 'คิวเรียกพบพยาบาล',
      barBg: '#DCF0F3',
      barText: '#203A3C',
      dot: '#3F8897',
      items,
      emptyText: 'ยังไม่มีนักเรียนในคิวเรียกพบ'
    });
  },

  /* ========================================================================
   * แท็บ 3: เฝ้าระวังโรคติดต่อ (แก้บั๊กโครงสร้าง Array surveillanceDiseases + ตัวกรองสถิติโปร่ง 2 แถว)
   * ======================================================================== */
  getSurveillanceRulesArray() {
    const surv = getSurveillanceConfig(this.app?.getCfg() || {});
    if (Array.isArray(surv.rules)) return surv.rules;
    return Array.isArray(DEFAULT_SURVEILLANCE_RULES) ? DEFAULT_SURVEILLANCE_RULES : [];
  },

  getNormalizedPathogenEvents(extraLog = null) {
    const raw = [...(this.pathogenLogs || [])];
    if (extraLog && !raw.some(r => r.id === extraLog.id)) raw.unshift(extraLog);

    const eventMap = new Map();
    raw.forEach(r => {
      const date = String(r.date || '').slice(0, 10);
      if (!date) return;
      const disArr = Array.isArray(r.diseases) && r.diseases.length
        ? r.diseases.map(x => String(x || '').trim()).filter(Boolean)
        : String(r.pathogen || '').split(',').map(x => x.trim()).filter(Boolean);
      if (!disArr.length) return;

      const sid = String(r.studentId || r.studentName || r.id || '');
      const preEntry = Boolean(r.preEntry);
      const key = `${date}__${sid}__${preEntry ? 'PRE' : 'IN'}`;

      if (!eventMap.has(key)) {
        const st = r.studentId ? this.findStudentById(r.studentId) : null;
        const dormId = r.dormId || st?.dormId || 'day';
        eventMap.set(key, {
          id: r.id,
          rawIds: [r.id],
          date,
          studentId: r.studentId || '',
          studentName: r.studentName || (st ? formatStudentLabel(st, 'dropdown') : '-'),
          st,
          dormId,
          dormShort: dormId === 'day' ? 'ไป-กลับ' : (DORMS.some(d => d.id === dormId) ? getDorm(dormId).short : '-'),
          className: resolveStudyRoom(st, r.className) || '-',
          registeredClassName: r.className || st?.className || '-',
          diseases: [...new Set(disArr)],
          preEntry,
          source: r.source || '',
          caseId: r.caseId || '',
          note: r.note || ''
        });
      } else {
        const ex = eventMap.get(key);
        ex.rawIds.push(r.id);
        disArr.forEach(d => { if (!ex.diseases.includes(d)) ex.diseases.push(d); });
      }
    });

    return Array.from(eventMap.values()).sort((a, b) => b.date.localeCompare(a.date));
  },

  evaluateOutbreaks(refDateISO = todayISO(), extraLog = null) {
    const rulesArr = this.getSurveillanceRulesArray();
    const inSchoolEvents = this.getNormalizedPathogenEvents(extraLog).filter(ev => !ev.preEntry);
    const alerts = [];

    rulesArr.forEach(rule => {
      if (!rule || rule.enabled === false) return;
      const dis = String(rule.name || '').trim();
      if (!dis) return;
      const limit = Math.max(1, Number(rule.threshold) || 2);
      const winDays = Math.max(1, Number(rule.windowDays) || 7);
      const scope = rule.scope || 'dorm_or_class';
      const minDate = addDaysISO(refDateISO, -(winDays - 1));

      // Co-infection: นับแยกอิสระทุกโรคใน ev.diseases
      const hits = inSchoolEvents.filter(ev => ev.date >= minDate && ev.date <= refDateISO && ev.diseases.includes(dis));
      if (!hits.length) return;

      const buckets = {};
      const addToBucket = (bKey, bLabel, ev) => {
        if (!buckets[bKey]) buckets[bKey] = { key: bKey, label: bLabel, studentsMap: new Map() };
        const stuKey = ev.studentId || ev.studentName;
        if (!buckets[bKey].studentsMap.has(stuKey)) buckets[bKey].studentsMap.set(stuKey, ev);
      };

      hits.forEach(ev => {
        if (scope === 'school') {
          addToBucket('school', 'ทั้งโรงเรียน', ev);
        } else if (scope === 'class') {
          if (ev.className && ev.className !== '-') addToBucket(`class:${ev.className}`, `ห้อง ${ev.className}`, ev);
        } else if (scope === 'dorm') {
          if (ev.dormId && ev.dormId !== 'day') addToBucket(`dorm:${ev.dormId}`, `หอ${ev.dormShort}`, ev);
        } else {
          if (ev.className && ev.className !== '-') addToBucket(`class:${ev.className}`, `ห้อง ${ev.className}`, ev);
          if (ev.dormId && ev.dormId !== 'day') addToBucket(`dorm:${ev.dormId}`, `หอ${ev.dormShort}`, ev);
        }
      });

      Object.values(buckets).forEach(b => {
        const list = Array.from(b.studentsMap.values());
        if (list.length >= limit) {
          alerts.push({
            disease: dis,
            scopeLabel: b.label,
            count: list.length,
            threshold: limit,
            days: winDays,
            measure: rule.measure || 'แจ้งผู้บริหาร ครูหอนอน และครูประจำชั้นเพื่อเฝ้าระวังและทำความสะอาดพื้นที่',
            events: list
          });
        }
      });
    });

    return alerts;
  },

  checkAndShowOutbreakAlertModal(recordedDiseases = [], newLog = null) {
    if (!recordedDiseases.length || newLog?.preEntry) return;
    const refDate = newLog?.date || this.dateISO || todayISO();
    const matchedAlerts = this.evaluateOutbreaks(refDate, newLog).filter(a => recordedDiseases.includes(a.disease));
    if (!matchedAlerts.length) return;

    this._lastTriggeredAlerts = matchedAlerts;
    setTimeout(() => {
      this.app.openSheet(`
        <div class="p-4 pb-3 border-b border-rose-200 bg-rose-50 flex items-center justify-between shrink-0">
          <div class="flex items-center gap-2 min-w-0">
            <span class="w-8 h-8 rounded-full bg-[#DC2626] text-white flex items-center justify-center shrink-0"><i data-lucide="alert-triangle" class="w-4 h-4"></i></span>
            <div class="min-w-0">
              <h3 class="plp-t-section text-rose-900 truncate">แจ้งเตือนถึงเกณฑ์การระบาด!</h3>
              <p class="text-xs text-rose-800">พบยอดถึงเกณฑ์ที่ตั้งค่าไว้ ${matchedAlerts.length} รายการ</p>
            </div>
          </div>
          <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-white text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
        </div>
        <div class="p-4 space-y-3 overflow-y-auto flex-1 text-xs">
          ${matchedAlerts.map(al => `
            <div class="p-3.5 rounded-2xl bg-rose-50/75 border border-rose-200 space-y-2">
              <div class="flex items-center justify-between gap-2">
                <b class="text-sm text-rose-950">${esc(al.disease)} · ${esc(al.scopeLabel)}</b>
                <span class="plp-badge plp-badge-red tnums">พบ ${al.count} คน (เกณฑ์ ≥${al.threshold}/${al.days} วัน)</span>
              </div>
              <div class="p-2.5 rounded-xl bg-white text-rose-900 leading-relaxed">
                <b>มาตรการแนะนำ:</b> ${esc(al.measure)}
              </div>
              <div class="text-[11px] text-rose-950 space-y-0.5">
                ${al.events.map((ev, i) => `<p>${i + 1}. ${esc(ev.studentName)} (${formatThaiDate(ev.date)})</p>`).join('')}
              </div>
            </div>
          `).join('')}
        </div>
        <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb flex gap-2">
          <button type="button" onclick="APP.closeSheet(true)" class="plp-btn plp-btn-secondary flex-1">ปิด</button>
          <button type="button" onclick="window.ROLE_NURSE.copyTriggeredOutbreakAlert()" class="plp-btn !bg-[#DC2626] text-white flex-[1.6]">คัดลอกแจ้งผู้บริหาร/ครูหอ</button>
        </div>
      `, false, false, false);
    }, 180);
  },

  copyOutbreakAlertText(alertsList) {
    const list = Array.isArray(alertsList) ? alertsList : [];
    if (!list.length) return;
    const particle = this.app.profile?.particle || 'ค่ะ';
    const lines = [
      'แจ้งเตือนเฝ้าระวังโรคติดต่อถึงเกณฑ์การระบาด',
      `วันที่ ${this.formatFormalThaiDate(todayISO())}`,
      ''
    ];
    list.forEach((al, idx) => {
      lines.push(`${idx + 1}. โรค ${al.disease} (${al.scopeLabel}) พบจำนวน ${al.count} คน ภายใน ${al.days} วัน`);
      al.events.forEach((ev, j) => {
        const prefix = ev.st ? this.formatFormalStudentPrefix(ev.st) : ev.studentName;
        const co = ev.diseases.filter(x => x !== al.disease);
        lines.push(`   ${j + 1}) ${prefix} วันที่ ${formatThaiDate(ev.date)}${co.length ? ` (พบร่วม ${co.join(', ')})` : ''}`);
      });
      lines.push(`   มาตรการ: ${al.measure}`);
      lines.push('');
    });
    lines.push(`ขอบคุณ${particle} 🙏🏻`);
    this.app.copyText(lines.join('\n'));
  },

  copyTriggeredOutbreakAlert() {
    this.copyOutbreakAlertText(this._lastTriggeredAlerts || []);
    this.app.closeSheet(true);
  },

  renderPathogenTab(root) {
    const locked = this.isReadOnly();
    root.innerHTML = `
      <div class="space-y-4 text-xs">
        <div class="flex items-center justify-between gap-2">
          <div class="bg-[#EBF1F6] p-1 rounded-2xl grid grid-cols-2 gap-1 flex-1">
            <button type="button" onclick="window.ROLE_NURSE.pathogenSubTab='list';window.APP.render();" class="py-2 rounded-xl font-bold transition ${this.pathogenSubTab==='list'?'bg-white text-ink plp-elevated':'text-muted'}">เฝ้าระวัง & แจ้งเตือน</button>
            <button type="button" onclick="window.ROLE_NURSE.pathogenSubTab='analytics';window.APP.render();" class="py-2 rounded-xl font-bold transition ${this.pathogenSubTab==='analytics'?'bg-white text-ink plp-elevated':'text-muted'}">สรุปสถิติ & ส่งออก</button>
          </div>
          <button type="button" onclick="window.ROLE_NURSE.openSurveillanceSettingsSheet()" class="h-10 px-3 rounded-2xl bg-white text-ink font-bold flex items-center gap-1.5 shrink-0 active:scale-95 transition" title="ตั้งค่าโรคและเกณฑ์ระบาด">
            <i data-lucide="sliders-horizontal" class="w-4 h-4 text-[#3F8897]"></i>
            <span class="hidden sm:inline">ตั้งค่าโรค & เกณฑ์เตือน</span>
          </button>
        </div>
        <div id="nursePathogenSubMount"></div>
      </div>
    `;
    const mnt = document.getElementById('nursePathogenSubMount');
    if (this.pathogenSubTab === 'analytics') this.renderPathogenAnalyticsSubTab(mnt);
    else this.renderPathogenListSubTab(mnt, locked);
  },

  renderPathogenListSubTab(root, locked) {
    const alerts = this.evaluateOutbreaks(todayISO());
    const allEvents = this.getNormalizedPathogenEvents();
    const inSchoolEvents = allEvents.filter(ev => !ev.preEntry);
    const preEntryEvents = allEvents.filter(ev => ev.preEntry);

    const diseaseCountMap = {};
    inSchoolEvents.forEach(ev => ev.diseases.forEach(d => { diseaseCountMap[d] = (diseaseCountMap[d] || 0) + 1; }));
    const activeDiseaseChips = Object.entries(diseaseCountMap).sort((a, b) => b[1] - a[1]);

    const q = (this.pathogenSearch || '').trim().toLowerCase();
    const filteredInSchool = inSchoolEvents.filter(ev => {
      if (this.pathogenDiseaseFilter !== 'ทั้งหมด' && !ev.diseases.includes(this.pathogenDiseaseFilter)) return false;
      if (q) {
        const hay = `${ev.studentName} ${ev.className} ${ev.dormShort} ${ev.diseases.join(' ')} ${ev.date}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    root.innerHTML = `
      <div class="space-y-4">
        <div class="flex gap-2">
          ${!locked ? `
            <button type="button" onclick="window.ROLE_NURSE.openPathogenFormSheet(null)" class="flex-1 h-11 rounded-2xl bg-[#203A3C] text-white font-bold text-xs flex items-center justify-center gap-1.5 active:scale-[0.98] transition">
              <i data-lucide="plus" class="w-4 h-4"></i> บันทึกพบเชื้อ / โรคติดต่อ
            </button>
          ` : ''}
          <button type="button" onclick="window.ROLE_NURSE.openSurveillanceSettingsSheet()" class="h-11 px-3.5 rounded-2xl bg-white text-ink font-bold text-xs flex items-center justify-center gap-1.5 shrink-0">
            <i data-lucide="settings-2" class="w-4 h-4 text-[#3F8897]"></i> ตั้งค่าโรค & เกณฑ์เตือน
          </button>
        </div>

        ${alerts.length ? `
          <section class="soft-card plp-elevated bg-rose-50 p-4 space-y-2.5 border border-rose-200">
            <div class="flex items-center justify-between gap-2">
              <h2 class="font-bold text-sm text-rose-900 flex items-center gap-1.5">
                <i data-lucide="siren" class="w-4 h-4 text-[#DC2626]"></i> แจ้งเตือนการระบาด (${alerts.length})
              </h2>
              <button type="button" onclick="window.ROLE_NURSE.copyOutbreakAlertText(window.ROLE_NURSE.evaluateOutbreaks())" class="px-3 py-1.5 rounded-full bg-[#DC2626] text-white font-bold text-[11px]">คัดลอกแจ้งผู้บริหาร</button>
            </div>
            ${alerts.map(al => `
              <div class="p-3 rounded-2xl bg-white space-y-1.5">
                <div class="flex items-center justify-between gap-2">
                  <b class="text-sm text-rose-950">${esc(al.disease)} · ${esc(al.scopeLabel)}</b>
                  <span class="plp-badge plp-badge-red tnums">พบ ${al.count} คน (เกณฑ์ ≥${al.threshold}/${al.days} วัน)</span>
                </div>
                <p class="text-[11.5px] text-rose-800 leading-snug"><b>มาตรการ:</b> ${esc(al.measure)}</p>
                <p class="text-[11px] text-muted leading-snug">${al.events.map(e => `${esc(e.studentName)} (${formatThaiDate(e.date)})`).join(', ')}</p>
              </div>
            `).join('')}
          </section>
        ` : `
          <div class="soft-card p-3.5 bg-[#ECFDF5] text-[#065F46] flex items-center gap-2 font-semibold">
            <i data-lucide="shield-check" class="w-4 h-4 shrink-0"></i>
            <span>ยังไม่พบกลุ่มก้อนโรคติดต่อถึงเกณฑ์การระบาดในโรงเรียนขณะนี้</span>
          </div>
        `}

        <section class="soft-card p-4 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <h3 class="plp-t-card text-ink tnums">ผู้ป่วยโรคติดต่อในโรงเรียน (${filteredInSchool.length} รายการ)</h3>
            <button type="button" onclick="window.ROLE_NURSE.pathogenGroupByDisease=!window.ROLE_NURSE.pathogenGroupByDisease;window.APP.render();" class="px-2.5 py-1 rounded-full bg-[#EBF1F6] text-ink font-semibold text-[11px]">
              ${this.pathogenGroupByDisease ? 'ดูเรียงวันที่' : 'จัดกลุ่มตามโรค'}
            </button>
          </div>

          ${renderSearchBoxHTML({
            id: 'pathogenSearchInp',
            value: this.pathogenSearch,
            oninputExpr: 'window.ROLE_NURSE.pathogenSearch=this.value;window.APP.scheduleRender();',
            placeholder: 'ค้นหาชื่อนักเรียน ห้อง หอ หรือโรค...',
            bgClass: 'bg-[#EBF1F6]'
          })}

          ${activeDiseaseChips.length ? `
            <div class="flex gap-1.5 overflow-x-auto no-scrollbar">
              <button type="button" onclick="window.ROLE_NURSE.pathogenDiseaseFilter='ทั้งหมด';window.APP.render();" class="shrink-0 h-8 px-3 rounded-full font-bold text-[11px] ${this.pathogenDiseaseFilter==='ทั้งหมด'?'bg-[#203A3C] text-white':'bg-[#EBF1F6] text-ink'}">ทั้งหมด (${inSchoolEvents.length})</button>
              ${activeDiseaseChips.map(([d, cnt]) => `
                <button type="button" onclick="window.ROLE_NURSE.pathogenDiseaseFilter='${esc(d)}';window.APP.render();" class="shrink-0 h-8 px-3 rounded-full font-bold text-[11px] tnums ${this.pathogenDiseaseFilter===d?'bg-[#DC2626] text-white':'bg-[#EBF1F6] text-ink'}">${esc(d)} (${cnt})</button>
              `).join('')}
            </div>
          ` : ''}

          ${this.pathogenGroupByDisease ? this.renderPathogenGroupedHTML(filteredInSchool, locked) : `
            <div class="space-y-2">
              ${filteredInSchool.map(ev => this.renderPathogenEventRowHTML(ev, locked)).join('') || '<p class="text-center text-muted py-5">ยังไม่มีรายการบันทึกโรคติดต่อในโรงเรียน</p>'}
            </div>
          `}
        </section>

        <section class="soft-card p-4 bg-amber-50/60 space-y-2.5">
          <div>
            <h3 class="plp-t-card text-amber-950 tnums">พบเชื้อก่อนเข้า รร. · Pre-entry (${preEntryEvents.length})</h3>
            <p class="text-[11px] text-amber-900/80">แยกออกจากยอดระบาดในโรงเรียนและสถิติ SAR เพื่อติดตามวันกลับมาเรียน</p>
          </div>
          <div class="space-y-2">
            ${preEntryEvents.map(ev => this.renderPathogenEventRowHTML(ev, locked, true)).join('') || '<p class="text-center text-amber-900/60 py-3">ไม่มีรายการพบเชื้อก่อนเข้าโรงเรียน</p>'}
          </div>
        </section>
      </div>
    `;
  },

  renderPathogenGroupedHTML(events, locked) {
    const byDis = {};
    events.forEach(ev => {
      ev.diseases.forEach(dis => {
        if (!byDis[dis]) byDis[dis] = [];
        byDis[dis].push(ev);
      });
    });
    const entries = Object.entries(byDis).sort((a, b) => b[1].length - a[1].length);
    if (!entries.length) return '<p class="text-center text-muted py-5">ไม่พบรายการ</p>';
    return `
      <div class="space-y-3">
        ${entries.map(([dis, list]) => `
          <div class="p-3 rounded-2xl bg-[#F2F7FD] space-y-2">
            <div class="flex items-center justify-between">
              <b class="text-sm text-rose-800">${esc(dis)}</b>
              <span class="plp-badge plp-badge-red tnums">${list.length} รายการ</span>
            </div>
            <div class="space-y-1.5">
              ${list.map(ev => {
                const co = ev.diseases.filter(x => x !== dis);
                return `
                  <div class="p-2.5 rounded-xl bg-white flex items-center justify-between gap-2">
                    <div class="min-w-0">
                      <p class="font-bold text-ink truncate">${esc(ev.studentName)}</p>
                      <p class="text-[11px] text-muted tnums">${formatThaiDate(ev.date)} · ${ev.dormId === 'day' ? 'ไป-กลับ' : `หอ${esc(ev.dormShort)}`} · ${esc(ev.className)}</p>
                      ${co.length ? `<span class="inline-block mt-0.5 plp-badge plp-badge-amber !py-0.5 !px-2 text-[10px]">พบร่วม: ${esc(co.join(', '))}</span>` : ''}
                    </div>
                    ${!locked ? `<button type="button" onclick="window.ROLE_NURSE.openPathogenFormSheet('${esc(ev.id)}')" class="shrink-0 h-8 px-2.5 rounded-xl bg-[#EBF1F6] text-ink font-semibold text-[11px]">แก้</button>` : ''}
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        `).join('')}
      </div>
    `;
  },

  renderPathogenEventRowHTML(ev, locked, isPre = false) {
    const isCo = ev.diseases.length > 1;
    return `
      <div class="p-3 rounded-2xl ${isPre ? 'bg-white' : 'bg-[#F2F7FD]'} space-y-1.5">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <p class="font-bold text-ink">${esc(ev.studentName)}</p>
            <p class="text-[11px] text-muted tnums">${formatThaiDate(ev.date)} · ${ev.dormId === 'day' ? 'ไป-กลับ' : `หอ${esc(ev.dormShort)}`} · ห้อง ${esc(ev.className)}</p>
          </div>
          ${!locked ? `
            <div class="flex items-center gap-1 shrink-0">
              <button type="button" onclick="window.ROLE_NURSE.openPathogenFormSheet('${esc(ev.id)}')" class="h-8 px-2.5 rounded-xl bg-white text-ink font-semibold text-[11px]">แก้ไข</button>
              <button type="button" onclick="window.ROLE_NURSE.confirmDeletePathogenLog('${esc(ev.id)}')" class="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
            </div>
          ` : ''}
        </div>
        <div class="flex flex-wrap gap-1">
          ${ev.diseases.map(d => `<span class="plp-badge ${isPre ? 'plp-badge-amber' : 'plp-badge-red'} text-[10.5px]">${esc(d)}</span>`).join('')}
          ${isCo ? '<span class="plp-badge plp-badge-neutral !bg-white text-[10px]">พบร่วม</span>' : ''}
          ${isPre ? '<span class="plp-badge plp-badge-neutral text-[10px]">ตรวจพบก่อนเข้า รร.</span>' : ''}
        </div>
        ${ev.note ? `<p class="text-[11px] text-muted">${esc(ev.note)}</p>` : ''}
      </div>
    `;
  },

  /* ========================================================================
   * สรุปสถิติโรคเฝ้าระวังแบบละเอียด (UI ตัวกรองโปร่ง 2 แถว + ปุ่มส่งออกมุมขวาบน)
   * ======================================================================== */
  setPathogenStatsPreset(preset) {
    this.pathogenStatsPreset = preset;
    const today = todayISO();
    if (preset === '7d') {
      this.pathogenStatsStart = addDaysISO(today, -6);
      this.pathogenStatsEnd = today;
    } else if (preset === '14d') {
      this.pathogenStatsStart = addDaysISO(today, -13);
      this.pathogenStatsEnd = today;
    } else if (preset === 'month') {
      this.pathogenStatsStart = `${today.slice(0, 7)}-01`;
      this.pathogenStatsEnd = today;
    } else if (preset === 'term') {
      this.pathogenStatsStart = addDaysISO(today, -150);
      this.pathogenStatsEnd = today;
    }
    this.app.render();
  },

  pickPathogenStatsDate(which) {
    openThaiDatePicker({
      value: which === 'start' ? this.pathogenStatsStart : this.pathogenStatsEnd,
      title: which === 'start' ? 'วันที่เริ่มต้น' : 'วันที่สิ้นสุด',
      onSelect: (iso) => {
        this.pathogenStatsPreset = 'custom';
        if (which === 'start') this.pathogenStatsStart = iso;
        else this.pathogenStatsEnd = iso;
        this.app.render();
      }
    });
  },

  computeFilteredPathogenAnalytics() {
    const start = this.pathogenStatsStart || addDaysISO(todayISO(), -13);
    const end = this.pathogenStatsEnd || todayISO();
    const allEvents = this.getNormalizedPathogenEvents();

    const filtered = allEvents.filter(ev => {
      if (ev.date < start || ev.date > end) return false;
      if (this.pathogenStatsScope === 'in_school' && ev.preEntry) return false;
      if (this.pathogenStatsScope === 'pre_entry' && !ev.preEntry) return false;
      if (this.pathogenStatsDorm !== 'all' && ev.dormId !== this.pathogenStatsDorm) return false;
      if (this.pathogenStatsClass !== 'all' && ev.className !== this.pathogenStatsClass) return false;
      if (this.pathogenStatsDisease !== 'ทั้งหมด' && !ev.diseases.includes(this.pathogenStatsDisease)) return false;
      return true;
    });

    const uniqueStudents = new Set();
    let coInfectionCount = 0;
    let totalDiseaseHits = 0;
    const byDisease = {};
    const byDorm = {};
    const byClass = {};

    filtered.forEach(ev => {
      const stuKey = ev.studentId || ev.studentName;
      uniqueStudents.add(stuKey);
      if (ev.diseases.length > 1) coInfectionCount++;

      const dormLabel = ev.dormId === 'day' ? 'ไป-กลับ' : `หอ${ev.dormShort}`;
      byDorm[dormLabel] = (byDorm[dormLabel] || 0) + 1;
      if (ev.className && ev.className !== '-') {
        byClass[ev.className] = (byClass[ev.className] || 0) + 1;
      }

      ev.diseases.forEach(dis => {
        if (this.pathogenStatsDisease !== 'ทั้งหมด' && dis !== this.pathogenStatsDisease) return;
        totalDiseaseHits++;
        if (!byDisease[dis]) {
          byDisease[dis] = { disease: dis, events: [], uniqueStu: new Set(), dorms: {}, classes: {} };
        }
        const b = byDisease[dis];
        b.events.push(ev);
        b.uniqueStu.add(stuKey);
        b.dorms[dormLabel] = (b.dorms[dormLabel] || 0) + 1;
        if (ev.className && ev.className !== '-') b.classes[ev.className] = (b.classes[ev.className] || 0) + 1;
      });
    });

    const diseaseList = Object.values(byDisease)
      .map(b => ({
        disease: b.disease,
        count: b.events.length,
        uniqueCount: b.uniqueStu.size,
        dorms: Object.entries(b.dorms).sort((a, c) => c[1] - a[1]),
        classes: Object.entries(b.classes).sort((a, c) => c[1] - a[1]),
        events: b.events.sort((a, c) => c.date.localeCompare(a.date))
      }))
      .sort((a, b) => b.count - a.count);

    return {
      start,
      end,
      filtered,
      uniqueStudentsCount: uniqueStudents.size,
      totalEventsCount: filtered.length,
      totalDiseaseHits,
      coInfectionCount,
      diseaseList,
      byDorm: Object.entries(byDorm).sort((a, b) => b[1] - a[1]),
      byClass: Object.entries(byClass).sort((a, b) => b[1] - a[1])
    };
  },

  renderPathogenAnalyticsSubTab(root) {
    const an = this.computeFilteredPathogenAnalytics();
    const allEvents = this.getNormalizedPathogenEvents();
    const allDisOpts = [...new Set(allEvents.flatMap(ev => ev.diseases))].sort((a, b) => a.localeCompare(b, 'th'));
    const allClassOpts = [...new Set(allEvents.map(ev => ev.className).filter(c => c && c !== '-'))].sort((a, b) => a.localeCompare(b, 'th'));

    const activeExtraFilters = [];
    if (this.pathogenStatsDisease !== 'ทั้งหมด') activeExtraFilters.push({ key: 'disease', label: this.pathogenStatsDisease });
    if (this.pathogenStatsDorm !== 'all') {
      activeExtraFilters.push({ key: 'dorm', label: this.pathogenStatsDorm === 'day' ? 'ไป-กลับ' : `หอ${getDorm(this.pathogenStatsDorm).short}` });
    }
    if (this.pathogenStatsClass !== 'all') activeExtraFilters.push({ key: 'class', label: `ห้อง ${this.pathogenStatsClass}` });

    root.innerHTML = `
      <div class="space-y-4">
        <!-- แผงควบคุมแบบโปร่ง 2 แถวหลัก + ปุ่มส่งออกกะทัดรัด -->
        <section class="soft-card p-3.5 space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <div class="min-w-0">
              <p class="font-bold text-sm text-ink truncate">ช่วงข้อมูลสถิติ</p>
              <p class="text-[11px] text-muted tnums">${formatThaiDate(an.start)} – ${formatThaiDate(an.end)}</p>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button type="button" onclick="window.ROLE_NURSE.copyPathogenAnalyticsLine()" class="h-8 px-2.5 rounded-xl bg-[#EBF1F6] text-ink font-bold text-[11px] flex items-center gap-1 active:scale-95 transition">
                <i data-lucide="copy" class="w-3.5 h-3.5 text-[#059669]"></i> LINE
              </button>
              <button type="button" onclick="window.ROLE_NURSE.exportPathogenAnalyticsExcel()" class="h-8 px-2.5 rounded-xl bg-[#203A3C] text-white font-bold text-[11px] flex items-center gap-1 active:scale-95 transition">
                <i data-lucide="file-spreadsheet" class="w-3.5 h-3.5"></i> Excel
              </button>
            </div>
          </div>

          <!-- แถว 1: ชิปช่วงเวลาแบบเลื่อน (แสดงช่องเริ่ม–ถึงเฉพาะเมื่อเลือกกำหนดเอง) -->
          <div class="flex gap-1.5 overflow-x-auto no-scrollbar">
            ${[['7d','7 วัน'],['14d','14 วัน'],['month','เดือนนี้'],['term','ภาคเรียน'],['custom','กำหนดเอง']].map(([k, lbl]) => `
              <button type="button" onclick="window.ROLE_NURSE.setPathogenStatsPreset('${k}')" class="shrink-0 h-8 px-3 rounded-full font-bold text-[11px] transition ${this.pathogenStatsPreset===k?'bg-[#203A3C] text-white':'bg-[#EBF1F6] text-ink'}">${lbl}</button>
            `).join('')}
          </div>

          ${this.pathogenStatsPreset === 'custom' ? `
            <div class="grid grid-cols-2 gap-2 pt-0.5">
              <button type="button" onclick="window.ROLE_NURSE.pickPathogenStatsDate('start')" class="plp-picker-btn !min-h-[36px] !py-1 tnums text-xs">
                <span class="text-muted font-normal">เริ่ม</span>
                <span>${formatThaiDateBE(an.start)}</span>
              </button>
              <button type="button" onclick="window.ROLE_NURSE.pickPathogenStatsDate('end')" class="plp-picker-btn !min-h-[36px] !py-1 tnums text-xs">
                <span class="text-muted font-normal">ถึง</span>
                <span>${formatThaiDateBE(an.end)}</span>
              </button>
            </div>
          ` : ''}

          <!-- แถว 2: หมวด (ใน รร./ก่อนเข้า รร./ทั้งหมด) คู่กับปุ่ม "ตัวกรอง" กางเลือก โรค/หอ/ห้อง -->
          <div class="flex items-center gap-2">
            <div class="bg-[#EBF1F6] p-1 rounded-xl grid grid-cols-3 gap-0.5 flex-1">
              ${[['in_school','ใน รร.'],['pre_entry','ก่อนเข้า รร.'],['all','ทั้งหมด']].map(([sk, sl]) => `
                <button type="button" onclick="window.ROLE_NURSE.pathogenStatsScope='${sk}';window.APP.render();" class="py-1.5 rounded-lg font-bold text-[11px] transition ${this.pathogenStatsScope===sk?'bg-white text-ink shadow-2xs':'text-muted'}">${sl}</button>
              `).join('')}
            </div>
            <button type="button" onclick="window.ROLE_NURSE.pathogenFiltersOpen=!window.ROLE_NURSE.pathogenFiltersOpen;window.APP.render();" class="shrink-0 h-9 px-3 rounded-xl font-bold text-[11px] flex items-center gap-1.5 transition ${this.pathogenFiltersOpen || activeExtraFilters.length ? 'bg-[#3F8897] text-white' : 'bg-[#EBF1F6] text-ink'}">
              <i data-lucide="filter" class="w-3.5 h-3.5"></i>
              <span>ตัวกรอง${activeExtraFilters.length ? ` (${activeExtraFilters.length})` : ''}</span>
            </button>
          </div>

          <!-- ชิปตัวกรองที่ใช้อยู่ (แสดงตอนพับแผงเพื่อแตะล้างได้ทันที) -->
          ${!this.pathogenFiltersOpen && activeExtraFilters.length ? `
            <div class="flex flex-wrap gap-1.5">
              ${activeExtraFilters.map(f => `
                <button type="button" onclick="window.ROLE_NURSE.clearPathogenAnalyticsFilter('${f.key}')" class="px-2.5 py-1 rounded-full bg-[#E6F1F4] text-[#203A3C] font-semibold text-[11px] flex items-center gap-1">
                  <span>${esc(f.label)}</span><span class="opacity-70">×</span>
                </button>
              `).join('')}
            </div>
          ` : ''}

          <!-- แผงตัวกรองย่อย (กางเฉพาะตอนกดปุ่ม "ตัวกรอง") -->
          ${this.pathogenFiltersOpen ? `
            <div class="pt-1 border-t border-line/60 space-y-2">
              <div class="grid grid-cols-3 gap-1.5">
                <select onchange="window.ROLE_NURSE.pathogenStatsDisease=this.value;window.APP.render();" class="plp-select !min-h-[36px] !py-1 text-xs">
                  <option value="ทั้งหมด">ทุกโรค</option>
                  ${allDisOpts.map(d => `<option value="${esc(d)}" ${this.pathogenStatsDisease===d?'selected':''}>${esc(d)}</option>`).join('')}
                </select>
                <select onchange="window.ROLE_NURSE.pathogenStatsDorm=this.value;window.APP.render();" class="plp-select !min-h-[36px] !py-1 text-xs">
                  <option value="all">ทุกหอ</option>
                  ${DORMS.map(dm => `<option value="${dm.id}" ${this.pathogenStatsDorm===dm.id?'selected':''}>หอ${dm.short}</option>`).join('')}
                  <option value="day" ${this.pathogenStatsDorm==='day'?'selected':''}>ไป-กลับ</option>
                </select>
                <select onchange="window.ROLE_NURSE.pathogenStatsClass=this.value;window.APP.render();" class="plp-select !min-h-[36px] !py-1 text-xs">
                  <option value="all">ทุกห้อง</option>
                  ${allClassOpts.map(cl => `<option value="${esc(cl)}" ${this.pathogenStatsClass===cl?'selected':''}>${esc(cl)}</option>`).join('')}
                </select>
              </div>
              ${activeExtraFilters.length ? `
                <button type="button" onclick="window.ROLE_NURSE.clearPathogenAnalyticsFilter('all')" class="text-[11px] font-bold text-[#3F8897]">ล้างตัวกรองโรค/หอ/ห้องทั้งหมด</button>
              ` : ''}
            </div>
          ` : ''}
        </section>

        <!-- การ์ด KPI -->
        <div class="grid grid-cols-3 gap-2 text-center tnums">
          <div class="soft-card p-3">
            <p class="font-bold text-xl text-[#203A3C] leading-none">${an.uniqueStudentsCount}</p>
            <p class="text-[11px] text-muted mt-1">ผู้ป่วย (คน)</p>
          </div>
          <div class="soft-card p-3">
            <p class="font-bold text-xl text-[#DC2626] leading-none">${an.totalDiseaseHits}</p>
            <p class="text-[11px] text-muted mt-1">พบเชื้อ (รายโรค)</p>
          </div>
          <div class="soft-card p-3">
            <p class="font-bold text-xl text-[#D97706] leading-none">${an.coInfectionCount}</p>
            <p class="text-[11px] text-muted mt-1">ติดเชื้อร่วม</p>
          </div>
        </div>

        <!-- สรุปแยกรายโรค (กดกางดูวันที่และรายชื่อนักเรียนได้) -->
        <section class="soft-card p-4 space-y-2.5">
          <h3 class="plp-t-card text-ink">สรุปยอดแยกรายโรค (แตะเพื่อดูรายชื่อและวันที่พบ)</h3>
          ${an.diseaseList.map(item => {
            const isOpen = Boolean(this.pathogenExpandedDisease[item.disease]);
            return `
              <div class="rounded-2xl bg-[#F2F7FD] overflow-hidden">
                <button type="button" onclick="window.ROLE_NURSE.pathogenExpandedDisease['${esc(item.disease)}']=!window.ROLE_NURSE.pathogenExpandedDisease['${esc(item.disease)}'];window.APP.render();" class="w-full p-3 flex items-center justify-between gap-2 text-left">
                  <div class="min-w-0">
                    <p class="font-bold text-sm text-rose-900">${esc(item.disease)}</p>
                    <p class="text-[11px] text-muted tnums">พบ ${item.count} ครั้ง · ผู้ป่วย ${item.uniqueCount} คน</p>
                  </div>
                  <div class="flex items-center gap-1.5 shrink-0">
                    <span class="plp-badge plp-badge-red tnums">${item.count}</span>
                    <i data-lucide="${isOpen ? 'chevron-up' : 'chevron-down'}" class="w-4 h-4 text-muted"></i>
                  </div>
                </button>
                ${isOpen ? `
                  <div class="px-3 pb-3 space-y-2 border-t border-line/60 pt-2">
                    <div class="flex flex-wrap gap-1">
                      ${item.dorms.map(([k, v]) => `<span class="plp-badge plp-badge-neutral !bg-white tnums">${esc(k)}: ${v}</span>`).join('')}
                    </div>
                    <div class="flex flex-wrap gap-1">
                      ${item.classes.map(([k, v]) => `<span class="plp-badge !bg-[#E6F1F4] !text-[#203A3C] tnums">ห้อง ${esc(k)}: ${v}</span>`).join('')}
                    </div>
                    <div class="space-y-1 pt-1">
                      ${item.events.map((ev, idx) => {
                        const co = ev.diseases.filter(x => x !== item.disease);
                        return `
                          <div class="p-2 rounded-xl bg-white flex items-center justify-between gap-2 text-[11.5px]">
                            <div class="min-w-0">
                              <span class="font-bold text-ink">${idx + 1}. ${esc(ev.studentName)}</span>
                              <span class="text-muted"> (${ev.dormId === 'day' ? 'ไป-กลับ' : `หอ${esc(ev.dormShort)}`})</span>
                              ${co.length ? `<span class="ml-1 plp-badge plp-badge-amber !py-0 !px-1.5 text-[10px]">พบร่วม: ${esc(co.join(', '))}</span>` : ''}
                            </div>
                            <span class="text-muted shrink-0 tnums">${formatThaiDate(ev.date)}</span>
                          </div>
                        `;
                      }).join('')}
                    </div>
                  </div>
                ` : ''}
              </div>
            `;
          }).join('') || '<p class="text-center text-muted py-5">ไม่พบข้อมูลโรคเฝ้าระวังในช่วงตัวกรองที่เลือก</p>'}
        </section>

        ${(an.byDorm.length || an.byClass.length) ? `
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <section class="soft-card p-4 space-y-2">
              <h4 class="plp-t-card text-ink">แยกตามหอนอน / ไป-กลับ</h4>
              <div class="flex flex-wrap gap-1.5">
                ${an.byDorm.map(([k, v]) => `<span class="plp-badge plp-badge-neutral tnums">${esc(k)} <b>${v}</b></span>`).join('') || '<span class="text-muted">-</span>'}
              </div>
            </section>
            <section class="soft-card p-4 space-y-2">
              <h4 class="plp-t-card text-ink">แยกตามห้องเรียน</h4>
              <div class="flex flex-wrap gap-1.5">
                ${an.byClass.map(([k, v]) => `<span class="plp-badge plp-badge-neutral tnums">ห้อง ${esc(k)} <b>${v}</b></span>`).join('') || '<span class="text-muted">-</span>'}
              </div>
            </section>
          </div>
        ` : ''}
      </div>
    `;
  },

  clearPathogenAnalyticsFilter(which) {
    if (which === 'disease' || which === 'all') this.pathogenStatsDisease = 'ทั้งหมด';
    if (which === 'dorm' || which === 'all') this.pathogenStatsDorm = 'all';
    if (which === 'class' || which === 'all') this.pathogenStatsClass = 'all';
    this.app.render();
  },

  copyPathogenAnalyticsLine() {
    const an = this.computeFilteredPathogenAnalytics();
    const particle = this.app.profile?.particle || 'ค่ะ';
    const scopeTxt = this.pathogenStatsScope === 'in_school' ? 'เฉพาะพบในโรงเรียน' : this.pathogenStatsScope === 'pre_entry' ? 'เฉพาะพบก่อนเข้าโรงเรียน' : 'ทั้งหมด';
    const lines = [
      `สรุปสถิติโรคติดต่อเฝ้าระวัง (${scopeTxt})`,
      `ช่วงวันที่ ${this.formatFormalThaiDate(an.start)} ถึง ${this.formatFormalThaiDate(an.end)}`,
      `ผู้ป่วยรวม ${an.uniqueStudentsCount} คน พบเชื้อรวม ${an.totalDiseaseHits} รายการ${an.coInfectionCount ? ` (ติดเชื้อร่วม ${an.coInfectionCount} คน)` : ''}`,
      ''
    ];
    an.diseaseList.forEach((d, idx) => {
      lines.push(`${idx + 1}. ${d.disease} จำนวน ${d.count} รายการ (${d.uniqueCount} คน)`);
      d.events.forEach((ev, j) => {
        const prefix = ev.st ? this.formatFormalStudentPrefix(ev.st) : ev.studentName;
        const co = ev.diseases.filter(x => x !== d.disease);
        lines.push(`   ${j + 1}) ${prefix} วันที่ ${formatThaiDate(ev.date)}${co.length ? ` พบร่วม ${co.join(', ')}` : ''}`);
      });
    });
    if (!an.diseaseList.length) lines.push('ไม่พบรายการในช่วงเวลาที่เลือก');
    lines.push('', `ขอบคุณ${particle} 🙏🏻`);
    this.app.copyText(lines.join('\n'));
  },

  exportPathogenAnalyticsExcel() {
    if (!window.XLSX) return this.app.toast('กำลังโหลดตัวสร้างไฟล์ Excel กรุณาลองอีกครั้งค่ะ', 'error');
    const an = this.computeFilteredPathogenAnalytics();

    const summaryRows = [
      ['สรุปยอดโรคติดต่อเฝ้าระวัง', `${formatThaiDate(an.start)} ถึง ${formatThaiDate(an.end)}`],
      ['ผู้ป่วยรวม (รายคน)', an.uniqueStudentsCount, 'พบเชื้อรวม (รายโรค)', an.totalDiseaseHits, 'ติดเชื้อร่วม (คน)', an.coInfectionCount],
      [],
      ['ลำดับ', 'ชื่อโรค', 'จำนวนครั้งที่พบ', 'จำนวนผู้ป่วย (คน)', 'แยกตามหอนอน', 'แยกตามห้องเรียน']
    ];
    an.diseaseList.forEach((d, i) => {
      summaryRows.push([
        i + 1,
        d.disease,
        d.count,
        d.uniqueCount,
        d.dorms.map(([k, v]) => `${k}(${v})`).join(', ') || '-',
        d.classes.map(([k, v]) => `${k}(${v})`).join(', ') || '-'
      ]);
    });

    const detailRows = [['ที่', 'วันที่พบ', 'ชื่อนักเรียน', 'ห้องเรียน', 'หอนอน', 'โรคที่พบ', 'ติดเชื้อร่วม', 'หมวด', 'แหล่งบันทึก', 'หมายเหตุ']];
    an.filtered.forEach((ev, i) => {
      detailRows.push([
        i + 1,
        formatThaiDate(ev.date),
        ev.st ? this.formatFormalStudentPrefix(ev.st) : ev.studentName,
        ev.className,
        ev.dormId === 'day' ? 'ไป-กลับ' : `หอ${ev.dormShort}`,
        ev.diseases.join(', '),
        ev.diseases.length > 1 ? 'ใช่' : 'ไม่',
        ev.preEntry ? 'ก่อนเข้า รร. (Pre-entry)' : 'ในโรงเรียน',
        ev.source || '-',
        ev.note || '-'
      ]);
    });

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryRows), 'สรุปยอดรายโรค');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(detailRows), 'รายชื่อละเอียด');
    XLSX.writeFile(wb, `สถิติโรคเฝ้าระวัง_${an.start}_${an.end}.xlsx`);
    this.app.toast('ส่งออกไฟล์ Excel สถิติโรคเฝ้าระวังเรียบร้อยแล้วค่ะ', 'success');
  },

  /* --- เพิ่ม / แก้ไข / ลบ รายการใน pathogenLogs --- */
  async openPathogenFormSheet(logId = null) {
    if (this.isReadOnly()) return this.app.toast('ข้อมูลย้อนหลังถูกล็อกการแก้ไขแล้วค่ะ', 'error');
    await this.ensureAllStudentsLoaded();
    const ex = logId ? this.pathogenLogs.find(r => r.id === logId) : null;
    const exDis = ex
      ? (Array.isArray(ex.diseases) && ex.diseases.length ? [...ex.diseases] : String(ex.pathogen || '').split(',').map(x => x.trim()).filter(Boolean))
      : [];

    this._pathogenForm = {
      id: ex?.id || '',
      date: ex?.date || this.dateISO,
      studentId: ex?.studentId || '',
      studentSearch: ex?.studentName || '',
      dormId: ex?.dormId || '',
      className: ex?.className || '',
      diseases: exDis,
      otherDisease: '',
      preEntry: Boolean(ex?.preEntry),
      note: ex?.note || ''
    };
    this.renderPathogenFormSheet();
  },

  renderPathogenFormSheet() {
    const f = this._pathogenForm;
    const surv = getSurveillanceConfig(this.app.getCfg());
    const allDis = [...new Set([...(surv.atk || []), ...(surv.symptom || [])])];

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <h3 class="plp-t-section text-ink">${f.id ? 'แก้ไขรายการโรคเฝ้าระวัง' : 'บันทึกพบเชื้อ / โรคติดต่อ'}</h3>
        <button type="button" onclick="APP.requestCloseSheet()" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3.5 overflow-y-auto flex-1 text-xs">
        <div class="space-y-1.5">
          <label class="plp-label">วันที่พบ</label>
          <button type="button" onclick="window.ROLE_NURSE.pickPathogenFormDate()" class="plp-picker-btn w-full tnums">
            <span id="pathFormDateLbl">${formatThaiDateBE(f.date)}</span>
            <i data-lucide="calendar" class="w-4 h-4 text-[#3F8897]"></i>
          </button>
        </div>

        <div class="space-y-1.5">
          <label class="plp-label">นักเรียน <span class="text-rose-600">*</span></label>
          <input id="pathStuSearchInp" type="text" value="${esc(f.studentSearch)}" oninput="window.ROLE_NURSE.onPathogenStuSearchDom(this.value)" placeholder="พิมพ์ชื่อเล่น ชื่อจริง หรือห้อง..." class="plp-input" />
          <div id="pathStuMatchList" class="hidden bg-[#F2F7FD] rounded-2xl divide-y divide-line/60 overflow-hidden max-h-44 overflow-y-auto"></div>
        </div>

        <div class="space-y-1.5">
          <label class="plp-label">เลือกโรคที่พบ (เลือกได้หลายโรคกรณีติดเชื้อร่วม)</label>
          <div class="flex flex-wrap gap-1.5">
            ${allDis.map(dis => {
              const on = f.diseases.includes(dis);
              return `<button type="button" onclick="window.ROLE_NURSE.togglePathogenFormDisDom('${esc(dis)}',this)" class="px-2.5 py-1.5 rounded-full text-[11px] font-bold transition ${on ? 'bg-[#DC2626] text-white' : 'bg-[#EBF1F6] text-ink'}">${on ? '✓ ' : ''}${esc(dis)}</button>`;
            }).join('')}
          </div>
          <input type="text" value="${esc(f.otherDisease)}" oninput="window.ROLE_NURSE._pathogenForm.otherDisease=this.value;" placeholder="โรคอื่นๆ (ถ้ามี คั่นด้วยจุลภาค)..." class="plp-input mt-1" />
        </div>

        <label class="flex items-center justify-between p-3 rounded-2xl bg-amber-50/80 font-semibold text-amber-950">
          <span>พบเชื้อก่อนเข้า รร. (Pre-entry · ไม่นับในยอดระบาด รร.)</span>
          <input type="checkbox" ${f.preEntry ? 'checked' : ''} onchange="window.ROLE_NURSE._pathogenForm.preEntry=this.checked;" class="w-5 h-5 accent-amber-600" />
        </label>

        <div class="plp-field">
          <label class="plp-label">หมายเหตุ (ถ้ามี)</label>
          <input type="text" value="${esc(f.note)}" oninput="window.ROLE_NURSE._pathogenForm.note=this.value;" placeholder="เช่น ผู้ปกครองรับกลับกักตัว 5 วัน..." class="plp-input" />
        </div>
      </div>
      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb">
        <button type="button" onclick="window.ROLE_NURSE.savePathogenForm(this)" class="plp-btn plp-btn-primary w-full">บันทึกรายการเฝ้าระวัง</button>
      </div>
    `, true, false, true);
  },

  pickPathogenFormDate() {
    openThaiDatePicker({
      value: this._pathogenForm?.date || this.dateISO,
      title: 'วันที่พบเชื้อ / อาการ',
      onSelect: (iso) => {
        if (!this._pathogenForm) return;
        this._pathogenForm.date = iso;
        const lbl = document.getElementById('pathFormDateLbl');
        if (lbl) lbl.textContent = formatThaiDateBE(iso);
      }
    });
  },

  onPathogenStuSearchDom(val) {
    this._pathogenForm.studentId = '';
    this._pathogenForm.studentSearch = val;
    const box = document.getElementById('pathStuMatchList');
    if (!box) return;
    const q = val.trim().toLowerCase();
    if (!q) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    const matched = this.allStudentsIndex.filter(st => `${st.nickname} ${st.fullName} ${st.fullNameNoTitle} ${st.className} ${st.dormShort}`.toLowerCase().includes(q)).slice(0, 8);
    box.classList.remove('hidden');
    box.innerHTML = matched.map(st => `
      <button type="button" onclick="window.ROLE_NURSE.selectPathogenStuDom('${esc(st.id)}')" class="w-full px-3 py-2 text-left flex items-center justify-between gap-2 hover:bg-white">
        <span class="font-bold text-ink truncate">${formatStudentNameHTML(st)}</span>
        <span class="text-[11px] text-muted shrink-0">${esc(st.dormShort || '-')}</span>
      </button>
    `).join('') || '<div class="p-3 text-center text-muted">ไม่พบรายชื่อนักเรียน</div>';
  },

  selectPathogenStuDom(sid) {
    const st = this.findStudentById(sid);
    if (!st) return;
    this._pathogenForm.studentId = st.id;
    this._pathogenForm.studentSearch = formatStudentLabel(st, 'dropdown');
    this._pathogenForm.dormId = st.dormId || (st.isDayStudent ? 'day' : '');
    this._pathogenForm.className = resolveStudyRoom(st, st.className) || '';
    const inp = document.getElementById('pathStuSearchInp');
    if (inp) inp.value = this._pathogenForm.studentSearch;
    const box = document.getElementById('pathStuMatchList');
    if (box) { box.classList.add('hidden'); box.innerHTML = ''; }
    this.app.sheetDirty = true;
  },

  togglePathogenFormDisDom(dis, btnEl) {
    const arr = this._pathogenForm.diseases;
    const i = arr.indexOf(dis);
    const on = i === -1;
    if (on) arr.push(dis); else arr.splice(i, 1);
    if (btnEl) {
      btnEl.className = `px-2.5 py-1.5 rounded-full text-[11px] font-bold transition ${on ? 'bg-[#DC2626] text-white' : 'bg-[#EBF1F6] text-ink'}`;
      btnEl.textContent = `${on ? '✓ ' : ''}${dis}`;
    }
    this.app.sheetDirty = true;
  },

  async savePathogenForm(btnEl) {
    const f = this._pathogenForm;
    if (!f) return;
    if (!f.studentId && !f.studentSearch.trim()) {
      const inp = document.getElementById('pathStuSearchInp');
      if (window.PLP?.setFieldError && inp) window.PLP.setFieldError(inp, 'กรุณาเลือกนักเรียนก่อนบันทึกค่ะ');
      else this.app.toast('กรุณาเลือกนักเรียนก่อนค่ะ', 'error');
      return;
    }
    const extra = String(f.otherDisease || '').split(',').map(x => x.trim()).filter(Boolean);
    const diseases = [...new Set([...(f.diseases || []), ...extra])];
    if (!diseases.length) return this.app.toast('กรุณาเลือกโรคอย่างน้อย 1 โรคค่ะ', 'error');

    const run = async () => {
      const st = f.studentId ? this.findStudentById(f.studentId) : null;
      const payload = {
        date: f.date || this.dateISO,
        studentId: f.studentId || '',
        studentName: f.studentSearch.trim(),
        dormId: f.dormId || 'day',
        className: resolveStudyRoom(st, f.className) || f.className || '-',
        diseases,
        pathogen: diseases.join(', '),
        preEntry: Boolean(f.preEntry),
        source: f.preEntry ? 'ตรวจพบก่อนเข้า รร.' : 'พยาบาลบันทึกเฝ้าระวัง',
        note: (f.note || '').trim()
      };
      const docId = f.id || ('P' + Date.now());
      await FB.saveDocMerge(['pathogenLogs', docId], payload);
      this.app.closeSheet(true);
      this.app.toast('บันทึกรายการเฝ้าระวังเรียบร้อยแล้วค่ะ', 'success');
      this.checkAndShowOutbreakAlertModal(diseases, { id: docId, ...payload });
    };
    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังบันทึก...');
    else await run();
  },

  confirmDeletePathogenLog(logId) {
    const ev = this.getNormalizedPathogenEvents().find(x => x.id === logId || x.rawIds.includes(logId));
    if (!ev) return;
    this.app.openSheet(`
      <div class="p-5 space-y-4 sheet-safe-pb text-xs">
        <div class="space-y-1">
          <h3 class="plp-t-section text-rose-800">ยืนยันลบรายการเฝ้าระวังโรค?</h3>
          <p class="text-sm font-bold text-ink">${esc(ev.studentName)}</p>
          <p class="text-muted">${esc(ev.diseases.join(', '))} · ${formatThaiDate(ev.date)}</p>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <button type="button" onclick="window.ROLE_NURSE.deletePathogenEvent('${esc(ev.id)}')" class="plp-btn plp-btn-danger-soft">ยืนยันลบ</button>
          <button type="button" onclick="APP.closeSheet(true)" class="plp-btn plp-btn-primary">ยกเลิก</button>
        </div>
      </div>
    `, false, false, false);
  },

  async deletePathogenEvent(evId) {
    const ev = this.getNormalizedPathogenEvents().find(x => x.id === evId);
    const idsToDelete = ev?.rawIds?.length ? ev.rawIds : [evId];
    for (const id of idsToDelete) {
      await FB.deleteDocPath(['pathogenLogs', id]).catch(() => {});
    }
    this.app.closeSheet(true);
    this.app.toast('ลบรายการเฝ้าระวังโรคแล้วค่ะ', 'info');
  },

  /* ========================================================================
   * หน้าตั้งค่าคัสตอมโรคเฝ้าระวังและเกณฑ์ระบาด (ยึด Array surveillanceDiseases ตรงกับ shared-utils)
   * ======================================================================== */
  openSurveillanceSettingsSheet() {
    const rules = this.getSurveillanceRulesArray();
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="plp-t-section text-ink truncate">ตั้งค่าโรคเฝ้าระวัง & เกณฑ์ระบาด</h3>
          <p class="text-xs text-muted">อัปเดตเกณฑ์แจ้งเตือนและตัวเลือกทุกหน้าทันที</p>
        </div>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>

      <div class="p-4 space-y-3 overflow-y-auto flex-1 text-xs sheet-safe-pb">
        <button type="button" onclick="window.ROLE_NURSE.openDiseaseRuleEditorSheet(null)" class="plp-btn plp-btn-primary w-full text-xs">
          <i data-lucide="plus" class="w-4 h-4"></i> + เพิ่มโรคเฝ้าระวังใหม่
        </button>

        <div class="space-y-2.5">
          ${rules.map(r => `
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

        <button type="button" onclick="window.ROLE_NURSE.resetSurveillanceRulesToDefault()" class="w-full h-9 rounded-2xl bg-[#EBF1F6] text-muted font-semibold text-[11px]">คืนค่ารายการโรคมาตรฐาน</button>
      </div>
    `, false, true, false);
  },

  openDiseaseRuleEditorSheet(ruleId = null) {
    const rules = this.getSurveillanceRulesArray();
    const ex = ruleId ? rules.find(r => r.id === ruleId) : null;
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
        <div class="flex items-center gap-2 min-w-0">
          <button type="button" onclick="window.ROLE_NURSE.openSurveillanceSettingsSheet()" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-ink flex items-center justify-center shrink-0"><i data-lucide="arrow-left" class="w-4 h-4"></i></button>
          <h3 class="plp-t-section text-ink truncate">${d.id ? 'แก้ไขโรคเฝ้าระวัง' : 'เพิ่มโรคเฝ้าระวังใหม่'}</h3>
        </div>
        <button type="button" onclick="window.ROLE_NURSE.openSurveillanceSettingsSheet()" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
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
          <textarea rows="3" oninput="window.plpAutoGrow(this);window.ROLE_NURSE._diseaseRuleDraft.measure=this.value;" placeholder="ระบุแนวทางปฏิบัติเมื่อพบการระบาดเกินเกณฑ์..." class="plp-autogrow">${esc(d.measure || '')}</textarea>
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
      const curRules = [...this.getSurveillanceRulesArray()];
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
      this.app.toast(`บันทึก "${name}" (≥${threshold} คน / ${windowDays} วัน) เรียบร้อยแล้วค่ะ`, 'success');
      this.openSurveillanceSettingsSheet();
    };
    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังบันทึก...');
    else await run();
  },

  async toggleDiseaseRuleEnabled(ruleId, enabled) {
    const nextRules = this.getSurveillanceRulesArray().map(r => r.id === ruleId ? { ...r, enabled: Boolean(enabled) } : r);
    await FB.saveDocMerge(['config', 'main'], { surveillanceDiseases: nextRules });
    if (this.app.config) this.app.config.surveillanceDiseases = nextRules;
    this.openSurveillanceSettingsSheet();
  },

  async deleteDiseaseRule(ruleId) {
    const prevRules = [...this.getSurveillanceRulesArray()];
    const target = prevRules.find(r => r.id === ruleId);
    if (!target) return;
    const nextRules = prevRules.filter(r => r.id !== ruleId);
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
/* ========================================================================
   * แท็บ 4: ประวัติการเจ็บป่วยรายบุคคล (รองรับห้องคละ + ช่องค้นหามีปุ่ม ×)
   * ======================================================================== */
  renderHistoryTab(root) {
    const sel = this.findStudentById(this.historySelectedSid);
    if (sel) {
      root.innerHTML = `
        <div class="space-y-4 text-xs">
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
                <p class="text-[11px] text-muted tnums">${sel.isDayStudent ? 'ไป-กลับ' : `หอ${esc(sel.dormShort || '')}`}${sel.studyRoom ? ` · ห้องคละ ${esc(sel.studyRoom)}` : ''}</p>
              </div>
            </div>

            ${this.historyLoading ? renderSkeletonListHTML(3) : `
              <div class="space-y-2">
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

    const classOptions = [...new Set(this.allStudentsIndex.map(s => resolveStudyRoom(s, s.className)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th'));

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        <section class="soft-card p-4 space-y-2.5">
          <h2 class="plp-t-card text-ink">ค้นหาประวัติการเจ็บป่วยรายบุคคล</h2>
          ${renderSearchBoxHTML({
            id: 'nurseHistorySearchInp',
            value: this.historySearch,
            oninputExpr: 'window.ROLE_NURSE.filterHistoryDom(this.value)',
            placeholder: 'พิมพ์ชื่อเล่น ชื่อจริง หรือห้อง...',
            bgClass: 'bg-[#EBF1F6]'
          })}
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

  filterHistoryDom(qVal) {
    this.historySearch = qVal || '';
    const box = document.getElementById('nurseHistoryListBox');
    if (!box) return;
    const q = this.historySearch.trim().toLowerCase();
    const list = this.allStudentsIndex.filter(st => {
      if (this.historyDormFilter !== 'all' && st.dormId !== this.historyDormFilter) return false;
      if (this.historyClassFilter !== 'all') {
        const room = resolveStudyRoom(st, st.className);
        if (room !== this.historyClassFilter && st.className !== this.historyClassFilter) return false;
      }
      if (q && !`${st.nickname} ${st.fullName || ''} ${st.fullNameNoTitle} ${st.className} ${st.studyRoom || ''} ${st.dormShort || ''}`.toLowerCase().includes(q)) return false;
      return true;
    }).slice(0, 50);

    box.innerHTML = list.map(st => `
      <button type="button" onclick="window.ROLE_NURSE.openStudentHistoryById('${esc(st.id)}')" class="w-full py-3 px-4 bg-white flex items-center justify-between gap-2 text-left hover:bg-[#F2F7FD] transition">
        <div class="flex items-center gap-2.5 min-w-0">
          ${avatarHTML(st, 'sm')}
          <div class="min-w-0">
            <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
            <p class="text-[11px] text-muted truncate">${st.isDayStudent ? 'ไป-กลับ' : `หอ${esc(st.dormShort || '')}`}${st.studyRoom ? ` · ห้องคละ ${esc(st.studyRoom)}` : ''}</p>
          </div>
        </div>
        <i data-lucide="chevron-right" class="w-4 h-4 text-muted shrink-0"></i>
      </button>
    `).join('') || '<p class="text-center text-muted py-6 bg-white">ไม่พบรายชื่อนักเรียนที่ตรงกับตัวกรอง</p>';
    if (window.lucide) lucide.createIcons();
  },

  async loadHistoryForStudent(sid) {
    this.historyLoading = true;
    this.scheduleAppRender();
    try {
      this.historyRowsCache = await FB.getStudentIllnessHistoryCached(sid, false);
    } catch (_) {
      this.historyRowsCache = [];
    } finally {
      this.historyLoading = false;
      this.scheduleAppRender();
    }
  },

  /* ========================================================================
   * แท็บ 5: สถิติ SAR เต็มรูปแบบ (คืนโครงสร้างเดิม + แก้บั๊กนับยอดโรคเฝ้าระวัง)
   *         และ การกินยาและนอน (เช็กมื้อยาตามเวลาจริง)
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
      if (this.tab === 'stats') this.scheduleAppRender();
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
      this.scheduleAppRender();
      if (this.statsSubTab === 'sar') setTimeout(() => this.renderSarCharts(), 50);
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
        const ck = String(k || '').replace(/[\[\]"'“”‘’`´]/g, '').replace(/^[\s,;:\-]+|[\s,;:\-]+$/g, '').trim();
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
    if (this.tab === 'stats' && this.statsSubTab === 'meds') this.scheduleAppRender();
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

    // นับยอดโรคเฝ้าระวังจริงในโรงเรียนในช่วงเวลา (ตัด Pre-entry และรองรับ Co-infection)
    const livePathogenMap = {};
    this.getNormalizedPathogenEvents()
      .filter(ev => !ev.preEntry && ev.date >= range.start && ev.date <= range.end)
      .forEach(ev => {
        ev.diseases.forEach(dis => {
          livePathogenMap[dis] = (livePathogenMap[dis] || 0) + 1;
        });
      });
    const pathogenMap = { ...agg.diseaseCounts };
    Object.entries(livePathogenMap).forEach(([dis, cnt]) => {
      pathogenMap[dis] = Math.max(pathogenMap[dis] || 0, cnt);
    });
    const pathogenEntries = Object.entries(pathogenMap).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        <div class="bg-[#EBF1F6] p-1 rounded-2xl grid grid-cols-2 gap-1">
          <button type="button" onclick="window.ROLE_NURSE.statsSubTab='sar';window.APP.render();setTimeout(()=>window.ROLE_NURSE.renderSarCharts(),40);" class="py-2 rounded-xl font-bold transition ${this.statsSubTab==='sar'?'bg-white text-ink plp-elevated':'text-muted'}">สถิติ</button>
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

      const sleepDoc = this.sleepWeekDocs[st.dormId] || {};
      const sl = sleepDoc.entriesByDate?.[this.dateISO]?.[st.id] || sleepDoc.entries?.[st.id] || priv.sleepEntries?.[st.id];
      const minHrs = (Number(st.age) || 12) < 12 ? 9 : 8;
      if (sl && typeof sl.hours === 'number' && sl.hours < minHrs) {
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
      box.className = 'p-4 space-y-2.5 overflow-y-auto flex-1 text-xs sheet-safe-pb text-left';
      box.innerHTML = rows.length ? rows.map(c => {
        const { st } = this.getStudentMetaForCase(c);
        return `
          <div class="p-3 rounded-2xl bg-[#F2F7FD] space-y-1">
            <div class="flex items-center justify-between gap-2">
              <span class="plp-t-card truncate">${formatStudentNameHTML(st)}</span>
              <span class="text-[11px] text-muted tnums shrink-0">${formatThaiDate(c.date)} ${c.time ? `· ${esc(c.time)} น.` : ''}</span>
            </div>
            ${c.hospital ? `<p class="font-bold text-[#9A313F]">${esc(c.hospital)}${c.referralReason ? ` (${esc(c.referralReason)})` : ''}</p>` : ''}
            ${c.service ? `<p class="text-ink whitespace-pre-line">การดูแล: ${esc(c.service)}</p>` : ''}
            ${c.symptoms ? `<p class="text-muted">อาการ: ${esc(Array.isArray(c.symptoms) ? c.symptoms.join(', ') : c.symptoms)}</p>` : ''}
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