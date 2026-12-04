/**
 * js/role-homeroom.js (v4)
 * หน้างานจริงของ ครูประจำชั้น (3 แท็บ: เช็คชื่อห้อง · เด็กประจำในห้อง · ยาและพยาบาล)
 */
import { FB } from './firebase-core.js';
import { where } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import {
  DORMS, esc, todayISO, nowHHMM, addDaysISO, daysBetweenISO, formatThaiDate, avatarHTML, dormTagHTML,
  updateDailySummaryDay, sortStudentsMap, renderDatePickerBarHTML, showUndoToast
} from './shared-utils.js';

export const HomeroomRole = {
  app: null,
  className: 'ป.6/1',
  dateISO: todayISO(),
  tab: 'check',
  search: '',
  allBuckets: {},
  dormPubMap: {},
  dormStatusMap: {},
  gateDoc: null,
  clinicAlerts: [],

  mount(app, className) {
    this.app = app;
    this.className = className || 'ป.6/1';
    this.dateISO = todayISO();
    this.tab = 'check';
    this.search = '';
    this.subscribeAll();
  },

  subscribeAll() {
    this.app.clearRoleListeners();

    ['chai1','chai2','chai3','chai4','ying1','ying2','day','homeschool'].forEach(bKey => {
      this.app.addRoleUnsub(FB.watchDoc(['students', bKey], (data) => {
        this.allBuckets[bKey] = sortStudentsMap(data?.items);
        this.app.render();
      }));
    });

    DORMS.forEach(dm => {
      this.app.addRoleUnsub(FB.watchDoc(['dailyDormPublic', `${this.dateISO}_${dm.id}`], (data) => {
        this.dormPubMap[dm.id] = data || {};
        this.app.render();
      }));
      this.app.addRoleUnsub(FB.watchDoc(['dormCurrentStatus', dm.id], (data) => {
        this.dormStatusMap[dm.id] = data || {};
        this.app.render();
      }));
    });

    this.app.addRoleUnsub(FB.watchDoc(['dailyGate', this.dateISO], (data) => {
      this.gateDoc = data || { records: {} };
      this.app.render();
    }));

    this.app.addRoleUnsub(FB.watchCollection('infirmaryCases', [where('date', '==', this.dateISO)], (rows) => {
      this.clinicAlerts = rows.filter(c => c.className === this.className);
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

  getMyStudents() {
    const all = Object.values(this.allBuckets).flat();
    return all.filter(st => (st.className || '').trim() === this.className.trim());
  },

  getTheme() {
    return { main: '#2D6E6B', dark: '#1E4E4C', soft: '#EDF7F6', border: '#C6E4E2', title: `ครูประจำชั้น ${this.className}`, icon: 'book-open' };
  },

  getNavItems() {
    const activeAlerts = this.clinicAlerts.filter(c => c.status === 'ตรวจ/รักษาแล้ว - รอกลับห้อง/หอ' || c.status === 'ดูแลต่อเนื่อง' || c.continuousCare).length;
    return [
      { id: 'check', label: 'เช็คชื่อห้อง', icon: 'clipboard-list', badge: 0 },
      { id: 'boarders', label: 'เด็กประจำ', icon: 'home', badge: 0 },
      { id: 'meds_clinic', label: 'ยาและพยาบาล', icon: 'pill', badge: activeAlerts }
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

  render(root) {
    const myStudents = this.getMyStudents();
    const dayList = myStudents.filter(s => s.studentType === 'ไป-กลับ');
    const boarderList = myStudents.filter(s => s.studentType === 'ประจำ');
    const homeList = myStudents.filter(s => s.studentType === 'เรียนตามบ้าน');

    root.innerHTML = `
      <div class="space-y-4">
        ${renderDatePickerBarHTML({
          dateISO: this.dateISO,
          onDeltaCall: 'window.ROLE_HOMEROOM.changeDate',
          onPickCall: 'window.ROLE_HOMEROOM.pickDate',
          accentColor: '#2D6E6B'
        })}
        <div id="hrTabMount"></div>
      </div>
    `;
    const mount = document.getElementById('hrTabMount');
    if (this.tab === 'check') this.renderCheckTab(mount, dayList, boarderList, homeList);
    else if (this.tab === 'boarders') this.renderBoardersTab(mount, boarderList);
    else this.renderMedsClinicTab(mount, dayList);
  },

  renderCheckTab(root, dayList, boarderList, homeList) {
    const recs = this.gateDoc?.records || {};
    const dayPresent = dayList.filter(st => ['PRESENT','LATE'].includes(recs[st.id]?.status)).length;
    const boarderPresent = boarderList.filter(st => (this.dormPubMap[st.dormId]?.statuses?.[st.id] || 'IN_SCHOOL') === 'IN_SCHOOL').length;
    const q = this.search.trim().toLowerCase();

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        <section class="text-white rounded-[26px] p-5 shadow-card space-y-3" style="background:linear-gradient(145deg,#2D6E6B,#1E4E4C);">
          <span class="inline-flex items-center gap-1.5 text-xs font-semibold bg-white/15 px-2.5 py-1 rounded-full">
            <i data-lucide="book-open" class="w-3.5 h-3.5"></i> ห้องเรียน ${esc(this.className)} · ${formatThaiDate(this.dateISO, true)}
          </span>
          <h2 class="font-display font-bold text-2xl leading-none">${dayPresent + boarderPresent} <span class="text-sm font-sans font-normal text-white/85">/ ${dayList.length + boarderList.length} คน มาเรียน</span></h2>
          <div class="grid grid-cols-3 gap-2 text-center">
            <div class="bg-white/15 rounded-2xl py-2"><p class="font-display font-bold text-lg leading-none">${dayPresent}/${dayList.length}</p><p class="text-[10.5px] text-white/85 mt-1">ไป-กลับ</p></div>
            <div class="bg-white/15 rounded-2xl py-2"><p class="font-display font-bold text-lg leading-none">${boarderPresent}/${boarderList.length}</p><p class="text-[10.5px] text-white/85 mt-1">ประจำ</p></div>
            <div class="bg-white/15 rounded-2xl py-2"><p class="font-display font-bold text-lg leading-none">${homeList.length}</p><p class="text-[10.5px] text-white/85 mt-1">เรียนบ้าน</p></div>
          </div>
          <button type="button" onclick="window.ROLE_HOMEROOM.copyClassCheckSummary()" class="w-full h-10 rounded-2xl bg-white/15 hover:bg-white/25 border border-white/25 text-white font-display font-bold text-xs flex items-center justify-center gap-1.5">
            <i data-lucide="copy" class="w-3.5 h-3.5"></i> คัดลอกสรุปเช็คชื่อห้องส่ง LINE
          </button>
        </section>

        ${dayList.length > 5 ? `
          <div class="relative">
            <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2"></i>
            <input type="text" value="${esc(this.search)}" oninput="window.ROLE_HOMEROOM.filterDomList(this.value)" placeholder="ค้นหาชื่อนักเรียนในห้อง..." class="w-full h-11 bg-white border border-line rounded-2xl pl-10 pr-4 text-sm outline-none" />
          </div>
        ` : ''}

        <section class="space-y-2.5">
          <h3 class="font-display font-bold text-sm text-ink px-1">นักเรียนไป-กลับในห้อง (${dayList.length} คน)</h3>
          ${dayList.map(st => {
            const r = recs[st.id] || {};
            const stLbl = r.earlyLeave ? ['กลับก่อนเวลา','bg-rose-50 text-rose-700']
              : r.status === 'PRESENT' ? [`มาเรียน ${r.arrivedAt||''}`,'bg-emerald-50 text-emerald-700']
              : r.status === 'LATE' ? [`มาสาย ${r.arrivedAt||''}`,'bg-amber-100 text-amber-800']
              : r.status === 'LEAVE_SICK' ? ['ลาป่วย','bg-purple-50 text-purple-800']
              : r.status === 'LEAVE_PERSONAL' ? ['ลากิจ','bg-canvas text-muted']
              : ['ยังไม่มา','bg-canvas text-muted'];
            const hay = `${st.nickname} ${st.fullNameNoTitle}`.toLowerCase();
            const hide = (q && !hay.includes(q)) ? 'style="display:none;"' : '';

            return `
              <div data-hr-row data-hay="${esc(hay)}" ${hide} class="bg-white rounded-3xl border border-line p-3.5 shadow-card space-y-2.5">
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-2.5 min-w-0">
                    ${avatarHTML(st, 'sm')}
                    <div class="min-w-0">
                      <p class="font-semibold text-sm text-ink truncate">${esc(st.nickname)} · ${esc(st.fullNameNoTitle)}</p>
                      <p class="text-muted">${st.foodAllergy ? `แพ้: ${esc(st.foodAllergy)}` : 'ไป-กลับ'}</p>
                    </div>
                  </div>
                  <span class="shrink-0 px-2.5 py-1 rounded-xl font-semibold ${stLbl[1]}">${stLbl[0]}</span>
                </div>

                <div class="flex flex-wrap gap-1.5">
                  ${!['PRESENT','LATE'].includes(r.status) ? `
                    <button onclick="window.ROLE_HOMEROOM.markDayStatus('${esc(st.id)}','LATE')" class="flex-1 h-9 rounded-xl bg-teal-700 text-white font-semibold">รับมาสาย</button>
                    <button onclick="window.ROLE_HOMEROOM.markDayStatus('${esc(st.id)}','LEAVE_SICK')" class="px-3 h-9 rounded-xl bg-canvas border border-line text-ink font-semibold">ลาป่วย</button>
                    <button onclick="window.ROLE_HOMEROOM.markDayStatus('${esc(st.id)}','LEAVE_PERSONAL')" class="px-3 h-9 rounded-xl bg-canvas border border-line text-ink font-semibold">ลากิจ</button>
                  ` : !r.earlyLeave ? `
                    <button onclick="window.ROLE_HOMEROOM.markEarlyLeave('${esc(st.id)}')" class="w-full h-9 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 font-semibold">ผู้ปกครองมารับกลับก่อน 16:00 (ตัดคิวป้อมยาม)</button>
                  ` : ''}
                </div>
              </div>
            `;
          }).join('') || '<div class="bg-white rounded-3xl border border-line p-6 text-center text-muted">ไม่มีนักเรียนไป-กลับในห้องนี้ค่ะ</div>'}
        </section>
      </div>
    `;
  },

  async markDayStatus(sid, status) {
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

  async markEarlyLeave(sid) {
    await FB.saveDocMerge(['dailyGate', this.dateISO], {
      date: this.dateISO,
      records: { [sid]: { earlyLeave: true, earlyLeaveAt: nowHHMM(), dismissed: true } }
    });
    showUndoToast('บันทึกกลับก่อนเวลาและตัดคิวป้อมยามแล้ว', async () => {
      await FB.saveDocMerge(['dailyGate', this.dateISO], {
        date: this.dateISO,
        records: { [sid]: { earlyLeave: false, earlyLeaveAt: '', dismissed: false } }
      });
      this.app.toast('ยกเลิกการกลับก่อนเวลาแล้วค่ะ', 'info');
    });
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

    const lines = [
      `เรียนผู้บริหาร และคณะครูทุกท่าน`,
      '',
      `ครูประจำชั้นห้อง ${this.className} ขออนุญาตแจ้งสรุปการมาเรียน`,
      `วันที่ ${formatThaiDate(this.dateISO, true)}`,
      `• มาเรียนรวม: ${dayPresent + boarderPresent}/${dayList.length + boarderList.length} คน (ประจำ ${boarderPresent}/${boarderList.length} · ไป-กลับ ${dayPresent}/${dayList.length})`,
      homeList.length ? `• เรียนตามบ้าน: ${homeList.length} คน` : null,
      leaveSick.length ? `• ลาป่วย: ${leaveSick.map(s => s.nickname).join(', ')} (${leaveSick.length} คน)` : null,
      leavePers.length ? `• ลากิจ: ${leavePers.map(s => s.nickname).join(', ')} (${leavePers.length} คน)` : null,
      '',
      `ขอบคุณ${particle} 🙏🏻`
    ].filter(x => x !== null);
    this.app.copyText(lines.join('\n'));
  },

  renderBoardersTab(root, boarderList) {
    const feverTh = Number(this.app.getCfg().feverThreshold) || 37.5;
    root.innerHTML = `
      <div class="space-y-3 text-xs">
        <div class="bg-white rounded-3xl border border-line p-4 shadow-card">
          <h2 class="font-display font-bold text-sm text-ink">ข้อมูลเช้าของเด็กประจำในห้อง (${boarderList.length} คน)</h2>
          <p class="text-muted mt-0.5">แสดงสถานะ อุณหภูมิเช้า และอารมณ์เช้าจากหอนอน</p>
        </div>

        ${boarderList.map(st => {
          const pub = this.dormPubMap[st.dormId] || {};
          const submitted = Boolean(pub.confirmedMorning);
          const s = pub.statuses?.[st.id] || 'IN_SCHOOL';
          const temp = pub.morningTemps?.[st.id] || '';
          const mood = pub.morningMoods?.[st.id] || 'ปกติ';
          const lowSleep = pub.lowSleepMap?.[st.id];
          const isFever = submitted && !isNaN(parseFloat(temp)) && parseFloat(temp) >= feverTh;
          const appt = this.dormStatusMap[st.dormId]?.appointments?.[st.id];
          const nearAppt = appt?.date && daysBetweenISO(this.dateISO, appt.date) >= 0 && daysBetweenISO(this.dateISO, appt.date) <= 7;

          return `
            <div class="bg-white rounded-3xl border ${isFever ? 'border-rose-300 bg-rose-50/15' : 'border-line'} p-3.5 shadow-card flex items-center justify-between gap-2">
              <div class="flex items-center gap-2.5 min-w-0">
                ${avatarHTML(st, 'sm', isFever)}
                <div class="min-w-0">
                  <p class="font-semibold text-sm text-ink truncate">${esc(st.nickname)} · ${esc(st.fullNameNoTitle)}</p>
                  <div class="flex flex-wrap items-center gap-1.5 mt-0.5">
                    ${dormTagHTML(st)}
                    ${submitted
                      ? `<span class="px-2 py-0.5 rounded-lg bg-canvas text-ink font-semibold">อารมณ์: ${esc(mood)}</span>`
                      : `<span class="px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 font-semibold">รอครูหอนอนส่งยอดเช้า</span>`
                    }
                    ${submitted && lowSleep ? `<span class="px-2 py-0.5 rounded-lg bg-purple-50 text-purple-800 font-semibold">นอน ${lowSleep} ชม.</span>` : ''}
                    ${nearAppt ? `<span class="px-2 py-0.5 rounded-lg bg-purple-100 text-purple-800 font-bold text-[10.5px]">นัดหมอ ${formatThaiDate(appt.date)}</span>` : ''}
                  </div>
                </div>
              </div>
              <div class="text-right shrink-0">
                ${submitted ? (temp ? `<span class="px-2.5 py-1 rounded-xl font-bold ${isFever?'bg-rose-600 text-white':'bg-canvas text-ink'}">${esc(temp)}°C</span>` : '') : ''}
                <p class="text-[11px] text-muted mt-1">${submitted ? (s==='AT_HOME'?'กลับบ้าน':s==='HOSPITAL'?'ส่งต่อ รพ.':s==='INFIRMARY'?'เรือนพยบ.':'มาเรียน') : 'ยังไม่ส่งยอด'}</p>
              </div>
            </div>
          `;
        }).join('') || '<div class="bg-white rounded-3xl border border-line p-8 text-center text-muted">ไม่มีนักเรียนประจำในห้องนี้ค่ะ</div>'}
      </div>
    `;
  },

  renderMedsClinicTab(root, dayList) {
    const recs = this.gateDoc?.records || {};
    const medStudents = dayList.filter(st => (st.noonMeds || []).length > 0 && ['PRESENT','LATE'].includes(recs[st.id]?.status));

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        <section class="space-y-2.5">
          <h2 class="font-display font-bold text-sm text-ink px-1">ยากลางวัน (นักเรียนไป-กลับในห้อง · ${medStudents.length} คน)</h2>
          ${medStudents.map(st => {
            const cur = recs[st.id]?.noonMedStatus || '';
            return `
              <div class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-2.5">
                <div class="flex items-center justify-between">
                  <p class="font-semibold text-sm text-ink">${esc(st.nickname)} · ${esc(st.fullNameNoTitle)}</p>
                  ${cur ? `<span class="px-2.5 py-1 rounded-xl font-semibold ${cur==='กินแล้ว'?'bg-emerald-50 text-emerald-700':'bg-rose-100 text-rose-800'}">${esc(cur)}</span>` : ''}
                </div>
                <div class="bg-canvas rounded-xl p-2.5 space-y-1">
                  ${st.noonMeds.map(m => `<p>• <b>${esc(m.name)}</b>: ${esc(m.dose)} (${esc(m.timing)})</p>`).join('')}
                </div>
                <div class="grid grid-cols-2 gap-2">
                  <button onclick="window.ROLE_HOMEROOM.markNoonMed('${esc(st.id)}','กินแล้ว')" class="h-9 rounded-xl font-semibold ${cur==='กินแล้ว'?'bg-emerald-600 text-white':'bg-canvas border border-line text-ink'}">กินยาแล้ว ✓</button>
                  <button onclick="window.ROLE_HOMEROOM.markNoonMed('${esc(st.id)}','ไม่กิน/ไม่ได้เอามา')" class="h-9 rounded-xl font-semibold ${cur && cur!=='กินแล้ว'?'bg-rose-600 text-white':'bg-canvas border border-line text-ink'}">ไม่ได้กิน</button>
                </div>
              </div>
            `;
          }).join('') || '<div class="bg-white rounded-3xl border border-line p-6 text-center text-muted">ไม่มีนักเรียนไป-กลับที่ต้องกินยากลางวันวันนี้ค่ะ</div>'}
        </section>

        <section class="space-y-2.5">
          <h2 class="font-display font-bold text-sm text-ink px-1">สถานะเรือนพยาบาลของนักเรียนในห้อง (${this.clinicAlerts.length})</h2>
          ${this.clinicAlerts.map(c => `
            <div class="bg-white rounded-3xl border border-purple-200 p-4 shadow-card space-y-1.5">
              <div class="flex justify-between gap-2">
                <b class="text-sm text-ink">${esc(c.studentNameNoTitle)}</b>
                <span class="px-2.5 py-0.5 rounded-xl bg-purple-100 text-purple-800 font-semibold shrink-0">${esc(c.status)}</span>
              </div>
              <p class="text-muted">อาการ: ${esc((c.symptoms||[]).join(', ') || '-')}</p>
              ${c.continuousCare ? `<p class="text-rose-700 font-semibold">เฝ้าระวัง: ${esc(c.continuousCare)}</p>` : ''}
            </div>
          `).join('') || '<div class="bg-white rounded-3xl border border-line p-6 text-center text-muted">ไม่มีนักเรียนในห้องเข้ารับบริการเรือนพยาบาลวันนี้ค่ะ</div>'}
        </section>
      </div>
    `;
  },

  async markNoonMed(sid, status) {
    await FB.saveDocMerge(['dailyGate', this.dateISO], {
      date: this.dateISO,
      records: { [sid]: { noonMedStatus: status, noonMedAt: nowHHMM() } }
    });
    this.app.toast('บันทึกการรับประทานยากลางวันแล้วค่ะ', 'success');
  }
};
