/**
 * js/admin-maintenance.js (v4.9.24 — Entry-ATK Pre-Entry Sync in Pathogen Repair + Custom Reset & Year-End Archive)
 * เครื่องมือซ่อมบำรุงและดูแลวงจรข้อมูลสำหรับผู้ดูแลระบบ:
 * - ตรวจสอบและซ่อมแซมข้อมูลโรคติดต่อทั้ง 3 แหล่ง (infirmaryCases ↔ pathogenLogs ↔ ชีต PathogenLogs)
 * - เครื่องมือรีเซตข้อมูลรายวันแบบคัสตอม (Custom Reset — ใช้ setDocPath แทน saveDocMerge เพื่อให้ล้าง Map ใน Firestore ได้จริง + รองรับช่วงวัน + จิ้มชิปไม่เด้งขึ้นบน)
 * - เครื่องมือปิดปีการศึกษาและสำรองข้อมูล (Year-End Archive) + รีเซตสถานะตั้งต้นหอนอน
 */
import { FB } from './firebase-core.js?v=4.9.14';
import { where, deleteField } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import {
  DORMS, esc, getDorm, todayISO, addDaysISO, formatThaiDate
} from './shared-utils.js?v=4.9.14';

export const AdminMaintenanceMethods = {
  /* --- ระบบตรวจสอบและซ่อมแซมข้อมูลโรคติดต่อ (infirmaryCases <-> pathogenLogs <-> ชีต PathogenLogs) --- */
  _pathogenRepairPlan: null,

  parseDiseaseListAdmin(raw) {
    const s = String(raw || '').trim();
    if (!s || s === '-' || s === 'ไม่มี' || s === 'ไม่พบเชื้อ' || s.toLowerCase() === 'none' || s.toLowerCase() === 'negative') return [];
    return s
      .replace(/พบเชื้อ\s*[:：]?\s*/gi, '')
      .replace(/ผลตรวจ\s*[:：]?\s*/gi, '')
      .replace(/ไม่พบเชื้อ/gi, '')
      .split(/[,+|]+/)
      .map(x => String(x || '').trim())
      .filter(x => x && x !== '-' && x !== 'ไม่มี' && x !== 'ไม่พบเชื้อ' && x.toLowerCase() !== 'none');
  },

  extractDiseasesFromCaseAdmin(c) {
    if (!c || typeof c !== 'object') return [];
    const out = [];
    const addMany = (v) => {
      if (Array.isArray(v)) v.forEach(item => this.parseDiseaseListAdmin(item).forEach(d => out.push(d)));
      else if (v) this.parseDiseaseListAdmin(v).forEach(d => out.push(d));
    };
    if (Array.isArray(c.atkDiseases) && c.atkDiseases.length && String(c.atkResult || '').toUpperCase() !== 'NEGATIVE') addMany(c.atkDiseases);
    if (Array.isArray(c.contagiousDiseases) && c.contagiousDiseases.length) addMany(c.contagiousDiseases);
    if (Array.isArray(c.diseases) && c.diseases.length) addMany(c.diseases);
    if (c.otherDisease) addMany(c.otherDisease);
    if (!out.length) {
      if (c.pathogen) addMany(c.pathogen);
      if (c.atkText && !String(c.atkText).includes('ไม่พบเชื้อ')) addMany(c.atkText);
    }
    return [...new Set(out)];
  },

  async callBridgePostGeneric(action, extraPayload = {}) {
    const { url, sec } = this.getBridgeInputs();
    if (!url) return { sheetOk: false, skipped: true, error: 'ยังไม่ได้ตั้งค่าลิงก์ GAS Bridge' };
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action, secret: sec, ...extraPayload })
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

  async previewPathogenDataRepair() {
    const { url, sec } = this.getBridgeInputs();
    if (!url) return this.toast('กรุณาตั้งค่า GAS Web App URL ก่อนซ่อมแซมข้อมูลค่ะ', 'error');

    this.showLoadingOverlay('กำลังตรวจสอบข้อมูลโรคติดต่อทั้ง 3 แหล่ง', 'กำลังเทียบเคสเรือนพยาบาล, แอป และแท็บ PathogenLogs ในชีต...');
    this.syncBusy = true; this.render();
    try {
      FB.setBridgeConfig(url, sec);
      const [allCases, fsLogs, sheetRes] = await Promise.all([
        FB.getDocsQuery('infirmaryCases', []),
        FB.getDocsQuery('pathogenLogs', []),
        FB.callBridgeGet('pullPathogenLogs', {}).catch(err => ({ status: 'error', message: err.message, logs: [] }))
      ]);

      if (sheetRes?.status === 'error') {
        throw new Error(`ดึงแท็บ PathogenLogs จากชีตไม่สำเร็จ (${sheetRes.message}) — กรุณาอัปเดต Code.gs เป็น v4.5.5 และกด Deploy New version ก่อนค่ะ`);
      }

      const sheetLogs = Array.isArray(sheetRes?.logs) ? sheetRes.logs : [];
      const normStuName = (s) => String(s || '')
        .replace(/^(เด็กชาย|เด็กหญิง|ด\.ช\.|ด\.ญ\.|นาย|นางสาว|น\.ส\.|นาง)\s*/gi, '')
        .replace(/\s*\([^)]*\)\s*/g, '')
        .replace(/\s+/g, '')
        .trim()
        .toLowerCase();

      const casesById = new Map();
      const casesWithDisease = new Map();
      const casesByDateSid = new Map();
      const casesByDateName = new Map();

      (allCases || []).forEach(c => {
        if (!c?.id) return;
        casesById.set(c.id, c);
        const dStr = String(c.date || '').slice(0, 10);
        if (dStr && c.studentId) {
          const k = `${dStr}__${String(c.studentId).trim()}`;
          if (!casesByDateSid.has(k)) casesByDateSid.set(k, c);
        }
        if (dStr) {
          const n1 = normStuName(c.studentNameNoTitle || c.studentName || '');
          if (n1 && !casesByDateName.has(`${dStr}__${n1}`)) casesByDateName.set(`${dStr}__${n1}`, c);
        }
        const dis = this.extractDiseasesFromCaseAdmin(c);
        if (dis.length) casesWithDisease.set(c.id, { c, diseases: dis });
      });

      const findMatchedCase = (rec) => {
        if (rec.caseId && casesById.has(rec.caseId)) return casesById.get(rec.caseId);
        const dStr = String(rec.date || '').slice(0, 10);
        if (!dStr) return null;
        if (rec.studentId) {
          const hit = casesByDateSid.get(`${dStr}__${String(rec.studentId).trim()}`);
          if (hit) return hit;
        }
        const nm = normStuName(rec.studentNameNoTitle || rec.studentName || '');
        if (nm && casesByDateName.has(`${dStr}__${nm}`)) return casesByDateName.get(`${dStr}__${nm}`);
        return null;
      };

      const fsById = new Map();
      (fsLogs || []).forEach(l => { if (l?.id) fsById.set(l.id, l); });

      const sheetByCid = new Map();
      sheetLogs.forEach(sl => {
        if (sl?.caseId) sheetByCid.set(sl.caseId, sl);
      });

      const toDeleteFsIds = [];
      const toBackfillCases = new Map(); // caseId -> { caseId, diseases }
      const finalMap = new Map(); // key = docId in Firestore pathogenLogs

      const isCaseEntryAtk = (caseObj) => {
        if (!caseObj) return false;
        if (typeof FB.isEntryAtkCase === 'function') return FB.isEntryAtkCase(caseObj);
        if (caseObj.preEntry === true) return true;
        const raw = Array.isArray(caseObj.symptoms) ? caseObj.symptoms.join(' ') : String(caseObj.symptoms || '');
        const low = raw.toLowerCase();
        return low.includes('รับเข้า') && (low.includes('atk') || low.includes('covid') || low.includes('โควิด'));
      };

      // 1) เคสจาก infirmaryCases ที่มีโรคติดต่อเป็นแหล่งข้อมูลหลัก
      casesWithDisease.forEach(({ c, diseases }, cid) => {
        const docId = `case_${cid}`;
        const dormId = c.dormId || 'day';
        const dormLabel = c.dormitory || (DORMS.some(dm => dm.id === dormId) ? getDorm(dormId).short : 'ไป-กลับ');
        const isPre = isCaseEntryAtk(c);
        finalMap.set(docId, {
          docId,
          caseId: cid,
          date: String(c.date || '').slice(0, 10),
          studentId: c.studentId || '',
          studentName: c.studentName || c.studentNameNoTitle || '-',
          studentNameNoTitle: c.studentNameNoTitle || c.studentName || '-',
          dormId,
          dormitory: dormLabel,
          className: c.className || '-',
          diseases,
          pathogen: diseases.join(', '),
          preEntry: isPre,
          source: isPre ? 'ตรวจพบก่อนเข้า รร. (รับเข้า)' : 'เรือนพยาบาล',
          updatedBy: c.updatedBy || 'ซ่อมแซมข้อมูลอัตโนมัติ'
        });
      });

      // 2) ตรวจเอกสารเดิมใน Firestore pathogenLogs เพื่อหา Ghost Records และเชื่อมกับเคสเก่าในวันเดียวกัน
      (fsLogs || []).forEach(l => {
        const docId = l.id;
        const dis = this.extractDiseasesFromCaseAdmin(l);
        const linkedCid = l.caseId || (docId.startsWith('case_') ? docId.slice(5) : '');
        const inSheet = linkedCid && sheetByCid.has(linkedCid);

        if (!dis.length || !l.date) {
          toDeleteFsIds.push(docId);
          return;
        }
        if (linkedCid && casesById.has(linkedCid)) {
          const exCase = casesById.get(linkedCid);
          const isLeg = Boolean(exCase.isLegacySheet || String(linkedCid).startsWith('LEG_R'));
          if (!casesWithDisease.has(linkedCid)) {
            if (isLeg) {
              // เคสเก่าจากชีตเดิมที่ยังไม่มีฟิลด์โรค -> เชื่อมและเติมชื่อโรคกลับเข้าเคส
              toBackfillCases.set(linkedCid, { caseId: linkedCid, diseases: dis });
              const targetDocId = `case_${linkedCid}`;
              if (docId !== targetDocId) toDeleteFsIds.push(docId);
              if (!finalMap.has(targetDocId)) {
                const dormId = exCase.dormId || l.dormId || 'day';
                const dormLabel = exCase.dormitory || l.dormitory || (DORMS.some(dm => dm.id === dormId) ? getDorm(dormId).short : 'ไป-กลับ');
                finalMap.set(targetDocId, {
                  docId: targetDocId,
                  caseId: linkedCid,
                  date: String(exCase.date || l.date || '').slice(0, 10),
                  studentId: exCase.studentId || l.studentId || '',
                  studentName: exCase.studentName || exCase.studentNameNoTitle || l.studentName || '-',
                  studentNameNoTitle: exCase.studentNameNoTitle || l.studentName || '-',
                  dormId,
                  dormitory: dormLabel,
                  className: exCase.className || l.className || '-',
                  diseases: dis,
                  pathogen: dis.join(', '),
                  preEntry: Boolean(l.preEntry || isCaseEntryAtk(exCase)),
                  source: (l.preEntry || isCaseEntryAtk(exCase)) ? 'ตรวจพบก่อนเข้า รร. (รับเข้า)' : (l.source || 'เรือนพยาบาล'),
                  updatedBy: l.updatedBy || 'เชื่อมเคสเก่าอัตโนมัติ'
                });
              }
            } else {
              // เคสจากแอปที่ผู้ใช้จงใจเอาติ๊กโรคออก -> ลบทิ้ง
              toDeleteFsIds.push(docId);
            }
          }
          return;
        }
        if (docId.startsWith('case_C') && !casesById.has(linkedCid) && !inSheet) {
          toDeleteFsIds.push(docId);
          return;
        }

        // ลองจับคู่กับเคสในวันเดียวกันด้วย วันที่+รหัสนักเรียน/ชื่อ (กรณีไม่ใช่ Pre-entry)
        const matchedCase = !l.preEntry ? findMatchedCase({ caseId: linkedCid, date: l.date, studentId: l.studentId, studentName: l.studentName }) : null;
        if (matchedCase) {
          const targetDocId = `case_${matchedCase.id}`;
          if (docId !== targetDocId) toDeleteFsIds.push(docId);
          if (!casesWithDisease.has(matchedCase.id)) {
            toBackfillCases.set(matchedCase.id, { caseId: matchedCase.id, diseases: dis });
          }
          if (!finalMap.has(targetDocId)) {
            const dormId = matchedCase.dormId || l.dormId || 'day';
            const dormLabel = matchedCase.dormitory || l.dormitory || (DORMS.some(dm => dm.id === dormId) ? getDorm(dormId).short : 'ไป-กลับ');
            finalMap.set(targetDocId, {
              docId: targetDocId,
              caseId: matchedCase.id,
              date: String(matchedCase.date || l.date || '').slice(0, 10),
              studentId: matchedCase.studentId || l.studentId || '',
              studentName: matchedCase.studentName || matchedCase.studentNameNoTitle || l.studentName || '-',
              studentNameNoTitle: matchedCase.studentNameNoTitle || l.studentName || '-',
              dormId,
              dormitory: dormLabel,
              className: matchedCase.className || l.className || '-',
              diseases: dis,
              pathogen: dis.join(', '),
              preEntry: Boolean(l.preEntry || isCaseEntryAtk(matchedCase)),
              source: (l.preEntry || isCaseEntryAtk(matchedCase)) ? 'ตรวจพบก่อนเข้า รร. (รับเข้า)' : (l.source || 'เรือนพยาบาล'),
              updatedBy: l.updatedBy || 'เชื่อมเคสเก่าอัตโนมัติ'
            });
          }
          return;
        }

        // รายการ preEntry, รายการจากป้อมยาม, หรือรายการย้อนหลังที่ไม่มีเคสเรือนพยาบาล -> คงไว้
        if (!finalMap.has(docId)) {
          const dormId = l.dormId || 'day';
          const dormLabel = l.dormitory || (DORMS.some(dm => dm.id === dormId) ? getDorm(dormId).short : 'ไป-กลับ');
          finalMap.set(docId, {
            docId,
            caseId: linkedCid || docId,
            date: String(l.date || '').slice(0, 10),
            studentId: l.studentId || '',
            studentName: l.studentName || '-',
            studentNameNoTitle: l.studentName || '-',
            dormId,
            dormitory: dormLabel,
            className: l.className || '-',
            diseases: dis,
            pathogen: dis.join(', '),
            preEntry: Boolean(l.preEntry),
            source: l.source || (l.preEntry ? 'ตรวจพบก่อนเข้า รร.' : 'เรือนพยาบาล'),
            updatedBy: l.updatedBy || ''
          });
        }
      });

      // 3) นำเข้าแถวที่มีในแท็บ PathogenLogs ของชีต (เช่น ที่คัดด้วย Gemini จากชีตเก่า) พร้อมจับคู่เชื่อมเคสเดิมในวันเดียวกัน
      let fromSheetNewCount = 0;
      const existingCompositeKeys = new Set();
      finalMap.forEach(v => {
        existingCompositeKeys.add(`${v.date}__${v.studentId || normStuName(v.studentName)}__${v.preEntry ? 'PRE' : 'IN'}`);
      });

      sheetLogs.forEach(sl => {
        const matchedCase = !sl.preEntry ? findMatchedCase(sl) : null;
        const resolvedCid = matchedCase ? matchedCase.id : sl.caseId;
        const isMatchedLegacy = matchedCase && Boolean(matchedCase.isLegacySheet || String(matchedCase.id).startsWith('LEG_R'));

        // หากเป็นเคสสร้างใหม่จากแอป (C...) ที่ผู้ใช้จงใจเอาติ๊กโรคออกแล้ว ไม่นำเข้าซ้ำ
        if (matchedCase && !isMatchedLegacy && !casesWithDisease.has(matchedCase.id) && String(sl.caseId || '') === String(matchedCase.id)) {
          return;
        }

        const safeCid = String(resolvedCid || '').replace(/[^a-zA-Z0-9_-]/g, '_');
        const docId = safeCid.startsWith('case_') ? safeCid : `case_${safeCid}`;
        const compKey = `${sl.date}__${(matchedCase?.studentId || sl.studentId) || normStuName(sl.studentName)}__${sl.preEntry ? 'PRE' : 'IN'}`;

        if (finalMap.has(docId) || existingCompositeKeys.has(compKey)) {
          if (matchedCase && !casesWithDisease.has(matchedCase.id)) {
            toBackfillCases.set(matchedCase.id, { caseId: matchedCase.id, diseases: sl.diseases });
          }
          return;
        }

        if (matchedCase && !casesWithDisease.has(matchedCase.id)) {
          toBackfillCases.set(matchedCase.id, { caseId: matchedCase.id, diseases: sl.diseases });
        }

        fromSheetNewCount++;
        existingCompositeKeys.add(compKey);
        finalMap.set(docId, {
          docId,
          caseId: resolvedCid,
          date: sl.date,
          studentId: matchedCase?.studentId || sl.studentId || '',
          studentName: matchedCase?.studentName || matchedCase?.studentNameNoTitle || sl.studentName || '-',
          studentNameNoTitle: matchedCase?.studentNameNoTitle || sl.studentName || '-',
          dormId: matchedCase?.dormId || sl.dormId || 'day',
          dormitory: matchedCase?.dormitory || sl.dormitory || 'ไป-กลับ',
          className: matchedCase?.className || sl.className || '-',
          diseases: sl.diseases,
          pathogen: sl.diseases.join(', '),
          preEntry: Boolean(sl.preEntry),
          source: sl.source || 'แท็บ PathogenLogs (ชีต)',
          updatedBy: sl.updatedBy || 'PathogenLogs Sheet'
        });
      });

      // 4) คำนวณรายการที่ต้องเขียนขึ้น Firestore (ใหม่, โรคไม่ตรง หรือ caseId เพิ่งเชื่อมใหม่)
      const toUpsertFs = [];
      finalMap.forEach(rec => {
        const cur = fsById.get(rec.docId);
        const curDis = cur ? this.extractDiseasesFromCaseAdmin(cur).slice().sort().join('|') : '';
        const nextDis = rec.diseases.slice().sort().join('|');
        if (!cur || curDis !== nextDis || String(cur.date || '').slice(0, 10) !== rec.date || String(cur.caseId || '') !== String(rec.caseId || '') || Boolean(cur.preEntry) !== Boolean(rec.preEntry)) {
          toUpsertFs.push(rec);
        }
      });

      const finalList = Array.from(finalMap.values()).sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));

      this._pathogenRepairPlan = {
        casesWithDiseaseCount: casesWithDisease.size,
        fsCurrentCount: (fsLogs || []).length,
        sheetCurrentCount: sheetLogs.length,
        toDeleteFsIds: [...new Set(toDeleteFsIds)],
        toUpsertFs,
        toBackfillCases: Array.from(toBackfillCases.values()),
        fromSheetNewCount,
        finalList,
        replaceSheet: true
      };

      this.renderPathogenRepairSheet();
    } catch (err) {
      this.toast(`ตรวจสอบข้อมูลไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.syncBusy = false;
      this.hideLoadingOverlay();
      this.render();
    }
  },

  renderPathogenRepairSheet() {
    const p = this._pathogenRepairPlan;
    if (!p) return;
    this.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="plp-t-section text-ink truncate">ผลการตรวจสอบข้อมูลโรคติดต่อ</h3>
          <p class="text-xs text-muted">เทียบทั้ง 3 แหล่ง (เคสเรือนพยาบาล · แอป · ชีต PathogenLogs)</p>
        </div>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3 overflow-y-auto flex-1 text-xs">
        <div class="grid grid-cols-3 gap-2 text-center tnums">
          <div class="p-3 rounded-2xl bg-[#F2F7FD]">
            <p class="font-bold text-lg text-[#203A3C]">${p.casesWithDiseaseCount}</p>
            <p class="text-[10.5px] text-muted mt-0.5">ในเคสเรือนพยบ.</p>
          </div>
          <div class="p-3 rounded-2xl bg-[#F2F7FD]">
            <p class="font-bold text-lg text-[#3F8897]">${p.fsCurrentCount}</p>
            <p class="text-[10.5px] text-muted mt-0.5">ในแอป (เดิม)</p>
          </div>
          <div class="p-3 rounded-2xl bg-[#F2F7FD]">
            <p class="font-bold text-lg text-[#B35C16]">${p.sheetCurrentCount}</p>
            <p class="text-[10.5px] text-muted mt-0.5">ในชีต (เดิม)</p>
          </div>
        </div>

        <div class="p-3.5 rounded-2xl bg-[#E6F1F4] space-y-1.5 tnums">
          <p class="font-bold text-sm text-[#203A3C]">สรุปสิ่งที่จะดำเนินการซ่อมแซม</p>
          <p>• ลบรายการค้าง/เคสที่เอาติ๊กโรคออกในแอป: <b class="text-rose-700">${p.toDeleteFsIds.length} รายการ</b></p>
          <p>• อัปเดต/เพิ่มรายการเข้าแอป (รวมนำเข้าจากชีต ${p.fromSheetNewCount} รายการ): <b class="text-emerald-700">${p.toUpsertFs.length} รายการ</b></p>
          <p>• เชื่อมและเติมชื่อโรคเข้าเคสเก่าที่ตรงวันและชื่อนักเรียน: <b class="text-[#2B79AE]">${(p.toBackfillCases || []).length} เคส</b></p>
          <p>• ยอดสุทธิหลังซ่อมแซม (จะตรงกันทั้งแอปและชีต): <b class="text-[#203A3C]">${p.finalList.length} รายการ</b></p>
        </div>

        <label class="p-3 rounded-2xl bg-amber-50/80 border border-amber-200/70 flex items-start gap-2.5 cursor-pointer">
          <input type="checkbox" ${p.replaceSheet ? 'checked' : ''} onchange="APP._pathogenRepairPlan.replaceSheet=this.checked;" class="w-4 h-4 mt-0.5 accent-[#203A3C] shrink-0" />
          <span class="text-amber-950 leading-snug"><b>เขียนแท็บ PathogenLogs ในชีตใหม่ทั้งหมดให้ตรงกับยอดสุทธิ (${p.finalList.length} แถว)</b> เพื่อลบแถวซ้ำหรือแถวที่ค้างในชีตออกด้วย</span>
        </label>
      </div>
      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb flex gap-2">
        <button type="button" onclick="APP.closeSheet(true)" class="plp-btn plp-btn-secondary flex-1">ยกเลิก</button>
        <button type="button" onclick="APP.commitPathogenDataRepair(this)" class="plp-btn plp-btn-primary flex-[1.6]">ยืนยันซ่อมแซมและซิงก์</button>
      </div>
    `, false, false, false);
  },

  async commitPathogenDataRepair(btnEl) {
    const p = this._pathogenRepairPlan;
    if (!p) return;
    this.showLoadingOverlay('กำลังซ่อมแซมและซิงก์ข้อมูลโรคติดต่อ', 'กรุณารอสักครู่ อย่าเพิ่งปิดหน้านี้...');
    this.syncBusy = true;
    try {
      // 1) ลบ Ghost docs ใน Firestore
      for (const delId of p.toDeleteFsIds) {
        await FB.deleteDocPath(['pathogenLogs', delId]).catch(() => {});
      }
      // 2) เพิ่ม/อัปเดตรายการใน Firestore
      for (const rec of p.toUpsertFs) {
        await FB.saveDocMerge(['pathogenLogs', rec.docId], {
          date: rec.date,
          studentId: rec.studentId,
          studentName: rec.studentName,
          dormId: rec.dormId,
          className: rec.className,
          diseases: rec.diseases,
          pathogen: rec.pathogen,
          preEntry: Boolean(rec.preEntry),
          caseId: rec.caseId,
          source: rec.source,
          updatedBy: rec.updatedBy
        });
      }
      // 2.5) เชื่อมและเติมชื่อโรคกลับเข้าไปในเคสเก่า (infirmaryCases) เพื่อให้กด "ดู/แก้เคส" เปิดได้ตรงจุด
      const atkKnown = ['COVID-19', 'Flu A', 'Flu B', 'RSV'];
      for (const bf of (p.toBackfillCases || [])) {
        const disList = bf.diseases || [];
        const atkDis = disList.filter(d => atkKnown.includes(d));
        const contDis = disList.filter(d => !atkKnown.includes(d));
        await FB.saveDocMerge(['infirmaryCases', bf.caseId], {
          pathogen: disList.join(', '),
          atkResult: atkDis.length ? 'POSITIVE' : '',
          atkDiseases: atkDis,
          contagiousDiseases: contDis
        }).catch(() => {});
      }
      // 3) ซิงก์ลงแท็บ PathogenLogs บน Google Sheets
      const sheetRes = await this.callBridgePostGeneric('syncPathogenLogsBatch', {
        items: p.finalList,
        replaceAll: Boolean(p.replaceSheet)
      });
      if (!sheetRes.sheetOk) {
        throw new Error(sheetRes.error || 'เขียนลงแท็บ PathogenLogs ไม่สำเร็จ');
      }

      await FB.logAudit(`ซ่อมแซมข้อมูลโรคติดต่อสำเร็จ (ลบค้าง ${p.toDeleteFsIds.length}, อัปเดตแอป ${p.toUpsertFs.length}, ซิงก์ชีต ${p.finalList.length} รายการ)`);
      this.closeSheet(true);
      this._pathogenRepairPlan = null;
      this.toast(`ซ่อมแซมเรียบร้อย! ข้อมูลแอปและชีตตรงกันแล้ว (${p.finalList.length} รายการ)`, 'success');
    } catch (err) {
      this.toast(`ซ่อมแซมไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.syncBusy = false;
      this.hideLoadingOverlay();
      this.render();
    }
  },


  /* ======================================================================
   * เครื่องมือรีเซตข้อมูลแบบคัสตอม (Custom Reset — ผ่าน FB.* รองรับ Sandbox)
   * แก้บั๊ก v4.9.22:
   * 1) ใช้ FB.setDocPath(..., false) แทน saveDocMerge เพื่อให้ล้าง Map field ({}) ใน Firestore ได้จริง
   * 2) ไม่กลืน Error เงียบๆ และซิงก์ล้าง dailySummary ควบคู่ + เพิ่มตัวเลือกลบเอกสารหอทั้งวัน/ครูเวร/สรุปวัน
   * 3) จิ้มชิปอัปเดต DOM เฉพาะจุด + จำตำแหน่ง scrollTop เพื่อไม่ให้หน้าเด้งกลับบนสุด
   * ====================================================================== */
  _crCatKeys: {
    A: ['deleteDailyDormDoc', 'dailyStatuses', 'confirmMorning', 'confirmEvening', 'inOutLogs', 'mTemps', 'mNotes', 'mFeverCare', 'eTemps', 'eNotes', 'eFeverCare', 'overnightFollowUp', 'morningMoods', 'sleepEntries', 'medMorning', 'medAfternoon', 'medEvening', 'medBedtime', 'hkMorning', 'hkNoon', 'hkEvening', 'dailyNote', 'pendingItems'],
    B: ['resetStatuses', 'clearHomeSince', 'clearHomeReasons', 'clearInitialized', 'belMed', 'belIdCard', 'belDisCard', 'belItems', 'clearAppointments', 'clearWallets', 'clearRepairs'],
    C: ['dailyDuty', 'dailySummary', 'nurseCalls', 'dailyGate', 'dailySport', 'infirmaryCases']
  },

  _crLabelMap: {
    deleteDailyDormDoc: 'ลบเอกสารหอวันนี้ทั้งชุด',
    dailyStatuses: 'สถานะเช็คชื่อรายวัน & ยอดรวม',
    confirmMorning: 'ยืนยันยอดเช้า', confirmEvening: 'ยืนยันยอดเย็น', inOutLogs: 'ประวัติเข้า–ออกระหว่างวัน',
    mTemps: 'อุณหภูมิเช้า', mNotes: 'โน้ตอาการเช้า', mFeverCare: 'ดูแลไข้เช้า',
    eTemps: 'อุณหภูมิเย็น', eNotes: 'โน้ตอาการเย็น', eFeverCare: 'ดูแลไข้เย็น',
    overnightFollowUp: 'เช็กซ้ำเมื่อคืน', morningMoods: 'อารมณ์ตอนตื่น', sleepEntries: 'เวลานอน–ตื่น',
    medMorning: 'ยาเช้า', medAfternoon: 'ยากลางวัน', medEvening: 'ยาเย็น', medBedtime: 'ยาก่อนนอน',
    hkMorning: 'แม่บ้านเช้า', hkNoon: 'แม่บ้านกลางวัน', hkEvening: 'แม่บ้านเย็น',
    dailyNote: 'โน้ตประจำวัน', pendingItems: 'ของค้างที่หอ',
    resetStatuses: 'รีเซตสถานะกลับอยู่หอ', clearHomeSince: 'วันที่กลับบ้าน', clearHomeReasons: 'สาเหตุกลับบ้าน',
    clearInitialized: 'สถานะตั้งต้นหอ',
    belMed: 'ของใช้:ยา', belIdCard: 'ของใช้:บัตรปชช.', belDisCard: 'ของใช้:บัตรคนพิการ', belItems: 'ของใช้:ส่วนตัว',
    clearAppointments: 'วันนัดพบแพทย์', clearWallets: 'ยอดเงินค่าขนม', clearRepairs: 'รายการแจ้งซ่อม',
    dailyDuty: 'ครูเวรรับเช้า–ส่งเย็น', dailySummary: 'สรุปยอดรวมรายวัน',
    nurseCalls: 'คิวเรียกพบพยาบาล', dailyGate: 'บันทึกป้อมยาม', dailySport: 'บันทึกกีฬาเย็น', infirmaryCases: 'เคสเรือนพยาบาล(ในแอป)'
  },

  openCustomResetSheet() {
    this.customResetDraft = {
      date: todayISO(),
      endDate: '',
      dorms: [DORMS[0].id],
      opts: {
        deleteDailyDormDoc: false, dailyStatuses: false,
        confirmMorning: false, confirmEvening: false, inOutLogs: false,
        mTemps: false, mNotes: false, mFeverCare: false,
        eTemps: false, eNotes: false, eFeverCare: false,
        overnightFollowUp: false, morningMoods: false, sleepEntries: false,
        medMorning: false, medAfternoon: false, medEvening: false, medBedtime: false,
        hkMorning: false, hkNoon: false, hkEvening: false,
        dailyNote: false, pendingItems: false,
        resetStatuses: false, keepHomeSince: true, keepHomeReasons: true,
        clearHomeSince: false, clearHomeReasons: false, clearInitialized: false,
        belMed: false, belIdCard: false, belDisCard: false, belItems: false,
        clearAppointments: false, clearWallets: false, clearRepairs: false,
        dailyDuty: false, dailySummary: false,
        nurseCalls: false, dailyGate: false, dailySport: false, infirmaryCases: false
      },
      confirmWord: '',
      busy: false,
      progressText: '',
      lastErrors: []
    };
    this.renderCustomResetSheet(true);
  },

  getCustomResetDateList() {
    const d = this.customResetDraft;
    if (!d?.date) return [];
    const start = d.date;
    const end = (d.endDate && d.endDate >= start) ? d.endDate : start;
    const list = [];
    let cur = start;
    while (cur <= end && list.length < 62) {
      list.push(cur);
      if (cur === end) break;
      cur = addDaysISO(cur, 1);
    }
    return list;
  },

  getCustomResetDateRangeLabel() {
    const dates = this.getCustomResetDateList();
    if (!dates.length) return '-';
    if (dates.length === 1) return formatThaiDate(dates[0]);
    return `${formatThaiDate(dates[0])} – ${formatThaiDate(dates[dates.length - 1])} (${dates.length} วัน)`;
  },

  customResetNeedsDorm() {
    const o = this.customResetDraft?.opts || {};
    return [...this._crCatKeys.A, ...this._crCatKeys.B].some(k => Boolean(o[k]));
  },

  getCustomResetSelectedLabels() {
    const o = this.customResetDraft?.opts || {};
    return Object.keys(this._crLabelMap).filter(k => o[k]).map(k => this._crLabelMap[k]);
  },

  // อัปเดตเฉพาะจุดบน DOM เพื่อไม่ให้หน้าต่างรีเรนเดอร์ใหม่และไม่เด้งกลับบนสุด
  syncCustomResetDom() {
    const d = this.customResetDraft;
    if (!d) return;
    const o = d.opts;

    const dormCntEl = document.getElementById('crDormCount');
    if (dormCntEl) dormCntEl.textContent = `หอนอน (${d.dorms.length}/6 หอ)`;
    DORMS.forEach(dm => {
      const el = document.getElementById(`crDorm_${dm.id}`);
      if (!el) return;
      const on = d.dorms.includes(dm.id);
      el.className = `px-3 py-1.5 rounded-full font-bold text-[11px] transition ${on ? 'text-white' : 'bg-white text-ink border border-line/70'}`;
      el.style.background = on ? dm.main : '';
      el.textContent = `${on ? '✓ ' : ''}${dm.short}`;
    });

    Object.keys(this._crLabelMap).forEach(key => {
      const btn = document.getElementById(`crOpt_${key}`);
      if (!btn) return;
      const on = Boolean(o[key]);
      const baseLbl = btn.dataset.label || this._crLabelMap[key];
      const isDangerAll = key === 'deleteDailyDormDoc';
      btn.className = `px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition ${
        on
          ? 'bg-rose-600 text-white border-transparent shadow-sm'
          : isDangerAll
            ? 'bg-rose-50 text-rose-800 border-rose-200'
            : 'bg-white text-ink border-line'
      }`;
      btn.textContent = `${on ? '✓ ' : ''}${baseLbl}`;
    });

    const rsBox = document.getElementById('crResetStatusesBox');
    if (rsBox) rsBox.classList.toggle('hidden', !o.resetStatuses);
    const keepSinceCb = document.getElementById('crKeepHomeSinceCb');
    if (keepSinceCb) keepSinceCb.checked = Boolean(o.keepHomeSince);
    const keepReasonsCb = document.getElementById('crKeepHomeReasonsCb');
    if (keepReasonsCb) keepReasonsCb.checked = Boolean(o.keepHomeReasons);

    const rangeLbl = this.getCustomResetDateRangeLabel();
    const dLblA = document.getElementById('crDateLabelA');
    const dLblC = document.getElementById('crDateLabelC');
    const dHint = document.getElementById('crDateRangeHint');
    if (dLblA) dLblA.textContent = rangeLbl;
    if (dLblC) dLblC.textContent = rangeLbl;
    if (dHint) {
      const dates = this.getCustomResetDateList();
      dHint.textContent = dates.length > 1
        ? `จะรีเซตต่อเนื่อง ${dates.length} วัน (${rangeLbl})`
        : 'เว้น "ถึงวันที่" ไว้ หากต้องการรีเซตแค่วันเดียว';
    }

    const labels = this.getCustomResetSelectedLabels();
    const sumTitle = document.getElementById('crSummaryTitle');
    const sumText = document.getElementById('crSummaryText');
    const dormWarn = document.getElementById('crDormWarn');
    if (sumTitle) sumTitle.textContent = `สรุปรายการที่จะล้าง (${labels.length} รายการ · ${rangeLbl}):`;
    if (sumText) sumText.textContent = labels.length ? labels.join(' · ') : 'ยังไม่ได้ติ๊กเลือกรายการ';
    const missingDorm = this.customResetNeedsDorm() && d.dorms.length === 0;
    if (dormWarn) dormWarn.classList.toggle('hidden', !missingDorm);

    this.updateCustomResetConfirmBtn();
  },

  toggleCustomResetDorm(dormId) {
    const arr = this.customResetDraft?.dorms;
    if (!arr) return;
    const i = arr.indexOf(dormId);
    if (i === -1) arr.push(dormId);
    else arr.splice(i, 1);
    this.syncCustomResetDom();
  },

  setAllCustomResetDorms(all) {
    if (!this.customResetDraft) return;
    this.customResetDraft.dorms = all ? DORMS.map(d => d.id) : [];
    this.syncCustomResetDom();
  },

  toggleCustomResetOpt(key) {
    if (!this.customResetDraft?.opts) return;
    this.customResetDraft.opts[key] = !this.customResetDraft.opts[key];
    this.syncCustomResetDom();
  },

  setCustomResetCategory(catKey, on) {
    if (!this.customResetDraft?.opts || !this._crCatKeys[catKey]) return;
    this._crCatKeys[catKey].forEach(k => {
      if (on && k === 'deleteDailyDormDoc') return;
      this.customResetDraft.opts[k] = Boolean(on);
    });
    this.syncCustomResetDom();
  },

  setCustomResetDate(field, val) {
    if (!this.customResetDraft) return;
    this.customResetDraft[field] = String(val || '');
    if (this.customResetDraft.endDate && this.customResetDraft.date && this.customResetDraft.endDate < this.customResetDraft.date) {
      this.customResetDraft.endDate = this.customResetDraft.date;
      const endInp = document.getElementById('crEndDateInp');
      if (endInp) endInp.value = this.customResetDraft.endDate;
    }
    this.syncCustomResetDom();
  },

  updateCustomResetConfirmBtn() {
    const d = this.customResetDraft;
    const btn = document.getElementById('btnExecCustomReset');
    if (!d || !btn) return;
    const labels = this.getCustomResetSelectedLabels();
    const missingDorm = this.customResetNeedsDorm() && d.dorms.length === 0;
    const dates = this.getCustomResetDateList();
    const canRun = !d.busy && labels.length > 0 && dates.length > 0 && !missingDorm && d.confirmWord.trim() === 'รีเซต';
    btn.disabled = !canRun;
    btn.className = `w-full h-11 rounded-2xl font-display font-bold text-sm transition ${canRun ? 'bg-rose-600 text-white shadow-sm active:scale-[0.98]' : 'bg-line text-muted'}`;
  },

  renderCustomResetSheet(resetScroll = false) {
    const d = this.customResetDraft;
    if (!d) return;
    const prevScroll = resetScroll ? 0 : (document.getElementById('customResetScrollBody')?.scrollTop || 0);
    const o = d.opts;
    const labels = this.getCustomResetSelectedLabels();
    const rangeLbl = this.getCustomResetDateRangeLabel();
    const missingDorm = this.customResetNeedsDorm() && d.dorms.length === 0;
    const canRun = !d.busy && labels.length > 0 && !missingDorm && d.confirmWord.trim() === 'รีเซต';

    const chip = (key, lbl) => {
      const on = Boolean(o[key]);
      const isDangerAll = key === 'deleteDailyDormDoc';
      const cls = on
        ? 'bg-rose-600 text-white border-transparent shadow-sm'
        : isDangerAll
          ? 'bg-rose-50 text-rose-800 border-rose-200'
          : 'bg-white text-ink border-line';
      return `<button id="crOpt_${key}" data-label="${esc(lbl)}" type="button" onclick="APP.toggleCustomResetOpt('${key}')" class="px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition ${cls}">${on ? '✓ ' : ''}${lbl}</button>`;
    };

    this.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0 bg-white">
        <div class="min-w-0">
          <h3 class="font-display font-bold text-base text-rose-800 truncate">รีเซตข้อมูลแบบคัสตอม (Custom Reset)</h3>
          <p class="text-xs text-muted">เลือกหอ วันที่ และติ๊กเฉพาะรายการที่ต้องการล้าง</p>
        </div>
        <button type="button" onclick="APP.closeSheet(true)" ${d.busy ? 'disabled' : ''} class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>

      <div id="customResetScrollBody" class="p-4 space-y-3.5 overflow-y-auto flex-1 text-xs sheet-safe-pb">
        <div class="p-3.5 rounded-2xl bg-[#F2F7FD] space-y-2.5">
          <p class="font-bold text-sm text-ink">1. เลือกวันที่และหอนอน</p>
          <div class="grid grid-cols-2 gap-2">
            <div>
              <label class="text-[10.5px] text-muted block mb-1">ตั้งแต่วันที่</label>
              <input id="crStartDateInp" type="date" value="${esc(d.date)}" onchange="APP.setCustomResetDate('date', this.value)" class="w-full h-10 bg-white rounded-xl px-2.5 font-bold text-ink outline-none" />
            </div>
            <div>
              <label class="text-[10.5px] text-muted block mb-1">ถึงวันที่ (ไม่บังคับ)</label>
              <input id="crEndDateInp" type="date" value="${esc(d.endDate || '')}" min="${esc(d.date)}" onchange="APP.setCustomResetDate('endDate', this.value)" class="w-full h-10 bg-white rounded-xl px-2.5 font-bold text-ink outline-none" />
            </div>
          </div>
          <p id="crDateRangeHint" class="text-[10.5px] text-muted">${this.getCustomResetDateList().length > 1 ? `จะรีเซตต่อเนื่อง ${this.getCustomResetDateList().length} วัน (${rangeLbl})` : 'เว้น "ถึงวันที่" ไว้ หากต้องการรีเซตแค่วันเดียว'}</p>

          <div class="flex items-center justify-between pt-0.5">
            <span id="crDormCount" class="text-muted font-semibold">หอนอน (${d.dorms.length}/6 หอ)</span>
            <div class="flex gap-1.5">
              <button type="button" onclick="APP.setAllCustomResetDorms(true)" class="text-[#3F8897] font-bold">เลือกทั้ง 6 หอ</button>
              <span class="text-muted">·</span>
              <button type="button" onclick="APP.setAllCustomResetDorms(false)" class="text-muted font-bold">ล้างการเลือก</button>
            </div>
          </div>
          <div class="flex flex-wrap gap-1.5">
            ${DORMS.map(dm => {
              const on = d.dorms.includes(dm.id);
              return `<button id="crDorm_${dm.id}" type="button" onclick="APP.toggleCustomResetDorm('${dm.id}')" class="px-3 py-1.5 rounded-full font-bold text-[11px] transition ${on ? 'text-white' : 'bg-white text-ink border border-line/70'}" style="${on ? `background:${dm.main};` : ''}">${on ? '✓ ' : ''}${dm.short}</button>`;
            }).join('')}
          </div>
        </div>

        <div class="p-3.5 rounded-2xl bg-white border border-line space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <p class="font-bold text-sm text-ink min-w-0">หมวด A: รายงานประจำวันของหอ (<span id="crDateLabelA">${esc(rangeLbl)}</span>)</p>
            <button type="button" onclick="APP.setCustomResetCategory('A', false)" class="text-[10.5px] font-bold text-muted shrink-0">ล้างหมวด</button>
          </div>
          <div class="space-y-1.5">
            <p class="text-[11px] font-semibold text-muted">ลบทั้งเอกสาร / ยอดเช็คชื่อ & การยืนยัน</p>
            <div class="flex flex-wrap gap-1.5">${chip('deleteDailyDormDoc','ลบเอกสารหอวันนี้ทั้งชุด')}${chip('dailyStatuses','สถานะเช็คชื่อ & ยอดรวม')}${chip('confirmMorning','ยืนยันยอดเช้า')}${chip('confirmEvening','ยืนยันยอดเย็น')}${chip('inOutLogs','ประวัติเข้า–ออก')}</div>
          </div>
          <div class="space-y-1.5">
            <p class="text-[11px] font-semibold text-muted">อุณหภูมิ & อาการ</p>
            <div class="flex flex-wrap gap-1.5">${chip('mTemps','ไข้เช้า')}${chip('mNotes','โน้ตเช้า')}${chip('mFeverCare','ดูแลไข้เช้า')}${chip('eTemps','ไข้เย็น')}${chip('eNotes','โน้ตเย็น')}${chip('eFeverCare','ดูแลไข้เย็น')}${chip('overnightFollowUp','เช็กซ้ำเมื่อคืน')}</div>
          </div>
          <div class="space-y-1.5">
            <p class="text-[11px] font-semibold text-muted">อารมณ์ การนอน & การกินยา</p>
            <div class="flex flex-wrap gap-1.5">${chip('morningMoods','อารมณ์ตื่น')}${chip('sleepEntries','เวลานอน–ตื่น')}${chip('medMorning','ยาเช้า')}${chip('medAfternoon','ยากลางวัน')}${chip('medEvening','ยาเย็น')}${chip('medBedtime','ยาก่อนนอน')}</div>
          </div>
          <div class="space-y-1.5">
            <p class="text-[11px] font-semibold text-muted">แม่บ้าน & โน้ตประจำวัน</p>
            <div class="flex flex-wrap gap-1.5">${chip('hkMorning','แม่บ้านเช้า')}${chip('hkNoon','แม่บ้านกลางวัน')}${chip('hkEvening','แม่บ้านเย็น')}${chip('dailyNote','โน้ตประจำวัน')}${chip('pendingItems','ของค้างที่หอ')}</div>
          </div>
        </div>

        <div class="p-3.5 rounded-2xl bg-white border border-line space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <p class="font-bold text-sm text-ink">หมวด B: ข้อมูลสะสมของหอนอน (dormCurrentStatus)</p>
            <button type="button" onclick="APP.setCustomResetCategory('B', false)" class="text-[10.5px] font-bold text-muted shrink-0">ล้างหมวด</button>
          </div>
          <div class="flex flex-wrap gap-1.5">${chip('resetStatuses','รีเซตสถานะเป็นอยู่หอ')}${chip('clearHomeSince','ล้างวันที่กลับบ้าน')}${chip('clearHomeReasons','ล้างสาเหตุกลับบ้าน')}${chip('clearInitialized','ล้างสถานะตั้งต้น')}</div>
          <div id="crResetStatusesBox" class="${o.resetStatuses ? '' : 'hidden'} p-2.5 rounded-xl bg-amber-50 text-amber-950 space-y-1">
            <p class="font-bold text-[11px]">ข้อยกเว้นตอนรีเซตสถานะกลับเป็นอยู่หอ:</p>
            <label class="flex items-center gap-2 cursor-pointer"><input id="crKeepHomeSinceCb" type="checkbox" ${o.keepHomeSince?'checked':''} onchange="APP.toggleCustomResetOpt('keepHomeSince')" class="w-4 h-4 accent-emerald-600" /><span>เก็บวันที่กลับบ้าน (homeSince) ไว้ ไม่ลบตาม</span></label>
            <label class="flex items-center gap-2 cursor-pointer"><input id="crKeepHomeReasonsCb" type="checkbox" ${o.keepHomeReasons?'checked':''} onchange="APP.toggleCustomResetOpt('keepHomeReasons')" class="w-4 h-4 accent-emerald-600" /><span>เก็บสาเหตุกลับบ้าน (homeReasons) ไว้ ไม่ลบตาม</span></label>
          </div>
          <div class="space-y-1.5">
            <p class="text-[11px] font-semibold text-muted">ของใช้หอ & อื่นๆ</p>
            <div class="flex flex-wrap gap-1.5">${chip('belMed','ของใช้:ยา')}${chip('belIdCard','ของใช้:บัตรปชช.')}${chip('belDisCard','ของใช้:บัตรคนพิการ')}${chip('belItems','ของใช้:ส่วนตัว')}${chip('clearAppointments','วันนัดแพทย์')}${chip('clearWallets','เงินค่าขนม')}${chip('clearRepairs','รายการแจ้งซ่อม')}</div>
          </div>
        </div>

        <div class="p-3.5 rounded-2xl bg-white border border-line space-y-2">
          <div class="flex items-center justify-between gap-2">
            <p class="font-bold text-sm text-ink min-w-0">หมวด C: ข้อมูลรายวันอื่น ๆ (<span id="crDateLabelC">${esc(rangeLbl)}</span> · ไม่ผูกหอ)</p>
            <button type="button" onclick="APP.setCustomResetCategory('C', false)" class="text-[10.5px] font-bold text-muted shrink-0">ล้างหมวด</button>
          </div>
          <div class="flex flex-wrap gap-1.5">${chip('dailyDuty','ครูเวรรับเช้า–ส่งเย็น')}${chip('dailySummary','สรุปยอดรวมรายวัน')}${chip('nurseCalls','คิวเรียกพบพยาบาล')}${chip('dailyGate','ป้อมยามไป-กลับ')}${chip('dailySport','กีฬาเย็น')}${chip('infirmaryCases','เคสเรือนพยบ.(เฉพาะในแอป)')}</div>
        </div>

        <div class="p-3.5 rounded-2xl bg-rose-50/80 border border-rose-200 space-y-2.5">
          <p id="crSummaryTitle" class="font-bold text-rose-900">สรุปรายการที่จะล้าง (${labels.length} รายการ · ${esc(rangeLbl)}):</p>
          <p id="crSummaryText" class="text-rose-950 leading-relaxed">${labels.length ? esc(labels.join(' · ')) : 'ยังไม่ได้ติ๊กเลือกรายการ'}</p>
          <p id="crDormWarn" class="${missingDorm ? '' : 'hidden'} text-[11px] font-bold text-amber-900 bg-amber-100/80 px-2.5 py-1.5 rounded-xl">กรุณาเลือกหอนอนอย่างน้อย 1 หอในหัวข้อที่ 1 ก่อนกดรีเซตค่ะ</p>
          ${(d.lastErrors || []).length ? `
            <div class="p-2.5 rounded-xl bg-white border border-rose-300 text-rose-800 space-y-1 text-[11px]">
              <p class="font-bold">พบข้อผิดพลาดระหว่างลบ (${d.lastErrors.length} รายการ):</p>
              ${d.lastErrors.slice(0, 6).map(e => `<p class="break-all">• ${esc(e)}</p>`).join('')}
              ${d.lastErrors.length > 6 ? `<p class="text-muted">...และอีก ${d.lastErrors.length - 6} รายการ</p>` : ''}
            </div>
          ` : ''}
          <div>
            <label class="text-rose-900 block mb-1">พิมพ์คำว่า <b>รีเซต</b> เพื่อเปิดปุ่มยืนยัน:</label>
            <input type="text" value="${esc(d.confirmWord)}" oninput="APP.customResetDraft.confirmWord=this.value;APP.updateCustomResetConfirmBtn();" placeholder="พิมพ์คำว่า รีเซต" class="w-full h-10 bg-white border border-rose-300 rounded-xl px-3 text-sm outline-none" />
          </div>
          <button id="btnExecCustomReset" type="button" onclick="APP.executeCustomReset()" ${canRun ? '' : 'disabled'} class="w-full h-11 rounded-2xl font-display font-bold text-sm transition ${canRun ? 'bg-rose-600 text-white shadow-sm active:scale-[0.98]' : 'bg-line text-muted'}">
            ${d.busy ? esc(d.progressText || 'กำลังรีเซตข้อมูล...') : 'ยืนยันรีเซตข้อมูลที่เลือก'}
          </button>
        </div>
      </div>
    `, false, true, false);

    const bodyEl = document.getElementById('customResetScrollBody');
    if (bodyEl && prevScroll > 0) {
      bodyEl.scrollTop = prevScroll;
      requestAnimationFrame(() => {
        const b2 = document.getElementById('customResetScrollBody');
        if (b2) b2.scrollTop = prevScroll;
      });
    }
  },

  // แทนที่เอกสารทั้งก้อน (merge: false) เพื่อให้การล้าง Map field ({}) ลบคีย์ใน Firestore จริง 100%
  async replaceFirestoreDocClean(pathArr, mutateFn) {
    const curDoc = await FB.getDocOnce(pathArr);
    if (!curDoc) return 'not_found';
    const nextDoc = JSON.parse(JSON.stringify(curDoc));
    const docId = pathArr[pathArr.length - 1];
    if (nextDoc.id === docId) delete nextDoc.id;

    const changed = mutateFn(nextDoc);
    if (changed === false) return 'unchanged';

    if (typeof FB.setDocPath === 'function') {
      await FB.setDocPath(pathArr, nextDoc, false);
    } else {
      const dfPatch = {};
      Object.entries(nextDoc).forEach(([k, v]) => {
        const isPlainObj = v && typeof v === 'object' && !Array.isArray(v);
        dfPatch[k] = (isPlainObj && Object.keys(v).length === 0) ? deleteField() : v;
      });
      await FB.saveDocMerge(pathArr, dfPatch);
    }
    return 'updated';
  },

  async executeCustomReset() {
    const d = this.customResetDraft;
    if (!d || d.busy || d.confirmWord.trim() !== 'รีเซต') return;
    const o = d.opts;
    const labels = this.getCustomResetSelectedLabels();
    const dates = this.getCustomResetDateList();
    if (!labels.length || !dates.length) return;
    if (this.customResetNeedsDorm() && !d.dorms.length) {
      return this.toast('กรุณาเลือกหอนอนอย่างน้อย 1 หอก่อนค่ะ', 'error');
    }

    d.busy = true;
    d.lastErrors = [];
    d.progressText = 'กำลังยืนยันสิทธิ์และเริ่มรีเซต...';
    this.showSavingPill('กำลังรีเซตข้อมูลตามที่เลือก...');
    this.renderCustomResetSheet();

    const errors = [];
    let updatedDocs = 0;
    let deletedDocs = 0;
    let notFoundDocs = 0;

    const runStep = async (targetLabel, fn) => {
      try {
        const res = await fn();
        if (res === 'updated') updatedDocs++;
        else if (res === 'deleted') deletedDocs++;
        else if (res === 'not_found') notFoundDocs++;
      } catch (err) {
        console.error('Custom Reset error at', targetLabel, err);
        const isPerm = String(err?.code || '').includes('permission-denied') || String(err?.message || '').toLowerCase().includes('permission');
        errors.push(`${targetLabel}: ${isPerm ? 'ไม่มีสิทธิ์ลบ/แก้ไข (ตรวจ Firestore Rules)' : (err.message || err)}`);
      }
    };

    try {
      if (typeof FB.refreshAuthToken === 'function') {
        await FB.refreshAuthToken(true);
      }

      const needPub = Boolean(o.dailyStatuses || o.confirmMorning || o.confirmEvening || o.inOutLogs || o.mTemps || o.mNotes || o.mFeverCare || o.eTemps || o.eNotes || o.eFeverCare || o.overnightFollowUp || o.morningMoods);
      const needPriv = Boolean(o.eTemps || o.sleepEntries || o.dailyNote || o.pendingItems || o.medMorning || o.medAfternoon || o.medEvening || o.medBedtime || o.hkMorning || o.hkNoon || o.hkEvening);
      const needCur = Boolean(o.resetStatuses || o.clearHomeSince || o.clearHomeReasons || o.clearInitialized || o.clearAppointments || o.clearWallets || o.clearRepairs || o.belMed || o.belIdCard || o.belDisCard || o.belItems);

      // 1) หมวด A & C — วนทีละวันที่เลือก
      for (const iso of dates) {
        for (const dormId of d.dorms) {
          const dateKey = `${iso}_${dormId}`;

          if (o.deleteDailyDormDoc) {
            await runStep(`dailyDormPublic/${dateKey}`, async () => {
              const ex = await FB.getDocOnce(['dailyDormPublic', dateKey]);
              if (!ex) return 'not_found';
              await FB.deleteDocPath(['dailyDormPublic', dateKey]);
              return 'deleted';
            });
            await runStep(`dailyDormPrivate/${dateKey}`, async () => {
              const ex = await FB.getDocOnce(['dailyDormPrivate', dateKey]);
              if (!ex) return 'not_found';
              await FB.deleteDocPath(['dailyDormPrivate', dateKey]);
              return 'deleted';
            });
            if (!o.dailySummary) {
              await runStep(`dailySummary/${iso} (${dormId})`, () =>
                this.replaceFirestoreDocClean(['dailySummary', iso], (doc) => {
                  if (!doc.dorms || !Object.prototype.hasOwnProperty.call(doc.dorms, dormId)) return false;
                  delete doc.dorms[dormId];
                  return true;
                })
              );
            }
            continue;
          }

          if (needPub) {
            await runStep(`dailyDormPublic/${dateKey}`, () =>
              this.replaceFirestoreDocClean(['dailyDormPublic', dateKey], (doc) => {
                if (o.dailyStatuses) {
                  doc.statuses = {};
                  delete doc.counts;
                  delete doc.importStepChecks;
                  doc.confirmedMorning = false; doc.confirmedAt = ''; doc.confirmedMorningBy = ''; delete doc.morningSnapshot;
                  doc.confirmedEvening = false; doc.confirmedEveningAt = ''; doc.confirmedEveningBy = ''; delete doc.eveningSnapshot;
                }
                if (o.confirmMorning) { doc.confirmedMorning = false; doc.confirmedAt = ''; doc.confirmedMorningBy = ''; delete doc.morningSnapshot; }
                if (o.confirmEvening) { doc.confirmedEvening = false; doc.confirmedEveningAt = ''; doc.confirmedEveningBy = ''; delete doc.eveningSnapshot; }
                if (o.inOutLogs) doc.inOutLogs = [];
                if (o.mTemps) doc.morningTemps = {};
                if (o.mNotes) doc.morningNotes = {};
                if (o.mFeverCare) doc.morningFeverCare = {};
                if (o.eTemps) doc.eveningTemps = {};
                if (o.eNotes) doc.eveningNotes = {};
                if (o.eFeverCare) doc.eveningFeverCare = {};
                if (o.overnightFollowUp) doc.overnightFollowUp = {};
                if (o.morningMoods) doc.morningMoods = {};
                return true;
              })
            );

            if (!o.dailySummary && (o.dailyStatuses || o.confirmMorning || o.confirmEvening)) {
              await runStep(`dailySummary/${iso} (${dormId})`, () =>
                this.replaceFirestoreDocClean(['dailySummary', iso], (doc) => {
                  if (!doc.dorms || !doc.dorms[dormId]) return false;
                  if (o.dailyStatuses) {
                    delete doc.dorms[dormId];
                  } else {
                    if (o.confirmMorning) { doc.dorms[dormId].confirmed = false; doc.dorms[dormId].confirmedAt = ''; doc.dorms[dormId].confirmedBy = ''; }
                    if (o.confirmEvening) { doc.dorms[dormId].confirmedEvening = false; doc.dorms[dormId].confirmedEveningAt = ''; doc.dorms[dormId].confirmedEveningBy = ''; }
                  }
                  return true;
                })
              );
            }
          }

          if (needPriv) {
            await runStep(`dailyDormPrivate/${dateKey}`, () =>
              this.replaceFirestoreDocClean(['dailyDormPrivate', dateKey], (doc) => {
                if (o.eTemps) doc.eveningTemps = {};
                if (o.sleepEntries) doc.sleepEntries = {};
                if (o.dailyNote) doc.dailyNote = '';
                if (o.pendingItems) doc.pendingItems = {};
                if (o.medMorning || o.medAfternoon || o.medEvening || o.medBedtime) {
                  const nextMeds = { ...(doc.medLogs || {}) };
                  if (o.medMorning) nextMeds.morning = {};
                  if (o.medAfternoon) nextMeds.afternoon = {};
                  if (o.medEvening) nextMeds.evening = {};
                  if (o.medBedtime) nextMeds.bedtime = {};
                  doc.medLogs = nextMeds;
                }
                if (o.hkMorning || o.hkNoon || o.hkEvening) {
                  const nextHk = { ...(doc.hk || {}) };
                  const nextHkNotes = { ...(doc.hkNotes || {}) };
                  if (o.hkMorning) { nextHk.morning = ''; nextHkNotes.morning = ''; }
                  if (o.hkNoon) { nextHk.noon = ''; nextHkNotes.noon = ''; }
                  if (o.hkEvening) { nextHk.evening = ''; nextHkNotes.evening = ''; }
                  doc.hk = nextHk;
                  doc.hkNotes = nextHkNotes;
                }
                return true;
              })
            );
          }
        }

        // 1C) หมวด C — ข้อมูลรายวันไม่ผูกหอ
        if (o.dailyDuty) {
          await runStep(`dailyDuty/${iso}`, async () => {
            const ex = await FB.getDocOnce(['dailyDuty', iso]);
            if (!ex) return 'not_found';
            await FB.deleteDocPath(['dailyDuty', iso]);
            return 'deleted';
          });
          if (!o.dailySummary) {
            await runStep(`dailySummary/${iso} (dutyHandover)`, () =>
              this.replaceFirestoreDocClean(['dailySummary', iso], (doc) => {
                if (!doc.dutyHandover) return false;
                delete doc.dutyHandover;
                return true;
              })
            );
          }
        }
        if (o.dailySummary) {
          await runStep(`dailySummary/${iso}`, async () => {
            const ex = await FB.getDocOnce(['dailySummary', iso]);
            if (!ex) return 'not_found';
            await FB.deleteDocPath(['dailySummary', iso]);
            return 'deleted';
          });
        }
        if (o.nurseCalls) {
          await runStep(`nurseCalls/${iso}`, async () => {
            const ex = await FB.getDocOnce(['nurseCalls', iso]);
            if (!ex) return 'not_found';
            await FB.deleteDocPath(['nurseCalls', iso]);
            return 'deleted';
          });
        }
        if (o.dailyGate) {
          await runStep(`dailyGate/${iso}`, async () => {
            const ex = await FB.getDocOnce(['dailyGate', iso]);
            if (!ex) return 'not_found';
            await FB.deleteDocPath(['dailyGate', iso]);
            return 'deleted';
          });
        }
        if (o.dailySport) {
          await runStep(`dailySport/${iso}`, async () => {
            const ex = await FB.getDocOnce(['dailySport', iso]);
            if (!ex) return 'not_found';
            await FB.deleteDocPath(['dailySport', iso]);
            return 'deleted';
          });
        }
        if (o.infirmaryCases) {
          await runStep(`infirmaryCases (${iso})`, async () => {
            const rows = await FB.getDocsQuery('infirmaryCases', [where('date', '==', iso)]);
            const matching = (rows || []).filter(r => r && r.date === iso && r.id);
            if (!matching.length) return 'not_found';
            for (const row of matching) {
              await FB.deleteDocPath(['infirmaryCases', row.id]);
              deletedDocs++;
            }
            return 'handled';
          });
        }
      }

      // 2) หมวด B — ข้อมูลสะสมของหอนอน (dormCurrentStatus/{dormId}) ทำรอบเดียวต่อหอ
      if (needCur) {
        for (const dormId of d.dorms) {
          await runStep(`dormCurrentStatus/${dormId}`, () =>
            this.replaceFirestoreDocClean(['dormCurrentStatus', dormId], (doc) => {
              if (o.resetStatuses) {
                doc.statuses = {};
                if (!o.keepHomeSince) doc.homeSince = {};
                if (!o.keepHomeReasons) doc.homeReasons = {};
              }
              if (o.clearHomeSince) doc.homeSince = {};
              if (o.clearHomeReasons) doc.homeReasons = {};
              if (o.clearInitialized) doc.initialized = false;
              if (o.clearAppointments) doc.appointments = {};
              if (o.clearWallets) doc.wallets = {};
              if (o.clearRepairs) doc.repairs = [];
              if (o.belMed || o.belIdCard || o.belDisCard || o.belItems) {
                const nextBel = doc.belongings && typeof doc.belongings === 'object' ? doc.belongings : {};
                Object.keys(nextBel).forEach(sid => {
                  if (!nextBel[sid] || typeof nextBel[sid] !== 'object') return;
                  if (o.belMed) nextBel[sid].med = false;
                  if (o.belIdCard) nextBel[sid].idCard = false;
                  if (o.belDisCard) nextBel[sid].disCard = false;
                  if (o.belItems) nextBel[sid].items = false;
                });
                doc.belongings = nextBel;
              }
              return true;
            })
          );
        }
      }

      if (errors.length) {
        d.busy = false;
        d.progressText = '';
        d.lastErrors = errors;
        this.renderCustomResetSheet();
        this.toast(`รีเซตเสร็จบางส่วน (สำเร็จ ${updatedDocs + deletedDocs} · ผิดพลาด ${errors.length})`, 'error');
        return;
      }

      if (updatedDocs === 0 && deletedDocs === 0) {
        d.busy = false;
        d.progressText = '';
        this.renderCustomResetSheet();
        this.toast(`ไม่พบข้อมูลในวันที่/หอที่เลือกให้ลบ (${notFoundDocs} จุดว่างอยู่แล้ว)`, 'info');
        return;
      }

      const dormTxt = d.dorms.length ? d.dorms.map(id => getDorm(id).short).join(',') : 'ไม่ระบุหอ';
      const rangeLbl = this.getCustomResetDateRangeLabel();
      await FB.logAudit(`รีเซตข้อมูลแบบคัสตอม (${rangeLbl} · ${dormTxt}): ${labels.join(', ')} [อัปเดต ${updatedDocs} · ลบ ${deletedDocs}]`, true).catch(() => {});
      this.closeSheet(true);
      const summaryParts = [
        updatedDocs ? `ล้างฟิลด์ ${updatedDocs} เอกสาร` : '',
        deletedDocs ? `ลบทั้งเอกสาร ${deletedDocs} รายการ` : ''
      ].filter(Boolean).join(' · ');
      this.toast(`รีเซตเรียบร้อย! ${summaryParts}`, 'success');
    } catch (err) {
      this.toast(`รีเซตข้อมูลไม่สำเร็จ: ${err.message}`, 'error');
      d.busy = false;
      d.progressText = '';
      d.lastErrors = [err.message || String(err)];
      this.renderCustomResetSheet();
    } finally {
      this.hideSavingPill();
    }
  },

  /* ======================================================================
   * เครื่องมือปิดปีการศึกษา (Year-End Archive)
   * ====================================================================== */
  openYearEndArchiveSheet() {
    const curYear = new Date().getFullYear();
    const defaultCutoff = `${curYear}-05-01`;
    this.archiveDraft = {
      cutoffDate: defaultCutoff,
      busy: false,
      progressText: '',
      preview: null,
      ackChecked: false,
      confirmWord: '',
      doneResult: null
    };
    this.renderYearEndArchiveSheet();
  },

  renderYearEndArchiveSheet() {
    const d = this.archiveDraft;
    const pendingRetry = FB.getRetryQueue().length;
    const canRun = Boolean(d.preview && d.preview.total > 0 && d.ackChecked && d.confirmWord.trim() === 'ยืนยัน' && !d.busy && pendingRetry === 0);

    this.openSheet(`
      <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="font-display font-bold text-base text-rose-800 truncate">เครื่องมือปิดปีการศึกษา (Year-End Archive)</h3>
          <p class="text-xs text-muted">ล้างข้อมูลรายวันปีเก่าให้ฐานข้อมูลเบา โดยเก็บกราฟและชีตหลักไว้ครบ</p>
        </div>
        <button onclick="APP.closeSheet(true)" ${d.busy ? 'disabled' : ''} class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>

      <div class="p-4 space-y-3.5 overflow-y-auto flex-1 text-xs sheet-safe-pb">
        ${pendingRetry > 0 ? `
          <div class="p-3 rounded-2xl bg-rose-50 border border-rose-300 text-rose-900 space-y-1">
            <p class="font-bold">พบคิวรอส่งลง Google Sheets ค้างอยู่ ${pendingRetry} รายการ!</p>
            <p>กรุณากด "ส่งซ้ำตอนนี้" ในแท็บปลดล็อก/ประวัติให้เสร็จก่อนปิดปีการศึกษาค่ะ</p>
          </div>
        ` : ''}

        <div class="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-950 space-y-1">
          <p class="font-display font-bold text-sm text-emerald-900">ข้อมูลที่จะเก็บไว้ถาวร (ไม่ถูกลบ)</p>
          <p>• รายชื่อครู/สิทธิ์ผู้ใช้, การตั้งค่าระบบ, ตารางเวรหอนอน และรายชื่อนักเรียนปัจจุบัน</p>
          <p>• <b>กราฟสถิติรายเดือนย้อนหลังทั้งหมด</b> (<code>infirmaryMonthlyStats</code>) และ <b>ตารางเช็คชื่อรายเดือน A4</b> (<code>monthlyRollup</code>)</p>
          <p>• <b>ประวัติเจ็บป่วยรายคนฉบับเต็มใน Google Sheets</b> (ไม่ถูกแตะต้อง 100%)</p>
        </div>

        ${!d.doneResult ? `
          <div class="p-3.5 rounded-2xl bg-white border border-line space-y-2.5">
            <p class="font-display font-bold text-sm text-ink">ขั้นที่ 1: เลือกวันที่ตัดรอบ (ล้างข้อมูลที่เก่ากว่าวันนี้)</p>
            <div class="flex gap-2">
              <input type="date" value="${esc(d.cutoffDate)}" ${d.busy ? 'disabled' : ''} onchange="APP.archiveDraft.cutoffDate=this.value;APP.archiveDraft.preview=null;APP.renderYearEndArchiveSheet();" class="flex-1 h-10 bg-canvas border border-line rounded-xl px-3 outline-none font-semibold" />
              <button onclick="APP.previewYearEndArchiveAction()" ${d.busy ? 'disabled' : ''} class="px-4 h-10 rounded-xl bg-brand text-white font-display font-bold shrink-0">${d.busy ? 'กำลังตรวจ...' : 'ตรวจนับเอกสาร'}</button>
            </div>
            <p class="text-[11px] text-muted">คำแนะนำ: ก่อนกดลบ แนะนำให้ครูพยาบาลและครูธุรการกดปุ่ม <b>ส่งออก Excel (.xlsx)</b> เก็บสำรองไว้ในเครื่องก่อนค่ะ</p>
          </div>

          ${d.preview ? `
            <div class="p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-2">
              <div class="flex items-center justify-between">
                <p class="font-display font-bold text-sm text-amber-950">พบเอกสารรายวันก่อน ${formatThaiDate(d.preview.cutoffDateISO)}</p>
                <span class="px-2.5 py-0.5 rounded-full bg-rose-600 text-white font-bold tnums">รวม ${d.preview.total.toLocaleString()} รายการ</span>
              </div>
              <div class="bg-white rounded-xl p-2.5 border border-amber-200/70 space-y-1 tnums">
                ${d.preview.breakdown.map(b => `
                  <div class="flex justify-between gap-2">
                    <span class="text-ink truncate">${esc(b.label)}</span>
                    <b class="${b.count > 0 ? 'text-rose-700' : 'text-muted'} shrink-0">${b.count.toLocaleString()}</b>
                  </div>
                `).join('')}
              </div>

              ${d.preview.total > 0 ? `
                <div class="pt-2 border-t border-amber-200 space-y-2.5">
                  <p class="font-display font-bold text-sm text-rose-900">ขั้นที่ 2: ยืนยันการล้างข้อมูล (ไม่สามารถกู้คืนได้)</p>
                  <label class="flex items-start gap-2 cursor-pointer text-ink">
                    <input type="checkbox" ${d.ackChecked ? 'checked' : ''} onchange="APP.archiveDraft.ackChecked=this.checked;APP.renderYearEndArchiveSheet();" class="w-4 h-4 mt-0.5 accent-rose-600 shrink-0" />
                    <span>ยืนยันว่าตรวจสอบข้อมูลใน Google Sheets และส่งออกรายงาน Excel เรียบร้อยแล้ว</span>
                  </label>
                  <div>
                    <label class="text-muted block mb-1">พิมพ์คำว่า <b class="text-rose-700">ยืนยัน</b> เพื่อเปิดปุ่มลบ:</label>
                    <input type="text" value="${esc(d.confirmWord)}" oninput="APP.archiveDraft.confirmWord=this.value;APP.updateArchiveConfirmBtn();" placeholder="พิมพ์คำว่า ยืนยัน" class="w-full h-10 bg-white border border-rose-300 rounded-xl px-3 text-sm outline-none" />
                  </div>
                  ${d.progressText ? `<p class="text-rose-800 font-semibold">${esc(d.progressText)}</p>` : ''}
                  <button id="btnExecArchive" onclick="APP.confirmExecuteYearEndArchive()" ${canRun ? '' : 'disabled'} class="w-full h-11 rounded-2xl font-display font-bold text-sm transition ${canRun ? 'bg-rose-600 text-white shadow-sm' : 'bg-line text-muted'}">
                    ${d.busy ? 'กำลังล้างข้อมูลเป็นชุด...' : `ยืนยันล้างข้อมูลรายวัน (${d.preview.total.toLocaleString()} รายการ)`}
                  </button>
                </div>
              ` : '<p class="text-emerald-800 font-semibold text-center py-1">ไม่มีเอกสารรายวันที่เก่ากว่าวันที่เลือกค่ะ ✓</p>'}
            </div>
          ` : ''}
        ` : `
          <div class="p-4 rounded-2xl bg-emerald-50 border-2 border-emerald-300 text-emerald-950 space-y-2">
            <p class="font-display font-bold text-base text-emerald-800">ปิดปีการศึกษาเรียบร้อยแล้ว ✓</p>
            <p>ล้างเอกสารรายวันก่อนวันที่ ${formatThaiDate(d.doneResult.cutoffDateISO)} ออกไปแล้วทั้งหมด <b>${d.doneResult.deletedTotal.toLocaleString()} รายการ</b></p>
          </div>
        `}

        <div class="p-3.5 rounded-2xl bg-sky-50/80 border border-sky-200 space-y-2.5 text-sky-950">
          <p class="font-display font-bold text-sm">เช็กลิสต์เตรียมขึ้นปีการศึกษาใหม่</p>
          <ol class="list-decimal pl-4 space-y-1 leading-relaxed">
            <li>ไปที่แท็บ <b>เวลาและเกณฑ์</b> → เปลี่ยนปีการศึกษาและภาคเรียนเป็นภาคเรียนที่ 1 แล้วกดบันทึก</li>
            <li>อัปเดตรายชื่อนักเรียนรุ่นใหม่ใน Google Sheets (<code>StudentData</code>) แล้วกดปุ่ม <b>อัปเดตรายชื่อนักเรียนเดี๋ยวนี้</b></li>
            <li>ไปที่แท็บ <b>ตารางเวรหอ</b> → ปรับชุดเวรครูและสร้างรอบเวรภาคเรียนใหม่</li>
            <li>กดปุ่มด้านล่างเพื่อรีเซ็ตสถานะหอนอนทั้ง 6 หอ ให้ครูหอตั้งต้นสถานะนักเรียนรุ่นใหม่ได้สะอาดๆ</li>
          </ol>
          <button onclick="APP.resetDormStatusForNewYear()" class="w-full h-10 rounded-xl bg-sky-700 text-white font-display font-bold text-xs">รีเซ็ตสถานะตั้งต้นหอนอนทั้ง 6 หอ (เตรียมขึ้นปีใหม่)</button>
        </div>
      </div>
    `, false, true, false);
  },

  updateArchiveConfirmBtn() {
    const d = this.archiveDraft;
    const btn = document.getElementById('btnExecArchive');
    if (!d || !btn) return;
    const canRun = Boolean(d.preview && d.preview.total > 0 && d.ackChecked && d.confirmWord.trim() === 'ยืนยัน' && !d.busy && FB.getRetryQueue().length === 0);
    btn.disabled = !canRun;
    btn.className = `w-full h-11 rounded-2xl font-display font-bold text-sm transition ${canRun ? 'bg-rose-600 text-white shadow-sm' : 'bg-line text-muted'}`;
  },

  async previewYearEndArchiveAction() {
    const d = this.archiveDraft;
    if (!d || d.busy) return;
    d.busy = true;
    d.preview = null;
    this.renderYearEndArchiveSheet();
    try {
      d.preview = await FB.previewYearEndArchive(d.cutoffDate);
    } catch (err) {
      this.toast(`ตรวจนับไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      d.busy = false;
      this.renderYearEndArchiveSheet();
    }
  },

  async confirmExecuteYearEndArchive() {
    const d = this.archiveDraft;
    if (!d || d.busy || !d.ackChecked || d.confirmWord.trim() !== 'ยืนยัน') return;
    d.busy = true;
    d.progressText = 'กำลังเริ่มล้างข้อมูลแบบแบ่งชุด...';
    this.renderYearEndArchiveSheet();
    try {
      const res = await FB.executeYearEndArchive(d.cutoffDate, (p) => {
        d.progressText = `กำลังล้าง ${p.label} (ลบไปแล้ว ${p.deletedTotal.toLocaleString()} รายการ)...`;
      });
      d.doneResult = res;
      d.progressText = '';
      this.toast(`ล้างข้อมูลปีเก่าเรียบร้อย (${res.deletedTotal.toLocaleString()} รายการ)`, 'success');
    } catch (err) {
      this.toast(`ล้างข้อมูลไม่สำเร็จ: ${err.message}`, 'error');
      d.progressText = `เกิดข้อผิดพลาด: ${err.message}`;
    } finally {
      d.busy = false;
      this.renderYearEndArchiveSheet();
    }
  },

  async resetDormStatusForNewYear() {
    try {
      await FB.resetDormCurrentStatuses();
      this.toast('รีเซ็ตสถานะตั้งต้นหอนอนทั้ง 6 หอเรียบร้อยแล้วค่ะ', 'success');
    } catch (err) {
      this.toast(`รีเซ็ตไม่สำเร็จ: ${err.message}`, 'error');
    }
  }
};
