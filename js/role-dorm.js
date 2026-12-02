/**
 * js/role-dorm.js (v3)
 * หน้างานจริงของ ครูหอนอน:
 * - แท็บหลัก 3 แท็บ: งานประจำวัน (ตามช่วงเวลา) · รับเข้า–ออก (ATK/ของค้าง) · ภาพรายงาน LINE
 * - ช่วงเช้า (Wizard 3 ขั้น):
 *   1) เช็คยอดตัวเด็ก (ดึงสถานะต่อเนื่องจาก dormCurrentStatus + ตั้งต้นกลางเทอมได้)
 *   2) การนอน (ใส่เวลา default อัตโนมัติทุกคน) + อารมณ์ตื่น + คัดกรองไข้เช้า
 *   3) ยามื้อเช้า (ปุ่มกินยาทั้งหมดแล้ว) & ยืนยันรายงานเช้า
 * - ช่วงกลางวัน: ยามื้อกลางวัน (ปุ่มกินยาทั้งหมดแล้ว)
 * - ช่วงเย็นและก่อนนอน (รวมกัน):
 *   - รับเด็กกีฬาเย็นกลับเข้าหอ + ไข้เย็น
 *   - ยามื้อเย็น (ปุ่มกินยามื้อเย็นทั้งหมดแล้ว)
 *   - ยามื้อก่อนนอน (ปุ่มกินยาก่อนนอนทั้งหมดแล้ว + สถานะ "รอกินก่อนนอน")
 *   - ประเมินแม่บ้านทำทีเดียวตอนเย็น (ช่องติ๊กแบ่ง เช้า / กลางวัน / เย็น) + บันทึกท้ายวัน
 */
import { FB } from './firebase-core.js';
import { addDoc, collection, serverTimestamp, where } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import {
  DORMS, ATK_DISEASES, esc, getDorm, todayISO, nowHHMM, addDaysISO, daysBetweenISO,
  isWeekendISO, formatThaiDate, getWeekId, calcSleepHours, minSleepByAge,
  avatarHTML, resolveActiveDormTeam, exportCardAsPng,
  updateDailySummaryDorm, updateMonthlyRollupDay, sortStudentsMap
} from './shared-utils.js';

const MOODS = ['ปกติ', 'อ่อนเพลีย', 'หงุดหงิด', 'มึนงง', 'เศร้าซึม'];
const HK_LEVELS = ['ดีมาก', 'ดี', 'ควรปรับปรุง'];

export const DormRole = {
  app: null,
  dormId: 'chai1',
  dateISO: todayISO(),
  tab: 'daily',         // 'daily' | 'inout' | 'report'
  period: 'morning',    // 'morning' | 'noon' | 'evening'
  morningStep: 1,       // 1 | 2 | 3
  statusFilter: 'all',
  search: '',
  eveningSearch: '',

  // ข้อมูลสดจาก Firestore
  students: [],
  medicalMap: {},
  currentStatusDoc: null,
  currentStatusLoaded: false,
  pubDoc: null,
  privDoc: null,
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
    this.dirty = false;
    this.subscribeAll();
  },

  subscribeAll() {
    this.app.clearRoleListeners();
    const dId = this.dormId;
    const dateKey = `${this.dateISO}_${dId}`;
    const weekKey = `${getWeekId(this.dateISO)}_${dId}`;

    this.app.addRoleUnsub(FB.watchDoc(['students', dId], (data) => {
      this.students = sortStudentsMap(data?.items);
      this.ensureDrafts();
      this.app.render();
    }));

    this.app.addRoleUnsub(FB.watchDoc(['studentMedical', dId], (data) => {
      this.medicalMap = data?.items || {};
      this.app.render();
    }));

    this.app.addRoleUnsub(FB.watchDoc(['dormCurrentStatus', dId], (data) => {
      this.currentStatusDoc = data;
      this.currentStatusLoaded = true;
      if (!this.dirty && !this.pubDoc) this.resetDraftsFromDocs();
      this.app.render();
    }));

    this.app.addRoleUnsub(FB.watchDoc(['dailyDormPublic', dateKey], (data) => {
      this.pubDoc = data;
      if (!this.dirty) this.resetDraftsFromDocs();
      this.app.render();
    }));

    this.app.addRoleUnsub(FB.watchDoc(['dailyDormPrivate', dateKey], (data) => {
      this.privDoc = data;
      if (!this.dirty) this.resetDraftsFromDocs();
      this.app.render();
    }));

    this.app.addRoleUnsub(FB.watchDoc(['dailySport', this.dateISO], (data) => {
      this.sportDoc = data;
      this.app.render();
    }));

    this.app.addRoleUnsub(FB.watchDoc(['sleepLogs', weekKey], (data) => {
      this.sleepDoc = data;
      this.app.render();
    }));

    this.app.addRoleUnsub(FB.watchCollection('infirmaryCases', [where('date', '==', this.dateISO)], (rows) => {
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
    // เติมเวลานอน–ตื่น default อัตโนมัติให้นักเรียนทุกคนที่ยังไม่มีค่า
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

    // หากวันนี้ยังไม่มีบันทึก ให้ดึงสถานะต่อเนื่องจาก dormCurrentStatus มาตั้งต้นอัตโนมัติ
    const baseStatuses = p.statuses ? { ...p.statuses } : { ...carryStatuses };

    this.draftPub = {
      confirmedMorning: Boolean(p.confirmedMorning),
      confirmedAt: p.confirmedAt || '',
      statuses: baseStatuses,
      morningTemps: { ...(p.morningTemps || {}) },
      morningMoods: { ...(p.morningMoods || {}) },
      morningNotes: { ...(p.morningNotes || {}) }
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
      eveningTemps: { ...(pr.eveningTemps || {}) },
      medLogs: JSON.parse(JSON.stringify(pr.medLogs || {})),
      pendingItems: JSON.parse(JSON.stringify(pr.pendingItems || {})),
      hk: { morning: pr.hk?.morning || '', noon: pr.hk?.noon || '', evening: pr.hk?.evening || '' },
      dailyNote: pr.dailyNote || ''
    };
    this.dirty = false;
  },

  canEditDate() {
    const today = todayISO();
    const yesterday = addDaysISO(today, -1);
    if (this.dateISO === today || this.dateISO === yesterday) return true;
    if (this.app.profile?.role === 'admin') return true;
    const key = `${this.dateISO}_${this.dormId}`;
    return Boolean(this.app.unlocks && this.app.unlocks[key]);
  },

  changeDate(delta) {
    this.app.guardUnsaved(() => {
      this.dateISO = addDaysISO(this.dateISO, delta);
      this.dirty = false;
      this.pubDoc = null;
      this.privDoc = null;
      this.subscribeAll();
    });
  },

  getTheme() {
    const dm = getDorm(this.dormId);
    return { main: dm.main, dark: dm.dark, soft: dm.soft, border: dm.border, title: `หอ${dm.full}`, icon: 'home' };
  },

  getNavItems() {
    const pendingCnt = Object.keys(this.draftPriv?.pendingItems || {}).length;
    return [
      { id: 'daily', label: 'งานประจำวัน', icon: 'clipboard-check', badge: this.infirmaryAlerts.length },
      { id: 'inout', label: 'รับเข้า–ออก', icon: 'arrow-left-right', badge: pendingCnt },
      { id: 'report', label: 'ภาพส่ง LINE', icon: 'image', badge: 0 }
    ];
  },

  getFixedBarConfig() {
    if (!this.canEditDate() || this.tab !== 'daily') return null;
    const counts = this.computeCounts();
    const isMorning = this.period === 'morning';
    const isNoon = this.period === 'noon';
    return {
      dirty: this.dirty,
      sub: this.dirty ? 'มีการแก้ไขที่ยังไม่บันทึก' : `อยู่หอ/มาเรียน ${counts.inSchool} จาก ${counts.total} คน`,
      title: `หอ${getDorm(this.dormId).short} · ${isMorning ? 'รอบเช้า' : isNoon ? 'รอบกลางวัน' : 'รอบเย็นและก่อนนอน'}`,
      btnLabel: isMorning
        ? (this.draftPub?.confirmedMorning ? 'บันทึกอัปเดตเช้า' : 'ยืนยันส่งรายงานเช้า')
        : (isNoon ? 'บันทึกยามื้อกลางวัน' : 'บันทึกเย็นและก่อนนอน'),
      onClick: isMorning ? 'window.ROLE_DORM.saveDaily(true)' : 'window.ROLE_DORM.saveDaily(false)'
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

  /* ========================================================================
   * ตั้งต้นสถานะนักเรียนกลางเทอม (Baseline Setup) & Carry-over ข้ามวัน
   * ======================================================================== */
  openBaselineSetupSheet() {
    const curMap = { ...(this.draftPub?.statuses || {}) };
    const homeSinceMap = { ...(this.currentStatusDoc?.homeSince || {}) };
    this.baselineDraft = {
      statuses: {},
      homeSince: {}
    };
    this.students.forEach(st => {
      const s = curMap[st.id] || 'IN_SCHOOL';
      this.baselineDraft.statuses[st.id] = s;
      if (s === 'AT_HOME') {
        this.baselineDraft.homeSince[st.id] = homeSinceMap[st.id] || this.dateISO;
      }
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
    `, false);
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
   * อัปเดตข้อมูลรายคน + บันทึกข้อมูลลง Firestore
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
    else if (bucket === 'eTemp') this.draftPriv.eveningTemps[sid] = val;
    else if (bucket === 'mood') this.draftPub.morningMoods[sid] = val;
    else if (bucket === 'note') this.draftPub.morningNotes[sid] = val;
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

    // อัปเดตป้ายชั่วโมงนอนในการ์ดทันทีโดยไม่ต้อง re-render ทั้งหน้า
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

  markMed(meal, sid, status) {
    if (!this.canEditDate()) return;
    if (!this.draftPriv.medLogs[meal]) this.draftPriv.medLogs[meal] = {};
    this.draftPriv.medLogs[meal][sid] = status;
    this.dirty = true;
    this.app.render();
  },

  markAllMedsInMeal(meal) {
    if (!this.canEditDate()) return;
    const list = this.getMealStudents(meal);
    if (!list.length) return;
    if (!this.draftPriv.medLogs[meal]) this.draftPriv.medLogs[meal] = {};
    list.forEach(st => {
      this.draftPriv.medLogs[meal][st.id] = 'กินแล้ว';
    });
    this.dirty = true;
    const mealNames = { morning: 'มื้อเช้า', afternoon: 'มื้อกลางวัน', evening: 'มื้อเย็น', bedtime: 'มื้อก่อนนอน' };
    this.app.toast(`ติ๊ก "กินยา${mealNames[meal] || ''}ทั้งหมดแล้ว" (${list.length} คน) ค่ะ`, 'success');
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

  async saveDaily(confirmMorning = false) {
    if (!this.canEditDate()) return this.app.toast('วันที่นี้ถูกล็อกการแก้ไขแล้วค่ะ', 'error');
    const dateKey = `${this.dateISO}_${this.dormId}`;
    const counts = this.computeCounts();
    const now = nowHHMM();

    if (confirmMorning) {
      this.draftPub.confirmedMorning = true;
      this.draftPub.confirmedAt = this.draftPub.confirmedAt || now;
    }

    // คำนวณรายชื่อเด็กนอนน้อยเพื่อส่งให้ผู้เกี่ยวข้องเห็นใน dailyDormPublic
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

      // บันทึกเวลานอนลง sleepLogs รายสัปดาห์อัตโนมัติ (ไม่กรอกซ้ำ)
      const weekId = getWeekId(this.dateISO);
      await FB.saveDocMerge(['sleepLogs', `${weekId}_${this.dormId}`], {
        weekId,
        dormId: this.dormId,
        entries: this.draftPriv.sleepEntries || {},
        entriesByDate: { [this.dateISO]: this.draftPriv.sleepEntries || {} }
      });

      // อัปเดตสถานะต่อเนื่อง dormCurrentStatus/{dormId} เมื่อบันทึกวันที่ปัจจุบัน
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
      this.app.toast(`บันทึกไม่สำเร็จ: ${err.code || err.message}`, 'error');
    }
  },

  /* ========================================================================
   * เรนเดอร์หลักของครูหอนอน
   * ======================================================================== */
  render(root) {
    this.ensureDrafts();
    if (this.tab === 'daily') this.renderDailyWorkspace(root);
    else if (this.tab === 'inout') this.renderInOutTab(root);
    else this.renderReportTab(root);
  },

  renderDailyWorkspace(root) {
    const dm = getDorm(this.dormId);
    const counts = this.computeCounts();
    const editable = this.canEditDate();
    const cfg = this.app.getCfg();
    const team = resolveActiveDormTeam(this.app.roster, this.dormId, this.dateISO, nowHHMM(), cfg.sundayShiftTime);
    const needBaseline = this.currentStatusLoaded && !this.currentStatusDoc?.initialized && this.students.length > 0;

    root.innerHTML = `
      <div class="space-y-4">
        <!-- แถบเลือกวันที่ -->
        <div class="bg-white rounded-2xl border border-line p-1.5 flex items-center justify-between gap-1 shadow-2xs">
          <button onclick="window.ROLE_DORM.changeDate(-1)" class="w-9 h-9 rounded-xl hover:bg-canvas text-muted flex items-center justify-center"><i data-lucide="chevron-left" class="w-4 h-4"></i></button>
          <div class="text-center">
            <p class="font-display font-bold text-sm text-ink">${formatThaiDate(this.dateISO, true)}</p>
            <p class="text-[11px] ${editable ? 'text-muted' : 'text-rose-600 font-semibold'}">${editable ? `เวร${team.teamNo}: ${esc(team.namesText)}` : 'อ่านอย่างเดียว (ย้อนหลังเกิน 1 วัน)'}</p>
          </div>
          <button onclick="window.ROLE_DORM.changeDate(1)" class="w-9 h-9 rounded-xl hover:bg-canvas text-muted flex items-center justify-center"><i data-lucide="chevron-right" class="w-4 h-4"></i></button>
        </div>

        <!-- การ์ดตั้งต้นสถานะกลางเทอม (โผล่เมื่อเปิดระบบครั้งแรก หรือกดตั้งค่าใหม่ได้ตลอด) -->
        ${needBaseline ? `
          <section class="bg-amber-50 border-2 border-amber-300 rounded-3xl p-4 shadow-card space-y-2.5 text-xs">
            <div class="flex items-start gap-2.5">
              <span class="w-9 h-9 rounded-2xl bg-amber-600 text-white flex items-center justify-center shrink-0"><i data-lucide="users-round" class="w-4 h-4"></i></span>
              <div>
                <h2 class="font-display font-bold text-sm text-amber-950">ตั้งต้นสถานะนักเรียนหอ${dm.short} (ทำครั้งแรก)</h2>
                <p class="text-amber-900 mt-0.5 leading-relaxed">เพราะเปิดเทอมมาระยะหนึ่งแล้ว กรุณาแตะติ๊กเฉพาะนักเรียนที่ <b>ไม่อยู่หอในวันนี้</b> (อยู่บ้าน / อยู่ รพ.) เพื่อให้ระบบจำสถานะต่อเนื่องไปทุกวันค่ะ</p>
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

        <!-- แจ้งเตือนจากเรือนพยาบาล (เฉพาะหอนี้) -->
        ${this.infirmaryAlerts.length ? `
          <section class="bg-purple-50/70 border border-purple-200 rounded-3xl p-3.5 space-y-2 text-xs">
            <p class="font-display font-bold text-sm text-purple-900 flex items-center gap-1.5">
              <i data-lucide="stethoscope" class="w-4 h-4"></i> แจ้งจากเรือนพยาบาล (${this.infirmaryAlerts.length} คน)
            </p>
            ${this.infirmaryAlerts.map(c => `
              <div class="bg-white rounded-2xl p-2.5 border border-purple-200/70 space-y-1">
                <div class="flex justify-between gap-2">
                  <b class="text-ink">${esc(c.studentNameNoTitle)} (${esc(c.className)})</b>
                  <span class="px-2 py-0.5 rounded-lg bg-purple-100 text-purple-800 font-semibold shrink-0">${esc(c.status)}</span>
                </div>
                ${c.continuousCare ? `<p class="text-rose-700 font-semibold">เฝ้าระวัง: ${esc(c.continuousCare)}</p>` : ''}
              </div>
            `).join('')}
          </section>
        ` : ''}

        <!-- ตัวสลับ 3 ช่วงเวลา: ช่วงเช้า | ช่วงกลางวัน | ช่วงเย็นและก่อนนอน -->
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
      slot.innerHTML = `<div class="bg-white rounded-3xl border border-dashed border-slate-300 p-8 text-center text-xs text-muted"><p class="font-bold text-sm text-ink">ยังไม่มีรายชื่อนักเรียนในหอ${dm.short}</p><p class="mt-1">ให้ผู้ดูแลระบบกดซิงก์รายชื่อจาก StudentData ก่อนนะคะ</p></div>`;
      return;
    }

    if (this.period === 'morning') this.renderMorningWizard(slot);
    else if (this.period === 'noon') this.renderNoonPeriod(slot);
    else this.renderEveningBedtimePeriod(slot);
  },

  /* ========================================================================
   * ช่วงเช้า: Wizard 3 ขั้นตอน
   * ======================================================================== */
  renderMorningWizard(slot) {
    const dm = getDorm(this.dormId);
    const step = this.morningStep;
    const steps = [
      { n: 1, label: '1. เช็คยอดเด็ก' },
      { n: 2, label: '2. นอน·อารมณ์·ไข้' },
      { n: 3, label: '3. ยาเช้า & ส่งยอด' }
    ];

    slot.innerHTML = `
      <div class="space-y-4">
        <!-- แถบขั้น Wizard 3 ขั้น -->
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

  /* --- ขั้น 1: เช็คยอดตัวเด็ก --- */
  filterMorningStep1Dom(qVal) {
    this.search = qVal;
    const q = qVal.trim().toLowerCase();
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

    body.innerHTML = `
      <div class="space-y-3 text-xs">
        <!-- ช่องค้นหาแยกจากกล่องรายการเพื่อไม่ให้หลุดโฟกัส -->
        <div class="relative">
          <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2"></i>
          <input type="text" value="${esc(this.search)}" oninput="window.ROLE_DORM.filterMorningStep1Dom(this.value)" placeholder="ค้นหาชื่อเล่น ชื่อจริง หรือห้องเรียน..." class="w-full h-11 bg-white border border-line rounded-2xl pl-10 pr-4 text-sm outline-none" />
        </div>

        <div class="flex gap-1.5 overflow-x-auto no-scrollbar">
          ${[['all','ทั้งหมด',counts.total],['present','อยู่หอ/มาเรียน',counts.inSchool],['sick','พยบ./รพ.',counts.sick+counts.hospital],['home','กลับบ้าน',counts.atHome]].map(([k,lbl,n]) => `
            <button onclick="window.ROLE_DORM.statusFilter='${k}';window.APP.render();" class="shrink-0 px-3 py-1.5 rounded-xl font-semibold border" style="${f===k?`background:${dm.main};color:#fff;border-color:transparent;`:'background:#fff;color:#1E2530;border-color:#E6E3DC;'}">${lbl} (${n})</button>
          `).join('')}
        </div>

        <div id="dormStep1List" class="space-y-2">
          ${this.students.map(st => {
            const s = this.draftPub.statuses[st.id] || 'IN_SCHOOL';
            if (f === 'present' && s !== 'IN_SCHOOL') return '';
            if (f === 'sick' && s !== 'INFIRMARY' && s !== 'HOSPITAL') return '';
            if (f === 'home' && s !== 'AT_HOME') return '';

            const hay = `${st.nickname} ${st.fullNameNoTitle} ${st.className}`.toLowerCase();
            const hide = (q && !hay.includes(q)) ? 'style="display:none;"' : '';

            return `
              <div data-stu-row data-hay="${esc(hay)}" ${hide} class="bg-white rounded-3xl border border-line p-3.5 shadow-card space-y-2.5">
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-2.5 min-w-0">
                    ${avatarHTML(st, 'sm')}
                    <div class="min-w-0">
                      <p class="font-semibold text-sm text-ink truncate">${esc(st.nickname)} <span class="font-normal text-xs text-muted">${esc(st.fullNameNoTitle)}</span></p>
                      <div class="flex items-center gap-1.5 text-muted">
                        <span>${esc(st.className)}</span>
                        ${st.hasMed ? '<span class="px-1.5 py-0.2 rounded bg-sky-50 text-sky-700 text-[10.5px] font-semibold">มียา</span>' : ''}
                        ${st.foodAllergy ? `<span class="px-1.5 py-0.2 rounded bg-rose-50 text-rose-700 text-[10.5px] font-semibold">แพ้: ${esc(st.foodAllergy)}</span>` : ''}
                      </div>
                    </div>
                  </div>
                  <button onclick="window.ROLE_DORM.openStudentDetailSheet('${esc(st.id)}')" class="w-8 h-8 rounded-xl bg-canvas text-muted flex items-center justify-center shrink-0"><i data-lucide="info" class="w-4 h-4"></i></button>
                </div>

                <div class="grid grid-cols-4 gap-1.5">
                  ${[['IN_SCHOOL','อยู่หอ'],['AT_HOME','กลับบ้าน'],['INFIRMARY','เรือนพยบ.'],['HOSPITAL','ส่ง รพ.']].map(([k, lbl]) => `
                    <button ${editable ? '' : 'disabled'} onclick="window.ROLE_DORM.setStudentField('status','${esc(st.id)}','${k}')" class="h-9 rounded-xl font-semibold border transition ${s === k ? 'text-white border-transparent' : 'bg-canvas text-ink border-line'}" style="${s === k ? `background:${k==='AT_HOME'?'#475569':k==='HOSPITAL'?'#7E22CE':k==='INFIRMARY'?'#D97706':dm.main};` : ''}">${lbl}</button>
                  `).join('')}
                </div>
              </div>
            `;
          }).join('')}
        </div>

        <button onclick="window.ROLE_DORM.morningStep=2;window.APP.render();window.scrollTo({top:0,behavior:'smooth'});" class="w-full h-12 rounded-2xl text-white font-display font-bold text-sm flex items-center justify-center gap-2 shadow-sm" style="background:${dm.main};">
          <span>ถัดไป: การนอน อารมณ์ตื่น และไข้เช้า</span>
          <i data-lucide="arrow-right" class="w-4 h-4"></i>
        </button>
      </div>
    `;
  },

  /* --- ขั้น 2: การนอน (Default อัตโนมัติ) + อารมณ์ตื่น + คัดกรองไข้เช้า --- */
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
    const def = this.getDefaultSleepTimes();
    const presentStudents = this.students.filter(st => (this.draftPub.statuses[st.id] || 'IN_SCHOOL') !== 'AT_HOME');
    const q = this.search.trim().toLowerCase();

    body.innerHTML = `
      <div class="space-y-3 text-xs">
        <div class="bg-white rounded-2xl border border-line p-3 flex items-center justify-between gap-2">
          <div>
            <p class="font-display font-bold text-ink">ใส่เวลานอน–ตื่นมาตรฐานให้ทุกคนแล้ว (${def.bed}–${def.wake} น.)</p>
            <p class="text-muted">แตะแก้ไขเฉพาะนักเรียนที่นอนดึก ตื่นสาย มีไข้ หรืออารมณ์ผิดปกติค่ะ</p>
          </div>
        </div>

        <div class="relative">
          <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2"></i>
          <input type="text" value="${esc(this.search)}" oninput="window.ROLE_DORM.filterMorningStep2Dom(this.value)" placeholder="ค้นหาชื่อเล่นหรือห้องเรียน..." class="w-full h-11 bg-white border border-line rounded-2xl pl-10 pr-4 text-sm outline-none" />
        </div>

        <div id="dormStep2List" class="space-y-2.5">
          ${presentStudents.map(st => {
            const se = this.draftPriv.sleepEntries[st.id] || { bed: def.bed, wake: def.wake, hours: calcSleepHours(def.bed, def.wake) };
            const hrs = se.hours ?? calcSleepHours(se.bed, se.wake);
            const lowSleep = hrs !== null && hrs < minSleepByAge(st.age);
            const mood = this.draftPub.morningMoods[st.id] || 'ปกติ';
            const mT = this.draftPub.morningTemps[st.id] || '';
            const note = this.draftPub.morningNotes[st.id] || '';
            const isFever = !isNaN(parseFloat(mT)) && parseFloat(mT) >= feverTh;
            const hay = `${st.nickname} ${st.fullNameNoTitle} ${st.className}`.toLowerCase();
            const hide = (q && !hay.includes(q)) ? 'style="display:none;"' : '';

            return `
              <div data-stu-row data-hay="${esc(hay)}" ${hide} class="bg-white rounded-3xl border ${isFever ? 'border-rose-300 bg-rose-50/15' : lowSleep ? 'border-purple-300' : 'border-line'} p-3.5 shadow-card space-y-2.5">
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-2.5 min-w-0">
                    ${avatarHTML(st, 'sm', isFever)}
                    <div class="min-w-0">
                      <p class="font-semibold text-sm text-ink truncate">${esc(st.nickname)} <span class="font-normal text-xs text-muted">${esc(st.className)}</span></p>
                    </div>
                  </div>
                  <span id="sleepBadge_${esc(st.id)}" class="px-2 py-0.5 rounded-lg font-bold ${lowSleep ? 'bg-purple-100 text-purple-800' : 'bg-canvas text-muted'}">${hrs ?? '-'} ชม. ${lowSleep ? '(นอนน้อย)' : ''}</span>
                </div>

                <!-- แถว 1: เข้านอนเมื่อคืน - ตื่นเช้านี้ -->
                <div class="grid grid-cols-2 gap-1.5">
                  <div class="bg-canvas rounded-xl px-2.5 py-1.5 border border-line">
                    <label class="text-[10px] text-muted block">เข้านอนเมื่อคืน</label>
                    <input type="time" ${editable ? '' : 'disabled'} value="${esc(se.bed)}" onchange="window.ROLE_DORM.setSleepField('${esc(st.id)}','bed',this.value)" class="w-full font-bold bg-transparent outline-none text-ink" />
                  </div>
                  <div class="bg-canvas rounded-xl px-2.5 py-1.5 border border-line">
                    <label class="text-[10px] text-muted block">ตื่นนอนเช้านี้</label>
                    <input type="time" ${editable ? '' : 'disabled'} value="${esc(se.wake)}" onchange="window.ROLE_DORM.setSleepField('${esc(st.id)}','wake',this.value)" class="w-full font-bold bg-transparent outline-none text-ink" />
                  </div>
                </div>

                <!-- แถว 2: อารมณ์ตอนตื่น + อุณหภูมิเช้า -->
                <div class="grid grid-cols-2 gap-1.5">
                  <div class="bg-canvas rounded-xl px-2.5 py-1.5 border border-line">
                    <label class="text-[10px] text-muted block">อารมณ์ตอนตื่น</label>
                    <select ${editable ? '' : 'disabled'} onchange="window.ROLE_DORM.setStudentField('mood','${esc(st.id)}',this.value)" class="w-full font-semibold bg-transparent outline-none text-ink">
                      ${MOODS.map(m => `<option value="${m}" ${mood === m ? 'selected' : ''}>${m}</option>`).join('')}
                    </select>
                  </div>
                  <div class="bg-canvas rounded-xl px-2.5 py-1.5 border border-line">
                    <label class="text-[10px] text-muted block">อุณหภูมิเช้า (°C)</label>
                    <input type="number" step="0.1" inputmode="decimal" ${editable ? '' : 'disabled'} value="${esc(mT)}" oninput="window.ROLE_DORM.setStudentField('mTemp','${esc(st.id)}',this.value)" placeholder="36.5" class="w-full font-bold bg-transparent outline-none ${isFever ? 'text-rose-600' : 'text-ink'}" />
                  </div>
                </div>

                <!-- แถว 3: อาการผิดปกติ/ข้อความถึงพยาบาล (กรอกเฉพาะคนที่มี) -->
                <input type="text" ${editable ? '' : 'disabled'} value="${esc(note)}" oninput="window.ROLE_DORM.setStudentField('note','${esc(st.id)}',this.value)" placeholder="อาการผิดปกติ / ข้อความถึงพยาบาล (ถ้ามี)..." class="w-full h-9 bg-canvas border border-line rounded-xl px-3 text-xs outline-none" />
              </div>
            `;
          }).join('')}
        </div>

        <div class="grid grid-cols-3 gap-2">
          <button onclick="window.ROLE_DORM.morningStep=1;window.APP.render();" class="h-12 rounded-2xl bg-white border border-line font-semibold text-ink">← ย้อนกลับ</button>
          <button onclick="window.ROLE_DORM.morningStep=3;window.APP.render();window.scrollTo({top:0,behavior:'smooth'});" class="col-span-2 h-12 rounded-2xl text-white font-display font-bold text-sm" style="background:${dm.main};">ถัดไป: ยามื้อเช้าและส่งยอด →</button>
        </div>
      </div>
    `;
  },

  /* --- ขั้น 3: ยามื้อเช้า (ปุ่มกินยาทั้งหมดแล้ว) & ยืนยันรายงานเช้า --- */
  renderMorningStep3(body) {
    const dm = getDorm(this.dormId);
    const list = this.getMealStudents('morning');

    body.innerHTML = `
      <div class="space-y-3.5 text-xs">
        <div class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-3">
          <div class="flex items-center justify-between gap-2">
            <div>
              <h3 class="font-display font-bold text-sm text-ink">ยามื้อเช้า (${list.length} คน)</h3>
              <p class="text-muted">กดปุ่มด้านล่างหากรับประทานยาครบทุกคน แล้วแก้ไขเฉพาะคนที่ไม่ครบค่ะ</p>
            </div>
          </div>

          ${list.length ? `
            <button onclick="window.ROLE_DORM.markAllMedsInMeal('morning')" class="w-full h-11 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-display font-bold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition">
              <i data-lucide="check-check" class="w-4 h-4"></i> กินยามื้อเช้าทั้งหมดแล้ว (${list.length} คน)
            </button>
          ` : ''}

          <div class="space-y-2.5">
            ${list.map(st => this.renderMedStudentCard(st, 'morning')).join('') || '<p class="text-center text-muted py-4">ไม่มีนักเรียนที่ต้องรับประทานยามื้อเช้าค่ะ</p>'}
          </div>
        </div>

        <div class="grid grid-cols-3 gap-2">
          <button onclick="window.ROLE_DORM.morningStep=2;window.APP.render();" class="h-12 rounded-2xl bg-white border border-line font-semibold text-ink">← ย้อนกลับ</button>
          <button onclick="window.ROLE_DORM.saveDaily(true)" class="col-span-2 h-12 rounded-2xl text-white font-display font-bold text-sm shadow-sm" style="background:${dm.main};">
            ✓ ยืนยันส่งรายงานเช้า
          </button>
        </div>
      </div>
    `;
  },

  /* ========================================================================
   * ช่วงกลางวัน: เฉพาะยามื้อกลางวัน (ปุ่มกินยาทั้งหมดแล้ว)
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
   * ช่วงเย็นและก่อนนอน (รวมกัน): กีฬาเย็น + ไข้เย็น + ยาเย็น + ยาก่อนนอน + ประเมินแม่บ้าน 3 ช่วงทีเดียว
   * ======================================================================== */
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

  renderEveningBedtimePeriod(slot) {
    const dm = getDorm(this.dormId);
    const editable = this.canEditDate();
    const feverTh = Number(this.app.getCfg().feverThreshold) || 37.5;
    const sportDorm = (this.sportDoc?.entries || []).filter(e => e.dormId === this.dormId && e.sentToDorm && !e.dormConfirmed);
    const presentStudents = this.students.filter(st => (this.draftPub.statuses[st.id] || 'IN_SCHOOL') !== 'AT_HOME');
    const eveningMeds = this.getMealStudents('evening');
    const bedtimeMeds = this.getMealStudents('bedtime');
    const q = this.eveningSearch.trim().toLowerCase();

    slot.innerHTML = `
      <div class="space-y-4 text-xs">
        <!-- 1. รับนักเรียนกีฬาเย็นกลับเข้าหอ -->
        ${sportDorm.length ? `
          <section class="bg-amber-50 border border-amber-200 rounded-3xl p-4 space-y-2.5">
            <div class="flex items-center justify-between gap-2">
              <p class="font-display font-bold text-sm text-amber-950">กีฬาเย็นส่งกลับหอแล้ว (${sportDorm.length} คน)</p>
              <button onclick="window.ROLE_DORM.confirmSportReturn()" class="px-3 py-1.5 rounded-xl bg-amber-600 text-white font-semibold">รับเข้าหอครบ</button>
            </div>
            <p class="text-amber-900">${sportDorm.map(e => `${esc(e.nickname)} (${esc(e.className)})`).join(', ')}</p>
          </section>
        ` : ''}

        <!-- 2. ยามื้อเย็น (แยกปุ่มกินยาทั้งหมดแล้ว) -->
        <section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-3">
          <div class="flex items-center justify-between">
            <h3 class="font-display font-bold text-sm text-ink">ยามื้อเย็น (${eveningMeds.length} คน)</h3>
          </div>
          ${eveningMeds.length ? `
            <button onclick="window.ROLE_DORM.markAllMedsInMeal('evening')" class="w-full h-11 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-display font-bold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition">
              <i data-lucide="check-check" class="w-4 h-4"></i> กินยามื้อเย็นทั้งหมดแล้ว (${eveningMeds.length} คน)
            </button>
          ` : ''}
          <div class="space-y-2.5">
            ${eveningMeds.map(st => this.renderMedStudentCard(st, 'evening')).join('') || '<p class="text-center text-muted py-3">ไม่มียามื้อเย็น</p>'}
          </div>
        </section>

        <!-- 3. ยามื้อก่อนนอน (แยกปุ่มกินยาทั้งหมดแล้ว + ตัวเลือก "รอกินก่อนนอน") -->
        <section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-3">
          <div>
            <h3 class="font-display font-bold text-sm text-ink">ยามื้อก่อนนอน (${bedtimeMeds.length} คน)</h3>
            <p class="text-muted mt-0.5">หากยังไม่ถึงเวลาเข้านอน สามารถเลือกเป็น <b>"รอกินก่อนนอน"</b> ไว้ก่อนได้ค่ะ</p>
          </div>
          ${bedtimeMeds.length ? `
            <button onclick="window.ROLE_DORM.markAllMedsInMeal('bedtime')" class="w-full h-11 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-display font-bold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition">
              <i data-lucide="check-check" class="w-4 h-4"></i> กินยาก่อนนอนทั้งหมดแล้ว (${bedtimeMeds.length} คน)
            </button>
          ` : ''}
          <div class="space-y-2.5">
            ${bedtimeMeds.map(st => this.renderMedStudentCard(st, 'bedtime', true)).join('') || '<p class="text-center text-muted py-3">ไม่มียามื้อก่อนนอน</p>'}
          </div>
        </section>

        <!-- 4. คัดกรองอุณหภูมิช่วงเย็น -->
        <section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-3">
          <h3 class="font-display font-bold text-sm text-ink">วัดอุณหภูมิช่วงเย็น (°C)</h3>
          <div class="relative">
            <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2"></i>
            <input type="text" value="${esc(this.eveningSearch)}" oninput="window.ROLE_DORM.filterEveningTempDom(this.value)" placeholder="ค้นหาชื่อเล่น..." class="w-full h-10 bg-canvas border border-line rounded-xl pl-9 pr-3 text-sm outline-none" />
          </div>
          <div id="dormEveningTempList" class="space-y-2 max-h-72 overflow-y-auto">
            ${presentStudents.map(st => {
              const eT = this.draftPriv.eveningTemps[st.id] || '';
              const isFever = !isNaN(parseFloat(eT)) && parseFloat(eT) >= feverTh;
              const hay = `${st.nickname} ${st.fullNameNoTitle} ${st.className}`.toLowerCase();
              const hide = (q && !hay.includes(q)) ? 'style="display:none;"' : '';
              return `
                <div data-stu-row data-hay="${esc(hay)}" ${hide} class="p-2.5 rounded-2xl ${isFever ? 'bg-rose-50 border border-rose-200' : 'bg-canvas border border-line'} flex items-center justify-between gap-2">
                  <div class="min-w-0">
                    <p class="font-semibold text-ink truncate">${esc(st.nickname)} <span class="text-muted font-normal">${esc(st.className)}</span></p>
                  </div>
                  <input type="number" step="0.1" inputmode="decimal" ${editable ? '' : 'disabled'} value="${esc(eT)}" oninput="window.ROLE_DORM.setStudentField('eTemp','${esc(st.id)}',this.value)" placeholder="36.5" class="w-24 h-9 bg-white border border-line rounded-xl px-2.5 text-right font-bold outline-none ${isFever ? 'text-rose-600' : 'text-ink'}" />
                </div>
              `;
            }).join('')}
          </div>
        </section>

        <!-- 5. ประเมินแม่บ้านทำทีเดียวตอนเย็น (ช่องติ๊กแบ่ง เช้า · กลางวัน · เย็น) + บันทึกท้ายวัน -->
        <section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-3">
          <div>
            <h3 class="font-display font-bold text-sm text-ink">ประเมินความสะอาดแม่บ้าน (สรุปตอนเย็น)</h3>
            <p class="text-muted">ติ๊กประเมินครบทั้ง 3 ช่วงเวลาในหน้าเดียว</p>
          </div>
          ${[['morning','ช่วงเช้า'],['noon','ช่วงกลางวัน'],['evening','ช่วงเย็น']].map(([pk, plbl]) => `
            <div class="flex items-center justify-between gap-2 py-1 border-b border-line/60 last:border-b-0">
              <span class="font-semibold text-ink">${plbl}</span>
              <div class="flex gap-1">
                ${HK_LEVELS.map(lv => `
                  <button onclick="window.ROLE_DORM.setHk('${pk}','${lv}')" class="px-2.5 py-1.5 rounded-xl font-semibold border transition ${this.draftPriv.hk[pk] === lv ? 'text-white border-transparent' : 'bg-canvas text-ink border-line'}" style="${this.draftPriv.hk[pk] === lv ? `background:${dm.main};` : ''}">${lv}</button>
                `).join('')}
              </div>
            </div>
          `).join('')}
          <textarea rows="2" ${editable ? '' : 'disabled'} oninput="window.ROLE_DORM.draftPriv.dailyNote=this.value;window.ROLE_DORM.dirty=true;window.APP.refreshChrome();" placeholder="บันทึกประจำวันของหอนอน (ผู้บริหารเห็นในภาพรวม)..." class="w-full bg-canvas border border-line rounded-2xl p-3 text-sm outline-none">${esc(this.draftPriv.dailyNote)}</textarea>
        </section>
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

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
        <div class="flex items-center gap-2.5 min-w-0">
          ${avatarHTML(st, 'sm')}
          <div class="min-w-0">
            <h3 class="font-display font-bold text-base text-ink truncate">${esc(st.nickname)} · ${esc(st.fullNameNoTitle)}</h3>
            <p class="text-xs text-muted">${esc(st.className)} · รหัส ${esc(st.id)}</p>
          </div>
        </div>
        <button onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3 overflow-y-auto flex-1 text-xs sheet-safe-pb">
        <div>
          <label class="font-bold text-sm text-ink block mb-1">อาการผิดปกติ / ข้อความถึงพยาบาล</label>
          <textarea rows="2" oninput="window.ROLE_DORM.setStudentField('note','${esc(sid)}',this.value)" placeholder="เช่น ไอมีเสมหะ มีแผลถลอกที่เข่า..." class="w-full bg-canvas border border-line rounded-2xl p-3 text-sm outline-none">${esc(curNote)}</textarea>
        </div>
        ${(med.drugAllergy || med.medicalCondition || med.emergencyTel) ? `
          <div class="bg-canvas rounded-2xl p-3 border border-line space-y-1">
            <p class="font-bold text-ink">ข้อมูลสุขภาพสำคัญ</p>
            ${med.drugAllergy ? `<p class="text-rose-700 font-semibold">แพ้ยา: ${esc(med.drugAllergy)}</p>` : ''}
            ${med.medicalCondition ? `<p>โรคประจำตัว: ${esc(med.medicalCondition)}</p>` : ''}
            ${med.emergencyTel ? `<p>เบอร์ฉุกเฉิน: ${esc(med.emergencyTel)}</p>` : ''}
          </div>
        ` : ''}
      </div>
    `, false);
  },

  async confirmSportReturn() {
    const entries = (this.sportDoc?.entries || []).map(e =>
      e.dormId === this.dormId && e.sentToDorm ? { ...e, dormConfirmed: true, dormConfirmedAt: nowHHMM() } : e
    );
    await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries });
    this.app.toast('ยืนยันรับนักเรียนกีฬาเย็นเข้าหอนอนครบแล้วค่ะ', 'success');
  },

  /* ========================================================================
   * แท็บ 2: รับเข้า–ส่งออกหอนอน (ATK 4 โรค + นับวันกลับบ้าน + ของค้างที่หอ)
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
    delete this.draftPriv.pendingItems[sid];
    await this.saveDaily(false);
    this.app.toast('เคลียร์รายการของค้างที่หอเรียบร้อยแล้วค่ะ', 'success');
  },

  openReceiveSheet(sid, daysAway = 0) {
    const st = this.students.find(x => x.id === sid);
    const atkDaysLimit = Number(this.app.getCfg().atkReturnDays) || 7;
    const needAtk = daysAway >= atkDaysLimit;
    this.inOutDraft = {
      sid,
      daysAway,
      needAtk,
      medOk: true,
      cardOk: true,
      bagOk: true,
      atkStatus: needAtk ? 'PENDING' : 'PASS',
      positiveDiseases: []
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
      await addDoc(collection(FB.db, 'pathogenLogs'), {
        date: this.dateISO,
        studentId: st.id,
        studentName: `${st.nickname} · ${st.fullNameNoTitle} (${st.className})`,
        dormId: this.dormId,
        className: st.className || '',
        diseases: [...d.positiveDiseases],
        source: 'ตรวจแรกรับเข้าหอ',
        createdAt: serverTimestamp()
      });
      this.app.closeSheet(true);
      this.app.toast(`บันทึกพบเชื้อ ${d.positiveDiseases.join(' + ')} แจ้งเตือนพยาบาลแล้วค่ะ`, 'error');
      return;
    }
    this.draftPub.statuses[st.id] = 'IN_SCHOOL';
    this.app.closeSheet(true);
    await this.saveDaily(false);
    this.app.toast(`รับ ${st.nickname} กลับเข้าหอนอนเรียบร้อยแล้วค่ะ`, 'success');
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
    this.draftPub.statuses[st.id] = 'AT_HOME';
    const pending = [];
    if (st.hasMed && !d.medHanded) pending.push('ยาประจำตัว');
    if (!d.cardHanded) pending.push('บัตรประจำตัว');
    if (pending.length) {
      this.draftPriv.pendingItems[st.id] = { name: `${st.nickname} · ${st.fullNameNoTitle}`, itemsText: `ค้างคืน${pending.join('และ')}`, note: formatThaiDate(this.dateISO) };
    }
    await this.saveDaily(false);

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
   * แท็บ 3: ภาพรายงานส่ง LINE
   * ======================================================================== */
  renderReportTab(root) {
    const dm = getDorm(this.dormId);
    root.innerHTML = `
      <div class="space-y-4 text-xs">
        <section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-3">
          <div>
            <h2 class="font-display font-bold text-base text-ink">บันทึกภาพรายงานประจำวันส่ง LINE</h2>
            <p class="text-muted">รวมยอดนักเรียน หอ${dm.full} รายชื่อเด็กป่วย/กลับบ้าน และชื่อครูเวรชุดปัจจุบัน</p>
          </div>
          <div class="rounded-2xl border border-line overflow-hidden">${this.buildDormReportCardHTML()}</div>
          <button onclick="window.ROLE_DORM.downloadReportPng()" class="w-full h-12 rounded-2xl bg-emerald-600 text-white font-display font-bold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition">
            <i data-lucide="download" class="w-4 h-4"></i> บันทึกภาพรายงานลงเครื่อง
          </button>
        </section>
      </div>
    `;
  },

  buildDormReportCardHTML() {
    const dm = getDorm(this.dormId);
    const counts = this.computeCounts();
    const cfg = this.app.getCfg();
    const team = resolveActiveDormTeam(this.app.roster, this.dormId, this.dateISO, nowHHMM(), cfg.sundayShiftTime);
    const specialList = this.students.filter(st => {
      const s = this.draftPub.statuses[st.id] || 'IN_SCHOOL';
      const t = parseFloat(this.draftPub.morningTemps[st.id]);
      return s !== 'IN_SCHOOL' || (!isNaN(t) && t >= (Number(cfg.feverThreshold) || 37.5));
    });

    return `
      <div style="font-family:'Google Sans','Sarabun',sans-serif;background:#fff;color:#1E2530;width:100%;box-sizing:border-box;">
        <div style="background:linear-gradient(145deg,${dm.main},${dm.dark});color:#fff;padding:16px 18px;">
          <div style="font-size:11px;opacity:.9;">รายงานยอดประจำวัน · ${esc(cfg.schoolName)}</div>
          <div style="font-family:'Playpen Sans Thai',sans-serif;font-size:19px;font-weight:700;margin-top:4px;">หอ${dm.full}</div>
          <div style="font-size:12px;opacity:.92;">${formatThaiDate(this.dateISO, true)}</div>
        </div>
        <div style="padding:14px 18px;display:flex;flex-direction:column;gap:10px;font-size:12px;">
          <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;text-align:center;">
            <div style="background:#F7F6F2;border-radius:10px;padding:8px 4px;"><b style="font-size:17px;color:${dm.main};">${counts.inSchool}</b><div style="font-size:10px;color:#647082;">อยู่ รร.</div></div>
            <div style="background:#F7F6F2;border-radius:10px;padding:8px 4px;"><b style="font-size:17px;color:#B84343;">${counts.fever}</b><div style="font-size:10px;color:#647082;">มีไข้</div></div>
            <div style="background:#F7F6F2;border-radius:10px;padding:8px 4px;"><b style="font-size:17px;color:#C86A2B;">${counts.sick+counts.hospital}</b><div style="font-size:10px;color:#647082;">พยบ./รพ.</div></div>
            <div style="background:#F7F6F2;border-radius:10px;padding:8px 4px;"><b style="font-size:17px;color:#647082;">${counts.atHome}</b><div style="font-size:10px;color:#647082;">กลับบ้าน</div></div>
          </div>
          ${specialList.length ? `
            <div style="background:#F7F6F2;border-radius:12px;padding:10px 12px;">
              <div style="font-weight:700;margin-bottom:4px;">รายการติดตาม (${specialList.length} คน)</div>
              ${specialList.slice(0, 12).map(st => {
                const s = this.draftPub.statuses[st.id] || 'IN_SCHOOL';
                const t = this.draftPub.morningTemps[st.id];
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
    await exportCardAsPng(this.buildDormReportCardHTML(), `รายงานหอ_${this.dormId}_${this.dateISO}.png`, (m, t) => this.app.toast(m, t));
  }
};
