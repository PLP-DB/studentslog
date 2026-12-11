/**
 * js/role-gov.js (v4.9.14 — Thai Waterlily Native UI)
 * หน้างานจริงของ ผู้บริหาร (exec) · ครูธุรการ (clerk) · ครูทั่วไป (general)
 * - แถบเลือกวัน 7 วัน (Weekly Strip) ปัดซ้าย-ขวาได้ด้วย weekSwipeAttrs()
 * - ครูทั่วไป (general): แท็บเรือนพยาบาลพร้อมปุ่มค้นหาในกลุ่ม คัดลอกข้อความ และบันทึกภาพ PNG
 * - มาตรฐานชื่อ "ชื่อเล่น · ชื่อ-สกุล" (มีคำนำหน้า) + รายงาน LINE ระบุรอบอัตโนมัติและคำลงท้ายตามโปรไฟล์
 */
import { FB } from './firebase-core.js?v=4.9.14';
import { where } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import {
  DORMS, THAI_MONTHS_FULL, DEFAULT_SYMPTOMS, esc, getDorm, todayISO, addDaysISO, formatThaiDate,
  avatarHTML, dormTagHTML, sortStudentsMap, THAI_WEEKDAYS_SHORT, getWeekDatesISO, normalizeCaseStatus,
  parseKnownMultiSelect, weekSwipeAttrs, formatStudentLabel, getAutoReportPeriodLabel, exportCardAsPng
} from './shared-utils.js?v=4.9.14';

export const GovRole = {
  app: null,
  mode: 'exec',
  tab: 'overview',
  dateISO: todayISO(),
  monthDormId: 'chai1',
  monthIdx: new Date().getMonth(),
  monthYear: new Date().getFullYear(),
  dirType: 'all',
  dirSearch: '',
  clinicSearch: '',
  clinicStatusFilter: 'all',
  clinicGroupSearchMap: {},

  summaryDoc: null,
  rollupDoc: null,
  studentBuckets: {},
  monthStatsDoc: null,
  dormPrivMap: {},
  dormStatusMap: {},
  generalClinicCases: [],
  charts: {},

  mount(app, mode) {
    this.app = app;
    this.mode = mode;
    this.dateISO = todayISO();
    this.tab = mode === 'exec' ? 'overview' : mode === 'clerk' ? 'month' : 'numbers';
    this.clinicSearch = '';
    this.clinicStatusFilter = 'all';
    this.clinicGroupSearchMap = {};
    this.subscribeAll();
  },

  subscribeAll() {
    this.app.clearRoleListeners();

    this.app.addRoleUnsub(FB.watchDoc(['dailySummary', this.dateISO], (data) => {
      this.summaryDoc = data || { dorms: {}, day: {} };
      this.app.render();
    }));

    if (this.mode === 'general') {
      this.app.addRoleUnsub(FB.watchCollection('infirmaryCases', [where('date', '==', this.dateISO)], (rows) => {
        this.generalClinicCases = (rows || []).filter(r => !r.date || r.date === this.dateISO);
        if (this.tab === 'clinic_view') this.app.render();
      }));
    }

    if (this.mode === 'exec' || this.mode === 'clerk') {
      this.subscribeRollup();
    }

    if (this.mode === 'exec') {
      const syncVer = this.app.syncMeta?.lastStudentSyncIso || '';
      ['chai1','chai2','chai3','chai4','ying1','ying2','day','homeschool'].forEach(bKey => {
        FB.getStudentsBucketCached(bKey, syncVer).then((data) => {
          this.studentBuckets[bKey] = sortStudentsMap(data?.items);
          this.app.render();
        }).catch(() => {});
      });
      DORMS.forEach(dm => {
        this.app.addRoleUnsub(FB.watchDoc(['dailyDormPrivate', `${this.dateISO}_${dm.id}`], (data) => {
          this.dormPrivMap[dm.id] = data || {};
          this.app.render();
        }));
        this.app.addRoleUnsub(FB.watchDoc(['dormCurrentStatus', dm.id], (data) => {
          this.dormStatusMap[dm.id] = data || {};
          this.app.render();
        }));
      });
      this.app.addRoleUnsub(FB.watchDoc(['infirmaryMonthlyStats', this.dateISO.slice(0, 7)], (data) => {
        this.monthStatsDoc = data || { totalVisits: 0, uniqueCount: 0, dormCnt: {}, symCnt: {} };
        if (this.tab === 'health') this.app.render();
      }));
    }
  },

  changeDate(delta) {
    this.pickDate(addDaysISO(this.dateISO, delta));
  },

  pickDate(newISO) {
    if (!newISO || newISO === this.dateISO) return;
    this.dateISO = newISO;
    this.subscribeAll();
  },

  openNativeDatePicker() {
    const inp = document.getElementById('govCompactDateInput');
    if (!inp) return;
    if (typeof inp.showPicker === 'function') {
      try { inp.showPicker(); return; } catch (_) {}
    }
    inp.focus();
    inp.click();
  },

  async refreshExecMonthStats() {
    const ym = this.dateISO.slice(0, 7);
    const symMaster = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;
    const data = await FB.recomputeMonthlyStatsForMonth(ym, symMaster);
    if (data) this.monthStatsDoc = data;
    if (this.tab === 'health') this.app.render();
  },

  subscribeRollup() {
    const ym = `${this.monthYear}-${String(this.monthIdx + 1).padStart(2, '0')}`;
    if (this._rollupUnsub) { try { this._rollupUnsub(); } catch (_) {} }
    this._rollupUnsub = FB.watchDoc(['monthlyRollup', `${ym}_${this.monthDormId}`], (data) => {
      this.rollupDoc = data || { students: {} };
      this.app.render();
    });
    this.app.addRoleUnsub(this._rollupUnsub);
  },

  destroyCharts() {
    Object.values(this.charts).forEach(ch => { try { ch.destroy(); } catch (_) {} });
    this.charts = {};
  },

  getTheme() {
    if (this.mode === 'clerk') return { main: '#203A3C', dark: '#152729', soft: '#EBF1F6', border: '#CBD5E1', title: 'ครูธุรการ', icon: 'printer' };
    if (this.mode === 'general') return { main: '#203A3C', dark: '#152729', soft: '#E6F1F4', border: '#C3DCE2', title: 'ครูทั่วไป', icon: 'eye' };
    return { main: '#203A3C', dark: '#152729', soft: '#E6F1F4', border: '#C3DCE2', title: 'ผู้บริหาร', icon: 'bar-chart-3' };
  },

  getNavItems() {
    if (this.mode === 'general') {
      const activeCnt = this.generalClinicCases.filter(c => !['ครูรับกลับแล้ว', 'ผู้ปกครองรับกลับแล้ว', 'รับกลับห้อง/หอแล้ว', 'เสร็จสิ้น'].includes(normalizeCaseStatus(c.status))).length;
      return [
        { id: 'numbers', label: 'ยอดวันนี้', icon: 'hash', badge: 0 },
        { id: 'clinic_view', label: 'เรือนพยาบาล', icon: 'heart-pulse', badge: activeCnt }
      ];
    }
    if (this.mode === 'clerk') {
      return [
        { id: 'month', label: 'สรุปเดือน A4', icon: 'printer', badge: 0 },
        { id: 'numbers', label: 'ยอดวันนี้', icon: 'hash', badge: 0 }
      ];
    }
    return [
      { id: 'overview', label: 'ภาพรวม', icon: 'layout-dashboard', badge: 0 },
      { id: 'health', label: 'สุขภาพ', icon: 'heart-pulse', badge: 0 },
      { id: 'month', label: 'สรุป A4', icon: 'file-text', badge: 0 },
      { id: 'directory', label: 'รายชื่อ', icon: 'users', badge: 0 }
    ];
  },

  getFixedBarConfig() { return null; },

  getTotals() {
    const dorms = this.summaryDoc?.dorms || {};
    const day = this.summaryDoc?.day || { total: 0, present: 0, late: 0, absent: 0 };
    const syncSum = this.app.syncMeta?.summary || {};
    let bTot = 0, bIn = 0, confCnt = 0;

    DORMS.forEach(dm => {
      const x = dorms[dm.id];
      const fallbackTot = syncSum[dm.id] || 0;
      bTot += x?.total ?? fallbackTot;
      bIn += x?.inSchool ?? 0;
      if (x?.confirmed) confCnt++;
    });

    const dTot = day.total || syncSum.day || 0;
    const hsTot = syncSum.homeschool || 0;
    return {
      grandTotal: bTot + dTot + hsTot,
      presentTotal: bIn + (day.present || 0) + (day.late || 0),
      bTot, bIn, confCnt, day: { ...day, total: dTot }, hsTot, dorms
    };
  },

  renderWeeklyStripHTML() {
    const days = getWeekDatesISO(this.dateISO);
    const today = todayISO();

    return `
      <section ${weekSwipeAttrs('window.ROLE_GOV')} class="soft-card px-2.5 py-2 flex items-center gap-1 select-none">
        <div class="grid grid-cols-7 gap-0.5 flex-1 text-center">
          ${days.map((iso, i) => {
            const isSel = iso === this.dateISO;
            const isToday = iso === today;
            const dayNum = Number(iso.slice(8, 10));
            return `
              <button type="button" onclick="window.ROLE_GOV.pickDate('${iso}')" class="flex flex-col items-center gap-0.5 py-1.5 rounded-2xl transition ${isSel ? 'bg-[#EBF1F6]' : 'hover:bg-[#F2F7FD]'}">
                <span class="text-[10px] font-semibold ${isSel ? 'text-ink' : 'text-muted'}">${THAI_WEEKDAYS_SHORT[i]}</span>
                <div class="w-8 h-6 flex items-center justify-center">
                  <span class="text-[12px] font-bold tnums leading-none ${isSel ? 'text-ink' : isToday ? 'text-[#3F8897]' : 'text-ink/85'}">${dayNum}</span>
                </div>
              </button>
            `;
          }).join('')}
        </div>

        <div class="relative shrink-0 pl-1 border-l border-line/70">
          <button type="button" onclick="window.ROLE_GOV.openNativeDatePicker()" class="w-9 h-11 rounded-2xl bg-[#EBF1F6] text-ink/80 flex items-center justify-center active:scale-95 transition" title="เลือกวันที่">
            <i data-lucide="calendar" class="w-4 h-4"></i>
          </button>
          <input id="govCompactDateInput" type="date" value="${esc(this.dateISO)}" onchange="window.ROLE_GOV.pickDate(this.value)" class="sr-only" />
        </div>
      </section>
    `;
  },

  render(root) {
    this.destroyCharts();
    if (this.tab === 'numbers') this.renderNumbersOnly(root);
    else if (this.tab === 'clinic_view') this.renderGeneralClinicView(root);
    else if (this.tab === 'month') this.renderMonthlyA4(root);
    else if (this.tab === 'health') this.renderExecHealth(root);
    else if (this.tab === 'directory') this.renderExecDirectory(root);
    else this.renderExecOverview(root);
  },

  /* ========================================================================
   * ยอดวันนี้ (เฉพาะตัวเลข · ครูทั่วไป & ครูธุรการ)
   * ======================================================================== */
  renderNumbersOnly(root) {
    const t = this.getTotals();

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        ${this.renderWeeklyStripHTML()}

        <section class="rounded-[28px] p-5 shadow-card space-y-3 text-[#203A3C]" style="background:#CDE59F;">
          <div class="flex items-center justify-between gap-2">
            <span class="inline-block px-2.5 py-0.5 rounded-full bg-white/75 text-[11px] font-bold">${formatThaiDate(this.dateISO, true)}</span>
            <button type="button" onclick="window.ROLE_GOV.copySchoolSummaryMsg()" class="h-8 px-3 rounded-full bg-[#203A3C] text-white font-bold text-[11px] flex items-center gap-1 active:scale-95 transition">
              <i data-lucide="copy" class="w-3 h-3"></i> ส่ง LINE
            </button>
          </div>
          <div>
            <p class="font-hero font-bold text-3xl leading-none tnums">${t.presentTotal}<span class="text-sm font-sans font-semibold text-[#203A3C]/75"> / ${t.grandTotal} คน มาเรียน</span></p>
            <p class="text-[#203A3C]/80 font-semibold mt-1 tnums">หอนอนยืนยันแล้ว ${t.confCnt}/6 หอ</p>
          </div>
          <div class="grid grid-cols-3 gap-2 text-center">
            <div class="bg-white/65 rounded-2xl py-2"><p class="font-bold text-base leading-none tnums">${t.bIn}/${t.bTot}</p><p class="text-[10.5px] text-[#203A3C]/75 mt-1">ประจำ</p></div>
            <div class="bg-white/65 rounded-2xl py-2"><p class="font-bold text-base leading-none tnums">${(t.day.present||0)+(t.day.late||0)}/${t.day.total}</p><p class="text-[10.5px] text-[#203A3C]/75 mt-1">ไป-กลับ</p></div>
            <div class="bg-white/65 rounded-2xl py-2"><p class="font-bold text-base leading-none tnums">${t.hsTot}</p><p class="text-[10.5px] text-[#203A3C]/75 mt-1">เรียนบ้าน</p></div>
          </div>
        </section>

        <div class="grid grid-cols-2 gap-2.5">
          <div class="soft-card overflow-hidden">
            <div class="px-3.5 py-2 text-white font-bold text-xs flex justify-between" style="background:#64798A;">
              <span>ไป-กลับ</span><span class="opacity-85">ป้อมยาม</span>
            </div>
            <div class="p-3.5 bg-white flex items-baseline justify-between">
              <div><span class="font-bold text-2xl text-ink tnums">${(t.day.present||0)+(t.day.late||0)}</span><span class="text-muted tnums">/${t.day.total}</span></div>
              <span class="text-muted text-[11px] tnums">สาย ${t.day.late||0}</span>
            </div>
          </div>
          <div class="soft-card overflow-hidden">
            <div class="px-3.5 py-2 text-white font-bold text-xs flex justify-between" style="background:#B35C16;">
              <span>เรียนตามบ้าน</span><span class="opacity-85">ทะเบียน</span>
            </div>
            <div class="p-3.5 bg-white flex items-baseline justify-between">
              <div><span class="font-bold text-2xl text-ink tnums">${t.hsTot}</span><span class="text-muted"> คน</span></div>
            </div>
          </div>
        </div>

        <div class="grid grid-cols-2 gap-2.5">
          ${DORMS.map(dm => {
            const x = t.dorms[dm.id];
            return `
              <div class="soft-card overflow-hidden">
                <div class="px-3.5 py-2 text-white font-bold text-xs flex justify-between items-center" style="background:${dm.main};">
                  <span class="truncate">${dm.short}</span>
                  <span class="text-[10.5px] opacity-90 truncate">${dm.name}</span>
                </div>
                <div class="p-3.5 bg-white">
                  ${x?.confirmed
                    ? `<div class="flex items-baseline justify-between"><div><span class="font-bold text-2xl tnums" style="color:${dm.main};">${x.inSchool}</span><span class="text-muted tnums">/${x.total}</span></div><span class="text-muted text-[11px] tnums">บ้าน ${x.atHome||0}</span></div>`
                    : '<p class="text-amber-800 bg-amber-50 rounded-xl px-2 py-1.5 text-center font-bold text-[11px]">รอยืนยันเช้า</p>'
                  }
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  },

  /* ========================================================================
   * แท็บ 2 ของครูทั่วไป: สถานะเรือนพยาบาลวันนี้ (โหมดดูอย่างเดียว แสดงครบไม่ซ่อน)
   * ======================================================================== */
  filterGeneralClinicDom(qVal) {
    this.clinicSearch = qVal;
    const q = qVal.trim().toLowerCase();
    document.querySelectorAll('[data-gen-clinic-row]').forEach(el => {
      const hay = el.getAttribute('data-hay') || '';
      el.style.display = (!q || hay.includes(q)) ? '' : 'none';
    });
  },

  toggleClinicGroupSearch(statusKey) {
    if (this.clinicGroupSearchMap[statusKey] === undefined) {
      this.clinicGroupSearchMap[statusKey] = '';
    } else {
      delete this.clinicGroupSearchMap[statusKey];
    }
    this.app.render();
    if (this.clinicGroupSearchMap[statusKey] !== undefined) {
      const inp = document.getElementById(`govGrpSearch_${encodeURIComponent(statusKey)}`);
      if (inp) inp.focus();
    }
  },

  filterClinicGroupDom(statusKey, qVal) {
    this.clinicGroupSearchMap[statusKey] = qVal;
    const q = qVal.trim().toLowerCase();
    const box = document.getElementById(`govGrpCards_${encodeURIComponent(statusKey)}`);
    if (!box) return;
    box.querySelectorAll('[data-gen-clinic-row]').forEach(el => {
      const hay = el.getAttribute('data-hay') || '';
      el.style.display = (!q || hay.includes(q)) ? '' : 'none';
    });
  },

  copyClinicGroupText(statusKey) {
    const cases = (this.generalClinicCases || []).map(c => ({ ...c, status: normalizeCaseStatus(c.status) })).filter(c => c.status === statusKey);
    const particle = this.app.profile?.particle || 'ค่ะ';
    const periodLbl = getAutoReportPeriodLabel();
    const lines = [
      `${statusKey} (${periodLbl})`,
      `วันที่ ${formatThaiDate(this.dateISO, true)} · จำนวน ${cases.length} คน`,
      ''
    ];
    cases.forEach((c, i) => {
      const symTxt = Array.isArray(c.symptoms) ? c.symptoms.join(', ') : (c.symptoms || '');
      lines.push(`${i + 1}. ${formatStudentLabel(c, 'summary')}${symTxt ? ` — ${symTxt}` : ''}`);
    });
    lines.push('', `ขอบคุณ${particle} 🙏🏻`);
    this.app.copyText(lines.join('\n'));
  },

  async downloadClinicGroupPng(statusKey) {
    const cases = (this.generalClinicCases || []).map(c => ({ ...c, status: normalizeCaseStatus(c.status) })).filter(c => c.status === statusKey);
    const schoolName = this.app.getCfg().schoolName || 'โรงเรียนพิษณุโลกปัญญานุกูล';
    const itemsHtml = cases.map((c, idx) => {
      const dmTag = c.dormId && c.dormId !== 'day' ? `หอ${getDorm(c.dormId).short}` : 'ไป-กลับ';
      const symTxt = Array.isArray(c.symptoms) ? c.symptoms.join(', ') : (c.symptoms || '');
      return `
        <div style="background:#ffffff;border-radius:14px;padding:11px 13px;font-size:12px;box-shadow:0 1px 3px rgba(32,58,60,0.06);">
          <div style="display:flex;justify-content:space-between;gap:8px;">
            <b style="font-size:13.5px;color:#203A3C;">${idx + 1}. ${esc(formatStudentLabel(c, 'card'))}</b>
            <span style="color:#5E7275;font-size:11px;white-space:nowrap;">(${esc(c.className || '-')}) · ${esc(dmTag)}</span>
          </div>
          ${symTxt ? `<div style="color:#203A3C;margin-top:3px;">อาการ: ${esc(symTxt)}</div>` : ''}
          ${c.hospital ? `<div style="color:#9F1239;font-weight:700;margin-top:2px;">ส่งต่อ: ${esc(c.hospital)}</div>` : ''}
        </div>
      `;
    }).join('');
    const html = `
      <div style="font-family:'Google Sans','Sarabun',sans-serif;background:#ffffff;color:#203A3C;width:100%;box-sizing:border-box;">
        <div style="background:linear-gradient(145deg,#3F8897,#203A3C);color:#ffffff;padding:18px 20px;">
          <div style="font-size:11px;opacity:.92;">${esc(schoolName)} · งานส่งเสริมสุขภาพ</div>
          <div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin-top:4px;">
            <div style="font-family:'Playpen Sans Thai',sans-serif;font-size:20px;font-weight:700;">${esc(statusKey)}</div>
            <div style="background:rgba(255,255,255,0.22);padding:3px 10px;border-radius:999px;font-size:12px;font-weight:700;">${cases.length} คน</div>
          </div>
          <div style="font-size:12px;opacity:.92;margin-top:4px;">${formatThaiDate(this.dateISO, true)} · ${getAutoReportPeriodLabel()}</div>
        </div>
        <div style="padding:14px 18px 18px;background:#F2F7FD;display:flex;flex-direction:column;gap:8px;">
          ${itemsHtml || `<div style="background:#ffffff;border-radius:14px;padding:18px;text-align:center;font-size:12px;color:#5E7275;">ไม่มีเคสในสถานะ${esc(statusKey)}</div>`}
        </div>
      </div>
    `;
    await exportCardAsPng(html, `เรือนพยาบาล_${statusKey}_${this.dateISO}.png`, (m, t) => this.app.toast(m, t));
  },

  renderGeneralClinicView(root) {
    const symMaster = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;
    const cases = (this.generalClinicCases || []).map(c => ({ ...c, status: normalizeCaseStatus(c.status) }));
    const q = this.clinicSearch.trim().toLowerCase();
    const isDone = (s) => ['ครูรับกลับแล้ว', 'ผู้ปกครองรับกลับแล้ว', 'รับกลับห้อง/หอแล้ว', 'เสร็จสิ้น'].includes(s);
    const isReady = (s) => s === 'รอกลับห้อง/หอ';

    const cntReady = cases.filter(c => isReady(c.status)).length;
    const cntActive = cases.filter(c => !isDone(c.status) && !isReady(c.status)).length;
    const cntDone = cases.filter(c => isDone(c.status)).length;

    const filtered = cases.filter(c => {
      if (this.clinicStatusFilter === 'ready') return isReady(c.status);
      if (this.clinicStatusFilter === 'active') return !isDone(c.status) && !isReady(c.status);
      if (this.clinicStatusFilter === 'done') return isDone(c.status);
      return true;
    });

    const STATUS_GROUPS = [
      { key: 'รอตรวจ', label: 'รอตรวจ', barBg: '#EAF5D3', dot: '#65A30D' },
      { key: 'พักสังเกตอาการ', label: 'พักสังเกตอาการ', barBg: '#FEF0C3', dot: '#D97706' },
      { key: 'รอกลับห้อง/หอ', label: 'รอกลับห้อง/หอ', barBg: '#DCF0F3', dot: '#3F8897' },
      { key: 'รอส่งต่อบ้าน', label: 'รอส่งต่อบ้าน', barBg: '#EDE6FA', dot: '#7C3AED' },
      { key: 'รอส่งต่อ รพ.', label: 'รอส่งต่อ รพ.', barBg: '#FFE4E8', dot: '#E11D48' },
      { key: 'ครูรับกลับแล้ว', label: 'ครูรับกลับแล้ว', barBg: '#D5E2EC', dot: '#475569' },
      { key: 'ผู้ปกครองรับกลับแล้ว', label: 'ผู้ปกครองรับกลับแล้ว', barBg: '#D5E2EC', dot: '#475569' }
    ];

    const renderReadOnlyCard = (c, localQ = '') => {
      const hay = `${c.studentName || ''} ${c.studentNameNoTitle || ''} ${c.nickname || ''} ${c.className || ''} ${c.symptoms || ''}`.toLowerCase();
      const hide = ((q && !hay.includes(q)) || (localQ && !hay.includes(localQ))) ? 'style="display:none;"' : '';
      const syms = parseKnownMultiSelect(c.symptoms, symMaster).filter(s => s && s !== '-' && !/^["'\s,]+$/.test(s));
      const tIn = c.time || c.timeIn || '-';
      const tOut = c.closedTime || c.timeOut || '';
      const dmTag = c.dormId && c.dormId !== 'day' ? `หอ${getDorm(c.dormId).short}` : 'ไป-กลับ';

      return `
        <div data-gen-clinic-row data-hay="${esc(hay)}" ${hide} class="p-3.5 bg-white space-y-1.5">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <p class="font-bold text-[15px] text-ink truncate">${esc(formatStudentLabel(c, 'card'))}</p>
              <p class="text-[12px] text-muted tnums">(${esc(c.className || '-')}) · ${esc(dmTag)} · เข้า ${esc(tIn)} น.${tOut ? ` – ${esc(tOut)} น.` : ''}${c.temp ? ` · ${esc(c.temp)}°C` : ''}</p>
            </div>
          </div>
          ${syms.length ? `<p class="text-[13.5px] font-bold text-ink">${esc(syms.join(' · '))}</p>` : ''}
          ${c.service ? `<p class="text-[13px] text-ink/90 whitespace-pre-line">การดูแล: ${esc(c.service)}</p>` : ''}
          ${c.hospital ? `<p class="text-[11px] text-[#9A313F] font-semibold">ส่งต่อ: ${esc(c.hospital)}${c.referralReason ? ` (${esc(c.referralReason)})` : ''}</p>` : ''}
          ${c.continuousCare ? `<p class="text-xs font-semibold text-rose-700">เฝ้าระวัง: ${esc(c.continuousCare)}</p>` : ''}
          ${c.note ? `<p class="text-[11px] text-muted whitespace-pre-line">หมายเหตุ: ${esc(c.note)}</p>` : ''}
        </div>
      `;
    };

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        ${this.renderWeeklyStripHTML()}

        <section class="rounded-[28px] p-5 shadow-card space-y-3 text-[#203A3C]" style="background:#EDE6F9;">
          <span class="inline-block px-2.5 py-0.5 rounded-full bg-white/75 text-[11px] font-bold">${formatThaiDate(this.dateISO, true)}</span>
          <h2 class="font-hero font-bold text-2xl leading-none tnums">${cases.length} เคส <span class="text-sm font-sans font-semibold text-[#203A3C]/75">วันนี้</span></h2>
          <div class="grid grid-cols-3 gap-2 text-center">
            <button type="button" onclick="window.ROLE_GOV.clinicStatusFilter='${this.clinicStatusFilter==='ready'?'all':'ready'}';window.APP.render();" class="rounded-2xl py-2 transition ${this.clinicStatusFilter==='ready'?'bg-emerald-600 text-white':'bg-white/75 text-ink'}">
              <p class="font-bold text-base leading-none tnums">${cntReady}</p><p class="text-[10.5px] opacity-80 mt-1">รอกลับห้อง</p>
            </button>
            <button type="button" onclick="window.ROLE_GOV.clinicStatusFilter='${this.clinicStatusFilter==='active'?'all':'active'}';window.APP.render();" class="rounded-2xl py-2 transition ${this.clinicStatusFilter==='active'?'bg-[#203A3C] text-white':'bg-white/75 text-ink'}">
              <p class="font-bold text-base leading-none tnums">${cntActive}</p><p class="text-[10.5px] opacity-80 mt-1">กำลังดูแล</p>
            </button>
            <button type="button" onclick="window.ROLE_GOV.clinicStatusFilter='${this.clinicStatusFilter==='done'?'all':'done'}';window.APP.render();" class="rounded-2xl py-2 transition ${this.clinicStatusFilter==='done'?'bg-[#203A3C] text-white':'bg-white/75 text-ink'}">
              <p class="font-bold text-base leading-none tnums">${cntDone}</p><p class="text-[10.5px] opacity-80 mt-1">รับกลับแล้ว</p>
            </button>
          </div>
        </section>

        <div class="relative">
          <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2"></i>
          <input type="text" value="${esc(this.clinicSearch)}" oninput="window.ROLE_GOV.filterGeneralClinicDom(this.value)" placeholder="ค้นหาชื่อเล่น ชื่อจริง ห้อง หรืออาการ..." class="w-full h-11 bg-white rounded-2xl pl-10 pr-4 text-sm outline-none shadow-2xs" />
        </div>

        <div class="space-y-3">
          ${STATUS_GROUPS.map(g => {
            const list = filtered.filter(c => c.status === g.key);
            if (!list.length) return '';
            const gEnc = encodeURIComponent(g.key);
            const showGrpSearch = this.clinicGroupSearchMap[g.key] !== undefined;
            const gQ = (this.clinicGroupSearchMap[g.key] || '').trim().toLowerCase();
            return `
              <section class="soft-card overflow-hidden">
                <div class="px-3.5 py-2.5 flex items-center justify-between gap-2" style="background:${g.barBg};color:#203A3C;">
                  <div class="flex items-center gap-2 min-w-0 flex-1">
                    <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${g.dot};"></span>
                    <h3 class="font-bold text-sm shrink-0">${g.label}</h3>
                    <span class="px-2 py-0.5 rounded-full bg-white/75 text-xs font-bold tnums shrink-0">${list.length}</span>
                    ${showGrpSearch ? `<input id="govGrpSearch_${gEnc}" type="text" value="${esc(this.clinicGroupSearchMap[g.key] || '')}" oninput="window.ROLE_GOV.filterClinicGroupDom('${esc(g.key)}',this.value)" placeholder="ค้นหาในกลุ่ม..." class="flex-1 min-w-0 h-7 bg-white/85 rounded-xl px-2.5 text-xs text-ink outline-none" />` : ''}
                  </div>
                  <div class="flex items-center gap-0.5 shrink-0">
                    <button type="button" onclick="window.ROLE_GOV.toggleClinicGroupSearch('${esc(g.key)}')" class="w-8 h-8 rounded-xl hover:bg-black/5 text-ink flex items-center justify-center" title="ค้นหาในกลุ่ม"><i data-lucide="${showGrpSearch ? 'x' : 'search'}" class="w-4 h-4"></i></button>
                    <button type="button" onclick="window.ROLE_GOV.copyClinicGroupText('${esc(g.key)}')" class="w-8 h-8 rounded-xl hover:bg-black/5 text-ink flex items-center justify-center" title="คัดลอก"><i data-lucide="copy" class="w-4 h-4"></i></button>
                    <button type="button" onclick="window.ROLE_GOV.downloadClinicGroupPng('${esc(g.key)}')" class="w-8 h-8 rounded-xl hover:bg-black/5 text-ink flex items-center justify-center" title="บันทึกภาพ"><i data-lucide="image" class="w-4 h-4"></i></button>
                  </div>
                </div>
                <div id="govGrpCards_${gEnc}" class="divide-y divide-line/60 bg-white">
                  ${list.map(c => renderReadOnlyCard(c, gQ)).join('')}
                </div>
              </section>
            `;
          }).join('') || '<div class="soft-card p-8 text-center text-muted bg-white">ไม่มีรายชื่อในรายการนี้</div>'}
        </div>
      </div>
    `;
  },

  /* ========================================================================
   * ผู้บริหาร: ภาพรวมวันนี้
   * ======================================================================== */
  renderExecOverview(root) {
    const t = this.getTotals();
    root.innerHTML = `
      <div class="space-y-4 text-xs">
        ${this.renderWeeklyStripHTML()}

        <section class="rounded-[28px] p-5 shadow-card space-y-3.5 text-[#203A3C]" style="background:#DCF0F3;">
          <div>
            <span class="inline-block px-2.5 py-0.5 rounded-full bg-white/75 text-[11px] font-bold">${formatThaiDate(this.dateISO, true)}</span>
            <p class="font-hero font-bold text-3xl pt-1.5 leading-none tnums">${t.presentTotal}<span class="text-sm font-sans font-semibold text-[#203A3C]/75"> / ${t.grandTotal} คน มาเรียน</span></p>
            <p class="text-[#203A3C]/80 font-semibold mt-1 tnums">หอนอนยืนยันแล้ว ${t.confCnt}/6 หอ</p>
          </div>
          <div class="grid grid-cols-3 gap-2 text-center">
            <div class="bg-white/70 rounded-2xl py-2"><p class="font-bold text-base leading-none tnums">${t.bIn}/${t.bTot}</p><p class="text-[10.5px] text-[#203A3C]/75 mt-1">ประจำ</p></div>
            <div class="bg-white/70 rounded-2xl py-2"><p class="font-bold text-base leading-none tnums">${(t.day.present||0)+(t.day.late||0)}/${t.day.total}</p><p class="text-[10.5px] text-[#203A3C]/75 mt-1">ไป-กลับ</p></div>
            <div class="bg-white/70 rounded-2xl py-2"><p class="font-bold text-base leading-none tnums">${t.hsTot}</p><p class="text-[10.5px] text-[#203A3C]/75 mt-1">เรียนบ้าน</p></div>
          </div>
          <div class="grid ${t.confCnt < 6 ? 'grid-cols-2' : 'grid-cols-1'} gap-2">
            <button type="button" onclick="window.ROLE_GOV.copySchoolSummaryMsg()" class="h-10 rounded-2xl bg-[#203A3C] text-white font-bold text-xs flex items-center justify-center gap-1.5"><i data-lucide="copy" class="w-3.5 h-3.5"></i> คัดลอกยอดทั้ง รร.</button>
            ${t.confCnt < 6 ? `<button type="button" onclick="window.ROLE_GOV.copyFollowUpDormMsg()" class="h-10 rounded-2xl bg-white/80 text-ink font-bold text-xs flex items-center justify-center gap-1.5"><i data-lucide="bell" class="w-3.5 h-3.5"></i> ตามยอด (${6 - t.confCnt} หอ)</button>` : ''}
          </div>
        </section>

        ${(() => {
          const openReps = [];
          DORMS.forEach(dm => {
            (this.dormStatusMap[dm.id]?.repairs || []).forEach(r => {
              if (r.status !== 'ซ่อมเสร็จแล้ว') openReps.push({ dormShort: dm.short, dormFull: dm.full, ...r });
            });
          });
          if (!openReps.length) return '';
          return `
            <section class="soft-card overflow-hidden">
              <div class="px-4 py-2.5 bg-amber-50 flex items-center justify-between gap-2">
                <h3 class="font-bold text-sm text-amber-950 tnums">แจ้งซ่อมอาคารหอนอน (${openReps.length})</h3>
                <button type="button" onclick="window.ROLE_GOV.copyAllDormRepairsMsg()" class="shrink-0 px-2.5 py-1 rounded-xl bg-white text-amber-900 font-bold text-[11px]">คัดลอกส่งอาคาร</button>
              </div>
              <div class="divide-y divide-line/60 bg-white">
                ${openReps.slice(0, 6).map(r => `
                  <div class="p-3 flex items-center justify-between gap-2">
                    <span class="truncate"><b>หอ${esc(r.dormShort)}</b> [${esc(r.category)}] ${esc(r.detail)}${r.urgent ? ' <b class="text-rose-600">(ด่วน)</b>' : ''}</span>
                    <span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10.5px] font-bold shrink-0">${esc(r.status)}</span>
                  </div>
                `).join('')}
              </div>
            </section>
          `;
        })()}

        <div class="space-y-2.5">
          ${DORMS.map(dm => {
            const x = t.dorms[dm.id] || {};
            const priv = this.dormPrivMap[dm.id] || {};
            const hk = priv.hk || {};
            return `
              <section class="soft-card overflow-hidden">
                <div class="px-4 py-2.5 text-white flex items-center justify-between" style="background:${dm.main};">
                  <div>
                    <h3 class="font-bold text-sm">หอ${dm.full}</h3>
                    <p class="text-[11px] opacity-90">${x.confirmed ? `ยืนยันแล้ว ${x.confirmedAt} น.` : 'รอยืนยันรอบเช้า'}</p>
                  </div>
                  <span class="font-bold text-xl tnums">${x.inSchool??0}/${x.total??(this.studentBuckets[dm.id]?.length||0)}</span>
                </div>
                <div class="p-3.5 bg-white space-y-2">
                  <div class="grid grid-cols-4 gap-1.5 text-center bg-[#F2F7FD] rounded-2xl p-2 tnums">
                    <div><b>${x.inSchool||0}</b><p class="text-[10px] text-muted">อยู่ รร.</p></div>
                    <div><b class="text-rose-600">${x.fever||0}</b><p class="text-[10px] text-muted">มีไข้</p></div>
                    <div><b class="text-amber-700">${(x.sick||0)+(x.hospital||0)}</b><p class="text-[10px] text-muted">พยบ./รพ.</p></div>
                    <div><b class="text-muted">${x.atHome||0}</b><p class="text-[10px] text-muted">กลับบ้าน</p></div>
                  </div>
                  ${(hk.morning || hk.noon || hk.evening) ? `<p class="text-muted">แม่บ้าน: เช้า ${hk.morning||'-'} · กลางวัน ${hk.noon||'-'} · เย็น ${hk.evening||'-'}</p>` : ''}
                  ${priv.dailyNote ? `<p class="bg-[#F2F7FD] rounded-xl px-3 py-2 text-ink">บันทึกหอ: ${esc(priv.dailyNote)}</p>` : ''}
                </div>
              </section>
            `;
          }).join('')}
        </div>
      </div>
    `;
  },

  /* ========================================================================
   * ผู้บริหาร: สถิติสุขภาพ
   * ======================================================================== */
  renderExecHealth(root) {
    const stDoc = this.monthStatsDoc || { totalVisits: 0, uniqueCount: 0, dormCnt: {}, symCnt: {} };
    const cats = [...DORMS.map(d => ({ key: d.short, id: d.id, color: d.main })), { key: 'ไป-กลับ', id: 'day', color: '#64798A' }];
    const cnt = stDoc.dormCnt || {};
    const cleanSymMap = {};
    Object.entries(stDoc.symCnt || {}).forEach(([k, v]) => {
      const ck = String(k || '').replace(/[\[\]"'“”‘’\x60´]/g, '').replace(/^[\s,;:\-]+|[\s,;:\-]+$/g, '').trim();
      if (!ck || ck === '-') return;
      cleanSymMap[ck] = (cleanSymMap[ck] || 0) + v;
    });
    const topSym = Object.entries(cleanSymMap).sort((a, b) => b[1] - a[1]).slice(0, 5);

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        <div class="grid grid-cols-2 gap-3">
          <div class="rounded-3xl p-4 text-white shadow-card" style="background:#203A3C;"><p class="text-white/80">เจ็บป่วยเดือนนี้ (รายคน)</p><p class="font-bold text-3xl mt-1 tnums">${stDoc.uniqueCount || 0}</p></div>
          <div class="rounded-3xl p-4 text-white shadow-card" style="background:#3F8897;"><p class="text-white/80">รับบริการ (รายครั้ง)</p><p class="font-bold text-3xl mt-1 tnums">${stDoc.totalVisits || 0}</p></div>
        </div>
        <section class="soft-card p-4 space-y-2">
          <div class="flex items-center justify-between"><h3 class="font-bold text-sm text-ink">เจ็บป่วยรายหอนอนเดือนนี้</h3><button type="button" onclick="window.ROLE_GOV.refreshExecMonthStats();window.APP.toast('อัปเดตสถิติเดือนนี้แล้วค่ะ','info');" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-ink flex items-center justify-center"><i data-lucide="refresh-cw" class="w-3.5 h-3.5"></i></button></div>
          <div class="h-48"><canvas id="execChDorm"></canvas></div>
        </section>
        <section class="soft-card p-4 space-y-2.5">
          <h3 class="font-bold text-sm text-ink">5 อันดับกลุ่มอาการป่วยเดือนนี้</h3>
          ${topSym.map(([n, v], i) => `<div class="space-y-1"><div class="flex justify-between gap-2"><span class="truncate">${i+1}. ${esc(n)}</span><b class="tnums">${v}</b></div><div class="h-2 bg-[#EBF1F6] rounded-full overflow-hidden"><div class="h-full bg-[#3F8897] rounded-full" style="width:${(v/(topSym[0]?.[1]||1))*100}%"></div></div></div>`).join('') || '<p class="text-center text-muted py-4">ยังไม่มีข้อมูลสรุปเดือนนี้</p>'}
        </section>
      </div>
    `;

    if (window.Chart) {
      this.charts.dorm = new Chart(document.getElementById('execChDorm'), {
        type: 'bar',
        data: { labels: cats.map(c => c.key), datasets: [{ data: cats.map(c => cnt[c.id] || 0), backgroundColor: cats.map(c => c.color), borderRadius: 8 }] },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } }, x: { grid: { display: false } } } }
      });
    }
  },

  /* ========================================================================
   * สรุปเดือน A4 (ผู้บริหาร & ครูธุรการ)
   * ======================================================================== */
  renderMonthlyA4(root) {
    const dm = getDorm(this.monthDormId);
    const daysInMonth = new Date(this.monthYear, this.monthIdx + 1, 0).getDate();
    const days = Array.from({ length: daysInMonth }, (_, i) => i + 1);
    const rows = Object.values(this.rollupDoc?.students || {}).sort((a, b) => (a.className||'').localeCompare(b.className||'','th') || (a.nickname||'').localeCompare(b.nickname||'','th'));

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        <section class="no-print soft-card p-4 space-y-3">
          <h2 class="font-bold text-base text-ink">แบบสรุปการเช็คชื่อประจำเดือน A4</h2>
          <div class="grid grid-cols-2 gap-2">
            <select onchange="window.ROLE_GOV.monthDormId=this.value;window.ROLE_GOV.subscribeRollup();" class="h-10 bg-[#EBF1F6] rounded-xl px-2.5 font-bold text-ink outline-none">
              ${DORMS.map(d => `<option value="${d.id}" ${this.monthDormId===d.id?'selected':''}>หอ${d.full}</option>`).join('')}
            </select>
            <select onchange="window.ROLE_GOV.monthIdx=Number(this.value);window.ROLE_GOV.subscribeRollup();" class="h-10 bg-[#EBF1F6] rounded-xl px-2.5 font-bold text-ink outline-none">
              ${THAI_MONTHS_FULL.map((m, i) => `<option value="${i}" ${this.monthIdx===i?'selected':''}>${m} ${this.monthYear+543}</option>`).join('')}
            </select>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <button type="button" onclick="window.print()" class="h-11 rounded-2xl bg-[#203A3C] text-white font-bold text-xs flex items-center justify-center gap-1.5"><i data-lucide="printer" class="w-4 h-4"></i> พิมพ์ A4 แนวนอน</button>
            <button type="button" onclick="window.ROLE_GOV.exportMonthlyA4Excel()" class="h-11 rounded-2xl bg-emerald-600 text-white font-bold text-xs flex items-center justify-center gap-1.5"><i data-lucide="file-spreadsheet" class="w-4 h-4"></i> ส่งออก Excel</button>
          </div>
        </section>

        <section class="soft-card p-4 space-y-3">
          <div class="text-center">
            <p class="font-bold text-sm text-ink">แบบสรุปการเช็คชื่อนักเรียนประจำเดือน ${THAI_MONTHS_FULL[this.monthIdx]} ${this.monthYear + 543}</p>
            <p class="text-muted">หอ${dm.full} · ${esc(this.app.getCfg().schoolName)}</p>
          </div>
          <div class="flex flex-wrap justify-center gap-x-2.5 gap-y-1 text-[10.5px] bg-[#F2F7FD] rounded-xl px-2.5 py-1.5 text-muted">
            <span><b>●</b> อยู่หอ</span><span><b class="text-rose-600">ข</b> มีไข้</span><span><b class="text-amber-700">พ</b> เรือนพยบ.</span><span><b class="text-purple-700">ร</b> ส่ง รพ.</span><span><b>ม</b> มาเรียน</span><span><b>ส</b> สาย</span><span><b>ก</b> กลับบ้าน</span><span><b>ล</b> ลา/ขาด</span><span><b>ต</b> เรียนบ้าน</span><span><b>อ</b> อื่นๆ</span>
          </div>
          <div class="overflow-x-auto">
            <table class="print-table w-full text-[10px] border-collapse">
              <thead><tr class="bg-[#EBF1F6]"><th class="border border-line px-1 py-1">ที่</th><th class="border border-line px-2 py-1 text-left">ชื่อเล่น · ชื่อ–สกุล</th>${days.map(d => `<th class="border border-line px-1 py-1">${d}</th>`).join('')}</tr></thead>
              <tbody>
                ${rows.map((r, i) => `
                  <tr>
                    <td class="border border-line py-1 text-center tnums">${i+1}</td>
                    <td class="name-col border border-line px-2 py-1 whitespace-nowrap">${esc(formatStudentLabel(r, 'summary'))}</td>
                    ${days.map(d => `<td class="border border-line py-1 text-center">${esc(r.days?.[String(d)] || '')}</td>`).join('')}
                  </tr>
                `).join('') || `<tr><td colspan="${days.length+2}" class="py-8 text-center text-muted">ยังไม่มีบันทึกเช็คชื่อของหอนี้ในเดือนที่เลือก</td></tr>`}
              </tbody>
            </table>
          </div>
          <div class="grid grid-cols-3 gap-2 pt-4 text-center text-[11px] text-muted border-t border-line/70">
            <div><p class="pt-4 border-b border-dotted border-slate-400 mx-2"></p><p class="mt-1 font-semibold text-ink">ครูหอนอน</p></div>
            <div><p class="pt-4 border-b border-dotted border-slate-400 mx-2"></p><p class="mt-1 font-semibold text-ink">หัวหน้างานหอนอน</p></div>
            <div><p class="pt-4 border-b border-dotted border-slate-400 mx-2"></p><p class="mt-1 font-semibold text-ink">ผู้อำนวยการ</p></div>
          </div>
        </section>
      </div>
    `;
  },

  copyFollowUpDormMsg() {
    const dorms = this.summaryDoc?.dorms || {};
    const pending = DORMS.filter(dm => !dorms[dm.id]?.confirmed).map(dm => `หอ${dm.full}`);
    if (!pending.length) return this.app.toast('ทุกหอนอนยืนยันยอดเช้าครบแล้วค่ะ', 'success');
    const particle = this.app.profile?.particle || 'ค่ะ';
    const periodLbl = getAutoReportPeriodLabel();
    const msg = `เรียนครูหอนอน และครูเวรประจำวันทุกท่าน\n\nขออนุญาตติดตามการยืนยันยอดนักเรียน (${periodLbl})\nประจำวันที่ ${formatThaiDate(this.dateISO, true)}\nหอนอนที่ยังไม่ได้กดยืนยันยอด: ${pending.join(', ')}\n\nขอบคุณ${particle} 🙏🏻`;
    this.app.copyText(msg);
  },

  copySchoolSummaryMsg() {
    const t = this.getTotals();
    const particle = this.app.profile?.particle || 'ค่ะ';
    const periodLbl = getAutoReportPeriodLabel();
    const dormLines = DORMS.map(dm => {
      const x = t.dorms[dm.id];
      return x?.confirmed
        ? `• หอ${dm.short}: มาเรียน ${x.inSchool}/${x.total} คน (กลับบ้าน ${x.atHome || 0})`
        : `• หอ${dm.short}: รอยืนยันยอดเช้า`;
    });
    const lines = [
      `เรียนผู้บริหาร และคณะครูทุกท่าน`,
      '',
      `ขออนุญาตแจ้งสรุปยอดนักเรียน (${periodLbl})`,
      `ประจำวันที่ ${formatThaiDate(this.dateISO, true)}`,
      `ยอดมาเรียนรวมทั้งโรงเรียน: ${t.presentTotal}/${t.grandTotal} คน`,
      `- นักเรียนประจำ: ${t.bIn}/${t.bTot} คน`,
      `- นักเรียนไป-กลับ: ${(t.day.present || 0) + (t.day.late || 0)}/${t.day.total} คน (มาสาย ${t.day.late || 0})`,
      `- นักเรียนเรียนตามบ้าน: ${t.hsTot} คน`,
      '',
      ...dormLines,
      '',
      `ขอบคุณ${particle} 🙏🏻`
    ];
    this.app.copyText(lines.join('\n'));
  },

  copyAllDormRepairsMsg() {
    const openReps = [];
    DORMS.forEach(dm => {
      (this.dormStatusMap[dm.id]?.repairs || []).forEach(r => {
        if (r.status !== 'ซ่อมเสร็จแล้ว') openReps.push({ dormFull: dm.full, ...r });
      });
    });
    const particle = this.app.profile?.particle || 'ค่ะ';
    const periodLbl = getAutoReportPeriodLabel();
    const lines = [
      `เรียนผู้บริหาร และฝ่ายอาคารสถานที่`,
      '',
      `ขออนุญาตแจ้งสรุปรายการซ่อมบำรุงอาคารหอนอนทั้ง 6 หอ (${periodLbl})`,
      `วันที่ ${formatThaiDate(todayISO(), true)} · จำนวน ${openReps.length} รายการ`,
      '',
      ...openReps.map((r, i) => `${i + 1}. หอ${r.dormFull} [${r.category}] ${r.detail}${r.urgent ? ' (ด่วน)' : ''} — ${r.status}`),
      '',
      `ขอบคุณ${particle} 🙏🏻`
    ];
    this.app.copyText(lines.join('\n'));
  },

  exportMonthlyA4Excel() {
    if (!window.XLSX) return this.app.toast('กำลังโหลดตัวสร้างไฟล์ Excel กรุณาลองอีกครั้งค่ะ', 'error');
    const dm = getDorm(this.monthDormId);
    const daysInMonth = new Date(this.monthYear, this.monthIdx + 1, 0).getDate();
    const days = Array.from({ length: daysInMonth }, (_, i) => i + 1);
    const rows = Object.values(this.rollupDoc?.students || {}).sort((a, b) =>
      (a.className || '').localeCompare(b.className || '', 'th') ||
      (a.nickname || '').localeCompare(b.nickname || '', 'th')
    );

    const header = ['ที่', 'ชื่อเล่น', 'ชื่อ–สกุล', 'ห้องเรียน', ...days.map(String)];
    const aoa = [
      [`แบบสรุปการเช็คชื่อนักเรียนประจำเดือน ${THAI_MONTHS_FULL[this.monthIdx]} ${this.monthYear + 543}`],
      [`หอ${dm.full} · ${this.app.getCfg().schoolName || ''}`],
      [],
      header,
      ...rows.map((r, i) => [
        i + 1, r.nickname || '', r.fullName || '', r.className || '',
        ...days.map(d => r.days?.[String(d)] || '')
      ])
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), `หอ${dm.short}`);
    const ym = `${this.monthYear}-${String(this.monthIdx + 1).padStart(2, '0')}`;
    XLSX.writeFile(wb, `สรุปเช็คชื่อ_${dm.short}_${ym}.xlsx`);
    this.app.toast('ส่งออกไฟล์ Excel เรียบร้อยแล้วค่ะ', 'success');
  },

  filterDirDomList(qVal) {
    this.dirSearch = qVal;
    const q = qVal.trim().toLowerCase();
    const box = document.getElementById('execDirList');
    if (!box) return;
    box.querySelectorAll('[data-dir-row]').forEach(el => {
      const hay = el.getAttribute('data-hay') || '';
      el.style.display = (!q || hay.includes(q)) ? '' : 'none';
    });
  },

  renderExecDirectory(root) {
    const all = Object.values(this.studentBuckets).flat();
    const q = this.dirSearch.trim().toLowerCase();
    const byType = all.filter(st => this.dirType === 'all' || st.studentType === this.dirType);

    root.innerHTML = `
      <div class="space-y-3 text-xs">
        <input type="text" value="${esc(this.dirSearch)}" oninput="window.ROLE_GOV.filterDirDomList(this.value)" placeholder="ค้นหาชื่อเล่น ชื่อจริง หรือห้องเรียน..." class="w-full h-11 bg-white rounded-2xl px-4 text-sm outline-none shadow-2xs" />
        <div class="bg-[#EBF1F6] p-1 rounded-2xl grid grid-cols-4 gap-1">
          ${[['all','ทั้งหมด'],['ประจำ','ประจำ'],['ไป-กลับ','ไป-กลับ'],['เรียนตามบ้าน','เรียนบ้าน']].map(([k, lbl]) => `<button type="button" onclick="window.ROLE_GOV.dirType='${k}';window.APP.render();" class="py-1.5 rounded-xl transition ${this.dirType===k?'bg-white text-ink font-bold shadow-2xs':'text-muted font-semibold'}">${lbl}</button>`).join('')}
        </div>
        <div id="execDirList" class="soft-card divide-y divide-line/60 overflow-hidden">
          ${byType.map(st => {
            const hay = `${st.nickname} ${st.fullName || ''} ${st.fullNameNoTitle} ${st.className} ${st.id}`.toLowerCase();
            const hide = (q && !hay.includes(q)) ? 'style="display:none;"' : '';
            return `
              <div data-dir-row data-hay="${esc(hay)}" ${hide} class="p-3 bg-white flex items-center justify-between gap-2">
                <div class="flex items-center gap-2.5 min-w-0">${avatarHTML(st, 'sm')}<div class="min-w-0"><p class="font-bold text-sm text-ink truncate">${esc(formatStudentLabel(st, 'card'))}</p><div class="flex items-center gap-1.5 mt-0.5"><span class="text-muted">(${esc(st.className)})</span>${dormTagHTML(st)}</div></div></div>
                <span class="text-muted shrink-0 tnums">${esc(st.id)}</span>
              </div>
            `;
          }).join('') || '<p class="text-center text-muted py-8 bg-white">ไม่พบรายชื่อนักเรียน</p>'}
        </div>
      </div>
    `;
  }
};