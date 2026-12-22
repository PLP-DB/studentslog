/**
 * js/role-duty.js (v4.9.14 — Thai Waterlily Native UI · Anti-Flicker Edition)
 * หน้างานจริงของ ครูเวรประจำวัน (รับ–ส่ง 6 หอ / ป้อมยาม ไป-กลับ / กีฬาเย็น) และ ครูกีฬาฯ
 * - ระบบเวรประจำวัน 9 ชุด (แบบ A: 1 วัน = 1 ชุดเวรกลางวัน วนต่อเนื่องไม่เว้นวันหยุด)
 * - โหมดอยู่เวรแทน 1 แตะ + บันทึก Timestamp และชื่อผู้กดจริง (แสดงบนการ์ด 6 หอ + Audit + ภาพรวมผู้บริหาร)
 * - ปุ่มแอ็กชันรับเข้า/ส่งหอสีเข้ม (#203A3C) ตัดกับสีหอชัดเจน พร้อม Undo Toast
 * - Anti-Flicker: scheduleRender() Coalescing, Delayed Skeleton 180ms, Midnight Auto-Lock
 */
import { FB } from './firebase-core.js?v=4.9.14';
import {
  DORMS, esc, getDorm, todayISO, nowHHMM, addDaysISO,
  formatThaiDate, formatThaiDateBE, avatarHTML, sortStudentsMap,
  showUndoToast, openEmergencyCardSheet, THAI_WEEKDAYS_SHORT,
  getWeekDatesISO, weekSwipeAttrs, isDateLocked, renderReadOnlyBannerHTML,
  formatStudentLabel, formatStudentNameHTML, openThaiDatePicker, openThaiTimePicker,
  renderSkeletonListHTML, renderSearchBoxHTML, renderWeekDayRingHTML,
  resolveDailyDutyTeam, getAutoReportPeriodLabel
} from './shared-utils.js?v=4.9.14';

const SPORT_TYPES = ['ฟุตบอล', 'วอลเลย์บอล', 'แบดมินตัน', 'เปตอง', 'กรีฑา/วิ่ง', 'บาสเกตบอล', 'กิจกรรม/ซ้อมกีฬา'];

export const DutyRole = {
  app: null,
  sportOnly: false,
  dateISO: todayISO(),
  tab: 'handover',          // 'handover' | 'gate' | 'sport'
  handoverPeriod: 'morning',// 'morning' | 'evening' (auto < 12:00 = morning)
  subForName: '',           // ชื่อครูที่อยู่เวรแทน (ถ้ามี)
  showSubPicker: false,

  // Data & listeners
  dailyUnsubs: [],
  dutyDoc: null,
  dormPubMap: {},
  gateDoc: null,
  sportDoc: null,
  dayStudents: [],
  boardingStudents: [],
  _studentsLoaded: false,

  // UI filters & drafts
  gateSearch: '',
  gateFilter: 'all',        // 'all' | 'pending' | 'arrived' | 'late' | 'departed' | 'absent'
  gateEditDraft: null,
  sportSearch: '',
  sportDormFilter: 'all',
  sportAddDraft: null,
  weekStatusMap: {},
  _loadedWeekKey: '',
  _loadingDaily: false,
  _showSkeleton: false,
  _skelTimer: null,

  getAutoHandoverPeriod() {
    return nowHHMM() < '12:00' ? 'morning' : 'evening';
  },

  scheduleAppRender() {
    if (!this.app) return;
    if (typeof this.app.scheduleRender === 'function') this.app.scheduleRender();
    else this.app.render();
  },

  getSubStorageKey(iso = this.dateISO) {
    const email = this.app?.profile?.email || 'anon';
    return `plp_duty_sub_${email}_${iso}`;
  },

  loadSavedSubFor() {
    try {
      this.subForName = localStorage.getItem(this.getSubStorageKey()) || '';
    } catch (_) {
      this.subForName = '';
    }
  },

  setSubForName(name) {
    this.subForName = String(name || '').trim();
    this.showSubPicker = false;
    try {
      const k = this.getSubStorageKey();
      if (this.subForName) localStorage.setItem(k, this.subForName);
      else localStorage.removeItem(k);
    } catch (_) {}
    this.app.toast(
      this.subForName ? `ตั้งค่าปฏิบัติหน้าที่แทน ${this.subForName} แล้วค่ะ` : 'กลับสู่โหมดปฏิบัติหน้าที่ในชื่อตนเองแล้วค่ะ',
      'info'
    );
    this.app.render();
  },

  mount(app, sportOnly = false) {
    this.app = app;
    this.sportOnly = Boolean(sportOnly);
    this.dateISO = todayISO();
    this.tab = this.sportOnly ? 'sport' : 'handover';
    this.handoverPeriod = this.getAutoHandoverPeriod();
    this.gateSearch = '';
    this.gateFilter = 'all';
    this.sportSearch = '';
    this.sportDormFilter = 'all';
    this.showSubPicker = false;
    this._loadedWeekKey = '';
    this.loadSavedSubFor();
    this.loadStaticStudents();
    this.subscribeDailyData();
  },

  clearDailyListeners() {
    this.dailyUnsubs.forEach(fn => { try { fn(); } catch (_) {} });
    this.dailyUnsubs = [];
    if (this._skelTimer) { clearTimeout(this._skelTimer); this._skelTimer = null; }
  },

  async loadStaticStudents() {
    if (this._studentsLoaded && (this.dayStudents.length || this.boardingStudents.length)) return;
    const syncVer = this.app.syncMeta?.lastStudentSyncIso || '';
    try {
      const dayData = await FB.getStudentsBucketCached('day', syncVer);
      this.dayStudents = sortStudentsMap(dayData?.items);
    } catch (_) {}

    const boarding = [];
    for (const dm of DORMS) {
      try {
        const d = await FB.getStudentsBucketCached(dm.id, syncVer);
        sortStudentsMap(d?.items).forEach(st => {
          boarding.push({ ...st, dormId: dm.id, dormShort: dm.short, dormFull: dm.full, dormColor: dm.main });
        });
      } catch (_) {}
    }
    this.boardingStudents = boarding;
    this._studentsLoaded = true;
    this.scheduleAppRender();
  },

  subscribeDailyData() {
    this.clearDailyListeners();
    this._loadingDaily = true;
    this._showSkeleton = false;
    this.dutyDoc = null;
    this.gateDoc = null;
    this.sportDoc = null;
    this.dormPubMap = {};
    this.loadSavedSubFor();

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

    this.loadWeekStatus(this.dateISO);

    if (!this.sportOnly) {
      addDaily(FB.watchDoc(['dailyDuty', this.dateISO], (data) => {
        this.dutyDoc = data || { date: this.dateISO, morning: {}, evening: {} };
        this.syncWeekStatusEntry(this.dateISO, this.dutyDoc);
        markLoaded();
        this.scheduleAppRender();
      }));

      addDaily(FB.watchDoc(['dailyGate', this.dateISO], (data) => {
        this.gateDoc = data || { date: this.dateISO, records: {} };
        markLoaded();
        this.scheduleAppRender();
      }));

      DORMS.forEach(dm => {
        addDaily(FB.watchDoc(['dailyDormPublic', `${this.dateISO}_${dm.id}`], (data) => {
          this.dormPubMap[dm.id] = data || {};
          this.scheduleAppRender();
        }));
      });
    }

    addDaily(FB.watchDoc(['dailySport', this.dateISO], (data) => {
      this.sportDoc = data || { date: this.dateISO, entries: [] };
      markLoaded();
      this.scheduleAppRender();
    }));
  },

  syncWeekStatusEntry(iso, docData) {
    const mCnt = DORMS.filter(dm => docData?.morning?.[dm.id]?.done).length;
    const eCnt = DORMS.filter(dm => docData?.evening?.[dm.id]?.done).length;
    this.weekStatusMap[iso] = { morningDone: mCnt === DORMS.length, eveningDone: eCnt === DORMS.length, any: mCnt > 0 || eCnt > 0 };
  },

  loadWeekStatus(refISO) {
    if (this.sportOnly) return;
    const days = getWeekDatesISO(refISO);
    const key = days[0];
    if (this._loadedWeekKey === key) return;
    this._loadedWeekKey = key;
    Promise.all(days.map(iso =>
      FB.getDocOnce(['dailyDuty', iso])
        .then(d => ({ iso, data: d || {} }))
        .catch(() => ({ iso, data: {} }))
    )).then(rows => {
      rows.forEach(r => this.syncWeekStatusEntry(r.iso, r.data));
      this.scheduleAppRender();
    });
  },

  canEditDate() {
    return !isDateLocked(this.dateISO, this.app, 'duty');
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
      title: this.sportOnly ? 'เลือกวันที่กีฬาเย็น' : 'เลือกวันที่ปฏิบัติหน้าที่เวร',
      onSelect: (iso) => this.pickDate(iso)
    });
  },

  getTheme() {
    if (this.sportOnly) {
      return { main: '#C86A2B', dark: '#9A4E1C', soft: '#FFF4ED', border: '#F6D5BE', title: 'ครูกีฬาและนันทนาการ', icon: 'trophy' };
    }
    return { main: '#203A3C', dark: '#152729', soft: '#E6F1F4', border: '#C3DCE2', title: 'ครูเวรประจำวัน', icon: 'shield-check' };
  },

  getNavItems() {
    if (this.sportOnly) {
      return [{ id: 'sport', label: 'กีฬาเย็น', icon: 'trophy', badge: (this.sportDoc?.entries || []).filter(e => !e.sentToDorm).length }];
    }
    const mRem = DORMS.filter(dm => !this.dutyDoc?.morning?.[dm.id]?.done).length;
    const eRem = DORMS.filter(dm => !this.dutyDoc?.evening?.[dm.id]?.done).length;
    const handoverBadge = this.handoverPeriod === 'morning' ? mRem : eRem;
    const gateRecs = this.gateDoc?.records || {};
    const gatePending = this.dayStudents.filter(st => !gateRecs[st.id]?.status).length;
    const sportWaiting = (this.sportDoc?.entries || []).filter(e => !e.sentToDorm).length;

    return [
      { id: 'handover', label: 'รับ–ส่ง 6 หอ', icon: 'home', badge: handoverBadge },
      { id: 'gate', label: 'ป้อมยาม', icon: 'door-open', badge: gatePending },
      { id: 'sport', label: 'กีฬาเย็น', icon: 'trophy', badge: sportWaiting }
    ];
  },

  getFixedBarConfig() {
    return null;
  },

  getActorInfo(team) {
    const actorName = (this.app.profile?.name || this.app.profile?.email || 'ครูเวร').trim();
    const actorEmail = this.app.profile?.email || '';
    const subFor = this.subForName || '';
    const displayBy = subFor ? `${actorName} (แทน ${subFor})` : actorName;
    const norm = (s) => String(s || '').replace(/^(ครู|นาย|นางสาว|นาง|ดร\.)\s*/g, '').trim().toLowerCase();
    const myNorm = norm(actorName);
    const inTeam = (team?.names || []).some(n => {
      const tn = norm(n);
      return tn && myNorm && (tn === myNorm || tn.includes(myNorm) || myNorm.includes(tn));
    });
    return { actorName, actorEmail, subFor, displayBy, inTeam };
  },

  renderWeeklyStripHTML() {
    const days = getWeekDatesISO(this.dateISO);
    const today = todayISO();
    const swipeDir = window.__wkSwipeDir || '';
    if (swipeDir) window.__wkSwipeDir = '';
    const animCls = swipeDir === 'next' ? 'plp-slide-next' : swipeDir === 'prev' ? 'plp-slide-prev' : '';

    return `
      <section ${weekSwipeAttrs('window.ROLE_DUTY')} class="soft-card px-2.5 py-2 flex items-center gap-1 select-none overflow-hidden">
        <div class="grid grid-cols-7 gap-0.5 flex-1 text-center ${animCls}">
          ${days.map((iso, i) => {
            const st = this.weekStatusMap[iso] || {};
            const isSel = iso === this.dateISO;
            const isToday = iso === today;
            const dayNum = Number(iso.slice(8, 10));
            const ratio = (st.morningDone && st.eveningDone) ? 1 : (st.morningDone || st.eveningDone || st.any) ? 0.5 : 0;
            const ringColor = (st.morningDone && st.eveningDone) ? '#059669' : '#3F8897';

            return `
              <button type="button" onclick="window.ROLE_DUTY.pickDate('${iso}')" class="flex flex-col items-center gap-0.5 py-1 rounded-2xl transition ${isSel ? 'bg-[#EBF1F6]' : 'hover:bg-[#F2F7FD]'}">
                <span class="text-[10px] font-semibold ${isSel ? 'text-ink' : 'text-muted'}">${THAI_WEEKDAYS_SHORT[i]}</span>
                ${renderWeekDayRingHTML(dayNum, ratio, ringColor, isSel, isToday)}
              </button>
            `;
          }).join('')}
        </div>
        <div class="relative shrink-0 pl-1 border-l border-line/70">
          <button type="button" onclick="window.ROLE_DUTY.openCalendarPicker()" class="w-9 h-12 rounded-2xl bg-[#EBF1F6] text-ink/80 flex items-center justify-center active:scale-95 transition" title="เลือกวันที่ (${formatThaiDateBE(this.dateISO)})">
            <i data-lucide="calendar" class="w-4 h-4"></i>
          </button>
        </div>
      </section>
    `;
  },

  renderDutyTeamBannerHTML() {
    const team = resolveDailyDutyTeam(this.app.roster, this.dateISO, nowHHMM(), this.app.getCfg());
    const actor = this.getActorInfo(team);
    const editable = this.canEditDate();
    const needsSubPrompt = editable && !actor.inTeam && team.names.length > 0 && !this.subForName;
    const showPicker = editable && (this.showSubPicker || needsSubPrompt) && team.names.length > 0;

    return `
      <section class="soft-card p-3.5 space-y-2.5">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0 space-y-0.5">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="plp-badge !bg-[#203A3C] !text-white tnums">เวรประจำวัน · ${esc(team.teamLabel)}</span>
              <span class="text-[11px] font-semibold text-[#3F8897] tnums">${esc(team.startTime)}–${esc(team.endTime)} น.</span>
              ${team.isOverridden ? '<span class="plp-badge plp-badge-amber !py-0.5 !px-2 text-[10px]">สลับชุดเฉพาะวัน</span>' : ''}
            </div>
            <p class="text-[11.5px] text-ink/90 leading-snug pt-0.5">${esc(team.namesText)}</p>
            ${team.shiftPhase !== 'ACTIVE' ? `<p class="text-[11px] text-amber-800 font-semibold">${esc(team.shiftStatusText)}</p>` : ''}
          </div>
          ${editable && team.names.length ? `
            <button type="button" onclick="window.ROLE_DUTY.showSubPicker=!window.ROLE_DUTY.showSubPicker;window.APP.render();" class="shrink-0 h-8 px-2.5 rounded-full text-[11px] font-bold transition ${this.subForName ? 'bg-purple-100 text-purple-900' : 'bg-[#EBF1F6] text-ink'}">
              ${this.subForName ? `แทน ${esc(this.subForName)} ✎` : 'อยู่เวรแทน'}
            </button>
          ` : ''}
        </div>

        ${this.subForName ? `
          <div class="px-3 py-2 rounded-2xl bg-purple-50 flex items-center justify-between gap-2 text-[11.5px] text-purple-950">
            <span>กำลังบันทึกในนาม: <b>${esc(actor.displayBy)}</b></span>
            ${editable ? `<button type="button" onclick="window.ROLE_DUTY.setSubForName('')" class="text-purple-800 font-bold shrink-0">ยกเลิก</button>` : ''}
          </div>
        ` : ''}

        ${showPicker ? `
          <div class="p-3 rounded-2xl bg-amber-50/85 space-y-2">
            <p class="text-[11.5px] font-bold text-amber-950">${needsSubPrompt ? 'ชื่อของคุณไม่ได้อยู่ในชุดเวรวันนี้ — แตะเลือกครูที่อยู่เวรแทน:' : 'เลือกครูเวรที่คุณปฏิบัติหน้าที่แทนวันนี้:'}</p>
            <div class="flex flex-wrap gap-1.5">
              ${team.names.map(n => {
                const on = this.subForName === n;
                return `<button type="button" onclick="window.ROLE_DUTY.setSubForName('${esc(n)}')" class="px-3 h-8 rounded-full font-bold text-[11px] transition active:scale-95 ${on ? 'bg-[#203A3C] text-white' : 'bg-white text-ink'}">${on ? '✓ ' : ''}แทน ${esc(n)}</button>`;
              }).join('')}
              <button type="button" onclick="window.ROLE_DUTY.showSubPicker=false;window.ROLE_DUTY.setSubForName('');" class="px-3 h-8 rounded-full bg-[#EBF1F6] text-muted font-semibold text-[11px]">ปฏิบัติหน้าที่เอง</button>
            </div>
          </div>
        ` : ''}
      </section>
    `;
  },

  render(root) {
    if (this._showSkeleton) {
      root.innerHTML = `<div class="space-y-4 text-xs">${this.renderWeeklyStripHTML()}${renderSkeletonListHTML(3)}</div>`;
      return;
    }
    if (this.tab === 'gate' && !this.sportOnly) this.renderGateTab(root);
    else if (this.tab === 'sport' || this.sportOnly) this.renderSportTab(root);
    else this.renderHandoverTab(root);
  },

  /* ========================================================================
   * แท็บ 1: รับ–ส่งนักเรียน 6 หอนอน (ปุ่มสีเข้ม #203A3C + Timestamp + ชื่อผู้รับ/ผู้แทน)
   * ======================================================================== */
  renderHandoverTab(root) {
    const editable = this.canEditDate();
    const isMorning = this.handoverPeriod === 'morning';
    const periodKey = isMorning ? 'morning' : 'evening';
    const map = this.dutyDoc?.[periodKey] || {};
    const doneCnt = DORMS.filter(dm => map[dm.id]?.done).length;
    const allDone = doneCnt === DORMS.length;

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        ${this.renderWeeklyStripHTML()}
        ${!editable ? renderReadOnlyBannerHTML(this.dateISO) : ''}
        ${this.renderDutyTeamBannerHTML()}

        <div class="bg-[#EBF1F6] p-1 rounded-2xl grid grid-cols-2 gap-1">
          <button type="button" onclick="window.ROLE_DUTY.handoverPeriod='morning';window.APP.render();" class="py-2 rounded-xl font-bold transition ${isMorning ? 'bg-white text-ink plp-elevated' : 'text-muted'}">รับเข้าเรียนเช้า (${DORMS.filter(d => this.dutyDoc?.morning?.[d.id]?.done).length}/6)</button>
          <button type="button" onclick="window.ROLE_DUTY.handoverPeriod='evening';window.APP.render();" class="py-2 rounded-xl font-bold transition ${!isMorning ? 'bg-white text-ink plp-elevated' : 'text-muted'}">ส่งกลับหอเย็น (${DORMS.filter(d => this.dutyDoc?.evening?.[d.id]?.done).length}/6)</button>
        </div>

        <section class="soft-card p-3.5 flex items-center justify-between gap-2">
          <div class="min-w-0">
            <p class="font-bold text-sm text-ink tnums">${isMorning ? 'รับนักเรียนจาก 6 หอนอน' : 'ส่งนักเรียนกลับ 6 หอนอน'} (${doneCnt}/6 หอ)</p>
            <p class="text-[11px] text-muted">${allDone ? 'ดำเนินการครบทุกหอนอนแล้ว ✓' : 'แตะปุ่มสีเข้มด้านขวาของแต่ละหอเมื่อรับ–ส่งจริง'}</p>
          </div>
          <button type="button" onclick="window.ROLE_DUTY.copyHandoverLine()" class="shrink-0 h-9 px-3 rounded-full bg-[#EBF1F6] text-ink font-bold flex items-center gap-1 active:scale-95 transition">
            <i data-lucide="copy" class="w-3.5 h-3.5 text-[#059669]"></i> คัดลอก LINE
          </button>
        </section>

        <div class="space-y-2.5">
          ${DORMS.map(dm => {
            const rec = map[dm.id] || null;
            const isDone = Boolean(rec?.done);
            const pub = this.dormPubMap[dm.id] || {};
            const cnt = isMorning
              ? (pub.morningSnapshot?.counts || pub.counts || null)
              : (pub.eveningSnapshot?.counts || pub.counts || null);
            const dormConfirmed = isMorning ? Boolean(pub.confirmedMorning) : Boolean(pub.confirmedEvening);
            const countTxt = cnt
              ? `อยู่ รร. ${cnt.inSchool}/${cnt.total} คน${cnt.sick || cnt.hospital ? ` · พยบ./รพ. ${(cnt.sick || 0) + (cnt.hospital || 0)}` : ''}`
              : 'รอยอดจากหอนอน';

            return `
              <section class="soft-card overflow-hidden">
                <div class="p-3.5 flex items-center justify-between gap-3" style="border-left:5px solid ${dm.main};">
                  <div class="min-w-0 space-y-1">
                    <div class="flex items-center gap-2 flex-wrap">
                      <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${dm.main};"></span>
                      <h3 class="plp-t-card text-ink truncate">หอ${dm.full}</h3>
                      ${dormConfirmed ? '<span class="plp-badge plp-badge-green !py-0.5 !px-2 text-[10px]">หอยืนยันยอดแล้ว</span>' : ''}
                    </div>
                    <p class="text-[11.5px] text-muted tnums">${countTxt}</p>

                    ${isDone ? `
                      <div class="pt-1 flex items-center gap-1.5 flex-wrap text-[11.5px]">
                        <span class="plp-badge plp-badge-green tnums">✓ ${isMorning ? 'รับแล้ว' : 'ส่งแล้ว'} ${esc(rec.time || '-')} น.</span>
                        <span class="font-semibold text-ink truncate">${esc(rec.displayBy || rec.actorName || '-')}</span>
                      </div>
                    ` : ''}
                  </div>

                  <div class="shrink-0 flex items-center gap-1.5">
                    ${isDone ? (editable ? `
                      <button type="button" onclick="window.ROLE_DUTY.cancelDormHandover('${dm.id}')" class="h-10 px-3 rounded-2xl bg-[#EBF1F6] text-muted font-bold text-xs active:scale-95 transition">ยกเลิก</button>
                    ` : '') : (editable ? `
                      <button type="button" onclick="window.ROLE_DUTY.confirmDormHandover('${dm.id}', this)" class="h-11 px-4 rounded-2xl bg-[#203A3C] text-white font-display font-bold text-xs flex items-center gap-1.5 shadow-2xs active:scale-95 transition">
                        <i data-lucide="check" class="w-4 h-4"></i>
                        <span>${isMorning ? 'รับเข้าเรียน' : 'ส่งกลับหอ'}</span>
                      </button>
                    ` : '<span class="plp-badge plp-badge-neutral">ยังไม่บันทึก</span>')}
                  </div>
                </div>
              </section>
            `;
          }).join('')}
        </div>
      </div>
    `;
  },

  async confirmDormHandover(dormId, btnEl) {
    if (!this.canEditDate()) return;
    const periodKey = this.handoverPeriod === 'morning' ? 'morning' : 'evening';
    const dm = getDorm(dormId);
    const team = resolveDailyDutyTeam(this.app.roster, this.dateISO, nowHHMM(), this.app.getCfg());
    const actor = this.getActorInfo(team);

    const run = async () => {
      const prevRec = this.dutyDoc?.[periodKey]?.[dormId] ? JSON.parse(JSON.stringify(this.dutyDoc[periodKey][dormId])) : null;
      const nowT = nowHHMM();
      const rec = {
        done: true,
        time: nowT,
        actorName: actor.actorName,
        actorEmail: actor.actorEmail,
        subFor: actor.subFor,
        displayBy: actor.displayBy,
        teamNum: team.teamNum,
        teamLabel: team.teamLabel
      };

      await FB.saveDocMerge(['dailyDuty', this.dateISO], {
        date: this.dateISO,
        teamNum: team.teamNum,
        teamLabel: team.teamLabel,
        [periodKey]: { [dormId]: rec }
      });

      // สะท้อนชื่อผู้รับ–ส่งเวรและเวลาลง dailySummary เพื่อให้หน้าผู้บริหารและหอนอนเห็นทันที
      await FB.saveDocMerge(['dailySummary', this.dateISO], {
        date: this.dateISO,
        dutyHandover: {
          teamNum: team.teamNum,
          teamLabel: team.teamLabel,
          [periodKey]: { [dormId]: rec }
        }
      }).catch(() => {});

      const actionTxt = periodKey === 'morning' ? 'รับนักเรียนเข้าเรียน (เช้า)' : 'ส่งนักเรียนกลับหอ (เย็น)';
      await FB.logAudit(`ครูเวร${actionTxt} หอ${dm.short} เวลา ${nowT} น. โดย ${actor.displayBy}`);

      showUndoToast(`${periodKey === 'morning' ? 'รับ' : 'ส่ง'}หอ${dm.short} เวลา ${nowT} น. แล้ว`, async () => {
        const revertVal = prevRec || { done: false, time: '', actorName: '', subFor: '', displayBy: '' };
        await FB.saveDocMerge(['dailyDuty', this.dateISO], { [periodKey]: { [dormId]: revertVal } });
        await FB.saveDocMerge(['dailySummary', this.dateISO], { dutyHandover: { [periodKey]: { [dormId]: revertVal } } }).catch(() => {});
        this.app.toast(`ยกเลิกการบันทึกหอ${dm.short}แล้วค่ะ`, 'info');
      });
    };

    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังบันทึก...');
    else await run();
  },

  async cancelDormHandover(dormId) {
    if (!this.canEditDate()) return;
    const periodKey = this.handoverPeriod === 'morning' ? 'morning' : 'evening';
    const dm = getDorm(dormId);
    const prevRec = this.dutyDoc?.[periodKey]?.[dormId] ? JSON.parse(JSON.stringify(this.dutyDoc[periodKey][dormId])) : null;
    const cleared = { done: false, time: '', actorName: '', subFor: '', displayBy: '' };

    await FB.saveDocMerge(['dailyDuty', this.dateISO], { [periodKey]: { [dormId]: cleared } });
    await FB.saveDocMerge(['dailySummary', this.dateISO], { dutyHandover: { [periodKey]: { [dormId]: cleared } } }).catch(() => {});
    showUndoToast(`ยกเลิกสถานะหอ${dm.short}แล้ว`, async () => {
      if (prevRec) {
        await FB.saveDocMerge(['dailyDuty', this.dateISO], { [periodKey]: { [dormId]: prevRec } });
        await FB.saveDocMerge(['dailySummary', this.dateISO], { dutyHandover: { [periodKey]: { [dormId]: prevRec } } }).catch(() => {});
      }
    });
  },

  copyHandoverLine() {
    const isMorning = this.handoverPeriod === 'morning';
    const periodKey = isMorning ? 'morning' : 'evening';
    const map = this.dutyDoc?.[periodKey] || {};
    const team = resolveDailyDutyTeam(this.app.roster, this.dateISO, nowHHMM(), this.app.getCfg());
    const particle = this.app.profile?.particle || 'ค่ะ';
    const doneCnt = DORMS.filter(dm => map[dm.id]?.done).length;

    const lines = [
      `รายงานการ${isMorning ? 'รับนักเรียนเข้าเรียน (เช้า)' : 'ส่งนักเรียนกลับหอนอน (เย็น)'}`,
      `วันที่ ${formatThaiDate(this.dateISO, true)} เวรประจำวัน ${team.teamLabel} (${doneCnt}/6 หอ)`,
      ''
    ];
    DORMS.forEach((dm, idx) => {
      const r = map[dm.id];
      if (r?.done) {
        lines.push(`${idx + 1}. หอ${dm.short} ${isMorning ? 'รับแล้ว' : 'ส่งแล้ว'} ${r.time} น. โดย ${r.displayBy || r.actorName || '-'}`);
      } else {
        lines.push(`${idx + 1}. หอ${dm.short} รอดำเนินการ`);
      }
    });
    lines.push('', `ขอบคุณ${particle} 🙏🏻`);
    this.app.copyText(lines.join('\n'));
  },

  /* ========================================================================
   * แท็บ 2: ป้อมยาม (นักเรียนไป-กลับ)
   * ======================================================================== */
  filterGateDom(qVal) {
    this.gateSearch = qVal;
    const q = qVal.trim().toLowerCase();
    document.querySelectorAll('[data-gate-row]').forEach(el => {
      const hay = el.getAttribute('data-hay') || '';
      el.style.display = (!q || hay.includes(q)) ? '' : 'none';
    });
  },

  renderGateTab(root) {
    const editable = this.canEditDate();
    const recs = this.gateDoc?.records || {};
    const lateCut = this.app.getCfg().lateTime || '08:00';
    const feverTh = Number(this.app.getCfg().feverThreshold) || 37.5;

    let cntPending = 0, cntArrived = 0, cntLate = 0, cntDeparted = 0, cntAbsent = 0;
    this.dayStudents.forEach(st => {
      const r = recs[st.id] || {};
      if (!r.status) cntPending++;
      else if (r.status === 'ABSENT') cntAbsent++;
      else if (r.status === 'DEPARTED') cntDeparted++;
      else {
        cntArrived++;
        if (r.isLate || r.status === 'LATE') cntLate++;
      }
    });

    const filterChips = [
      { key: 'all', label: `ทั้งหมด (${this.dayStudents.length})`, show: true },
      { key: 'pending', label: `ยังไม่มา (${cntPending})`, show: cntPending > 0 || this.gateFilter === 'pending' },
      { key: 'arrived', label: `มาเรียน (${cntArrived})`, show: cntArrived > 0 || this.gateFilter === 'arrived' },
      { key: 'late', label: `มาสาย (${cntLate})`, show: cntLate > 0 || this.gateFilter === 'late' },
      { key: 'departed', label: `กลับแล้ว (${cntDeparted})`, show: cntDeparted > 0 || this.gateFilter === 'departed' },
      { key: 'absent', label: `ขาด/ลา (${cntAbsent})`, show: cntAbsent > 0 || this.gateFilter === 'absent' }
    ].filter(c => c.show);

    const visible = this.dayStudents.filter(st => {
      const r = recs[st.id] || {};
      if (this.gateFilter === 'pending') return !r.status;
      if (this.gateFilter === 'arrived') return r.status === 'ARRIVED' || r.status === 'LATE';
      if (this.gateFilter === 'late') return Boolean(r.isLate || r.status === 'LATE');
      if (this.gateFilter === 'departed') return r.status === 'DEPARTED';
      if (this.gateFilter === 'absent') return r.status === 'ABSENT';
      return true;
    });

    const q = (this.gateSearch || '').trim().toLowerCase();

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        ${this.renderWeeklyStripHTML()}
        ${!editable ? renderReadOnlyBannerHTML(this.dateISO) : ''}
        ${this.renderDutyTeamBannerHTML()}

        <section class="soft-card p-4 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <div>
              <h2 class="plp-t-section text-ink">ป้อมยามนักเรียนไป-กลับ</h2>
              <p class="text-[11px] text-muted tnums">ตัดมาสายหลัง ${esc(lateCut)} น. · รวม ${this.dayStudents.length} คน</p>
            </div>
            <button type="button" onclick="window.ROLE_DUTY.copyGateSummaryLine()" class="shrink-0 h-9 px-3 rounded-full bg-[#EBF1F6] text-ink font-bold flex items-center gap-1">
              <i data-lucide="copy" class="w-3.5 h-3.5 text-[#059669]"></i> คัดลอก
            </button>
          </div>

          <div class="grid grid-cols-4 gap-1.5 text-center tnums">
            <div class="py-2 rounded-2xl bg-[#ECFDF5]"><b class="text-base text-[#065F46]">${cntArrived + cntDeparted}</b><p class="text-[10px] text-[#065F46]">มาเรียน</p></div>
            <div class="py-2 rounded-2xl bg-amber-50"><b class="text-base text-amber-800">${cntLate}</b><p class="text-[10px] text-amber-900">มาสาย</p></div>
            <div class="py-2 rounded-2xl bg-[#EBF1F6]"><b class="text-base text-ink">${cntDeparted}</b><p class="text-[10px] text-muted">กลับแล้ว</p></div>
            <div class="py-2 rounded-2xl bg-rose-50"><b class="text-base text-rose-700">${cntPending + cntAbsent}</b><p class="text-[10px] text-rose-800">ยังไม่มา/ลา</p></div>
          </div>

          ${renderSearchBoxHTML({
            id: 'dutyGateSearchInp',
            value: this.gateSearch,
            oninputExpr: 'window.ROLE_DUTY.filterGateDom(this.value)',
            placeholder: 'ค้นหาชื่อเล่น ชื่อจริง หรือห้องเรียน...',
            bgClass: 'bg-[#EBF1F6]'
          })}

          ${filterChips.length > 1 ? `
            <div class="flex gap-1.5 overflow-x-auto no-scrollbar">
              ${filterChips.map(fc => `
                <button type="button" onclick="window.ROLE_DUTY.gateFilter='${fc.key}';window.APP.render();" class="shrink-0 h-8 px-3 rounded-full font-bold text-[11px] transition ${this.gateFilter===fc.key ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}">${fc.label}</button>
              `).join('')}
            </div>
          ` : ''}
        </section>

        <section class="soft-card overflow-hidden divide-y divide-line/60">
          ${visible.map(st => {
            const r = recs[st.id] || {};
            const stCode = r.status || '';
            const isFever = !isNaN(parseFloat(r.temp)) && parseFloat(r.temp) >= feverTh;
            const hay = `${st.nickname || ''} ${st.fullName || ''} ${st.fullNameNoTitle || ''} ${st.className || ''}`.toLowerCase();

            return `
              <div data-gate-row data-hay="${esc(hay)}" ${q && !hay.includes(q) ? 'style="display:none;"' : ''} class="p-3.5 bg-white space-y-2.5">
                <div class="flex items-start justify-between gap-2">
                  <button type="button" onclick="window.ROLE_DUTY.openGateDetailSheet('${esc(st.id)}')" class="flex items-center gap-2.5 min-w-0 text-left">
                    ${avatarHTML(st, 'sm', isFever)}
                    <div class="min-w-0">
                      <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
                      <div class="flex flex-wrap items-center gap-1 mt-0.5 tnums">
                        ${r.arrivedAt ? `<span class="plp-badge ${r.isLate ? 'plp-badge-amber' : 'plp-badge-green'} !py-0.5 !px-2 text-[10px]">เข้า ${esc(r.arrivedAt)} น.${r.isLate ? ' (สาย)' : ''}</span>` : ''}
                        ${r.departedAt ? `<span class="plp-badge plp-badge-neutral !py-0.5 !px-2 text-[10px]">ออก ${esc(r.departedAt)} น.</span>` : ''}
                        ${stCode === 'ABSENT' ? '<span class="plp-badge plp-badge-red !py-0.5 !px-2 text-[10px]">ขาด/ลา</span>' : ''}
                        ${r.temp ? `<span class="plp-badge ${isFever ? 'plp-badge-red' : 'plp-badge-neutral'} !py-0.5 !px-2 text-[10px]">${esc(r.temp)}°C</span>` : ''}
                      </div>
                      ${(() => {
                        const stamps = [];
                        if (r.arrivedBy && r.departedBy && r.arrivedBy === r.departedBy) {
                          stamps.push(`บันทึกโดย ${r.arrivedBy}`);
                        } else {
                          if (r.arrivedBy) stamps.push(`เข้า: ${r.arrivedBy}`);
                          if (r.departedBy) stamps.push(`ออก: ${r.departedBy}`);
                        }
                        if (!stamps.length && r.updatedBy) stamps.push(`บันทึกโดย ${r.updatedBy}`);
                        return stamps.length ? `<p class="text-[10.5px] text-muted/90 mt-0.5 truncate">${esc(stamps.join(' · '))}</p>` : '';
                      })()}
                      ${r.note ? `<p class="text-[11px] text-muted mt-0.5 leading-snug">${esc(r.note)}</p>` : ''}
                    </div>
                  </button>

                  ${editable ? `
                    <div class="flex items-center gap-1.5 shrink-0">
                      ${(!stCode || stCode === 'ABSENT') ? `
                        <button type="button" onclick="window.ROLE_DUTY.quickGateCheck('${esc(st.id)}','ARRIVE')" class="h-10 px-3.5 rounded-2xl bg-[#203A3C] text-white font-bold text-xs active:scale-95 transition">มาถึง</button>
                      ` : (stCode === 'ARRIVED' || stCode === 'LATE') ? `
                        <button type="button" onclick="window.ROLE_DUTY.quickGateCheck('${esc(st.id)}','DEPART')" class="h-10 px-3.5 rounded-2xl bg-[#3F8897] text-white font-bold text-xs active:scale-95 transition">รับกลับ</button>
                      ` : ''}
                      <button type="button" onclick="window.ROLE_DUTY.openGateDetailSheet('${esc(st.id)}')" class="w-9 h-10 rounded-2xl bg-[#EBF1F6] text-ink flex items-center justify-center" title="รายละเอียด/อุณหภูมิ">
                        <i data-lucide="sliders-horizontal" class="w-4 h-4"></i>
                      </button>
                    </div>
                  ` : ''}
                </div>
              </div>
            `;
          }).join('') || '<div class="p-8 text-center text-muted bg-white">ไม่พบรายชื่อนักเรียนไป-กลับ</div>'}
        </section>
      </div>
    `;
  },

  async quickGateCheck(sid, mode) {
    if (!this.canEditDate()) return;
    const st = this.dayStudents.find(x => x.id === sid);
    const prevRec = this.gateDoc?.records?.[sid] ? JSON.parse(JSON.stringify(this.gateDoc.records[sid])) : null;
    const nowT = nowHHMM();
    const lateCut = this.app.getCfg().lateTime || '08:00';
    const team = resolveDailyDutyTeam(this.app.roster, this.dateISO, nowT, this.app.getCfg());
    const actor = this.getActorInfo(team);

    let nextRec = { ...(prevRec || {}) };
    if (mode === 'ARRIVE') {
      const isLate = nowT > lateCut;
      nextRec = { ...nextRec, status: isLate ? 'LATE' : 'ARRIVED', arrivedAt: nowT, isLate, arrivedBy: actor.displayBy };
    } else if (mode === 'DEPART') {
      nextRec = { ...nextRec, status: 'DEPARTED', departedAt: nowT, departedBy: actor.displayBy };
    } else if (mode === 'ABSENT') {
      nextRec = { ...nextRec, status: 'ABSENT', arrivedAt: '', departedAt: '', isLate: false, updatedBy: actor.displayBy };
    }

    await FB.saveDocMerge(['dailyGate', this.dateISO], {
      date: this.dateISO,
      records: { [sid]: nextRec }
    });
    showUndoToast(`${st?.nickname || 'นักเรียน'}: ${mode === 'ARRIVE' ? `เข้า รร. ${nowT} น.` : mode === 'DEPART' ? `กลับบ้าน ${nowT} น.` : 'บันทึกขาด/ลาแล้ว'}`, async () => {
      await FB.saveDocMerge(['dailyGate', this.dateISO], {
        date: this.dateISO,
        records: { [sid]: prevRec || { status: '', arrivedAt: '', departedAt: '', isLate: false } }
      });
    });
  },

  openGateDetailSheet(sid) {
    const st = this.dayStudents.find(x => x.id === sid);
    if (!st) return;
    const r = this.gateDoc?.records?.[sid] || {};
    const editable = this.canEditDate();
    this.gateEditDraft = {
      sid,
      status: r.status || '',
      arrivedAt: r.arrivedAt || '',
      departedAt: r.departedAt || '',
      temp: r.temp || '',
      note: r.note || ''
    };
    const d = this.gateEditDraft;

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="flex items-center gap-2.5 min-w-0">
          ${avatarHTML(st, 'sm')}
          <div class="min-w-0">
            <h3 class="plp-t-section truncate">${formatStudentNameHTML(st)}</h3>
            <p class="text-xs text-muted">นักเรียนไป-กลับ · ${formatThaiDate(this.dateISO)}</p>
          </div>
        </div>
        <button type="button" onclick="APP.requestCloseSheet()" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3.5 overflow-y-auto flex-1 text-xs">
        ${(r.arrivedBy || r.departedBy || r.updatedBy) ? `
          <div class="px-3 py-2 rounded-2xl bg-[#F2F7FD] text-[11px] text-muted space-y-0.5">
            ${r.arrivedBy ? `<p>บันทึกเวลาเข้าโดย: <b class="text-ink">${esc(r.arrivedBy)}</b></p>` : ''}
            ${r.departedBy ? `<p>บันทึกเวลากลับโดย: <b class="text-ink">${esc(r.departedBy)}</b></p>` : ''}
            ${(!r.arrivedBy && !r.departedBy && r.updatedBy) ? `<p>บันทึกล่าสุดโดย: <b class="text-ink">${esc(r.updatedBy)}</b></p>` : ''}
          </div>
        ` : ''}
        <div class="grid grid-cols-3 gap-1.5">
          ${[['ARRIVED','มาเรียน'],['DEPARTED','รับกลับแล้ว'],['ABSENT','ขาด/ลา']].map(([k, lbl]) => `
            <button type="button" ${editable ? '' : 'disabled'} data-gate-st="${k}" onclick="window.ROLE_DUTY.setGateDraftStatusDom('${k}')" class="h-10 rounded-2xl font-bold transition ${(d.status===k || (k==='ARRIVED' && d.status==='LATE')) ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}">${lbl}</button>
          `).join('')}
        </div>

        <div class="grid grid-cols-2 gap-2">
          <div class="plp-field">
            <label class="plp-label">เวลาเข้า รร.</label>
            <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DUTY.pickGateTime('arrivedAt')" class="plp-picker-btn tnums">
              <span id="gateTimeArrLbl">${d.arrivedAt ? `${esc(d.arrivedAt)} น.` : 'ยังไม่ระบุ'}</span>
              <i data-lucide="clock" class="w-3.5 h-3.5 text-[#3F8897]"></i>
            </button>
          </div>
          <div class="plp-field">
            <label class="plp-label">เวลารับกลับ</label>
            <button type="button" ${editable ? '' : 'disabled'} onclick="window.ROLE_DUTY.pickGateTime('departedAt')" class="plp-picker-btn tnums">
              <span id="gateTimeDepLbl">${d.departedAt ? `${esc(d.departedAt)} น.` : 'ยังไม่ระบุ'}</span>
              <i data-lucide="clock" class="w-3.5 h-3.5 text-[#3F8897]"></i>
            </button>
          </div>
        </div>

        <div class="plp-field">
          <label class="plp-label">อุณหภูมิคัดกรอง (°C · ถ้ามีไข้จะส่งแจ้งเตือนพยาบาลอัตโนมัติ)</label>
          <input type="number" step="0.1" min="34" max="43" inputmode="decimal" ${editable ? '' : 'disabled'} value="${esc(d.temp)}" oninput="window.ROLE_DUTY.gateEditDraft.temp=this.value;" placeholder="เช่น 36.5" class="plp-input tnums font-bold" />
        </div>

        <div class="plp-field">
          <label class="plp-label">หมายเหตุ / ผู้มารับ / อาการเบื้องต้น</label>
          <input type="text" ${editable ? '' : 'disabled'} value="${esc(d.note)}" oninput="window.ROLE_DUTY.gateEditDraft.note=this.value;" placeholder="เช่น คุณแม่มารับ, ไอเล็กน้อย..." class="plp-input" />
        </div>

        <button type="button" onclick="APP.closeSheet(true);window.ROLE_DUTY.openDayEmergency('${esc(st.id)}');" class="w-full h-10 rounded-2xl bg-rose-50 text-rose-700 font-bold flex items-center justify-center gap-1.5">
          <i data-lucide="ambulance" class="w-4 h-4"></i> เปิดการ์ดฉุกเฉินนักเรียน
        </button>
      </div>
      ${editable ? `
        <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb">
          <button type="button" onclick="window.ROLE_DUTY.saveGateDetail(this)" class="plp-btn plp-btn-primary w-full">บันทึกข้อมูลป้อมยาม</button>
        </div>
      ` : ''}
    `, true, false, editable);
  },

  setGateDraftStatusDom(k) {
    if (!this.gateEditDraft) return;
    this.gateEditDraft.status = k;
    if (k === 'ARRIVED' && !this.gateEditDraft.arrivedAt) {
      this.gateEditDraft.arrivedAt = nowHHMM();
      const l = document.getElementById('gateTimeArrLbl');
      if (l) l.textContent = `${this.gateEditDraft.arrivedAt} น.`;
    } else if (k === 'DEPARTED' && !this.gateEditDraft.departedAt) {
      this.gateEditDraft.departedAt = nowHHMM();
      const l = document.getElementById('gateTimeDepLbl');
      if (l) l.textContent = `${this.gateEditDraft.departedAt} น.`;
    }
    document.querySelectorAll('[data-gate-st]').forEach(btn => {
      const on = btn.getAttribute('data-gate-st') === k;
      btn.className = `h-10 rounded-2xl font-bold transition ${on ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}`;
    });
    this.app.sheetDirty = true;
  },

  pickGateTime(field) {
    if (!this.gateEditDraft) return;
    openThaiTimePicker({
      value: this.gateEditDraft[field] || nowHHMM(),
      title: field === 'arrivedAt' ? 'เวลาเข้าโรงเรียน' : 'เวลารับกลับบ้าน',
      presets: field === 'arrivedAt' ? ['ตอนนี้', '07:30', '08:00', '08:30'] : ['ตอนนี้', '15:30', '16:00', '16:30'],
      onSelect: (hhmm) => {
        this.gateEditDraft[field] = hhmm;
        const lbl = document.getElementById(field === 'arrivedAt' ? 'gateTimeArrLbl' : 'gateTimeDepLbl');
        if (lbl) lbl.textContent = `${hhmm} น.`;
        this.app.sheetDirty = true;
      }
    });
  },

  async saveGateDetail(btnEl) {
    const d = this.gateEditDraft;
    if (!d || !this.canEditDate()) return;
    const run = async () => {
      const lateCut = this.app.getCfg().lateTime || '08:00';
      const isLate = Boolean(d.arrivedAt && d.arrivedAt > lateCut);
      const finalStatus = d.status === 'ARRIVED' && isLate ? 'LATE' : d.status;
      const team = resolveDailyDutyTeam(this.app.roster, this.dateISO, nowHHMM(), this.app.getCfg());
      const actor = this.getActorInfo(team);

      const prevRec = this.gateDoc?.records?.[d.sid] || {};
      const nextArrBy = d.arrivedAt
        ? ((prevRec.arrivedAt === d.arrivedAt && prevRec.arrivedBy) ? prevRec.arrivedBy : actor.displayBy)
        : '';
      const nextDepBy = d.departedAt
        ? ((prevRec.departedAt === d.departedAt && prevRec.departedBy) ? prevRec.departedBy : actor.displayBy)
        : '';

      await FB.saveDocMerge(['dailyGate', this.dateISO], {
        date: this.dateISO,
        records: {
          [d.sid]: {
            status: finalStatus,
            arrivedAt: d.arrivedAt || '',
            departedAt: d.departedAt || '',
            arrivedBy: nextArrBy,
            departedBy: nextDepBy,
            isLate,
            temp: String(d.temp || '').trim(),
            note: String(d.note || '').trim(),
            updatedBy: actor.displayBy
          }
        }
      });
      this.app.closeSheet(true);
      this.app.toast('บันทึกข้อมูลป้อมยามเรียบร้อยแล้วค่ะ', 'success');
    };
    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังบันทึก...');
    else await run();
  },

  async openDayEmergency(sid) {
    const st = this.dayStudents.find(x => x.id === sid);
    if (!st) return;
    const medDoc = await FB.getDocOnce(['studentMedical', 'day']).catch(() => null);
    openEmergencyCardSheet(this.app, st, medDoc?.items?.[sid] || {});
  },

  copyGateSummaryLine() {
    const recs = this.gateDoc?.records || {};
    const particle = this.app.profile?.particle || 'ค่ะ';
    const periodLbl = getAutoReportPeriodLabel();
    const arrived = [], late = [], absent = [];
    this.dayStudents.forEach(st => {
      const r = recs[st.id] || {};
      if (r.status === 'ARRIVED' || r.status === 'LATE' || r.status === 'DEPARTED') {
        arrived.push(st);
        if (r.isLate || r.status === 'LATE') late.push({ st, time: r.arrivedAt });
      } else {
        absent.push(st);
      }
    });
    const lines = [
      `สรุปนักเรียนไป-กลับ ป้อมยาม (${periodLbl})`,
      `วันที่ ${formatThaiDate(this.dateISO, true)}`,
      `มาเรียน ${arrived.length}/${this.dayStudents.length} คน · มาสาย ${late.length} คน · ยังไม่มา/ลา ${absent.length} คน`
    ];
    if (late.length) {
      lines.push('', 'มาสาย:');
      late.forEach((x, i) => lines.push(`${i + 1}. ${formatStudentLabel(x.st, 'line')} (${x.time || '-'} น.)`));
    }
    if (absent.length) {
      lines.push('', 'ยังไม่มา / ลา:');
      absent.forEach((st, i) => lines.push(`${i + 1}. ${formatStudentLabel(st, 'line')}`));
    }
    lines.push('', `ขอบคุณ${particle} 🙏🏻`);
    this.app.copyText(lines.join('\n'));
  },

  /* ========================================================================
   * แท็บ 3: กีฬาเย็น (เพิ่มรายชื่อ + ส่งกลับหอ + เช็กหอกดรับเข้า)
   * ======================================================================== */
  renderSportTab(root) {
    const editable = this.canEditDate();
    const entries = Array.isArray(this.sportDoc?.entries) ? this.sportDoc.entries : [];
    const activeEntries = entries.filter(e => !e.sentToDorm);
    const sentWaiting = entries.filter(e => e.sentToDorm && !e.dormConfirmed);
    const confirmedList = entries.filter(e => e.dormConfirmed);

    const groupedByDorm = DORMS.map(dm => ({
      dm,
      items: entries.filter(e => e.dormId === dm.id)
    })).filter(g => g.items.length > 0);

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        ${this.renderWeeklyStripHTML()}
        ${!editable ? renderReadOnlyBannerHTML(this.dateISO) : ''}
        ${!this.sportOnly ? this.renderDutyTeamBannerHTML() : ''}

        <section class="soft-card p-4 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <div>
              <h2 class="plp-t-section text-ink">กีฬาเย็นและนันทนาการ</h2>
              <p class="text-[11px] text-muted tnums">ลงทะเบียน ${entries.length} คน · รอส่งหอ ${activeEntries.length} · รอหอกดรับ ${sentWaiting.length}</p>
            </div>
            ${editable ? `
              <button type="button" onclick="window.ROLE_DUTY.openAddSportSheet()" class="h-10 px-3.5 rounded-2xl bg-[#203A3C] text-white font-bold flex items-center gap-1 shrink-0 active:scale-95 transition">
                <i data-lucide="plus" class="w-4 h-4"></i> เพิ่มเด็ก
              </button>
            ` : ''}
          </div>

          ${editable && activeEntries.length ? `
            <button type="button" onclick="window.ROLE_DUTY.sendAllSportToDorms(this)" class="w-full h-11 rounded-2xl bg-[#203A3C] text-white font-display font-bold text-xs flex items-center justify-center gap-1.5 active:scale-[0.98] transition">
              <i data-lucide="send" class="w-4 h-4"></i> ส่งกลับหอนอนทั้งหมด (${activeEntries.length} คน)
            </button>
          ` : ''}
        </section>

        <div class="space-y-3">
          ${groupedByDorm.map(({ dm, items }) => {
            const notSent = items.filter(e => !e.sentToDorm);
            return `
              <section class="soft-card overflow-hidden">
                <div class="px-3.5 py-2.5 flex items-center justify-between gap-2" style="background:${dm.soft};">
                  <div class="flex items-center gap-2 min-w-0">
                    <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${dm.main};"></span>
                    <h3 class="font-bold text-sm text-ink truncate">หอ${dm.full} (${items.length})</h3>
                  </div>
                  ${editable && notSent.length ? `
                    <button type="button" onclick="window.ROLE_DUTY.sendDormSportBack('${dm.id}')" class="h-8 px-3 rounded-xl bg-[#203A3C] text-white font-bold text-[11px] active:scale-95 transition">ส่งกลับหอนี้ (${notSent.length})</button>
                  ` : ''}
                </div>
                <div class="divide-y divide-line/60 bg-white">
                  ${items.map(e => {
                    const st = this.boardingStudents.find(x => x.id === e.studentId) || e;
                    const badge = e.dormConfirmed
                      ? { cls: 'plp-badge-green', txt: `หอรับแล้ว ${e.dormConfirmedAt || ''} น.` }
                      : e.sentToDorm
                        ? { cls: 'plp-badge-amber', txt: `ส่งแล้ว ${e.sentAt || ''} น. · รอหอรับ` }
                        : { cls: 'plp-badge-neutral', txt: 'กำลังเล่นกีฬา' };
                    return `
                      <div class="p-3 flex items-center justify-between gap-2">
                        <div class="min-w-0">
                          <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
                          <div class="flex items-center gap-1.5 flex-wrap mt-0.5">
                            ${e.sportType ? `<span class="text-[11px] text-[#3F8897] font-semibold">${esc(e.sportType)}</span>` : ''}
                            <span class="plp-badge ${badge.cls} !py-0.5 !px-2 text-[10px] tnums">${badge.txt}</span>
                          </div>
                          ${(e.sentBy || e.dormConfirmedBy) ? `
                            <p class="text-[10.5px] text-muted mt-0.5 truncate">
                              ${e.sentBy ? `ส่งโดย ${esc(e.sentBy)}` : ''}${e.sentBy && e.dormConfirmedBy ? ' · ' : ''}${e.dormConfirmedBy ? `หอรับโดย ${esc(e.dormConfirmedBy)}` : ''}
                            </p>
                          ` : ''}
                        </div>
                        ${editable && !e.dormConfirmed ? `
                          <button type="button" onclick="window.ROLE_DUTY.removeSportEntry('${esc(e.id)}')" class="w-8 h-8 rounded-xl bg-[#EBF1F6] text-muted hover:text-rose-600 flex items-center justify-center shrink-0" title="ลบออก">×</button>
                        ` : ''}
                      </div>
                    `;
                  }).join('')}
                </div>
              </section>
            `;
          }).join('') || '<div class="soft-card p-8 text-center text-muted">ยังไม่มีนักเรียนลงทะเบียนกีฬาเย็นวันนี้</div>'}
        </div>

        ${confirmedList.length && confirmedList.length === entries.length ? `
          <div class="soft-card p-3.5 bg-[#ECFDF5] text-[#065F46] text-center font-bold">
            ทุกหอนอนกดรับนักเรียนกีฬาเย็นกลับเข้าหอครบแล้ว (${confirmedList.length} คน) ✓
          </div>
        ` : ''}
      </div>
    `;
  },

  openAddSportSheet() {
    if (!this.canEditDate()) return;
    this.sportAddDraft = { sportType: SPORT_TYPES[0], selectedIds: new Set(), dormFilter: 'all', q: '' };
    this.renderAddSportSheet();
  },

  setSportTypeDom(sp, btnEl) {
    this.sportAddDraft.sportType = sp;
    document.querySelectorAll('[data-sp-type]').forEach(el => {
      const on = el === btnEl;
      el.className = `px-2.5 py-1.5 rounded-full font-bold text-[11px] transition ${on ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}`;
    });
  },

  toggleSportPickStudentDom(sid, btnEl) {
    const set = this.sportAddDraft.selectedIds;
    const on = !set.has(sid);
    if (on) set.add(sid); else set.delete(sid);
    if (btnEl) {
      btnEl.className = `w-full p-2.5 rounded-2xl flex items-center justify-between gap-2 text-left transition ${on ? 'bg-[#203A3C] text-white' : 'bg-[#F2F7FD] text-ink'}`;
    }
    const subBtn = document.getElementById('btnSaveSportAdd');
    if (subBtn) subBtn.textContent = `เพิ่มนักเรียนกีฬาเย็น (${set.size} คน)`;
  },

  filterSportPickDom(qVal) {
    this.sportAddDraft.q = qVal;
    const q = qVal.trim().toLowerCase();
    const dFilter = this.sportAddDraft.dormFilter;
    document.querySelectorAll('[data-sp-stu]').forEach(el => {
      const hay = el.getAttribute('data-hay') || '';
      const did = el.getAttribute('data-dorm') || '';
      const ok = (!q || hay.includes(q)) && (dFilter === 'all' || did === dFilter);
      el.style.display = ok ? '' : 'none';
    });
  },

  renderAddSportSheet() {
    const d = this.sportAddDraft;
    const existingIds = new Set((this.sportDoc?.entries || []).map(e => e.studentId));
    const available = this.boardingStudents.filter(st => !existingIds.has(st.id));

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <h3 class="plp-t-section text-ink">เลือกนักเรียนร่วมกีฬาเย็น</h3>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="px-4 py-3 bg-white border-b border-line/60 space-y-2.5 shrink-0 text-xs">
        <div class="flex flex-wrap gap-1.5">
          ${SPORT_TYPES.map(sp => `<button type="button" data-sp-type onclick="window.ROLE_DUTY.setSportTypeDom('${esc(sp)}',this)" class="px-2.5 py-1.5 rounded-full font-bold text-[11px] transition ${d.sportType===sp?'bg-[#203A3C] text-white':'bg-[#EBF1F6] text-ink'}">${esc(sp)}</button>`).join('')}
        </div>
        ${renderSearchBoxHTML({
          id: 'sportPickSearchInp',
          value: d.q,
          oninputExpr: 'window.ROLE_DUTY.filterSportPickDom(this.value)',
          placeholder: 'ค้นหาชื่อเล่น หรือห้องเรียน...',
          bgClass: 'bg-[#EBF1F6]',
          extraAttrs: 'data-no-dirty'
        })}
        <div class="flex gap-1.5 overflow-x-auto no-scrollbar">
          <button type="button" onclick="window.ROLE_DUTY.sportAddDraft.dormFilter='all';window.ROLE_DUTY.filterSportPickDom(window.ROLE_DUTY.sportAddDraft.q);" class="shrink-0 h-7 px-2.5 rounded-full bg-[#EBF1F6] font-bold text-[11px]">ทุกหอ</button>
          ${DORMS.map(dm => `<button type="button" onclick="window.ROLE_DUTY.sportAddDraft.dormFilter='${dm.id}';window.ROLE_DUTY.filterSportPickDom(window.ROLE_DUTY.sportAddDraft.q);" class="shrink-0 h-7 px-2.5 rounded-full font-bold text-[11px]" style="background:${dm.soft};color:${dm.main};">${dm.short}</button>`).join('')}
        </div>
      </div>
      <div class="p-4 space-y-1.5 overflow-y-auto flex-1 text-xs">
        ${available.map(st => {
          const hay = `${st.nickname || ''} ${st.fullNameNoTitle || ''} ${st.className || ''} ${st.dormShort || ''}`.toLowerCase();
          return `
            <button type="button" data-sp-stu data-dorm="${esc(st.dormId)}" data-hay="${esc(hay)}" onclick="window.ROLE_DUTY.toggleSportPickStudentDom('${esc(st.id)}',this)" class="w-full p-2.5 rounded-2xl bg-[#F2F7FD] text-ink flex items-center justify-between gap-2 text-left transition">
              <span class="font-bold truncate">${esc(st.nickname)} · ${esc(st.fullNameNoTitle)} (${esc(st.className)})</span>
              <span class="text-[10.5px] opacity-80 shrink-0">หอ${esc(st.dormShort)}</span>
            </button>
          `;
        }).join('') || '<p class="text-center text-muted py-6">ลงทะเบียนนักเรียนครบแล้ว หรือยังไม่มีรายชื่อนักเรียน</p>'}
      </div>
      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb">
        <button id="btnSaveSportAdd" type="button" onclick="window.ROLE_DUTY.saveAddedSportStudents(this)" class="plp-btn plp-btn-primary w-full">เพิ่มนักเรียนกีฬาเย็น (0 คน)</button>
      </div>
    `, false, true, false);
  },

  async saveAddedSportStudents(btnEl) {
    const d = this.sportAddDraft;
    if (!d || !d.selectedIds.size) return this.app.toast('กรุณาแตะเลือกนักเรียนอย่างน้อย 1 คนค่ะ', 'error');
    const run = async () => {
      const cur = Array.isArray(this.sportDoc?.entries) ? [...this.sportDoc.entries] : [];
      const nowT = nowHHMM();
      d.selectedIds.forEach(sid => {
        const st = this.boardingStudents.find(x => x.id === sid);
        if (!st) return;
        cur.push({
          id: 'sp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
          studentId: st.id,
          nickname: st.nickname || '',
          fullName: st.fullName || st.fullNameNoTitle || '',
          fullNameNoTitle: st.fullNameNoTitle || '',
          className: st.className || '',
          dormId: st.dormId,
          sportType: d.sportType,
          addedAt: nowT,
          sentToDorm: false,
          dormConfirmed: false
        });
      });
      await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries: cur });
      this.app.closeSheet(true);
      this.app.toast(`เพิ่มนักเรียนกีฬาเย็น ${d.selectedIds.size} คนแล้วค่ะ`, 'success');
    };
    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังบันทึก...');
    else await run();
  },

  async sendDormSportBack(dormId) {
    if (!this.canEditDate()) return;
    const prev = JSON.parse(JSON.stringify(this.sportDoc?.entries || []));
    const nowT = nowHHMM();
    const actor = this.getActorInfo(resolveDailyDutyTeam(this.app.roster, this.dateISO, nowT, this.app.getCfg()));
    const next = prev.map(e => (e.dormId === dormId && !e.sentToDorm) ? { ...e, sentToDorm: true, sentAt: nowT, sentBy: actor.displayBy } : e);
    await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries: next });
    showUndoToast(`ส่งนักเรียนกลับหอ${getDorm(dormId).short}แล้ว (แจ้งเตือนฝั่งหอนอนทันที)`, async () => {
      await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries: prev });
    });
  },

  async sendAllSportToDorms(btnEl) {
    if (!this.canEditDate()) return;
    const run = async () => {
      const prev = JSON.parse(JSON.stringify(this.sportDoc?.entries || []));
      const nowT = nowHHMM();
      const actor = this.getActorInfo(resolveDailyDutyTeam(this.app.roster, this.dateISO, nowT, this.app.getCfg()));
      const next = prev.map(e => !e.sentToDorm ? { ...e, sentToDorm: true, sentAt: nowT, sentBy: actor.displayBy } : e);
      await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries: next });
      showUndoToast(`ส่งนักเรียนกีฬาเย็นกลับหอนอนครบทั้งหมดแล้ว (${nowT} น.)`, async () => {
        await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries: prev });
      });
    };
    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังส่งกลับหอ...');
    else await run();
  },

  async removeSportEntry(entryId) {
    if (!this.canEditDate()) return;
    const prev = JSON.parse(JSON.stringify(this.sportDoc?.entries || []));
    const next = prev.filter(e => e.id !== entryId);
    await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries: next });
    showUndoToast('ลบรายชื่อออกจากกีฬาเย็นแล้ว', async () => {
      await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries: prev });
    });
  }
};