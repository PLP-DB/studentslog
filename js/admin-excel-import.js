/**
 * js/admin-excel-import.js (v4.9.16 — Attendance Excel 5-Tab Importer & Dormlog Engine)
 * นำเข้าประวัติเช็คชื่อย้อนหลังจากไฟล์ Excel (.xlsx) ครบ 5 แท็บ:
 * - เช็คชื่อรายวัน / ยืนยันแต่ละขั้น / ป้อมยาม / ผู้มารับ / dormlog
 * - เครื่องมือแกะโน้ตรายคน 4 ชั้นจาก dormlog + ยุบรวมชื่อซ้ำอัตโนมัติและแบบกดมือ
 * - หน้าตรวจสอบ 2 คอลัมน์ / ปักหมุดข้อความต้นฉบับ + แยกจัดการโน้ตทั่วไป / ป่วยรายคน / ลบทั้งก้อน
 */
import { FB } from './firebase-core.js?v=4.9.14';
import {
  DORMS, esc, getDorm, formatThaiDate,
  updateDailySummaryDorm, updateMonthlyRollupDay
} from './shared-utils.js?v=4.9.14';

export const AdminExcelImportMethods = {
  /* ======================================================================
   * ระบบนำเข้าประวัติเช็คชื่อจากไฟล์ Excel (.xlsx) ครบ 5 แท็บ
   * (เช็คชื่อรายวัน / ยืนยันแต่ละขั้น / ป้อมยาม / ผู้มารับ / dormlog)
   * รองรับการเลือกนำเข้า/ไม่นำเข้าข้อมูลผิดปกติ และแกะชื่อนักเรียน 4 ชั้นจาก dormlog
   * ====================================================================== */
  _attImportPlan: null,
  _attImportOpen: { stu: false, hs: false, email: true, dormlog: false, gate: false, temp: false, conflict: false, pair: false },
  _attImportShowAll: { dormlog: false, gate: false, temp: false, conflict: false, pair: false },
  _attImportDormlogFilter: 'all',

  parseExcelDormId(raw) {
    const s = String(raw || '').replace(/\s+/g, '').toLowerCase();
    if (!s) return '';
    if (s.includes('พุทธรักษา') || s.includes('ชาย1') || s === 'ช1' || s === 'chai1') return 'chai1';
    if (s.includes('กาสะลอง') || s.includes('กาซะลอง') || s.includes('ชาย2') || s === 'ช2' || s === 'chai2') return 'chai2';
    if (s.includes('ทองปาริชาติ') || s.includes('ชาย3') || s === 'ช3' || s === 'chai3') return 'chai3';
    if (s.includes('ราชพฤกษ์') || s.includes('ชาย4') || s === 'ช4' || s === 'chai4') return 'chai4';
    if (s.includes('ลีลาวดี') || s.includes('หญิง1') || s === 'ญ1' || s === 'ying1') return 'ying1';
    if (s.includes('ศรีตรัง') || s.includes('หญิง2') || s === 'ญ2' || s === 'ying2') return 'ying2';
    return '';
  },

  parseExcelDateISO(val) {
    if (val === null || val === undefined || val === '') return '';
    if (typeof val === 'number' && val > 25000 && val < 80000) {
      const d = new Date(Math.round((val - 25569) * 86400 * 1000));
      if (!isNaN(d.getTime())) {
        let y = d.getUTCFullYear();
        if (y > 2400) y -= 543;
        return `${y}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
      }
    }
    const s = String(val).trim();
    const m1 = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m1) {
      let y = Number(m1[1]); if (y > 2400) y -= 543;
      return `${y}-${String(m1[2]).padStart(2, '0')}-${String(m1[3]).padStart(2, '0')}`;
    }
    const m2 = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
    if (m2) {
      let y = Number(m2[3]);
      if (y < 100) y = y >= 40 ? (2500 + y - 543) : (2000 + y);
      else if (y > 2400) y -= 543;
      return `${y}-${String(m2[2]).padStart(2, '0')}-${String(m2[1]).padStart(2, '0')}`;
    }
    return '';
  },

  parseExcelTimeHHMM(val) {
    if (val === null || val === undefined || val === '') return '';
    if (typeof val === 'number' && val >= 0 && val < 2) {
      const frac = val % 1;
      const mins = Math.round(frac * 1440) % 1440;
      return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
    }
    const s = String(val).trim();
    const m = s.match(/(\d{1,2})[:.](\d{2})/);
    if (!m) return '';
    return `${String(Number(m[1])).padStart(2, '0')}:${m[2]}`;
  },

  normalizeImportMood(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    if (s === 'สดชื่น') return 'สดชื่น';
    if (s === 'ปกติ') return 'ปกติ';
    if (s === 'ง่วงซึม' || s === 'อ่อนเพลีย' || s === 'เพลีย') return 'อ่อนเพลีย';
    if (s === 'หงุดหงิด') return 'หงุดหงิด';
    if (s === 'มึนงง') return 'มึนงง';
    return s;
  },

  resolveImportStaffDisplay(rawEmail, plan) {
    const clean = String(rawEmail || '').trim();
    if (!clean) return '';
    const low = clean.toLowerCase();
    if (plan?.emailOverrides && plan.emailOverrides[low]) {
      return plan.emailOverrides[low];
    }
    const hit = (this.staffList || []).find(u => String(u.id || '').toLowerCase() === low);
    if (hit && hit.name) return hit.name;
    return clean;
  },

  toggleAttAnomItem(groupKey, idx, checked) {
    const p = this._attImportPlan;
    if (!p || !p.anomalies?.[groupKey]?.[idx]) return;
    p.anomalies[groupKey][idx].include = Boolean(checked);
    const card = document.getElementById(`attAnomCard_${groupKey}_${idx}`);
    const skipTag = document.getElementById(`attAnomSkip_${groupKey}_${idx}`);
    if (card) card.style.opacity = checked ? '1' : '0.52';
    if (skipTag) skipTag.classList.toggle('hidden', Boolean(checked));
    this.refreshAttAnomBadgesDom();
  },

  setAllAttAnomGroup(groupKey, includeAll) {
    const p = this._attImportPlan;
    if (!p || !Array.isArray(p.anomalies?.[groupKey])) return;
    p.anomalies[groupKey].forEach((item, idx) => {
      item.include = Boolean(includeAll);
      const cb = document.getElementById(`attAnomCb_${groupKey}_${idx}`);
      const card = document.getElementById(`attAnomCard_${groupKey}_${idx}`);
      const skipTag = document.getElementById(`attAnomSkip_${groupKey}_${idx}`);
      if (cb) cb.checked = Boolean(includeAll);
      if (card) card.style.opacity = includeAll ? '1' : '0.52';
      if (skipTag) skipTag.classList.toggle('hidden', Boolean(includeAll));
    });
    this.refreshAttAnomBadgesDom();
  },

  refreshAttAnomBadgesDom() {
    const p = this._attImportPlan;
    if (!p) return;
    let totalExcluded = 0;
    ['gate', 'temp', 'conflict', 'pair'].forEach(k => {
      const list = p.anomalies[k] || [];
      const inc = list.filter(x => x.include !== false).length;
      totalExcluded += (list.length - inc);
      const badge = document.getElementById(`attAnomBadge_${k}`);
      if (badge) badge.textContent = `นำเข้า ${inc}/${list.length}`;
    });
    const sumEl = document.getElementById('attAnomExcludedSummary');
    if (sumEl) {
      sumEl.textContent = totalExcluded > 0
        ? `เลือกไม่นำเข้า ${totalExcluded} รายการ`
        : 'นำเข้าทุกรายการ (ติ๊กออกเพื่อข้ามได้)';
    }
  },

  parseUnixMsToBangkok(ms) {
    const num = Number(ms);
    if (!num || isNaN(num) || num < 100000000000) return { dateISO: '', timeHHMM: '' };
    const d = new Date(num + 7 * 3600 * 1000);
    if (isNaN(d.getTime())) return { dateISO: '', timeHHMM: '' };
    let y = d.getUTCFullYear();
    if (y > 2400) y -= 543;
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mm = String(d.getUTCMinutes()).padStart(2, '0');
    return { dateISO: `${y}-${m}-${day}`, timeHHMM: `${hh}:${mm}` };
  },

  normalizeThaiPhonetic(raw) {
    let s = String(raw || '').trim().toLowerCase();
    if (!s) return '';
    s = s.replace(/[\s\u200b-\u200d\ufeff.,:;()\[\]\-–—"'/]+/g, '');
    // ตัดพยัญชนะการันต์ เช่น ปาล์ม -> ปาม, นนท์ -> นน, กานต์ -> กาน
    s = s.replace(/[\u0e01-\u0e2e][\u0e30-\u0e3a]?\u0e4c/g, '').replace(/\u0e4c/g, '');
    // ตัดวรรณยุกต์และไม้ไต่คู้
    s = s.replace(/[\u0e47-\u0e4b]/g, '');
    const foldMap = {
      'ศ': 'ส', 'ษ': 'ส', 'ซ': 'ส',
      'ณ': 'น',
      'ข': 'ค', 'ฃ': 'ค', 'ฅ': 'ค', 'ฆ': 'ค',
      'ฑ': 'ท', 'ฒ': 'ท', 'ธ': 'ท', 'ถ': 'ท', 'ฐ': 'ท',
      'ภ': 'พ', 'ผ': 'พ',
      'ฌ': 'ช', 'ฉ': 'ช',
      'ร': 'ล', 'ฬ': 'ล',
      'ฎ': 'ด', 'ฏ': 'ต',
      'ญ': 'ย'
    };
    return s.replace(/[ศษซณขฃคฅฆฑฒธถฐภผฌฉรฬฎฏญ]/g, ch => foldMap[ch] || ch);
  },

  levenshteinDist(a, b) {
    if (a === b) return 0;
    if (!a) return b.length;
    if (!b) return a.length;
    const m = a.length, n = b.length;
    let prev = new Array(n + 1);
    for (let j = 0; j <= n; j++) prev[j] = j;
    for (let i = 1; i <= m; i++) {
      const curr = new Array(n + 1);
      curr[0] = i;
      const ca = a.charCodeAt(i - 1);
      for (let j = 1; j <= n; j++) {
        const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
        curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      }
      prev = curr;
    }
    return prev[n];
  },

  stripThaiStudentTitles(raw) {
    let s = String(raw || '').trim();
    const rx = /^(?:เด็กหญิง|เด็กชาย|ด\.ญ\.|ด\.ช\.|นางสาว|น\.ส\.|นาย|นาง|น้อง)\s*/i;
    for (let k = 0; k < 2; k++) {
      const next = s.replace(rx, '').trim();
      if (next === s) break;
      s = next;
    }
    return s;
  },

  extractDormlogStudentNotes({ date, dormId, note, timeHHMM, byRaw, dormStudents }) {
    const rawResults = [];
    const genericLines = [];
    const rawNote = String(note || '').trim();
    if (!rawNote) return { notes: [], genericLines: [] };
    const dayKey = `${date}_${dormId}`;

    // เตรียมดัชนีรายชื่อนักเรียนเฉพาะในหอนอนนี้ (30-46 คน)
    const stuIndex = (dormStudents || []).map(st => {
      const sid = String(st.id || '').trim();
      const rawFull = this.stripThaiStudentTitles(st.fullNameNoTitle || st.fullName || '');
      const fullParts = rawFull.split(/\s+/).filter(Boolean);
      const firstName = fullParts[0] || '';
      const lastName = fullParts.slice(1).join(' ');
      const rawNick = this.stripThaiStudentTitles(st.nickname || '');
      return {
        sid,
        st,
        nickname: rawNick,
        nickLow: rawNick.toLowerCase(),
        fullName: rawFull,
        fullLow: rawFull.toLowerCase(),
        firstName,
        firstLow: firstName.toLowerCase(),
        lastName,
        pNick: this.normalizeThaiPhonetic(rawNick),
        pFirst: this.normalizeThaiPhonetic(firstName),
        pFull: this.normalizeThaiPhonetic(rawFull)
      };
    }).filter(x => x.sid);

    const nickGroups = new Map();
    stuIndex.forEach(item => {
      if (!item.nickLow) return;
      if (!nickGroups.has(item.nickLow)) nickGroups.set(item.nickLow, []);
      nickGroups.get(item.nickLow).push(item);
    });

    const byFullLen = [...stuIndex].sort((a, b) => b.fullLow.length - a.fullLow.length || b.firstLow.length - a.firstLow.length);
    const byNickLen = [...stuIndex].filter(x => x.nickLow.length >= 1).sort((a, b) => b.nickLow.length - a.nickLow.length);

    const isBoundaryBefore = (str, idx) => {
      if (idx <= 0) return true;
      const prev = str.slice(0, idx);
      if (/[\s:,.;()\[\]\-–—/]$/.test(prev)) return true;
      if (/(?:เด็กหญิง|เด็กชาย|ด\.ญ\.|ด\.ช\.|นางสาว|น\.ส\.|นาย|นาง|น้อง)$/.test(prev)) return true;
      return false;
    };

    const isBoundaryAfter = (str, idx) => {
      if (idx >= str.length) return true;
      const rest = str.slice(idx);
      if (/^[\s:,.;()\[\]\-–—/]/.test(rest)) return true;
      if (/^(?:เด็กหญิง|เด็กชาย|ด\.ญ\.|ด\.ช\.|นางสาว|น\.ส\.|นาย|นาง|น้อง)/.test(rest)) return true;
      return false;
    };

    const dormWideSummaryRx = /^(?:(?:นักเรียน|เด็ก|นร\.?|ลูกๆ|ทุกคน)\s*)?(?:ทานยา|กินยา|รับประทานยา|รับยา).*(?:เรียบร้อย|ครบ|ตามแพทย์สั่ง|ปกติ|ทุกคน)|^(?:ปกติ|เรียบร้อย|ไม่มีอาการ|ทุกคนปกติ|เด็กปกติ|อยู่ครบ|เช็คยอดเรียบร้อย|ส่งนักเรียนเรียบร้อย|ทานยาครบ|กินยาครบ|ดูแลเรียบร้อย|ทานยาเรียบร้อย|กินยาเรียบร้อย|อาบน้ำแต่งตัวเรียบร้อย|เข้านอนเรียบร้อย|รับประทานอาหารเรียบร้อย)/i;
    const personTitleStartRx = /^(?:เด็กหญิง|เด็กชาย|ด\.ญ\.|ด\.ช\.|นางสาว|น\.ส\.|นาย|นาง|น้อง)(?:\s|\.|[\u0e01-\u0e4f])/;
    const explicitTitleEndRx = /(?:เด็กหญิง|เด็กชาย|ด\.ญ\.|ด\.ช\.|นางสาว|น\.ส\.|นาย|นาง|น้อง)\s*$/i;
    const symptomKeywordRx = /แผล|ทายา|ล้างแผล|ทำแผล|ไข้|ตัวร้อน|ปวด|อ้วก|อาเจียน|ท้องเสีย|ถ่ายเหลว|ไอ|น้ำมูก|คัดจมูก|เจ็บคอ|หกล้ม|ล้ม|ผื่น|คัน|บวม|เลือด|ช้ำ|เช็ดตัว|พารา|กินยา|ทานยา|เรือนพยาบาล|พยาบาล|รพ\.|โรงพยาบาล|หมอ|แพทย์|แพ้|ชัก|เป็นลม|เวียนหัว|มึนหัว|ตาแดง|ปวดฟัน|แมลงกัด|ยุงกัด|น้ำร้อนลวก|มีดบาด|เย็บ|เฝือก|กักตัว|atk|โควิด|rsv|ไข้หวัด/i;
    const nonNameStartRx = /^(?:คน|คนที|คนที่|นักเรียน|เด็ก|รายชื่อ|ผู้ป่วย|อาการ|มีอาการ|แผล|ทายา|ล้างแผล|ทำแผล|ไข้|มีไข้|ตัวร้อน|ปวด|อ้วก|อาเจียน|ท้องเสีย|ถ่ายเหลว|ไอ|น้ำมูก|คัดจมูก|เจ็บคอ|หกล้ม|ล้ม|ผื่น|คัน|บวม|เลือด|ช้ำ|เช็ดตัว|พารา|กินยา|ทานยา|ไปเรือนพยาบาล|ส่งเรือนพยาบาล|ส่ง|นอน|พัก|ดูแล|เฝ้าระวัง|พบเชื้อ|ตรวจ|ตาแดง|ขาพลิก|มือ|เท้า|หน้าแข้ง|ศีรษะ|ท้อง|หัว|เช้า|เย็น|และ|กับ|หรือ|คือ|ได้แก่)/i;

    const cleanSegment = (str) => {
      return String(str || '')
        .replace(/^[\s:,.;()\[\]\-–—/]+|[\s:,.;()\[\]\-–—/]+$/g, '')
        .replace(/^(?:และ|กับ|หรือ|คือ|ได้แก่|ดังนี้)\s*/i, '')
        .replace(/\s*(?:และ|กับ|หรือ|คือ|ได้แก่|ดังนี้)$/i, '')
        .replace(/\s+/g, ' ')
        .trim();
    };

    const cleanSharedPrefix = (str) => {
      let s = cleanSegment(str);
      s = s.replace(/^(?:รายชื่อ)?(?:นักเรียน|เด็ก|คน)(?:ที่)?\s*/i, '').trim();
      s = s.replace(/^(?:ได้แก่|คือ)\s*/i, '').trim();
      return s;
    };

    // สแกนหาทุกชื่อนักเรียนใน 1 บรรทัด พร้อมกลืนชื่อเล่นหน้า/หลังของคนเดียวกันเพื่อกันจับซ้ำ
    const findAllMentionsInLine = (line) => {
      const lineLow = line.toLowerCase();
      const used = new Array(line.length).fill(false);
      const mentions = [];

      const isRangeFree = (s, e) => {
        for (let i = s; i < e; i++) if (used[i]) return false;
        return true;
      };
      const markRange = (s, e) => {
        for (let i = s; i < e; i++) used[i] = true;
      };

      const expandStartForTitleAndNick = (startIdx, stObj) => {
        let s = startIdx;
        const before = line.slice(0, s);
        const mTitle = before.match(explicitTitleEndRx);
        if (mTitle && isRangeFree(s - mTitle[0].length, s)) {
          s -= mTitle[0].length;
        }
        if (stObj && stObj.nickLow) {
          const before2 = line.slice(0, s);
          const escNick = stObj.nickLow.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const rxNickPrev = new RegExp(`(?:น้อง\\s*)?(?:\\(\\s*)?${escNick}(?:\\s*\\))?\\s+$`, 'i');
          const mNick = before2.match(rxNickPrev);
          if (mNick && isBoundaryBefore(lineLow, s - mNick[0].length) && isRangeFree(s - mNick[0].length, s)) {
            s -= mNick[0].length;
          }
        }
        return s;
      };

      // กลืนชื่อเล่นที่ต่อท้ายชื่อจริงของคนเดียวกัน เช่น "กัญญา ใจดี (ออม)" หรือ "กัญญา ออม"
      const expandEndForNick = (endIdx, stObj) => {
        let e = endIdx;
        if (stObj && stObj.nickLow) {
          const after = line.slice(e);
          const escNick = stObj.nickLow.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const rxNickAfter = new RegExp(`^\\s*(?:\\(\\s*(?:น้อง\\s*)?${escNick}\\s*\\)|(?:น้อง\\s*)?${escNick})(?=[\\s:,.;()\\[\\]\\-–—/]|$)`, 'i');
          const mAfter = after.match(rxNickAfter);
          if (mAfter && isRangeFree(e, e + mAfter[0].length)) {
            e += mAfter[0].length;
          }
        }
        return e;
      };

      // ชั้นที่ 1: ตรงชื่อจริง-นามสกุล หรือชื่อจริงตรงเป๊ะทุกตำแหน่งในบรรทัด
      for (const stObj of byFullLen) {
        if (stObj.fullLow && stObj.fullLow.length >= 4) {
          let pos = 0;
          while (pos < lineLow.length) {
            const idx = lineLow.indexOf(stObj.fullLow, pos);
            if (idx === -1) break;
            const endIdx = idx + stObj.fullLow.length;
            if (isRangeFree(idx, endIdx) && isBoundaryBefore(lineLow, idx) && isBoundaryAfter(lineLow, endIdx)) {
              const expStart = expandStartForTitleAndNick(idx, stObj);
              const expEnd = expandEndForNick(endIdx, stObj);
              markRange(expStart, expEnd);
              mentions.push({ start: expStart, end: expEnd, tier: 1, confidence: 'exact', badge: 'ตรงชื่อจริง', item: stObj, token: stObj.fullName, include: true, candidates: [] });
            }
            pos = endIdx;
          }
        }
        if (stObj.firstLow && stObj.firstLow.length >= 2) {
          let pos = 0;
          while (pos < lineLow.length) {
            const idx = lineLow.indexOf(stObj.firstLow, pos);
            if (idx === -1) break;
            const endIdx = idx + stObj.firstLow.length;
            const allowShortFirst = stObj.firstLow.length >= 3 || explicitTitleEndRx.test(line.slice(0, idx));
            if (allowShortFirst && isRangeFree(idx, endIdx) && isBoundaryBefore(lineLow, idx) && isBoundaryAfter(lineLow, endIdx)) {
              const expStart = expandStartForTitleAndNick(idx, stObj);
              const expEnd = expandEndForNick(endIdx, stObj);
              markRange(expStart, expEnd);
              mentions.push({ start: expStart, end: expEnd, tier: 1, confidence: 'exact', badge: 'ตรงชื่อจริง', item: stObj, token: stObj.firstName, include: true, candidates: [] });
            }
            pos = endIdx;
          }
        }
      }

      // ชั้นที่ 2: ตรงชื่อเล่นแบบมีขอบเขตคำชัดเจนทุกตำแหน่งในบรรทัด
      const seenNicks = new Set();
      for (const stObj of byNickLen) {
        if (!stObj.nickLow || seenNicks.has(stObj.nickLow)) continue;
        seenNicks.add(stObj.nickLow);
        let pos = 0;
        while (pos < lineLow.length) {
          const idx = lineLow.indexOf(stObj.nickLow, pos);
          if (idx === -1) break;
          const endIdx = idx + stObj.nickLow.length;
          if (isRangeFree(idx, endIdx) && isBoundaryBefore(lineLow, idx) && isBoundaryAfter(lineLow, endIdx)) {
            const expStart = expandStartForTitleAndNick(idx, null);
            const sameNickList = nickGroups.get(stObj.nickLow) || [stObj];
            markRange(expStart, endIdx);
            if (sameNickList.length === 1) {
              mentions.push({ start: expStart, end: endIdx, tier: 2, confidence: 'exact', badge: 'ตรงชื่อเล่น', item: stObj, token: stObj.nickname, include: true, candidates: [] });
            } else {
              mentions.push({ start: expStart, end: endIdx, tier: 2, confidence: 'ambiguous', badge: `ชื่อเล่นซ้ำ (${sameNickList.length} คน)`, item: null, token: stObj.nickname, include: false, candidates: sameNickList.map(x => x.sid) });
            }
          }
          pos = endIdx;
        }
      }

      const tryFuzzyToken = (rawTok) => {
        const tok = String(rawTok || '').trim();
        const pTok = this.normalizeThaiPhonetic(tok);
        if (pTok.length < 2 || /^\d+$/.test(pTok) || /^\.+$/.test(tok)) return null;
        let bestDist = 99;
        let bestHits = [];
        for (const stObj of stuIndex) {
          const targets = [stObj.pNick, stObj.pFirst].filter(t => t && t.length >= 2);
          let minD = 99;
          for (const tgt of targets) {
            const maxAllow = tgt.length <= 3 ? 0 : (tgt.length === 4 ? 1 : 2);
            if (Math.abs(pTok.length - tgt.length) > maxAllow) continue;
            const d = this.levenshteinDist(pTok, tgt);
            if (d <= maxAllow && d < minD) minD = d;
          }
          if (minD < bestDist) {
            bestDist = minD;
            bestHits = [stObj];
          } else if (minD === bestDist && minD < 99) {
            bestHits.push(stObj);
          }
        }
        if (bestHits.length === 1) {
          return { tier: 3, confidence: 'fuzzy', badge: `สะกดคล้าย ("${tok}")`, item: bestHits[0], token: tok, include: true, candidates: [] };
        }
        if (bestHits.length > 1) {
          return { tier: 3, confidence: 'ambiguous', badge: `สะกดคล้ายหลายชื่อ (${bestHits.length} คน)`, item: null, token: tok, include: false, candidates: bestHits.map(x => x.sid) };
        }
        return null;
      };

      // ชั้นที่ 3A & 4A: ตรวจคำนำหน้าบุคคลที่ยังไม่ได้จับคู่ในบรรทัด
      const titleRx = /(?:เด็กหญิง|เด็กชาย|ด\.ญ\.|ด\.ช\.|นางสาว|น\.ส\.|นาย|นาง|น้อง)\s*([^\s:,.;()\[\]\-–—/]+|\.{2,})/gi;
      let tm;
      while ((tm = titleRx.exec(line)) !== null) {
        const mStart = tm.index;
        const mEnd = tm.index + tm[0].length;
        if (!isRangeFree(mStart, mEnd)) continue;
        const nameTok = String(tm[1] || '').trim();
        if (!nameTok) continue;
        const fz = tryFuzzyToken(nameTok);
        if (fz) {
          markRange(mStart, mEnd);
          mentions.push({ start: mStart, end: mEnd, ...fz });
        } else {
          markRange(mStart, mEnd);
          mentions.push({
            start: mStart,
            end: mEnd,
            tier: 4,
            confidence: 'unmatched',
            badge: `ไม่พบชื่อ ("${nameTok}")`,
            item: null,
            token: nameTok,
            include: false,
            candidates: []
          });
        }
      }

      // ชั้นที่ 3B: คำแรกของบรรทัดแบบสะกดคล้าย
      if (!used[0] && !nonNameStartRx.test(line)) {
        const firstMatch = line.match(/^([^\s:,.;()\[\]\-–—/]+)/);
        if (firstMatch) {
          const fStart = 0;
          const fEnd = firstMatch[1].length;
          if (isRangeFree(fStart, fEnd)) {
            const fz = tryFuzzyToken(firstMatch[1]);
            if (fz) {
              markRange(fStart, fEnd);
              mentions.push({ start: fStart, end: fEnd, ...fz });
            }
          }
        }
      }

      mentions.sort((a, b) => a.start - b.start);

      // กันกรณี sid เดียวกันถูกพูดถึงซ้ำในบรรทัดเดียวกัน (เช่น "ออม แผลที่ขา ทายาให้ออมแล้ว")
      const dedupLineMentions = [];
      const seenLineSids = new Set();
      mentions.forEach(m => {
        const sid = m.item?.sid || '';
        if (sid) {
          if (seenLineSids.has(sid)) return;
          seenLineSids.add(sid);
        }
        dedupLineMentions.push(m);
      });
      return dedupLineMentions;
    };

    const defaultPeriod = (timeHHMM && timeHHMM >= '15:00') ? 'evening' : 'morning';
    let currentPeriod = defaultPeriod;
    let lastGroupEntries = [];
    let seq = 0;

    const lines = rawNote.split(/\r?\n/);
    for (const rawLine of lines) {
      let line = String(rawLine || '').trim();
      if (!line) {
        lastGroupEntries = [];
        continue;
      }

      const mMorning = line.match(/^(?:ช่วง|รอบ)?\s*(?:เช้า|ตอนเช้า)(?:[\s:–—-]+(.*))?$/);
      const mEvening = line.match(/^(?:ช่วง|รอบ)?\s*(?:เย็น|ตอนเย็น|ค่ำ|กลางคืน|ดึก)(?:[\s:–—-]+(.*))?$/);
      if (mMorning) {
        currentPeriod = 'morning';
        lastGroupEntries = [];
        line = String(mMorning[1] || '').trim();
        if (!line) continue;
      } else if (mEvening) {
        currentPeriod = 'evening';
        lastGroupEntries = [];
        line = String(mEvening[1] || '').trim();
        if (!line) continue;
      }

      line = line.replace(/^(?:[-•*·]+|\d+[.)])\s*/, '').trim();
      if (!line) continue;

      // บรรทัดภาพรวมหอ -> เก็บเข้า genericLines ไม่สร้างรายการป่วยรายคน
      if (dormWideSummaryRx.test(line)) {
        genericLines.push(`${currentPeriod === 'evening' ? 'เย็น' : 'เช้า'}: ${line}`);
        lastGroupEntries = [];
        continue;
      }

      const startsWithTitle = personTitleStartRx.test(line);
      const mentions = findAllMentionsInLine(line);

      if (mentions.length === 1) {
        const m = mentions[0];
        const before = cleanSharedPrefix(line.slice(0, m.start));
        const after = cleanSegment(line.slice(m.end));
        const noteTxt = [before, after].filter(Boolean).join(' ').trim() || line;
        seq++;
        const entry = {
          id: `dl_${date}_${dormId}_${currentPeriod}_${seq}`,
          dayKey,
          date,
          dormId,
          period: currentPeriod,
          sid: m.item ? m.item.sid : '',
          tier: m.tier,
          confidence: m.confidence,
          badge: m.badge,
          matchedToken: m.token || '',
          candidates: m.candidates || [],
          rawSnippet: line,
          noteText: noteTxt,
          include: Boolean(m.include && m.item)
        };
        rawResults.push(entry);
        lastGroupEntries = [entry];
        continue;
      }

      if (mentions.length >= 2) {
        const prefix = cleanSharedPrefix(line.slice(0, mentions[0].start));
        const segs = mentions.map((m, idx) => {
          const segEnd = idx + 1 < mentions.length ? mentions[idx + 1].start : line.length;
          return cleanSegment(line.slice(m.end, segEnd));
        });
        const innerEmpty = segs.slice(0, -1).every(s => !s);
        const sharedTrail = innerEmpty ? segs[segs.length - 1] : '';
        const createdGroup = [];

        mentions.forEach((m, idx) => {
          let noteTxt = '';
          if (innerEmpty) {
            noteTxt = [prefix, sharedTrail].filter(Boolean).join(' ').trim() || line;
          } else {
            noteTxt = [prefix, segs[idx]].filter(Boolean).join(' ').trim() || prefix || line;
          }
          seq++;
          const entry = {
            id: `dl_${date}_${dormId}_${currentPeriod}_${seq}`,
            dayKey,
            date,
            dormId,
            period: currentPeriod,
            sid: m.item ? m.item.sid : '',
            tier: m.tier,
            confidence: m.confidence,
            badge: m.badge,
            matchedToken: m.token || '',
            candidates: m.candidates || [],
            rawSnippet: line,
            noteText: noteTxt,
            include: Boolean(m.include && m.item)
          };
          rawResults.push(entry);
          createdGroup.push(entry);
        });
        lastGroupEntries = createdGroup;
        continue;
      }

      // รวบบรรทัดต่อท้ายให้โน้ตของคน/กลุ่มก่อนหน้า
      if (lastGroupEntries.length && !startsWithTitle) {
        lastGroupEntries.forEach(ent => {
          ent.noteText = `${ent.noteText} ${line}`.trim();
          ent.rawSnippet = `${ent.rawSnippet} / ${line}`;
        });
        continue;
      }

      if (startsWithTitle || symptomKeywordRx.test(line)) {
        seq++;
        const entry = {
          id: `dl_${date}_${dormId}_${currentPeriod}_${seq}`,
          dayKey,
          date,
          dormId,
          period: currentPeriod,
          sid: '',
          tier: 4,
          confidence: 'unmatched',
          badge: 'ไม่พบชื่อ (เลือกเอง)',
          matchedToken: '',
          candidates: [],
          rawSnippet: line,
          noteText: line,
          include: false
        };
        rawResults.push(entry);
        lastGroupEntries = [entry];
      } else {
        genericLines.push(`${currentPeriod === 'evening' ? 'เย็น' : 'เช้า'}: ${line}`);
      }
    }

    // ยุบรวมชื่อซ้ำอัตโนมัติในระดับ (dayKey + period + sid) ตั้งแต่ตอนแกะไฟล์
    const mergedNotes = this.deduplicateDormlogNotesList(rawResults).list;
    return { notes: mergedNotes, genericLines };
  },

  deduplicateDormlogNotesList(notesList, targetDayKey = '') {
    const list = Array.isArray(notesList) ? notesList : [];
    const rankConf = { exact: 3, custom: 2, fuzzy: 1, ambiguous: 0, unmatched: 0 };
    const bucketMap = new Map();
    const out = [];
    let mergedCount = 0;

    const appendUniqueText = (base, add, sep = ' · ') => {
      const a = String(base || '').trim();
      const b = String(add || '').trim();
      if (!b) return a;
      if (!a) return b;
      if (a === b || a.includes(b)) return a;
      if (b.includes(a)) return b;
      return `${a}${sep}${b}`;
    };

    list.forEach(item => {
      const dk = item.dayKey || `${item.date}_${item.dormId}`;
      const canMerge = Boolean(item.sid) && (!targetDayKey || dk === targetDayKey);
      if (!canMerge) {
        out.push(item);
        return;
      }
      const k = `${dk}__${item.period || 'morning'}__${item.sid}`;
      if (!bucketMap.has(k)) {
        const cloned = { ...item, _mergeHits: item._mergeHits || 1 };
        bucketMap.set(k, cloned);
        out.push(cloned);
      } else {
        const prev = bucketMap.get(k);
        mergedCount++;
        prev._mergeHits = (prev._mergeHits || 1) + (item._mergeHits || 1);
        prev.noteText = appendUniqueText(prev.noteText, item.noteText, ' · ');
        prev.rawSnippet = appendUniqueText(prev.rawSnippet, item.rawSnippet, ' / ');
        prev.include = Boolean(prev.include || item.include);
        if ((rankConf[item.confidence] || 0) > (rankConf[prev.confidence] || 0)) {
          prev.confidence = item.confidence;
          prev.tier = item.tier;
          prev.badge = item.badge;
        }
        if (!String(prev.badge || '').includes('รวม')) {
          prev.badge = `${prev.badge} (รวม ${prev._mergeHits})`;
        } else {
          prev.badge = String(prev.badge).replace(/\(รวม \d+\)/, `(รวม ${prev._mergeHits})`);
        }
      }
    });

    return { list: out, mergedCount };
  },

  countDormlogDuplicates(targetDayKey = '') {
    const p = this._attImportPlan;
    if (!p) return 0;
    const deletedKeys = new Set((p.dormlogDays || []).filter(d => d.deleted).map(d => d.key));
    const seen = new Set();
    let dups = 0;
    (p.dormlogStudentNotes || []).forEach(it => {
      const dk = it.dayKey || `${it.date}_${it.dormId}`;
      if (deletedKeys.has(dk)) return;
      if (targetDayKey && dk !== targetDayKey) return;
      if (!it.sid) return;
      const k = `${dk}__${it.period || 'morning'}__${it.sid}`;
      if (seen.has(k)) dups++;
      else seen.add(k);
    });
    return dups;
  },

  mergeDormlogDuplicates(targetDayKey = '') {
    const p = this._attImportPlan;
    if (!p || !Array.isArray(p.dormlogStudentNotes)) return;
    const res = this.deduplicateDormlogNotesList(p.dormlogStudentNotes, targetDayKey);
    p.dormlogStudentNotes = res.list;
    p.counts.dormlogNotesCount = res.list.length;
    this.refreshDormlogPanelDom();
    if (res.mergedCount > 0) {
      this.toast(`ยุบรวมชื่อซ้ำเรียบร้อยแล้ว ${res.mergedCount} รายการค่ะ`, 'success');
    } else {
      this.toast('ไม่พบชื่อนักเรียนซ้ำในรอบเดียวกันแล้วค่ะ', 'info');
    }
  },

  getDormlogStudentLabel(s) {
    if (!s) return '';
    return `${s.nickname ? s.nickname + ' · ' : ''}${s.fullNameNoTitle || s.fullName || s.id}${s.className ? ' (' + s.className + ')' : ''}`;
  },

  getDormlogStudentsOrdered(dormId, candidates = []) {
    const p = this._attImportPlan;
    const raw = (p?.studentsByDorm?.[dormId] || []).slice().sort((a, b) =>
      (a.nickname || a.fullNameNoTitle || '').localeCompare(b.nickname || b.fullNameNoTitle || '', 'th')
    );
    const candSet = new Set(candidates || []);
    if (!candSet.size) return raw;
    return [...raw.filter(s => candSet.has(s.id)), ...raw.filter(s => !candSet.has(s.id))];
  },

  getDormlogStats() {
    const p = this._attImportPlan;
    if (!p) return { activeGeneralDays: 0, activeDays: 0, totalDays: 0, deletedDays: 0, splitDays: 0, generalOnlyDays: 0, activeNotesInc: 0, activeNotesTotal: 0, dupCount: 0 };
    const dlDays = p.dormlogDays || [];
    const dlNotes = p.dormlogStudentNotes || [];
    const deletedKeys = new Set(dlDays.filter(d => d.deleted).map(d => d.key));
    const activeNotes = dlNotes.filter(x => !deletedKeys.has(x.dayKey || `${x.date}_${x.dormId}`));
    const activeNotesInc = activeNotes.filter(x => x.include && x.sid).length;
    const notesDaySet = new Set(activeNotes.map(x => x.dayKey || `${x.date}_${x.dormId}`));

    let activeGeneralDays = 0;
    let splitDays = 0;
    let generalOnlyDays = 0;
    dlDays.forEach(d => {
      if (d.deleted) return;
      if (d.saveGeneral && String(d.generalNoteText || '').trim()) activeGeneralDays++;
      if (notesDaySet.has(d.key)) splitDays++;
      else generalOnlyDays++;
    });

    return {
      activeGeneralDays,
      activeDays: dlDays.length - deletedKeys.size,
      totalDays: dlDays.length,
      deletedDays: deletedKeys.size,
      splitDays,
      generalOnlyDays,
      activeNotesInc,
      activeNotesTotal: activeNotes.length,
      dupCount: this.countDormlogDuplicates()
    };
  },

  openDormlogStuDropdown(idx, showAllOnFocus = false) {
    const p = this._attImportPlan;
    const item = p?.dormlogStudentNotes?.[idx];
    if (!item) return;
    document.querySelectorAll('[id^="dlStuList_"]').forEach(el => {
      if (el.id !== `dlStuList_${idx}`) el.classList.add('hidden');
    });
    const inp = document.getElementById(`dlStuSearch_${idx}`);
    if (showAllOnFocus && inp && item.sid) {
      try { inp.select(); } catch (_) {}
    }
    this.filterDormlogStuDropdown(idx, showAllOnFocus ? '' : (inp?.value || ''));
  },

  filterDormlogStuDropdown(idx, rawQuery) {
    const p = this._attImportPlan;
    const item = p?.dormlogStudentNotes?.[idx];
    const listEl = document.getElementById(`dlStuList_${idx}`);
    if (!item || !listEl) return;

    const q = String(rawQuery || '').trim().toLowerCase();
    const pQ = this.normalizeThaiPhonetic(q);
    const candSet = new Set(item.candidates || []);
    const ordered = this.getDormlogStudentsOrdered(item.dormId, item.candidates);

    const filtered = q
      ? ordered.filter(s => {
          const hay = `${s.nickname || ''} ${s.fullNameNoTitle || ''} ${s.fullName || ''} ${s.className || ''} ${s.id || ''}`.toLowerCase();
          if (hay.includes(q)) return true;
          if (pQ && pQ.length >= 2) {
            const pNick = this.normalizeThaiPhonetic(s.nickname || '');
            const pFull = this.normalizeThaiPhonetic(s.fullNameNoTitle || s.fullName || '');
            if ((pNick && pNick.includes(pQ)) || (pFull && pFull.includes(pQ))) return true;
          }
          return false;
        })
      : ordered;

    if (!filtered.length) {
      listEl.innerHTML = `<p class="px-3 py-2.5 text-[11px] text-muted text-center">ไม่พบนักเรียนที่ตรงกับ "${esc(rawQuery)}" ในหอ${esc(getDorm(item.dormId).short)}</p>`;
    } else {
      listEl.innerHTML = filtered.map(s => {
        const isSel = item.sid === s.id;
        const star = candSet.has(s.id) ? '<span class="text-amber-600 font-bold mr-1">★</span>' : '';
        const lbl = this.getDormlogStudentLabel(s);
        return `
          <button type="button" onmousedown="event.preventDefault()" onclick="APP.selectDormlogStuOption(${idx}, '${esc(s.id)}')" class="w-full px-2.5 py-2 text-left text-xs flex items-center justify-between gap-2 transition ${isSel ? 'bg-[#E6F1F4] text-[#203A3C] font-bold' : 'bg-white hover:bg-[#F2F7FD] text-ink'}">
            <span class="truncate">${star}${esc(lbl)}</span>
            ${isSel ? '<span class="text-emerald-700 font-bold shrink-0">✓</span>' : ''}
          </button>
        `;
      }).join('');
    }
    listEl.classList.remove('hidden');
  },

  closeDormlogStuDropdown(idx) {
    const p = this._attImportPlan;
    const item = p?.dormlogStudentNotes?.[idx];
    const listEl = document.getElementById(`dlStuList_${idx}`);
    if (listEl) listEl.classList.add('hidden');
    const inp = document.getElementById(`dlStuSearch_${idx}`);
    if (inp && item) {
      const st = item.sid ? (p.studentsByDorm?.[item.dormId] || []).find(s => s.id === item.sid) : null;
      inp.value = st ? this.getDormlogStudentLabel(st) : '';
    }
  },

  selectDormlogStuOption(idx, sid) {
    const p = this._attImportPlan;
    const item = p?.dormlogStudentNotes?.[idx];
    if (!item) return;
    item.sid = String(sid || '').trim();
    item.include = Boolean(item.sid);
    if (item.sid) {
      p.opts.importDormlogStudent = true;
      if (item.confidence !== 'exact') {
        item.confidence = 'custom';
        item.badge = 'เลือกชื่อแล้ว';
        const bEl = document.getElementById(`dlNoteBadge_${idx}`);
        if (bEl) {
          bEl.textContent = item.badge;
          bEl.className = 'px-1.5 py-0.5 rounded font-bold text-[10px] shrink-0 bg-sky-100 text-sky-900';
        }
      }
    }

    const st = item.sid ? (p.studentsByDorm?.[item.dormId] || []).find(s => s.id === item.sid) : null;
    const inp = document.getElementById(`dlStuSearch_${idx}`);
    if (inp) {
      inp.value = st ? this.getDormlogStudentLabel(st) : '';
      inp.blur();
    }
    const clearBtn = document.getElementById(`dlStuClear_${idx}`);
    if (clearBtn) clearBtn.classList.toggle('hidden', !item.sid);
    const listEl = document.getElementById(`dlStuList_${idx}`);
    if (listEl) listEl.classList.add('hidden');

    const cb = document.getElementById(`dlNoteCb_${idx}`);
    const card = document.getElementById(`dlNoteCard_${idx}`);
    if (cb) cb.checked = item.include;
    if (card) card.style.opacity = item.include ? '1' : '0.58';

    const dk = item.dayKey || `${item.date}_${item.dormId}`;
    if (this.countDormlogDuplicates(dk) > 0) {
      this.refreshDormlogPanelDom();
    } else {
      this.refreshDormlogBadgesDom();
    }
  },

  clearDormlogStuSelection(idx) {
    const p = this._attImportPlan;
    const item = p?.dormlogStudentNotes?.[idx];
    if (!item) return;
    item.sid = '';
    item.include = false;
    const inp = document.getElementById(`dlStuSearch_${idx}`);
    if (inp) {
      inp.value = '';
      try { inp.focus({ preventScroll: true }); } catch (_) { inp.focus(); }
    }
    const clearBtn = document.getElementById(`dlStuClear_${idx}`);
    if (clearBtn) clearBtn.classList.add('hidden');
    const cb = document.getElementById(`dlNoteCb_${idx}`);
    const card = document.getElementById(`dlNoteCard_${idx}`);
    if (cb) cb.checked = false;
    if (card) card.style.opacity = '0.58';
    this.openDormlogStuDropdown(idx, true);
    this.refreshDormlogBadgesDom();
  },

  toggleDormlogNoteItem(idx, checked) {
    const p = this._attImportPlan;
    if (!p || !p.dormlogStudentNotes?.[idx]) return;
    const item = p.dormlogStudentNotes[idx];
    if (checked && !item.sid) {
      this.toast('กรุณาค้นหาและเลือกชื่อนักเรียนก่อนติ๊กนำเข้าค่ะ', 'info');
      const cb = document.getElementById(`dlNoteCb_${idx}`);
      if (cb) cb.checked = false;
      const inp = document.getElementById(`dlStuSearch_${idx}`);
      if (inp) {
        try { inp.focus({ preventScroll: true }); } catch (_) { inp.focus(); }
        this.openDormlogStuDropdown(idx, true);
      }
      return;
    }
    item.include = Boolean(checked);
    const card = document.getElementById(`dlNoteCard_${idx}`);
    if (card) card.style.opacity = item.include ? '1' : '0.58';
    this.refreshDormlogBadgesDom();
  },

  setDormlogNotePeriod(idx, period) {
    const p = this._attImportPlan;
    if (!p || !p.dormlogStudentNotes?.[idx]) return;
    const nextP = period === 'evening' ? 'evening' : 'morning';
    p.dormlogStudentNotes[idx].period = nextP;
    const btn = document.getElementById(`dlPeriodBtn_${idx}`);
    if (btn) {
      btn.textContent = `${nextP === 'morning' ? 'เช้า' : 'เย็น'} ⇄`;
      btn.className = `px-2 py-0.5 rounded-lg font-bold text-[10px] ${nextP === 'morning' ? 'bg-amber-50 text-amber-900 border border-amber-200' : 'bg-indigo-50 text-indigo-900 border border-indigo-200'}`;
      btn.setAttribute('onclick', `APP.setDormlogNotePeriod(${idx}, '${nextP === 'morning' ? 'evening' : 'morning'}')`);
    }
  },

  setDormlogNoteText(idx, val) {
    const p = this._attImportPlan;
    if (!p || !p.dormlogStudentNotes?.[idx]) return;
    p.dormlogStudentNotes[idx].noteText = String(val || '');
  },

  // ย้ายรายการป่วยรายคนนี้ -> ไปต่อท้ายใน "โน้ตทั่วไป" ของการ์ดเดียวกัน
  moveDormlogItemToGeneral(idx) {
    const p = this._attImportPlan;
    const item = p?.dormlogStudentNotes?.[idx];
    if (!item) return;
    const dk = item.dayKey || `${item.date}_${item.dormId}`;
    const dlDay = (p.dormlogDays || []).find(d => d.key === dk);
    if (dlDay) {
      const snippet = String(item.rawSnippet || item.noteText || '').trim();
      if (snippet) {
        const cur = String(dlDay.generalNoteText || '').trim();
        if (!cur) dlDay.generalNoteText = snippet;
        else if (!cur.includes(snippet)) dlDay.generalNoteText = `${cur}\n${snippet}`;
      }
      dlDay.saveGeneral = true;
      p.opts.importDormlogDaily = true;
    }
    p.dormlogStudentNotes.splice(idx, 1);
    this.refreshDormlogPanelDom();
    this.toast('ย้ายข้อความไปไว้ใน "โน้ตทั่วไป" แล้วค่ะ', 'info');
  },

  toggleDormlogDayGeneral(dayKey, enabled) {
    const p = this._attImportPlan;
    const dlDay = (p?.dormlogDays || []).find(d => d.key === dayKey);
    if (!dlDay) return;
    dlDay.saveGeneral = Boolean(enabled);
    if (dlDay.saveGeneral && !String(dlDay.generalNoteText || '').trim()) {
      dlDay.generalNoteText = dlDay.genericOnlyText || dlDay.fullOriginalDisplay || '';
    }
    this.refreshDormlogPanelDom();
  },

  setDormlogDayGeneralText(dayKey, val) {
    const p = this._attImportPlan;
    const dlDay = (p?.dormlogDays || []).find(d => d.key === dayKey);
    if (!dlDay) return;
    dlDay.generalNoteText = String(val || '');
  },

  setDormlogDayGeneralPreset(dayKey, preset) {
    const p = this._attImportPlan;
    const dlDay = (p?.dormlogDays || []).find(d => d.key === dayKey);
    if (!dlDay) return;
    if (preset === 'full') {
      dlDay.saveGeneral = true;
      dlDay.generalNoteText = dlDay.fullOriginalDisplay || '';
    } else if (preset === 'generic') {
      dlDay.saveGeneral = true;
      dlDay.generalNoteText = dlDay.genericOnlyText || '';
      if (!dlDay.generalNoteText) this.toast('ไม่มีข้อความทั่วไปแยกออกมาในก้อนนี้ (แก้ไขพิมพ์เองได้ค่ะ)', 'info');
    } else {
      dlDay.saveGeneral = false;
    }
    this.refreshDormlogPanelDom();
  },

  toggleDormlogDayDeleted(dayKey, isDel) {
    const p = this._attImportPlan;
    const dlDay = (p?.dormlogDays || []).find(d => d.key === dayKey);
    if (!dlDay) return;
    dlDay.deleted = Boolean(isDel);
    this.refreshDormlogPanelDom();
  },

  toggleDormlogDayPinned(dayKey) {
    const p = this._attImportPlan;
    const dlDay = (p?.dormlogDays || []).find(d => d.key === dayKey);
    if (!dlDay) return;
    dlDay.pinned = !dlDay.pinned;
    this.refreshDormlogPanelDom();
  },

  clearDormlogDayStudents(dayKey) {
    const p = this._attImportPlan;
    if (!p) return;
    p.dormlogStudentNotes = (p.dormlogStudentNotes || []).filter(x => (x.dayKey || `${x.date}_${x.dormId}`) !== dayKey);
    this.refreshDormlogPanelDom();
  },

  addCustomDormlogNote(dayKey) {
    const p = this._attImportPlan;
    if (!p) return;
    const dlDay = (p.dormlogDays || []).find(d => d.key === dayKey);
    if (!dlDay) return;
    dlDay.deleted = false;
    const lastEnt = dlDay.entries[dlDay.entries.length - 1];
    const defPeriod = (lastEnt?.timeHHMM && lastEnt.timeHHMM >= '15:00') ? 'evening' : 'morning';
    const newIdx = p.dormlogStudentNotes.length;
    p.dormlogStudentNotes.push({
      id: `dl_custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      dayKey,
      date: dlDay.date,
      dormId: dlDay.dormId,
      period: defPeriod,
      sid: '',
      tier: 0,
      confidence: 'custom',
      badge: 'กำหนดเอง',
      matchedToken: '',
      candidates: [],
      rawSnippet: '',
      noteText: '',
      include: false
    });
    p.opts.importDormlogStudent = true;
    this.refreshDormlogPanelDom(newIdx);
  },

  removeDormlogNoteItem(idx) {
    const p = this._attImportPlan;
    if (!p || !Array.isArray(p.dormlogStudentNotes)) return;
    p.dormlogStudentNotes.splice(idx, 1);
    this.refreshDormlogPanelDom();
  },

  restoreDormlogDaySuggestions(dayKey) {
    const p = this._attImportPlan;
    if (!p) return;
    const dlDay = (p.dormlogDays || []).find(d => d.key === dayKey);
    if (!dlDay || !Array.isArray(dlDay.autoNotesBackup) || !dlDay.autoNotesBackup.length) return;
    p.dormlogStudentNotes = p.dormlogStudentNotes.filter(x => (x.dayKey || `${x.date}_${x.dormId}`) !== dayKey);
    dlDay.autoNotesBackup.forEach(x => {
      p.dormlogStudentNotes.push(JSON.parse(JSON.stringify(x)));
    });
    dlDay.deleted = false;
    p.opts.importDormlogStudent = true;
    this.refreshDormlogPanelDom();
  },

  setAllDormlogNotes(mode) {
    const p = this._attImportPlan;
    if (!p || !Array.isArray(p.dormlogStudentNotes)) return;
    const deletedKeys = new Set((p.dormlogDays || []).filter(d => d.deleted).map(d => d.key));
    p.dormlogStudentNotes.forEach((item, idx) => {
      if (deletedKeys.has(item.dayKey || `${item.date}_${item.dormId}`)) return;
      if (mode === 'all') item.include = Boolean(item.sid);
      else if (mode === 'exact') item.include = Boolean(item.sid && item.confidence === 'exact');
      else item.include = false;
      const cb = document.getElementById(`dlNoteCb_${idx}`);
      const card = document.getElementById(`dlNoteCard_${idx}`);
      if (cb) cb.checked = item.include;
      if (card) card.style.opacity = item.include ? '1' : '0.58';
    });
    this.refreshDormlogBadgesDom();
  },

  refreshDormlogBadgesDom() {
    const p = this._attImportPlan;
    if (!p) return;
    const st = this.getDormlogStats();
    p.counts.dormlogNotesCount = st.activeNotesTotal;
    const badge = document.getElementById('attDormlogBadge');
    if (badge) badge.textContent = `นำเข้า ${st.activeNotesInc}/${st.activeNotesTotal} โน้ต`;
    const optDaily = document.getElementById('optDormlogDailyCnt');
    if (optDaily) optDaily.textContent = `${st.activeGeneralDays}/${st.totalDays}`;
    const optStu = document.getElementById('optDormlogStuCnt');
    if (optStu) optStu.textContent = `${st.activeNotesInc}/${st.activeNotesTotal}`;
    const bannerDaily = document.getElementById('attDormlogBannerDaily');
    if (bannerDaily) bannerDaily.textContent = `โน้ตทั่วไป ${st.activeGeneralDays}/${st.totalDays} ก้อน`;
    const bannerStu = document.getElementById('attDormlogBannerStu');
    if (bannerStu) bannerStu.textContent = `ป่วยรายคน ${st.activeNotesInc}/${st.activeNotesTotal}${st.deletedDays ? ` · ลบทั้งก้อน ${st.deletedDays}` : ''}`;
  },

  toggleDormlogPanelOpen() {
    this._attImportOpen.dormlog = !this._attImportOpen.dormlog;
    this.refreshDormlogPanelDom();
  },

  setDormlogFilterMode(fMode) {
    this._attImportDormlogFilter = fMode;
    this._attImportShowAll.dormlog = false;
    this.refreshDormlogPanelDom();
  },

  showAllDormlogCards() {
    this._attImportShowAll.dormlog = true;
    this.refreshDormlogPanelDom();
  },

  refreshDormlogPanelDom(focusStudentIdx = -1) {
    const host = document.getElementById('attDormlogPanelHost');
    if (!host) return this.renderAttendanceExcelImportSheet();
    const bodyEl = document.getElementById('attImportScrollBody');
    const savedScroll = bodyEl ? bodyEl.scrollTop : 0;

    host.innerHTML = this.buildDormlogReviewHtml();
    if (window.lucide) lucide.createIcons();
    this.refreshDormlogBadgesDom();

    if (bodyEl) {
      bodyEl.scrollTop = savedScroll;
      requestAnimationFrame(() => {
        const b2 = document.getElementById('attImportScrollBody');
        if (b2) b2.scrollTop = savedScroll;
        if (focusStudentIdx >= 0) {
          const inp = document.getElementById(`dlStuSearch_${focusStudentIdx}`);
          if (inp) {
            try { inp.focus({ preventScroll: true }); } catch (_) { inp.focus(); }
            this.openDormlogStuDropdown(focusStudentIdx, true);
          }
        }
      });
    }
  },

  buildDormlogReviewHtml() {
    const p = this._attImportPlan;
    if (!p || !p.counts.dormlogRows) return '';
    const op = this._attImportOpen;
    const sa = this._attImportShowAll;
    const dlDays = p.dormlogDays || [];
    const dlNotes = p.dormlogStudentNotes || [];
    const notesByDay = new Map();
    dlNotes.forEach((item, idx) => {
      const dk = item.dayKey || `${item.date}_${item.dormId}`;
      if (!notesByDay.has(dk)) notesByDay.set(dk, []);
      notesByDay.get(dk).push({ item, idx });
    });

    const dayMetaList = dlDays.map(dlDay => {
      const children = notesByDay.get(dlDay.key) || [];
      const isDel = Boolean(dlDay.deleted);
      const reviewChildren = !isDel ? children.filter(c => (c.item.confidence !== 'exact' && c.item.confidence !== 'custom') || !c.item.sid) : [];
      const activeChildren = !isDel ? children.filter(c => c.item.include && c.item.sid) : [];
      const dupKeys = new Set();
      const seenPairs = new Set();
      if (!isDel) {
        children.forEach(({ item }) => {
          if (!item.sid) return;
          const pk = `${item.period || 'morning'}__${item.sid}`;
          if (seenPairs.has(pk)) dupKeys.add(pk);
          else seenPairs.add(pk);
        });
      }
      const cardDupCount = !isDel ? Math.max(0, children.filter(c => c.item.sid).length - seenPairs.size) : 0;
      return { dlDay, children, reviewChildren, activeChildren, dupKeys, cardDupCount };
    });

    const st = this.getDormlogStats();
    const reviewCardCnt = dayMetaList.filter(d => d.reviewChildren.length > 0).length;
    const splitCardCnt = st.splitDays;
    const generalOnlyCardCnt = st.generalOnlyDays;
    const deletedCardCnt = st.deletedDays;
    const allCardCnt = dayMetaList.length;
    const fMode = this._attImportDormlogFilter || 'all';

    const visibleCards = dayMetaList.filter(d => {
      if (fMode === 'review') return d.reviewChildren.length > 0;
      if (fMode === 'split') return !d.dlDay.deleted && d.children.length > 0;
      if (fMode === 'general') return !d.dlDay.deleted && d.children.length === 0;
      if (fMode === 'deleted') return Boolean(d.dlDay.deleted);
      return true;
    });
    const cardLimit = sa.dormlog ? visibleCards.length : 25;

    return `
      <div class="rounded-2xl bg-[#F5F2FC] border border-[#CABAEE]">
        <button type="button" onclick="APP.toggleDormlogPanelOpen()" class="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left rounded-t-2xl">
          <div class="min-w-0">
            <span class="font-bold text-[#4A2D82] block truncate">ตรวจสอบบันทึกหอนอน dormlog (${allCardCnt} ก้อน)</span>
            <span class="text-[10px] text-[#5B21B6]/80 block truncate">มีรายการป่วย ${splitCardCnt} · ทั่วไปล้วน ${generalOnlyCardCnt} · ควรตรวจ ${reviewCardCnt}${deletedCardCnt ? ` · ลบทั้งก้อน ${deletedCardCnt}` : ''}</span>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <span id="attDormlogBadge" class="px-2 py-0.5 rounded-full bg-white text-[#4A2D82] font-bold text-[10.5px] tnums">นำเข้า ${st.activeNotesInc}/${st.activeNotesTotal} โน้ต</span>
            <span class="text-[#4A2D82] text-[11px]">${op.dormlog ? '▲' : '▼'}</span>
          </div>
        </button>
        ${op.dormlog ? `
          <div class="px-3 pb-3 pt-2 border-t border-[#CABAEE]/70 space-y-2.5 text-[11px]">
            <div class="flex items-center justify-between gap-1.5 flex-wrap">
              <div class="flex items-center gap-1 flex-wrap">
                <button type="button" onclick="APP.setDormlogFilterMode('review')" class="px-2 py-1 rounded-lg font-bold text-[10.5px] ${fMode==='review'?'bg-amber-600 text-white':'bg-white text-amber-900'}">ควรตรวจ (${reviewCardCnt})</button>
                <button type="button" onclick="APP.setDormlogFilterMode('split')" class="px-2 py-1 rounded-lg font-bold text-[10.5px] ${fMode==='split'?'bg-[#4A2D82] text-white':'bg-white text-[#4A2D82]'}">มีรายคน (${splitCardCnt})</button>
                <button type="button" onclick="APP.setDormlogFilterMode('general')" class="px-2 py-1 rounded-lg font-bold text-[10.5px] ${fMode==='general'?'bg-[#3F8897] text-white':'bg-white text-[#203A3C]'}">ทั่วไปล้วน (${generalOnlyCardCnt})</button>
                ${deletedCardCnt ? `<button type="button" onclick="APP.setDormlogFilterMode('deleted')" class="px-2 py-1 rounded-lg font-bold text-[10.5px] ${fMode==='deleted'?'bg-rose-600 text-white':'bg-white text-rose-700'}">ลบทั้งก้อน (${deletedCardCnt})</button>` : ''}
                <button type="button" onclick="APP.setDormlogFilterMode('all')" class="px-2 py-1 rounded-lg font-bold text-[10.5px] ${fMode==='all'?'bg-[#203A3C] text-white':'bg-white text-ink'}">ทั้งหมด (${allCardCnt})</button>
              </div>
              <div class="flex items-center gap-1 flex-wrap shrink-0">
                ${st.dupCount > 0 ? `<button type="button" onclick="APP.mergeDormlogDuplicates('')" class="px-2 py-1 rounded-lg bg-amber-100 text-amber-950 border border-amber-300 font-bold text-[10px]">ยุบรวมชื่อซ้ำ (${st.dupCount})</button>` : ''}
                <button type="button" onclick="APP.setAllDormlogNotes('all')" class="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-800 font-bold text-[10px]">เลือกที่มีชื่อ</button>
                <button type="button" onclick="APP.setAllDormlogNotes('exact')" class="px-2 py-1 rounded-lg bg-sky-50 text-sky-900 font-bold text-[10px]">เฉพาะตรงเป๊ะ</button>
                <button type="button" onclick="APP.setAllDormlogNotes('none')" class="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 font-bold text-[10px]">ล้างติ๊ก</button>
              </div>
            </div>

            <div class="space-y-3">
              ${visibleCards.slice(0, cardLimit).map(({ dlDay, children, reviewChildren, activeChildren, dupKeys, cardDupCount }) => {
                const dmMeta = getDorm(dlDay.dormId);
                const isDeleted = Boolean(dlDay.deleted);
                const fullOriginalDisplay = dlDay.fullOriginalDisplay || dlDay.entries.map(ent => {
                  const byDisp = ent.byRaw ? this.resolveImportStaffDisplay(ent.byRaw, p) : '';
                  const meta = [ent.timeHHMM ? `${ent.timeHHMM} น.` : '', byDisp].filter(Boolean).join(' · ');
                  return meta ? `[${meta}]\n${ent.note}` : ent.note;
                }).join('\n\n');
                const isLongNote = fullOriginalDisplay.split('\n').length >= 5 || fullOriginalDisplay.length > 200 || children.length >= 3;
                const isPinned = Boolean(dlDay.pinned);

                const cardStatusPill = isDeleted
                  ? `<span class="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 font-bold text-[10px]">ลบทั้งก้อนแล้ว</span>`
                  : reviewChildren.length
                    ? `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-bold text-[10px] tnums">ควรตรวจ ${reviewChildren.length}</span>`
                    : children.length
                      ? `<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[10px] tnums">ป่วย ${activeChildren.length}/${children.length} คน</span>`
                      : `<span class="px-2 py-0.5 rounded-full bg-[#E6F1F4] text-[#203A3C] font-bold text-[10px]">โน้ตทั่วไป</span>`;

                const canRestoreAuto = !isDeleted && children.length === 0 && (dlDay.autoNotesBackup || []).length > 0;

                return `
                  <div class="p-3 rounded-2xl ${isDeleted ? 'bg-rose-50/70 border-rose-200' : 'bg-white border-line/80'} border space-y-2.5 transition">
                    <!-- หัวการ์ดแม่ + ปุ่มลบทั้งก้อน -->
                    <div class="flex items-center justify-between gap-2 flex-wrap">
                      <div class="flex items-center gap-1.5 min-w-0">
                        <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${dmMeta.main};"></span>
                        <b class="text-xs text-ink truncate tnums">${formatThaiDate(dlDay.date)} · หอ${esc(dmMeta.short)}</b>
                        ${cardStatusPill}
                      </div>
                      <div class="flex items-center gap-1.5 shrink-0">
                        ${isDeleted ? `
                          <button type="button" onclick="APP.toggleDormlogDayDeleted('${esc(dlDay.key)}', false)" class="px-2.5 py-1 rounded-lg bg-white border border-rose-200 text-rose-700 font-bold text-[10.5px]">กู้คืนทั้งก้อน</button>
                        ` : `
                          <button type="button" onclick="APP.toggleDormlogDayDeleted('${esc(dlDay.key)}', true)" class="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-[10px]">ลบทั้งก้อน</button>
                        `}
                      </div>
                    </div>

                    ${isDeleted ? `
                      <div class="p-2.5 rounded-xl bg-white/75 text-muted line-through border border-rose-100 text-[11px] whitespace-pre-line leading-relaxed">${esc(fullOriginalDisplay)}</div>
                      <p class="text-[10.5px] text-rose-800 font-semibold px-1">ตัดก้อนนี้ออกจากการนำเข้าทั้งหมด (ไม่ลงทั้งโน้ตทั่วไปและรายการป่วยรายคน)</p>
                    ` : `
                      <!-- เลย์เอาต์ 2 คอลัมน์บนจอใหญ่ / ปักหมุดต้นฉบับค้างด้านบนบนมือถือ -->
                      <div class="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-start">
                        <!-- ฝั่งซ้าย / ด้านบน: ข้อความต้นฉบับเต็ม (ปักหมุดค้างได้ อ่านง่ายไม่ต้องเลื่อนขึ้นลง) -->
                        <div class="md:col-span-5 ${isPinned ? 'sticky top-0 z-20' : 'md:sticky md:top-0'}">
                          <div class="rounded-xl bg-[#F2F7FD] border ${isPinned ? 'border-[#3F8897] shadow-md' : 'border-line/70'} overflow-hidden">
                            <div class="px-2.5 py-1.5 bg-[#E6F1F4]/90 border-b border-line/60 flex items-center justify-between gap-2">
                              <span class="font-bold text-[10.5px] text-[#203A3C]">ข้อความต้นฉบับเต็ม</span>
                              ${isLongNote ? `
                                <button type="button" onclick="APP.toggleDormlogDayPinned('${esc(dlDay.key)}')" class="md:hidden px-2 py-0.5 rounded-md font-bold text-[10px] ${isPinned ? 'bg-[#203A3C] text-white' : 'bg-white text-[#203A3C] border border-line'}">
                                  ${isPinned ? 'ปักหมุดอยู่ ✓' : 'ปักหมุดค้างบนจอ'}
                                </button>
                              ` : ''}
                            </div>
                            <div class="p-2.5 text-[11px] text-ink whitespace-pre-line leading-relaxed ${isPinned ? 'max-h-36 md:max-h-[60vh] overflow-y-auto' : 'md:max-h-[60vh] md:overflow-y-auto'}">${esc(fullOriginalDisplay)}</div>
                          </div>
                        </div>

                        <!-- ฝั่งขวา / ด้านล่าง: แยกจัดการ โน้ตทั่วไป vs รายการป่วยรายคน -->
                        <div class="md:col-span-7 space-y-2.5">
                          <!-- 1) ส่วนโน้ตทั่วไป (dailyNote) -->
                          <div class="p-2.5 rounded-xl bg-[#E6F1F4]/45 border border-[#3F8897]/25 space-y-1.5">
                            <div class="flex items-center justify-between gap-1.5 flex-wrap">
                              <label class="flex items-center gap-1.5 cursor-pointer font-bold text-[#203A3C] text-[11px]">
                                <input type="checkbox" ${dlDay.saveGeneral ? 'checked' : ''} onchange="APP.toggleDormlogDayGeneral('${esc(dlDay.key)}', this.checked)" class="w-4 h-4 accent-[#3F8897]" />
                                <span>โน้ตทั่วไปของหอ (<code>dailyNote</code>)</span>
                              </label>
                              <div class="flex items-center gap-1">
                                <button type="button" onclick="APP.setDormlogDayGeneralPreset('${esc(dlDay.key)}', 'full')" class="px-1.5 py-0.5 rounded bg-white text-[9.5px] font-bold text-[#203A3C] border border-line">ต้นฉบับเต็ม</button>
                                <button type="button" onclick="APP.setDormlogDayGeneralPreset('${esc(dlDay.key)}', 'generic')" class="px-1.5 py-0.5 rounded bg-white text-[9.5px] font-bold text-[#3F8897] border border-line">เฉพาะทั่วไป</button>
                              </div>
                            </div>
                            ${dlDay.saveGeneral ? `
                              <textarea rows="2" oninput="APP.setDormlogDayGeneralText('${esc(dlDay.key)}', this.value)" placeholder="พิมพ์หรือแก้ข้อความโน้ตทั่วไปของหอนอน..." class="w-full bg-white border border-line rounded-lg px-2 py-1.5 text-[11px] text-ink leading-snug outline-none resize-y">${esc(dlDay.generalNoteText || '')}</textarea>
                            ` : `<p class="text-[10px] text-muted">ไม่นำเข้าส่วนโน้ตทั่วไปของก้อนนี้ (ติ๊กด้านบนเพื่อเปิด)</p>`}
                          </div>

                          <!-- 2) ส่วนรายการป่วยรายคน (morningNotes / eveningNotes) -->
                          <div class="space-y-2">
                            <div class="flex items-center justify-between gap-1.5 flex-wrap">
                              <span class="font-bold text-[#4A2D82] text-[11px] tnums">รายการป่วยรายคน (${activeChildren.length}/${children.length})</span>
                              <div class="flex items-center gap-1 flex-wrap">
                                ${cardDupCount > 0 ? `<button type="button" onclick="APP.mergeDormlogDuplicates('${esc(dlDay.key)}')" class="px-2 py-0.5 rounded-lg bg-amber-100 text-amber-950 font-bold text-[10px]">ยุบรวมชื่อซ้ำ (${cardDupCount})</button>` : ''}
                                <button type="button" onclick="APP.addCustomDormlogNote('${esc(dlDay.key)}')" class="px-2 py-0.5 rounded-lg bg-[#E6F1F4] text-[#203A3C] font-bold text-[10px]">+ เพิ่มรายคน</button>
                                ${children.length ? `<button type="button" onclick="APP.clearDormlogDayStudents('${esc(dlDay.key)}')" class="px-2 py-0.5 rounded-lg bg-rose-50 text-rose-700 font-bold text-[10px]">ล้างรายคน</button>` : ''}
                                ${canRestoreAuto ? `<button type="button" onclick="APP.restoreDormlogDaySuggestions('${esc(dlDay.key)}')" class="px-2 py-0.5 rounded-lg bg-[#F5F2FC] text-[#4A2D82] font-bold text-[10px]">กู้ข้อเสนอแนะ (${dlDay.autoNotesBackup.length})</button>` : ''}
                              </div>
                            </div>

                            ${children.length ? children.map(({ item, idx }) => {
                              const on = Boolean(item.include && item.sid);
                              const stObj = item.sid ? (p.studentsByDorm?.[item.dormId] || []).find(s => s.id === item.sid) : null;
                              const selLabel = stObj ? this.getDormlogStudentLabel(stObj) : '';
                              const isDupRow = Boolean(item.sid && dupKeys.has(`${item.period || 'morning'}__${item.sid}`));
                              const badgeStyle = item.confidence === 'exact'
                                ? 'bg-emerald-100 text-emerald-800'
                                : item.confidence === 'custom'
                                  ? 'bg-sky-100 text-sky-900'
                                  : item.confidence === 'unmatched'
                                    ? 'bg-rose-100 text-rose-800'
                                    : 'bg-amber-100 text-amber-900';
                              return `
                                <div id="dlNoteCard_${idx}" style="opacity:${on ? '1' : '0.62'};" class="p-2 rounded-xl bg-[#FAFBFD] border ${isDupRow ? 'border-amber-400 bg-amber-50/30' : 'border-line/80'} space-y-1.5 transition">
                                  <div class="flex items-center justify-between gap-1.5 flex-wrap">
                                    <label class="flex items-center gap-1.5 cursor-pointer min-w-0">
                                      <input id="dlNoteCb_${idx}" type="checkbox" ${on ? 'checked' : ''} onchange="APP.toggleDormlogNoteItem(${idx}, this.checked)" class="w-4 h-4 accent-[#203A3C] shrink-0" />
                                      <span id="dlNoteBadge_${idx}" class="px-1.5 py-0.5 rounded font-bold text-[10px] shrink-0 ${badgeStyle}">${esc(item.badge)}</span>
                                      ${isDupRow ? `<span class="px-1.5 py-0.5 rounded bg-amber-200 text-amber-950 font-bold text-[9.5px] shrink-0">ซ้ำในรอบนี้</span>` : ''}
                                    </label>
                                    <div class="flex items-center gap-1 shrink-0">
                                      <button id="dlPeriodBtn_${idx}" type="button" onclick="APP.setDormlogNotePeriod(${idx}, '${item.period==='morning'?'evening':'morning'}')" class="px-2 py-0.5 rounded-lg font-bold text-[10px] ${item.period==='morning'?'bg-amber-50 text-amber-900 border border-amber-200':'bg-indigo-50 text-indigo-900 border border-indigo-200'}" title="แตะเพื่อสลับช่วงเช้า/เย็น">
                                        ${item.period === 'morning' ? 'เช้า' : 'เย็น'} ⇄
                                      </button>
                                      <button type="button" onclick="APP.moveDormlogItemToGeneral(${idx})" class="px-1.5 py-0.5 rounded-lg bg-[#E6F1F4] text-[#203A3C] font-bold text-[9.5px]" title="ย้ายข้อความนี้ไปไว้ในโน้ตทั่วไป">→ ทั่วไป</button>
                                      <button type="button" onclick="APP.removeDormlogNoteItem(${idx})" class="w-6 h-6 rounded-lg bg-rose-50 text-rose-600 font-bold text-xs flex items-center justify-center" title="ลบรายการป่วยรายคนนี้">×</button>
                                    </div>
                                  </div>

                                  <!-- ช่องค้นหาและเลือกชื่อนักเรียนแบบพิมพ์เสิร์ชได้ -->
                                  <div class="relative">
                                    <div class="flex items-center gap-1.5 bg-[#F2F7FD] rounded-lg px-2 border border-transparent focus-within:border-[#3F8897] focus-within:bg-white transition">
                                      <i data-lucide="search" class="w-3.5 h-3.5 text-muted shrink-0"></i>
                                      <input
                                        id="dlStuSearch_${idx}"
                                        type="text"
                                        value="${esc(selLabel)}"
                                        placeholder="พิมพ์ค้นหาชื่อเล่น / ชื่อจริง / ห้องในหอ${esc(dmMeta.short)}..."
                                        autocomplete="off"
                                        onfocus="APP.openDormlogStuDropdown(${idx}, true)"
                                        oninput="APP.filterDormlogStuDropdown(${idx}, this.value)"
                                        onblur="setTimeout(()=>APP.closeDormlogStuDropdown(${idx}), 180)"
                                        class="w-full h-8 bg-transparent text-xs font-semibold text-ink outline-none"
                                      />
                                      <button id="dlStuClear_${idx}" type="button" onmousedown="event.preventDefault()" onclick="APP.clearDormlogStuSelection(${idx})" class="${item.sid ? '' : 'hidden'} text-muted hover:text-rose-600 font-bold text-sm px-1 shrink-0" title="ล้างชื่อเพื่อค้นหาใหม่">×</button>
                                    </div>
                                    <div id="dlStuList_${idx}" class="hidden mt-1 max-h-44 overflow-y-auto rounded-xl bg-white border border-line shadow-lg divide-y divide-line/50"></div>
                                  </div>

                                  <input type="text" value="${esc(item.noteText)}" oninput="APP.setDormlogNoteText(${idx}, this.value)" placeholder="ระบุอาการหรือการดูแลของนักเรียนคนนี้..." class="w-full h-8 bg-white border border-line rounded-lg px-2 text-xs text-ink outline-none" />
                                </div>
                              `;
                            }).join('') : '<p class="text-[10.5px] text-muted px-1 py-1">ไม่มีรายการป่วยรายคนในก้อนนี้ (กด "+ เพิ่มรายคน" เพื่อกำหนดเองได้)</p>'}
                          </div>
                        </div>
                      </div>
                    `}
                  </div>
                `;
              }).join('') || '<p class="text-center text-muted py-3 bg-white rounded-xl">ไม่มีรายการในตัวกรองนี้</p>'}
              ${visibleCards.length > cardLimit ? `
                <button type="button" onclick="APP.showAllDormlogCards()" class="w-full py-2 rounded-xl bg-white text-[#4A2D82] font-bold text-[11px]">แสดงทั้งหมดอีก ${visibleCards.length - cardLimit} ก้อน</button>
              ` : ''}
            </div>
          </div>
        ` : ''}
      </div>
    `;
  },

  async handleAttendanceExcelFile(file) {
    if (!file) return;
    if (!window.XLSX) return this.toast('กำลังโหลดไลบรารีอ่านไฟล์ Excel กรุณาลองอีกครั้งค่ะ', 'error');

    this.showLoadingOverlay('กำลังอ่านและตรวจสอบไฟล์ Excel', 'กำลังเทียบข้อมูลนักเรียน อีเมลครู และตรวจความผิดปกติทั้ง 4 แท็บ...');
    this.syncBusy = true; this.render();

    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array', cellDates: false });
      const sheetNames = wb.SheetNames || [];
      const readRows = (name) => {
        if (!wb.Sheets[name]) return [];
        return XLSX.utils.sheet_to_json(wb.Sheets[name], { defval: '' });
      };

      const dailyRows = readRows('เช็คชื่อรายวัน');
      const confirmRows = readRows('ยืนยันแต่ละขั้น');
      const gateRows = readRows('ป้อมยาม');
      const pickupRows = readRows('ผู้มารับ');
      const dormlogSheetName = sheetNames.find(n => String(n || '').trim().toLowerCase() === 'dormlog') || '';
      const dormlogMatrix = dormlogSheetName ? XLSX.utils.sheet_to_json(wb.Sheets[dormlogSheetName], { header: 1, defval: '' }) : [];

      if (!dailyRows.length && !confirmRows.length && !gateRows.length && !pickupRows.length && !dormlogMatrix.length) {
        throw new Error('ไม่พบแท็บที่รองรับ (เช็คชื่อรายวัน / ยืนยันแต่ละขั้น / ป้อมยาม / ผู้มารับ / dormlog)');
      }

      // โหลดรายชื่อนักเรียนปัจจุบันครบทั้ง 8 ถัง (6 หอ + ไป-กลับ + เรียนตามบ้าน) เพื่อเช็กการจับคู่รหัส
      const syncVer = this.syncMeta?.lastStudentSyncIso || '';
      const studentById = new Map();
      const studentsByDorm = {};
      for (const bKey of [...DORMS.map(d => d.id), 'day', 'homeschool']) {
        try {
          const bDoc = await FB.getStudentsBucketCached(bKey, syncVer);
          const items = Object.values(bDoc?.items || {}).filter(s => s && s.active !== false);
          studentsByDorm[bKey] = items;
          items.forEach(st => {
            studentById.set(String(st.id).trim(), { ...st, _bucket: bKey });
          });
        } catch (_) {
          studentsByDorm[bKey] = [];
        }
      }

      const staffByEmail = new Map();
      (this.staffList || []).forEach(u => {
        if (u?.id) staffByEmail.set(String(u.id).trim().toLowerCase(), u);
      });

      const unmatchedStuMap = new Map();
      const homeschoolMatchedMap = new Map();
      const unmatchedEmailMap = new Map();
      const trackStudent = (sid, name, dormRaw, shName) => {
        if (!sid) return;
        const foundStu = studentById.get(sid);
        if (!foundStu) {
          const cur = unmatchedStuMap.get(sid) || { sid, name: name || '-', dormRaw: dormRaw || '-', sheets: new Set(), count: 0 };
          cur.sheets.add(shName);
          cur.count++;
          unmatchedStuMap.set(sid, cur);
        } else if (foundStu._bucket === 'homeschool') {
          const cur = homeschoolMatchedMap.get(sid) || {
            sid,
            name: foundStu.nickname ? `${foundStu.nickname} · ${foundStu.fullNameNoTitle || foundStu.fullName || name || '-'}` : (name || '-'),
            className: foundStu.className || '',
            dormRaw: dormRaw || '-',
            sheets: new Set(),
            count: 0
          };
          cur.sheets.add(shName);
          cur.count++;
          homeschoolMatchedMap.set(sid, cur);
        }
      };
      const trackEmail = (rawEmail, shName) => {
        const em = String(rawEmail || '').trim();
        if (!em) return;
        const low = em.toLowerCase();
        if (!staffByEmail.has(low)) {
          const cur = unmatchedEmailMap.get(low) || { email: em, low, sheets: new Set(), count: 0 };
          cur.sheets.add(shName);
          cur.count++;
          unmatchedEmailMap.set(low, cur);
        }
      };

      const cfg = this.getCfg();
      const feverTh = Number(cfg.feverThreshold) || 37.5;
      const lateCut = cfg.lateTime || '08:00';

      const anomGate = [];
      const anomTemp = [];
      const anomConflict = [];
      const anomPair = [];

      // โครงสร้างรวมข้อมูลที่พร้อมเขียนลงฐานข้อมูล
      const dormDaysMap = new Map(); // key = `${date}_${dormId}`
      const dutyDaysMap = new Map(); // key = date -> { morning: {}, evening: {} }
      const gateDaysMap = new Map(); // key = date -> { records: {} }
      const dailyDateSidSet = new Set(); // ใช้เช็กรหัสซ้อนวันเดียวกันระหว่างหอนอนกับป้อมยาม
      const allDatesSet = new Set();

      const ensureDormDay = (date, dormId) => {
        const k = `${date}_${dormId}`;
        if (!dormDaysMap.has(k)) {
          dormDaysMap.set(k, {
            date, dormId,
            statuses: {},
            rawStatuses: {},
            blankZeroSids: new Set(),
            morningTemps: {},
            eveningTemps: {},
            morningMoods: {},
            inOutByKey: new Map(),
            stepChecks: {},
            confirmedMorning: false,
            confirmedAt: '',
            confirmedMorningByRaw: '',
            confirmedEvening: false,
            confirmedEveningAt: '',
            confirmedEveningByRaw: '',
            rowCount: 0
          });
        }
        return dormDaysMap.get(k);
      };

      // 1) แปลงแท็บ "เช็คชื่อรายวัน"
      dailyRows.forEach(r => {
        const date = this.parseExcelDateISO(r['วันที่']);
        const dormRaw = String(r['เรือนนอน'] || '').trim();
        const dormId = this.parseExcelDormId(dormRaw);
        const sid = String(r['รหัส'] ?? '').trim();
        const name = String(r['ชื่อ'] || '').trim();
        if (!date || !dormId || !sid) return;

        allDatesSet.add(date);
        dailyDateSidSet.add(`${date}__${sid}`);
        trackStudent(sid, name, dormRaw, 'เช็คชื่อรายวัน');

        const recByRaw = String(r['ผู้บันทึก'] || '').trim();
        trackEmail(recByRaw, 'เช็คชื่อรายวัน');

        const bucket = ensureDormDay(date, dormId);
        bucket.rowCount++;

        const sMorningOut = String(r['ส่งเช้า'] || '').trim() === '✓';
        const sMorningIn = String(r['รับเช้า'] || '').trim() === '✓';
        const sEveningOut = String(r['ส่งเย็น'] || '').trim() === '✓';
        const sEveningIn = String(r['รับเย็น'] || '').trim() === '✓';
        const mInOut = String(r['เช้า: กลับบ้าน/เพิ่งมา'] || '').trim();
        const eInOut = String(r['เย็น: กลับบ้าน/เพิ่งมา'] || '').trim();
        const rawStatus = String(r['สถานะ'] || '').trim();
        const recTime = this.parseExcelTimeHHMM(r['เวลาบันทึก']) || '';

        const rawStatusCode = rawStatus === 'กลับบ้าน' ? 'AT_HOME' : 'IN_SCHOOL';
        let eventStatusCode = rawStatusCode;
        let conflictReason = '';
        if (eInOut === 'กลับบ้าน') {
          eventStatusCode = 'AT_HOME';
          if (rawStatus !== 'กลับบ้าน') conflictReason = 'เย็นระบุ "กลับบ้าน" แต่ช่องสถานะเป็น "มาเรียน"';
        } else if (eInOut === 'เพิ่งมา') {
          eventStatusCode = 'IN_SCHOOL';
          if (rawStatus === 'กลับบ้าน') conflictReason = 'เย็นระบุ "เพิ่งมา" แต่ช่องสถานะเป็น "กลับบ้าน"';
        } else if (mInOut === 'กลับบ้าน') {
          eventStatusCode = 'AT_HOME';
          if (rawStatus !== 'กลับบ้าน') conflictReason = 'เช้าระบุ "กลับบ้าน" แต่ช่องสถานะเป็น "มาเรียน"';
        }

        const rowKey = `${date}__${dormId}__${sid}`;
        if (conflictReason) {
          anomConflict.push({
            id: `cf_${rowKey}`,
            rowKey,
            date, dormId, sid, name,
            reason: conflictReason,
            rawStatusCode,
            eventStatusCode,
            include: true
          });
        }

        const pairReasons = [];
        if (sMorningOut !== sMorningIn && !mInOut) {
          pairReasons.push(`เช้าไม่ครบคู่ (ส่ง:${sMorningOut ? '✓' : '—'} รับ:${sMorningIn ? '✓' : '—'})`);
        }
        if (sEveningOut !== sEveningIn && !eInOut) {
          pairReasons.push(`เย็นไม่ครบคู่ (ส่ง:${sEveningOut ? '✓' : '—'} รับ:${sEveningIn ? '✓' : '—'})`);
        }
        if (pairReasons.length) {
          anomPair.push({
            id: `pr_${rowKey}`,
            rowKey,
            date, dormId, sid, name,
            reason: pairReasons.join(' · '),
            include: true
          });
        }

        bucket.statuses[sid] = eventStatusCode;
        bucket.rawStatuses[sid] = rawStatusCode;
        bucket.stepChecks[sid] = {
          sendMorning: sMorningOut,
          recvMorning: sMorningIn,
          sendEvening: sEveningOut,
          recvEvening: sEveningIn,
          recordedByRaw: recByRaw,
          recordedAt: recTime
        };

        const parseTemp = (val, label, periodKey) => {
          if (val === '' || val === null || val === undefined) return '';
          const n = parseFloat(String(val).trim());
          if (isNaN(n)) return '';
          const tStr = n.toFixed(1);
          let tReason = '';
          if (n < 35.0) tReason = `อุณหภูมิ${label}ต่ำกว่า 35.0°C (${tStr}°C)`;
          else if (n >= 39.5) tReason = `อุณหภูมิ${label}สูงมาก (${tStr}°C)`;
          else if (n >= feverTh) tReason = `มีไข้${label} (${tStr}°C)`;
          if (tReason) {
            anomTemp.push({
              id: `tp_${rowKey}_${periodKey}`,
              tempKey: `${rowKey}__${periodKey}`,
              periodKey,
              date, dormId, sid, name,
              reason: tReason,
              include: true
            });
          }
          return tStr;
        };
        const mTemp = parseTemp(r['อุณหภูมิเช้า'], 'เช้า', 'morning');
        const eTemp = parseTemp(r['อุณหภูมิเย็น'], 'เย็น', 'evening');
        if (mTemp) bucket.morningTemps[sid] = mTemp;
        if (eTemp) bucket.eveningTemps[sid] = eTemp;

        const hasAnyCheck = sMorningOut || sMorningIn || sEveningOut || sEveningIn;
        const hasAnyTemp = Boolean(mTemp || eTemp);
        if (rawStatusCode !== 'AT_HOME' && !hasAnyCheck && !hasAnyTemp && mInOut !== 'เพิ่งมา' && eInOut !== 'เพิ่งมา') {
          bucket.blankZeroSids.add(sid);
        }

        const mood = this.normalizeImportMood(r['อารมณ์']);
        if (mood) bucket.morningMoods[sid] = mood;

        const stMeta = studentById.get(sid);
        const nick = stMeta?.nickname || name;
        const cls = stMeta?.className || '';
        const addInOut = (periodKey, valStr) => {
          if (valStr !== 'กลับบ้าน' && valStr !== 'เพิ่งมา') return;
          const action = valStr === 'เพิ่งมา' ? 'IN' : 'OUT';
          const logId = `imp_${date}_${sid}_${periodKey}_${action}`;
          const defTime = periodKey === 'morning' ? '07:45' : '16:30';
          bucket.inOutByKey.set(logId, {
            id: logId,
            time: defTime,
            recordedAt: recTime || defTime,
            studentId: sid,
            nickname: nick,
            className: cls,
            action,
            reason: action === 'IN' ? 'รับกลับเข้าหอนอน (นำเข้าจากไฟล์)' : 'ส่งกลับบ้าน (นำเข้าจากไฟล์)',
            recordedByRaw: recByRaw,
            pickupRelation: '',
            pickupName: '',
            afterEveningLock: false
          });
        };
        addInOut('morning', mInOut);
        addInOut('evening', eInOut);
      });

      // 2) แปลงแท็บ "ยืนยันแต่ละขั้น" (ส่งเช้า/รับเย็น -> หอ · รับเช้า/ส่งเย็น -> ครูเวร)
      confirmRows.forEach(r => {
        const date = this.parseExcelDateISO(r['วันที่']);
        const dormRaw = String(r['เรือนนอน'] || '').trim();
        const dormId = this.parseExcelDormId(dormRaw);
        const step = String(r['ขั้น'] || '').trim();
        const byRaw = String(r['ผู้ยืนยัน'] || '').trim();
        const hhmm = this.parseExcelTimeHHMM(r['เวลา']) || '';
        if (!date || !dormId || !step) return;

        allDatesSet.add(date);
        trackEmail(byRaw, 'ยืนยันแต่ละขั้น');

        if (step === 'ส่งเช้า' || step === 'รับเย็น') {
          const bucket = ensureDormDay(date, dormId);
          if (step === 'ส่งเช้า') {
            bucket.confirmedMorning = true;
            bucket.confirmedAt = hhmm || bucket.confirmedAt || '07:45';
            bucket.confirmedMorningByRaw = byRaw;
          } else {
            bucket.confirmedEvening = true;
            bucket.confirmedEveningAt = hhmm || bucket.confirmedEveningAt || '18:00';
            bucket.confirmedEveningByRaw = byRaw;
          }
        } else if (step === 'รับเช้า' || step === 'ส่งเย็น') {
          if (!dutyDaysMap.has(date)) dutyDaysMap.set(date, { date, morning: {}, evening: {} });
          const dObj = dutyDaysMap.get(date);
          const pKey = step === 'รับเช้า' ? 'morning' : 'evening';
          dObj[pKey][dormId] = {
            done: true,
            time: hhmm || (pKey === 'morning' ? '08:00' : '16:30'),
            actorRaw: byRaw
          };
        }
      });

      // 3) แปลงแท็บ "ผู้มารับ" ผนวกเข้า inOutLogs ของหอนอน
      pickupRows.forEach(r => {
        const date = this.parseExcelDateISO(r['วันที่']);
        const dormRaw = String(r['เรือนนอน'] || '').trim();
        const dormId = this.parseExcelDormId(dormRaw);
        const sid = String(r['รหัส'] ?? '').trim();
        const name = String(r['ชื่อ'] || '').trim();
        const periodThai = String(r['ช่วง'] || '').trim();
        const pickupRel = String(r['ผู้มารับ'] || '').trim();
        const pickupName = String(r['ชื่อผู้มารับ'] || '').trim();
        const byRaw = String(r['ผู้บันทึก'] || '').trim();
        if (!date || !dormId || !sid) return;

        allDatesSet.add(date);
        trackStudent(sid, name, dormRaw, 'ผู้มารับ');
        trackEmail(byRaw, 'ผู้มารับ');

        const bucket = ensureDormDay(date, dormId);
        const pKey = periodThai === 'เย็น' ? 'evening' : 'morning';
        const logId = `imp_${date}_${sid}_${pKey}_OUT`;
        const existing = bucket.inOutByKey.get(logId);
        if (existing) {
          existing.pickupRelation = pickupRel;
          existing.pickupName = pickupName;
          if (byRaw && !existing.recordedByRaw) existing.recordedByRaw = byRaw;
        } else {
          const stMeta = studentById.get(sid);
          const defTime = pKey === 'morning' ? '07:45' : '16:30';
          bucket.inOutByKey.set(logId, {
            id: logId,
            time: defTime,
            recordedAt: defTime,
            studentId: sid,
            nickname: stMeta?.nickname || name,
            className: stMeta?.className || '',
            action: 'OUT',
            reason: 'ส่งกลับบ้าน (นำเข้าจากแท็บผู้มารับ)',
            recordedByRaw: byRaw,
            pickupRelation: pickupRel,
            pickupName,
            afterEveningLock: false
          });
        }
      });

      // 4) แปลงแท็บ "ป้อมยาม" -> dailyGate/{date}
      gateRows.forEach(r => {
        const date = this.parseExcelDateISO(r['วันที่']);
        const dormRaw = String(r['เรือนนอน'] || '').trim();
        const sid = String(r['รหัส'] ?? '').trim();
        const name = String(r['ชื่อ'] || '').trim();
        const arrT = this.parseExcelTimeHHMM(r['มาถึง']);
        const depT = this.parseExcelTimeHHMM(r['ออก']);
        const byRaw = String(r['ผู้บันทึก'] || '').trim();
        if (!date || !sid) return;

        allDatesSet.add(date);
        trackStudent(sid, name, dormRaw, 'ป้อมยาม');
        trackEmail(byRaw, 'ป้อมยาม');

        const gateKey = `${date}__${sid}`;
        const gateIssues = [];
        if (arrT && depT && arrT === depT) gateIssues.push(`เวลาเข้าเท่ากับเวลาออก (${arrT} น.)`);
        if (arrT && depT && depT < arrT) gateIssues.push(`เวลาออก (${depT}) ก่อนเวลาเข้า (${arrT})`);
        if (arrT && arrT > '11:00') gateIssues.push(`เวลาเข้าหลัง 11:00 น. (${arrT} น.)`);
        if (!arrT && depT) gateIssues.push(`มีเฉพาะเวลาออก (${depT} น.) ไม่มีเวลาเข้า`);
        if (dailyDateSidSet.has(gateKey)) gateIssues.push('รหัสซ้อนกับแท็บเช็คชื่อหอนอนในวันเดียวกัน');
        if (gateIssues.length) {
          anomGate.push({
            id: `gt_${gateKey}`,
            gateKey,
            date, dormRaw, sid, name,
            reason: gateIssues.join(' · '),
            include: true
          });
        }

        if (!gateDaysMap.has(date)) gateDaysMap.set(date, { date, records: {} });
        const isLate = Boolean(arrT && arrT > lateCut);
        const status = depT ? 'DEPARTED' : arrT ? (isLate ? 'LATE' : 'ARRIVED') : '';
        gateDaysMap.get(date).records[sid] = {
          status,
          arrivedAt: arrT,
          departedAt: depT,
          isLate,
          actorRaw: byRaw,
          note: ''
        };
      });

      // 5) แปลงแท็บ "dormlog" (คอลัมน์ A: dormlog/YYYY-MM-DD/dormId · คอลัมน์ B: JSON {at, by, note, shift})
      const dormlogDaysMap = new Map();
      const dormlogStudentNotes = [];
      dormlogMatrix.forEach(row => {
        if (!Array.isArray(row) || row.length < 2) return;
        const colA = String(row[0] || '').trim();
        const colB = String(row[1] || '').trim();
        if (!colA && !colB) return;

        let date = '';
        let dormId = '';
        const mPath = colA.match(/dormlog[\/\\](\d{4}-\d{1,2}-\d{1,2})[\/\\]([a-zA-Z0-9ก-๛_\-\s]+)/i);
        if (mPath) {
          date = this.parseExcelDateISO(mPath[1]);
          dormId = this.parseExcelDormId(mPath[2]);
        } else {
          const dTry = this.parseExcelDateISO(colA);
          const dmTry = this.parseExcelDormId(colB);
          if (dTry && dmTry && row[2]) {
            date = dTry;
            dormId = dmTry;
          }
        }
        if (!dormId) return;

        const jsonCell = mPath ? colB : String(row[2] || '').trim();
        if (!jsonCell) return;

        let parsedObj = null;
        if (jsonCell.startsWith('{')) {
          try { parsedObj = JSON.parse(jsonCell); } catch (_) { parsedObj = null; }
        }
        const noteText = parsedObj ? String(parsedObj.note || '').trim() : jsonCell;
        if (!noteText) return;

        const byRaw = parsedObj ? String(parsedObj.by || '').trim() : '';
        const atMs = parsedObj && parsedObj.at ? Number(parsedObj.at) : 0;
        const bkk = this.parseUnixMsToBangkok(atMs);
        if (!date) date = bkk.dateISO;
        if (!date) return;

        allDatesSet.add(date);
        if (byRaw) trackEmail(byRaw, 'dormlog');

        const dk = `${date}_${dormId}`;
        if (!dormlogDaysMap.has(dk)) {
          dormlogDaysMap.set(dk, { key: dk, date, dormId, entries: [], autoNotesBackup: [] });
        }
        dormlogDaysMap.get(dk).entries.push({
          at: atMs,
          timeHHMM: bkk.timeHHMM || '',
          byRaw,
          note: noteText
        });
      });

      const dormlogDaysList = Array.from(dormlogDaysMap.values()).sort((a, b) => a.date.localeCompare(b.date) || a.dormId.localeCompare(b.dormId));
      dormlogDaysList.forEach(dlDay => {
        dlDay.entries.sort((a, b) => (a.at || 0) - (b.at || 0));
        const dStudents = studentsByDorm[dlDay.dormId] || [];
        const rawDayExtracted = [];
        const allGenericLines = [];
        dlDay.entries.forEach(ent => {
          const ext = this.extractDormlogStudentNotes({
            date: dlDay.date,
            dormId: dlDay.dormId,
            note: ent.note,
            timeHHMM: ent.timeHHMM,
            byRaw: ent.byRaw,
            dormStudents: dStudents
          });
          const notesArr = Array.isArray(ext) ? ext : (ext?.notes || []);
          const genArr = Array.isArray(ext?.genericLines) ? ext.genericLines : [];
          notesArr.forEach(x => rawDayExtracted.push(x));
          genArr.forEach(g => allGenericLines.push(g));
        });

        // ยุบรวมชื่อซ้ำข้าม entry ในวัน+หอเดียวกันด้วย
        const dedupDay = this.deduplicateDormlogNotesList(rawDayExtracted).list;
        dedupDay.forEach(x => dormlogStudentNotes.push(x));

        const fullOriginalDisplay = dlDay.entries.map(ent => {
          const byDisp = ent.byRaw ? this.resolveImportStaffDisplay(ent.byRaw, null) : '';
          const meta = [ent.timeHHMM ? `${ent.timeHHMM} น.` : '', byDisp].filter(Boolean).join(' · ');
          return meta ? `[${meta}]\n${ent.note}` : ent.note;
        }).join('\n\n');

        dlDay.autoNotesBackup = dedupDay.map(x => JSON.parse(JSON.stringify(x)));
        dlDay.fullOriginalDisplay = fullOriginalDisplay;
        dlDay.genericOnlyText = allGenericLines.join('\n').trim();
        dlDay.generalNoteText = fullOriginalDisplay;
        dlDay.saveGeneral = true;
        dlDay.deleted = false;
        dlDay.pinned = fullOriginalDisplay.split('\n').length >= 5 || fullOriginalDisplay.length > 200 || dedupDay.length >= 3;
      });

      const sortedDates = Array.from(allDatesSet).sort();
      let blankZeroCount = 0;
      let missingDormSlotCount = 0;
      dormDaysMap.forEach(b => {
        blankZeroCount += (b.blankZeroSids ? b.blankZeroSids.size : 0);
        if (b.rowCount > 0) {
          const dList = studentsByDorm[b.dormId] || [];
          dList.forEach(st => {
            if (!Object.prototype.hasOwnProperty.call(b.statuses || {}, st.id)) {
              missingDormSlotCount++;
            }
          });
        }
      });

      this._attImportPlan = {
        fileName: file.name,
        sheetNames,
        minDate: sortedDates[0] || '-',
        maxDate: sortedDates[sortedDates.length - 1] || '-',
        totalDates: sortedDates.length,
        counts: {
          dailyRows: dailyRows.length,
          dormDays: dormDaysMap.size,
          confirmRows: confirmRows.length,
          dutyDays: dutyDaysMap.size,
          gateRows: gateRows.length,
          gateDays: gateDaysMap.size,
          pickupRows: pickupRows.length,
          dormlogRows: dormlogDaysList.length,
          dormlogNotesCount: dormlogStudentNotes.length,
          blankZeroCount,
          missingDormSlotCount
        },
        dormDays: Array.from(dormDaysMap.values()).sort((a, b) => a.date.localeCompare(b.date) || a.dormId.localeCompare(b.dormId)),
        dutyDays: Array.from(dutyDaysMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
        gateDays: Array.from(gateDaysMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
        dormlogDays: dormlogDaysList,
        dormlogStudentNotes,
        studentsByDorm,
        studentById,
        unmatchedStudents: Array.from(unmatchedStuMap.values()).map(x => ({ ...x, sheets: Array.from(x.sheets) })),
        homeschoolStudents: Array.from(homeschoolMatchedMap.values()).map(x => ({ ...x, sheets: Array.from(x.sheets) })),
        unmatchedEmails: Array.from(unmatchedEmailMap.values()).map(x => ({ ...x, sheets: Array.from(x.sheets) })),
        emailOverrides: {},
        anomalies: {
          gate: anomGate,
          temp: anomTemp,
          conflict: anomConflict,
          pair: anomPair
        },
        opts: {
          importDaily: dailyRows.length > 0,
          importConfirm: confirmRows.length > 0,
          importGate: gateRows.length > 0,
          importPickup: pickupRows.length > 0,
          importDormlogDaily: dormlogDaysList.length > 0,
          importDormlogStudent: dormlogStudentNotes.length > 0,
          mergeMode: 'safe', // 'safe' | 'overwrite'
          conflictRule: 'status', // 'status' (คงตามช่องสถานะเดิม) | 'event' (ปรับตามช่องกลับบ้าน/เพิ่งมา)
          missingAsAtHome: true,
          blankAsAtHome: true,
          updateRollup: true,
          updateCurrentStatus: false
        }
      };
      const dlNeedsReview = dormlogStudentNotes.some(x => x.confidence !== 'exact');
      this._attImportOpen = { stu: false, hs: false, email: unmatchedEmailMap.size > 0, dormlog: dormlogDaysList.length > 0, gate: false, temp: false, conflict: false, pair: false };
      this._attImportShowAll = { dormlog: false, gate: false, temp: false, conflict: false, pair: false };
      this._attImportDormlogFilter = dlNeedsReview ? 'review' : (dormlogStudentNotes.length > 0 ? 'split' : 'all');
      this.renderAttendanceExcelImportSheet();
    } catch (err) {
      this.toast(`อ่านไฟล์ Excel ไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.syncBusy = false;
      this.hideLoadingOverlay();
      this.render();
    }
  },

  renderAttendanceExcelImportSheet() {
    const p = this._attImportPlan;
    if (!p) return;
    const prevScroll = document.getElementById('attImportScrollBody')?.scrollTop || 0;
    const o = p.opts;
    const op = this._attImportOpen;
    const sa = this._attImportShowAll;
    const allGroups = ['gate', 'temp', 'conflict', 'pair'];
    const totalAnom = allGroups.reduce((acc, k) => acc + (p.anomalies[k]?.length || 0), 0);
    const totalExcluded = allGroups.reduce((acc, k) => acc + (p.anomalies[k] || []).filter(x => x.include === false).length, 0);
    const staffOpts = (this.staffList || []).filter(u => u.name).map(u => u.name).sort((a, b) => a.localeCompare(b, 'th'));

    const renderAnomGroup = (key, title, helperNote, list, badgeCls, extraHeaderHtml = '') => {
      if (!list.length) return '';
      const isOpen = Boolean(op[key]);
      const incCnt = list.filter(x => x.include !== false).length;
      const limit = sa[key] ? list.length : 50;
      return `
        <div class="rounded-2xl bg-white border border-line/70 overflow-hidden">
          <button type="button" onclick="APP._attImportOpen['${key}']=!APP._attImportOpen['${key}'];APP.renderAttendanceExcelImportSheet();" class="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left">
            <div class="min-w-0">
              <span class="font-bold text-ink block truncate">${title}</span>
              ${helperNote ? `<span class="text-[10px] text-muted block truncate">${helperNote}</span>` : ''}
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <span id="attAnomBadge_${key}" class="px-2 py-0.5 rounded-full font-bold text-[10.5px] tnums ${badgeCls}">นำเข้า ${incCnt}/${list.length}</span>
              <span class="text-muted text-[11px]">${isOpen ? '▲' : '▼'}</span>
            </div>
          </button>
          ${isOpen ? `
            <div class="px-3 pb-2.5 pt-2 border-t border-line/50 space-y-2 text-[11px]">
              <div class="flex items-center justify-between gap-1.5">
                <span class="text-[10.5px] text-muted">ติ๊ก ✓ = นำเข้า · เอาออก = ข้าม</span>
                <div class="flex items-center gap-1.5 shrink-0">
                  <button type="button" onclick="APP.setAllAttAnomGroup('${key}', true)" class="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-800 font-bold text-[10.5px]">นำเข้าทั้งหมด</button>
                  <button type="button" onclick="APP.setAllAttAnomGroup('${key}', false)" class="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 font-bold text-[10.5px]">ไม่นำเข้าทั้งหมด</button>
                </div>
              </div>
              ${extraHeaderHtml}
              <div class="max-h-52 overflow-y-auto space-y-1.5 pr-0.5">
                ${list.slice(0, limit).map((item, idx) => {
                  const on = item.include !== false;
                  return `
                    <label id="attAnomCard_${key}_${idx}" style="opacity:${on ? '1' : '0.52'};" class="p-2 rounded-xl bg-[#F2F7FD] flex items-start gap-2 cursor-pointer transition">
                      <input id="attAnomCb_${key}_${idx}" type="checkbox" ${on ? 'checked' : ''} onchange="APP.toggleAttAnomItem('${key}', ${idx}, this.checked)" class="w-4 h-4 mt-0.5 accent-[#203A3C] shrink-0" />
                      <div class="min-w-0 flex-1 space-y-0.5">
                        <div class="flex items-center justify-between gap-2">
                          <b class="text-ink truncate">${esc(item.sid)} · ${esc(item.name || '-')}</b>
                          <div class="flex items-center gap-1 shrink-0">
                            <span id="attAnomSkip_${key}_${idx}" class="${on ? 'hidden' : ''} px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 font-bold text-[9.5px]">ข้าม</span>
                            <span class="text-muted tnums">${formatThaiDate(item.date)}</span>
                          </div>
                        </div>
                        <p class="text-amber-900 leading-snug">${esc(item.reason)}</p>
                      </div>
                    </label>
                  `;
                }).join('')}
                ${list.length > limit ? `
                  <button type="button" onclick="APP._attImportShowAll['${key}']=true;APP.renderAttendanceExcelImportSheet();" class="w-full py-1.5 rounded-xl bg-[#EBF1F6] text-[#203A3C] font-bold text-[11px]">แสดงทั้งหมดอีก ${list.length - limit} รายการ</button>
                ` : ''}
              </div>
            </div>
          ` : ''}
        </div>
      `;
    };

    const conflictRuleBox = `
      <div class="p-2 rounded-xl bg-sky-50/80 border border-sky-200/70 space-y-1.5">
        <p class="text-[10.5px] font-bold text-sky-950">สำหรับแถวที่ติ๊กนำเข้า ให้ยึดสถานะตามช่องไหน?</p>
        <div class="grid grid-cols-2 gap-1.5">
          <button type="button" onclick="APP._attImportPlan.opts.conflictRule='status';APP.renderAttendanceExcelImportSheet();" class="py-1.5 px-2 rounded-lg text-[10.5px] font-bold border transition ${o.conflictRule==='status'?'bg-[#203A3C] text-white border-transparent':'bg-white text-ink border-line'}">ตามช่อง "สถานะ" เดิม (แนะนำ)</button>
          <button type="button" onclick="APP._attImportPlan.opts.conflictRule='event';APP.renderAttendanceExcelImportSheet();" class="py-1.5 px-2 rounded-lg text-[10.5px] font-bold border transition ${o.conflictRule==='event'?'bg-[#203A3C] text-white border-transparent':'bg-white text-ink border-line'}">ปรับตามช่อง กลับบ้าน/เพิ่งมา</button>
        </div>
      </div>
    `;

    this.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="plp-t-section text-ink truncate">ตรวจสอบก่อนนำเข้าไฟล์เช็คชื่อ (.xlsx)</h3>
          <p class="text-xs text-muted truncate tnums">${esc(p.fileName)} · ${formatThaiDate(p.minDate)} – ${formatThaiDate(p.maxDate)} (${p.totalDates} วัน)</p>
        </div>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>

      <div id="attImportScrollBody" class="p-4 space-y-3.5 overflow-y-auto flex-1 text-xs">
        <!-- สรุปแท็บที่พบ -->
        <div class="grid grid-cols-4 gap-1.5 text-center tnums">
          <div class="p-2.5 rounded-2xl bg-[#F2F7FD]"><b class="text-base text-[#203A3C]">${p.counts.dailyRows}</b><p class="text-[10px] text-muted">เช็คชื่อรายวัน</p></div>
          <div class="p-2.5 rounded-2xl bg-[#F2F7FD]"><b class="text-base text-[#3F8897]">${p.counts.confirmRows}</b><p class="text-[10px] text-muted">ยืนยัน 4 ขั้น</p></div>
          <div class="p-2.5 rounded-2xl bg-[#F2F7FD]"><b class="text-base text-[#B35C16]">${p.counts.gateRows}</b><p class="text-[10px] text-muted">ป้อมยาม</p></div>
          <div class="p-2.5 rounded-2xl bg-[#F2F7FD]"><b class="text-base text-[#7A5EC2]">${p.counts.pickupRows}</b><p class="text-[10px] text-muted">ผู้มารับ</p></div>
        </div>
        ${p.counts.dormlogRows ? (() => {
          const dlSt = this.getDormlogStats();
          return `
            <div class="px-3.5 py-2.5 rounded-2xl bg-[#EDE6FA]/70 border border-[#CABAEE] flex items-center justify-between gap-2 tnums">
              <span id="attDormlogBannerDaily" class="font-bold text-[#4A2D82]">โน้ตทั่วไป ${dlSt.activeGeneralDays}/${dlSt.totalDays} ก้อน</span>
              <span id="attDormlogBannerStu" class="text-[11px] font-bold text-[#5B21B6]">ป่วยรายคน ${dlSt.activeNotesInc}/${dlSt.activeNotesTotal}${dlSt.deletedDays ? ` · ลบทั้งก้อน ${dlSt.deletedDays}` : ''}</span>
            </div>
          `;
        })() : ''}

        <!-- เตือนรหัสนักเรียนที่จับคู่ไม่เจอ -->
        ${p.unmatchedStudents.length ? `
          <div class="rounded-2xl bg-rose-50/85 border border-rose-200 overflow-hidden">
            <button type="button" onclick="APP._attImportOpen.stu=!APP._attImportOpen.stu;APP.renderAttendanceExcelImportSheet();" class="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left">
              <span class="font-bold text-rose-900">รหัสนักเรียนที่ไม่พบใน StudentData (${p.unmatchedStudents.length} รหัส)</span>
              <span class="text-rose-800 font-bold text-[11px]">${op.stu ? 'ซ่อน ▲' : 'ดูรายชื่อ ▼'}</span>
            </button>
            ${op.stu ? `
              <div class="px-3.5 pb-3 pt-1 border-t border-rose-200/70 max-h-40 overflow-y-auto space-y-1 text-[11px] text-rose-950">
                <p class="text-[10.5px] text-rose-800 mb-1">อาจเป็นนักเรียนที่ย้ายออกแล้ว ระบบยังนำเข้าประวัติย้อนหลังให้ตามรหัสเดิมได้ค่ะ</p>
                ${p.unmatchedStudents.map(u => `<p>• <b class="tnums">${esc(u.sid)}</b> ${esc(u.name)} (${esc(u.dormRaw)}) · พบ ${u.count} แถว [${esc(u.sheets.join(', '))}]</p>`).join('')}
              </div>
            ` : ''}
          </div>
        ` : '<p class="px-3 py-2 rounded-2xl bg-emerald-50 text-emerald-800 font-semibold">รหัสนักเรียนทุกรายการจับคู่กับ StudentData ได้ครบ ✓</p>'}

        <!-- แจ้งข้อมูลนักเรียนเรียนตามบ้านที่จับคู่เจอ (แยกจากรหัสไม่พบ) -->
        ${(p.homeschoolStudents || []).length ? `
          <div class="rounded-2xl bg-sky-50/85 border border-sky-200 overflow-hidden">
            <button type="button" onclick="APP._attImportOpen.hs=!APP._attImportOpen.hs;APP.renderAttendanceExcelImportSheet();" class="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left">
              <span class="font-bold text-sky-900">จับคู่เจอนักเรียน "เรียนตามบ้าน" (${p.homeschoolStudents.length} รหัส) ✓</span>
              <span class="text-sky-800 font-bold text-[11px]">${op.hs ? 'ซ่อน ▲' : 'ดูรายชื่อ ▼'}</span>
            </button>
            ${op.hs ? `
              <div class="px-3.5 pb-3 pt-1 border-t border-sky-200/70 max-h-36 overflow-y-auto space-y-1 text-[11px] text-sky-950">
                <p class="text-[10.5px] text-sky-800 mb-1">นักเรียนกลุ่มนี้ปัจจุบันอยู่ในถัง <code>homeschool</code> จับคู่ข้อมูลเรียบร้อยแล้ว (ไม่นับเป็นรหัสผิด)</p>
                ${p.homeschoolStudents.map(u => `<p>• <b class="tnums">${esc(u.sid)}</b> ${esc(u.name)}${u.className ? ` (${esc(u.className)})` : ''} · พบ ${u.count} แถว [${esc(u.sheets.join(', '))}]</p>`).join('')}
              </div>
            ` : ''}
          </div>
        ` : ''}

        <!-- เตือนอีเมลครูที่จับคู่ไม่เจอ + เลือกจับคู่ชื่อครู -->
        ${p.unmatchedEmails.length ? `
          <div class="rounded-2xl bg-amber-50/90 border border-amber-200 overflow-hidden">
            <button type="button" onclick="APP._attImportOpen.email=!APP._attImportOpen.email;APP.renderAttendanceExcelImportSheet();" class="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left">
              <span class="font-bold text-amber-950">อีเมลครูที่ไม่พบในระบบ (${p.unmatchedEmails.length} อีเมล)</span>
              <span class="text-amber-900 font-bold text-[11px]">${op.email ? 'ซ่อน ▲' : 'จับคู่ชื่อ ▼'}</span>
            </button>
            ${op.email ? `
              <div class="px-3.5 pb-3 pt-1.5 border-t border-amber-200/70 space-y-2 text-[11px]">
                <p class="text-amber-900">เลือกชื่อครูที่จะใช้แสดงแทนอีเมลนี้ (หรือเว้นไว้เพื่อแสดงอีเมลเดิม):</p>
                ${p.unmatchedEmails.map(em => `
                  <div class="p-2.5 rounded-xl bg-white space-y-1">
                    <div class="flex items-center justify-between gap-2">
                      <b class="text-ink truncate">${esc(em.email)}</b>
                      <span class="text-[10.5px] text-muted shrink-0 tnums">${em.count} แถว</span>
                    </div>
                    <p class="text-[10px] text-muted">พบใน: ${esc(em.sheets.join(', '))}</p>
                    <select onchange="APP._attImportPlan.emailOverrides['${esc(em.low)}']=this.value;" class="w-full h-8 bg-[#F2F7FD] rounded-lg px-2 text-xs font-semibold text-ink outline-none">
                      <option value="">-- คงใช้อีเมลเดิม (${esc(em.email)}) --</option>
                      ${staffOpts.map(nm => `<option value="${esc(nm)}" ${p.emailOverrides[em.low]===nm?'selected':''}>${esc(nm)}</option>`).join('')}
                    </select>
                  </div>
                `).join('')}
              </div>
            ` : ''}
          </div>
        ` : '<p class="px-3 py-2 rounded-2xl bg-emerald-50 text-emerald-800 font-semibold">อีเมลครูผู้บันทึก/ผู้ยืนยันจับคู่ได้ครบทุกอีเมล ✓</p>'}

        <!-- แผงตรวจสอบแท็บ dormlog (อัปเดตเฉพาะบล็อกนี้ ไม่รีเฟรชทั้งหน้าต่าง ป้องกัน scroll เด้งบนสุด) -->
        <div id="attDormlogPanelHost">${this.buildDormlogReviewHtml()}</div>

        <!-- เช็คข้อมูลผิดปกติ (เลือกนำเข้า / ไม่นำเข้าได้ทั้งรายหมวดและรายแถว) -->
        <div class="p-3 rounded-2xl bg-[#F2F7FD] space-y-2">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <p class="font-bold text-ink">เช็คข้อมูลผิดปกติ (${totalAnom} รายการ)</p>
            <span id="attAnomExcludedSummary" class="text-[10.5px] font-semibold ${totalExcluded > 0 ? 'text-rose-700' : 'text-muted'}">${totalExcluded > 0 ? `เลือกไม่นำเข้า ${totalExcluded} รายการ` : 'นำเข้าทุกรายการ (ติ๊กออกเพื่อข้ามได้)'}</span>
          </div>
          ${totalAnom > 0 ? `
            ${renderAnomGroup('gate', '1. เวลาป้อมยามผิดปกติ / รหัสซ้อน', 'เอาติ๊กออก = ข้ามไม่นำเข้าแถวป้อมยามนั้น', p.anomalies.gate, 'bg-amber-100 text-amber-900')}
            ${renderAnomGroup('temp', '2. อุณหภูมิต่ำผิดปกติ (<35°C) / มีไข้', 'เอาติ๊กออก = ข้ามเฉพาะค่าอุณหภูมิ (ยังนำเข้าสถานะปกติ)', p.anomalies.temp, 'bg-rose-100 text-rose-800')}
            ${renderAnomGroup('conflict', '3. สถานะขัดแย้งกับช่อง กลับบ้าน/เพิ่งมา', 'เลือกกติกาสถานะ หรือเอาติ๊กออกเพื่อข้ามแถวนั้น', p.anomalies.conflict, 'bg-sky-100 text-sky-900', conflictRuleBox)}
            ${renderAnomGroup('pair', '4. ติ๊กส่ง–รับไม่ครบคู่ (ไม่มีผลต่อระบบ)', 'แค่ฝั่งรับไม่ได้ติ๊ก · ปล่อยนำเข้าได้ตามปกติ', p.anomalies.pair, 'bg-[#EBF1F6] text-ink')}
          ` : '<p class="text-emerald-700 font-semibold">ไม่พบข้อมูลผิดปกติในไฟล์นี้ ✓</p>'}
        </div>

        <!-- ตัวเลือกการนำเข้า -->
        <div class="p-3.5 rounded-2xl bg-white border border-line/80 space-y-2.5">
          <p class="font-bold text-ink">เลือกแท็บที่จะนำเข้า</p>
          <div class="grid grid-cols-2 gap-1.5">
            <label class="flex items-center gap-2 p-2 rounded-xl bg-[#F2F7FD] cursor-pointer"><input type="checkbox" ${o.importDaily?'checked':''} ${p.counts.dailyRows?'':'disabled'} onchange="APP._attImportPlan.opts.importDaily=this.checked;" class="w-4 h-4 accent-[#203A3C]" /><span>เช็คชื่อรายวัน (${p.counts.dormDays} หอ×วัน)</span></label>
            <label class="flex items-center gap-2 p-2 rounded-xl bg-[#F2F7FD] cursor-pointer"><input type="checkbox" ${o.importConfirm?'checked':''} ${p.counts.confirmRows?'':'disabled'} onchange="APP._attImportPlan.opts.importConfirm=this.checked;" class="w-4 h-4 accent-[#203A3C]" /><span>ยืนยัน 4 ขั้น (${p.counts.confirmRows})</span></label>
            <label class="flex items-center gap-2 p-2 rounded-xl bg-[#F2F7FD] cursor-pointer"><input type="checkbox" ${o.importGate?'checked':''} ${p.counts.gateRows?'':'disabled'} onchange="APP._attImportPlan.opts.importGate=this.checked;" class="w-4 h-4 accent-[#203A3C]" /><span>ป้อมยาม (${p.counts.gateDays} วัน)</span></label>
            <label class="flex items-center gap-2 p-2 rounded-xl bg-[#F2F7FD] cursor-pointer"><input type="checkbox" ${o.importPickup?'checked':''} ${p.counts.pickupRows?'':'disabled'} onchange="APP._attImportPlan.opts.importPickup=this.checked;" class="w-4 h-4 accent-[#203A3C]" /><span>ผู้มารับ (${p.counts.pickupRows})</span></label>
            ${p.counts.dormlogRows ? (() => {
              const dlSt = this.getDormlogStats();
              return `
                <label class="flex items-center gap-2 p-2 rounded-xl bg-[#F5F2FC] cursor-pointer"><input type="checkbox" ${o.importDormlogDaily?'checked':''} onchange="APP._attImportPlan.opts.importDormlogDaily=this.checked;" class="w-4 h-4 accent-[#4A2D82]" /><span>dormlog → โน้ตทั่วไป (<span id="optDormlogDailyCnt">${dlSt.activeGeneralDays}/${dlSt.totalDays}</span>)</span></label>
                <label class="flex items-center gap-2 p-2 rounded-xl bg-[#F5F2FC] cursor-pointer"><input type="checkbox" ${o.importDormlogStudent?'checked':''} onchange="APP._attImportPlan.opts.importDormlogStudent=this.checked;" class="w-4 h-4 accent-[#4A2D82]" /><span>dormlog → โน้ตรายคน (<span id="optDormlogStuCnt">${dlSt.activeNotesInc}/${dlSt.activeNotesTotal}</span>)</span></label>
              `;
            })() : ''}
          </div>

          <div class="pt-1 space-y-1.5">
            <p class="font-bold text-ink">โหมดการเขียนข้อมูลลงฐานข้อมูล</p>
            <div class="grid grid-cols-2 gap-1.5">
              <button type="button" onclick="APP._attImportPlan.opts.mergeMode='safe';APP.renderAttendanceExcelImportSheet();" class="p-2 rounded-xl text-left border transition ${o.mergeMode==='safe'?'bg-[#E6F1F4] border-[#3F8897] font-bold text-[#203A3C]':'bg-[#F2F7FD] border-transparent text-muted'}">เติมเฉพาะวันที่ยังว่าง<br/><span class="text-[10px] font-normal">ไม่ทับข้อมูลที่มีในแอปแล้ว</span></button>
              <button type="button" onclick="APP._attImportPlan.opts.mergeMode='overwrite';APP.renderAttendanceExcelImportSheet();" class="p-2 rounded-xl text-left border transition ${o.mergeMode==='overwrite'?'bg-amber-50 border-amber-400 font-bold text-amber-950':'bg-[#F2F7FD] border-transparent text-muted'}">เขียนทับเฉพาะวันที่ในไฟล์<br/><span class="text-[10px] font-normal">อัปเดตข้อมูลวันนั้นให้ตรงไฟล์</span></button>
            </div>
          </div>

          <div class="p-2.5 rounded-xl bg-[#E6F1F4]/70 border border-[#3F8897]/25 space-y-2">
            <p class="font-bold text-[#203A3C] text-[11px]">ตั้งค่ายอดมาเรียนให้ตรงตามจริง (ป้องกันยอดเต็ม 100%)</p>
            <label class="flex items-start gap-2 cursor-pointer">
              <input type="checkbox" ${o.missingAsAtHome?'checked':''} onchange="APP._attImportPlan.opts.missingAsAtHome=this.checked;" class="w-4 h-4 mt-0.5 accent-[#203A3C] shrink-0" />
              <span><b>เด็กในหอนอนที่ไม่มีแถวในวันนั้น → กลับบ้าน (<code>AT_HOME</code>)</b> <span class="text-muted tnums">(พบ ${p.counts.missingDormSlotCount || 0} ช่อง)</span></span>
            </label>
            <label class="flex items-start gap-2 cursor-pointer">
              <input type="checkbox" ${o.blankAsAtHome?'checked':''} onchange="APP._attImportPlan.opts.blankAsAtHome=this.checked;" class="w-4 h-4 mt-0.5 accent-[#203A3C] shrink-0" />
              <span><b>แถวที่ว่างสนิท (0/4 รับ–ส่ง และไม่มีอุณหภูมิ) → กลับบ้าน (<code>AT_HOME</code>)</b> <span class="text-muted tnums">(พบ ${p.counts.blankZeroCount || 0} แถว)</span></span>
            </label>
          </div>

          <label class="flex items-start gap-2 pt-1 cursor-pointer">
            <input type="checkbox" ${o.updateRollup?'checked':''} onchange="APP._attImportPlan.opts.updateRollup=this.checked;" class="w-4 h-4 mt-0.5 accent-[#203A3C] shrink-0" />
            <span>คำนวณตารางเช็คชื่อรายเดือน A4 (<code>monthlyRollup</code>) ให้อัตโนมัติ</span>
          </label>
          <label class="flex items-start gap-2 cursor-pointer text-amber-950">
            <input type="checkbox" ${o.updateCurrentStatus?'checked':''} onchange="APP._attImportPlan.opts.updateCurrentStatus=this.checked;" class="w-4 h-4 mt-0.5 accent-amber-600 shrink-0" />
            <span><b>อัปเดตสถานะปัจจุบันของหอ (<code>dormCurrentStatus</code>)</b> จากวันล่าสุดในไฟล์ (${formatThaiDate(p.maxDate)}) — <i>ปิดไว้เป็นค่าเริ่มต้นเพื่อไม่ทับงานหน้างานวันนี้</i></span>
          </label>
        </div>
      </div>

      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb flex gap-2">
        <button type="button" onclick="APP.closeSheet(true)" class="plp-btn plp-btn-secondary flex-1">ยกเลิก</button>
        <button type="button" onclick="APP.commitAttendanceExcelImport(this)" class="plp-btn plp-btn-primary flex-[1.6]">ยืนยันนำเข้าข้อมูล</button>
      </div>
    `, false, true, false, Boolean(p.counts.dormlogRows));

    const bodyEl = document.getElementById('attImportScrollBody');
    if (bodyEl && prevScroll > 0) {
      bodyEl.scrollTop = prevScroll;
      requestAnimationFrame(() => {
        const b2 = document.getElementById('attImportScrollBody');
        if (b2) b2.scrollTop = prevScroll;
      });
    }
  },

  async commitAttendanceExcelImport(btnEl) {
    const p = this._attImportPlan;
    if (!p) return;
    const o = p.opts;
    if (!o.importDaily && !o.importConfirm && !o.importGate && !o.importPickup && !o.importDormlogDaily && !o.importDormlogStudent) {
      return this.toast('กรุณาติ๊กเลือกอย่างน้อย 1 แท็บก่อนนำเข้าค่ะ', 'error');
    }

    // รวบรวมรายการที่ผู้ใช้เลือก "ไม่นำเข้า" จากแผงเช็คข้อมูลผิดปกติ
    const excludedGateKeys = new Set((p.anomalies.gate || []).filter(x => x.include === false).map(x => x.gateKey));
    const excludedTempKeys = new Set((p.anomalies.temp || []).filter(x => x.include === false).map(x => x.tempKey));
    const excludedDailyRowKeys = new Set([
      ...(p.anomalies.conflict || []).filter(x => x.include === false).map(x => x.rowKey),
      ...(p.anomalies.pair || []).filter(x => x.include === false).map(x => x.rowKey)
    ]);
    const conflictRowKeys = new Set((p.anomalies.conflict || []).map(x => x.rowKey));
    const useRawStatusOnConflict = o.conflictRule === 'status';

    this.showLoadingOverlay('กำลังนำเข้าประวัติเช็คชื่อเข้าสู่ระบบ', 'กำลังยืนยันสิทธิ์และเขียนข้อมูล อย่าเพิ่งปิดหน้านี้...');
    this.syncBusy = true;
    let writtenDormDays = 0, skippedDormDays = 0, writtenDutyDays = 0, writtenGateDays = 0, writtenDormlogDays = 0, writtenDormlogNotes = 0;
    let currentWriteTarget = 'เริ่มต้นการนำเข้า';

    try {
      // รีเฟรช Auth Token ก่อนเริ่มนำเข้าจำนวนมาก เพื่อกัน Error จาก Token ค้างเมื่อเปิดซ้อนหลายหน้าต่าง
      if (typeof FB.refreshAuthToken === 'function') {
        await FB.refreshAuthToken(true);
      }
      const feverTh = Number(this.getCfg().feverThreshold) || 37.5;
      const isSafe = o.mergeMode === 'safe';

      // 1) เขียนข้อมูลหอนอนรายวัน (เช็คชื่อรายวัน + ยืนยันส่งเช้า/รับเย็น + ผู้มารับ)
      if (o.importDaily || o.importConfirm || o.importPickup) {
        const latestByDorm = {};
        for (const item of p.dormDays) {
          const dateKey = `${item.date}_${item.dormId}`;
          const existingPub = await FB.getDocOnce(['dailyDormPublic', dateKey]).catch(() => null);
          if (isSafe && existingPub && (existingPub.confirmedMorning || existingPub.confirmedEvening || Object.keys(existingPub.statuses || {}).length > 0)) {
            skippedDormDays++;
            continue;
          }

          const dormStudents = p.studentsByDorm[item.dormId] || [];
          const filteredStatuses = {};
          const filteredMTemps = {};
          const filteredETemps = {};
          const filteredMoods = {};
          const stepChecksResolved = {};

          if (o.importDaily) {
            Object.entries(item.statuses || {}).forEach(([sid, eventSt]) => {
              const rk = `${item.date}__${item.dormId}__${sid}`;
              if (excludedDailyRowKeys.has(rk)) return;
              if (o.blankAsAtHome && item.blankZeroSids?.has(sid)) {
                filteredStatuses[sid] = 'AT_HOME';
              } else {
                filteredStatuses[sid] = (useRawStatusOnConflict && conflictRowKeys.has(rk))
                  ? (item.rawStatuses?.[sid] || eventSt)
                  : eventSt;
              }
            });
            // เด็กในหอนอนที่ไม่มีแถวในวันนั้นของแท็บเช็คชื่อรายวัน -> ตั้งเป็นกลับบ้าน (AT_HOME)
            if (o.missingAsAtHome && item.rowCount > 0) {
              dormStudents.forEach(st => {
                if (!Object.prototype.hasOwnProperty.call(item.statuses || {}, st.id)) {
                  filteredStatuses[st.id] = 'AT_HOME';
                }
              });
            }
            Object.entries(item.morningTemps || {}).forEach(([sid, val]) => {
              const rk = `${item.date}__${item.dormId}__${sid}`;
              if (excludedDailyRowKeys.has(rk) || excludedTempKeys.has(`${rk}__morning`)) return;
              filteredMTemps[sid] = val;
            });
            Object.entries(item.eveningTemps || {}).forEach(([sid, val]) => {
              const rk = `${item.date}__${item.dormId}__${sid}`;
              if (excludedDailyRowKeys.has(rk) || excludedTempKeys.has(`${rk}__evening`)) return;
              filteredETemps[sid] = val;
            });
            Object.entries(item.morningMoods || {}).forEach(([sid, val]) => {
              const rk = `${item.date}__${item.dormId}__${sid}`;
              if (excludedDailyRowKeys.has(rk)) return;
              filteredMoods[sid] = val;
            });
            Object.entries(item.stepChecks || {}).forEach(([sid, sc]) => {
              const rk = `${item.date}__${item.dormId}__${sid}`;
              if (excludedDailyRowKeys.has(rk)) return;
              stepChecksResolved[sid] = {
                sendMorning: sc.sendMorning,
                recvMorning: sc.recvMorning,
                sendEvening: sc.sendEvening,
                recvEvening: sc.recvEvening,
                recordedBy: this.resolveImportStaffDisplay(sc.recordedByRaw, p),
                recordedAt: sc.recordedAt
              };
            });
          }

          const replaceDaily = !isSafe && o.importDaily && item.rowCount > 0;
          const mergedStatuses = replaceDaily ? { ...filteredStatuses } : { ...(existingPub?.statuses || {}), ...filteredStatuses };
          const mergedMTemps = replaceDaily ? { ...filteredMTemps } : { ...(existingPub?.morningTemps || {}), ...filteredMTemps };
          const mergedETemps = replaceDaily ? { ...filteredETemps } : { ...(existingPub?.eveningTemps || {}), ...filteredETemps };
          const mergedMoods = replaceDaily ? { ...filteredMoods } : { ...(existingPub?.morningMoods || {}), ...filteredMoods };

          // รวม inOutLogs แบบไม่ซ้ำด้วย id คงที่ (ข้ามแถวที่ผู้ใช้ติ๊กไม่นำเข้า)
          const logMap = new Map();
          (existingPub?.inOutLogs || []).forEach(lg => { if (lg?.id) logMap.set(lg.id, lg); });
          if (o.importDaily || o.importPickup) {
            item.inOutByKey.forEach((lg, lid) => {
              const rk = `${item.date}__${item.dormId}__${lg.studentId}`;
              if (excludedDailyRowKeys.has(rk)) return;
              const recBy = this.resolveImportStaffDisplay(lg.recordedByRaw, p);
              const cleanLg = { ...lg, recordedBy: recBy };
              delete cleanLg.recordedByRaw;
              logMap.set(lid, cleanLg);
            });
          }
          const mergedLogs = Array.from(logMap.values()).sort((a, b) => String(a.time || '').localeCompare(String(b.time || '')));

          // คำนวณยอด counts (อิงรายชื่อนักเรียนในหอเพื่อให้ตรงกับหน้าครูหอนอน 100%)
          const stuIds = dormStudents.length
            ? dormStudents.map(s => s.id)
            : Object.keys(mergedStatuses);
          let total = stuIds.length, inSchool = 0, sick = 0, hospital = 0, atHome = 0, fever = 0;
          stuIds.forEach(sid => {
            const stCode = mergedStatuses[sid] || 'IN_SCHOOL';
            const mt = parseFloat(mergedMTemps[sid]);
            const et = parseFloat(mergedETemps[sid]);
            if ((!isNaN(mt) && mt >= feverTh) || (!isNaN(et) && et >= feverTh)) fever++;
            if (stCode === 'AT_HOME') atHome++;
            else if (stCode === 'HOSPITAL') hospital++;
            else if (stCode === 'INFIRMARY') sick++;
            else inSchool++;
          });
          const counts = { total, inSchool, sick, hospital, atHome, fever };

          const mBy = o.importConfirm && item.confirmedMorningByRaw ? this.resolveImportStaffDisplay(item.confirmedMorningByRaw, p) : (existingPub?.confirmedMorningBy || '');
          const eBy = o.importConfirm && item.confirmedEveningByRaw ? this.resolveImportStaffDisplay(item.confirmedEveningByRaw, p) : (existingPub?.confirmedEveningBy || '');
          const confM = o.importConfirm ? (item.confirmedMorning || Boolean(existingPub?.confirmedMorning)) : Boolean(existingPub?.confirmedMorning);
          const confMAt = o.importConfirm && item.confirmedAt ? item.confirmedAt : (existingPub?.confirmedAt || '');
          const confE = o.importConfirm ? (item.confirmedEvening || Boolean(existingPub?.confirmedEvening)) : Boolean(existingPub?.confirmedEvening);
          const confEAt = o.importConfirm && item.confirmedEveningAt ? item.confirmedEveningAt : (existingPub?.confirmedEveningAt || '');

          const pubPatch = {
            date: item.date,
            dormId: item.dormId,
            statuses: mergedStatuses,
            morningTemps: mergedMTemps,
            eveningTemps: mergedETemps,
            morningMoods: mergedMoods,
            inOutLogs: mergedLogs,
            counts,
            confirmedMorning: confM,
            confirmedAt: confMAt,
            confirmedMorningBy: mBy,
            confirmedEvening: confE,
            confirmedEveningAt: confEAt,
            confirmedEveningBy: eBy,
            importStepChecks: stepChecksResolved,
            ...(confM ? { morningSnapshot: { statuses: mergedStatuses, counts, total, at: confMAt, by: mBy } } : {}),
            ...(confE ? { eveningSnapshot: { statuses: mergedStatuses, counts, total, at: confEAt, by: eBy } } : {})
          };

          currentWriteTarget = `dailyDormPublic/${dateKey}`;
          if (replaceDaily && typeof FB.setDocPath === 'function') {
            // โหมดเขียนทับ: แทนที่ทั้งก้อน statuses/temps/snapshots ให้สะอาด โดยคงโน้ตอาการหรือดูแลไข้เดิมไว้
            const fullPubDoc = { ...(existingPub || {}), ...pubPatch };
            await FB.setDocPath(['dailyDormPublic', dateKey], fullPubDoc, false);
          } else {
            await FB.saveDocMerge(['dailyDormPublic', dateKey], pubPatch);
          }
          if (Object.keys(mergedETemps).length) {
            currentWriteTarget = `dailyDormPrivate/${dateKey}`;
            await FB.saveDocMerge(['dailyDormPrivate', dateKey], {
              date: item.date,
              dormId: item.dormId,
              eveningTemps: mergedETemps
            });
          }

          await updateDailySummaryDorm(item.date, item.dormId, {
            confirmed: confM,
            confirmedAt: confMAt,
            confirmedBy: mBy,
            confirmedEvening: confE,
            confirmedEveningAt: confEAt,
            confirmedEveningBy: eBy,
            total, inSchool, sick, hospital, atHome, fever
          }).catch(() => {});

          if (o.updateRollup && dormStudents.length) {
            await updateMonthlyRollupDay(item.date, item.dormId, dormStudents, mergedStatuses, mergedMTemps, feverTh).catch(() => {});
          }

          if (!latestByDorm[item.dormId] || item.date > latestByDorm[item.dormId].date) {
            latestByDorm[item.dormId] = { date: item.date, statuses: mergedStatuses };
          }
          writtenDormDays++;
        }

        if (o.updateCurrentStatus) {
          for (const [dId, info] of Object.entries(latestByDorm)) {
            await FB.saveDocMerge(['dormCurrentStatus', dId], {
              dormId: dId,
              initialized: true,
              statuses: info.statuses
            }).catch(() => {});
          }
        }
      }

      // 2) เขียนข้อมูลครูเวรรับเช้า / ส่งเย็น (dailyDuty + dailySummary.dutyHandover)
      if (o.importConfirm) {
        for (const dItem of p.dutyDays) {
          const exDuty = isSafe ? await FB.getDocOnce(['dailyDuty', dItem.date]).catch(() => null) : null;
          const patchM = {};
          const patchE = {};
          Object.entries(dItem.morning || {}).forEach(([dId, r]) => {
            if (isSafe && exDuty?.morning?.[dId]?.done) return;
            const disp = this.resolveImportStaffDisplay(r.actorRaw, p);
            patchM[dId] = { done: true, time: r.time, actorName: disp, actorEmail: r.actorRaw, subFor: '', displayBy: disp };
          });
          Object.entries(dItem.evening || {}).forEach(([dId, r]) => {
            if (isSafe && exDuty?.evening?.[dId]?.done) return;
            const disp = this.resolveImportStaffDisplay(r.actorRaw, p);
            patchE[dId] = { done: true, time: r.time, actorName: disp, actorEmail: r.actorRaw, subFor: '', displayBy: disp };
          });
          if (Object.keys(patchM).length || Object.keys(patchE).length) {
            const dutyPatch = { date: dItem.date };
            if (Object.keys(patchM).length) dutyPatch.morning = patchM;
            if (Object.keys(patchE).length) dutyPatch.evening = patchE;
            currentWriteTarget = `dailyDuty/${dItem.date}`;
            await FB.saveDocMerge(['dailyDuty', dItem.date], dutyPatch);
            currentWriteTarget = `dailySummary/${dItem.date}`;
            await FB.saveDocMerge(['dailySummary', dItem.date], {
              date: dItem.date,
              dutyHandover: dutyPatch
            }).catch(() => {});
            writtenDutyDays++;
          }
        }
      }

      // 3) เขียนข้อมูลป้อมยาม (dailyGate — ข้ามแถวที่ผู้ใช้ติ๊กไม่นำเข้า)
      if (o.importGate) {
        for (const gItem of p.gateDays) {
          const exGate = isSafe ? await FB.getDocOnce(['dailyGate', gItem.date]).catch(() => null) : null;
          const recPatch = {};
          Object.entries(gItem.records || {}).forEach(([sid, r]) => {
            if (excludedGateKeys.has(`${gItem.date}__${sid}`)) return;
            if (isSafe && exGate?.records?.[sid]?.status) return;
            const disp = this.resolveImportStaffDisplay(r.actorRaw, p);
            recPatch[sid] = {
              status: r.status,
              arrivedAt: r.arrivedAt,
              departedAt: r.departedAt,
              isLate: Boolean(r.isLate),
              arrivedBy: r.arrivedAt ? disp : '',
              departedBy: r.departedAt ? disp : '',
              updatedBy: disp,
              note: r.note || ''
            };
          });
          if (Object.keys(recPatch).length) {
            currentWriteTarget = `dailyGate/${gItem.date}`;
            await FB.saveDocMerge(['dailyGate', gItem.date], {
              date: gItem.date,
              records: recPatch
            });
            writtenGateDays++;
          }
        }
      }

      // 4) เขียนแท็บ dormlog -> โน้ตทั่วไปของหอ (dailyDormPrivate.dailyNote — ข้ามก้อนที่ลบหรือปิดโน้ตทั่วไป)
      if (o.importDormlogDaily && (p.dormlogDays || []).length) {
        for (const dlDay of p.dormlogDays) {
          if (dlDay.deleted || !dlDay.saveGeneral) continue;
          const dateKey = `${dlDay.date}_${dlDay.dormId}`;
          const exPriv = isSafe ? await FB.getDocOnce(['dailyDormPrivate', dateKey]).catch(() => null) : null;
          if (isSafe && exPriv && String(exPriv.dailyNote || '').trim()) continue;

          let fullNoteText = String(dlDay.generalNoteText || '').trim();
          if (!fullNoteText) continue;
          Object.entries(p.emailOverrides || {}).forEach(([lowEm, mappedName]) => {
            if (!mappedName) return;
            const escEm = lowEm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            fullNoteText = fullNoteText.replace(new RegExp(escEm, 'gi'), mappedName);
          });

          currentWriteTarget = `dailyDormPrivate/${dateKey}`;
          await FB.saveDocMerge(['dailyDormPrivate', dateKey], {
            date: dlDay.date,
            dormId: dlDay.dormId,
            dailyNote: fullNoteText
          });
          writtenDormlogDays++;
        }
      }

      // 5) เขียนรายการป่วยรายคนจาก dormlog -> dailyDormPublic (ข้ามก้อนที่ลบทั้งก้อน)
      if (o.importDormlogStudent && (p.dormlogStudentNotes || []).length) {
        const deletedDayKeys = new Set((p.dormlogDays || []).filter(d => d.deleted).map(d => d.key));
        const notesByDormDay = new Map();
        p.dormlogStudentNotes.forEach(it => {
          const itemDayKey = it.dayKey || `${it.date}_${it.dormId}`;
          if (deletedDayKeys.has(itemDayKey)) return;
          if (!it.include || !it.sid) return;
          const txt = String(it.noteText || '').trim();
          if (!txt) return;
          const dk = `${it.date}_${it.dormId}`;
          if (!notesByDormDay.has(dk)) {
            notesByDormDay.set(dk, { date: it.date, dormId: it.dormId, morning: {}, evening: {} });
          }
          const grp = notesByDormDay.get(dk);
          const bucket = it.period === 'evening' ? grp.evening : grp.morning;
          if (!bucket[it.sid]) bucket[it.sid] = txt;
          else if (!bucket[it.sid].includes(txt)) bucket[it.sid] = `${bucket[it.sid]} · ${txt}`;
        });

        for (const [dateKey, grp] of notesByDormDay.entries()) {
          const exPub = isSafe ? await FB.getDocOnce(['dailyDormPublic', dateKey]).catch(() => null) : null;
          const mPatch = {};
          const ePatch = {};
          Object.entries(grp.morning).forEach(([sid, txt]) => {
            if (isSafe && String(exPub?.morningNotes?.[sid] || '').trim()) return;
            mPatch[sid] = txt;
            writtenDormlogNotes++;
          });
          Object.entries(grp.evening).forEach(([sid, txt]) => {
            if (isSafe && String(exPub?.eveningNotes?.[sid] || '').trim()) return;
            ePatch[sid] = txt;
            writtenDormlogNotes++;
          });
          if (Object.keys(mPatch).length || Object.keys(ePatch).length) {
            const pubNotePatch = { date: grp.date, dormId: grp.dormId };
            if (Object.keys(mPatch).length) pubNotePatch.morningNotes = mPatch;
            if (Object.keys(ePatch).length) pubNotePatch.eveningNotes = ePatch;
            currentWriteTarget = `dailyDormPublic/${dateKey}`;
            await FB.saveDocMerge(['dailyDormPublic', dateKey], pubNotePatch);
          }
        }
      }

      const skippedAnomTotal = excludedGateKeys.size + excludedTempKeys.size + excludedDailyRowKeys.size;
      currentWriteTarget = 'auditLogs';
      const dlLogSuffix = (writtenDormlogDays || writtenDormlogNotes)
        ? `, dormlog ${writtenDormlogDays} วัน / โน้ตรายคน ${writtenDormlogNotes} รายการ`
        : '';
      await FB.logAudit(`นำเข้าไฟล์เช็คชื่อ Excel (${p.fileName}): หอนอน ${writtenDormDays} หอ×วัน (ข้ามซ้ำ ${skippedDormDays}), เวร ${writtenDutyDays} วัน, ป้อมยาม ${writtenGateDays} วัน${dlLogSuffix} (ไม่นำเข้าข้อมูลผิดปกติ ${skippedAnomTotal} รายการ)`).catch(() => {});
      this.closeSheet(true);
      this._attImportPlan = null;
      const summaryToast = [
        writtenDormDays ? `หอนอน ${writtenDormDays} หอ×วัน` : '',
        writtenDutyDays ? `เวร ${writtenDutyDays} วัน` : '',
        writtenGateDays ? `ป้อมยาม ${writtenGateDays} วัน` : '',
        writtenDormlogDays ? `dailyNote ${writtenDormlogDays} วัน` : '',
        writtenDormlogNotes ? `โน้ตรายคน ${writtenDormlogNotes} รายการ` : ''
      ].filter(Boolean).join(' · ') || 'ไม่มีรายการใหม่ที่ต้องเขียนเพิ่ม';
      this.toast(`นำเข้าเรียบร้อย! ${summaryToast}`, 'success');
    } catch (err) {
      console.error('Attendance Excel import error at', currentWriteTarget, err);
      const isPerm = String(err?.code || '').includes('permission-denied') || String(err?.message || '').toLowerCase().includes('permission');
      const detailMsg = isPerm
        ? `ไม่มีสิทธิ์เขียนที่ ${currentWriteTarget} (ตรวจสอบ Firestore Rules ของคอลเลกชันนี้ค่ะ)`
        : `${err.message} (ที่ ${currentWriteTarget})`;
      this.toast(`นำเข้าไม่สำเร็จ: ${detailMsg}`, 'error');
    } finally {
      this.syncBusy = false;
      this.hideLoadingOverlay();
      this.render();
    }
  }
};
