/**
 * js/role-duty.js (v4.9.14 — Thai Waterlily Native UI)
 * หน้างานจริงของ ครูเวรประจำวัน (รับส่ง 6 หอ · ป้อมยาม) และ ครูกีฬาปรับพฤติกรรม (กีฬาเย็น)
 * - Midnight Auto-Lock: ล็อกแก้ไขย้อนหลังอัตโนมัติเมื่อ dateISO < todayISO() (ยกเว้น Admin / ปลดล็อก)
 * - ป้อมยาม: DOM Partial Update ใน Modal ไม่หลุดโฟกัสขณะพิมพ์, เช็กลิสต์ 6 ข้อ + คืนยา + ATK
 * - มาตรฐานชื่อ "ชื่อเล่น · ชื่อ-สกุล" (มีคำนำหน้า) + รายงาน LINE ระบุรอบอัตโนมัติและคำลงท้ายตามโปรไฟล์
 * - เรียกฐานข้อมูลผ่าน FB.* ทั้งหมด รองรับ Sandbox Mode 100%
 */
import { FB } from './firebase-core.js?v=4.9.14';
import {
  DORMS, ATK_DISEASES, esc, getDorm, todayISO, nowHHMM, addDaysISO, formatThaiDate,
  avatarHTML, dormTagHTML, updateDailySummaryDay, sortStudentsMap,
  showUndoToast, THAI_WEEKDAYS_SHORT, getWeekDatesISO, isWeekendISO, getHolidayLabel, weekSwipeAttrs,
  isDateLocked, renderReadOnlyBannerHTML, formatStudentLabel, getAutoReportPeriodLabel
} from './shared-utils.js?v=4.9.14';

const GUARDIAN_TYPES = ['บิดา', 'มารดา', 'ปู่/ย่า/ตา/ยาย', 'พี่น้อง', 'รับจ้างรับ-ส่ง', 'อื่นๆ'];

export const DutyRole = {
  app: null,
  isSportOnly: false,
  dateISO: todayISO(),
  tab: 'dorms',
  gateMode: 'in',
  onlyUnfilledGate: false,
  search: '',
  dayStudents: [],
  dormStudentsMap: {},
  _studentsLoaded: false,
  dormPubMap: {},
  gateDoc: null,
  sportDoc: null,
  gateSheetDraft: null,
  sportAddSearch: '',
  dailyUnsubs: [],

  mount(app, isSportOnly = false) {
    this.app = app;
    this.isSportOnly = isSportOnly;
    this.dateISO = todayISO();
    this.tab = isSportOnly ? 'sport' : 'dorms';
    this.search = '';
    this.loadStaticStudents();
    this.subscribeDaily();
  },

  isReadOnly() {
    return isDateLocked(this.dateISO, this.app, 'duty');
  },

  clearDailyListeners() {
    this.dailyUnsubs.forEach(fn => { try { fn(); } catch (_) {} });
    this.dailyUnsubs = [];
  },

  async loadStaticStudents() {
    if (this._studentsLoaded && this.dayStudents.length) return;
    const syncVer = this.app.syncMeta?.lastStudentSyncIso || '';
    try {
      const dayData = await FB.getStudentsBucketCached('day', syncVer);
      this.dayStudents = sortStudentsMap(dayData?.items);
    } catch (_) {}

    await Promise.all(DORMS.map(async dm => {
      try {
        const d = await FB.getStudentsBucketCached(dm.id, syncVer);
        this.dormStudentsMap[dm.id] = sortStudentsMap(d?.items);
      } catch (_) {}
    }));
    this._studentsLoaded = true;
    this.app.render();
  },

  subscribeDaily() {
    this.clearDailyListeners();
    const addDaily = (unsub) => {
      if (typeof unsub === 'function') {
        this.dailyUnsubs.push(unsub);
        this.app.addRoleUnsub(unsub);
      }
    };

    if (!this.isSportOnly) {
      DORMS.forEach(dm => {
        addDaily(FB.watchDoc(['dailyDormPublic', `${this.dateISO}_${dm.id}`], (data) => {
          this.dormPubMap[dm.id] = data || {};
          this.app.render();
        }));
      });

      addDaily(FB.watchDoc(['dailyGate', this.dateISO], (data) => {
        this.gateDoc = data || { records: {} };
        this.app.render();
      }));
    } else {
      addDaily(FB.watchDoc(['dailySport', this.dateISO], (data) => {
        this.sportDoc = data || { entries: [] };
        this.app.render();
      }));
    }
  },

  changeDate(delta) {
    this.pickDate(addDaysISO(this.dateISO, delta));
  },

  pickDate(newISO) {
    if (!newISO || newISO === this.dateISO) return;
    this.dateISO = newISO;
    this.subscribeDaily();
  },

  openNativeDatePicker() {
    const inp = document.getElementById('dutyCompactDateInput');
    if (!inp) return;
    if (typeof inp.showPicker === 'function') {
      try { inp.showPicker(); return; } catch (_) {}
    }
    inp.focus();
    inp.click();
  },

  isAtkDay() {
    const d = new Date(`${this.dateISO}T12:00:00`);
    return d.getDay() === 1;
  },

  getTheme() {
    if (this.isSportOnly) {
      return { main: '#B35C16', dark: '#8C440C', soft: '#FCF2E8', border: '#F2D6BC', title: 'ครูกีฬาปรับพฤติกรรม', icon: 'footprints' };
    }
    return { main: '#203A3C', dark: '#152729', soft: '#E6F1F4', border: '#C3DCE2', title: 'ครูเวรประจำวัน', icon: 'clipboard-check' };
  },

  getNavItems() {
    if (this.isSportOnly) {
      const sportActive = (this.sportDoc?.entries || []).filter(e => !e.sentToDorm).length;
      return [{ id: 'sport', label: 'กีฬาเย็น', icon: 'footprints', badge: sportActive }];
    }
    const recs = this.gateDoc?.records || {};
    const pendingGateOut = this.dayStudents.filter(st => {
      const r = recs[st.id];
      return r && (r.status === 'PRESENT' || r.status === 'LATE') && !r.dismissed && !r.earlyLeave && !r.inInfirmary;
    }).length;

    return [
      { id: 'dorms', label: 'รับส่ง 6 หอ', icon: 'building-2', badge: 0 },
      { id: 'gate', label: 'ป้อมยาม', icon: 'shield-check', badge: pendingGateOut }
    ];
  },

  getFixedBarConfig() { return null; },

  renderWeeklyStripHTML() {
    const days = getWeekDatesISO(this.dateISO);
    const today = todayISO();

    return `
      <section ${weekSwipeAttrs('window.ROLE_DUTY')} class="soft-card px-2.5 py-2 flex items-center gap-1 select-none">
        <div class="grid grid-cols-7 gap-0.5 flex-1 text-center">
          ${days.map((iso, i) => {
            const isSel = iso === this.dateISO;
            const isToday = iso === today;
            const dayNum = Number(iso.slice(8, 10));
            return `
              <button type="button" onclick="window.ROLE_DUTY.pickDate('${iso}')" class="flex flex-col items-center gap-0.5 py-1.5 rounded-2xl transition ${isSel ? 'bg-[#EBF1F6]' : 'hover:bg-[#F2F7FD]'}">
                <span class="text-[10px] font-semibold ${isSel ? 'text-ink' : 'text-muted'}">${THAI_WEEKDAYS_SHORT[i]}</span>
                <div class="w-8 h-6 flex items-center justify-center">
                  <span class="text-[12px] font-bold tnums leading-none ${isSel ? 'text-ink' : isToday ? 'text-[#3F8897]' : 'text-ink/85'}">${dayNum}</span>
                </div>
              </button>
            `;
          }).join('')}
        </div>

        <div class="relative shrink-0 pl-1 border-l border-line/70">
          <button type="button" onclick="window.ROLE_DUTY.openNativeDatePicker()" class="w-9 h-11 rounded-2xl bg-[#EBF1F6] text-ink/80 flex items-center justify-center active:scale-95 transition" title="เลือกวันที่">
            <i data-lucide="calendar" class="w-4 h-4"></i>
          </button>
          <input id="dutyCompactDateInput" type="date" value="${esc(this.dateISO)}" onchange="window.ROLE_DUTY.pickDate(this.value)" class="sr-only" />
        </div>
      </section>
    `;
  },

  render(root) {
    const locked = this.isReadOnly();
    root.innerHTML = `
      <div class="space-y-4">
        ${this.renderWeeklyStripHTML()}
        ${locked ? renderReadOnlyBannerHTML(this.dateISO) : ''}
        <div id="dutyTabMount"></div>
      </div>
    `;
    const mount = document.getElementById('dutyTabMount');
    if (this.isSportOnly || this.tab === 'sport') this.renderSportTab(mount);
    else if (this.tab === 'dorms') this.renderDormsHandoffTab(mount);
    else this.renderGateTab(mount);
  },

  /* ========================================================================
   * แท็บ 1: รับส่งนักเรียนทั้ง 6 หอนอน
   * ======================================================================== */
  renderDormsHandoffTab(root) {
    const locked = this.isReadOnly();
    const doneMorning = DORMS.filter(dm => this.dormPubMap[dm.id]?.dutyReceivedMorning).length;
    const doneEvening = DORMS.filter(dm => this.dormPubMap[dm.id]?.dutySentEvening).length;

    root.innerHTML = `
      <div class="space-y-3 text-xs">
        <section class="rounded-[28px] p-5 shadow-card space-y-2 text-[#203A3C]" style="background:#CDE59F;">
          <span class="inline-block px-2.5 py-0.5 rounded-full bg-white/75 text-[11px] font-bold">${formatThaiDate(this.dateISO, true)}</span>
          <h2 class="font-hero font-bold text-xl leading-snug">รับส่งนักเรียนประจำ 6 หอนอน</h2>
          <div class="flex items-center gap-3 font-semibold tnums text-[#203A3C]/80">
            <span>รับเช้าแล้ว ${doneMorning}/6 หอ</span>
            <span>·</span>
            <span>ส่งเย็นแล้ว ${doneEvening}/6 หอ</span>
          </div>
        </section>

        <div class="grid grid-cols-2 gap-2.5">
          ${DORMS.map(dm => {
            const pub = this.dormPubMap[dm.id] || {};
            const stList = this.dormStudentsMap[dm.id] || [];
            const cnt = pub.counts || { total: stList.length, inSchool: stList.length, sick: 0, hospital: 0, atHome: 0 };
            return `
              <section class="soft-card overflow-hidden flex flex-col">
                <div class="px-3.5 py-3 text-white space-y-1" style="background:${dm.main};">
                  <div class="flex items-baseline justify-between gap-1">
                    <h3 class="font-hero font-bold text-base leading-tight truncate">${dm.short}</h3>
                    <span class="font-bold text-base tnums shrink-0">${cnt.inSchool}/${cnt.total}</span>
                  </div>
                  <p class="text-[11px] text-white/90 truncate">${dm.name}</p>
                  <p class="text-[10.5px] ${pub.confirmedMorning ? 'text-white/90' : 'text-amber-200 font-semibold'} truncate">
                    ${pub.confirmedMorning ? `หอยืนยัน ${pub.confirmedAt} น.` : 'รอหอยืนยันเช้า'}
                  </p>
                </div>

                <div class="p-2.5 bg-white space-y-1.5 flex-1 flex flex-col justify-end">
                  <button type="button" ${locked ? 'disabled' : ''} onclick="window.ROLE_DUTY.handoffDorm('${dm.id}','morning',${!pub.confirmedMorning})" class="w-full h-9 rounded-xl font-bold text-[11.5px] tnums transition active:scale-[0.98] ${pub.dutyReceivedMorning ? 'bg-emerald-50 text-emerald-700' : 'text-white'} ${locked ? 'opacity-65 cursor-not-allowed' : ''}" style="${pub.dutyReceivedMorning ? '' : `background:${dm.main};`}">
                    ${pub.dutyReceivedMorning ? `✓ รับเช้า ${pub.dutyMorningAt}` : 'รับเข้าเรียนเช้า'}
                  </button>
                  <button type="button" ${locked ? 'disabled' : ''} onclick="window.ROLE_DUTY.handoffDorm('${dm.id}','evening',false)" class="w-full h-9 rounded-xl font-bold text-[11.5px] tnums transition active:scale-[0.98] ${pub.dutySentEvening ? 'bg-emerald-50 text-emerald-700' : 'text-white'} ${locked ? 'opacity-65 cursor-not-allowed' : ''}" style="${pub.dutySentEvening ? '' : `background:${dm.main};`}">
                    ${pub.dutySentEvening ? `✓ ส่งเย็น ${pub.dutyEveningAt}` : `ส่งกลับหอ (${cnt.inSchool})`}
                  </button>
                </div>
              </section>
            `;
          }).join('')}
        </div>
      </div>
    `;
  },

  async handoffDorm(dormId, period, unconfirmedFlag) {
    if (this.isReadOnly()) return this.app.toast('ข้อมูลย้อนหลังถูกล็อกการแก้ไขแล้วค่ะ', 'error');
    const pub = this.dormPubMap[dormId] || {};
    const now = nowHHMM();
    const isMorning = period === 'morning';
    const prevVal = isMorning
      ? { dutyReceivedMorning: Boolean(pub.dutyReceivedMorning), dutyMorningAt: pub.dutyMorningAt || '' }
      : { dutySentEvening: Boolean(pub.dutySentEvening), dutyEveningAt: pub.dutyEveningAt || '' };

    const nextDone = isMorning ? !pub.dutyReceivedMorning : !pub.dutySentEvening;
    const patch = isMorning
      ? { dutyReceivedMorning: nextDone, dutyMorningAt: nextDone ? now : '' }
      : { dutySentEvening: nextDone, dutyEveningAt: nextDone ? now : '' };

    await FB.saveDocMerge(['dailyDormPublic', `${this.dateISO}_${dormId}`], { date: this.dateISO, dormId, ...patch });
    if (isMorning && nextDone && unconfirmedFlag) {
      await FB.logAudit(`รับเข้าชั้นเรียน หอ${getDorm(dormId).full} ตามยอดเดิม (ครูหอยังไม่ยืนยันรอบเช้า)`, true);
    }

    const lbl = `${nextDone ? '' : 'ยกเลิก'}${isMorning ? 'รับเข้าเรียน' : 'ส่งกลับหอ'} หอ${getDorm(dormId).short}${nextDone ? ` (${now} น.)` : ''}`;
    showUndoToast(lbl, async () => {
      await FB.saveDocMerge(['dailyDormPublic', `${this.dateISO}_${dormId}`], { date: this.dateISO, dormId, ...prevVal });
      this.app.toast('ย้อนกลับสถานะรับส่งหอแล้วค่ะ', 'info');
    });
  },

  /* ========================================================================
   * แท็บ 2: ป้อมยาม (รับเข้าเช้า + ส่งกลับเย็น)
   * ======================================================================== */
  filterGateDomList(qVal) {
    this.search = qVal;
    const q = qVal.trim().toLowerCase();
    const box = document.getElementById('dutyGateList');
    if (!box) return;
    box.querySelectorAll('[data-gate-row]').forEach(el => {
      const hay = el.getAttribute('data-hay') || '';
      el.style.display = (!q || hay.includes(q)) ? '' : 'none';
    });
  },

  renderGateTab(root) {
    const locked = this.isReadOnly();
    const recs = this.gateDoc?.records || {};
    const q = this.search.trim().toLowerCase();
    const presentCnt = this.dayStudents.filter(st => ['PRESENT','LATE'].includes(recs[st.id]?.status)).length;
    const lateCnt = this.dayStudents.filter(st => recs[st.id]?.status === 'LATE').length;
    const waitingOut = this.dayStudents.filter(st => {
      const r = recs[st.id];
      return r && ['PRESENT','LATE'].includes(r.status) && !r.dismissed && !r.earlyLeave && !r.inInfirmary;
    });
    const dismissedList = this.dayStudents.filter(st => {
      const r = recs[st.id];
      return r && (r.dismissed || r.earlyLeave);
    });

    const baseList = this.gateMode === 'out'
      ? waitingOut
      : (this.onlyUnfilledGate
        ? this.dayStudents.filter(st => !recs[st.id]?.status)
        : this.dayStudents);

    const atkDay = this.isAtkDay();
    const isWknd = isWeekendISO(this.dateISO);
    const holLabel = getHolidayLabel(this.dateISO, this.app.getCfg().holidays || []);
    const canAct = !locked && !isWknd;

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        ${isWknd ? `
          <div class="soft-card p-3.5 bg-rose-50 text-rose-900 flex items-center gap-2.5">
            <i data-lucide="lock" class="w-4 h-4 text-rose-600 shrink-0"></i>
            <div><p class="font-bold">วันหยุดเสาร์–อาทิตย์</p><p class="text-[11px] text-rose-800">ปิดการบันทึกข้อมูลป้อมยามในวันเสาร์–อาทิตย์ค่ะ</p></div>
          </div>
        ` : holLabel ? `
          <div class="soft-card p-3.5 bg-amber-50 text-amber-950 flex items-center gap-2.5">
            <i data-lucide="calendar-off" class="w-4 h-4 text-amber-600 shrink-0"></i>
            <div><p class="font-bold">แจ้งเตือนวันหยุด: ${esc(holLabel)}</p><p class="text-[11px] text-amber-800">วันนี้ตรงกับวันหยุดโรงเรียน/ราชการในปฏิทินระบบ</p></div>
          </div>
        ` : ''}

        <section class="rounded-[28px] p-5 shadow-card space-y-3 text-[#203A3C]" style="background:#DCF0F3;">
          <div>
            <div class="flex items-center justify-between gap-2">
              <span class="inline-block px-2.5 py-0.5 rounded-full bg-white/75 text-[11px] font-bold">${formatThaiDate(this.dateISO, true)}</span>
              ${atkDay ? '<span class="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10.5px] font-bold">วันตรวจ ATK ประจำสัปดาห์</span>' : ''}
            </div>
            <h2 class="font-hero font-bold text-2xl pt-1.5 leading-none tnums">${presentCnt}<span class="text-sm font-sans font-semibold text-[#203A3C]/75"> / ${this.dayStudents.length} คน มาเรียน</span></h2>
            <p class="text-[#203A3C]/80 font-semibold mt-1 tnums">มาสาย ${lateCnt} · รอกลับเย็น ${waitingOut.length} · รับกลับแล้ว ${dismissedList.length}</p>
          </div>

          <div class="bg-[#EBF1F6]/90 p-1 rounded-2xl grid grid-cols-2 gap-1">
            <button type="button" onclick="window.ROLE_DUTY.gateMode='in';window.APP.render();" class="py-2 rounded-xl transition ${this.gateMode==='in'?'bg-white text-ink font-bold shadow-2xs':'text-muted font-semibold'}">รับเข้าเช้า</button>
            <button type="button" onclick="window.ROLE_DUTY.gateMode='out';window.APP.render();" class="py-2 rounded-xl transition tnums ${this.gateMode==='out'?'bg-white text-ink font-bold shadow-2xs':'text-muted font-semibold'}">ส่งกลับเย็น (${waitingOut.length})</button>
          </div>
        </section>

        <div class="space-y-2">
          <div class="relative">
            <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2"></i>
            <input type="text" value="${esc(this.search)}" oninput="window.ROLE_DUTY.filterGateDomList(this.value)" placeholder="ค้นหาชื่อเล่น ชื่อจริง หรือห้อง..." class="w-full h-11 bg-white rounded-2xl pl-10 pr-4 text-sm outline-none shadow-2xs" />
          </div>
          ${this.gateMode === 'in' ? `
            <div class="grid grid-cols-2 gap-2">
              <button type="button" onclick="window.ROLE_DUTY.onlyUnfilledGate=!window.ROLE_DUTY.onlyUnfilledGate;window.APP.render();" class="h-9 rounded-2xl font-bold transition ${this.onlyUnfilledGate ? 'bg-amber-600 text-white' : 'bg-white text-ink shadow-2xs'}">
                ${this.onlyUnfilledGate ? 'เฉพาะยังไม่มา ✓' : 'เฉพาะยังไม่มา'}
              </button>
              <button type="button" onclick="window.ROLE_DUTY.copyGateSummaryLine()" class="h-9 rounded-2xl bg-white text-ink font-bold flex items-center justify-center gap-1 shadow-2xs active:scale-[0.98] transition">
                <i data-lucide="copy" class="w-3.5 h-3.5 text-[#3F8897]"></i> คัดลอกสรุปส่ง LINE
              </button>
            </div>
          ` : ''}
        </div>

        <section id="dutyGateList" class="soft-card overflow-hidden divide-y divide-line/60">
          ${baseList.map(st => {
            const r = recs[st.id];
            const arrived = r && ['PRESENT','LATE'].includes(r.status);
            const hay = `${st.nickname} ${st.fullName || ''} ${st.fullNameNoTitle} ${st.className}`.toLowerCase();
            const hide = (q && !hay.includes(q)) ? 'style="display:none;"' : '';

            return `
              <div data-gate-row data-hay="${esc(hay)}" ${hide} class="p-3.5 bg-white flex items-center justify-between gap-2">
                <div class="flex items-center gap-2.5 min-w-0">
                  ${avatarHTML(st, 'sm')}
                  <div class="min-w-0">
                    <p class="font-bold text-sm text-ink truncate">${esc(formatStudentLabel(st, 'card'))}</p>
                    <div class="flex flex-wrap items-center gap-1.5 text-[11px] text-muted mt-0.5 tnums">
                      <span>(${esc(st.className)})</span>
                      ${(st.noonMeds || []).length ? '<span class="px-1.5 py-0.2 rounded-full bg-sky-50 text-sky-700 font-semibold">มียากลางวัน</span>' : ''}
                      ${r?.arrivedAt ? `<span>เข้า ${r.arrivedAt} น.</span>` : ''}
                      ${r?.dropoffBy ? `<span>· ${esc(r.dropoffBy)}</span>` : ''}
                      ${r?.earlyLeave ? '<span class="px-1.5 py-0.2 rounded-full bg-rose-50 text-rose-700 font-semibold">กลับก่อนเวลา</span>' : ''}
                    </div>
                  </div>
                </div>

                ${!canAct ? `
                  <span class="shrink-0 px-2.5 py-1 rounded-xl text-[11px] font-bold ${arrived ? (r.status==='LATE'?'bg-amber-100 text-amber-900':'bg-emerald-50 text-emerald-700') : 'bg-[#EBF1F6] text-muted'}">${arrived ? (r.status==='LATE'?'มาสาย':'มาเรียน') : 'ยังไม่มา'}</span>
                ` : this.gateMode === 'out' ? `
                  <button type="button" onclick="window.ROLE_DUTY.openGateDismissSheet('${esc(st.id)}')" class="shrink-0 h-9 px-3.5 rounded-xl bg-emerald-600 text-white font-bold active:scale-95 transition">ส่งกลับ</button>
                ` : arrived ? `
                  <button type="button" onclick="window.ROLE_DUTY.openGateCheckinSheet('${esc(st.id)}')" class="shrink-0 h-9 px-3 rounded-xl font-bold ${r.status==='LATE'?'bg-amber-100 text-amber-900':'bg-emerald-50 text-emerald-700'}">${r.status==='LATE'?'มาสาย ✓':'มาแล้ว ✓'}</button>
                ` : `
                  <button type="button" onclick="window.ROLE_DUTY.openGateCheckinSheet('${esc(st.id)}')" class="shrink-0 h-9 px-3.5 rounded-xl bg-[#203A3C] text-white font-bold active:scale-95 transition">รับเข้า</button>
                `}
              </div>
            `;
          }).join('') || '<div class="p-8 text-center text-muted bg-white">ไม่มีรายชื่อในรายการนี้</div>'}
        </section>

        ${this.gateMode === 'out' && dismissedList.length ? `
          <section class="soft-card overflow-hidden">
            <div class="px-4 py-2.5 bg-[#EBF1F6] flex items-center justify-between">
              <h3 class="font-bold text-sm text-ink tnums">รับกลับแล้ว (${dismissedList.length} คน)</h3>
            </div>
            <div class="divide-y divide-line/60 bg-white">
              ${dismissedList.map(st => {
                const r = recs[st.id] || {};
                return `
                  <div class="p-3 flex items-center justify-between gap-2">
                    <div class="min-w-0">
                      <p class="font-bold text-ink truncate">${esc(formatStudentLabel(st, 'card'))}</p>
                      <p class="text-[11px] text-muted tnums">(${esc(st.className)}) · ${r.earlyLeave ? `กลับก่อนเวลา ${r.earlyLeaveAt || ''} น.` : `รับกลับ ${r.dismissedAt || ''} น.`}${r.pickupBy ? ` (${esc(r.pickupBy)})` : ''}</p>
                    </div>
                    ${canAct ? `<button type="button" onclick="window.ROLE_DUTY.undoDismissDayStudent('${esc(st.id)}')" class="shrink-0 h-8 px-3 rounded-xl bg-rose-50 text-rose-700 font-bold">ยกเลิก</button>` : ''}
                  </div>
                `;
              }).join('')}
            </div>
          </section>
        ` : ''}
      </div>
    `;
  },

  openGateCheckinSheet(sid) {
    if (this.isReadOnly()) return this.app.toast('ข้อมูลย้อนหลังถูกล็อกแล้วค่ะ', 'error');
    if (isWeekendISO(this.dateISO)) return this.app.toast('ปิดการบันทึกป้อมยามในวันเสาร์–อาทิตย์ค่ะ', 'error');
    const st = this.dayStudents.find(x => x.id === sid);
    const old = this.gateDoc?.records?.[sid] || {};
    const bc = old.bodyCheck || {};
    this.gateSheetDraft = {
      mode: 'in',
      sid,
      wasArrived: ['PRESENT', 'LATE', 'ABSENT_POS'].includes(old.status),
      timeVal: old.arrivedAt || nowHHMM(),
      medReceived: old.medReceived ?? ((st.noonMeds || []).length > 0),
      bagOk: old.bagOk ?? true,
      tempOk: bc.tempOk ?? (old.bodyOk ?? true),
      respOk: bc.respOk ?? true,
      skinOk: bc.skinOk ?? true,
      hygieneOk: bc.hygieneOk ?? true,
      hasWound: bc.hasWound ?? false,
      woundNote: bc.woundNote || old.bodyNote || '',
      otherNote: bc.otherNote || '',
      guardian: old.dropoffBy || 'บิดา',
      guardianOther: old.dropoffOther || '',
      showAtk: this.isAtkDay() || Boolean(old.atkStatus && old.atkStatus !== 'PASS'),
      atkStatus: old.atkStatus || 'PASS',
      positiveDiseases: [...(old.positiveDiseases || [])]
    };
    this.renderGateFormSheet(st);
  },

  openGateDismissSheet(sid) {
    if (this.isReadOnly()) return this.app.toast('ข้อมูลย้อนหลังถูกล็อกแล้วค่ะ', 'error');
    if (isWeekendISO(this.dateISO)) return this.app.toast('ปิดการบันทึกป้อมยามในวันเสาร์–อาทิตย์ค่ะ', 'error');
    const st = this.dayStudents.find(x => x.id === sid);
    const old = this.gateDoc?.records?.[sid] || {};
    const bc = old.dismissBodyCheck || {};
    this.gateSheetDraft = {
      mode: 'out',
      sid,
      timeVal: nowHHMM(),
      hasNoonMed: Boolean((st.noonMeds || []).length || old.medReceived),
      medReturned: old.medReturned ?? false,
      tempOk: bc.tempOk ?? true,
      respOk: bc.respOk ?? true,
      skinOk: bc.skinOk ?? true,
      hygieneOk: bc.hygieneOk ?? true,
      hasWound: bc.hasWound ?? false,
      woundNote: bc.woundNote || '',
      otherNote: bc.otherNote || '',
      guardian: old.pickupBy || old.dropoffBy || 'บิดา',
      guardianOther: old.pickupOther || ''
    };
    this.renderGateFormSheet(st);
  },

  markAllNormalDraftDom() {
    const d = this.gateSheetDraft;
    if (!d) return;
    d.tempOk = true;
    d.respOk = true;
    d.skinOk = true;
    d.hygieneOk = true;
    d.hasWound = false;
    d.woundNote = '';
    if (d.mode === 'in') {
      d.bagOk = true;
      d.atkStatus = 'PASS';
      d.positiveDiseases = [];
    }
    ['gateChkTemp', 'gateChkResp', 'gateChkSkin', 'gateChkHygiene', 'gateChkBag'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.checked = true;
    });
    this.setGateWoundDom(false);
    if (d.mode === 'in') this.setGateAtkStatusDom('PASS');
  },

  setGateWoundDom(hasWound) {
    if (!this.gateSheetDraft) return;
    this.gateSheetDraft.hasWound = hasWound;
    const bNo = document.getElementById('gateBtnNoWound');
    const bYes = document.getElementById('gateBtnHasWound');
    const inp = document.getElementById('gateWoundNoteInp');
    if (bNo) bNo.className = `h-9 rounded-xl font-bold ${!hasWound ? 'bg-[#203A3C] text-white' : 'bg-white text-ink'}`;
    if (bYes) bYes.className = `h-9 rounded-xl font-bold ${hasWound ? 'bg-rose-600 text-white' : 'bg-white text-ink'}`;
    if (inp) inp.classList.toggle('hidden', !hasWound);
  },

  setGateGuardianDom(g) {
    if (!this.gateSheetDraft) return;
    this.gateSheetDraft.guardian = g;
    document.querySelectorAll('[data-gate-guard]').forEach(btn => {
      const on = btn.getAttribute('data-gate-guard') === g;
      btn.className = `px-3 h-8 rounded-xl font-bold transition ${on ? 'bg-[#203A3C] text-white' : 'bg-white text-ink'}`;
    });
    const inp = document.getElementById('gateGuardOtherInp');
    if (inp) inp.classList.toggle('hidden', g !== 'อื่นๆ');
  },

  setGateAtkStatusDom(k) {
    if (!this.gateSheetDraft) return;
    this.gateSheetDraft.atkStatus = k;
    document.querySelectorAll('[data-gate-atk]').forEach(btn => {
      const cur = btn.getAttribute('data-gate-atk');
      const on = cur === k;
      btn.className = `h-9 rounded-xl font-bold transition ${on ? (cur === 'POS' ? 'bg-rose-600 text-white' : 'bg-[#203A3C] text-white') : 'bg-white text-ink'}`;
    });
    const box = document.getElementById('gateAtkDisWrap');
    if (box) box.classList.toggle('hidden', k !== 'POS');
  },

  toggleGateDisDom(dis, btnEl) {
    const arr = this.gateSheetDraft.positiveDiseases;
    const i = arr.indexOf(dis);
    const nowOn = i === -1;
    if (nowOn) arr.push(dis); else arr.splice(i, 1);
    if (btnEl) {
      btnEl.className = `h-9 rounded-xl font-bold transition ${nowOn ? 'bg-rose-600 text-white' : 'bg-rose-50 text-rose-700'}`;
      btnEl.textContent = `${nowOn ? '✓ ' : ''}${dis}`;
    }
  },

  showGateAtkSectionDom() {
    if (!this.gateSheetDraft) return;
    this.gateSheetDraft.showAtk = true;
    const btn = document.getElementById('gateShowAtkBtn');
    const sec = document.getElementById('gateAtkSection');
    if (btn) btn.classList.add('hidden');
    if (sec) sec.classList.remove('hidden');
  },

  renderGateFormSheet(st) {
    const d = this.gateSheetDraft;
    const isIn = d.mode === 'in';

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="flex items-center gap-2.5 min-w-0">
          ${avatarHTML(st, 'sm')}
          <div class="min-w-0">
            <h3 class="font-bold text-base text-ink truncate">${isIn ? 'รับเข้าโรงเรียน' : 'ส่งกลับบ้านเย็น'} · ${esc(st.nickname)}</h3>
            <p class="text-xs text-muted truncate">${esc(formatStudentLabel(st, 'summary'))}</p>
          </div>
        </div>
        <button type="button" onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>

      <div class="p-4 space-y-3 overflow-y-auto flex-1 text-xs">
        <div class="flex items-center gap-2">
          <button type="button" onclick="window.ROLE_DUTY.markAllNormalDraftDom()" class="flex-1 h-10 rounded-2xl bg-emerald-50 text-emerald-700 font-bold active:scale-[0.98] transition">✓ ปกติทั้งหมด (ติ๊กครบทุกข้อ)</button>
          <input type="time" value="${esc(d.timeVal)}" onchange="window.ROLE_DUTY.gateSheetDraft.timeVal=this.value;" class="h-10 px-2.5 rounded-2xl bg-[#EBF1F6] font-bold tnums text-ink outline-none" />
        </div>

        ${isIn && (st.noonMeds || []).length ? `
          <div class="p-3 rounded-2xl bg-[#F2F7FD] space-y-1.5">
            <p class="font-bold text-ink">ยากลางวัน</p>
            ${st.noonMeds.map(m => `<p>• ${esc(m.name)} (${esc(m.dose)})</p>`).join('')}
            <label class="flex items-center gap-2 pt-1 font-semibold text-ink"><input type="checkbox" ${d.medReceived?'checked':''} onchange="window.ROLE_DUTY.gateSheetDraft.medReceived=this.checked;" class="w-4 h-4 accent-emerald-600" /> รับฝากยากลางวันแล้ว</label>
          </div>
        ` : ''}

        ${!isIn && d.hasNoonMed ? `
          <label class="flex items-center justify-between p-3 rounded-2xl bg-sky-50 font-bold text-sky-900">
            <span>คืนยากลางวัน (กรณีมียาเหลือจากเที่ยง)</span>
            <input type="checkbox" ${d.medReturned?'checked':''} onchange="window.ROLE_DUTY.gateSheetDraft.medReturned=this.checked;" class="w-5 h-5 accent-sky-600" />
          </label>
        ` : ''}

        <div class="p-3 rounded-2xl bg-[#F2F7FD] space-y-2">
          <p class="font-bold text-ink">ตรวจร่างกายเบื้องต้น</p>
          <label class="flex items-center justify-between font-medium text-ink"><span>1. อุณหภูมิร่างกายปกติ</span><input id="gateChkTemp" type="checkbox" ${d.tempOk?'checked':''} onchange="window.ROLE_DUTY.gateSheetDraft.tempOk=this.checked;" class="w-4 h-4 accent-emerald-600" /></label>
          <label class="flex items-center justify-between font-medium text-ink"><span>2. ไม่มีอาการทางเดินหายใจ (ไอ น้ำมูก เจ็บคอ)</span><input id="gateChkResp" type="checkbox" ${d.respOk?'checked':''} onchange="window.ROLE_DUTY.gateSheetDraft.respOk=this.checked;" class="w-4 h-4 accent-emerald-600" /></label>
          <label class="flex items-center justify-between font-medium text-ink"><span>3. ไม่มีผื่นแดง ตุ่มน้ำใส (ผิวหนัง มือ เท้า ปาก)</span><input id="gateChkSkin" type="checkbox" ${d.skinOk?'checked':''} onchange="window.ROLE_DUTY.gateSheetDraft.skinOk=this.checked;" class="w-4 h-4 accent-emerald-600" /></label>
          <label class="flex items-center justify-between font-medium text-ink"><span>4. สุขอนามัยพื้นฐานเรียบร้อย (เล็บ ผม เสื้อผ้า)</span><input id="gateChkHygiene" type="checkbox" ${d.hygieneOk?'checked':''} onchange="window.ROLE_DUTY.gateSheetDraft.hygieneOk=this.checked;" class="w-4 h-4 accent-emerald-600" /></label>
          ${isIn ? `<label class="flex items-center justify-between font-medium text-ink"><span>5. ของใช้และกระเป๋าครบปกติ</span><input id="gateChkBag" type="checkbox" ${d.bagOk?'checked':''} onchange="window.ROLE_DUTY.gateSheetDraft.bagOk=this.checked;" class="w-4 h-4 accent-emerald-600" /></label>` : ''}

          <div class="pt-1 space-y-1.5">
            <p class="font-semibold text-ink">${isIn ? '6' : '5'}. ตรวจสอบร่องรอยบาดแผล</p>
            <div class="grid grid-cols-2 gap-1.5">
              <button id="gateBtnNoWound" type="button" onclick="window.ROLE_DUTY.setGateWoundDom(false)" class="h-9 rounded-xl font-bold ${!d.hasWound?'bg-[#203A3C] text-white':'bg-white text-ink'}">ไม่มีบาดแผล</button>
              <button id="gateBtnHasWound" type="button" onclick="window.ROLE_DUTY.setGateWoundDom(true)" class="h-9 rounded-xl font-bold ${d.hasWound?'bg-rose-600 text-white':'bg-white text-ink'}">มีบาดแผล</button>
            </div>
            <input id="gateWoundNoteInp" type="text" value="${esc(d.woundNote)}" oninput="window.ROLE_DUTY.gateSheetDraft.woundNote=this.value;" placeholder="ระบุตำแหน่งและลักษณะบาดแผล..." class="${d.hasWound ? '' : 'hidden'} w-full h-10 bg-white rounded-xl px-3 text-sm outline-none" />
            <input type="text" value="${esc(d.otherNote)}" oninput="window.ROLE_DUTY.gateSheetDraft.otherNote=this.value;" placeholder="อื่นๆ / หมายเหตุเพิ่มเติม (ถ้ามี)..." class="w-full h-9 bg-white rounded-xl px-3 text-xs outline-none" />
          </div>
        </div>

        <div class="p-3 rounded-2xl bg-[#F2F7FD] space-y-2">
          <p class="font-bold text-ink">${isIn ? 'ผู้มาส่ง' : 'ผู้มารับกลับ'}</p>
          <div class="flex flex-wrap gap-1.5">
            ${GUARDIAN_TYPES.map(g => `
              <button type="button" data-gate-guard="${g}" onclick="window.ROLE_DUTY.setGateGuardianDom('${g}')" class="px-3 h-8 rounded-xl font-bold transition ${d.guardian===g?'bg-[#203A3C] text-white':'bg-white text-ink'}">${g}</button>
            `).join('')}
          </div>
          <input id="gateGuardOtherInp" type="text" value="${esc(d.guardianOther)}" oninput="window.ROLE_DUTY.gateSheetDraft.guardianOther=this.value;" placeholder="ระบุความสัมพันธ์..." class="${d.guardian === 'อื่นๆ' ? '' : 'hidden'} w-full h-9 bg-white rounded-xl px-3 text-xs outline-none" />
        </div>

        ${isIn ? `
          <button id="gateShowAtkBtn" type="button" onclick="window.ROLE_DUTY.showGateAtkSectionDom()" class="${d.showAtk ? 'hidden' : ''} w-full h-9 rounded-2xl bg-[#EBF1F6] text-ink font-semibold">+ บันทึกผลตรวจ ATK เพิ่มเติม</button>
          <div id="gateAtkSection" class="${d.showAtk ? '' : 'hidden'} p-3 rounded-2xl bg-[#F2F7FD] space-y-1.5">
            <p class="font-bold text-ink">ผลตรวจ ATK</p>
            <div class="grid grid-cols-3 gap-1.5">
              ${[['PASS','ผ่าน'],['PENDING','รอผล'],['POS','พบเชื้อ']].map(([k, lbl]) => `
                <button type="button" data-gate-atk="${k}" onclick="window.ROLE_DUTY.setGateAtkStatusDom('${k}')" class="h-9 rounded-xl font-bold transition ${d.atkStatus===k?(k==='POS'?'bg-rose-600 text-white':'bg-[#203A3C] text-white'):'bg-white text-ink'}">${lbl}</button>
              `).join('')}
            </div>
            <div id="gateAtkDisWrap" class="${d.atkStatus === 'POS' ? '' : 'hidden'} grid grid-cols-2 gap-1.5 pt-1">
              ${ATK_DISEASES.map(dis => {
                const on = d.positiveDiseases.includes(dis);
                return `<button type="button" onclick="window.ROLE_DUTY.toggleGateDisDom('${dis}',this)" class="h-9 rounded-xl font-bold transition ${on?'bg-rose-600 text-white':'bg-rose-50 text-rose-700'}">${on?'✓ ':''}${dis}</button>`;
              }).join('')}
            </div>
          </div>
        ` : ''}
      </div>

      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb flex gap-2">
        ${isIn && d.wasArrived ? `<button type="button" onclick="window.ROLE_DUTY.cancelGateCheckin('${esc(st.id)}')" class="h-11 px-4 rounded-2xl bg-rose-50 text-rose-700 font-bold text-xs">ยกเลิกรับเข้า</button>` : ''}
        <button type="button" onclick="window.ROLE_DUTY.${isIn ? 'confirmGateCheckin()' : 'confirmGateDismiss()'}" class="flex-1 h-11 rounded-2xl ${isIn ? 'bg-[#203A3C]' : 'bg-emerald-600'} text-white font-bold text-sm">
          ${isIn ? 'บันทึกรับเข้า' : 'บันทึกส่งกลับบ้าน'}
        </button>
      </div>
    `, false);
  },

  async cancelGateCheckin(sid) {
    if (this.isReadOnly()) return;
    const st = this.dayStudents.find(x => x.id === sid);
    const resetRec = { status: '', arrivedAt: '', dismissed: false, earlyLeave: false, bodyOk: true, bodyNote: '' };
    await FB.saveDocMerge(['dailyGate', this.dateISO], {
      date: this.dateISO,
      records: { [sid]: resetRec }
    });
    await this.syncDaySummary({ ...(this.gateDoc?.records || {}), [sid]: resetRec });
    this.app.closeSheet(true);
    this.app.toast(`ยกเลิกการรับเข้า (${st?.nickname || ''}) แล้วค่ะ`, 'info');
  },

  async confirmGateCheckin() {
    if (this.isReadOnly()) return;
    const d = this.gateSheetDraft;
    const st = this.dayStudents.find(x => x.id === d.sid);
    const prevRec = { ...(this.gateDoc?.records?.[st.id] || { status: '', arrivedAt: '' }) };
    const tVal = d.timeVal || nowHHMM();
    const isLate = tVal > (this.app.getCfg().lateTime || '08:00');
    const bodyOk = d.tempOk && d.respOk && d.skinOk && d.hygieneOk && !d.hasWound;
    const bodyNote = [
      !d.tempOk ? 'อุณหภูมิผิดปกติ' : '',
      !d.respOk ? 'มีอาการทางเดินหายใจ' : '',
      !d.skinOk ? 'มีผื่น/ตุ่มน้ำใส' : '',
      !d.hygieneOk ? 'สุขอนามัยไม่เรียบร้อย' : '',
      d.hasWound ? `แผล: ${d.woundNote.trim() || 'ระบุมีบาดแผล'}` : '',
      d.otherNote.trim()
    ].filter(Boolean).join(', ');

    const dropoffBy = d.guardian === 'อื่นๆ' ? (d.guardianOther.trim() || 'อื่นๆ') : d.guardian;
    const record = {
      status: d.atkStatus === 'POS' ? 'ABSENT_POS' : (isLate ? 'LATE' : 'PRESENT'),
      arrivedAt: tVal,
      medReceived: d.medReceived,
      bagOk: d.bagOk,
      bodyOk,
      bodyNote,
      bodyCheck: {
        tempOk: d.tempOk, respOk: d.respOk, skinOk: d.skinOk,
        hygieneOk: d.hygieneOk, hasWound: d.hasWound,
        woundNote: d.woundNote.trim(), otherNote: d.otherNote.trim()
      },
      dropoffBy,
      dropoffOther: d.guardianOther.trim(),
      atkStatus: d.showAtk ? d.atkStatus : 'PASS',
      positiveDiseases: d.showAtk ? [...d.positiveDiseases] : []
    };

    await FB.saveDocMerge(['dailyGate', this.dateISO], {
      date: this.dateISO,
      records: { [st.id]: record }
    });

    if (record.atkStatus === 'POS' && record.positiveDiseases.length) {
      await FB.addCollectionDoc('pathogenLogs', {
        date: this.dateISO,
        studentId: st.id,
        studentName: formatStudentLabel(st, 'summary'),
        dormId: '',
        className: st.className || '',
        diseases: record.positiveDiseases,
        source: 'คัดกรองป้อมยาม'
      });
    }

    await this.syncDaySummary({ ...(this.gateDoc?.records || {}), [st.id]: record });
    this.app.closeSheet(true);
    showUndoToast(`รับเข้า ${st.nickname} (${tVal} น.) แล้ว`, async () => {
      await FB.saveDocMerge(['dailyGate', this.dateISO], { date: this.dateISO, records: { [st.id]: prevRec } });
      await this.syncDaySummary({ ...(this.gateDoc?.records || {}), [st.id]: prevRec });
      this.app.toast(`ยกเลิกการรับเข้า ${st.nickname} แล้วค่ะ`, 'info');
    });
  },

  async confirmGateDismiss() {
    if (this.isReadOnly()) return;
    const d = this.gateSheetDraft;
    const st = this.dayStudents.find(x => x.id === d.sid);
    const tVal = d.timeVal || nowHHMM();
    const pickupBy = d.guardian === 'อื่นๆ' ? (d.guardianOther.trim() || 'อื่นๆ') : d.guardian;

    await FB.saveDocMerge(['dailyGate', this.dateISO], {
      date: this.dateISO,
      records: {
        [st.id]: {
          dismissed: true,
          dismissedAt: tVal,
          pickupBy,
          pickupOther: d.guardianOther.trim(),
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
    showUndoToast(`ส่ง ${st?.nickname || ''} กลับบ้าน (${tVal} น.) แล้ว`, async () => {
      await this.undoDismissDayStudent(st.id);
    });
  },

  async undoDismissDayStudent(sid) {
    if (this.isReadOnly()) return;
    await FB.saveDocMerge(['dailyGate', this.dateISO], {
      date: this.dateISO,
      records: { [sid]: { dismissed: false, dismissedAt: '', earlyLeave: false, earlyLeaveAt: '' } }
    });
    this.app.toast('ดึงรายชื่อกลับเข้าคิวแล้วค่ะ', 'info');
  },

  copyGateSummaryLine() {
    const recs = this.gateDoc?.records || {};
    const lateList = this.dayStudents.filter(st => recs[st.id]?.status === 'LATE');
    const notArrived = this.dayStudents.filter(st => !recs[st.id]?.status);
    const presentCnt = this.dayStudents.filter(st => ['PRESENT', 'LATE'].includes(recs[st.id]?.status)).length;
    const particle = this.app.profile?.particle || 'ค่ะ';
    const periodLbl = getAutoReportPeriodLabel();

    const lines = [
      `เรียนผู้บริหาร ครูประจำชั้น และคณะครูทุกท่าน`,
      '',
      `ป้อมยาม (ครูเวรประจำวัน) ขออนุญาตแจ้งสรุปยอดนักเรียนไป-กลับ (${periodLbl})`,
      `วันที่ ${formatThaiDate(this.dateISO, true)}`,
      `มาเรียนแล้ว ${presentCnt}/${this.dayStudents.length} คน (มาสาย ${lateList.length} คน · ยังไม่มา ${notArrived.length} คน)`,
      ''
    ];
    if (lateList.length) {
      lines.push(`• นักเรียนมาสาย (${lateList.length} คน):`);
      lateList.forEach((st, i) => lines.push(`  ${i + 1}. ${formatStudentLabel(st, 'summary')} เข้า ${recs[st.id]?.arrivedAt || '-'} น.`));
      lines.push('');
    }
    if (notArrived.length) {
      lines.push(`• ยังไม่เข้าโรงเรียน (${notArrived.length} คน):`);
      notArrived.forEach((st, i) => lines.push(`  ${i + 1}. ${formatStudentLabel(st, 'summary')}`));
      lines.push('');
    }
    lines.push(`ขอบคุณ${particle} 🙏🏻`);
    this.app.copyText(lines.join('\n'));
  },

  async syncDaySummary(records) {
    let present = 0, late = 0, absent = 0;
    this.dayStudents.forEach(st => {
      const s = records[st.id]?.status;
      if (s === 'PRESENT') present++;
      else if (s === 'LATE') late++;
      else absent++;
    });
    await updateDailySummaryDay(this.dateISO, { total: this.dayStudents.length, present, late, absent });
  },

  /* ========================================================================
   * หน้าเดี่ยวครูกีฬาปรับพฤติกรรมเย็น
   * ======================================================================== */
  renderSportTab(root) {
    const locked = this.isReadOnly();
    const entries = this.sportDoc?.entries || [];
    const active = entries.filter(e => !e.sentToDorm);
    const returned = entries.filter(e => e.sentToDorm);

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        <section class="rounded-[28px] p-5 shadow-card space-y-3 text-[#203A3C]" style="background:#FAD564;">
          <div>
            <span class="inline-block px-2.5 py-0.5 rounded-full bg-white/75 text-[11px] font-bold">${formatThaiDate(this.dateISO, true)}</span>
            <h2 class="font-hero font-bold text-2xl pt-1.5 leading-none tnums">${entries.length} คน <span class="text-sm font-sans font-semibold text-[#203A3C]/75">ลงสนามเย็น</span></h2>
            <p class="text-[#203A3C]/80 font-semibold mt-1 tnums">อยู่ในสนาม ${active.length} · ส่งกลับหอแล้ว ${returned.length}</p>
          </div>
          ${!locked ? `
            <div class="grid grid-cols-2 gap-2">
              <button type="button" onclick="window.ROLE_DUTY.openAddSportSheet()" class="h-11 rounded-2xl bg-[#203A3C] text-white font-bold text-xs flex items-center justify-center gap-1.5 active:scale-95 transition">
                <i data-lucide="user-plus" class="w-4 h-4"></i> เพิ่มเข้าสนาม
              </button>
              <button type="button" onclick="window.ROLE_DUTY.sendAllSportToDorms()" ${active.length ? '' : 'disabled'} class="h-11 rounded-2xl bg-white/85 text-ink font-bold text-xs active:scale-95 transition ${active.length ? '' : 'opacity-50'}">
                ส่งกลับหอทั้งหมด (${active.length})
              </button>
            </div>
          ` : ''}
        </section>

        <section class="soft-card overflow-hidden divide-y divide-line/60">
          ${entries.map(e => {
            const dm = getDorm(e.dormId);
            const st = (this.dormStudentsMap[e.dormId] || []).find(x => x.id === e.studentId) || e;
            return `
              <div class="p-3.5 bg-white flex items-center justify-between gap-2">
                <div class="min-w-0">
                  <p class="font-bold text-sm text-ink truncate">${esc(formatStudentLabel(st, 'card'))}</p>
                  <div class="flex items-center gap-1.5 mt-0.5">
                    <span class="text-muted">(${esc(e.className)})</span>
                    <span class="px-2 py-0.5 rounded-full font-semibold text-[10.5px]" style="background:${dm.soft};color:${dm.main};">หอ${dm.short}</span>
                  </div>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  ${e.dormConfirmed
                    ? '<span class="px-2.5 py-1 rounded-xl bg-emerald-50 text-emerald-700 font-bold">เข้าหอแล้ว ✓</span>'
                    : e.sentToDorm
                      ? (locked
                          ? '<span class="px-2.5 py-1 rounded-xl bg-amber-50 text-amber-900 font-bold">รอหอกดรับ</span>'
                          : `<button type="button" onclick="window.ROLE_DUTY.undoSendOneSport('${esc(e.studentId)}')" class="h-8 px-2.5 rounded-xl bg-amber-50 text-amber-900 font-bold">รอหอกดรับ · ยกเลิก</button>`)
                      : (locked
                          ? '<span class="px-2.5 py-1 rounded-xl bg-[#EBF1F6] text-muted font-bold">อยู่ในสนาม</span>'
                          : `<button type="button" onclick="window.ROLE_DUTY.sendOneSportToDorm('${esc(e.studentId)}')" class="h-9 px-3 rounded-xl bg-[#203A3C] text-white font-bold">ส่งกลับหอ</button>
                             <button type="button" onclick="window.ROLE_DUTY.removeStudentFromSport('${esc(e.studentId)}')" class="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center"><i data-lucide="trash-2" class="w-4 h-4"></i></button>`)
                  }
                </div>
              </div>
            `;
          }).join('') || '<div class="p-8 text-center text-muted bg-white">ยังไม่มีนักเรียนลงสนามเย็นวันนี้</div>'}
        </section>
      </div>
    `;
  },

  openAddSportSheet() {
    if (this.isReadOnly()) return;
    this.sportAddSearch = '';
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <h3 class="font-bold text-base text-ink">เพิ่มนักเรียนเข้ากีฬาเย็น</h3>
        <button type="button" onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="px-4 pt-3 pb-2 bg-white shrink-0">
        <input type="text" value="" oninput="window.ROLE_DUTY.updateAddSportList(this.value)" placeholder="พิมพ์ชื่อเล่น ชื่อจริง หรือห้อง..." class="w-full h-10 bg-[#EBF1F6] rounded-2xl px-3.5 text-sm outline-none" />
      </div>
      <div id="dutySportAddList" class="p-4 space-y-2 overflow-y-auto flex-1 text-xs sheet-safe-pb"></div>
    `, false, true);
    this.updateAddSportList('');
  },

  updateAddSportList(qVal) {
    this.sportAddSearch = qVal;
    const box = document.getElementById('dutySportAddList');
    if (!box) return;
    const allBoarders = DORMS.flatMap(dm => this.dormStudentsMap[dm.id] || []);
    const existingIds = new Set((this.sportDoc?.entries || []).map(e => e.studentId));
    const q = qVal.trim().toLowerCase();
    const list = allBoarders.filter(st => !existingIds.has(st.id) && (!q || `${st.nickname} ${st.fullName || ''} ${st.fullNameNoTitle} ${st.className}`.toLowerCase().includes(q))).slice(0, 35);

    box.innerHTML = list.map(st => `
      <button type="button" onclick="window.ROLE_DUTY.addStudentToSport('${esc(st.id)}','${esc(st.dormId)}')" class="w-full p-3 rounded-2xl bg-[#F2F7FD] flex items-center justify-between text-left active:scale-[0.99] transition">
        <div class="min-w-0">
          <p class="font-bold text-sm text-ink truncate">${esc(formatStudentLabel(st, 'card'))}</p>
          <div class="flex items-center gap-1.5 mt-0.5"><span class="text-muted">(${esc(st.className)})</span>${dormTagHTML(st)}</div>
        </div>
        <span class="px-3 py-1.5 rounded-xl bg-[#203A3C] text-white font-bold shrink-0">+ เพิ่ม</span>
      </button>
    `).join('') || '<p class="text-center text-muted py-6">ไม่พบรายชื่อนักเรียนประจำ</p>';
    if (window.lucide) lucide.createIcons();
  },

  async addStudentToSport(sid, dormId) {
    if (this.isReadOnly()) return;
    const st = (this.dormStudentsMap[dormId] || []).find(x => x.id === sid);
    if (!st) return;
    const prev = [...(this.sportDoc?.entries || [])];
    const entries = [...prev, {
      studentId: st.id, nickname: st.nickname, fullName: st.fullName || st.fullNameNoTitle,
      fullNameNoTitle: st.fullNameNoTitle, className: st.className, dormId: st.dormId,
      joinedAt: nowHHMM(), sentToDorm: false, dormConfirmed: false
    }];
    await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries });
    this.updateAddSportList(this.sportAddSearch);
    showUndoToast(`เพิ่ม ${st.nickname} ลงสนามแล้ว`, async () => {
      await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries: prev });
      this.updateAddSportList(this.sportAddSearch);
    });
  },

  async removeStudentFromSport(sid) {
    if (this.isReadOnly()) return;
    const prev = [...(this.sportDoc?.entries || [])];
    const removed = prev.find(e => e.studentId === sid);
    const entries = prev.filter(e => e.studentId !== sid);
    await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries });
    showUndoToast(`นำ ${removed?.nickname || ''} ออกจากสนามแล้ว`, async () => {
      await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries: prev });
    });
  },

  async sendOneSportToDorm(sid) {
    if (this.isReadOnly()) return;
    const prev = [...(this.sportDoc?.entries || [])];
    const target = prev.find(e => e.studentId === sid);
    const entries = prev.map(e => e.studentId === sid ? { ...e, sentToDorm: true, sentAt: nowHHMM() } : e);
    await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries });
    showUndoToast(`ส่ง ${target?.nickname || ''} กลับหอแล้ว`, async () => {
      await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries: prev });
    });
  },

  async undoSendOneSport(sid) {
    if (this.isReadOnly()) return;
    const entries = (this.sportDoc?.entries || []).map(e => e.studentId === sid ? { ...e, sentToDorm: false, sentAt: '' } : e);
    await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries });
    this.app.toast('ยกเลิกการส่งกลับหอแล้วค่ะ', 'info');
  },

  async sendAllSportToDorms() {
    if (this.isReadOnly()) return;
    const prev = [...(this.sportDoc?.entries || [])];
    const entries = prev.map(e => ({ ...e, sentToDorm: true, sentAt: e.sentAt || nowHHMM() }));
    await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries });
    showUndoToast('ส่งกลับหอนอนครบทุกคนแล้ว', async () => {
      await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries: prev });
      this.app.toast('ยกเลิกการส่งกลับหอทั้งหมดแล้วค่ะ', 'info');
    });
  }
};