/**
 * js/role-duty.js (v3)
 * หน้างานจริงของ ครูเวรประจำวัน และ ครูกีฬาปรับพฤติกรรม
 * - แก้ปัญหาช่องค้นหาหลุดโฟกัสขณะพิมพ์ในทั้งหน้าป้อมยามและแผงเพิ่มเด็กกีฬาเย็น
 */
import { FB } from './firebase-core.js';
import { addDoc, collection, serverTimestamp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import {
  DORMS, ATK_DISEASES, esc, getDorm, todayISO, nowHHMM, formatThaiDate,
  avatarHTML, dormTagHTML, updateDailySummaryDay, sortStudentsMap
} from './shared-utils.js';

export const DutyRole = {
  app: null,
  isSportOnly: false,
  dateISO: todayISO(),
  tab: 'gate',
  gateMode: 'in',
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
    this.tab = isSportOnly ? 'sport' : 'gate';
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

    return [
      { id: 'gate', label: 'ป้อมยาม', icon: 'shield-check', badge: pendingGateOut },
      { id: 'dorms', label: 'รับส่ง 6 หอ', icon: 'building-2', badge: 0 },
      { id: 'sport', label: 'กีฬาเย็น', icon: 'footprints', badge: (this.sportDoc?.entries || []).filter(e => !e.sentToDorm).length }
    ];
  },

  getFixedBarConfig() { return null; },

  render(root) {
    if (this.tab === 'gate') this.renderGateTab(root);
    else if (this.tab === 'dorms') this.renderDormsHandoffTab(root);
    else this.renderSportTab(root);
  },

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

    const baseList = this.gateMode === 'out' ? waitingOut : this.dayStudents;

    root.innerHTML = `
      <div class="space-y-4">
        <section class="text-white rounded-[26px] p-5 shadow-card space-y-3" style="background:linear-gradient(145deg,#3B5B8C,#274066);">
          <div class="flex items-start justify-between gap-2">
            <div>
              <span class="inline-flex items-center gap-1.5 text-xs font-semibold bg-white/15 px-2.5 py-1 rounded-full">
                <i data-lucide="shield-check" class="w-3.5 h-3.5"></i> ป้อมยาม · นักเรียนไป-กลับ
              </span>
              <h2 class="font-display font-bold text-2xl pt-2 leading-none">${presentCnt} <span class="text-sm font-sans font-normal text-white/85">/ ${this.dayStudents.length} คน มาเรียน</span></h2>
              <p class="text-xs text-white/85 mt-1">${formatThaiDate(this.dateISO, true)} · มาสาย ${lateCnt} คน · รอกลับเย็น ${waitingOut.length} คน</p>
            </div>
          </div>

          <div class="bg-white/15 p-1 rounded-2xl grid grid-cols-2 gap-1 text-xs">
            <button onclick="window.ROLE_DUTY.gateMode='in';window.APP.render();" class="py-2 rounded-xl font-bold transition ${this.gateMode==='in'?'bg-white text-ink':'text-white'}">รับเข้าเช้า</button>
            <button onclick="window.ROLE_DUTY.gateMode='out';window.APP.render();" class="py-2 rounded-xl font-bold transition ${this.gateMode==='out'?'bg-white text-ink':'text-white'}">ส่งกลับเย็น (${waitingOut.length})</button>
          </div>
        </section>

        <!-- ช่องค้นหาแยกจากกล่องรายการเพื่อไม่ให้หลุดโฟกัส -->
        <div class="relative">
          <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2"></i>
          <input type="text" value="${esc(this.search)}" oninput="window.ROLE_DUTY.filterGateDomList(this.value)" placeholder="ค้นหาชื่อเล่น ชื่อจริง หรือห้องเรียน..." class="w-full h-11 bg-white border border-line rounded-2xl pl-10 pr-4 text-sm outline-none" />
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
      </div>
    `;
  },

  openGateCheckinSheet(sid) {
    const st = this.dayStudents.find(x => x.id === sid);
    const old = this.gateDoc?.records?.[sid] || {};
    this.gateSheetDraft = {
      sid,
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
      <div class="p-4 bg-white border-t border-line shrink-0 sheet-safe-pb">
        <button onclick="window.ROLE_DUTY.confirmGateCheckin(false)" class="w-full h-12 rounded-2xl bg-slate-800 text-white font-display font-bold text-sm">บันทึกรับเข้าโรงเรียน</button>
      </div>
    `, false);
  },

  toggleGateDis(dis, sid) {
    const arr = this.gateSheetDraft.positiveDiseases;
    const i = arr.indexOf(dis);
    if (i === -1) arr.push(dis); else arr.splice(i, 1);
    this.renderGateCheckinSheet(this.dayStudents.find(x => x.id === sid));
  },

  async confirmGateCheckin(allNormal) {
    const d = this.gateSheetDraft;
    const st = this.dayStudents.find(x => x.id === d.sid);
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
    this.app.toast(`บันทึก ${st.nickname} (${record.status === 'LATE' ? 'มาสาย' : 'มาเรียน'}) แล้วค่ะ`, 'success');
  },

  async dismissDayStudent(sid) {
    await FB.saveDocMerge(['dailyGate', this.dateISO], {
      date: this.dateISO,
      records: { [sid]: { dismissed: true, dismissedAt: nowHHMM() } }
    });
    this.app.toast('บันทึกผู้ปกครองรับกลับแล้วค่ะ', 'success');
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

  renderDormsHandoffTab(root) {
    root.innerHTML = `
      <div class="space-y-3 text-xs">
        <div class="bg-white rounded-3xl border border-line p-4 shadow-card">
          <h2 class="font-display font-bold text-base text-ink">รับส่งนักเรียนประจำทั้ง 6 หอนอน</h2>
          <p class="text-muted mt-0.5">ยอดส่งกลับเย็นจะหักเด็กที่พักเรือนพยาบาลหรือกลับบ้านให้อัตโนมัติ</p>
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
    const now = nowHHMM();
    const patch = period === 'morning'
      ? { dutyReceivedMorning: true, dutyMorningAt: now }
      : { dutySentEvening: true, dutyEveningAt: now };
    await FB.saveDocMerge(['dailyDormPublic', `${this.dateISO}_${dormId}`], { date: this.dateISO, dormId, ...patch });
    if (period === 'morning' && unconfirmedFlag) {
      await FB.logAudit(`รับเข้าชั้นเรียน หอ${getDorm(dormId).full} ตามยอดเดิม (ครูหอยังไม่ยืนยันรอบเช้า)`, true);
    }
    this.app.toast(`บันทึก${period === 'morning' ? 'รับเข้าชั้นเรียน' : 'ส่งกลับหอนอน'} หอ${getDorm(dormId).short} แล้วค่ะ`, 'success');
  },

  renderSportTab(root) {
    const entries = this.sportDoc?.entries || [];
    const active = entries.filter(e => !e.sentToDorm);
    const returned = entries.filter(e => e.sentToDorm);

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        <section class="text-white rounded-[26px] p-5 shadow-card space-y-3" style="background:linear-gradient(145deg,#C86A2B,#9B4D1A);">
          <div class="flex items-start justify-between">
            <div>
              <span class="inline-flex items-center gap-1.5 text-xs font-semibold bg-white/15 px-2.5 py-1 rounded-full">
                <i data-lucide="footprints" class="w-3.5 h-3.5"></i> กีฬาปรับพฤติกรรมเย็น
              </span>
              <h2 class="font-display font-bold text-2xl pt-2 leading-none">${entries.length} คน <span class="text-sm font-sans font-normal text-white/85">ลงสนามวันนี้</span></h2>
              <p class="text-xs text-white/85 mt-1">อยู่ในสนาม ${active.length} คน · ส่งกลับหอแล้ว ${returned.length} คน</p>
            </div>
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
                ${e.dormConfirmed
                  ? '<span class="px-2.5 py-1 rounded-xl bg-emerald-50 text-emerald-700 font-semibold shrink-0">เข้าหอแล้ว ✓</span>'
                  : e.sentToDorm
                    ? '<span class="px-2.5 py-1 rounded-xl bg-amber-50 text-amber-800 font-semibold shrink-0">รอหอกดรับ</span>'
                    : `<button onclick="window.ROLE_DUTY.sendOneSportToDorm('${esc(e.studentId)}')" class="px-3 py-1.5 rounded-xl bg-orange-600 text-white font-semibold shrink-0">ส่งกลับหอ</button>`
                }
              </div>
            `;
          }).join('') || '<div class="bg-white rounded-3xl border border-line p-8 text-center text-muted">ยังไม่มีนักเรียนลงสนามกีฬาเย็นวันนี้ค่ะ</div>'}
        </section>
      </div>
    `;
  },

  /* แผงเพิ่มเด็กกีฬาเย็น: แยก <input> ออกจากกล่องผลลัพธ์เพื่อให้พิมพ์ต่อเนื่องได้ไม่เด้งหลุด */
  openAddSportSheet() {
    this.sportAddSearch = '';
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
        <h3 class="font-display font-bold text-base text-ink">เพิ่มนักเรียนเข้ากีฬาเย็น</h3>
        <button onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-2.5 overflow-y-auto flex-1 text-xs sheet-safe-pb">
        <input type="text" value="" oninput="window.ROLE_DUTY.updateAddSportList(this.value)" placeholder="พิมพ์ชื่อเล่น ชื่อจริง หรือห้องเรียน..." class="w-full h-11 bg-canvas border border-line rounded-2xl px-3.5 text-sm outline-none" />
        <div id="dutySportAddList" class="space-y-2"></div>
      </div>
    `, false);
    this.updateAddSportList('');
  },

  updateAddSportList(qVal) {
    this.sportAddSearch = qVal;
    const box = document.getElementById('dutySportAddList');
    if (!box) return;
    const allBoarders = DORMS.flatMap(dm => this.dormStudentsMap[dm.id] || []);
    const existingIds = new Set((this.sportDoc?.entries || []).map(e => e.studentId));
    const q = qVal.trim().toLowerCase();
    const list = allBoarders.filter(st => !existingIds.has(st.id) && (!q || `${st.nickname} ${st.fullNameNoTitle} ${st.className}`.toLowerCase().includes(q))).slice(0, 30);

    box.innerHTML = list.map(st => `
      <button onclick="window.ROLE_DUTY.addStudentToSport('${esc(st.id)}','${esc(st.dormId)}')" class="w-full p-3 rounded-2xl bg-white border border-line flex items-center justify-between text-left">
        <div><p class="font-semibold text-sm text-ink">${esc(st.nickname)} · ${esc(st.fullNameNoTitle)}</p><div class="flex items-center gap-1.5 mt-0.5"><span class="text-muted">${esc(st.className)}</span>${dormTagHTML(st)}</div></div>
        <span class="px-2.5 py-1 rounded-xl bg-orange-50 text-orange-700 font-semibold">+ เพิ่ม</span>
      </button>
    `).join('') || '<p class="text-center text-muted py-6">ไม่พบรายชื่อนักเรียนประจำ</p>';
    if (window.lucide) lucide.createIcons();
  },

  async addStudentToSport(sid, dormId) {
    const st = (this.dormStudentsMap[dormId] || []).find(x => x.id === sid);
    if (!st) return;
    const entries = [...(this.sportDoc?.entries || []), {
      studentId: st.id, nickname: st.nickname, fullNameNoTitle: st.fullNameNoTitle,
      className: st.className, dormId: st.dormId, joinedAt: nowHHMM(), sentToDorm: false, dormConfirmed: false
    }];
    await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries });
    this.app.toast(`เพิ่ม ${st.nickname} ลงสนามกีฬาเย็นแล้วค่ะ`, 'success');
    this.updateAddSportList(this.sportAddSearch);
  },

  async sendOneSportToDorm(sid) {
    const entries = (this.sportDoc?.entries || []).map(e => e.studentId === sid ? { ...e, sentToDorm: true, sentAt: nowHHMM() } : e);
    await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries });
    this.app.toast('แจ้งส่งกลับหอนอนแล้วค่ะ', 'success');
  },

  async sendAllSportToDorms() {
    const entries = (this.sportDoc?.entries || []).map(e => ({ ...e, sentToDorm: true, sentAt: e.sentAt || nowHHMM() }));
    await FB.saveDocMerge(['dailySport', this.dateISO], { date: this.dateISO, entries });
    this.app.toast('แจ้งส่งกลับหอนอนครบทุกคนแล้วค่ะ', 'success');
  }
};
