/**
 * js/role-homeroom.js (v4.9.14 — Thai Waterlily Native UI)
 * หน้างานจริงของ ครูประจำชั้น (3 แท็บ: ห้องเรียน · ยาและพยบ. · ส่งกลับ)
 * - Midnight Auto-Lock: ล็อกแก้ไขย้อนหลังอัตโนมัติเมื่อ dateISO < todayISO() (ยกเว้น Admin / ปลดล็อก)
 * - ปฏิทิน พ.ศ. สไตล์ Samsung Health + Skeleton Shimmer ตอนเปลี่ยนวัน
 * - รับกลับก่อนเวลา: ปุ่ม .plp-btn-checkall "✓ ปกติทั้งหมด", Custom Time Picker, Smooth Expand (.plp-collapse),
 *   Auto-Dirty Guard, Button Lock + Inline Validation
 * - Student Name Rule 3 รูปแบบ (card / dropdown / line) + เชื่อมสถานะเรือนพยาบาลด้วย normalizeCaseStatus()
 */
import { FB } from './firebase-core.js?v=4.9.14';
import { where } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import {
  DORMS, DEFAULT_SYMPTOMS, esc, todayISO, nowHHMM, addDaysISO, formatThaiDate, formatThaiDateBE,
  avatarHTML, dormTagHTML, updateDailySummaryDay, sortStudentsMap,
  showUndoToast, THAI_WEEKDAYS_SHORT, getWeekDatesISO, isWeekendISO, getHolidayLabel, weekSwipeAttrs,
  normalizeCaseStatus, parseKnownMultiSelect, isDateLocked, renderReadOnlyBannerHTML,
  formatStudentLabel, formatStudentNameHTML, getAutoReportPeriodLabel,
  openThaiDatePicker, openThaiTimePicker, renderSkeletonListHTML
} from './shared-utils.js?v=4.9.14';

const GUARDIAN_TYPES = ['บิดา', 'มารดา', 'ปู่/ย่า/ตา/ยาย', 'พี่น้อง', 'รับจ้างรับ-ส่ง', 'อื่นๆ'];
const EARLY_REASONS = ['ธุระส่วนตัว', 'ป่วย/พบแพทย์', 'อื่นๆ'];
const CLOSED_CLINIC_STATUSES = ['ครูรับกลับแล้ว', 'ผู้ปกครองรับกลับแล้ว', 'รับกลับห้อง/หอแล้ว', 'เสร็จสิ้น'];

export const HomeroomRole = {
  app: null,
  className: 'ป.6/1',
  dateISO: todayISO(),
  tab: 'room',
  roomFilter: 'all',
  search: '',
  allBuckets: {},
  _studentsLoaded: false,
  _loadingDaily: false,
  dormPubMap: {},
  dormStatusMap: {},
  gateDoc: null,
  clinicAlerts: [],
  earlyDraft: null,
  dailyUnsubs: [],

  mount(app, className) {
    this.app = app;
    this.className = className || 'ป.6/1';
    this.dateISO = todayISO();
    this.tab = 'room';
    this.roomFilter = 'all';
    this.search = '';
    this.loadStaticStudents();
    this.subscribeDaily();
  },

  isReadOnly() {
    return isDateLocked(this.dateISO, this.app, 'homeroom');
  },

  clearDailyListeners() {
    this.dailyUnsubs.forEach(fn => { try { fn(); } catch (_) {} });
    this.dailyUnsubs = [];
  },

  async loadStaticStudents() {
    if (this._studentsLoaded && Object.keys(this.allBuckets).length) return;
    const syncVer = this.app.syncMeta?.lastStudentSyncIso || '';
    await Promise.all(['chai1','chai2','chai3','chai4','ying1','ying2','day','homeschool'].map(async bKey => {
      try {
        const data = await FB.getStudentsBucketCached(bKey, syncVer);
        this.allBuckets[bKey] = sortStudentsMap(data?.items);
      } catch (_) {}
    }));
    this._studentsLoaded = true;
    this.app.render();
  },

  subscribeDaily() {
    this.clearDailyListeners();
    this._loadingDaily = true;
    this.gateDoc = null;
    this.clinicAlerts = [];
    this.app.render();

    const addDaily = (unsub) => {
      if (typeof unsub === 'function') {
        this.dailyUnsubs.push(unsub);
        this.app.addRoleUnsub(unsub);
      }
    };

    DORMS.forEach(dm => {
      addDaily(FB.watchDoc(['dailyDormPublic', `${this.dateISO}_${dm.id}`], (data) => {
        this.dormPubMap[dm.id] = data || {};
        this.app.render();
      }));
      addDaily(FB.watchDoc(['dormCurrentStatus', dm.id], (data) => {
        this.dormStatusMap[dm.id] = data || {};
        this.app.render();
      }));
    });

    addDaily(FB.watchDoc(['dailyGate', this.dateISO], (data) => {
      this.gateDoc = data || { records: {} };
      this._loadingDaily = false;
      this.app.render();
    }));

    addDaily(FB.watchCollection('infirmaryCases', [where('date', '==', this.dateISO)], (rows) => {
      this.clinicAlerts = (rows || [])
        .filter(c => (!c.date || c.date === this.dateISO) && (c.className || '').trim() === this.className.trim())
        .map(c => ({ ...c, status: normalizeCaseStatus(c.status) }));
      this._loadingDaily = false;
      this.app.render();
    }));
  },

  changeDate(delta) {
    this.pickDate(addDaysISO(this.dateISO, delta));
  },

  pickDate(newISO) {
    if (!newISO || newISO === this.dateISO) return;
    this.dateISO = newISO;
    this.subscribeDaily();
  },

  openCalendarPicker() {
    openThaiDatePicker({
      value: this.dateISO,
      title: `เลือกวันที่ · ห้อง ${this.className}`,
      onSelect: (iso) => this.pickDate(iso)
    });
  },

  openEarlyTimePicker() {
    if (!this.earlyDraft) return;
    openThaiTimePicker({
      value: this.earlyDraft.timeVal || nowHHMM(),
      title: 'เวลารับนักเรียนกลับก่อนเวลา',
      presets: ['ตอนนี้', '11:30', '13:00', '14:30', '15:00'],
      onSelect: (hhmm) => {
        this.earlyDraft.timeVal = hhmm;
        const lbl = document.getElementById('hrEarlyTimeValLbl');
        if (lbl) lbl.textContent = `${hhmm} น.`;
        this.app.sheetDirty = true;
      }
    });
  },

  getMyStudents() {
    const all = Object.values(this.allBuckets).flat();
    return all.filter(st => (st.className || '').trim() === this.className.trim());
  },

  getActiveClinicMap() {
    const map = {};
    this.clinicAlerts.forEach(c => {
      const st = normalizeCaseStatus(c.status);
      if (!CLOSED_CLINIC_STATUSES.includes(st) && c.studentId) map[c.studentId] = c;
    });
    return map;
  },

  getTheme() {
    return { main: '#203A3C', dark: '#152729', soft: '#E6F1F4', border: '#C3DCE2', title: `ครูประจำชั้น ${this.className}`, icon: 'book-open' };
  },

  getNavItems() {
    const activeCnt = Object.keys(this.getActiveClinicMap()).length;
    const recs = this.gateDoc?.records || {};
    const dayInClass = this.getMyStudents().filter(st =>
      st.studentType === 'ไป-กลับ' && ['PRESENT', 'LATE'].includes(recs[st.id]?.status) && !recs[st.id]?.earlyLeave && !recs[st.id]?.dismissed
    ).length;

    return [
      { id: 'room', label: 'ห้องเรียน', icon: 'users', badge: 0 },
      { id: 'meds_clinic', label: 'ยาและพยบ.', icon: 'pill', badge: activeCnt },
      { id: 'dismiss', label: 'ส่งกลับ', icon: 'log-out', badge: dayInClass }
    ];
  },

  getFixedBarConfig() { return null; },

  filterDomList(qVal) {
    this.search = qVal;
    const q = qVal.trim().toLowerCase();
    document.querySelectorAll('[data-hr-row]').forEach(el => {
      const hay = el.getAttribute('data-hay') || '';
      el.style.display = (!q || hay.includes(q)) ? '' : 'none';
    });
  },

  renderWeeklyStripHTML() {
    const days = getWeekDatesISO(this.dateISO);
    const today = todayISO();

    return `
      <section ${weekSwipeAttrs('window.ROLE_HOMEROOM')} class="soft-card px-2.5 py-2 flex items-center gap-1 select-none">
        <div class="grid grid-cols-7 gap-0.5 flex-1 text-center">
          ${days.map((iso, i) => {
            const isSel = iso === this.dateISO;
            const isToday = iso === today;
            const dayNum = Number(iso.slice(8, 10));
            return `
              <button type="button" onclick="window.ROLE_HOMEROOM.pickDate('${iso}')" class="flex flex-col items-center gap-0.5 py-1.5 rounded-2xl transition ${isSel ? 'bg-[#EBF1F6]' : 'hover:bg-[#F2F7FD]'}">
                <span class="text-[10px] font-semibold ${isSel ? 'text-ink' : 'text-muted'}">${THAI_WEEKDAYS_SHORT[i]}</span>
                <div class="w-8 h-6 flex items-center justify-center">
                  <span class="text-[12px] font-bold tnums leading-none ${isSel ? 'text-ink' : isToday ? 'text-[#3F8897]' : 'text-ink/85'}">${dayNum}</span>
                </div>
              </button>
            `;
          }).join('')}
        </div>

        <div class="relative shrink-0 pl-1 border-l border-line/70">
          <button type="button" onclick="window.ROLE_HOMEROOM.openCalendarPicker()" class="w-9 h-11 rounded-2xl bg-[#EBF1F6] text-ink/80 flex items-center justify-center active:scale-95 transition" title="เลือกวันที่ (${formatThaiDateBE(this.dateISO)})">
            <i data-lucide="calendar" class="w-4 h-4"></i>
          </button>
        </div>
      </section>
    `;
  },

  render(root) {
    const myStudents = this.getMyStudents();
    const dayList = myStudents.filter(s => s.studentType === 'ไป-กลับ');
    const boarderList = myStudents.filter(s => s.studentType === 'ประจำ');
    const homeList = myStudents.filter(s => s.studentType === 'เรียนตามบ้าน');

    const locked = this.isReadOnly();
    const isWknd = isWeekendISO(this.dateISO);
    const holLabel = getHolidayLabel(this.dateISO, this.app.getCfg().holidays || []);

    root.innerHTML = `
      <div class="space-y-4">
        ${this.renderWeeklyStripHTML()}
        ${locked ? renderReadOnlyBannerHTML(this.dateISO) : ''}
        ${isWknd ? `
          <div class="soft-card plp-elevated p-3.5 bg-rose-50 text-rose-900 flex items-center gap-2.5 text-xs">
            <i data-lucide="lock" class="w-4 h-4 text-rose-600 shrink-0"></i>
            <div><p class="font-bold">วันหยุดเสาร์–อาทิตย์</p><p class="text-[11px] text-rose-800">ปิดการบันทึกเช็คชื่อและรับกลับก่อนเวลาในวันเสาร์–อาทิตย์ค่ะ</p></div>
          </div>
        ` : holLabel ? `
          <div class="soft-card plp-elevated p-3.5 bg-amber-50 text-amber-950 flex items-center gap-2.5 text-xs">
            <i data-lucide="calendar-off" class="w-4 h-4 text-amber-600 shrink-0"></i>
            <div><p class="font-bold">แจ้งเตือนวันหยุด: ${esc(holLabel)}</p><p class="text-[11px] text-amber-800">วันนี้ตรงกับวันหยุดโรงเรียน/ราชการในปฏิทินระบบ</p></div>
          </div>
        ` : ''}
        <div id="hrTabMount"></div>
      </div>
    `;
    const mount = document.getElementById('hrTabMount');
    if (this._loadingDaily) {
      mount.innerHTML = renderSkeletonListHTML(3);
      return;
    }
    if (this.tab === 'room') this.renderRoomTab(mount, myStudents, dayList, boarderList, homeList);
    else if (this.tab === 'meds_clinic') this.renderMedsClinicTab(mount, dayList);
    else this.renderDismissTab(mount, dayList);
  },

  /* ========================================================================
   * แท็บ 1: ห้องเรียน
   * ======================================================================== */
  renderRoomTab(root, myStudents, dayList, boarderList, homeList) {
    const canAct = !this.isReadOnly() && !isWeekendISO(this.dateISO);
    const recs = this.gateDoc?.records || {};
    const clinicMap = this.getActiveClinicMap();
    const activeCases = Object.values(clinicMap);
    const feverTh = Number(this.app.getCfg().feverThreshold) || 37.5;
    const symMaster = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;

    const dayPresent = dayList.filter(st => ['PRESENT','LATE'].includes(recs[st.id]?.status)).length;
    const boarderPresent = boarderList.filter(st => (this.dormPubMap[st.dormId]?.statuses?.[st.id] || 'IN_SCHOOL') === 'IN_SCHOOL').length;
    const pendingGate = dayList.filter(st => !recs[st.id]?.status);
    const q = this.search.trim().toLowerCase();

    const filteredAll = myStudents.filter(st => {
      if (this.roomFilter === 'day') return st.studentType === 'ไป-กลับ';
      if (this.roomFilter === 'boarder') return st.studentType === 'ประจำ';
      if (this.roomFilter === 'alert') {
        const pub = this.dormPubMap[st.dormId] || {};
        const temp = parseFloat(pub.morningTemps?.[st.id]);
        const isFever = pub.confirmedMorning && !isNaN(temp) && temp >= feverTh;
        const r = recs[st.id] || {};
        return Boolean(clinicMap[st.id] || isFever || (r.bodyOk === false) || r.status === 'LATE');
      }
      return true;
    });

    root.innerHTML = `
      <div class="space-y-4 text-xs plp-fade-enter">
        <section class="rounded-[24px] p-5 plp-elevated space-y-3 text-[#203A3C]" style="background:#CDE59F;">
          <div class="flex items-center justify-between gap-2">
            <span class="inline-block px-2.5 py-0.5 rounded-full bg-white/75 text-[11px] font-bold tnums">ห้อง ${esc(this.className)} · ${formatThaiDate(this.dateISO, true)}</span>
            <button type="button" onclick="window.ROLE_HOMEROOM.copyClassCheckSummary()" class="h-8 px-3 rounded-full bg-[#203A3C] text-white font-bold text-[11px] flex items-center gap-1 active:scale-95 transition">
              <i data-lucide="copy" class="w-3 h-3"></i> ส่ง LINE
            </button>
          </div>
          <h2 class="font-hero font-bold text-2xl leading-none tnums">${dayPresent + boarderPresent}<span class="text-sm font-sans font-semibold text-[#203A3C]/75"> / ${dayList.length + boarderList.length} คน มาเรียน</span></h2>
          <div class="grid grid-cols-3 gap-2 text-center">
            <div class="bg-white/65 rounded-2xl py-2"><p class="font-bold text-base leading-none tnums">${dayPresent}/${dayList.length}</p><p class="text-[10.5px] text-[#203A3C]/75 mt-1">ไป-กลับ</p></div>
            <div class="bg-white/65 rounded-2xl py-2"><p class="font-bold text-base leading-none tnums">${boarderPresent}/${boarderList.length}</p><p class="text-[10.5px] text-[#203A3C]/75 mt-1">ประจำ</p></div>
            <div class="bg-white/65 rounded-2xl py-2"><p class="font-bold text-base leading-none tnums ${activeCases.length ? 'text-purple-700' : ''}">${activeCases.length}</p><p class="text-[10.5px] text-[#203A3C]/75 mt-1">อยู่เรือนพยบ.</p></div>
          </div>
        </section>

        ${activeCases.length ? `
          <section class="soft-card plp-elevated overflow-hidden">
            <div class="px-4 py-2.5 bg-[#EDE6F9] flex items-center justify-between">
              <h3 class="plp-t-card text-[#4A2D82] tnums">อยู่เรือนพยาบาลตอนนี้ (${activeCases.length})</h3>
              <button type="button" onclick="window.ROLE_HOMEROOM.tab='meds_clinic';window.APP.render();" class="text-[11px] font-bold text-[#4A2D82]">ดูทั้งหมด ›</button>
            </div>
            <div class="divide-y divide-line/60 bg-white">
              ${activeCases.map(c => {
                const st = myStudents.find(x => x.id === c.studentId) || c;
                const normSt = normalizeCaseStatus(c.status);
                const ready = normSt === 'รอกลับห้อง/หอ';
                const syms = parseKnownMultiSelect(c.symptoms, symMaster);
                const tIn = c.time || c.timeIn || '-';
                return `
                  <div class="p-3.5 flex items-center justify-between gap-2">
                    <div class="min-w-0">
                      <p class="plp-t-card truncate">${formatStudentNameHTML(st, false)}</p>
                      <p class="text-[11px] text-muted tnums">เข้า ${esc(tIn)} น. · ${esc(syms.slice(0, 2).join(', ') || '-')}</p>
                    </div>
                    <span class="shrink-0 plp-badge ${ready ? 'plp-badge-green' : 'plp-badge-neutral'}">
                      ${ready ? '✓ ไปรับกลับได้' : esc(normSt)}
                    </span>
                  </div>
                `;
              }).join('')}
            </div>
          </section>
        ` : ''}

        ${pendingGate.length ? `
          <section class="soft-card overflow-hidden">
            <div class="px-4 py-2.5 bg-amber-50 flex items-center justify-between">
              <h3 class="plp-t-card text-amber-900 tnums">ยังไม่มา / รอข้อมูลป้อมยาม (${pendingGate.length})</h3>
            </div>
            <div class="divide-y divide-line/60 bg-white">
              ${pendingGate.map(st => `
                <div class="p-3.5 space-y-2">
                  <div class="flex items-center gap-2.5 min-w-0">
                    ${avatarHTML(st, 'sm')}
                    <div class="min-w-0">
                      <p class="plp-t-card truncate">${formatStudentNameHTML(st, false)}</p>
                      <p class="text-[11px] text-muted">ไป-กลับ · ยังไม่มีข้อมูลเข้าโรงเรียน</p>
                    </div>
                  </div>
                  ${canAct ? `
                    <div class="grid grid-cols-3 gap-1.5">
                      <button type="button" onclick="window.ROLE_HOMEROOM.markDayStatus('${esc(st.id)}','LATE')" class="h-9 rounded-2xl bg-[#203A3C] text-white font-bold">รับมาสาย</button>
                      <button type="button" onclick="window.ROLE_HOMEROOM.markDayStatus('${esc(st.id)}','LEAVE_SICK')" class="h-9 rounded-2xl bg-[#EBF1F6] text-ink font-bold">ลาป่วย</button>
                      <button type="button" onclick="window.ROLE_HOMEROOM.markDayStatus('${esc(st.id)}','LEAVE_PERSONAL')" class="h-9 rounded-2xl bg-[#EBF1F6] text-ink font-bold">ลากิจ</button>
                    </div>
                  ` : ''}
                </div>
              `).join('')}
            </div>
          </section>
        ` : ''}

        <div class="space-y-2">
          <div class="relative">
            <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2"></i>
            <input type="search" value="${esc(this.search)}" oninput="window.ROLE_HOMEROOM.filterDomList(this.value)" placeholder="ค้นหาชื่อนักเรียนในห้อง..." class="w-full h-11 bg-white rounded-2xl pl-10 pr-4 text-sm outline-none" />
          </div>
          <div class="flex gap-1.5 overflow-x-auto pb-0.5">
            ${[['all',`ทั้งหมด (${myStudents.length})`],['day',`ไป-กลับ (${dayList.length})`],['boarder',`ประจำ (${boarderList.length})`],['alert','มีประเด็น/ไข้']].map(([k, lbl]) => `
              <button type="button" onclick="window.ROLE_HOMEROOM.roomFilter='${k}';window.APP.render();" class="shrink-0 px-3 h-8 rounded-full font-bold transition ${this.roomFilter===k?'bg-[#203A3C] text-white':'bg-white text-ink'}">${lbl}</button>
            `).join('')}
          </div>
        </div>

        <section class="soft-card overflow-hidden divide-y divide-line/60">
          ${filteredAll.map(st => {
            const hay = `${st.nickname} ${st.fullName || ''} ${st.fullNameNoTitle}`.toLowerCase();
            const hide = (q && !hay.includes(q)) ? 'style="display:none;"' : '';
            const cCase = clinicMap[st.id];
            const isDay = st.studentType === 'ไป-กลับ';
            const isBoarder = st.studentType === 'ประจำ';

            let rightBadge = '';
            let subLine = '';

            if (isDay) {
              const r = recs[st.id] || {};
              subLine = r.arrivedAt ? `เข้า ${r.arrivedAt} น.${r.dropoffBy ? ` · ${r.dropoffBy}` : ''}` : 'ไป-กลับ';
              if (r.earlyLeave) rightBadge = `<span class="plp-badge plp-badge-red tnums">กลับก่อน ${r.earlyLeaveAt || ''}</span>`;
              else if (r.dismissed) rightBadge = `<span class="plp-badge plp-badge-neutral">รับกลับแล้ว</span>`;
              else if (r.status === 'PRESENT') rightBadge = `<span class="plp-badge plp-badge-green">มาเรียน ✓</span>`;
              else if (r.status === 'LATE') rightBadge = `<span class="plp-badge plp-badge-amber">มาสาย</span>`;
              else if (r.status === 'LEAVE_SICK') rightBadge = `<span class="plp-badge plp-badge-amber">ลาป่วย</span>`;
              else if (r.status === 'LEAVE_PERSONAL') rightBadge = `<span class="plp-badge plp-badge-neutral">ลากิจ</span>`;
              else rightBadge = `<span class="plp-badge plp-badge-neutral">ยังไม่มา</span>`;
            } else if (isBoarder) {
              const pub = this.dormPubMap[st.dormId] || {};
              const submitted = Boolean(pub.confirmedMorning);
              const temp = pub.morningTemps?.[st.id] || '';
              const mood = pub.morningMoods?.[st.id] || 'ปกติ';
              const isFever = submitted && !isNaN(parseFloat(temp)) && parseFloat(temp) >= feverTh;
              const s = pub.statuses?.[st.id] || 'IN_SCHOOL';
              subLine = submitted ? `อารมณ์: ${mood}${temp ? ` · ${temp}°C` : ''}` : 'รอหอยืนยันเช้า';
              if (isFever) rightBadge = `<span class="plp-badge !bg-[#DC2626] !text-white tnums">${esc(temp)}°C</span>`;
              else if (!submitted) rightBadge = `<span class="plp-badge plp-badge-amber">รอยืนยัน</span>`;
              else rightBadge = `<span class="plp-badge plp-badge-green">${s==='AT_HOME'?'กลับบ้าน':s==='HOSPITAL'?'ส่ง รพ.':s==='INFIRMARY'?'เรือนพยบ.':'มาเรียน'}</span>`;
            } else {
              subLine = 'เรียนตามบ้าน';
              rightBadge = `<span class="plp-badge plp-badge-amber">เรียนบ้าน</span>`;
            }

            return `
              <button type="button" data-hr-row data-hay="${esc(hay)}" ${hide} onclick="window.ROLE_HOMEROOM.openStudentDetailSheet('${esc(st.id)}')" class="w-full p-3.5 bg-white flex items-center justify-between gap-2 text-left active:bg-[#F2F7FD] transition">
                <div class="flex items-center gap-2.5 min-w-0">
                  ${avatarHTML(st, 'sm')}
                  <div class="min-w-0">
                    <p class="plp-t-card truncate">${formatStudentNameHTML(st, false)}</p>
                    <div class="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] text-muted tnums">
                      ${isBoarder ? dormTagHTML(st) : ''}
                      <span>${esc(subLine)}</span>
                      ${cCase ? `<span class="plp-badge plp-badge-amber !py-0.5 !px-2 text-[10px]">อยู่เรือนพยบ.</span>` : ''}
                    </div>
                  </div>
                </div>
                <div class="shrink-0 flex items-center gap-1">
                  ${rightBadge}
                  <i data-lucide="chevron-right" class="w-4 h-4 text-muted/60"></i>
                </div>
              </button>
            `;
          }).join('') || '<div class="p-8 text-center text-muted bg-white">ไม่พบรายชื่อนักเรียน</div>'}
        </section>
      </div>
    `;
  },

  openStudentDetailSheet(sid) {
    const st = this.getMyStudents().find(x => x.id === sid);
    if (!st) return;
    const canAct = !this.isReadOnly() && !isWeekendISO(this.dateISO);
    const isDay = st.studentType === 'ไป-กลับ';
    const isBoarder = st.studentType === 'ประจำ';
    const r = this.gateDoc?.records?.[st.id] || {};
    const pub = isBoarder ? (this.dormPubMap[st.dormId] || {}) : {};
    const appt = isBoarder ? this.dormStatusMap[st.dormId]?.appointments?.[st.id] : null;
    const bc = r.bodyCheck || {};

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="flex items-center gap-2.5 min-w-0">
          ${avatarHTML(st, 'sm')}
          <div class="min-w-0">
            <h3 class="plp-t-section truncate">${formatStudentNameHTML(st)}</h3>
            <p class="text-xs text-muted">${esc(st.studentType)}</p>
          </div>
        </div>
        <button type="button" onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3 overflow-y-auto flex-1 text-xs sheet-safe-pb">
        ${st.foodAllergy ? `<div class="p-3 rounded-2xl bg-rose-50 text-rose-800 font-bold">แพ้อาหาร/ยา: ${esc(st.foodAllergy)}</div>` : ''}

        ${isDay ? `
          <div class="p-3.5 rounded-2xl bg-[#F2F7FD] space-y-1.5">
            <p class="font-bold text-ink">ข้อมูลรับเข้าจากป้อมยาม</p>
            ${r.arrivedAt ? `
              <p>เวลาเข้า: <b class="tnums">${esc(r.arrivedAt)} น.</b> (${r.status === 'LATE' ? 'มาสาย' : 'มาเรียนปกติ'})</p>
              <p>ผู้มาส่ง: <b>${esc(r.dropoffBy || '-')}</b></p>
              <p>ยากลางวัน: <b>${(st.noonMeds || []).length ? (r.medReceived ? 'รับฝากยาแล้ว ✓' : 'ยังไม่ได้รับฝากยา') : 'ไม่มียา'}</b></p>
              <p>ตรวจร่างกาย: <b>${r.bodyOk !== false ? 'ปกติทั้งหมด ✓' : esc(r.bodyNote || 'พบความผิดปกติ')}</b></p>
              ${bc.otherNote ? `<p>หมายเหตุ: ${esc(bc.otherNote)}</p>` : ''}
            ` : '<p class="text-muted">ยังไม่มีข้อมูลรับเข้าจากป้อมยาม</p>'}
          </div>
          ${canAct && ['PRESENT', 'LATE'].includes(r.status) && !r.earlyLeave && !r.dismissed ? `
            <button type="button" onclick="window.APP.closeSheet(true);window.ROLE_HOMEROOM.openEarlyLeaveSheet('${esc(st.id)}');" class="plp-btn plp-btn-danger w-full">บันทึกผู้ปกครองรับกลับก่อนเวลา</button>
          ` : ''}
        ` : isBoarder ? `
          <div class="p-3.5 rounded-2xl bg-[#F2F7FD] space-y-1.5">
            <p class="font-bold text-ink">ข้อมูลเช้าจากหอนอน</p>
            ${pub.confirmedMorning ? `
              <p>อุณหภูมิเช้า: <b class="tnums">${esc(pub.morningTemps?.[st.id] || '-')} °C</b></p>
              <p>อารมณ์เช้า: <b>${esc(pub.morningMoods?.[st.id] || 'ปกติ')}</b></p>
              ${pub.lowSleepMap?.[st.id] ? `<p class="text-purple-800 font-semibold tnums">เวลานอนเมื่อคืน: ${esc(pub.lowSleepMap[st.id])} ชม.</p>` : ''}
            ` : '<p class="text-muted">รอครูหอนอนยืนยันยอดรอบเช้า</p>'}
            ${appt?.date ? `<p class="text-[#203A3C] font-semibold tnums">นัดพบแพทย์: ${formatThaiDateBE(appt.date)} ${esc(appt.hospital || '')}</p>` : ''}
          </div>
        ` : ''}
      </div>
    `, false, false, false);
  },

  /* ========================================================================
   * แท็บ 2: ยาและพยาบาล
   * ======================================================================== */
  renderMedsClinicTab(root, dayList) {
    const canAct = !this.isReadOnly() && !isWeekendISO(this.dateISO);
    const recs = this.gateDoc?.records || {};
    const myStudents = this.getMyStudents();
    const symMaster = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;
    const medStudents = dayList.filter(st => (st.noonMeds || []).length > 0 && ['PRESENT','LATE'].includes(recs[st.id]?.status));
    const activeCases = this.clinicAlerts.filter(c => !CLOSED_CLINIC_STATUSES.includes(normalizeCaseStatus(c.status)));
    const doneCases = this.clinicAlerts.filter(c => CLOSED_CLINIC_STATUSES.includes(normalizeCaseStatus(c.status)));

    root.innerHTML = `
      <div class="space-y-4 text-xs plp-fade-enter">
        <section class="soft-card overflow-hidden">
          <div class="px-4 py-2.5 bg-[#EBF1F6] flex items-center justify-between">
            <h2 class="plp-t-card text-ink tnums">ยากลางวัน · ไป-กลับ (${medStudents.length} คน)</h2>
          </div>
          <div class="divide-y divide-line/60 bg-white">
            ${medStudents.map(st => {
              const cur = recs[st.id]?.noonMedStatus || '';
              const taken = cur === 'กินแล้ว';
              return `
                <div class="p-3.5 space-y-2">
                  <div class="flex items-center justify-between gap-2">
                    <div class="min-w-0">
                      <p class="plp-t-card truncate">${formatStudentNameHTML(st, false)}</p>
                      <p class="text-[11px] text-muted">${st.noonMeds.map(m => `${m.name} (${m.dose})`).join(', ')}</p>
                    </div>
                    <button type="button" ${canAct ? '' : 'disabled'} onclick="window.ROLE_HOMEROOM.markNoonMed('${esc(st.id)}','${taken ? 'ไม่กิน/ไม่ได้เอามา' : 'กินแล้ว'}')" class="shrink-0 w-9 h-9 rounded-full flex items-center justify-center font-bold transition ${taken ? 'bg-[#059669] text-white' : 'bg-[#EBF1F6] text-muted'} ${canAct ? '' : 'opacity-65'}">
                      <i data-lucide="check" class="w-4 h-4"></i>
                    </button>
                  </div>
                </div>
              `;
            }).join('') || '<div class="p-6 text-center text-muted">ไม่มีนักเรียนไป-กลับที่ต้องกินยากลางวัน</div>'}
          </div>
        </section>

        <section class="soft-card overflow-hidden">
          <div class="px-4 py-2.5 bg-[#EDE6F9] flex items-center justify-between">
            <h2 class="plp-t-card text-[#4A2D82] tnums">กำลังอยู่เรือนพยาบาล (${activeCases.length})</h2>
          </div>
          <div class="divide-y divide-line/60 bg-white">
            ${activeCases.map(c => {
              const st = myStudents.find(x => x.id === c.studentId) || c;
              const syms = parseKnownMultiSelect(c.symptoms, symMaster);
              const tIn = c.time || c.timeIn || '-';
              return `
                <div class="p-3.5 space-y-1">
                  <div class="flex justify-between gap-2">
                    <span class="plp-t-card truncate">${formatStudentNameHTML(st, false)}</span>
                    <span class="plp-badge plp-badge-amber shrink-0">${esc(normalizeCaseStatus(c.status))}</span>
                  </div>
                  <p class="text-muted tnums">เข้า ${esc(tIn)} น. · อาการ: ${esc(syms.join(', ') || '-')}</p>
                  ${c.continuousCare ? `<p class="text-rose-700 font-semibold">เฝ้าระวัง: ${esc(c.continuousCare)}</p>` : ''}
                </div>
              `;
            }).join('') || '<div class="p-6 text-center text-muted">ไม่มีนักเรียนกำลังอยู่เรือนพยาบาล</div>'}
          </div>
        </section>

        ${doneCases.length ? `
          <section class="soft-card overflow-hidden">
            <div class="px-4 py-2.5 bg-[#EBF1F6]">
              <h2 class="plp-t-card text-ink tnums">รับกลับห้อง/หอแล้ววันนี้ (${doneCases.length})</h2>
            </div>
            <div class="divide-y divide-line/60 bg-white">
              ${doneCases.map(c => {
                const st = myStudents.find(x => x.id === c.studentId) || c;
                const tIn = c.time || c.timeIn || '-';
                const tOut = c.closedTime || c.timeOut || '-';
                return `
                  <div class="p-3.5 space-y-0.5">
                    <div class="flex justify-between gap-2">
                      <span class="plp-t-card truncate">${formatStudentNameHTML(st, false)}</span>
                      <span class="plp-badge plp-badge-green shrink-0">${esc(normalizeCaseStatus(c.status))}</span>
                    </div>
                    <p class="text-[11px] text-muted tnums">เข้า ${esc(tIn)} น. · ออก ${esc(tOut)} น.</p>
                  </div>
                `;
              }).join('')}
            </div>
          </section>
        ` : ''}
      </div>
    `;
  },

  /* ========================================================================
   * แท็บ 3: ส่งกลับ (รับกลับก่อนเวลา)
   * ======================================================================== */
  renderDismissTab(root, dayList) {
    const canAct = !this.isReadOnly() && !isWeekendISO(this.dateISO);
    const recs = this.gateDoc?.records || {};
    const inClass = dayList.filter(st => ['PRESENT', 'LATE'].includes(recs[st.id]?.status) && !recs[st.id]?.earlyLeave && !recs[st.id]?.dismissed);
    const leftEarly = dayList.filter(st => recs[st.id]?.earlyLeave);

    root.innerHTML = `
      <div class="space-y-4 text-xs plp-fade-enter">
        <section class="rounded-[24px] p-5 plp-elevated space-y-1.5 text-[#203A3C]" style="background:#FAD564;">
          <span class="inline-block px-2.5 py-0.5 rounded-full bg-white/75 text-[11px] font-bold">รับกลับก่อนเวลา (ตัดคิวป้อมยามอัตโนมัติ)</span>
          <h2 class="font-hero font-bold text-2xl leading-none tnums pt-1">${inClass.length} คน <span class="text-sm font-sans font-semibold text-[#203A3C]/75">อยู่ในห้องเรียน</span></h2>
          <p class="text-[#203A3C]/80 font-semibold tnums">รับกลับก่อนเวลาแล้ว ${leftEarly.length} คน</p>
        </section>

        <section class="soft-card overflow-hidden divide-y divide-line/60">
          ${inClass.map(st => {
            const r = recs[st.id] || {};
            return `
              <div class="p-3.5 bg-white flex items-center justify-between gap-2">
                <div class="flex items-center gap-2.5 min-w-0">
                  ${avatarHTML(st, 'sm')}
                  <div class="min-w-0">
                    <p class="plp-t-card truncate">${formatStudentNameHTML(st, false)}</p>
                    <p class="text-[11px] text-muted tnums">เข้า ${esc(r.arrivedAt || '-')} น.${(st.noonMeds || []).length ? ' · มียากลางวัน' : ''}</p>
                  </div>
                </div>
                ${canAct ? `<button type="button" onclick="window.ROLE_HOMEROOM.openEarlyLeaveSheet('${esc(st.id)}')" class="shrink-0 h-10 px-3.5 rounded-2xl bg-[#DC2626] text-white font-bold active:scale-95 transition">รับกลับก่อนเวลา</button>` : ''}
              </div>
            `;
          }).join('') || '<div class="p-8 text-center text-muted bg-white">ไม่มีนักเรียนไป-กลับที่อยู่ในห้อง</div>'}
        </section>

        ${leftEarly.length ? `
          <section class="soft-card overflow-hidden">
            <div class="px-4 py-2.5 bg-[#EBF1F6]">
              <h3 class="plp-t-card text-ink tnums">รับกลับก่อนเวลาแล้ว (${leftEarly.length} คน)</h3>
            </div>
            <div class="divide-y divide-line/60 bg-white">
              ${leftEarly.map(st => {
                const r = recs[st.id] || {};
                return `
                  <div class="p-3.5 flex items-center justify-between gap-2">
                    <div class="min-w-0">
                      <p class="plp-t-card truncate">${formatStudentNameHTML(st, false)}</p>
                      <p class="text-[11px] text-muted tnums">กลับเวลา ${esc(r.earlyLeaveAt || '-')} น.${r.pickupBy ? ` · ${esc(r.pickupBy)}` : ''}${r.earlyLeaveReason ? ` (${esc(r.earlyLeaveReason)})` : ''}</p>
                    </div>
                    ${canAct ? `<button type="button" onclick="window.ROLE_HOMEROOM.undoEarlyLeave('${esc(st.id)}')" class="shrink-0 h-8 px-3 rounded-xl bg-rose-50 text-rose-700 font-bold">ยกเลิก</button>` : ''}
                  </div>
                `;
              }).join('')}
            </div>
          </section>
        ` : ''}
      </div>
    `;
  },

  isEarlyAllNormal() {
    const d = this.earlyDraft;
    if (!d) return false;
    return d.tempOk && d.respOk && d.skinOk && d.hygieneOk && !d.hasWound;
  },

  syncEarlyAllNormalBtnDom() {
    const btn = document.getElementById('hrBtnAllNormal');
    if (btn) btn.classList.toggle('is-done', this.isEarlyAllNormal());
  },

  openEarlyLeaveSheet(sid) {
    if (this.isReadOnly()) return this.app.toast('ข้อมูลย้อนหลังถูกล็อกแล้วค่ะ', 'error');
    if (isWeekendISO(this.dateISO)) return this.app.toast('ปิดการบันทึกในวันเสาร์–อาทิตย์ค่ะ', 'error');
    const st = this.getMyStudents().find(x => x.id === sid);
    if (!st) return;
    const old = this.gateDoc?.records?.[sid] || {};
    this.earlyDraft = {
      sid,
      timeVal: nowHHMM(),
      hasNoonMed: Boolean((st.noonMeds || []).length || old.medReceived),
      medReturned: false,
      guardian: old.dropoffBy || 'บิดา',
      guardianOther: '',
      reason: 'ธุระส่วนตัว',
      tempOk: false,
      respOk: false,
      skinOk: false,
      hygieneOk: false,
      hasWound: false,
      woundNote: '',
      otherNote: ''
    };
    this.renderEarlyLeaveSheet(st);
  },

  markEarlyAllNormalDom() {
    if (!this.earlyDraft) return;
    this.earlyDraft.tempOk = true;
    this.earlyDraft.respOk = true;
    this.earlyDraft.skinOk = true;
    this.earlyDraft.hygieneOk = true;
    this.earlyDraft.hasWound = false;
    this.earlyDraft.woundNote = '';
    ['hrEarlyTemp', 'hrEarlyResp', 'hrEarlySkin', 'hrEarlyHygiene'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.checked = true;
    });
    this.setEarlyWoundDom(false);
    this.syncEarlyAllNormalBtnDom();
    this.app.sheetDirty = true;
  },

  setEarlyReasonDom(rs) {
    if (!this.earlyDraft) return;
    this.earlyDraft.reason = rs;
    document.querySelectorAll('[data-hr-reason]').forEach(btn => {
      const on = btn.getAttribute('data-hr-reason') === rs;
      btn.className = `h-9 rounded-full font-bold transition ${on ? 'bg-[#203A3C] text-white' : 'bg-white text-ink'}`;
    });
    this.app.sheetDirty = true;
  },

  setEarlyGuardianDom(g) {
    if (!this.earlyDraft) return;
    this.earlyDraft.guardian = g;
    document.querySelectorAll('[data-hr-guard]').forEach(btn => {
      const on = btn.getAttribute('data-hr-guard') === g;
      btn.className = `px-3 h-8 rounded-full font-bold transition ${on ? 'bg-[#203A3C] text-white' : 'bg-white text-ink'}`;
    });
    const col = document.getElementById('hrEarlyGuardOtherCollapse');
    if (col) col.classList.toggle('is-open', g === 'อื่นๆ');
    this.app.sheetDirty = true;
  },

  setEarlyWoundDom(hasWound) {
    if (!this.earlyDraft) return;
    this.earlyDraft.hasWound = hasWound;
    const bNo = document.getElementById('hrEarlyNoWound');
    const bYes = document.getElementById('hrEarlyHasWound');
    const col = document.getElementById('hrEarlyWoundCollapse');
    if (bNo) bNo.className = `h-10 rounded-2xl font-bold transition ${!hasWound ? 'bg-[#203A3C] text-white' : 'bg-white text-ink'}`;
    if (bYes) bYes.className = `h-10 rounded-2xl font-bold transition ${hasWound ? 'bg-[#DC2626] text-white' : 'bg-white text-ink'}`;
    if (col) col.classList.toggle('is-open', hasWound);
    this.syncEarlyAllNormalBtnDom();
    this.app.sheetDirty = true;
  },

  renderEarlyLeaveSheet(st) {
    const d = this.earlyDraft;
    const allNormal = this.isEarlyAllNormal();

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="flex items-center gap-2.5 min-w-0">
          ${avatarHTML(st, 'sm')}
          <div class="min-w-0">
            <h3 class="plp-t-section text-ink truncate">รับกลับก่อนเวลา · ${esc(st.nickname)}</h3>
            <p class="text-xs text-muted truncate">${formatStudentNameHTML(st)}</p>
          </div>
        </div>
        <button type="button" onclick="window.APP.requestCloseSheet()" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>

      <div class="p-4 space-y-4 overflow-y-auto flex-1 text-xs">
        <div class="flex items-center gap-2">
          <button id="hrBtnAllNormal" type="button" onclick="window.ROLE_HOMEROOM.markEarlyAllNormalDom()" class="plp-btn-checkall flex-1 ${allNormal ? 'is-done' : ''}">✓ ปกติทั้งหมด</button>
          <button type="button" onclick="window.ROLE_HOMEROOM.openEarlyTimePicker()" class="plp-picker-btn shrink-0 tnums" title="เลือกเวลา">
            <i data-lucide="clock" class="w-3.5 h-3.5 text-[#3F8897]"></i>
            <span id="hrEarlyTimeValLbl">${esc(d.timeVal)} น.</span>
          </button>
        </div>

        ${d.hasNoonMed ? `
          <label class="flex items-center justify-between p-3.5 rounded-2xl bg-sky-50 font-bold text-sky-900">
            <span>คืนยากลางวัน (กรณีมียาเหลือจากเที่ยง)</span>
            <input type="checkbox" ${d.medReturned?'checked':''} onchange="window.ROLE_HOMEROOM.earlyDraft.medReturned=this.checked;" class="w-5 h-5 accent-sky-600" />
          </label>
        ` : ''}

        <div class="p-3.5 rounded-2xl bg-[#F2F7FD] space-y-2">
          <p class="font-bold text-ink">เหตุผล</p>
          <div class="grid grid-cols-3 gap-1.5">
            ${EARLY_REASONS.map(rs => `
              <button type="button" data-hr-reason="${rs}" onclick="window.ROLE_HOMEROOM.setEarlyReasonDom('${rs}')" class="h-9 rounded-full font-bold transition ${d.reason===rs?'bg-[#203A3C] text-white':'bg-white text-ink'}">${rs}</button>
            `).join('')}
          </div>
        </div>

        <div class="p-3.5 rounded-2xl bg-[#F2F7FD] space-y-2">
          <p class="font-bold text-ink">ผู้มารับกลับ</p>
          <div class="flex flex-wrap gap-1.5">
            ${GUARDIAN_TYPES.map(g => `
              <button type="button" data-hr-guard="${g}" onclick="window.ROLE_HOMEROOM.setEarlyGuardianDom('${g}')" class="px-3 h-8 rounded-full font-bold transition ${d.guardian===g?'bg-[#203A3C] text-white':'bg-white text-ink'}">${g}</button>
            `).join('')}
          </div>
          <div id="hrEarlyGuardOtherCollapse" class="plp-collapse ${d.guardian === 'อื่นๆ' ? 'is-open' : ''}">
            <div class="pt-1">
              <input id="hrEarlyGuardOther" type="text" value="${esc(d.guardianOther)}" oninput="window.ROLE_HOMEROOM.earlyDraft.guardianOther=this.value;" placeholder="ระบุความสัมพันธ์..." class="w-full h-10 bg-white rounded-2xl px-3.5 text-xs outline-none" />
            </div>
          </div>
        </div>

        <div class="p-3.5 rounded-2xl bg-[#F2F7FD] space-y-2.5">
          <p class="font-bold text-ink">ตรวจร่างกายก่อนกลับบ้าน</p>
          <label class="flex items-center justify-between font-medium text-ink"><span>1. อุณหภูมิร่างกายปกติ</span><input id="hrEarlyTemp" type="checkbox" ${d.tempOk?'checked':''} onchange="window.ROLE_HOMEROOM.earlyDraft.tempOk=this.checked;window.ROLE_HOMEROOM.syncEarlyAllNormalBtnDom();" class="w-4 h-4 accent-[#059669]" /></label>
          <label class="flex items-center justify-between font-medium text-ink"><span>2. ไม่มีอาการทางเดินหายใจ (ไอ น้ำมูก เจ็บคอ)</span><input id="hrEarlyResp" type="checkbox" ${d.respOk?'checked':''} onchange="window.ROLE_HOMEROOM.earlyDraft.respOk=this.checked;window.ROLE_HOMEROOM.syncEarlyAllNormalBtnDom();" class="w-4 h-4 accent-[#059669]" /></label>
          <label class="flex items-center justify-between font-medium text-ink"><span>3. ไม่มีผื่นแดง ตุ่มน้ำใส (ผิวหนัง มือ เท้า ปาก)</span><input id="hrEarlySkin" type="checkbox" ${d.skinOk?'checked':''} onchange="window.ROLE_HOMEROOM.earlyDraft.skinOk=this.checked;window.ROLE_HOMEROOM.syncEarlyAllNormalBtnDom();" class="w-4 h-4 accent-[#059669]" /></label>
          <label class="flex items-center justify-between font-medium text-ink"><span>4. สุขอนามัยพื้นฐานเรียบร้อย (เล็บ ผม เสื้อผ้า)</span><input id="hrEarlyHygiene" type="checkbox" ${d.hygieneOk?'checked':''} onchange="window.ROLE_HOMEROOM.earlyDraft.hygieneOk=this.checked;window.ROLE_HOMEROOM.syncEarlyAllNormalBtnDom();" class="w-4 h-4 accent-[#059669]" /></label>
          <div class="pt-1 space-y-2">
            <p class="font-semibold text-ink">5. ตรวจสอบร่องรอยบาดแผล</p>
            <div class="grid grid-cols-2 gap-2">
              <button id="hrEarlyNoWound" type="button" onclick="window.ROLE_HOMEROOM.setEarlyWoundDom(false)" class="h-10 rounded-2xl font-bold transition ${!d.hasWound?'bg-[#203A3C] text-white':'bg-white text-ink'}">ไม่มีบาดแผล</button>
              <button id="hrEarlyHasWound" type="button" onclick="window.ROLE_HOMEROOM.setEarlyWoundDom(true)" class="h-10 rounded-2xl font-bold transition ${d.hasWound?'bg-[#DC2626] text-white':'bg-white text-ink'}">มีบาดแผล</button>
            </div>
            <div id="hrEarlyWoundCollapse" class="plp-collapse ${d.hasWound ? 'is-open' : ''}">
              <div class="pt-1">
                <input id="hrEarlyWoundNote" type="text" value="${esc(d.woundNote)}" oninput="window.ROLE_HOMEROOM.earlyDraft.woundNote=this.value;" placeholder="ระบุตำแหน่งและลักษณะบาดแผล..." class="plp-input !bg-white !min-h-[40px]" />
              </div>
            </div>
            <input type="text" value="${esc(d.otherNote)}" oninput="window.ROLE_HOMEROOM.earlyDraft.otherNote=this.value;" placeholder="อื่นๆ / หมายเหตุเพิ่มเติม (ถ้ามี)..." class="w-full h-10 bg-white rounded-2xl px-3.5 text-xs outline-none" />
          </div>
        </div>
      </div>

      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb">
        <button type="button" onclick="window.ROLE_HOMEROOM.confirmEarlyLeave(this)" class="plp-btn plp-btn-danger w-full">บันทึกรับกลับก่อนเวลา</button>
      </div>
    `, true, false, true);
  },

  async confirmEarlyLeave(btnEl) {
    if (this.isReadOnly()) return;
    const d = this.earlyDraft;
    if (d.hasWound && !d.woundNote.trim()) {
      const inp = document.getElementById('hrEarlyWoundNote');
      if (window.PLP?.setFieldError && inp) window.PLP.setFieldError(inp, 'กรุณาระบุตำแหน่งและลักษณะบาดแผลก่อนบันทึกค่ะ');
      else this.app.toast('กรุณาระบุตำแหน่งและลักษณะบาดแผลก่อนบันทึกค่ะ', 'error');
      return;
    }

    const run = async () => {
      const st = this.getMyStudents().find(x => x.id === d.sid);
      const tVal = d.timeVal || nowHHMM();
      const pickupBy = d.guardian === 'อื่นๆ' ? (d.guardianOther.trim() || 'อื่นๆ') : d.guardian;

      await FB.saveDocMerge(['dailyGate', this.dateISO], {
        date: this.dateISO,
        records: {
          [st.id]: {
            earlyLeave: true,
            earlyLeaveAt: tVal,
            earlyLeaveReason: d.reason,
            dismissed: true,
            dismissedAt: tVal,
            pickupBy,
            medReturned: Boolean(d.medReturned),
            dismissBodyCheck: {
              tempOk: d.tempOk, respOk: d.respOk, skinOk: d.skinOk,
              hygieneOk: d.hygieneOk, hasWound: d.hasWound,
              woundNote: d.woundNote.trim(), otherNote: d.otherNote.trim()
            }
          }
        }
      });
      this.app.closeSheet(true);
      showUndoToast(`รับ ${st?.nickname || ''} กลับก่อนเวลา (${tVal} น.) แล้ว`, async () => {
        await this.undoEarlyLeave(st.id);
      });
    };

    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังบันทึก...');
    else await run();
  },

  async undoEarlyLeave(sid) {
    if (this.isReadOnly()) return;
    await FB.saveDocMerge(['dailyGate', this.dateISO], {
      date: this.dateISO,
      records: { [sid]: { earlyLeave: false, earlyLeaveAt: '', dismissed: false, dismissedAt: '' } }
    });
    this.app.toast('ยกเลิกการรับกลับก่อนเวลาแล้วค่ะ', 'info');
  },

  async markDayStatus(sid, status) {
    if (this.isReadOnly()) return this.app.toast('ข้อมูลย้อนหลังถูกล็อกแล้วค่ะ', 'error');
    if (isWeekendISO(this.dateISO)) return this.app.toast('ปิดการบันทึกในวันเสาร์–อาทิตย์ค่ะ', 'error');
    const prevRec = { ...(this.gateDoc?.records?.[sid] || { status: '', arrivedAt: '' }) };
    const patch = status === 'LATE' ? { status: 'LATE', arrivedAt: nowHHMM(), checkedBy: this.app.profile?.name || 'ครูประจำชั้น' } : { status };
    await FB.saveDocMerge(['dailyGate', this.dateISO], { date: this.dateISO, records: { [sid]: patch } });

    const allDay = this.allBuckets.day || [];
    const syncSum = async (recObj) => {
      const merged = { ...(this.gateDoc?.records || {}), [sid]: recObj };
      let present = 0, late = 0, absent = 0;
      allDay.forEach(s => {
        const k = merged[s.id]?.status;
        if (k === 'PRESENT') present++; else if (k === 'LATE') late++; else absent++;
      });
      await updateDailySummaryDay(this.dateISO, { total: allDay.length, present, late, absent });
    };
    await syncSum({ ...prevRec, ...patch });

    const lbl = status === 'LATE' ? 'รับมาสาย' : status === 'LEAVE_SICK' ? 'ลาป่วย' : 'ลากิจ';
    showUndoToast(`บันทึก "${lbl}" แล้ว`, async () => {
      await FB.saveDocMerge(['dailyGate', this.dateISO], { date: this.dateISO, records: { [sid]: prevRec } });
      await syncSum(prevRec);
      this.app.toast('ย้อนกลับสถานะเดิมแล้วค่ะ', 'info');
    });
  },

  async markNoonMed(sid, status) {
    if (this.isReadOnly()) return this.app.toast('ข้อมูลย้อนหลังถูกล็อกแล้วค่ะ', 'error');
    if (isWeekendISO(this.dateISO)) return this.app.toast('ปิดการบันทึกในวันเสาร์–อาทิตย์ค่ะ', 'error');
    await FB.saveDocMerge(['dailyGate', this.dateISO], {
      date: this.dateISO,
      records: { [sid]: { noonMedStatus: status, noonMedAt: nowHHMM() } }
    });
    this.app.toast(status === 'กินแล้ว' ? 'บันทึกกินยากลางวันแล้วค่ะ' : 'เปลี่ยนเป็นยังไม่ได้กินยาแล้วค่ะ', 'success');
  },

  copyClassCheckSummary() {
    const myStudents = this.getMyStudents();
    const dayList = myStudents.filter(s => s.studentType === 'ไป-กลับ');
    const boarderList = myStudents.filter(s => s.studentType === 'ประจำ');
    const homeList = myStudents.filter(s => s.studentType === 'เรียนตามบ้าน');
    const recs = this.gateDoc?.records || {};
    const dayPresent = dayList.filter(st => ['PRESENT', 'LATE'].includes(recs[st.id]?.status)).length;
    const boarderPresent = boarderList.filter(st => (this.dormPubMap[st.dormId]?.statuses?.[st.id] || 'IN_SCHOOL') === 'IN_SCHOOL').length;
    const leaveSick = dayList.filter(st => recs[st.id]?.status === 'LEAVE_SICK');
    const leavePers = dayList.filter(st => recs[st.id]?.status === 'LEAVE_PERSONAL');
    const particle = this.app.profile?.particle || 'ค่ะ';
    const periodLbl = getAutoReportPeriodLabel();

    const lines = [
      `เรียนผู้บริหาร และคณะครูทุกท่าน`,
      '',
      `ครูประจำชั้นห้อง ${this.className} ขออนุญาตแจ้งสรุปการมาเรียน (${periodLbl})`,
      `วันที่ ${formatThaiDate(this.dateISO, true)}`,
      `• มาเรียนรวม: ${dayPresent + boarderPresent}/${dayList.length + boarderList.length} คน (ประจำ ${boarderPresent}/${boarderList.length} · ไป-กลับ ${dayPresent}/${dayList.length})`,
      homeList.length ? `• เรียนตามบ้าน: ${homeList.length} คน` : null,
      leaveSick.length ? `• ลาป่วย (${leaveSick.length} คน): ${leaveSick.map(s => formatStudentLabel(s, 'line')).join(', ')}` : null,
      leavePers.length ? `• ลากิจ (${leavePers.length} คน): ${leavePers.map(s => formatStudentLabel(s, 'line')).join(', ')}` : null,
      '',
      `ขอบคุณ${particle} 🙏🏻`
    ].filter(x => x !== null);
    this.app.copyText(lines.join('\n'));
  }
};