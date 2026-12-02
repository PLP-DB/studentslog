/**
 * js/role-dorm.js
 * หน้างานจริงของ ครูหอนอน (4 แท็บ: รายวัน · ยาประจำตัว · รับเข้า–ออก · นอนและภาพ)
 */
import { FB } from './firebase-core.js';
import { addDoc, collection, serverTimestamp, where } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import {
  DORMS, ATK_DISEASES, esc, getDorm, todayISO, nowHHMM, addDaysISO, formatThaiDate,
  getWeekId, calcSleepHours, minSleepByAge, avatarHTML, resolveActiveDormTeam,
  exportCardAsPng, updateDailySummaryDorm, updateMonthlyRollupDay, sortStudentsMap
} from './shared-utils.js';

const MEALS = [
  { key: 'morning', label: 'เช้า' },
  { key: 'afternoon', label: 'กลางวัน' },
  { key: 'evening', label: 'เย็น' },
  { key: 'bedtime', label: 'ก่อนนอน' }
];

const MOODS = ['ปกติ', 'อ่อนเพลีย', 'หงุดหงิด', 'มึนงง', 'เศร้าซึม'];
const HK_LEVELS = ['ดีมาก', 'ดี', 'ควรปรับปรุง'];

export const DormRole = {
  app: null,
  dormId: 'chai1',
  dateISO: todayISO(),
  tab: 'daily', // 'daily' | 'meds' | 'inout' | 'sleep'
  meal: 'morning',
  statusFilter: 'all',
  search: '',
  students: [],
  medicalMap: {},
  pubDoc: null,
  privDoc: null,
  sportDoc: null,
  sleepDoc: null,
  infirmaryAlerts: [],
  draftPub: null,
  draftPriv: null,
  dirty: false,
  inOutDraft: null,

  mount(app, dormId) {
    this.app = app;
    this.dormId = dormId || 'chai1';
    this.dateISO = todayISO();
    this.tab = 'daily';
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

    // แจ้งเตือนจากเรือนพยาบาลเฉพาะหอนี้ (รอกลับห้อง/หอ + ดูแลต่อเนื่อง)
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

  ensureDrafts() {
    if (!this.draftPub) this.resetDraftsFromDocs();
  },

  resetDraftsFromDocs() {
    const p = this.pubDoc || {};
    const pr = this.privDoc || {};
    this.draftPub = {
      confirmedMorning: Boolean(p.confirmedMorning),
      confirmedAt: p.confirmedAt || '',
      statuses: { ...(p.statuses || {}) },
      morningTemps: { ...(p.morningTemps || {}) },
      morningMoods: { ...(p.morningMoods || {}) },
      morningNotes: { ...(p.morningNotes || {}) }
    };
    this.draftPriv = {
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
      { id: 'daily', label: 'รายวัน', icon: 'clipboard-check', badge: this.infirmaryAlerts.length },
      { id: 'meds', label: 'ยาประจำตัว', icon: 'pill', badge: 0 },
      { id: 'inout', label: 'รับเข้า–ออก', icon: 'arrow-left-right', badge: pendingCnt },
      { id: 'sleep', label: 'นอนและภาพ', icon: 'moon', badge: 0 }
    ];
  },

  getFixedBarConfig() {
    if (!this.canEditDate()) return null;
    if (this.tab === 'daily' || this.tab === 'meds') {
      const counts = this.computeCounts();
      return {
        dirty: this.dirty,
        sub: this.dirty ? 'มีการเปลี่ยนแปลงที่ยังไม่บันทึก' : `อยู่หอ/มาเรียน ${counts.inSchool} จาก ${counts.total} คน`,
        title: `หอ${getDorm(this.dormId).short} · ${formatThaiDate(this.dateISO)}`,
        btnLabel: this.draftPub?.confirmedMorning ? 'บันทึกอัปเดตหอนอน' : 'ยืนยันส่งรายงานเช้า',
        onClick: 'window.ROLE_DORM.saveDaily(true)'
      };
    }
    return null;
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

  setStudentField(bucket, sid, val) {
    if (!this.canEditDate()) return this.app.toast('ไม่สามารถแก้ไขข้อมูลย้อนหลังเกิน 1 วันได้ กรุณาแจ้งผู้ดูแลระบบปลดล็อกค่ะ', 'error');
    if (bucket === 'status') this.draftPub.statuses[sid] = val;
    else if (bucket === 'mTemp') this.draftPub.morningTemps[sid] = val;
    else if (bucket === 'eTemp') this.draftPriv.eveningTemps[sid] = val;
    else if (bucket === 'mood') this.draftPub.morningMoods[sid] = val;
    else if (bucket === 'note') this.draftPub.morningNotes[sid] = val;
    this.dirty = true;
    this.app.refreshChrome();
  },

  setHk(period, val) {
    if (!this.canEditDate()) return;
    this.draftPriv.hk[period] = this.draftPriv.hk[period] === val ? '' : val;
    this.dirty = true;
    this.app.render();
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

    try {
      await FB.saveDocMerge(['dailyDormPublic', dateKey], {
        date: this.dateISO,
        dormId: this.dormId,
        ...this.draftPub,
        counts
      });

      await FB.saveDocMerge(['dailyDormPrivate', dateKey], {
        date: this.dateISO,
        dormId: this.dormId,
        ...this.draftPriv
      });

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
    if (this.tab === 'daily') this.renderDailyTab(root);
    else if (this.tab === 'meds') this.renderMedsTab(root);
    else if (this.tab === 'inout') this.renderInOutTab(root);
    else this.renderSleepAndPngTab(root);
  },

  renderDailyTab(root) {
    const dm = getDorm(this.dormId);
    const counts = this.computeCounts();
    const editable = this.canEditDate();
    const cfg = this.app.getCfg();
    const feverTh = Number(cfg.feverThreshold) || 37.5;
    const team = resolveActiveDormTeam(this.app.roster, this.dormId, this.dateISO, nowHHMM(), cfg.sundayShiftTime);

    const sportDorm = (this.sportDoc?.entries || []).filter(e => e.dormId === this.dormId && e.sentToDorm && !e.dormConfirmed);

    const q = this.search.trim().toLowerCase();
    const f = this.statusFilter;
    const filtered = this.students.filter(st => {
      const s = this.draftPub.statuses[st.id] || 'IN_SCHOOL';
      const t = parseFloat(this.draftPub.morningTemps[st.id]);
      const isFever = !isNaN(t) && t >= feverTh;
      if (f === 'present' && s !== 'IN_SCHOOL') return false;
      if (f === 'fever' && !isFever) return false;
      if (f === 'sick' && s !== 'INFIRMARY' && s !== 'HOSPITAL') return false;
      if (f === 'home' && s !== 'AT_HOME') return false;
      if (q && !`${st.nickname} ${st.fullName} ${st.className}`.toLowerCase().includes(q)) return false;
      return true;
    });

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

        <!-- การ์ดสรุปหอนอน -->
        <section class="text-white rounded-[26px] p-5 shadow-card space-y-4" style="background:linear-gradient(145deg,${dm.main},${dm.dark});">
          <div class="flex items-start justify-between gap-2">
            <div>
              <span class="inline-flex items-center gap-1.5 text-xs font-semibold bg-white/15 px-2.5 py-1 rounded-full">
                <i data-lucide="home" class="w-3.5 h-3.5"></i> หอ${dm.full}
              </span>
              <h2 class="font-display font-bold text-2xl pt-2 leading-none">${counts.inSchool} <span class="text-sm font-sans font-normal text-white/85">/ ${counts.total} คน อยู่ รร.</span></h2>
              <p class="text-xs text-white/85 mt-1">${this.draftPub.confirmedMorning ? `ยืนยันรอบเช้าแล้ว (${this.draftPub.confirmedAt} น.)` : 'ยังไม่ยืนยันส่งรายงานรอบเช้า'}</p>
            </div>
            <button onclick="window.ROLE_DORM.tab='sleep';window.APP.render();" class="shrink-0 h-9 px-3 rounded-xl bg-white text-ink font-display font-bold text-xs flex items-center gap-1.5 active:scale-95 transition">
              <i data-lucide="image" class="w-3.5 h-3.5" style="color:${dm.main};"></i> ภาพส่ง LINE
            </button>
          </div>

          <div class="grid grid-cols-4 gap-2 text-center">
            <div class="bg-white/15 rounded-2xl py-2"><p class="font-display font-bold text-lg leading-none">${counts.inSchool}</p><p class="text-[10.5px] text-white/85 mt-1">อยู่ รร.</p></div>
            <div class="bg-white/15 rounded-2xl py-2"><p class="font-display font-bold text-lg leading-none">${counts.fever}</p><p class="text-[10.5px] text-white/85 mt-1">ไข้ ≥${feverTh}</p></div>
            <div class="bg-white/15 rounded-2xl py-2"><p class="font-display font-bold text-lg leading-none">${counts.sick + counts.hospital}</p><p class="text-[10.5px] text-white/85 mt-1">พยบ./รพ.</p></div>
            <div class="bg-white/15 rounded-2xl py-2"><p class="font-display font-bold text-lg leading-none">${counts.atHome}</p><p class="text-[10.5px] text-white/85 mt-1">กลับบ้าน</p></div>
          </div>
        </section>

        <!-- แจ้งเตือนจากเรือนพยาบาล (เฉพาะหอนี้) -->
        ${this.infirmaryAlerts.length ? `
          <section class="bg-purple-50/70 border border-purple-200 rounded-3xl p-4 space-y-2 text-xs">
            <p class="font-display font-bold text-sm text-purple-900 flex items-center gap-1.5">
              <i data-lucide="stethoscope" class="w-4 h-4"></i> แจ้งจากเรือนพยาบาล (${this.infirmaryAlerts.length} คน)
            </p>
            ${this.infirmaryAlerts.map(c => `
              <div class="bg-white rounded-2xl p-3 border border-purple-200/70 space-y-1">
                <div class="flex justify-between gap-2">
                  <b class="text-ink">${esc(c.studentNameNoTitle)} (${esc(c.className)})</b>
                  <span class="px-2 py-0.5 rounded-lg bg-purple-100 text-purple-800 font-semibold shrink-0">${esc(c.status)}</span>
                </div>
                ${c.continuousCare ? `<p class="text-rose-700 font-semibold">เฝ้าระวัง: ${esc(c.continuousCare)}</p>` : ''}
              </div>
            `).join('')}
          </section>
        ` : ''}

        <!-- แจ้งรับเด็กกีฬาเย็นกลับเข้าหอ -->
        ${sportDorm.length ? `
          <section class="bg-amber-50 border border-amber-200 rounded-3xl p-4 space-y-2.5 text-xs">
            <div class="flex items-center justify-between gap-2">
              <p class="font-display font-bold text-sm text-amber-950">กีฬาเย็นส่งกลับหอแล้ว (${sportDorm.length} คน)</p>
              <button onclick="window.ROLE_DORM.confirmSportReturn()" class="px-3 py-1.5 rounded-xl bg-amber-600 text-white font-semibold active:scale-95 transition">รับเข้าหอครบ</button>
            </div>
            <p class="text-amber-900">${sportDorm.map(e => `${esc(e.nickname)} (${esc(e.className)})`).join(', ')}</p>
          </section>
        ` : ''}

        ${!this.students.length ? `
          <div class="bg-white rounded-3xl border border-dashed border-slate-300 p-8 text-center text-xs text-muted space-y-1">
            <p class="font-bold text-sm text-ink">ยังไม่มีรายชื่อนักเรียนในหอ${dm.short}</p>
            <p>ให้ผู้ดูแลระบบกดซิงก์รายชื่อจาก StudentData ในแท็บ "บุคลากร/ซิงก์" ก่อนนะคะ</p>
          </div>
        ` : `
          <!-- ค้นหาและตัวกรอง -->
          <div class="space-y-2">
            <div class="relative">
              <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2"></i>
              <input type="text" value="${esc(this.search)}" oninput="window.ROLE_DORM.search=this.value;window.APP.render();" placeholder="ค้นหาชื่อเล่น ชื่อจริง หรือห้องเรียน..." class="w-full h-11 bg-white border border-line rounded-2xl pl-10 pr-4 text-sm outline-none" />
            </div>
            <div class="flex gap-1.5 overflow-x-auto no-scrollbar text-xs">
              ${[['all','ทั้งหมด',counts.total],['present','อยู่ รร.',counts.inSchool],['fever',`ไข้ ≥${feverTh}`,counts.fever],['sick','พยบ./รพ.',counts.sick+counts.hospital],['home','กลับบ้าน',counts.atHome]].map(([k,lbl,n]) => `
                <button onclick="window.ROLE_DORM.statusFilter='${k}';window.APP.render();" class="shrink-0 px-3 py-1.5 rounded-xl font-semibold border transition" style="${f === k ? `background:${dm.main};color:#fff;border-color:transparent;` : 'background:#fff;color:#1E2530;border-color:#E6E3DC;'}">${lbl} (${n})</button>
              `).join('')}
            </div>
          </div>

          <!-- รายชื่อนักเรียน -->
          <section class="space-y-2.5">
            ${filtered.map(st => {
              const s = this.draftPub.statuses[st.id] || 'IN_SCHOOL';
              const mT = this.draftPub.morningTemps[st.id] || '';
              const eT = this.draftPriv.eveningTemps[st.id] || '';
              const mood = this.draftPub.morningMoods[st.id] || 'ปกติ';
              const note = this.draftPub.morningNotes[st.id] || '';
              const isFever = (!isNaN(parseFloat(mT)) && parseFloat(mT) >= feverTh) || (!isNaN(parseFloat(eT)) && parseFloat(eT) >= feverTh);
              const badge = s === 'AT_HOME' ? ['กลับบ้าน','bg-canvas text-muted'] : s === 'HOSPITAL' ? ['ส่งต่อ รพ.','bg-purple-100 text-purple-800'] : s === 'INFIRMARY' ? ['เรือนพยบ.','bg-amber-100 text-amber-800'] : ['อยู่ รร.','bg-emerald-50 text-emerald-700'];

              return `
                <div class="bg-white rounded-3xl border ${isFever ? 'border-rose-300 bg-rose-50/15' : 'border-line'} p-3.5 shadow-card space-y-2.5">
                  <div class="flex items-center justify-between gap-2">
                    <div class="flex items-center gap-2.5 min-w-0">
                      ${avatarHTML(st, 'sm', isFever)}
                      <div class="min-w-0">
                        <p class="font-semibold text-sm text-ink truncate">${esc(st.nickname)} <span class="font-normal text-xs text-muted">${esc(st.fullNameNoTitle)}</span></p>
                        <div class="flex items-center gap-1.5 text-xs text-muted">
                          <span>${esc(st.className)}</span>
                          ${st.hasMed ? '<span class="px-1.5 py-0.2 rounded bg-sky-50 text-sky-700 text-[10.5px] font-semibold">มียา</span>' : ''}
                          ${st.foodAllergy ? `<span class="px-1.5 py-0.2 rounded bg-rose-50 text-rose-700 text-[10.5px] font-semibold">แพ้: ${esc(st.foodAllergy)}</span>` : ''}
                        </div>
                      </div>
                    </div>
                    <button onclick="window.ROLE_DORM.openStudentDetailSheet('${esc(st.id)}')" class="shrink-0 px-2.5 py-1 rounded-xl text-xs font-semibold ${badge[1]} active:scale-95 transition">${badge[0]} ▾</button>
                  </div>

                  ${s !== 'AT_HOME' ? `
                    <div class="grid grid-cols-3 gap-1.5 text-xs">
                      <div class="bg-canvas rounded-xl px-2.5 py-1.5 border border-line">
                        <label class="text-[10px] text-muted block">ไข้เช้า (°C)</label>
                        <input type="number" step="0.1" inputmode="decimal" ${editable ? '' : 'disabled'} value="${esc(mT)}" oninput="window.ROLE_DORM.setStudentField('mTemp','${esc(st.id)}',this.value)" placeholder="36.5" class="w-full font-bold bg-transparent outline-none ${parseFloat(mT)>=feverTh?'text-rose-600':'text-ink'}" />
                      </div>
                      <div class="bg-canvas rounded-xl px-2.5 py-1.5 border border-line">
                        <label class="text-[10px] text-muted block">ไข้เย็น (°C)</label>
                        <input type="number" step="0.1" inputmode="decimal" ${editable ? '' : 'disabled'} value="${esc(eT)}" oninput="window.ROLE_DORM.setStudentField('eTemp','${esc(st.id)}',this.value)" placeholder="36.5" class="w-full font-bold bg-transparent outline-none ${parseFloat(eT)>=feverTh?'text-rose-600':'text-ink'}" />
                      </div>
                      <div class="bg-canvas rounded-xl px-2 py-1.5 border border-line">
                        <label class="text-[10px] text-muted block">อารมณ์เช้า</label>
                        <select ${editable ? '' : 'disabled'} onchange="window.ROLE_DORM.setStudentField('mood','${esc(st.id)}',this.value)" class="w-full font-semibold bg-transparent outline-none text-ink">
                          ${MOODS.map(m => `<option value="${m}" ${mood === m ? 'selected' : ''}>${m}</option>`).join('')}
                        </select>
                      </div>
                    </div>
                    ${note ? `<p class="text-xs text-amber-900 bg-amber-50/70 rounded-xl px-3 py-1.5 border border-amber-200">อาการ/หมายเหตุ: ${esc(note)}</p>` : ''}
                  ` : ''}
                </div>
              `;
            }).join('')}
          </section>

          <!-- ประเมินแม่บ้าน 3 ช่วง + บันทึกท้ายวัน -->
          <section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-3 text-xs">
            <h3 class="font-display font-bold text-sm text-ink">ประเมินแม่บ้านและบันทึกท้ายวัน</h3>
            ${[['morning','ช่วงเช้า'],['noon','ช่วงกลางวัน'],['evening','ช่วงเย็น']].map(([pk, plbl]) => `
              <div class="flex items-center justify-between gap-2">
                <span class="font-semibold text-muted">${plbl}</span>
                <div class="flex gap-1">
                  ${HK_LEVELS.map(lv => `
                    <button onclick="window.ROLE_DORM.setHk('${pk}','${lv}')" class="px-2.5 py-1 rounded-xl font-semibold border ${this.draftPriv.hk[pk] === lv ? 'text-white border-transparent' : 'bg-canvas text-ink border-line'}" style="${this.draftPriv.hk[pk] === lv ? `background:${dm.main};` : ''}">${lv}</button>
                  `).join('')}
                </div>
              </div>
            `).join('')}
            <textarea rows="2" ${editable ? '' : 'disabled'} oninput="window.ROLE_DORM.draftPriv.dailyNote=this.value;window.ROLE_DORM.dirty=true;window.APP.refreshChrome();" placeholder="บันทึกประจำวันของหอนอน (ผู้บริหารเห็นในภาพรวม)..." class="w-full bg-canvas border border-line rounded-2xl p-3 text-sm outline-none">${esc(this.draftPriv.dailyNote)}</textarea>
          </section>
        `}
      </div>
    `;
  },

  openStudentDetailSheet(sid) {
    const st = this.students.find(x => x.id === sid);
    if (!st) return;
    const med = this.medicalMap[sid] || {};
    const curS = this.draftPub.statuses[sid] || 'IN_SCHOOL';
    const curNote = this.draftPub.morningNotes[sid] || '';
    const dm = getDorm(this.dormId);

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

      <div class="p-4 space-y-3.5 overflow-y-auto flex-1 text-xs sheet-safe-pb">
        <div class="space-y-1.5">
          <p class="font-bold text-sm text-ink">สถานะวันนี้</p>
          <div class="grid grid-cols-2 gap-2">
            ${[['IN_SCHOOL','อยู่หอ / มาเรียน'],['INFIRMARY','พักเรือนพยาบาล'],['HOSPITAL','ส่งต่อ รพ.'],['AT_HOME','กลับบ้าน']].map(([k, lbl]) => `
              <button onclick="window.ROLE_DORM.setStudentField('status','${esc(sid)}','${k}');window.APP.closeSheet(true);window.APP.render();" class="h-11 rounded-2xl font-semibold border transition ${curS === k ? 'text-white border-transparent' : 'bg-canvas text-ink border-line'}" style="${curS === k ? `background:${dm.main};` : ''}">${lbl}</button>
            `).join('')}
          </div>
        </div>

        <div class="space-y-1.5">
          <label class="font-bold text-sm text-ink block">อาการผิดปกติ / ข้อความถึงพยาบาล</label>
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
   * แท็บ 2: ยาประจำตัว 4 มื้อ + PRN (จาก studentMedical/{dormId})
   * ======================================================================== */
  renderMedsTab(root) {
    const dm = getDorm(this.dormId);
    const meal = this.meal;
    const list = this.students.filter(st => {
      if ((this.draftPub.statuses[st.id] || 'IN_SCHOOL') === 'AT_HOME') return false;
      const meds = this.medicalMap[st.id]?.activeMeds || [];
      return meds.some(m => m.doses && (m.doses[meal] || m.doses.prn));
    });

    root.innerHTML = `
      <div class="space-y-4">
        <div class="bg-white p-1.5 rounded-2xl border border-line grid grid-cols-4 gap-1 shadow-2xs text-xs">
          ${MEALS.map(m => `
            <button onclick="window.ROLE_DORM.meal='${m.key}';window.APP.render();" class="py-2 rounded-xl font-semibold transition" style="${meal === m.key ? `background:${dm.main};color:#fff;` : 'color:#647082;'}">${m.label}</button>
          `).join('')}
        </div>

        <section class="space-y-2.5">
          ${list.map(st => {
            const meds = (this.medicalMap[st.id]?.activeMeds || []).filter(m => m.doses && m.doses[meal]);
            const prns = (this.medicalMap[st.id]?.activeMeds || []).filter(m => m.doses && m.doses.prn);
            const curStatus = this.draftPriv.medLogs?.[meal]?.[st.id] || '';

            return `
              <div class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-2.5 text-xs">
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-2.5 min-w-0">
                    ${avatarHTML(st, 'sm')}
                    <div class="min-w-0">
                      <p class="font-semibold text-sm text-ink truncate">${esc(st.nickname)} · ${esc(st.fullNameNoTitle)}</p>
                      <p class="text-muted">${esc(st.className)}</p>
                    </div>
                  </div>
                  ${curStatus ? `<span class="px-2.5 py-1 rounded-xl font-semibold shrink-0 ${curStatus==='กินแล้ว'?'bg-emerald-50 text-emerald-700':'bg-rose-100 text-rose-800'}">${esc(curStatus)}</span>` : ''}
                </div>

                <div class="bg-canvas rounded-2xl p-2.5 space-y-1 border border-line/80">
                  ${meds.map(m => `<p class="text-ink">• <b>${esc(m.name)}</b>: ${esc(m.doses[meal])} <span class="text-muted">(${esc(m.timingLabel)})</span></p>`).join('') || '<p class="text-muted">ไม่มียามื้อนี้ (มีเฉพาะยา PRN)</p>'}
                  ${prns.map(m => `<p class="text-purple-800 pt-1 border-t border-line/60">PRN · <b>${esc(m.name)}</b>: ${esc(m.doses.prn)}</p>`).join('')}
                </div>

                <div class="grid grid-cols-3 gap-1.5">
                  ${['กินแล้ว', 'ไม่ครบ', 'ไม่กิน'].map(stLbl => `
                    <button onclick="window.ROLE_DORM.markMed('${esc(st.id)}','${stLbl}')" class="h-9 rounded-xl font-semibold border transition ${curStatus === stLbl ? (stLbl==='กินแล้ว'?'bg-emerald-600 text-white border-transparent':'bg-rose-600 text-white border-transparent') : 'bg-canvas text-ink border-line'}">${stLbl}</button>
                  `).join('')}
                </div>
              </div>
            `;
          }).join('') || '<div class="bg-white rounded-3xl border border-line p-8 text-center text-xs text-muted">ไม่มีนักเรียนที่ต้องรับประทานยาในมื้อนี้ค่ะ</div>'}
        </section>
      </div>
    `;
  },

  markMed(sid, status) {
    if (!this.canEditDate()) return;
    if (!this.draftPriv.medLogs[this.meal]) this.draftPriv.medLogs[this.meal] = {};
    this.draftPriv.medLogs[this.meal][sid] = status;
    this.dirty = true;
    this.app.render();
  },

  /* ========================================================================
   * แท็บ 3: รับเข้า–ส่งออกหอนอน (ATK 4 โรค + 2 ปุ่มส่งมอบยา/บัตร + ของค้างที่หอ)
   * ======================================================================== */
  renderInOutTab(root) {
    const dm = getDorm(this.dormId);
    const pendingEntries = Object.entries(this.draftPriv.pendingItems || {});
    const atHomeList = this.students.filter(st => (this.draftPub.statuses[st.id] || 'IN_SCHOOL') === 'AT_HOME');
    const inDormList = this.students.filter(st => (this.draftPub.statuses[st.id] || 'IN_SCHOOL') !== 'AT_HOME');

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        <!-- ของค้างที่หอ (ยา / บัตรที่ยังไม่ได้ส่งมอบ) -->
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

        <!-- รับนักเรียนกลับเข้าหอนอน -->
        <section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-2.5">
          <h3 class="font-display font-bold text-sm text-ink">รับกลับเข้าหอนอน (อยู่บ้าน ${atHomeList.length} คน)</h3>
          ${atHomeList.map(st => `
            <div class="p-3 rounded-2xl bg-canvas border border-line flex items-center justify-between gap-2">
              <div class="flex items-center gap-2.5 min-w-0">
                ${avatarHTML(st, 'sm')}
                <div class="min-w-0">
                  <p class="font-semibold text-sm text-ink truncate">${esc(st.nickname)} · ${esc(st.fullNameNoTitle)}</p>
                  <p class="text-muted">${esc(st.className)}</p>
                </div>
              </div>
              <button onclick="window.ROLE_DORM.openReceiveSheet('${esc(st.id)}')" class="shrink-0 px-3 py-1.5 rounded-xl text-white font-semibold" style="background:${dm.main};">รับเข้าหอ</button>
            </div>
          `).join('') || '<p class="text-center text-muted py-4">ไม่มีนักเรียนกลับบ้านในวันนี้ค่ะ</p>'}
        </section>

        <!-- ส่งนักเรียนกลับบ้าน -->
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

  openReceiveSheet(sid) {
    const st = this.students.find(x => x.id === sid);
    this.inOutDraft = { sid, medOk: true, cardOk: true, bagOk: true, atkStatus: 'PASS', positiveDiseases: [] };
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
        <div class="grid grid-cols-3 gap-2">
          ${[['medOk','ยาครบ'],['cardOk','บัตรครบ'],['bagOk','ของใช้ครบ']].map(([k, lbl]) => `
            <button onclick="window.ROLE_DORM.inOutDraft.${k}=!window.ROLE_DORM.inOutDraft.${k};window.ROLE_DORM.renderReceiveSheet(window.ROLE_DORM.students.find(x=>x.id==='${esc(st.id)}'));" class="h-11 rounded-2xl font-semibold border ${d[k] ? 'bg-emerald-50 border-emerald-500 text-emerald-800' : 'bg-canvas border-line text-muted'}">${d[k] ? '✓ ' : ''}${lbl}</button>
          `).join('')}
        </div>
        <div class="space-y-1.5">
          <p class="font-bold text-sm text-ink">ผลตรวจ ATK (กรณีหยุดตั้งแต่ ${this.app.getCfg().atkReturnDays || 7} วัน)</p>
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
   * แท็บ 4: เวลานอนรายสัปดาห์ & บันทึกภาพรายงานส่ง LINE
   * ======================================================================== */
  renderSleepAndPngTab(root) {
    const dm = getDorm(this.dormId);
    const cfg = this.app.getCfg();
    const weekId = getWeekId(this.dateISO);
    const entries = this.sleepDoc?.entries || {};

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        <!-- บันทึกภาพรายงานประจำวันส่ง LINE -->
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

        <!-- บันทึกเวลานอนรายสัปดาห์ -->
        <section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-3">
          <div class="flex items-center justify-between gap-2">
            <div>
              <h3 class="font-display font-bold text-sm text-ink">เวลานอนประจำสัปดาห์ (เริ่ม ${formatThaiDate(weekId)})</h3>
              <p class="text-muted">เกณฑ์วันเรียน ${cfg.weekdayBed}–${cfg.weekdayWake} น.</p>
            </div>
            <button onclick="window.ROLE_DORM.batchFillSleep()" class="shrink-0 px-3 py-1.5 rounded-xl text-white font-semibold" style="background:${dm.main};">กรอกเวลามาตรฐานทุกคน</button>
          </div>
          <div class="space-y-2 max-h-72 overflow-y-auto">
            ${this.students.map(st => {
              const e = entries[st.id] || { bed: cfg.weekdayBed, wake: cfg.weekdayWake };
              const hrs = calcSleepHours(e.bed, e.wake);
              const low = hrs !== null && hrs < minSleepByAge(st.age);
              return `
                <div class="p-2.5 rounded-2xl ${low ? 'bg-purple-50 border border-purple-200' : 'bg-canvas border border-line'} flex items-center justify-between gap-2">
                  <div class="min-w-0">
                    <p class="font-semibold text-ink truncate">${esc(st.nickname)} <span class="text-muted font-normal">${esc(st.className)}</span></p>
                    <p class="text-[11px] ${low ? 'text-purple-800 font-bold' : 'text-muted'}">${hrs ?? '-'} ชม./คืน ${low ? '(ควรนอนเพิ่ม)' : ''}</p>
                  </div>
                  <div class="flex items-center gap-1 shrink-0">
                    <input type="time" value="${e.bed}" onchange="window.ROLE_DORM.saveOneSleep('${esc(st.id)}',this.value,'${e.wake}')" class="h-8 bg-white border border-line rounded-lg px-1.5 outline-none" />
                    <input type="time" value="${e.wake}" onchange="window.ROLE_DORM.saveOneSleep('${esc(st.id)}','${e.bed}',this.value)" class="h-8 bg-white border border-line rounded-lg px-1.5 outline-none" />
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </section>
      </div>
    `;
  },

  async batchFillSleep() {
    const cfg = this.app.getCfg();
    const weekId = getWeekId(this.dateISO);
    const entries = {};
    this.students.forEach(st => { entries[st.id] = { bed: cfg.weekdayBed, wake: cfg.weekdayWake, hours: calcSleepHours(cfg.weekdayBed, cfg.weekdayWake) }; });
    await FB.saveDocMerge(['sleepLogs', `${weekId}_${this.dormId}`], { weekId, dormId: this.dormId, entries });
    this.app.toast('บันทึกเวลานอนมาตรฐานทุกคนเรียบร้อยแล้วค่ะ', 'success');
  },

  async saveOneSleep(sid, bed, wake) {
    const weekId = getWeekId(this.dateISO);
    await FB.saveDocMerge(['sleepLogs', `${weekId}_${this.dormId}`], {
      weekId, dormId: this.dormId,
      entries: { [sid]: { bed, wake, hours: calcSleepHours(bed, wake) } }
    });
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
