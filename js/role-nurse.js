/**
 * js/role-nurse.js (v4.9 Thai Waterlily Native UI)
 * หน้างานจริงของ ครูพยาบาล (งานส่งเสริมสุขภาพ)
 * - 5 แท็บบน Dark Pill Dock: คัดกรอง · เรือนพยบ. · เฝ้าระวัง · ประวัติ · สถิติ
 * - แถบวันที่ 7 วัน + ปุ่มปฏิทิน + Dashboard กล่องแยกสีพาสเทล + ช่องค้นหาทั้งหมด + แถบหัวข้อสีตามสถานะพร้อมปุ่มค้นหาในกลุ่ม
 * - Section "ดูแลต่อเนื่อง / เฝ้าระวัง" เด่นบนสุด (มีปุ่มคัดลอก / บันทึกภาพ และไม่มีปุ่ม Action ของเคส)
 * - การ์ดเด็กมีรูป + ชื่อเล่น/ชื่อจริง + ไอคอนบ้านสีหอ + นน. XX กก. พร้อมปุ่ม ⓘ คำนวณพาราฯ + ปุ่มแก้ไข และปุ่ม ⋯
 * - Flow ปุ่ม Action แยกชัดเจนตามสถานะ (รอตรวจ / พักสังเกตอาการ / รอกลับห้อง/หอ / รอส่งต่อบ้าน / รอส่งต่อ รพ. / ปิดเคส)
 * - หน้าเปิด/แก้ไขเคส: แก้เวลาเปิดเคสได้, ค้นหาชื่อเด็ก/ชื่อครูผู้ส่งต่อได้, ค้นหา/กรอง/กางอาการ 20+ รายการ, กางชิปการดูแลและส่งต่อ (Auto-tag แนะนำให้ + แก้เองได้), พิมพ์เพิ่มชื่อ รพ. เองได้
 * - หน้าสถิติ: เลือกช่วงเวลา (รายเดือน / รายภาคเรียน / รายปีการศึกษา) + ปุ่ม Excel + สถิติวันทำการ vs วันหยุด + วัน/นักเรียนใช้บริการมากสุด + สรุปโรค + กราฟรายหอนอน (ไป-กลับเป็นแท่งสีเทา + หญิง 1 แดง / หญิง 2 ชมพูแยกชัด) + กราฟรายวันจำแนกตามหอ + ข้อมูลการดูแลและส่งต่อ + ระยะเวลาดูแลเคส + Peak Hours + แท็บการกินยาและนอน
 */
import { FB } from './firebase-core.js';
import { addDoc, collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import {
  DORMS, ATK_DISEASES, DEFAULT_SYMPTOMS,
  esc, getDorm, todayISO, nowHHMM, addDaysISO, isWeekendISO,
  formatThaiDate, getWeekId, calcParacetamolDose, avatarHTML, exportCardAsPng,
  parseKnownMultiSelect, updateMonthlyRollupCase,
  sortStudentsMap, showUndoToast, openEmergencyCardSheet,
  THAI_WEEKDAYS_SHORT, THAI_MONTHS_FULL, isHolidayOrWeekend, getWeekDatesISO, isRealAllergy
} from './shared-utils.js';

const ACTIVE_STATUSES = [
  { key: 'รอตรวจ', label: 'รอตรวจ', barBg: '#EAF5D3', barText: '#203A3C', dot: '#65A30D' },
  { key: 'พักสังเกตอาการ', label: 'พักสังเกตอาการ', barBg: '#FEF0C3', barText: '#203A3C', dot: '#D97706' },
  { key: 'รอกลับห้อง/หอ', label: 'รอกลับห้อง/หอ', barBg: '#DCF0F3', barText: '#203A3C', dot: '#3F8897' },
  { key: 'รอส่งต่อบ้าน', label: 'รอส่งต่อบ้าน', barBg: '#EDE6FA', barText: '#203A3C', dot: '#7C3AED' },
  { key: 'รอส่งต่อ รพ.', label: 'รอส่งต่อ รพ.', barBg: '#FFE4E8', barText: '#9F1239', dot: '#E11D48' }
];
const CLOSED_STATUSES = ['ครูรับกลับแล้ว', 'ผู้ปกครองรับกลับแล้ว'];
const ALL_CASE_STATUSES = [...ACTIVE_STATUSES.map(s => s.key), ...CLOSED_STATUSES];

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

const COMMON_SYMPTOMS_QUICK = ['ไข้', 'ปวดท้อง', 'ปวดศีรษะ', 'ไอ/เจ็บคอ', 'แผลถลอก', 'คลื่นไส้/อาเจียน'];
const REFERRER_TYPES = ['นักเรียน', 'ผู้ปกครอง', 'ครู'];
const THAI_WEEKDAYS_SHORT = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];
const THAI_MONTH_NAMES = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
];

export const NurseRole = {
  app: null,
  dateISO: todayISO(),
  tab: 'infirmary',        // 'screening' | 'infirmary' | 'pathogen' | 'history' | 'stats'
  infirmarySearch: '',
  dashFilter: 'all',         // 'all' | 'care' | 'รอตรวจ' | 'พักสังเกตอาการ' | 'ส่งต่อ'
  groupSearchMap: {},
  closedOpen: false,
  weekCaseMap: {},
  _loadedNurseWeek: '',

  // Screening state
  screeningSearch: '',
  customCallDraft: { studentId: '', reason: '' },

  // Pathogen state
  pathogenSearch: '',
  pathogenDiseaseFilter: 'ทั้งหมด',
  pathogenGroupByDisease: false,

  // History tab state
  historySearch: '',
  historySelectedSid: '',
  historyRowsCache: [],
  historyLoading: false,

  // Stats tab state
  statsSubTab: 'sar',        // 'sar' | 'meds'
  statsGranularity: 'month', // 'month' | 'term' | 'year'
  statsMonthIdx: new Date().getMonth(),
  statsYearBE: new Date().getFullYear() + 543,
  statsTerm: '1',            // '1' | '2'
  medsFilterType: 'all',     // 'all' | 'med' | 'sleep'

  // Case modal draft
  caseDraft: null,
  symptomFilter: '',
  showAllSymptoms: false,
  allStudentsIndex: [],
  _allStudentsLoaded: false,

  // Listeners & data
  unsbs: [],
  cases: [],
  pathogenLogs: [],
  monthlyStatsDoc: null,
  monthlyStatsMonthKey: '',
  allMonthlyStatsList: [],
  _allMonthlyStatsLoaded: false,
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
    this.dashFilter = 'all';
    this.groupSearchMap = {};
    this._loadedNurseWeek = '';
    this.ensureAllStudentsLoaded();
    this.subscribeAll();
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
    const careCnt = this.cases.filter(c => Boolean((c.continuousCare || '').trim()) && !CLOSED_STATUSES.includes(c.status)).length;
    const activeCnt = this.cases.filter(c => !CLOSED_STATUSES.includes(c.status)).length;
    return [
      { id: 'screening', label: 'คัดกรอง', icon: 'clipboard-check', badge: 0 },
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
    for (const dm of DORMS) {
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

  findStudentById(sid) {
    return this.allStudentsIndex.find(x => x.id === sid) || null;
  },

  getWeekDatesISO(refISO) {
    const [y, m, d] = refISO.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    const start = addDaysISO(refISO, -dt.getDay());
    return Array.from({ length: 7 }, (_, i) => addDaysISO(start, i));
  },

  loadWeekCaseDots(refISO) {
    const days = this.getWeekDatesISO(refISO);
    const key = days[0];
    if (this._loadedNurseWeek === key) return;
    this._loadedNurseWeek = key;
    Promise.all(days.map(iso =>
      getDocs(query(collection(FB.db, 'infirmaryCases'), where('date', '==', iso)))
        .then(snap => {
          let total = 0, urgent = 0;
          snap.forEach(d => {
            total++;
            const v = d.data() || {};
            if (v.status === 'รอส่งต่อ รพ.' || (v.pathogen || '').trim()) urgent++;
          });
          return { iso, total, urgent };
        })
        .catch(() => ({ iso, total: 0, urgent: 0 }))
    )).then(rows => {
      rows.forEach(r => { this.weekCaseMap[r.iso] = { total: r.total, urgent: r.urgent }; });
      if (this.tab === 'infirmary') this.app.render();
    });
  },

  subscribeAll() {
    this.clearListeners();
    this.destroyCharts();
    this.loadWeekCaseDots(this.dateISO);

    const u1 = FB.watchCollection('infirmaryCases', [where('date', '==', this.dateISO)], (rows) => {
      this.cases = rows.sort((a, b) => String(b.time || '').localeCompare(String(a.time || '')));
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

    this.unsbs.push(u1, u2);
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

  openNativeDatePicker() {
    const inp = document.getElementById('nurseCompactDateInput');
    if (!inp) return;
    if (typeof inp.showPicker === 'function') {
      try { inp.showPicker(); return; } catch (_) {}
    }
    inp.focus();
    inp.click();
  },

  /* ========================================================================
   * แถบวันที่ 7 วัน + ปุ่มปฏิทิน (คุมโทนเดียวกับหน้าครูหอ)
   * ======================================================================== */
  renderWeeklyStripHTML() {
    const days = this.getWeekDatesISO(this.dateISO);
    const today = todayISO();

    return `
      <section class="soft-card px-2.5 py-2 flex items-center gap-1">
        <div class="grid grid-cols-7 gap-0.5 flex-1 text-center">
          ${days.map((iso, i) => {
            const info = this.weekCaseMap[iso] || { total: 0, urgent: 0 };
            const isSel = iso === this.dateISO;
            const isToday = iso === today;
            const dayNum = Number(iso.slice(8, 10));
            const dotCls = info.urgent > 0 ? 'bg-rose-500' : info.total > 0 ? 'bg-[#3F8897]' : 'bg-transparent';

            return `
              <button type="button" onclick="window.ROLE_NURSE.pickDate('${iso}')" class="flex flex-col items-center gap-0.5 py-1 rounded-2xl transition ${isSel ? 'bg-[#EBF1F6]' : 'hover:bg-[#F2F7FD]'}">
                <span class="text-[10px] font-semibold ${isSel ? 'text-ink' : 'text-muted'}">${THAI_WEEKDAYS_SHORT[i]}</span>
                <div class="w-8 h-8 rounded-full flex flex-col items-center justify-center ${isSel ? 'bg-white shadow-2xs' : ''}">
                  <span class="text-[11.5px] font-bold tnums leading-none ${isSel ? 'text-ink' : isToday ? 'text-[#3F8897]' : 'text-ink/85'}">${dayNum}</span>
                  <span class="w-1.5 h-1.5 rounded-full mt-1 ${dotCls}"></span>
                </div>
              </button>
            `;
          }).join('')}
        </div>

        <div class="relative shrink-0 pl-1 border-l border-line/70">
          <button type="button" onclick="window.ROLE_NURSE.openNativeDatePicker()" class="w-9 h-12 rounded-2xl bg-[#EBF1F6] text-ink/80 flex items-center justify-center active:scale-95 transition" title="เลือกวันที่">
            <i data-lucide="calendar" class="w-4 h-4"></i>
          </button>
          <input id="nurseCompactDateInput" type="date" value="${esc(this.dateISO)}" onchange="window.ROLE_NURSE.pickDate(this.value)" class="sr-only" />
        </div>
      </section>
    `;
  },

  /* ========================================================================
   * ช่วยแสดงรูป + ชื่อเล่น/ชื่อจริง + ไอคอนบ้านสีหอ + น้ำหนัก & ปุ่ม ⓘ พาราฯ
   * ======================================================================== */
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
    const dm = dormId ? getDorm(dormId) : null;
    const isDay = dormId === 'day' || (c.className || '').includes('ไป-กลับ');
    const houseBadge = isDay
      ? `<span class="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5E7275]"><i data-lucide="backpack" class="w-3 h-3 text-[#3F8897]"></i><span>ไป-กลับ</span></span>`
      : dm
        ? `<span class="inline-flex items-center gap-1 text-[11px] font-semibold text-ink"><i data-lucide="home" class="w-3 h-3" style="color:${dm.main};"></i><span>${esc(dm.short)}</span></span>`
        : '';
    const weightVal = st.weight || c.weight || '';
    return { st, dormId, dm, houseBadge, weightVal };
  },

  openParacetamolInfoSheet(nameLabel, weightVal) {
    const wNum = parseFloat(weightVal);
    const dose = calcParacetamolDose(weightVal);
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="font-bold text-base text-ink truncate">ขนาดยาพาราเซตามอล · ${esc(nameLabel)}</h3>
          <p class="text-xs text-muted tnums">${!isNaN(wNum) && wNum > 0 ? `น้ำหนัก ${wNum} กก.` : 'ยังไม่ได้ระบุน้ำหนักตัว'}</p>
        </div>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3 text-xs sheet-safe-pb">
        <div class="p-3.5 rounded-2xl bg-[#F2F7FD] space-y-1">
          <p class="font-bold text-sm text-ink">${esc(dose.primary || 'กรุณาระบุน้ำหนักตัว')}</p>
          ${dose.alt ? `<p class="text-muted">${esc(dose.alt)}</p>` : ''}
          ${dose.note ? `<p class="text-[11px] text-[#3F8897] font-semibold pt-1">${esc(dose.note)}</p>` : ''}
        </div>
        <p class="text-[11px] text-muted leading-snug">คำนวณเบื้องต้น 10–15 มก./กก./ครั้ง ห่างกันอย่างน้อย 4 ชั่วโมง ตรวจสอบประวัติแพ้ยาและคำสั่งแพทย์ก่อนให้ยาเสมอ</p>
      </div>
    `, false);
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

  getCaseActionButtonsHTML(c) {
    const st = c.status || 'รอตรวจ';
    if (CLOSED_STATUSES.includes(st)) return '';

    const btns = [];
    const addBtn = (nextStatus, label, primary = false) => {
      btns.push(`
        <button type="button" onclick="window.ROLE_NURSE.transitionCaseStatus('${esc(c.id)}','${nextStatus}')" class="h-9 px-3 rounded-xl text-xs font-bold transition active:scale-[0.98] ${primary ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}">${label}</button>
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

  renderInfirmaryTab(root) {
    const symMaster = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;
    const careCases = this.cases.filter(c => Boolean((c.continuousCare || '').trim()) && !CLOSED_STATUSES.includes(c.status));
    const waitExamCnt = this.cases.filter(c => c.status === 'รอตรวจ').length;
    const obsCnt = this.cases.filter(c => c.status === 'พักสังเกตอาการ').length;
    const referCnt = this.cases.filter(c => ['รอส่งต่อบ้าน', 'รอส่งต่อ รพ.'].includes(c.status)).length;
    const monthTotal = this.monthlyStatsDoc?.totalCases ?? this.cases.length;

    const globalQ = (this.infirmarySearch || '').trim().toLowerCase();
    const matchesGlobal = (c) => {
      if (!globalQ) return true;
      const hay = `${c.nickname || ''} ${c.studentNameNoTitle || ''} ${c.studentName || ''} ${c.className || ''} ${c.symptoms || ''} ${c.service || ''} ${c.note || ''}`.toLowerCase();
      return hay.includes(globalQ);
    };

    const filteredAll = this.cases.filter(c => {
      if (!matchesGlobal(c)) return false;
      if (this.dashFilter === 'care') return Boolean((c.continuousCare || '').trim()) && !CLOSED_STATUSES.includes(c.status);
      if (this.dashFilter === 'ส่งต่อ') return ['รอส่งต่อบ้าน', 'รอส่งต่อ รพ.'].includes(c.status);
      if (this.dashFilter !== 'all') return c.status === this.dashFilter;
      return true;
    });

    const dashCards = [
      { key: 'care', label: 'ดูแลต่อเนื่อง', cnt: careCases.length, bg: '#EDE6FA', fg: '#5B21B6' },
      { key: 'รอตรวจ', label: 'รอตรวจ', cnt: waitExamCnt, bg: '#EAF5D3', fg: '#203A3C' },
      { key: 'พักสังเกตอาการ', label: 'พักสังเกตอาการ', cnt: obsCnt, bg: '#FEF0C3', fg: '#203A3C' },
      { key: 'ส่งต่อ', label: 'ส่งต่อ', cnt: referCnt, bg: '#FFE4E8', fg: '#9F1239' }
    ];

    const groupsToShow = ACTIVE_STATUSES.filter(g => this.dashFilter === 'all' || this.dashFilter === g.key || (this.dashFilter === 'ส่งต่อ' && ['รอส่งต่อบ้าน', 'รอส่งต่อ รพ.'].includes(g.key)));
    const closedCases = this.dashFilter === 'all' ? filteredAll.filter(c => CLOSED_STATUSES.includes(c.status)) : [];

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        ${this.renderWeeklyStripHTML()}

        <!-- Dashboard ย่อ + กล่องสถานะแยกสีพาสเทล -->
        <section class="soft-card p-4 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <div class="min-w-0">
              <div class="flex items-baseline gap-2">
                <span class="font-bold text-lg text-ink tnums">${this.cases.length} เคส</span>
                <span class="text-[11px] text-muted tnums">· ${formatThaiDate(this.dateISO)}</span>
              </div>
              <p class="text-[11px] text-muted tnums">สะสมเดือนนี้ ${monthTotal} เคส</p>
            </div>
            <button type="button" onclick="window.ROLE_NURSE.openCaseSheet(null)" class="shrink-0 h-10 px-3.5 rounded-2xl bg-[#203A3C] text-white font-bold text-xs flex items-center gap-1.5 active:scale-95 transition">
              <i data-lucide="plus" class="w-4 h-4"></i> <span>เปิดเคส</span>
            </button>
          </div>

          <div class="grid grid-cols-4 gap-1.5 text-center tnums">
            ${dashCards.map(dc => {
              const on = this.dashFilter === dc.key;
              return `
                <button type="button" onclick="window.ROLE_NURSE.dashFilter=window.ROLE_NURSE.dashFilter==='${dc.key}'?'all':'${dc.key}';window.APP.render();" class="p-2.5 rounded-2xl transition ${on ? 'ring-2 ring-[#203A3C]' : ''}" style="background:${dc.bg};color:${dc.fg};">
                  <p class="font-bold text-base leading-none">${dc.cnt}</p>
                  <p class="text-[10.5px] font-semibold mt-1 truncate">${dc.label}</p>
                </button>
              `;
            }).join('')}
          </div>

          <div class="relative">
            <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2"></i>
            <input type="text" value="${esc(this.infirmarySearch)}" oninput="window.ROLE_NURSE.infirmarySearch=this.value;window.APP.render();" placeholder="ค้นหาชื่อเล่น ชื่อจริง ห้อง หรืออาการ..." class="w-full h-10 bg-[#EBF1F6] rounded-2xl pl-9 pr-3 text-xs text-ink outline-none" />
          </div>
        </section>

        <!-- Section ดูแลต่อเนื่อง / เฝ้าระวัง เด่นบนสุด (มีคัดลอก/บันทึกภาพ ไม่มีปุ่ม Action เคส) -->
        ${careCases.length ? `
          <section class="soft-card p-4 bg-[#EDE6FA]/65 space-y-2.5">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2 min-w-0">
                <span class="w-2.5 h-2.5 rounded-full bg-[#7C3AED] shrink-0"></span>
                <h2 class="font-bold text-sm text-ink truncate">ดูแลต่อเนื่อง / เฝ้าระวัง (${careCases.length})</h2>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                <button type="button" onclick="window.ROLE_NURSE.copyCareListText()" class="h-8 px-2.5 rounded-xl bg-white text-ink font-semibold flex items-center gap-1 shadow-2xs" title="คัดลอก">
                  <i data-lucide="copy" class="w-3.5 h-3.5"></i> <span>คัดลอก</span>
                </button>
                <button type="button" onclick="window.ROLE_NURSE.downloadCareListPng()" class="w-8 h-8 rounded-xl bg-white text-ink flex items-center justify-center shadow-2xs" title="บันทึกภาพ">
                  <i data-lucide="image" class="w-3.5 h-3.5"></i>
                </button>
              </div>
            </div>

            <div class="space-y-1.5">
              ${careCases.map(c => {
                const { st, houseBadge } = this.getStudentMetaForCase(c);
                return `
                  <div class="bg-white rounded-2xl p-3 flex items-center justify-between gap-2.5">
                    <div class="flex items-center gap-2.5 min-w-0">
                      ${avatarHTML(st, 'sm')}
                      <div class="min-w-0">
                        <div class="flex items-center gap-1.5 flex-wrap">
                          <b class="text-sm text-ink truncate">${esc(st.nickname || '-')}</b>
                          <span class="text-muted">${esc(st.className || '')}</span>
                          ${houseBadge}
                        </div>
                        <p class="text-[11px] text-muted truncate">${esc(st.fullNameNoTitle || st.fullName || '')}</p>
                        <p class="text-rose-700 font-semibold mt-0.5">${esc(c.continuousCare)}</p>
                      </div>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </section>
        ` : ''}

        <!-- กลุ่มสถานะแบบแถบสีพาสเทลเต็มความกว้าง + ปุ่มค้นหาในกลุ่ม -->
        ${groupsToShow.map(g => {
          const list = filteredAll.filter(c => c.status === g.key);
          const gKeyEnc = encodeURIComponent(g.key);
          const gQ = (this.groupSearchMap[g.key] || '').trim().toLowerCase();
          const showGrpSearch = this.groupSearchMap[g.key] !== undefined;

          return `
            <section class="space-y-2.5">
              <div class="rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2" style="background:${g.barBg};color:${g.barText};">
                <div class="flex items-center gap-2 min-w-0">
                  <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${g.dot};"></span>
                  <h3 class="font-bold text-sm truncate">${g.label}</h3>
                  <span class="px-2 py-0.5 rounded-full bg-white/80 text-xs font-bold tnums">${list.length}</span>
                </div>
                <div class="flex items-center gap-1 shrink-0">
                  <button type="button" onclick="window.ROLE_NURSE.toggleGroupSearch('${esc(g.key)}')" class="w-8 h-8 rounded-xl bg-white/80 text-ink flex items-center justify-center" title="ค้นหาในกลุ่มนี้">
                    <i data-lucide="search" class="w-3.5 h-3.5"></i>
                  </button>
                  <button type="button" onclick="window.ROLE_NURSE.copyStatusGroupText('${esc(g.key)}')" class="w-8 h-8 rounded-xl bg-white/80 text-ink flex items-center justify-center" title="คัดลอก">
                    <i data-lucide="copy" class="w-3.5 h-3.5"></i>
                  </button>
                </div>
              </div>

              ${showGrpSearch ? `
                <input type="text" value="${esc(this.groupSearchMap[g.key] || '')}" oninput="window.ROLE_NURSE.filterGroupDom('${esc(g.key)}',this.value)" placeholder="ค้นหาในกลุ่ม${g.label}..." class="w-full h-10 bg-white rounded-2xl px-3.5 text-xs text-ink outline-none shadow-2xs" />
              ` : ''}

              <div id="groupCards_${gKeyEnc}" class="space-y-2.5">
                ${list.map(c => this.renderCaseCardHTML(c, symMaster, gQ)).join('') || `<div class="soft-card p-5 text-center text-muted">ไม่มีเคสในสถานะ${g.label}</div>`}
              </div>
            </section>
          `;
        }).join('')}

        <!-- กลุ่มปิดเคสแล้ว -->
        ${closedCases.length ? `
          <section class="space-y-2">
            <button type="button" onclick="window.ROLE_NURSE.closedOpen=!window.ROLE_NURSE.closedOpen;window.APP.render();" class="w-full rounded-2xl bg-[#EBF1F6] px-3.5 py-2.5 flex items-center justify-between text-ink font-bold text-xs">
              <span class="tnums">กลับห้อง/หอแล้ว · ผู้ปกครองรับกลับแล้ว (${closedCases.length})</span>
              <i data-lucide="${this.closedOpen ? 'chevron-up' : 'chevron-down'}" class="w-4 h-4 text-muted"></i>
            </button>
            ${this.closedOpen ? `<div class="space-y-2.5">${closedCases.map(c => this.renderCaseCardHTML(c, symMaster, '')).join('')}</div>` : ''}
          </section>
        ` : ''}
      </div>
    `;
  },

  toggleGroupSearch(statusKey) {
    if (this.groupSearchMap[statusKey] === undefined) this.groupSearchMap[statusKey] = '';
    else delete this.groupSearchMap[statusKey];
    this.app.render();
  },

  renderCaseCardHTML(c, symMaster, localQ = '') {
    const { st, houseBadge, weightVal } = this.getStudentMetaForCase(c);
    const syms = parseKnownMultiSelect(c.symptoms, symMaster);
    const careList = parseKnownMultiSelect(c.careActions, CARE_OPTIONS);
    const hay = `${st.nickname || ''} ${st.fullNameNoTitle || ''} ${st.fullName || ''} ${c.className || ''} ${c.symptoms || ''} ${c.service || ''}`.toLowerCase();
    const hide = (localQ && !hay.includes(localQ)) ? 'style="display:none;"' : '';

    return `
      <article data-case-card data-hay="${esc(hay)}" ${hide} class="soft-card p-4 space-y-2.5">
        <div class="flex items-start justify-between gap-2">
          <button type="button" onclick="window.ROLE_NURSE.openStudentProfileSheet('${esc(c.studentId || '')}','${esc(c.id)}')" class="flex items-center gap-2.5 min-w-0 text-left">
            ${avatarHTML(st, 'sm')}
            <div class="min-w-0">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="font-bold text-sm text-ink truncate">${esc(st.nickname || '-')}</span>
                <span class="text-xs text-muted">${esc(c.className || '')}</span>
                ${houseBadge}
              </div>
              <p class="text-[11.5px] text-muted truncate">${esc(st.fullNameNoTitle || st.fullName || '')}</p>
            </div>
          </button>

          <div class="flex items-center gap-1.5 shrink-0">
            <button type="button" onclick="window.ROLE_NURSE.openCaseSheet('${esc(c.id)}')" class="h-8 px-3 rounded-xl bg-[#EBF1F6] text-ink font-semibold text-xs">แก้ไข</button>
            <button type="button" onclick="window.ROLE_NURSE.openCaseMoreSheet('${esc(c.id)}')" class="w-8 h-8 rounded-xl bg-[#EBF1F6] text-ink flex items-center justify-center" title="เพิ่มเติม">
              <i data-lucide="more-horizontal" class="w-4 h-4"></i>
            </button>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted tnums">
          <span>${esc(c.time || '-')} น.${c.closedTime ? ` – ${esc(c.closedTime)} น.` : ''}</span>
          ${c.referrer ? `<span>· ผู้ส่งต่อ: ${esc(c.referrer)}</span>` : ''}
          ${weightVal ? `
            <span class="inline-flex items-center gap-1 text-ink font-semibold">
              · นน. ${esc(weightVal)} กก.
              <button type="button" onclick="window.ROLE_NURSE.openParacetamolInfoSheet('${esc(st.nickname || st.fullNameNoTitle)}','${esc(weightVal)}')" class="w-4 h-4 rounded-full bg-[#EBF1F6] text-[#3F8897] inline-flex items-center justify-center text-[10px] font-bold" title="คำนวณยาพาราฯ">i</button>
            </span>
          ` : ''}
          ${c._syncPending ? '<span class="text-amber-700 font-semibold">· รอส่งชีต</span>' : ''}
        </div>

        ${syms.length ? `<p class="text-xs font-semibold text-ink">${esc(syms.join(' · '))}</p>` : ''}
        ${c.service ? `<p class="text-xs text-ink/90">การดูแล: ${esc(c.service)}</p>` : ''}
        ${c.pathogen ? `<p class="text-xs font-bold text-rose-700">โรค/ATK: ${esc(c.pathogen)}</p>` : ''}
        ${careList.length ? `<p class="text-[11px] text-[#3F8897] font-semibold">การดูแลและส่งต่อ: ${esc(careList.join(' · '))}</p>` : ''}
        ${c.hospital ? `<p class="text-[11px] text-muted">สถานพยาบาล: ${esc(c.hospital)}${c.referralReason ? ` (${esc(c.referralReason)})` : ''}</p>` : ''}
        ${c.continuousCare ? `<p class="text-xs font-semibold text-rose-700">เฝ้าระวัง: ${esc(c.continuousCare)}</p>` : ''}
        ${c.note ? `<p class="text-[11.5px] text-muted">หมายเหตุ: ${esc(c.note)}</p>` : ''}

        ${this.getCaseActionButtonsHTML(c)}
      </article>
    `;
  },

  openCaseMoreSheet(caseId) {
    const c = this.cases.find(x => x.id === caseId);
    if (!c) return;
    const { st } = this.getStudentMetaForCase(c);
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="font-bold text-base text-ink truncate">${esc(st.nickname)} · ${esc(st.fullNameNoTitle)}</h3>
          <p class="text-xs text-muted">${esc(c.className || '')} · ${esc(c.status || '')}</p>
        </div>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-2 text-xs sheet-safe-pb">
        <button type="button" onclick="APP.closeSheet(true);window.ROLE_NURSE.openStudentHistoryById('${esc(c.studentId || '')}');" class="w-full h-11 px-4 rounded-2xl bg-[#F2F7FD] text-ink font-semibold flex items-center justify-between">
          <span>ประวัติเจ็บป่วยย้อนหลัง</span><i data-lucide="chevron-right" class="w-4 h-4 text-muted"></i>
        </button>
        <button type="button" onclick="APP.closeSheet(true);window.ROLE_NURSE.openEmergencyById('${esc(c.studentId || '')}');" class="w-full h-11 px-4 rounded-2xl bg-rose-50 text-rose-800 font-semibold flex items-center justify-between">
          <span>การ์ดฉุกเฉินส่ง รพ.</span><i data-lucide="chevron-right" class="w-4 h-4 text-rose-700"></i>
        </button>
        ${c._syncPending ? `
          <button type="button" onclick="APP.closeSheet(true);window.ROLE_NURSE.retrySyncCase('${esc(c.id)}');" class="w-full h-11 px-4 rounded-2xl bg-[#EBF1F6] text-ink font-semibold flex items-center justify-between">
            <span>ส่งลงตารางซ้ำ</span><i data-lucide="refresh-cw" class="w-4 h-4 text-muted"></i>
          </button>
        ` : ''}
        <button type="button" onclick="APP.closeSheet(true);window.ROLE_NURSE.deleteCase('${esc(c.id)}');" class="w-full h-11 px-4 rounded-2xl bg-rose-50/70 text-rose-700 font-bold flex items-center justify-between">
          <span>ลบเคสนี้</span><i data-lucide="trash-2" class="w-4 h-4"></i>
        </button>
      </div>
    `, false);
  },

  openStudentProfileSheet(sid, caseId = '') {
    const st = this.findStudentById(sid);
    if (!st) return this.openCaseSheet(caseId || null);
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="flex items-center gap-2.5 min-w-0">
          ${avatarHTML(st, 'sm')}
          <div class="min-w-0">
            <h3 class="font-bold text-base text-ink truncate">${esc(st.nickname)} · ${esc(st.fullNameNoTitle)}</h3>
            <p class="text-xs text-muted tnums">${esc(st.className)} · หอ${esc(st.dormShort || '-')}${st.weight ? ` · นน. ${st.weight} กก.` : ''}</p>
          </div>
        </div>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-2.5 text-xs sheet-safe-pb">
        <div class="grid grid-cols-2 gap-2">
          <button type="button" onclick="APP.closeSheet(true);window.ROLE_NURSE.openStudentHistoryById('${esc(st.id)}');" class="h-11 rounded-2xl bg-[#F2F7FD] text-ink font-bold flex items-center justify-center gap-1.5">
            <i data-lucide="history" class="w-4 h-4 text-[#3F8897]"></i> ประวัติย้อนหลัง
          </button>
          <button type="button" onclick="APP.closeSheet(true);window.ROLE_NURSE.openEmergencyById('${esc(st.id)}');" class="h-11 rounded-2xl bg-rose-600 text-white font-bold flex items-center justify-center gap-1.5">
            <i data-lucide="ambulance" class="w-4 h-4"></i> การ์ดฉุกเฉิน
          </button>
        </div>
        ${caseId ? `
          <button type="button" onclick="APP.closeSheet(true);window.ROLE_NURSE.openCaseSheet('${esc(caseId)}');" class="w-full h-11 rounded-2xl bg-[#203A3C] text-white font-bold">แก้ไขรายละเอียดเคสนี้</button>
        ` : ''}
      </div>
    `, false);
  },

  async openEmergencyById(sid) {
    const st = this.findStudentById(sid);
    if (!st) return this.app.toast('ไม่พบข้อมูลนักเรียนค่ะ', 'error');
    const medDoc = st.dormId ? await FB.getDocOnce(['studentMedical', st.dormId]).catch(() => null) : null;
    openEmergencyCardSheet(this.app, st, medDoc?.items?.[sid] || {});
  },

  async openStudentHistoryById(sid) {
    if (!sid) return;
    this.tab = 'history';
    this.historySelectedSid = sid;
    this.app.render();
    await this.loadHistoryForStudent(sid);
  },

  /* ========================================================================
   * Auto-tag การดูแลและส่งต่อ (แนะนำให้อัตโนมัติ แต่กางชิปให้เลือกแก้เองได้เสมอ)
   * ======================================================================== */
  isHolidayDateISO(dateISO, holidays = []) {
    if (!dateISO || !Array.isArray(holidays)) return false;
    return holidays.some(h => h && h.date === dateISO);
  },

  computeSuggestedCareActions(d, prevStatus = '') {
    const set = new Set(Array.isArray(d.careActions) ? d.careActions : []);
    const st = d.status || 'รอตรวจ';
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
      const snap = await getDocs(query(collection(FB.db, 'infirmaryCases'), where('date', '==', dateISO), where('dormId', '==', dormId)));
      let sick = 0, hospital = 0, fever = 0;
      const feverTh = Number(this.app?.getCfg()?.feverThreshold) || 37.5;
      snap.forEach(d => {
        const v = d.data() || {};
        if (!CLOSED_STATUSES.includes(v.status)) {
          if (v.status === 'รอส่งต่อ รพ.') hospital++;
          else sick++;
        }
        const t = parseFloat(v.temp);
        if (!isNaN(t) && t >= feverTh) fever++;
      });
      await setDoc(doc(FB.db, 'dailySummary', dateISO), {
        date: dateISO,
        dorms: { [dormId]: { sick, hospital, fever } }
      }, { merge: true });
    } catch (_) {}
  },

  async transitionCaseStatus(caseId, nextStatus) {
    const c = this.cases.find(x => x.id === caseId);
    if (!c) return;
    const prevStatus = c.status || 'รอตรวจ';
    const isClosing = CLOSED_STATUSES.includes(nextStatus);
    const closedTime = isClosing ? (c.closedTime || nowHHMM()) : (c.closedTime || '');
    const mergedDraft = { ...c, status: nextStatus, closedTime };
    const nextCare = this.computeSuggestedCareActions(mergedDraft, prevStatus);

    const payload = {
      status: nextStatus,
      careActions: nextCare,
      ...(isClosing ? { closedTime } : {})
    };
    await updateDoc(doc(FB.db, 'infirmaryCases', caseId), payload);
    if (c.sheetRowKey) {
      FB.syncInfirmaryCaseToSheet({ ...c, ...payload, id: caseId }).catch(() => {});
    }
    const symMaster = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;
    await this.refreshDormSummaryForDate(this.dateISO, c.dormId, feverTh => feverTh).catch(() => {});
    await updateMonthlyRollupCase(this.dateISO, c.dormId, c.studentId, c.studentNameNoTitle, c.className, nextStatus, c.temp, Number(this.app.getCfg().feverThreshold) || 37.5);
    await FB.recomputeMonthlyStatsForMonth(this.dateISO.slice(0, 7), symMaster).catch(() => {});
    this.app.toast(`เปลี่ยนสถานะเป็น "${nextStatus}" แล้วค่ะ`, 'success');
  },

  async retrySyncCase(caseId) {
    const c = this.cases.find(x => x.id === caseId);
    if (!c) return;
    try {
      await FB.syncInfirmaryCaseToSheet({ ...c, id: caseId });
      await updateDoc(doc(FB.db, 'infirmaryCases', caseId), { _syncPending: false });
      this.app.toast('ส่งข้อมูลลงตารางสำเร็จแล้วค่ะ', 'success');
    } catch (err) {
      this.app.toast(`ส่งซ้ำไม่สำเร็จ: ${err.message}`, 'error');
    }
  },

  async deleteCase(caseId) {
    const c = this.cases.find(x => x.id === caseId);
    if (!c) return;
    await deleteDoc(doc(FB.db, 'infirmaryCases', caseId));
    const symMaster = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;
    await this.refreshDormSummaryForDate(this.dateISO, c.dormId).catch(() => {});
    await FB.recomputeMonthlyStatsForMonth(this.dateISO.slice(0, 7), symMaster).catch(() => {});
    this.app.toast('ลบเคสเรียบร้อยแล้วค่ะ', 'info');
  },

  /* ========================================================================
   * หน้าต่างเปิดเคสใหม่ / แก้ไขเคส (ค้นหาชื่อเด็ก & ผู้ส่งต่อ · อาการ 20+ · กางชิปการดูแล)
   * ======================================================================== */
  async openCaseSheet(caseId = null) {
    await this.ensureAllStudentsLoaded();
    this.symptomFilter = '';
    this.showAllSymptoms = false;
    const symMaster = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;

    if (caseId) {
      const ex = this.cases.find(x => x.id === caseId);
      if (!ex) return;
      const st = this.findStudentById(ex.studentId);
      const refParts = String(ex.referrer || '').split(':');
      const refType = REFERRER_TYPES.includes(refParts[0]) ? refParts[0] : (ex.referrer ? 'ครู' : 'นักเรียน');
      const refName = refParts.length > 1 ? refParts.slice(1).join(':').trim() : (refType === 'ครู' ? (ex.referrer || '') : '');

      this.caseDraft = {
        id: ex.id,
        sheetRowKey: ex.sheetRowKey || '',
        date: ex.date || this.dateISO,
        time: ex.time || nowHHMM(),
        closedTime: ex.closedTime || '',
        studentId: ex.studentId || '',
        studentSearch: st ? `${st.nickname} · ${st.fullNameNoTitle} (${st.className})` : (ex.studentNameNoTitle || ''),
        dormId: ex.dormId || st?.dormId || 'chai1',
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
        status: ex.status || 'รอตรวจ',
        careActions: parseKnownMultiSelect(ex.careActions, CARE_OPTIONS),
        hospital: ex.hospital || '',
        referralReason: ex.referralReason || 'เจ็บป่วย',
        pathogen: ex.pathogen || '',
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
        dormId: 'chai1',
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
        status: 'รอตรวจ',
        careActions: [],
        hospital: this.app.getCfg().hospitals?.[0] || '',
        referralReason: 'เจ็บป่วย',
        pathogen: '',
        continuousCare: '',
        note: ''
      };
      base.careActions = this.computeSuggestedCareActions(base, '');
      this.caseDraft = base;
    }
    this.renderCaseSheet();
  },

  selectCaseStudent(sid) {
    const st = this.findStudentById(sid);
    if (!st) return;
    this.caseDraft.studentId = st.id;
    this.caseDraft.studentSearch = `${st.nickname} · ${st.fullNameNoTitle} (${st.className})`;
    this.caseDraft.dormId = st.dormId || this.caseDraft.dormId;
    this.caseDraft.className = st.className || '';
    this.caseDraft.studentNameNoTitle = st.fullNameNoTitle || '';
    this.caseDraft.studentName = st.fullName || st.fullNameNoTitle || '';
    this.caseDraft.nickname = st.nickname || '';
    if (st.weight) this.caseDraft.weight = st.weight;
    this.renderCaseSheet();
  },

  toggleCaseSymptom(sym) {
    const arr = this.caseDraft.symptoms;
    const i = arr.indexOf(sym);
    if (i === -1) arr.push(sym);
    else arr.splice(i, 1);
    this.renderCaseSheet();
  },

  setCaseStatusInSheet(nextSt) {
    const prevSt = this.caseDraft.status;
    this.caseDraft.status = nextSt;
    if (CLOSED_STATUSES.includes(nextSt) && !this.caseDraft.closedTime) {
      this.caseDraft.closedTime = nowHHMM();
    }
    this.caseDraft.careActions = this.computeSuggestedCareActions(this.caseDraft, prevSt);
    this.renderCaseSheet();
  },

  toggleCaseCareAction(act) {
    const arr = this.caseDraft.careActions;
    const i = arr.indexOf(act);
    if (i === -1) arr.push(act);
    else arr.splice(i, 1);
    this.renderCaseSheet();
  },

  renderCaseSheet() {
    const d = this.caseDraft;
    const symMaster = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;
    const hospitals = this.app.getCfg().hospitals || [];
    const qStu = (d.studentSearch || '').trim().toLowerCase();
    const matchedStudents = qStu && !d.studentId
      ? this.allStudentsIndex.filter(st => `${st.nickname} ${st.fullNameNoTitle} ${st.className} ${st.dormShort}`.toLowerCase().includes(qStu)).slice(0, 8)
      : [];

    const qSym = (this.symptomFilter || '').trim().toLowerCase();
    const visibleSymptoms = qSym
      ? symMaster.filter(s => s.toLowerCase().includes(qSym))
      : this.showAllSymptoms
        ? symMaster
        : [...new Set([...COMMON_SYMPTOMS_QUICK.filter(s => symMaster.includes(s)), ...d.symptoms])];

    const showHospitalBox = d.status === 'รอส่งต่อ รพ.' || d.careActions.some(x => x.startsWith('ส่งต่อโรงพยาบาล'));

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <h3 class="font-bold text-base text-ink">${d.id ? 'แก้ไขเคสเรือนพยาบาล' : 'เปิดเคสเรือนพยาบาล'}</h3>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>

      <div class="p-4 space-y-3.5 overflow-y-auto flex-1 text-xs">
        <!-- เวลาเปิดเคส -->
        <div class="grid grid-cols-2 gap-2">
          <div class="bg-[#F2F7FD] rounded-2xl p-2.5">
            <label class="text-[11px] text-muted block">เวลาที่รับเคส</label>
            <input type="time" value="${esc(d.time)}" onchange="window.ROLE_NURSE.caseDraft.time=this.value;" class="w-full font-bold text-sm text-ink bg-transparent outline-none mt-0.5 tnums" />
          </div>
          <div class="bg-[#F2F7FD] rounded-2xl p-2.5">
            <label class="text-[11px] text-muted block">อุณหภูมิ (°C)</label>
            <input type="number" step="0.1" inputmode="decimal" value="${esc(d.temp)}" oninput="window.ROLE_NURSE.caseDraft.temp=this.value;" placeholder="เช่น 36.5" class="w-full font-bold text-sm text-ink bg-transparent outline-none mt-0.5 tnums" />
          </div>
        </div>

        <!-- ชื่อนักเรียน (ค้นหาได้) -->
        <div class="space-y-1.5">
          <div class="flex items-center justify-between">
            <label class="font-bold text-ink">นักเรียน</label>
            ${d.studentId ? `<button type="button" onclick="window.ROLE_NURSE.caseDraft.studentId='';window.ROLE_NURSE.caseDraft.studentSearch='';window.ROLE_NURSE.renderCaseSheet();" class="text-[11px] text-[#3F8897] font-semibold">เปลี่ยนคน</button>` : ''}
          </div>
          <input type="text" value="${esc(d.studentSearch)}" oninput="window.ROLE_NURSE.caseDraft.studentId='';window.ROLE_NURSE.caseDraft.studentSearch=this.value;window.ROLE_NURSE.renderCaseSheet();" placeholder="พิมพ์ค้นหาชื่อเล่น ชื่อจริง หรือห้อง..." class="w-full h-10 bg-[#EBF1F6] rounded-2xl px-3.5 text-sm text-ink outline-none" />
          ${matchedStudents.length ? `
            <div class="bg-[#F2F7FD] rounded-2xl divide-y divide-line/60 overflow-hidden">
              ${matchedStudents.map(st => `
                <button type="button" onclick="window.ROLE_NURSE.selectCaseStudent('${esc(st.id)}')" class="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-white/70">
                  <div class="flex items-center gap-2 min-w-0">
                    ${avatarHTML(st, 'sm')}
                    <div class="min-w-0">
                      <p class="font-bold text-ink truncate">${esc(st.nickname)} · ${esc(st.fullNameNoTitle)}</p>
                      <p class="text-[11px] text-muted">${esc(st.className)} · ${esc(st.dormShort || '-')}</p>
                    </div>
                  </div>
                </button>
              `).join('')}
            </div>
          ` : ''}
        </div>

        <!-- ผู้ส่งต่อ: นักเรียน / ผู้ปกครอง / ครู (ค้นหาได้) -->
        <div class="space-y-1.5">
          <label class="font-bold text-ink block">ผู้ส่งต่อ</label>
          <div class="grid grid-cols-3 gap-1.5">
            ${REFERRER_TYPES.map(rt => {
              const on = d.referrerType === rt;
              return `<button type="button" onclick="window.ROLE_NURSE.caseDraft.referrerType='${rt}';window.ROLE_NURSE.renderCaseSheet();" class="h-9 rounded-xl font-bold text-xs transition ${on ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}">${rt}</button>`;
            }).join('')}
          </div>
          ${d.referrerType === 'ครู' ? `
            <input type="text" list="staffNameDatalist" value="${esc(d.referrerName)}" oninput="window.ROLE_NURSE.caseDraft.referrerName=this.value;" placeholder="พิมพ์ค้นหาชื่อครูผู้ส่งต่อ..." class="w-full h-10 bg-[#EBF1F6] rounded-2xl px-3.5 text-sm text-ink outline-none" />
          ` : ''}
        </div>

        <!-- อาการ (ค้นหา + พบบ่อย + ดูทั้งหมด 20+ รายการ) -->
        <div class="space-y-1.5">
          <div class="flex items-center justify-between">
            <label class="font-bold text-ink">อาการ (${d.symptoms.length} ข้อ)</label>
            <button type="button" onclick="window.ROLE_NURSE.showAllSymptoms=!window.ROLE_NURSE.showAllSymptoms;window.ROLE_NURSE.renderCaseSheet();" class="text-[11px] font-semibold text-[#3F8897]">
              ${this.showAllSymptoms ? 'ย่อรายการ' : `ดูทั้งหมด (${symMaster.length})`}
            </button>
          </div>
          <input type="text" value="${esc(this.symptomFilter)}" oninput="window.ROLE_NURSE.symptomFilter=this.value;window.ROLE_NURSE.renderCaseSheet();" placeholder="ค้นหาอาการ..." class="w-full h-9 bg-[#EBF1F6] rounded-xl px-3 text-xs text-ink outline-none" />
          <div class="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto pt-0.5">
            ${visibleSymptoms.map(sym => {
              const on = d.symptoms.includes(sym);
              return `<button type="button" onclick="window.ROLE_NURSE.toggleCaseSymptom('${esc(sym)}')" class="px-2.5 py-1.5 rounded-full text-[11.5px] font-semibold transition ${on ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}">${on ? '✓ ' : ''}${esc(sym)}</button>`;
            }).join('')}
          </div>
        </div>

        <!-- การดูแล/รักษา -->
        <div>
          <label class="font-bold text-ink block mb-1">การดูแล / รักษา</label>
          <input type="text" value="${esc(d.service)}" oninput="window.ROLE_NURSE.caseDraft.service=this.value;" placeholder="เช่น ล้างแผล เช็ดตัวลดไข้ จ่ายยา..." class="w-full h-10 bg-[#EBF1F6] rounded-2xl px-3.5 text-sm text-ink outline-none" />
        </div>

        <!-- สถานะเคส (สีตรงกับหน้าหลัก) -->
        <div class="space-y-1.5">
          <label class="font-bold text-ink block">สถานะเคส</label>
          <div class="grid grid-cols-2 gap-1.5">
            ${ACTIVE_STATUSES.map(stCfg => {
              const on = d.status === stCfg.key;
              return `<button type="button" onclick="window.ROLE_NURSE.setCaseStatusInSheet('${stCfg.key}')" class="h-9 px-3 rounded-xl font-bold text-xs flex items-center gap-1.5 transition ${on ? 'ring-2 ring-[#203A3C]' : 'opacity-85'}" style="background:${stCfg.barBg};color:${stCfg.barText};"><span class="w-2 h-2 rounded-full shrink-0" style="background:${stCfg.dot};"></span><span class="truncate">${stCfg.label}</span></button>`;
            }).join('')}
            ${CLOSED_STATUSES.map(cst => {
              const on = d.status === cst;
              return `<button type="button" onclick="window.ROLE_NURSE.setCaseStatusInSheet('${cst}')" class="h-9 px-3 rounded-xl font-bold text-xs truncate transition ${on ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}">${cst}</button>`;
            }).join('')}
          </div>
        </div>

        <!-- การดูแลและส่งต่อ (กางชิปให้เห็นเลย) -->
        <div class="space-y-1.5">
          <label class="font-bold text-ink block">การดูแลและส่งต่อ</label>
          <div class="flex flex-wrap gap-1.5">
            ${CARE_OPTIONS.map(act => {
              const on = d.careActions.includes(act);
              return `<button type="button" onclick="window.ROLE_NURSE.toggleCaseCareAction('${esc(act)}')" class="px-2.5 py-1.5 rounded-full text-[11px] font-semibold transition ${on ? 'bg-[#3F8897] text-white' : 'bg-[#EBF1F6] text-ink'}">${on ? '✓ ' : ''}${esc(act)}</button>`;
            }).join('')}
          </div>
        </div>

        ${showHospitalBox ? `
          <div class="p-3 rounded-2xl bg-[#F2F7FD] space-y-2">
            <label class="font-bold text-ink block">สถานพยาบาล (เลือกหรือพิมพ์ชื่อใหม่ได้)</label>
            <input type="text" list="nurseHospitalDatalist" value="${esc(d.hospital)}" oninput="window.ROLE_NURSE.caseDraft.hospital=this.value;" placeholder="ชื่อโรงพยาบาล..." class="w-full h-10 bg-white rounded-xl px-3 text-xs text-ink outline-none" />
            <datalist id="nurseHospitalDatalist">
              ${hospitals.map(h => `<option value="${esc(h)}"></option>`).join('')}
            </datalist>
            <div class="grid grid-cols-3 gap-1.5">
              ${['เจ็บป่วย', 'นัดหมาย', 'อุบัติเหตุฉุกเฉิน'].map(rr => `
                <button type="button" onclick="window.ROLE_NURSE.caseDraft.referralReason='${rr}';window.ROLE_NURSE.renderCaseSheet();" class="h-8 rounded-xl font-semibold text-[11px] ${d.referralReason===rr ? 'bg-[#203A3C] text-white' : 'bg-white text-ink'}">${rr}</button>
              `).join('')}
            </div>
          </div>
        ` : ''}

        <!-- โรคระบาด / ดูแลต่อเนื่อง / หมายเหตุ -->
        <div class="space-y-2">
          <input type="text" value="${esc(d.pathogen)}" oninput="window.ROLE_NURSE.caseDraft.pathogen=this.value;" placeholder="โรคติดต่อ / ผล ATK (ถ้ามี เช่น สุกใส, Flu A)..." class="w-full h-10 bg-[#EBF1F6] rounded-2xl px-3.5 text-xs text-ink outline-none" />
          <input type="text" value="${esc(d.continuousCare)}" oninput="window.ROLE_NURSE.caseDraft.continuousCare=this.value;" placeholder="ดูแลต่อเนื่อง / เฝ้าระวัง..." class="w-full h-10 bg-[#EBF1F6] rounded-2xl px-3.5 text-xs text-ink outline-none" />
          <input type="text" value="${esc(d.note)}" oninput="window.ROLE_NURSE.caseDraft.note=this.value;" placeholder="หมายเหตุ..." class="w-full h-10 bg-[#EBF1F6] rounded-2xl px-3.5 text-xs text-ink outline-none" />
        </div>
      </div>

      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb">
        <button type="button" onclick="window.ROLE_NURSE.saveCaseForm()" class="w-full h-11 rounded-2xl bg-[#203A3C] text-white font-bold text-sm">บันทึกเคส</button>
      </div>
    `, false, true);
  },

  async saveCaseForm() {
    const d = this.caseDraft;
    if (!d.studentId && !d.studentSearch.trim()) {
      return this.app.toast('กรุณาเลือกหรือพิมพ์ชื่อนักเรียนค่ะ', 'error');
    }
    if (!d.studentId && d.studentSearch.trim()) {
      const hit = this.allStudentsIndex.find(st => `${st.nickname} ${st.fullNameNoTitle}`.toLowerCase().includes(d.studentSearch.trim().toLowerCase()));
      if (hit) {
        d.studentId = hit.id;
        d.dormId = hit.dormId || d.dormId;
        d.className = hit.className || d.className;
        d.studentNameNoTitle = hit.fullNameNoTitle || hit.nickname;
        d.studentName = hit.fullName || hit.fullNameNoTitle;
        d.nickname = hit.nickname || hit.fullNameNoTitle;
        if (!d.weight && hit.weight) d.weight = hit.weight;
      } else {
        d.studentNameNoTitle = d.studentSearch.trim();
        d.studentName = d.studentSearch.trim();
        d.nickname = d.studentSearch.trim().split(' ')[0];
      }
    }

    // ถ้าพิมพ์ชื่อ รพ. ใหม่ที่ยังไม่มีในระบบ ให้เพิ่มเข้าไปใน config/main.hospitals อัตโนมัติ
    const hospName = (d.hospital || '').trim();
    if (hospName) {
      const curHosp = this.app.getCfg().hospitals || [];
      if (!curHosp.includes(hospName)) {
        await FB.saveDocMerge(['config', 'main'], { hospitals: [...curHosp, hospName] }).catch(() => {});
      }
    }

    const referrerStr = d.referrerType === 'ครู'
      ? (d.referrerName.trim() ? `ครู: ${d.referrerName.trim()}` : 'ครู')
      : d.referrerType;

    const careActions = this.computeSuggestedCareActions(d, '');
    const record = {
      date: d.date || this.dateISO,
      time: d.time || nowHHMM(),
      closedTime: CLOSED_STATUSES.includes(d.status) ? (d.closedTime || nowHHMM()) : (d.closedTime || ''),
      studentId: d.studentId || '',
      dormId: d.dormId || 'chai1',
      className: d.className || '',
      studentNameNoTitle: d.studentNameNoTitle || '',
      studentName: d.studentName || d.studentNameNoTitle || '',
      nickname: d.nickname || '',
      weight: d.weight || '',
      temp: d.temp || '',
      referrer: referrerStr,
      symptoms: (d.symptoms || []).join(', '),
      service: (d.service || '').trim(),
      status: d.status || 'รอตรวจ',
      careActions,
      hospital: hospName,
      referralReason: d.referralReason || 'เจ็บป่วย',
      pathogen: (d.pathogen || '').trim(),
      continuousCare: (d.continuousCare || '').trim(),
      note: (d.note || '').trim(),
      updatedAt: serverTimestamp()
    };

    let docId = d.id;
    if (docId) {
      await updateDoc(doc(FB.db, 'infirmaryCases', docId), record);
    } else {
      record.createdAt = serverTimestamp();
      const ref = await addDoc(collection(FB.db, 'infirmaryCases'), record);
      docId = ref.id;
    }

    // ถ้ามีระบุโรคติดต่อ/ATK ให้บันทึกลง pathogenLogs ด้วยหากยังไม่มี
    if (record.pathogen) {
      const existsLog = this.pathogenLogs.some(p => p.date === record.date && p.studentId === record.studentId && p.pathogen === record.pathogen);
      if (!existsLog) {
        await FB.addCollectionDoc('pathogenLogs', {
          date: record.date,
          studentId: record.studentId,
          studentName: `${record.nickname || record.studentNameNoTitle} (${record.className || '-'})`,
          dormId: record.dormId,
          className: record.className,
          diseases: [record.pathogen],
          pathogen: record.pathogen,
          source: 'เรือนพยาบาล'
        }).catch(() => {});
      }
    }

    FB.syncInfirmaryCaseToSheet({ ...record, id: docId, sheetRowKey: d.sheetRowKey || '' })
      .then(async (res) => {
        if (res?.sheetRowKey && res.sheetRowKey !== d.sheetRowKey) {
          await updateDoc(doc(FB.db, 'infirmaryCases', docId), { sheetRowKey: res.sheetRowKey, _syncPending: false }).catch(() => {});
        }
      })
      .catch(async () => {
        await updateDoc(doc(FB.db, 'infirmaryCases', docId), { _syncPending: true }).catch(() => {});
      });

    const symMaster = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;
    await this.refreshDormSummaryForDate(record.date, record.dormId).catch(() => {});
    await updateMonthlyRollupCase(record.date, record.dormId, record.studentId, record.studentNameNoTitle, record.className, record.status, record.temp, Number(this.app.getCfg().feverThreshold) || 37.5).catch(() => {});
    await FB.recomputeMonthlyStatsForMonth(record.date.slice(0, 7), symMaster).catch(() => {});

    this.app.closeSheet(true);
    this.app.toast('บันทึกเคสเรียบร้อยแล้วค่ะ', 'success');
  },

  copyCareListText() {
    const careCases = this.cases.filter(c => Boolean((c.continuousCare || '').trim()) && !CLOSED_STATUSES.includes(c.status));
    const lines = [`ดูแลต่อเนื่อง / เฝ้าระวัง (${formatThaiDate(this.dateISO)})`];
    careCases.forEach(c => {
      const { st } = this.getStudentMetaForCase(c);
      lines.push(`• ${st.nickname} · ${st.fullNameNoTitle} (${c.className || '-'}) — ${c.continuousCare}`);
    });
    this.app.copyText(lines.join('\n'));
  },

  async downloadCareListPng() {
    const careCases = this.cases.filter(c => Boolean((c.continuousCare || '').trim()) && !CLOSED_STATUSES.includes(c.status));
    const html = `
      <div style="font-family:'Google Sans','Sarabun',sans-serif;background:#fff;color:#203A3C;padding:18px;width:100%;box-sizing:border-box;">
        <div style="font-family:'Playpen Sans Thai',sans-serif;font-size:17px;font-weight:700;line-height:1.45;">ดูแลต่อเนื่อง / เฝ้าระวัง</div>
        <div style="font-size:12px;color:#5E7275;margin-top:2px;margin-bottom:12px;">${formatThaiDate(this.dateISO, true)}</div>
        ${careCases.map(c => {
          const { st } = this.getStudentMetaForCase(c);
          return `<div style="background:#F2F7FD;border-radius:12px;padding:10px 12px;margin-bottom:8px;font-size:12px;"><b>${esc(st.nickname)} · ${esc(st.fullNameNoTitle)}</b> (${esc(c.className || '-')})<div style="color:#B91C1C;font-weight:600;margin-top:2px;">${esc(c.continuousCare)}</div></div>`;
        }).join('') || '<div style="font-size:12px;color:#5E7275;">ไม่มีรายการเฝ้าระวัง</div>'}
      </div>
    `;
    await exportCardAsPng(html, `ดูแลต่อเนื่อง_${this.dateISO}.png`, (m, t) => this.app.toast(m, t));
  },

  copyStatusGroupText(statusKey) {
    const list = this.cases.filter(c => c.status === statusKey);
    const lines = [`${statusKey} (${formatThaiDate(this.dateISO)}) · ${list.length} คน`];
    list.forEach(c => {
      const { st } = this.getStudentMetaForCase(c);
      lines.push(`• ${st.nickname} · ${st.fullNameNoTitle} (${c.className || '-'}) ${c.symptoms ? `— ${c.symptoms}` : ''}`);
    });
    this.app.copyText(lines.join('\n'));
  },

  /* ========================================================================
   * แท็บ 1: คัดกรองเช้า
   * ======================================================================== */
  renderScreeningTab(root) {
    const q = (this.screeningSearch || '').trim().toLowerCase();
    const feverTh = Number(this.app.getCfg().feverThreshold) || 37.5;
    const calledCases = this.cases.filter(c => c.calledToInfirmary || c.manualCall);

    const flagged = this.allStudentsIndex.filter(st => {
      if (st.isDayStudent) return false;
      if (q && !`${st.nickname} ${st.fullNameNoTitle} ${st.className} ${st.dormShort}`.toLowerCase().includes(q)) return false;
      const dayCase = this.cases.find(c => c.studentId === st.id);
      const t = parseFloat(dayCase?.temp);
      return (!isNaN(t) && t >= feverTh) || Boolean((dayCase?.note || '').trim()) || Boolean((dayCase?.continuousCare || '').trim());
    });

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        ${this.renderWeeklyStripHTML()}

        <section class="relative overflow-hidden rounded-[28px] p-5 shadow-card space-y-3 text-[#203A3C]" style="background:#CDE59F;">
          <div class="flex items-start justify-between gap-2">
            <div>
              <span class="inline-block px-2.5 py-0.5 rounded-full bg-white/75 text-[11px] font-bold">คัดกรองเช้า · ${formatThaiDate(this.dateISO)}</span>
              <h2 class="font-hero font-bold text-xl leading-snug mt-1.5">คิวเรียกมาเรือนพยาบาล</h2>
            </div>
            <div class="px-3 py-2 rounded-2xl bg-white/80 text-center tnums shrink-0">
              <p class="font-bold text-lg leading-none">${calledCases.length}</p>
              <p class="text-[10.5px] text-muted mt-0.5">คิวเรียกตัว</p>
            </div>
          </div>
          <button type="button" onclick="window.ROLE_NURSE.openManualCallSheet()" class="w-full h-11 rounded-2xl bg-[#203A3C] text-white font-bold text-xs flex items-center justify-center gap-1.5">
            <i data-lucide="user-plus" class="w-4 h-4"></i> <span>เพิ่มคิวเรียกตัว</span>
          </button>
        </section>

        <div class="relative">
          <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2"></i>
          <input type="text" value="${esc(this.screeningSearch)}" oninput="window.ROLE_NURSE.screeningSearch=this.value;window.APP.render();" placeholder="ค้นหานักเรียน..." class="w-full h-10 bg-white rounded-2xl pl-9 pr-3 text-xs text-ink outline-none shadow-2xs" />
        </div>

        <section class="soft-card p-4 space-y-2.5">
          <h3 class="font-bold text-sm text-ink tnums">รายการเรียกตัววันนี้ (${calledCases.length})</h3>
          ${calledCases.map(c => {
            const { st, houseBadge, weightVal } = this.getStudentMetaForCase(c);
            return `
              <div class="p-3 rounded-2xl bg-[#F2F7FD] flex items-center justify-between gap-2">
                <div class="flex items-center gap-2.5 min-w-0">
                  ${avatarHTML(st, 'sm')}
                  <div class="min-w-0">
                    <div class="flex items-center gap-1.5 flex-wrap">
                      <b class="text-sm text-ink truncate">${esc(st.nickname || '-')}</b>
                      <span class="text-muted">${esc(c.className || '')}</span>
                      ${houseBadge}
                    </div>
                    <p class="text-[11px] text-muted truncate">${esc(st.fullNameNoTitle || st.fullName || '')}</p>
                    <p class="text-rose-700 font-semibold mt-0.5">${esc(c.callReason || c.note || c.symptoms || 'เรียกพบพยาบาล')}${weightVal ? ` · นน. ${esc(weightVal)} กก.` : ''}</p>
                  </div>
                </div>
                <button type="button" onclick="window.ROLE_NURSE.openCaseSheet('${esc(c.id)}')" class="shrink-0 h-8 px-3 rounded-xl bg-[#203A3C] text-white font-semibold">เปิดเคส</button>
              </div>
            `;
          }).join('') || '<p class="text-center text-muted py-4">ยังไม่มีคิวเรียกตัววันนี้</p>'}
        </section>

        ${flagged.length ? `
          <section class="soft-card p-4 space-y-2.5">
            <h3 class="font-bold text-sm text-ink tnums">พบอาการหรือไข้จากรายงานเช้า (${flagged.length})</h3>
            ${flagged.map(st => {
              const dayCase = this.cases.find(c => c.studentId === st.id);
              const alreadyCalled = Boolean(dayCase?.calledToInfirmary || dayCase?.manualCall);
              return `
                <div class="p-3 rounded-2xl bg-[#F2F7FD] flex items-center justify-between gap-2">
                  <div class="flex items-center gap-2.5 min-w-0">
                    ${avatarHTML(st, 'sm')}
                    <div class="min-w-0">
                      <b class="text-sm text-ink truncate">${esc(st.nickname)}</b> <span class="text-muted">${esc(st.className)} · ${esc(st.dormShort || '')}</span>
                      <p class="text-[11px] text-muted truncate">${esc(st.fullNameNoTitle)}</p>
                      <p class="text-rose-700 font-semibold mt-0.5">${dayCase?.temp ? `${esc(dayCase.temp)}°C ` : ''}${esc(dayCase?.note || dayCase?.continuousCare || '')}</p>
                    </div>
                  </div>
                  <button type="button" onclick="window.ROLE_NURSE.toggleCallStudent('${esc(st.id)}')" class="shrink-0 h-8 px-3 rounded-xl font-semibold ${alreadyCalled ? 'bg-[#EBF1F6] text-[#3F8897]' : 'bg-[#203A3C] text-white'}">${alreadyCalled ? 'เรียกแล้ว ✓' : 'เรียกตัว'}</button>
                </div>
              `;
            }).join('')}
          </section>
        ` : ''}
      </div>
    `;
  },

  async openManualCallSheet() {
    await this.ensureAllStudentsLoaded();
    this.customCallDraft = { studentId: this.allStudentsIndex[0]?.id || '', reason: '' };
    this.renderManualCallSheet();
  },

  renderManualCallSheet() {
    const d = this.customCallDraft;
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <h3 class="font-bold text-base text-ink">เพิ่มคิวเรียกมาเรือนพยาบาล</h3>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3 text-xs">
        <div>
          <label class="text-muted block mb-1">นักเรียน</label>
          <select onchange="window.ROLE_NURSE.customCallDraft.studentId=this.value;" class="w-full h-11 bg-[#EBF1F6] rounded-2xl px-3 text-sm text-ink outline-none">
            ${this.allStudentsIndex.map(st => `<option value="${esc(st.id)}" ${d.studentId===st.id?'selected':''}>${esc(st.nickname)} · ${esc(st.fullNameNoTitle)} (${esc(st.className)})</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="text-muted block mb-1">เหตุผลที่เรียก</label>
          <input type="text" value="${esc(d.reason)}" oninput="window.ROLE_NURSE.customCallDraft.reason=this.value;" placeholder="เช่น วัดไข้ซ้ำ ทำแผล..." class="w-full h-10 bg-[#EBF1F6] rounded-2xl px-3.5 text-sm text-ink outline-none" />
        </div>
      </div>
      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb">
        <button type="button" onclick="window.ROLE_NURSE.confirmManualCall()" class="w-full h-11 rounded-2xl bg-[#203A3C] text-white font-bold text-sm">เพิ่มเข้าคิวเรียกตัว</button>
      </div>
    `, false);
  },

  async confirmManualCall() {
    const d = this.customCallDraft;
    const st = this.findStudentById(d.studentId);
    if (!st) return;
    const existing = this.cases.find(c => c.studentId === st.id);
    if (existing) {
      await updateDoc(doc(FB.db, 'infirmaryCases', existing.id), {
        calledToInfirmary: true,
        manualCall: true,
        callReason: d.reason.trim() || existing.note || 'เรียกพบพยาบาล'
      });
    } else {
      await addDoc(collection(FB.db, 'infirmaryCases'), {
        date: this.dateISO,
        time: nowHHMM(),
        studentId: st.id,
        dormId: st.dormId || 'chai1',
        className: st.className || '',
        studentNameNoTitle: st.fullNameNoTitle || '',
        studentName: st.fullName || st.fullNameNoTitle || '',
        nickname: st.nickname || '',
        weight: st.weight || '',
        status: 'รอตรวจ',
        calledToInfirmary: true,
        manualCall: true,
        callReason: d.reason.trim() || 'เรียกพบพยาบาล',
        createdAt: serverTimestamp()
      });
    }
    this.app.closeSheet(true);
    this.app.toast(`เพิ่ม ${st.nickname} เข้าคิวเรียกตัวแล้วค่ะ`, 'success');
  },

  async toggleCallStudent(sid) {
    const st = this.findStudentById(sid);
    if (!st) return;
    const existing = this.cases.find(c => c.studentId === sid);
    if (existing) {
      const nextCall = !(existing.calledToInfirmary || existing.manualCall);
      await updateDoc(doc(FB.db, 'infirmaryCases', existing.id), {
        calledToInfirmary: nextCall,
        manualCall: nextCall,
        callReason: existing.note || existing.continuousCare || 'เรียกพบพยาบาล'
      });
    } else {
      await addDoc(collection(FB.db, 'infirmaryCases'), {
        date: this.dateISO,
        time: nowHHMM(),
        studentId: st.id,
        dormId: st.dormId || 'chai1',
        className: st.className || '',
        studentNameNoTitle: st.fullNameNoTitle || '',
        studentName: st.fullName || st.fullNameNoTitle || '',
        nickname: st.nickname || '',
        weight: st.weight || '',
        status: 'รอตรวจ',
        calledToInfirmary: true,
        manualCall: true,
        callReason: 'คัดกรองเช้า',
        createdAt: serverTimestamp()
      });
    }
  },

  /* ========================================================================
   * แท็บ 3: เฝ้าระวังโรค
   * ======================================================================== */
  renderPathogenTab(root) {
    const q = (this.pathogenSearch || '').trim().toLowerCase();
    const diseases = [...new Set(['ทั้งหมด', ...ATK_DISEASES, ...this.pathogenLogs.flatMap(p => p.diseases || (p.pathogen ? [p.pathogen] : []))])];
    const filtered = this.pathogenLogs.filter(p => {
      const disList = p.diseases || (p.pathogen ? [p.pathogen] : []);
      if (this.pathogenDiseaseFilter !== 'ทั้งหมด' && !disList.includes(this.pathogenDiseaseFilter)) return false;
      if (q && !`${p.studentName || ''} ${p.className || ''} ${disList.join(' ')} ${p.source || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const outLimit = Number(this.app.getCfg().outbreakCount) || 2;
    const winDays = Number(this.app.getCfg().outbreakWindowDays) || 7;
    const clusters = [];
    const byKey = {};
    this.pathogenLogs.forEach(p => {
      const disList = p.diseases || (p.pathogen ? [p.pathogen] : []);
      const loc = p.className || (p.dormId ? getDorm(p.dormId).short : '');
      disList.forEach(dis => {
        const k = `${loc}__${dis}`;
        if (!byKey[k]) byKey[k] = { loc, dis, items: [] };
        byKey[k].items.push(p);
      });
    });
    Object.values(byKey).forEach(grp => {
      if (grp.items.length >= outLimit) clusters.push(grp);
    });

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        ${clusters.length ? `
          <section class="soft-card p-4 bg-rose-50/85 space-y-2 text-rose-950">
            <p class="font-bold text-sm text-rose-800 tnums">เฝ้าระวังการระบาด (${clusters.length} จุด · เกณฑ์ ${outLimit} คน / ${winDays} วัน)</p>
            ${clusters.map(cl => `
              <div class="bg-white/90 rounded-2xl p-3 space-y-0.5">
                <p class="font-bold text-rose-900">${esc(cl.loc || '-')} · ${esc(cl.dis)} (${cl.items.length} คน)</p>
                ${cl.items.slice(0, 5).map(it => `<p class="text-[11px] text-ink">• ${esc(it.studentName || '-')} (${formatThaiDate(it.date)})</p>`).join('')}
              </div>
            `).join('')}
          </section>
        ` : ''}

        <button type="button" onclick="window.ROLE_NURSE.openPathogenAddSheet()" class="w-full h-11 rounded-2xl bg-[#203A3C] text-white font-bold text-xs flex items-center justify-center gap-1.5">
          <i data-lucide="plus" class="w-4 h-4"></i> <span>บันทึกผลตรวจ ATK พบเชื้อ</span>
        </button>

        <div class="space-y-2">
          <div class="flex items-center gap-2">
            <div class="relative flex-1">
              <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2"></i>
              <input type="text" value="${esc(this.pathogenSearch)}" oninput="window.ROLE_NURSE.pathogenSearch=this.value;window.APP.render();" placeholder="ค้นหาชื่อ ห้อง หรือโรค..." class="w-full h-10 bg-white rounded-2xl pl-9 pr-3 text-xs text-ink outline-none shadow-2xs" />
            </div>
            <button type="button" onclick="window.ROLE_NURSE.pathogenGroupByDisease=!window.ROLE_NURSE.pathogenGroupByDisease;window.APP.render();" class="shrink-0 h-10 px-3 rounded-2xl bg-white text-ink font-semibold shadow-2xs">
              ${this.pathogenGroupByDisease ? 'เรียงตามวัน' : 'จัดกลุ่มโรค'}
            </button>
          </div>

          <div class="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            ${diseases.map(dis => {
              const on = this.pathogenDiseaseFilter === dis;
              return `<button type="button" onclick="window.ROLE_NURSE.pathogenDiseaseFilter='${esc(dis)}';window.APP.render();" class="shrink-0 h-8 px-3 rounded-full text-[11px] font-bold transition ${on ? 'bg-[#203A3C] text-white' : 'bg-white text-ink shadow-2xs'}">${esc(dis)}</button>`;
            }).join('')}
          </div>
        </div>

        <section class="soft-card p-4 space-y-2.5">
          ${this.pathogenGroupByDisease ? this.renderPathogenGroupedHTML(filtered) : this.renderPathogenFlatHTML(filtered)}
        </section>
      </div>
    `;
  },

  renderPathogenFlatHTML(list) {
    if (!list.length) return '<p class="text-center text-muted py-4">ไม่พบรายการตรวจพบเชื้อ</p>';
    return list.map(p => {
      const disList = p.diseases || (p.pathogen ? [p.pathogen] : []);
      return `
        <div class="p-3 rounded-2xl bg-[#F2F7FD] flex items-center justify-between gap-2">
          <div class="min-w-0">
            <p class="font-bold text-sm text-ink truncate">${esc(p.studentName || '-')} <span class="font-normal text-xs text-muted">${esc(p.className || '')}</span></p>
            <p class="text-[11px] text-muted">${formatThaiDate(p.date)} · ${esc(p.source || 'เรือนพยาบาล')}</p>
          </div>
          <div class="flex flex-wrap gap-1 shrink-0">
            ${disList.map(d => `<span class="px-2.5 py-1 rounded-full bg-rose-100 text-rose-800 text-[11px] font-bold">${esc(d)}</span>`).join('')}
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
          <div class="p-2.5 rounded-2xl bg-[#F2F7FD] flex items-center justify-between gap-2">
            <span class="font-semibold text-ink truncate">${esc(it.studentName || '-')} (${esc(it.className || '-')})</span>
            <span class="text-[11px] text-muted shrink-0">${formatThaiDate(it.date)}</span>
          </div>
        `).join('')}
      </div>
    `).join('');
  },

  async openPathogenAddSheet() {
    await this.ensureAllStudentsLoaded();
    this._pathogenForm = {
      studentId: this.allStudentsIndex[0]?.id || '',
      date: this.dateISO,
      diseases: [ATK_DISEASES[0]],
      source: 'เรือนพยาบาล'
    };
    this.renderPathogenAddSheet();
  },

  renderPathogenAddSheet() {
    const f = this._pathogenForm;
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <h3 class="font-bold text-base text-ink">บันทึกผลตรวจ ATK พบเชื้อ</h3>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3 text-xs">
        <div>
          <label class="text-muted block mb-1">นักเรียน</label>
          <select onchange="window.ROLE_NURSE._pathogenForm.studentId=this.value;" class="w-full h-11 bg-[#EBF1F6] rounded-2xl px-3 text-sm text-ink outline-none">
            ${this.allStudentsIndex.map(st => `<option value="${esc(st.id)}" ${f.studentId===st.id?'selected':''}>${esc(st.nickname)} · ${esc(st.fullNameNoTitle)} (${esc(st.className)})</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="text-muted block mb-1">วันที่ตรวจ</label>
          <input type="date" value="${esc(f.date)}" onchange="window.ROLE_NURSE._pathogenForm.date=this.value;" class="w-full h-10 bg-[#EBF1F6] rounded-2xl px-3 text-sm text-ink outline-none" />
        </div>
        <div class="space-y-1.5">
          <label class="text-muted block">โรคที่พบ</label>
          <div class="grid grid-cols-2 gap-1.5">
            ${ATK_DISEASES.map(dis => {
              const on = f.diseases.includes(dis);
              return `<button type="button" onclick="window.ROLE_NURSE.togglePathogenFormDis('${dis}')" class="h-10 rounded-xl font-bold ${on ? 'bg-rose-600 text-white' : 'bg-[#EBF1F6] text-ink'}">${on ? '✓ ' : ''}${dis}</button>`;
            }).join('')}
          </div>
        </div>
      </div>
      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb">
        <button type="button" onclick="window.ROLE_NURSE.savePathogenForm()" class="w-full h-11 rounded-2xl bg-[#203A3C] text-white font-bold text-sm">บันทึก</button>
      </div>
    `, false);
  },

  togglePathogenFormDis(dis) {
    const arr = this._pathogenForm.diseases;
    const i = arr.indexOf(dis);
    if (i === -1) arr.push(dis);
    else if (arr.length > 1) arr.splice(i, 1);
    this.renderPathogenAddSheet();
  },

  async savePathogenForm() {
    const f = this._pathogenForm;
    const st = this.findStudentById(f.studentId);
    if (!st) return;
    await FB.addCollectionDoc('pathogenLogs', {
      date: f.date || this.dateISO,
      studentId: st.id,
      studentName: `${st.nickname} · ${st.fullNameNoTitle} (${st.className})`,
      dormId: st.dormId || '',
      className: st.className || '',
      diseases: [...f.diseases],
      pathogen: f.diseases.join(', '),
      source: f.source || 'เรือนพยาบาล'
    });
    this.app.closeSheet(true);
    this.app.toast('บันทึกผลตรวจ ATK เรียบร้อยแล้วค่ะ', 'success');
  },

  /* ========================================================================
   * แท็บ 4: ประวัติรายบุคคล
   * ======================================================================== */
  renderHistoryTab(root) {
    const q = (this.historySearch || '').trim().toLowerCase();
    const list = this.allStudentsIndex.filter(st =>
      !q || `${st.nickname} ${st.fullNameNoTitle} ${st.className} ${st.dormShort || ''}`.toLowerCase().includes(q)
    ).slice(0, 20);
    const sel = this.findStudentById(this.historySelectedSid);

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        <section class="soft-card p-4 space-y-2.5">
          <h2 class="font-bold text-sm text-ink">ค้นหาประวัติการเจ็บป่วยรายบุคคล</h2>
          <div class="relative">
            <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2"></i>
            <input type="text" value="${esc(this.historySearch)}" oninput="window.ROLE_NURSE.historySearch=this.value;window.APP.render();" placeholder="พิมพ์ชื่อเล่น ชื่อจริง หรือห้อง..." class="w-full h-10 bg-[#EBF1F6] rounded-2xl pl-9 pr-3 text-xs text-ink outline-none" />
          </div>
          <div class="max-h-48 overflow-y-auto divide-y divide-line/60">
            ${list.map(st => {
              const on = st.id === this.historySelectedSid;
              return `
                <button type="button" onclick="window.ROLE_NURSE.openStudentHistoryById('${esc(st.id)}')" class="w-full py-2.5 px-2 flex items-center justify-between gap-2 text-left rounded-xl ${on ? 'bg-[#E6F1F4]' : 'hover:bg-[#F2F7FD]'}">
                  <div class="flex items-center gap-2.5 min-w-0">
                    ${avatarHTML(st, 'sm')}
                    <div class="min-w-0">
                      <p class="font-bold text-ink truncate">${esc(st.nickname)} <span class="font-normal text-muted">${esc(st.className)}</span></p>
                      <p class="text-[11px] text-muted truncate">${esc(st.fullNameNoTitle)}</p>
                    </div>
                  </div>
                  <i data-lucide="chevron-right" class="w-4 h-4 text-muted shrink-0"></i>
                </button>
              `;
            }).join('')}
          </div>
        </section>

        ${sel ? `
          <section class="soft-card p-4 space-y-3">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2.5 min-w-0">
                ${avatarHTML(sel, 'sm')}
                <div class="min-w-0">
                  <h3 class="font-bold text-sm text-ink truncate">${esc(sel.nickname)} · ${esc(sel.fullNameNoTitle)}</h3>
                  <p class="text-[11px] text-muted tnums">${esc(sel.className)}${sel.dormShort ? ` · หอ${esc(sel.dormShort)}` : ''}${sel.weight ? ` · นน. ${sel.weight} กก.` : ''}</p>
                </div>
              </div>
              <button type="button" onclick="window.ROLE_NURSE.openEmergencyById('${esc(sel.id)}')" class="shrink-0 h-8 px-3 rounded-xl bg-rose-50 text-rose-800 font-bold">การ์ดฉุกเฉิน</button>
            </div>

            ${this.historyLoading ? '<p class="text-center text-muted py-4">กำลังโหลดประวัติ...</p>' : `
              <div class="space-y-2">
                ${this.historyRowsCache.map(r => `
                  <div class="p-3 rounded-2xl bg-[#F2F7FD] space-y-0.5">
                    <div class="flex items-center justify-between gap-2">
                      <b class="text-ink tnums">${formatThaiDate(r.date)} ${r.time ? `· ${esc(r.time)} น.` : ''}</b>
                      <span class="px-2 py-0.5 rounded-full bg-white text-[10.5px] font-semibold text-ink">${esc(r.status || '-')}</span>
                    </div>
                    ${r.symptoms ? `<p class="font-semibold text-ink">${esc(r.symptoms)}</p>` : ''}
                    ${r.service ? `<p class="text-muted">การดูแล: ${esc(r.service)}</p>` : ''}
                    ${r.hospital ? `<p class="text-rose-700 font-semibold">ส่งต่อ รพ.: ${esc(r.hospital)}</p>` : ''}
                  </div>
                `).join('') || '<p class="text-center text-muted py-4">ไม่พบประวัติย้อนหลัง</p>'}
              </div>
            `}
          </section>
        ` : ''}
      </div>
    `;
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
   * แท็บ 5: สถิติและยา (SAR + ระยะเวลาดูแลเคส + Peak Hours + กินยา/นอน)
   * ======================================================================== */
  getStatsMonthKey() {
    const yCE = (Number(this.statsYearBE) || 2569) - 543;
    const mStr = String((Number(this.statsMonthIdx) || 0) + 1).padStart(2, '0');
    return `${yCE}-${mStr}`;
  },

  getStatsRangeISO() {
    const yCE = (Number(this.statsYearBE) || 2569) - 543;
    if (this.statsGranularity === 'month') {
      const mk = this.getStatsMonthKey();
      const [yy, mm] = mk.split('-').map(Number);
      const lastDay = new Date(yy, mm, 0).getDate();
      return { start: `${mk}-01`, end: `${mk}-${String(lastDay).padStart(2, '0')}`, label: `${THAI_MONTHS_FULL[mm - 1]} ${this.statsYearBE}` };
    }
    if (this.statsGranularity === 'term') {
      if (this.statsTerm === '1') {
        return { start: `${yCE}-05-01`, end: `${yCE}-10-15`, label: `ภาคเรียนที่ 1 · ${this.statsYearBE}` };
      }
      return { start: `${yCE}-11-01`, end: `${yCE + 1}-03-31`, label: `ภาคเรียนที่ 2 · ${this.statsYearBE}` };
    }
    return { start: `${yCE}-01-01`, end: `${yCE}-12-31`, label: `ปีการศึกษา ${this.statsYearBE}` };
  },

  async loadStatsForCurrentPeriod() {
    const mk = this.getStatsMonthKey();
    this.monthlyStatsMonthKey = mk;
    try {
      this.monthlyStatsDoc = await FB.getDocOnce(['infirmaryMonthlyStats', mk]).catch(() => null);
    } catch (_) {
      this.monthlyStatsDoc = null;
    }

    if (!this._allMonthlyStatsLoaded && this.statsGranularity !== 'month') {
      try {
        const snap = await getDocs(collection(FB.db, 'infirmaryMonthlyStats'));
        this.allMonthlyStatsList = snap.docs.map(d => ({ id: d.id, ...(d.data() || {}) }));
        this._allMonthlyStatsLoaded = true;
      } catch (_) {
        this.allMonthlyStatsList = [];
      }
    }

    if (this.tab === 'stats') {
      this.app.render();
      if (this.statsSubTab === 'sar') this.renderSarCharts();
      else this.loadMedsAndSleepStats();
    }
  },

  async loadMedsAndSleepStats() {
    if (this._medsWeekLoaded === this.dateISO) return;
    this._medsWeekLoaded = this.dateISO;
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

  computeCaseDurations(casesList) {
    const toMin = (hhmm) => {
      if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return null;
      const [h, m] = hhmm.split(':').map(Number);
      return h * 60 + m;
    };
    const buckets = {
      roundTrip: [],
      stayIn: [],
      referral: [],
      afterHours: []
    };
    let totalMinAll = 0, totalMinOffHours = 0;

    casesList.forEach(c => {
      const sM = toMin(c.time);
      const eM = toMin(c.closedTime);
      let dur = null;
      if (sM !== null && eM !== null) {
        const diff = eM >= sM ? (eM - sM) : (1440 - sM + eM);
        if (diff > 0 && diff <= 1440) {
          dur = diff;
          totalMinAll += diff;
          const isOff = (c.time < '08:00' || c.time >= '16:30' || isWeekendISO(c.date || this.dateISO));
          if (isOff) totalMinOffHours += diff;
        }
      }
      const care = Array.isArray(c.careActions) ? c.careActions : [];
      if (dur !== null) {
        if (c.status === 'รอส่งต่อ รพ.' || care.some(x => x.startsWith('ส่งต่อโรงพยาบาล'))) buckets.referral.push(dur);
        else if (c.status === 'พักสังเกตอาการ' || care.includes('นอนเรือนพยาบาล')) buckets.stayIn.push(dur);
        else if (care.includes('ไป-กลับเรือนพยาบาล') || CLOSED_STATUSES.includes(c.status)) buckets.roundTrip.push(dur);
        if (c.time < '08:00' || c.time >= '16:30' || isWeekendISO(c.date || this.dateISO)) buckets.afterHours.push(dur);
      }
    });

    const fmtAvg = (arr) => {
      if (!arr.length) return '-';
      const avg = Math.round(arr.reduce((a, b) => a + b, 0) / arr.length);
      if (avg < 60) return `${avg} น.`;
      const h = Math.floor(avg / 60), m = avg % 60;
      return m ? `${h} ชม. ${m} น.` : `${h} ชม.`;
    };
    const fmtHours = (mins) => `${(mins / 60).toFixed(1)} ชม.`;

    return {
      totalHours: fmtHours(totalMinAll),
      offHours: fmtHours(totalMinOffHours),
      inHours: fmtHours(Math.max(0, totalMinAll - totalMinOffHours)),
      avgRoundTrip: fmtAvg(buckets.roundTrip),
      avgStayIn: fmtAvg(buckets.stayIn),
      avgReferral: fmtAvg(buckets.referral),
      avgAfterHours: fmtAvg(buckets.afterHours)
    };
  },

  renderStatsTab(root) {
    const range = this.getStatsRangeISO();
    const symMaster = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;
    const isMonth = this.statsGranularity === 'month';
    const statDoc = isMonth ? this.monthlyStatsDoc : null;

    const workVisits = statDoc?.workdayVisits ?? this.cases.length;
    const holVisits = statDoc?.holidayVisits ?? 0;
    const workDays = Math.max(1, statDoc?.workdaysCount ?? (isWeekendISO(this.dateISO) ? 1 : 1));
    const holDays = Math.max(1, statDoc?.holidaysCount ?? (isWeekendISO(this.dateISO) ? 1 : 0));
    const avgWorkOpen = (workVisits / workDays).toFixed(2);
    const avgHolOpen = statDoc?.holidaysCount ? (holVisits / holDays).toFixed(2) : '0.00';

    const topDay = statDoc?.peakDay || (this.cases.length ? `${formatThaiDate(this.dateISO)} (${this.cases.length} ครั้ง)` : '-');
    const topStu = statDoc?.topStudent || (this.cases[0] ? `${this.cases[0].nickname || this.cases[0].studentNameNoTitle} (${this.cases[0].className || '-'})` : '-');
    const durStats = this.computeCaseDurations(this.cases);

    const peakSlots = [
      { lbl: 'เช้า', sub: '06-09', cnt: this.cases.filter(c => c.time && c.time < '09:00').length },
      { lbl: 'สาย', sub: '09-12', cnt: this.cases.filter(c => c.time && c.time >= '09:00' && c.time < '12:00').length },
      { lbl: 'เที่ยง', sub: '12-14', cnt: this.cases.filter(c => c.time && c.time >= '12:00' && c.time < '14:00').length },
      { lbl: 'บ่าย', sub: '14-17', cnt: this.cases.filter(c => c.time && c.time >= '14:00' && c.time < '17:00').length },
      { lbl: 'นอกเวลา', sub: '17+', cnt: this.cases.filter(c => c.time && c.time >= '17:00').length }
    ];
    const maxPeak = Math.max(1, ...peakSlots.map(p => p.cnt));

    const symCounts = {};
    this.cases.forEach(c => {
      parseKnownMultiSelect(c.symptoms, symMaster).forEach(s => { symCounts[s] = (symCounts[s] || 0) + 1; });
    });
    const topSymRows = Object.entries(symCounts).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const maxSymCnt = Math.max(1, ...topSymRows.map(x => x[1]));

    const careCounts = {
      roundTrip: this.cases.filter(c => (c.careActions || []).includes('ไป-กลับเรือนพยาบาล')).length,
      nightDorm: this.cases.filter(c => (c.careActions || []).includes('ดูอาการที่เรือนนอน (วันหยุด, ยามวิกาล)')).length,
      stayIn: this.cases.filter(c => (c.careActions || []).includes('นอนเรือนพยาบาล')).length,
      sendHome: this.cases.filter(c => (c.careActions || []).includes('ส่งกลับบ้าน')).length,
      referHosp: this.cases.filter(c => c.status === 'รอส่งต่อ รพ.' || (c.careActions || []).some(x => x.startsWith('ส่งต่อโรงพยาบาล'))).length
    };

    const pathogenItems = this.pathogenLogs.filter(p => (p.date || '') >= range.start && (p.date || '') <= range.end);

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        <div class="bg-[#EBF1F6] p-1 rounded-2xl grid grid-cols-2 gap-1">
          <button type="button" onclick="window.ROLE_NURSE.statsSubTab='sar';window.APP.render();window.ROLE_NURSE.renderSarCharts();" class="py-2 rounded-xl font-bold transition ${this.statsSubTab==='sar'?'bg-white text-ink shadow-2xs':'text-muted'}">สถิติ & SAR</button>
          <button type="button" onclick="window.ROLE_NURSE.statsSubTab='meds';window.ROLE_NURSE.loadMedsAndSleepStats();window.APP.render();" class="py-2 rounded-xl font-bold transition ${this.statsSubTab==='meds'?'bg-white text-ink shadow-2xs':'text-muted'}">การกินยาและนอน</button>
        </div>

        ${this.statsSubTab === 'meds' ? this.renderMedsAndSleepSubTabHTML() : `
          <!-- แถบเลือกช่วงเวลา + ปุ่ม Excel -->
          <section class="soft-card p-3.5 space-y-2.5">
            <div class="bg-[#EBF1F6] p-1 rounded-2xl grid grid-cols-3 gap-1">
              ${[['month','รายเดือน'],['term','รายภาคเรียน'],['year','รายปีการศึกษา']].map(([gk, glbl]) => {
                const on = this.statsGranularity === gk;
                return `<button type="button" onclick="window.ROLE_NURSE.statsGranularity='${gk}';window.ROLE_NURSE.loadStatsForCurrentPeriod();" class="py-1.5 rounded-xl font-bold transition ${on ? 'bg-white text-ink shadow-2xs' : 'text-muted'}">${glbl}</button>`;
              }).join('')}
            </div>

            <div class="flex items-center gap-2">
              ${this.statsGranularity === 'month' ? `
                <select onchange="window.ROLE_NURSE.statsMonthIdx=Number(this.value);window.ROLE_NURSE.loadStatsForCurrentPeriod();" class="flex-1 h-9 bg-[#EBF1F6] rounded-xl px-2.5 font-semibold text-ink outline-none">
                  ${THAI_MONTHS_FULL.map((mn, idx) => `<option value="${idx}" ${this.statsMonthIdx===idx?'selected':''}>${mn}</option>`).join('')}
                </select>
                <input type="number" value="${this.statsYearBE}" onchange="window.ROLE_NURSE.statsYearBE=Number(this.value)||2569;window.ROLE_NURSE.loadStatsForCurrentPeriod();" class="w-24 h-9 bg-[#EBF1F6] rounded-xl px-2.5 font-semibold text-ink outline-none tnums" />
              ` : this.statsGranularity === 'term' ? `
                <select onchange="window.ROLE_NURSE.statsTerm=this.value;window.ROLE_NURSE.loadStatsForCurrentPeriod();" class="flex-1 h-9 bg-[#EBF1F6] rounded-xl px-2.5 font-semibold text-ink outline-none">
                  <option value="1" ${this.statsTerm==='1'?'selected':''}>ภาคเรียนที่ 1</option>
                  <option value="2" ${this.statsTerm==='2'?'selected':''}>ภาคเรียนที่ 2</option>
                </select>
                <input type="number" value="${this.statsYearBE}" onchange="window.ROLE_NURSE.statsYearBE=Number(this.value)||2569;window.ROLE_NURSE.loadStatsForCurrentPeriod();" class="w-24 h-9 bg-[#EBF1F6] rounded-xl px-2.5 font-semibold text-ink outline-none tnums" />
              ` : `
                <input type="number" value="${this.statsYearBE}" onchange="window.ROLE_NURSE.statsYearBE=Number(this.value)||2569;window.ROLE_NURSE.loadStatsForCurrentPeriod();" class="flex-1 h-9 bg-[#EBF1F6] rounded-xl px-3 font-semibold text-ink outline-none tnums" />
              `}
              <button type="button" onclick="window.ROLE_NURSE.exportNurseExcel()" class="shrink-0 h-9 px-3.5 rounded-xl bg-[#203A3C] text-white font-bold text-xs flex items-center gap-1">
                <i data-lucide="file-spreadsheet" class="w-3.5 h-3.5"></i> <span>Excel</span>
              </button>
            </div>
          </section>

          <!-- การ์ดผู้ใช้บริการ วันทำการ vs วันหยุด -->
          <div class="grid grid-cols-2 gap-2.5 tnums">
            <div class="soft-card p-4 bg-white">
              <p class="text-[11.5px] text-muted">ผู้ใช้บริการ (วันทำการ)</p>
              <p class="font-bold text-2xl text-[#3F8897] mt-1">${workVisits} <span class="text-xs font-normal text-muted">ครั้ง</span></p>
            </div>
            <div class="soft-card p-4 bg-white">
              <p class="text-[11.5px] text-muted">ผู้ใช้บริการ (วันหยุด)</p>
              <p class="font-bold text-2xl text-[#C86A2B] mt-1">${holVisits} <span class="text-xs font-normal text-muted">ครั้ง</span></p>
            </div>
            <div class="soft-card p-4 bg-white">
              <p class="text-[11.5px] text-muted">เฉลี่ยวันทำการ (ที่เปิด)</p>
              <p class="font-bold text-xl text-[#3F8897] mt-1">${avgWorkOpen} <span class="text-xs font-normal text-muted">ครั้ง/วัน</span></p>
            </div>
            <div class="soft-card p-4 bg-white">
              <p class="text-[11.5px] text-muted">เฉลี่ยวันหยุด (ที่เปิด)</p>
              <p class="font-bold text-xl text-[#C86A2B] mt-1">${avgHolOpen} <span class="text-xs font-normal text-muted">ครั้ง/วัน</span></p>
            </div>
          </div>

          <!-- สถิติวันทำการ & วันหยุด + วัน/นักเรียนใช้บริการมากสุด -->
          <section class="soft-card p-4 space-y-2.5 tnums">
            <h3 class="font-bold text-sm text-ink">สถิติวันทำการ (จันทร์–ศุกร์)</h3>
            <div class="flex justify-between"><span class="text-muted">คนทั้งหมด</span><b class="text-ink">${statDoc?.workdayUniqueStudents ?? this.cases.length} คน</b></div>
            <div class="flex justify-between"><span class="text-muted">เฉลี่ยรวมทุกวัน</span><b class="text-ink">${(workVisits / Math.max(1, statDoc?.totalMonthDays || 30)).toFixed(2)} ครั้ง/วัน</b></div>
            <p class="text-[#3F8897] font-semibold pt-1">มากสุด: ${esc(topDay)}</p>
          </section>

          <section class="soft-card p-4 bg-amber-50/55 space-y-2.5 tnums">
            <h3 class="font-bold text-sm text-ink">สถิติวันหยุด (เสาร์–อาทิตย์ / วันหยุด)</h3>
            <div class="flex justify-between"><span class="text-muted">คนทั้งหมด</span><b class="text-ink">${statDoc?.holidayUniqueStudents ?? 0} คน</b></div>
            <div class="flex justify-between"><span class="text-muted">เฉลี่ยรวมทุกวัน</span><b class="text-ink">${avgHolOpen} ครั้ง/วัน</b></div>
            <p class="text-[#C86A2B] font-semibold pt-1">นักเรียนใช้บริการมากสุด: ${esc(topStu)}</p>
          </section>

          <!-- สรุปโรคระบาด -->
          <section class="soft-card p-4 bg-rose-50/55 space-y-2">
            <h3 class="font-bold text-sm text-rose-900">สรุปโรคระบาด / โรคติดต่อเฝ้าระวัง</h3>
            ${pathogenItems.length ? `
              <div class="flex flex-wrap gap-1.5">
                ${Object.entries(pathogenItems.reduce((acc, p) => {
                  const arr = p.diseases || (p.pathogen ? [p.pathogen] : []);
                  arr.forEach(d => { acc[d] = (acc[d] || 0) + 1; });
                  return acc;
                }, {})).map(([k, v]) => `<span class="px-3 py-1 rounded-full bg-white text-rose-800 font-bold text-xs tnums">${esc(k)}: ${v} ราย</span>`).join('')}
              </div>
            ` : '<p class="text-muted">ไม่พบรายงานโรคระบาด/โรคติดต่อในช่วงเวลานี้</p>'}
          </section>

          <!-- กราฟรายหอนอน -->
          <section class="soft-card p-4 space-y-2">
            <h3 class="font-bold text-sm text-ink">รายหอนอน</h3>
            <div class="h-48"><canvas id="nurseDormChart"></canvas></div>
          </section>

          <!-- กราฟรายวัน (จำแนกตามหอ) -->
          <section class="soft-card p-4 space-y-2">
            <h3 class="font-bold text-sm text-ink">รายวัน (จำแนกตามหอ)</h3>
            <div class="h-52"><canvas id="nurseDailyChart"></canvas></div>
          </section>

          <!-- ข้อมูลการดูแลและส่งต่อ -->
          <section class="soft-card p-4 space-y-2.5 tnums">
            <h3 class="font-bold text-sm text-ink">ข้อมูลการดูแลและส่งต่อ</h3>
            <div class="grid grid-cols-2 gap-2">
              <div class="p-3 rounded-2xl bg-[#F2F7FD] flex items-center justify-between"><span class="text-ink">ไป-กลับเรือนพยบ.</span><b class="text-sm text-[#3F8897]">${careCounts.roundTrip}</b></div>
              <div class="p-3 rounded-2xl bg-amber-50/70 flex items-center justify-between"><span class="text-ink">ดูแลที่เรือนนอน</span><b class="text-sm text-[#C86A2B]">${careCounts.nightDorm}</b></div>
              <div class="p-3 rounded-2xl bg-[#F2F7FD] flex items-center justify-between"><span class="text-ink">นอน/พักสังเกต</span><b class="text-sm text-ink">${careCounts.stayIn}</b></div>
              <div class="p-3 rounded-2xl bg-[#EDE6FA]/60 flex items-center justify-between"><span class="text-ink">ส่งกลับบ้าน</span><b class="text-sm text-[#5B21B6]">${careCounts.sendHome}</b></div>
            </div>
            <div class="p-3 rounded-2xl bg-rose-50/75 flex items-center justify-between text-rose-900 font-semibold">
              <span>ส่งต่อโรงพยาบาล</span><b class="text-sm tnums">${careCounts.referHosp} ครั้ง</b>
            </div>
          </section>

          <!-- ระยะเวลาดูแลเคส -->
          <section class="soft-card p-4 space-y-2.5 tnums">
            <div class="flex items-center justify-between">
              <h3 class="font-bold text-sm text-ink">ระยะเวลาดูแลเคส</h3>
              <span class="text-xs font-bold text-[#3F8897]">รวม ${durStats.totalHours}</span>
            </div>
            <div class="grid grid-cols-2 gap-2">
              <div class="p-2.5 rounded-2xl bg-[#F2F7FD]"><span class="text-[11px] text-muted block">ไป-กลับเฉลี่ย</span><b class="text-sm text-ink">${durStats.avgRoundTrip}</b></div>
              <div class="p-2.5 rounded-2xl bg-[#F2F7FD]"><span class="text-[11px] text-muted block">นอนสังเกตเฉลี่ย</span><b class="text-sm text-ink">${durStats.avgStayIn}</b></div>
              <div class="p-2.5 rounded-2xl bg-[#F2F7FD]"><span class="text-[11px] text-muted block">ส่งต่อ รพ. เฉลี่ย</span><b class="text-sm text-ink">${durStats.avgReferral}</b></div>
              <div class="p-2.5 rounded-2xl bg-[#F2F7FD]"><span class="text-[11px] text-muted block">นอกเวลาเฉลี่ย</span><b class="text-sm text-ink">${durStats.avgAfterHours}</b></div>
            </div>
            <p class="text-[11px] text-muted">ในเวลาราชการ ${durStats.inHours} · นอกเวลาราชการ ${durStats.offHours}</p>
          </section>

          <!-- ช่วงเวลาที่เคสหนาแน่น -->
          <section class="soft-card p-4 space-y-2.5 tnums">
            <h3 class="font-bold text-sm text-ink">ช่วงเวลาที่เคสหนาแน่น</h3>
            <div class="grid grid-cols-5 gap-1.5 text-center">
              ${peakSlots.map(ps => {
                const ratio = ps.cnt / maxPeak;
                const bg = ps.cnt === 0 ? '#F2F7FD' : ratio >= 0.75 ? '#203A3C' : ratio >= 0.4 ? '#3F8897' : '#CDE59F';
                const fg = ratio >= 0.4 ? '#FFFFFF' : '#203A3C';
                return `
                  <div class="p-2 rounded-2xl" style="background:${bg};color:${fg};">
                    <p class="font-bold text-base leading-none">${ps.cnt}</p>
                    <p class="text-[10.5px] font-semibold mt-1">${ps.lbl}</p>
                    <p class="text-[9.5px] opacity-75">${ps.sub}</p>
                  </div>
                `;
              }).join('')}
            </div>
          </section>

          <!-- อันดับกลุ่มอาการ -->
          <section class="soft-card p-4 space-y-2.5 tnums">
            <h3 class="font-bold text-sm text-ink">อันดับกลุ่มอาการ</h3>
            ${topSymRows.map(([sym, cnt], idx) => {
              const pct = Math.max(8, Math.round((cnt / maxSymCnt) * 100));
              const barCol = idx === 0 ? '#203A3C' : idx === 1 ? '#3F8897' : '#7AAAB4';
              return `
                <div class="space-y-1">
                  <div class="flex justify-between text-xs"><span class="font-semibold text-ink">${idx + 1}. ${esc(sym)}</span><b>${cnt}</b></div>
                  <div class="w-full h-2 rounded-full bg-[#EBF1F6] overflow-hidden"><div class="h-full rounded-full" style="width:${pct}%;background:${barCol};"></div></div>
                </div>
              `;
            }).join('') || '<p class="text-muted">ยังไม่มีข้อมูลอาการ</p>'}
          </section>
        `}
      </div>
    `;

    if (this.statsSubTab === 'sar') {
      setTimeout(() => this.renderSarCharts(), 40);
    }
  },

  renderMedsAndSleepSubTabHTML() {
    const incompleteMeds = [];
    const lowSleepList = [];

    this.allStudentsIndex.forEach(st => {
      if (st.isDayStudent) return;
      const priv = this.dormPrivWeekDocs[st.dormId] || {};
      const meds = priv.medLogs || {};
      const missedMeals = [];
      ['morning', 'afternoon', 'evening', 'bedtime'].forEach(m => {
        if (meds[m]?.[st.id] === 'ยังไม่กิน') missedMeals.push(m === 'morning' ? 'เช้า' : m === 'afternoon' ? 'กลางวัน' : m === 'evening' ? 'เย็น' : 'ก่อนนอน');
      });
      if (missedMeals.length) incompleteMeds.push({ st, detail: `ยังไม่กินมื้อ${missedMeals.join(', ')}` });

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
            <button type="button" onclick="window.ROLE_NURSE.medsFilterType='${k}';window.APP.render();" class="h-8 px-3 rounded-full text-[11px] font-bold transition ${this.medsFilterType===k ? 'bg-[#203A3C] text-white' : 'bg-white text-ink shadow-2xs'}">${l}</button>
          `).join('')}
        </div>

        ${showMed ? `
          <section class="soft-card p-4 space-y-2.5">
            <h3 class="font-bold text-sm text-ink tnums">นักเรียนกินยาไม่ครบ (${incompleteMeds.length})</h3>
            ${incompleteMeds.map(({ st, detail }) => `
              <div class="p-3 rounded-2xl bg-[#F2F7FD] flex items-center justify-between gap-2">
                <div class="flex items-center gap-2.5 min-w-0">
                  ${avatarHTML(st, 'sm')}
                  <div class="min-w-0">
                    <p class="font-bold text-ink truncate">${esc(st.nickname)} <span class="font-normal text-muted">${esc(st.className)} · ${esc(st.dormShort || '')}</span></p>
                    <p class="text-[11px] text-muted truncate">${esc(st.fullNameNoTitle)}</p>
                  </div>
                </div>
                <span class="px-2.5 py-1 rounded-full bg-rose-100 text-rose-800 text-[11px] font-bold shrink-0">${esc(detail)}</span>
              </div>
            `).join('') || '<p class="text-center text-muted py-3">ครบทุกคน</p>'}
          </section>
        ` : ''}

        ${showSleep ? `
          <section class="soft-card p-4 space-y-2.5">
            <h3 class="font-bold text-sm text-ink tnums">นักเรียนนอนต่ำกว่าเกณฑ์ (${lowSleepList.length})</h3>
            ${lowSleepList.map(({ st, detail }) => `
              <div class="p-3 rounded-2xl bg-[#F2F7FD] flex items-center justify-between gap-2">
                <div class="flex items-center gap-2.5 min-w-0">
                  ${avatarHTML(st, 'sm')}
                  <div class="min-w-0">
                    <p class="font-bold text-ink truncate">${esc(st.nickname)} <span class="font-normal text-muted">${esc(st.className)} · ${esc(st.dormShort || '')}</span></p>
                    <p class="text-[11px] text-muted truncate">${esc(st.fullNameNoTitle)}</p>
                  </div>
                </div>
                <span class="px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 text-[11px] font-bold shrink-0 tnums">${esc(detail)}</span>
              </div>
            `).join('') || '<p class="text-center text-muted py-3">ไม่มีรายการ</p>'}
          </section>
        ` : ''}
      </div>
    `;
  },

  renderSarCharts() {
    if (!window.Chart) return;
    this.destroyCharts();

    // Distinct colors: ไป-กลับ = cool slate grey (#94A3B8), หญิง 1 = red (#E11D48), หญิง 2 = pink (#F472B6)
    const chartBuckets = [
      { id: 'chai1', label: 'ชาย 1', color: '#3F8897' },
      { id: 'chai2', label: 'ชาย 2', color: '#203A3C' },
      { id: 'chai3', label: 'ชาย 3', color: '#65A30D' },
      { id: 'chai4', label: 'ชาย 4', color: '#D97706' },
      { id: 'ying1', label: 'หญิง 1', color: '#E11D48' },
      { id: 'ying2', label: 'หญิง 2', color: '#F472B6' },
      { id: 'day', label: 'ไป-กลับ', color: '#94A3B8' }
    ];

    const dormCtx = document.getElementById('nurseDormChart');
    if (dormCtx) {
      const countsByDorm = chartBuckets.map(b => this.cases.filter(c => c.dormId === b.id).length);
      this.dormChart = new Chart(dormCtx, {
        type: 'bar',
        data: {
          labels: chartBuckets.map(b => b.label),
          datasets: [{
            data: countsByDorm,
            backgroundColor: chartBuckets.map(b => b.color),
            borderRadius: 8
          }]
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
      const days = this.getWeekDatesISO(this.dateISO);
      this.dailyChart = new Chart(dailyCtx, {
        type: 'bar',
        data: {
          labels: days.map(d => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`),
          datasets: chartBuckets.map(b => ({
            label: b.label,
            data: days.map(iso => iso === this.dateISO ? this.cases.filter(c => c.dormId === b.id).length : 0),
            backgroundColor: b.color,
            borderRadius: 4
          }))
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 10 } } } },
          scales: {
            x: { stacked: true },
            y: { stacked: true, beginAtZero: true, ticks: { stepSize: 1 } }
          }
        }
      });
    }
  },

  exportNurseExcel() {
    if (!window.XLSX) return this.app.toast('กำลังโหลดตัวสร้างไฟล์ Excel ค่ะ', 'error');
    const rows = [['วันที่', 'เวลา', 'ชื่อเล่น', 'ชื่อ–สกุล', 'ห้องเรียน', 'อาการ', 'การดูแล', 'สถานะ', 'สถานพยาบาล']];
    this.cases.forEach(c => {
      rows.push([c.date || this.dateISO, c.time || '', c.nickname || '', c.studentNameNoTitle || '', c.className || '', c.symptoms || '', c.service || '', c.status || '', c.hospital || '']);
    });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'สถิติเรือนพยาบาล');
    XLSX.writeFile(wb, `สถิติเรือนพยาบาล_${this.dateISO}.xlsx`);
    this.app.toast('ส่งออกไฟล์ Excel เรียบร้อยแล้วค่ะ', 'success');
  }
};
