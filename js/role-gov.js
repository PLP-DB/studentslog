/**
 * js/role-gov.js (v4.9.14 — Thai Waterlily Native UI · Anti-Flicker Edition)
 * หน้างานจริงของ ผู้บริหาร (exec) · ครูธุรการ (clerk) · ครูทั่วไป (general)
 * - Exec: ภาพรวมวันนี้ (6 หอ + สมุดบัตร ปชช. + เวร 9 ชุด + โรคระบาดแยก Pre-entry),
 *         สรุปเวรประจำวันรายวัน (PDF A4 / Excel / LINE Formal),
 *         สรุปเวรหอนอนรอบ 2 สัปดาห์ ผูก roster.schedule (Scorecard 6 หอ + นอนหอแทน + PDF/Excel 3 ชีต/LINE)
 * - Clerk: เช็คชื่อรายเดือน (ตาราง A4 / Excel .xlsx) + ตรวจบันทึกเวรประจำวันย้อนหลัง
 * - General: การ์ด "ใครเข้าเวรวันนี้" (เวรประจำวัน 9 ชุด + เวรหอนอน 6 หอ) + เช็กสถานะนักเรียนแบบรักษาความเป็นส่วนตัว
 */
import { FB } from './firebase-core.js?v=4.9.14';
import { where } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import {
  DORMS, DEFAULT_SURVEILLANCE_RULES, getSurveillanceConfig,
  esc, getDorm, todayISO, nowHHMM, addDaysISO, daysBetweenISO,
  formatThaiDate, formatThaiDateBE, avatarHTML, sortStudentsMap, getWeekId,
  THAI_WEEKDAYS_SHORT, THAI_MONTHS_FULL, THAI_MONTHS_SHORT, getWeekDatesISO, weekSwipeAttrs,
  normalizeCaseStatus, formatStudentLabel, formatStudentNameHTML, openThaiDatePicker,
  renderSkeletonListHTML, renderSearchBoxHTML, renderWeekDayRingHTML,
  resolveDailyDutyTeam, resolveStudyRoom
} from './shared-utils.js?v=4.9.14';

function getDaysRangeISO(startISO, endISO) {
  const out = [];
  if (!startISO || !endISO || startISO > endISO) return out;
  let cur = startISO;
  let guard = 0;
  while (cur <= endISO && guard < 45) {
    out.push(cur);
    cur = addDaysISO(cur, 1);
    guard++;
  }
  return out;
}

function openA4PrintWindow(title, bodyHTML, landscape = false) {
  const win = window.open('', '_blank', 'width=980,height=780');
  if (!win) return false;
  win.document.write(`<!doctype html>
<html lang="th">
<head>
  <meta charset="utf-8" />
  <title>${esc(title)}</title>
  <link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;700&display=swap" rel="stylesheet">
  <style>
    @page { size: A4 ${landscape ? 'landscape' : 'portrait'}; margin: 12mm 12mm 14mm 12mm; }
    * { box-sizing: border-box; }
    body { font-family: 'Sarabun', sans-serif; color: #111827; font-size: 12.5px; line-height: 1.45; margin: 0; }
    .no-print { position: sticky; top: 0; background: #203A3C; color: #fff; padding: 10px 16px; display: flex; justify-content: space-between; align-items: center; gap: 12px; z-index: 50; }
    .no-print button { background: #CDE59F; color: #203A3C; border: 0; border-radius: 10px; padding: 7px 14px; font-weight: 700; cursor: pointer; font-family: inherit; }
    .page { max-width: ${landscape ? '275mm' : '190mm'}; margin: 0 auto; padding: 12px; }
    h1 { font-size: 17px; margin: 0 0 2px; text-align: center; }
    h2 { font-size: 14px; margin: 14px 0 6px; border-bottom: 1.5px solid #203A3C; padding-bottom: 3px; color: #203A3C; }
    .sub { text-align: center; font-size: 12px; color: #374151; margin-bottom: 10px; }
    .meta-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px 14px; background: #F8FAFC; border: 1px solid #CBD5E1; border-radius: 6px; padding: 8px 10px; margin-bottom: 10px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 10px; font-size: 11.5px; }
    th, td { border: 1px solid #94A3B8; padding: 5px 6px; text-align: left; vertical-align: top; }
    th { background: #EBF1F6; font-weight: 700; text-align: center; }
    .tc { text-align: center; }
    .tr { text-align: right; }
    .b { font-weight: 700; }
    .red { color: #B91C1C; font-weight: 700; }
    .amber { color: #B45309; font-weight: 700; }
    .green { color: #047857; font-weight: 700; }
    .sign-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 24px; margin-top: 26px; page-break-inside: avoid; }
    .sign-box { text-align: center; font-size: 12px; }
    .sign-line { margin: 34px auto 4px; width: 78%; border-bottom: 1px dotted #475569; }
    .comment-box { border: 1px solid #94A3B8; border-radius: 6px; padding: 8px 10px; margin-top: 12px; min-height: 58px; page-break-inside: avoid; }
    @media print { .no-print { display: none !important; } .page { padding: 0; max-width: none; } }
  </style>
</head>
<body>
  <div class="no-print">
    <span><b>${esc(title)}</b> · กดปุ่มพิมพ์หรือเลือกบันทึกเป็น PDF</span>
    <button type="button" onclick="window.print()">พิมพ์ / บันทึกเป็น PDF</button>
  </div>
  <div class="page">${bodyHTML}</div>
</body>
</html>`);
  win.document.close();
  return true;
}

export const GovRole = {
  app: null,
  mode: 'exec',               // 'exec' | 'clerk' | 'general'
  tab: 'overview',
  dateISO: todayISO(),

  // Data & listeners
  allStudents: [],
  _studentsLoaded: false,
  allMedicalMap: {},
  _medicalLoaded: false,
  dailyUnsubs: [],
  dormPubMap: {},
  dormCurStatusMap: {},
  dutyDoc: null,
  gateDoc: null,
  sportDoc: null,
  idCardBookDoc: null,
  infirmaryCases: [],
  pathogenLogs: [],

  // Anti-Flicker & Week Strip
  weekReadyMap: {},
  _loadedWeekKey: '',
  _loadingDaily: false,
  _showSkeleton: false,
  _skelTimer: null,

  // Exec 2-Week Dorm Summary state (lazy + cached)
  biweeklyRounds: [],
  selectedRoundIdx: 0,
  biweeklyDormFilter: 'all',
  biweeklyCache: {},
  biweeklyLoading: false,

  // Clerk Monthly Attendance & Duty Audit state
  clerkMonthIdx: new Date().getMonth(),
  clerkYearBE: new Date().getFullYear() + 543,
  clerkDormFilter: 'all',
  clerkCache: {},
  clerkLoading: false,
  clerkAuditDays: 7,
  clerkAuditRows: [],
  clerkAuditLoading: false,

  // General Role search state
  generalSearch: '',
  generalFilter: 'all',       // 'all' | 'in_school' | 'home' | 'medical'
  generalDormFilter: 'all',

  scheduleAppRender() {
    if (!this.app) return;
    if (typeof this.app.scheduleRender === 'function') this.app.scheduleRender();
    else this.app.render();
  },

  mount(app, mode = 'exec') {
    this.app = app;
    this.mode = mode || 'exec';
    this.dateISO = todayISO();
    this.tab = this.mode === 'exec' ? 'overview' : this.mode === 'clerk' ? 'monthly' : 'duty_today';
    this.generalSearch = '';
    this.generalFilter = 'all';
    this.generalDormFilter = 'all';
    this._loadedWeekKey = '';
    this.buildBiweeklyRoundsList();
    this.loadStaticStudents();
    this.subscribeDailyData();
    if (this.mode === 'clerk') this.loadClerkMonthlyData();
  },

  clearDailyListeners() {
    this.dailyUnsubs.forEach(fn => { try { fn(); } catch (_) {} });
    this.dailyUnsubs = [];
    if (this._skelTimer) { clearTimeout(this._skelTimer); this._skelTimer = null; }
  },

  async loadStaticStudents() {
    if (this._studentsLoaded && this.allStudents.length) return;
    const syncVer = this.app.syncMeta?.lastStudentSyncIso || '';
    const list = [];
    const buckets = [...DORMS, { id: 'day', short: 'ไป-กลับ', full: 'ไป-กลับ', main: '#3F8897', soft: '#E6F1F4' }];
    for (const dm of buckets) {
      try {
        const data = await FB.getStudentsBucketCached(dm.id, syncVer);
        sortStudentsMap(data?.items).forEach(st => {
          list.push({
            ...st,
            dormId: st.dormId || dm.id,
            dormShort: dm.short,
            dormFull: dm.full,
            dormColor: dm.main,
            isDayStudent: dm.id === 'day',
            studyRoom: String(st.studyRoom || '').trim()
          });
        });
      } catch (_) {}
    }
    this.allStudents = list;
    this._studentsLoaded = true;
    this.scheduleAppRender();
  },

  async ensureAllMedicalLoaded() {
    if (this._medicalLoaded && Object.keys(this.allMedicalMap).length) return this.allMedicalMap;
    const map = {};
    await Promise.all(DORMS.map(async dm => {
      try {
        const d = await FB.getDocOnce(['studentMedical', dm.id]);
        Object.assign(map, d?.items || {});
      } catch (_) {}
    }));
    this.allMedicalMap = map;
    this._medicalLoaded = true;
    return map;
  },

  subscribeDailyData() {
    this.clearDailyListeners();
    this._loadingDaily = true;
    this._showSkeleton = false;
    this.dormPubMap = {};
    this.dutyDoc = null;
    this.gateDoc = null;
    this.sportDoc = null;
    this.idCardBookDoc = null;
    this.infirmaryCases = [];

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

    const addDaily = (unsub) => {
      if (typeof unsub === 'function') {
        this.dailyUnsubs.push(unsub);
        this.app.addRoleUnsub(unsub);
      }
    };

    this.loadWeekSummaryDots(this.dateISO);

    DORMS.forEach(dm => {
      addDaily(FB.watchDoc(['dailyDormPublic', `${this.dateISO}_${dm.id}`], (data) => {
        this.dormPubMap[dm.id] = data || {};
        markLoaded();
        this.scheduleAppRender();
      }));
    });

    addDaily(FB.watchDoc(['dailyDuty', this.dateISO], (data) => {
      this.dutyDoc = data || { date: this.dateISO, morning: {}, evening: {} };
      markLoaded();
      this.scheduleAppRender();
    }));

    addDaily(FB.watchDoc(['dailyGate', this.dateISO], (data) => {
      this.gateDoc = data || { date: this.dateISO, records: {} };
      markLoaded();
      this.scheduleAppRender();
    }));

    addDaily(FB.watchDoc(['dailySport', this.dateISO], (data) => {
      this.sportDoc = data || { date: this.dateISO, entries: [] };
      markLoaded();
      this.scheduleAppRender();
    }));

    addDaily(FB.watchDoc(['idCardBookLogs', this.dateISO], (data) => {
      this.idCardBookDoc = data || { date: this.dateISO, dorms: {} };
      markLoaded();
      this.scheduleAppRender();
    }));

    addDaily(FB.watchCollection('infirmaryCases', [where('date', '==', this.dateISO)], (rows) => {
      this.infirmaryCases = (rows || [])
        .filter(r => !r.date || r.date === this.dateISO)
        .map(r => ({ ...r, status: normalizeCaseStatus(r.status) }));
      markLoaded();
      this.scheduleAppRender();
    }));

    if (this.mode === 'exec') {
      addDaily(FB.watchCollection('pathogenLogs', [], (rows) => {
        this.pathogenLogs = (rows || []).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
        this.scheduleAppRender();
      }));

      // โหลดสถานะปัจจุบันของหอ (วันนัดแพทย์/รายการแจ้งซ่อม/ของค้าง) แบบครั้งเดียว
      Promise.all(DORMS.map(dm =>
        FB.getDocOnce(['dormCurrentStatus', dm.id]).then(d => ({ id: dm.id, data: d || {} })).catch(() => ({ id: dm.id, data: {} }))
      )).then(rows => {
        const m = {};
        rows.forEach(r => { m[r.id] = r.data; });
        this.dormCurStatusMap = m;
        this.scheduleAppRender();
      });
    }
  },

  loadWeekSummaryDots(refISO) {
    const days = getWeekDatesISO(refISO);
    const key = days[0];
    if (this._loadedWeekKey === key) return;
    this._loadedWeekKey = key;
    Promise.all(days.map(iso =>
      FB.getDocOnce(['dailyDuty', iso]).then(d => {
        const mCnt = DORMS.filter(dm => d?.morning?.[dm.id]?.done).length;
        const eCnt = DORMS.filter(dm => d?.evening?.[dm.id]?.done).length;
        return { iso, ratio: (mCnt + eCnt) / (DORMS.length * 2) };
      }).catch(() => ({ iso, ratio: 0 }))
    )).then(rows => {
      rows.forEach(r => { this.weekReadyMap[r.iso] = r.ratio; });
      this.scheduleAppRender();
    });
  },

  changeDate(delta) {
    this.pickDate(addDaysISO(this.dateISO, delta));
  },

  pickDate(newISO) {
    if (!newISO || newISO === this.dateISO) return;
    this.dateISO = newISO;
    this.subscribeDailyData();
  },

  openCalendarPicker() {
    openThaiDatePicker({
      value: this.dateISO,
      title: 'เลือกวันที่ดูรายงาน',
      onSelect: (iso) => this.pickDate(iso)
    });
  },

  getTheme() {
    if (this.mode === 'clerk') {
      return { main: '#335C67', dark: '#213D45', soft: '#E6F1F4', border: '#BDD7DE', title: 'งานธุรการและทะเบียน', icon: 'file-spreadsheet' };
    }
    if (this.mode === 'general') {
      return { main: '#3F8897', dark: '#275E69', soft: '#E6F1F4', border: '#C3DCE2', title: 'ข้อมูลสำหรับครูทั่วไป', icon: 'compass' };
    }
    return { main: '#203A3C', dark: '#132527', soft: '#E6F1F4', border: '#C3DCE2', title: 'ภาพรวมผู้บริหาร', icon: 'layout-dashboard' };
  },

  getNavItems() {
    if (this.mode === 'exec') {
      const alerts = this.evaluateSchoolOutbreaks(this.dateISO).length;
      return [
        { id: 'overview', label: 'ภาพรวมวันนี้', icon: 'layout-dashboard', badge: alerts, red: alerts > 0 },
        { id: 'daily_duty', label: 'สรุปเวรรายวัน', icon: 'shield-check', badge: 0 },
        { id: 'dorm_biweekly', label: 'เวรหอ 2 สัปดาห์', icon: 'calendar-range', badge: 0 }
      ];
    }
    if (this.mode === 'clerk') {
      return [
        { id: 'monthly', label: 'เช็คชื่อรายเดือน', icon: 'file-spreadsheet', badge: 0 },
        { id: 'duty_audit', label: 'ตรวจเวรย้อนหลัง', icon: 'history', badge: 0 }
      ];
    }
    return [
      { id: 'duty_today', label: 'เวรวันนี้', icon: 'users', badge: 0 },
      { id: 'lookup', label: 'เช็กสถานะเด็ก', icon: 'search', badge: 0 }
    ];
  },

  getFixedBarConfig() {
    return null;
  },

  formatFormalThaiDate(iso) {
    if (!iso || iso.length < 10) return '-';
    const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return `${THAI_WEEKDAYS_SHORT[dt.getDay()]}. ${d} ${THAI_MONTHS_FULL[m - 1]} ${y + 543}`;
  },

  renderWeeklyStripHTML() {
    const days = getWeekDatesISO(this.dateISO);
    const today = todayISO();
    const swipeDir = window.__wkSwipeDir || '';
    if (swipeDir) window.__wkSwipeDir = '';
    const animCls = swipeDir === 'next' ? 'plp-slide-next' : swipeDir === 'prev' ? 'plp-slide-prev' : '';

    return `
      <section ${weekSwipeAttrs('window.ROLE_GOV')} class="soft-card px-2.5 py-2 flex items-center gap-1 select-none overflow-hidden">
        <div class="grid grid-cols-7 gap-0.5 flex-1 text-center ${animCls}">
          ${days.map((iso, i) => {
            const ratio = Number(this.weekReadyMap[iso]) || 0;
            const isSel = iso === this.dateISO;
            const isToday = iso === today;
            const dayNum = Number(iso.slice(8, 10));
            return `
              <button type="button" onclick="window.ROLE_GOV.pickDate('${iso}')" class="flex flex-col items-center gap-0.5 py-1 rounded-2xl transition ${isSel ? 'bg-[#EBF1F6]' : 'hover:bg-[#F2F7FD]'}">
                <span class="text-[10px] font-semibold ${isSel ? 'text-ink' : 'text-muted'}">${THAI_WEEKDAYS_SHORT[i]}</span>
                ${renderWeekDayRingHTML(dayNum, ratio, ratio >= 1 ? '#059669' : '#3F8897', isSel, isToday)}
              </button>
            `;
          }).join('')}
        </div>
        <div class="relative shrink-0 pl-1 border-l border-line/70">
          <button type="button" onclick="window.ROLE_GOV.openCalendarPicker()" class="w-9 h-12 rounded-2xl bg-[#EBF1F6] text-ink/80 flex items-center justify-center active:scale-95 transition" title="เลือกวันที่ (${formatThaiDateBE(this.dateISO)})">
            <i data-lucide="calendar" class="w-4 h-4"></i>
          </button>
        </div>
      </section>
    `;
  },

  /* ========================================================================
   * Helper: เฝ้าระวังโรคติดต่อ & เกณฑ์ระบาด (แยกใน รร. vs Pre-entry · Co-infection · studyRoom)
   * ======================================================================== */
  getNormalizedPathogenEvents() {
    const stuById = new Map(this.allStudents.map(s => [s.id, s]));
    const eventMap = new Map();
    (this.pathogenLogs || []).forEach(r => {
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
        const st = r.studentId ? stuById.get(r.studentId) : null;
        const dormId = r.dormId || st?.dormId || 'day';
        eventMap.set(key, {
          date,
          studentId: r.studentId || '',
          studentName: st ? formatStudentLabel(st, 'dropdown') : (r.studentName || '-'),
          dormId,
          dormShort: dormId === 'day' ? 'ไป-กลับ' : (DORMS.some(d => d.id === dormId) ? getDorm(dormId).short : '-'),
          className: resolveStudyRoom(st, r.className) || '-',
          diseases: [...new Set(disArr)],
          preEntry
        });
      } else {
        const ex = eventMap.get(key);
        disArr.forEach(d => { if (!ex.diseases.includes(d)) ex.diseases.push(d); });
      }
    });
    return Array.from(eventMap.values()).sort((a, b) => b.date.localeCompare(a.date));
  },

  evaluateSchoolOutbreaks(refISO = todayISO()) {
    const surv = getSurveillanceConfig(this.app?.getCfg() || {});
    const cfg = this.app?.getCfg() || {};
    const rules = surv.rules || DEFAULT_SURVEILLANCE_RULES || {};
    const inSchool = this.getNormalizedPathogenEvents().filter(ev => !ev.preEntry);
    const allDiseases = [...new Set([...(surv.atk || []), ...(surv.symptom || []), ...Object.keys(rules)])];
    const alerts = [];

    allDiseases.forEach(dis => {
      const rule = {
        enabled: true, count: Number(cfg.outbreakCount) || 2, days: Number(cfg.outbreakWindowDays) || 7,
        scope: 'dorm_or_class', measure: 'ประสานงานส่งเสริมสุขภาพและทำความสะอาดพื้นที่',
        ...(rules[dis] || {})
      };
      if (rule.enabled === false) return;
      const minDate = addDaysISO(refISO, -(Math.max(1, Number(rule.days) || 7) - 1));
      const hits = inSchool.filter(ev => ev.date >= minDate && ev.date <= refISO && ev.diseases.includes(dis));
      if (!hits.length) return;

      const buckets = {};
      const add = (k, lbl, ev) => {
        if (!buckets[k]) buckets[k] = { label: lbl, map: new Map() };
        const sk = ev.studentId || ev.studentName;
        if (!buckets[k].map.has(sk)) buckets[k].map.set(sk, ev);
      };
      hits.forEach(ev => {
        if (rule.scope === 'school') add('school', 'ทั้งโรงเรียน', ev);
        else if (rule.scope === 'class') { if (ev.className !== '-') add(`c:${ev.className}`, `ห้อง ${ev.className}`, ev); }
        else if (rule.scope === 'dorm') { if (ev.dormId !== 'day') add(`d:${ev.dormId}`, `หอ${ev.dormShort}`, ev); }
        else {
          if (ev.className !== '-') add(`c:${ev.className}`, `ห้อง ${ev.className}`, ev);
          if (ev.dormId !== 'day') add(`d:${ev.dormId}`, `หอ${ev.dormShort}`, ev);
        }
      });
      Object.values(buckets).forEach(b => {
        const list = Array.from(b.map.values());
        if (list.length >= (Number(rule.count) || 2)) {
          alerts.push({ disease: dis, scopeLabel: b.label, count: list.length, days: Number(rule.days) || 7, measure: rule.measure, events: list });
        }
      });
    });
    return alerts;
  },

  /* ========================================================================
   * Helper: ดึงชื่อครูเวรหอนอนตามวันที่จาก config/roster
   * ======================================================================== */
  getDormRosterForDate(iso) {
    const roster = this.app?.roster || {};
    const sched = Array.isArray(roster.schedule) ? roster.schedule : [];
    const round = sched.find(r => {
      const s = r.startDate || r.start || '';
      const e = r.endDate || r.end || '';
      return s && e && iso >= s && iso <= e;
    }) || null;

    const teamKey = round ? String(round.team ?? round.teamId ?? round.set ?? round.teamNum ?? '') : '';
    const teamsRoot = roster.teams || roster.dormTeams || {};
    const teamData = teamKey ? (teamsRoot[teamKey] || teamsRoot[`ชุดที่ ${teamKey}`] || teamsRoot[`team${teamKey}`] || {}) : {};
    const subs = Array.isArray(roster.substitutes) ? roster.substitutes : [];

    const byDorm = {};
    DORMS.forEach(dm => {
      const raw = teamData[dm.id] || [];
      const names = Array.isArray(raw)
        ? raw.map(x => typeof x === 'string' ? x : (x?.name || '')).map(s => s.trim()).filter(Boolean)
        : (typeof raw === 'string' ? [raw.trim()].filter(Boolean) : []);
      const subHits = subs.filter(sb => {
        const sd = sb.startDate || sb.date || '';
        const ed = sb.endDate || sb.date || '';
        return sb.dormId === dm.id && sd && iso >= sd && iso <= (ed || sd);
      });
      byDorm[dm.id] = { names, subHits };
    });

    return { round, teamKey, byDorm };
  },

  /* ========================================================================
   * Router หลักของ GovRole
   * ======================================================================== */
  render(root) {
    if (this._showSkeleton && this.tab !== 'dorm_biweekly' && this.tab !== 'monthly') {
      root.innerHTML = `<div class="space-y-4 text-xs">${this.renderWeeklyStripHTML()}${renderSkeletonListHTML(3)}</div>`;
      return;
    }

    if (this.mode === 'exec') {
      if (this.tab === 'daily_duty') this.renderExecDailyDutyTab(root);
      else if (this.tab === 'dorm_biweekly') this.renderExecBiweeklyDormTab(root);
      else this.renderExecOverviewTab(root);
    } else if (this.mode === 'clerk') {
      if (this.tab === 'duty_audit') this.renderClerkDutyAuditTab(root);
      else this.renderClerkMonthlyTab(root);
    } else {
      if (this.tab === 'lookup') this.renderGeneralLookupTab(root);
      else this.renderGeneralDutyTodayTab(root);
    }
  },

  /* ========================================================================
   * EXEC TAB 1: ภาพรวมวันนี้ (6 หอครบจบ + โรคระบาดแยก Pre-entry + โน้ต/แจ้งซ่อมด่วน)
   * ======================================================================== */
  renderExecOverviewTab(root) {
    const boardingTotal = this.allStudents.filter(s => !s.isDayStudent).length;
    const dayStudents = this.allStudents.filter(s => s.isDayStudent);
    const gateRecs = this.gateDoc?.records || {};

    let inSchoolBoard = 0, atHomeBoard = 0, dormSick = 0, dormHosp = 0;
    DORMS.forEach(dm => {
      const pub = this.dormPubMap[dm.id] || {};
      const cnt = pub.counts || pub.eveningSnapshot?.counts || pub.morningSnapshot?.counts;
      if (cnt) {
        inSchoolBoard += Number(cnt.inSchool) || 0;
        atHomeBoard += Number(cnt.atHome) || 0;
        dormSick += Number(cnt.sick) || 0;
        dormHosp += Number(cnt.hospital) || 0;
      }
    });

    let dayArrived = 0, dayLate = 0;
    dayStudents.forEach(st => {
      const r = gateRecs[st.id] || {};
      if (r.status === 'ARRIVED' || r.status === 'LATE' || r.status === 'DEPARTED') {
        dayArrived++;
        if (r.isLate || r.status === 'LATE') dayLate++;
      }
    });

    const team = resolveDailyDutyTeam(this.app.roster, this.dateISO, nowHHMM(), this.app.getCfg());
    const idDorms = this.idCardBookDoc?.dorms || {};
    const alerts = this.evaluateSchoolOutbreaks(this.dateISO);
    const recent7Min = addDaysISO(this.dateISO, -6);
    const allEv7 = this.getNormalizedPathogenEvents().filter(ev => ev.date >= recent7Min && ev.date <= this.dateISO);
    const inSchool7 = allEv7.filter(ev => !ev.preEntry);
    const preEntry7 = allEv7.filter(ev => ev.preEntry);

    const hospCases = this.infirmaryCases.filter(c => c.status === 'รอส่งต่อ รพ.');
    const activeCases = this.infirmaryCases.filter(c => !['ครูรับกลับแล้ว', 'ผู้ปกครองรับกลับแล้ว'].includes(c.status));

    // ฟีดโน้ตประจำวัน & แจ้งซ่อมเร่งด่วนจาก 6 หอ
    const dormNotes = [];
    const urgentRepairs = [];
    DORMS.forEach(dm => {
      const pub = this.dormPubMap[dm.id] || {};
      const note = String(pub.dailyNote || pub.note || '').trim();
      if (note) dormNotes.push({ dm, note, maidRating: pub.maidRating || '' });
      if (pub.maidRating === 'ควรปรับปรุง') {
        dormNotes.push({ dm, note: `ผลประเมินความสะอาดแม่บ้าน: ควรปรับปรุง${pub.maidNote ? ` (${pub.maidNote})` : ''}`, isMaidWarn: true });
      }
      const curSt = this.dormCurStatusMap[dm.id] || {};
      const repList = [...(Array.isArray(pub.repairs) ? pub.repairs : []), ...(Array.isArray(curSt.repairs) ? curSt.repairs : [])];
      repList.forEach(rp => {
        if (!rp || rp.done || rp.status === 'เสร็จแล้ว') return;
        if (rp.urgent || rp.priority === 'ด่วน' || rp.priority === 'HIGH') {
          urgentRepairs.push({ dm, title: rp.title || rp.text || rp.detail || 'รายการซ่อมด่วน', date: rp.date || this.dateISO });
        }
      });
    });

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        ${this.renderWeeklyStripHTML()}

        <!-- KPI รวมโรงเรียน -->
        <section class="soft-card plp-elevated p-4 space-y-3">
          <div class="flex items-start justify-between gap-2">
            <div>
              <h2 class="plp-t-section text-ink">ภาพรวมประจำวัน</h2>
              <p class="text-[11px] text-muted tnums">${formatThaiDate(this.dateISO, true)} · เวรประจำวัน ${esc(team.teamLabel)}</p>
            </div>
            <button type="button" onclick="window.ROLE_GOV.tab='daily_duty';window.APP.render();" class="shrink-0 h-8 px-3 rounded-full bg-[#203A3C] text-white font-bold text-[11px]">สรุปเวรรายวัน ›</button>
          </div>

          <div class="grid grid-cols-4 gap-1.5 text-center tnums">
            <div class="py-2.5 rounded-2xl bg-[#ECFDF5]"><b class="text-base text-[#065F46]">${inSchoolBoard}</b><p class="text-[10px] text-[#065F46]">ประจำอยู่ รร.</p></div>
            <div class="py-2.5 rounded-2xl bg-[#E6F1F4]"><b class="text-base text-[#203A3C]">${dayArrived}/${dayStudents.length}</b><p class="text-[10px] text-[#203A3C]">ไป-กลับ${dayLate ? ` (สาย ${dayLate})` : ''}</p></div>
            <div class="py-2.5 rounded-2xl bg-amber-50"><b class="text-base text-amber-800">${this.infirmaryCases.length}</b><p class="text-[10px] text-amber-900">เคสพยบ. (${activeCases.length} ค้าง)</p></div>
            <div class="py-2.5 rounded-2xl bg-rose-50"><b class="text-base text-rose-700">${hospCases.length + dormHosp}</b><p class="text-[10px] text-rose-800">ส่งต่อ/อยู่ รพ.</p></div>
          </div>
          <p class="text-[11px] text-muted tnums">นักเรียนประจำทั้งหมด ${boardingTotal} คน (อยู่หอ ${inSchoolBoard} · กลับบ้าน ${atHomeBoard} · พยบ./รพ. ${dormSick + dormHosp})</p>
        </section>

        <!-- การ์ดแจ้งเตือนโรคระบาด & โรคติดต่อ (แยกใน รร. vs Pre-entry) -->
        ${(alerts.length || inSchool7.length || preEntry7.length) ? `
          <section class="soft-card p-4 space-y-2.5 ${alerts.length ? 'bg-rose-50/85 border border-rose-200' : ''}">
            <div class="flex items-center justify-between gap-2">
              <h3 class="plp-t-card ${alerts.length ? 'text-rose-900' : 'text-ink'} flex items-center gap-1.5">
                <i data-lucide="shield-alert" class="w-4 h-4 ${alerts.length ? 'text-[#DC2626]' : 'text-[#3F8897]'}"></i>
                <span>เฝ้าระวังโรคติดต่อ (รอบ 7 วัน)</span>
              </h3>
              <div class="flex gap-1 tnums">
                <span class="plp-badge ${inSchool7.length ? 'plp-badge-red' : 'plp-badge-green'}">ใน รร. ${inSchool7.length}</span>
                ${preEntry7.length ? `<span class="plp-badge plp-badge-amber">ก่อนเข้า รร. ${preEntry7.length}</span>` : ''}
              </div>
            </div>
            ${alerts.map(al => `
              <div class="p-3 rounded-2xl bg-white space-y-1">
                <div class="flex items-center justify-between gap-2">
                  <b class="text-rose-950">${esc(al.disease)} · ${esc(al.scopeLabel)}</b>
                  <span class="plp-badge plp-badge-red tnums">ถึงเกณฑ์ ${al.count} คน/${al.days} วัน</span>
                </div>
                <p class="text-[11px] text-rose-900"><b>มาตรการ:</b> ${esc(al.measure)}</p>
              </div>
            `).join('') || '<p class="text-[11.5px] text-emerald-800 font-semibold">ยังไม่พบกลุ่มก้อนถึงเกณฑ์การระบาดในโรงเรียน (ยอดก่อนเข้า รร. แยกนับต่างหากไม่รวมในเกณฑ์)</p>'}
          </section>
        ` : ''}

        <!-- ตารางสถานะ 6 หอครบจบ: ยอดหอ + เวรรับ/ส่ง + สมุดบัตร ปชช. -->
        <section class="soft-card overflow-hidden">
          <div class="px-4 py-3 bg-[#EBF1F6] flex items-center justify-between gap-2">
            <h3 class="plp-t-card text-ink">สถานะ 6 หอนอน (ยอดหอ · เวรรับ–ส่ง · บัตร ปชช.)</h3>
            <button type="button" onclick="window.ROLE_GOV.tab='dorm_biweekly';window.ROLE_GOV.ensureBiweeklyLoaded();window.APP.render();" class="text-[11px] font-bold text-[#3F8897]">ดูรอบ 2 สัปดาห์ ›</button>
          </div>
          <div class="divide-y divide-line/60 bg-white">
            ${DORMS.map(dm => {
              const pub = this.dormPubMap[dm.id] || {};
              const cnt = pub.counts || pub.eveningSnapshot?.counts || pub.morningSnapshot?.counts;
              const mRec = this.dutyDoc?.morning?.[dm.id];
              const eRec = this.dutyDoc?.evening?.[dm.id];
              const idRec = idDorms[dm.id] || {};
              const idBadge = idRec.status === 'RETURNED_TO_DORM'
                ? { cls: 'plp-badge-green', txt: 'บัตร: หอรับคืนแล้ว' }
                : idRec.status === 'NURSE_RECEIVED'
                  ? { cls: 'plp-badge-green', txt: `บัตร: พยบ.รับ ${idRec.nurseReceivedCount ?? idRec.sentCount ?? 0}` }
                  : idRec.status === 'SENT_TO_NURSE'
                    ? { cls: 'plp-badge-amber', txt: 'บัตร: รอพยบ.รับ' }
                    : { cls: 'plp-badge-neutral', txt: 'บัตร: ยังไม่ส่ง' };

              return `
                <div class="p-3.5 space-y-2" style="border-left:4px solid ${dm.main};">
                  <div class="flex items-center justify-between gap-2">
                    <div class="flex items-center gap-2 min-w-0">
                      <b class="text-sm text-ink">หอ${dm.full}</b>
                      <span class="text-[11px] text-muted tnums">${cnt ? `อยู่ รร. ${cnt.inSchool}/${cnt.total}` : 'ยังไม่ส่งยอด'}</span>
                    </div>
                    <span class="plp-badge ${idBadge.cls} !py-0.5 !px-2 text-[10px] tnums shrink-0">${idBadge.txt}</span>
                  </div>
                  <div class="grid grid-cols-2 gap-1.5 text-[11px]">
                    <div class="px-2.5 py-1.5 rounded-xl bg-[#F2F7FD]">
                      <span class="text-muted">เช้า:</span>
                      <b class="${mRec?.done ? 'text-emerald-800' : 'text-amber-700'} tnums">${mRec?.done ? `รับ ${mRec.time} น.` : 'รอรับ'}</b>
                      ${mRec?.done ? `<p class="text-[10.5px] text-ink truncate">${esc(mRec.displayBy || mRec.actorName || '')}</p>` : ''}
                    </div>
                    <div class="px-2.5 py-1.5 rounded-xl bg-[#F2F7FD]">
                      <span class="text-muted">เย็น:</span>
                      <b class="${eRec?.done ? 'text-emerald-800' : 'text-muted'} tnums">${eRec?.done ? `ส่ง ${eRec.time} น.` : 'รอส่ง'}</b>
                      ${eRec?.done ? `<p class="text-[10.5px] text-ink truncate">${esc(eRec.displayBy || eRec.actorName || '')}</p>` : ''}
                    </div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </section>

        <!-- ฟีดแจ้งซ่อมด่วน & โน้ตประจำวันจาก 6 หอ -->
        ${(urgentRepairs.length || dormNotes.length) ? `
          <section class="soft-card p-4 space-y-2.5">
            <h3 class="plp-t-card text-ink">ประเด็นสำคัญ & โน้ตประจำวันจาก 6 หอ</h3>
            ${urgentRepairs.map(rp => `
              <div class="p-2.5 rounded-2xl bg-rose-50 text-rose-900 flex items-center justify-between gap-2">
                <span><b class="text-rose-700">[แจ้งซ่อมด่วน · หอ${esc(rp.dm.short)}]</b> ${esc(rp.title)}</span>
              </div>
            `).join('')}
            ${dormNotes.map(n => `
              <div class="p-2.5 rounded-2xl ${n.isMaidWarn ? 'bg-amber-50 text-amber-950' : 'bg-[#F2F7FD] text-ink'}">
                <b style="color:${n.dm.main};">หอ${esc(n.dm.short)}:</b> ${esc(n.note)}
              </div>
            `).join('')}
          </section>
        ` : ''}
      </div>
    `;
  },

  /* ========================================================================
   * EXEC TAB 2: หน้าสรุปเวรประจำวัน (รายวัน) + ออกเอกสาร PDF A4 / Excel / LINE Formal
   * ======================================================================== */
  collectDailyDutySnapshot() {
    const team = resolveDailyDutyTeam(this.app.roster, this.dateISO, nowHHMM(), this.app.getCfg());
    const mMap = this.dutyDoc?.morning || {};
    const eMap = this.dutyDoc?.evening || {};
    const dayStudents = this.allStudents.filter(s => s.isDayStudent);
    const gateRecs = this.gateDoc?.records || {};
    const feverTh = Number(this.app.getCfg().feverThreshold) || 37.5;

    // สรุปผู้ปฏิบัติหน้าที่จริงและผู้ที่มาอยู่เวรแทนจากทั้งรอบเช้า/เย็น/ป้อมยาม
    const subPairs = new Set();
    const activeActors = new Set();
    const recordActor = (rec) => {
      if (!rec) return;
      if (rec.actorName) activeActors.add(rec.actorName);
      if (rec.subFor && rec.actorName) subPairs.add(`${rec.actorName} (แทน ${rec.subFor})`);
    };
    DORMS.forEach(dm => {
      if (mMap[dm.id]?.done) recordActor(mMap[dm.id]);
      if (eMap[dm.id]?.done) recordActor(eMap[dm.id]);
    });

    const dormRows = DORMS.map(dm => {
      const pub = this.dormPubMap[dm.id] || {};
      const cnt = pub.counts || pub.eveningSnapshot?.counts || pub.morningSnapshot?.counts;
      const m = mMap[dm.id] || {};
      const e = eMap[dm.id] || {};
      return {
        dm,
        inSchool: cnt ? `${cnt.inSchool}/${cnt.total}` : '-',
        morningDone: Boolean(m.done),
        morningTime: m.time || '-',
        morningBy: m.displayBy || m.actorName || '-',
        eveningDone: Boolean(e.done),
        eveningTime: e.time || '-',
        eveningBy: e.displayBy || e.actorName || '-'
      };
    });

    const gateSummary = { total: dayStudents.length, arrived: 0, departed: 0, pending: 0, absent: 0, lateList: [], absentList: [], feverList: [] };
    dayStudents.forEach(st => {
      const r = gateRecs[st.id] || {};
      const t = parseFloat(r.temp);
      if (!isNaN(t) && t >= feverTh) gateSummary.feverList.push({ st, temp: r.temp, note: r.note || '' });
      if (!r.status) {
        gateSummary.pending++;
        gateSummary.absentList.push({ st, label: 'ยังไม่บันทึกเข้า' });
      } else if (r.status === 'ABSENT') {
        gateSummary.absent++;
        gateSummary.absentList.push({ st, label: r.note || 'ขาด/ลา' });
      } else if (r.status === 'DEPARTED') {
        gateSummary.arrived++;
        gateSummary.departed++;
        if (r.isLate) gateSummary.lateList.push({ st, time: r.arrivedAt || '-' });
      } else {
        gateSummary.arrived++;
        if (r.isLate || r.status === 'LATE') gateSummary.lateList.push({ st, time: r.arrivedAt || '-' });
      }
    });

    const sportEntries = Array.isArray(this.sportDoc?.entries) ? this.sportDoc.entries : [];
    const sportWaitingSend = sportEntries.filter(e => !e.sentToDorm).length;
    const sportWaitingDorm = sportEntries.filter(e => e.sentToDorm && !e.dormConfirmed).length;
    const hospCases = this.infirmaryCases.filter(c => c.status === 'รอส่งต่อ รพ.');

    const redFlags = [];
    const pendingMorning = dormRows.filter(r => !r.morningDone);
    const pendingEvening = dormRows.filter(r => !r.eveningDone);
    if (pendingMorning.length) redFlags.push(`ยังไม่กดรับเข้าเรียนเช้า: ${pendingMorning.map(r => `หอ${r.dm.short}`).join(', ')}`);
    if (pendingEvening.length && (this.dateISO < todayISO() || nowHHMM() >= '17:00')) {
      redFlags.push(`ยังไม่กดส่งกลับหอเย็น: ${pendingEvening.map(r => `หอ${r.dm.short}`).join(', ')}`);
    }
    if (hospCases.length) redFlags.push(`เคสส่งต่อ รพ. วันนี้ ${hospCases.length} ราย (${hospCases.map(c => c.nickname || c.studentNameNoTitle).join(', ')})`);
    if (gateSummary.feverList.length) redFlags.push(`ป้อมยามพบนักเรียนมีไข้ ${gateSummary.feverList.length} คน (${gateSummary.feverList.map(x => `${x.st.nickname} ${x.temp}°C`).join(', ')})`);
    if (sportWaitingDorm > 0) redFlags.push(`กีฬาเย็นส่งกลับหอแล้ว รอหอกดรับ ${sportWaitingDorm} คน`);

    return {
      team,
      subPairs: Array.from(subPairs),
      activeActors: Array.from(activeActors),
      dormRows,
      gateSummary,
      sportEntries,
      sportWaitingSend,
      sportWaitingDorm,
      hospCases,
      redFlags
    };
  },

  renderExecDailyDutyTab(root) {
    const snap = this.collectDailyDutySnapshot();
    const mDone = snap.dormRows.filter(r => r.morningDone).length;
    const eDone = snap.dormRows.filter(r => r.eveningDone).length;

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        ${this.renderWeeklyStripHTML()}

        <!-- หัวรายงาน + ปุ่มออกเอกสาร PDF / Excel / LINE -->
        <section class="soft-card plp-elevated p-4 space-y-3">
          <div class="space-y-1">
            <div class="flex items-center justify-between gap-2">
              <span class="plp-badge !bg-[#203A3C] !text-white">เวรประจำวัน · ${esc(snap.team.teamLabel)}</span>
              <span class="text-[11px] font-bold text-[#3F8897] tnums">${esc(snap.team.startTime)}–${esc(snap.team.endTime)} น.</span>
            </div>
            <h2 class="plp-t-section text-ink pt-0.5">สรุปการปฏิบัติหน้าที่ครูเวรประจำวัน</h2>
            <p class="text-[11.5px] text-muted tnums">${formatThaiDate(this.dateISO, true)}</p>
            <p class="text-[11.5px] text-ink"><b>ตามคำสั่ง:</b> ${esc(snap.team.namesText)}</p>
            ${snap.subPairs.length ? `
              <p class="text-[11.5px] text-purple-900 bg-purple-50 rounded-xl px-2.5 py-1.5 font-semibold">อยู่เวรแทนจริง: ${esc(snap.subPairs.join(' · '))}</p>
            ` : ''}
          </div>

          <div class="grid grid-cols-3 gap-1.5 pt-1">
            <button type="button" onclick="window.ROLE_GOV.printDailyDutyPDF()" class="h-10 rounded-2xl bg-[#203A3C] text-white font-bold text-[11.5px] flex items-center justify-center gap-1 active:scale-95 transition">
              <i data-lucide="printer" class="w-3.5 h-3.5"></i> พิมพ์/PDF
            </button>
            <button type="button" onclick="window.ROLE_GOV.exportDailyDutyExcel()" class="h-10 rounded-2xl bg-[#EBF1F6] text-ink font-bold text-[11.5px] flex items-center justify-center gap-1 active:scale-95 transition">
              <i data-lucide="file-spreadsheet" class="w-3.5 h-3.5 text-[#059669]"></i> Excel
            </button>
            <button type="button" onclick="window.ROLE_GOV.copyDailyDutyLine()" class="h-10 rounded-2xl bg-[#EBF1F6] text-ink font-bold text-[11.5px] flex items-center justify-center gap-1 active:scale-95 transition">
              <i data-lucide="copy" class="w-3.5 h-3.5 text-[#3F8897]"></i> คัดลอก LINE
            </button>
          </div>
        </section>

        ${snap.redFlags.length ? `
          <section class="soft-card p-3.5 bg-rose-50 border border-rose-200 space-y-1.5">
            <p class="font-bold text-rose-900 flex items-center gap-1.5"><i data-lucide="alert-circle" class="w-4 h-4 text-[#DC2626]"></i> จุดที่ต้องรับทราบ (${snap.redFlags.length})</p>
            ${snap.redFlags.map(f => `<p class="text-[11.5px] text-rose-950">• ${esc(f)}</p>`).join('')}
          </section>
        ` : `
          <div class="soft-card p-3 bg-[#ECFDF5] text-[#065F46] font-semibold text-center">ไม่พบรายการค้างหรือเหตุผิดปกติในรอบเวรวันนี้ ✓</div>
        `}

        <!-- ตารางรับ–ส่ง 6 หอนอน (เช้า & เย็น) -->
        <section class="soft-card overflow-hidden">
          <div class="px-4 py-2.5 bg-[#EBF1F6] flex items-center justify-between">
            <h3 class="plp-t-card text-ink">การรับ–ส่งนักเรียน 6 หอนอน</h3>
            <span class="text-[11px] font-bold text-[#3F8897] tnums">เช้า ${mDone}/6 · เย็น ${eDone}/6</span>
          </div>
          <div class="overflow-x-auto bg-white">
            <table class="w-full text-[11.5px]">
              <thead class="bg-[#F2F7FD] text-muted">
                <tr>
                  <th class="py-2 px-3 text-left">หอนอน</th>
                  <th class="py-2 px-2 text-left">รับเช้า</th>
                  <th class="py-2 px-2 text-left">ส่งเย็น</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-line/60 tnums">
                ${snap.dormRows.map(r => `
                  <tr>
                    <td class="py-2.5 px-3 font-bold text-ink whitespace-nowrap">
                      <span class="inline-block w-2 h-2 rounded-full mr-1" style="background:${r.dm.main};"></span>${esc(r.dm.short)}
                      <span class="block text-[10px] font-normal text-muted">อยู่ รร. ${esc(r.inSchool)}</span>
                    </td>
                    <td class="py-2.5 px-2">
                      <span class="font-bold ${r.morningDone ? 'text-emerald-800' : 'text-amber-700'}">${r.morningDone ? `${esc(r.morningTime)} น.` : 'ยังไม่รับ'}</span>
                      ${r.morningDone ? `<span class="block text-[10.5px] text-muted">${esc(r.morningBy)}</span>` : ''}
                    </td>
                    <td class="py-2.5 px-2">
                      <span class="font-bold ${r.eveningDone ? 'text-emerald-800' : 'text-muted'}">${r.eveningDone ? `${esc(r.eveningTime)} น.` : 'ยังไม่ส่ง'}</span>
                      ${r.eveningDone ? `<span class="block text-[10.5px] text-muted">${esc(r.eveningBy)}</span>` : ''}
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </section>

        <!-- สรุปป้อมยาม (ไป-กลับ) & กีฬาเย็น -->
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <section class="soft-card p-4 space-y-2">
            <h3 class="plp-t-card text-ink">ป้อมยามนักเรียนไป-กลับ (${snap.gateSummary.total} คน)</h3>
            <div class="grid grid-cols-4 gap-1 text-center tnums">
              <div class="p-2 rounded-xl bg-[#ECFDF5]"><b class="text-sm text-[#065F46]">${snap.gateSummary.arrived}</b><p class="text-[10px]">มาเรียน</p></div>
              <div class="p-2 rounded-xl bg-amber-50"><b class="text-sm text-amber-800">${snap.gateSummary.lateList.length}</b><p class="text-[10px]">มาสาย</p></div>
              <div class="p-2 rounded-xl bg-[#EBF1F6]"><b class="text-sm text-ink">${snap.gateSummary.departed}</b><p class="text-[10px]">กลับแล้ว</p></div>
              <div class="p-2 rounded-xl bg-rose-50"><b class="text-sm text-rose-700">${snap.gateSummary.absent + snap.gateSummary.pending}</b><p class="text-[10px]">ไม่มา/ลา</p></div>
            </div>
            ${snap.gateSummary.lateList.length ? `
              <div class="text-[11px] bg-amber-50/75 rounded-xl p-2.5 text-amber-950">
                <b>มาสาย:</b> ${snap.gateSummary.lateList.map(x => `${esc(x.st.nickname)} (${esc(x.time)} น.)`).join(', ')}
              </div>
            ` : ''}
          </section>

          <section class="soft-card p-4 space-y-2">
            <h3 class="plp-t-card text-ink">กีฬาเย็นและนันทนาการ</h3>
            <div class="grid grid-cols-3 gap-1.5 text-center tnums">
              <div class="p-2 rounded-xl bg-[#F2F7FD]"><b class="text-sm text-ink">${snap.sportEntries.length}</b><p class="text-[10px] text-muted">ลงทะเบียน</p></div>
              <div class="p-2 rounded-xl bg-amber-50"><b class="text-sm text-amber-800">${snap.sportWaitingSend + snap.sportWaitingDorm}</b><p class="text-[10px]">รอส่ง/รับ</p></div>
              <div class="p-2 rounded-xl bg-[#ECFDF5]"><b class="text-sm text-[#065F46]">${snap.sportEntries.filter(e => e.dormConfirmed).length}</b><p class="text-[10px]">หอรับครบ</p></div>
            </div>
          </section>
        </div>
      </div>
    `;
  },

  printDailyDutyPDF() {
    const snap = this.collectDailyDutySnapshot();
    const schoolName = this.app.getCfg().schoolName || 'โรงเรียนพิษณุโลกปัญญานุกูล';
    const html = `
      <h1>แบบรายงานการปฏิบัติหน้าที่ครูเวรประจำวัน</h1>
      <div class="sub">${esc(schoolName)} · ประจำวันที่ ${esc(this.formatFormalThaiDate(this.dateISO))}</div>

      <div class="meta-grid">
        <div><b>ชุดเวรประจำวัน:</b> ${esc(snap.team.teamLabel)} (${esc(snap.team.startTime)}–${esc(snap.team.endTime)} น.)</div>
        <div><b>วันที่พิมพ์เอกสาร:</b> ${esc(this.formatFormalThaiDate(todayISO()))} เวลา ${esc(nowHHMM())} น.</div>
        <div style="grid-column:span 2;"><b>รายชื่อครูเวรตามคำสั่ง:</b> ${esc(snap.team.namesText)}</div>
        ${snap.subPairs.length ? `<div style="grid-column:span 2;"><b>ผู้ปฏิบัติหน้าที่อยู่เวรแทน:</b> ${esc(snap.subPairs.join(' · '))}</div>` : ''}
      </div>

      <h2>1. สรุปการรับ–ส่งนักเรียนประจำทั้ง 6 หอนอน</h2>
      <table>
        <thead>
          <tr><th>หอนอน</th><th>ยอดอยู่ รร.</th><th>รับเข้าเรียน (เช้า)</th><th>ผู้รับ (เช้า)</th><th>ส่งกลับหอ (เย็น)</th><th>ผู้ส่ง (เย็น)</th></tr>
        </thead>
        <tbody>
          ${snap.dormRows.map(r => `
            <tr>
              <td class="b">หอ${esc(r.dm.full)}</td>
              <td class="tc">${esc(r.inSchool)}</td>
              <td class="tc ${r.morningDone ? 'green' : 'amber'}">${r.morningDone ? `${esc(r.morningTime)} น.` : 'ยังไม่รับ'}</td>
              <td>${esc(r.morningBy)}</td>
              <td class="tc ${r.eveningDone ? 'green' : 'amber'}">${r.eveningDone ? `${esc(r.eveningTime)} น.` : 'ยังไม่ส่ง'}</td>
              <td>${esc(r.eveningBy)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>

      <h2>2. สรุปนักเรียนไป-กลับ (ป้อมยาม) และกีฬาเย็น</h2>
      <table>
        <tbody>
          <tr>
            <td class="b" style="width:28%;">นักเรียนไป-กลับ (ป้อมยาม)</td>
            <td>ทั้งหมด ${snap.gateSummary.total} คน · มาเรียน ${snap.gateSummary.arrived} คน · มาสาย ${snap.gateSummary.lateList.length} คน · กลับแล้ว ${snap.gateSummary.departed} คน · ไม่มา/ลา ${snap.gateSummary.absent + snap.gateSummary.pending} คน</td>
          </tr>
          ${snap.gateSummary.lateList.length ? `<tr><td class="b">รายชื่อมาสาย</td><td>${snap.gateSummary.lateList.map((x, i) => `${i + 1}. ${esc(formatStudentLabel(x.st, 'line'))} (${esc(x.time)} น.)`).join(', ')}</td></tr>` : ''}
          <tr>
            <td class="b">กิจกรรมกีฬาเย็น</td>
            <td>ลงทะเบียน ${snap.sportEntries.length} คน · หอนอนรับกลับครบ ${snap.sportEntries.filter(e => e.dormConfirmed).length} คน · รอส่ง/รอหอรับ ${snap.sportWaitingSend + snap.sportWaitingDorm} คน</td>
          </tr>
          <tr>
            <td class="b">ประเด็นที่ต้องรับทราบ</td>
            <td>${snap.redFlags.length ? snap.redFlags.map(f => `• ${esc(f)}`).join('<br>') : 'เรียบร้อย ไม่มีรายการค้างหรือเหตุผิดปกติ'}</td>
          </tr>
        </tbody>
      </table>

      <div class="comment-box">
        <b>ความเห็น / ข้อสั่งการผู้บริหาร:</b>
      </div>

      <div class="sign-grid">
        <div class="sign-box">
          <div class="sign-line"></div>
          <div>(..........................................................)</div>
          <div>หัวหน้าเวรประจำวัน / ผู้รายงาน</div>
        </div>
        <div class="sign-box">
          <div class="sign-line"></div>
          <div>(..........................................................)</div>
          <div>ผู้อำนวยการ / รองผู้อำนวยการผู้รับทราบ</div>
        </div>
      </div>
    `;
    const ok = openA4PrintWindow(`รายงานเวรประจำวัน_${this.dateISO}`, html, false);
    if (!ok) this.app.toast('เบราว์เซอร์บล็อกหน้าต่างพิมพ์ กรุณาอนุญาต Pop-up ค่ะ', 'error');
  },

  exportDailyDutyExcel() {
    if (!window.XLSX) return this.app.toast('กำลังโหลดตัวสร้างไฟล์ Excel กรุณาลองอีกครั้งค่ะ', 'error');
    const snap = this.collectDailyDutySnapshot();
    const s1 = [
      ['รายงานการปฏิบัติหน้าที่ครูเวรประจำวัน', this.formatFormalThaiDate(this.dateISO)],
      ['ชุดเวรประจำวัน', snap.team.teamLabel, 'เวลาเวร', `${snap.team.startTime}–${snap.team.endTime} น.`],
      ['รายชื่อตามคำสั่ง', snap.team.namesText],
      ['อยู่เวรแทนจริง', snap.subPairs.join(', ') || '-'],
      [],
      ['หอนอน', 'ยอดอยู่ รร.', 'รับเข้าเช้า', 'ผู้รับเช้า', 'ส่งกลับเย็น', 'ผู้ส่งเย็น'],
      ...snap.dormRows.map(r => [`หอ${r.dm.full}`, r.inSchool, r.morningDone ? `${r.morningTime} น.` : 'ยังไม่รับ', r.morningBy, r.eveningDone ? `${r.eveningTime} น.` : 'ยังไม่ส่ง', r.eveningBy])
    ];
    const s2 = [
      ['ประเภท', 'ชื่อนักเรียน', 'ห้องเรียน', 'เวลา/หมายเหตุ'],
      ...snap.gateSummary.lateList.map(x => ['มาสาย', formatStudentLabel(x.st, 'line'), x.st.className || '-', `${x.time} น.`]),
      ...snap.gateSummary.absentList.map(x => ['ไม่มา/ลา', formatStudentLabel(x.st, 'line'), x.st.className || '-', x.label])
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(s1), 'สรุปเวร 6 หอ');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(s2), 'ป้อมยาม_มาสาย_ขาด');
    XLSX.writeFile(wb, `สรุปเวรประจำวัน_${this.dateISO}.xlsx`);
    this.app.toast('ส่งออกไฟล์ Excel สรุปเวรประจำวันเรียบร้อยแล้วค่ะ', 'success');
  },

  copyDailyDutyLine() {
    const snap = this.collectDailyDutySnapshot();
    const particle = this.app.profile?.particle || 'ค่ะ';
    const lines = [
      `สรุปการปฏิบัติหน้าที่ครูเวรประจำวัน ${snap.team.teamLabel}`,
      `วันที่ ${this.formatFormalThaiDate(this.dateISO)}`,
      ...(snap.subPairs.length ? [`อยู่เวรแทน: ${snap.subPairs.join(', ')}`] : []),
      '',
      'การรับ-ส่งนักเรียน 6 หอนอน:'
    ];
    snap.dormRows.forEach((r, i) => {
      lines.push(`${i + 1}. หอ${r.dm.short} เช้า ${r.morningDone ? `${r.morningTime} น. (${r.morningBy})` : 'ยังไม่รับ'} / เย็น ${r.eveningDone ? `${r.eveningTime} น. (${r.eveningBy})` : 'ยังไม่ส่ง'}`);
    });
    lines.push(
      '',
      `ป้อมยามไป-กลับ: มาเรียน ${snap.gateSummary.arrived}/${snap.gateSummary.total} คน มาสาย ${snap.gateSummary.lateList.length} คน ไม่มา/ลา ${snap.gateSummary.absent + snap.gateSummary.pending} คน`,
      `กีฬาเย็น: ลงทะเบียน ${snap.sportEntries.length} คน หอรับครบ ${snap.sportEntries.filter(e => e.dormConfirmed).length} คน`
    );
    if (snap.redFlags.length) {
      lines.push('', 'จุดที่ต้องรับทราบ:');
      snap.redFlags.forEach((f, i) => lines.push(`${i + 1}. ${f}`));
    }
    lines.push('', `ขอบคุณ${particle} 🙏🏻`);
    this.app.copyText(lines.join('\n'));
  },
/* ========================================================================
   * EXEC TAB 3: หน้าสรุปเวรหอนอน (รอบละ 2 สัปดาห์ ผูก config/roster.schedule)
   * - Lazy Load + Cache ต่อรอบ (ไม่ตั้ง real-time listener ซ้อน 84 ตัว)
   * - 6-Dorm Scorecard + บันทึกนอนหอแทน + ส่งมอบเวร + เอกสาร PDF / Excel 3 ชีต / LINE Formal
   * ======================================================================== */
  buildBiweeklyRoundsList() {
    const sched = Array.isArray(this.app?.roster?.schedule) ? this.app.roster.schedule : [];
    const today = todayISO();
    let rounds = sched
      .map((r, idx) => {
        const start = String(r.startDate || r.start || '').slice(0, 10);
        const end = String(r.endDate || r.end || '').slice(0, 10);
        if (!start || !end) return null;
        const team = String(r.team ?? r.teamId ?? r.set ?? r.teamNum ?? '').trim();
        const roundNo = r.round || r.roundNo || (idx + 1);
        return {
          key: `${start}_${end}_${team || roundNo}`,
          roundNo,
          team,
          start,
          end,
          label: r.label || `รอบที่ ${roundNo}${team ? ` · ชุด ${team}` : ''}`
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.start.localeCompare(b.start));

    // กรณียังไม่ได้ตั้งตารางรอบใน config/roster.schedule -> สร้างรอบ 14 วันย้อนหลังอัตโนมัติ (อาทิตย์ถึงอาทิตย์)
    if (!rounds.length) {
      const nowD = new Date();
      const backToSun = nowD.getDay();
      const thisSun = addDaysISO(today, -backToSun);
      rounds = [];
      for (let k = 3; k >= 0; k--) {
        const s = addDaysISO(thisSun, -14 * k);
        const e = addDaysISO(s, 13);
        rounds.push({
          key: `auto_${s}_${e}`,
          roundNo: 4 - k,
          team: '',
          start: s,
          end: e,
          label: `รอบ 14 วัน (${formatThaiDate(s)} – ${formatThaiDate(e)})`
        });
      }
    }

    this.biweeklyRounds = rounds;
    const hitIdx = rounds.findIndex(r => today >= r.start && today <= r.end);
    if (hitIdx >= 0) {
      this.selectedRoundIdx = hitIdx;
    } else {
      const pastIdx = rounds.reduce((acc, r, i) => (r.start <= today ? i : acc), -1);
      this.selectedRoundIdx = pastIdx >= 0 ? pastIdx : Math.max(0, rounds.length - 1);
    }
  },

  async ensureBiweeklyLoaded(force = false) {
    if (!this.biweeklyRounds.length) this.buildBiweeklyRoundsList();
    const round = this.biweeklyRounds[this.selectedRoundIdx];
    if (!round) return;
    if (!force && this.biweeklyCache[round.key]) return;
    if (this.biweeklyLoading) return;

    this.biweeklyLoading = true;
    this.scheduleAppRender();
    try {
      await this.loadStaticStudents();
      await this.ensureAllMedicalLoaded();
      const data = await this.loadBiweeklyRoundData(round);
      this.biweeklyCache[round.key] = data;
    } catch (err) {
      this.app.toast(`โหลดข้อมูลรอบ 2 สัปดาห์ไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.biweeklyLoading = false;
      this.scheduleAppRender();
    }
  },

  async loadBiweeklyRoundData(round) {
    const days = getDaysRangeISO(round.start, round.end);
    const feverTh = Number(this.app.getCfg().feverThreshold) || 37.5;
    const rosterInfoStart = this.getDormRosterForDate(round.start);
    const rosterSubs = Array.isArray(this.app?.roster?.substitutes) ? this.app.roster.substitutes : [];

    // โหลดเอกสารรายวันแบบ Batch (แบ่งชุดละ 5 วันเพื่อลดภาระพร้อมกัน)
    const pubByDayDorm = {};
    const privByDayDorm = {};
    const idBookByDay = {};
    const casesByDay = {};

    for (let i = 0; i < days.length; i += 5) {
      const chunk = days.slice(i, i + 5);
      await Promise.all(chunk.map(async iso => {
        const [pubs, privs, idDoc, casesRows] = await Promise.all([
          Promise.all(DORMS.map(dm => FB.getDocOnce(['dailyDormPublic', `${iso}_${dm.id}`]).catch(() => null))),
          Promise.all(DORMS.map(dm => FB.getDocOnce(['dailyDormPrivate', `${iso}_${dm.id}`]).catch(() => null))),
          FB.getDocOnce(['idCardBookLogs', iso]).catch(() => null),
          FB.getDocsQuery('infirmaryCases', [where('date', '==', iso)]).catch(() => [])
        ]);
        pubByDayDorm[iso] = {};
        privByDayDorm[iso] = {};
        DORMS.forEach((dm, idx) => {
          pubByDayDorm[iso][dm.id] = pubs[idx] || {};
          privByDayDorm[iso][dm.id] = privs[idx] || {};
        });
        idBookByDay[iso] = idDoc || { dorms: {} };
        casesByDay[iso] = (casesRows || []).filter(r => !r.date || r.date === iso);
      }));
    }

    // โหลด sleepLogs ตามสัปดาห์ในรอบ + สถานะปัจจุบัน 6 หอ
    const weekIds = [...new Set(days.map(iso => getWeekId(iso)))];
    const sleepMap = {};
    await Promise.all(weekIds.map(async wk => {
      sleepMap[wk] = {};
      await Promise.all(DORMS.map(async dm => {
        sleepMap[wk][dm.id] = await FB.getDocOnce(['sleepLogs', `${wk}_${dm.id}`]).catch(() => ({}));
      }));
    }));

    const curStatusMap = {};
    await Promise.all(DORMS.map(async dm => {
      curStatusMap[dm.id] = await FB.getDocOnce(['dormCurrentStatus', dm.id]).catch(() => ({}));
    }));

    // ประมวลผล Scorecard 6 หอ + รายละเอียดรายวัน + รายการส่งมอบเวร
    const dailyMatrix = [];
    const maidWarnings = [];
    const repairsAll = [];
    const dailyNotesAll = [];
    const substitutesInRound = [];
    const next7End = addDaysISO(round.end, 7);
    const upcomingAppts = [];

    const dormCards = DORMS.map(dm => {
      const dormStudents = this.allStudents.filter(s => s.dormId === dm.id);
      const teamMembers = rosterInfoStart.byDorm?.[dm.id]?.names || [];

      // ครูนอนหอแทนที่ซ้อนทับช่วงวันที่ในรอบนี้
      const subs = rosterSubs.filter(sb => {
        const sd = sb.startDate || sb.date || '';
        const ed = sb.endDate || sb.date || sd;
        return sb.dormId === dm.id && sd && ed >= round.start && sd <= round.end;
      });
      subs.forEach(sb => {
        substitutesInRound.push({
          dm,
          subName: sb.subName || sb.substitute || sb.name || '-',
          forName: sb.forName || sb.originalName || sb.replaceFor || '-',
          startDate: sb.startDate || sb.date || '-',
          endDate: sb.endDate || sb.date || '-',
          note: sb.note || ''
        });
      });

      let morningConfirmed = 0, eveningConfirmed = 0;
      let sumInSchool = 0, daysWithCount = 0;
      let feverEvents = 0, infirmaryCount = 0, hospitalCount = 0;
      let missedMedsCount = 0, lowSleepCount = 0;
      let idSentDays = 0, idReturnedDays = 0, idMismatchDays = 0;
      const maidStats = { 'ดีมาก': 0, 'ดี': 0, 'ควรปรับปรุง': 0 };
      const seenRepairKeys = new Set();

      days.forEach(iso => {
        const pub = pubByDayDorm[iso]?.[dm.id] || {};
        const priv = privByDayDorm[iso]?.[dm.id] || {};
        const idRec = idBookByDay[iso]?.dorms?.[dm.id] || {};
        const wk = getWeekId(iso);
        const sleepEntries = sleepMap[wk]?.[dm.id]?.entriesByDate?.[iso] || priv.sleepEntries || {};

        if (pub.confirmedMorning) morningConfirmed++;
        if (pub.confirmedEvening) eveningConfirmed++;

        const cnt = pub.counts || pub.eveningSnapshot?.counts || pub.morningSnapshot?.counts;
        if (cnt && typeof cnt.inSchool === 'number') {
          sumInSchool += cnt.inSchool;
          daysWithCount++;
        }

        // นับไข้จากอุณหภูมิเช้า-เย็น
        const mTemps = pub.morningTemps || {};
        const eTemps = pub.eveningTemps || {};
        const feverIds = new Set();
        Object.entries(mTemps).forEach(([sid, val]) => { if (parseFloat(val) >= feverTh) feverIds.add(sid); });
        Object.entries(eTemps).forEach(([sid, val]) => { if (parseFloat(val) >= feverTh) feverIds.add(sid); });
        feverEvents += feverIds.size;

        // นับเคสเรือนพยาบาล / รพ. ของหอนี้ในวันนี้
        const dayCases = (casesByDay[iso] || []).filter(c => c.dormId === dm.id);
        infirmaryCount += dayCases.length;
        hospitalCount += dayCases.filter(c => normalizeCaseStatus(c.status) === 'รอส่งต่อ รพ.' || Boolean(c.hospital)).length;

        // นับกินยาไม่ครบ & นอนน้อยกว่าเกณฑ์ (เฉพาะวันที่มีการบันทึก)
        const medLogs = priv.medLogs || {};
        const hasAnyMedLog = Object.keys(medLogs).length > 0;
        if (hasAnyMedLog) {
          dormStudents.forEach(st => {
            if (pub.statuses?.[st.id] === 'AT_HOME') return;
            const meds = this.allMedicalMap?.[st.id]?.activeMeds || [];
            ['morning', 'afternoon', 'evening', 'bedtime'].forEach(mk => {
              const need = meds.some(m => m.doses && m.doses[mk]);
              if (need && medLogs?.[mk]?.[st.id] !== 'กินแล้ว') missedMedsCount++;
            });
          });
        }
        dormStudents.forEach(st => {
          const se = sleepEntries[st.id];
          const minHrs = (Number(st.age) || 12) < 12 ? 9 : 8;
          if (se && typeof se.hours === 'number' && se.hours < minHrs) lowSleepCount++;
        });

        // สมุดบัตร ปชช.
        const idSt = idRec.status || 'NONE';
        if (idSt !== 'NONE') idSentDays++;
        if (idSt === 'RETURNED_TO_DORM') idReturnedDays++;
        const sentCnt = idRec.sentCount ?? 0;
        const nurseCnt = typeof idRec.nurseReceivedCount === 'number' ? idRec.nurseReceivedCount : sentCnt;
        const expCnt = idRec.expectedCount;
        if (idSt !== 'NONE' && ((typeof expCnt === 'number' && sentCnt !== expCnt) || (idSt === 'NURSE_RECEIVED' && nurseCnt !== sentCnt))) {
          idMismatchDays++;
        }

        // ความสะอาดแม่บ้าน
        const mRate = String(pub.maidRating || '').trim();
        if (maidStats[mRate] !== undefined) maidStats[mRate]++;
        if (mRate === 'ควรปรับปรุง') {
          maidWarnings.push({ dm, date: iso, note: pub.maidNote || pub.dailyNote || 'ไม่ได้ระบุหมายเหตุ' });
        }

        // โน้ตประจำวัน
        const dNote = String(pub.dailyNote || pub.note || '').trim();
        if (dNote) dailyNotesAll.push({ dm, date: iso, note: dNote });

        // รายการแจ้งซ่อมในรอบ
        (Array.isArray(pub.repairs) ? pub.repairs : []).forEach(rp => {
          const title = String(rp?.title || rp?.text || rp?.detail || '').trim();
          if (!title) return;
          const rk = `${dm.id}_${title}`;
          if (seenRepairKeys.has(rk)) return;
          seenRepairKeys.add(rk);
          repairsAll.push({
            dm,
            date: rp.date || iso,
            title,
            urgent: Boolean(rp.urgent || rp.priority === 'ด่วน' || rp.priority === 'HIGH'),
            done: Boolean(rp.done || rp.status === 'เสร็จแล้ว')
          });
        });

        dailyMatrix.push({
          date: iso,
          dormId: dm.id,
          dormShort: dm.short,
          inSchool: cnt?.inSchool ?? '-',
          total: cnt?.total ?? dormStudents.length,
          morningOk: Boolean(pub.confirmedMorning),
          eveningOk: Boolean(pub.confirmedEvening),
          feverCount: feverIds.size,
          idStatus: idSt,
          maidRating: mRate || '-'
        });
      });

      // ดึงแจ้งซ่อมค้าง + วันนัดพบแพทย์สัปดาห์ถัดไปจาก dormCurrentStatus
      const curSt = curStatusMap[dm.id] || {};
      (Array.isArray(curSt.repairs) ? curSt.repairs : []).forEach(rp => {
        const title = String(rp?.title || rp?.text || rp?.detail || '').trim();
        if (!title) return;
        const rk = `${dm.id}_${title}`;
        if (seenRepairKeys.has(rk)) return;
        seenRepairKeys.add(rk);
        repairsAll.push({
          dm,
          date: rp.date || round.end,
          title,
          urgent: Boolean(rp.urgent || rp.priority === 'ด่วน' || rp.priority === 'HIGH'),
          done: Boolean(rp.done || rp.status === 'เสร็จแล้ว')
        });
      });

      Object.entries(curSt.appointments || {}).forEach(([sid, ap]) => {
        if (ap?.date && ap.date >= round.end && ap.date <= next7End) {
          const st = dormStudents.find(x => x.id === sid);
          upcomingAppts.push({
            dm,
            date: ap.date,
            studentName: st ? formatStudentLabel(st, 'line') : sid,
            doctor: ap.doctor || '-',
            hospital: ap.hospital || '-'
          });
        }
      });

      const dormRepairs = repairsAll.filter(r => r.dm.id === dm.id);
      return {
        dm,
        totalStudents: dormStudents.length,
        teamMembers,
        subCount: subs.length,
        totalDays: days.length,
        morningConfirmed,
        eveningConfirmed,
        avgInSchool: daysWithCount ? Math.round((sumInSchool / daysWithCount) * 10) / 10 : 0,
        feverEvents,
        infirmaryCount,
        hospitalCount,
        missedMedsCount,
        lowSleepCount,
        idSentDays,
        idReturnedDays,
        idMismatchDays,
        maidStats,
        pendingRepairs: dormRepairs.filter(r => !r.done).length,
        urgentRepairs: dormRepairs.filter(r => !r.done && r.urgent).length
      };
    });

    return {
      round,
      days,
      dormCards,
      dailyMatrix,
      substitutesInRound,
      maidWarnings,
      repairsAll,
      dailyNotesAll,
      upcomingAppts: upcomingAppts.sort((a, b) => a.date.localeCompare(b.date))
    };
  },

  selectBiweeklyRound(idx) {
    this.selectedRoundIdx = Math.max(0, Math.min(this.biweeklyRounds.length - 1, parseInt(idx, 10) || 0));
    this.ensureBiweeklyLoaded(false);
    this.app.render();
  },

  renderExecBiweeklyDormTab(root) {
    if (!this.biweeklyRounds.length) this.buildBiweeklyRoundsList();
    const round = this.biweeklyRounds[this.selectedRoundIdx];
    const cached = round ? this.biweeklyCache[round.key] : null;
    if (round && !cached && !this.biweeklyLoading) {
      this.ensureBiweeklyLoaded(false);
    }

    const df = this.biweeklyDormFilter;
    const filteredCards = cached ? cached.dormCards.filter(c => df === 'all' || c.dm.id === df) : [];
    const filteredSubs = cached ? cached.substitutesInRound.filter(s => df === 'all' || s.dm.id === df) : [];
    const filteredMaid = cached ? cached.maidWarnings.filter(m => df === 'all' || m.dm.id === df) : [];
    const filteredRepairs = cached ? cached.repairsAll.filter(r => df === 'all' || r.dm.id === df) : [];
    const filteredNotes = cached ? cached.dailyNotesAll.filter(n => df === 'all' || n.dm.id === df) : [];
    const filteredAppts = cached ? cached.upcomingAppts.filter(a => df === 'all' || a.dm.id === df) : [];

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        <section class="soft-card plp-elevated p-4 space-y-3">
          <div class="flex items-start justify-between gap-2">
            <div>
              <h2 class="plp-t-section text-ink">สรุปเวรหอนอน (รอบ 2 สัปดาห์)</h2>
              <p class="text-[11px] text-muted">ผูกตารางรอบเวรจริง · 6-Dorm Scorecard & ส่งมอบเวร</p>
            </div>
            <button type="button" onclick="window.ROLE_GOV.ensureBiweeklyLoaded(true)" ${this.biweeklyLoading ? 'disabled' : ''} class="w-9 h-9 rounded-2xl bg-[#EBF1F6] text-ink flex items-center justify-center shrink-0" title="รีเฟรชข้อมูลรอบนี้">
              <i data-lucide="refresh-cw" class="w-4 h-4 ${this.biweeklyLoading ? 'animate-spin' : ''}"></i>
            </button>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select onchange="window.ROLE_GOV.selectBiweeklyRound(this.value)" class="plp-select !min-h-[40px] text-xs font-bold">
              ${this.biweeklyRounds.map((r, i) => `<option value="${i}" ${this.selectedRoundIdx===i?'selected':''}>${esc(r.label)} (${formatThaiDate(r.start)} – ${formatThaiDate(r.end)})</option>`).join('')}
            </select>
            <select onchange="window.ROLE_GOV.biweeklyDormFilter=this.value;window.APP.render();" class="plp-select !min-h-[40px] text-xs font-bold">
              <option value="all" ${df==='all'?'selected':''}>ภาพรวมทั้ง 6 หอนอน</option>
              ${DORMS.map(dm => `<option value="${dm.id}" ${df===dm.id?'selected':''}>เฉพาะหอ${dm.full}</option>`).join('')}
            </select>
          </div>

          ${cached ? `
            <div class="grid grid-cols-3 gap-1.5 pt-1">
              <button type="button" onclick="window.ROLE_GOV.printBiweeklyDormPDF()" class="h-10 rounded-2xl bg-[#203A3C] text-white font-bold text-[11.5px] flex items-center justify-center gap-1 active:scale-95 transition">
                <i data-lucide="printer" class="w-3.5 h-3.5"></i> พิมพ์/PDF
              </button>
              <button type="button" onclick="window.ROLE_GOV.exportBiweeklyDormExcel()" class="h-10 rounded-2xl bg-[#EBF1F6] text-ink font-bold text-[11.5px] flex items-center justify-center gap-1 active:scale-95 transition">
                <i data-lucide="file-spreadsheet" class="w-3.5 h-3.5 text-[#059669]"></i> Excel 3 ชีต
              </button>
              <button type="button" onclick="window.ROLE_GOV.copyBiweeklyDormLine()" class="h-10 rounded-2xl bg-[#EBF1F6] text-ink font-bold text-[11.5px] flex items-center justify-center gap-1 active:scale-95 transition">
                <i data-lucide="copy" class="w-3.5 h-3.5 text-[#3F8897]"></i> คัดลอก LINE
              </button>
            </div>
          ` : ''}
        </section>

        ${this.biweeklyLoading || !cached ? renderSkeletonListHTML(3) : `
          <!-- 6-Dorm Scorecard -->
          <div class="space-y-3">
            ${filteredCards.map(c => {
              const maidWarn = c.maidStats['ควรปรับปรุง'] || 0;
              return `
                <section class="soft-card overflow-hidden">
                  <div class="px-4 py-2.5 flex items-center justify-between gap-2" style="background:${c.dm.soft};border-left:5px solid ${c.dm.main};">
                    <div class="min-w-0">
                      <h3 class="plp-t-card text-ink truncate">หอ${c.dm.full}</h3>
                      <p class="text-[11px] text-ink/80 truncate">ครูเวร: ${esc(c.teamMembers.join(', ') || 'ยังไม่กำหนดในตาราง')}</p>
                    </div>
                    ${c.subCount ? `<span class="plp-badge !bg-purple-100 !text-purple-900 shrink-0 tnums">นอนแทน ${c.subCount} ครั้ง</span>` : ''}
                  </div>
                  <div class="p-3.5 bg-white space-y-2.5 tnums">
                    <div class="grid grid-cols-4 gap-1.5 text-center">
                      <div class="p-2 rounded-xl bg-[#F2F7FD]">
                        <b class="text-sm text-ink">${c.morningConfirmed}/${c.totalDays}</b>
                        <p class="text-[10px] text-muted">ส่งยอดเช้า</p>
                      </div>
                      <div class="p-2 rounded-xl bg-[#F2F7FD]">
                        <b class="text-sm text-ink">${c.eveningConfirmed}/${c.totalDays}</b>
                        <p class="text-[10px] text-muted">ส่งยอดเย็น</p>
                      </div>
                      <div class="p-2 rounded-xl ${c.feverEvents ? 'bg-rose-50' : 'bg-[#ECFDF5]'}">
                        <b class="text-sm ${c.feverEvents ? 'text-rose-700' : 'text-[#065F46]'}">${c.feverEvents}</b>
                        <p class="text-[10px] text-muted">ไข้/พยบ.(${c.infirmaryCount})</p>
                      </div>
                      <div class="p-2 rounded-xl ${c.idMismatchDays ? 'bg-amber-50' : 'bg-[#F2F7FD]'}">
                        <b class="text-sm text-ink">${c.idReturnedDays}/${c.idSentDays}</b>
                        <p class="text-[10px] text-muted">คืนบัตร ปชช.</p>
                      </div>
                    </div>

                    <div class="flex flex-wrap gap-1.5 text-[11px]">
                      <span class="plp-badge plp-badge-neutral">เฉลี่ยอยู่หอ ${c.avgInSchool}/${c.totalStudents} คน</span>
                      ${c.hospitalCount ? `<span class="plp-badge plp-badge-red">ส่งต่อ รพ. ${c.hospitalCount}</span>` : ''}
                      ${c.missedMedsCount ? `<span class="plp-badge plp-badge-amber">ยาไม่ครบ ${c.missedMedsCount}</span>` : ''}
                      ${c.lowSleepCount ? `<span class="plp-badge !bg-purple-50 !text-purple-900">นอนน้อย ${c.lowSleepCount}</span>` : ''}
                      ${c.idMismatchDays ? `<span class="plp-badge plp-badge-red">บัตรยอดไม่ตรง ${c.idMismatchDays} วัน</span>` : ''}
                      <span class="plp-badge ${maidWarn ? 'plp-badge-amber' : 'plp-badge-green'}">แม่บ้าน: ดีมาก ${c.maidStats['ดีมาก']} · ดี ${c.maidStats['ดี']} · ปรับปรุง ${maidWarn}</span>
                      ${c.pendingRepairs ? `<span class="plp-badge ${c.urgentRepairs ? 'plp-badge-red' : 'plp-badge-amber'}">ซ่อมค้าง ${c.pendingRepairs}${c.urgentRepairs ? ` (ด่วน ${c.urgentRepairs})` : ''}</span>` : ''}
                    </div>
                  </div>
                </section>
              `;
            }).join('')}
          </div>

          <!-- ประวัติการนอนหอแทนในรอบนี้ -->
          <section class="soft-card p-4 space-y-2">
            <h3 class="plp-t-card text-ink tnums">บันทึกการนอนหอแทนในรอบนี้ (${filteredSubs.length})</h3>
            ${filteredSubs.map(s => `
              <div class="p-2.5 rounded-xl bg-purple-50/75 text-purple-950 flex items-center justify-between gap-2">
                <div>
                  <b>หอ${esc(s.dm.short)}:</b> ${esc(s.subName)} <span class="text-muted">(แทน ${esc(s.forName)})</span>
                  ${s.note ? `<p class="text-[10.5px] text-purple-900/80">${esc(s.note)}</p>` : ''}
                </div>
                <span class="text-[11px] font-bold shrink-0 tnums">${formatThaiDate(s.startDate)}${s.endDate && s.endDate !== s.startDate ? `–${formatThaiDate(s.endDate)}` : ''}</span>
              </div>
            `).join('') || '<p class="text-muted">ไม่มีรายการนอนหอแทนในรอบนี้</p>'}
          </section>

          <!-- แม่บ้านควรปรับปรุง & รายการแจ้งซ่อม -->
          ${(filteredMaid.length || filteredRepairs.length) ? `
            <section class="soft-card p-4 space-y-2.5">
              <h3 class="plp-t-card text-ink">ประเด็นแม่บ้านควรปรับปรุง & งานแจ้งซ่อม</h3>
              ${filteredMaid.map(m => `
                <div class="p-2.5 rounded-xl bg-amber-50 text-amber-950">
                  <b>[แม่บ้านควรปรับปรุง · หอ${esc(m.dm.short)} · ${formatThaiDate(m.date)}]</b> ${esc(m.note)}
                </div>
              `).join('')}
              ${filteredRepairs.map(r => `
                <div class="p-2.5 rounded-xl ${r.done ? 'bg-[#ECFDF5] text-[#065F46]' : r.urgent ? 'bg-rose-50 text-rose-900' : 'bg-[#F2F7FD] text-ink'} flex items-center justify-between gap-2">
                  <span><b>[หอ${esc(r.dm.short)}${r.urgent ? ' · ด่วน' : ''}]</b> ${esc(r.title)}</span>
                  <span class="plp-badge ${r.done ? 'plp-badge-green' : r.urgent ? 'plp-badge-red' : 'plp-badge-amber'} shrink-0 text-[10px]">${r.done ? 'เสร็จแล้ว' : 'รอซ่อม'}</span>
                </div>
              `).join('')}
            </section>
          ` : ''}

          <!-- ส่งมอบเวรชุดถัดไป: วันนัดแพทย์สัปดาห์หน้า & โน้ตประจำวัน -->
          ${(filteredAppts.length || filteredNotes.length) ? `
            <section class="soft-card p-4 space-y-2.5">
              <h3 class="plp-t-card text-ink">ข้อมูลส่งมอบเวรชุดถัดไป</h3>
              ${filteredAppts.length ? `
                <div class="space-y-1">
                  <p class="font-bold text-[#3F8897]">วันนัดพบแพทย์ในสัปดาห์ถัดไป (${filteredAppts.length})</p>
                  ${filteredAppts.map(a => `
                    <div class="p-2 rounded-xl bg-[#E6F1F4] flex items-center justify-between gap-2">
                      <span><b>หอ${esc(a.dm.short)}</b> · ${esc(a.studentName)} (${esc(a.doctor)} / ${esc(a.hospital)})</span>
                      <span class="font-bold shrink-0 tnums">${formatThaiDate(a.date)}</span>
                    </div>
                  `).join('')}
                </div>
              ` : ''}
              ${filteredNotes.length ? `
                <div class="space-y-1 pt-1">
                  <p class="font-bold text-ink">โน้ตประจำวันจากครูหอ (${filteredNotes.length})</p>
                  ${filteredNotes.slice(0, 12).map(n => `
                    <div class="p-2 rounded-xl bg-[#F2F7FD]"><b style="color:${n.dm.main};">หอ${esc(n.dm.short)} (${formatThaiDate(n.date)}):</b> ${esc(n.note)}</div>
                  `).join('')}
                </div>
              ` : ''}
            </section>
          ` : ''}
        `}
      </div>
    `;
  },

  printBiweeklyDormPDF() {
    const round = this.biweeklyRounds[this.selectedRoundIdx];
    const cached = round ? this.biweeklyCache[round.key] : null;
    if (!cached) return;
    const df = this.biweeklyDormFilter;
    const cards = cached.dormCards.filter(c => df === 'all' || c.dm.id === df);
    const subs = cached.substitutesInRound.filter(s => df === 'all' || s.dm.id === df);
    const maids = cached.maidWarnings.filter(m => df === 'all' || m.dm.id === df);
    const repairs = cached.repairsAll.filter(r => df === 'all' || r.dm.id === df);
    const appts = cached.upcomingAppts.filter(a => df === 'all' || a.dm.id === df);
    const schoolName = this.app.getCfg().schoolName || 'โรงเรียนพิษณุโลกปัญญานุกูล';

    const html = `
      <h1>รายงานสรุปผลการปฏิบัติหน้าที่ครูเวรหอนอน (รอบ 2 สัปดาห์)</h1>
      <div class="sub">${esc(schoolName)} · ${esc(round.label)} (${esc(this.formatFormalThaiDate(round.start))} ถึง ${esc(this.formatFormalThaiDate(round.end))})</div>

      <h2>1. ดัชนีความเรียบร้อยรายหอนอน (Scorecard ${cached.days.length} วัน)</h2>
      <table>
        <thead>
          <tr>
            <th>หอนอน</th><th>ครูเวรประจำรอบ</th><th>ส่งยอด เช้า/เย็น</th><th>เฉลี่ยอยู่หอ</th>
            <th>ไข้ / พยบ. / รพ.</th><th>ยาไม่ครบ / นอนน้อย</th><th>สมุดบัตร ปชช.</th><th>แม่บ้าน (ปรับปรุง)</th><th>ซ่อมค้าง</th>
          </tr>
        </thead>
        <tbody>
          ${cards.map(c => `
            <tr>
              <td class="b">หอ${esc(c.dm.full)}</td>
              <td>${esc(c.teamMembers.join(', ') || '-')}</td>
              <td class="tc">${c.morningConfirmed}/${c.totalDays} · ${c.eveningConfirmed}/${c.totalDays}</td>
              <td class="tc">${c.avgInSchool}/${c.totalStudents}</td>
              <td class="tc">${c.feverEvents} / ${c.infirmaryCount} / ${c.hospitalCount}</td>
              <td class="tc">${c.missedMedsCount} / ${c.lowSleepCount}</td>
              <td class="tc">คืน ${c.idReturnedDays}/${c.idSentDays}${c.idMismatchDays ? ` (ไม่ตรง ${c.idMismatchDays})` : ''}</td>
              <td class="tc ${c.maidStats['ควรปรับปรุง'] ? 'amber' : 'green'}">${c.maidStats['ควรปรับปรุง']}</td>
              <td class="tc ${c.urgentRepairs ? 'red' : ''}">${c.pendingRepairs}${c.urgentRepairs ? ` (ด่วน ${c.urgentRepairs})` : ''}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>

      <h2>2. ประวัติการนอนหอแทนในรอบนี้ (${subs.length} รายการ)</h2>
      ${subs.length ? `
        <table>
          <thead><tr><th>หอนอน</th><th>ผู้นอนหอแทน</th><th>แทนครูเวร</th><th>วันที่</th><th>หมายเหตุ</th></tr></thead>
          <tbody>
            ${subs.map(s => `<tr><td class="b">หอ${esc(s.dm.short)}</td><td>${esc(s.subName)}</td><td>${esc(s.forName)}</td><td class="tc">${formatThaiDate(s.startDate)}${s.endDate !== s.startDate ? `–${formatThaiDate(s.endDate)}` : ''}</td><td>${esc(s.note || '-')}</td></tr>`).join('')}
          </tbody>
        </table>
      ` : '<p>ไม่มีรายการนอนหอแทนในรอบนี้</p>'}

      <h2>3. ประเด็นที่ต้องสั่งการและส่งมอบเวรชุดถัดไป</h2>
      <table>
        <tbody>
          <tr><td class="b" style="width:26%;">แม่บ้านควรปรับปรุง (${maids.length})</td><td>${maids.length ? maids.map(m => `• หอ${esc(m.dm.short)} (${formatThaiDate(m.date)}): ${esc(m.note)}`).join('<br>') : 'ไม่มี'}</td></tr>
          <tr><td class="b">รายการแจ้งซ่อม (${repairs.length})</td><td>${repairs.length ? repairs.map(r => `• หอ${esc(r.dm.short)} [${r.done ? 'เสร็จแล้ว' : r.urgent ? 'ด่วน/รอซ่อม' : 'รอซ่อม'}]: ${esc(r.title)}`).join('<br>') : 'ไม่มี'}</td></tr>
          <tr><td class="b">นัดพบแพทย์สัปดาห์ถัดไป (${appts.length})</td><td>${appts.length ? appts.map(a => `• ${formatThaiDate(a.date)} หอ${esc(a.dm.short)} ${esc(a.studentName)} (${esc(a.doctor)} / ${esc(a.hospital)})`).join('<br>') : 'ไม่มี'}</td></tr>
        </tbody>
      </table>

      <div class="comment-box"><b>ความเห็น / ข้อสั่งการผู้อำนวยการ:</b></div>

      <div class="sign-grid" style="grid-template-columns:repeat(3,1fr);">
        <div class="sign-box"><div class="sign-line"></div><div>(........................................)</div><div>ตัวแทนครูเวรหอนอน</div></div>
        <div class="sign-box"><div class="sign-line"></div><div>(........................................)</div><div>หัวหน้างานหอนอน</div></div>
        <div class="sign-box"><div class="sign-line"></div><div>(........................................)</div><div>ผู้อำนวยการโรงเรียน</div></div>
      </div>
    `;
    const ok = openA4PrintWindow(`สรุปเวรหอนอน_${round.start}_${round.end}`, html, true);
    if (!ok) this.app.toast('เบราว์เซอร์บล็อกหน้าต่างพิมพ์ กรุณาอนุญาต Pop-up ค่ะ', 'error');
  },

  exportBiweeklyDormExcel() {
    if (!window.XLSX) return this.app.toast('กำลังโหลดตัวสร้างไฟล์ Excel กรุณาลองอีกครั้งค่ะ', 'error');
    const round = this.biweeklyRounds[this.selectedRoundIdx];
    const cached = round ? this.biweeklyCache[round.key] : null;
    if (!cached) return;
    const df = this.biweeklyDormFilter;
    const cards = cached.dormCards.filter(c => df === 'all' || c.dm.id === df);
    const subs = cached.substitutesInRound.filter(s => df === 'all' || s.dm.id === df);
    const matrix = cached.dailyMatrix.filter(m => df === 'all' || m.dormId === df);

    const sheet1 = [
      ['รายงานสรุปเวรหอนอน (รอบ 2 สัปดาห์)', round.label, `${formatThaiDate(round.start)} – ${formatThaiDate(round.end)}`],
      [],
      ['หอนอน', 'ครูเวรประจำรอบ', 'ส่งยอดเช้า', 'ส่งยอดเย็น', 'เฉลี่ยอยู่หอ', 'ไข้(ครั้ง)', 'เรือนพยบ.', 'ส่งต่อ รพ.', 'ยาไม่ครบ', 'นอนน้อย', 'ส่งบัตร ปชช.', 'หอรับคืนบัตร', 'บัตรไม่ตรง', 'แม่บ้านปรับปรุง', 'ซ่อมค้าง'],
      ...cards.map(c => [
        `หอ${c.dm.full}`, c.teamMembers.join(', ') || '-', `${c.morningConfirmed}/${c.totalDays}`, `${c.eveningConfirmed}/${c.totalDays}`,
        c.avgInSchool, c.feverEvents, c.infirmaryCount, c.hospitalCount, c.missedMedsCount, c.lowSleepCount,
        c.idSentDays, c.idReturnedDays, c.idMismatchDays, c.maidStats['ควรปรับปรุง'], c.pendingRepairs
      ]),
      [],
      ['บันทึกการนอนหอแทนในรอบนี้'],
      ['หอนอน', 'ผู้นอนหอแทน', 'แทนครูเวร', 'เริ่มวันที่', 'ถึงวันที่', 'หมายเหตุ'],
      ...subs.map(s => [`หอ${s.dm.short}`, s.subName, s.forName, formatThaiDate(s.startDate), formatThaiDate(s.endDate), s.note || '-'])
    ];

    const sheet2 = [
      ['วันที่', 'หอนอน', 'อยู่ รร.', 'ทั้งหมด', 'ยืนยันเช้า', 'ยืนยันเย็น', 'พบไข้(คน)', 'สถานะบัตร ปชช.', 'ความสะอาดแม่บ้าน'],
      ...matrix.map(m => [formatThaiDate(m.date), `หอ${m.dormShort}`, m.inSchool, m.total, m.morningOk ? 'ส่งแล้ว' : 'ยังไม่ส่ง', m.eveningOk ? 'ส่งแล้ว' : 'ยังไม่ส่ง', m.feverCount, m.idStatus, m.maidRating])
    ];

    const sheet3 = [
      ['หมวด', 'วันที่', 'หอนอน', 'รายละเอียด', 'สถานะ'],
      ...cached.maidWarnings.filter(x => df === 'all' || x.dm.id === df).map(m => ['แม่บ้านควรปรับปรุง', formatThaiDate(m.date), `หอ${m.dm.short}`, m.note, 'ควรปรับปรุง']),
      ...cached.repairsAll.filter(x => df === 'all' || x.dm.id === df).map(r => ['แจ้งซ่อม', formatThaiDate(r.date), `หอ${r.dm.short}`, r.title, r.done ? 'เสร็จแล้ว' : r.urgent ? 'ด่วน/รอซ่อม' : 'รอซ่อม']),
      ...cached.dailyNotesAll.filter(x => df === 'all' || x.dm.id === df).map(n => ['โน้ตประจำวัน', formatThaiDate(n.date), `หอ${n.dm.short}`, n.note, '-'])
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheet1), 'Scorecard_6หอ_นอนแทน');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheet2), 'รายละเอียด_14วัน');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheet3), 'แม่บ้าน_แจ้งซ่อม_โน้ต');
    XLSX.writeFile(wb, `สรุปเวรหอนอน_2สัปดาห์_${round.start}_${round.end}.xlsx`);
    this.app.toast('ส่งออกไฟล์ Excel สรุปเวรหอนอน 3 ชีตเรียบร้อยแล้วค่ะ', 'success');
  },

  copyBiweeklyDormLine() {
    const round = this.biweeklyRounds[this.selectedRoundIdx];
    const cached = round ? this.biweeklyCache[round.key] : null;
    if (!cached) return;
    const df = this.biweeklyDormFilter;
    const cards = cached.dormCards.filter(c => df === 'all' || c.dm.id === df);
    const subs = cached.substitutesInRound.filter(s => df === 'all' || s.dm.id === df);
    const particle = this.app.profile?.particle || 'ค่ะ';

    const lines = [
      `สรุปผลการปฏิบัติหน้าที่ครูเวรหอนอน ${round.label}`,
      `ช่วงวันที่ ${this.formatFormalThaiDate(round.start)} ถึง ${this.formatFormalThaiDate(round.end)}`,
      ''
    ];
    cards.forEach((c, i) => {
      lines.push(`${i + 1}. หอ${c.dm.short} ส่งยอดเช้า ${c.morningConfirmed}/${c.totalDays} เย็น ${c.eveningConfirmed}/${c.totalDays} เฉลี่ยอยู่หอ ${c.avgInSchool} คน ไข้ ${c.feverEvents} ส่งต่อ รพ. ${c.hospitalCount} คืนบัตร ${c.idReturnedDays}/${c.idSentDays}${c.pendingRepairs ? ` ซ่อมค้าง ${c.pendingRepairs}` : ''}`);
    });
    if (subs.length) {
      lines.push('', `บันทึกนอนหอแทน จำนวน ${subs.length} รายการ:`);
      subs.forEach((s, i) => lines.push(`${i + 1}. หอ${s.dm.short} ${s.subName} แทน ${s.forName} (${formatThaiDate(s.startDate)})`));
    }
    lines.push('', `ขอบคุณ${particle} 🙏🏻`);
    this.app.copyText(lines.join('\n'));
  },

  /* ========================================================================
   * CLERK TAB 1: เช็คชื่อรายเดือน (ตาราง A4 & Excel .xlsx)
   * ======================================================================== */
  async loadClerkMonthlyData(force = false) {
    const yCE = (Number(this.clerkYearBE) || (new Date().getFullYear() + 543)) - 543;
    const mIdx = Number(this.clerkMonthIdx) || 0;
    const ym = `${yCE}-${String(mIdx + 1).padStart(2, '0')}`;
    if (!force && this.clerkCache[ym]) return;
    if (this.clerkLoading) return;

    this.clerkLoading = true;
    this.scheduleAppRender();
    try {
      await this.loadStaticStudents();
      const daysInMonth = new Date(yCE, mIdx + 1, 0).getDate();
      const today = todayISO();
      const days = [];
      for (let d = 1; d <= daysInMonth; d++) {
        const iso = `${ym}-${String(d).padStart(2, '0')}`;
        if (iso <= today) days.push(iso);
      }

      const dormDaysMap = {};
      const gateDaysMap = {};
      for (let i = 0; i < days.length; i += 6) {
        const chunk = days.slice(i, i + 6);
        await Promise.all(chunk.map(async iso => {
          const [pubs, gDoc] = await Promise.all([
            Promise.all(DORMS.map(dm => FB.getDocOnce(['dailyDormPublic', `${iso}_${dm.id}`]).catch(() => null))),
            FB.getDocOnce(['dailyGate', iso]).catch(() => null)
          ]);
          dormDaysMap[iso] = {};
          DORMS.forEach((dm, idx) => { dormDaysMap[iso][dm.id] = pubs[idx] || {}; });
          gateDaysMap[iso] = gDoc || { records: {} };
        }));
      }

      const studentRows = this.allStudents.map(st => {
        let present = 0, late = 0, homeOrAbsent = 0, medical = 0;
        days.forEach(iso => {
          if (st.isDayStudent) {
            const r = gateDaysMap[iso]?.records?.[st.id];
            if (!r || !r.status) return;
            if (r.status === 'ABSENT') homeOrAbsent++;
            else if (r.status === 'LATE' || r.isLate) { present++; late++; }
            else present++;
          } else {
            const pub = dormDaysMap[iso]?.[st.dormId];
            if (!pub || (!pub.confirmedMorning && !pub.confirmedEvening && !pub.statuses)) return;
            const s = pub.statuses?.[st.id] || 'IN_SCHOOL';
            if (s === 'AT_HOME') homeOrAbsent++;
            else if (s === 'HOSPITAL' || s === 'INFIRMARY') { medical++; present++; }
            else present++;
          }
        });
        return { st, present, late, homeOrAbsent, medical };
      });

      this.clerkCache[ym] = { ym, days, studentRows };
    } catch (err) {
      this.app.toast(`โหลดข้อมูลเช็คชื่อรายเดือนไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.clerkLoading = false;
      this.scheduleAppRender();
    }
  },

  renderClerkMonthlyTab(root) {
    const yCE = (Number(this.clerkYearBE) || (new Date().getFullYear() + 543)) - 543;
    const ym = `${yCE}-${String((Number(this.clerkMonthIdx) || 0) + 1).padStart(2, '0')}`;
    const data = this.clerkCache[ym] || null;
    if (!data && !this.clerkLoading) this.loadClerkMonthlyData(false);

    const curYearBE = new Date().getFullYear() + 543;
    const years = [curYearBE - 1, curYearBE, curYearBE + 1];
    const rows = data ? data.studentRows.filter(r => this.clerkDormFilter === 'all' || r.st.dormId === this.clerkDormFilter) : [];

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        <section class="soft-card plp-elevated p-4 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <div>
              <h2 class="plp-t-section text-ink">สรุปเช็คชื่อรายเดือน (งานธุรการ)</h2>
              <p class="text-[11px] text-muted">รวมนักเรียนประจำ 6 หอ และไป-กลับ (มาเรียน / สาย / กลับบ้าน-ลา)</p>
            </div>
            <button type="button" onclick="window.ROLE_GOV.loadClerkMonthlyData(true)" ${this.clerkLoading ? 'disabled' : ''} class="w-9 h-9 rounded-2xl bg-[#EBF1F6] text-ink flex items-center justify-center shrink-0">
              <i data-lucide="refresh-cw" class="w-4 h-4 ${this.clerkLoading ? 'animate-spin' : ''}"></i>
            </button>
          </div>

          <div class="grid grid-cols-3 gap-2">
            <select onchange="window.ROLE_GOV.clerkMonthIdx=parseInt(this.value,10);window.ROLE_GOV.loadClerkMonthlyData(false);window.APP.render();" class="plp-select !min-h-[40px] text-xs font-bold">
              ${THAI_MONTHS_FULL.map((m, i) => `<option value="${i}" ${this.clerkMonthIdx===i?'selected':''}>${m}</option>`).join('')}
            </select>
            <select onchange="window.ROLE_GOV.clerkYearBE=parseInt(this.value,10);window.ROLE_GOV.loadClerkMonthlyData(false);window.APP.render();" class="plp-select !min-h-[40px] text-xs font-bold tnums">
              ${years.map(y => `<option value="${y}" ${this.clerkYearBE===y?'selected':''}>พ.ศ. ${y}</option>`).join('')}
            </select>
            <select onchange="window.ROLE_GOV.clerkDormFilter=this.value;window.APP.render();" class="plp-select !min-h-[40px] text-xs font-bold">
              <option value="all">ทุกกลุ่ม</option>
              ${DORMS.map(dm => `<option value="${dm.id}" ${this.clerkDormFilter===dm.id?'selected':''}>หอ${dm.short}</option>`).join('')}
              <option value="day" ${this.clerkDormFilter==='day'?'selected':''}>ไป-กลับ</option>
            </select>
          </div>

          ${data ? `
            <div class="grid grid-cols-2 gap-2">
              <button type="button" onclick="window.ROLE_GOV.printClerkMonthlyPDF()" class="h-10 rounded-2xl bg-[#203A3C] text-white font-bold flex items-center justify-center gap-1.5">
                <i data-lucide="printer" class="w-4 h-4"></i> พิมพ์ตาราง A4
              </button>
              <button type="button" onclick="window.ROLE_GOV.exportClerkMonthlyExcel()" class="h-10 rounded-2xl bg-[#EBF1F6] text-ink font-bold flex items-center justify-center gap-1.5">
                <i data-lucide="file-spreadsheet" class="w-4 h-4 text-[#059669]"></i> ส่งออก Excel
              </button>
            </div>
          ` : ''}
        </section>

        ${this.clerkLoading || !data ? renderSkeletonListHTML(3) : `
          <section class="soft-card overflow-hidden">
            <div class="px-4 py-2.5 bg-[#EBF1F6] flex items-center justify-between">
              <b class="text-ink tnums">รายชื่อ (${rows.length} คน · เก็บข้อมูล ${data.days.length} วัน)</b>
            </div>
            <div class="overflow-x-auto bg-white">
              <table class="w-full text-[11.5px] tnums">
                <thead class="bg-[#F2F7FD] text-muted">
                  <tr>
                    <th class="py-2 px-3 text-left">นักเรียน</th>
                    <th class="py-2 px-2 text-center">มา/อยู่</th>
                    <th class="py-2 px-2 text-center">สาย</th>
                    <th class="py-2 px-2 text-center">บ้าน/ลา</th>
                    <th class="py-2 px-2 text-center">พยบ./รพ.</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-line/60">
                  ${rows.slice(0, 120).map((r, i) => `
                    <tr>
                      <td class="py-2 px-3">
                        <p class="font-bold text-ink">${i + 1}. ${esc(r.st.nickname)} · ${esc(r.st.fullNameNoTitle)}</p>
                        <p class="text-[10.5px] text-muted">${esc(r.st.className || '-')} · ${r.st.isDayStudent ? 'ไป-กลับ' : `หอ${esc(r.st.dormShort)}`}</p>
                      </td>
                      <td class="py-2 px-2 text-center font-bold text-emerald-700">${r.present}</td>
                      <td class="py-2 px-2 text-center font-bold ${r.late ? 'text-amber-700' : 'text-muted'}">${r.late}</td>
                      <td class="py-2 px-2 text-center font-bold text-ink">${r.homeOrAbsent}</td>
                      <td class="py-2 px-2 text-center font-bold ${r.medical ? 'text-rose-700' : 'text-muted'}">${r.medical}</td>
                    </tr>
                  `).join('') || '<tr><td colspan="5" class="p-6 text-center text-muted">ไม่พบข้อมูล</td></tr>'}
                </tbody>
              </table>
            </div>
          </section>
        `}
      </div>
    `;
  },

  printClerkMonthlyPDF() {
    const yCE = (Number(this.clerkYearBE) || (new Date().getFullYear() + 543)) - 543;
    const ym = `${yCE}-${String((Number(this.clerkMonthIdx) || 0) + 1).padStart(2, '0')}`;
    const data = this.clerkCache[ym];
    if (!data) return;
    const rows = data.studentRows.filter(r => this.clerkDormFilter === 'all' || r.st.dormId === this.clerkDormFilter);
    const schoolName = this.app.getCfg().schoolName || 'โรงเรียนพิษณุโลกปัญญานุกูล';
    const html = `
      <h1>รายงานสรุปการมาเรียนนักเรียนประจำเดือน ${THAI_MONTHS_FULL[this.clerkMonthIdx]} พ.ศ. ${this.clerkYearBE}</h1>
      <div class="sub">${esc(schoolName)} · จำนวน ${rows.length} คน (รวม ${data.days.length} วัน)</div>
      <table>
        <thead><tr><th>ที่</th><th>ชื่อ-นามสกุล</th><th>ชั้น</th><th>หอ/ประเภท</th><th>มาเรียน/อยู่หอ</th><th>มาสาย</th><th>กลับบ้าน/ลา</th><th>พยบ./รพ.</th></tr></thead>
        <tbody>
          ${rows.map((r, i) => `
            <tr>
              <td class="tc">${i + 1}</td>
              <td>${esc(r.st.fullName || r.st.fullNameNoTitle)} (${esc(r.st.nickname)})</td>
              <td class="tc">${esc(r.st.className || '-')}</td>
              <td class="tc">${r.st.isDayStudent ? 'ไป-กลับ' : `หอ${esc(r.st.dormShort)}`}</td>
              <td class="tc green">${r.present}</td>
              <td class="tc ${r.late ? 'amber' : ''}">${r.late}</td>
              <td class="tc">${r.homeOrAbsent}</td>
              <td class="tc ${r.medical ? 'red' : ''}">${r.medical}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
      <div class="sign-grid">
        <div class="sign-box"><div class="sign-line"></div><div>(........................................)</div><div>เจ้าหน้าที่ธุรการ / ผู้จัดทำ</div></div>
        <div class="sign-box"><div class="sign-line"></div><div>(........................................)</div><div>ผู้อำนวยการโรงเรียน</div></div>
      </div>
    `;
    const ok = openA4PrintWindow(`สรุปเช็คชื่อรายเดือน_${ym}`, html, false);
    if (!ok) this.app.toast('เบราว์เซอร์บล็อกหน้าต่างพิมพ์ กรุณาอนุญาต Pop-up ค่ะ', 'error');
  },

  exportClerkMonthlyExcel() {
    if (!window.XLSX) return this.app.toast('กำลังโหลดตัวสร้างไฟล์ Excel กรุณาลองอีกครั้งค่ะ', 'error');
    const yCE = (Number(this.clerkYearBE) || (new Date().getFullYear() + 543)) - 543;
    const ym = `${yCE}-${String((Number(this.clerkMonthIdx) || 0) + 1).padStart(2, '0')}`;
    const data = this.clerkCache[ym];
    if (!data) return;
    const rows = data.studentRows.filter(r => this.clerkDormFilter === 'all' || r.st.dormId === this.clerkDormFilter);
    const aoa = [
      ['สรุปเช็คชื่อรายเดือน', `${THAI_MONTHS_FULL[this.clerkMonthIdx]} ${this.clerkYearBE}`],
      [],
      ['ที่', 'รหัส', 'ชื่อ-นามสกุล', 'ชื่อเล่น', 'ชั้นทะเบียน', 'ห้องคละ', 'หอนอน/ประเภท', 'มาเรียน/อยู่หอ', 'มาสาย', 'กลับบ้าน/ลา', 'พยบ./รพ.'],
      ...rows.map((r, i) => [
        i + 1, r.st.id, r.st.fullName || r.st.fullNameNoTitle, r.st.nickname, r.st.className || '-', r.st.studyRoom || '-',
        r.st.isDayStudent ? 'ไป-กลับ' : `หอ${r.st.dormShort}`, r.present, r.late, r.homeOrAbsent, r.medical
      ])
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), `เช็คชื่อ_${ym}`);
    XLSX.writeFile(wb, `สรุปเช็คชื่อรายเดือน_${ym}.xlsx`);
    this.app.toast('ส่งออกไฟล์ Excel เช็คชื่อรายเดือนเรียบร้อยแล้วค่ะ', 'success');
  },

  /* ========================================================================
   * CLERK TAB 2: ตรวจบันทึกเวรประจำวันย้อนหลัง (ใครรับ–ส่งกี่โมง / อยู่แทนใคร)
   * ======================================================================== */
  async loadClerkDutyAudit(daysCount = this.clerkAuditDays) {
    this.clerkAuditDays = Number(daysCount) || 7;
    this.clerkAuditLoading = true;
    this.scheduleAppRender();
    try {
      const today = todayISO();
      const dates = [];
      for (let i = 0; i < this.clerkAuditDays; i++) dates.push(addDaysISO(today, -i));
      const docs = await Promise.all(dates.map(iso => FB.getDocOnce(['dailyDuty', iso]).catch(() => null)));
      this.clerkAuditRows = dates.map((iso, idx) => {
        const d = docs[idx] || {};
        const team = resolveDailyDutyTeam(this.app.roster, iso, '12:00', this.app.getCfg());
        const mMap = d.morning || {};
        const eMap = d.evening || {};
        const mDone = DORMS.filter(dm => mMap[dm.id]?.done).length;
        const eDone = DORMS.filter(dm => eMap[dm.id]?.done).length;
        const actors = new Set();
        const subs = new Set();
        DORMS.forEach(dm => {
          [mMap[dm.id], eMap[dm.id]].forEach(rec => {
            if (!rec?.done) return;
            if (rec.displayBy || rec.actorName) actors.add(rec.displayBy || rec.actorName);
            if (rec.subFor && rec.actorName) subs.add(`${rec.actorName} แทน ${rec.subFor}`);
          });
        });
        return { iso, team, mDone, eDone, actors: Array.from(actors), subs: Array.from(subs) };
      });
    } finally {
      this.clerkAuditLoading = false;
      this.scheduleAppRender();
    }
  },

  renderClerkDutyAuditTab(root) {
    if (!this.clerkAuditRows.length && !this.clerkAuditLoading) this.loadClerkDutyAudit(this.clerkAuditDays);

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        <section class="soft-card plp-elevated p-4 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <div>
              <h2 class="plp-t-section text-ink">ตรวจบันทึกเวรประจำวันย้อนหลัง</h2>
              <p class="text-[11px] text-muted">ตรวจสอบชุดเวร, เวลาปฏิบัติหน้าที่จริง และประวัติการอยู่เวรแทน</p>
            </div>
            <button type="button" onclick="window.ROLE_GOV.exportClerkDutyAuditExcel()" class="h-9 px-3 rounded-2xl bg-[#203A3C] text-white font-bold flex items-center gap-1 shrink-0">
              <i data-lucide="file-spreadsheet" class="w-3.5 h-3.5"></i> Excel
            </button>
          </div>
          <div class="grid grid-cols-3 gap-1.5">
            ${[7, 14, 30].map(n => `
              <button type="button" onclick="window.ROLE_GOV.loadClerkDutyAudit(${n})" class="h-9 rounded-xl font-bold transition ${this.clerkAuditDays===n ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}">ย้อนหลัง ${n} วัน</button>
            `).join('')}
          </div>
        </section>

        ${this.clerkAuditLoading ? renderSkeletonListHTML(3) : `
          <div class="space-y-2.5">
            ${this.clerkAuditRows.map(r => `
              <div class="soft-card p-3.5 space-y-1.5">
                <div class="flex items-center justify-between gap-2">
                  <b class="text-ink tnums">${formatThaiDate(r.iso, true)}</b>
                  <span class="plp-badge !bg-[#203A3C] !text-white">${esc(r.team.teamLabel)}</span>
                </div>
                <p class="text-[11px] text-muted">ตามคำสั่ง: ${esc(r.team.namesText)}</p>
                <div class="flex flex-wrap gap-1.5 tnums">
                  <span class="plp-badge ${r.mDone===6?'plp-badge-green':'plp-badge-amber'}">รับเช้า ${r.mDone}/6 หอ</span>
                  <span class="plp-badge ${r.eDone===6?'plp-badge-green':'plp-badge-neutral'}">ส่งเย็น ${r.eDone}/6 หอ</span>
                </div>
                ${r.actors.length ? `<p class="text-[11.5px] text-ink"><b>ผู้บันทึกจริง:</b> ${esc(r.actors.join(', '))}</p>` : '<p class="text-[11px] text-muted">ยังไม่มีการกดบันทึกรับ–ส่งหอ</p>'}
                ${r.subs.length ? `<p class="text-[11.5px] text-purple-900 font-semibold">อยู่เวรแทน: ${esc(r.subs.join(', '))}</p>` : ''}
              </div>
            `).join('')}
          </div>
        `}
      </div>
    `;
  },

  exportClerkDutyAuditExcel() {
    if (!window.XLSX || !this.clerkAuditRows.length) return this.app.toast('ยังไม่มีข้อมูลให้ส่งออกค่ะ', 'info');
    const aoa = [
      ['บันทึกตรวจสอบการปฏิบัติหน้าที่ครูเวรประจำวันย้อนหลัง', `${this.clerkAuditDays} วัน`],
      [],
      ['วันที่', 'ชุดเวร', 'รายชื่อตามคำสั่ง', 'รับเช้า(หอ)', 'ส่งเย็น(หอ)', 'ผู้ปฏิบัติหน้าที่จริง', 'การอยู่เวรแทน'],
      ...this.clerkAuditRows.map(r => [
        formatThaiDate(r.iso, true), r.team.teamLabel, r.team.namesText, `${r.mDone}/6`, `${r.eDone}/6`,
        r.actors.join(', ') || '-', r.subs.join(', ') || '-'
      ])
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'ตรวจเวรประจำวัน');
    XLSX.writeFile(wb, `ตรวจเวรประจำวันย้อนหลัง_${todayISO()}.xlsx`);
    this.app.toast('ส่งออกไฟล์ Excel เรียบร้อยแล้วค่ะ', 'success');
  },

  /* ========================================================================
   * GENERAL TAB 1: การ์ด "ใครเข้าเวรวันนี้" (เวรประจำวัน 9 ชุด + เวรหอนอน 6 หอ)
   * ======================================================================== */
  renderGeneralDutyTodayTab(root) {
    const team = resolveDailyDutyTeam(this.app.roster, this.dateISO, nowHHMM(), this.app.getCfg());
    const dormRoster = this.getDormRosterForDate(this.dateISO);
    const snap = this.collectDailyDutySnapshot();

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        ${this.renderWeeklyStripHTML()}

        <!-- เวรประจำวัน 9 ชุด -->
        <section class="soft-card plp-elevated p-4 space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <h2 class="plp-t-section text-ink">เวรประจำวันวันนี้</h2>
            <span class="plp-badge !bg-[#203A3C] !text-white">${esc(team.teamLabel)}</span>
          </div>
          <p class="text-[11px] text-[#3F8897] font-bold tnums">${formatThaiDate(this.dateISO, true)} · ${esc(team.startTime)}–${esc(team.endTime)} น.</p>
          <div class="p-3 rounded-2xl bg-[#F2F7FD] text-ink font-semibold leading-relaxed">
            ${esc(team.namesText)}
          </div>
          ${snap.subPairs.length ? `
            <p class="text-[11.5px] text-purple-900 bg-purple-50 rounded-xl px-3 py-2 font-semibold">ปฏิบัติหน้าที่แทนวันนี้: ${esc(snap.subPairs.join(' · '))}</p>
          ` : ''}
        </section>

        <!-- เวรหอนอน 6 หอ -->
        <section class="soft-card overflow-hidden">
          <div class="px-4 py-3 bg-[#EBF1F6] flex items-center justify-between">
            <h3 class="plp-t-card text-ink">ครูเวรหอนอนทั้ง 6 หอ</h3>
            ${dormRoster.teamKey ? `<span class="plp-badge !bg-white !text-ink">ชุดที่ ${esc(dormRoster.teamKey)}</span>` : ''}
          </div>
          <div class="divide-y divide-line/60 bg-white">
            ${DORMS.map(dm => {
              const info = dormRoster.byDorm[dm.id] || { names: [], subHits: [] };
              return `
                <div class="p-3.5 flex items-start justify-between gap-2" style="border-left:4px solid ${dm.main};">
                  <div class="min-w-0 space-y-0.5">
                    <b class="text-sm text-ink">หอ${dm.full}</b>
                    <p class="text-ink/90">${esc(info.names.join(', ') || 'ยังไม่ระบุในตารางเวร')}</p>
                    ${info.subHits.length ? info.subHits.map(sb => `
                      <p class="text-[11px] text-purple-900 font-semibold">นอนแทน: ${esc(sb.subName || sb.substitute || '-')} (แทน ${esc(sb.forName || sb.originalName || '-')})</p>
                    `).join('') : ''}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </section>
      </div>
    `;
  },

  /* ========================================================================
   * GENERAL TAB 2: เช็กสถานะนักเรียนแบบรักษาความเป็นส่วนตัว (ไม่เปิดเผยอาการ/ข้อมูลสุขภาพ)
   * ======================================================================== */
  getPrivacySafeStudentStatus(st) {
    const activeCase = this.infirmaryCases.find(c => c.studentId === st.id && !['ครูรับกลับแล้ว', 'ผู้ปกครองรับกลับแล้ว'].includes(c.status));
    const parentPicked = this.infirmaryCases.some(c => c.studentId === st.id && c.status === 'ผู้ปกครองรับกลับแล้ว');

    if (activeCase) {
      if (activeCase.status === 'รอส่งต่อ รพ.') return { group: 'medical', label: 'อยู่โรงพยาบาล', cls: 'plp-badge-red' };
      return { group: 'medical', label: 'อยู่เรือนพยาบาล', cls: 'plp-badge-amber' };
    }
    if (parentPicked) return { group: 'home', label: 'ผู้ปกครองรับกลับแล้ว', cls: 'plp-badge-neutral' };

    if (st.isDayStudent) {
      const r = this.gateDoc?.records?.[st.id] || {};
      if (r.status === 'DEPARTED') return { group: 'home', label: 'กลับบ้านแล้ว', cls: 'plp-badge-neutral' };
      if (r.status === 'LATE' || r.isLate) return { group: 'in_school', label: 'อยู่ รร. (มาสาย)', cls: 'plp-badge-amber' };
      if (r.status === 'ARRIVED') return { group: 'in_school', label: 'อยู่ รร.', cls: 'plp-badge-green' };
      if (r.status === 'ABSENT') return { group: 'home', label: 'ขาด/ลา', cls: 'plp-badge-neutral' };
      return { group: 'home', label: 'ยังไม่มา รร.', cls: 'plp-badge-neutral' };
    }

    const pub = this.dormPubMap?.[st.dormId] || {};
    const dSt = pub.statuses?.[st.id] || 'IN_SCHOOL';
    if (dSt === 'AT_HOME') return { group: 'home', label: 'กลับบ้าน', cls: 'plp-badge-neutral' };
    if (dSt === 'HOSPITAL') return { group: 'medical', label: 'อยู่โรงพยาบาล', cls: 'plp-badge-red' };
    if (dSt === 'INFIRMARY') return { group: 'medical', label: 'อยู่เรือนพยาบาล', cls: 'plp-badge-amber' };
    return { group: 'in_school', label: 'อยู่ รร.', cls: 'plp-badge-green' };
  },

  filterGeneralLookupDom(qVal) {
    this.generalSearch = qVal;
    const q = qVal.trim().toLowerCase();
    document.querySelectorAll('[data-gen-stu]').forEach(el => {
      const hay = el.getAttribute('data-hay') || '';
      el.style.display = (!q || hay.includes(q)) ? '' : 'none';
    });
  },

  renderGeneralLookupTab(root) {
    const mapped = this.allStudents
      .filter(st => this.generalDormFilter === 'all' || st.dormId === this.generalDormFilter)
      .map(st => ({ st, info: this.getPrivacySafeStudentStatus(st) }));

    const cntIn = mapped.filter(x => x.info.group === 'in_school').length;
    const cntHome = mapped.filter(x => x.info.group === 'home').length;
    const cntMed = mapped.filter(x => x.info.group === 'medical').length;

    const chips = [
      { key: 'all', label: `ทั้งหมด (${mapped.length})`, show: true },
      { key: 'in_school', label: `อยู่ รร. (${cntIn})`, show: cntIn > 0 || this.generalFilter === 'in_school' },
      { key: 'home', label: `กลับบ้าน/ไม่มา (${cntHome})`, show: cntHome > 0 || this.generalFilter === 'home' },
      { key: 'medical', label: `พยบ./รพ. (${cntMed})`, show: cntMed > 0 || this.generalFilter === 'medical' }
    ].filter(c => c.show);

    const visible = mapped.filter(x => this.generalFilter === 'all' || x.info.group === this.generalFilter);
    const q = (this.generalSearch || '').trim().toLowerCase();

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        ${this.renderWeeklyStripHTML()}

        <section class="soft-card p-4 space-y-3">
          <div>
            <h2 class="plp-t-section text-ink">เช็กตำแหน่งนักเรียนวันนี้</h2>
            <p class="text-[11px] text-muted">แสดงเฉพาะสถานะอยู่ รร. / กลับบ้าน / พยบ. เพื่อรักษาความเป็นส่วนตัวด้านสุขภาพ</p>
          </div>

          ${renderSearchBoxHTML({
            id: 'generalLookupSearch',
            value: this.generalSearch,
            oninputExpr: 'window.ROLE_GOV.filterGeneralLookupDom(this.value)',
            placeholder: 'ค้นหาชื่อเล่น ชื่อจริง ห้องเรียน หรือหอนอน...',
            bgClass: 'bg-[#EBF1F6]'
          })}

          <select onchange="window.ROLE_GOV.generalDormFilter=this.value;window.APP.render();" class="plp-select !min-h-[38px] text-xs font-bold">
            <option value="all">ทุกหอนอนและไป-กลับ</option>
            ${DORMS.map(dm => `<option value="${dm.id}" ${this.generalDormFilter===dm.id?'selected':''}>หอ${dm.full}</option>`).join('')}
            <option value="day" ${this.generalDormFilter==='day'?'selected':''}>นักเรียนไป-กลับ</option>
          </select>

          ${chips.length > 1 ? `
            <div class="flex gap-1.5 overflow-x-auto no-scrollbar">
              ${chips.map(fc => `
                <button type="button" onclick="window.ROLE_GOV.generalFilter='${fc.key}';window.APP.render();" class="shrink-0 h-8 px-3 rounded-full font-bold text-[11px] ${this.generalFilter===fc.key ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}">${fc.label}</button>
              `).join('')}
            </div>
          ` : ''}
        </section>

        <section class="soft-card overflow-hidden divide-y divide-line/60">
          ${visible.slice(0, 120).map(({ st, info }) => {
            const hay = `${st.nickname || ''} ${st.fullName || ''} ${st.fullNameNoTitle || ''} ${st.className || ''} ${st.studyRoom || ''} ${st.dormShort || ''}`.toLowerCase();
            return `
              <div data-gen-stu data-hay="${esc(hay)}" ${q && !hay.includes(q) ? 'style="display:none;"' : ''} class="p-3.5 bg-white flex items-center justify-between gap-2">
                <div class="flex items-center gap-2.5 min-w-0">
                  ${avatarHTML(st, 'sm')}
                  <div class="min-w-0">
                    <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
                    <p class="text-[11px] text-muted">${st.isDayStudent ? 'ไป-กลับ' : `หอ${esc(st.dormShort)}`}${st.studyRoom ? ` · ห้องคละ ${esc(st.studyRoom)}` : ''}</p>
                  </div>
                </div>
                <span class="plp-badge ${info.cls} shrink-0">${esc(info.label)}</span>
              </div>
            `;
          }).join('') || '<div class="p-8 text-center text-muted bg-white">ไม่พบรายชื่อนักเรียน</div>'}
        </section>
      </div>
    `;
  }
};