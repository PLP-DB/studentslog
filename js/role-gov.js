/**
 * js/role-gov.js (v4)
 * หน้างานจริงของ ผู้บริหาร (exec) · ครูธุรการ (clerk) · ครูทั่วไป (general)
 */
import { FB } from './firebase-core.js';
import {
  DORMS, THAI_MONTHS_FULL, DEFAULT_SYMPTOMS, esc, getDorm, todayISO, addDaysISO, formatThaiDate,
  avatarHTML, dormTagHTML, sortStudentsMap, parseKnownMultiSelect, renderDatePickerBarHTML
} from './shared-utils.js';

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

  summaryDoc: null,
  rollupDoc: null,
  studentBuckets: {},
  monthStatsDoc: null,
  dormPrivMap: {},
  dormStatusMap: {},
  charts: {},

  mount(app, mode) {
    this.app = app;
    this.mode = mode;
    this.dateISO = todayISO();
    this.tab = mode === 'exec' ? 'overview' : mode === 'clerk' ? 'month' : 'numbers';
    this.subscribeAll();
  },

  subscribeAll() {
    this.app.clearRoleListeners();

    this.app.addRoleUnsub(FB.watchDoc(['dailySummary', this.dateISO], (data) => {
      this.summaryDoc = data || { dorms: {}, day: {} };
      this.app.render();
    }));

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
      // ฟังสดเอกสารสรุปสุขภาพเดือนปัจจุบันแค่ 1 เอกสาร (1 Read)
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
    if (this.mode === 'clerk') return { main: '#475569', dark: '#334155', soft: '#F1F5F9', border: '#CBD5E1', title: 'ครูธุรการ', icon: 'printer' };
    if (this.mode === 'general') return { main: '#347A58', dark: '#245A40', soft: '#EFF8F3', border: '#CAE9D8', title: 'ครูทั่วไป', icon: 'eye' };
    return { main: '#3B5B8C', dark: '#274066', soft: '#EEF3F9', border: '#D2E0F0', title: 'ผู้บริหาร', icon: 'bar-chart-3' };
  },

  getNavItems() {
    if (this.mode === 'general') return [];
    if (this.mode === 'clerk') {
      return [
        { id: 'month', label: 'พิมพ์สรุปเดือน A4', icon: 'printer', badge: 0 },
        { id: 'numbers', label: 'ยอดวันนี้ (ตัวเลข)', icon: 'hash', badge: 0 }
      ];
    }
    return [
      { id: 'overview', label: 'ภาพรวมวันนี้', icon: 'layout-dashboard', badge: 0 },
      { id: 'health', label: 'สถิติสุขภาพ', icon: 'heart-pulse', badge: 0 },
      { id: 'month', label: 'สรุปเดือน A4', icon: 'file-text', badge: 0 },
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

  render(root) {
    this.destroyCharts();
    if (this.tab === 'numbers') this.renderNumbersOnly(root);
    else if (this.tab === 'month') this.renderMonthlyA4(root);
    else if (this.tab === 'health') this.renderExecHealth(root);
    else if (this.tab === 'directory') this.renderExecDirectory(root);
    else this.renderExecOverview(root);
  },

  renderNumbersOnly(root) {
    const t = this.getTotals();
    const th = this.getTheme();

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        ${renderDatePickerBarHTML({
          dateISO: this.dateISO,
          onDeltaCall: 'window.ROLE_GOV.changeDate',
          onPickCall: 'window.ROLE_GOV.pickDate',
          accentColor: th.main
        })}

        <section class="text-white rounded-[26px] p-5 shadow-card space-y-4" style="background:linear-gradient(145deg,${th.main},${th.dark});">
          <div>
            <span class="inline-flex items-center gap-1.5 font-semibold bg-white/15 px-2.5 py-1 rounded-full"><i data-lucide="shield-check" class="w-3.5 h-3.5"></i> ยอดนักเรียน (เฉพาะตัวเลข)</span>
            <p class="font-display font-bold text-4xl pt-2 leading-none">${t.presentTotal} <span class="text-sm font-sans font-normal text-white/85">/ ${t.grandTotal} คน</span></p>
            <p class="text-white/85 mt-1">${formatThaiDate(this.dateISO, true)} · หอนอนยืนยันแล้ว ${t.confCnt}/6 หอ</p>
          </div>
          <div class="grid grid-cols-3 gap-2 text-center">
            <div class="bg-white/15 rounded-2xl py-2"><p class="font-display font-bold text-lg leading-none">${t.bIn}/${t.bTot}</p><p class="text-[10.5px] text-white/85 mt-1">ประจำ</p></div>
            <div class="bg-white/15 rounded-2xl py-2"><p class="font-display font-bold text-lg leading-none">${(t.day.present||0)+(t.day.late||0)}/${t.day.total}</p><p class="text-[10.5px] text-white/85 mt-1">ไป-กลับ</p></div>
            <div class="bg-white/15 rounded-2xl py-2"><p class="font-display font-bold text-lg leading-none">${t.hsTot}</p><p class="text-[10.5px] text-white/85 mt-1">เรียนบ้าน</p></div>
          </div>
        </section>

        <button type="button" onclick="window.ROLE_GOV.copySchoolSummaryMsg()" class="w-full h-11 rounded-2xl bg-white border border-line text-ink font-display font-bold text-xs flex items-center justify-center gap-1.5 shadow-2xs active:scale-[0.98] transition">
          <i data-lucide="copy" class="w-4 h-4 text-emerald-700"></i> คัดลอกสรุปยอดนักเรียนทั้งโรงเรียนส่ง LINE
        </button>

        <!-- ยอดนักเรียนไป-กลับ และ เรียนตามบ้าน (เฉพาะตัวเลข PDPA-Safe) -->
        <div class="grid grid-cols-2 gap-2.5">
          <div class="bg-white rounded-3xl border border-line p-3.5 shadow-card space-y-1.5" style="border-top:4px solid #3B5B8C;">
            <div class="flex items-center justify-between gap-1">
              <span class="font-display font-bold text-sm text-ink">ไป-กลับ</span>
              <span class="px-2 py-0.5 rounded-lg text-[10.5px] font-semibold bg-slate-100 text-slate-700">ป้อมยาม</span>
            </div>
            <div class="flex items-baseline justify-between pt-1">
              <div><span class="font-display font-bold text-2xl text-slate-800">${(t.day.present||0)+(t.day.late||0)}</span><span class="text-muted">/${t.day.total}</span></div>
              <span class="text-muted text-[11px]">สาย ${t.day.late||0}</span>
            </div>
          </div>
          <div class="bg-white rounded-3xl border border-line p-3.5 shadow-card space-y-1.5" style="border-top:4px solid #D97706;">
            <div class="flex items-center justify-between gap-1">
              <span class="font-display font-bold text-sm text-ink">เรียนตามบ้าน</span>
              <span class="px-2 py-0.5 rounded-lg text-[10.5px] font-semibold bg-amber-50 text-amber-800">ทั้งหมด</span>
            </div>
            <div class="flex items-baseline justify-between pt-1">
              <div><span class="font-display font-bold text-2xl text-amber-700">${t.hsTot}</span><span class="text-muted"> คน</span></div>
              <span class="text-muted text-[11px]">ในทะเบียน</span>
            </div>
          </div>
        </div>

        <div class="grid grid-cols-2 gap-2.5">
          ${DORMS.map(dm => {
            const x = t.dorms[dm.id];
            return `
              <div class="bg-white rounded-3xl border border-line p-3.5 shadow-card space-y-2" style="border-top:4px solid ${dm.main};">
                <div class="flex items-center justify-between gap-1">
                  <span class="font-display font-bold text-sm text-ink truncate">${dm.name}</span>
                  <span class="px-2 py-0.5 rounded-lg text-[11px] font-semibold" style="background:${dm.soft};color:${dm.main};">${dm.short}</span>
                </div>
                ${x?.confirmed
                  ? `<div class="flex items-baseline justify-between pt-1"><div><span class="font-display font-bold text-2xl" style="color:${dm.main};">${x.inSchool}</span><span class="text-muted">/${x.total}</span></div><span class="text-muted">กลับบ้าน ${x.atHome||0}</span></div>`
                  : '<p class="text-amber-700 bg-amber-50 rounded-xl px-2 py-2 text-center font-semibold">รอยืนยันยอดเช้า</p>'
                }
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  },

  renderExecOverview(root) {
    const t = this.getTotals();
    root.innerHTML = `
      <div class="space-y-4 text-xs">
        ${renderDatePickerBarHTML({
          dateISO: this.dateISO,
          onDeltaCall: 'window.ROLE_GOV.changeDate',
          onPickCall: 'window.ROLE_GOV.pickDate',
          accentColor: '#3B5B8C'
        })}

        <section class="text-white rounded-[26px] p-5 shadow-card space-y-4" style="background:linear-gradient(145deg,#3B5B8C,#274066);">
          <div>
            <span class="inline-flex items-center gap-1.5 font-semibold bg-white/15 px-2.5 py-1 rounded-full"><i data-lucide="school" class="w-3.5 h-3.5"></i> ภาพรวมทั้งโรงเรียน</span>
            <p class="font-display font-bold text-4xl pt-2 leading-none">${t.presentTotal} <span class="text-sm font-sans font-normal text-white/85">/ ${t.grandTotal} คน</span></p>
            <p class="text-white/85 mt-1">${formatThaiDate(this.dateISO, true)} · หอนอนยืนยันแล้ว ${t.confCnt}/6 หอ</p>
          </div>
          <div class="grid grid-cols-3 gap-2 text-center">
            <div class="bg-white/15 rounded-2xl py-2"><p class="font-display font-bold text-lg leading-none">${t.bIn}/${t.bTot}</p><p class="text-[10.5px] text-white/85 mt-1">ประจำ</p></div>
            <div class="bg-white/15 rounded-2xl py-2"><p class="font-display font-bold text-lg leading-none">${(t.day.present||0)+(t.day.late||0)}/${t.day.total}</p><p class="text-[10.5px] text-white/85 mt-1">ไป-กลับ</p></div>
            <div class="bg-white/15 rounded-2xl py-2"><p class="font-display font-bold text-lg leading-none">${t.hsTot}</p><p class="text-[10.5px] text-white/85 mt-1">เรียนบ้าน</p></div>
          </div>
          <div class="grid ${t.confCnt < 6 ? 'grid-cols-2' : 'grid-cols-1'} gap-2">
            <button onclick="window.ROLE_GOV.copySchoolSummaryMsg()" class="h-10 rounded-2xl bg-white text-ink font-display font-bold text-xs flex items-center justify-center gap-1.5"><i data-lucide="copy" class="w-3.5 h-3.5 text-emerald-700"></i> คัดลอกยอดทั้ง รร.</button>
            ${t.confCnt < 6 ? `<button onclick="window.ROLE_GOV.copyFollowUpDormMsg()" class="h-10 rounded-2xl bg-white/15 hover:bg-white/25 border border-white/25 text-white font-display font-bold text-xs flex items-center justify-center gap-1.5"><i data-lucide="bell" class="w-3.5 h-3.5"></i> ตามยอด (${6 - t.confCnt} หอ)</button>` : ''}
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
            <section class="bg-amber-50/80 border border-amber-200 rounded-3xl p-4 shadow-card space-y-2">
              <div class="flex items-center justify-between gap-2">
                <h3 class="font-display font-bold text-sm text-amber-950">รายการแจ้งซ่อมอาคารหอนอน (${openReps.length})</h3>
                <button onclick="window.ROLE_GOV.copyAllDormRepairsMsg()" class="shrink-0 px-2.5 py-1 rounded-xl bg-white border border-amber-200 text-amber-900 font-semibold">คัดลอกส่งฝ่ายอาคาร</button>
              </div>
              <div class="space-y-1.5">
                ${openReps.slice(0, 6).map(r => `
                  <div class="p-2.5 rounded-xl bg-white border border-amber-200/70 flex items-center justify-between gap-2">
                    <span class="truncate"><b>หอ${esc(r.dormShort)}</b> [${esc(r.category)}] ${esc(r.detail)}${r.urgent ? ' <b class="text-rose-600">(ด่วน)</b>' : ''}</span>
                    <span class="px-2 py-0.5 rounded-lg bg-amber-100 text-amber-900 text-[10.5px] font-bold shrink-0">${esc(r.status)}</span>
                  </div>
                `).join('')}
              </div>
            </section>
          `;
        })()}

        ${DORMS.map(dm => {
          const x = t.dorms[dm.id] || {};
          const priv = this.dormPrivMap[dm.id] || {};
          const hk = priv.hk || {};
          return `
            <div class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-2.5" style="border-left:5px solid ${dm.main};">
              <div class="flex items-center justify-between">
                <div><h3 class="font-display font-bold text-sm text-ink">หอ${dm.full}</h3><p class="${x.confirmed?'text-emerald-700':'text-amber-700 font-semibold'}">${x.confirmed?`ยืนยันแล้ว ${x.confirmedAt} น.`:'รอยืนยันรอบเช้า'}</p></div>
                <span class="font-display font-bold text-xl" style="color:${dm.main};">${x.inSchool??0}/${x.total??(this.studentBuckets[dm.id]?.length||0)}</span>
              </div>
              <div class="grid grid-cols-4 gap-1.5 text-center bg-canvas rounded-xl p-2">
                <div><b>${x.inSchool||0}</b><p class="text-[10px] text-muted">อยู่ รร.</p></div>
                <div><b class="text-rose-600">${x.fever||0}</b><p class="text-[10px] text-muted">มีไข้</p></div>
                <div><b class="text-amber-700">${(x.sick||0)+(x.hospital||0)}</b><p class="text-[10px] text-muted">พยบ./รพ.</p></div>
                <div><b class="text-muted">${x.atHome||0}</b><p class="text-[10px] text-muted">กลับบ้าน</p></div>
              </div>
              ${(hk.morning || hk.noon || hk.evening) ? `<p class="text-muted">แม่บ้าน: เช้า ${hk.morning||'-'} · กลางวัน ${hk.noon||'-'} · เย็น ${hk.evening||'-'}</p>` : ''}
              ${(() => {
                const hn = priv.hkNotes || {};
                const parts = [
                  hn.morning ? `เช้า: ${esc(hn.morning)}` : '',
                  hn.noon ? `กลางวัน: ${esc(hn.noon)}` : '',
                  hn.evening ? `เย็น: ${esc(hn.evening)}` : ''
                ].filter(Boolean);
                return parts.length ? `<p class="text-[11px] text-amber-900 bg-amber-50/70 border border-amber-200/70 rounded-xl px-2.5 py-1.5">โน้ตแม่บ้าน — ${parts.join(' · ')}</p>` : '';
              })()}
              ${priv.dailyNote ? `<p class="bg-canvas rounded-xl px-3 py-2 border border-line/70 text-ink">บันทึกหอ: ${esc(priv.dailyNote)}</p>` : ''}
            </div>
          `;
        }).join('')}
      </div>
    `;
  },

  renderExecHealth(root) {
    const stDoc = this.monthStatsDoc || { totalVisits: 0, uniqueCount: 0, dormCnt: {}, symCnt: {} };
    const cats = [...DORMS.map(d => ({ key: d.short, id: d.id, color: d.main })), { key: 'ไป-กลับ', id: 'day', color: '#94A3B8' }];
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
          <div class="rounded-3xl p-4 text-white" style="background:linear-gradient(145deg,#3B5B8C,#274066);"><p class="text-white/85">เจ็บป่วยเดือนนี้ (รายคน)</p><p class="font-display font-bold text-3xl mt-1">${stDoc.uniqueCount || 0}</p></div>
          <div class="rounded-3xl p-4 text-white" style="background:linear-gradient(145deg,#2D7E9B,#1C556B);"><p class="text-white/85">รับบริการ (รายครั้ง)</p><p class="font-display font-bold text-3xl mt-1">${stDoc.totalVisits || 0}</p></div>
        </div>
        <section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-2">
          <div class="flex items-center justify-between"><h3 class="font-display font-bold text-sm">เจ็บป่วยรายหอนอนเดือนนี้</h3><button onclick="window.ROLE_GOV.refreshExecMonthStats();window.APP.toast('อัปเดตสถิติเดือนนี้แล้วค่ะ','info');" class="text-muted"><i data-lucide="refresh-cw" class="w-3.5 h-3.5"></i></button></div>
          <div class="h-48"><canvas id="execChDorm"></canvas></div>
        </section>
        <section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-2.5">
          <h3 class="font-display font-bold text-sm">5 อันดับกลุ่มอาการป่วยเดือนนี้</h3>
          ${topSym.map(([n, v], i) => `<div class="space-y-1"><div class="flex justify-between gap-2"><span class="truncate">${i+1}. ${esc(n)}</span><b>${v}</b></div><div class="h-2 bg-canvas rounded-full overflow-hidden"><div class="h-full bg-rose-500 rounded-full" style="width:${(v/(topSym[0]?.[1]||1))*100}%"></div></div></div>`).join('') || '<p class="text-center text-muted py-4">ยังไม่มีข้อมูลสรุปเดือนนี้</p>'}
        </section>
      </div>
    `;

    if (window.Chart) {
      this.charts.dorm = new Chart(document.getElementById('execChDorm'), {
        type: 'bar',
        data: { labels: cats.map(c => c.key), datasets: [{ data: cats.map(c => cnt[c.id] || 0), backgroundColor: cats.map(c => c.color), borderRadius: 7 }] },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } }, x: { grid: { display: false } } } }
      });
    }
  },

  renderMonthlyA4(root) {
    const dm = getDorm(this.monthDormId);
    const daysInMonth = new Date(this.monthYear, this.monthIdx + 1, 0).getDate();
    const days = Array.from({ length: daysInMonth }, (_, i) => i + 1);
    const rows = Object.values(this.rollupDoc?.students || {}).sort((a, b) => (a.className||'').localeCompare(b.className||'','th') || (a.nickname||'').localeCompare(b.nickname||'','th'));

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        <section class="no-print bg-white rounded-3xl border border-line p-4 shadow-card space-y-3">
          <h2 class="font-display font-bold text-base text-ink">แบบสรุปการเช็คชื่อประจำเดือน A4</h2>
          <div class="grid grid-cols-2 gap-2">
            <select onchange="window.ROLE_GOV.monthDormId=this.value;window.ROLE_GOV.subscribeRollup();" class="h-10 bg-canvas border border-line rounded-xl px-2 font-semibold outline-none">
              ${DORMS.map(d => `<option value="${d.id}" ${this.monthDormId===d.id?'selected':''}>หอ${d.full}</option>`).join('')}
            </select>
            <select onchange="window.ROLE_GOV.monthIdx=Number(this.value);window.ROLE_GOV.subscribeRollup();" class="h-10 bg-canvas border border-line rounded-xl px-2 font-semibold outline-none">
              ${THAI_MONTHS_FULL.map((m, i) => `<option value="${i}" ${this.monthIdx===i?'selected':''}>${m} ${this.monthYear+543}</option>`).join('')}
            </select>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <button onclick="window.print()" class="h-11 rounded-2xl bg-slate-800 text-white font-display font-bold text-xs flex items-center justify-center gap-1.5"><i data-lucide="printer" class="w-4 h-4"></i> พิมพ์ A4 แนวนอน</button>
            <button onclick="window.ROLE_GOV.exportMonthlyA4Excel()" class="h-11 rounded-2xl bg-emerald-600 text-white font-display font-bold text-xs flex items-center justify-center gap-1.5"><i data-lucide="file-spreadsheet" class="w-4 h-4"></i> ส่งออก Excel (.xlsx)</button>
          </div>
        </section>

        <section class="bg-white rounded-3xl border border-line p-4 shadow-card space-y-3">
          <div class="text-center">
            <p class="font-display font-bold text-sm text-ink">แบบสรุปการเช็คชื่อนักเรียนประจำเดือน ${THAI_MONTHS_FULL[this.monthIdx]} ${this.monthYear + 543}</p>
            <p class="text-muted">หอ${dm.full} · ${esc(this.app.getCfg().schoolName)}</p>
          </div>
          <div class="flex flex-wrap justify-center gap-x-2.5 gap-y-1 text-[10.5px] bg-canvas rounded-xl px-2.5 py-1.5 text-muted">
            <span><b>●</b> อยู่หอ</span><span><b class="text-rose-600">ข</b> มีไข้</span><span><b class="text-amber-700">พ</b> เรือนพยบ.</span><span><b class="text-purple-700">ร</b> ส่ง รพ.</span><span><b>ม</b> มาเรียน</span><span><b>ส</b> สาย</span><span><b>ก</b> กลับบ้าน</span><span><b>ล</b> ลา/ขาด</span><span><b>ต</b> เรียนบ้าน</span><span><b>อ</b> อื่นๆ</span>
          </div>
          <div class="overflow-x-auto">
            <table class="print-table w-full text-[10px] border-collapse">
              <thead><tr class="bg-canvas"><th class="border border-line px-1 py-1">ที่</th><th class="border border-line px-2 py-1 text-left">ชื่อเล่น · ชื่อ–สกุล</th>${days.map(d => `<th class="border border-line px-1 py-1">${d}</th>`).join('')}</tr></thead>
              <tbody>
                ${rows.map((r, i) => `
                  <tr>
                    <td class="border border-line py-1 text-center">${i+1}</td>
                    <td class="name-col border border-line px-2 py-1 whitespace-nowrap">${esc(r.nickname)} · ${esc(r.fullName)} (${esc(r.className)})</td>
                    ${days.map(d => `<td class="border border-line py-1 text-center">${esc(r.days?.[String(d)] || '')}</td>`).join('')}
                  </tr>
                `).join('') || `<tr><td colspan="${days.length+2}" class="py-8 text-center text-muted">ยังไม่มีบันทึกเช็คชื่อของหอนี้ในเดือนที่เลือกค่ะ</td></tr>`}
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
    const msg = `เรียนครูหอนอน และครูเวรประจำวันทุกท่าน\n\nขออนุญาตติดตามการยืนยันยอดนักเรียนช่วงเช้า ประจำวันที่ ${formatThaiDate(this.dateISO, true)}\nหอนอนที่ยังไม่ได้กดยืนยันยอด: ${pending.join(', ')}\n\nขอบคุณ${particle} 🙏🏻`;
    this.app.copyText(msg);
  },

  copySchoolSummaryMsg() {
    const t = this.getTotals();
    const particle = this.app.profile?.particle || 'ค่ะ';
    const dormLines = DORMS.map(dm => {
      const x = t.dorms[dm.id];
      return x?.confirmed
        ? `• หอ${dm.short}: มาเรียน ${x.inSchool}/${x.total} คน (กลับบ้าน ${x.atHome || 0})`
        : `• หอ${dm.short}: รอยืนยันยอดเช้า`;
    });
    const lines = [
      `เรียนผู้บริหาร และคณะครูทุกท่าน`,
      '',
      `ขออนุญาตแจ้งสรุปยอดนักเรียนประจำวันที่ ${formatThaiDate(this.dateISO, true)}`,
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
    const lines = [
      `เรียนผู้บริหาร และฝ่ายอาคารสถานที่`,
      '',
      `ขออนุญาตแจ้งสรุปรายการซ่อมบำรุงอาคารหอนอนทั้ง 6 หอ (${formatThaiDate(todayISO(), true)})`,
      `จำนวน ${openReps.length} รายการ`,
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
        <input type="text" value="${esc(this.dirSearch)}" oninput="window.ROLE_GOV.filterDirDomList(this.value)" placeholder="ค้นหาชื่อเล่น ชื่อจริง หรือห้องเรียน..." class="w-full h-11 bg-white border border-line rounded-2xl px-4 text-sm outline-none" />
        <div class="bg-white p-1 rounded-2xl border border-line grid grid-cols-4 gap-1">
          ${[['all','ทั้งหมด'],['ประจำ','ประจำ'],['ไป-กลับ','ไป-กลับ'],['เรียนตามบ้าน','เรียนบ้าน']].map(([k, lbl]) => `<button onclick="window.ROLE_GOV.dirType='${k}';window.APP.render();" class="py-1.5 rounded-xl font-semibold ${this.dirType===k?'bg-slate-800 text-white':'text-muted'}">${lbl}</button>`).join('')}
        </div>
        <div id="execDirList" class="bg-white rounded-3xl border border-line divide-y divide-line overflow-hidden shadow-card">
          ${byType.map(st => {
            const hay = `${st.nickname} ${st.fullNameNoTitle} ${st.className} ${st.id}`.toLowerCase();
            const hide = (q && !hay.includes(q)) ? 'style="display:none;"' : '';
            return `
              <div data-dir-row data-hay="${esc(hay)}" ${hide} class="p-3 flex items-center justify-between gap-2">
                <div class="flex items-center gap-2.5 min-w-0">${avatarHTML(st, 'sm')}<div class="min-w-0"><p class="font-semibold text-sm text-ink truncate">${esc(st.nickname)} · ${esc(st.fullNameNoTitle)}</p><div class="flex items-center gap-1.5 mt-0.5"><span class="text-muted">${esc(st.className)}</span>${dormTagHTML(st)}</div></div></div>
                <span class="text-muted shrink-0">${esc(st.id)}</span>
              </div>
            `;
          }).join('') || '<p class="text-center text-muted py-8">ไม่พบรายชื่อนักเรียน</p>'}
        </div>
      </div>
    `;
  }
};
