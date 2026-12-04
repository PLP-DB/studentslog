/**
 * js/role-duty.js (v4)
 * หน้างานจริงของ ครูเวรประจำวัน และ ครูกีฬาปรับพฤติกรรม
 */
import { FB } from './firebase-core.js';
import { addDoc, collection, serverTimestamp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import {
  DORMS, ATK_DISEASES, esc, getDorm, todayISO, nowHHMM, addDaysISO, formatThaiDate,
  avatarHTML, dormTagHTML, updateDailySummaryDay, sortStudentsMap,
  renderDatePickerBarHTML, showUndoToast
} from './shared-utils.js';

export const DutyRole = {
  app: null,
  isSportOnly: false,
  dateISO: todayISO(),
  tab: 'dorms',   // ค่าเริ่มต้นครูเวรประจำวันคือ "รับส่ง 6 หอ"
  gateMode: 'in',
  onlyUnfilledGate: false,
  search: '',
  dayStudents: [],
  dormStudentsMap: {},
  dormPubMap: {},
  gateDoc: null,
  sportDoc: null,
  gateSheetDraft: null,
  sportAddSearch: '',

  mount(app, isSportOnly = false) {
    this.app = app;
    this.isSportOnly = isSportOnly;
    this.dateISO = todayISO();
    this.tab = isSportOnly ? 'sport' : 'dorms';
    this.subscribeAll();
  },

  subscribeAll() {
    this.app.clearRoleListeners();

    this.app.addRoleUnsub(FB.watchDoc(['students', 'day'], (data) => {
      this.dayStudents = sortStudentsMap(data?.items);
      this.app.render();
    }));

    DORMS.forEach(dm => {
      this.app.addRoleUnsub(FB.watchDoc(['students', dm.id], (data) => {
        this.dormStudentsMap[dm.id] = sortStudentsMap(data?.items);
        this.app.render();
      }));
      this.app.addRoleUnsub(FB.watchDoc(['dailyDormPublic', `${this.dateISO}_${dm.id}`], (data) => {
        this.dormPubMap[dm.id] = data;
        this.app.render();
      }));
    });

    this.app.addRoleUnsub(FB.watchDoc(['dailyGate', this.dateISO], (data) => {
      this.gateDoc = data || { records: {} };
      this.app.render();
    }));

    this.app.addRoleUnsub(FB.watchDoc(['dailySport', this.dateISO], (data) => {
      this.sportDoc = data || { entries: [] };
      this.app.render();
    }));
  },

  changeDate(delta) {
    this.pickDate(addDaysISO(this.dateISO, delta));
  },

  pickDate(newISO) {
    if (!newISO || newISO === this.dateISO) return;
    this.dateISO = newISO;
    this.subscribeAll();
  },

  getTheme() {
    if (this.isSportOnly) {
      return { main: '#C86A2B', dark: '#9B4D1A', soft: '#FDF4ED', border: '#F6DAC5', title: 'ครูกีฬาปรับพฤติกรรม', icon: 'footprints' };
    }
    return { main: '#3B5B8C', dark: '#274066', soft: '#EEF3F9', border: '#D2E0F0', title: 'ครูเวรประจำวัน', icon: 'clipboard-check' };
  },

  getNavItems() {
    if (this.isSportOnly) {
      return [{ id: 'sport', label: 'กีฬาเย็น', icon: 'footprints', badge: (this.sportDoc?.entries || []).filter(e => !e.sentToDorm).length }];
    }
    const recs = this.gateDoc?.records || {};
    const pendingGateOut = this.dayStudents.filter(st => {
      const r = recs[st.id];
      return r && (r.status === 'PRESENT' || r.status === 'LATE') && !r.dismissed && !r.earlyLeave;
    }).length;

    // สลับเอา "รับส่ง 6 หอ" ขึ้นมาก่อน "ป้อมยาม"
    return [
      { id: 'dorms', label: 'รับส่ง 6 หอ', icon: 'building-2', badge: 0 },
      { id: 'gate', label: 'ป้อมยาม', icon: 'shield-check', badge: pendingGateOut },
      { id: 'sport', label: 'กีฬาเย็น', icon: 'footprints', badge: (this.sportDoc?.entries || []).filter(e => !e.sentToDorm).length }
    ];
  },

  getFixedBarConfig() { return null; },

  render(root) {
    const th = this.getTheme();
    root.innerHTML = `
      <div class="space-y-4">
        ${renderDatePickerBarHTML({
          dateISO: this.dateISO,
          onDeltaCall: 'window.ROLE_DUTY.changeDate',
          onPickCall: 'window.ROLE_DUTY.pickDate',
          accentColor: th.main
        })}
        <div id="dutyTabMount"></div>
      </div>
    `;
    const mount = document.getElementById('dutyTabMount');
    if (this.tab === 'dorms') this.renderDormsHandoffTab(mount);
    else if (this.tab === 'gate') this.renderGateTab(mount);
    else this.renderSportTab(mount);
  },

  /* ========================================================================
   * แท็บ 1: รับส่งนักเรียนทั้ง 6 หอนอน (พร้อม Undo)
   * ======================================================================== */
  renderDormsHandoffTab(root) {
    root.innerHTML = `
      <div class="space-y-3 text-xs">
        <div class="bg-white rounded-3xl border border-line p-4 shadow-card">
          <h2 class="font-display font-bold text-base text-ink">รับส่งนักเรียนประจำทั้ง 6 หอนอน</h2>
          <p class="text-muted mt-0.5">ยอดส่งกลับเย็นหักเด็กที่พักเรือนพยาบาลหรือกลับบ้านให้อัตโนมัติ</p>
        </div>

        ${DORMS.map(dm => {
          const pub = this.dormPubMap[dm.id] || {};
          const stList = this.dormStudentsMap[dm.id] || [];
          const cnt = pub.counts || { total: stList.length, inSchool: stList.length, sick: 0, hospital: 0, atHome: 0 };
          return `
            <div class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-3" style="border-left:5px solid ${dm.main};">
              <div class="flex items-center justify-between gap-2">
                <div>
                  <h3 class="font-display font-bold text-sm text-ink">หอ${dm.full}</h3>
                  <p class="${pub.confirmedMorning ? 'text-emerald-700' : 'text-amber-700 font-semibold'}">${pub.confirmedMorning ? `หอยืนยันแล้ว ${pub.confirmedAt} น.` : 'ครูหอยังไม่กดยืนยันรอบเช้า'}</p>
                </div>
                <span class="font-display font-bold text-xl" style="color:${dm.main};">${cnt.inSchool}/${cnt.total}</span>
              </div>

              <div class="grid grid-cols-2 gap-2">
                <button onclick="window.ROLE_DUTY.handoffDorm('${dm.id}','morning',${!pub.confirmedMorning})" class="h-10 rounded-xl font-semibold ${pub.dutyReceivedMorning ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-800 text-white'}">
                  ${pub.dutyReceivedMorning ? `รับเข้าเรียนแล้ว (${pub.dutyMorningAt})` : 'รับเข้าชั้นเรียนเช้า'}
                </button>
                <button onclick="window.ROLE_DUTY.handoffDorm('${dm.id}','evening',false)" class="h-10 rounded-xl font-semibold ${pub.dutySentEvening ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'text-white'}" style="${pub.dutySentEvening ? '' : `background:${dm.main};`}">
                  ${pub.dutySentEvening ? `ส่งกลับหอแล้ว (${pub.dutyEveningAt})` : `ส่งกลับหอเย็น (${cnt.inSchool})`}
                </button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  },

  async handoffDorm(dormId, period, unconfirmedFlag) {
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

    const lbl = `${nextDone ? '' : 'ยกเลิก'}${isMorning ? 'รับเข้าชั้นเรียน' : 'ส่งกลับหอ'} หอ${getDorm(dormId).short}`;
    showUndoToast(lbl, async () => {
      await FB.saveDocMerge(['dailyDormPublic', `${this.dateISO}_${dormId}`], { date: this.dateISO, dormId, ...prevVal });
      this.app.toast('ย้อนกลับสถานะรับส่งหอแล้วค่ะ', 'info');
    });
  },

  /* ========================================================================
   * แท็บ 2: ป้อมยาม (รับเข้าเช้า + ส่งกลับเย็น + Undo 2 ชั้น)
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

    root.innerHTML = `
      <div class="space-y-4">
        <section class="text-white rounded-[26px] p-5 shadow-card space-y-3" style="background:linear-gradient(145deg,#3B5B8C,#274066);">
          <div>
            <span class="inline-flex items-center gap-1.5 text-xs font-semibold bg-white/15 px-2.5 py-1 rounded-full">
              <i data-lucide="shield-check" class="w-3.5 h-3.5"></i> ป้อมยาม · นักเรียนไป-กลับ
            </span>
            <h2 class="font-display font-bold text-2xl pt-2 leading-none">${presentCnt} <span class="text-sm font-sans font-normal text-white/85">/ ${this.dayStudents.length} คน มาเรียน</span></h2>
            <p class="text-xs text-white/85 mt-1">มาสาย ${lateCnt} คน · รอกลับเย็น ${waitingOut.length} คน · รับกลับแล้ว ${dismissedList.length} คน</p>
          </div>

          <div class="bg-white/15 p-1 rounded-2xl grid grid-cols-2 gap-1 text-xs">
            <button onclick="window.ROLE_DUTY.gateMode='in';window.APP.render();" class="py-2 rounded-xl font-bold transition ${this.gateMode==='in'?'bg-white text-ink':'text-white'}">รับเข้าเช้า</button>
            <button onclick="window.ROLE_DUTY.gateMode='out';window.APP.render();" class="py-2 rounded-xl font-bold transition ${this.gateMode==='out'?'bg-white text-ink':'text-white'}">ส่งกลับเย็น (${waitingOut.length})</button>
          </div>
        </section>

        <div class="space-y-2">
          <div class="relative">
            <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2"></i>
            <input type="text" value="${esc(this.search)}" oninput="window.ROLE_DUTY.filterGateDomList(this.value)" placeholder="ค้นหาชื่อเล่น ชื่อจริง หรือห้องเรียน..." class="w-full h-11 bg-white border border-line rounded-2xl pl-10 pr-4 text-sm outline-none" />
          </div>
          ${this.gateMode === 'in' ? `
            <div class="grid grid-cols-2 gap-2 text-xs">
              <button type="button" onclick="window.ROLE_DUTY.onlyUnfilledGate=!window.ROLE_DUTY.onlyUnfilledGate;window.APP.render();" class="h-9 rounded-xl font-semibold border transition ${this.onlyUnfilledGate ? 'bg-amber-600 text-white border-transparent' : 'bg-white text-ink border-line'}">
                ${this.onlyUnfilledGate ? 'กำลังดูเฉพาะยังไม่กรอก ✓' : 'ดูเฉพาะคนที่ยังไม่กรอก'}
              </button>
              <button type="button" onclick="window.ROLE_DUTY.copyGateSummaryLine()" class="h-9 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-display font-bold flex items-center justify-center gap-1">
                <i data-lucide="copy" class="w-3.5 h-3.5"></i> คัดลอกสรุปสาย/ยังไม่มา
              </button>
            </div>
          ` : ''}
        </div>

        <section id="dutyGateList" class="space-y-2.5">
          ${baseList.map(st => {
            const r = recs[st.id];
            const arrived = r && ['PRESENT','LATE'].includes(r.status);
            const hay = `${st.nickname} ${st.fullNameNoTitle} ${st.className}`.toLowerCase();
            const hide = (q && !hay.includes(q)) ? 'style="display:none;"' : '';

            return `
              <div data-gate-row data-hay="${esc(hay)}" ${hide} class="bg-white rounded-3xl border border-line p-3.5 shadow-card flex items-center justify-between gap-2">
                <div class="flex items-center gap-2.5 min-w-0">
                  ${avatarHTML(st, 'sm')}
                  <div class="min-w-0">
                    <p class="font-semibold text-sm text-ink truncate">${esc(st.nickname)} <span class="font-normal text-xs text-muted">${esc(st.fullNameNoTitle)}</span></p>
                    <div class="flex flex-wrap items-center gap-1.5 text-xs text-muted">
                      <span>${esc(st.className)}</span>
                      ${(st.noonMeds || []).length ? '<span class="px-1.5 py-0.2 rounded bg-sky-50 text-sky-700 text-[10.5px] font-semibold">มียากลางวัน</span>' : ''}
                      ${r?.arrivedAt ? `<span>· เข้า ${r.arrivedAt} น.</span>` : ''}
                      ${r?.earlyLeave ? '<span class="px-1.5 py-0.2 rounded bg-rose-50 text-rose-700 text-[10.5px] font-semibold">รับกลับก่อนเวลา</span>' : ''}
                    </div>
                  </div>
                </div>

                ${this.gateMode === 'out' ? `
                  <button onclick="window.ROLE_DUTY.dismissDayStudent('${esc(st.id)}')" class="shrink-0 h-10 px-3.5 rounded-xl bg-emerald-600 text-white font-display font-bold text-xs active:scale-95 transition">รับกลับแล้ว</button>
                ` : arrived ? `
                  <button onclick="window.ROLE_DUTY.openGateCheckinSheet('${esc(st.id)}')" class="shrink-0 px-3 py-1.5 rounded-xl text-xs font-semibold ${r.status==='LATE'?'bg-amber-100 text-amber-800':'bg-emerald-50 text-emerald-700'}">${r.status==='LATE'?'มาสาย ✓':'มาแล้ว ✓'}</button>
                ` : `
                  <button onclick="window.ROLE_DUTY.openGateCheckinSheet('${esc(st.id)}')" class="shrink-0 h-10 px-3.5 rounded-xl bg-slate-800 text-white font-display font-bold text-xs active:scale-95 transition">ติ๊กรับเข้า</button>
                `}
              </div>
            `;
          }).join('') || '<div class="bg-white rounded-3xl border border-line p-8 text-center text-xs text-muted">ไม่มีรายชื่อในรายการนี้ค่ะ</div>'}
        </section>

        <!-- ชั้นที่ 2 ของ Undo: รายชื่อที่รับกลับแล้ววันนี้ พร้อมปุ่มยกเลิก -->
        ${this.gateMode === 'out' && dismissedList.length ? `
          <section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-2.5 text-xs">
            <h3 class="font-display font-bold text-sm text-ink">รับกลับแล้ววันนี้ (${dismissedList.length} คน)</h3>
            ${dismissedList.map(st => {
              const r = recs[st.id] || {};
              return `
                <div class="p-2.5 rounded-2xl bg-canvas border border-line flex items-center justify-between gap-2">
                  <div class="min-w-0">
                    <p class="font-semibold text-ink truncate">${esc(st.nickname)} · ${esc(st.fullNameNoTitle)}</p>
                    <p class="text-muted">${esc(st.className)} · ${r.earlyLeave ? `กลับก่อนเวลา ${r.earlyLeaveAt || ''}` : `รับกลับ ${r.dismissedAt || ''} น.`}</p>
                  </div>
                  <button onclick="window.ROLE_DUTY.undoDismissDayStudent('${esc(st.id)}')" class="shrink-0 px-2.5 py-1 rounded-xl bg-white border border-rose-200 text-rose-600 font-semibold">ยกเลิก</button>
                </div>
              `;
            }).join('')}
          </section>
        ` : ''}
      </div>
    `;
  },

  openGateCheckinSheet(sid) {
    const st = this.dayStudents.find(x => x.id === sid);
    const old = this.gateDoc?.records?.[sid] || {};
    this.gateSheetDraft = {
      sid,
      wasArrived: ['PRESENT', 'LATE', 'ABSENT_POS'].includes(old.status),
      medReceived: old.medReceived ?? ((st.noonMeds || []).length > 0),
      bagOk: old.bagOk ?? true,
      bodyOk: old.bodyOk ?? true,
      bodyNote: old.bodyNote || '',
      atkStatus: old.atkStatus || 'PASS',
      positiveDiseases: old.positiveDiseases || []
    };
    this.renderGateCheckinSheet(st);
  },

  renderGateCheckinSheet(st) {
    const d = this.gateSheetDraft;
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
        <div>
          <h3 class="font-display font-bold text-base text-ink">รับเข้าโรงเรียน · ${esc(st.nickname)}</h3>
          <p class="text-xs text-muted">${esc(st.fullNameNoTitle)} (${esc(st.className)})</p>
        </div>
        <button onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3.5 overflow-y-auto flex-1 text-xs">
        <button onclick="window.ROLE_DUTY.confirmGateCheckin(true)" class="w-full h-11 rounded-2xl bg-emerald-600 text-white font-display font-bold text-sm active:scale-[0.98] transition">✓ ปกติทั้งหมด (บันทึกทันที)</button>

        <div class="p-3 rounded-2xl bg-canvas border border-line space-y-1.5">
          <p class="font-bold text-ink">1. ยากลางวัน</p>
          ${(st.noonMeds || []).length
            ? st.noonMeds.map(m => `<p>• ${esc(m.name)} (${esc(m.dose)})</p>`).join('')
            : '<p class="text-muted">ไม่มียามื้อกลางวัน</p>'}
          ${(st.noonMeds || []).length ? `
            <label class="flex items-center gap-2 pt-1 font-semibold text-ink"><input type="checkbox" ${d.medReceived?'checked':''} onchange="window.ROLE_DUTY.gateSheetDraft.medReceived=this.checked;" class="w-4 h-4 accent-emerald-600" /> รับฝากยากลางวันแล้ว</label>
          ` : ''}
        </div>

        <label class="flex items-center justify-between p-3 rounded-2xl bg-canvas border border-line font-semibold text-ink">
          <span>2. ของใช้และกระเป๋าครบปกติ</span>
          <input type="checkbox" ${d.bagOk?'checked':''} onchange="window.ROLE_DUTY.gateSheetDraft.bagOk=this.checked;" class="w-5 h-5 accent-emerald-600" />
        </label>

        <div class="p-3 rounded-2xl bg-canvas border border-line space-y-2">
          <label class="flex items-center justify-between font-semibold text-ink">
            <span>3. ตรวจร่างกายเบื้องต้นปกติ</span>
            <input type="checkbox" ${d.bodyOk?'checked':''} onchange="window.ROLE_DUTY.gateSheetDraft.bodyOk=this.checked;window.ROLE_DUTY.renderGateCheckinSheet(window.ROLE_DUTY.dayStudents.find(x=>x.id==='${esc(st.id)}'));" class="w-5 h-5 accent-emerald-600" />
          </label>
          ${!d.bodyOk ? `<input type="text" value="${esc(d.bodyNote)}" oninput="window.ROLE_DUTY.gateSheetDraft.bodyNote=this.value;" placeholder="ระบุแผล/รอยช้ำ/อาการ (จะแจ้งหน้าคัดกรองเช้าพยาบาล)..." class="w-full h-10 bg-white border border-rose-200 rounded-xl px-3 text-sm outline-none" />` : ''}
        </div>

        <div class="space-y-1.5">
          <p class="font-bold text-ink">4. ผลตรวจ ATK ประจำสัปดาห์</p>
          <div class="grid grid-cols-3 gap-1.5">
            ${[['PASS','ผ่าน'],['PENDING','รอผล'],['POS','พบเชื้อ']].map(([k, lbl]) => `
              <button onclick="window.ROLE_DUTY.gateSheetDraft.atkStatus='${k}';window.ROLE_DUTY.renderGateCheckinSheet(window.ROLE_DUTY.dayStudents.find(x=>x.id==='${esc(st.id)}'));" class="h-10 rounded-xl font-semibold border ${d.atkStatus===k?(k==='POS'?'bg-rose-600 text-white border-transparent':'bg-slate-800 text-white border-transparent'):'bg-canvas text-ink border-line'}">${lbl}</button>
            `).join('')}
          </div>
          ${d.atkStatus === 'POS' ? `
            <div class="grid grid-cols-2 gap-1.5">
              ${ATK_DISEASES.map(dis => {
                const on = d.positiveDiseases.includes(dis);
                return `<button onclick="window.ROLE_DUTY.toggleGateDis('${dis}','${esc(st.id)}')" class="h-10 rounded-xl font-bold border ${on?'bg-rose-600 text-white border-transparent':'bg-white text-rose-700 border-rose-200'}">${on?'พบ ':''}${dis}</button>`;
              }).join('')}
            </div>
          ` : ''}
        </div>
      </div>
      <div class="p-4 bg-white border-t border-line shrink-0 sheet-safe-pb flex gap-2">
        ${d.wasArrived ? `<button onclick="window.ROLE_DUTY.cancelGateCheckin('${esc(st.id)}')" class="h-12 px-4 rounded-2xl bg-rose-50 text-rose-700 border border-rose-200 font-semibold text-xs">ยกเลิกรับเข้า</button>` : ''}
        <button onclick="window.ROLE_DUTY.confirmGateCheckin(false)" class="flex-1 h-12 rounded-2xl bg-slate-800 text-white font-display font-bold text-sm">บันทึกรับเข้าโรงเรียน</button>
      </div>
    `, false);
  },

  toggleGateDis(dis, sid) {
    const arr = this.gateSheetDraft.positiveDiseases;
    const i = arr.indexOf(dis);
    if (i === -1) arr.push(dis); else arr.splice(i, 1);
    this.renderGateCheckinSheet(this.dayStudents.find(x => x.id === sid));
  },

  async cancelGateCheckin(sid) {
    const st = this.dayStudents.find(x => x.id === sid);
    const resetRec = { status: '', arrivedAt: '', dismissed: false, earlyLeave: false, bodyOk: true, bodyNote: '' };
    await FB.saveDocMerge(['dailyGate', this.dateISO], {
      date: this.dateISO,
      records: { [sid]: resetRec }
    });
    await this.syncDaySummary({ ...(this.gateDoc?.records || {}), [sid]: resetRec });
    this.app.closeSheet(true);
    this.app.toast(`ยกเลิกการรับเข้า (${st?.nickname || ''}) เป็นยังไม่มาแล้วค่ะ`, 'info');
  },

  async confirmGateCheckin(allNormal) {
    const d = this.gateSheetDraft;
    const st = this.dayStudents.find(x => x.id === d.sid);
    const prevRec = { ...(this.gateDoc?.records?.[st.id] || { status: '', arrivedAt: '' }) };
    const now = nowHHMM();
    const isLate = now > (this.app.getCfg().lateTime || '08:00');

    const record = allNormal
      ? { status: isLate ? 'LATE' : 'PRESENT', arrivedAt: now, medReceived: (st.noonMeds||[]).length > 0, bagOk: true, bodyOk: true, bodyNote: '', atkStatus: 'PASS', positiveDiseases: [] }
      : { status: d.atkStatus === 'POS' ? 'ABSENT_POS' : (isLate ? 'LATE' : 'PRESENT'), arrivedAt: now, medReceived: d.medReceived, bagOk: d.bagOk, bodyOk: d.bodyOk, bodyNote: d.bodyNote.trim(), atkStatus: d.atkStatus, positiveDiseases: [...d.positiveDiseases] };

    await FB.saveDocMerge(['dailyGate', this.dateISO], {
      date: this.dateISO,
      records: { [st.id]: record }
    });

    if (record.atkStatus === 'POS' && record.positiveDiseases.length) {
      await addDoc(collection(FB.db, 'pathogenLogs'), {
        date: this.dateISO, studentId: st.id, studentName: `${st.nickname} · ${st.fullNameNoTitle} (${st.className})`,
        dormId: '', className: st.className || '', diseases: record.positiveDiseases, source: 'คัดกรองป้อมยาม', createdAt: serverTimestamp()
      });
    }

    await this.syncDaySummary({ ...(this.gateDoc?.records || {}), [st.id]: record });
    this.app.closeSheet(true);
    showUndoToast(`รับเข้า ${st.nickname} (${record.status === 'LATE' ? 'มาสาย' : 'มาเรียน'}) แล้ว`, async () => {
      await FB.saveDocMerge(['dailyGate', this.dateISO], { date: this.dateISO, records: { [st.id]: prevRec } });
      await this.syncDaySummary({ ...(this.gateDoc?.records || {}), [st.id]: prevRec });
      this.app.toast(`ยกเลิกการรับเข้า ${st.nickname} แล้วค่ะ`, 'info');
    });
  },

  async dismissDayStudent(sid) {
    const st = this.dayStudents.find(x => x.id === sid);
    await FB.saveDocMerge(['dailyGate', this.dateISO], {
      date: this.dateISO,
      records: { [sid]: { dismissed: true, dismissedAt: nowHHMM() } }
    });
    showUndoToast(`บันทึกผู้ปกครองรับ ${st?.nickname || ''} กลับแล้ว`, async () => {
      await this.undoDismissDayStudent(sid);
    });
  },

  async undoDismissDayStudent(sid) {
    await FB.saveDocMerge(['dailyGate', this.dateISO], {
      date: this.dateISO,
      records: { [sid]: { dismissed: false, dismissedAt: '', earlyLeave: false, earlyLeaveAt: '' } }
    });
    this.app.toast('ดึงรายชื่อกลับเข้าคิวรอรับกลับแล้วค่ะ', 'info');
  },

  copyGateSummaryLine() {
    const recs = this.gateDoc?.records || {};
    const lateList = this.dayStudents.filter(st => recs[st.id]?.status === 'LATE');
    const notArrived = this.dayStudents.filter(st => !recs[st.id]?.status);
    const presentCnt = this.dayStudents.filter(st => ['PRESENT', 'LATE'].includes(recs[st.id]?.status)).length;
    const particle = this.app.profile?.particle || 'ค่ะ';

    const lines = [
      `เรียนผู้บริหาร ครูประจำชั้น และคณะครูทุกท่าน`,
      '',
      `ป้อมยาม (ครูเวรประจำวัน) ขออนุญาตแจ้งสรุปยอดนักเรียนไป-กลับ`,
      `วันที่ ${formatThaiDate(this.dateISO, true)}`,
      `มาเรียนแล้ว ${presentCnt}/${this.dayStudents.length} คน (มาสาย ${lateList.length} คน · ยังไม่มา ${notArrived.length} คน)`,
      ''
    ];
    if (lateList.length) {
      lines.push(`• นักเรียนมาสาย (${lateList.length} คน):`);
      lateList.forEach((st, i) => lines.push(`  ${i + 1}. ${st.nickname} · ${st.fullNameNoTitle} (${st.className}) เข้า ${recs[st.id]?.arrivedAt || '-'} น.`));
      lines.push('');
    }
    if (notArrived.length) {
      lines.push(`• ยังไม่เข้าโรงเรียน (${notArrived.length} คน):`);
      notArrived.forEach((st, i) => lines.push(`  ${i + 1}. ${st.nickname} · ${st.fullNameNoTitle} (${st.className})`));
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
   * แท็บ 3: กีฬาปรับพฤติกรรมเย็น (กล่องค้นหาโหมด tall + ปุ่ม Undo & ลบผิดคน)
   * ======================================================================== */
  renderSportTab(root) {
    const entries = this.sportDoc?.entries || [];
    const active = entries.filter(e => !e.sentToDorm);
    const returned = entries.filter(e => e.sentToDorm);

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        <section class="text-white rounded-[26px] p-5 shadow-card space-y-3" style="background:linear-gradient(145deg,#C86A2B,#9B4D1A);">
          <div>
            <span class="inline-flex items-center gap-1.5 text-xs font-semibold bg-white/15 px-2.5 py-1 rounded-full">
              <i data-lucide="footprints" class="w-3.5 h-3.5"></i> กีฬาปรับพฤติกรรมเย็น
            </span>
            <h2 class="font-display font-bold text-2xl pt-2 leading-none">${entries.length} คน <span class="text-sm font-sans font-normal text-white/85">ลงสนามวันนี้</span></h2>
            <p class="text-xs text-white/85 mt-1">อยู่ในสนาม ${active.length} คน · ส่งกลับหอแล้ว ${returned.length} คน</p>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <button onclick="window.ROLE_DUTY.openAddSportSheet()" class="h-11 rounded-2xl bg-white text-ink font-display font-bold text-xs flex items-center justify-center gap-1.5 active:scale-95 transition">
              <i data-lucide="user-plus" class="w-4 h-4 text-orange-700"></i> เพิ่มเด็กเข้าสนาม
            </button>
            <button onclick="window.ROLE_DUTY.sendAllSportToDorms()" ${active.length ? '' : 'disabled'} class="h-11 rounded-2xl bg-white/20 border border-white/30 text-white font-display font-bold text-xs active:scale-95 transition">
              ส่งกลับหอทั้งหมด (${active.length})
            </button>
          </div>
        </section>

        <section class="space-y-2.5">
          ${entries.map(e => {
            const dm = getDorm(e.dormId);
            return `
              <div class="bg-white rounded-3xl border border-line p-3.5 shadow-card flex items-center justify-between gap-2">
                <div class="min-w-0">
                  <p class="font-semibold text-sm text-ink truncate">${esc(e.nickname)} · ${esc(e.fullNameNoTitle)}</p>
                  <div class="flex items-center gap-1.5 mt-0.5">
                    <span class="text-muted">${esc(e.className)}</span>
                    <span class="px-2 py-0.5 rounded-lg font-semibold text-[11px]" style="background:${dm.soft};color:${dm.main};">หอ${dm.short}</span>
                  </div>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  ${e.dormConfirmed
                    ? '<span class="px-2.5 py-1 rounded-xl bg-emerald-50 text-emerald-700 font-semibold">เข้าหอแล้ว ✓</span>'
                    : e.sentToDorm
                      ? `<button onclick="window.ROLE_DUTY.undoSendOneSport('${esc(e.studentId)}')" class="px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 font-semibold">รอหอกดรับ · ยกเลิก</button>`
                      : `<button onclick="window.ROLE_DUTY.sendOneSportToDorm('${esc(e.studentId)}')" class="px-3 py-1.5 rounded-xl bg-orange-600 text-white font-semibold">ส่งกลับหอ</button>
                         <button onclick="window.ROLE_DUTY.removeStudentFromSport('${esc(e.studentId)}')" class="w-8 h-8 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>`
                  }
                </div>
              </div>
            `;
          }).join('') || '<div class="bg-white rounded-3xl border border-line p-8 text-center text-muted">ยังไม่มีนักเรียนลงสนามกีฬาเย็นวันนี้ค่ะ</div>'}
        </section>
      </div>
    `;
  },

  /* เปิดแบบ tall (88dvh) และตรึงช่องค้นหาไว้ด้านบนสุด เพื่อไม่ให้กล่องหดโดนคีย์บอร์ดบัง */
  openAddSportSheet() {
    this.sportAddSearch = '';
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
        <h3 class="font-display font-bold text-base text-ink">เพิ่มนักเรียนเข้ากีฬาเย็น</h3>
        <button onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="px-4 pt-3 pb-2 bg-white border-b border-line/60 shrink-0">
        <input type="text" value="" oninput="window.ROLE_DUTY.updateAddSportList(this.value)" placeholder="พิมพ์ชื่อเล่น ชื่อจริง หรือห้องเรียน..." class="w-full h-11 bg-canvas border border-line rounded-2xl px-3.5 text-sm outline-none" />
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
    const list = allBoarders.filter(st => !existingIds.has(st.id) && (!q || `${st.nickname} ${st.fullNameNoTitle} ${st.className}`.toLowerCase().includes(q))).slice(0, 35);

    box.innerHTML = list.map(st => `
      <button onclick="window.ROLE_DUTY.addStudentToSport('${esc(st.id)}','${esc(st.dormId)}')" class="w-full p-3 rounded-2xl bg-white border border-line flex items-center justify-between text-left active:scale-[0.99] transition">
        <div><p class="font-semibold text-sm text-ink">${esc(st.nickname)} · ${esc(st.fullNameNoTitle)}</p><div class="flex items-center gap-1.5 mt-0.5"><span class="text-muted">${esc(st.className)}</span>${dormTagHTML(st)}</div></div>
        <span class="px-2.5 py-1 rounded-xl bg-orange-50 text-orange-700 font-semibold">+ เพิ่ม</span>
      </button>
    `).join('') || '<p class="text-center text-muted py-6">ไม่พบรายชื่อนักเรียนประจำ</p>';
    if (window.lucide) lucide.createIcons();
  },

  async addStudentToSport(sid, dormId) {
    const st = (this.dormStudentsMap[dormId] || []).find(x => x.id === sid);
    if (!st) return;
    const prev = [...(this.sportDoc?.entries || [])];
    const entries = [...prev, {
      studentId: st.id, nickname: st.nickname, fullNameNoTitle: st.fullNameNoTitle,
      className: st.className, dormId: st.dormId, joinedAt: nowHHMM(), sentToDorm: false, dormConfirmed: false
    }];
    await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries });
    this.updateAddSportList(this.sportAddSearch);
    showUndoToast(`เพิ่ม ${st.nickname} ลงสนามแล้ว`, async () => {
      await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries: prev });
      this.updateAddSportList(this.sportAddSearch);
    });
  },

  async removeStudentFromSport(sid) {
    const prev = [...(this.sportDoc?.entries || [])];
    const removed = prev.find(e => e.studentId === sid);
    const entries = prev.filter(e => e.studentId !== sid);
    await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries });
    showUndoToast(`นำ ${removed?.nickname || ''} ออกจากสนามแล้ว`, async () => {
      await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries: prev });
    });
  },

  async sendOneSportToDorm(sid) {
    const prev = [...(this.sportDoc?.entries || [])];
    const target = prev.find(e => e.studentId === sid);
    const entries = prev.map(e => e.studentId === sid ? { ...e, sentToDorm: true, sentAt: nowHHMM() } : e);
    await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries });
    showUndoToast(`แจ้งส่ง ${target?.nickname || ''} กลับหอแล้ว`, async () => {
      await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries: prev });
    });
  },

  async undoSendOneSport(sid) {
    const entries = (this.sportDoc?.entries || []).map(e => e.studentId === sid ? { ...e, sentToDorm: false, sentAt: '' } : e);
    await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries });
    this.app.toast('ยกเลิกการส่งกลับหอแล้วค่ะ', 'info');
  },

  async sendAllSportToDorms() {
    const prev = [...(this.sportDoc?.entries || [])];
    const entries = prev.map(e => ({ ...e, sentToDorm: true, sentAt: e.sentAt || nowHHMM() }));
    await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries });
    showUndoToast('แจ้งส่งกลับหอนอนครบทุกคนแล้ว', async () => {
      await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries: prev });
      this.app.toast('ยกเลิกการส่งกลับหอทั้งหมดแล้วค่ะ', 'info');
    });
  }
};
