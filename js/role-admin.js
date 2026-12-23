/**
 * js/role-admin.js (v4.9.18 — Full Web-Configurable Admin & 6-Chapter Handover Manual)
 * หน้างานหลักของผู้ดูแลระบบ (Admin 4 แท็บ):
 * 1) ตั้งค่าเวลา เกณฑ์สุขภาพ โรงพยาบาล กลุ่มอาการ และปฏิทินวันหยุด
 * 2) ตารางเวรหอนอน ปฏิทินรวม เวรประจำวัน 9 ชุด และครูนอนหอแทน
 * 3) จัดการบุคลากร (จัดกลุ่ม/แก้ไขหลายรายการ) และอนุมัติคำขอเข้าใช้งาน/แก้ไขข้อมูล
 * 4) ปลดล็อกแก้ย้อนหลัง คิวซิงก์ค้าง ประวัติการใช้งาน และคู่มือส่งมอบงานแอดมิน
 */
import { FB } from './firebase-core.js?v=4.9.14';
import {
  DORMS, ROLES, DEFAULT_CONFIG, DEFAULT_SYMPTOMS, DEFAULT_SURVEILLANCE_RULES, getSurveillanceConfig,
  esc, getDorm, getRoleMeta, getUserRoles, userHasRole, isSubDormActive,
  todayISO, nowHHMM, addDaysISO, formatThaiDate, formatTimestamp,
  getThaiPublicHolidays, THAI_MONTHS_FULL, THAI_WEEKDAYS_SHORT,
  createDefaultDailyDutyRoster, resolveDailyDutyTeam
} from './shared-utils.js?v=4.9.14';

export function createDefaultRoster() {
  const teams = {};
  DORMS.forEach(dm => {
    teams[dm.id] = {
      'ชุด 1': [{ name: '', particle: 'ค่ะ' }, { name: '', particle: 'ค่ะ' }, { name: '', particle: 'ครับ' }],
      'ชุด 2': [{ name: '', particle: 'ค่ะ' }, { name: '', particle: 'ค่ะ' }, { name: '', particle: 'ครับ' }],
      'ชุด 3': [{ name: '', particle: 'ค่ะ' }, { name: '', particle: 'ค่ะ' }, { name: '', particle: 'ครับ' }]
    };
  });
  return {
    teams,
    substitutions: [],
    schedule: [
      { id: 'r1', start: '2026-11-15', end: '2026-11-29', teamNo: 'ชุด 1' },
      { id: 'r2', start: '2026-11-29', end: '2026-12-13', teamNo: 'ชุด 2' },
      { id: 'r3', start: '2026-12-13', end: '2026-12-27', teamNo: 'ชุด 3' }
    ]
  };
}

export const AdminRoleMethods = {
  /* ======================================================================
   * 5. ส่วนของผู้ดูแลระบบ (Admin 4 แท็บ)
   * ====================================================================== */
  async seedInitialDatabase() {
    if (this.saving) return;
    this.saving = true;
    try {
      await FB.saveDocMerge(['config', 'main'], DEFAULT_CONFIG);
      await FB.saveDocMerge(['config', 'roster'], createDefaultRoster());
      await FB.saveDocMerge(['config', 'unlocks'], { items: {} });
      await this.syncStaffDirectoryDoc();
      await FB.logAudit('ติดตั้งค่าเริ่มต้นของระบบ');
      this.settingsDirty = false;
      this.rosterDirty = false;
      this.toast('ติดตั้งข้อมูลตั้งต้นเรียบร้อยแล้วค่ะ', 'success');
    } catch (err) {
      this.toast(`ไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.saving = false;
    }
  },

  async syncStaffDirectoryDoc(extraUser = null, nextNoEmailList = null) {
    const map = {};
    (this.staffList || []).forEach(u => {
      if (u && u.active !== false && u.name) {
        map[u.id] = { name: u.name.trim(), particle: u.particle || 'ค่ะ', roles: getUserRoles(u), hasEmail: true };
      }
    });
    if (extraUser && extraUser.email) {
      if (extraUser.active && extraUser.name) {
        map[extraUser.email] = { name: extraUser.name.trim(), particle: extraUser.particle || 'ค่ะ', roles: extraUser.roles || [], hasEmail: true };
      } else {
        delete map[extraUser.email];
      }
    }

    const emailNamesSet = new Set(Object.values(map).map(x => x.name.toLowerCase()));
    let noEmailStaff = Array.isArray(nextNoEmailList)
      ? nextNoEmailList
      : [...(this.staffDirectory?.noEmailStaff || [])];
    noEmailStaff = noEmailStaff.filter(x => x && x.name && !emailNamesSet.has(x.name.trim().toLowerCase()));

    const combined = [
      ...Object.values(map),
      ...noEmailStaff.map(x => ({ name: x.name.trim(), particle: x.particle || 'ค่ะ', roles: x.roles || ['general'], hasEmail: false }))
    ].sort((a, b) => a.name.localeCompare(b.name, 'th'));

    const names = [...new Set(combined.map(s => s.name))];
    await FB.saveDocMerge(['config', 'staffDirectory'], { names, staff: combined, noEmailStaff });
  },

  updateSettingField(key, val) {
    this.settingsDraft[key] = val;
    this.settingsDirty = true;
    this.refreshChrome();
  },

  addListItem(field, inputId) {
    const val = (document.getElementById(inputId)?.value || '').trim();
    if (!val) return;
    this.settingsDraft[field] = [...(this.settingsDraft[field] || []), val];
    this.settingsDirty = true;
    this.render();
  },

  removeListItem(field, idx) {
    this.settingsDraft[field].splice(idx, 1);
    this.settingsDirty = true;
    this.render();
  },

  addHolidayItem() {
    const dt = document.getElementById('newHolDate')?.value;
    const lbl = (document.getElementById('newHolLabel')?.value || '').trim() || 'วันหยุดโรงเรียน';
    if (!dt) return this.toast('กรุณาเลือกวันที่หยุดก่อนค่ะ', 'error');
    const list = [...(this.settingsDraft.holidays || [])];
    if (list.some(h => h.date === dt)) return this.toast('มีวันที่นี้ในปฏิทินวันหยุดแล้วค่ะ', 'info');
    list.push({ date: dt, label: lbl });
    list.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    this.settingsDraft.holidays = list;
    this.settingsDirty = true;
    this.render();
  },

  addThaiHolidaysAuto() {
    const yCE = new Date().getFullYear();
    const preset = getThaiPublicHolidays(yCE);
    const cur = [...(this.settingsDraft.holidays || [])];
    const existSet = new Set(cur.map(h => h.date));
    let added = 0;
    preset.forEach(p => {
      if (!existSet.has(p.date)) { cur.push(p); added++; }
    });
    cur.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    this.settingsDraft.holidays = cur;
    this.settingsDirty = true;
    this.toast(added ? `เพิ่มวันหยุดราชการปี ${yCE + 543} แล้ว ${added} วัน (อย่าลืมกดบันทึกค่ะ)` : `มีวันหยุดราชการปี ${yCE + 543} ครบแล้วค่ะ`, 'info');
    this.render();
  },

  removeHolidayItem(idx) {
    const list = [...(this.settingsDraft.holidays || [])];
    list.splice(idx, 1);
    this.settingsDraft.holidays = list;
    this.settingsDirty = true;
    this.render();
  },

  openRenameHospitalSheet(idx) {
    const oldName = (this.settingsDraft.hospitals || [])[idx] || '';
    this._renameHospIdx = idx;
    this._renameHospOld = oldName;
    this.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
        <div>
          <h3 class="font-bold text-base text-ink">แก้ไขชื่อสถานพยาบาล</h3>
          <p class="text-xs text-muted">อัปเดตชื่อในระบบและเคสเรือนพยาบาลที่ชื่อตรงกัน</p>
        </div>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3 text-xs">
        <div>
          <label class="text-muted block mb-1">ชื่อสถานพยาบาลใหม่</label>
          <input id="inpRenameHospital" type="text" value="${esc(oldName)}" class="w-full h-11 bg-[#EBF1F6] rounded-2xl px-3.5 text-sm font-semibold text-ink outline-none" />
        </div>
      </div>
      <div class="p-4 bg-white border-t border-line shrink-0 sheet-safe-pb">
        <button type="button" onclick="APP.confirmRenameHospital()" class="w-full h-11 rounded-2xl bg-[#203A3C] text-white font-bold text-sm">บันทึกและอัปเดตเคส</button>
      </div>
    `, false, false, false);
  },

  async confirmRenameHospital() {
    const newName = (document.getElementById('inpRenameHospital')?.value || '').trim();
    const oldName = (this._renameHospOld || '').trim();
    const idx = this._renameHospIdx;
    if (!newName) return this.toast('กรุณากรอกชื่อสถานพยาบาลค่ะ', 'error');
    const list = [...(this.settingsDraft.hospitals || [])];
    list[idx] = newName;
    this.settingsDraft.hospitals = [...new Set(list)];
    this.settingsDirty = true;
    this.closeSheet(true);
    this.render();

    this.showSavingPill('กำลังอัปเดตชื่อสถานพยาบาล...');
    try {
      await FB.saveDocMerge(['config', 'main'], { hospitals: this.settingsDraft.hospitals });
      this.settingsDirty = false;
      if (oldName && oldName !== newName && typeof FB.renameHospitalInCases === 'function') {
        const cnt = await FB.renameHospitalInCases(oldName, newName);
        this.toast(`อัปเดตชื่อโรงพยาบาลและเคสเดิมแล้ว ${cnt} รายการค่ะ`, 'success');
      } else {
        this.toast('อัปเดตรายชื่อโรงพยาบาลแล้วค่ะ', 'success');
      }
    } catch (err) {
      this.toast(`อัปเดตไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.hideSavingPill();
    }
  },

  async saveSettings() {
    if (this.saving) return false;
    this.saving = true;
    this.showSavingPill('กำลังบันทึกการตั้งค่า...');
    try {
      await FB.saveDocMerge(['config', 'main'], this.settingsDraft);
      await FB.logAudit(`อัปเดตการตั้งค่าระบบ (ปี ${this.settingsDraft.academicYear} เทอม ${this.settingsDraft.term})`);
      this.settingsDirty = false;
      this.toast('บันทึกการตั้งค่าเรียบร้อยแล้วค่ะ', 'success');
      this.render();
      return true;
    } catch (err) {
      this.toast(`บันทึกไม่สำเร็จ: ${err.message}`, 'error');
      return false;
    } finally {
      this.saving = false;
      this.hideSavingPill();
    }
  },

  toggleSettingsHelp(key) {
    this.settingsHelp[key] = !this.settingsHelp[key];
    this.render();
  },

  renderHelpBtn(key, label = '? วิธีใช้') {
    const on = Boolean(this.settingsHelp[key]);
    return `<button type="button" onclick="APP.toggleSettingsHelp('${key}')" class="shrink-0 px-2.5 py-1 rounded-xl text-[11px] font-semibold border transition ${on ? 'bg-sky-600 text-white border-transparent' : 'bg-sky-50 text-sky-800 border-sky-200'}">${on ? 'ซ่อนคำอธิบาย' : label}</button>`;
  },

  adminSystemSearch: '',

  filterAdminSystemRows(qVal) {
    this.adminSystemSearch = String(qVal || '');
    const q = this.adminSystemSearch.trim().toLowerCase();
    const wrap = document.getElementById('adminSystemGroups');
    if (!wrap) return;
    let totalVisible = 0;
    wrap.querySelectorAll('[data-sys-group]').forEach(grp => {
      let grpVis = 0;
      grp.querySelectorAll('[data-sys-row]').forEach(row => {
        const hay = row.getAttribute('data-hay') || '';
        const show = !q || hay.includes(q);
        row.style.display = show ? '' : 'none';
        if (show) grpVis++;
      });
      grp.style.display = grpVis > 0 ? '' : 'none';
      totalVisible += grpVis;
    });
    const emptyEl = document.getElementById('adminSystemEmpty');
    if (emptyEl) emptyEl.classList.toggle('hidden', totalVisible > 0);
  },

  renderAdminSystemRow({ icon, title, sub = '', val = '', onClick, kw = '', tone = 'brand' }) {
    const iconBoxCls = tone === 'danger'
      ? 'bg-rose-50 text-rose-600'
      : tone === 'warn'
        ? 'bg-amber-50 text-amber-700'
        : 'bg-[#E6F1F4] text-[#3F8897]';
    const titleCls = tone === 'danger' ? 'text-rose-700' : 'text-ink';
    const hay = `${title} ${sub} ${val} ${kw}`.toLowerCase();
    const q = (this.adminSystemSearch || '').trim().toLowerCase();
    const hide = (q && !hay.includes(q)) ? 'style="display:none;"' : '';
    return `
      <button type="button" data-sys-row data-hay="${esc(hay)}" ${hide} onclick="${onClick}" class="w-full px-4 py-3 bg-white flex items-center justify-between gap-2.5 text-left active:bg-[#F2F7FD] transition">
        <div class="flex items-center gap-3 min-w-0">
          <span class="w-8 h-8 rounded-[10px] ${iconBoxCls} flex items-center justify-center shrink-0">
            <i data-lucide="${icon}" class="w-4 h-4"></i>
          </span>
          <div class="min-w-0">
            <p class="font-semibold text-[13.5px] ${titleCls} truncate leading-snug">${title}</p>
            ${sub ? `<p class="text-[11px] text-muted truncate mt-0.5">${sub}</p>` : ''}
          </div>
        </div>
        <div class="flex items-center gap-1 shrink-0 text-muted">
          ${val ? `<span class="text-xs font-medium tnums">${val}</span>` : ''}
          <i data-lucide="chevron-right" class="w-4 h-4 opacity-55"></i>
        </div>
      </button>
    `;
  },

  getDailyDutyTeamCount() {
    const raw = this.dailyDutyDraft?.teamCount ?? this.settingsDraft?.dailyDutyTeamCount ?? this.getCfg().dailyDutyTeamCount ?? this.roster?.dailyDuty?.teamCount;
    const n = parseInt(raw, 10);
    return (!isNaN(n) && n >= 2 && n <= 15) ? n : 9;
  },

  getDailyDutyTeamRange() {
    const cnt = this.getDailyDutyTeamCount();
    return Array.from({ length: cnt }, (_, i) => i + 1);
  },

  resolveDailyDutyPreview(dObj, dateISO, hhmm) {
    const cfg = this.getCfg();
    const cnt = this.getDailyDutyTeamCount();
    if (cnt === 9) {
      return resolveDailyDutyTeam({ dailyDuty: dObj }, dateISO, hhmm, cfg);
    }
    const startTime = cfg.dutyStartTime || '06:30';
    const endTime = cfg.dutyEndTime || '18:00';
    const ov = dObj?.overrides?.[dateISO];
    let teamNum = 1;
    if (ov && Number(ov) >= 1 && Number(ov) <= cnt) {
      teamNum = Number(ov);
    } else {
      const anchor = dObj?.anchorDate || dateISO;
      const anchorTeam = Math.max(1, Math.min(cnt, parseInt(dObj?.anchorTeam, 10) || 1));
      const d1 = new Date(`${anchor}T00:00:00`);
      const d2 = new Date(`${dateISO}T00:00:00`);
      const diff = Math.round((d2 - d1) / 86400000);
      teamNum = ((((anchorTeam - 1 + diff) % cnt) + cnt) % cnt) + 1;
    }
    return { teamNum, teamLabel: `ชุดที่ ${teamNum}`, startTime, endTime };
  },

  openAdminSurveillanceSettings() {
    if (window.ROLE_NURSE && typeof window.ROLE_NURSE.openSurveillanceSettingsSheet === 'function') {
      window.ROLE_NURSE.app = this;
      window.ROLE_NURSE.openSurveillanceSettingsSheet();
    } else {
      this.toast('ไม่พบโมดูลตั้งค่าโรคเฝ้าระวังค่ะ', 'error');
    }
  },

  renderAdminSettings(root) {
    this.renderAdminSystem(root);
  },

  renderAdminSystem(root) {
    const d = this.settingsDraft || DEFAULT_CONFIG;
    const isConnected = Boolean((d.gasBridgeUrl || '').trim());
    const sum = this.syncMeta?.summary || {};
    const stuTotal = sum.total || 0;
    const symCnt = (d.symptomsList || DEFAULT_SYMPTOMS).length;
    const holCnt = (d.holidays || []).length;
    const hospCnt = (d.hospitals || []).length;
    const survCfg = typeof getSurveillanceConfig === 'function' ? getSurveillanceConfig(d) : null;
    const survRules = Array.isArray(survCfg?.rules) ? survCfg.rules : (Array.isArray(d.surveillanceDiseases) ? d.surveillanceDiseases : (Array.isArray(DEFAULT_SURVEILLANCE_RULES) ? DEFAULT_SURVEILLANCE_RULES : []));
    const survActiveCnt = survRules.filter(r => r && r.enabled !== false).length;
    const ddCnt = this.getDailyDutyTeamCount();

    const termRows = [
      { icon: 'school', title: 'โรงเรียน ภาคเรียน & ผู้ลงนาม', val: `${d.academicYear}/${d.term}`, onClick: "APP.openAdminSettingSheet('school')", kw: 'ชื่อโรงเรียน ปีการศึกษา เทอม ภาคเรียน เปิดเทอม ปิดเทอม ผู้อำนวยการ ผอ รอง ผู้ลงนาม' },
      { icon: 'clock', title: 'เวลาปฏิบัติงาน & ชุดเวร', val: `สาย ${d.lateTime} · ${ddCnt} ชุด`, onClick: "APP.openAdminSettingSheet('times')", kw: 'ตัดมาสาย เลิกเรียน ปิดเรือนพยาบาล เปลี่ยนเวรอาทิตย์ เวร 9 ชุด จำนวนชุดเวร ตัดรอบเช้าเย็น' },
      { icon: 'heart-pulse', title: 'เกณฑ์สุขภาพ & เวลานอน', val: `ไข้ ${d.feverThreshold}°C`, onClick: "APP.openAdminSettingSheet('health')", kw: 'อุณหภูมิ ไข้ atk ระบาด เวลานอน ตื่น' },
      { icon: 'building-2', title: 'โรงพยาบาลปลายทาง', val: `${hospCnt} แห่ง`, onClick: "APP.openAdminSettingSheet('hospitals')", kw: 'รพ ส่งต่อ สถานพยาบาล' },
      { icon: 'stethoscope', title: 'กลุ่มอาการเรือนพยาบาล', val: `${symCnt} กลุ่ม`, onClick: "APP.openAdminSettingSheet('symptoms')", kw: 'อาการป่วย เรือนพยาบาล' },
      { icon: 'shield-plus', title: 'โรคเฝ้าระวัง & เกณฑ์ระบาด', sub: 'กำหนดรายชื่อโรค เกณฑ์เตือน และมาตรการ', val: `${survActiveCnt} โรค`, onClick: 'APP.openAdminSurveillanceSettings()', kw: 'โรคติดต่อ โรคเฝ้าระวัง ระบาด atk rsv flu covid มาตรการ เกณฑ์เตือน' },
      { icon: 'calendar-off', title: 'ปฏิทินวันหยุด', val: `${holCnt} รายการ`, onClick: "APP.openAdminSettingSheet('holidays')", kw: 'วันหยุดราชการ ปิดเทอม ช่วงวัน interval' }
    ];

    const syncRows = [
      { icon: 'graduation-cap', title: 'รายชื่อนักเรียน (StudentData)', sub: this.syncMeta?.lastStudentSyncIso ? `ซิงก์ล่าสุด ${formatTimestamp(this.syncMeta.lastStudentSyncIso)}` : 'ซิงก์รูปถ่าย ยา น้ำหนักตัว', val: stuTotal ? `${stuTotal} คน` : 'ซิงก์', onClick: 'APP.openStudentSyncSheet()', kw: 'studentdata นักเรียน อัปเดต ซิงก์ รูป ยา' },
      { icon: 'activity', title: 'ประวัติเรือนพยาบาล & สถิติเดือน', sub: 'ดึงเคสวันนี้ ช่วงวัน หรือคำนวณกราฟใหม่', val: 'จัดการ', onClick: 'APP.openInfirmarySyncSheet()', kw: 'infirmary เรือนพยาบาล สถิติ รายเดือน กราฟ ซิงก์' },
      { icon: 'file-spreadsheet', title: 'นำเข้าเช็คชื่อย้อนหลัง (.xlsx)', sub: 'รองรับ 5 แท็บ + แกะโน้ต dormlog', val: 'นำเข้า', onClick: 'APP.openExcelImportLauncherSheet()', kw: 'excel xlsx dormlog เช็คชื่อ ป้อมยาม ผู้มารับ ยืนยัน' }
    ];

    const maintRows = [
      { icon: 'shield-alert', title: 'ตรวจสอบและซ่อมข้อมูลโรคติดต่อ', sub: 'เทียบ 3 แหล่ง (เคส ↔ แอป ↔ PathogenLogs)', val: 'ตรวจ', onClick: 'APP.previewPathogenDataRepair()', kw: 'pathogen โรคติดต่อ ซ่อมแซม ระบาด' },
      { icon: 'link-2', title: 'เชื่อมต่อ GAS Bridge & สำรองตั้งค่า', sub: 'URL เชื่อมชีต, ทดสอบ และ Backup JSON', val: isConnected ? 'เชื่อมปกติ' : 'ยังไม่ตั้งค่า', onClick: 'APP.openBridgeAndBackupSheet()', kw: 'gas bridge url secret backup json กู้คืน สำรอง เชื่อมชีต' },
      { icon: 'book-open-check', title: 'คู่มือดูแลระบบ & ส่งมอบงาน', sub: 'เอกสารแผนผังระบบและเช็กลิสต์ส่งมอบสิทธิ์', val: 'PDF', onClick: 'APP.openAdminManualSheet()', kw: 'คู่มือ pdf ส่งมอบงาน แอดมิน handover' },
      { icon: 'alert-triangle', title: 'รีเซตข้อมูลและปิดปีการศึกษา', sub: 'Custom Reset · Year-End Archive', val: 'โซนเสี่ยง', onClick: 'APP.openDangerToolsSheet()', kw: 'reset archive รีเซต ล้างข้อมูล ปิดปีการศึกษา อันตราย', tone: 'danger' }
    ];

    const renderGroup = (label, rows) => `
      <div data-sys-group class="space-y-1.5">
        <p class="text-[11.5px] font-bold text-muted px-2">${label}</p>
        <section class="soft-card overflow-hidden divide-y divide-line/60">
          ${rows.map(r => this.renderAdminSystemRow(r)).join('')}
        </section>
      </div>
    `;

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        <!-- ช่องค้นหาเมนูสไตล์ iPhone Settings -->
        <div class="plp-search-wrap">
          <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"></i>
          <input id="adminSysSearchInp" type="search" value="${esc(this.adminSystemSearch || '')}" oninput="const cb=document.getElementById('adminSysSearchClr');if(cb)cb.classList.toggle('hidden',!this.value);APP.filterAdminSystemRows(this.value);" placeholder="ค้นหาการตั้งค่า เช่น ไข้, วันหยุด, dormlog, ปิดปี..." class="w-full h-11 bg-white rounded-2xl pl-10 pr-10 text-sm outline-none" />
          <button id="adminSysSearchClr" type="button" aria-label="ล้างคำค้นหา" onclick="const i=document.getElementById('adminSysSearchInp');if(i){i.value='';i.dispatchEvent(new Event('input'));i.focus();}" class="plp-search-clear ${this.adminSystemSearch ? '' : 'hidden'}">×</button>
        </div>

        <!-- การ์ดหัวระบบสไตล์ Apple Account -->
        <button type="button" onclick="APP.openAdminSettingSheet('school')" class="w-full soft-card p-3.5 flex items-center justify-between gap-3 text-left active:bg-[#FAFBFD] transition">
          <div class="flex items-center gap-3 min-w-0">
            <span class="w-11 h-11 rounded-2xl bg-[#203A3C] text-[#CDE59F] flex items-center justify-center shrink-0">
              <i data-lucide="school" class="w-5 h-5"></i>
            </span>
            <div class="min-w-0">
              <p class="font-bold text-sm text-ink truncate">${esc(d.schoolName)}</p>
              <div class="flex items-center gap-1.5 text-[11px] text-muted mt-0.5 flex-wrap tnums">
                <span class="inline-flex items-center gap-1 font-semibold ${isConnected ? 'text-emerald-700' : 'text-amber-700'}">
                  <span class="w-1.5 h-1.5 rounded-full ${isConnected ? 'bg-emerald-500' : 'bg-amber-500'}"></span>
                  ${isConnected ? 'เชื่อมชีตปกติ' : 'ยังไม่เชื่อมชีต'}
                </span>
                <span>·</span>
                <span>ปี ${esc(d.academicYear)}/${esc(d.term)}</span>
                ${stuTotal ? `<span>·</span><span>${stuTotal} คน</span>` : ''}
              </div>
            </div>
          </div>
          <i data-lucide="chevron-right" class="w-4 h-4 text-muted opacity-60 shrink-0"></i>
        </button>

        <div id="adminSystemGroups" class="space-y-4">
          ${renderGroup('ตั้งค่าภาคเรียน', termRows)}
          ${renderGroup('ซิงก์และนำเข้าข้อมูล', syncRows)}
          ${renderGroup('ดูแลระบบและสิ้นปีการศึกษา', maintRows)}
        </div>

        <p id="adminSystemEmpty" class="hidden text-center text-muted py-6 soft-card">ไม่พบเมนูที่ตรงกับคำค้นหานี้</p>
      </div>
    `;
    if (this.adminSystemSearch) this.filterAdminSystemRows(this.adminSystemSearch);
  },

  openStudentSyncSheet() {
    const sum = this.syncMeta?.summary || {};
    const syncModeLbl = this.syncMeta?.lastStudentSyncMode === 'auto' ? 'ซิงก์อัตโนมัติ' : 'ซิงก์ด้วยมือ';
    const lastAt = this.syncMeta?.lastStudentSyncIso ? formatTimestamp(this.syncMeta.lastStudentSyncIso) : (this.syncMeta?.lastStudentSyncAt ? formatTimestamp(this.syncMeta.lastStudentSyncAt) : 'ยังไม่เคยซิงก์');
    this.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="font-bold text-base text-ink truncate">รายชื่อนักเรียน (StudentData)</h3>
          <p class="text-xs text-muted">รูปถ่าย, ยาประจำตัว, น้ำหนักตัว และการจัดหอนอน</p>
        </div>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3 text-xs">
        <div class="p-3.5 rounded-2xl bg-[#F2F7FD] space-y-2 tnums">
          <div class="flex items-center justify-between">
            <span class="text-muted">ซิงก์ล่าสุด (${syncModeLbl})</span>
            <b class="text-ink">${esc(lastAt)}</b>
          </div>
          <div class="flex items-center justify-between">
            <span class="text-muted">นักเรียนทั้งหมดในระบบ</span>
            <b class="text-sm text-[#203A3C]">${sum.total || 0} คน</b>
          </div>
          <div class="grid grid-cols-4 gap-1.5 pt-1 text-center">
            ${DORMS.map(dm => `
              <div class="bg-white rounded-xl py-1.5 px-1 border border-line/60">
                <span class="inline-flex items-center gap-1 text-[10px] font-bold" style="color:${dm.main};"><span class="w-1.5 h-1.5 rounded-full" style="background:${dm.main};"></span>${dm.short}</span>
                <p class="font-bold text-xs text-ink">${sum[dm.id] || 0}</p>
              </div>
            `).join('')}
            <div class="bg-white rounded-xl py-1.5 px-1 border border-line/60"><span class="text-[10px] font-bold text-muted">ไป-กลับ</span><p class="font-bold text-xs text-ink">${sum.day || 0}</p></div>
            <div class="bg-white rounded-xl py-1.5 px-1 border border-line/60"><span class="text-[10px] font-bold text-muted">บ้าน</span><p class="font-bold text-xs text-ink">${sum.homeschool || 0}</p></div>
          </div>
        </div>
        <p class="text-muted leading-relaxed px-1">ปกติระบบซิงก์อัตโนมัติทุก 3–5 นาที กดปุ่มด้านล่างเมื่อแก้ไขชีต <code>StudentData</code> แล้วต้องการให้ขึ้นแอปทันทีค่ะ</p>
      </div>
      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb">
        <button type="button" onclick="APP.closeSheet(true);APP.saveBridgeSettingsAndSyncStudents();" ${this.syncBusy?'disabled':''} class="w-full h-11 rounded-2xl bg-[#203A3C] text-white font-bold text-sm">อัปเดตรายชื่อนักเรียนเดี๋ยวนี้</button>
      </div>
    `, false, false, false);
  },

  openInfirmarySyncSheet() {
    this.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="font-bold text-base text-ink truncate">ประวัติเรือนพยาบาล & สถิติรายเดือน</h3>
          <p class="text-xs text-muted">ใช้ซ่อมแซมกรณีข้อมูลในแอปกับชีตไม่ตรงกัน</p>
        </div>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3 overflow-y-auto flex-1 text-xs sheet-safe-pb">
        <button type="button" onclick="APP.closeSheet(true);APP.syncInfirmaryByMode('today');" ${this.syncBusy?'disabled':''} class="w-full h-11 rounded-2xl bg-[#203A3C] text-white font-bold text-sm">ดึงข้อมูลเรือนพยาบาลเฉพาะวันนี้</button>

        <div class="p-3.5 rounded-2xl bg-[#F2F7FD] space-y-2">
          <p class="font-bold text-ink">ดึงข้อมูลเจาะจงช่วงวันที่</p>
          <div class="grid grid-cols-2 gap-2">
            <input type="date" value="${this.infirmarySyncStart}" onchange="APP.infirmarySyncStart=this.value;" class="h-10 bg-white rounded-xl px-2.5 font-semibold outline-none" />
            <input type="date" value="${this.infirmarySyncEnd}" onchange="APP.infirmarySyncEnd=this.value;" class="h-10 bg-white rounded-xl px-2.5 font-semibold outline-none" />
          </div>
          <button type="button" onclick="APP.closeSheet(true);APP.syncInfirmaryByMode('range');" ${this.syncBusy?'disabled':''} class="w-full h-10 rounded-xl bg-white border border-line font-bold text-ink">ดึงเฉพาะช่วงวันที่เลือก</button>
        </div>

        <div class="p-3.5 rounded-2xl bg-[#F2F7FD] space-y-2">
          <p class="font-bold text-ink">คำนวณสรุปกราฟสถิติรายเดือนใหม่ทั้งหมด</p>
          <p class="text-muted leading-snug">กดเมื่อพบว่าตัวเลขบนกราฟไม่ตรงกับจำนวนเคสจริง (ช่วยลดโควตา Firebase Reads ได้ถึง 95%)</p>
          <button type="button" onclick="APP.closeSheet(true);APP.rebuildMonthlyStatsAction();" ${this.syncBusy?'disabled':''} class="w-full h-10 rounded-xl bg-[#E6F1F4] text-[#203A3C] font-bold">คำนวณสถิติรายเดือนใหม่</button>
        </div>

        <details class="p-3 rounded-2xl bg-amber-50/70 border border-amber-200/80 space-y-2">
          <summary class="font-bold text-amber-950 cursor-pointer">นำเข้าประวัติเรือนพยาบาลย้อนหลังทั้งหมด (เฉพาะติดตั้งครั้งแรก)</summary>
          <p class="text-amber-900/85 leading-snug pt-1">อ่านทุกแถวจากชีตมาใส่ในระบบ ใช้เฉพาะตอนติดตั้งระบบใหม่หรือหลังล้างฐานข้อมูล</p>
          <button type="button" onclick="APP.closeSheet(true);APP.syncInfirmaryByMode('all');" ${this.syncBusy?'disabled':''} class="w-full h-10 rounded-xl bg-amber-600 text-white font-bold">ยืนยันนำเข้าประวัติทั้งหมด</button>
        </details>
      </div>
    `, false, false, false);
  },

  openExcelImportLauncherSheet() {
    this.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="font-bold text-base text-ink truncate">นำเข้าประวัติเช็คชื่อ Excel (.xlsx)</h3>
          <p class="text-xs text-muted">ตรวจสอบข้อมูลผิดปกติและแกะโน้ตรายคนก่อนบันทึก</p>
        </div>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3 text-xs">
        <div class="p-3.5 rounded-2xl bg-[#F2F7FD] space-y-1.5 text-ink leading-relaxed">
          <p class="font-bold text-[#203A3C]">แท็บที่รองรับ (ครบทั้ง 5 แท็บ):</p>
          <p>• <code>เช็คชื่อรายวัน</code> · <code>ยืนยันแต่ละขั้น</code> · <code>ป้อมยาม</code> · <code>ผู้มารับ</code></p>
          <p>• <code>dormlog</code> (แกะโน้ตทั่วไป + รายการป่วยรายคน 4 ชั้น + ยุบรวมชื่อซ้ำอัตโนมัติ)</p>
        </div>
        <label class="w-full h-12 rounded-2xl bg-[#203A3C] text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] transition ${this.syncBusy?'opacity-50 pointer-events-none':''}">
          <i data-lucide="file-up" class="w-4 h-4 text-[#CDE59F]"></i>
          <span>เลือกไฟล์ Excel (.xlsx / .xls)</span>
          <input type="file" accept=".xlsx,.xls" onchange="APP.closeSheet(true);APP.handleAttendanceExcelFile(this.files[0]);this.value='';" class="hidden" />
        </label>
      </div>
      <div class="sheet-safe-pb"></div>
    `, false, false, false);
  },

  async saveHandoverResources() {
    if (this.saving) return;
    const patch = {
      studentSheetUrl: (document.getElementById('inpResStudentUrl')?.value || '').trim(),
      staffSheetUrl: (document.getElementById('inpResStaffUrl')?.value || '').trim(),
      infirmarySheetUrl: (document.getElementById('inpResInfirmaryUrl')?.value || '').trim(),
      photoDriveUrl: (document.getElementById('inpResPhotoDriveUrl')?.value || '').trim(),
      githubRepoUrl: (document.getElementById('inpResGithubUrl')?.value || '').trim(),
      handoverNote: (document.getElementById('inpResHandoverNote')?.value || '').trim()
    };
    this.saving = true;
    this.showSavingPill('กำลังบันทึกลิงก์คลังเอกสาร...');
    try {
      await FB.saveDocMerge(['config', 'main'], patch);
      if (this.settingsDraft) Object.assign(this.settingsDraft, patch);
      if (this.config) Object.assign(this.config, patch);
      await FB.logAudit('อัปเดตลิงก์คลังเอกสารสำหรับส่งมอบงานแอดมิน');
      this.toast('บันทึกลิงก์คลังเอกสารเรียบร้อยแล้วค่ะ', 'success');
      this.openBridgeAndBackupSheet();
    } catch (err) {
      this.toast(`บันทึกไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.saving = false;
      this.hideSavingPill();
    }
  },

  openBridgeAndBackupSheet() {
    const cfg = this.getCfg();
    const isConnected = Boolean((cfg.gasBridgeUrl || '').trim());
    const linkRow = (id, label, val, ph) => `
      <div>
        <div class="flex items-center justify-between gap-2 mb-1">
          <label class="text-muted font-medium">${label}</label>
          ${val ? `<a href="${esc(val)}" target="_blank" rel="noopener noreferrer" class="text-[10.5px] font-bold text-[#3F8897] inline-flex items-center gap-0.5">เปิดลิงก์ <i data-lucide="external-link" class="w-3 h-3"></i></a>` : ''}
        </div>
        <input id="${id}" type="url" value="${esc(val || '')}" placeholder="${ph}" class="w-full h-9 bg-white border border-line rounded-xl px-3 text-xs outline-none" />
      </div>
    `;

    this.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="font-bold text-base text-ink truncate">เชื่อมต่อ GAS Bridge & คลังเอกสาร</h3>
          <p class="text-xs text-muted">สะพานเชื่อมชีต, ลิงก์เอกสารส่งมอบงาน และ Backup JSON</p>
        </div>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3.5 overflow-y-auto flex-1 text-xs sheet-safe-pb">
        <div class="flex items-center justify-between gap-2 p-3 rounded-2xl bg-[#F2F7FD]">
          <span class="inline-flex items-center gap-1.5 font-bold ${isConnected ? 'text-emerald-800' : 'text-amber-800'}">
            <span class="w-2 h-2 rounded-full ${isConnected ? 'bg-emerald-500' : 'bg-amber-500'}"></span>
            ${isConnected ? 'เชื่อมต่อ Google Sheets ปกติ' : 'ยังไม่ได้ตั้งค่าลิงก์เชื่อมชีต'}
          </span>
          <button type="button" onclick="APP.testGasBridge()" ${this.syncBusy?'disabled':''} class="px-3 py-1.5 rounded-xl bg-white border border-line font-bold text-ink">ทดสอบเชื่อมต่อ</button>
        </div>

        <div class="p-3.5 rounded-2xl bg-[#F2F7FD] space-y-2.5">
          <p class="font-bold text-ink">1. ตั้งค่าสะพานเชื่อมชีต (เปลี่ยนเฉพาะตอนโอนบัญชี)</p>
          <div><label class="text-muted block mb-1">GAS Web App URL</label><input id="inpBridgeUrl" type="url" value="${esc(cfg.gasBridgeUrl || '')}" placeholder="https://script.google.com/macros/s/.../exec" class="w-full h-10 bg-white border border-line rounded-xl px-3 text-xs outline-none" /></div>
          <div><label class="text-muted block mb-1">Bridge Secret</label><input id="inpBridgeSecret" type="text" value="${esc(cfg.gasBridgeSecret || 'PLP-BRIDGE-2569')}" class="w-full h-10 bg-white border border-line rounded-xl px-3 text-xs outline-none" /></div>
          <button type="button" onclick="APP.saveBridgeConnectionOnly()" ${this.syncBusy?'disabled':''} class="w-full h-10 rounded-xl bg-[#203A3C] text-white font-bold">บันทึกลิงก์และทดสอบการเชื่อมต่อ</button>
        </div>

        <div class="p-3.5 rounded-2xl bg-[#F2F7FD] space-y-2.5">
          <div>
            <p class="font-bold text-ink">2. ลิงก์คลังเอกสารหลัก (ใช้เปิดด่วน & พิมพ์ลงคู่มือส่งมอบงาน)</p>
            <p class="text-[11px] text-muted mt-0.5">เก็บลิงก์ชีตและไดรฟ์ไว้ที่นี่ เพื่อให้แอดมินคนใหม่เปิดต่อได้ทันที</p>
          </div>
          ${linkRow('inpResStudentUrl', 'Google Sheets: StudentData (ทะเบียนนักเรียน)', cfg.studentSheetUrl, 'https://docs.google.com/spreadsheets/d/...')}
          ${linkRow('inpResStaffUrl', 'Google Sheets: StaffData (ทะเบียนบุคลากร)', cfg.staffSheetUrl, 'https://docs.google.com/spreadsheets/d/...')}
          ${linkRow('inpResInfirmaryUrl', 'Google Sheets: ชีตเรือนพยาบาล & PathogenLogs', cfg.infirmarySheetUrl, 'https://docs.google.com/spreadsheets/d/...')}
          ${linkRow('inpResPhotoDriveUrl', 'Google Drive: โฟลเดอร์รูปถ่ายนักเรียน', cfg.photoDriveUrl, 'https://drive.google.com/drive/folders/...')}
          ${linkRow('inpResGithubUrl', 'GitHub Repository (ซอร์สโค้ดหน้าเว็บ)', cfg.githubRepoUrl, 'https://github.com/username/repo')}
          <div>
            <label class="text-muted font-medium block mb-1">บันทึกช่วยจำสำหรับส่งมอบงาน (เช่น บัญชีกลางโรงเรียน)</label>
            <input id="inpResHandoverNote" type="text" value="${esc(cfg.handoverNote || '')}" placeholder="เช่น บัญชีกลาง: plp.admin@gmail.com (รหัสเก็บไว้ที่ฝ่ายบริหาร)" class="w-full h-9 bg-white border border-line rounded-xl px-3 text-xs outline-none" />
          </div>
          <button type="button" onclick="APP.saveHandoverResources()" class="w-full h-10 rounded-xl bg-[#3F8897] text-white font-bold">บันทึกลิงก์คลังเอกสาร</button>
        </div>

        <div class="p-3.5 rounded-2xl bg-[#F2F7FD] space-y-2">
          <p class="font-bold text-ink">3. สำรอง / กู้คืนการตั้งค่าและตารางเวร (.json)</p>
          <div class="grid grid-cols-2 gap-2">
            <button type="button" onclick="APP.exportConfigBackupJson()" class="h-10 rounded-xl bg-white border border-line text-ink font-bold flex items-center justify-center gap-1.5"><i data-lucide="download" class="w-3.5 h-3.5 text-[#3F8897]"></i> สำรอง (.json)</button>
            <label class="h-10 rounded-xl bg-white border border-line text-ink font-bold flex items-center justify-center gap-1.5 cursor-pointer"><i data-lucide="upload" class="w-3.5 h-3.5 text-[#3F8897]"></i> กู้คืน (.json)<input type="file" accept=".json" onchange="APP.restoreConfigBackupJson(this.files[0]);this.value='';" class="hidden" /></label>
          </div>
        </div>
      </div>
    `, false, true, false);
  },

  openDangerToolsSheet() {
    this.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="font-bold text-base text-rose-700 truncate">รีเซตข้อมูลและปิดปีการศึกษา</h3>
          <p class="text-xs text-muted">โซนงานเสี่ยง — มีขั้นตอนพิมพ์คำยืนยันก่อนดำเนินการ</p>
        </div>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-2.5 text-xs sheet-safe-pb">
        <div class="soft-card border border-rose-200/80 overflow-hidden divide-y divide-rose-100">
          <button type="button" onclick="APP.openCustomResetSheet()" class="w-full px-4 py-3.5 bg-white flex items-center justify-between gap-3 text-left active:bg-rose-50/60 transition">
            <div class="flex items-center gap-3 min-w-0">
              <span class="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0"><i data-lucide="rotate-ccw" class="w-4 h-4"></i></span>
              <div class="min-w-0">
                <p class="font-bold text-sm text-rose-700">รีเซตข้อมูลแบบคัสตอม (Custom Reset)</p>
                <p class="text-[11px] text-muted mt-0.5">เลือกวันที่ หอนอน และติ๊กเลือกล้างเฉพาะหมวดที่ต้องการ</p>
              </div>
            </div>
            <i data-lucide="chevron-right" class="w-4 h-4 text-rose-400 shrink-0"></i>
          </button>
          <button type="button" onclick="APP.openYearEndArchiveSheet()" class="w-full px-4 py-3.5 bg-white flex items-center justify-between gap-3 text-left active:bg-rose-50/60 transition">
            <div class="flex items-center gap-3 min-w-0">
              <span class="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0"><i data-lucide="archive" class="w-4 h-4"></i></span>
              <div class="min-w-0">
                <p class="font-bold text-sm text-rose-700">ปิดปีการศึกษา (Year-End Archive)</p>
                <p class="text-[11px] text-muted mt-0.5">ล้างข้อมูลรายวันปีเก่า โดยคงกราฟและชีตหลักไว้ครบ 100%</p>
              </div>
            </div>
            <i data-lucide="chevron-right" class="w-4 h-4 text-rose-400 shrink-0"></i>
          </button>
        </div>
      </div>
    `, false, false, false);
  },

  openAdminSettingSheet(sec) {
    const d = this.settingsDraft || DEFAULT_CONFIG;
    let title = '', body = '';

    if (sec === 'school') {
      title = 'โรงเรียน ภาคเรียน & ผู้ลงนาม';
      body = `
        <p class="p-3 rounded-2xl bg-[#F2F7FD] text-muted leading-relaxed">ข้อมูลนี้จะนำไปแสดงบนหัวแอป, หัวรายงาน LINE/A4, ชื่อผู้ลงนามในรายงาน Word ของพยาบาล และใช้เป็นช่วงวันตั้งต้นตอนสร้างรอบเวรทั้งเทอมค่ะ</p>
        <div><label class="text-muted block mb-1">ชื่อโรงเรียน</label><input type="text" value="${esc(d.schoolName)}" oninput="APP.updateSettingField('schoolName',this.value)" class="w-full h-10 bg-[#EBF1F6] rounded-xl px-3 text-sm outline-none" /></div>
        <div class="grid grid-cols-2 gap-2.5">
          <div><label class="text-muted block mb-1">ปีการศึกษา</label><input type="text" value="${esc(d.academicYear)}" oninput="APP.updateSettingField('academicYear',this.value)" class="w-full h-10 bg-[#EBF1F6] rounded-xl px-3 text-sm outline-none tnums" /></div>
          <div><label class="text-muted block mb-1">ภาคเรียน</label><select onchange="APP.updateSettingField('term',this.value)" class="w-full h-10 bg-[#EBF1F6] rounded-xl px-3 text-sm outline-none"><option value="1" ${d.term==='1'?'selected':''}>ภาคเรียนที่ 1</option><option value="2" ${d.term==='2'?'selected':''}>ภาคเรียนที่ 2</option></select></div>
        </div>
        <div class="grid grid-cols-2 gap-2.5">
          <div><label class="text-muted block mb-1">วันเปิดภาคเรียน (ตั้งต้นสร้างเวร)</label><input type="date" value="${esc(d.termStartDate || '')}" onchange="APP.updateSettingField('termStartDate',this.value)" class="w-full h-10 bg-[#EBF1F6] rounded-xl px-2.5 font-semibold outline-none" /></div>
          <div><label class="text-muted block mb-1">วันปิดภาคเรียน (สิ้นสุดสร้างเวร)</label><input type="date" value="${esc(d.termEndDate || '')}" onchange="APP.updateSettingField('termEndDate',this.value)" class="w-full h-10 bg-[#EBF1F6] rounded-xl px-2.5 font-semibold outline-none" /></div>
        </div>
        <div class="pt-1 border-t border-line/60 space-y-2.5">
          <p class="font-bold text-ink">ชื่อผู้บริหาร / ผู้ลงนามเอกสารรายงาน</p>
          <div><label class="text-muted block mb-1">ชื่อผู้อำนวยการโรงเรียน (ดึงอัตโนมัติในรายงาน Word)</label><input type="text" value="${esc(d.directorName || '')}" oninput="APP.updateSettingField('directorName',this.value)" placeholder="เช่น นายสมชาย ใจดี (เว้นว่างเพื่อพิมพ์เส้นประ)" class="w-full h-10 bg-[#EBF1F6] rounded-xl px-3 text-sm outline-none" /></div>
          <div><label class="text-muted block mb-1">รองผู้อำนวยการ / หัวหน้ากลุ่มงาน (ถ้ามี)</label><input type="text" value="${esc(d.deputyName || '')}" oninput="APP.updateSettingField('deputyName',this.value)" placeholder="เช่น นางสาวสมหญิง รักเรียน" class="w-full h-10 bg-[#EBF1F6] rounded-xl px-3 text-sm outline-none" /></div>
        </div>
      `;
    } else if (sec === 'times') {
      title = 'เวลาปฏิบัติงานประจำวัน';
      body = `
        <div class="p-3 rounded-2xl bg-[#F2F7FD] text-muted space-y-1">
          <p>• <b>ตัดมาสาย:</b> เด็กไป-กลับที่เข้าป้อมยามหลังเวลานี้นับเป็นมาสาย</p>
          <p>• <b>เปลี่ยนเวรอาทิตย์:</b> สลับชื่อครูเวรหอในภาพ LINE อัตโนมัติหลังเวลานี้</p>
        </div>
        <div class="grid grid-cols-1 gap-2">
          <div class="bg-[#E6F1F4] rounded-2xl p-3 flex items-center justify-between gap-2">
            <div><label class="font-bold text-ink block">ตัดรอบยอดเช้าหอนอน</label><span class="text-[10.5px] text-muted">รับเข้า–ออกหลังเวลานี้จะไม่รวมในยอดเช้า</span></div>
            <input type="time" value="${d.morningCutoffTime || '08:00'}" onchange="APP.updateSettingField('morningCutoffTime',this.value)" class="h-9 bg-white rounded-xl px-2.5 font-bold text-sm text-ink outline-none tnums shrink-0" />
          </div>
          <div class="bg-[#EDE6FA] rounded-2xl p-3 flex items-center justify-between gap-2">
            <div><label class="font-bold text-[#4A2D82] block">ตัดรอบยอดเย็น/ดึกหอนอน</label><span class="text-[10.5px] text-[#4A2D82]/80">หลังเวลานี้ (หรือหลังกดยืนยันเย็น) จะทบไปยอดเช้าพรุ่งนี้</span></div>
            <input type="time" value="${d.eveningCutoffTime || '20:00'}" onchange="APP.updateSettingField('eveningCutoffTime',this.value)" class="h-9 bg-white rounded-xl px-2.5 font-bold text-sm text-[#4A2D82] outline-none tnums shrink-0" />
          </div>
        </div>
        <div class="grid grid-cols-2 gap-2.5">
          <div class="bg-[#EBF1F6] rounded-2xl p-3"><label class="text-muted block">ตัดมาสาย</label><input type="time" value="${d.lateTime}" onchange="APP.updateSettingField('lateTime',this.value)" class="w-full font-bold text-base bg-transparent outline-none mt-1 tnums" /></div>
          <div class="bg-[#EBF1F6] rounded-2xl p-3"><label class="text-muted block">เลิกเรียนปกติ</label><input type="time" value="${d.dismissalTime}" onchange="APP.updateSettingField('dismissalTime',this.value)" class="w-full font-bold text-base bg-transparent outline-none mt-1 tnums" /></div>
          <div class="bg-[#EBF1F6] rounded-2xl p-3"><label class="text-muted block">ปิดเรือนพยาบาล</label><input type="time" value="${d.infirmaryCloseTime}" onchange="APP.updateSettingField('infirmaryCloseTime',this.value)" class="w-full font-bold text-base bg-transparent outline-none mt-1 tnums" /></div>
          <div class="bg-[#EDE6FA] rounded-2xl p-3"><label class="text-[#4A2D82] font-bold block">เปลี่ยนเวรอาทิตย์</label><input type="time" value="${d.sundayShiftTime}" onchange="APP.updateSettingField('sundayShiftTime',this.value)" class="w-full font-bold text-base text-[#4A2D82] bg-transparent outline-none mt-1 tnums" /></div>
        </div>
        <div class="bg-[#E6F1F4] rounded-2xl p-3 space-y-2">
          <div>
            <p class="font-bold text-ink">เวรประจำวันกลางวัน (วนต่อเนื่องทุกวัน)</p>
            <p class="text-[10.5px] text-muted">1 วัน = 1 ชุดเวรกลางวัน ปรับจำนวนชุดได้อิสระ (ค่าเริ่มต้น 9 ชุด)</p>
          </div>
          <div class="grid grid-cols-3 gap-2">
            <div class="bg-white rounded-xl p-2"><label class="text-[10.5px] text-muted block">เริ่มเวรเช้า</label><input type="time" value="${d.dutyStartTime || '06:30'}" onchange="APP.updateSettingField('dutyStartTime',this.value)" class="w-full font-bold text-sm text-ink bg-transparent outline-none mt-0.5 tnums" /></div>
            <div class="bg-white rounded-xl p-2"><label class="text-[10.5px] text-muted block">สิ้นสุดเวรเย็น</label><input type="time" value="${d.dutyEndTime || '18:00'}" onchange="APP.updateSettingField('dutyEndTime',this.value)" class="w-full font-bold text-sm text-ink bg-transparent outline-none mt-0.5 tnums" /></div>
            <div class="bg-white rounded-xl p-2"><label class="text-[10.5px] text-muted block">จำนวนชุด (2–15)</label><input type="number" min="2" max="15" inputmode="numeric" value="${this.getDailyDutyTeamCount()}" oninput="const n=Math.max(2,Math.min(15,parseInt(this.value,10)||9));APP.updateSettingField('dailyDutyTeamCount',n);if(APP.dailyDutyDraft)APP.dailyDutyDraft.teamCount=n;" class="w-full font-bold text-sm text-ink bg-transparent outline-none mt-0.5 tnums" /></div>
          </div>
        </div>
      `;
    } else if (sec === 'health') {
      title = 'เกณฑ์สุขภาพและเวลานอนมาตรฐาน';
      body = `
        <div class="grid grid-cols-2 gap-2.5">
          <div><label class="text-muted block mb-1">เกณฑ์มีไข้ (°C)</label><input type="number" step="0.1" inputmode="decimal" value="${d.feverThreshold}" oninput="APP.updateSettingField('feverThreshold',parseFloat(this.value)||37.5)" class="w-full h-10 bg-[#EBF1F6] rounded-xl px-3 text-sm outline-none tnums" /></div>
          <div><label class="text-muted block mb-1">หยุดกี่วันตรวจ ATK</label><input type="number" min="1" inputmode="numeric" value="${d.atkReturnDays}" oninput="APP.updateSettingField('atkReturnDays',parseInt(this.value,10)||7)" class="w-full h-10 bg-[#EBF1F6] rounded-xl px-3 text-sm outline-none tnums" /></div>
          <div><label class="text-muted block mb-1">ระบาดเมื่อพบ (คน)</label><input type="number" min="2" inputmode="numeric" value="${d.outbreakCount}" oninput="APP.updateSettingField('outbreakCount',parseInt(this.value,10)||2)" class="w-full h-10 bg-[#EBF1F6] rounded-xl px-3 text-sm outline-none tnums" /></div>
          <div><label class="text-muted block mb-1">ภายใน (วัน)</label><input type="number" min="1" inputmode="numeric" value="${d.outbreakWindowDays}" oninput="APP.updateSettingField('outbreakWindowDays',parseInt(this.value,10)||7)" class="w-full h-10 bg-[#EBF1F6] rounded-xl px-3 text-sm outline-none tnums" /></div>
          <div><label class="text-muted block mb-1">นอน–ตื่น วันเรียน</label><div class="flex gap-1"><input type="time" value="${d.weekdayBed}" onchange="APP.updateSettingField('weekdayBed',this.value)" class="flex-1 h-10 bg-[#EBF1F6] rounded-xl px-2 outline-none tnums" /><input type="time" value="${d.weekdayWake}" onchange="APP.updateSettingField('weekdayWake',this.value)" class="flex-1 h-10 bg-[#EBF1F6] rounded-xl px-2 outline-none tnums" /></div></div>
          <div><label class="text-muted block mb-1">นอน–ตื่น วันหยุด</label><div class="flex gap-1"><input type="time" value="${d.weekendBed}" onchange="APP.updateSettingField('weekendBed',this.value)" class="flex-1 h-10 bg-[#EBF1F6] rounded-xl px-2 outline-none tnums" /><input type="time" value="${d.weekendWake}" onchange="APP.updateSettingField('weekendWake',this.value)" class="flex-1 h-10 bg-[#EBF1F6] rounded-xl px-2 outline-none tnums" /></div></div>
        </div>
      `;
    } else if (sec === 'hospitals') {
      title = 'รายชื่อโรงพยาบาลปลายทาง';
      body = `
        <p class="p-2.5 rounded-2xl bg-[#F2F7FD] text-muted">หากกด <b>แก้ชื่อ</b> ระบบจะอัปเดตชื่อโรงพยาบาลในเคสเรือนพยาบาลที่ชื่อตรงกันให้อัตโนมัติค่ะ</p>
        <div class="space-y-1.5">
          ${(d.hospitals || []).map((hItem, i) => `
            <div class="flex justify-between items-center gap-2 bg-[#F2F7FD] rounded-xl px-3 py-2.5">
              <span class="truncate font-semibold text-ink">${esc(hItem)}</span>
              <div class="flex items-center gap-2 shrink-0">
                <button type="button" onclick="APP.openRenameHospitalSheet(${i})" class="text-[#3F8897] font-bold">แก้ชื่อ</button>
                <button type="button" onclick="APP.removeListItem('hospitals',${i});APP.openAdminSettingSheet('hospitals');" class="text-rose-500"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
              </div>
            </div>
          `).join('')}
        </div>
        <div class="flex gap-2"><input id="newHospInp" type="text" placeholder="เพิ่มโรงพยาบาล..." class="flex-1 h-10 bg-[#EBF1F6] rounded-xl px-3 text-sm outline-none" /><button type="button" onclick="APP.addListItem('hospitals','newHospInp');APP.openAdminSettingSheet('hospitals');" class="px-4 h-10 rounded-xl bg-[#203A3C] text-white font-bold">เพิ่ม</button></div>
      `;
    } else if (sec === 'symptoms') {
      title = `กลุ่มอาการเรือนพยาบาล (${(d.symptomsList || DEFAULT_SYMPTOMS).length} กลุ่ม)`;
      body = `
        <div class="flex flex-wrap gap-1.5 max-h-56 overflow-y-auto">
          ${(d.symptomsList || DEFAULT_SYMPTOMS).map((sym, i) => `<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#EBF1F6] font-semibold">${esc(sym)}<button type="button" onclick="APP.removeListItem('symptomsList',${i});APP.openAdminSettingSheet('symptoms');" class="text-muted hover:text-rose-600 ml-0.5">×</button></span>`).join('')}
        </div>
        <div class="flex gap-2"><input id="newSymInp" type="text" placeholder="เพิ่มกลุ่มอาการใหม่..." class="flex-1 h-10 bg-[#EBF1F6] rounded-xl px-3 text-sm outline-none" /><button type="button" onclick="APP.addListItem('symptomsList','newSymInp');APP.openAdminSettingSheet('symptoms');" class="px-4 h-10 rounded-xl bg-[#203A3C] text-white font-bold">เพิ่ม</button></div>
      `;
    } else if (sec === 'holidays') {
      title = `ปฏิทินวันหยุด (${(d.holidays || []).length} รายการ)`;
      body = `
        <div class="flex gap-2">
          <button type="button" onclick="APP.openHolidayEditSheet(-1)" class="flex-1 h-10 rounded-xl bg-[#203A3C] text-white font-bold">+ เพิ่มวันหยุด (เดี่ยว/ช่วงวัน)</button>
          <button type="button" onclick="APP.addThaiHolidaysAuto();APP.openAdminSettingSheet('holidays');" class="px-3 h-10 rounded-xl bg-[#EBF1F6] text-ink font-bold">วันหยุดราชการไทย</button>
        </div>
        <div class="space-y-1.5 max-h-64 overflow-y-auto">
          ${(d.holidays || []).map((hol, i) => `
            <div class="flex justify-between items-center gap-2 bg-[#F2F7FD] rounded-xl px-3 py-2.5">
              <div class="min-w-0">
                <p class="font-bold text-ink truncate">${esc(hol.label || 'วันหยุด')}</p>
                <p class="text-[11px] text-muted tnums">${formatThaiDate(hol.date)}${hol.endDate && hol.endDate > hol.date ? ` – ${formatThaiDate(hol.endDate)}` : ''}</p>
              </div>
              <div class="flex items-center gap-2 shrink-0">
                <button type="button" onclick="APP.openHolidayEditSheet(${i})" class="text-[#3F8897] font-bold">แก้ไข</button>
                <button type="button" onclick="APP.removeHolidayItem(${i});APP.openAdminSettingSheet('holidays');" class="text-rose-500"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
              </div>
            </div>
          `).join('') || '<p class="text-center text-muted py-4">ยังไม่ได้เพิ่มวันหยุดพิเศษ</p>'}
        </div>
      `;
    }

    this.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <h3 class="font-bold text-base text-ink">${title}</h3>
        <button type="button" onclick="APP.closeSheet(true);APP.render();" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3 overflow-y-auto flex-1 text-xs">${body}</div>
      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb">
        <button type="button" onclick="APP.saveSettings().then(ok=>{if(ok)APP.closeSheet(true);})" class="w-full h-11 rounded-2xl bg-[#203A3C] text-white font-bold text-sm">บันทึกการตั้งค่า</button>
      </div>
    `, false, false, false);
  },

  openHolidayEditSheet(idx = -1, prefillDate = '') {
    const list = this.settingsDraft?.holidays || [];
    const ex = idx >= 0 ? list[idx] : null;
    this.holDraft = {
      idx,
      mode: (ex?.endDate && ex.endDate > ex.date) ? 'range' : 'single',
      date: ex?.date || prefillDate || todayISO(),
      endDate: ex?.endDate || prefillDate || addDaysISO(todayISO(), 2),
      label: ex?.label || ''
    };
    this.renderHolidayEditSheet();
  },

  renderHolidayEditSheet() {
    const d = this.holDraft;
    this.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <h3 class="font-bold text-base text-ink">${d.idx >= 0 ? 'แก้ไขวันหยุด' : 'เพิ่มวันหยุดโรงเรียน/ราชการ'}</h3>
        <button type="button" onclick="APP.openAdminSettingSheet('holidays')" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3 text-xs">
        <div class="bg-[#EBF1F6] p-1 rounded-2xl grid grid-cols-2 gap-1">
          <button type="button" onclick="APP.holDraft.mode='single';APP.renderHolidayEditSheet();" class="py-1.5 rounded-xl transition ${d.mode==='single'?'bg-white text-ink font-bold shadow-2xs':'text-muted font-semibold'}">วันเดียว</button>
          <button type="button" onclick="APP.holDraft.mode='range';APP.renderHolidayEditSheet();" class="py-1.5 rounded-xl transition ${d.mode==='range'?'bg-white text-ink font-bold shadow-2xs':'text-muted font-semibold'}">ช่วงวัน (Interval)</button>
        </div>
        <div class="grid ${d.mode==='range'?'grid-cols-2':'grid-cols-1'} gap-2">
          <div><label class="text-muted block mb-1">${d.mode==='range'?'วันเริ่มต้น':'วันที่หยุด'}</label><input type="date" value="${esc(d.date)}" onchange="APP.holDraft.date=this.value;" class="w-full h-10 bg-[#EBF1F6] rounded-xl px-3 font-semibold outline-none" /></div>
          ${d.mode === 'range' ? `<div><label class="text-muted block mb-1">วันสิ้นสุด</label><input type="date" value="${esc(d.endDate)}" onchange="APP.holDraft.endDate=this.value;" class="w-full h-10 bg-[#EBF1F6] rounded-xl px-3 font-semibold outline-none" /></div>` : ''}
        </div>
        <div><label class="text-muted block mb-1">ชื่อวันหยุด / ช่วงปิดเทอม</label><input type="text" value="${esc(d.label)}" oninput="APP.holDraft.label=this.value;" placeholder="เช่น ปิดภาคเรียนที่ 1 / วันพ่อแห่งชาติ" class="w-full h-10 bg-[#EBF1F6] rounded-xl px-3 text-sm outline-none" /></div>
      </div>
      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb">
        <button type="button" onclick="APP.saveHolidayEdit()" class="w-full h-11 rounded-2xl bg-[#203A3C] text-white font-bold text-sm">บันทึกวันหยุด</button>
      </div>
    `, false, false, false);
  },

  saveHolidayEdit() {
    const d = this.holDraft;
    if (!d.date) return this.toast('กรุณาเลือกวันที่ค่ะ', 'error');
    if (d.mode === 'range' && (!d.endDate || d.endDate < d.date)) return this.toast('วันสิ้นสุดต้องไม่น้อยกว่าวันเริ่มต้นค่ะ', 'error');
    const list = [...(this.settingsDraft.holidays || [])];
    const rec = {
      date: d.date,
      ...(d.mode === 'range' && d.endDate > d.date ? { endDate: d.endDate } : {}),
      label: d.label.trim() || 'วันหยุดโรงเรียน'
    };
    if (d.idx >= 0) list[d.idx] = rec;
    else list.push(rec);
    list.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    this.settingsDraft.holidays = list;
    this.settingsDirty = true;
    this.saveSettings().then(ok => { if (ok) this.closeSheet(true); });
  },
/* ======================================================================
   * แท็บ 2: ตารางเวรหอ + ปฏิทินรวม
   * ====================================================================== */
  goTodayAdminCal() {
    const n = new Date();
    this.calYear = n.getFullYear();
    this.calMonth = n.getMonth();
    this.calSelectedISO = todayISO();
    this.render();
  },

  markRosterDirty() { this.rosterDirty = true; this.refreshChrome(); },

  getDormTeamKeys(dormId) {
    const rd = this.rosterDraft || createDefaultRoster();
    const obj = (rd.teams && rd.teams[dormId]) || { 'ชุด 1': [] };
    return Object.keys(obj);
  },

  addRosterTeam(dormId) {
    if (!this.rosterDraft.teams[dormId]) this.rosterDraft.teams[dormId] = {};
    const keys = Object.keys(this.rosterDraft.teams[dormId]);
    let nextNum = keys.length + 1;
    while (this.rosterDraft.teams[dormId][`ชุด ${nextNum}`]) nextNum++;
    this.rosterDraft.teams[dormId][`ชุด ${nextNum}`] = [
      { name: '', particle: 'ค่ะ' },
      { name: '', particle: 'ค่ะ' }
    ];
    this.rosterDirty = true;
    this.render();
  },

  removeRosterTeam(dormId, tKey) {
    const keys = Object.keys(this.rosterDraft.teams[dormId] || {});
    if (keys.length <= 1) return this.toast('ต้องมีอย่างน้อย 1 ชุดเวรค่ะ', 'info');
    delete this.rosterDraft.teams[dormId][tKey];
    this.rosterDirty = true;
    this.render();
  },

  addTeamMemberSlot(dormId, tKey) {
    if (!this.rosterDraft.teams[dormId][tKey]) this.rosterDraft.teams[dormId][tKey] = [];
    this.rosterDraft.teams[dormId][tKey].push({ name: '', particle: 'ค่ะ' });
    this.rosterDirty = true;
    this.render();
  },

  removeTeamMemberSlot(dormId, tKey, idx) {
    const arr = this.rosterDraft.teams[dormId][tKey];
    if (!arr || arr.length <= 1) return this.toast('ต้องมีอย่างน้อย 1 ช่องชื่อครูค่ะ', 'info');
    arr.splice(idx, 1);
    this.rosterDirty = true;
    this.render();
  },

  updateTeamMember(dormId, tKey, idx, field, val) {
    if (!this.rosterDraft.teams[dormId]) this.rosterDraft.teams[dormId] = createDefaultRoster().teams[dormId];
    this.rosterDraft.teams[dormId][tKey][idx][field] = val;
    if (field === 'name') {
      const hit = (this.staffDirectory?.staff || []).find(s => s.name === val.trim());
      if (hit && hit.particle) {
        this.rosterDraft.teams[dormId][tKey][idx].particle = hit.particle;
      }
    }
    this.markRosterDirty();
  },

  requestGenerateFullTermRoster() {
    const start = document.getElementById('genStartSun')?.value;
    const end = document.getElementById('genEndTerm')?.value;
    const first = document.getElementById('genFirstTeam')?.value;
    const weeks = parseInt(document.getElementById('genWeeks')?.value, 10) || 2;
    if (!start || !end || start >= end) return this.toast('กรุณาเลือกช่วงวันที่ให้ถูกต้องค่ะ', 'error');
    this._pendingGenRoster = { start, end, first, weeks };

    const existing = this.rosterDraft?.schedule || [];
    if (existing.length > 0) {
      this.openSheet(`
        <div class="p-5 space-y-4 sheet-safe-pb">
          <div class="flex items-start gap-3">
            <span class="w-10 h-10 rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0"><i data-lucide="alert-triangle" class="w-5 h-5"></i></span>
            <div>
              <h3 class="font-display font-bold text-base text-ink">สร้างตารางเวรใหม่ทับของเดิม?</h3>
              <p class="text-sm text-muted mt-0.5">ตอนนี้มีตารางเวรอยู่แล้ว ${existing.length} รอบ หากสร้างใหม่รายการเดิมจะถูกแทนที่นะคะ</p>
            </div>
          </div>
          <div class="flex gap-2.5">
            <button onclick="APP.closeSheet(true)" class="flex-1 h-11 rounded-2xl bg-canvas border border-line font-semibold text-sm">ยกเลิก</button>
            <button onclick="APP.closeSheet(true);APP.generateFullTermRoster();" class="flex-1 h-11 rounded-2xl bg-brand text-white font-display font-bold text-sm">ยืนยันสร้างใหม่</button>
          </div>
        </div>
      `, false, false, false);
    } else {
      this.closeSheet(true);
      this.generateFullTermRoster();
    }
  },

  generateFullTermRoster() {
    const p = this._pendingGenRoster || {};
    const start = p.start || document.getElementById('genStartSun')?.value;
    const end = p.end || document.getElementById('genEndTerm')?.value;
    const first = p.first || document.getElementById('genFirstTeam')?.value;
    const weeks = p.weeks || parseInt(document.getElementById('genWeeks')?.value, 10) || 2;
    if (!start || !end || start >= end) return this.toast('กรุณาเลือกช่วงวันที่ให้ถูกต้องค่ะ', 'error');
    const seq = this.getDormTeamKeys(this.rosterDormId);
    let idx = Math.max(0, seq.indexOf(first)), cur = start, rows = [], cnt = 1;
    while (cur < end && cnt <= 24) {
      const nxt = addDaysISO(cur, weeks * 7);
      rows.push({ id: `r_${cnt}_${Date.now()}`, start: cur, end: nxt, teamNo: seq[idx % seq.length] });
      cur = nxt; idx++; cnt++;
    }
    this.rosterDraft.schedule = rows;
    this.rosterDirty = true;
    this._pendingGenRoster = null;
    this.toast(`สร้างตารางเวร ${rows.length} รอบ (วน ${seq.length} ชุด) แล้ว กดปุ่มบันทึกด้านล่างค่ะ`, 'info');
    this.render();
  },

  addOneRosterRow() {
    const list = this.rosterDraft.schedule;
    const last = list[list.length - 1];
    const seq = this.getDormTeamKeys(this.rosterDormId);
    const nextTeam = last ? seq[(seq.indexOf(last.teamNo) + 1) % seq.length] : seq[0];
    const start = last ? last.end : todayISO();
    list.push({ id: `rm_${Date.now()}`, start, end: addDaysISO(start, 14), teamNo: nextTeam });
    this.rosterDirty = true;
    this.render();
  },

  removeRosterRow(idx) {
    this.rosterDraft.schedule.splice(idx, 1);
    this.rosterDirty = true;
    this.render();
  },

  openSubDormSheet() {
    const today = todayISO();
    const activeUsers = (this.staffList || []).filter(u => u.active !== false);
    this.subDormFormDraft = {
      subEmail: activeUsers[0]?.id || '',
      dormId: this.rosterDormId || 'chai1',
      startDate: today,
      endDate: addDaysISO(today, 1),
      replacingName: '',
      note: ''
    };
    this.renderSubDormSheet();
  },

  renderSubDormSheet() {
    const d = this.subDormFormDraft;
    const activeUsers = (this.staffList || []).filter(u => u.active !== false);
    this.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
        <div>
          <h3 class="font-display font-bold text-base text-ink">มอบหมายครูนอนหอแทน</h3>
          <p class="text-xs text-muted">เปิดสิทธิ์หอนอนนั้นให้ชั่วคราว และหมดอายุอัตโนมัติเมื่อพ้นวันสิ้นสุด</p>
        </div>
        <button onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3 overflow-y-auto flex-1 text-xs">
        <div>
          <label class="font-semibold text-ink block mb-1">ครูที่มาปฏิบัติหน้าที่แทน (ต้องมีบัญชีอีเมลในระบบ)</label>
          <select onchange="APP.subDormFormDraft.subEmail=this.value;" class="w-full h-11 bg-canvas border border-line rounded-2xl px-3 text-sm outline-none">
            ${activeUsers.map(u => `<option value="${esc(u.id)}" ${d.subEmail===u.id?'selected':''}>${esc(u.name || u.id)} (${esc(u.id)})</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="font-semibold text-ink block mb-1">หอนอนที่มาอยู่แทน</label>
          <select onchange="APP.subDormFormDraft.dormId=this.value;" class="w-full h-11 bg-canvas border border-line rounded-2xl px-3 text-sm outline-none">
            ${DORMS.map(dm => `<option value="${dm.id}" ${d.dormId===dm.id?'selected':''}>หอ${dm.full}</option>`).join('')}
          </select>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <div><label class="text-muted block mb-1">ตั้งแต่วันที่</label><input type="date" value="${d.startDate}" onchange="APP.subDormFormDraft.startDate=this.value;" class="w-full h-10 bg-canvas border border-line rounded-xl px-2 outline-none" /></div>
          <div><label class="text-muted block mb-1">ถึงวันที่</label><input type="date" value="${d.endDate}" onchange="APP.subDormFormDraft.endDate=this.value;" class="w-full h-10 bg-canvas border border-line rounded-xl px-2 outline-none" /></div>
        </div>
        <div>
          <label class="text-muted block mb-1">แทนครูท่านใด (จะแสดงในภาพรายงาน LINE)</label>
          <input type="text" list="staffNameDatalist" value="${esc(d.replacingName)}" oninput="APP.subDormFormDraft.replacingName=this.value;" placeholder="พิมพ์หรือเลือกชื่อครูที่ขอให้แทน..." class="w-full h-11 bg-canvas border border-line rounded-2xl px-3 text-sm outline-none" />
        </div>
      </div>
      <div class="p-4 bg-white border-t border-line shrink-0 sheet-safe-pb">
        <button onclick="APP.confirmSubDorm()" class="w-full h-12 rounded-2xl bg-purple-700 text-white font-display font-bold text-sm">ยืนยันมอบหมายครูนอนหอแทน</button>
      </div>
    `, false, false, false);
  },

  async confirmSubDorm() {
    if (this.saving) return;
    const d = this.subDormFormDraft;
    if (!d.subEmail || !d.startDate || !d.endDate || d.startDate > d.endDate) {
      return this.toast('กรุณาเลือกครูและช่วงวันที่ให้ถูกต้องค่ะ', 'error');
    }
    const u = this.staffList.find(x => x.id === d.subEmail);
    const subName = u?.name || d.subEmail;
    const subId = `sub_${Date.now()}`;
    const startDt = new Date(d.startDate + 'T00:00:00');
    const endDt = new Date(d.endDate + 'T23:59:59');

    this.saving = true;
    this.showSavingPill('กำลังเปิดสิทธิ์นอนหอแทน...');
    try {
      await FB.saveDocMerge(['users', d.subEmail], {
        subDorm: {
          id: subId,
          active: true,
          dormId: d.dormId,
          startDate: d.startDate,
          endDate: d.endDate,
          startTs: FB.Timestamp.fromDate(startDt),
          endTs: FB.Timestamp.fromDate(endDt),
          replacingName: d.replacingName.trim()
        }
      });
      const nextSubs = [
        ...(this.rosterDraft?.substitutions || []).filter(s => s.subEmail !== d.subEmail || s.dormId !== d.dormId),
        { id: subId, subEmail: d.subEmail, subName, dormId: d.dormId, startDate: d.startDate, endDate: d.endDate, replacingName: d.replacingName.trim(), active: true }
      ];
      this.rosterDraft.substitutions = nextSubs;
      await FB.saveDocMerge(['config', 'roster'], { substitutions: nextSubs });
      await FB.logAudit(`มอบหมายครูนอนหอแทน: ${subName} อยู่หอ${getDorm(d.dormId).short} (${formatThaiDate(d.startDate)}–${formatThaiDate(d.endDate)})`);
      this.closeSheet(true);
      this.toast(`เปิดสิทธิ์นอนหอแทนให้ ${subName} เรียบร้อยแล้วค่ะ`, 'success');
    } catch (err) {
      this.toast(`เปิดสิทธิ์ไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.saving = false;
      this.hideSavingPill();
    }
  },

  async revokeSubDorm(subId) {
    const target = (this.rosterDraft?.substitutions || []).find(s => s.id === subId);
    const nextSubs = (this.rosterDraft?.substitutions || []).filter(s => s.id !== subId);
    this.rosterDraft.substitutions = nextSubs;
    if (target?.subEmail) {
      await FB.saveDocMerge(['users', target.subEmail], { subDorm: { active: false, dormId: '' } });
    }
    await FB.saveDocMerge(['config', 'roster'], { substitutions: nextSubs });
    await FB.logAudit(`ยกเลิกสิทธิ์นอนหอแทน: ${target?.subName || subId}`);
    this.toast('ยกเลิกสิทธิ์นอนหอแทนแล้วค่ะ', 'info');
  },

  async saveRoster() {
    if (this.saving) return;
    this.saving = true;
    this.showSavingPill('กำลังบันทึกตารางเวร...');
    try {
      await FB.saveDocMerge(['config', 'roster'], this.rosterDraft);
      await FB.logAudit(`บันทึกตารางเวรหอนอน (${this.rosterDraft.schedule.length} รอบ)`);
      this.rosterDirty = false;
      this.toast('บันทึกตารางเวรเรียบร้อยแล้วค่ะ', 'success');
      this.render();
    } catch (err) {
      this.toast(`ไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.saving = false;
      this.hideSavingPill();
    }
  },

  openAdminRosterOverflowSheet() {
    this.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <h3 class="font-bold text-base text-ink">เครื่องมือจัดการตารางเวร</h3>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 text-xs sheet-safe-pb">
        <div class="soft-card border border-line/70 overflow-hidden divide-y divide-line/60">
          ${this.renderAdminSystemRow({ icon: 'calendar-plus', title: 'สร้างรอบเวรทั้งภาคเรียน', sub: 'คำนวณรอบขึ้น–ลงเวรอัตโนมัติตลอดเทอม', onClick: "APP.openAdminRosterToolsSheet('generate')" })}
          ${this.renderAdminSystemRow({ icon: 'clock', title: 'ทดสอบวันอาทิตย์เปลี่ยนเวร', sub: 'จำลองเวลาก่อน–หลังตัดรอบรับเข้าส่งออก', onClick: "APP.openAdminRosterToolsSheet('simulate')" })}
          ${this.renderAdminSystemRow({ icon: 'bed-double', title: 'มอบหมายครูนอนหอแทน', sub: 'เปิดสิทธิ์หอนอนชั่วคราว หมดอายุอัตโนมัติ', onClick: 'APP.openSubDormSheet()' })}
        </div>
      </div>
    `, false, false, false);
  },

  renderAdminRoster(root) {
    const rd = this.rosterDraft || createDefaultRoster();
    const today = todayISO();
    const nextShift = (rd.schedule || []).find(sc => sc.start >= today && sc.start <= addDaysISO(today, 3));
    const expiringSub = (rd.substitutions || []).find(s => s.active !== false && s.endDate >= today && s.endDate <= addDaysISO(today, 2));
    const sub = (this.rosterSubTab === 'manage' || this.rosterSubTab === 'dorm') ? 'manage' : (this.rosterSubTab === 'daily9' ? 'daily9' : 'calendar');

    root.innerHTML = `
      <div class="space-y-3.5 text-xs">
        ${(nextShift || expiringSub) ? `
          <section class="soft-card p-3 bg-amber-50/90 border border-amber-200/70 text-amber-950 space-y-1">
            ${nextShift ? `<p class="font-bold">แจ้งเตือนล่วงหน้า: เปลี่ยนเวรเป็น ${esc(nextShift.teamNo)} วันที่ ${formatThaiDate(nextShift.start)}</p>` : ''}
            ${expiringSub ? `<p class="font-semibold">สิทธิ์นอนหอแทน ${esc(expiringSub.subName)} จะหมดอายุ ${formatThaiDate(expiringSub.endDate)}</p>` : ''}
          </section>
        ` : ''}

        <div class="flex items-center gap-2">
          <div class="flex-1 bg-[#EBF1F6] p-1 rounded-2xl grid grid-cols-3 gap-1">
            <button type="button" onclick="APP.rosterSubTab='calendar';APP.render();" class="py-2 rounded-xl transition ${sub==='calendar'?'bg-white text-ink font-bold shadow-2xs':'text-muted font-semibold'}">ปฏิทิน</button>
            <button type="button" onclick="APP.rosterSubTab='manage';APP.render();" class="py-2 rounded-xl transition ${sub==='manage'?'bg-white text-ink font-bold shadow-2xs':'text-muted font-semibold'}">เวรหอนอน</button>
            <button type="button" onclick="APP.rosterSubTab='daily9';APP.render();" class="py-2 rounded-xl transition ${sub==='daily9'?'bg-white text-ink font-bold shadow-2xs':'text-muted font-semibold'}">เวร ${this.getDailyDutyTeamCount()} ชุด</button>
          </div>
          <button type="button" onclick="APP.openAdminRosterOverflowSheet()" class="w-10 h-10 rounded-2xl bg-white text-ink flex items-center justify-center shrink-0 active:scale-95 transition" title="เครื่องมือตารางเวร">
            <i data-lucide="more-horizontal" class="w-4 h-4"></i>
          </button>
        </div>

        <div id="adminRosterMount"></div>
      </div>
    `;
    const mnt = document.getElementById('adminRosterMount');
    if (sub === 'calendar') this.renderAdminCalendarView(mnt);
    else if (sub === 'daily9') this.renderAdminDailyDutyInline(mnt);
    else this.renderAdminRosterManage(mnt);
  },

  ensureDailyDutyDraftReady() {
    const cnt = this.getDailyDutyTeamCount();
    if (!this.dailyDutyDraft) {
      const base = this.rosterDraft?.dailyDuty || this.roster?.dailyDuty || createDefaultDailyDutyRoster();
      this.dailyDutyDraft = JSON.parse(JSON.stringify(base));
    }
    this.dailyDutyDraft.teamCount = cnt;
    if (!this.dailyDutyDraft.teams) this.dailyDutyDraft.teams = createDefaultDailyDutyRoster().teams;
    if (!this.dailyDutyDraft.overrides) this.dailyDutyDraft.overrides = {};
    for (let i = 1; i <= cnt; i++) {
      if (!Array.isArray(this.dailyDutyDraft.teams[String(i)]) || !this.dailyDutyDraft.teams[String(i)].length) {
        this.dailyDutyDraft.teams[String(i)] = [{ name: '', particle: 'ค่ะ' }];
      }
    }
    if (Number(this.dailyDutyEditTab) > cnt) this.dailyDutyEditTab = '1';
    return this.dailyDutyDraft;
  },

  renderAdminDailyDutyInline(root) {
    const d = this.ensureDailyDutyDraftReady();
    const teamNums = this.getDailyDutyTeamRange();
    const cnt = teamNums.length;
    const tStr = String(this.dailyDutyEditTab || '1');
    const members = d.teams[tStr] || [];
    const previewToday = this.resolveDailyDutyPreview(d, todayISO(), nowHHMM());
    const overrides = Object.entries(d.overrides || {}).sort((a, b) => a[0].localeCompare(b[0]));

    root.innerHTML = `
      <div class="space-y-3.5 text-xs">
        <section class="soft-card p-4 space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <div>
              <p class="font-bold text-sm text-ink tnums">วงรอบเวรประจำวัน ${cnt} ชุด (วน 1→${cnt})</p>
              <p class="text-[11px] text-muted tnums">กลางวัน ${esc(previewToday.startTime)}–${esc(previewToday.endTime)} น. ต่อเนื่องไม่เว้นวันหยุด</p>
            </div>
            <span class="px-2.5 py-1 rounded-full bg-[#E6F1F4] text-[#203A3C] font-bold text-[11px] shrink-0 tnums">วันนี้ ${esc(previewToday.teamLabel)}</span>
          </div>
          <div class="grid grid-cols-3 gap-2 pt-1">
            <div>
              <label class="text-[11px] text-muted block mb-1">วันที่ตั้งต้น</label>
              <input type="date" value="${esc(d.anchorDate)}" onchange="APP.dailyDutyDraft.anchorDate=this.value;APP.render();" class="w-full h-10 bg-[#F2F7FD] rounded-xl px-2 font-bold outline-none" />
            </div>
            <div>
              <label class="text-[11px] text-muted block mb-1">ชุดของวันนั้น</label>
              <select onchange="APP.dailyDutyDraft.anchorTeam=parseInt(this.value,10)||1;APP.render();" class="w-full h-10 bg-[#F2F7FD] rounded-xl px-2 font-bold outline-none">
                ${teamNums.map(n => `<option value="${n}" ${Number(d.anchorTeam)===n?'selected':''}>ชุดที่ ${n}</option>`).join('')}
              </select>
            </div>
            <div>
              <label class="text-[11px] text-muted block mb-1">จำนวนชุด (2–15)</label>
              <input type="number" min="2" max="15" inputmode="numeric" value="${cnt}" onchange="const n=Math.max(2,Math.min(15,parseInt(this.value,10)||9));APP.dailyDutyDraft.teamCount=n;if(APP.settingsDraft)APP.settingsDraft.dailyDutyTeamCount=n;APP.render();" class="w-full h-10 bg-[#F2F7FD] rounded-xl px-2.5 font-bold text-center outline-none tnums" />
            </div>
          </div>
        </section>

        <section class="soft-card p-4 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <p class="font-bold text-sm text-ink">รายชื่อครูเวรแต่ละชุด</p>
            <button type="button" onclick="APP.dailyDutyDraft.teams['${tStr}'].push({name:'',particle:'ค่ะ'});APP.render();" class="px-3 py-1 rounded-full bg-[#E6F1F4] text-[#203A3C] font-bold text-[11px]">+ เพิ่มคน</button>
          </div>
          <div class="flex flex-wrap gap-1.5">
            ${teamNums.map(n => {
              const on = String(n) === tStr;
              const memCnt = (d.teams[String(n)] || []).filter(m => m.name?.trim()).length;
              return `<button type="button" onclick="APP.dailyDutyEditTab='${n}';APP.render();" class="min-w-[40px] flex-1 py-1.5 px-1 rounded-xl text-center transition ${on ? 'bg-[#203A3C] text-white font-bold' : 'bg-[#EBF1F6] text-ink font-semibold'}"><span class="block text-xs tnums">${n}</span><span class="block text-[9.5px] opacity-75 tnums">${memCnt}</span></button>`;
            }).join('')}
          </div>
          <div class="p-3 rounded-2xl bg-[#F2F7FD] space-y-2">
            <p class="font-bold text-ink">สมาชิกชุดที่ ${tStr}</p>
            ${members.map((m, idx) => `
              <div class="flex gap-1.5">
                <input type="text" list="staffNameDatalist" value="${esc(m.name)}" oninput="APP.updateDailyDutyMember('${tStr}',${idx},'name',this.value)" placeholder="ชื่อครูคนที่ ${idx + 1}" class="flex-1 h-9 bg-white rounded-xl px-2.5 text-sm outline-none" />
                <select onchange="APP.updateDailyDutyMember('${tStr}',${idx},'particle',this.value)" class="h-9 bg-white rounded-xl px-2 font-semibold outline-none"><option value="ค่ะ" ${m.particle==='ค่ะ'?'selected':''}>ค่ะ</option><option value="ครับ" ${m.particle==='ครับ'?'selected':''}>ครับ</option></select>
                ${members.length > 1 ? `<button type="button" onclick="APP.dailyDutyDraft.teams['${tStr}'].splice(${idx},1);APP.render();" class="w-8 h-9 rounded-xl bg-white text-muted hover:text-rose-600 flex items-center justify-center">×</button>` : ''}
              </div>
            `).join('')}
          </div>
        </section>

        <section class="soft-card p-4 space-y-2.5">
          <p class="font-bold text-sm text-ink">สลับชุดเวรเฉพาะวัน (กรณีพิเศษ)</p>
          <div class="flex gap-1.5">
            <input id="ddInlineOverrideDate" type="date" value="${todayISO()}" class="flex-1 h-9 bg-[#F2F7FD] rounded-xl px-2 font-semibold outline-none" />
            <select id="ddInlineOverrideTeam" class="h-9 bg-[#F2F7FD] rounded-xl px-2 font-bold outline-none">${teamNums.map(n => `<option value="${n}">ชุด ${n}</option>`).join('')}</select>
            <button type="button" onclick="const dt=document.getElementById('ddInlineOverrideDate')?.value;const tm=parseInt(document.getElementById('ddInlineOverrideTeam')?.value,10);if(dt&&!isNaN(tm)){APP.dailyDutyDraft.overrides[dt]=tm;APP.render();}" class="px-3 h-9 rounded-xl bg-[#E6F1F4] text-[#203A3C] font-bold">เพิ่ม</button>
          </div>
          ${overrides.length ? `
            <div class="divide-y divide-line/60 rounded-2xl bg-[#F2F7FD] overflow-hidden">
              ${overrides.map(([dt, tm]) => `
                <div class="flex items-center justify-between px-3 py-2.5">
                  <span class="font-semibold text-ink tnums">${formatThaiDate(dt)} → <b>ชุดที่ ${tm}</b></span>
                  <button type="button" onclick="delete APP.dailyDutyDraft.overrides['${dt}'];APP.render();" class="text-rose-600 font-bold">ลบ</button>
                </div>
              `).join('')}
            </div>
          ` : '<p class="text-[11px] text-muted">ยังไม่มีรายการสลับชุดเฉพาะวัน</p>'}
        </section>

        <button type="button" onclick="APP.saveDailyDutyRoster(this)" class="w-full h-11 rounded-2xl bg-[#203A3C] text-white font-bold text-sm active:scale-[0.98] transition">บันทึกเวรประจำวัน ${cnt} ชุด</button>
      </div>
    `;
  },

  renderAdminCalendarView(root) {
    const rd = this.rosterDraft || createDefaultRoster();
    const holidays = this.settingsDraft?.holidays || this.getCfg().holidays || [];
    const y = this.calYear, m = this.calMonth;
    const firstDay = new Date(y, m, 1).getDay();
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const today = todayISO();
    const sel = this.calSelectedISO || today;

    const getEventsForISO = (iso) => {
      const hols = holidays.filter(h => (h.endDate && h.endDate >= h.date) ? (iso >= h.date && iso <= h.endDate) : h.date === iso);
      const shifts = (rd.schedule || []).filter(sc => sc.start === iso);
      const subs = (rd.substitutions || []).filter(s => s.active !== false && iso >= s.startDate && iso <= s.endDate);
      return { hols, shifts, subs };
    };

    const cells = [];
    for (let i = 0; i < firstDay; i++) cells.push('<div></div>');
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const ev = getEventsForISO(iso);
      const isSel = iso === sel;
      const isToday = iso === today;
      cells.push(`
        <button type="button" onclick="APP.calSelectedISO='${iso}';APP.render();" class="py-1.5 rounded-2xl flex flex-col items-center gap-0.5 transition ${isSel ? 'bg-[#203A3C] text-white font-bold' : isToday ? 'bg-[#E6F1F4] text-ink font-bold' : 'hover:bg-[#F2F7FD] text-ink'}">
          <span class="text-xs tnums">${d}</span>
          <span class="flex items-center gap-0.5 h-1.5">
            ${ev.hols.length ? '<span class="w-1.5 h-1.5 rounded-full bg-rose-500"></span>' : ''}
            ${ev.shifts.length ? '<span class="w-1.5 h-1.5 rounded-full bg-amber-500"></span>' : ''}
            ${ev.subs.length ? '<span class="w-1.5 h-1.5 rounded-full bg-purple-500"></span>' : ''}
          </span>
        </button>
      `);
    }

    const selEv = getEventsForISO(sel);
    const navMonth = (delta) => {
      const dt = new Date(y, m + delta, 1);
      return `APP.calYear=${dt.getFullYear()};APP.calMonth=${dt.getMonth()};APP.render();`;
    };

    root.innerHTML = `
      <div class="space-y-3 text-xs">
        <section class="soft-card p-4 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <button type="button" onclick="${navMonth(-1)}" class="w-8 h-8 rounded-xl bg-[#EBF1F6] text-ink flex items-center justify-center"><i data-lucide="chevron-left" class="w-4 h-4"></i></button>
            <div class="text-center">
              <p class="font-bold text-sm text-ink tnums">${THAI_MONTHS_FULL[m]} ${y + 543}</p>
              <button type="button" onclick="APP.goTodayAdminCal()" class="text-[11px] font-semibold text-[#3F8897]">กลับวันนี้</button>
            </div>
            <button type="button" onclick="${navMonth(1)}" class="w-8 h-8 rounded-xl bg-[#EBF1F6] text-ink flex items-center justify-center"><i data-lucide="chevron-right" class="w-4 h-4"></i></button>
          </div>
          <div class="grid grid-cols-7 gap-1 text-center text-[10.5px] font-bold text-muted">
            ${THAI_WEEKDAYS_SHORT.map((wd, idx) => `<div class="${idx===0?'text-rose-600':''}">${wd}</div>`).join('')}
          </div>
          <div class="grid grid-cols-7 gap-1">${cells.join('')}</div>
          <div class="flex items-center justify-center gap-3 pt-1 text-[10.5px] text-muted border-t border-line/60">
            <span class="flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-rose-500"></span>วันหยุด</span>
            <span class="flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-amber-500"></span>วันเปลี่ยนเวร</span>
            <span class="flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-purple-500"></span>นอนหอแทน</span>
          </div>
        </section>

        <section class="soft-card p-4 space-y-2">
          <div class="flex items-center justify-between gap-2">
            <p class="font-bold text-sm text-ink tnums">${formatThaiDate(sel, true)}</p>
            <button type="button" onclick="APP.openHolidayEditSheet(-1,'${sel}')" class="px-2.5 py-1 rounded-full bg-[#EBF1F6] text-ink font-semibold text-[11px]">+ วันหยุดวันนี้</button>
          </div>
          ${selEv.hols.map(h => `<p class="p-2.5 rounded-xl bg-rose-50 text-rose-900 font-semibold">วันหยุด: ${esc(h.label || 'วันหยุดโรงเรียน')}</p>`).join('')}
          ${selEv.shifts.map(sc => `<p class="p-2.5 rounded-xl bg-amber-50 text-amber-950 font-semibold">วันเปลี่ยนเวร: ขึ้นเวร ${esc(sc.teamNo)} (${formatThaiDate(sc.start)} – ${formatThaiDate(sc.end)})</p>`).join('')}
          ${selEv.subs.map(s => `<p class="p-2.5 rounded-xl bg-purple-50 text-purple-950 font-semibold">นอนหอแทน: ${esc(s.subName)} → หอ${getDorm(s.dormId).short}</p>`).join('')}
          ${(!selEv.hols.length && !selEv.shifts.length && !selEv.subs.length) ? '<p class="text-muted text-center py-2">ไม่มีรายการพิเศษในวันนี้</p>' : ''}
        </section>
      </div>
    `;
  },

  openAdminRosterToolsSheet(mode = 'generate') {
    const rd = this.rosterDraft || createDefaultRoster();
    const dm = getDorm(this.rosterDormId);
    const dormTeams = (rd.teams && rd.teams[dm.id]) || createDefaultRoster().teams[dm.id];
    const teamKeys = Object.keys(dormTeams);
    const cut = (this.settingsDraft?.sundayShiftTime) || '17:00';
    const isGen = mode === 'generate';

    this.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <h3 class="plp-t-section text-ink">${isGen ? `สร้างรอบเวรทั้งภาคเรียน (วน ${teamKeys.length} ชุด)` : 'ทดสอบวันอาทิตย์เปลี่ยนเวร'}</h3>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3 text-xs sheet-safe-pb">
        ${isGen ? `
          <p class="text-muted leading-relaxed">ขึ้นเวร<b>อาทิตย์เย็น</b> ลงเวร<b>อาทิตย์เช้า</b> (ตัดรอบเปลี่ยนเวร <span class="tnums">${esc(cut)}</span> น.)</p>
          <div class="grid grid-cols-2 gap-2">
            <div class="plp-field"><label class="plp-label">อาทิตย์แรก</label><input id="genStartSun" type="date" value="${esc(this.settingsDraft?.termStartDate || this.getCfg().termStartDate || todayISO())}" class="plp-input !min-h-[40px]" /></div>
            <div class="plp-field"><label class="plp-label">สิ้นสุดเทอม</label><input id="genEndTerm" type="date" value="${esc(this.settingsDraft?.termEndDate || this.getCfg().termEndDate || addDaysISO(todayISO(), 120))}" class="plp-input !min-h-[40px]" /></div>
            <div class="plp-field"><label class="plp-label">ชุดเริ่มต้น</label><select id="genFirstTeam" class="plp-select !min-h-[40px]">${teamKeys.map(k => `<option value="${esc(k)}">${esc(k)}</option>`).join('')}</select></div>
            <div class="plp-field"><label class="plp-label">สัปดาห์/รอบ</label><input id="genWeeks" type="number" min="1" max="4" inputmode="numeric" value="2" class="plp-input !min-h-[40px] tnums" /></div>
          </div>
          <button type="button" onclick="APP.requestGenerateFullTermRoster()" class="plp-btn plp-btn-primary w-full">สร้างตารางเวรทั้งภาคเรียน</button>
        ` : `
          <div class="flex items-center justify-between gap-2">
            <p class="text-muted">จำลองเวลาวันอาทิตย์เพื่อตรวจสิทธิ์รับเข้า–ส่งออก</p>
            <span class="plp-badge plp-badge-neutral tnums shrink-0">ตัด ${esc(cut)} น.</span>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <button id="simBtnBefore" type="button" onclick="APP.setSimSundayClockSheet('15:30')" class="h-10 rounded-2xl font-bold transition"></button>
            <button id="simBtnAfter" type="button" onclick="APP.setSimSundayClockSheet('17:30')" class="h-10 rounded-2xl font-bold transition"></button>
          </div>
          <div id="simSundayResultBox" class="p-3.5 rounded-2xl bg-[#F2F7FD] text-ink leading-relaxed"></div>
        `}
      </div>
    `, false, false, false);

    if (!isGen) this.setSimSundayClockSheet(this.simSundayClock || '15:30');
  },

  setSimSundayClockSheet(hhmm) {
    this.simSundayClock = hhmm;
    const cut = (this.settingsDraft?.sundayShiftTime) || '17:00';
    const isAfterCut = hhmm >= cut;
    const b1 = document.getElementById('simBtnBefore');
    const b2 = document.getElementById('simBtnAfter');
    const box = document.getElementById('simSundayResultBox');
    if (b1) {
      b1.textContent = 'เวลา 15:30 น.';
      b1.className = `h-10 rounded-2xl font-bold transition ${!isAfterCut ? 'bg-amber-600 text-white' : 'bg-[#EBF1F6] text-ink'}`;
    }
    if (b2) {
      b2.textContent = 'เวลา 17:30 น.';
      b2.className = `h-10 rounded-2xl font-bold transition ${isAfterCut ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}`;
    }
    if (box) {
      box.innerHTML = `เวลา <b class="tnums">${esc(hhmm)} น.</b> งานรับเข้า–ส่งออกเป็นสิทธิ์ของ <b class="${isAfterCut ? 'text-indigo-700' : 'text-amber-700'}">${isAfterCut ? 'ชุดขึ้นเวรใหม่' : 'ชุดลงเวรเดิม'}</b>`;
    }
  },

  dailyDutyEditTab: '1',
  dailyDutyDraft: null,

  openDailyDutyRosterSheet() {
    const base = this.rosterDraft?.dailyDuty || this.roster?.dailyDuty || createDefaultDailyDutyRoster();
    this.dailyDutyDraft = JSON.parse(JSON.stringify(base));
    if (!this.dailyDutyDraft.teams) this.dailyDutyDraft.teams = createDefaultDailyDutyRoster().teams;
    if (!this.dailyDutyDraft.overrides) this.dailyDutyDraft.overrides = {};
    for (let i = 1; i <= 9; i++) {
      if (!Array.isArray(this.dailyDutyDraft.teams[String(i)]) || !this.dailyDutyDraft.teams[String(i)].length) {
        this.dailyDutyDraft.teams[String(i)] = [{ name: '', particle: 'ค่ะ' }];
      }
    }
    this.renderDailyDutyRosterSheet();
  },

  addDailyDutyMember(tStr) {
    this.dailyDutyDraft.teams[tStr].push({ name: '', particle: 'ค่ะ' });
    this.sheetDirty = true;
    this.renderDailyDutyRosterSheet();
  },

  removeDailyDutyMember(tStr, idx) {
    const arr = this.dailyDutyDraft.teams[tStr];
    if (!arr || arr.length <= 1) return this.toast('ต้องมีอย่างน้อย 1 ช่องชื่อครูค่ะ', 'info');
    arr.splice(idx, 1);
    this.sheetDirty = true;
    this.renderDailyDutyRosterSheet();
  },

  updateDailyDutyMember(tStr, idx, field, val) {
    this.dailyDutyDraft.teams[tStr][idx][field] = val;
    if (field === 'name') {
      const hit = (this.staffDirectory?.staff || []).find(s => s.name === val.trim());
      if (hit?.particle) this.dailyDutyDraft.teams[tStr][idx].particle = hit.particle;
    }
    this.sheetDirty = true;
  },

  addDailyDutyOverride() {
    const dt = document.getElementById('ddOverrideDate')?.value;
    const tm = parseInt(document.getElementById('ddOverrideTeam')?.value, 10);
    if (!dt || isNaN(tm)) return this.toast('กรุณาเลือกวันที่และชุดเวรค่ะ', 'error');
    this.dailyDutyDraft.overrides[dt] = tm;
    this.sheetDirty = true;
    this.renderDailyDutyRosterSheet();
  },

  removeDailyDutyOverride(dt) {
    delete this.dailyDutyDraft.overrides[dt];
    this.sheetDirty = true;
    this.renderDailyDutyRosterSheet();
  },

  renderDailyDutyRosterSheet() {
    const d = this.dailyDutyDraft;
    const tStr = String(this.dailyDutyEditTab || '1');
    const members = d.teams[tStr] || [];
    const previewToday = resolveDailyDutyTeam({ dailyDuty: d }, todayISO(), nowHHMM(), this.getCfg());
    const overrides = Object.entries(d.overrides || {}).sort((a, b) => a[0].localeCompare(b[0]));

    this.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="plp-t-section text-ink truncate">เวรประจำวัน 9 ชุด (แบบ A)</h3>
          <p class="text-xs text-muted tnums">วน 1→9 ต่อเนื่องทุกวัน · ${esc(previewToday.startTime)}–${esc(previewToday.endTime)} น.</p>
        </div>
        <button type="button" onclick="APP.requestCloseSheet()" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>

      <div class="p-4 space-y-4 overflow-y-auto flex-1 text-xs">
        <div class="p-3.5 rounded-2xl bg-[#E6F1F4] space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <p class="font-bold text-ink">1. กำหนดวันตั้งต้นวงรอบ</p>
            <span class="plp-badge !bg-white !text-[#203A3C] tnums">วันนี้ = ${esc(previewToday.teamLabel)}</span>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div>
              <label class="text-[11px] text-muted block mb-1">วันที่ตั้งต้น</label>
              <input type="date" value="${esc(d.anchorDate)}" onchange="APP.dailyDutyDraft.anchorDate=this.value;APP.sheetDirty=true;APP.renderDailyDutyRosterSheet();" class="w-full h-10 bg-white rounded-xl px-2.5 font-bold outline-none" />
            </div>
            <div>
              <label class="text-[11px] text-muted block mb-1">ชุดเวรของวันนั้น</label>
              <select onchange="APP.dailyDutyDraft.anchorTeam=parseInt(this.value,10)||1;APP.sheetDirty=true;APP.renderDailyDutyRosterSheet();" class="w-full h-10 bg-white rounded-xl px-2.5 font-bold outline-none">
                ${this.getDailyDutyTeamRange().map(n => `<option value="${n}" ${Number(d.anchorTeam)===n?'selected':''}>ชุดที่ ${n}</option>`).join('')}
              </select>
            </div>
          </div>
        </div>

        <div class="space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <p class="font-bold text-ink">2. รายชื่อครูเวรแต่ละชุด</p>
            <button type="button" onclick="APP.addDailyDutyMember('${tStr}')" class="px-2.5 py-1 rounded-full bg-[#203A3C] text-white font-bold text-[11px]">+ เพิ่มคน</button>
          </div>
          <div class="grid grid-cols-9 gap-1">
            ${this.getDailyDutyTeamRange().map(n => {
              const on = String(n) === tStr;
              const cnt = (d.teams[String(n)] || []).filter(m => m.name?.trim()).length;
              return `<button type="button" onclick="APP.dailyDutyEditTab='${n}';APP.renderDailyDutyRosterSheet();" class="py-1.5 rounded-xl text-center transition ${on ? 'bg-[#203A3C] text-white font-bold' : 'bg-[#EBF1F6] text-ink font-semibold'}"><span class="block text-xs tnums">${n}</span><span class="block text-[9.5px] opacity-75 tnums">${cnt}</span></button>`;
            }).join('')}
          </div>
          <div class="p-3 rounded-2xl bg-[#F2F7FD] space-y-2">
            <p class="font-bold text-ink">สมาชิกชุดที่ ${tStr}</p>
            ${members.map((m, idx) => `
              <div class="flex gap-1.5">
                <input type="text" list="staffNameDatalist" value="${esc(m.name)}" oninput="APP.updateDailyDutyMember('${tStr}',${idx},'name',this.value)" placeholder="ชื่อครูคนที่ ${idx + 1}" class="flex-1 h-9 bg-white rounded-xl px-2.5 text-sm outline-none" />
                <select onchange="APP.updateDailyDutyMember('${tStr}',${idx},'particle',this.value)" class="h-9 bg-white rounded-xl px-2 font-semibold outline-none"><option value="ค่ะ" ${m.particle==='ค่ะ'?'selected':''}>ค่ะ</option><option value="ครับ" ${m.particle==='ครับ'?'selected':''}>ครับ</option></select>
                ${members.length > 1 ? `<button type="button" onclick="APP.removeDailyDutyMember('${tStr}',${idx})" class="w-8 h-9 rounded-xl bg-white text-muted hover:text-rose-600 flex items-center justify-center">×</button>` : ''}
              </div>
            `).join('')}
          </div>
        </div>

        <div class="p-3.5 rounded-2xl bg-amber-50/75 space-y-2.5">
          <p class="font-bold text-amber-950">3. สลับชุดเวรเฉพาะวัน (กรณีพิเศษ)</p>
          <div class="flex gap-1.5">
            <input id="ddOverrideDate" type="date" value="${todayISO()}" class="flex-1 h-9 bg-white rounded-xl px-2 font-semibold outline-none" />
            <select id="ddOverrideTeam" class="h-9 bg-white rounded-xl px-2 font-bold outline-none">${this.getDailyDutyTeamRange().map(n => `<option value="${n}">ชุด ${n}</option>`).join('')}</select>
            <button type="button" onclick="APP.addDailyDutyOverride()" class="px-3 h-9 rounded-xl bg-amber-600 text-white font-bold">เพิ่ม</button>
          </div>
          ${overrides.length ? `
            <div class="space-y-1">
              ${overrides.map(([dt, tm]) => `
                <div class="flex items-center justify-between bg-white rounded-xl px-3 py-2">
                  <span class="font-semibold text-ink tnums">${formatThaiDate(dt)} → <b>ชุดที่ ${tm}</b></span>
                  <button type="button" onclick="APP.removeDailyDutyOverride('${dt}')" class="text-rose-600 font-bold">ลบ</button>
                </div>
              `).join('')}
            </div>
          ` : '<p class="text-[11px] text-amber-900/70">ยังไม่มีรายการสลับชุดเฉพาะวัน</p>'}
        </div>
      </div>

      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb">
        <button type="button" onclick="APP.saveDailyDutyRoster(this)" class="plp-btn plp-btn-primary w-full">บันทึกเวรประจำวัน 9 ชุด</button>
      </div>
    `, false, true, true);
  },

  async saveDailyDutyRoster(btnEl) {
    if (!this.dailyDutyDraft) return;
    const run = async () => {
      const cnt = this.getDailyDutyTeamCount();
      if (!this.rosterDraft) this.rosterDraft = createDefaultRoster();
      this.dailyDutyDraft.teamCount = cnt;
      this.rosterDraft.dailyDuty = JSON.parse(JSON.stringify(this.dailyDutyDraft));
      await FB.saveDocMerge(['config', 'roster'], { dailyDuty: this.rosterDraft.dailyDuty });
      await FB.saveDocMerge(['config', 'main'], { dailyDutyTeamCount: cnt });
      await FB.logAudit(`บันทึกตารางเวรประจำวัน ${cnt} ชุด (ตั้งต้น ${formatThaiDate(this.dailyDutyDraft.anchorDate)} = ชุดที่ ${this.dailyDutyDraft.anchorTeam})`);
      this.closeSheet(true);
      this.toast(`บันทึกเวรประจำวัน ${cnt} ชุดเรียบร้อยแล้วค่ะ`, 'success');
      this.render();
    };
    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังบันทึก...');
    else await run();
  },

  renderAdminRosterManage(root) {
    const rd = this.rosterDraft || createDefaultRoster();
    const dm = getDorm(this.rosterDormId);
    const dormTeams = (rd.teams && rd.teams[dm.id]) || createDefaultRoster().teams[dm.id];
    const teamKeys = Object.keys(dormTeams);
    const activeSubs = (rd.substitutions || []).filter(s => s.active !== false);

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        <section class="soft-card p-4 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <div>
              <h2 class="font-bold text-sm text-ink">ชุดเวรครูหอนอน</h2>
              <p class="text-[11px] text-muted">เลือกหอนอนตามสีประจำหอ แล้วจัดชุดเวรได้อิสระ</p>
            </div>
            <button type="button" onclick="APP.addRosterTeam('${dm.id}')" class="shrink-0 px-3 py-1.5 rounded-full bg-[#203A3C] text-white font-bold text-[11px]">+ เพิ่มชุด</button>
          </div>

          <div class="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            ${DORMS.map(d => `<button type="button" onclick="APP.rosterDormId='${d.id}';APP.render();" class="shrink-0 px-3 py-1.5 rounded-full font-bold text-[11.5px] border transition" style="${d.id===dm.id?`background:${d.main};color:#fff;border-color:transparent;`:`background:#fff;color:${d.main};border-color:${d.border};`}">${d.short}</button>`).join('')}
          </div>

          <div class="space-y-2.5">
            ${teamKeys.map(tKey => `
              <div class="p-3 rounded-2xl border space-y-2" style="background:${dm.soft};border-color:${dm.border};">
                <div class="flex items-center justify-between gap-2">
                  <p class="font-bold text-xs flex items-center gap-1.5" style="color:${dm.main};">
                    <span class="w-2 h-2 rounded-full shrink-0" style="background:${dm.main};"></span>
                    หอ${dm.full} · ${esc(tKey)} (${(dormTeams[tKey]||[]).length} คน)
                  </p>
                  <div class="flex items-center gap-1">
                    <button type="button" onclick="APP.addTeamMemberSlot('${dm.id}','${esc(tKey)}')" class="px-2.5 py-1 rounded-lg bg-white border border-line/80 font-bold text-[11px] text-ink">+ คน</button>
                    ${teamKeys.length > 1 ? `<button type="button" onclick="APP.removeRosterTeam('${dm.id}','${esc(tKey)}')" class="w-7 h-7 rounded-lg bg-white border border-rose-200 text-rose-600 flex items-center justify-center"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>` : ''}
                  </div>
                </div>
                ${(dormTeams[tKey] || []).map((m, idx) => `
                  <div class="flex gap-1.5">
                    <input type="text" list="staffNameDatalist" value="${esc(m.name)}" oninput="APP.updateTeamMember('${dm.id}','${esc(tKey)}',${idx},'name',this.value)" placeholder="ชื่อครูคนที่ ${idx+1}" class="flex-1 h-9 bg-white border border-line/80 rounded-xl px-2.5 text-sm outline-none" />
                    <select onchange="APP.updateTeamMember('${dm.id}','${esc(tKey)}',${idx},'particle',this.value)" class="h-9 bg-white border border-line/80 rounded-xl px-2 font-semibold outline-none"><option value="ค่ะ" ${m.particle==='ค่ะ'?'selected':''}>ค่ะ</option><option value="ครับ" ${m.particle==='ครับ'?'selected':''}>ครับ</option></select>
                    ${(dormTeams[tKey]||[]).length > 1 ? `<button type="button" onclick="APP.removeTeamMemberSlot('${dm.id}','${esc(tKey)}',${idx})" class="w-8 h-9 rounded-xl bg-white border border-line/80 text-muted hover:text-rose-600 flex items-center justify-center">×</button>` : ''}
                  </div>
                `).join('')}
              </div>
            `).join('')}
          </div>
        </section>

        <div class="space-y-1.5">
          <div class="flex items-center justify-between px-2">
            <p class="text-[11.5px] font-bold text-muted tnums">ครูนอนหอแทน (${activeSubs.length})</p>
            <button type="button" onclick="APP.openSubDormSheet()" class="text-[11.5px] font-bold text-[#3F8897]">+ นอนหอแทน</button>
          </div>
          <section class="soft-card overflow-hidden divide-y divide-line/60">
            ${activeSubs.map(s => {
              const sdm = getDorm(s.dormId);
              return `
                <div class="px-4 py-3 flex items-center justify-between gap-2">
                  <div class="min-w-0">
                    <p class="font-semibold text-sm text-ink truncate flex items-center gap-1.5">
                      <span class="w-2 h-2 rounded-full shrink-0" style="background:${sdm.main};"></span>
                      ${esc(s.subName)} → หอ${sdm.short}
                    </p>
                    <p class="text-[11px] text-muted tnums mt-0.5">${formatThaiDate(s.startDate)} – ${formatThaiDate(s.endDate)} ${s.replacingName ? `· แทน ${esc(s.replacingName)}` : ''}</p>
                  </div>
                  <button type="button" onclick="APP.revokeSubDorm('${esc(s.id)}')" class="shrink-0 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 font-bold text-[11px]">ยกเลิก</button>
                </div>
              `;
            }).join('') || '<p class="text-center text-muted py-4">ยังไม่มีรายการครูนอนหอแทนในช่วงนี้</p>'}
          </section>
        </div>

        <div class="space-y-1.5">
          <div class="flex items-center justify-between px-2">
            <p class="text-[11.5px] font-bold text-muted tnums">รอบเวรภาคเรียนนี้ (${(rd.schedule || []).length} รอบ)</p>
            <button type="button" onclick="APP.addOneRosterRow()" class="text-[11.5px] font-bold text-[#3F8897]">+ เพิ่มรอบ</button>
          </div>
          <section class="soft-card p-3.5 space-y-2">
            ${(rd.schedule || []).map((sc, idx) => `
              <div class="p-3 rounded-2xl bg-[#F2F7FD] space-y-2">
                <div class="flex items-center justify-between gap-2">
                  <span class="font-bold text-ink tnums">รอบที่ ${idx + 1}</span>
                  <div class="flex items-center gap-1.5">
                    <select onchange="APP.rosterDraft.schedule[${idx}].teamNo=this.value;APP.markRosterDirty();" class="bg-white rounded-xl px-2.5 py-1 font-bold text-ink outline-none">
                      ${[...new Set([...teamKeys, sc.teamNo])].map(t => `<option value="${esc(t)}" ${sc.teamNo === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}
                    </select>
                    <button type="button" onclick="APP.removeRosterRow(${idx})" class="w-8 h-8 rounded-xl bg-white text-rose-600 flex items-center justify-center"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
                  </div>
                </div>
                <div class="flex items-center gap-1.5">
                  <input type="date" value="${sc.start}" onchange="APP.rosterDraft.schedule[${idx}].start=this.value;APP.markRosterDirty();" class="flex-1 h-9 bg-white rounded-xl px-2 outline-none" />
                  <span class="text-muted shrink-0">เย็น →</span>
                  <input type="date" value="${sc.end}" onchange="APP.rosterDraft.schedule[${idx}].end=this.value;APP.markRosterDirty();" class="flex-1 h-9 bg-white rounded-xl px-2 outline-none" />
                  <span class="text-muted shrink-0">เช้า</span>
                </div>
              </div>
            `).join('') || '<p class="text-center text-muted py-3">ยังไม่มีรอบเวร (แตะเมนู ⋯ เพื่อสร้างทั้งเทอม)</p>'}
          </section>
        </div>
      </div>
    `;
  },

  openApproveRequestSheet(reqId) {
    const req = this.profileRequests.find(r => r.id === reqId);
    if (!req) return;
    const type = req.requestType || 'PROFILE_EDIT';
    const noEmailList = this.staffDirectory?.noEmailStaff || [];
    const stripTitle = (s) => String(s || '').replace(/^(ครู|นาย|นางสาว|นาง|ว่าที่ร้อยตรี|ดร\.)\s*/g, '').trim().toLowerCase();
    const reqNorm = stripTitle(req.requestedName);
    const autoMatch = type === 'NEW_ACCESS'
      ? noEmailList.find(x => stripTitle(x.name) === reqNorm || (reqNorm && stripTitle(x.name).includes(reqNorm)))
      : null;

    let title = 'ตรวจสอบคำขอแก้ไขข้อมูล';
    let detailHtml = '';
    let approveBtnText = 'อนุมัติการเปลี่ยนแปลง';

    if (type === 'SUB_DORM') {
      title = 'ตรวจสอบคำขอนอนหอแทน';
      approveBtnText = 'อนุมัติเปิดสิทธิ์นอนหอแทน';
      detailHtml = `
        <div class="bg-[#F2F7FD] rounded-2xl p-3.5 space-y-1.5">
          <p><span class="text-muted">ผู้ขอ:</span> <b>${esc(req.currentName || req.requesterEmail)}</b></p>
          <p><span class="text-muted">หอนอน:</span> <b class="text-[#5B21B6]">หอ${getDorm(req.requestedDormId).full}</b></p>
          <p><span class="text-muted">ช่วงวันที่:</span> <b class="tnums">${formatThaiDate(req.startDate)} – ${formatThaiDate(req.endDate)}</b></p>
          ${req.replacingName ? `<p><span class="text-muted">แทนครู:</span> <b>${esc(req.replacingName)}</b></p>` : ''}
          ${req.reason ? `<p><span class="text-muted">หมายเหตุ:</span> ${esc(req.reason)}</p>` : ''}
        </div>
      `;
    } else if (type === 'NEW_ACCESS') {
      title = 'ตรวจสอบคำขอสิทธิ์ผู้ใช้งานใหม่';
      approveBtnText = autoMatch ? 'อนุมัติและผูกอีเมลเข้าชื่อเดิม' : 'อนุมัติสิทธิ์เข้าใช้งาน';
      const newRoles = (req.requestedRoles || []).map(id => getRoleMeta(id).label).join(', ') || '-';
      detailHtml = `
        <div class="bg-[#F2F7FD] rounded-2xl p-3.5 space-y-1.5">
          <p><span class="text-muted">ชื่อ–สกุล:</span> <b>${esc(req.requestedName)}</b> (${esc(req.requestedParticle || 'ค่ะ')})</p>
          <p><span class="text-muted">อีเมล Google:</span> <b class="text-emerald-700">${esc(req.requestedEmail)}</b></p>
          <p><span class="text-muted">ตำแหน่งที่ขอ:</span> <b>${esc(newRoles)}</b></p>
          ${req.requestedRoles?.includes('dorm') ? `<p><span class="text-muted">หอนอน:</span> <b>หอ${getDorm(req.requestedDormId).full}</b></p>` : ''}
          ${req.requestedRoles?.includes('homeroom') ? `<p><span class="text-muted">ห้องเรียน:</span> <b>${esc(req.requestedClassName || '-')}</b></p>` : ''}
          ${req.reason ? `<p><span class="text-muted">หมายเหตุ:</span> ${esc(req.reason)}</p>` : ''}
        </div>
        ${noEmailList.length ? `
          <div class="p-3 rounded-2xl ${autoMatch ? 'bg-sky-50 text-sky-950' : 'bg-[#F2F7FD] text-ink'} space-y-2">
            <div class="flex items-center justify-between gap-2">
              <p class="font-bold">${autoMatch ? `พบรายชื่อเดิม: ${esc(autoMatch.name)}` : 'ผูกเข้ากับรายชื่อเดิม (ถ้ามี)'}</p>
              <button type="button" onclick="APP.selectLinkNoEmail('')" class="text-[11px] font-bold text-[#3F8897]">ไม่ผูก (สร้างใหม่)</button>
            </div>
            <input id="selLinkNoEmail" type="hidden" value="${esc(autoMatch ? autoMatch.name : '')}" />
            <p id="selLinkNoEmailBadge" class="text-[11px] font-semibold ${autoMatch ? 'text-emerald-700' : 'text-muted'}">${autoMatch ? `เลือกผูกกับ: ${esc(autoMatch.name)}` : 'ยังไม่ผูก (สร้างเป็นบุคลากรใหม่)'}</p>
            <input type="text" data-no-dirty oninput="const q=this.value.trim().toLowerCase();document.querySelectorAll('[data-noemail-opt]').forEach(el=>{el.style.display=(!q||(el.getAttribute('data-hay')||'').includes(q))?'':'none';});" placeholder="พิมพ์ค้นหาชื่อครูที่ยังไม่ผูกอีเมล..." class="w-full h-9 bg-white rounded-xl px-3 text-xs outline-none" />
            <div class="max-h-36 overflow-y-auto space-y-1">
              ${noEmailList.map(x => {
                const rolesLbl = (x.roles || []).map(r => getRoleMeta(r).label).join(', ');
                const hay = `${x.name} ${rolesLbl}`.toLowerCase();
                const isSel = autoMatch && autoMatch.name === x.name;
                return `<button type="button" data-noemail-opt data-name="${esc(x.name)}" data-hay="${esc(hay)}" onclick="APP.selectLinkNoEmail('${esc(x.name)}')" class="w-full px-3 py-2 rounded-xl text-left text-xs flex items-center justify-between gap-2 transition ${isSel ? 'bg-[#203A3C] text-white font-bold' : 'bg-white text-ink hover:bg-white/80'}"><span class="truncate">${esc(x.name)}</span><span class="text-[10.5px] opacity-80 shrink-0">${esc(rolesLbl)}</span></button>`;
              }).join('')}
            </div>
          </div>
        ` : ''}
      `;
    } else {
      const oldRoles = (req.currentRoles || []).map(id => getRoleMeta(id).label).join(', ') || '-';
      const newRoles = (req.requestedRoles || []).map(id => getRoleMeta(id).label).join(', ') || '-';
      detailHtml = `
        <div class="bg-[#F2F7FD] rounded-2xl p-3.5 space-y-2">
          <div><span class="text-muted">ชื่อ–สกุล:</span><p class="font-semibold text-ink">${esc(req.currentName)} → <b class="text-emerald-700">${esc(req.requestedName)}</b></p></div>
          <div><span class="text-muted">อีเมล:</span><p class="font-semibold text-ink">${esc(req.currentEmail)} → <b class="text-emerald-700">${esc(req.requestedEmail)}</b></p></div>
          <div><span class="text-muted">ตำแหน่ง:</span><p class="font-semibold text-ink">${esc(oldRoles)} → <b class="text-emerald-700">${esc(newRoles)}</b></p></div>
          ${req.requestedRoles?.includes('dorm') ? `<div><span class="text-muted">หอนอน:</span> <b>หอ${getDorm(req.requestedDormId).full}</b></div>` : ''}
          ${req.requestedRoles?.includes('homeroom') ? `<div><span class="text-muted">ห้องเรียน:</span> <b>${esc(req.requestedClassName || '-')}</b></div>` : ''}
          ${req.reason ? `<div class="pt-1 border-t border-line"><span class="text-muted">เหตุผล:</span> <b class="text-amber-900">${esc(req.reason)}</b></div>` : ''}
        </div>
      `;
    }

    this.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div>
          <h3 class="font-bold text-base text-ink">${title}</h3>
          <p class="text-xs text-muted">ส่งโดย ${esc(req.requesterEmail)}</p>
        </div>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3 overflow-y-auto flex-1 text-xs">
        ${detailHtml}
        <div>
          <label class="text-muted block mb-1">เหตุผลกรณีไม่อนุมัติ (ไม่บังคับ)</label>
          <input id="inpRejectReason" type="text" placeholder="ระบุเหตุผลแจ้งกลับผู้ใช้..." class="w-full h-10 bg-[#EBF1F6] rounded-xl px-3 text-sm outline-none" />
        </div>
      </div>
      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb flex gap-2">
        <button type="button" onclick="APP.doRejectProfileRequest('${esc(req.id)}')" class="flex-1 h-11 rounded-2xl bg-rose-50 text-rose-700 font-bold text-sm">ไม่อนุมัติ</button>
        <button type="button" onclick="APP.doApproveProfileRequest('${esc(req.id)}')" class="flex-[1.5] h-11 rounded-2xl bg-emerald-600 text-white font-bold text-sm">${approveBtnText}</button>
      </div>
    `, false, false, false);
  },

  selectLinkNoEmail(name) {
    const inp = document.getElementById('selLinkNoEmail');
    const badge = document.getElementById('selLinkNoEmailBadge');
    if (inp) inp.value = name || '';
    if (badge) {
      badge.textContent = name ? `เลือกผูกกับ: ${name}` : 'ยังไม่ผูก (สร้างเป็นบุคลากรใหม่)';
      badge.className = `text-[11px] font-semibold ${name ? 'text-emerald-700' : 'text-muted'}`;
    }
    document.querySelectorAll('[data-noemail-opt]').forEach(btn => {
      const on = btn.getAttribute('data-name') === name;
      btn.className = `w-full px-3 py-2 rounded-xl text-left text-xs flex items-center justify-between gap-2 transition ${on ? 'bg-[#203A3C] text-white font-bold' : 'bg-white text-ink hover:bg-white/80'}`;
    });
  },

  async doApproveProfileRequest(reqId) {
    const req = this.profileRequests.find(r => r.id === reqId);
    if (!req) return;
    const type = req.requestType || 'PROFILE_EDIT';
    this.showSavingPill('กำลังอนุมัติคำขอ...');
    try {
      if (type === 'SUB_DORM') {
        const subEmail = String(req.requesterEmail || '').toLowerCase();
        const subName = req.currentName || subEmail;
        const subId = `sub_${Date.now()}`;
        const startDt = new Date(req.startDate + 'T00:00:00');
        const endDt = new Date(req.endDate + 'T23:59:59');

        await FB.saveDocMerge(['users', subEmail], {
          subDorm: {
            id: subId, active: true, dormId: req.requestedDormId,
            startDate: req.startDate, endDate: req.endDate,
            startTs: FB.Timestamp.fromDate(startDt), endTs: FB.Timestamp.fromDate(endDt),
            replacingName: req.replacingName || ''
          }
        });
        const nextSubs = [
          ...(this.rosterDraft?.substitutions || []).filter(s => s.subEmail !== subEmail || s.dormId !== req.requestedDormId),
          { id: subId, subEmail, subName, dormId: req.requestedDormId, startDate: req.startDate, endDate: req.endDate, replacingName: req.replacingName || '', active: true }
        ];
        if (this.rosterDraft) this.rosterDraft.substitutions = nextSubs;
        await FB.saveDocMerge(['config', 'roster'], { substitutions: nextSubs });
        await FB.saveDocMerge(['profileRequests', req.id], { status: 'APPROVED', reviewedBy: this.profile?.name || this.profile?.email });
        await FB.logAudit(`อนุมัติคำขอนอนหอแทน: ${subName} อยู่หอ${getDorm(req.requestedDormId).short}`);
        this.closeSheet(true);
        this.toast('อนุมัติสิทธิ์นอนหอแทนเรียบร้อยแล้วค่ะ', 'success');
        return;
      }

      const linkedNoEmailName = document.getElementById('selLinkNoEmail')?.value || '';
      const ex = this.staffList.find(u => u.id === req.requesterEmail);
      const updated = await FB.approveProfileRequest(req, ex);
      let nextNoEmail = [...(this.staffDirectory?.noEmailStaff || [])];
      if (linkedNoEmailName) {
        nextNoEmail = nextNoEmail.filter(x => x.name !== linkedNoEmailName);
      }
      await this.syncStaffDirectoryDoc(updated, nextNoEmail);
      await FB.syncStaffRowToSheet(
        {
          name: updated.name, email: updated.email, roles: updated.roles,
          dormId: updated.dormId || '', className: updated.className || '',
          particle: updated.particle || 'ค่ะ', active: true
        },
        { prevEmail: type === 'NEW_ACCESS' ? '' : req.requesterEmail, prevName: linkedNoEmailName || req.currentName || '' }
      );
      this.closeSheet(true);
      this.toast('อนุมัติคำขอและซิงก์ลง StaffData เรียบร้อยแล้วค่ะ', 'success');
    } catch (err) {
      this.toast(`ดำเนินการไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.hideSavingPill();
    }
  },

  async doRejectProfileRequest(reqId) {
    const reason = document.getElementById('inpRejectReason')?.value.trim() || '';
    this.showSavingPill('กำลังบันทึกการไม่อนุมัติ...');
    try {
      await FB.rejectProfileRequest(reqId, reason);
      this.closeSheet(true);
      this.toast('บันทึกการไม่อนุมัติคำขอแล้วค่ะ', 'info');
    } catch (err) {
      this.toast(`ดำเนินการไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.hideSavingPill();
    }
  },

  filterStaffDomList(qVal) {
    this.staffSearch = qVal;
    const q = qVal.trim().toLowerCase();
    const container = document.getElementById('adminStaffListContainer');
    if (!container) return;
    container.querySelectorAll('[data-staff-row]').forEach(el => {
      const hay = el.getAttribute('data-hay') || '';
      el.style.display = (!q || hay.includes(q)) ? '' : 'none';
    });
  },

  renderStaffRowCard(u, isNoEmail = false) {
    const roles = getUserRoles(u);
    const roleBadges = roles.map(rid => {
      const rm = getRoleMeta(rid);
      if (rid === 'dorm' && u.dormId) {
        const dm = getDorm(u.dormId);
        const tLbl = u.dormTeam ? ` · ชุด ${esc(u.dormTeam)}` : '';
        return `<span class="px-2 py-0.5 rounded-lg font-semibold text-[11px]" style="background:${dm.soft};color:${dm.main};">หอ${dm.short}${tLbl}</span>`;
      }
      if (rid === 'duty') {
        const dLbl = u.dailyDutyTeam ? `เวรชุด ${esc(u.dailyDutyTeam)}` : rm.label;
        return `<span class="px-2 py-0.5 rounded-lg font-semibold text-[11px] bg-[#E6F1F4] text-[#203A3C]">${dLbl}</span>`;
      }
      if (rid === 'homeroom' && u.className) {
        return `<span class="px-2 py-0.5 rounded-lg font-semibold text-[11px] bg-[#E6F1F4] text-[#3F8897]">ปจช. ${esc(u.className)}</span>`;
      }
      return `<span class="px-2 py-0.5 rounded-lg font-semibold text-[11px] bg-[#EBF1F6] text-ink/85">${rm.label}</span>`;
    }).join(' ');

    const subActive = !isNoEmail && isSubDormActive(u.subDorm) ? u.subDorm : null;
    const sidBadge = u.staffId ? `<span class="px-1.5 py-0.5 rounded bg-[#EBF1F6] text-ink/80 font-bold text-[10px] tnums shrink-0">${esc(u.staffId)}</span>` : '';
    const editKey = isNoEmail ? (`NOEMAIL:${u.staffId || u.id || u.name}`) : u.id;
    const hay = `${u.staffId||''} ${u.name||''} ${u.id||''} ${u.className||''} ${u.dormTeam||''} ${u.dailyDutyTeam||''} ${roles.map(r=>getRoleMeta(r).label).join(' ')} ${isNoEmail ? 'ยังไม่ผูกอีเมล' : ''}`.toLowerCase();
    const q = this.staffSearch.trim().toLowerCase();
    const hide = (q && !hay.includes(q)) ? 'style="display:none;"' : '';

    return `
      <div data-staff-row data-hay="${esc(hay)}" ${hide} class="p-3.5 flex items-center justify-between gap-2 ${u.active === false ? 'opacity-50' : ''}">
        <div class="min-w-0 space-y-1">
          <div class="flex items-center gap-1.5">
            ${sidBadge}
            <p class="font-semibold text-sm text-ink truncate">${esc(u.name || u.id)}</p>
            ${isNoEmail ? '<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold shrink-0">ไม่มีอีเมล</span>' : ''}
          </div>
          <p class="text-muted truncate">${isNoEmail ? 'แสดงชื่อและจัดเวรในระบบได้' : esc(u.id)}</p>
          <div class="flex flex-wrap gap-1">
            ${roleBadges}
            ${subActive ? `<span class="px-2 py-0.5 rounded-lg font-semibold text-[11px] bg-purple-100 text-purple-800">นอนแทน หอ${getDorm(subActive.dormId).short}</span>` : ''}
          </div>
        </div>
        <button onclick="APP.openStaffSheet('${esc(editKey)}')" class="shrink-0 px-3 py-1.5 rounded-xl bg-canvas border border-line font-semibold">แก้ไข</button>
      </div>
    `;
  },

  toggleBatchEditMode() {
    this.batchEditMode = !this.batchEditMode;
    if (this.batchEditMode) {
      this.batchDrafts = {};
      this.batchDirtyIds = {};
      const tempSids = [];
      const pickSid = (obj) => {
        if (obj.staffId) return obj.staffId;
        const s = this.generateNextStaffId(tempSids);
        tempSids.push({ staffId: s });
        return s;
      };

      this.staffList.forEach(u => {
        const k = u.id;
        this.batchDrafts[k] = {
          key: k,
          isNoEmail: false,
          origEmail: u.id,
          staffId: pickSid(u),
          email: u.id,
          name: u.name || '',
          particle: u.particle || 'ค่ะ',
          active: u.active !== false,
          roles: [...getUserRoles(u)],
          dormId: u.dormId || 'chai1',
          dormTeam: u.dormTeam || '',
          dailyDutyTeam: u.dailyDutyTeam || '',
          className: u.className || ''
        };
      });

      (this.staffDirectory?.noEmailStaff || []).forEach((x, idx) => {
        const sid = pickSid(x);
        const k = `NOEMAIL_${sid}_${idx}`;
        this.batchDrafts[k] = {
          key: k,
          isNoEmail: true,
          origNoEmailId: x.id || '',
          origName: x.name || '',
          staffId: sid,
          email: '',
          name: x.name || '',
          particle: x.particle || 'ค่ะ',
          active: x.active !== false,
          roles: [...(x.roles || ['general'])],
          dormId: x.dormId || 'chai1',
          dormTeam: x.dormTeam || '',
          dailyDutyTeam: x.dailyDutyTeam || '',
          className: x.className || ''
        };
      });
    }
    this.render();
  },

  updateBatchField(key, field, val) {
    if (!this.batchDrafts[key]) return;
    this.batchDrafts[key][field] = val;
    this.batchDirtyIds[key] = true;
    const dot = document.getElementById(`batchDirtyDot_${key}`);
    if (dot) dot.classList.remove('hidden');
    const btn = document.getElementById('btnSaveBatchStaff');
    const cnt = Object.keys(this.batchDirtyIds).length;
    if (btn) {
      btn.disabled = cnt === 0;
      btn.textContent = `บันทึกที่แก้ไข (${cnt} คน)`;
    }
  },

  toggleBatchRole(key, roleId) {
    const d = this.batchDrafts[key];
    if (!d) return;
    const i = d.roles.indexOf(roleId);
    if (i === -1) d.roles.push(roleId);
    else if (d.roles.length > 1) d.roles.splice(i, 1);
    else return this.toast('ต้องเลือกอย่างน้อย 1 ตำแหน่งค่ะ', 'info');
    this.batchDirtyIds[key] = true;
    this.render();
  },

  async saveBatchStaffEdits() {
    const dirtyKeys = Object.keys(this.batchDirtyIds || {});
    if (!dirtyKeys.length) return this.toast('ยังไม่มีรายการที่แก้ไขค่ะ', 'info');
    this.showLoadingOverlay('กำลังบันทึกข้อมูลบุคลากรและตารางเวร', 'กรุณารอสักครู่...');
    this.syncBusy = true;
    this.render();
    let saved = 0;
    try {
      const updatedEmailMap = {};
      this.staffList.forEach(u => { updatedEmailMap[u.id] = { ...u }; });
      let nextNoEmail = [...(this.staffDirectory?.noEmailStaff || [])];
      const pushBatch = [];
      const renamePairs = [];

      for (const key of dirtyKeys) {
        const d = this.batchDrafts[key];
        if (!d || !d.name.trim()) continue;
        const name = d.name.trim();
        const sid = (d.staffId || '').trim() || this.generateNextStaffId();
        const newEmail = (d.email || '').trim().toLowerCase();
        if (newEmail && !newEmail.includes('@')) continue;

        const hasDorm = d.roles.includes('dorm');
        const hasDuty = d.roles.includes('duty');
        const hasHr = d.roles.includes('homeroom');

        const commonFields = {
          staffId: sid,
          name,
          roles: [...d.roles],
          dormId: hasDorm ? (d.dormId || 'chai1') : '',
          dormTeam: hasDorm ? String(d.dormTeam || '').replace(/[^\d]/g, '') : '',
          dailyDutyTeam: hasDuty ? String(d.dailyDutyTeam || '').replace(/[^\d]/g, '') : '',
          className: hasHr ? (d.className || '').trim() : '',
          particle: d.particle || 'ค่ะ',
          active: Boolean(d.active)
        };

        if (newEmail) {
          const payload = { role: d.roles[0] || 'general', ...commonFields };
          await FB.saveDocMerge(['users', newEmail], payload);
          if (!d.isNoEmail && d.origEmail && newEmail !== d.origEmail) {
            await FB.saveDocMerge(['users', d.origEmail], { active: false });
            if (updatedEmailMap[d.origEmail]) updatedEmailMap[d.origEmail].active = false;
          }
          if (updatedEmailMap[newEmail]?.name && updatedEmailMap[newEmail].name !== name) {
            renamePairs.push({ oldName: updatedEmailMap[newEmail].name, newName: name });
          }
          updatedEmailMap[newEmail] = { id: newEmail, ...payload };
          nextNoEmail = nextNoEmail.filter(x => String(x.staffId || '').toUpperCase() !== sid.toUpperCase() && x.name !== d.origName);
        } else {
          const idx = nextNoEmail.findIndex(x => (d.origNoEmailId && x.id === d.origNoEmailId) || String(x.staffId || '').toUpperCase() === sid.toUpperCase() || x.name === d.origName);
          if (idx >= 0 && nextNoEmail[idx].name !== name) {
            renamePairs.push({ oldName: nextNoEmail[idx].name, newName: name });
          }
          const rec = { id: (idx >= 0 ? nextNoEmail[idx].id : `noemail_${sid}`), ...commonFields };
          if (idx >= 0) nextNoEmail[idx] = rec;
          else nextNoEmail.push(rec);
        }

        pushBatch.push({
          staffId: sid,
          createIfMissing: true,
          name,
          email: newEmail,
          rolesText: this.rolesToThaiText(d.roles),
          dormId: commonFields.dormId,
          dormTeam: commonFields.dormTeam,
          dailyDutyTeam: commonFields.dailyDutyTeam,
          className: commonFields.className,
          particle: commonFields.particle,
          active: commonFields.active
        });
        saved++;
      }

      await this.syncStaffDirectoryDoc(null, nextNoEmail);
      await this.syncRosterFromStaffData(Object.values(updatedEmailMap), nextNoEmail, renamePairs);
      if (pushBatch.length) await this.callBridgePushStaffBatch(pushBatch);
      await FB.logAudit(`แก้ไขข้อมูลบุคลากรและเวรแบบ Batch Edit (${saved} คน)`);
      this.batchEditMode = false;
      this.batchDirtyIds = {};
      this.toast(`บันทึกข้อมูลบุคลากรและซิงก์ชีตแล้ว ${saved} คน ค่ะ`, 'success');
    } catch (err) {
      this.toast(`บันทึกไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.syncBusy = false;
      this.hideLoadingOverlay();
      this.render();
    }
  },

  exportConfigBackupJson() {
    const payload = {
      exportedAt: new Date().toISOString(),
      version: 'v4.9.14',
      config: this.settingsDraft || this.getCfg(),
      roster: this.rosterDraft || this.roster || createDefaultRoster()
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `plp-config-backup-${todayISO()}.json`;
    a.click();
    this.toast('ดาวน์โหลดไฟล์สำรองการตั้งค่า (.json) แล้วค่ะ', 'success');
  },

  async restoreConfigBackupJson(file) {
    if (!file) return;
    try {
      const txt = await file.text();
      const parsed = JSON.parse(txt);
      if (!parsed.config) throw new Error('ไฟล์ไม่ถูกต้อง');
      await FB.saveDocMerge(['config', 'main'], parsed.config);
      if (parsed.roster) await FB.saveDocMerge(['config', 'roster'], parsed.roster);
      await FB.logAudit('กู้คืนการตั้งค่าและตารางเวรจากไฟล์ Backup JSON');
      this.toast('กู้คืนการตั้งค่าเรียบร้อยแล้วค่ะ', 'success');
    } catch (err) {
      this.toast(`กู้คืนไม่สำเร็จ: ${err.message}`, 'error');
    }
  },

  openAdminStaffOverflowSheet() {
    this.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <h3 class="font-bold text-base text-ink">จัดการบุคลากรเพิ่มเติม</h3>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 text-xs sheet-safe-pb">
        <div class="soft-card border border-line/70 overflow-hidden divide-y divide-line/60">
          ${this.renderAdminSystemRow({ icon: 'list-checks', title: this.batchEditMode ? 'ออกจากโหมดแก้ไขหลายคน' : 'แก้ไขหลายคนพร้อมกัน (Batch Edit)', sub: 'แก้ชื่อ ตำแหน่ง หอ และชุดเวรหลายแถวในหน้าเดียว', onClick: 'APP.closeSheet(true);APP.toggleBatchEditMode();' })}
          ${this.renderAdminSystemRow({ icon: 'refresh-cw', title: 'ดึงอัปเดตจากชีต StaffData', sub: 'ตรวจเทียบความต่างก่อนนำเข้า (อิง staffId)', onClick: 'APP.closeSheet(true);APP.previewStaffImport();' })}
          ${this.renderAdminSystemRow({ icon: 'upload-cloud', title: 'ส่งรายชื่อและเวรทั้งหมดลงชีต', sub: 'อัปเดตทุกแถวในแอปกลับลง StaffData', onClick: 'APP.closeSheet(true);APP.pushAllStaffToSheetAction();' })}
          ${this.renderAdminSystemRow({ icon: 'arrow-up-right', title: 'ย้ายตารางเวรเดิมผูก staffId ลงชีต', sub: 'ดึงเวรหอ & เวร 9 ชุดที่กรอกไว้จับคู่ลงชีตครั้งเดียว', onClick: 'APP.closeSheet(true);APP.openMigrateRosterToStaffSheet();' })}
        </div>
      </div>
    `, false, false, false);
  },

  renderAdminUsers(root) {
    const noEmailList = (this.staffDirectory?.noEmailStaff || []).map(x => ({ ...x, _isNoEmail: true }));
    const emailList = this.staffList.map(u => ({ ...u, _isNoEmail: false }));
    const combinedStaff = [...emailList, ...noEmailList];
    const totalStaff = combinedStaff.length;

    const roleGroups = [
      { key: 'exec', label: 'ผู้บริหาร', color: '#203A3C', items: combinedStaff.filter(u => userHasRole(u, 'exec')) },
      { key: 'nurse', label: 'ครูพยาบาล', color: '#3F8897', items: combinedStaff.filter(u => userHasRole(u, 'nurse')) },
      ...DORMS.map(dm => ({
        key: `dorm_${dm.id}`,
        label: `ครูหอนอน · หอ${dm.full}`,
        color: dm.main,
        items: combinedStaff.filter(u => (getUserRoles(u).includes('dorm') && u.dormId === dm.id) || (!u._isNoEmail && isSubDormActive(u.subDorm) && u.subDorm.dormId === dm.id))
      })),
      { key: 'homeroom', label: 'ครูประจำชั้น', color: '#3F8897', items: combinedStaff.filter(u => getUserRoles(u).includes('homeroom')) },
      { key: 'duty_sport', label: 'ครูเวรประจำวัน / ครูกีฬาฯ', color: '#3F8897', items: combinedStaff.filter(u => getUserRoles(u).includes('duty') || getUserRoles(u).includes('sport')) },
      { key: 'clerk', label: 'ครูธุรการ', color: '#5E7275', items: combinedStaff.filter(u => getUserRoles(u).includes('clerk')) },
      { key: 'admin', label: 'ผู้ดูแลระบบ', color: '#203A3C', items: combinedStaff.filter(u => getUserRoles(u).includes('admin')) },
      { key: 'general', label: 'ครูทั่วไป', color: '#5E7275', items: combinedStaff.filter(u => getUserRoles(u).includes('general')) }
    ].filter(g => g.items.length > 0);

    const dutyGroups = [
      ...DORMS.map(dm => ({
        key: `wdorm_${dm.id}`,
        label: `เวรหอนอน · หอ${dm.full}`,
        color: dm.main,
        items: combinedStaff
          .filter(u => u.dormId === dm.id && (getUserRoles(u).includes('dorm') || u.dormTeam))
          .sort((a, b) => String(a.dormTeam || '99').localeCompare(String(b.dormTeam || '99'), undefined, { numeric: true }))
      })),
      ...this.getDailyDutyTeamRange().map(n => ({
        key: `wduty_${n}`,
        label: `เวรประจำวัน · ชุดที่ ${n}`,
        color: '#3F8897',
        items: combinedStaff.filter(u => String(u.dailyDutyTeam || '').replace(/[^\d]/g, '') === String(n))
      }))
    ].filter(g => g.items.length > 0);

    const activeGroups = this.staffViewMode === 'duty' ? dutyGroups : roleGroups;

    root.innerHTML = `
      <div class="space-y-3.5 text-xs">
        <!-- แถบเครื่องมือบรรทัดเดียว: ค้นหา + เพิ่ม + ⋯ -->
        <div class="flex items-center gap-2">
          <div class="plp-search-wrap flex-1">
            <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"></i>
            <input id="adminStaffSearchInp" type="search" value="${esc(this.staffSearch)}" oninput="const cb=document.getElementById('adminStaffSearchClr');if(cb)cb.classList.toggle('hidden',!this.value);APP.filterStaffDomList(this.value)" placeholder="ค้นหา ID, ชื่อครู, อีเมล, ชุดเวร..." class="w-full h-11 bg-white rounded-2xl pl-10 pr-9 text-sm outline-none" />
            <button id="adminStaffSearchClr" type="button" aria-label="ล้างคำค้นหา" onclick="const i=document.getElementById('adminStaffSearchInp');if(i){i.value='';i.dispatchEvent(new Event('input'));i.focus();}" class="plp-search-clear ${this.staffSearch ? '' : 'hidden'}">×</button>
          </div>
          <button type="button" onclick="APP.openStaffSheet(null)" class="h-11 px-3.5 rounded-2xl bg-[#203A3C] text-white font-bold text-xs flex items-center gap-1 shrink-0 active:scale-95 transition">
            <i data-lucide="plus" class="w-4 h-4"></i><span>เพิ่ม</span>
          </button>
          <button type="button" onclick="APP.openAdminStaffOverflowSheet()" class="w-11 h-11 rounded-2xl bg-white text-ink flex items-center justify-center shrink-0 active:scale-95 transition" title="จัดการเพิ่มเติม">
            <i data-lucide="more-horizontal" class="w-4 h-4"></i>
          </button>
        </div>

        ${this.batchEditMode ? (() => {
          const SHORT_ROLES = [
            ['dorm','หอ'],['homeroom','ปจช.'],['duty','เวร'],['sport','กีฬา'],
            ['nurse','พยบ.'],['exec','บริหาร'],['clerk','ธุรการ'],['general','ทั่วไป'],['admin','แอดมิน']
          ];
          const dirtyCnt = Object.keys(this.batchDirtyIds || {}).length;
          return `
            <div class="space-y-2.5">
              <div class="soft-card p-3 flex items-center justify-between gap-2 bg-[#E6F1F4]/70">
                <div class="min-w-0">
                  <p class="font-bold text-ink">โหมดแก้ไขหลายคน (Batch Edit)</p>
                  <p class="text-[11px] text-muted">แก้เสร็จแล้วกดปุ่มบันทึกด้านขวา</p>
                </div>
                <button type="button" onclick="APP.toggleBatchEditMode()" class="px-3 py-1.5 rounded-xl bg-white text-muted font-bold shrink-0">ยกเลิก</button>
              </div>
              <button id="btnSaveBatchStaff" type="button" onclick="APP.saveBatchStaffEdits()" ${dirtyCnt && !this.syncBusy ? '' : 'disabled'} class="w-full h-11 rounded-2xl bg-emerald-600 text-white font-bold text-sm disabled:opacity-45">
                บันทึกที่แก้ไข (${dirtyCnt} คน)
              </button>
              ${Object.values(this.batchDrafts).map(bd => {
                const isDirty = Boolean(this.batchDirtyIds[bd.key]);
                const hasDorm = bd.roles.includes('dorm');
                const hasDuty = bd.roles.includes('duty');
                const hasHr = bd.roles.includes('homeroom');
                return `
                  <div class="soft-card p-3.5 space-y-2">
                    <div class="flex items-center justify-between gap-1.5">
                      <div class="flex items-center gap-1.5 min-w-0 flex-1">
                        <span id="batchDirtyDot_${esc(bd.key)}" class="w-2 h-2 rounded-full bg-amber-500 shrink-0 ${isDirty ? '' : 'hidden'}"></span>
                        <input type="text" value="${esc(bd.staffId)}" oninput="APP.updateBatchField('${esc(bd.key)}','staffId',this.value)" placeholder="ID" class="w-16 h-9 bg-[#EBF1F6] rounded-xl px-2 font-bold text-xs text-center text-ink outline-none tnums shrink-0" />
                        <input type="text" value="${esc(bd.name)}" oninput="APP.updateBatchField('${esc(bd.key)}','name',this.value)" placeholder="ชื่อ–สกุล" class="flex-1 min-w-0 h-9 bg-[#EBF1F6] rounded-xl px-2.5 font-bold text-xs text-ink outline-none" />
                      </div>
                      <select onchange="APP.updateBatchField('${esc(bd.key)}','particle',this.value)" class="h-9 bg-[#EBF1F6] rounded-xl px-2 font-bold text-xs outline-none"><option value="ค่ะ" ${bd.particle==='ค่ะ'?'selected':''}>ค่ะ</option><option value="ครับ" ${bd.particle==='ครับ'?'selected':''}>ครับ</option></select>
                      <label class="flex items-center gap-1 text-[11px] font-bold shrink-0"><input type="checkbox" ${bd.active?'checked':''} onchange="APP.updateBatchField('${esc(bd.key)}','active',this.checked)" class="w-4 h-4 accent-[#203A3C]" />ใช้งาน</label>
                    </div>
                    <input type="email" value="${esc(bd.email)}" oninput="APP.updateBatchField('${esc(bd.key)}','email',this.value)" placeholder="อีเมล Google (เว้นว่างได้)" class="w-full h-8 bg-[#F2F7FD] rounded-xl px-2.5 text-xs text-muted outline-none" />
                    <div class="flex flex-wrap gap-1">
                      ${SHORT_ROLES.map(([rid, lbl]) => {
                        const on = bd.roles.includes(rid);
                        return `<button type="button" onclick="APP.toggleBatchRole('${esc(bd.key)}','${rid}')" class="px-2.5 h-7 rounded-full text-[10.5px] font-bold transition ${on ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-muted'}">${on ? '✓ ' : ''}${lbl}</button>`;
                      }).join('')}
                    </div>
                    ${(hasDorm || hasDuty || hasHr) ? `
                      <div class="grid grid-cols-3 gap-1.5 pt-0.5">
                        ${hasDorm ? `
                          <div class="flex gap-1">
                            <select onchange="APP.updateBatchField('${esc(bd.key)}','dormId',this.value)" class="flex-1 h-8 bg-[#EBF1F6] rounded-xl px-1.5 text-[11px] font-bold outline-none">${DORMS.map(dm => `<option value="${dm.id}" ${bd.dormId===dm.id?'selected':''}>หอ${dm.short}</option>`).join('')}</select>
                            <input type="text" inputmode="numeric" value="${esc(bd.dormTeam)}" oninput="APP.updateBatchField('${esc(bd.key)}','dormTeam',this.value)" placeholder="ชุด" class="w-11 h-8 bg-[#EBF1F6] rounded-xl px-1 text-[11px] font-bold text-center outline-none tnums" />
                          </div>
                        ` : '<div></div>'}
                        ${hasDuty ? `
                          <select onchange="APP.updateBatchField('${esc(bd.key)}','dailyDutyTeam',this.value)" class="h-8 bg-[#EBF1F6] rounded-xl px-1.5 text-[11px] font-bold outline-none">
                            <option value="">เวรประจำวัน</option>
                            ${this.getDailyDutyTeamRange().map(n => `<option value="${n}" ${String(bd.dailyDutyTeam)===String(n)?'selected':''}>เวรชุด ${n}</option>`).join('')}
                          </select>
                        ` : '<div></div>'}
                        ${hasHr ? `<input type="text" value="${esc(bd.className)}" oninput="APP.updateBatchField('${esc(bd.key)}','className',this.value)" placeholder="ห้องเรียน" class="h-8 bg-[#EBF1F6] rounded-xl px-2 text-[11px] font-bold outline-none" />` : '<div></div>'}
                      </div>
                    ` : ''}
                  </div>
                `;
              }).join('')}
            </div>
          `;
        })() : `
          <!-- แถบเลือกมุมมองการจัดกลุ่ม -->
          <div class="flex items-center justify-between gap-2">
            <div class="bg-[#EBF1F6] p-1 rounded-2xl inline-grid grid-cols-3 gap-1">
              <button type="button" onclick="APP.staffViewMode='grouped';APP.render();" class="px-3 py-1.5 rounded-xl text-[11px] transition ${this.staffViewMode==='grouped'?'bg-white text-ink font-bold shadow-2xs':'text-muted font-semibold'}">ตามตำแหน่ง</button>
              <button type="button" onclick="APP.staffViewMode='duty';APP.render();" class="px-3 py-1.5 rounded-xl text-[11px] transition ${this.staffViewMode==='duty'?'bg-white text-ink font-bold shadow-2xs':'text-muted font-semibold'}">ตามเวร</button>
              <button type="button" onclick="APP.staffViewMode='all';APP.render();" class="px-3 py-1.5 rounded-xl text-[11px] transition ${this.staffViewMode==='all'?'bg-white text-ink font-bold shadow-2xs':'text-muted font-semibold'}">ทั้งหมด</button>
            </div>
            <span class="text-[11px] font-semibold text-muted tnums pr-1">รวม ${totalStaff} คน</span>
          </div>

          <div id="adminStaffListContainer" class="space-y-3">
            ${this.staffViewMode !== 'all' ? activeGroups.map(g => {
              const collapsed = Boolean(this.collapsedGroups[g.key]);
              return `
                <div class="space-y-1.5">
                  <button type="button" onclick="APP.collapsedGroups['${g.key}']=!APP.collapsedGroups['${g.key}'];APP.render();" class="w-full px-2 py-0.5 flex items-center justify-between text-left">
                    <span class="flex items-center gap-2 min-w-0">
                      <span class="w-2 h-2 rounded-full shrink-0" style="background:${g.color};"></span>
                      <span class="text-[11.5px] font-bold text-muted truncate">${esc(g.label)} (${g.items.length})</span>
                    </span>
                    <i data-lucide="${collapsed ? 'chevron-down' : 'chevron-up'}" class="w-3.5 h-3.5 text-muted shrink-0"></i>
                  </button>
                  ${!collapsed ? `<div class="soft-card overflow-hidden divide-y divide-line/60">${g.items.map(u => this.renderStaffRowCard(u, Boolean(u._isNoEmail))).join('')}</div>` : ''}
                </div>
              `;
            }).join('') : `
              <div class="soft-card divide-y divide-line/60 overflow-hidden">
                ${combinedStaff.map(u => this.renderStaffRowCard(u, Boolean(u._isNoEmail))).join('')}
              </div>
            `}
          </div>
        `}
      </div>
    `;
  },

  openStaffSheet(key = null) {
    if (key && key.startsWith('NOEMAIL:')) {
      const targetKey = key.slice(8);
      const ex = (this.staffDirectory?.noEmailStaff || []).find(x => x.staffId === targetKey || x.id === targetKey || x.name === targetKey);
      this.staffFormDraft = {
        isEdit: true, isNoEmailOrigin: true, origEmail: '', origNoEmailId: ex?.id || '', origName: ex?.name || targetKey,
        staffId: ex?.staffId || this.generateNextStaffId(),
        email: '', name: ex?.name || targetKey,
        roles: [...(ex?.roles || ['general'])],
        dormId: ex?.dormId || 'chai1',
        dormTeam: ex?.dormTeam || '',
        dailyDutyTeam: ex?.dailyDutyTeam || '',
        className: ex?.className || '',
        particle: ex?.particle || 'ค่ะ',
        active: ex?.active !== false
      };
    } else {
      const ex = key ? this.staffList.find(u => u.id === key) : null;
      this.staffFormDraft = ex
        ? {
            isEdit: true, isNoEmailOrigin: false, origEmail: ex.id, origNoEmailId: '', origName: ex.name || '',
            staffId: ex.staffId || this.generateNextStaffId(),
            email: ex.id, name: ex.name || '',
            roles: [...getUserRoles(ex)],
            dormId: ex.dormId || 'chai1',
            dormTeam: ex.dormTeam || '',
            dailyDutyTeam: ex.dailyDutyTeam || '',
            className: ex.className || '',
            particle: ex.particle || 'ค่ะ',
            active: ex.active !== false
          }
        : {
            isEdit: false, isNoEmailOrigin: false, origEmail: '', origNoEmailId: '', origName: '',
            staffId: this.generateNextStaffId(),
            email: '', name: '',
            roles: ['general'],
            dormId: 'chai1',
            dormTeam: '',
            dailyDutyTeam: '',
            className: '',
            particle: 'ค่ะ',
            active: true
          };
    }
    this.renderStaffSheet();
  },

  toggleStaffRoleOption(roleId) {
    const arr = this.staffFormDraft.roles;
    const i = arr.indexOf(roleId);
    if (i === -1) arr.push(roleId);
    else if (arr.length > 1) arr.splice(i, 1);
    else return this.toast('ต้องเลือกอย่างน้อย 1 ตำแหน่งค่ะ', 'info');
    this.renderStaffSheet();
  },

  renderStaffSheet() {
    const d = this.staffFormDraft;
    const hasDorm = d.roles.includes('dorm');
    const hasDuty = d.roles.includes('duty');
    const hasHomeroom = d.roles.includes('homeroom');

    this.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
        <div>
          <h3 class="font-display font-bold text-base">${d.isEdit ? 'แก้ไขตำแหน่งและชุดเวรบุคลากร' : 'เพิ่มบุคลากรและกำหนดตำแหน่ง'}</h3>
          <p class="text-xs text-muted">บันทึกแล้วอัปเดตทั้งหน้าเว็บ ตารางเวร และชีต StaffData ทันที</p>
        </div>
        <button onclick="APP.requestCloseSheet()" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3 overflow-y-auto flex-1 text-xs">
        <div class="grid grid-cols-3 gap-2">
          <div>
            <label class="text-muted block mb-1">รหัสครู (staffId) *</label>
            <input type="text" value="${esc(d.staffId)}" oninput="APP.staffFormDraft.staffId=this.value.trim();" placeholder="T001" class="w-full h-11 bg-canvas border border-line rounded-2xl px-3 font-bold text-sm outline-none tnums" />
          </div>
          <div class="col-span-2">
            <label class="text-muted block mb-1">อีเมล Google (เว้นว่างได้)</label>
            <input type="email" value="${esc(d.email)}" oninput="APP.staffFormDraft.email=this.value.trim().toLowerCase();" placeholder="name@gmail.com" class="w-full h-11 bg-canvas border border-line rounded-2xl px-3 text-sm outline-none" />
          </div>
        </div>

        <div class="grid grid-cols-3 gap-2">
          <div class="col-span-2"><label class="text-muted block mb-1">ชื่อ–สกุล *</label><input type="text" value="${esc(d.name)}" oninput="APP.staffFormDraft.name=this.value;" placeholder="เช่น ครูสมชาย ใจกว้าง" class="w-full h-11 bg-canvas border border-line rounded-2xl px-3 text-sm outline-none" /></div>
          <div><label class="text-muted block mb-1">คำลงท้าย</label><select onchange="APP.staffFormDraft.particle=this.value;" class="w-full h-11 bg-canvas border border-line rounded-2xl px-2 text-sm outline-none"><option value="ค่ะ" ${d.particle==='ค่ะ'?'selected':''}>ค่ะ</option><option value="ครับ" ${d.particle==='ครับ'?'selected':''}>ครับ</option></select></div>
        </div>

        <div class="space-y-1.5">
          <label class="font-bold text-ink block">ตำแหน่งหน้าที่ (เลือกได้หลายข้อ)</label>
          <div class="grid grid-cols-2 gap-1.5">
            ${ROLES.map(r => {
              const on = d.roles.includes(r.id);
              return `
                <button type="button" onclick="APP.toggleStaffRoleOption('${r.id}')" class="p-2.5 rounded-2xl border text-left flex items-center gap-2 transition ${on ? 'text-white border-transparent' : 'bg-canvas text-ink border-line'}" style="${on ? `background:${r.color};` : ''}">
                  <i data-lucide="${on ? 'check-square' : 'square'}" class="w-4 h-4 shrink-0"></i>
                  <span class="font-semibold truncate">${r.label}</span>
                </button>
              `;
            }).join('')}
          </div>
        </div>

        ${hasDorm ? `
          <div class="grid grid-cols-3 gap-2 p-3 rounded-2xl bg-canvas/80 border border-line">
            <div class="col-span-2">
              <label class="font-semibold text-ink block mb-1">หอนอนที่รับผิดชอบ</label>
              <select onchange="APP.staffFormDraft.dormId=this.value;" class="w-full h-10 bg-white border border-line rounded-xl px-2.5 text-sm outline-none">
                ${DORMS.map(dm => `<option value="${dm.id}" ${d.dormId===dm.id?'selected':''}>หอ${dm.full}</option>`).join('')}
              </select>
            </div>
            <div>
              <label class="font-semibold text-ink block mb-1">ชุดเวรหอ</label>
              <input type="text" inputmode="numeric" value="${esc(d.dormTeam)}" oninput="APP.staffFormDraft.dormTeam=this.value;" placeholder="เช่น 1" class="w-full h-10 bg-white border border-line rounded-xl px-2.5 text-sm font-bold text-center outline-none tnums" />
            </div>
          </div>
        ` : ''}

        ${hasDuty ? `
          <div class="p-3 rounded-2xl bg-orange-50/70 border border-orange-200">
            <label class="font-semibold text-orange-950 block mb-1">ชุดเวรประจำวัน (ชุดที่ 1–${this.getDailyDutyTeamCount()})</label>
            <select onchange="APP.staffFormDraft.dailyDutyTeam=this.value;" class="w-full h-10 bg-white border border-orange-200 rounded-xl px-3 text-sm font-bold outline-none">
              <option value="">-- ยังไม่กำหนดชุดเวรประจำวัน --</option>
              ${this.getDailyDutyTeamRange().map(n => `<option value="${n}" ${String(d.dailyDutyTeam)===String(n)?'selected':''}>เวรประจำวัน ชุดที่ ${n}</option>`).join('')}
            </select>
          </div>
        ` : ''}

        ${hasHomeroom ? `
          <div>
            <label class="font-semibold text-ink block mb-1">ห้องเรียนที่ประจำชั้น (หรือชื่อห้องคละ)</label>
            <input type="text" value="${esc(d.className)}" oninput="APP.staffFormDraft.className=this.value;" placeholder="เช่น ป.6/1 หรือ ออทิสติก 1" class="w-full h-11 bg-canvas border border-line rounded-2xl px-3 text-sm outline-none" />
          </div>
        ` : ''}

        <label class="flex items-center justify-between p-3 rounded-2xl bg-canvas border border-line font-semibold">
          <span>เปิดใช้งานสิทธิ์เข้าสู่ระบบ / แสดงในตารางเวร</span>
          <input type="checkbox" ${d.active?'checked':''} onchange="APP.staffFormDraft.active=this.checked;" class="w-5 h-5 accent-emerald-600" />
        </label>
      </div>
      <div class="p-4 bg-white border-t border-line sheet-safe-pb shrink-0 flex gap-2">
        ${d.isNoEmailOrigin ? `<button onclick="APP.deleteNoEmailStaff('${esc(d.origNoEmailId || d.staffId || d.origName)}')" class="h-12 px-4 rounded-2xl bg-rose-50 text-rose-700 font-semibold text-xs">ลบชื่อ</button>` : ''}
        <button onclick="APP.saveStaffForm()" class="flex-1 h-12 rounded-2xl bg-brand text-white font-display font-bold text-sm">บันทึกและซิงก์ StaffData</button>
      </div>
    `, true, false, true);
  },

  async deleteNoEmailStaff(origKey) {
    if (this.saving) return;
    this.saving = true;
    this.showSavingPill('กำลังลบรายชื่อบุคลากร...');
    try {
      const target = (this.staffDirectory?.noEmailStaff || []).find(x => x.id === origKey || x.staffId === origKey || x.name === origKey);
      const nextNoEmail = (this.staffDirectory?.noEmailStaff || []).filter(x => x !== target);
      await this.syncStaffDirectoryDoc(null, nextNoEmail);
      await this.syncRosterFromStaffData(null, nextNoEmail, []);
      this.closeSheet(true);
      if (target?.staffId) {
        await this.callBridgePushStaffBatch([{ staffId: target.staffId, active: false }]);
      }
      this.toast('ลบรายชื่อออกจากระบบและปิดใช้งานใน StaffData แล้วค่ะ', 'info');
    } catch (err) {
      this.toast(`ลบรายชื่อไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.saving = false;
      this.hideSavingPill();
    }
  },

  async saveStaffForm() {
    if (this.saving) return;
    const d = this.staffFormDraft;
    const staffId = (d.staffId || '').trim() || this.generateNextStaffId();
    const name = (d.name || '').trim();
    const email = (d.email || '').trim().toLowerCase();
    if (!name) return this.toast('กรุณากรอกชื่อ–สกุลให้ครบค่ะ', 'error');
    if (email && !email.includes('@')) return this.toast('รูปแบบอีเมลไม่ถูกต้องค่ะ', 'error');

    this.saving = true;
    this.showSavingPill('กำลังบันทึกตำแหน่งและซิงก์ StaffData...');
    try {
      const roles = d.roles.length ? d.roles : ['general'];
      const hasDorm = roles.includes('dorm');
      const hasDuty = roles.includes('duty');
      const hasHr = roles.includes('homeroom');

      const commonFields = {
        staffId,
        name,
        roles,
        dormId: hasDorm ? d.dormId : '',
        dormTeam: hasDorm ? String(d.dormTeam || '').replace(/[^\d]/g, '') : '',
        dailyDutyTeam: hasDuty ? String(d.dailyDutyTeam || '').replace(/[^\d]/g, '') : '',
        className: hasHr ? d.className.trim() : '',
        particle: d.particle || 'ค่ะ',
        active: Boolean(d.active)
      };

      const renamePairs = (d.origName && d.origName !== name) ? [{ oldName: d.origName, newName: name }] : [];
      const updatedEmailMap = {};
      this.staffList.forEach(u => { updatedEmailMap[u.id] = { ...u }; });
      let nextNoEmail = [...(this.staffDirectory?.noEmailStaff || [])];

      if (email) {
        const payload = { role: roles[0], ...commonFields };
        await FB.saveDocMerge(['users', email], payload);
        if (!d.isNoEmailOrigin && d.origEmail && d.origEmail !== email) {
          await FB.saveDocMerge(['users', d.origEmail], { active: false });
          if (updatedEmailMap[d.origEmail]) updatedEmailMap[d.origEmail].active = false;
        }
        updatedEmailMap[email] = { id: email, ...payload };
        nextNoEmail = nextNoEmail.filter(x =>
          String(x.staffId || '').toUpperCase() !== staffId.toUpperCase() &&
          x.id !== d.origNoEmailId &&
          x.name !== d.origName
        );
        await this.syncStaffDirectoryDoc({ email, ...payload }, nextNoEmail);
      } else {
        if (!d.isNoEmailOrigin && d.origEmail) {
          await FB.saveDocMerge(['users', d.origEmail], { active: false });
          if (updatedEmailMap[d.origEmail]) updatedEmailMap[d.origEmail].active = false;
        }
        nextNoEmail = nextNoEmail.filter(x =>
          String(x.staffId || '').toUpperCase() !== staffId.toUpperCase() &&
          x.id !== d.origNoEmailId &&
          x.name !== d.origName
        );
        const item = { id: d.origNoEmailId || `noemail_${staffId}`, ...commonFields };
        nextNoEmail.push(item);
        await this.syncStaffDirectoryDoc(null, nextNoEmail);
      }

      await this.syncRosterFromStaffData(Object.values(updatedEmailMap), nextNoEmail, renamePairs);
      this.closeSheet(true);

      const sheetRes = await this.callBridgePushStaffBatch([{
        staffId,
        createIfMissing: true,
        name,
        email,
        rolesText: this.rolesToThaiText(roles),
        dormId: commonFields.dormId,
        dormTeam: commonFields.dormTeam,
        dailyDutyTeam: commonFields.dailyDutyTeam,
        className: commonFields.className,
        particle: commonFields.particle,
        active: commonFields.active
      }]);

      await FB.logAudit(`บันทึกตำแหน่ง [${staffId}] ${name} → ${this.rolesToThaiText(roles)}`);
      this.toast(
        sheetRes.sheetOk ? `บันทึก [${staffId}] ${name} และซิงก์ลง StaffData เรียบร้อยแล้วค่ะ` : 'บันทึกในระบบเรียบร้อยแล้วค่ะ',
        'success'
      );
    } catch (err) {
      this.toast(`บันทึกไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.saving = false;
      this.hideSavingPill();
    }
  },

  renderAdminAudit(root) {
    this.renderAdminOverview(root);
  },

  renderAdminOverview(root) {
    const d = this.settingsDraft || DEFAULT_CONFIG;
    const needSeed = this.configLoaded && !this.config;
    const isConnected = Boolean((d.gasBridgeUrl || '').trim());
    const sum = this.syncMeta?.summary || {};
    const unlockEntries = Object.entries(this.unlocks || {});
    const retryQueue = FB.getRetryQueue();
    const pendingReqs = this.profileRequests || [];
    const totalInbox = pendingReqs.length + retryQueue.length;

    const filteredLogs = (this.auditLogs || []).filter(a => {
      const act = String(a.action || '');
      if (this.auditFilter === 'flag') return Boolean(a.flag);
      if (this.auditFilter === 'staff') return act.includes('สิทธิ์') || act.includes('บุคลากร') || act.includes('นอนหอแทน');
      if (this.auditFilter === 'sync') return act.includes('ซิงก์') || act.includes('StaffData') || act.includes('StudentData');
      return true;
    });

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        ${needSeed ? `
          <section class="hero-brand text-white rounded-3xl p-4 plp-elevated space-y-3">
            <h2 class="font-bold text-base">เริ่มต้นใช้งานฐานข้อมูลครั้งแรก</h2>
            <p class="text-white/85">กดปุ่มด้านล่าง 1 ครั้งเพื่อสร้างค่าเริ่มต้นและตารางเวรในระบบค่ะ</p>
            <button type="button" onclick="APP.seedInitialDatabase()" class="w-full h-11 rounded-2xl bg-white text-ink font-bold text-sm">ติดตั้งข้อมูลตั้งต้นลงระบบ</button>
          </section>
        ` : ''}

        <!-- แถบสถานะระบบ 1 บรรทัด (แตะไปแท็บระบบ) -->
        <button type="button" onclick="APP.adminTab='system';APP.render();" class="w-full soft-card px-4 py-3 flex items-center justify-between gap-2 text-left active:bg-[#FAFBFD] transition">
          <div class="flex items-center gap-2.5 min-w-0">
            <span class="w-2 h-2 rounded-full shrink-0 ${isConnected ? 'bg-emerald-500' : 'bg-amber-500'}"></span>
            <span class="font-bold text-ink truncate">${isConnected ? 'เชื่อมชีตปกติ' : 'ยังไม่ตั้งค่าเชื่อมชีต'}</span>
            <span class="text-muted truncate tnums">· ปี ${esc(d.academicYear)}/${esc(d.term)}${sum.total ? ` · ${sum.total} คน` : ''}</span>
          </div>
          <i data-lucide="chevron-right" class="w-4 h-4 text-muted opacity-55 shrink-0"></i>
        </button>

        <!-- กล่องงานต้องดำเนินการ (คำขอรออนุมัติ + คิวค้างส่งชีต · ซ่อนอัตโนมัติถ้าเป็น 0) -->
        ${totalInbox > 0 ? `
          <div class="space-y-1.5">
            <p class="text-[11.5px] font-bold text-muted px-2 tnums">ต้องดำเนินการ (${totalInbox})</p>
            <section class="soft-card overflow-hidden divide-y divide-line/60">
              ${retryQueue.length ? `
                <div class="px-4 py-3 bg-rose-50/55 flex items-center justify-between gap-3">
                  <div class="flex items-center gap-3 min-w-0">
                    <span class="w-8 h-8 rounded-[10px] bg-rose-100 text-rose-600 flex items-center justify-center shrink-0"><i data-lucide="wifi-off" class="w-4 h-4"></i></span>
                    <div class="min-w-0">
                      <p class="font-bold text-sm text-rose-800 truncate tnums">คิวส่งลงตารางค้างอยู่ ${retryQueue.length} รายการ</p>
                      <p class="text-[11px] text-rose-700/85 truncate">แตะเพื่อส่งข้อมูลค้างลง Google Sheets</p>
                    </div>
                  </div>
                  <button type="button" onclick="APP.manualFlushRetryQueue()" class="shrink-0 px-3 py-1.5 rounded-xl bg-rose-600 text-white font-bold text-[11px]">ส่งซ้ำ</button>
                </div>
              ` : ''}

              ${pendingReqs.map(req => {
                const isSub = req.requestType === 'SUB_DORM';
                const isNew = req.requestType === 'NEW_ACCESS';
                const subLine = isSub
                  ? `ขอนอนหอแทน หอ${getDorm(req.requestedDormId).short} (${formatThaiDate(req.startDate)}–${formatThaiDate(req.endDate)})`
                  : isNew
                    ? `ขอสิทธิ์ผู้ใช้งานใหม่ · ${(req.requestedRoles||[]).map(id=>getRoleMeta(id).label).join(', ')}`
                    : `ขอแก้ไขข้อมูล · ${(req.requestedRoles||[]).map(id=>getRoleMeta(id).label).join(', ')}`;
                return `
                  <button type="button" onclick="APP.openApproveRequestSheet('${esc(req.id)}')" class="w-full px-4 py-3 bg-white flex items-center justify-between gap-3 text-left active:bg-[#F2F7FD] transition">
                    <div class="flex items-center gap-3 min-w-0">
                      <span class="w-8 h-8 rounded-[10px] bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                        <i data-lucide="${isSub ? 'bed-double' : isNew ? 'user-plus' : 'user-pen'}" class="w-4 h-4"></i>
                      </span>
                      <div class="min-w-0">
                        <p class="font-bold text-sm text-ink truncate">${esc(req.requestedName || req.currentName || req.requesterEmail)}</p>
                        <p class="text-[11px] text-amber-800 truncate mt-0.5">${esc(subLine)}</p>
                      </div>
                    </div>
                    <span class="shrink-0 px-2.5 py-1 rounded-full bg-[#E6F1F4] text-[#203A3C] font-bold text-[11px]">ตรวจ</span>
                  </button>
                `;
              }).join('')}
            </section>
          </div>
        ` : `
          <div class="soft-card px-4 py-3 flex items-center gap-2.5 text-muted">
            <span class="w-7 h-7 rounded-xl bg-[#E6F1F4] text-[#3F8897] flex items-center justify-center shrink-0"><i data-lucide="check-check" class="w-4 h-4"></i></span>
            <p class="font-medium text-xs text-ink/80">ไม่มีคำขอรออนุมัติหรือคิวซิงก์ค้างในขณะนี้</p>
          </div>
        `}

        <!-- ปลดล็อกแก้ย้อนหลัง (Midnight Auto-Lock) -->
        <div class="space-y-1.5">
          <div class="flex items-center justify-between px-2">
            <p class="text-[11.5px] font-bold text-muted">ปลดล็อกแก้ย้อนหลัง (Midnight Auto-Lock)</p>
            <button type="button" onclick="APP.openUnlockSheet()" class="text-[11.5px] font-bold text-[#3F8897]">+ ปลดล็อก</button>
          </div>
          <section class="soft-card overflow-hidden divide-y divide-line/60">
            ${unlockEntries.map(([k, u]) => `
              <div class="px-4 py-3 flex items-center justify-between gap-2.5">
                <div class="flex items-center gap-3 min-w-0">
                  <span class="w-8 h-8 rounded-[10px] bg-amber-50 text-amber-700 flex items-center justify-center shrink-0"><i data-lucide="lock-open" class="w-4 h-4"></i></span>
                  <div class="min-w-0">
                    <p class="font-bold text-sm text-ink truncate tnums">${esc(u.targetLabel)} · ${formatThaiDate(u.date)}</p>
                    <p class="text-[11px] text-muted truncate">${esc(u.note || 'ปลดล็อกแก้ไขย้อนหลังชั่วคราว')}</p>
                  </div>
                </div>
                <button type="button" onclick="APP.revokeUnlock('${esc(k)}')" class="shrink-0 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 font-bold text-[11px]">ปิดสิทธิ์</button>
              </div>
            `).join('') || `
              <div class="px-4 py-3.5 flex items-center justify-between gap-2">
                <span class="text-muted">ไม่มีรายการปลดล็อกที่เปิดค้างอยู่</span>
                <button type="button" onclick="APP.openUnlockSheet()" class="px-3 py-1.5 rounded-full bg-[#203A3C] text-white font-bold text-[11px]">+ ปลดล็อก</button>
              </div>
            `}
          </section>
        </div>

        <!-- ประวัติการทำงานล่าสุด (Audit Log) -->
        <div class="space-y-1.5">
          <p class="text-[11.5px] font-bold text-muted px-2">ประวัติการทำงานล่าสุด</p>
          <section class="soft-card p-3.5 space-y-2.5">
            <div class="flex gap-1.5 overflow-x-auto no-scrollbar">
              ${[['all','ทั้งหมด'],['flag','แจ้งเตือน'],['staff','บุคลากร'],['sync','ซิงก์ชีต']].map(([fk, fl]) => `
                <button type="button" onclick="APP.auditFilter='${fk}';APP.render();" class="shrink-0 h-8 px-3 rounded-full font-bold text-[11px] transition ${this.auditFilter===fk?'bg-[#203A3C] text-white':'bg-[#EBF1F6] text-ink'}">${fl}</button>
              `).join('')}
            </div>
            <div class="divide-y divide-line/60">
              ${filteredLogs.map(a => `
                <div class="py-2.5 first:pt-1 last:pb-0 ${a.flag ? 'bg-amber-50/60 -mx-2 px-2 rounded-xl my-1' : ''}">
                  <div class="flex items-center justify-between gap-2">
                    <b class="text-ink truncate">${esc(a.actor || '-')}</b>
                    <span class="text-[10.5px] text-muted tnums shrink-0">${formatTimestamp(a.createdAt)}</span>
                  </div>
                  <p class="mt-0.5 text-ink/85 leading-snug">${esc(a.action)}</p>
                </div>
              `).join('') || '<p class="text-center text-muted py-4">ไม่พบประวัติในตัวกรองนี้</p>'}
            </div>
          </section>
        </div>
      </div>
    `;
  },

  /* ======================================================================
   * คู่มือดูแลระบบ & คู่มือแต่ละบทบาท (พิมพ์ PDF ได้)
   * ====================================================================== */
  buildAdminManualHTML() {
    const cfg = this.getCfg();
    const admins = (this.staffList || []).filter(u => userHasRole(u, 'admin') && u.active !== false);
    const adminNames = admins.map(a => `${a.name || '-'} (${a.id})`).join(', ') || this.profile?.email || '-';
    const gasUrl = cfg.gasBridgeUrl ? cfg.gasBridgeUrl : 'ยังไม่ได้ตั้งค่า';
    const lastSync = this.syncMeta?.lastStudentSyncIso ? formatTimestamp(this.syncMeta.lastStudentSyncIso) : '-';
    const sum = this.syncMeta?.summary || {};
    const appUrl = window.location.origin + window.location.pathname;
    const ddCnt = this.getDailyDutyTeamCount();
    const termSpan = (cfg.termStartDate || cfg.termEndDate)
      ? `${cfg.termStartDate ? formatThaiDate(cfg.termStartDate) : '-'} – ${cfg.termEndDate ? formatThaiDate(cfg.termEndDate) : '-'}`
      : 'ยังไม่ได้กำหนดช่วงวันในตั้งค่า';

    const linkOrDash = (url) => url
      ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer" class="underline text-[#3F8897] break-all">${esc(url)}</a>`
      : '<span class="text-slate-400">ยังไม่ได้ระบุ (เพิ่มได้ที่แท็บ ระบบ → เชื่อมต่อ GAS Bridge & คลังเอกสาร)</span>';

    return `
      <div class="space-y-4 text-xs text-ink leading-relaxed">
        <!-- ส่วนหัวเอกสาร -->
        <div class="manual-break p-4 rounded-2xl border border-[#C3DCE2] bg-[#E6F1F4]/60 space-y-1.5">
          <p class="text-[11px] font-bold text-[#3F8897]">คู่มือดูแลระบบและส่งมอบงานผู้ดูแลระบบ (Admin Operations & Handover Manual · v4.9.18)</p>
          <h1 class="font-display font-bold text-lg text-[#203A3C]">PLP Care — ระบบดูแลนักเรียน</h1>
          <p class="text-ink font-semibold">${esc(cfg.schoolName)} · ปีการศึกษา ${esc(cfg.academicYear)} ภาคเรียนที่ ${esc(cfg.term)}</p>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-1 pt-1 text-[11px] text-muted">
            <p>• <b>ช่วงภาคเรียน:</b> ${esc(termSpan)}</p>
            <p>• <b>ผู้อำนวยการ:</b> ${esc(cfg.directorName || 'ยังไม่ได้ระบุ')}</p>
            <p>• <b>ผู้ดูแลระบบปัจจุบัน:</b> ${esc(adminNames)}</p>
            <p>• <b>สถานะซิงก์ล่าสุด:</b> ${esc(lastSync)} (${sum.total || 0} คน)</p>
            <p>• <b>จัดพิมพ์เมื่อ:</b> ${formatThaiDate(todayISO(), true)}</p>
          </div>
        </div>

        <!-- บทที่ 1: รู้จักระบบ 4 เสาหลัก -->
        <section class="manual-break p-4 rounded-2xl border border-line bg-white space-y-2.5">
          <h2 class="font-display font-bold text-sm text-[#203A3C] border-b border-line pb-1.5">บทที่ 1: รู้จักระบบ "4 เสาหลัก" (เข้าใจได้ใน 3 นาที ไม่ต้องรู้โค้ด)</h2>
          <p>ระบบ <b>PLP Care</b> ทำงานแบบ <b>ไม่เสียค่าใช้จ่ายรายเดือน (No-Cost Architecture)</b> โดยเชื่อม 4 บริการฟรีเข้าด้วยกัน:</p>
          <div class="overflow-x-auto">
            <table class="w-full border-collapse text-[11px]">
              <thead>
                <tr class="bg-[#F2F7FD] text-left">
                  <th class="border border-line px-2.5 py-1.5 font-bold">เสาหลัก</th>
                  <th class="border border-line px-2.5 py-1.5 font-bold">เปรียบเทียบ</th>
                  <th class="border border-line px-2.5 py-1.5 font-bold">หน้าที่ในระบบ</th>
                  <th class="border border-line px-2.5 py-1.5 font-bold">เข้าเมื่อไหร่</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td class="border border-line px-2.5 py-1.5 font-bold">1. GitHub Pages</td>
                  <td class="border border-line px-2.5 py-1.5">หน้าร้าน / ตัวแอป</td>
                  <td class="border border-line px-2.5 py-1.5">เก็บไฟล์หน้าเว็บและเผยแพร่เป็นลิงก์ให้ครูเปิดใช้งาน</td>
                  <td class="border border-line px-2.5 py-1.5">เมื่ออัปเดตเวอร์ชันหรือเพิ่มแอดมิน</td>
                </tr>
                <tr>
                  <td class="border border-line px-2.5 py-1.5 font-bold">2. Firebase</td>
                  <td class="border border-line px-2.5 py-1.5">สมุดจดงาน + รปภ.</td>
                  <td class="border border-line px-2.5 py-1.5">ล็อกอิน Google, ตรวจสิทธิ์อีเมล, เก็บยอดเช็คชื่อ/ไข้/ยา/เวรรายวันแบบสด</td>
                  <td class="border border-line px-2.5 py-1.5">เมื่อโอนสิทธิ์ Owner หรือแก้ Rules</td>
                </tr>
                <tr>
                  <td class="border border-line px-2.5 py-1.5 font-bold">3. Google Sheets</td>
                  <td class="border border-line px-2.5 py-1.5">ตู้เอกสารทะเบียนหลัก</td>
                  <td class="border border-line px-2.5 py-1.5">เก็บทะเบียนนักเรียน (<code>StudentData</code>), ครู (<code>StaffData</code>) และประวัติเจ็บป่วยถาวร</td>
                  <td class="border border-line px-2.5 py-1.5">เมื่อย้ายเข้า–ออก, เปลี่ยนยา/ตำแหน่ง</td>
                </tr>
                <tr>
                  <td class="border border-line px-2.5 py-1.5 font-bold">4. Apps Script</td>
                  <td class="border border-line px-2.5 py-1.5">บุรุษไปรษณีย์</td>
                  <td class="border border-line px-2.5 py-1.5">สคริปต์ <code>Code.gs</code> คอยดึง–ส่งข้อมูลไปกลับระหว่างแอปกับชีต</td>
                  <td class="border border-line px-2.5 py-1.5">เมื่อโอนบัญชีเจ้าของชีต</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="p-2.5 rounded-xl bg-[#F2F7FD] text-[11px] text-muted"><b>การคุมโควตาฟรี:</b> ควรทำ <b>ปิดปีการศึกษา (Year-End Archive)</b> ปีละ 1 ครั้ง เพื่อล้างข้อมูลรายวันปีเก่าออกจาก Firebase โดยประวัติฉบับเต็มใน Google Sheets และกราฟรายเดือนจะยังคงอยู่ครบ 100%</p>
        </section>

        <!-- บทที่ 2: แผนผังไฟล์ทั้งหมด -->
        <section class="manual-break p-4 rounded-2xl border border-line bg-white space-y-2.5">
          <h2 class="font-display font-bold text-sm text-[#203A3C] border-b border-line pb-1.5">บทที่ 2: แผนผังไฟล์ทั้งหมดบน GitHub (ไฟล์ไหนทำอะไร)</h2>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
            <div class="p-3 rounded-xl bg-[#F2F7FD] space-y-1">
              <p class="font-bold text-[#203A3C]">โฟลเดอร์หลัก (Root /) & ธีม</p>
              <p>• <code>index.html</code> — เปลือกแอปหลัก, หน้าล็อกอิน, แถบนำทาง และตัวโหลดโมดูล</p>
              <p>• <code>sw.js</code> — ตัวจัดการแคช PWA (ขยับเลขเวอร์ชันทุกครั้งที่อัปเดต)</p>
              <p>• <code>manifest.json</code> + <code>icons/</code> — ชื่อและไอคอนเวลาติดตั้งลงมือถือ</p>
              <p>• <code>css/plp-design-system.css</code> — ชุดสีและรูปแบบปุ่มกลางของแอป</p>
            </div>
            <div class="p-3 rounded-xl bg-[#F2F7FD] space-y-1">
              <p class="font-bold text-[#203A3C]">โฟลเดอร์ js/ — แกนกลาง & หน้างานครู</p>
              <p>• <code>firebase-core.js</code> — <b>กุญแจเชื่อมต่อ Firebase</b> + คิวส่งข้อมูลตอนเน็ตหลุด</p>
              <p>• <code>shared-utils.js</code> — ค่ากลาง (6 หอนอน, ตำแหน่ง, สูตรวัน/เวร)</p>
              <p>• <code>plp-ui-core.js</code> / <code>sandbox-mode.js</code> / <code>user-manuals.js</code></p>
              <p>• <code>role-dorm.js</code>, <code>role-duty.js</code>, <code>role-homeroom.js</code>, <code>role-nurse.js</code>, <code>role-gov.js</code></p>
            </div>
          </div>
          <div class="p-3 rounded-xl bg-[#E6F1F4]/60 space-y-1 text-[11px]">
            <p class="font-bold text-[#203A3C]">โฟลเดอร์ js/ — 4 โมดูลเฉพาะผู้ดูแลระบบ (โหลดเฉพาะตอนแอดมินล็อกอิน)</p>
            <p>• <code>role-admin.js</code> — หน้าแอดมิน 4 แท็บหลัก (ภาพรวม, ตารางเวร, บุคลากร, ระบบ และคู่มือนี้)</p>
            <p>• <code>admin-sheet-sync.js</code> — ระบบซิงก์ <code>StudentData</code>, <code>StaffData</code> (อิง <code>staffId</code>) และประวัติเรือนพยาบาล</p>
            <p>• <code>admin-excel-import.js</code> — นำเข้าเช็คชื่อ Excel 5 แท็บ + แกะโน้ต <code>dormlog</code> 4 ชั้น + ยุบรวมชื่อซ้ำ</p>
            <p>• <code>admin-maintenance.js</code> — ซ่อมข้อมูลโรคติดต่อ 3 แหล่ง, Custom Reset และ Year-End Archive</p>
          </div>
          <div class="p-2.5 rounded-xl bg-amber-50/80 border border-amber-200/80 text-[11px] text-amber-950 space-y-0.5">
            <p class="font-bold">กฎเหล็กเวลาอัปโหลดไฟล์ขึ้น GitHub:</p>
            <p>1) ห้ามเปลี่ยนชื่อไฟล์หรือย้ายโฟลเดอร์ · 2) ทุกครั้งที่อัปไฟล์ใหม่ให้ขยับเลข <code>CACHE_NAME</code> ใน <code>sw.js</code> ขึ้น 1 ขั้น · 3) ระวังอย่าทับค่า <code>firebaseConfig</code> ใน <code>js/firebase-core.js</code></p>
          </div>
        </section>

        <!-- บทที่ 3: Config อยู่ตรงไหนบ้าง -->
        <section class="manual-break p-4 rounded-2xl border border-line bg-white space-y-2.5">
          <h2 class="font-display font-bold text-sm text-[#203A3C] border-b border-line pb-1.5">บทที่ 3: การตั้งค่า (Config) ทั้งหมดอยู่ตรงไหน?</h2>
          <div class="space-y-2 text-[11px]">
            <div class="p-3 rounded-xl bg-[#F2F7FD] space-y-1">
              <p class="font-bold text-[#203A3C]">ระดับที่ 1: ตั้งค่าจากหน้าเว็บได้ทันที (90% ของงาน — แท็บ "ระบบ")</p>
              <p>• <b>โรงเรียน ภาคเรียน & ผู้ลงนาม:</b> ชื่อโรงเรียน, ปี/เทอม, วันเปิด–ปิดเทอม (ตั้งต้นสร้างรอบเวร), ชื่อ ผอ. (เติมในรายงาน Word อัตโนมัติ)</p>
              <p>• <b>เวลาปฏิบัติงาน & ชุดเวร:</b> เวลาตัดรอบเช้า/เย็นหอ, ตัดมาสาย (${esc(cfg.lateTime)}), เลิกเรียน (${esc(cfg.dismissalTime)}), ปิดเรือนพยาบาล (${esc(cfg.infirmaryCloseTime)}), เปลี่ยนเวรอาทิตย์ (${esc(cfg.sundayShiftTime)}), จำนวนชุดเวรประจำวัน (${ddCnt} ชุด)</p>
              <p>• <b>เกณฑ์สุขภาพ & โรคเฝ้าระวัง:</b> เกณฑ์มีไข้ (${esc(cfg.feverThreshold)}°C), วันตรวจ ATK (${esc(cfg.atkReturnDays)} วัน), เวลานอน–ตื่น, รายชื่อ รพ., กลุ่มอาการ, โรคเฝ้าระวัง & เกณฑ์ระบาด และปฏิทินวันหยุด</p>
            </div>
            <div class="p-3 rounded-xl bg-[#F2F7FD] space-y-1">
              <p class="font-bold text-[#203A3C]">ระดับที่ 2: ตัวเชื่อม Google Sheets (แท็บ "ระบบ" → เชื่อมต่อ GAS Bridge & คลังเอกสาร)</p>
              <p>• <b>GAS Web App URL:</b> ลิงก์ลงท้ายด้วย <code>/exec</code> ที่ได้จากการ Deploy ใน Apps Script</p>
              <p>• <b>Bridge Secret:</b> รหัสลับที่ต้องตรงกันทั้งหน้าเว็บและไฟล์ <code>Code.gs</code></p>
              <p>• <b>แท็บชีตที่เชื่อมอยู่:</b> <code>StudentData</code> (นักเรียน) · <code>StaffData</code> (ครูอิง <code>staffId</code> ซิงก์สองทาง) · <code>บันทึกเจ็บป่วย_App</code> + <code>PathogenLogs</code></p>
            </div>
            <div class="p-3 rounded-xl bg-[#F2F7FD] space-y-1">
              <p class="font-bold text-[#203A3C]">ระดับที่ 3: ตั้งค่าหลังบ้าน (แตะเฉพาะตอนสร้างใหม่หรือโอนสิทธิ์)</p>
              <p>• <b>Firebase Authentication:</b> เปิด Google Sign-in และเพิ่มโดเมนเว็บใน <i>Authorized domains</i></p>
              <p>• <b>Firestore Security Rules:</b> กติกาสิทธิ์อ่าน–เขียนตามอีเมลและตำแหน่ง</p>
              <p>• <b>Apps Script Triggers:</b> รันฟังก์ชัน <code>setupAutoSyncTriggers</code> 1 ครั้งหลัง Deploy เพื่อให้ซิงก์อัตโนมัติทำงาน</p>
              <p>• <b>พาเลตสี 6 หอนอน:</b> ${DORMS.map(dm => `<span class="inline-flex items-center gap-1 mr-2"><span class="w-2 h-2 rounded-full inline-block" style="background:${dm.main};"></span>${dm.short} (${dm.name})</span>`).join('')}</p>
            </div>
          </div>
        </section>

        <!-- บทที่ 4: คู่มือปฏิบัติงานแบบจับมือทำ -->
        <section class="manual-break p-4 rounded-2xl border border-line bg-white space-y-2.5">
          <h2 class="font-display font-bold text-sm text-[#203A3C] border-b border-line pb-1.5">บทที่ 4: คู่มือปฏิบัติงานตามจังหวะเวลาจริง (จับมือทำ)</h2>
          <div class="space-y-2 text-[11px]">
            <div>
              <p class="font-bold text-[#203A3C]">1) งานรายวัน (แท็บ 1: ภาพรวม)</p>
              <ul class="list-disc pl-4 space-y-0.5 mt-0.5">
                <li><b>คำขอรออนุมัติ:</b> แตะรายการในกล่อง "ต้องดำเนินการ" → ตรวจรายละเอียด → กดอนุมัติ (ถ้าเป็นผู้ใช้งานใหม่ที่มีชื่อเดิมแบบไม่มีอีเมล ให้เลือกผูกเข้าชื่อเดิมเพื่อไม่ให้ซ้ำ)</li>
                <li><b>ปลดล็อกแก้ย้อนหลัง:</b> ระบบล็อกข้อมูลวันเก่าอัตโนมัติเวลา 00:00 น. หากครูต้องแก้ย้อนหลัง กด <b>+ ปลดล็อก</b> → เลือกวัน/หอ → เสร็จแล้วกด <b>ปิดสิทธิ์</b></li>
                <li><b>คิวส่งชีตค้าง:</b> หากขึ้นแถบสีแดง กดปุ่ม <b>ส่งซ้ำ</b> เพื่อดันข้อมูลค้างลง Google Sheets</li>
              </ul>
            </div>
            <div>
              <p class="font-bold text-[#203A3C]">2) จัดการบุคลากรและเวร (แท็บ 2: ตารางเวร · แท็บ 3: บุคลากร)</p>
              <ul class="list-disc pl-4 space-y-0.5 mt-0.5">
                <li><b>เพิ่ม/แก้ครู:</b> แท็บ <b>บุคลากร</b> → กด <b>+ เพิ่ม</b> หรือแตะ <b>⋯</b> เพื่อแก้ไขหลายคนพร้อมกัน (Batch Edit) หรือซิงก์ <code>StaffData</code> สองทาง</li>
                <li><b>จัดเวร:</b> แท็บ <b>ตารางเวร</b> → สลับดู <code>ปฏิทิน</code> · <code>เวรหอนอน</code> · <code>เวร ${ddCnt} ชุด</code> และแตะปุ่ม <b>⋯</b> เพื่อสร้างรอบเวรทั้งเทอม, ทดสอบเปลี่ยนเวรอาทิตย์ หรือมอบหมายครูนอนหอแทน</li>
              </ul>
            </div>
            <div>
              <p class="font-bold text-[#203A3C]">3) งานเปิดภาคเรียน (เทอมละ 1 ครั้ง — เรียง 1→5)</p>
              <ol class="list-decimal pl-4 space-y-0.5 mt-0.5">
                <li>แท็บ <b>ระบบ</b> → <code>เชื่อมต่อ GAS Bridge & คลังเอกสาร</code> → กด <b>สำรอง (.json)</b> เก็บไว้ 1 ไฟล์</li>
                <li>แท็บ <b>ระบบ</b> → <code>โรงเรียน ภาคเรียน & ผู้ลงนาม</code> → เปลี่ยนปี/เทอม และวันเปิด–ปิดเทอม</li>
                <li>แท็บ <b>ระบบ</b> → <code>ปฏิทินวันหยุด</code> → กดเพิ่มวันหยุดราชการไทย และเพิ่มช่วงปิดเทอม</li>
                <li>อัปเดตชีต <code>StudentData</code> ให้เรียบร้อย → แท็บ <b>ระบบ</b> → กด <b>อัปเดตรายชื่อนักเรียนเดี๋ยวนี้</b></li>
                <li>แท็บ <b>ตารางเวร</b> → ตรวจชุดเวร → แตะ <b>⋯</b> → กด <b>สร้างรอบเวรทั้งภาคเรียน</b> แล้วบันทึก</li>
              </ol>
            </div>
            <div>
              <p class="font-bold text-[#203A3C]">4) งานปิดปีการศึกษา (ปีละ 1 ครั้ง)</p>
              <ol class="list-decimal pl-4 space-y-0.5 mt-0.5">
                <li>ให้ครูพยาบาลและธุรการกด <b>ส่งออก Excel (.xlsx)</b> เก็บสำรองเข้าแฟ้มโรงเรียนก่อน</li>
                <li>ตรวจแท็บ <b>ภาพรวม</b> ว่าคิวส่งชีตค้างเป็น 0 รายการ</li>
                <li>แท็บ <b>ระบบ</b> → <code>รีเซตข้อมูลและปิดปีการศึกษา</code> → <b>ปิดปีการศึกษา (Year-End Archive)</b> → เลือกวันตัดรอบ → ตรวจนับเอกสาร → พิมพ์ <b>ยืนยัน</b></li>
                <li>กดปุ่ม <b>รีเซ็ตสถานะตั้งต้นหอนอนทั้ง 6 หอ</b> เพื่อเตรียมต้อนรับนักเรียนปีการศึกษาใหม่</li>
              </ol>
            </div>
          </div>
        </section>

        <!-- บทที่ 5: แก้ปัญหาเฉพาะหน้า -->
        <section class="manual-break p-4 rounded-2xl border border-line bg-white space-y-2">
          <h2 class="font-display font-bold text-sm text-[#203A3C] border-b border-line pb-1.5">บทที่ 5: คู่มือแก้ปัญหาเฉพาะหน้า (เจออาการนี้ กดตรงไหน?)</h2>
          <div class="overflow-x-auto">
            <table class="w-full border-collapse text-[11px]">
              <thead>
                <tr class="bg-[#F2F7FD] text-left">
                  <th class="border border-line px-2 py-1.5 font-bold w-[28%]">อาการที่พบ</th>
                  <th class="border border-line px-2 py-1.5 font-bold w-[27%]">สาเหตุหลัก</th>
                  <th class="border border-line px-2 py-1.5 font-bold">วิธีแก้ทีละขั้น</th>
                </tr>
              </thead>
              <tbody>
                <tr><td class="border border-line px-2 py-1.5 font-semibold">ไม่เห็นฟีเจอร์ใหม่ / จอค้างรุ่นเก่า</td><td class="border border-line px-2 py-1.5">แคช PWA ในมือถือยังไม่รีเฟรช</td><td class="border border-line px-2 py-1.5">ปิดแอปแล้วเปิดใหม่ 1–2 ครั้ง หรือรีเฟรชหน้าเว็บ (ถ้ายังไม่หายให้ล้างแคชเบราว์เซอร์)</td></tr>
                <tr><td class="border border-line px-2 py-1.5 font-semibold">ล็อกอิน Google ใน LINE ไม่ได้</td><td class="border border-line px-2 py-1.5">เบราว์เซอร์ใน LINE บล็อก Google Login</td><td class="border border-line px-2 py-1.5">แตะจุด 3 จุดมุมขวาใน LINE → เลือก <b>เปิดในเบราว์เซอร์เริ่มต้น</b> (Chrome / Safari)</td></tr>
                <tr><td class="border border-line px-2 py-1.5 font-semibold">ขึ้นหน้า "ไม่มีสิทธิ์" ทั้งที่เพิ่มแล้ว</td><td class="border border-line px-2 py-1.5">อีเมลสะกดผิด หรือปิดสวิตช์ใช้งานไว้</td><td class="border border-line px-2 py-1.5">แท็บ <b>บุคลากร</b> → ค้นหาชื่อ → ตรวจสะกดอีเมล (ตัวพิมพ์เล็ก) และติ๊กเปิดใช้งาน</td></tr>
                <tr><td class="border border-line px-2 py-1.5 font-semibold">แก้ชื่อเด็กในชีตแล้วไม่ขึ้นแอป</td><td class="border border-line px-2 py-1.5">ยังไม่ครบรอบซิงก์ หรือลิงก์ GAS หลุด</td><td class="border border-line px-2 py-1.5">แท็บ <b>ระบบ</b> → <code>เชื่อมต่อ GAS Bridge</code> กดทดสอบ → แล้วกด <b>อัปเดตรายชื่อนักเรียนเดี๋ยวนี้</b></td></tr>
                <tr><td class="border border-line px-2 py-1.5 font-semibold">กราฟเรือนพยาบาลไม่ตรงยอดจริง</td><td class="border border-line px-2 py-1.5">มีการแก้เคสย้อนหลังในชีตโดยตรง</td><td class="border border-line px-2 py-1.5">แท็บ <b>ระบบ</b> → <code>ประวัติเรือนพยาบาล & สถิติเดือน</code> → กด <b>คำนวณสถิติรายเดือนใหม่</b></td></tr>
                <tr><td class="border border-line px-2 py-1.5 font-semibold">ยอดโรคติดต่อในแอปกับชีตไม่ตรง</td><td class="border border-line px-2 py-1.5">มีเคสที่แก้ไขหรือเอาติ๊กโรคออก</td><td class="border border-line px-2 py-1.5">แท็บ <b>ระบบ</b> → กด <b>ตรวจสอบและซ่อมข้อมูลโรคติดต่อ</b> → ยืนยันซิงก์ทั้ง 3 แหล่ง</td></tr>
                <tr><td class="border border-line px-2 py-1.5 font-semibold">กรอกข้อมูลวันนี้พลาด อยากล้าง</td><td class="border border-line px-2 py-1.5">ทดลองกดหรือเช็คผิดหอ/ผิดวัน</td><td class="border border-line px-2 py-1.5">แท็บ <b>ระบบ</b> → <code>รีเซตข้อมูลและปิดปีการศึกษา</code> → <b>Custom Reset</b> ติ๊กเฉพาะช่องที่ต้องการ</td></tr>
              </tbody>
            </table>
          </div>
        </section>

        <!-- บทที่ 6: เช็กลิสต์ส่งมอบงาน & ตารางอ้างอิง -->
        <section class="manual-break p-4 rounded-2xl border border-line bg-white space-y-3">
          <h2 class="font-display font-bold text-sm text-[#203A3C] border-b border-line pb-1.5">บทที่ 6: เช็กลิสต์ส่งมอบสิทธิ์เมื่อเปลี่ยนมือแอดมิน (5 ขั้นตอน)</h2>
          <ol class="list-decimal pl-4 space-y-1.5 text-[11px]">
            <li><b>[ &nbsp; ] สิทธิ์ในตัวเว็บแอป PLP Care:</b> เพิ่มอีเมลแอดมินใหม่ในแท็บ <b>บุคลากร</b> และติ๊กตำแหน่ง <b>ผู้ดูแลระบบ</b> แล้วให้ลองล็อกอินเข้าหน้าแอดมินให้สำเร็จ</li>
            <li><b>[ &nbsp; ] สิทธิ์ฐานข้อมูล (Firebase Console):</b> เข้า <i>Project Settings → Users and permissions</i> → เพิ่มอีเมลแอดมินใหม่เป็นระดับ <b>Owner</b></li>
            <li><b>[ &nbsp; ] สิทธิ์โค้ดหน้าเว็บ (GitHub):</b> เข้า Repo → <i>Settings → Collaborators</i> → เพิ่มบัญชี GitHub ของแอดมินใหม่</li>
            <li><b>[ &nbsp; ] สิทธิ์แฟ้มข้อมูล (Google Drive & Sheets):</b> แชร์สิทธิ์ <b>Editor</b> (หรือโอน Owner) ให้ครบทุกไฟล์ (<code>StudentData</code>, <code>StaffData</code>, ชีตพยาบาล, โฟลเดอร์รูปนักเรียน)</li>
            <li><b>[ &nbsp; ] โอนการทำงาน Apps Script:</b> ให้แอดมินใหม่เปิด Apps Script → <b>Deploy → New deployment</b> (Execute as: <b>Me</b>, Who has access: <b>Anyone</b>) → นำ URL ใหม่วางในแท็บ <b>ระบบ → เชื่อมต่อ GAS Bridge</b> → กดทดสอบจนขึ้นสีเขียว → กลับไปรัน <code>setupAutoSyncTriggers</code> 1 ครั้ง</li>
          </ol>

          <div class="pt-1 space-y-1.5">
            <p class="font-bold text-[#203A3C] text-xs">ตารางอ้างอิงทรัพยากรและบันทึกการส่งมอบ (ดึงจากระบบอัตโนมัติ)</p>
            <table class="w-full border-collapse text-[11px]">
              <tbody>
                <tr><td class="border border-line px-2.5 py-1.5 font-bold bg-[#F2F7FD] w-[32%]">ลิงก์เว็บแอป (GitHub Pages)</td><td class="border border-line px-2.5 py-1.5 break-all">${esc(appUrl)}</td></tr>
                <tr><td class="border border-line px-2.5 py-1.5 font-bold bg-[#F2F7FD]">Firebase Project ID</td><td class="border border-line px-2.5 py-1.5 font-semibold">${esc(FB.projectId || 'ตรวจสอบใน js/firebase-core.js')}</td></tr>
                <tr><td class="border border-line px-2.5 py-1.5 font-bold bg-[#F2F7FD]">GAS Web App URL ปัจจุบัน</td><td class="border border-line px-2.5 py-1.5 break-all">${esc(gasUrl)}</td></tr>
                <tr><td class="border border-line px-2.5 py-1.5 font-bold bg-[#F2F7FD]">Google Sheets: StudentData</td><td class="border border-line px-2.5 py-1.5">${linkOrDash(cfg.studentSheetUrl)}</td></tr>
                <tr><td class="border border-line px-2.5 py-1.5 font-bold bg-[#F2F7FD]">Google Sheets: StaffData</td><td class="border border-line px-2.5 py-1.5">${linkOrDash(cfg.staffSheetUrl)}</td></tr>
                <tr><td class="border border-line px-2.5 py-1.5 font-bold bg-[#F2F7FD]">Google Sheets: เรือนพยาบาล</td><td class="border border-line px-2.5 py-1.5">${linkOrDash(cfg.infirmarySheetUrl)}</td></tr>
                <tr><td class="border border-line px-2.5 py-1.5 font-bold bg-[#F2F7FD]">Drive: โฟลเดอร์รูปนักเรียน</td><td class="border border-line px-2.5 py-1.5">${linkOrDash(cfg.photoDriveUrl)}</td></tr>
                <tr><td class="border border-line px-2.5 py-1.5 font-bold bg-[#F2F7FD]">GitHub Repository</td><td class="border border-line px-2.5 py-1.5">${linkOrDash(cfg.githubRepoUrl)}</td></tr>
                <tr><td class="border border-line px-2.5 py-1.5 font-bold bg-[#F2F7FD]">บันทึกช่วยจำ / บัญชีกลาง</td><td class="border border-line px-2.5 py-1.5">${esc(cfg.handoverNote || '-')}</td></tr>
                <tr><td class="border border-line px-2.5 py-1.5 font-bold bg-[#F2F7FD]">รหัส Bridge Secret</td><td class="border border-line px-2.5 py-1.5 text-muted italic">ไม่พิมพ์เพื่อความปลอดภัย (ดูในเมนูเชื่อมต่อ GAS Bridge และจดเก็บในแฟ้มลับ)</td></tr>
              </tbody>
            </table>
          </div>

          <div class="grid grid-cols-2 gap-4 pt-4 text-center text-[11px]">
            <div class="space-y-2">
              <p>ลงชื่อ ...................................................... ผู้ส่งมอบงาน</p>
              <p>( ...................................................... )</p>
              <p>วันที่ ......... / ................... / ...............</p>
            </div>
            <div class="space-y-2">
              <p>ลงชื่อ ...................................................... ผู้รับมอบงาน</p>
              <p>( ...................................................... )</p>
              <p>วันที่ ......... / ................... / ...............</p>
            </div>
          </div>
        </section>
      </div>
    `;
  },

  openAdminManualSheet() {
    const html = this.buildAdminManualHTML();
    this.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="font-display font-bold text-base text-ink truncate">คู่มือดูแลระบบ & ส่งมอบงานแอดมิน (6 บท)</h3>
          <p class="text-xs text-muted">ออกแบบสำหรับส่งต่อให้แอดมินใหม่ · สั่งพิมพ์เป็น PDF เข้าแฟ้มได้ทันที</p>
        </div>
        <button onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 bg-canvas overflow-y-auto flex-1">${html}</div>
      <div class="p-4 bg-white border-t border-line shrink-0 sheet-safe-pb flex gap-2">
        <button onclick="APP.closeSheet(true)" class="px-4 h-12 rounded-2xl bg-canvas border border-line font-semibold text-xs">ปิด</button>
        <button onclick="APP.printAdminManual()" class="flex-1 h-12 rounded-2xl bg-[#203A3C] text-white font-display font-bold text-sm flex items-center justify-center gap-2 shadow-sm">
          <i data-lucide="printer" class="w-4 h-4 text-[#CDE59F]"></i> พิมพ์ / บันทึกเป็น PDF
        </button>
      </div>
    `, false, true, false, true);
  },

  printAdminManual() {
    const area = document.getElementById('manualPrintArea');
    if (!area) return;
    area.innerHTML = this.buildAdminManualHTML();
    document.body.classList.add('printing-manual');
    const cleanup = () => {
      document.body.classList.remove('printing-manual');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    setTimeout(() => {
      window.print();
      setTimeout(cleanup, 1500);
    }, 120);
  },


  async manualFlushRetryQueue() {
    this.toast('กำลังส่งข้อมูลที่ค้างไว้ลงตาราง...', 'info');
    const res = await FB.flushRetryQueue();
    if (res.synced > 0) this.toast(`ส่งลงตารางสำเร็จ ${res.synced} รายการ`, 'success');
    else this.toast('ยังส่งไม่ได้ กรุณาตรวจสอบสัญญาณอินเทอร์เน็ตค่ะ', 'error');
    this.render();
  },

  openUnlockSheet() {
    const d1 = addDaysISO(todayISO(), -1);
    this.unlockFormDraft = { date: d1, targetId: 'all', note: 'ปลดล็อกแก้ไขย้อนหลังชั่วคราว' };
    this.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between"><h3 class="font-display font-bold text-base">ปลดล็อกแก้ย้อนหลัง</h3><button onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button></div>
      <div class="p-4 space-y-3 text-xs">
        <div><label class="text-muted block mb-1">วันที่</label><input type="date" value="${d1}" onchange="APP.unlockFormDraft.date=this.value;" class="w-full h-11 bg-canvas border border-line rounded-2xl px-3 outline-none" /></div>
        <div><label class="text-muted block mb-1">หน่วยงาน / หอนอน</label><select onchange="APP.unlockFormDraft.targetId=this.value;" class="w-full h-11 bg-canvas border border-line rounded-2xl px-3 outline-none"><option value="all">ทุกหน่วยงาน (ทั้งโรงเรียน)</option><option value="nurse">เรือนพยาบาล</option><option value="duty">ครูเวรประจำวัน / ป้อมยาม / กีฬา</option><option value="homeroom">ครูประจำชั้น</option>${DORMS.map(d=>`<option value="${d.id}">หอ${d.full}</option>`).join('')}</select></div>
      </div>
      <div class="p-4 bg-white border-t border-line sheet-safe-pb"><button onclick="APP.confirmUnlock()" class="w-full h-12 rounded-2xl bg-brand text-white font-display font-bold text-sm">ยืนยันปลดล็อก</button></div>
    `, false, false, false);
  },

  async confirmUnlock() {
    if (this.saving) return;
    const d = this.unlockFormDraft;
    const key = `${d.date}_${d.targetId}`;
    const labelMap = { all: 'ทุกหน่วยงาน', nurse: 'เรือนพยาบาล', duty: 'ครูเวร/ป้อมยาม/กีฬา', homeroom: 'ครูประจำชั้น' };
    const targetLabel = labelMap[d.targetId] || `หอ${getDorm(d.targetId).full}`;
    this.saving = true;
    this.showSavingPill('กำลังบันทึกการปลดล็อก...');
    try {
      const nextItems = { ...(this.unlocks || {}), [key]: { date: d.date, targetId: d.targetId, targetLabel, note: d.note, by: this.profile.name || this.profile.email } };
      await FB.setDocPath(['config', 'unlocks'], { items: nextItems });
      this.closeSheet(true);
      this.toast('ปลดล็อกแก้ไขย้อนหลังแล้วค่ะ', 'success');
    } catch (err) {
      this.toast(`ปลดล็อกไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.saving = false;
      this.hideSavingPill();
    }
  },

  async revokeUnlock(key) {
    const nextItems = { ...(this.unlocks || {}) };
    delete nextItems[key];
    await FB.setDocPath(['config', 'unlocks'], { items: nextItems });
    this.toast('ปิดสิทธิ์ปลดล็อกแล้วค่ะ', 'info');
  }
};
