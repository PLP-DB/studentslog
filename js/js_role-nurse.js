/**
 * js/role-nurse.js (v4)
 * หน้างานจริงของ ครูพยาบาล (4 แท็บ: คัดกรองเช้า · เรือนพยาบาล · เฝ้าระวังโรค · สถิติและยา)
 */
import { FB } from './firebase-core.js';
import { addDoc, collection, doc, getDoc, serverTimestamp, where } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import {
  DORMS, ATK_DISEASES, CONTAGIOUS_DISEASES, INFIRMARY_STATUSES, INFIRMARY_REFERRALS, DEFAULT_SYMPTOMS,
  THAI_MONTHS_FULL, THAI_MONTHS_SHORT,
  esc, getDorm, todayISO, nowHHMM, addDaysISO, formatThaiDate, getWeekId,
  avatarHTML, dormTagHTML, exportCardAsPng, sortStudentsMap, minSleepByAge,
  parseKnownMultiSelect, renderDatePickerBarHTML, openEmergencyCardSheet,
  showUndoToast, calcDurationMinutes, formatDurationThai, isHolidayOrWeekend
} from './shared-utils.js';

const RECENT_SENDERS_KEY = 'plp_recent_senders_v4';
const DOCTOR_SPECS = ['แพทย์พัฒนาการ', 'จิตเวช', 'ลมชัก/ระบบประสาท', 'ไทรอยด์/ต่อมไร้ท่อ', 'โรคหัวใจ', 'ตา/หูคอจมูก'];

export const NurseRole = {
  app: null,
  tab: 'clinic', // 'triage' | 'clinic' | 'outbreak' | 'stats_meds'
  selectedDate: todayISO(),
  callSortMode: 'class',
  statsSubTab: 'stats', // 'stats' | 'meds'
  statsPeriodMode: 'month', // 'month' | 'term1' | 'term2' | 'year'
  statsYear: new Date().getFullYear(),
  statsMonth: new Date().getMonth(),
  historySearch: '',
  rankingExpanded: false,
  collapsedCards: {},
  toggleSubTab: { transfer: 0, returned: 0 },

  // ข้อมูลสดจากระบบ
  studentBuckets: {},
  medBucketCache: {},
  dormPubMap: {},
  dormPrivMap: {},
  yesterdayDormPubMap: {},
  gateDoc: null,
  callsDoc: null,
  dayCases: [],
  todayCases: [],
  monthlyStatsMap: {},
  trendDoc: null,
  _monthStatsUnsub: null,
  pathogenLogs: [],
  sleepMap: {},
  charts: {},

  // Drafts
  caseDraft: null,
  handoverDraft: null,
  manualCallDraft: null,
  editCallDraft: null,
  pathogenDraft: null,
  apptDraft: null,

  mount(app) {
    this.app = app;
    this.selectedDate = todayISO();
    this.tab = 'clinic';
    this.subscribeAll();
  },

  subscribeAll() {
    this.app.clearRoleListeners();
    const today = todayISO();
    const weekId = getWeekId(today);

    const syncVer = this.app.syncMeta?.lastStudentSyncIso || '';
    ['chai1','chai2','chai3','chai4','ying1','ying2','day','homeschool'].forEach(bKey => {
      FB.getStudentsBucketCached(bKey, syncVer).then((data) => {
        this.studentBuckets[bKey] = sortStudentsMap(data?.items);
        this.app.render();
      }).catch(() => {});
    });

    // ฟังสดเฉพาะเอกสารสรุปแนวโน้ม (1 Read) และเดือนปัจจุบัน (1 Read) เพื่อมอนิเตอร์กราฟได้ตลอด
    this.app.addRoleUnsub(FB.watchDoc(['infirmaryStats', 'trend'], (data) => {
      this.trendDoc = data || { counts: {} };
      if (this.tab === 'stats_meds' && this.statsSubTab === 'stats') this.app.render();
    }));
    const curYm = today.slice(0, 7);
    this.app.addRoleUnsub(FB.watchDoc(['infirmaryMonthlyStats', curYm], (data) => {
      if (data) this.monthlyStatsMap[curYm] = data;
      if (this.tab === 'stats_meds' && this.statsSubTab === 'stats') this.app.render();
    }));

    const yesterday = addDaysISO(today, -1);
    this.yesterdayDormPubMap = {};
    DORMS.forEach(dm => {
      FB.getDocOnce(['dailyDormPublic', `${yesterday}_${dm.id}`]).then((data) => {
        this.yesterdayDormPubMap[dm.id] = data || {};
        if (this.tab === 'triage') this.app.render();
      }).catch(() => {});

      this.app.addRoleUnsub(FB.watchDoc(['dailyDormPublic', `${today}_${dm.id}`], (data) => {
        this.dormPubMap[dm.id] = data || {};
        this.app.render();
      }));
      this.app.addRoleUnsub(FB.watchDoc(['dailyDormPrivate', `${today}_${dm.id}`], (data) => {
        this.dormPrivMap[dm.id] = data || {};
        this.app.render();
      }));
      this.app.addRoleUnsub(FB.watchDoc(['sleepLogs', `${weekId}_${dm.id}`], (data) => {
        this.sleepMap[dm.id] = data || {};
        this.app.render();
      }));
    });

    this.app.addRoleUnsub(FB.watchDoc(['dailyGate', today], (data) => {
      this.gateDoc = data || { records: {} };
      this.app.render();
    }));

    this.app.addRoleUnsub(FB.watchDoc(['nurseCalls', today], (data) => {
      this.callsDoc = data || { queue: [], ackIds: {} };
      this.app.render();
    }));

    this.app.addRoleUnsub(FB.watchCollection('infirmaryCases', [where('date', '==', today)], (rows) => {
      this.todayCases = rows.sort((a, b) => `${b.time||''}`.localeCompare(`${a.time||''}`));
      if (this.selectedDate === today) this.dayCases = this.todayCases;
      this.app.render();
    }));

    this.subscribeSelectedDateCases();

    const cutoff14 = addDaysISO(today, -14);
    this.app.addRoleUnsub(FB.watchCollection('pathogenLogs', [where('date', '>=', cutoff14)], (rows) => {
      this.pathogenLogs = rows.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      this.app.render();
    }));
  },

  subscribeSelectedDateCases() {
    if (this._dayCaseUnsub) { try { this._dayCaseUnsub(); } catch (_) {} }
    if (this.selectedDate === todayISO()) {
      this.dayCases = this.todayCases;
      return;
    }
    this._dayCaseUnsub = FB.watchCollection('infirmaryCases', [where('date', '==', this.selectedDate)], (rows) => {
      this.dayCases = rows.sort((a, b) => `${b.time||''}`.localeCompare(`${a.time||''}`));
      this.app.render();
    });
    this.app.addRoleUnsub(this._dayCaseUnsub);
  },

  async loadMonthlyStatsForSelected(forceRefresh = false) {
    const ym = `${this.statsYear}-${String(this.statsMonth + 1).padStart(2, '0')}`;
    if (!forceRefresh && this.monthlyStatsMap[ym]) return;
    try {
      let data = await FB.getMonthlyStatsCached(ym, forceRefresh);
      if (!data && forceRefresh) {
        const symMaster = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;
        data = await FB.recomputeMonthlyStatsForMonth(ym, symMaster);
      }
      this.monthlyStatsMap[ym] = data || { ym, totalVisits: 0, uniqueCount: 0, dormCnt: {}, dailyStack: {}, symCnt: {}, symTotal: 0, refStats: { opd: 0, dormCare: 0, admit: 0, refer: 0, home: 0, referCases: [] }, _empty: true };
      if (this.tab === 'stats_meds' && this.statsSubTab === 'stats') {
        const mount = document.getElementById('nurseStatsMount');
        if (mount) this.renderStatsCharts(mount);
      }
    } catch (err) {
      console.error('Load monthly stats error:', err);
    }
  },

  /* --- โหลดข้อมูลสุขภาพ/ยา On-Demand เพื่อเปิดการ์ดข้อมูลฉุกเฉินส่งต่อ รพ. --- */
  async openEmergencyCardForStudent(sid) {
    const st = this.getStu(sid);
    if (!st) return this.app.toast('ไม่พบข้อมูลนักเรียนคนนี้ในระบบค่ะ', 'error');
    const bKey = st.dormId || (st.studentType === 'เรียนตามบ้าน' ? 'homeschool' : 'day');
    if (!this.medBucketCache[bKey]) {
      try {
        const data = await FB.getDocOnce(['studentMedical', bKey]);
        this.medBucketCache[bKey] = data?.items || {};
      } catch (err) {
        console.warn('Load studentMedical warning:', err);
        this.medBucketCache[bKey] = {};
      }
    }
    openEmergencyCardSheet(this.app, st, this.medBucketCache[bKey][sid] || {});
  },

  async openAppointmentSheet(sid) {
    const st = this.getStu(sid);
    if (!st) return this.app.toast('ไม่พบข้อมูลนักเรียนคนนี้ในระบบค่ะ', 'error');
    const bKey = st.dormId || (st.studentType === 'เรียนตามบ้าน' ? 'homeschool' : 'day');
    if (!this.medBucketCache[bKey]) {
      try {
        const data = await FB.getDocOnce(['studentMedical', bKey]);
        this.medBucketCache[bKey] = data?.items || {};
      } catch (_) {
        this.medBucketCache[bKey] = {};
      }
    }
    let curAppt = {};
    if (st.dormId) {
      try {
        const dData = await FB.getDocOnce(['dormCurrentStatus', st.dormId]);
        curAppt = dData?.appointments?.[sid] || {};
      } catch (_) {}
    }
    const oldText = this.medBucketCache[bKey][sid]?.appointment || '';
    this.apptDraft = {
      sid,
      bKey,
      dormId: st.dormId || '',
      oldText,
      date: curAppt.date || todayISO(),
      doctor: curAppt.doctor || '',
      hospital: curAppt.hospital || (this.app.getCfg().hospitals?.[0] || '')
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
        ${d.oldText ? `<div class="p-2.5 rounded-xl bg-canvas border border-line text-muted"><b>วันนัดเดิมใน StudentData:</b> ${esc(d.oldText)}</div>` : ''}
        <div>
          <label class="font-bold text-ink block mb-1">1. วันที่นัดพบแพทย์</label>
          <input type="date" value="${esc(d.date)}" onchange="window.ROLE_NURSE.apptDraft.date=this.value;" class="w-full h-11 bg-canvas border border-line rounded-2xl px-3 text-sm outline-none font-semibold" />
        </div>
        <div class="space-y-1.5">
          <label class="font-bold text-ink block">2. แพทย์ / คลินิกที่พบ</label>
          <div class="flex flex-wrap gap-1.5">
            ${DOCTOR_SPECS.map(sp => `<button type="button" onclick="window.ROLE_NURSE.apptDraft.doctor='${sp}';document.getElementById('nurseApptDocInp').value='${sp}';" class="px-2.5 py-1 rounded-xl border font-semibold ${d.doctor===sp?'bg-purple-700 text-white border-transparent':'bg-canvas text-ink border-line'}">${sp}</button>`).join('')}
          </div>
          <input id="nurseApptDocInp" type="text" value="${esc(d.doctor)}" oninput="window.ROLE_NURSE.apptDraft.doctor=this.value;" placeholder="หรือพิมพ์ระบุแพทย์/คลินิกเอง..." class="w-full h-10 bg-canvas border border-line rounded-xl px-3 text-sm outline-none" />
        </div>
        <div>
          <label class="font-bold text-ink block mb-1">3. โรงพยาบาลที่พบ</label>
          <select onchange="window.ROLE_NURSE.apptDraft.hospital=this.value;" class="w-full h-11 bg-canvas border border-line rounded-2xl px-3 text-sm outline-none">
            ${hospitals.map(h => `<option value="${esc(h)}" ${d.hospital===h?'selected':''}>${esc(h)}</option>`).join('')}
            <option value="อื่นๆ" ${!hospitals.includes(d.hospital) && d.hospital ? 'selected' : ''}>อื่นๆ</option>
          </select>
        </div>
      </div>
      <div class="p-4 bg-white border-t border-line shrink-0 sheet-safe-pb">
        <button onclick="window.ROLE_NURSE.saveAppointment()" class="w-full h-12 rounded-2xl bg-purple-700 text-white font-display font-bold text-sm">บันทึกและเขียนทับลง StudentData</button>
      </div>
    `, false);
  },

  async saveAppointment() {
    const d = this.apptDraft;
    if (!d.date || !d.doctor.trim()) return this.app.toast('กรุณาเลือกวันที่และระบุแพทย์ที่พบค่ะ', 'error');
    const st = this.getStu(d.sid);
    const apptText = `${formatThaiDate(d.date)} · ${d.doctor.trim()} · ${d.hospital || '-'}`;

    if (d.dormId) {
      await FB.saveDocMerge(['dormCurrentStatus', d.dormId], {
        appointments: {
          [d.sid]: { date: d.date, doctor: d.doctor.trim(), hospital: d.hospital || '-', text: apptText, updatedAt: todayISO() }
        }
      });
    }
    await FB.saveDocMerge(['studentMedical', d.bKey], {
      items: { [d.sid]: { appointment: apptText } }
    }).catch(() => {});
    if (this.medBucketCache[d.bKey]?.[d.sid]) {
      this.medBucketCache[d.bKey][d.sid].appointment = apptText;
    }

    const sheetRes = await FB.updateStudentAppointmentToSheet(d.sid, apptText);
    await FB.logAudit(`ครูพยาบาลอัปเดตวันนัดพบแพทย์: ${st?.nickname || d.sid} (${apptText})`);
    this.app.closeSheet(true);
    this.app.toast(sheetRes.sheetOk ? 'บันทึกวันนัดและเขียนทับลง StudentData เรียบร้อยแล้วค่ะ' : 'บันทึกวันนัดในระบบแล้วค่ะ', 'success');
  },

  /* --- จำรายชื่อผู้ส่งต่อที่ใช้บ่อย 3 อันดับล่าสุด --- */
  getRecentSenders() {
    try {
      const arr = JSON.parse(localStorage.getItem(RECENT_SENDERS_KEY) || '[]');
      return Array.isArray(arr) ? arr.slice(0, 3) : [];
    } catch (_) {
      return [];
    }
  },

  recordRecentSender(name) {
    const clean = String(name || '').trim();
    if (!clean || clean === 'นักเรียน' || clean === 'ผู้ปกครอง') return;
    try {
      const next = [clean, ...this.getRecentSenders().filter(x => x !== clean)].slice(0, 3);
      localStorage.setItem(RECENT_SENDERS_KEY, JSON.stringify(next));
    } catch (_) {}
  },

  destroyCharts() {
    Object.values(this.charts).forEach(ch => { try { ch.destroy(); } catch (_) {} });
    this.charts = {};
  },

  getAllStudents() {
    return Object.values(this.studentBuckets).flat();
  },

  getStu(sid) {
    return this.getAllStudents().find(s => s.id === sid);
  },

  getTheme() {
    return { main: '#256F8A', dark: '#1B556B', soft: '#EDF6F9', border: '#C7E2EC', title: 'งานส่งเสริมสุขภาพ', icon: 'stethoscope' };
  },

  getNavItems() {
    const candidates = this.getMorningCandidates();
    const ackIds = this.callsDoc?.ackIds || {};
    const calledIds = new Set((this.callsDoc?.queue || []).map(q => q.studentId));
    const untriaged = candidates.filter(c => !ackIds[c.st.id] && !calledIds.has(c.st.id)).length;
    const waitingCalls = (this.callsDoc?.queue || []).filter(c => c.status === 'WAITING').length;
    const dl = this.getDailyLists(this.todayCases, todayISO());
    const openClinic = dl.waiting.length + dl.observation.length + dl.waitingReturn.length + dl.transferHosp.length + dl.transferHome.length;
    const outbreaks = this.getOutbreaks().length;

    return [
      { id: 'triage', label: 'คัดกรองเช้า', icon: 'clipboard-list', badge: untriaged },
      { id: 'clinic', label: 'เรือนพยาบาล', icon: 'heart-pulse', badge: waitingCalls + openClinic },
      { id: 'outbreak', label: 'เฝ้าระวังโรค', icon: 'shield-alert', badge: outbreaks, red: true },
      { id: 'stats_meds', label: 'สถิติและยา', icon: 'bar-chart-3', badge: 0 }
    ];
  },

  getFixedBarConfig() { return null; },

  getMorningCandidates() {
    const feverTh = Number(this.app.getCfg().feverThreshold) || 37.5;
    const out = [];
    DORMS.forEach(dm => {
      const pub = this.dormPubMap[dm.id] || {};
      const yPub = this.yesterdayDormPubMap[dm.id] || {};
      (this.studentBuckets[dm.id] || []).forEach(st => {
        if (pub.statuses?.[st.id] === 'AT_HOME') return;
        const temp = pub.morningTemps?.[st.id] || '';
        const note = (pub.morningNotes?.[st.id] || '').trim();
        const mood = pub.morningMoods?.[st.id] || '';
        const isFever = !isNaN(parseFloat(temp)) && parseFloat(temp) >= feverTh;

        // ข้อมูลอาการตั้งแต่เมื่อคืน (ส่งต่อข้ามคืนจาก Wizard เย็นหอนอน)
        const ovTemp = yPub.eveningTemps?.[st.id] || '';
        const ovFever = !isNaN(parseFloat(ovTemp)) && parseFloat(ovTemp) >= feverTh;
        const ovNote = (yPub.eveningNotes?.[st.id] || '').trim();
        const ovCare = yPub.eveningFeverCare?.[st.id] || null;
        const hasOvernight = ovFever || Boolean(ovNote) || Boolean(ovCare);

        if (!isFever && !note && !hasOvernight) return;

        const ovParts = [];
        if (ovFever) ovParts.push(`ไข้ ${ovTemp}°C`);
        if (ovCare?.actions?.length) {
          ovParts.push(`${ovCare.actions.join(', ')}${ovCare.medTime ? ` (${ovCare.medTime} น.)` : ''}`);
        }
        if (ovNote) ovParts.push(ovNote);
        const overnightSummary = ovParts.join(' · ');

        const followUp = pub.overnightFollowUp?.[st.id] || ''; // 'IMPROVED' | 'PERSISTING' | ''
        let tier = 'URGENT'; // 'URGENT' (แดง) | 'PENDING_CHECK' (เหลือง) | 'IMPROVED' (เขียว)
        let tierRank = 1;
        if (!isFever && !note && hasOvernight) {
          if (followUp === 'PERSISTING') { tier = 'URGENT'; tierRank = 1; }
          else if (followUp === 'IMPROVED') { tier = 'IMPROVED'; tierRank = 3; }
          else { tier = 'PENDING_CHECK'; tierRank = 2; }
        }

        out.push({
          st, temp, isFever, mood, note,
          source: `หอ${dm.short}`,
          hasOvernight, overnightSummary, followUp, tier, tierRank
        });
      });
    });

    const gateRecs = this.gateDoc?.records || {};
    (this.studentBuckets.day || []).forEach(st => {
      const r = gateRecs[st.id];
      if (r && r.bodyOk === false && r.bodyNote) {
        out.push({
          st, temp: '', isFever: false, mood: '',
          note: `ป้อมยาม: ${r.bodyNote}`, source: 'ป้อมยาม',
          hasOvernight: false, overnightSummary: '', followUp: '',
          tier: 'URGENT', tierRank: 1
        });
      }
    });

    return out.sort((a, b) => a.tierRank - b.tierRank);
  },

  getOutbreaks() {
    const cfg = this.app.getCfg();
    const minCnt = Number(cfg.outbreakCount) || 2;
    const winDays = Number(cfg.outbreakWindowDays) || 7;
    const cutoff = addDaysISO(todayISO(), -winDays);
    const map = {};
    this.pathogenLogs.filter(p => (p.date || '') >= cutoff).forEach(c => {
      (c.diseases || []).forEach(dis => {
        const scopes = [];
        if (c.dormId) scopes.push({ key: `d:${c.dormId}:${dis}`, scope: `หอ${getDorm(c.dormId).full}`, dis });
        if (c.className) scopes.push({ key: `c:${c.className}:${dis}`, scope: `ห้อง ${c.className}`, dis });
        scopes.forEach(sc => {
          map[sc.key] = map[sc.key] || { scope: sc.scope, disease: sc.dis, cases: [] };
          map[sc.key].cases.push(c);
        });
      });
    });
    return Object.values(map).filter(x => x.cases.length >= minCnt);
  },

  getDailyLists(casesArr, dateISO) {
    const daily = (casesArr || []).filter(c => c.date === dateISO);
    return {
      daily,
      continuousCare: daily.filter(c => c.status === 'ดูแลต่อเนื่อง' || (c.continuousCare && c.continuousCare.trim())),
      waiting: daily.filter(c => c.status === 'รอตรวจ'),
      observation: daily.filter(c => c.status === 'ตรวจ/รักษาแล้ว - พักสังเกตอาการ'),
      waitingReturn: daily.filter(c => c.status === 'ตรวจ/รักษาแล้ว - รอกลับห้อง/หอ'),
      transferHosp: daily.filter(c => c.status === 'รอส่งต่อรพ.'),
      transferHome: daily.filter(c => c.status === 'รอส่งต่อบ้าน'),
      returnedDorm: daily.filter(c => c.status === 'ครูรับกลับห้อง/หอแล้ว'),
      returnedHome: daily.filter(c => c.status === 'ผู้ปกครองรับกลับแล้ว')
    };
  },

  render(root) {
    this.destroyCharts();
    if (this.tab === 'triage') this.renderTriageTab(root);
    else if (this.tab === 'clinic') this.renderClinicTab(root);
    else if (this.tab === 'outbreak') this.renderOutbreakTab(root);
    else this.renderStatsMedsTab(root);
  },

  /* ========================================================================
   * แท็บ 1: คัดกรองเช้า & จัดการคิวเรียกตัวส่ง LINE
   * ======================================================================== */
  renderTriageTab(root) {
    const candidates = this.getMorningCandidates();
    const queue = this.callsDoc?.queue || [];
    const waitingCalls = queue.filter(c => c.status === 'WAITING');
    const ackIds = this.callsDoc?.ackIds || {};
    const calledSet = new Set(queue.map(c => c.studentId));
    const untriaged = candidates.filter(x => !ackIds[x.st.id] && !calledSet.has(x.st.id));

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        <section class="text-white rounded-[26px] p-5 shadow-card space-y-4" style="background:linear-gradient(145deg,#2D7E9B,#1C556B);">
          <div class="flex items-start justify-between gap-2">
            <div>
              <span class="inline-flex items-center gap-1.5 text-xs font-semibold bg-white/15 px-2.5 py-1 rounded-full">
                <i data-lucide="sunrise" class="w-3.5 h-3.5"></i> คัดกรองสุขภาพเช้า
              </span>
              <h2 class="font-display font-bold text-xl pt-1.5">${untriaged.length ? `รอพิจารณา ${untriaged.length} คน` : 'คัดกรองข้อมูลเช้าครบแล้วค่ะ'}</h2>
              <p class="text-white/90 mt-0.5">เรียกนักเรียนมาตรวจ หรือเพิ่มนัดติดตามเอง แล้วบันทึกภาพแจ้งครูใน LINE</p>
            </div>
            <div class="bg-white/15 rounded-2xl px-3 py-2 text-center shrink-0">
              <p class="font-display font-bold text-2xl leading-none">${waitingCalls.length}</p>
              <p class="text-[10.5px] text-white/85 mt-0.5">คิวเรียกตัว</p>
            </div>
          </div>

          <div class="grid grid-cols-2 gap-2">
            <button onclick="window.ROLE_NURSE.openManualCallSheet()" class="h-11 rounded-2xl bg-white/15 border border-white/25 text-white font-display font-bold text-xs flex items-center justify-center gap-1.5">
              <i data-lucide="user-plus" class="w-4 h-4"></i> เพิ่มนัดติดตามเอง
            </button>
            <button onclick="window.ROLE_NURSE.openCallPngSheet()" class="h-11 rounded-2xl bg-white text-ink font-display font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm">
              <i data-lucide="image" class="w-4 h-4 text-sky-700"></i> บันทึกภาพเรียกตัว (${waitingCalls.length})
            </button>
          </div>
        </section>

        ${waitingCalls.length ? `
          <section class="bg-white rounded-3xl border border-sky-200 p-4 shadow-card space-y-2.5">
            <h3 class="font-display font-bold text-sm text-sky-950">คิวเรียกมาเรือนพยาบาลวันนี้ (${waitingCalls.length} คน)</h3>
            ${waitingCalls.map(c => `
              <div class="p-3 rounded-2xl bg-sky-50/60 border border-sky-200/80 flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <p class="font-bold text-sm text-ink truncate">${esc(c.nickname)} · ${esc(c.fullNameNoTitle)} <span class="font-normal text-xs text-muted">(${esc(c.className)})</span></p>
                  <p class="text-amber-900 mt-0.5">เหตุผล: ${esc(c.reason)}</p>
                  ${c.appointmentNote ? `<p class="text-sky-800 font-semibold mt-0.5">เวลานัด: ${esc(c.appointmentNote)}</p>` : ''}
                </div>
                <div class="flex items-center gap-1 shrink-0">
                  <button onclick="window.ROLE_NURSE.openEditCallSheet('${esc(c.id)}')" class="px-2.5 py-1.5 rounded-xl bg-white border border-sky-200 text-sky-800 font-semibold">แก้ไข</button>
                  <button onclick="window.ROLE_NURSE.removeCall('${esc(c.id)}')" class="w-8 h-8 rounded-xl bg-white border border-rose-200 text-rose-600 flex items-center justify-center"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
                </div>
              </div>
            `).join('')}
          </section>
        ` : ''}

        ${candidates.map(item => {
          const st = item.st;
          const isCalled = calledSet.has(st.id);
          const isAck = Boolean(ackIds[st.id]);
          const reason = `${item.isFever ? `มีไข้ ${item.temp}°C ` : ''}${item.note || (item.followUp === 'PERSISTING' ? `ต่อเนื่องจากเมื่อคืน: ${item.overnightSummary}` : item.overnightSummary) || ''}`.trim();

          const borderCls = item.tier === 'URGENT'
            ? 'border-rose-300 bg-rose-50/15'
            : item.tier === 'PENDING_CHECK'
              ? 'border-amber-300 bg-amber-50/15'
              : 'border-emerald-200 bg-emerald-50/10';

          const tierBadge = item.tier === 'URGENT'
            ? (item.hasOvernight ? '<span class="px-2 py-0.5 rounded-lg bg-rose-600 text-white text-[10.5px] font-bold">ด่วน · ยังมีอาการต่อเนื่อง</span>' : '<span class="px-2 py-0.5 rounded-lg bg-rose-600 text-white text-[10.5px] font-bold">ด่วน</span>')
            : item.tier === 'PENDING_CHECK'
              ? '<span class="px-2 py-0.5 rounded-lg bg-amber-100 text-amber-900 text-[10.5px] font-bold">อาการเมื่อคืน · รอหอเช็กซ้ำ</span>'
              : '<span class="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 text-[10.5px] font-bold">เมื่อคืนมีอาการ · เช้านี้ดีขึ้นแล้ว</span>';

          return `
            <div class="bg-white rounded-3xl border ${borderCls} p-4 shadow-card space-y-2.5">
              <div class="flex items-start justify-between gap-2">
                <div class="flex items-center gap-2.5 min-w-0">
                  ${avatarHTML(st, 'md', item.tier === 'URGENT')}
                  <div class="min-w-0">
                    <p class="font-semibold text-sm text-ink truncate">${esc(st.nickname)} · ${esc(st.fullNameNoTitle)}</p>
                    <div class="flex flex-wrap items-center gap-1.5 mt-0.5"><span class="text-muted">${esc(st.className)}</span>${dormTagHTML(st)}${tierBadge}</div>
                  </div>
                </div>
                ${item.temp ? `<span class="px-2.5 py-1 rounded-xl font-bold shrink-0 ${item.isFever?'bg-rose-600 text-white':'bg-canvas text-ink'}">${esc(item.temp)}°C</span>` : `<span class="px-2.5 py-1 rounded-xl bg-amber-50 text-amber-800 font-semibold shrink-0">${esc(item.source)}</span>`}
              </div>

              ${item.hasOvernight ? `
                <div class="bg-amber-50/80 border border-amber-200 rounded-xl px-3 py-2 text-amber-950 space-y-0.5">
                  <p><b>เมื่อคืน:</b> ${esc(item.overnightSummary)}</p>
                  <p><b>เช้านี้:</b> ${item.followUp === 'IMPROVED' ? '<span class="text-emerald-700 font-bold">ครูหอยืนยันว่าดีขึ้น / ปกติแล้ว ✓</span>' : item.followUp === 'PERSISTING' ? '<span class="text-rose-700 font-bold">ครูหอแจ้งว่ายังมีอาการ</span>' : '<span class="text-amber-800">รอครูหอกดเช็กซ้ำ</span>'}${item.temp ? ` (วัดไข้เช้า ${esc(item.temp)}°C)` : ''}</p>
                </div>
              ` : ''}

              ${item.note ? `<p class="bg-canvas rounded-xl px-3 py-2 border border-line/80 text-ink"><b>บันทึกเช้านี้:</b> ${esc(item.note)}</p>` : ''}

              ${isCalled
                ? '<p class="text-emerald-700 font-semibold bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">เพิ่มเข้าคิวเรียกตัวเช้านี้แล้ว ✓</p>'
                : isAck
                  ? '<p class="text-muted bg-canvas rounded-xl px-3 py-2">รับทราบแล้ว (ติดตามอาการที่หอ)</p>'
                  : `<div class="grid grid-cols-2 gap-2">
                       <button onclick="window.ROLE_NURSE.addToCallQueue('${esc(st.id)}','${esc(reason)}')" class="h-10 rounded-xl ${item.tier === 'IMPROVED' ? 'bg-canvas border border-line text-ink' : 'bg-sky-700 text-white'} font-display font-bold">เรียกมาเรือนพยาบาล</button>
                       <button onclick="window.ROLE_NURSE.ackCandidate('${esc(st.id)}')" class="h-10 rounded-xl ${item.tier === 'IMPROVED' ? 'bg-emerald-600 text-white font-display font-bold' : 'bg-canvas border border-line text-ink font-semibold'}">รับทราบ</button>
                     </div>`
              }
            </div>
          `;
        }).join('') || '<div class="bg-white rounded-3xl border border-line p-8 text-center text-muted">ยังไม่มีรายการไข้หรืออาการผิดปกติจากหอนอน/ป้อมยามเช้านี้ค่ะ</div>'}
      </div>
    `;
  },

  async addToCallQueue(sid, reason, appointmentNote = '') {
    const st = this.getStu(sid);
    if (!st) return;
    const queue = [...(this.callsDoc?.queue || [])];
    if (queue.some(q => q.studentId === sid && q.status === 'WAITING')) return this.app.toast('อยู่ในคิวเรียกตัวอยู่แล้วค่ะ', 'info');
    queue.unshift({
      id: 'call_' + Date.now(), studentId: st.id, nickname: st.nickname,
      fullNameNoTitle: st.fullNameNoTitle, className: st.className, dormId: st.dormId || '',
      dormitory: st.dormitory || 'ไป-กลับ',
      reason: (reason || '').trim() || 'นัดตรวจอาการเบื้องต้น',
      appointmentNote: (appointmentNote || '').trim(),
      calledAt: nowHHMM(), status: 'WAITING'
    });
    await FB.saveDocMerge(['nurseCalls', todayISO()], { date: todayISO(), queue });
    this.app.toast(`เพิ่ม ${st.nickname} เข้าคิวเรียกตัวแล้วค่ะ`, 'success');
  },

  openEditCallSheet(callId) {
    const c = (this.callsDoc?.queue || []).find(x => x.id === callId);
    if (!c) return;
    this.editCallDraft = {
      id: c.id, nickname: c.nickname, fullNameNoTitle: c.fullNameNoTitle,
      className: c.className, reason: c.reason || '', appointmentNote: c.appointmentNote || ''
    };
    this.renderEditCallSheet();
  },

  renderEditCallSheet() {
    const d = this.editCallDraft;
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
        <div>
          <h3 class="font-display font-bold text-base text-ink">แก้ไขคิวเรียกมาเรือนพยาบาล</h3>
          <p class="text-xs text-muted">${esc(d.nickname)} · ${esc(d.fullNameNoTitle)} (${esc(d.className)})</p>
        </div>
        <button onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3 overflow-y-auto flex-1 text-xs">
        <div>
          <label class="font-bold text-ink block mb-1.5">เหตุผล / อาการที่เรียกตัว</label>
          <div class="flex flex-wrap gap-1.5 mb-2">
            ${['ล้างแผลต่อเนื่อง','วัดไข้ซ้ำติดตามอาการ','ติดตามอาการจากเมื่อวาน','รับประทานยา/ตรวจอาการ'].map(r => `
              <button type="button" onclick="window.ROLE_NURSE.editCallDraft.reason='${r}';document.getElementById('editCallReasonInp').value='${r}';" class="px-2.5 py-1 rounded-xl border font-semibold bg-canvas border-line text-ink">${r}</button>
            `).join('')}
          </div>
          <input id="editCallReasonInp" type="text" value="${esc(d.reason)}" oninput="window.ROLE_NURSE.editCallDraft.reason=this.value;" class="w-full h-11 bg-canvas border border-line rounded-2xl px-3.5 text-sm outline-none" />
        </div>

        <div>
          <label class="font-bold text-ink block mb-1.5">เวลานัด / ช่วงเวลา</label>
          <div class="flex flex-wrap gap-1.5 mb-2">
            ${['หลังเคารพธงชาติ','พักกลางวัน (12:00 น.)','หลังเลิกเรียน (16:00 น.)'].map(t => `
              <button type="button" onclick="window.ROLE_NURSE.editCallDraft.appointmentNote='${t}';document.getElementById('editCallTimeInp').value='${t}';" class="px-2.5 py-1 rounded-xl border font-semibold bg-canvas border-line text-ink">${t}</button>
            `).join('')}
          </div>
          <input id="editCallTimeInp" type="text" value="${esc(d.appointmentNote)}" oninput="window.ROLE_NURSE.editCallDraft.appointmentNote=this.value;" placeholder="เช่น พักกลางวัน, คาบ 3..." class="w-full h-11 bg-canvas border border-line rounded-2xl px-3.5 text-sm outline-none" />
        </div>
      </div>
      <div class="p-4 bg-white border-t border-line shrink-0 sheet-safe-pb flex gap-2">
        <button onclick="window.ROLE_NURSE.removeCall('${esc(d.id)}');window.APP.closeSheet(true);" class="h-12 px-4 rounded-2xl bg-rose-50 text-rose-700 border border-rose-200 font-semibold text-xs">ยกเลิกคิว</button>
        <button onclick="window.ROLE_NURSE.saveEditedCall()" class="flex-1 h-12 rounded-2xl bg-sky-700 text-white font-display font-bold text-sm">บันทึกการแก้ไขคิว</button>
      </div>
    `, false);
  },

  async saveEditedCall() {
    const d = this.editCallDraft;
    if (!d.reason.trim()) return this.app.toast('กรุณาระบุเหตุผลที่เรียกตัวค่ะ', 'error');
    const queue = (this.callsDoc?.queue || []).map(c =>
      c.id === d.id ? { ...c, reason: d.reason.trim(), appointmentNote: d.appointmentNote.trim() } : c
    );
    await FB.saveDocMerge(['nurseCalls', todayISO()], { date: todayISO(), queue });
    this.app.closeSheet(true);
    this.app.toast('แก้ไขคิวเรียกตัวเรียบร้อยแล้วค่ะ', 'success');
  },

  async ackCandidate(sid) {
    const st = this.getStu(sid);
    await FB.saveDocMerge(['nurseCalls', todayISO()], { date: todayISO(), ackIds: { [sid]: true } });
    showUndoToast(`รับทราบข้อมูล (${st?.nickname || ''}) แล้ว`, async () => {
      await FB.saveDocMerge(['nurseCalls', todayISO()], { date: todayISO(), ackIds: { [sid]: false } });
      this.app.toast('ย้อนกลับสถานะรับทราบแล้วค่ะ', 'info');
    });
  },

  async removeCall(callId) {
    const prevQueue = JSON.parse(JSON.stringify(this.callsDoc?.queue || []));
    const target = prevQueue.find(c => c.id === callId);
    const queue = prevQueue.filter(c => c.id !== callId);
    await FB.saveDocMerge(['nurseCalls', todayISO()], { date: todayISO(), queue });
    showUndoToast(`นำ ${target?.nickname || 'รายการ'} ออกจากคิวแล้ว`, async () => {
      await FB.saveDocMerge(['nurseCalls', todayISO()], { date: todayISO(), queue: prevQueue });
      this.app.toast('นำกลับเข้าคิวเรียกตัวแล้วค่ะ', 'info');
    });
  },

  /* --- เพิ่มนัดติดตามเอง (โหมด tall + ช่องค้นหาตรึงด้านบน ไม่โดนคีย์บอร์ดบัง) --- */
  openManualCallSheet() {
    this.manualCallDraft = { search: '', sid: null, reason: '', appointmentNote: '' };
    this.renderManualCallSheet();
  },

  renderManualCallSheet() {
    const d = this.manualCallDraft;
    const st = d.sid ? this.getStu(d.sid) : null;

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
        <h3 class="font-display font-bold text-base text-ink">เพิ่มนัดติดตามอาการเอง</h3>
        <button onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      ${!st ? `
        <div class="px-4 pt-3 pb-2 bg-white border-b border-line/60 shrink-0">
          <input type="text" value="${esc(d.search)}" oninput="window.ROLE_NURSE.updateManualCallSearchList(this.value)" placeholder="พิมพ์ชื่อเล่น ชื่อจริง หรือห้องเรียน..." class="w-full h-11 bg-canvas border border-line rounded-2xl px-3.5 text-sm outline-none" />
        </div>
        <div id="nurseManualCallList" class="p-4 space-y-2 overflow-y-auto flex-1 text-xs sheet-safe-pb"></div>
      ` : `
        <div class="p-4 space-y-3 overflow-y-auto flex-1 text-xs">
          <div class="p-3 rounded-2xl bg-sky-50 border border-sky-200 flex items-center justify-between">
            <div><p class="font-bold text-sm text-ink">${esc(st.nickname)} · ${esc(st.fullNameNoTitle)}</p><p class="text-muted">${esc(st.className)} · ${esc(st.dormitory)}</p></div>
            <button onclick="window.ROLE_NURSE.manualCallDraft.sid=null;window.ROLE_NURSE.renderManualCallSheet();" class="text-sky-700 font-semibold">เปลี่ยนคน</button>
          </div>
          <div class="flex flex-wrap gap-1.5">
            ${['ล้างแผลต่อเนื่อง','วัดไข้ซ้ำติดตามอาการ','ติดตามอาการจากเมื่อวาน'].map(r => `<button type="button" onclick="window.ROLE_NURSE.manualCallDraft.reason='${r}';document.getElementById('manualCallReasonInp').value='${r}';" class="px-3 py-1.5 rounded-xl border font-semibold bg-canvas border-line text-ink">${r}</button>`).join('')}
          </div>
          <input id="manualCallReasonInp" type="text" value="${esc(d.reason)}" oninput="window.ROLE_NURSE.manualCallDraft.reason=this.value;" placeholder="เหตุผลที่เรียกตัว..." class="w-full h-11 bg-canvas border border-line rounded-2xl px-3.5 text-sm outline-none" />
          <input type="text" value="${esc(d.appointmentNote)}" oninput="window.ROLE_NURSE.manualCallDraft.appointmentNote=this.value;" placeholder="เวลานัด (ถ้ามี เช่น พักกลางวัน)..." class="w-full h-10 bg-canvas border border-line rounded-2xl px-3.5 text-sm outline-none" />
        </div>
        <div class="p-4 bg-white border-t border-line shrink-0 sheet-safe-pb">
          <button onclick="window.ROLE_NURSE.addToCallQueue('${esc(st.id)}',window.ROLE_NURSE.manualCallDraft.reason,window.ROLE_NURSE.manualCallDraft.appointmentNote);window.APP.closeSheet(true);" class="w-full h-12 rounded-2xl bg-sky-700 text-white font-display font-bold text-sm">เพิ่มเข้าคิวเรียกตัว</button>
        </div>
      `}
    `, false, true);

    if (!st) this.updateManualCallSearchList(d.search);
  },

  updateManualCallSearchList(qVal) {
    this.manualCallDraft.search = qVal;
    const box = document.getElementById('nurseManualCallList');
    if (!box) return;
    const q = qVal.trim().toLowerCase();
    const list = this.getAllStudents().filter(x => !q || `${x.nickname} ${x.fullNameNoTitle} ${x.className}`.toLowerCase().includes(q)).slice(0, 30);
    box.innerHTML = list.map(x => `
      <button onclick="window.ROLE_NURSE.manualCallDraft.sid='${esc(x.id)}';window.ROLE_NURSE.renderManualCallSheet();" class="w-full p-2.5 rounded-2xl bg-white border border-line flex items-center justify-between text-left">
        <div><p class="font-semibold text-sm text-ink">${esc(x.nickname)} · ${esc(x.fullNameNoTitle)}</p><div class="flex items-center gap-1.5 mt-0.5"><span class="text-muted">${esc(x.className)}</span>${dormTagHTML(x)}</div></div>
        <i data-lucide="chevron-right" class="w-4 h-4 text-muted"></i>
      </button>
    `).join('') || '<p class="text-center text-muted py-4">ไม่พบรายชื่อนักเรียน</p>';
    if (window.lucide) lucide.createIcons();
  },

  buildCallCardHTML() {
    const waiting = (this.callsDoc?.queue || []).filter(c => c.status === 'WAITING');
    const grouped = {};
    waiting.forEach(c => {
      const key = this.callSortMode === 'class' ? `ห้องเรียน ${c.className}` : (c.dormId ? `หอ${getDorm(c.dormId).full}` : 'นักเรียนไป-กลับ');
      grouped[key] = grouped[key] || [];
      grouped[key].push(c);
    });
    return `
      <div style="font-family:'Google Sans','Sarabun',sans-serif;background:#fff;color:#1E2530;width:100%;box-sizing:border-box;">
        <div style="background:linear-gradient(145deg,#2D7E9B,#1C556B);color:#fff;padding:16px 18px;">
          <div style="font-size:11px;opacity:.9;">งานส่งเสริมสุขภาพ · ${esc(this.app.getCfg().schoolName)}</div>
          <div style="font-family:'Playpen Sans Thai',sans-serif;font-size:19px;font-weight:700;margin-top:4px;">รายชื่อนักเรียนนัดพบพยาบาล (${waiting.length} คน)</div>
          <div style="font-size:12px;opacity:.92;">${formatThaiDate(todayISO(), true)} · เรียงตาม${this.callSortMode==='class'?'ห้องเรียน':'หอนอน'}</div>
        </div>
        <div style="padding:14px 18px;display:flex;flex-direction:column;gap:10px;font-size:12px;">
          ${Object.keys(grouped).sort().map(gk => `
            <div style="background:#F7F6F2;border:1px solid #E6E3DC;border-radius:12px;padding:10px 12px;">
              <div style="font-family:'Playpen Sans Thai',sans-serif;font-weight:700;border-bottom:1px dashed #CBD5E1;padding-bottom:4px;margin-bottom:4px;">${esc(gk)}</div>
              ${grouped[gk].map(c => `<div style="padding:2px 0;"><b>• ${esc(c.nickname)} · ${esc(c.fullNameNoTitle)}</b> (${esc(c.className)})<div style="padding-left:10px;font-size:11px;color:#B45309;">เหตุผล: ${esc(c.reason)}${c.appointmentNote ? ` · นัด: ${esc(c.appointmentNote)}` : ''}</div></div>`).join('')}
            </div>
          `).join('')}
        </div>
      </div>
    `;
  },

  openCallPngSheet() {
    const waiting = (this.callsDoc?.queue || []).filter(c => c.status === 'WAITING');
    if (!waiting.length) return this.app.toast('ยังไม่มีรายชื่อในคิวเรียกตัวค่ะ', 'error');
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
        <h3 class="font-display font-bold text-base text-ink">ภาพแจ้งเรียกตัวส่ง LINE</h3>
        <button onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 bg-canvas overflow-y-auto flex-1 space-y-3">
        <div class="bg-white p-1 rounded-2xl border border-line grid grid-cols-2 gap-1 text-xs">
          <button onclick="window.ROLE_NURSE.callSortMode='class';window.ROLE_NURSE.openCallPngSheet();" class="py-2 rounded-xl font-semibold ${this.callSortMode==='class'?'bg-sky-700 text-white':'text-muted'}">เรียงตามห้องเรียน</button>
          <button onclick="window.ROLE_NURSE.callSortMode='dorm';window.ROLE_NURSE.openCallPngSheet();" class="py-2 rounded-xl font-semibold ${this.callSortMode==='dorm'?'bg-sky-700 text-white':'text-muted'}">เรียงตามหอนอน</button>
        </div>
        <div class="rounded-2xl border border-line overflow-hidden bg-white">${this.buildCallCardHTML()}</div>
      </div>
      <div class="p-4 bg-white border-t border-line shrink-0 sheet-safe-pb">
        <button onclick="window.ROLE_NURSE.downloadCallPng()" class="w-full h-12 rounded-2xl bg-emerald-600 text-white font-display font-bold text-sm">บันทึกภาพแจ้งเรียกตัวลงเครื่อง</button>
      </div>
    `, true);
  },

  async downloadCallPng() {
    const ok = await exportCardAsPng(this.buildCallCardHTML(), `เรียกตัวเรือนพยาบาล_${todayISO()}.png`, (m, t) => this.app.toast(m, t));
    if (ok) this.app.closeSheet(true);
  },

  /* ========================================================================
   * แท็บ 2: เรือนพยาบาล (เลือกวันที่ปฏิทิน + การ์ดฉุกเฉิน + ภาษาคนทั่วไป)
   * ======================================================================== */
  changeDate(delta) {
    this.pickDate(addDaysISO(this.selectedDate, delta));
  },

  pickDate(newISO) {
    if (!newISO || newISO === this.selectedDate) return;
    this.selectedDate = newISO;
    this.subscribeSelectedDateCases();
    this.app.render();
  },

  renderClinicTab(root) {
    const dl = this.getDailyLists(this.dayCases, this.selectedDate);
    const waitingCalls = this.selectedDate === todayISO() ? (this.callsDoc?.queue || []).filter(c => c.status === 'WAITING') : [];
    const openUnclosed = dl.waiting.length + dl.observation.length + dl.waitingReturn.length;
    const isNearClose = this.selectedDate === todayISO() && nowHHMM() >= '16:00' && (openUnclosed > 0 || waitingCalls.length > 0);
    const failedSyncCount = dl.daily.filter(c => !c.isLegacySheet && c.sheetSyncStatus === 'FAILED').length;

    const cardDefs = [
      { id: 'care', title: 'ดูแลต่อเนื่อง / เฝ้าระวัง', icon: 'alert-circle', accent: '#6D4C9E', soft: '#F4F0FA', border: '#DFD5F2', prominent: true, items: dl.continuousCare },
      { id: 'waiting', title: 'รอตรวจ', icon: 'hourglass', accent: '#2E7DA6', soft: '#EEF7FC', border: '#CBE5F5', items: dl.waiting },
      { id: 'observation', title: 'พักสังเกตอาการ', icon: 'bed', accent: '#C86A2B', soft: '#FDF4ED', border: '#F6DAC5', items: dl.observation },
      { id: 'waitingReturn', title: 'รอกลับห้อง / หอนอน', icon: 'check-circle-2', accent: '#347A58', soft: '#EFF8F3', border: '#CAE9D8', items: dl.waitingReturn },
      { id: 'transfer', title: 'ส่งต่อ รพ. / บ้าน', icon: 'ambulance', accent: '#B84343', soft: '#FDF1F1', border: '#F4D0D0', subTabs: [{ title: 'ส่งต่อ รพ.', items: dl.transferHosp }, { title: 'ส่งต่อบ้าน', items: dl.transferHome }] },
      { id: 'returned', title: 'กลับห้อง / กลับบ้านแล้ว', icon: 'check-check', accent: '#475569', soft: '#F1F5F9', border: '#E2E8F0', subTabs: [{ title: 'ครูรับกลับ', items: dl.returnedDorm }, { title: 'ผู้ปกครองรับกลับ', items: dl.returnedHome }] }
    ];
    this._cardDefs = cardDefs;

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        ${renderDatePickerBarHTML({
          dateISO: this.selectedDate,
          onDeltaCall: 'window.ROLE_NURSE.changeDate',
          onPickCall: 'window.ROLE_NURSE.pickDate',
          accentColor: '#256F8A'
        })}

        ${failedSyncCount ? `
          <div class="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950 flex items-center justify-between gap-2">
            <span>มี <b>${failedSyncCount} เคส</b> ที่รอส่งลงตาราง (ระบบจะส่งให้อัตโนมัติเมื่อสัญญาณพร้อม หรือกดส่งซ้ำในการ์ดเคสค่ะ)</span>
          </div>
        ` : ''}

        <section class="${isNearClose ? 'text-white' : 'bg-white border border-line text-ink'} rounded-[26px] p-4 shadow-card space-y-3" style="${isNearClose ? 'background:linear-gradient(145deg,#C94A4A,#992F2F);' : ''}">
          <div class="flex items-start justify-between gap-2">
            <div>
              <p class="font-semibold ${isNearClose ? 'text-white/90' : 'text-muted'}">${isNearClose ? `ใกล้ปิด ${this.app.getCfg().infirmaryCloseTime} น. · กรุณาปิดเคสให้เหลือ 0 คน` : 'บันทึกลงระบบและตารางอัตโนมัติ'}</p>
              <p class="font-display font-bold text-3xl leading-none mt-1">${dl.daily.length} <span class="text-xs font-sans font-normal ${isNearClose?'text-white/85':'text-muted'}">เคสในวันที่เลือก</span></p>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button onclick="window.ROLE_NURSE.openStudentHistorySearchSheet()" class="h-10 px-3 rounded-2xl ${isNearClose ? 'bg-white/15 border border-white/30 text-white' : 'bg-sky-50 border border-sky-200 text-sky-900'} font-display font-bold text-xs flex items-center gap-1">
                <i data-lucide="search" class="w-3.5 h-3.5"></i> ประวัติรายคน
              </button>
              <button onclick="window.ROLE_NURSE.openCaseForm(null)" class="h-10 px-3.5 rounded-2xl ${isNearClose ? 'bg-white text-ink' : 'bg-sky-700 text-white'} font-display font-bold text-xs flex items-center gap-1.5">
                <i data-lucide="plus" class="w-4 h-4"></i> เปิดเคสใหม่
              </button>
            </div>
          </div>
        </section>

        ${waitingCalls.length ? `
          <section class="bg-amber-50/70 border border-amber-200 rounded-3xl p-4 space-y-2.5">
            <h3 class="font-display font-bold text-sm text-amber-950">เรียกตัวไว้แล้ว · รอพามาส่ง (${waitingCalls.length} คน)</h3>
            ${waitingCalls.map(c => `
              <div class="bg-white rounded-2xl border border-amber-200 p-3 space-y-2">
                <div class="flex justify-between gap-2">
                  <div>
                    <p class="font-bold text-sm text-ink">${esc(c.nickname)} · ${esc(c.fullNameNoTitle)} <span class="font-normal text-xs text-muted">(${esc(c.className)})</span></p>
                    <p class="text-amber-800">${esc(c.reason)}${c.appointmentNote ? ` · นัด: ${esc(c.appointmentNote)}` : ''}</p>
                  </div>
                  <button onclick="window.ROLE_NURSE.openEditCallSheet('${esc(c.id)}')" class="shrink-0 px-2.5 py-1 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-semibold h-fit">แก้ไขคิว</button>
                </div>
                <div class="grid grid-cols-3 gap-1.5">
                  <button onclick="window.ROLE_NURSE.receiveCall('${esc(c.id)}')" class="col-span-2 h-9 rounded-xl bg-amber-600 text-white font-semibold">มาถึง · เปิดเคสตรวจ</button>
                  <button onclick="window.ROLE_NURSE.removeCall('${esc(c.id)}')" class="h-9 rounded-xl bg-canvas border border-line text-muted font-semibold">เลื่อนนัด</button>
                </div>
              </div>
            `).join('')}
          </section>
        ` : ''}

        ${cardDefs.map(card => {
          const total = card.subTabs ? card.subTabs.reduce((s, t) => s + t.items.length, 0) : card.items.length;
          if (total === 0 && !card.prominent) return '';
          const collapsed = Boolean(this.collapsedCards[card.id]);
          const subIdx = card.subTabs ? (this.toggleSubTab[card.id] || 0) : 0;
          const items = card.subTabs ? card.subTabs[subIdx].items : card.items;

          return `
            <div class="bg-white rounded-3xl border shadow-card overflow-hidden" style="border-color:${card.border};">
              <div onclick="window.ROLE_NURSE.collapsedCards['${card.id}']=!window.ROLE_NURSE.collapsedCards['${card.id}'];window.APP.render();" class="px-4 py-3 flex items-center justify-between cursor-pointer" style="background:${card.soft};">
                <div class="flex items-center gap-2.5">
                  <span class="w-8 h-8 rounded-xl text-white flex items-center justify-center" style="background:${card.accent};"><i data-lucide="${card.icon}" class="w-4 h-4"></i></span>
                  <div><h3 class="font-display font-bold text-sm" style="color:${card.accent};">${card.title}</h3><p class="text-muted">${total} คน</p></div>
                </div>
                <div class="flex items-center gap-1" onclick="event.stopPropagation()">
                  <button onclick="window.ROLE_NURSE.copyStatusCard('${card.id}')" class="w-8 h-8 rounded-xl bg-white/80 text-ink flex items-center justify-center"><i data-lucide="copy" class="w-3.5 h-3.5"></i></button>
                  <button onclick="window.ROLE_NURSE.exportStatusCardPng('${card.id}')" class="w-8 h-8 rounded-xl bg-white/80 text-ink flex items-center justify-center"><i data-lucide="image" class="w-3.5 h-3.5"></i></button>
                </div>
              </div>
              ${!collapsed ? `
                <div class="p-3.5 space-y-2.5 bg-canvas/40">
                  ${card.subTabs ? `
                    <div class="bg-white p-1 rounded-xl border border-line grid grid-cols-2 gap-1">
                      ${card.subTabs.map((sub, i) => `<button onclick="window.ROLE_NURSE.toggleSubTab['${card.id}']=${i};window.APP.render();" class="py-1.5 rounded-lg font-semibold ${subIdx===i?'text-white':'text-muted'}" style="${subIdx===i?`background:${card.accent};`:''}">${sub.title} (${sub.items.length})</button>`).join('')}
                    </div>
                  ` : ''}
                  ${items.map(c => this.renderCaseCard(c, card)).join('') || '<p class="text-center text-muted py-3">ไม่มีรายการ</p>'}
                </div>
              ` : ''}
            </div>
          `;
        }).join('')}
      </div>
    `;
  },

  renderCaseCard(c, card) {
    const isClosed = c.status === 'ครูรับกลับห้อง/หอแล้ว' || c.status === 'ผู้ปกครองรับกลับแล้ว';
    const isTransfer = c.status === 'รอส่งต่อรพ.' || c.status === 'รอส่งต่อบ้าน';
    const syms = parseKnownMultiSelect(c.symptoms, this.app.getCfg().symptomsList || DEFAULT_SYMPTOMS);
    const syncFailed = !c.isLegacySheet && c.sheetSyncStatus === 'FAILED';
    const syncPending = !c.isLegacySheet && c.sheetSyncStatus === 'PENDING';

    return `
      <div class="bg-white rounded-2xl border border-line p-3.5 space-y-2" style="border-left:4px solid ${card.accent};">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <p class="font-bold text-sm text-ink truncate">${esc(c.studentNameNoTitle)}</p>
            <div class="flex flex-wrap items-center gap-1.5 text-muted mt-0.5">
              <span>${esc(c.className)} · ${esc(c.dormitory || '-')} · ${esc(c.time || '')} น.</span>
              ${c.isLegacySheet
                ? '<span class="px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 text-[10px]">ข้อมูลตารางเดิม</span>'
                : syncFailed
                  ? '<span class="px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">รอส่งลงตาราง</span>'
                  : syncPending
                    ? '<span class="px-1.5 py-0.2 rounded bg-sky-50 text-sky-700 text-[10px]">กำลังส่งลงตาราง...</span>'
                    : '<span class="px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-700 text-[10px]">ลงตารางแล้ว ✓</span>'
              }
            </div>
          </div>
          <div class="flex items-center gap-1 shrink-0">
            ${c.studentId ? `<button onclick="window.ROLE_NURSE.openStudentHistorySheet('${esc(c.studentId)}','${esc(c.studentNameNoTitle)}')" class="w-8 h-8 rounded-xl bg-sky-50 border border-sky-200 text-sky-700 flex items-center justify-center" title="ประวัติเจ็บป่วยย้อนหลัง"><i data-lucide="history" class="w-3.5 h-3.5"></i></button>` : ''}
            ${c.studentId ? `<button onclick="window.ROLE_NURSE.openEmergencyCardForStudent('${esc(c.studentId)}')" class="w-8 h-8 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-center justify-center" title="ข้อมูลฉุกเฉินส่งต่อ รพ."><i data-lucide="ambulance" class="w-3.5 h-3.5"></i></button>` : ''}
            ${c.studentId ? `<button onclick="window.ROLE_NURSE.openAppointmentSheet('${esc(c.studentId)}')" class="w-8 h-8 rounded-xl bg-purple-50 border border-purple-200 text-purple-700 flex items-center justify-center" title="อัปเดตวันนัดพบแพทย์"><i data-lucide="calendar-clock" class="w-3.5 h-3.5"></i></button>` : ''}
            <button onclick="window.ROLE_NURSE.openCaseForm('${esc(c.id)}')" class="px-2.5 py-1 rounded-xl bg-canvas border border-line font-semibold text-ink">แก้ไข</button>
            <button onclick="window.ROLE_NURSE.confirmDeleteCase('${esc(c.id)}')" class="w-8 h-8 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
          </div>
        </div>

        ${syncFailed ? `
          <div class="p-2 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-2 text-[11px] text-amber-900">
            <span class="truncate">${esc(c.sheetSyncError || 'รอสัญญาณเพื่อส่งลงตาราง')}</span>
            <button onclick="window.ROLE_NURSE.retrySheetSync('${esc(c.id)}')" class="shrink-0 px-2.5 py-1 rounded-lg bg-amber-600 text-white font-bold">ส่งลงตารางซ้ำ</button>
          </div>
        ` : ''}

        ${c.sender ? `
          <div class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-sky-50 border border-sky-200 text-sky-900 font-semibold text-[11px]">
            <i data-lucide="user-check" class="w-3 h-3 text-sky-700"></i>
            <span>ผู้ส่งต่อ: ${esc(c.sender)}</span>
          </div>
        ` : ''}
        ${syms.length ? `<div class="flex flex-wrap gap-1">${syms.map(s => `<span class="px-2 py-0.5 rounded-full bg-canvas border border-line text-[11px]">${esc(s)}</span>`).join('')}</div>` : ''}
        <div class="bg-canvas rounded-xl p-2.5 space-y-1">
          ${c.service ? `<p class="whitespace-pre-line"><b>บริการ:</b> ${esc(c.service)}</p>` : ''}
          ${c.hospital ? `<p class="text-purple-800 font-semibold">รพ.: ${esc(c.hospital)}${c.referDurationMins ? ` · ใช้เวลา ${formatDurationThai(c.referDurationMins)}` : ''}</p>` : ''}
          ${c.atkResult === 'POSITIVE' && (c.atkDiseases || []).length ? `<p class="text-rose-700 font-bold">ATK พบเชื้อ: ${esc((c.atkDiseases || []).join(' + '))}</p>` : ''}
          ${((c.contagiousDiseases || []).length || c.otherDisease) ? `<p class="text-rose-700 font-bold">โรคติดต่อ: ${esc([...(c.contagiousDiseases || []), ...(c.otherDisease ? [c.otherDisease] : [])].join(' + '))}</p>` : ''}
          ${c.continuousCare ? `<p class="text-rose-700 font-semibold whitespace-pre-line">เฝ้าระวัง: ${esc(c.continuousCare)}</p>` : ''}
          ${c.note ? `<p class="text-muted whitespace-pre-line">หมายเหตุ: ${esc(c.note)}</p>` : ''}
        </div>
        ${!isClosed ? `
          <div class="flex flex-wrap gap-1.5">
            ${c.status === 'ตรวจ/รักษาแล้ว - พักสังเกตอาการ' ? `<button onclick="window.ROLE_NURSE.quickChangeStatus('${esc(c.id)}','ตรวจ/รักษาแล้ว - รอกลับห้อง/หอ')" class="flex-1 h-9 rounded-xl bg-emerald-600 text-white font-semibold">ดีขึ้น · รอกลับห้อง/หอ</button>` : ''}
            ${c.status === 'ตรวจ/รักษาแล้ว - รอกลับห้อง/หอ' ? `<button onclick="window.ROLE_NURSE.quickChangeStatus('${esc(c.id)}','ครูรับกลับห้อง/หอแล้ว')" class="flex-1 h-9 rounded-xl bg-emerald-600 text-white font-semibold">ครูรับกลับแล้ว</button>` : ''}
            ${isTransfer ? `<button onclick="window.ROLE_NURSE.quickChangeStatus('${esc(c.id)}','ครูรับกลับห้อง/หอแล้ว')" class="flex-1 h-9 rounded-xl bg-emerald-600 text-white font-semibold">กลับ รร. แล้ว</button>` : ''}
            <button onclick="window.ROLE_NURSE.openHandoverSheet('${esc(c.id)}')" class="px-3 h-9 rounded-xl bg-purple-700 text-white font-semibold">ส่งมอบผู้ปกครอง</button>
          </div>
        ` : ''}
      </div>
    `;
  },

  async retrySheetSync(caseId) {
    const c = this.dayCases.find(x => x.id === caseId);
    if (!c) return;
    this.app.toast('กำลังตรวจสอบและส่งข้อมูลลงตาราง...', 'info');
    const res = await FB.saveInfirmaryCase(c.id, c);
    if (res.sheetOk) this.app.toast('บันทึกลงตารางเรียบร้อยแล้วค่ะ', 'success');
    else this.app.toast(`ส่งลงตารางไม่สำเร็จ: ${res.error}`, 'error');
  },

  /* --- ลบเคสเรือนพยาบาล (ภาษาคนทั่วไป ชัดเจนเรื่องขอบเขตการลบ) --- */
  confirmDeleteCase(caseId) {
    const c = this.dayCases.find(x => x.id === caseId);
    if (!c) return;
    const isLegacy = Boolean(c.isLegacySheet);

    this.app.openSheet(`
      <div class="p-5 space-y-4 sheet-safe-pb text-xs">
        <div class="flex items-start gap-3">
          <span class="w-11 h-11 rounded-2xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
            <i data-lucide="trash-2" class="w-5 h-5"></i>
          </span>
          <div>
            <h3 class="font-display font-bold text-base text-ink">ยืนยันการลบข้อมูลเคสนี้?</h3>
            <p class="text-sm font-semibold text-ink mt-1">${esc(c.studentNameNoTitle)} (${formatThaiDate(c.date)})</p>
          </div>
        </div>

        <div class="p-3.5 rounded-2xl ${isLegacy ? 'bg-amber-50 border border-amber-200 text-amber-950' : 'bg-rose-50 border border-rose-200 text-rose-950'} space-y-1.5 leading-relaxed">
          <p class="font-bold">ขอบเขตที่จะถูกลบ:</p>
          ${isLegacy ? `
            <p>• <b>จะลบออกจากระบบนี้เท่านั้น</b></p>
            <p>• <b>ไม่กระทบข้อมูลในตารางเดิม</b> (หากต้องการลบในตารางเดิมด้วย สามารถไปลบแถวนั้นใน Google Sheet เพิ่มเติมได้ค่ะ)</p>
          ` : `
            <p>• <b>จะลบออกจากระบบนี้</b> ทันที</p>
            <p>• <b>จะลบแถวข้อมูลออกจากตารางบันทึกของแอป</b> ใน Google Sheet ให้ตรงกันด้วย (ไม่สามารถกู้คืนได้)</p>
          `}
        </div>

        <div class="flex gap-2.5">
          <button onclick="window.APP.closeSheet(true)" class="flex-1 h-12 rounded-2xl bg-canvas border border-line font-semibold text-sm text-ink">ยกเลิก</button>
          <button onclick="window.ROLE_NURSE.executeDeleteCase('${esc(c.id)}')" class="flex-1 h-12 rounded-2xl bg-rose-600 text-white font-display font-bold text-sm">ยืนยันลบเคสนี้</button>
        </div>
      </div>
    `, false);
  },

  async executeDeleteCase(caseId) {
    const c = this.dayCases.find(x => x.id === caseId);
    if (!c) return;
    this.app.closeSheet(true);
    try {
      const res = await FB.deleteInfirmaryCase(c);
      this.app.toast(`ลบเคสเรียบร้อยแล้ว (${res.sheetNote})`, 'success');
      
    } catch (err) {
      this.app.toast(`ลบไม่สำเร็จ: ${err.message}`, 'error');
    }
  },

  async receiveCall(callId) {
    const c = (this.callsDoc?.queue || []).find(x => x.id === callId);
    if (!c) return;
    const queue = (this.callsDoc?.queue || []).map(x => x.id === callId ? { ...x, status: 'DONE' } : x);
    await FB.saveDocMerge(['nurseCalls', todayISO()], { date: todayISO(), queue });
    this.openCaseForm(null, c.studentId, c.reason);
  },

  async quickChangeStatus(caseId, nextStatus) {
    const c = this.dayCases.find(x => x.id === caseId);
    if (!c) return;
    const prevStatus = c.status;
    const res = await FB.saveInfirmaryCase(c.id, { ...c, status: nextStatus });
    showUndoToast(`เปลี่ยนสถานะ ${c.studentNameNoTitle} เป็น "${nextStatus}" แล้ว`, async () => {
      await FB.saveInfirmaryCase(c.id, { ...c, status: prevStatus });
      this.app.toast(`ย้อนกลับสถานะเดิม (${prevStatus}) แล้วค่ะ`, 'info');
    });
    if (!res.sheetOk) this.app.toast('บันทึกในระบบแล้ว (รอส่งลงตารางอัตโนมัติ)', 'info');
  },

  /* ========================================================================
   * ฟอร์มเปิด/แก้ไขเคสเรือนพยาบาล
   * - โหมด tall (ไม่หดโดนคีย์บอร์ดบัง + ปุ่มปิดไม่โดนขอบบนบัง)
   * - ผู้ส่งต่อแบบพิมพ์ค้นหาได้ + ปุ่มลัด นักเรียน/ผู้ปกครอง/ครูที่ส่งต่อบ่อย 3 อันดับ
   * - แตะเลือกกลุ่มอาการ/สถานะ/การส่งต่อแบบอัปเดตเฉพาะปุ่มใน DOM (ไม่เด้งขึ้นบน!)
   * ======================================================================== */
  openCaseForm(caseId = null, prefillSid = null, prefillService = '') {
    const symMaster = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;
    if (caseId) {
      const c = this.dayCases.find(x => x.id === caseId);
      this.caseDraft = {
        isEdit: true, id: c.id, isLegacySheet: Boolean(c.isLegacySheet),
        date: c.date, time: c.time || nowHHMM(),
        studentId: c.studentId, studentNameNoTitle: c.studentNameNoTitle,
        className: c.className, dormitory: c.dormitory, dormId: c.dormId || '',
        stuSearch: '', symSearch: '', senderSearch: '',
        sender: c.sender || 'นักเรียน',
        symptoms: parseKnownMultiSelect(c.symptoms, symMaster),
        service: c.service || '',
        status: c.status || 'รอตรวจ',
        continuousCare: c.continuousCare || '',
        referral: parseKnownMultiSelect(c.referral, INFIRMARY_REFERRALS),
        hospital: c.hospital || '',
        note: c.note || '',
        atkResult: c.atkResult || 'NONE',
        atkDiseases: Array.isArray(c.atkDiseases) ? [...c.atkDiseases] : [],
        contagiousDiseases: Array.isArray(c.contagiousDiseases) ? [...c.contagiousDiseases] : [],
        otherDisease: c.otherDisease || '',
        referOutTime: c.referOutTime || '',
        referBackTime: c.referBackTime || ''
      };
    } else {
      const st = prefillSid ? this.getStu(prefillSid) : null;
      this.caseDraft = {
        isEdit: false, id: null, isLegacySheet: false,
        date: this.selectedDate, time: nowHHMM(),
        studentId: st?.id || '',
        studentNameNoTitle: st ? `${st.fullNameNoTitle} (${st.nickname})` : '',
        className: st?.className || '', dormitory: st?.dormitory || '', dormId: st?.dormId || '',
        stuSearch: '', symSearch: '', senderSearch: '',
        sender: 'นักเรียน',
        symptoms: [], service: prefillService, status: 'รอตรวจ',
        continuousCare: '', referral: ['ไป-กลับเรือนพยาบาล'], hospital: '', note: '',
        atkResult: 'NONE', atkDiseases: [],
        contagiousDiseases: [], otherDisease: '',
        referOutTime: '', referBackTime: ''
      };
    }
    this.renderCaseForm();
  },

  updateCaseStuSearchList(qVal) {
    this.caseDraft.stuSearch = qVal;
    const box = document.getElementById('nurseCaseStuList');
    if (!box) return;
    const q = qVal.trim().toLowerCase();
    const stuList = this.getAllStudents().filter(x => !q || `${x.nickname} ${x.fullNameNoTitle} ${x.className}`.toLowerCase().includes(q)).slice(0, 35);
    box.innerHTML = stuList.map(st => `
      <button onclick="window.ROLE_NURSE.pickCaseStudent('${esc(st.id)}')" class="w-full p-2.5 rounded-2xl bg-white border border-line flex items-center justify-between text-left active:scale-[0.99] transition">
        <div><p class="font-semibold text-sm text-ink">${esc(st.nickname)} · ${esc(st.fullNameNoTitle)}</p><div class="flex items-center gap-1.5 mt-0.5"><span class="text-muted">${esc(st.className)}</span>${dormTagHTML(st)}</div></div>
        <i data-lucide="chevron-right" class="w-4 h-4 text-muted"></i>
      </button>
    `).join('') || '<p class="text-center text-muted py-4">ไม่พบรายชื่อนักเรียน</p>';
    if (window.lucide) lucide.createIcons();
  },

  /* --- ช่องผู้ส่งต่อแบบพิมพ์ค้นหาได้ (ไม่หลุดโฟกัส ไม่เด้งเลื่อนหน้าจอ) --- */
  selectSenderDom(name) {
    const clean = String(name || '').trim();
    if (!clean) return;
    this.caseDraft.sender = clean;
    const curEl = document.getElementById('nurseSenderCurrent');
    if (curEl) curEl.textContent = clean;

    const inp = document.getElementById('nurseSenderSearch');
    if (inp) inp.value = '';
    const resBox = document.getElementById('nurseSenderResults');
    if (resBox) { resBox.innerHTML = ''; resBox.classList.add('hidden'); }

    document.querySelectorAll('[data-sender-chip]').forEach(btn => {
      const v = btn.getAttribute('data-val');
      const on = v === clean;
      btn.className = `px-2.5 py-1 rounded-xl font-semibold border transition ${on ? 'bg-sky-700 text-white border-transparent' : 'bg-canvas text-ink border-line'}`;
    });
  },

  filterSenderSearchDom(qVal) {
    this.caseDraft.senderSearch = qVal;
    const resBox = document.getElementById('nurseSenderResults');
    if (!resBox) return;
    const q = qVal.trim();
    if (!q) {
      resBox.innerHTML = '';
      resBox.classList.add('hidden');
      return;
    }

    const dirNames = this.app.staffDirectory?.names || [];
    const fallbackNames = (this.app.staffList || []).map(u => u.name).filter(Boolean);
    const pool = [...new Set(['นักเรียน', 'ผู้ปกครอง', ...(dirNames.length ? dirNames : fallbackNames)])];
    const matches = pool.filter(n => n.toLowerCase().includes(q.toLowerCase())).slice(0, 12);

    const exactExists = matches.some(m => m.toLowerCase() === q.toLowerCase());
    resBox.classList.remove('hidden');
    resBox.innerHTML = [
      ...matches.map(m => `<button type="button" onclick="window.ROLE_NURSE.selectSenderDom('${esc(m)}')" class="w-full px-3 py-2 text-left hover:bg-sky-50 border-b border-line/60 last:border-b-0 font-semibold text-ink">${esc(m)}</button>`),
      !exactExists ? `<button type="button" onclick="window.ROLE_NURSE.selectSenderDom('${esc(q)}')" class="w-full px-3 py-2 text-left bg-canvas hover:bg-sky-50 text-sky-800 font-semibold">+ ใช้ชื่อ "${esc(q)}"</button>` : ''
    ].join('');
  },

  /* --- กรองกลุ่มอาการ + สลับสถานะปุ่มตรงใน DOM โดยไม่ re-render ทั้งแผง (ไม่เด้งขึ้นบน) --- */
  filterCaseSymDom(qVal) {
    this.caseDraft.symSearch = qVal;
    const q = qVal.trim().toLowerCase();
    document.querySelectorAll('[data-sym-btn]').forEach(el => {
      const hay = el.getAttribute('data-sym-hay') || '';
      el.style.display = (!q || hay.includes(q)) ? '' : 'none';
    });
  },

  toggleDraftArrayDom(field, idx, btnEl) {
    const cfg = this.app.getCfg();
    const list = field === 'symptoms'
      ? (cfg.symptomsList?.length ? cfg.symptomsList : DEFAULT_SYMPTOMS)
      : INFIRMARY_REFERRALS;
    const val = list[idx];
    if (!val) return;

    const arr = this.caseDraft[field];
    const pos = arr.indexOf(val);
    const nowOn = pos === -1;
    if (nowOn) arr.push(val);
    else arr.splice(pos, 1);

    if (btnEl) {
      const onCls = field === 'symptoms' ? 'bg-sky-700 text-white border-transparent' : 'bg-purple-700 text-white border-transparent';
      btnEl.className = `px-2.5 py-1.5 rounded-xl font-semibold border transition ${nowOn ? onCls : 'bg-white text-ink border-line'}`;
      btnEl.textContent = `${nowOn ? '✓ ' : ''}${val}`;
    }

    const cntEl = document.getElementById(field === 'symptoms' ? 'nurseSymCount' : 'nurseRefCount');
    if (cntEl) cntEl.textContent = String(arr.length);
  },

  scrollSearchIntoComfort(el) {
    if (!el) return;
    setTimeout(() => {
      try { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_) {}
    }, 180);
  },

  selectStatusDom(statusKey, btnEl) {
    this.caseDraft.status = statusKey;
    document.querySelectorAll('[data-status-btn]').forEach(b => {
      const on = b === btnEl;
      const idleCls = b.getAttribute('data-idle-cls') || 'bg-canvas text-ink border-line';
      const activeCls = b.getAttribute('data-active-cls') || 'bg-sky-700 text-white border-transparent';
      b.className = `px-2.5 py-1.5 rounded-xl font-semibold border transition ${on ? activeCls : idleCls}`;
    });
  },

  toggleContagiousDiseaseDom(dis, btnEl) {
    if (!Array.isArray(this.caseDraft.contagiousDiseases)) this.caseDraft.contagiousDiseases = [];
    const arr = this.caseDraft.contagiousDiseases;
    const i = arr.indexOf(dis);
    const nowOn = i === -1;
    if (nowOn) arr.push(dis); else arr.splice(i, 1);
    if (btnEl) {
      btnEl.className = `px-2.5 py-1.5 rounded-xl font-semibold border transition ${nowOn ? 'bg-rose-600 text-white border-transparent' : 'bg-white text-rose-800 border-rose-200'}`;
      btnEl.textContent = `${nowOn ? '✓ ' : ''}${dis}`;
    }
  },

  updateReferTimeDom(field, val) {
    this.caseDraft[field] = val;
    const mins = calcDurationMinutes(this.caseDraft.referOutTime, this.caseDraft.referBackTime);
    const el = document.getElementById('nurseReferDurBadge');
    if (el) {
      el.textContent = mins ? `รวมเวลาส่งต่อ: ${formatDurationThai(mins)}` : 'กรอกเวลาออกและเวลากลับเพื่อคำนวณระยะเวลา';
    }
  },

  setCaseAtkResultDom(mode) {
    this.caseDraft.atkResult = mode;
    if (mode !== 'POSITIVE') this.caseDraft.atkDiseases = [];
    document.querySelectorAll('[data-atk-mode]').forEach(b => {
      const m = b.getAttribute('data-atk-mode');
      const on = m === mode;
      const onCls = m === 'POSITIVE' ? 'bg-rose-600 text-white border-transparent' : 'bg-sky-700 text-white border-transparent';
      b.className = `flex-1 h-9 rounded-xl font-semibold border transition ${on ? onCls : 'bg-white text-ink border-line'}`;
    });
    const disBox = document.getElementById('nurseCaseAtkDiseasesBox');
    if (disBox) disBox.classList.toggle('hidden', mode !== 'POSITIVE');
  },

  toggleCaseAtkDiseaseDom(dis, btnEl) {
    const arr = this.caseDraft.atkDiseases;
    const i = arr.indexOf(dis);
    const nowOn = i === -1;
    if (nowOn) arr.push(dis);
    else arr.splice(i, 1);
    if (btnEl) {
      btnEl.className = `h-9 rounded-xl font-bold border transition ${nowOn ? 'bg-rose-600 text-white border-transparent' : 'bg-white text-rose-700 border-rose-200'}`;
      btnEl.textContent = `${nowOn ? 'พบ ' : ''}${dis}`;
    }
  },

  renderCaseForm() {
    const d = this.caseDraft;
    const cfg = this.app.getCfg();
    const symMaster = cfg.symptomsList?.length ? cfg.symptomsList : DEFAULT_SYMPTOMS;
    const hospitals = cfg.hospitals || [];
    const quickSenders = [...new Set(['นักเรียน', 'ผู้ปกครอง', ...this.getRecentSenders()])];
    const qSym = d.symSearch.trim().toLowerCase();

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="font-display font-bold text-base text-ink truncate">${d.isEdit ? 'อัปเดตเคสเรือนพยาบาล' : 'เปิดเคสเรือนพยาบาลใหม่'}</h3>
          <p class="text-xs text-muted truncate">${d.isLegacySheet ? 'เคสประวัติเดิม (แก้ไขในระบบ)' : 'บันทึกลงระบบและตารางอัตโนมัติ'}</p>
        </div>
        <button onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>

      ${!d.studentId ? `
        <div class="px-4 pt-3 pb-2 bg-white border-b border-line/60 shrink-0">
          <input type="text" value="${esc(d.stuSearch)}" oninput="window.ROLE_NURSE.updateCaseStuSearchList(this.value)" placeholder="พิมพ์ชื่อเล่น ชื่อจริง หรือห้องเรียน..." class="w-full h-11 bg-canvas border border-line rounded-2xl px-3.5 text-sm outline-none" />
        </div>
        <div id="nurseCaseStuList" class="p-4 space-y-2 overflow-y-auto flex-1 text-xs sheet-safe-pb"></div>
      ` : `
        <div class="p-4 space-y-3.5 overflow-y-auto flex-1 text-xs">
          <div class="p-3 rounded-2xl bg-sky-50 border border-sky-200 flex items-center justify-between gap-2">
            <div class="min-w-0">
              <p class="font-bold text-sm text-ink truncate">${esc(d.studentNameNoTitle)}</p>
              <p class="text-muted">รหัส ${esc(d.studentId)} · ${esc(d.className)} · ${esc(d.dormitory)}</p>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button type="button" onclick="window.ROLE_NURSE.openStudentHistorySheet('${esc(d.studentId)}','${esc(d.studentNameNoTitle)}')" class="px-2.5 py-1.5 rounded-xl bg-white border border-sky-200 text-sky-800 font-semibold flex items-center gap-1"><i data-lucide="history" class="w-3.5 h-3.5"></i> ประวัติ</button>
              <button type="button" onclick="window.ROLE_NURSE.openEmergencyCardForStudent('${esc(d.studentId)}')" class="px-2.5 py-1.5 rounded-xl bg-rose-600 text-white font-semibold flex items-center gap-1"><i data-lucide="ambulance" class="w-3.5 h-3.5"></i> ฉุกเฉิน</button>
              <button type="button" onclick="window.ROLE_NURSE.openAppointmentSheet('${esc(d.studentId)}')" class="px-2.5 py-1.5 rounded-xl bg-purple-700 text-white font-semibold flex items-center gap-1"><i data-lucide="calendar-clock" class="w-3.5 h-3.5"></i> วันนัด</button>
              ${!d.isEdit ? `<button type="button" onclick="window.ROLE_NURSE.caseDraft.studentId='';window.ROLE_NURSE.renderCaseForm();" class="px-2 py-1.5 rounded-xl bg-white border border-sky-200 text-sky-800 font-semibold">เปลี่ยนคน</button>` : ''}
            </div>
          </div>

          <!-- ผู้ส่งต่อแบบพิมพ์ค้นหาได้ (แถบชื่อผู้ส่งต่อเด่นชัด) -->
          <div class="space-y-2">
            <label class="font-bold text-ink block">ผู้ส่งต่อ</label>
            <div class="p-2.5 rounded-2xl bg-sky-50 border-2 border-sky-300 flex items-center justify-between gap-2">
              <div class="flex items-center gap-2 min-w-0">
                <span class="w-8 h-8 rounded-xl bg-sky-700 text-white flex items-center justify-center shrink-0"><i data-lucide="user-check" class="w-4 h-4"></i></span>
                <div class="min-w-0">
                  <p class="text-[10.5px] text-sky-800 font-semibold leading-none">ผู้ส่งต่อที่เลือก</p>
                  <p id="nurseSenderCurrent" class="font-display font-bold text-sm text-sky-950 truncate mt-0.5">${esc(d.sender)}</p>
                </div>
              </div>
              <button type="button" onclick="window.ROLE_NURSE.selectSenderDom('นักเรียน')" class="shrink-0 px-2.5 py-1 rounded-xl bg-white border border-sky-200 text-sky-800 font-semibold text-[11px]">รีเซ็ต</button>
            </div>
            <div class="flex flex-wrap gap-1.5">
              ${quickSenders.map(s => {
                const on = d.sender === s;
                return `<button type="button" data-sender-chip data-val="${esc(s)}" onclick="window.ROLE_NURSE.selectSenderDom('${esc(s)}')" class="px-2.5 py-1 rounded-xl font-semibold border transition ${on ? 'bg-sky-700 text-white border-transparent' : 'bg-canvas text-ink border-line'}">${esc(s)}</button>`;
              }).join('')}
            </div>
            <div class="relative">
              <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2"></i>
              <input id="nurseSenderSearch" type="text" value="" onfocus="window.ROLE_NURSE.scrollSearchIntoComfort(this)" oninput="window.ROLE_NURSE.filterSenderSearchDom(this.value);window.ROLE_NURSE.scrollSearchIntoComfort(this);" placeholder="พิมพ์ค้นหาชื่อครู หรือชื่อผู้ส่งต่ออื่นๆ..." class="w-full h-10 bg-canvas border border-line rounded-xl pl-9 pr-3 text-sm outline-none" />
            </div>
            <div id="nurseSenderResults" class="hidden bg-white border border-line rounded-xl shadow-card max-h-40 overflow-y-auto"></div>
          </div>

          <!-- กลุ่มอาการ (แตะเลือกได้ต่อเนื่องไม่เด้งขึ้นด้านบน) -->
          <div class="space-y-1.5">
            <label class="font-bold text-ink block">กลุ่มอาการ (เลือกแล้ว <span id="nurseSymCount">${d.symptoms.length}</span> ข้อ)</label>
            <input type="text" value="${esc(d.symSearch)}" oninput="window.ROLE_NURSE.filterCaseSymDom(this.value)" placeholder="ค้นหากลุ่มอาการ..." onfocus="window.ROLE_NURSE.scrollSearchIntoComfort(this)" oninput="window.ROLE_NURSE.filterCaseSymDom(this.value)" class="w-full h-9 bg-canvas border border-line rounded-xl px-3 outline-none" />
            <div class="flex flex-wrap gap-1.5 max-h-44 overflow-y-auto p-1">
              ${symMaster.map((sym, idx) => {
                const on = d.symptoms.includes(sym);
                const hide = (qSym && !sym.toLowerCase().includes(qSym)) ? 'style="display:none;"' : '';
                return `<button type="button" data-sym-btn data-sym-hay="${esc(sym.toLowerCase())}" ${hide} onclick="window.ROLE_NURSE.toggleDraftArrayDom('symptoms', ${idx}, this)" class="px-2.5 py-1.5 rounded-xl font-semibold border transition ${on?'bg-sky-700 text-white border-transparent':'bg-white text-ink border-line'}">${on?'✓ ':''}${esc(sym)}</button>`;
              }).join('')}
            </div>
          </div>

          <div>
            <label class="font-bold text-ink block mb-1">บริการ / การรักษา</label>
            <textarea rows="2" oninput="window.ROLE_NURSE.caseDraft.service=this.value;" placeholder="รายละเอียดการดูแล..." class="w-full bg-canvas border border-line rounded-xl p-2.5 text-sm outline-none">${esc(d.service)}</textarea>
          </div>

          <!-- สถานะผู้ป่วย (ปุ่มแบบเดิม จัดกลุ่มด้วยสีและแถว) -->
          <div class="space-y-2">
            <label class="font-bold text-ink block">สถานะผู้ป่วย</label>
            ${[
              {
                keys: ['รอตรวจ', 'ตรวจ/รักษาแล้ว - พักสังเกตอาการ', 'ตรวจ/รักษาแล้ว - รอกลับห้อง/หอ'],
                idle: 'bg-sky-50/70 text-sky-900 border-sky-200',
                active: 'bg-sky-700 text-white border-transparent'
              },
              {
                keys: ['รอส่งต่อรพ.', 'รอส่งต่อบ้าน', 'ดูแลต่อเนื่อง'],
                idle: 'bg-purple-50/70 text-purple-900 border-purple-200',
                active: 'bg-purple-700 text-white border-transparent'
              },
              {
                keys: ['ครูรับกลับห้อง/หอแล้ว', 'ผู้ปกครองรับกลับแล้ว'],
                idle: 'bg-slate-100/80 text-slate-700 border-slate-200',
                active: 'bg-slate-700 text-white border-transparent'
              }
            ].map(row => {
              const items = row.keys.map(k => INFIRMARY_STATUSES.find(x => x.key === k)).filter(Boolean);
              return `<div class="flex flex-wrap gap-1.5">${items.map(st => `<button type="button" data-status-btn data-idle-cls="${row.idle}" data-active-cls="${row.active}" onclick="window.ROLE_NURSE.selectStatusDom('${st.key}', this)" class="px-2.5 py-1.5 rounded-xl font-semibold border transition ${d.status===st.key?row.active:row.idle}">${st.short}</button>`).join('')}</div>`;
            }).join('')}
          </div>

          <!-- การดูแลและส่งต่อ (อัปเดตเฉพาะปุ่มไม่เด้งขึ้นบน) -->
          <div class="space-y-1.5">
            <label class="font-bold text-ink block">การดูแลและส่งต่อ (เลือกแล้ว <span id="nurseRefCount">${d.referral.length}</span> ข้อ)</label>
            <div class="flex flex-wrap gap-1.5">
              ${INFIRMARY_REFERRALS.map((rf, idx) => {
                const on = d.referral.includes(rf);
                return `<button type="button" onclick="window.ROLE_NURSE.toggleDraftArrayDom('referral', ${idx}, this)" class="px-2.5 py-1.5 rounded-xl font-semibold border transition ${on?'bg-purple-700 text-white border-transparent':'bg-white text-ink border-line'}">${on?'✓ ':''}${esc(rf)}</button>`;
              }).join('')}
            </div>
          </div>

          <div class="space-y-2">
            <div>
              <label class="font-bold text-ink block mb-1">สถานพยาบาล (กรณีส่งต่อโรงพยาบาล)</label>
              <select onchange="window.ROLE_NURSE.caseDraft.hospital=this.value;document.getElementById('nurseReferTimeBox')?.classList.toggle('hidden',!this.value);" class="w-full h-10 bg-canvas border border-line rounded-xl px-3 text-sm outline-none">
                <option value="">— ไม่ได้ส่งต่อโรงพยาบาล —</option>
                ${hospitals.map(h => `<option value="${esc(h)}" ${d.hospital===h?'selected':''}>${esc(h)}</option>`).join('')}
              </select>
            </div>
            <div id="nurseReferTimeBox" class="${d.hospital ? '' : 'hidden'} p-3 rounded-2xl bg-purple-50/60 border border-purple-200 space-y-2">
              <div class="flex items-center justify-between gap-2">
                <span class="font-bold text-purple-950">บันทึกเวลาส่งต่อโรงพยาบาล</span>
                <span id="nurseReferDurBadge" class="text-[11px] font-bold text-purple-800">${calcDurationMinutes(d.referOutTime, d.referBackTime) ? `รวมเวลาส่งต่อ: ${formatDurationThai(calcDurationMinutes(d.referOutTime, d.referBackTime))}` : 'กรอกเวลาออกและเวลากลับเพื่อคำนวณระยะเวลา'}</span>
              </div>
              <div class="grid grid-cols-2 gap-2">
                <div class="bg-white rounded-xl px-2.5 py-1.5 border border-purple-200">
                  <label class="text-[10px] text-muted block">เวลาออกจาก รร.</label>
                  <input type="time" value="${esc(d.referOutTime)}" onchange="window.ROLE_NURSE.updateReferTimeDom('referOutTime',this.value)" class="w-full font-bold bg-transparent outline-none text-ink" />
                </div>
                <div class="bg-white rounded-xl px-2.5 py-1.5 border border-purple-200">
                  <label class="text-[10px] text-muted block">เวลากลับ / ปิดเคส</label>
                  <input type="time" value="${esc(d.referBackTime)}" onchange="window.ROLE_NURSE.updateReferTimeDom('referBackTime',this.value)" class="w-full font-bold bg-transparent outline-none text-ink" />
                </div>
              </div>
            </div>
          </div>

          <div>
            <label class="font-bold text-ink block mb-1">การดูแลต่อเนื่อง / เฝ้าระวัง</label>
            <textarea rows="2" oninput="window.ROLE_NURSE.caseDraft.continuousCare=this.value;" placeholder="จะแจ้งเตือนขึ้นหน้าครูหอนอนและครูประจำชั้น..." class="w-full bg-canvas border border-line rounded-xl p-2.5 text-sm outline-none">${esc(d.continuousCare)}</textarea>
          </div>

          <!-- เฝ้าระวังโรคติดต่อ / โรคระบาด (10 โรค + ระบุเอง) -->
          <div class="p-3 rounded-2xl bg-rose-50/40 border border-rose-200/80 space-y-2.5">
            <div class="flex items-center justify-between">
              <label class="font-bold text-rose-950">เฝ้าระวังโรคติดต่อ / โรคระบาด</label>
              <span class="text-[10.5px] text-rose-700">เชื่อมแจ้งเตือนระบาด & SAR</span>
            </div>

            <div class="space-y-1.5">
              <p class="text-[11px] font-semibold text-rose-900">1. กลุ่มตรวจยืนยัน ATK (4 โรค)</p>
              <div class="flex gap-1.5">
                <button type="button" data-atk-mode="NONE" onclick="window.ROLE_NURSE.setCaseAtkResultDom('NONE')" class="flex-1 h-9 rounded-xl font-semibold border transition ${d.atkResult==='NONE'?'bg-sky-700 text-white border-transparent':'bg-white text-ink border-line'}">ไม่ได้ตรวจ</button>
                <button type="button" data-atk-mode="NEGATIVE" onclick="window.ROLE_NURSE.setCaseAtkResultDom('NEGATIVE')" class="flex-1 h-9 rounded-xl font-semibold border transition ${d.atkResult==='NEGATIVE'?'bg-sky-700 text-white border-transparent':'bg-white text-ink border-line'}">ไม่พบเชื้อ</button>
                <button type="button" data-atk-mode="POSITIVE" onclick="window.ROLE_NURSE.setCaseAtkResultDom('POSITIVE')" class="flex-1 h-9 rounded-xl font-semibold border transition ${d.atkResult==='POSITIVE'?'bg-rose-600 text-white border-transparent':'bg-white text-ink border-line'}">พบเชื้อ</button>
              </div>
              <div id="nurseCaseAtkDiseasesBox" class="${d.atkResult==='POSITIVE'?'':'hidden'} grid grid-cols-2 gap-1.5 pt-1">
                ${ATK_DISEASES.map(dis => {
                  const on = (d.atkDiseases || []).includes(dis);
                  return `<button type="button" onclick="window.ROLE_NURSE.toggleCaseAtkDiseaseDom('${dis}', this)" class="h-9 rounded-xl font-bold border transition ${on?'bg-rose-600 text-white border-transparent':'bg-white text-rose-700 border-rose-200'}">${on?'พบ ':''}${dis}</button>`;
                }).join('')}
              </div>
            </div>

            <div class="space-y-1.5 pt-2 border-t border-rose-200/70">
              <p class="text-[11px] font-semibold text-rose-900">2. กลุ่มโรคติดต่อเฝ้าระวัง (สังเกตอาการ / แพทย์วินิจฉัย)</p>
              <div class="flex flex-wrap gap-1.5">
                ${CONTAGIOUS_DISEASES.map(dis => {
                  const on = (d.contagiousDiseases || []).includes(dis);
                  return `<button type="button" onclick="window.ROLE_NURSE.toggleContagiousDiseaseDom('${dis}', this)" class="px-2.5 py-1.5 rounded-xl font-semibold border transition ${on?'bg-rose-600 text-white border-transparent':'bg-white text-rose-800 border-rose-200'}">${on?'✓ ':''}${dis}</button>`;
                }).join('')}
              </div>
              <input type="text" value="${esc(d.otherDisease)}" oninput="window.ROLE_NURSE.caseDraft.otherDisease=this.value;" placeholder="โรคติดต่ออื่นๆ (ระบุเอง เช่น คางทูม, หัด)..." class="w-full h-9 bg-white border border-rose-200 rounded-xl px-3 text-xs outline-none" />
            </div>
          </div>

          <div>
            <label class="font-bold text-ink block mb-1">หมายเหตุ</label>
            <input type="text" value="${esc(d.note)}" oninput="window.ROLE_NURSE.caseDraft.note=this.value;" placeholder="โน้ตเพิ่มเติม (ถ้ามี)..." class="w-full h-10 bg-canvas border border-line rounded-xl px-3 text-sm outline-none" />
          </div>
        </div>

        <div class="p-4 bg-white border-t border-line shrink-0 sheet-safe-pb flex gap-2">
          ${d.isEdit ? `<button onclick="window.ROLE_NURSE.confirmDeleteCase('${esc(d.id)}')" class="h-12 px-4 rounded-2xl bg-rose-50 text-rose-700 border border-rose-200 font-semibold text-xs">ลบเคส</button>` : ''}
          <button onclick="window.ROLE_NURSE.submitCaseForm()" class="flex-1 h-12 rounded-2xl bg-sky-700 text-white font-display font-bold text-sm">บันทึกลงระบบและตาราง</button>
        </div>
      `}
    `, false, true);

    if (!d.studentId) this.updateCaseStuSearchList(d.stuSearch);
  },

  pickCaseStudent(sid) {
    const st = this.getStu(sid);
    if (!st) return;
    Object.assign(this.caseDraft, {
      studentId: st.id,
      studentNameNoTitle: `${st.fullNameNoTitle} (${st.nickname})`,
      className: st.className,
      dormitory: st.dormitory,
      dormId: st.dormId || ''
    });
    this.renderCaseForm();
  },

  async submitCaseForm() {
    const d = this.caseDraft;
    if (!d.symptoms.length) return this.app.toast('กรุณาแตะเลือกกลุ่มอาการอย่างน้อย 1 ข้อค่ะ', 'error');
    this.recordRecentSender(d.sender);

    if (d.atkResult === 'POSITIVE' && !(d.atkDiseases || []).length) {
      return this.app.toast('กรุณาแตะเลือกชื่อเชื้อที่ตรวจพบอย่างน้อย 1 โรคค่ะ', 'error');
    }
    const contList = [...(d.contagiousDiseases || []), ...(d.otherDisease.trim() ? [d.otherDisease.trim()] : [])];
    const atkParts = [];
    if (d.atkResult === 'POSITIVE') atkParts.push(`ATK พบเชื้อ: ${(d.atkDiseases || []).join(' + ')}`);
    else if (d.atkResult === 'NEGATIVE') atkParts.push('ATK: ไม่พบเชื้อ');
    if (contList.length) atkParts.push(`โรคติดต่อ: ${contList.join(' + ')}`);
    const atkText = atkParts.join(' | ');
    const referDurationMins = calcDurationMinutes(d.referOutTime, d.referBackTime);

    const payload = {
      date: d.date, time: d.time, studentId: d.studentId, studentNameNoTitle: d.studentNameNoTitle,
      className: d.className, dormitory: d.dormitory, dormId: d.dormId,
      isLegacySheet: Boolean(d.isLegacySheet),
      sender: d.sender, symptoms: d.symptoms, service: d.service.trim(),
      status: d.status, continuousCare: d.continuousCare.trim(),
      referral: d.referral, hospital: d.hospital, note: d.note.trim(),
      referOutTime: d.referOutTime || '',
      referBackTime: d.referBackTime || '',
      referDurationMins: referDurationMins || null,
      atkResult: d.atkResult || 'NONE',
      atkDiseases: d.atkResult === 'POSITIVE' ? [...(d.atkDiseases || [])] : [],
      contagiousDiseases: [...(d.contagiousDiseases || [])],
      otherDisease: d.otherDisease.trim(),
      atkText
    };
    this.app.closeSheet(true);
    this.app.toast('กำลังบันทึกข้อมูล...', 'info');
    const res = await FB.saveInfirmaryCase(d.id, payload);
    if (res.sheetOk) {
      this.app.toast('บันทึกลงระบบและตารางเรียบร้อยแล้วค่ะ', 'success');
    } else if (res.queued) {
      this.app.toast('บันทึกในระบบแล้ว (จะส่งลงตารางให้อัตโนมัติเมื่อสัญญาณพร้อม)', 'info');
    } else {
      this.app.toast(`บันทึกในระบบแล้ว แต่ส่งลงตารางไม่สำเร็จ: ${res.error}`, 'error');
    }
  },

  /* --- แผงส่งมอบผู้ปกครอง --- */
  openHandoverSheet(caseId) {
    const c = this.dayCases.find(x => x.id === caseId);
    const st = this.getStu(c.studentId);
    this.handoverDraft = {
      caseId, st, c,
      reason: c.hospital ? `ส่งมอบผู้ปกครองที่ ${c.hospital} (กลับบ้านพักฟื้น)` : 'กลับบ้านเนื่องจากไม่สบาย (ผู้ปกครองมารับที่เรือนพยาบาล)',
      medHanded: false, cardHanded: false
    };
    this.renderHandoverSheet();
  },

  renderHandoverSheet() {
    const d = this.handoverDraft;
    const isBoarder = Boolean(d.c.dormId);
    const hasMed = Boolean(d.st?.hasMed);
    const pending = [];
    if (isBoarder && hasMed && !d.medHanded) pending.push('ยาประจำตัว');
    if (isBoarder && !d.cardHanded) pending.push('บัตรประจำตัว');

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
        <div><h3 class="font-display font-bold text-base text-ink">ส่งมอบผู้ปกครอง</h3><p class="text-xs text-muted">${esc(d.c.studentNameNoTitle)}</p></div>
        <button onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3.5 overflow-y-auto flex-1 text-xs">
        <div><label class="font-bold text-ink block mb-1">สาเหตุ</label><input type="text" value="${esc(d.reason)}" oninput="window.ROLE_NURSE.handoverDraft.reason=this.value;" class="w-full h-11 bg-canvas border border-line rounded-2xl px-3 text-sm outline-none" /></div>
        ${isBoarder ? `
          <div class="space-y-2">
            <p class="font-bold text-ink">แจ้งครูหอนอน: แตะรายการที่ส่งมอบผู้ปกครองแล้ว</p>
            <div class="grid grid-cols-2 gap-2.5">
              ${hasMed ? `
                <button onclick="window.ROLE_NURSE.handoverDraft.medHanded=!window.ROLE_NURSE.handoverDraft.medHanded;window.ROLE_NURSE.renderHandoverSheet();" class="p-4 rounded-2xl border-2 text-center ${d.medHanded?'bg-emerald-50 border-emerald-500 text-emerald-800':'bg-white border-line text-ink'}">
                  <p class="font-display font-bold text-sm">ส่งมอบยา</p>
                  <p class="text-[11px] mt-0.5">${d.medHanded?'ส่งมอบแล้ว ✓':'ยังค้างที่หอ'}</p>
                </button>
              ` : `<div class="p-4 rounded-2xl border border-line bg-canvas text-center opacity-70"><p class="font-display font-bold text-sm text-muted">ส่งมอบยา</p><p class="text-[11px] text-muted">ไม่มียาประจำตัว</p></div>`}
              <button onclick="window.ROLE_NURSE.handoverDraft.cardHanded=!window.ROLE_NURSE.handoverDraft.cardHanded;window.ROLE_NURSE.renderHandoverSheet();" class="p-4 rounded-2xl border-2 text-center ${d.cardHanded?'bg-emerald-50 border-emerald-500 text-emerald-800':'bg-white border-line text-ink'}">
                <p class="font-display font-bold text-sm">ส่งมอบบัตร</p>
                <p class="text-[11px] mt-0.5">${d.cardHanded?'ส่งมอบแล้ว ✓':'ยังค้างที่หอ'}</p>
              </button>
            </div>
            <p class="px-3 py-2 rounded-xl font-semibold ${pending.length?'bg-amber-50 text-amber-900 border border-amber-200':'bg-emerald-50 text-emerald-800'}">
              ${pending.length ? `จะขึ้นหน้า "ของค้างที่หอ": ค้างคืน${pending.join('และ')}` : 'ส่งมอบครบแล้ว ไม่มีของค้างที่หอค่ะ'}
            </p>
          </div>
        ` : ''}
      </div>
      <div class="p-4 bg-white border-t border-line shrink-0 sheet-safe-pb">
        <button onclick="window.ROLE_NURSE.confirmHandover()" class="w-full h-12 rounded-2xl bg-purple-700 text-white font-display font-bold text-sm">ยืนยันส่งมอบและแจ้ง LINE</button>
      </div>
    `, false);
  },

  async confirmHandover() {
    const d = this.handoverDraft;
    const nextRef = Array.isArray(d.c.referral) ? [...new Set([...d.c.referral, 'ส่งกลับบ้าน'])] : ['ส่งกลับบ้าน'];
    await FB.saveInfirmaryCase(d.c.id, { ...d.c, status: 'ผู้ปกครองรับกลับแล้ว', referral: nextRef });

    if (d.c.dormId) {
      await FB.saveDocMerge(['dailyDormPublic', `${todayISO()}_${d.c.dormId}`], { statuses: { [d.c.studentId]: 'AT_HOME' } });
      const pending = [];
      if (d.st?.hasMed && !d.medHanded) pending.push('ยาประจำตัว');
      if (!d.cardHanded) pending.push('บัตรประจำตัว');
      if (pending.length) {
        await FB.saveDocMerge(['dailyDormPrivate', `${todayISO()}_${d.c.dormId}`], {
          pendingItems: { [d.c.studentId]: { name: d.c.studentNameNoTitle, itemsText: `ค้างคืน${pending.join('และ')}`, note: 'จากเรือนพยาบาล' } }
        });
      }
      const dm = getDorm(d.c.dormId);
      const msg = `เรียนผู้บริหาร ครูเวรประจำวัน และครูหอนอนทุกท่าน\n\nหอนอน ${dm.full}\nขออนุญาตแจ้งส่งนักเรียน\n\n${d.c.studentNameNoTitle} ห้อง ${d.c.className}\n\nเนื่องจาก ${d.reason}\n\nขอบคุณค่ะ`;
      this.app.openSheet(`
        <div class="p-4 pb-3 border-b border-line flex items-center justify-between"><h3 class="font-display font-bold text-base">ข้อความแจ้ง LINE</h3><button onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button></div>
        <div class="p-4"><textarea id="nurseHoMsg" rows="8" class="w-full text-sm bg-emerald-50/40 border border-emerald-200 rounded-2xl p-3 outline-none">${esc(msg)}</textarea></div>
        <div class="p-4 bg-white border-t border-line sheet-safe-pb"><button onclick="window.APP.copyText(document.getElementById('nurseHoMsg').value)" class="w-full h-12 rounded-2xl bg-emerald-600 text-white font-display font-bold text-sm">คัดลอกข้อความส่ง LINE</button></div>
      `, true);
    } else {
      await FB.saveDocMerge(['dailyGate', todayISO()], { records: { [d.c.studentId]: { earlyLeave: true, dismissed: true } } });
      this.app.closeSheet(true);
      this.app.toast('บันทึกส่งมอบผู้ปกครองและตัดคิวป้อมยามเรียบร้อยแล้วค่ะ', 'success');
    }
  },

  copyStatusCard(cardId) {
    const card = (this._cardDefs || []).find(x => x.id === cardId);
    if (!card) return;
    const list = card.subTabs ? card.subTabs.flatMap(s => s.items) : card.items;
    const particle = this.app.profile?.particle || 'ค่ะ';
    const body = list.length
      ? list.map((c, i) => `${i+1}. ${c.studentNameNoTitle} (${c.className}/${c.dormitory})\n   - อาการ: ${(c.symptoms||[]).join(', ')||'-'}\n   - การดูแล: ${c.service||'-'}`).join('\n')
      : '- ไม่มีรายการ -';
    const txt = `เรียนผู้บริหาร ครูหอนอน และครูเวรประจำวันทุกท่าน\n\nงานส่งเสริมสุขภาพ ขออนุญาตแจ้งสรุปรายการ: ${card.title}\nวันที่ ${formatThaiDate(this.selectedDate, true)} (จำนวน ${list.length} ราย)\n\n${body}\n\nขอบคุณ${particle} 🙏🏻`;
    this.app.copyText(txt);
  },

  async exportStatusCardPng(cardId) {
    const card = (this._cardDefs || []).find(x => x.id === cardId);
    if (!card) return;
    const list = card.subTabs ? card.subTabs.flatMap(s => s.items) : card.items;
    const html = `
      <div style="font-family:'Google Sans','Sarabun',sans-serif;background:#fff;color:#1E2530;width:100%;">
        <div style="background:${card.accent};color:#fff;padding:16px 18px;">
          <div style="font-size:11px;opacity:.9;">งานส่งเสริมสุขภาพ · ${esc(this.app.getCfg().schoolName)}</div>
          <div style="font-family:'Playpen Sans Thai',sans-serif;font-size:19px;font-weight:700;margin-top:4px;">${esc(card.title)} (${list.length} คน)</div>
          <div style="font-size:12px;">วันที่ ${formatThaiDate(this.selectedDate)}</div>
        </div>
        <div style="padding:14px 18px;font-size:12px;display:flex;flex-direction:column;gap:8px;">
          ${list.map((c, i) => `<div style="background:#F7F6F2;border:1px solid #E6E3DC;border-radius:10px;padding:9px 11px;"><b>${i+1}. ${esc(c.studentNameNoTitle)}</b> (${esc(c.className)} / ${esc(c.dormitory)})<div style="color:#475569;">อาการ: ${esc((c.symptoms||[]).join(', ')||'-')}</div><div>บริการ: ${esc(c.service||'-')}</div></div>`).join('') || '<div style="text-align:center;color:#647082;padding:12px;">ไม่มีรายการ</div>'}
        </div>
      </div>
    `;
    await exportCardAsPng(html, `สถานะเจ็บป่วย_${card.id}_${this.selectedDate}.png`, (m, t) => this.app.toast(m, t));
  },

  /* ========================================================================
   * แท็บ 3: เฝ้าระวังการระบาด 4 โรค (แผงเลือกนักเรียนโหมด tall ไม่โดนคีย์บอร์ดบัง)
   * ======================================================================== */
  renderOutbreakTab(root) {
    const cfg = this.app.getCfg();
    const winDays = Number(cfg.outbreakWindowDays) || 7;
    const minCnt = Number(cfg.outbreakCount) || 2;
    const cutoff = addDaysISO(todayISO(), -winDays);
    const recentWindowCases = this.pathogenLogs.filter(p => (p.date || '') >= cutoff);
    const outbreaks = this.getOutbreaks();
    const pendingDayAtk = (this.studentBuckets.day || []).filter(st => this.gateDoc?.records?.[st.id]?.atkStatus === 'PENDING');

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        ${outbreaks.length ? `
          <section class="text-white rounded-[26px] p-5 shadow-card space-y-2.5" style="background:linear-gradient(145deg,#C94A4A,#992F2F);">
            <h2 class="font-display font-bold text-base flex items-center gap-2"><i data-lucide="shield-alert" class="w-5 h-5"></i> แจ้งเตือนเฝ้าระวังการระบาด (${outbreaks.length} จุด)</h2>
            ${outbreaks.map(o => `<div class="bg-black/20 rounded-2xl p-3 space-y-1"><p class="font-bold text-sm">${esc(o.scope)} · พบ ${esc(o.disease)} (${o.cases.length} คน)</p>${o.cases.map(c => `<p class="pl-2 text-white/90">• ${esc(c.studentName)} (${formatThaiDate(c.date)})</p>`).join('')}</div>`).join('')}
          </section>
        ` : recentWindowCases.length ? `
          <section class="bg-amber-50 border-2 border-amber-300 rounded-3xl p-4 shadow-card space-y-1 text-amber-950">
            <h2 class="font-display font-bold text-sm flex items-center gap-1.5 text-amber-900"><i data-lucide="alert-triangle" class="w-4 h-4 text-amber-600"></i> พบผู้ป่วยโรคติดต่อ ${recentWindowCases.length} ราย ในรอบ ${winDays} วัน</h2>
            <p class="text-amber-900/90">ยังไม่เข้าเกณฑ์การระบาดเป็นกลุ่มก้อน (เกณฑ์แจ้งเตือน: พบโรคเดียวกัน ≥ ${minCnt} ราย ในหอนอนหรือห้องเรียนเดียวกัน)</p>
          </section>
        ` : `<div class="bg-emerald-50 border border-emerald-200 rounded-3xl p-4 text-emerald-800 font-semibold flex items-center gap-2"><i data-lucide="shield-check" class="w-4 h-4 shrink-0"></i><span>ปกติ — ไม่พบรายงานโรคติดต่อเฝ้าระวังในรอบ ${winDays} วันค่ะ</span></div>`}

        <button onclick="window.ROLE_NURSE.openPathogenSheet()" class="w-full h-12 rounded-2xl bg-rose-600 text-white font-display font-bold text-sm">+ บันทึกผลตรวจ ATK พบเชื้อ (4 โรค)</button>

        <section class="bg-white rounded-3xl border border-line divide-y divide-line overflow-hidden shadow-card">
          ${this.pathogenLogs.slice(0, 20).map(p => `
            <div class="p-3.5 flex items-center justify-between gap-2">
              <div class="min-w-0"><p class="font-semibold text-sm text-ink truncate">${esc(p.studentName)}</p><p class="text-muted">${formatThaiDate(p.date)} · ${esc(p.source || '-')}</p></div>
              <span class="px-2.5 py-1 rounded-xl bg-rose-600 text-white font-bold shrink-0">${esc((p.diseases||[]).join(' + '))}</span>
            </div>
          `).join('') || '<p class="text-center text-muted py-6">ยังไม่มีบันทึกการพบเชื้อ</p>'}
        </section>

        ${pendingDayAtk.length ? `
          <section class="bg-white rounded-3xl border border-amber-200 p-4 space-y-2">
            <h3 class="font-display font-bold text-sm text-amber-900">เด็กไป-กลับรอผล ATK วันนี้ (${pendingDayAtk.length})</h3>
            ${pendingDayAtk.map(st => `<div class="flex justify-between items-center py-1"><span>${esc(st.nickname)} · ${esc(st.fullNameNoTitle)} (${esc(st.className)})</span><button onclick="window.ROLE_NURSE.passDayAtk('${esc(st.id)}')" class="px-3 py-1 rounded-xl bg-emerald-600 text-white font-semibold">ผ่านแล้ว</button></div>`).join('')}
          </section>
        ` : ''}
      </div>
    `;
  },

  async passDayAtk(sid) {
    await FB.saveDocMerge(['dailyGate', todayISO()], { records: { [sid]: { atkStatus: 'PASS' } } });
    this.app.toast('อัปเดตผล ATK ผ่านแล้วค่ะ', 'success');
  },

  openPathogenSheet() {
    this.pathogenDraft = { search: '', sid: '', diseases: [] };
    this.renderPathogenSheet();
  },

  updatePathogenStuList(qVal) {
    this.pathogenDraft.search = qVal;
    const box = document.getElementById('nursePathogenStuList');
    if (!box) return;
    const q = qVal.trim().toLowerCase();
    const list = this.getAllStudents().filter(x => !q || `${x.nickname} ${x.fullNameNoTitle} ${x.className}`.toLowerCase().includes(q)).slice(0, 30);
    box.innerHTML = list.map(x => `
      <button onclick="window.ROLE_NURSE.pathogenDraft.sid='${esc(x.id)}';window.ROLE_NURSE.renderPathogenSheet();" class="w-full p-2.5 rounded-2xl bg-white border border-line flex items-center justify-between text-left">
        <div><p class="font-semibold text-sm text-ink">${esc(x.nickname)} · ${esc(x.fullNameNoTitle)}</p><div class="flex items-center gap-1.5 mt-0.5"><span class="text-muted">${esc(x.className)}</span>${dormTagHTML(x)}</div></div>
        <i data-lucide="chevron-right" class="w-4 h-4 text-muted"></i>
      </button>
    `).join('') || '<p class="text-center text-muted py-4">ไม่พบรายชื่อนักเรียน</p>';
    if (window.lucide) lucide.createIcons();
  },

  renderPathogenSheet() {
    const d = this.pathogenDraft;
    const st = d.sid ? this.getStu(d.sid) : null;
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0"><h3 class="font-display font-bold text-base text-rose-700">บันทึกพบเชื้อ ATK</h3><button onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button></div>
      ${!st ? `
        <div class="px-4 pt-3 pb-2 bg-white border-b border-line/60 shrink-0">
          <input type="text" value="${esc(d.search)}" oninput="window.ROLE_NURSE.updatePathogenStuList(this.value)" placeholder="พิมพ์ชื่อเล่น ชื่อจริง หรือห้องเรียน..." class="w-full h-11 bg-canvas border border-line rounded-2xl px-3.5 text-sm outline-none" />
        </div>
        <div id="nursePathogenStuList" class="p-4 space-y-2 overflow-y-auto flex-1 text-xs sheet-safe-pb"></div>
      ` : `
        <div class="p-4 space-y-3 overflow-y-auto flex-1 text-xs">
          <div class="p-3 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-between">
            <div><p class="font-bold text-sm text-ink">${esc(st.nickname)} · ${esc(st.fullNameNoTitle)}</p><p class="text-muted">${esc(st.className)} · ${esc(st.dormitory)}</p></div>
            <button onclick="window.ROLE_NURSE.pathogenDraft.sid='';window.ROLE_NURSE.renderPathogenSheet();" class="text-rose-700 font-semibold">เปลี่ยนคน</button>
          </div>
          <div class="space-y-2">
            <p class="font-bold text-rose-900">กลุ่มตรวจ ATK (4 โรค)</p>
            <div class="grid grid-cols-2 gap-1.5">
              ${ATK_DISEASES.map(dis => {
                const on = d.diseases.includes(dis);
                return `<button onclick="window.ROLE_NURSE.togglePathogenDis('${dis}')" class="h-10 rounded-xl font-bold border ${on?'bg-rose-600 text-white border-transparent':'bg-white text-rose-700 border-rose-200'}">${on?'พบ ':''}${dis}</button>`;
              }).join('')}
            </div>
            <p class="font-bold text-rose-900 pt-1">กลุ่มโรคติดต่อ (6 โรค)</p>
            <div class="flex flex-wrap gap-1.5">
              ${CONTAGIOUS_DISEASES.map(dis => {
                const on = d.diseases.includes(dis);
                return `<button onclick="window.ROLE_NURSE.togglePathogenDis('${dis}')" class="px-3 py-2 rounded-xl font-semibold border ${on?'bg-rose-600 text-white border-transparent':'bg-white text-rose-800 border-rose-200'}">${on?'✓ ':''}${dis}</button>`;
              }).join('')}
            </div>
          </div>
        </div>
        <div class="p-4 bg-white border-t border-line shrink-0 sheet-safe-pb"><button onclick="window.ROLE_NURSE.submitPathogen()" ${d.diseases.length?'':'disabled'} class="w-full h-12 rounded-2xl font-display font-bold text-sm ${d.diseases.length?'bg-rose-600 text-white':'bg-line text-muted'}">บันทึกผลตรวจพบเชื้อ</button></div>
      `}
    `, false, true);
    if (!st) this.updatePathogenStuList(d.search);
  },

  togglePathogenDis(dis) {
    const arr = this.pathogenDraft.diseases;
    const i = arr.indexOf(dis);
    if (i === -1) arr.push(dis); else arr.splice(i, 1);
    this.renderPathogenSheet();
  },

  async submitPathogen() {
    const st = this.getStu(this.pathogenDraft.sid);
    if (!st) return;
    await FB.addCollectionDoc('pathogenLogs', {
      date: todayISO(), studentId: st.id, studentName: `${st.nickname} · ${st.fullNameNoTitle} (${st.className})`,
      dormId: st.dormId || '', className: st.className || '', diseases: [...this.pathogenDraft.diseases],
      source: 'ตรวจที่เรือนพยาบาล'
    });
    this.app.closeSheet(true);
    this.app.toast('บันทึกพบเชื้อเรียบร้อยแล้วค่ะ', 'error');
  },

  /* ========================================================================
   * แท็บ 4: สถิติเจ็บป่วย & การกินยาและเวลานอน
   * ======================================================================== */
  getPeriodMonthsList() {
    const y = this.statsYear;
    if (this.statsPeriodMode === 'month') {
      return [`${y}-${String(this.statsMonth + 1).padStart(2, '0')}`];
    }
    if (this.statsPeriodMode === 'term1') {
      return [5, 6, 7, 8, 9, 10].map(m => `${y}-${String(m).padStart(2, '0')}`);
    }
    if (this.statsPeriodMode === 'term2') {
      return [
        `${y}-11`, `${y}-12`,
        `${y + 1}-01`, `${y + 1}-02`, `${y + 1}-03`, `${y + 1}-04`
      ];
    }
    // year (พ.ค. ปีนี้ – เม.ย. ปีถัดไป)
    return [
      ...[5, 6, 7, 8, 9, 10, 11, 12].map(m => `${y}-${String(m).padStart(2, '0')}`),
      ...[1, 2, 3, 4].map(m => `${y + 1}-${String(m).padStart(2, '0')}`)
    ];
  },

  async loadStatsForCurrentPeriod(forceRefresh = false) {
    const yms = this.getPeriodMonthsList();
    for (const ym of yms) {
      if (!forceRefresh && this.monthlyStatsMap[ym]) continue;
      try {
        let data = await FB.getMonthlyStatsCached(ym, forceRefresh);
        if (!data && forceRefresh) {
          const symMaster = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;
          data = await FB.recomputeMonthlyStatsForMonth(ym, symMaster);
        }
        this.monthlyStatsMap[ym] = data || { ym, totalVisits: 0, uniqueCount: 0, dormCnt: {}, dailyStack: {}, dailyTotal: [], symCnt: {}, symTotal: 0, diseaseCounts: {}, peakHours: {}, frequentVisitors: [], refStats: { opd: 0, dormCare: 0, admit: 0, refer: 0, home: 0, referCases: [], referDurationTotalMins: 0, referDurationCount: 0 }, _empty: true };
      } catch (err) {
        console.error('Load stats error:', ym, err);
      }
    }
    if (this.tab === 'stats_meds' && this.statsSubTab === 'stats') {
      const mount = document.getElementById('nurseStatsMount');
      if (mount) this.renderStatsCharts(mount);
    }
  },

  aggregateStatsForPeriod() {
    const yms = this.getPeriodMonthsList();
    const holidays = this.app.getCfg().holidays || [];
    const dormIds = ['chai1', 'chai2', 'chai3', 'chai4', 'ying1', 'ying2', 'day'];
    const dormCnt = {};
    dormIds.forEach(id => { dormCnt[id] = 0; });
    const symCnt = {};
    const diseaseCounts = {};
    const peakHours = { morning: 0, lateMorning: 0, noon: 0, afternoon: 0, afterHours: 0 };
    const freqMap = {};
    const refStats = { opd: 0, dormCare: 0, admit: 0, refer: 0, home: 0, referCases: [], referDurationTotalMins: 0, referDurationCount: 0 };

    let totalVisits = 0, uniqueSum = 0, symTotal = 0;
    let workDayVisits = 0, workDaysWithData = 0, holidayVisits = 0, holidaysWithData = 0;

    yms.forEach(ym => {
      const doc = this.monthlyStatsMap[ym];
      if (!doc || doc._empty) return;
      totalVisits += (doc.totalVisits || 0);
      uniqueSum += (doc.uniqueCount || 0);
      dormIds.forEach(id => { dormCnt[id] += (doc.dormCnt?.[id] || 0); });
      Object.entries(doc.symCnt || {}).forEach(([k, v]) => {
        const ck = String(k || '').replace(/[\[\]"'“”‘’\x60´]/g, '').replace(/^[\s,;:\-]+|[\s,;:\-]+$/g, '').trim();
        if (!ck || ck === '-') return;
        symCnt[ck] = (symCnt[ck] || 0) + v;
        symTotal += v;
      });
      Object.entries(doc.diseaseCounts || {}).forEach(([k, v]) => { diseaseCounts[k] = (diseaseCounts[k] || 0) + v; });
      Object.keys(peakHours).forEach(k => { peakHours[k] += (doc.peakHours?.[k] || 0); });

      (doc.frequentVisitors || []).forEach(fv => {
        const key = fv.id || fv.name;
        if (!freqMap[key]) freqMap[key] = { ...fv, count: 0 };
        freqMap[key].count += fv.count;
      });

      const r = doc.refStats || {};
      refStats.opd += (r.opd || 0);
      refStats.dormCare += (r.dormCare || 0);
      refStats.admit += (r.admit || 0);
      refStats.refer += (r.refer || 0);
      refStats.home += (r.home || 0);
      refStats.referDurationTotalMins += (r.referDurationTotalMins || 0);
      refStats.referDurationCount += (r.referDurationCount || 0);
      if (Array.isArray(r.referCases)) refStats.referCases.push(...r.referCases);

      // คำนวณค่าเฉลี่ยวันทำการ vs วันหยุด จาก dailyTotal หรือผลรวม dailyStack
      const dLen = doc.daysInMonth || 31;
      for (let d = 1; d <= dLen; d++) {
        let dayCnt = Array.isArray(doc.dailyTotal) ? (doc.dailyTotal[d - 1] || 0) : 0;
        if (!Array.isArray(doc.dailyTotal) && doc.dailyStack) {
          dormIds.forEach(id => { dayCnt += (doc.dailyStack[id]?.[d - 1] || 0); });
        }
        if (dayCnt > 0) {
          const iso = `${ym}-${String(d).padStart(2, '0')}`;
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

    const frequentVisitors = Object.values(freqMap).filter(x => x.count >= 3).sort((a, b) => b.count - a.count).slice(0, 15);
    const workAvg = workDaysWithData ? (workDayVisits / workDaysWithData).toFixed(1) : '0.0';
    const holAvg = holidaysWithData ? (holidayVisits / holidaysWithData).toFixed(1) : '0.0';
    const refAvgMins = refStats.referDurationCount ? Math.round(refStats.referDurationTotalMins / refStats.referDurationCount) : 0;

    return {
      yms, totalVisits, uniqueCount: uniqueSum, dormCnt, symCnt, symTotal,
      diseaseCounts, peakHours, frequentVisitors, refStats, refAvgMins,
      workDayVisits, workDaysWithData, workAvg, holidayVisits, holidaysWithData, holAvg,
      singleDoc: yms.length === 1 ? (this.monthlyStatsMap[yms[0]] || {}) : null
    };
  },

  renderStatsMedsTab(root) {
    root.innerHTML = `
      <div class="space-y-4 text-xs">
        <div class="bg-white p-1.5 rounded-2xl border border-line grid grid-cols-2 gap-1 shadow-2xs">
          <button onclick="window.ROLE_NURSE.statsSubTab='stats';window.APP.render();" class="py-2 rounded-xl font-semibold ${this.statsSubTab==='stats'?'bg-sky-700 text-white':'text-muted'}">สถิติเจ็บป่วย & SAR</button>
          <button onclick="window.ROLE_NURSE.statsSubTab='meds';window.APP.render();" class="py-2 rounded-xl font-semibold ${this.statsSubTab==='meds'?'bg-sky-700 text-white':'text-muted'}">การกินยาและนอน</button>
        </div>
        <div id="nurseStatsMount"></div>
      </div>
    `;
    const mount = document.getElementById('nurseStatsMount');
    if (this.statsSubTab === 'stats') {
      const yms = this.getPeriodMonthsList();
      const missingAny = yms.some(ym => !this.monthlyStatsMap[ym]);
      if (missingAny) {
        mount.innerHTML = '<div class="bg-white rounded-3xl border border-line p-8 text-center text-muted">กำลังโหลดสรุปสถิติ...</div>';
        this.loadStatsForCurrentPeriod(false);
      } else {
        this.renderStatsCharts(mount);
      }
    } else {
      this.renderMedsSleepOverview(mount);
    }
  },

  renderStatsCharts(mount) {
    const sY = this.statsYear, sM = this.statsMonth;
    const isMonth = this.statsPeriodMode === 'month';
    const daysInMonth = new Date(sY, sM + 1, 0).getDate();
    const cats = [...DORMS.map(d => ({ key: d.short, id: d.id, color: d.main })), { key: 'ไป-กลับ', id: 'day', color: '#94A3B8' }];

    const agg = this.aggregateStatsForPeriod();
    const ranking = Object.entries(agg.symCnt).sort((a, b) => b[1] - a[1]);
    const disRanking = Object.entries(agg.diseaseCounts).sort((a, b) => b[1] - a[1]);
    const hist = this.trendDoc?.counts || {};
    const histKeys = Object.keys(hist).sort();
    this._referCases = agg.refStats.referCases || [];
    const dailyStack = agg.singleDoc?.dailyStack || {};

    mount.innerHTML = `
      <div class="space-y-4">
        <!-- ตัวเลือกช่วงเวลา: รายเดือน / เทอม 1 / เทอม 2 / รายปีการศึกษา -->
        <div class="bg-white rounded-3xl border border-line p-3.5 shadow-card space-y-2.5">
          <div class="grid grid-cols-4 gap-1 bg-canvas p-1 rounded-2xl border border-line">
            ${[['month','รายเดือน'],['term1','เทอม 1'],['term2','เทอม 2'],['year','รายปี']].map(([k, lbl]) => `
              <button onclick="window.ROLE_NURSE.statsPeriodMode='${k}';window.APP.render();" class="py-1.5 rounded-xl font-display font-bold transition ${this.statsPeriodMode===k?'bg-sky-700 text-white shadow-2xs':'text-muted'}">${lbl}</button>
            `).join('')}
          </div>

          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-1.5">
              <button onclick="window.ROLE_NURSE.loadStatsForCurrentPeriod(true);window.APP.toast('อัปเดตสรุปสถิติแล้วค่ะ','info');" class="w-8 h-8 rounded-xl bg-canvas border border-line text-muted flex items-center justify-center" title="คำนวณสรุปสถิติใหม่"><i data-lucide="refresh-cw" class="w-3.5 h-3.5"></i></button>
              <button onclick="window.ROLE_NURSE.exportMonthlyStatsExcel()" class="h-8 px-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold flex items-center gap-1"><i data-lucide="file-spreadsheet" class="w-3.5 h-3.5"></i> Excel (SAR)</button>
            </div>
            <div class="flex gap-1.5">
              ${isMonth ? `
                <select onchange="window.ROLE_NURSE.statsMonth=Number(this.value);window.APP.render();" class="bg-canvas border border-line rounded-xl px-2 py-1 font-semibold outline-none">
                  ${THAI_MONTHS_FULL.map((m, i) => `<option value="${i}" ${sM===i?'selected':''}>${m}</option>`).join('')}
                </select>
              ` : ''}
              <select onchange="window.ROLE_NURSE.statsYear=Number(this.value);window.APP.render();" class="bg-canvas border border-line rounded-xl px-2 py-1 font-semibold outline-none">
                ${[sY-1, sY, sY+1].map(y => `<option value="${y}" ${sY===y?'selected':''}>ปี ${y+543}</option>`).join('')}
              </select>
            </div>
          </div>
        </div>

        <div class="grid grid-cols-2 gap-3">
          <div class="rounded-3xl p-4 text-white" style="background:linear-gradient(145deg,#4B6584,#34495E);"><p class="text-white/85">${isMonth ? 'เจ็บป่วย (รายคน)' : 'สะสมรายคน/เดือน'}</p><p class="font-display font-bold text-3xl mt-1">${agg.uniqueCount}</p></div>
          <div class="rounded-3xl p-4 text-white" style="background:linear-gradient(145deg,#2D7E9B,#1C556B);"><p class="text-white/85">รับบริการ (รายครั้ง)</p><p class="font-display font-bold text-3xl mt-1">${agg.totalVisits}</p></div>
        </div>

        <!-- ค่าเฉลี่ยวันทำการ vs วันหยุด (ใช้ปฏิทินวันหยุดหลังบ้าน) -->
        <section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-2">
          <h3 class="font-display font-bold text-sm text-ink">ค่าเฉลี่ยผู้รับบริการ (วันทำการ vs วันหยุด)</h3>
          <div class="grid grid-cols-2 gap-2.5">
            <div class="p-3 rounded-2xl bg-sky-50 border border-sky-200">
              <p class="text-sky-900 font-semibold">วันทำการ (${agg.workDaysWithData} วัน)</p>
              <p class="font-display font-bold text-2xl text-sky-950 mt-0.5">${agg.workAvg} <span class="text-xs font-sans font-normal">ครั้ง/วัน</span></p>
              <p class="text-[10.5px] text-sky-800">รวม ${agg.workDayVisits} ครั้ง</p>
            </div>
            <div class="p-3 rounded-2xl bg-amber-50 border border-amber-200">
              <p class="text-amber-900 font-semibold">วันหยุด (${agg.holidaysWithData} วัน)</p>
              <p class="font-display font-bold text-2xl text-amber-950 mt-0.5">${agg.holAvg} <span class="text-xs font-sans font-normal">ครั้ง/วัน</span></p>
              <p class="text-[10.5px] text-amber-800">รวม ${agg.holidayVisits} ครั้ง</p>
            </div>
          </div>
        </section>

        <!-- สรุปโรคระบาด / โรคติดต่อ (10+ โรค) -->
        <section class="bg-white rounded-3xl border border-rose-200 p-4 shadow-card space-y-2">
          <h3 class="font-display font-bold text-sm text-rose-900">สรุปโรคระบาด / โรคติดต่อเฝ้าระวัง</h3>
          ${disRanking.length ? `
            <div class="flex flex-wrap gap-1.5">
              ${disRanking.map(([dName, cnt]) => `<span class="px-3 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 font-bold">${esc(dName)}: ${cnt} ราย</span>`).join('')}
            </div>
          ` : '<p class="text-muted">ไม่พบรายงานโรคระบาด/โรคติดต่อในช่วงเวลานี้ค่ะ</p>'}
        </section>

        <section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-2"><h3 class="font-display font-bold text-sm">รายหอนอน</h3><div class="h-48"><canvas id="nChDorm"></canvas></div></section>
        ${isMonth ? `<section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-2"><h3 class="font-display font-bold text-sm">รายวัน (จำแนกตามหอ)</h3><div class="h-52"><canvas id="nChDaily"></canvas></div></section>` : ''}

        <!-- ข้อมูลการดูแลและส่งต่อ + เวลาส่งต่อ รพ. -->
        <section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-2">
          <h3 class="font-display font-bold text-sm">ข้อมูลการดูแลและส่งต่อ</h3>
          <div class="grid grid-cols-2 gap-2">
            <div class="p-3 rounded-2xl bg-sky-50 flex justify-between"><span>ไป-กลับเรือนพยบ.</span><b class="text-sky-700 text-base">${agg.refStats.opd || 0}</b></div>
            <div class="p-3 rounded-2xl bg-amber-50 flex justify-between"><span>ดูแลที่เรือนนอน</span><b class="text-amber-700 text-base">${agg.refStats.dormCare || 0}</b></div>
            <div class="p-3 rounded-2xl bg-orange-50 flex justify-between"><span>นอน/พักสังเกต</span><b class="text-orange-700 text-base">${agg.refStats.admit || 0}</b></div>
            <div class="p-3 rounded-2xl bg-canvas flex justify-between"><span>ส่งกลับบ้าน</span><b class="text-ink text-base">${agg.refStats.home || 0}</b></div>
          </div>
          <button onclick="window.ROLE_NURSE.openReferListSheet()" class="w-full p-3 rounded-2xl bg-rose-50 border border-rose-200 flex justify-between font-bold text-rose-800"><span>ส่งต่อโรงพยาบาล (แตะดูรายชื่อ)</span><span>${agg.refStats.refer || 0} ครั้ง ›</span></button>
          ${agg.refStats.referDurationCount ? `
            <div class="p-2.5 rounded-xl bg-purple-50 border border-purple-200 text-purple-950 flex justify-between">
              <span>เวลาส่งต่อ รพ. (บันทึก ${agg.refStats.referDurationCount} เคส):</span>
              <b>เฉลี่ย ${formatDurationThai(agg.refAvgMins)} · รวม ${formatDurationThai(agg.refStats.referDurationTotalMins)}</b>
            </div>
          ` : ''}
        </section>

        <!-- ช่วงเวลาเคสหนาแน่น (Peak Hours) & กลุ่มเสี่ยงป่วยซ้ำ -->
        <section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-2.5">
          <h3 class="font-display font-bold text-sm text-ink">ช่วงเวลาที่เคสหนาแน่น (Peak Hours)</h3>
          <div class="grid grid-cols-5 gap-1 text-center text-[11px]">
            ${[
              ['เช้า', '06-09', agg.peakHours.morning],
              ['สาย', '09-12', agg.peakHours.lateMorning],
              ['เที่ยง', '12-14', agg.peakHours.noon],
              ['บ่าย', '14-17', agg.peakHours.afternoon],
              ['นอกเวลา', '17+', agg.peakHours.afterHours]
            ].map(([lbl, tm, val]) => `<div class="p-2 rounded-xl bg-canvas border border-line"><p class="font-bold text-base text-ink">${val}</p><p class="font-semibold text-ink">${lbl}</p><p class="text-[9.5px] text-muted">${tm}</p></div>`).join('')}
          </div>
        </section>

        ${agg.frequentVisitors.length ? `
          <section class="bg-white rounded-3xl border border-amber-200 p-4 shadow-card space-y-2">
            <h3 class="font-display font-bold text-sm text-amber-950">กลุ่มเสี่ยงป่วยซ้ำ ≥ 3 ครั้ง (${agg.frequentVisitors.length} คน)</h3>
            <div class="space-y-1.5">
              ${agg.frequentVisitors.slice(0, 8).map(fv => `
                <div class="flex items-center justify-between gap-2 p-2 rounded-xl bg-amber-50/50 border border-amber-200/70">
                  <span class="truncate"><b>${esc(fv.name)}</b> (${esc(fv.className)} · ${esc(fv.dormitory)})</span>
                  <span class="px-2 py-0.5 rounded-lg bg-amber-600 text-white font-bold shrink-0">${fv.count} ครั้ง</span>
                </div>
              `).join('')}
            </div>
          </section>
        ` : ''}

        <section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-2.5">
          <h3 class="font-display font-bold text-sm">อันดับกลุ่มอาการป่วย (รวม ${agg.symTotal} ครั้ง)</h3>
          ${ranking.slice(0, this.rankingExpanded ? 30 : 5).map(([name, cnt], i) => `
            <div class="space-y-1"><div class="flex justify-between gap-2"><span class="truncate">${i+1}. ${esc(name)}</span><b class="shrink-0">${cnt}</b></div><div class="h-2 bg-canvas rounded-full overflow-hidden"><div class="h-full bg-rose-500 rounded-full" style="width:${(cnt/(ranking[0]?.[1]||1))*100}%"></div></div></div>
          `).join('') || '<p class="text-center text-muted py-4">ไม่มีข้อมูลในช่วงเวลานี้</p>'}
          ${ranking.length > 5 ? `<button onclick="window.ROLE_NURSE.rankingExpanded=!window.ROLE_NURSE.rankingExpanded;window.APP.render();" class="w-full py-1.5 rounded-xl bg-canvas text-muted font-semibold">${this.rankingExpanded?'ย่อรายการ':'ดูทั้งหมด'}</button>` : ''}
        </section>

        <section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-2"><h3 class="font-display font-bold text-sm">แนวโน้มรายเดือน</h3><div class="h-48"><canvas id="nChTrend"></canvas></div></section>
      </div>
    `;

    if (window.lucide) lucide.createIcons();
    if (window.Chart) {
      const fOpt = { family: "'Google Sans','Sarabun',sans-serif", size: 11 };
      this.charts.dorm = new Chart(document.getElementById('nChDorm'), {
        type: 'bar',
        data: { labels: cats.map(c => c.key), datasets: [{ data: cats.map(c => agg.dormCnt[c.id] || 0), backgroundColor: cats.map(c => c.color), borderRadius: 7 }] },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } }, x: { ticks: { font: fOpt }, grid: { display: false } } } }
      });
      if (isMonth && document.getElementById('nChDaily')) {
        this.charts.daily = new Chart(document.getElementById('nChDaily'), {
          type: 'bar',
          data: { labels: Array.from({ length: daysInMonth }, (_, i) => i + 1), datasets: cats.map(c => ({ label: c.key, data: dailyStack[c.id] || [], backgroundColor: c.color })).filter(ds => ds.data.some(v => v > 0)) },
          options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, font: fOpt } } }, scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, beginAtZero: true, ticks: { stepSize: 1 } } } }
        });
      }
      this.charts.trend = new Chart(document.getElementById('nChTrend'), {
        type: 'line',
        data: { labels: histKeys.map(k => { const [y,m]=k.split('-').map(Number); return `${THAI_MONTHS_SHORT[m-1]} ${y+543}`; }), datasets: [{ data: histKeys.map(k => hist[k]), borderColor: '#256F8A', backgroundColor: 'rgba(37,111,138,0.12)', fill: true, tension: 0.35 }] },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } }
      });
    }
  },

  openStudentHistorySearchSheet() {
    this.historySearch = '';
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
        <div>
          <h3 class="font-display font-bold text-base text-ink">ค้นหาประวัติเจ็บป่วยรายบุคคล</h3>
          <p class="text-xs text-muted">แตะชื่อนักเรียนเพื่อดูไทม์ไลน์การรับบริการย้อนหลังทั้งหมด</p>
        </div>
        <button onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="px-4 pt-3 pb-2 bg-white border-b border-line/60 shrink-0">
        <input type="text" value="" oninput="window.ROLE_NURSE.updateHistorySearchList(this.value)" placeholder="พิมพ์ชื่อเล่น ชื่อจริง หรือห้องเรียน..." class="w-full h-11 bg-canvas border border-line rounded-2xl px-3.5 text-sm outline-none" />
      </div>
      <div id="nurseHistSearchList" class="p-4 space-y-2 overflow-y-auto flex-1 text-xs sheet-safe-pb"></div>
    `, false, true);
    this.updateHistorySearchList('');
  },

  updateHistorySearchList(qVal) {
    this.historySearch = qVal;
    const box = document.getElementById('nurseHistSearchList');
    if (!box) return;
    const q = qVal.trim().toLowerCase();
    const list = this.getAllStudents().filter(x => !q || `${x.nickname} ${x.fullNameNoTitle} ${x.className}`.toLowerCase().includes(q)).slice(0, 35);
    box.innerHTML = list.map(st => `
      <div class="w-full p-2.5 rounded-2xl bg-white border border-line flex items-center justify-between gap-2">
        <button onclick="window.ROLE_NURSE.openStudentHistorySheet('${esc(st.id)}','${esc(st.fullNameNoTitle)} (${esc(st.nickname)})')" class="flex-1 text-left min-w-0">
          <p class="font-semibold text-sm text-ink truncate">${esc(st.nickname)} · ${esc(st.fullNameNoTitle)}</p>
          <div class="flex items-center gap-1.5 mt-0.5"><span class="text-muted">${esc(st.className)}</span>${dormTagHTML(st)}</div>
        </button>
        <div class="flex items-center gap-1 shrink-0">
          <button onclick="window.ROLE_NURSE.openAppointmentSheet('${esc(st.id)}')" class="px-2.5 py-1.5 rounded-xl bg-purple-50 border border-purple-200 text-purple-800 font-semibold flex items-center gap-1"><i data-lucide="calendar-clock" class="w-3.5 h-3.5"></i> วันนัด</button>
          <button onclick="window.ROLE_NURSE.openStudentHistorySheet('${esc(st.id)}','${esc(st.fullNameNoTitle)} (${esc(st.nickname)})')" class="px-2.5 py-1.5 rounded-xl bg-sky-50 border border-sky-200 text-sky-800 font-semibold">ประวัติ</button>
        </div>
      </div>
    `).join('') || '<p class="text-center text-muted py-4">ไม่พบรายชื่อนักเรียน</p>';
    if (window.lucide) lucide.createIcons();
  },

  async openStudentHistorySheet(studentId, studentLabel = '') {
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="font-display font-bold text-base text-ink truncate">ประวัติเจ็บป่วยย้อนหลัง</h3>
          <p class="text-xs text-muted truncate">${esc(studentLabel || studentId)}</p>
        </div>
        <button onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div id="stuHistBody" class="p-4 text-xs text-center text-muted py-10">กำลังโหลดประวัติย้อนหลัง...</div>
    `, false);

    try {
      const rows = await FB.getStudentIllnessHistoryCached(studentId, false);
      const symMaster = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;
      const symFreq = {};
      rows.forEach(r => {
        parseKnownMultiSelect(r.symptoms, symMaster).forEach(s => { symFreq[s] = (symFreq[s] || 0) + 1; });
      });
      const topSyms = Object.entries(symFreq).sort((a, b) => b[1] - a[1]).slice(0, 3);
      const box = document.getElementById('stuHistBody');
      if (!box) return;
      box.className = 'p-4 space-y-3 overflow-y-auto flex-1 text-xs sheet-safe-pb';
      box.innerHTML = `
        <div class="p-3 rounded-2xl bg-sky-50 border border-sky-200 space-y-1 text-left">
          <p class="font-display font-bold text-sm text-sky-950">พบประวัติทั้งหมด ${rows.length} ครั้ง</p>
          ${topSyms.length ? `<p class="text-sky-900">อาการที่พบบ่อย: ${topSyms.map(([k, v]) => `<b>${esc(k)}</b> (${v})`).join(' · ')}</p>` : ''}
        </div>
        <div class="space-y-2 text-left">
          ${rows.slice(0, 15).map(r => {
            const syms = parseKnownMultiSelect(r.symptoms, symMaster);
            return `
              <div class="p-3 rounded-2xl bg-white border border-line space-y-1">
                <div class="flex items-center justify-between gap-2">
                  <b class="text-ink">${formatThaiDate(r.date)} ${r.time ? `· ${esc(r.time)} น.` : ''}</b>
                  <span class="px-2 py-0.5 rounded-lg bg-canvas text-muted text-[10.5px]">${esc(r.status || '-')}</span>
                </div>
                ${r.sender ? `<p class="text-[11px] text-sky-800 font-semibold">ผู้ส่งต่อ: ${esc(r.sender)}</p>` : ''}
                ${syms.length ? `<p class="text-sky-900 font-semibold">อาการ: ${esc(syms.join(', '))}</p>` : ''}
                ${r.atkText ? `<p class="text-rose-700 font-bold">${esc(r.atkText)}</p>` : ''}
                ${r.service ? `<p class="text-ink whitespace-pre-line">การดูแล: ${esc(r.service)}</p>` : ''}
                ${r.hospital ? `<p class="text-purple-800 font-semibold">ส่งต่อ รพ.: ${esc(r.hospital)}${r.referDurationMins ? ` (${formatDurationThai(r.referDurationMins)})` : ''}</p>` : ''}
                ${r.note ? `<p class="text-muted whitespace-pre-line">หมายเหตุ: ${esc(r.note)}</p>` : ''}
              </div>
            `;
          }).join('') || '<p class="text-center text-muted py-6">ยังไม่พบประวัติการรับบริการในระบบค่ะ</p>'}
        </div>
      `;
    } catch (err) {
      const box = document.getElementById('stuHistBody');
      if (box) box.innerHTML = `<p class="text-rose-600">โหลดประวัติไม่สำเร็จ: ${esc(err.message)}</p>`;
    }
  },

  exportMonthlyStatsExcel() {
    if (!window.XLSX) return this.app.toast('กำลังโหลดตัวสร้างไฟล์ Excel กรุณาลองอีกครั้งค่ะ', 'error');
    const agg = this.aggregateStatsForPeriod();
    const sY = this.statsYear, sM = this.statsMonth;
    const periodLabel = this.statsPeriodMode === 'month'
      ? `${THAI_MONTHS_FULL[sM]} ${sY + 543}`
      : this.statsPeriodMode === 'term1'
        ? `ภาคเรียนที่ 1 ปีการศึกษา ${sY + 543}`
        : this.statsPeriodMode === 'term2'
          ? `ภาคเรียนที่ 2 ปีการศึกษา ${sY + 543}`
          : `ปีการศึกษา ${sY + 543}`;
    const fileTag = this.statsPeriodMode === 'month' ? `${sY}-${String(sM + 1).padStart(2, '0')}` : `${this.statsPeriodMode}_${sY + 543}`;

    const wb = XLSX.utils.book_new();
    const ref = agg.refStats || {};

    const sheet1Rows = [
      ['รายงานสถิติสุขภาพนักเรียนและ SAR', periodLabel],
      ['โรงเรียน', this.app.getCfg().schoolName || ''],
      [],
      ['ภาพรวม', 'จำนวน'],
      ['เจ็บป่วย (รายคน)', agg.uniqueCount || 0],
      ['รับบริการ (รายครั้ง)', agg.totalVisits || 0],
      ['ค่าเฉลี่ยวันทำการ (ครั้ง/วัน)', `${agg.workAvg} (รวม ${agg.workDayVisits} ครั้ง / ${agg.workDaysWithData} วัน)`],
      ['ค่าเฉลี่ยวันหยุด (ครั้ง/วัน)', `${agg.holAvg} (รวม ${agg.holidayVisits} ครั้ง / ${agg.holidaysWithData} วัน)`],
      [],
      ['จำแนกรายหอนอน', 'จำนวน (ครั้ง)'],
      ...DORMS.map(d => [`หอ${d.full}`, agg.dormCnt[d.id] || 0]),
      ['นักเรียนไป-กลับ', agg.dormCnt.day || 0],
      [],
      ['การดูแลและส่งต่อ', 'จำนวน (ครั้ง)'],
      ['ไป-กลับเรือนพยาบาล', ref.opd || 0],
      ['ดูแลที่เรือนนอน', ref.dormCare || 0],
      ['นอน/พักสังเกตอาการ', ref.admit || 0],
      ['ส่งกลับบ้าน', ref.home || 0],
      ['ส่งต่อโรงพยาบาล', ref.refer || 0],
      ['เวลาส่งต่อ รพ. เฉลี่ย/เคส', ref.referDurationCount ? formatDurationThai(agg.refAvgMins) : '-'],
      ['เวลาส่งต่อ รพ. รวมทั้งหมด', ref.referDurationCount ? formatDurationThai(ref.referDurationTotalMins) : '-']
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheet1Rows), 'สรุปยอดและ SAR');

    const disRows = [
      ['โรคระบาด / โรคติดต่อเฝ้าระวัง', 'จำนวน (ราย)'],
      ...Object.entries(agg.diseaseCounts).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, v])
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(disRows), 'โรคติดต่อเฝ้าระวัง');

    const ranking = Object.entries(agg.symCnt || {}).sort((a, b) => b[1] - a[1]);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['อันดับ', 'กลุ่มอาการป่วย', 'จำนวน (ครั้ง)'], ...ranking.map(([n, c], i) => [i + 1, n, c])]), 'อันดับกลุ่มอาการ');

    const refCases = ref.referCases || [];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['ที่', 'วันที่', 'ชื่อ–สกุล', 'หอนอน', 'โรงพยาบาล', 'เวลาออก–กลับ', 'ระยะเวลา (นาที)', 'กลุ่มอาการ'],
      ...refCases.map((c, i) => [
        i + 1, formatThaiDate(c.date), c.studentNameNoTitle || '', c.dormitory || '-',
        c.hospital || '', (c.referOutTime || c.referBackTime) ? `${c.referOutTime || '-'} – ${c.referBackTime || '-'}` : '-',
        c.referDurationMins || '-', (c.symptoms || []).join(', ')
      ])
    ]), 'รายชื่อส่งต่อ รพ.');

    XLSX.writeFile(wb, `สถิติสุขภาพ_SAR_${fileTag}.xlsx`);
    this.app.toast('ส่งออกไฟล์ Excel (SAR) เรียบร้อยแล้วค่ะ', 'success');
  },

  openReferListSheet() {
    const list = this._referCases || [];
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between"><h3 class="font-display font-bold text-base text-rose-700">รายชื่อส่งต่อโรงพยาบาล (${list.length})</h3><button onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button></div>
      <div class="p-4 space-y-2.5 overflow-y-auto sheet-safe-pb text-xs">
        ${list.map((c, i) => `<div class="p-3 rounded-2xl bg-canvas border border-line space-y-1"><div class="flex justify-between"><b>${i+1}. ${esc(c.studentNameNoTitle)}</b><span class="text-rose-700">${formatThaiDate(c.date)}</span></div><p class="text-purple-800 font-semibold">${esc(c.hospital || 'โรงพยาบาล')} · ${esc(c.dormitory)}</p><p class="text-muted">${esc((c.symptoms||[]).join(', '))}</p></div>`).join('') || '<p class="text-center text-muted py-6">ไม่มีรายการ</p>'}
      </div>
    `, true);
  },

  renderMedsSleepOverview(mount) {
    const missed = [];
    DORMS.forEach(dm => {
      const logs = this.dormPrivMap[dm.id]?.medLogs || {};
      ['morning','afternoon','evening','bedtime'].forEach(meal => {
        Object.entries(logs[meal] || {}).forEach(([sid, st]) => {
          if (st !== 'กินแล้ว' && st !== 'รอกินก่อนนอน') {
            const stu = (this.studentBuckets[dm.id] || []).find(x => x.id === sid);
            if (stu) missed.push({ stu, meal, status: st });
          }
        });
      });
    });

    const lowSleep = [];
    DORMS.forEach(dm => {
      const entries = (this.dormPrivMap[dm.id]?.sleepEntries && Object.keys(this.dormPrivMap[dm.id].sleepEntries).length)
        ? this.dormPrivMap[dm.id].sleepEntries
        : (this.sleepMap[dm.id]?.entries || {});
      (this.studentBuckets[dm.id] || []).forEach(st => {
        const e = entries[st.id];
        if (e && e.hours && e.hours < minSleepByAge(st.age)) lowSleep.push({ st, hours: e.hours });
      });
    });

    const mealThai = { morning: 'เช้า', afternoon: 'กลางวัน', evening: 'เย็น', bedtime: 'ก่อนนอน' };

    mount.innerHTML = `
      <div class="space-y-4">
        <section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-2.5">
          <h3 class="font-display font-bold text-sm text-ink">นักเรียนที่กินยาไม่ครบ / ไม่กินวันนี้ (${missed.length})</h3>
          ${missed.map(m => `<div class="p-3 rounded-2xl bg-rose-50/40 border border-rose-200 flex justify-between items-center"><div><b>${esc(m.stu.nickname)} · ${esc(m.stu.fullNameNoTitle)}</b><div class="flex items-center gap-1.5 mt-0.5">${dormTagHTML(m.stu)}<span class="text-muted">มื้อ${mealThai[m.meal] || m.meal}</span></div></div><span class="px-2.5 py-1 rounded-xl bg-rose-100 text-rose-800 font-semibold">${esc(m.status)}</span></div>`).join('') || '<p class="text-center text-emerald-700 font-semibold py-4">ไม่มีรายการค้างหรือกินยาไม่ครบในวันนี้ค่ะ</p>'}
        </section>

        <section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-2.5">
          <h3 class="font-display font-bold text-sm text-ink">นักเรียนที่ควรนอนเพิ่มวันนี้ (${lowSleep.length})</h3>
          ${lowSleep.map(x => `<div class="p-3 rounded-2xl bg-purple-50/40 border border-purple-200 flex justify-between items-center"><div><b>${esc(x.st.nickname)} · ${esc(x.st.fullNameNoTitle)}</b><div class="mt-0.5">${dormTagHTML(x.st)}</div></div><span class="px-2.5 py-1 rounded-xl bg-purple-100 text-purple-800 font-bold">${x.hours} ชม./คืน</span></div>`).join('') || '<p class="text-center text-muted py-4">ยังไม่มีนักเรียนนอนต่ำกว่าเกณฑ์ในสัปดาห์นี้ค่ะ</p>'}
        </section>
      </div>
    `;
  }
};
