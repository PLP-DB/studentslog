/**
 * js/admin-sheet-sync.js (v4.9.18 — Google Sheets Bridge Sync Module)
 * เชื่อมต่อและซิงก์ข้อมูลสองทางกับ Google Sheets (GAS Bridge):
 * - ทดสอบและบันทึกลิงก์เชื่อมต่อ Bridge
 * - ซิงก์รายชื่อนักเรียน (StudentData)
 * - ซิงก์รายชื่อบุคลากรสองทาง (StaffData อิง staffId) + หน้าเทียบความต่าง
 * - ย้ายตารางเวรหอนอนและเวร 9 ชุดเดิมผูก staffId ลงชีต StaffData
 * - ซิงก์ประวัติเรือนพยาบาล (วันนี้ / ช่วงวัน / ทั้งหมด) และคำนวณสถิติรายเดือนใหม่
 */
import { FB } from './firebase-core.js?v=4.9.14';
import {
  DORMS, DEFAULT_SYMPTOMS,
  esc, getDorm, getRoleMeta, getUserRoles, formatThaiDate,
  createDefaultDailyDutyRoster
} from './shared-utils.js?v=4.9.14';
import { createDefaultRoster } from './role-admin.js?v=4.9.18';

export const AdminSheetSyncMethods = {
  /* ======================================================================
   * แท็บ 3: บุคลากร (จัดกลุ่มตามตำแหน่ง + รออนุมัติคำขอ + คนไม่มีอีเมล) & ซิงก์ชีต
   * ====================================================================== */
  getBridgeInputs() {
    const url = document.getElementById('inpBridgeUrl')?.value.trim() || this.config?.gasBridgeUrl || '';
    const sec = document.getElementById('inpBridgeSecret')?.value.trim() || this.config?.gasBridgeSecret || 'PLP-BRIDGE-2569';
    return { url, sec };
  },

  async saveBridgeConnectionOnly() {
    const { url, sec } = this.getBridgeInputs();
    if (!url) return this.toast('กรุณาวางลิงก์เชื่อมต่อ (GAS Web App URL) ก่อนค่ะ', 'error');
    this.syncBusy = true; this.render();
    try {
      FB.setBridgeConfig(url, sec);
      await FB.saveDocMerge(['config', 'main'], { gasBridgeUrl: url, gasBridgeSecret: sec });
      const res = await FB.callBridgeGet('ping');
      await FB.logAudit('อัปเดตลิงก์เชื่อมต่อ Google Sheets Bridge');
      this.toast(res.message || 'บันทึกและทดสอบการเชื่อมต่อสำเร็จค่ะ', 'success');
    } catch (err) { this.toast(`เชื่อมต่อไม่สำเร็จ: ${err.message}`, 'error'); }
    finally { this.syncBusy = false; this.hideLoadingOverlay(); this.render(); }
  },

  async testGasBridge() {
    const { url, sec } = this.getBridgeInputs();
    if (!url) return this.toast('กรุณากางกล่องตั้งค่าการเชื่อมต่อแล้ววางลิงก์ก่อนค่ะ', 'error');
    FB.setBridgeConfig(url, sec);
    this.syncBusy = true; this.render();
    try {
      const res = await FB.callBridgeGet('ping');
      this.toast(res.message || 'เชื่อมต่อสำเร็จค่ะ', 'success');
    } catch (err) { this.toast(`เชื่อมต่อไม่สำเร็จ: ${err.message}`, 'error'); }
    finally { this.syncBusy = false; this.hideLoadingOverlay(); this.render(); }
  },

  async saveBridgeSettingsAndSyncStudents() {
    const { url, sec } = this.getBridgeInputs();
    if (!url) return this.toast('ยังไม่ได้ตั้งค่าลิงก์เชื่อมชีต กรุณากางกล่อง "ตั้งค่าการเชื่อมต่อขั้นสูง" ด้านบนค่ะ', 'error');
    this.showLoadingOverlay('กำลังอัปเดตรายชื่อนักเรียน', 'กรุณารอสักครู่...');
    this.syncBusy = true; this.render();
    try {
      FB.setBridgeConfig(url, sec);
      await FB.saveDocMerge(['config', 'main'], { gasBridgeUrl: url, gasBridgeSecret: sec });
      const res = await FB.callBridgeGet('pullMaster');
      await FB.writeSyncedStudents(res.publicBuckets, res.medicalBuckets, res.summary, 'manual');
      await this.syncStaffDirectoryDoc();
      await FB.logAudit(`ซิงก์ข้อมูลนักเรียนจาก StudentData สำเร็จ (${res.total} คน)`);
      this.toast(`ซิงก์นักเรียนสำเร็จ ${res.total} คน แล้วค่ะ`, 'success');
    } catch (err) { this.toast(`ซิงก์ไม่สำเร็จ: ${err.message}`, 'error'); }
    finally { this.syncBusy = false; this.hideLoadingOverlay(); this.render(); }
  },

  /* --- ตัวช่วย staffId & ซิงก์สองทางระหว่างหน้าตำแหน่ง / ตารางเวร / StaffData --- */
  normalizeStaffNameKey(name) {
    return String(name || '')
      .replace(/^(ว่าที่ร้อยตรี|ว่าที่\s*ร\.ต\.|ดร\.|ผอ\.|รองฯ|ครู|นาย|นางสาว|นาง|น\.ส\.)\s*/g, '')
      .replace(/\s+/g, '')
      .trim()
      .toLowerCase();
  },

  rolesToThaiText(roles) {
    const arr = [...new Set((roles || ['general']).filter(Boolean))];
    return arr.map(r => getRoleMeta(r).label).join(', ');
  },

  generateNextStaffId(extraList = []) {
    const all = [
      ...this.staffList,
      ...(this.staffDirectory?.noEmailStaff || []),
      ...extraList
    ];
    let maxNum = 0;
    let prefix = 'T';
    let padLen = 3;
    all.forEach(x => {
      const sid = String(x?.staffId || '').trim();
      const m = sid.match(/^([A-Za-z_-]+)(\d+)$/);
      if (m) {
        const n = parseInt(m[2], 10);
        if (n > maxNum) {
          maxNum = n;
          prefix = m[1];
          padLen = Math.max(3, m[2].length);
        }
      }
    });
    return `${prefix}${String(maxNum + 1).padStart(padLen, '0')}`;
  },

  async callBridgePushStaffBatch(items = []) {
    if (!Array.isArray(items) || !items.length) return { sheetOk: true, updated: 0, created: 0 };
    const { url, sec } = this.getBridgeInputs();
    if (!url) return { sheetOk: false, skipped: true };
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'pushStaffBatch', secret: sec, items })
      });
      const res = await resp.json();
      if (res?.status && res.status !== 'success') {
        throw new Error(res.message || res.error || 'ชีตตอบกลับผิดพลาด');
      }
      return { sheetOk: true, ...(res || {}) };
    } catch (err) {
      return { sheetOk: false, error: err.message };
    }
  },

  extractCurrentRosterAssignments(rosterObj = null) {
    const r = rosterObj || this.rosterDraft || this.roster || {};
    const byNormName = new Map();
    const dormIdSet = new Set(DORMS.map(d => d.id));

    const ensureEntry = (rawName) => {
      const name = String(rawName || '').trim();
      if (!name) return null;
      const k = this.normalizeStaffNameKey(name) || name.toLowerCase();
      if (!byNormName.has(k)) {
        byNormName.set(k, { name, normKey: k, dormId: '', dormTeam: '', dailyDutyTeam: '' });
      }
      return byNormName.get(k);
    };

    // 1) ดึงจากตารางเวรหอนอน — รองรับทั้งโครงสร้างมาตรฐาน teams[dormId]['ชุด 1'] และโครงสร้างเก่า teams[teamKey][dormId]
    const teamsRoot = r.teams || r.dormTeams || {};
    Object.entries(teamsRoot).forEach(([outerKey, innerObj]) => {
      if (!innerObj || typeof innerObj !== 'object') return;
      if (dormIdSet.has(outerKey)) {
        // โครงสร้างมาตรฐานของแอป: teams[dormId]['ชุด 1'] = [{ name, particle }, ...]
        const dormId = outerKey;
        Object.entries(innerObj).forEach(([tKey, rawList]) => {
          const teamNum = String(tKey).replace(/[^\d]/g, '') || String(tKey).trim();
          const arr = Array.isArray(rawList) ? rawList : (typeof rawList === 'string' ? rawList.split(',') : []);
          arr.forEach(item => {
            const nm = typeof item === 'string' ? item : (item?.name || '');
            const rec = ensureEntry(nm);
            if (rec) {
              rec.dormId = dormId;
              rec.dormTeam = teamNum;
            }
          });
        });
      } else {
        // เผื่อกรณีโครงสร้างเก่าแบบกลับด้าน: teams[teamKey][dormId] = [...]
        const teamNum = String(outerKey).replace(/[^\d]/g, '') || String(outerKey).trim();
        DORMS.forEach(dm => {
          const rawList = innerObj[dm.id];
          if (!rawList) return;
          const arr = Array.isArray(rawList) ? rawList : (typeof rawList === 'string' ? rawList.split(',') : []);
          arr.forEach(item => {
            const nm = typeof item === 'string' ? item : (item?.name || '');
            const rec = ensureEntry(nm);
            if (rec) {
              rec.dormId = dm.id;
              rec.dormTeam = teamNum;
            }
          });
        });
      }
    });

    // 2) ดึงจากตารางเวรประจำวัน 9 ชุด (dailyDuty.teams)
    const ddTeams = r.dailyDuty?.teams;
    if (Array.isArray(ddTeams)) {
      ddTeams.forEach((tObj, idx) => {
        const tNum = String(tObj?.team || tObj?.id || (idx + 1)).replace(/[^\d]/g, '');
        const members = Array.isArray(tObj?.members) ? tObj.members : (Array.isArray(tObj?.names) ? tObj.names : (Array.isArray(tObj) ? tObj : []));
        members.forEach(item => {
          const nm = typeof item === 'string' ? item : (item?.name || '');
          const rec = ensureEntry(nm);
          if (rec && tNum) rec.dailyDutyTeam = tNum;
        });
      });
    } else if (ddTeams && typeof ddTeams === 'object') {
      Object.entries(ddTeams).forEach(([tKey, val]) => {
        const tNum = String(tKey).replace(/[^\d]/g, '');
        const members = Array.isArray(val) ? val : (Array.isArray(val?.members) ? val.members : (Array.isArray(val?.names) ? val.names : []));
        members.forEach(item => {
          const nm = typeof item === 'string' ? item : (item?.name || '');
          const rec = ensureEntry(nm);
          if (rec && tNum) rec.dailyDutyTeam = tNum;
        });
      });
    }

    return Array.from(byNormName.values());
  },

  async syncRosterFromStaffData(emailListOverride = null, noEmailOverride = null, renamePairs = []) {
    const emailList = Array.isArray(emailListOverride) ? emailListOverride : (this.staffList || []);
    const noEmailList = Array.isArray(noEmailOverride) ? noEmailOverride : (this.staffDirectory?.noEmailStaff || []);
    const allActive = [...emailList.filter(u => u.active !== false), ...noEmailList.filter(x => x.active !== false)];
    const dormIdSet = new Set(DORMS.map(d => d.id));

    const baseRoster = JSON.parse(JSON.stringify(this.rosterDraft || this.roster || createDefaultRoster()));
    if (!baseRoster.teams || typeof baseRoster.teams !== 'object') {
      baseRoster.teams = createDefaultRoster().teams;
    }
    let changed = false;

    // ล้างคีย์โครงสร้างกลับด้านที่อาจหลงเหลือ (เช่น '1', '2', 'team1') ให้เหลือเฉพาะ dormId ทั้ง 6 หอ
    Object.keys(baseRoster.teams).forEach(k => {
      if (!dormIdSet.has(k)) {
        delete baseRoster.teams[k];
        changed = true;
      }
    });
    DORMS.forEach(dm => {
      if (!baseRoster.teams[dm.id] || typeof baseRoster.teams[dm.id] !== 'object') {
        baseRoster.teams[dm.id] = createDefaultRoster().teams[dm.id];
      }
    });

    // 1) แทนที่ชื่อเก่า -> ชื่อใหม่ในทุกโครงสร้างเวร (คงรูป { name, particle } เสมอ)
    if (Array.isArray(renamePairs) && renamePairs.length) {
      const replaceName = (nm) => {
        const hit = renamePairs.find(p => p.oldName && p.newName && p.oldName !== p.newName && String(nm || '').trim() === p.oldName.trim());
        return hit ? hit.newName : nm;
      };
      const replaceArr = (arr) => arr.map(x => {
        if (typeof x === 'string') {
          const nx = replaceName(x);
          if (nx !== x) changed = true;
          return { name: nx, particle: 'ค่ะ' };
        }
        if (x && typeof x === 'object' && x.name) {
          const nx = replaceName(x.name);
          if (nx !== x.name) { changed = true; return { ...x, name: nx }; }
        }
        return x;
      });

      DORMS.forEach(dm => {
        const dTeams = baseRoster.teams[dm.id];
        if (!dTeams || typeof dTeams !== 'object') return;
        Object.keys(dTeams).forEach(tKey => {
          if (Array.isArray(dTeams[tKey])) dTeams[tKey] = replaceArr(dTeams[tKey]);
        });
      });

      const ddTeams = baseRoster.dailyDuty?.teams;
      if (ddTeams && typeof ddTeams === 'object' && !Array.isArray(ddTeams)) {
        Object.keys(ddTeams).forEach(k => {
          if (Array.isArray(ddTeams[k])) ddTeams[k] = replaceArr(ddTeams[k]);
          else if (Array.isArray(ddTeams[k]?.members)) ddTeams[k].members = replaceArr(ddTeams[k].members);
        });
      }
    }

    // 2) รีบิลด์ตารางเวรหอนอนตามโครงสร้างจริง: teams[dormId]['ชุด X'] = [{ name, particle }, ...]
    //    รีบิลด์เฉพาะหอนอนที่มีครูระบุ dormTeam อย่างน้อย 1 คน (หอที่ยังไม่ได้ระบุจะคงของเดิมไว้ไม่สูญหาย)
    const dormAssigned = allActive.filter(x => dormIdSet.has(x.dormId) && String(x.dormTeam || '').replace(/[^\d]/g, ''));
    if (dormAssigned.length > 0) {
      const byDorm = {};
      dormAssigned.forEach(st => {
        const numStr = String(st.dormTeam).replace(/[^\d]/g, '');
        if (!numStr) return;
        if (!byDorm[st.dormId]) byDorm[st.dormId] = {};
        const tKey = `ชุด ${numStr}`;
        if (!byDorm[st.dormId][tKey]) byDorm[st.dormId][tKey] = [];
        const nm = String(st.name || '').trim();
        if (nm && !byDorm[st.dormId][tKey].some(m => m.name === nm)) {
          byDorm[st.dormId][tKey].push({ name: nm, particle: st.particle || 'ค่ะ' });
        }
      });

      Object.entries(byDorm).forEach(([dormId, teamMap]) => {
        const existingKeys = Object.keys(baseRoster.teams[dormId] || {});
        const allNums = new Set([
          ...existingKeys.map(k => String(k).replace(/[^\d]/g, '')).filter(Boolean),
          ...Object.keys(teamMap).map(k => String(k).replace(/[^\d]/g, '')).filter(Boolean)
        ]);
        const sortedNums = Array.from(allNums).sort((a, b) => Number(a) - Number(b));
        const nextDormTeams = {};
        sortedNums.forEach(n => {
          const tKey = `ชุด ${n}`;
          const members = teamMap[tKey] || [];
          nextDormTeams[tKey] = members.length ? members : [{ name: '', particle: 'ค่ะ' }];
        });
        baseRoster.teams[dormId] = nextDormTeams;
        changed = true;
      });
    }

    // 3) รีบิลด์ตารางเวรประจำวันตามจำนวนชุดที่ตั้งค่าไว้ (ค่าเริ่มต้น 9 ชุด)
    const ddCount = typeof this.getDailyDutyTeamCount === 'function' ? this.getDailyDutyTeamCount() : 9;
    const dutyAssigned = allActive.filter(x => {
      const n = parseInt(String(x.dailyDutyTeam || '').replace(/[^\d]/g, ''), 10);
      return n >= 1 && n <= ddCount;
    });
    if (dutyAssigned.length > 0) {
      if (!baseRoster.dailyDuty) baseRoster.dailyDuty = createDefaultDailyDutyRoster();
      baseRoster.dailyDuty.teamCount = ddCount;
      const byNum = {};
      for (let i = 1; i <= ddCount; i++) byNum[String(i)] = [];
      dutyAssigned.forEach(st => {
        const nStr = String(parseInt(String(st.dailyDutyTeam).replace(/[^\d]/g, ''), 10));
        const nm = String(st.name || '').trim();
        if (byNum[nStr] && nm && !byNum[nStr].some(m => m.name === nm)) {
          byNum[nStr].push({ name: nm, particle: st.particle || 'ค่ะ' });
        }
      });

      const nextObj = {};
      for (let i = 1; i <= ddCount; i++) {
        const nStr = String(i);
        nextObj[nStr] = byNum[nStr].length ? byNum[nStr] : [{ name: '', particle: 'ค่ะ' }];
      }
      baseRoster.dailyDuty.teams = nextObj;
      changed = true;
    }

    if (changed) {
      const patch = {};
      if (baseRoster.teams) patch.teams = baseRoster.teams;
      if (baseRoster.dailyDuty) patch.dailyDuty = baseRoster.dailyDuty;
      await FB.saveDocMerge(['config', 'roster'], patch);
      this.roster = { ...(this.roster || {}), ...patch };
      if (this.rosterDraft) this.rosterDraft = { ...this.rosterDraft, ...patch };
    }
    return changed;
  },

  diffStaffRecords(sheetRec, sysRec) {
    const normRoles = (arr) => [...new Set((arr || ['general']).filter(Boolean))].sort().join(',');
    const sRoles = normRoles(sheetRec.roles);
    const uRoles = normRoles(getUserRoles(sysRec));
    const diffs = [];
    if ((sheetRec.staffId || '').trim() && (sheetRec.staffId || '').trim() !== (sysRec.staffId || '').trim()) diffs.push('รหัสครู');
    if ((sheetRec.name || '').trim() !== (sysRec.name || '').trim()) diffs.push('ชื่อ');
    if (sRoles !== uRoles) diffs.push('ตำแหน่ง');
    const sDorm = sheetRec.dormId || '';
    const uDorm = sysRec.dormId || '';
    if (sDorm !== uDorm) diffs.push('หอนอน');
    const sDormTeam = String(sheetRec.dormTeam || '').trim();
    const uDormTeam = String(sysRec.dormTeam || '').trim();
    if (sDormTeam !== uDormTeam) diffs.push('ชุดเวรหอ');
    const sDutyTeam = String(sheetRec.dailyDutyTeam || '').trim();
    const uDutyTeam = String(sysRec.dailyDutyTeam || '').trim();
    if (sDutyTeam !== uDutyTeam) diffs.push('เวรประจำวัน');
    const sClass = (sheetRec.className || '').trim();
    const uClass = (sysRec.className || '').trim();
    if (sClass !== uClass) diffs.push('ห้องเรียน');
    if ((sheetRec.particle || 'ค่ะ') !== (sysRec.particle || 'ค่ะ')) diffs.push('คำลงท้าย');
    const sActive = sheetRec.active !== false;
    const uActive = sysRec.active !== false;
    if (sActive !== uActive) diffs.push('สถานะ');
    return diffs;
  },

  formatStaffBrief(rec) {
    const roles = getUserRoles(rec);
    const roleTxt = roles.map(id => getRoleMeta(id).label).join(', ');
    const extras = [];
    if (rec.staffId) extras.push(`ID:${rec.staffId}`);
    if (rec.dormId) extras.push(`หอ${getDorm(rec.dormId).short}${rec.dormTeam ? ` (ชุด ${rec.dormTeam})` : ''}`);
    if (rec.dailyDutyTeam) extras.push(`เวรชุด ${rec.dailyDutyTeam}`);
    if (rec.className) extras.push(`ห้อง ${rec.className}`);
    const statusTxt = rec.active === false ? 'ปิดสิทธิ์' : 'ใช้งาน';
    return { name: rec.name || '-', roleTxt, extras: extras.join(' · '), particle: rec.particle || 'ค่ะ', statusTxt };
  },

  setStaffConflictChoice(idx, choice) {
    const pv = this.staffImportPreview;
    if (!pv || !pv.conflicts[idx]) return;
    pv.conflicts[idx].choice = choice;

    const btnSheet = document.getElementById(`cfBtnSheet_${idx}`);
    const btnSys = document.getElementById(`cfBtnSys_${idx}`);
    if (btnSheet && btnSys) {
      btnSheet.className = `h-9 rounded-xl font-bold border transition ${choice === 'sheet' ? 'bg-indigo-600 text-white border-transparent' : 'bg-white text-ink border-line'}`;
      btnSys.className = `h-9 rounded-xl font-bold border transition ${choice === 'system' ? 'bg-emerald-600 text-white border-transparent' : 'bg-white text-ink border-line'}`;
    }
    this.updateStaffImportSummaryLabel();
  },

  setAllStaffConflictChoice(choice) {
    const pv = this.staffImportPreview;
    if (!pv) return;
    pv.conflicts.forEach((_, idx) => this.setStaffConflictChoice(idx, choice));
  },

  updateStaffImportSummaryLabel() {
    const pv = this.staffImportPreview;
    const btn = document.getElementById('btnCommitStaffImport');
    if (!pv || !btn) return;
    const useSheet = pv.conflicts.filter(c => c.choice === 'sheet').length;
    const useSys = pv.conflicts.filter(c => c.choice === 'system').length;
    btn.textContent = `ยืนยันซิงก์ (ใหม่ ${pv.newEmail.length + pv.newNoEmail.length} · ใช้ชีต ${useSheet} · ใช้ระบบ ${useSys})`;
  },

  async previewStaffImport() {
    const { url, sec } = this.getBridgeInputs();
    if (!url) return this.toast('กรุณาวาง GAS Web App URL ก่อนค่ะ', 'error');
    this.showLoadingOverlay('กำลังดึงรายชื่อครูจาก StaffData', 'กรุณารอสักครู่...');
    this.syncBusy = true; this.render();
    try {
      FB.setBridgeConfig(url, sec);
      await FB.saveDocMerge(['config', 'main'], { gasBridgeUrl: url, gasBridgeSecret: sec });
      const res = await FB.callBridgeGet('pullStaff');
      const rows = res.staff || [];
      if (!rows.length) return this.toast('ไม่พบรายชื่อในแท็บ StaffData', 'info');

      const existingByStaffId = {};
      const existingByEmail = {};
      const existingEmailByNorm = {};
      this.staffList.forEach(u => {
        existingByEmail[u.id] = u;
        if (u.staffId) existingByStaffId[String(u.staffId).toUpperCase()] = u;
        if (u.name) existingEmailByNorm[this.normalizeStaffNameKey(u.name)] = u;
      });

      const noEmailByStaffId = {};
      const noEmailByNorm = {};
      (this.staffDirectory?.noEmailStaff || []).forEach(x => {
        if (!x) return;
        if (x.staffId) noEmailByStaffId[String(x.staffId).toUpperCase()] = x;
        if (x.name) noEmailByNorm[this.normalizeStaffNameKey(x.name)] = x;
      });

      const newEmail = [], conflicts = [], sameEmail = [], newNoEmail = [], updateNoEmail = [];

      rows.forEach(r => {
        const sidKey = String(r.staffId || '').toUpperCase();
        const normName = this.normalizeStaffNameKey(r.name);

        if (r.email) {
          const ex = (sidKey && existingByStaffId[sidKey]) || existingByEmail[r.email] || null;
          if (!ex) {
            newEmail.push(r);
          } else {
            const diffs = this.diffStaffRecords(r, ex);
            if (ex.id !== r.email) diffs.unshift('อีเมล');
            if (diffs.length === 0) {
              sameEmail.push(r);
            } else {
              const dropsAdmin = getUserRoles(ex).includes('admin') && !(r.roles || []).includes('admin');
              conflicts.push({
                email: r.email,
                prevEmail: ex.id,
                staffId: r.staffId,
                sheetRec: r,
                sysRec: ex,
                diffs,
                dropsAdmin,
                choice: dropsAdmin ? 'system' : 'sheet'
              });
            }
          }
        } else {
          // กรณีในชีตยังไม่มีอีเมล -> เช็กด้วย staffId ก่อน (อัปเดตชื่อเก่าได้โดยไม่ซ้ำ)
          const exUserBySid = sidKey ? existingByStaffId[sidKey] : null;
          if (exUserBySid) {
            // มีบัญชีอีเมลในระบบแล้วแต่ในชีตยังเว้นอีเมล -> เก็บเข้า conflicts ให้แอดมินเลือก
            const diffs = this.diffStaffRecords(r, exUserBySid);
            if (diffs.length > 0) {
              conflicts.push({
                email: exUserBySid.id,
                prevEmail: exUserBySid.id,
                staffId: r.staffId,
                sheetRec: { ...r, email: exUserBySid.id },
                sysRec: exUserBySid,
                diffs,
                dropsAdmin: getUserRoles(exUserBySid).includes('admin') && !(r.roles || []).includes('admin'),
                choice: 'sheet'
              });
            } else {
              sameEmail.push({ ...r, email: exUserBySid.id });
            }
            return;
          }
          if (existingEmailByNorm[normName]) return;
          const exNoEmail = (sidKey && noEmailByStaffId[sidKey]) || noEmailByNorm[normName] || null;
          if (exNoEmail) updateNoEmail.push({ sheetRec: r, prevRec: exNoEmail });
          else newNoEmail.push(r);
        }
      });

      this.staffImportPreview = { rows, newEmail, conflicts, sameEmail, newNoEmail, updateNoEmail };

      this.openSheet(`
        <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
          <div class="min-w-0">
            <h3 class="font-display font-bold text-base text-ink truncate">ตรวจสอบก่อนนำเข้า StaffData (อิง staffId)</h3>
            <p class="text-xs text-muted">ไม่ลบคนเดิม · อัปเดตชื่อ & ตารางเวรหอ/เวร 9 ชุดให้อัตโนมัติ</p>
          </div>
          <button onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
        </div>
        <div class="p-4 space-y-3 overflow-y-auto flex-1 text-xs">
          <div class="grid grid-cols-4 gap-1.5 text-center tnums">
            <div class="p-2.5 rounded-2xl bg-emerald-50 border border-emerald-200"><b class="text-base text-emerald-800">${newEmail.length}</b><p class="text-[10.5px] text-emerald-900">อีเมลใหม่</p></div>
            <div class="p-2.5 rounded-2xl bg-amber-50 border border-amber-200"><b class="text-base text-amber-800">${conflicts.length}</b><p class="text-[10.5px] text-amber-900">ข้อมูลต่างกัน</p></div>
            <div class="p-2.5 rounded-2xl bg-canvas border border-line"><b class="text-base text-ink">${sameEmail.length}</b><p class="text-[10.5px] text-muted">ตรงกันแล้ว</p></div>
            <div class="p-2.5 rounded-2xl bg-sky-50 border border-sky-200"><b class="text-base text-sky-800">${newNoEmail.length + updateNoEmail.length}</b><p class="text-[10.5px] text-sky-900">ไม่มีอีเมล</p></div>
          </div>

          ${conflicts.length ? `
            <div class="space-y-2.5">
              <div class="flex items-center justify-between gap-2">
                <p class="font-display font-bold text-sm text-amber-950">ข้อมูลที่ต่างกัน (${conflicts.length} คน)</p>
                <div class="flex gap-1">
                  <button type="button" onclick="APP.setAllStaffConflictChoice('sheet')" class="px-2 py-1 rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200 font-semibold">ใช้ชีตทั้งหมด</button>
                  <button type="button" onclick="APP.setAllStaffConflictChoice('system')" class="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold">ใช้ระบบทั้งหมด</button>
                </div>
              </div>
              ${conflicts.map((cf, idx) => {
                const sysB = this.formatStaffBrief(cf.sysRec);
                const shB = this.formatStaffBrief(cf.sheetRec);
                return `
                  <div class="p-3 rounded-2xl bg-white border border-amber-200 shadow-2xs space-y-2">
                    <div class="flex items-center justify-between gap-2">
                      <b class="text-ink truncate">${esc(cf.staffId || '')} · ${esc(cf.email)}</b>
                      <span class="px-2 py-0.5 rounded-lg bg-amber-100 text-amber-900 text-[10.5px] font-bold shrink-0">ต่างที่: ${esc(cf.diffs.join(', '))}</span>
                    </div>
                    ${cf.dropsAdmin ? '<p class="px-2.5 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 font-semibold">ระวัง: เวอร์ชันในชีตไม่มีตำแหน่งผู้ดูแลระบบ (ตั้งค่าเริ่มต้นให้ใช้เวอร์ชันในระบบไว้แล้ว)</p>' : ''}
                    <div class="grid grid-cols-2 gap-1.5 text-[11px]">
                      <div class="p-2 rounded-xl bg-emerald-50/60 border border-emerald-200/80 space-y-0.5">
                        <p class="font-bold text-emerald-900">ในระบบปัจจุบัน</p>
                        <p class="font-semibold text-ink">${esc(sysB.name)} (${esc(sysB.particle)})</p>
                        <p class="text-muted">${esc(sysB.roleTxt)}</p>
                        ${sysB.extras ? `<p class="text-muted">${esc(sysB.extras)}</p>` : ''}
                        <p class="${cf.sysRec.active===false?'text-rose-700 font-semibold':'text-emerald-700'}">${sysB.statusTxt}</p>
                      </div>
                      <div class="p-2 rounded-xl bg-indigo-50/60 border border-indigo-200/80 space-y-0.5">
                        <p class="font-bold text-indigo-900">ในชีต StaffData</p>
                        <p class="font-semibold text-ink">${esc(shB.name)} (${esc(shB.particle)})</p>
                        <p class="text-muted">${esc(shB.roleTxt)}</p>
                        ${shB.extras ? `<p class="text-muted">${esc(shB.extras)}</p>` : ''}
                        <p class="${cf.sheetRec.active===false?'text-rose-700 font-semibold':'text-indigo-700'}">${shB.statusTxt}</p>
                      </div>
                    </div>
                    <div class="grid grid-cols-2 gap-1.5">
                      <button id="cfBtnSheet_${idx}" type="button" onclick="APP.setStaffConflictChoice(${idx},'sheet')" class="h-9 rounded-xl font-bold border transition ${cf.choice==='sheet'?'bg-indigo-600 text-white border-transparent':'bg-white text-ink border-line'}">ใช้เวอร์ชันชีต</button>
                      <button id="cfBtnSys_${idx}" type="button" onclick="APP.setStaffConflictChoice(${idx},'system')" class="h-9 rounded-xl font-bold border transition ${cf.choice==='system'?'bg-emerald-600 text-white border-transparent':'bg-white text-ink border-line'}">ใช้ระบบ (อัปเดตชีต)</button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          ` : '<div class="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold">ไม่มีรายการที่ข้อมูลขัดแย้งกันค่ะ</div>'}

          ${newEmail.length ? `
            <div class="bg-canvas rounded-2xl p-3 border border-line space-y-1">
              <p class="font-bold text-ink">บัญชีอีเมลใหม่ที่จะเพิ่ม (${newEmail.length} คน)</p>
              ${newEmail.slice(0, 20).map(r => `<p>• <b>${esc(r.staffId)}</b> ${esc(r.name)} (${esc(r.email)}) — ${r.roles.map(id=>getRoleMeta(id).label).join(', ')}</p>`).join('')}
              ${newEmail.length > 20 ? `<p class="text-muted">...และอีก ${newEmail.length - 20} คน</p>` : ''}
            </div>
          ` : ''}
        </div>
        <div class="p-4 bg-white border-t border-line shrink-0 sheet-safe-pb flex gap-2">
          <button onclick="APP.closeSheet(true)" class="px-4 h-12 rounded-2xl bg-canvas border border-line font-semibold">ยกเลิก</button>
          <button id="btnCommitStaffImport" onclick="APP.commitStaffImport()" class="flex-1 h-12 rounded-2xl bg-emerald-600 text-white font-display font-bold text-xs">ยืนยันซิงก์</button>
        </div>
      `, false, true, false);
      this.updateStaffImportSummaryLabel();
    } catch (err) { this.toast(`ดึงข้อมูล StaffData ไม่สำเร็จ: ${err.message}`, 'error'); }
    finally { this.syncBusy = false; this.hideLoadingOverlay(); this.render(); }
  },

  async commitStaffImport() {
    const pv = this.staffImportPreview;
    if (!pv) return;
    this.showLoadingOverlay('กำลังซิงก์ข้อมูลบุคลากรและตารางเวร', 'กรุณารอสักครู่...');
    this.closeSheet(true);
    this.syncBusy = true; this.render();
    try {
      const updatedEmailMap = {};
      this.staffList.forEach(u => { updatedEmailMap[u.id] = { ...u }; });

      const noEmailList = [...(this.staffDirectory?.noEmailStaff || [])];
      const removeNoEmailMatch = (sid, name) => {
        const sidUp = String(sid || '').toUpperCase();
        const nKey = this.normalizeStaffNameKey(name);
        for (let i = noEmailList.length - 1; i >= 0; i--) {
          const x = noEmailList[i];
          if ((sidUp && String(x.staffId || '').toUpperCase() === sidUp) || (nKey && this.normalizeStaffNameKey(x.name) === nKey)) {
            noEmailList.splice(i, 1);
          }
        }
      };

      const renamePairs = [];
      const pushBackBatch = [];

      for (const r of pv.newEmail) {
        const payload = {
          staffId: r.staffId,
          name: r.name,
          role: r.roles[0] || 'general',
          roles: r.roles,
          dormId: r.dormId || '',
          dormTeam: r.dormTeam || '',
          dailyDutyTeam: r.dailyDutyTeam || '',
          className: r.className || '',
          particle: r.particle || 'ค่ะ',
          active: r.active !== false
        };
        await FB.saveDocMerge(['users', r.email], payload);
        updatedEmailMap[r.email] = { id: r.email, ...payload };
        removeNoEmailMatch(r.staffId, r.name);
      }

      let usedSheet = 0, usedSystem = 0;
      for (const cf of pv.conflicts) {
        if (cf.choice === 'sheet') {
          const r = cf.sheetRec;
          if (cf.sysRec?.name && cf.sysRec.name !== r.name) {
            renamePairs.push({ oldName: cf.sysRec.name, newName: r.name });
          }
          const payload = {
            staffId: r.staffId || cf.sysRec?.staffId || '',
            name: r.name,
            role: r.roles[0] || 'general',
            roles: r.roles,
            dormId: r.dormId || '',
            dormTeam: r.dormTeam || '',
            dailyDutyTeam: r.dailyDutyTeam || '',
            className: r.className || '',
            particle: r.particle || 'ค่ะ',
            active: r.active !== false
          };
          await FB.saveDocMerge(['users', r.email], payload);
          updatedEmailMap[r.email] = { id: r.email, ...payload };
          if (cf.prevEmail && cf.prevEmail !== r.email) {
            await FB.saveDocMerge(['users', cf.prevEmail], { active: false });
            if (updatedEmailMap[cf.prevEmail]) updatedEmailMap[cf.prevEmail].active = false;
          }
          usedSheet++;
        } else {
          const ex = cf.sysRec;
          const sid = ex.staffId || cf.staffId || this.generateNextStaffId();
          if (!ex.staffId) {
            await FB.saveDocMerge(['users', cf.prevEmail], { staffId: sid });
            if (updatedEmailMap[cf.prevEmail]) updatedEmailMap[cf.prevEmail].staffId = sid;
          }
          pushBackBatch.push({
            staffId: sid,
            name: ex.name,
            email: cf.prevEmail,
            rolesText: this.rolesToThaiText(getUserRoles(ex)),
            dormId: ex.dormId || '',
            dormTeam: ex.dormTeam || '',
            dailyDutyTeam: ex.dailyDutyTeam || '',
            className: ex.className || '',
            particle: ex.particle || 'ค่ะ',
            active: ex.active !== false
          });
          usedSystem++;
        }
      }

      if (pushBackBatch.length) {
        await this.callBridgePushStaffBatch(pushBackBatch);
      }

      // อัปเดตคนไม่มีอีเมล (อิง staffId -> เปลี่ยนชื่อได้ไม่ซ้ำ)
      pv.updateNoEmail.forEach(({ sheetRec: r, prevRec }) => {
        if (prevRec?.name && prevRec.name !== r.name) {
          renamePairs.push({ oldName: prevRec.name, newName: r.name });
        }
        removeNoEmailMatch(r.staffId || prevRec?.staffId, prevRec?.name || r.name);
        noEmailList.push({
          id: prevRec?.id || ('noemail_' + r.staffId),
          staffId: r.staffId,
          name: r.name,
          roles: r.roles,
          dormId: r.dormId || '',
          dormTeam: r.dormTeam || '',
          dailyDutyTeam: r.dailyDutyTeam || '',
          className: r.className || '',
          particle: r.particle || 'ค่ะ',
          active: r.active !== false
        });
      });

      pv.newNoEmail.forEach(r => {
        removeNoEmailMatch(r.staffId, r.name);
        noEmailList.push({
          id: 'noemail_' + r.staffId + '_' + Math.random().toString(36).slice(2, 5),
          staffId: r.staffId,
          name: r.name,
          roles: r.roles,
          dormId: r.dormId || '',
          dormTeam: r.dormTeam || '',
          dailyDutyTeam: r.dailyDutyTeam || '',
          className: r.className || '',
          particle: r.particle || 'ค่ะ',
          active: r.active !== false
        });
      });

      await this.syncStaffDirectoryDoc(null, noEmailList);
      await this.syncRosterFromStaffData(Object.values(updatedEmailMap), noEmailList, renamePairs);
      await FB.logAudit(`ซิงก์ StaffData (staffId) สำเร็จ (ใหม่ ${pv.newEmail.length + pv.newNoEmail.length}, ใช้ชีต ${usedSheet}, ใช้ระบบ ${usedSystem})`);
      this.toast(`ซิงก์ StaffData และอัปเดตตารางเวรเรียบร้อยแล้วค่ะ`, 'success');
    } catch (err) {
      this.toast(`ซิงก์ไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.syncBusy = false; this.hideLoadingOverlay(); this.render();
    }
  },

  async pushAllStaffToSheetAction() {
    const { url, sec } = this.getBridgeInputs();
    if (!url) return this.toast('กรุณาวาง GAS Web App URL ก่อนค่ะ', 'error');

    const emailList = this.staffList || [];
    const noEmailList = this.staffDirectory?.noEmailStaff || [];
    if (!emailList.length && !noEmailList.length) return this.toast('ยังไม่มีรายชื่อบุคลากรในระบบค่ะ', 'info');

    const items = [];
    const tempList = [];
    const ensureSid = (obj) => {
      if (obj.staffId) return obj.staffId;
      const sid = this.generateNextStaffId(tempList);
      tempList.push({ staffId: sid });
      return sid;
    };

    emailList.forEach(u => {
      const sid = ensureSid(u);
      items.push({
        staffId: sid, createIfMissing: true,
        name: u.name || u.id, email: u.id,
        rolesText: this.rolesToThaiText(getUserRoles(u)),
        dormId: u.dormId || '', dormTeam: u.dormTeam || '',
        dailyDutyTeam: u.dailyDutyTeam || '', className: u.className || '',
        particle: u.particle || 'ค่ะ', active: u.active !== false
      });
    });
    noEmailList.forEach(x => {
      const sid = ensureSid(x);
      items.push({
        staffId: sid, createIfMissing: true,
        name: x.name, email: '',
        rolesText: this.rolesToThaiText(x.roles || ['general']),
        dormId: x.dormId || '', dormTeam: x.dormTeam || '',
        dailyDutyTeam: x.dailyDutyTeam || '', className: x.className || '',
        particle: x.particle || 'ค่ะ', active: x.active !== false
      });
    });

    this.showLoadingOverlay('กำลังส่งรายชื่อและเวรลง StaffData', 'กรุณารอสักครู่...');
    this.syncBusy = true; this.render();
    try {
      FB.setBridgeConfig(url, sec);
      await FB.saveDocMerge(['config', 'main'], { gasBridgeUrl: url, gasBridgeSecret: sec });
      const res = await this.callBridgePushStaffBatch(items);
      if (!res.sheetOk) throw new Error(res.error || 'เชื่อมต่อชีตไม่สำเร็จ');
      await FB.logAudit(`ส่งรายชื่อบุคลากรและเวรทั้งหมดลง StaffData (${items.length} รายชื่อ)`);
      this.toast(`อัปเดต StaffData เรียบร้อย (แก้ไข ${res.updated || 0} · เพิ่มใหม่ ${res.created || 0})`, 'success');
    } catch (err) {
      this.toast(`ส่งลง StaffData ไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.syncBusy = false; this.hideLoadingOverlay(); this.render();
    }
  },

  /* --- เครื่องมือกดครั้งเดียว: จับคู่ staffId & ย้ายตารางเวรเดิมในแอปลงชีต StaffData --- */
  async openMigrateRosterToStaffSheet() {
    const { url, sec } = this.getBridgeInputs();
    if (!url) return this.toast('กรุณาตั้งค่าลิงก์เชื่อมชีตก่อนค่ะ', 'error');

    const rosterEntries = this.extractCurrentRosterAssignments();
    if (!rosterEntries.length) {
      return this.toast('ยังไม่พบรายชื่อครูในตารางเวรหอนอนหรือเวรประจำวัน 9 ชุดในระบบค่ะ', 'info');
    }

    this.showLoadingOverlay('กำลังดึง staffId จาก StaffData มาจับคู่ตารางเวรเดิม', 'กรุณารอสักครู่...');
    this.syncBusy = true; this.render();
    try {
      FB.setBridgeConfig(url, sec);
      const res = await FB.callBridgeGet('pullStaff');
      const sheetStaff = res.staff || [];
      if (!sheetStaff.length) return this.toast('ไม่พบรายชื่อในแท็บ StaffData ค่ะ', 'error');

      const matched = [];
      const unmatched = [];

      rosterEntries.forEach(entry => {
        const hit =
          sheetStaff.find(s => String(s.name || '').trim() === entry.name) ||
          sheetStaff.find(s => this.normalizeStaffNameKey(s.name) === entry.normKey) ||
          sheetStaff.find(s => {
            const sn = this.normalizeStaffNameKey(s.name);
            return sn && entry.normKey && (sn.includes(entry.normKey) || entry.normKey.includes(sn));
          }) || null;

        if (hit) {
          matched.push({ ...entry, staffId: hit.staffId, sheetRow: hit });
        } else {
          unmatched.push({ ...entry, staffId: '' });
        }
      });

      this._rosterMigrateDraft = { sheetStaff, matched, unmatched };

      this.openSheet(`
        <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
          <div class="min-w-0">
            <h3 class="font-display font-bold text-base text-ink truncate">ย้ายตารางเวรเดิมลง StaffData (อิง staffId)</h3>
            <p class="text-xs text-muted">ดึงเวรหอนอน & เวร 9 ชุดที่กรอกไว้แล้วมาจับคู่เขียนลงชีตครั้งเดียวจบ</p>
          </div>
          <button onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
        </div>
        <div class="p-4 space-y-3 overflow-y-auto flex-1 text-xs">
          <div class="grid grid-cols-2 gap-2 text-center tnums">
            <div class="p-3 rounded-2xl bg-emerald-50 border border-emerald-200"><b class="text-lg text-emerald-800">${matched.length}</b><p class="text-[11px] text-emerald-900">จับคู่ staffId อัตโนมัติได้</p></div>
            <div class="p-3 rounded-2xl ${unmatched.length ? 'bg-amber-50 border-amber-200' : 'bg-canvas border-line'} border"><b class="text-lg ${unmatched.length ? 'text-amber-800' : 'text-muted'}">${unmatched.length}</b><p class="text-[11px] ${unmatched.length ? 'text-amber-900' : 'text-muted'}">ชื่อสะกดไม่ตรง (เลือกคู่เอง)</p></div>
          </div>

          ${unmatched.length ? `
            <div class="space-y-2">
              <p class="font-bold text-amber-950">เลือกรายชื่อใน StaffData ให้ตรงกับชื่อในตารางเวรเดิม:</p>
              ${unmatched.map((u, idx) => `
                <div class="p-3 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-1.5">
                  <div class="flex items-center justify-between gap-2">
                    <b class="text-ink">${esc(u.name)}</b>
                    <span class="text-[10.5px] text-amber-900 font-semibold">
                      ${u.dormId ? `หอ${getDorm(u.dormId).short} ชุด ${u.dormTeam}` : ''}${u.dormId && u.dailyDutyTeam ? ' · ' : ''}${u.dailyDutyTeam ? `เวรชุด ${u.dailyDutyTeam}` : ''}
                    </span>
                  </div>
                  <select onchange="APP._rosterMigrateDraft.unmatched[${idx}].staffId=this.value;" class="w-full h-9 bg-white border border-line rounded-xl px-2.5 text-xs outline-none">
                    <option value="">-- ข้ามรายชื่อนี้ --</option>
                    ${sheetStaff.map(s => `<option value="${esc(s.staffId)}">${esc(s.staffId)} · ${esc(s.name)}</option>`).join('')}
                  </select>
                </div>
              `).join('')}
            </div>
          ` : ''}

          ${matched.length ? `
            <div class="p-3 rounded-2xl bg-canvas border border-line space-y-1.5">
              <p class="font-bold text-ink">รายการที่จับคู่สำเร็จ (${matched.length} คน)</p>
              <div class="max-h-56 overflow-y-auto space-y-1 pr-1">
                ${matched.map(m => `
                  <div class="flex items-center justify-between gap-2 py-1 border-b border-line/50 last:border-0">
                    <span class="truncate"><b class="text-indigo-700">${esc(m.staffId)}</b> ${esc(m.sheetRow.name)}</span>
                    <span class="shrink-0 text-[11px] font-semibold text-emerald-800">
                      ${m.dormId ? `หอ${getDorm(m.dormId).short}(ชุด${m.dormTeam})` : ''}${m.dormId && m.dailyDutyTeam ? ' · ' : ''}${m.dailyDutyTeam ? `เวรชุด${m.dailyDutyTeam}` : ''}
                    </span>
                  </div>
                `).join('')}
              </div>
            </div>
          ` : ''}
        </div>
        <div class="p-4 bg-white border-t border-line shrink-0 sheet-safe-pb flex gap-2">
          <button onclick="APP.closeSheet(true)" class="px-4 h-12 rounded-2xl bg-canvas border border-line font-semibold">ยกเลิก</button>
          <button onclick="APP.commitMigrateRosterToStaff()" class="flex-1 h-12 rounded-2xl bg-emerald-600 text-white font-display font-bold text-xs">ยืนยันเขียนลง StaffData & ผูก staffId</button>
        </div>
      `, false, true, false);
    } catch (err) {
      this.toast(`เตรียมย้ายข้อมูลไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.syncBusy = false; this.hideLoadingOverlay(); this.render();
    }
  },

  async commitMigrateRosterToStaff() {
    const draft = this._rosterMigrateDraft;
    if (!draft) return;
    const { sheetStaff, matched, unmatched } = draft;
    const sheetById = {};
    sheetStaff.forEach(s => { sheetById[String(s.staffId).toUpperCase()] = s; });

    // รวมข้อมูลที่จับคู่แล้ว (กันกรณีเลือก staffId ซ้ำให้รวม dorm+duty เข้าด้วยกัน)
    const mergedBySid = {};
    const addPair = (sid, item) => {
      if (!sid) return;
      const key = String(sid).toUpperCase();
      const sRow = sheetById[key];
      if (!sRow) return;
      if (!mergedBySid[key]) {
        mergedBySid[key] = {
          sRow,
          dormId: sRow.dormId || '',
          dormTeam: sRow.dormTeam || '',
          dailyDutyTeam: sRow.dailyDutyTeam || ''
        };
      }
      if (item.dormId) mergedBySid[key].dormId = item.dormId;
      if (item.dormTeam) mergedBySid[key].dormTeam = item.dormTeam;
      if (item.dailyDutyTeam) mergedBySid[key].dailyDutyTeam = item.dailyDutyTeam;
    };

    matched.forEach(m => addPair(m.staffId, m));
    unmatched.forEach(u => addPair(u.staffId, u));

    const entries = Object.values(mergedBySid);
    if (!entries.length) return this.toast('ยังไม่มีรายชื่อที่จับคู่ได้ค่ะ', 'error');

    this.showLoadingOverlay('กำลังเขียนชุดเวรลง StaffData และผูก staffId', 'อาจใช้เวลา 5–10 วินาที กรุณารอสักครู่...');
    this.closeSheet(true);
    this.syncBusy = true; this.render();

    try {
      const pushItems = [];
      const updatedEmailMap = {};
      this.staffList.forEach(u => { updatedEmailMap[u.id] = { ...u }; });
      const noEmailList = [...(this.staffDirectory?.noEmailStaff || [])];

      for (const ent of entries) {
        const s = ent.sRow;
        const nextRoles = [...new Set([...(s.roles || ['general'])])];
        if (ent.dormId && ent.dormTeam && !nextRoles.includes('dorm')) nextRoles.push('dorm');
        if (ent.dailyDutyTeam && !nextRoles.includes('duty')) nextRoles.push('duty');

        pushItems.push({
          staffId: s.staffId,
          rolesText: this.rolesToThaiText(nextRoles),
          dormId: ent.dormId || '',
          dormTeam: ent.dormTeam || '',
          dailyDutyTeam: ent.dailyDutyTeam || ''
        });

        if (s.email) {
          const uPatch = {
            staffId: s.staffId,
            name: s.name,
            role: nextRoles[0] || 'general',
            roles: nextRoles,
            dormId: ent.dormId || '',
            dormTeam: ent.dormTeam || '',
            dailyDutyTeam: ent.dailyDutyTeam || '',
            className: s.className || '',
            particle: s.particle || 'ค่ะ',
            active: s.active !== false
          };
          await FB.saveDocMerge(['users', s.email], uPatch);
          updatedEmailMap[s.email] = { ...(updatedEmailMap[s.email] || {}), id: s.email, ...uPatch };
        } else {
          const sidUp = String(s.staffId).toUpperCase();
          const nKey = this.normalizeStaffNameKey(s.name);
          const idx = noEmailList.findIndex(x => String(x.staffId || '').toUpperCase() === sidUp || this.normalizeStaffNameKey(x.name) === nKey);
          const rec = {
            id: idx >= 0 ? noEmailList[idx].id : ('noemail_' + s.staffId),
            staffId: s.staffId,
            name: s.name,
            roles: nextRoles,
            dormId: ent.dormId || '',
            dormTeam: ent.dormTeam || '',
            dailyDutyTeam: ent.dailyDutyTeam || '',
            className: s.className || '',
            particle: s.particle || 'ค่ะ',
            active: s.active !== false
          };
          if (idx >= 0) noEmailList[idx] = rec;
          else noEmailList.push(rec);
        }
      }

      const res = await this.callBridgePushStaffBatch(pushItems);
      if (!res.sheetOk) throw new Error(res.error || 'เขียนลงชีต StaffData ไม่สำเร็จ');

      await this.syncStaffDirectoryDoc(null, noEmailList);
      await this.syncRosterFromStaffData(Object.values(updatedEmailMap), noEmailList, []);
      await FB.logAudit(`ย้ายตารางเวรเดิมผูก staffId ลง StaffData สำเร็จ (${entries.length} คน)`);
      this.toast(`ผูก staffId และอัปเดตเวรลง StaffData สำเร็จ ${entries.length} คน ค่ะ`, 'success');
    } catch (err) {
      this.toast(`ย้ายข้อมูลไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.syncBusy = false; this.hideLoadingOverlay(); this.render();
    }
  },

  async syncInfirmaryByMode(mode) {
    const url = document.getElementById('inpBridgeUrl')?.value.trim() || this.config?.gasBridgeUrl;
    const sec = document.getElementById('inpBridgeSecret')?.value.trim() || this.config?.gasBridgeSecret || 'PLP-BRIDGE-2569';
    if (!url) return this.toast('กรุณาวาง GAS Web App URL ก่อนค่ะ', 'error');

    const params = { mode };
    if (mode === 'range') {
      params.start = this.infirmarySyncStart;
      params.end = this.infirmarySyncEnd;
      if (!params.start || !params.end || params.start > params.end) {
        return this.toast('กรุณาเลือกช่วงวันที่ให้ถูกต้องค่ะ', 'error');
      }
    }

    this.showLoadingOverlay('กำลังซิงก์ประวัติเรือนพยาบาล', 'กรุณารอสักครู่...');
    this.syncBusy = true; this.render();
    try {
      FB.setBridgeConfig(url, sec);
      await FB.saveDocMerge(['config', 'main'], { gasBridgeUrl: url, gasBridgeSecret: sec });
      const res = await FB.callBridgeGet('pullInfirmary', params);
      if (!res.cases?.length) return this.toast('ไม่พบข้อมูลเคสในช่วงวันที่ที่เลือกค่ะ', 'info');
      await FB.importInfirmaryHistoryBatch(res.cases);
      const symMaster = this.getCfg().symptomsList?.length ? this.getCfg().symptomsList : DEFAULT_SYMPTOMS;
      const yms = [...new Set(res.cases.map(c => (c.date || '').slice(0, 7)).filter(x => /^\d{4}-\d{2}$/.test(x)))];
      for (const ym of yms) {
        await FB.recomputeMonthlyStatsForMonth(ym, symMaster);
      }
      const label = mode === 'today' ? 'เฉพาะวันนี้' : mode === 'range' ? `${formatThaiDate(params.start)}–${formatThaiDate(params.end)}` : 'ทั้งหมด';
      await FB.logAudit(`ซิงก์ประวัติเจ็บป่วย (${label}: ${res.count} เคส)`);
      this.toast(`ซิงก์ประวัติเจ็บป่วย (${label}) สำเร็จ ${res.count} เคส ค่ะ`, 'success');
    } catch (err) { this.toast(`ซิงก์ไม่สำเร็จ: ${err.message}`, 'error'); }
    finally { this.syncBusy = false; this.hideLoadingOverlay(); this.render(); }
  },

  async rebuildMonthlyStatsAction() {
    this.showLoadingOverlay('กำลังคำนวณสถิติรายเดือนใหม่', 'กรุณารอสักครู่...');
    this.syncBusy = true; this.render();
    try {
      const symMaster = this.getCfg().symptomsList?.length ? this.getCfg().symptomsList : DEFAULT_SYMPTOMS;
      const res = await FB.rebuildAllInfirmaryMonthlyStats(symMaster);
      await FB.logAudit(`สร้างเอกสารสรุปสถิติรายเดือนสำเร็จ (${res.monthsCount} เดือน จาก ${res.totalCases} เคส)`);
      this.toast(`สร้างสรุปสถิติรายเดือนครบ ${res.monthsCount} เดือน เรียบร้อยแล้วค่ะ`, 'success');
    } catch (err) {
      this.toast(`สร้างสรุปสถิติไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.syncBusy = false; this.hideLoadingOverlay(); this.render();
    }
  }
};
