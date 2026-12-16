/**
 * js/role-homeroom.js (v4.9.14 — Thai Waterlily Native UI · Anti-Flicker Edition)
 * หน้างานจริงของ ครูประจำชั้น (รองรับห้องเรียนปกติ & ห้องเรียนคละออทิสติกจาก StudentData.studyRoom)
 * - รวมสถานะเด็กประจำ (6 หอ) + เด็กไป-กลับ (ป้อมยาม: มาเรียน / มาสาย / ยังไม่มา / ขาด-ลา / กลับแล้ว) ในหน้าเดียว
 * - แถบแจ้งเตือนเด็กในห้องที่อยู่เรือนพยาบาล / รอกลับห้อง / เฝ้าระวังต่อเนื่องแบบเรียลไทม์ (ไม่มีปุ่มส่งคิว)
 * - แจ้งเตือนโรคเฝ้าระวังเฉพาะห้อง (ใช้ studyRoom ร่วมกับฝั่งพยาบาล ตัด Pre-entry)
 * - ข้อความคัดลอกส่ง LINE แบบ Formal + ยืนยันเช็กชื่อประจำชั้น + Midnight Auto-Lock + Anti-Flicker
 */
import { FB } from './firebase-core.js?v=4.9.14';
import { where } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import {
  DORMS, DEFAULT_SURVEILLANCE_RULES, getSurveillanceConfig,
  esc, getDorm, todayISO, nowHHMM, addDaysISO,
  formatThaiDate, formatThaiDateBE, avatarHTML, sortStudentsMap,
  showUndoToast, openEmergencyCardSheet,
  THAI_WEEKDAYS_SHORT, THAI_MONTHS_FULL, getWeekDatesISO, weekSwipeAttrs,
  normalizeCaseStatus, isDateLocked, renderReadOnlyBannerHTML,
  formatStudentLabel, formatStudentNameHTML, openThaiDatePicker,
  renderSkeletonListHTML, renderSearchBoxHTML, renderWeekDayRingHTML,
  resolveStudyRoom
} from './shared-utils.js?v=4.9.14';

function encodeRoomDocKey(roomName) {
  return String(roomName || 'unknown').trim().replace(/[\/\s#?]+/g, '_');
}

export const HomeroomRole = {
  app: null,
  roomName: '',
  lockedRoomName: '',
  dateISO: todayISO(),
  tab: 'today',            // 'today' | 'roster'
  statusFilter: 'all',     // 'all' | 'present' | 'late' | 'absent' | 'medical'
  search: '',
  hideMovedToMixed: false,

  // Data & listeners
  allStudents: [],
  _studentsLoaded: false,
  allMedicalMap: {},
  _medicalLoaded: false,
  dailyUnsubs: [],
  dormPubMap: {},
  gateDoc: null,
  homeroomDoc: null,
  infirmaryCases: [],
  pathogenLogs: [],

  // UI & Anti-Flicker
  weekConfirmMap: {},
  _loadedWeekKey: '',
  _loadingDaily: false,
  _showSkeleton: false,
  _skelTimer: null,
  _editStudentDraft: null,

  scheduleAppRender() {
    if (!this.app) return;
    if (typeof this.app.scheduleRender === 'function') this.app.scheduleRender();
    else this.app.render();
  },

  mount(app, className = '') {
    this.app = app;
    this.dateISO = todayISO();
    this.tab = 'today';
    this.statusFilter = 'all';
    this.search = '';
    this.lockedRoomName = String(className || '').trim();
    this.roomName = this.lockedRoomName;
    this._loadedWeekKey = '';
    this.loadStaticStudents().then(() => {
      if (!this.roomName) {
        const rooms = this.getAvailableRooms();
        if (rooms.length) this.roomName = rooms[0].name;
      }
      this.subscribeDailyData();
    });
  },

  clearDailyListeners() {
    this.dailyUnsubs.forEach(fn => { try { fn(); } catch (_) {} });
    this.dailyUnsubs = [];
    if (this._skelTimer) { clearTimeout(this._skelTimer); this._skelTimer = null; }
  },

  async loadStaticStudents() {
    if (this._studentsLoaded && this.allStudents.length) return;
    const syncVer = this.app.syncMeta?.lastStudentSyncIso || '';
    const list = [];
    const buckets = [...DORMS, { id: 'day', short: 'ไป-กลับ', full: 'ไป-กลับ', main: '#3F8897', soft: '#E6F1F4' }];
    for (const dm of buckets) {
      try {
        const data = await FB.getStudentsBucketCached(dm.id, syncVer);
        sortStudentsMap(data?.items).forEach(st => {
          list.push({
            ...st,
            dormId: st.dormId || dm.id,
            dormShort: dm.short,
            dormFull: dm.full,
            dormColor: dm.main,
            isDayStudent: dm.id === 'day',
            studyRoom: String(st.studyRoom || '').trim()
          });
        });
      } catch (_) {}
    }
    this.allStudents = list;
    this._studentsLoaded = true;
    this.scheduleAppRender();
  },

  async ensureMedicalForStudent(st) {
    if (!st?.id) return {};
    if (this.allMedicalMap[st.id]) return this.allMedicalMap[st.id];
    const bucket = st.dormId || 'day';
    try {
      const docData = await FB.getDocOnce(['studentMedical', bucket]);
      Object.assign(this.allMedicalMap, docData?.items || {});
    } catch (_) {}
    return this.allMedicalMap[st.id] || {};
  },

  getAvailableRooms() {
    const mixedSet = new Set();
    const regularSet = new Set();
    this.allStudents.forEach(st => {
      if (st.studyRoom) mixedSet.add(st.studyRoom);
      if (st.className) regularSet.add(st.className);
    });
    const mixed = [...mixedSet].sort((a, b) => a.localeCompare(b, 'th')).map(name => ({ name, isMixed: true }));
    const regular = [...regularSet]
      .filter(n => !mixedSet.has(n))
      .sort((a, b) => a.localeCompare(b, 'th'))
      .map(name => ({ name, isMixed: false }));
    return [...mixed, ...regular];
  },

  isCurrentRoomMixed() {
    if (!this.roomName) return false;
    return this.allStudents.some(st => st.studyRoom === this.roomName);
  },

  getRoomStudents() {
    if (!this.roomName) return [];
    const isMixed = this.isCurrentRoomMixed();
    if (isMixed) {
      return this.allStudents
        .filter(st => st.studyRoom === this.roomName)
        .sort((a, b) => String(a.className || '').localeCompare(String(b.className || ''), 'th') || String(a.nickname || '').localeCompare(String(b.nickname || ''), 'th'));
    }
    return this.allStudents.filter(st => {
      if (st.className !== this.roomName) return false;
      if (this.hideMovedToMixed && st.studyRoom && st.studyRoom !== this.roomName) return false;
      return true;
    });
  },

  countMovedToMixedInStandardRoom() {
    if (!this.roomName || this.isCurrentRoomMixed()) return 0;
    return this.allStudents.filter(st => st.className === this.roomName && st.studyRoom && st.studyRoom !== this.roomName).length;
  },

  subscribeDailyData() {
    this.clearDailyListeners();
    this._loadingDaily = true;
    this._showSkeleton = false;
    this.dormPubMap = {};
    this.gateDoc = null;
    this.homeroomDoc = null;
    this.infirmaryCases = [];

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

    this.loadWeekConfirmDots(this.dateISO);

    DORMS.forEach(dm => {
      addDaily(FB.watchDoc(['dailyDormPublic', `${this.dateISO}_${dm.id}`], (data) => {
        this.dormPubMap[dm.id] = data || {};
        markLoaded();
        this.scheduleAppRender();
      }));
    });

    addDaily(FB.watchDoc(['dailyGate', this.dateISO], (data) => {
      this.gateDoc = data || { date: this.dateISO, records: {} };
      markLoaded();
      this.scheduleAppRender();
    }));

    if (this.roomName) {
      const hrKey = `${this.dateISO}_${encodeRoomDocKey(this.roomName)}`;
      addDaily(FB.watchDoc(['dailyHomeroom', hrKey], (data) => {
        this.homeroomDoc = data || { date: this.dateISO, roomName: this.roomName, overrides: {}, notes: {} };
        this.weekConfirmMap[this.dateISO] = Boolean(this.homeroomDoc.confirmed);
        markLoaded();
        this.scheduleAppRender();
      }));
    }

    addDaily(FB.watchCollection('infirmaryCases', [where('date', '==', this.dateISO)], (rows) => {
      this.infirmaryCases = (rows || [])
        .filter(r => !r.date || r.date === this.dateISO)
        .map(r => ({ ...r, status: normalizeCaseStatus(r.status) }));
      markLoaded();
      this.scheduleAppRender();
    }));

    addDaily(FB.watchCollection('pathogenLogs', [], (rows) => {
      this.pathogenLogs = (rows || []).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
      this.scheduleAppRender();
    }));
  },

  loadWeekConfirmDots(refISO) {
    if (!this.roomName) return;
    const days = getWeekDatesISO(refISO);
    const key = `${encodeRoomDocKey(this.roomName)}_${days[0]}`;
    if (this._loadedWeekKey === key) return;
    this._loadedWeekKey = key;
    const rKey = encodeRoomDocKey(this.roomName);
    Promise.all(days.map(iso =>
      FB.getDocOnce(['dailyHomeroom', `${iso}_${rKey}`])
        .then(d => ({ iso, ok: Boolean(d?.confirmed) }))
        .catch(() => ({ iso, ok: false }))
    )).then(rows => {
      rows.forEach(r => { this.weekConfirmMap[r.iso] = r.ok; });
      this.scheduleAppRender();
    });
  },

  canEditDate() {
    return !isDateLocked(this.dateISO, this.app, 'homeroom');
  },

  changeDate(delta) {
    this.pickDate(addDaysISO(this.dateISO, delta));
  },

  pickDate(newISO) {
    if (!newISO || newISO === this.dateISO) return;
    this.dateISO = newISO;
    this.subscribeDailyData();
  },

  selectRoom(roomName) {
    this.roomName = String(roomName || '').trim();
    this._loadedWeekKey = '';
    this.statusFilter = 'all';
    this.subscribeDailyData();
  },

  openCalendarPicker() {
    openThaiDatePicker({
      value: this.dateISO,
      title: `เลือกวันที่ · ห้อง ${this.roomName || '-'}`,
      onSelect: (iso) => this.pickDate(iso)
    });
  },

  getTheme() {
    return {
      main: '#2D6E6B',
      dark: '#1D4C4A',
      soft: '#E6F4F3',
      border: '#B8DDD9',
      title: this.roomName ? `ประจำชั้น ${this.roomName}` : 'ครูประจำชั้น',
      icon: 'graduation-cap'
    };
  },

  getNavItems() {
    const roomAlerts = this.getRoomInfirmaryCases();
    const waitPick = roomAlerts.filter(c => c.status === 'รอกลับห้อง/หอ').length;
    return [
      { id: 'today', label: 'เช็กชื่อวันนี้', icon: 'clipboard-check', badge: waitPick, red: waitPick > 0 },
      { id: 'roster', label: 'รายชื่อห้อง', icon: 'users', badge: 0 }
    ];
  },

  getFixedBarConfig() {
    return null;
  },

  /* ========================================================================
   * สรุปสถานะนักเรียนแต่ละคน (รวมข้อมูลหอนอน 6 หอ + ป้อมยามไป-กลับ + เรือนพยาบาล + โน้ตครูประจำชั้น)
   * ======================================================================== */
  getRoomInfirmaryCases() {
    const roomStudents = this.getRoomStudents();
    const idSet = new Set(roomStudents.map(s => s.id));
    return this.infirmaryCases.filter(c => idSet.has(c.studentId));
  },

  getStudentEffectiveStatus(st) {
    const feverTh = Number(this.app.getCfg().feverThreshold) || 37.5;
    const hrOv = this.homeroomDoc?.overrides?.[st.id] || '';
    const hrNote = String(this.homeroomDoc?.notes?.[st.id] || '').trim();
    const casesToday = this.infirmaryCases.filter(c => c.studentId === st.id);
    const activeCase = casesToday.find(c => !['ครูรับกลับแล้ว', 'ผู้ปกครองรับกลับแล้ว'].includes(c.status)) || null;
    const careCase = casesToday.find(c => String(c.continuousCare || '').trim() && !c.careResolved && c.status !== 'ผู้ปกครองรับกลับแล้ว') || null;
    const parentPicked = casesToday.some(c => c.status === 'ผู้ปกครองรับกลับแล้ว');

    let group = 'present';   // 'present' | 'late' | 'absent' | 'medical'
    let label = 'มาเรียน';
    let badgeCls = 'plp-badge-green';
    let subDetail = '';
    let temp = '';
    let isFever = false;

    if (st.isDayStudent) {
      const gRec = this.gateDoc?.records?.[st.id] || {};
      temp = gRec.temp || '';
      isFever = !isNaN(parseFloat(temp)) && parseFloat(temp) >= feverTh;
      if (gRec.status === 'DEPARTED' || parentPicked) {
        group = 'present';
        label = `รับกลับแล้ว${gRec.departedAt ? ` ${gRec.departedAt}` : ''}`;
        badgeCls = 'plp-badge-neutral';
      } else if (gRec.status === 'LATE' || gRec.isLate) {
        group = 'late';
        label = `มาสาย ${gRec.arrivedAt || ''}`.trim();
        badgeCls = 'plp-badge-amber';
      } else if (gRec.status === 'ARRIVED') {
        group = 'present';
        label = `มาเรียน ${gRec.arrivedAt || ''}`.trim();
        badgeCls = 'plp-badge-green';
      } else if (gRec.status === 'ABSENT') {
        group = 'absent';
        label = 'ขาด/ลา';
        badgeCls = 'plp-badge-red';
      } else {
        group = 'absent';
        label = 'ยังไม่มา (ป้อมยาม)';
        badgeCls = 'plp-badge-amber';
      }
      if (gRec.note) subDetail = gRec.note;
    } else {
      const pub = this.dormPubMap?.[st.dormId] || {};
      const dSt = pub.statuses?.[st.id] || 'IN_SCHOOL';
      const mT = pub.morningTemps?.[st.id] || '';
      const eT = pub.eveningTemps?.[st.id] || '';
      temp = eT || mT;
      isFever = !isNaN(parseFloat(temp)) && parseFloat(temp) >= feverTh;
      if (dSt === 'AT_HOME' || parentPicked) {
        group = 'absent';
        label = 'กลับบ้าน';
        badgeCls = 'plp-badge-neutral';
      } else if (dSt === 'HOSPITAL') {
        group = 'medical';
        label = 'อยู่ รพ.';
        badgeCls = 'plp-badge-red';
      } else if (dSt === 'INFIRMARY') {
        group = 'medical';
        label = 'เรือนพยบ.';
        badgeCls = 'plp-badge-amber';
      } else {
        group = 'present';
        label = 'มาเรียน (หอนอน)';
        badgeCls = 'plp-badge-green';
      }
      const dNote = (pub.morningNotes?.[st.id] || pub.eveningNotes?.[st.id] || '').trim();
      if (dNote) subDetail = dNote;
    }

    // ถ้ามีเคสที่กำลังอยู่ในเรือนพยาบาล/ส่งต่อ รพ. ให้สะท้อนทันที
    if (activeCase) {
      group = 'medical';
      label = activeCase.status;
      badgeCls = activeCase.status === 'รอส่งต่อ รพ.' ? 'plp-badge-red' : 'plp-badge-amber';
    }

    // ครูประจำชั้นสามารถปรับสถานะเฉพาะหน้าห้องเรียนได้ (ไม่เขียนทับหอนอน/ป้อมยาม)
    if (hrOv === 'PRESENT') {
      group = 'present'; label = 'มาเรียน (ปจช.)'; badgeCls = 'plp-badge-green';
    } else if (hrOv === 'LATE') {
      group = 'late'; label = 'มาสาย (ปจช.)'; badgeCls = 'plp-badge-amber';
    } else if (hrOv === 'ABSENT') {
      group = 'absent'; label = 'ขาด/ลา (ปจช.)'; badgeCls = 'plp-badge-red';
    }

    return { group, label, badgeCls, subDetail, temp, isFever, activeCase, careCase, hrOv, hrNote };
  },

  /* ========================================================================
   * แจ้งเตือนโรคเฝ้าระวังเฉพาะห้องนี้ (ใช้ studyRoom · ตัด Pre-entry · รองรับ Co-infection)
   * ======================================================================== */
  evaluateRoomSurveillance() {
    if (!this.roomName) return { alerts: [], recentEvents: [] };
    const surv = getSurveillanceConfig(this.app.getCfg());
    const cfg = this.app.getCfg();
    const rules = surv.rules || DEFAULT_SURVEILLANCE_RULES || {};
    const roomStudents = this.getRoomStudents();
    const stuById = new Map(roomStudents.map(s => [s.id, s]));

    // กรองเฉพาะเหตุการณ์ในโรงเรียนของนักเรียนห้องนี้ (match ด้วย studentId หรือ studyRoom/className)
    const eventMap = new Map();
    (this.pathogenLogs || []).forEach(r => {
      if (r.preEntry) return;
      const date = String(r.date || '').slice(0, 10);
      if (!date) return;
      const st = r.studentId ? stuById.get(r.studentId) : null;
      const matchedRoom = Boolean(st) || String(r.className || '').trim() === this.roomName;
      if (!matchedRoom) return;

      const disArr = Array.isArray(r.diseases) && r.diseases.length
        ? r.diseases.map(x => String(x || '').trim()).filter(Boolean)
        : String(r.pathogen || '').split(',').map(x => x.trim()).filter(Boolean);
      if (!disArr.length) return;

      const key = `${date}__${r.studentId || r.studentName}`;
      if (!eventMap.has(key)) {
        eventMap.set(key, {
          date,
          studentId: r.studentId || '',
          studentName: st ? formatStudentLabel(st, 'dropdown') : (r.studentName || '-'),
          diseases: [...new Set(disArr)]
        });
      } else {
        const ex = eventMap.get(key);
        disArr.forEach(d => { if (!ex.diseases.includes(d)) ex.diseases.push(d); });
      }
    });

    const allRoomEvents = Array.from(eventMap.values()).sort((a, b) => b.date.localeCompare(a.date));
    const refISO = this.dateISO || todayISO();
    const recent7Min = addDaysISO(refISO, -6);
    const recentEvents = allRoomEvents.filter(ev => ev.date >= recent7Min && ev.date <= refISO);

    const allDiseases = [...new Set([...(surv.atk || []), ...(surv.symptom || []), ...Object.keys(rules), ...allRoomEvents.flatMap(e => e.diseases)])];
    const alerts = [];

    allDiseases.forEach(dis => {
      const rule = {
        enabled: true,
        count: Number(cfg.outbreakCount) || 2,
        days: Number(cfg.outbreakWindowDays) || 7,
        scope: 'dorm_or_class',
        measure: 'แยกสังเกตอาการ ประสานครูพยาบาล และทำความสะอาดโต๊ะเรียน/อุปกรณ์ในห้อง',
        ...(rules[dis] || {})
      };
      if (rule.enabled === false) return;
      const minDate = addDaysISO(refISO, -(Math.max(1, Number(rule.days) || 7) - 1));
      const hits = allRoomEvents.filter(ev => ev.date >= minDate && ev.date <= refISO && ev.diseases.includes(dis));
      const uniqMap = new Map();
      hits.forEach(h => {
        const k = h.studentId || h.studentName;
        if (!uniqMap.has(k)) uniqMap.set(k, h);
      });
      const uniq = Array.from(uniqMap.values());
      if (uniq.length >= (Number(rule.count) || 2)) {
        alerts.push({
          disease: dis,
          count: uniq.length,
          days: Number(rule.days) || 7,
          measure: rule.measure,
          events: uniq
        });
      }
    });

    return { alerts, recentEvents };
  },

  renderWeeklyStripHTML() {
    const days = getWeekDatesISO(this.dateISO);
    const today = todayISO();
    const swipeDir = window.__wkSwipeDir || '';
    if (swipeDir) window.__wkSwipeDir = '';
    const animCls = swipeDir === 'next' ? 'plp-slide-next' : swipeDir === 'prev' ? 'plp-slide-prev' : '';

    return `
      <section ${weekSwipeAttrs('window.ROLE_HOMEROOM')} class="soft-card px-2.5 py-2 flex items-center gap-1 select-none overflow-hidden">
        <div class="grid grid-cols-7 gap-0.5 flex-1 text-center ${animCls}">
          ${days.map((iso, i) => {
            const done = Boolean(this.weekConfirmMap[iso]);
            const isSel = iso === this.dateISO;
            const isToday = iso === today;
            const dayNum = Number(iso.slice(8, 10));
            return `
              <button type="button" onclick="window.ROLE_HOMEROOM.pickDate('${iso}')" class="flex flex-col items-center gap-0.5 py-1 rounded-2xl transition ${isSel ? 'bg-[#EBF1F6]' : 'hover:bg-[#F2F7FD]'}">
                <span class="text-[10px] font-semibold ${isSel ? 'text-ink' : 'text-muted'}">${THAI_WEEKDAYS_SHORT[i]}</span>
                ${renderWeekDayRingHTML(dayNum, done ? 1 : 0, '#059669', isSel, isToday)}
              </button>
            `;
          }).join('')}
        </div>
        <div class="relative shrink-0 pl-1 border-l border-line/70">
          <button type="button" onclick="window.ROLE_HOMEROOM.openCalendarPicker()" class="w-9 h-12 rounded-2xl bg-[#EBF1F6] text-ink/80 flex items-center justify-center active:scale-95 transition" title="เลือกวันที่ (${formatThaiDateBE(this.dateISO)})">
            <i data-lucide="calendar" class="w-4 h-4"></i>
          </button>
        </div>
      </section>
    `;
  },

  renderRoomSelectorIfAllowed() {
    const canSwitch = !this.lockedRoomName || this.app?.profile?.role === 'admin' || (this.app?.profile?.roles || []).includes('admin') || (this.app?.profile?.roles || []).includes('exec');
    if (!canSwitch) return '';
    const rooms = this.getAvailableRooms();
    if (!rooms.length) return '';
    return `
      <section class="soft-card p-3 flex items-center justify-between gap-2">
        <span class="font-bold text-ink shrink-0">เลือกห้องเรียน</span>
        <select onchange="window.ROLE_HOMEROOM.selectRoom(this.value)" class="flex-1 h-9 bg-[#EBF1F6] rounded-xl px-3 font-bold text-xs text-ink outline-none">
          ${rooms.map(r => `<option value="${esc(r.name)}" ${this.roomName===r.name?'selected':''}>${esc(r.name)}${r.isMixed ? ' (ห้องคละ)' : ''}</option>`).join('')}
        </select>
      </section>
    `;
  },

  render(root) {
    if (this._showSkeleton) {
      root.innerHTML = `<div class="space-y-4 text-xs">${this.renderWeeklyStripHTML()}${renderSkeletonListHTML(3)}</div>`;
      return;
    }
    if (this.tab === 'roster') this.renderRosterTab(root);
    else this.renderTodayTab(root);
  },

  renderTodayTab(root) {
    const editable = this.canEditDate();
    const roomStudents = this.getRoomStudents();
    const isMixed = this.isCurrentRoomMixed();
    const movedCnt = this.countMovedToMixedInStandardRoom();

    const rows = roomStudents.map(st => ({ st, info: this.getStudentEffectiveStatus(st) }));
    const counts = {
      total: rows.length,
      present: rows.filter(x => x.info.group === 'present' || x.info.group === 'late').length,
      late: rows.filter(x => x.info.group === 'late').length,
      absent: rows.filter(x => x.info.group === 'absent').length,
      medical: rows.filter(x => x.info.group === 'medical').length
    };

    // เรือนพยาบาล + รอกลับห้อง + เฝ้าระวังต่อเนื่องเฉพาะเด็กในห้องนี้
    const roomCases = this.getRoomInfirmaryCases();
    const waitPickCases = roomCases.filter(c => c.status === 'รอกลับห้อง/หอ');
    const activeInfCases = roomCases.filter(c => !['รอกลับห้อง/หอ', 'ครูรับกลับแล้ว', 'ผู้ปกครองรับกลับแล้ว'].includes(c.status));
    const careCases = roomCases.filter(c => String(c.continuousCare || '').trim() && !c.careResolved && c.status !== 'ผู้ปกครองรับกลับแล้ว');

    // โรคเฝ้าระวังเฉพาะห้องนี้
    const surv = this.evaluateRoomSurveillance();
    const isConfirmed = Boolean(this.homeroomDoc?.confirmed);

    const filterChips = [
      { key: 'all', label: `ทั้งหมด (${counts.total})`, show: true },
      { key: 'present', label: `มาเรียน (${counts.present})`, show: counts.present > 0 || this.statusFilter === 'present' },
      { key: 'late', label: `มาสาย (${counts.late})`, show: counts.late > 0 || this.statusFilter === 'late' },
      { key: 'absent', label: `ไม่มา/กลับบ้าน (${counts.absent})`, show: counts.absent > 0 || this.statusFilter === 'absent' },
      { key: 'medical', label: `พยบ./รพ. (${counts.medical})`, show: counts.medical > 0 || this.statusFilter === 'medical' }
    ].filter(c => c.show);

    const visibleRows = rows.filter(x => {
      if (this.statusFilter === 'present') return x.info.group === 'present' || x.info.group === 'late';
      if (this.statusFilter === 'late') return x.info.group === 'late';
      if (this.statusFilter === 'absent') return x.info.group === 'absent';
      if (this.statusFilter === 'medical') return x.info.group === 'medical';
      return true;
    });

    const q = (this.search || '').trim().toLowerCase();

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        ${this.renderWeeklyStripHTML()}
        ${!editable ? renderReadOnlyBannerHTML(this.dateISO) : ''}
        ${this.renderRoomSelectorIfAllowed()}

        ${!this.roomName ? `
          <div class="soft-card p-8 text-center text-muted">
            <p class="font-bold text-sm text-ink">ยังไม่ได้กำหนดห้องเรียนประจำชั้น</p>
            <p class="mt-1">กรุณาติดต่อผู้ดูแลระบบเพื่อระบุห้องเรียนในโปรไฟล์บุคลากรค่ะ</p>
          </div>
        ` : `
          <!-- แจ้งเตือนโรคเฝ้าระวังเฉพาะห้องนี้ -->
          ${surv.alerts.length ? `
            <section class="soft-card plp-elevated bg-rose-50 p-4 border border-rose-200 space-y-2">
              <div class="flex items-center gap-2 text-rose-900">
                <i data-lucide="shield-alert" class="w-4 h-4 text-[#DC2626] shrink-0"></i>
                <h2 class="font-bold text-sm">แจ้งเตือนโรคเฝ้าระวังในห้อง ${esc(this.roomName)}</h2>
              </div>
              ${surv.alerts.map(al => `
                <div class="p-3 rounded-2xl bg-white space-y-1">
                  <div class="flex items-center justify-between gap-2">
                    <b class="text-rose-950">${esc(al.disease)}</b>
                    <span class="plp-badge plp-badge-red tnums">พบ ${al.count} คน / ${al.days} วัน</span>
                  </div>
                  <p class="text-[11.5px] text-rose-900 leading-snug"><b>มาตรการ:</b> ${esc(al.measure)}</p>
                  <p class="text-[11px] text-muted">${al.events.map(e => `${esc(e.studentName)} (${formatThaiDate(e.date)})`).join(', ')}</p>
                </div>
              `).join('')}
            </section>
          ` : surv.recentEvents.length ? `
            <section class="soft-card p-3.5 bg-amber-50/85 text-amber-950 space-y-1">
              <p class="font-bold flex items-center gap-1.5"><i data-lucide="info" class="w-4 h-4 text-amber-700 shrink-0"></i> พบโรคติดต่อในห้องรอบ 7 วัน (${surv.recentEvents.length} รายการ · ยังไม่ถึงเกณฑ์ระบาด)</p>
              <p class="text-[11px] leading-snug">${surv.recentEvents.map(e => `${esc(e.studentName)}: ${esc(e.diseases.join(', '))} (${formatThaiDate(e.date)})`).join(' · ')}</p>
            </section>
          ` : ''}

          <!-- แถบแจ้งเตือนเด็กในห้องที่อยู่เรือนพยาบาล / รอกลับห้อง / เฝ้าระวังต่อเนื่อง -->
          ${(waitPickCases.length || activeInfCases.length || careCases.length) ? `
            <section class="soft-card plp-elevated overflow-hidden">
              <div class="px-4 py-2.5 ${waitPickCases.length ? 'bg-[#DCF0F3]' : 'bg-[#EDE6FA]'} flex items-center justify-between gap-2">
                <div class="flex items-center gap-2 min-w-0">
                  <span class="w-2.5 h-2.5 rounded-full ${waitPickCases.length ? 'bg-[#3F8897]' : 'bg-[#7C3AED]'} shrink-0"></span>
                  <h2 class="font-bold text-sm text-ink truncate">แจ้งเตือนเรือนพยาบาลห้อง ${esc(this.roomName)}</h2>
                </div>
                ${waitPickCases.length ? `<span class="plp-badge !bg-[#203A3C] !text-white tnums shrink-0">รอกลับห้อง ${waitPickCases.length}</span>` : ''}
              </div>

              <div class="divide-y divide-line/60 bg-white">
                ${waitPickCases.map(c => {
                  const st = roomStudents.find(x => x.id === c.studentId) || c;
                  return `
                    <div class="p-3.5 bg-[#F2F7FD]/70 flex items-center justify-between gap-2">
                      <div class="min-w-0">
                        <div class="flex items-center gap-1.5 flex-wrap">
                          <span class="plp-badge !bg-[#3F8897] !text-white text-[10px]">รอกลับห้องเรียน</span>
                          <span class="plp-t-card truncate">${formatStudentNameHTML(st)}</span>
                        </div>
                        ${c.service ? `<p class="text-[11px] text-muted mt-0.5 leading-snug">การดูแล: ${esc(c.service)}</p>` : ''}
                      </div>
                      <span class="text-[11px] font-bold text-[#3F8897] shrink-0 tnums">${esc(c.time || '-')} น.</span>
                    </div>
                  `;
                }).join('')}

                ${activeInfCases.map(c => {
                  const st = roomStudents.find(x => x.id === c.studentId) || c;
                  return `
                    <div class="p-3.5 flex items-center justify-between gap-2">
                      <div class="min-w-0">
                        <div class="flex items-center gap-1.5 flex-wrap">
                          <span class="plp-badge ${c.status==='รอส่งต่อ รพ.'?'plp-badge-red':'plp-badge-amber'} text-[10px]">${esc(c.status)}</span>
                          <span class="plp-t-card truncate">${formatStudentNameHTML(st)}</span>
                        </div>
                        ${c.hospital ? `<p class="text-[11px] text-rose-700 font-semibold mt-0.5">ส่งต่อ: ${esc(c.hospital)}</p>` : ''}
                      </div>
                      <span class="text-[11px] text-muted shrink-0 tnums">${esc(c.time || '-')} น.</span>
                    </div>
                  `;
                }).join('')}

                ${careCases.map(c => {
                  const st = roomStudents.find(x => x.id === c.studentId) || c;
                  return `
                    <div class="p-3.5 bg-purple-50/40">
                      <div class="flex items-center gap-1.5 flex-wrap">
                        <span class="plp-badge !bg-[#EDE6FA] !text-[#5B21B6] text-[10px]">พยาบาลฝากเฝ้าระวัง</span>
                        <span class="plp-t-card truncate">${formatStudentNameHTML(st)}</span>
                      </div>
                      <p class="text-[11.5px] text-rose-700 font-semibold mt-0.5 leading-snug">${esc(c.continuousCare)}</p>
                    </div>
                  `;
                }).join('')}
              </div>
            </section>
          ` : ''}

          <!-- การ์ดสรุปยอดประจำวัน + ปุ่มยืนยันเช็กชื่อ & คัดลอก LINE แบบ Formal -->
          <section class="soft-card p-4 space-y-3">
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <h2 class="plp-t-section text-ink">ห้อง ${esc(this.roomName)}</h2>
                  ${isMixed ? '<span class="plp-badge !bg-[#E6F4F3] !text-[#2D6E6B] text-[10.5px]">ห้องเรียนคละ</span>' : ''}
                </div>
                <p class="text-[11px] text-muted tnums mt-0.5">${formatThaiDate(this.dateISO, true)} · ทั้งหมด ${counts.total} คน</p>
              </div>
              <button type="button" onclick="window.ROLE_HOMEROOM.copyFormalAttendanceLine()" class="shrink-0 h-9 px-3 rounded-full bg-[#EBF1F6] text-ink font-bold flex items-center gap-1 active:scale-95 transition">
                <i data-lucide="copy" class="w-3.5 h-3.5 text-[#059669]"></i> คัดลอก LINE
              </button>
            </div>

            <div class="grid grid-cols-4 gap-1.5 text-center tnums">
              <div class="py-2 rounded-2xl bg-[#ECFDF5]"><b class="text-base text-[#065F46]">${counts.present}</b><p class="text-[10px] text-[#065F46]">มาเรียน</p></div>
              <div class="py-2 rounded-2xl bg-amber-50"><b class="text-base text-amber-800">${counts.late}</b><p class="text-[10px] text-amber-900">มาสาย</p></div>
              <div class="py-2 rounded-2xl bg-[#EBF1F6]"><b class="text-base text-ink">${counts.absent}</b><p class="text-[10px] text-muted">ไม่มา/บ้าน</p></div>
              <div class="py-2 rounded-2xl bg-rose-50"><b class="text-base text-rose-700">${counts.medical}</b><p class="text-[10px] text-rose-800">พยบ./รพ.</p></div>
            </div>

            ${editable ? `
              <button type="button" onclick="window.ROLE_HOMEROOM.confirmHomeroomToday(this)" class="plp-btn-checkall w-full ${isConfirmed ? 'is-done' : ''}">
                <i data-lucide="${isConfirmed ? 'check-circle-2' : 'check'}" class="w-4 h-4"></i>
                <span>${isConfirmed ? `ยืนยันยอดห้องเรียนแล้ว (${esc(this.homeroomDoc?.confirmedAt || '-')} น.) ✓` : 'ยืนยันเช็กชื่อประจำวันห้องนี้'}</span>
              </button>
            ` : ''}

            ${movedCnt > 0 ? `
              <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-[#F2F7FD] text-[11px]">
                <span class="text-muted">มีเด็กในทะเบียนนี้เรียนห้องคละ ${movedCnt} คน</span>
                <button type="button" onclick="window.ROLE_HOMEROOM.hideMovedToMixed=!window.ROLE_HOMEROOM.hideMovedToMixed;window.APP.render();" class="font-bold text-[#3F8897]">${this.hideMovedToMixed ? 'แสดงด้วย' : 'ซ่อนไว้ก่อน'}</button>
              </div>
            ` : ''}

            ${renderSearchBoxHTML({
              id: 'homeroomSearchInp',
              value: this.search,
              oninputExpr: 'window.ROLE_HOMEROOM.filterStudentListDom(this.value)',
              placeholder: 'ค้นหาชื่อเล่น ชื่อจริง หอนอน หรือชั้นเรียน...',
              bgClass: 'bg-[#EBF1F6]'
            })}

            ${filterChips.length > 1 ? `
              <div class="flex gap-1.5 overflow-x-auto no-scrollbar">
                ${filterChips.map(fc => `
                  <button type="button" onclick="window.ROLE_HOMEROOM.statusFilter='${fc.key}';window.APP.render();" class="shrink-0 h-8 px-3 rounded-full font-bold text-[11px] transition ${this.statusFilter===fc.key ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}">${fc.label}</button>
                `).join('')}
              </div>
            ` : ''}
          </section>

          <!-- รายชื่อนักเรียนในห้อง (รวมประจำ 6 หอ + ไป-กลับ) -->
          <section id="homeroomListWrap" class="soft-card overflow-hidden divide-y divide-line/60">
            ${visibleRows.map(({ st, info }) => {
              const hay = `${st.nickname || ''} ${st.fullName || ''} ${st.fullNameNoTitle || ''} ${st.className || ''} ${st.dormShort || ''} ${info.label}`.toLowerCase();
              const movedBadge = (!isMixed && st.studyRoom && st.studyRoom !== this.roomName)
                ? `<span class="plp-badge plp-badge-neutral !py-0.5 !px-2 text-[10px]">เรียนห้อง ${esc(st.studyRoom)}</span>`
                : (isMixed && st.className)
                  ? `<span class="plp-badge !bg-[#E6F4F3] !text-[#2D6E6B] !py-0.5 !px-2 text-[10px]">ทะเบียน ${esc(st.className)}</span>`
                  : '';

              return `
                <button type="button" data-hr-row data-hay="${esc(hay)}" ${q && !hay.includes(q) ? 'style="display:none;"' : ''} onclick="window.ROLE_HOMEROOM.openStudentSheet('${esc(st.id)}')" class="w-full p-3.5 bg-white text-left flex items-start justify-between gap-2.5 active:bg-[#F2F7FD] transition">
                  <div class="flex items-start gap-2.5 min-w-0">
                    ${avatarHTML(st, 'sm', info.isFever)}
                    <div class="min-w-0 space-y-0.5">
                      <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
                      <div class="flex items-center gap-1.5 flex-wrap text-[11px]">
                        <span class="font-semibold" style="color:${st.dormColor};">${st.isDayStudent ? 'ไป-กลับ' : `หอ${esc(st.dormShort)}`}</span>
                        ${movedBadge}
                        ${info.temp ? `<span class="tnums font-bold ${info.isFever ? 'text-rose-600' : 'text-muted'}">· ${esc(info.temp)}°C</span>` : ''}
                      </div>
                      ${info.subDetail ? `<p class="text-[11px] text-muted leading-snug">${esc(info.subDetail)}</p>` : ''}
                      ${info.hrNote ? `<p class="text-[11px] text-[#2D6E6B] font-semibold leading-snug">โน้ต ปจช.: ${esc(info.hrNote)}</p>` : ''}
                      ${info.careCase ? `<p class="text-[11px] text-rose-700 font-semibold leading-snug">เฝ้าระวัง: ${esc(info.careCase.continuousCare)}</p>` : ''}
                    </div>
                  </div>
                  <span class="plp-badge ${info.badgeCls} shrink-0 tnums">${esc(info.label)}</span>
                </button>
              `;
            }).join('') || '<div class="p-8 text-center text-muted bg-white">ไม่พบรายชื่อนักเรียนในตัวกรองนี้</div>'}
          </section>
        `}
      </div>
    `;
  },

  filterStudentListDom(qVal) {
    this.search = qVal;
    const q = qVal.trim().toLowerCase();
    const box = document.getElementById('homeroomListWrap');
    if (!box) return;
    box.querySelectorAll('[data-hr-row]').forEach(el => {
      const hay = el.getAttribute('data-hay') || '';
      el.style.display = (!q || hay.includes(q)) ? '' : 'none';
    });
  },

  async confirmHomeroomToday(btnEl) {
    if (!this.canEditDate() || !this.roomName) return;
    const run = async () => {
      const hrKey = `${this.dateISO}_${encodeRoomDocKey(this.roomName)}`;
      const prevConfirmed = Boolean(this.homeroomDoc?.confirmed);
      const prevAt = this.homeroomDoc?.confirmedAt || '';
      const nowT = nowHHMM();
      const actor = this.app.profile?.name || this.app.profile?.email || 'ครูประจำชั้น';

      await FB.saveDocMerge(['dailyHomeroom', hrKey], {
        date: this.dateISO,
        roomName: this.roomName,
        confirmed: true,
        confirmedAt: nowT,
        confirmedBy: actor
      });
      this.weekConfirmMap[this.dateISO] = true;
      await FB.logAudit(`ครูประจำชั้นยืนยันยอดห้อง ${this.roomName} (${formatThaiDate(this.dateISO)})`);

      showUndoToast(`ยืนยันยอดห้อง ${this.roomName} แล้ว (${nowT} น.)`, async () => {
        await FB.saveDocMerge(['dailyHomeroom', hrKey], { confirmed: prevConfirmed, confirmedAt: prevAt });
        this.weekConfirmMap[this.dateISO] = prevConfirmed;
      });
    };
    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังยืนยัน...');
    else await run();
  },

  openStudentSheet(sid) {
    const st = this.allStudents.find(x => x.id === sid);
    if (!st) return;
    const editable = this.canEditDate();
    const info = this.getStudentEffectiveStatus(st);
    this._editStudentDraft = {
      sid: st.id,
      override: info.hrOv || '',
      note: info.hrNote || ''
    };
    const d = this._editStudentDraft;

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="flex items-center gap-2.5 min-w-0">
          ${avatarHTML(st, 'sm')}
          <div class="min-w-0">
            <h3 class="plp-t-section truncate">${formatStudentNameHTML(st)}</h3>
            <p class="text-xs text-muted">${st.isDayStudent ? 'นักเรียนไป-กลับ' : `หอ${esc(st.dormFull)}`}${st.studyRoom ? ` · ห้องคละ ${esc(st.studyRoom)}` : ''}</p>
          </div>
        </div>
        <button type="button" onclick="APP.requestCloseSheet()" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-4 overflow-y-auto flex-1 text-xs">
        <div class="p-3.5 rounded-2xl bg-[#F2F7FD] space-y-1">
          <div class="flex items-center justify-between gap-2">
            <span class="text-muted">สถานะจากหอนอน/ป้อมยาม</span>
            <span class="plp-badge ${info.badgeCls}">${esc(info.label)}</span>
          </div>
          ${info.temp ? `<p class="tnums">อุณหภูมิ: <b class="${info.isFever ? 'text-rose-600' : 'text-ink'}">${esc(info.temp)}°C</b></p>` : ''}
          ${info.subDetail ? `<p class="text-muted">รายละเอียด: ${esc(info.subDetail)}</p>` : ''}
          ${info.careCase ? `<p class="text-rose-700 font-semibold">พยาบาลฝากเฝ้าระวัง: ${esc(info.careCase.continuousCare)}</p>` : ''}
        </div>

        ${editable ? `
          <div class="space-y-1.5">
            <label class="plp-label">ปรับสถานะเฉพาะหน้าห้องเรียน (ไม่ทับข้อมูลหอนอน/ป้อมยาม)</label>
            <div class="grid grid-cols-4 gap-1.5">
              ${[['','ตามระบบ'],['PRESENT','มาเรียน'],['LATE','มาสาย'],['ABSENT','ขาด/ลา']].map(([k, lbl]) => `
                <button type="button" data-hr-ov="${k}" onclick="window.ROLE_HOMEROOM.setHrOvDom('${k}')" class="h-10 rounded-2xl font-bold text-[11px] transition ${d.override===k?'bg-[#203A3C] text-white':'bg-[#EBF1F6] text-ink'}">${lbl}</button>
              `).join('')}
            </div>
          </div>
          <div class="plp-field">
            <label class="plp-label">โน้ตครูประจำชั้น (เช่น ลาป่วย, ขอไปทำธุระ, สังเกตอาการในคาบ)</label>
            <input type="text" value="${esc(d.note)}" oninput="window.ROLE_HOMEROOM._editStudentDraft.note=this.value;" placeholder="พิมพ์บันทึกเพิ่มเติม..." class="plp-input" />
          </div>
        ` : ''}

        <button type="button" onclick="APP.closeSheet(true);window.ROLE_HOMEROOM.openEmergencyById('${esc(st.id)}');" class="w-full h-10 rounded-2xl bg-rose-50 text-rose-700 font-bold flex items-center justify-center gap-1.5">
          <i data-lucide="ambulance" class="w-4 h-4"></i> เปิดการ์ดฉุกเฉินนักเรียน
        </button>
      </div>
      ${editable ? `
        <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb">
          <button type="button" onclick="window.ROLE_HOMEROOM.saveStudentNoteOverride(this)" class="plp-btn plp-btn-primary w-full">บันทึกข้อมูลเฉพาะห้องเรียน</button>
        </div>
      ` : ''}
    `, true, false, editable);
  },

  setHrOvDom(k) {
    if (!this._editStudentDraft) return;
    this._editStudentDraft.override = k;
    document.querySelectorAll('[data-hr-ov]').forEach(btn => {
      const on = btn.getAttribute('data-hr-ov') === k;
      btn.className = `h-10 rounded-2xl font-bold text-[11px] transition ${on ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}`;
    });
    this.app.sheetDirty = true;
  },

  async saveStudentNoteOverride(btnEl) {
    const d = this._editStudentDraft;
    if (!d || !this.canEditDate() || !this.roomName) return;
    const run = async () => {
      const hrKey = `${this.dateISO}_${encodeRoomDocKey(this.roomName)}`;
      await FB.saveDocMerge(['dailyHomeroom', hrKey], {
        date: this.dateISO,
        roomName: this.roomName,
        overrides: { [d.sid]: d.override || '' },
        notes: { [d.sid]: String(d.note || '').trim() }
      });
      this.app.closeSheet(true);
      this.app.toast('บันทึกข้อมูลประจำชั้นแล้วค่ะ', 'success');
    };
    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังบันทึก...');
    else await run();
  },

  async openEmergencyById(sid) {
    const st = this.allStudents.find(x => x.id === sid);
    if (!st) return;
    const med = await this.ensureMedicalForStudent(st);
    openEmergencyCardSheet(this.app, st, med);
  },

  /* ========================================================================
   * ข้อความคัดลอกส่ง LINE แบบ Formal (ไม่มีรอบเช้า/บ่าย, วันที่เดือนเต็ม, ไม่มีจุดกลาง)
   * ======================================================================== */
  formatFormalThaiDate(iso) {
    if (!iso || iso.length < 10) return '-';
    const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return `${THAI_WEEKDAYS_SHORT[dt.getDay()]}. ${d} ${THAI_MONTHS_FULL[m - 1]} ${y + 543}`;
  },

  formatFormalStudentLine(st) {
    const full = String(st.fullName || st.fullNameNoTitle || '-').trim();
    const nick = String(st.nickname || '').trim();
    const nickPart = (nick && !full.includes(nick)) ? ` ${nick}` : '';
    const loc = st.isDayStudent ? 'ไป-กลับ' : `หอ${st.dormShort}`;
    const regPart = (this.isCurrentRoomMixed() && st.className) ? ` ชั้น ${st.className}` : '';
    return `${full}${nickPart}${regPart} (${loc})`;
  },

  copyFormalAttendanceLine() {
    const roomStudents = this.getRoomStudents();
    const rows = roomStudents.map(st => ({ st, info: this.getStudentEffectiveStatus(st) }));
    const present = rows.filter(x => x.info.group === 'present' || x.info.group === 'late');
    const late = rows.filter(x => x.info.group === 'late');
    const absent = rows.filter(x => x.info.group === 'absent');
    const medical = rows.filter(x => x.info.group === 'medical');
    const particle = this.app.profile?.particle || 'ค่ะ';

    const lines = [
      `รายงานการมาเรียนนักเรียน ห้องเรียน ${this.roomName}`,
      `วันที่ ${this.formatFormalThaiDate(this.dateISO)} จำนวนทั้งหมด ${rows.length} คน`,
      `มาเรียน ${present.length} คน${late.length ? ` (มาสาย ${late.length} คน)` : ''} ไม่มาเรียนหรือกลับบ้าน ${absent.length} คน เรือนพยาบาลหรือโรงพยาบาล ${medical.length} คน`
    ];

    if (late.length) {
      lines.push('', `รายชื่อนักเรียนมาสาย จำนวน ${late.length} คน`);
      late.forEach((x, i) => lines.push(`${i + 1}. ${this.formatFormalStudentLine(x.st)} ${x.info.label}`));
    }
    if (absent.length) {
      lines.push('', `รายชื่อนักเรียนไม่มาเรียนหรือกลับบ้าน จำนวน ${absent.length} คน`);
      absent.forEach((x, i) => {
        const extra = x.info.hrNote || x.info.subDetail || x.info.label;
        lines.push(`${i + 1}. ${this.formatFormalStudentLine(x.st)} ${extra}`);
      });
    }
    if (medical.length) {
      lines.push('', `รายชื่อนักเรียนที่อยู่เรือนพยาบาลหรือโรงพยาบาล จำนวน ${medical.length} คน`);
      medical.forEach((x, i) => lines.push(`${i + 1}. ${this.formatFormalStudentLine(x.st)} ${x.info.label}`));
    }
    lines.push('', `ขอบคุณ${particle} 🙏🏻`);
    this.app.copyText(lines.join('\n'));
  },

  /* ========================================================================
   * แท็บ 2: รายชื่อนักเรียนในห้อง (แบ่งกลุ่ม ประจำ / ไป-กลับ พร้อมเปิดการ์ดฉุกเฉิน)
   * ======================================================================== */
  renderRosterTab(root) {
    const list = this.getRoomStudents();
    const boarding = list.filter(s => !s.isDayStudent);
    const dayList = list.filter(s => s.isDayStudent);
    const isMixed = this.isCurrentRoomMixed();

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        ${this.renderRoomSelectorIfAllowed()}
        <section class="soft-card p-4 space-y-1">
          <div class="flex items-center gap-2">
            <h2 class="plp-t-section text-ink">ทะเบียนนักเรียนห้อง ${esc(this.roomName || '-')}</h2>
            ${isMixed ? '<span class="plp-badge !bg-[#E6F4F3] !text-[#2D6E6B] text-[10.5px]">ห้องเรียนคละ</span>' : ''}
          </div>
          <p class="text-muted tnums">ทั้งหมด ${list.length} คน · ประจำ ${boarding.length} คน · ไป-กลับ ${dayList.length} คน</p>
        </section>

        ${[
          { title: `นักเรียนประจำ (${boarding.length} คน)`, items: boarding },
          { title: `นักเรียนไป-กลับ (${dayList.length} คน)`, items: dayList }
        ].filter(g => g.items.length > 0).map(g => `
          <section class="soft-card overflow-hidden">
            <div class="px-4 py-2.5 bg-[#EBF1F6] font-bold text-ink tnums">${g.title}</div>
            <div class="divide-y divide-line/60 bg-white">
              ${g.items.map((st, idx) => `
                <div class="p-3.5 flex items-center justify-between gap-2">
                  <div class="flex items-center gap-2.5 min-w-0">
                    <span class="w-5 text-center font-bold text-muted tnums">${idx + 1}</span>
                    ${avatarHTML(st, 'sm')}
                    <div class="min-w-0">
                      <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
                      <p class="text-[11px] text-muted">${st.isDayStudent ? 'ไป-กลับ' : `หอ${esc(st.dormFull)}`}${isMixed && st.className ? ` · ทะเบียน ${esc(st.className)}` : ''}</p>
                    </div>
                  </div>
                  <button type="button" onclick="window.ROLE_HOMEROOM.openEmergencyById('${esc(st.id)}')" class="shrink-0 h-8 px-2.5 rounded-xl bg-rose-50 text-rose-700 font-bold text-[11px]">ฉุกเฉิน</button>
                </div>
              `).join('')}
            </div>
          </section>
        `).join('') || '<div class="soft-card p-8 text-center text-muted">ยังไม่มีรายชื่อนักเรียนในห้องนี้</div>'}
      </div>
    `;
  }
};