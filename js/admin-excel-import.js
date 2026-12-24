/**
 * js/admin-excel-import.js (v4.9.21 — JSON-Aware Dormlog Unwrapper & Clean Email Validation)
 * นำเข้าประวัติเช็คชื่อย้อนหลังจากไฟล์ Excel (.xlsx) ครบ 5 แท็บ:
 * - Wizard 3 ขั้นตอน (1. ตรวจไฟล์ → 2. บันทึกหอ → 3. ตั้งค่า & นำเข้า) ตาม PLP Waterlily CI
 * - แยกอุณหภูมิต่ำ (<35°C) ออกจากเคสมีไข้จริง + ปรับสถานะขัดแย้งรายคนพร้อมผลลัพธ์สุดท้าย
 * - บันทึกประจำวันของหอ ค่าเริ่มต้น "ตัดชื่อเด็กป่วยออก" พร้อมพรีวิวแก้ไขได้ทั้ง 2 โหมด
 * - ปักหมุดข้อความต้นฉบับเป็นค่าเริ่มต้นบนทุกการ์ด (ใช้ block + sticky บนมือถือ ไม่โดน CSS Grid row ดันหาย)
 * - แก้ปัญหา 41/41 เมื่อเขียนทับ (ล้าง Snapshot เก่า + รองรับคำสถานะ ลา/หยุด/ไม่อยู่ + เทียบยอดเดิม↔ใหม่)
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
   * ====================================================================== */
  _attImportPlan: null,
  _attImportStep: 1,
  _attImportOpen: { stu: false, hs: false, email: true, gate: false, tempLow: false, tempFever: false, conflict: false, pair: false, infoGroup: false },
  _attImportShowAll: { dormlog: false, gate: false, tempLow: false, tempFever: false, conflict: false, pair: false },
  _attImportDormlogFilter: 'review',
  _attImportConflictFilter: 'all',
  _attImportCompletingDayKeys: new Set(),
  _attImportFlashTimers: {},
  _attImportActiveHighlight: { dayKey: '', snippet: '' },
  _attImportOverwritePreview: null,

  parseExcelDormId(raw) {
    const s = String(raw || '').replace(/[\s_\-]+/g, '').toLowerCase();
    if (!s) return '';
    if (s.includes('พุทธรักษา') || s.includes('ชาย1') || s === 'ช1' || s === 'chai1' || s === 'boy1') return 'chai1';
    if (s.includes('กาสะลอง') || s.includes('กาซะลอง') || s.includes('ชาย2') || s === 'ช2' || s === 'chai2' || s === 'boy2') return 'chai2';
    if (s.includes('ทองปาริชาติ') || s.includes('ชาย3') || s === 'ช3' || s === 'chai3' || s === 'boy3') return 'chai3';
    if (s.includes('ราชพฤกษ์') || s.includes('ชาย4') || s === 'ช4' || s === 'chai4' || s === 'boy4') return 'chai4';
    if (s.includes('ลีลาวดี') || s.includes('หญิง1') || s === 'ญ1' || s === 'ying1' || s === 'girl1') return 'ying1';
    if (s.includes('ศรีตรัง') || s.includes('หญิง2') || s === 'ญ2' || s === 'ying2' || s === 'girl2') return 'ying2';
    return '';
  },

  parseStrictDormId(raw) {
    const str = String(raw || '').trim();
    if (!str || str.length > 28 || str.includes('\n')) return '';
    const cleaned = str.replace(/^(?:เรือนนอน|หอนอน|เรือน|หอ)\s*/i, '').replace(/[\s_\-]+/g, '').toLowerCase();
    const map = {
      'พุทธรักษา': 'chai1', 'ชาย1': 'chai1', 'ช1': 'chai1', 'chai1': 'chai1', 'boy1': 'chai1',
      'กาสะลอง': 'chai2', 'กาซะลอง': 'chai2', 'ชาย2': 'chai2', 'ช2': 'chai2', 'chai2': 'chai2', 'boy2': 'chai2',
      'ทองปาริชาติ': 'chai3', 'ชาย3': 'chai3', 'ช3': 'chai3', 'chai3': 'chai3', 'boy3': 'chai3',
      'ราชพฤกษ์': 'chai4', 'ชาย4': 'chai4', 'ช4': 'chai4', 'chai4': 'chai4', 'boy4': 'chai4',
      'ลีลาวดี': 'ying1', 'หญิง1': 'ying1', 'ญ1': 'ying1', 'ying1': 'ying1', 'girl1': 'ying1',
      'ศรีตรัง': 'ying2', 'หญิง2': 'ying2', 'ญ2': 'ying2', 'ying2': 'ying2', 'girl2': 'ying2'
    };
    return map[cleaned] || '';
  },

  isAtHomeExcelStatus(raw) {
    const s = String(raw || '').trim();
    if (!s) return false;
    return /^(กลับบ้าน|ลา|หยุด|ไม่อยู่|ขาด|ไม่มา|ลากิจ|ลาป่วย)/.test(s);
  },

  parseExcelDateISO(val) {
    if (val === null || val === undefined || val === '') return '';
    if (val instanceof Date && !isNaN(val.getTime())) {
      let y = val.getFullYear();
      if (y > 2400) y -= 543;
      return `${y}-${String(val.getMonth() + 1).padStart(2, '0')}-${String(val.getDate()).padStart(2, '0')}`;
    }
    if (typeof val === 'number' && val > 25000 && val < 80000) {
      const d = new Date(Math.round((val - 25569) * 86400 * 1000));
      if (!isNaN(d.getTime())) {
        let y = d.getUTCFullYear();
        if (y > 2400) y -= 543;
        return `${y}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
      }
    }
    const s = String(val).trim();
    const mIso = s.match(/^(\d{4})[\-\/](\d{1,2})[\-\/](\d{1,2})/);
    if (mIso) {
      let y = Number(mIso[1]), m = Number(mIso[2]), d = Number(mIso[3]);
      if (y > 2400) y -= 543;
      if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      }
    }
    const mSlash = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
    if (mSlash) {
      let d = Number(mSlash[1]), m = Number(mSlash[2]), y = Number(mSlash[3]);
      if (y < 100) y = y >= 50 ? (2500 + y - 543) : (2000 + y);
      else if (y > 2400) y -= 543;
      if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      }
    }
    const mTh = s.match(/^(\d{1,2})\s*(ม\.?ค\.?|ก\.?พ\.?|มี\.?ค\.?|เม\.?ย\.?|พ\.?ค\.?|มิ\.?ย\.?|ก\.?ค\.?|ส\.?ค\.?|ก\.?ย\.?|ต\.?ค\.?|พ\.?ย\.?|ธ\.?ค\.?|มกราคม|กุมภาพันธ์|มีนาคม|เมษายน|พฤษภาคม|มิถุนายน|กรกฎาคม|สิงหาคม|กันยายน|ตุลาคม|พฤศจิกายน|ธันวาคม)\s*(\d{2,4})/);
    if (mTh) {
      const thMonMap = {
        'มค': 1, 'มกราคม': 1, 'กพ': 2, 'กุมภาพันธ์': 2, 'มีค': 3, 'มีนาคม': 3,
        'เมย': 4, 'เมษายน': 4, 'พค': 5, 'พฤษภาคม': 5, 'มิย': 6, 'มิถุนายน': 6,
        'กค': 7, 'กรกฎาคม': 7, 'สค': 8, 'สิงหาคม': 8, 'กย': 9, 'กันยายน': 9,
        'ตค': 10, 'ตุลาคม': 10, 'พย': 11, 'พฤศจิกายน': 11, 'ธค': 12, 'ธันวาคม': 12
      };
      const d = Number(mTh[1]);
      const m = thMonMap[mTh[2].replace(/\./g, '')] || 0;
      let y = Number(mTh[3]);
      if (y < 100) y = y >= 50 ? (2500 + y - 543) : (2000 + y);
      else if (y > 2400) y -= 543;
      if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      }
    }
    return '';
  },

  isStandaloneDateCell(val) {
    if (val instanceof Date && !isNaN(val.getTime())) return true;
    if (typeof val === 'number') return val > 25000 && val < 80000;
    const s = String(val ?? '').trim();
    if (!s || s.length > 26 || s.includes('\n')) return false;
    return Boolean(this.parseExcelDateISO(s));
  },

  parseDormlogTimestamp(val) {
    if (val === null || val === undefined || val === '') return { dateISO: '', timeHHMM: '', ms: 0 };
    if (typeof val === 'number') {
      if (val >= 100000000000 && val < 90000000000000) return this.parseUnixMsToBangkok(val);
      if (val >= 1000000000 && val < 10000000000) return this.parseUnixMsToBangkok(val * 1000);
      if (val >= 0 && val < 1) return { dateISO: '', timeHHMM: this.parseExcelTimeHHMM(val), ms: 0 };
      return { dateISO: '', timeHHMM: '', ms: 0 };
    }
    const s = String(val).trim();
    if (/^\d{12,14}$/.test(s)) return this.parseUnixMsToBangkok(Number(s));
    if (/^\d{10}$/.test(s)) return this.parseUnixMsToBangkok(Number(s) * 1000);
    if (/^\d{4}-\d{2}-\d{2}[T\s]\d{1,2}:\d{2}/.test(s)) {
      const ms = Date.parse(s);
      if (!isNaN(ms)) return this.parseUnixMsToBangkok(ms);
    }
    if (/^\d{1,2}[:.]\d{2}(?::\d{2})?\s*(?:น\.?)?$/.test(s)) {
      return { dateISO: '', timeHHMM: this.parseExcelTimeHHMM(s), ms: 0 };
    }
    return { dateISO: '', timeHHMM: '', ms: 0 };
  },

  parseDormlogPathKey(raw) {
    const s = String(raw || '').trim();
    if (!s || s.includes('\n') || s.length > 96) return null;
    // รูปแบบ A: 2026-11-19_chai3, 2026-11-19_chai_3, 2026-11-19_chai3_176355, dailyDormPrivate/2026-11-19_ชาย3
    const m1 = s.match(/(\d{4})[\-\/](\d{2})[\-\/](\d{2})[_\-\/]([^\s,]+)$/);
    if (m1) {
      let y = Number(m1[1]); if (y > 2400) y -= 543;
      const tail = m1[4];
      const parts = tail.split(/[_\/\-]+/).filter(Boolean);
      const dId = this.parseStrictDormId(tail)
        || this.parseStrictDormId(parts[0] || '')
        || this.parseStrictDormId((parts[0] || '') + (parts[1] || ''));
      if (dId) return { date: `${y}-${m1[2]}-${m1[3]}`, dormId: dId };
    }
    // รูปแบบ B: chai3_2026-11-19 หรือ chai_3_2026-11-19
    const m2 = s.match(/^([^\s,]+?)[_\-\/](\d{4})[\-\/](\d{2})[\-\/](\d{2})(?:$|[_\/\-])/);
    if (m2) {
      let y = Number(m2[2]); if (y > 2400) y -= 543;
      const head = m2[1].split('/').pop() || '';
      const dId = this.parseStrictDormId(head);
      if (dId) return { date: `${y}-${m2[3]}-${m2[4]}`, dormId: dId };
    }
    // รูปแบบ C: 19/11/2569_chai3
    const m3 = s.match(/^(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4})[_\-\/]([^\s,]+)$/);
    if (m3) {
      const dt = this.parseExcelDateISO(m3[1]);
      const parts = m3[2].split(/[_\/\-]+/).filter(Boolean);
      const dId = this.parseStrictDormId(m3[2]) || this.parseStrictDormId(parts[0] || '') || this.parseStrictDormId((parts[0] || '') + (parts[1] || ''));
      if (dt && dId) return { date: dt, dormId: dId };
    }
    return null;
  },

  detectDormlogHeaderMap(matrix) {
    const maxScan = Math.min(3, matrix.length);
    for (let rIdx = 0; rIdx < maxScan; rIdx++) {
      const row = matrix[rIdx];
      if (!Array.isArray(row)) continue;
      let pathCol = -1, dateCol = -1, dormCol = -1, noteCol = -1, byCol = -1, timeCol = -1, periodCol = -1;
      row.forEach((cell, cIdx) => {
        const h = String(cell ?? '').trim().toLowerCase().replace(/[\s_\-]+/g, '');
        if (!h || h.length > 30) return;
        if (pathCol < 0 && /^(path|docpath|docid|key|dockey|id|รหัสเอกสาร|เอกสาร|คีย์)$/.test(h)) pathCol = cIdx;
        else if (dateCol < 0 && /^(วันที่|date|docdate|day)$/.test(h)) dateCol = cIdx;
        else if (dormCol < 0 && /^(เรือนนอน|หอนอน|หอ|dorm|dormid|dormitory|house)$/.test(h)) dormCol = cIdx;
        else if (byCol < 0 && /^(ผู้บันทึก|ผู้เขียน|ผู้ส่ง|ครูผู้บันทึก|by|author|email|updatedby|createdby|recorder|อีเมล|ผู้ลง)$/.test(h)) byCol = cIdx;
        else if (timeCol < 0 && /^(เวลา|เวลาบันทึก|timestamp|updatedat|createdat|at|time|ts|ms|เมื่อเวลา)$/.test(h)) timeCol = cIdx;
        else if (periodCol < 0 && /^(ช่วง|รอบ|period|slot)$/.test(h)) periodCol = cIdx;
        else if (noteCol < 0 && /^(บันทึก|ข้อความ|โน้ต|รายละเอียด|note|notes|dailynote|text|log|message|content|รายการ)$/.test(h)) noteCol = cIdx;
      });
      if (noteCol >= 0 && (pathCol >= 0 || (dateCol >= 0 && dormCol >= 0))) {
        return { headerRowIdx: rIdx, pathCol, dateCol, dormCol, noteCol, byCol, timeCol, periodCol };
      }
    }
    return null;
  },

  isJsonLikeString(raw) {
    const s = String(raw ?? '').trim();
    if (!s) return false;
    if (/^[\{\[]\s*(?:"|\\")/.test(s)) return true;
    if (s.startsWith('{') && /"(?:at|by|note|dailyNote|behavior|maid|shift|text|message)"\s*:/.test(s)) return true;
    return false;
  },

  isValidRecorderId(raw) {
    const s = String(raw ?? '').trim();
    if (!s || s.length > 80 || s.includes('\n')) return false;
    if (s.startsWith('{') || s.startsWith('[') || s.includes('":') || s.includes('{"')) return false;
    return true;
  },

  normalizeDormlogNoteText(raw) {
    return String(raw ?? '')
      .replace(/\\r\\n|\\n|\\r/g, '\n')
      .replace(/\r\n/g, '\n')
      .trim();
  },

  extractDormlogFromJsonCell(raw) {
    const str = String(raw ?? '').trim();
    const emptyMeta = { byRaw: '', timeHHMM: '', atMs: 0, dateISO: '' };
    if (!this.isJsonLikeString(str)) return { isJson: false, entries: [], meta: emptyMeta };

    let parsed = null;
    const tryParse = (input) => {
      try { return JSON.parse(input); } catch (_) { return undefined; }
    };

    let cur = tryParse(str);
    if (cur === undefined) cur = tryParse(str.replace(/\r?\n/g, '\\n'));
    // กรณี double-encoded JSON string
    if (typeof cur === 'string' && this.isJsonLikeString(cur)) {
      const inner = tryParse(cur) ?? tryParse(cur.replace(/\r?\n/g, '\\n'));
      if (inner !== undefined) cur = inner;
    }
    if (cur !== undefined && cur !== null && typeof cur === 'object') parsed = cur;

    const entries = [];
    const meta = { ...emptyMeta };
    const skipSubKeys = new Set(['behavior', 'maid', 'shift', 'duty', 'staff', 'ratings', 'summary', 'counts', 'metadata', 'meta']);

    const absorbMeta = (obj, target) => {
      if (!obj || typeof obj !== 'object') return;
      const byCand = obj.by ?? obj.updatedBy ?? obj.createdBy ?? obj.author ?? obj.email ?? '';
      if (!target.byRaw && typeof byCand === 'string' && this.isValidRecorderId(byCand)) {
        target.byRaw = byCand.trim();
      }
      const atCand = obj.at ?? obj.updatedAt ?? obj.createdAt ?? obj.timestamp ?? obj.ts ?? '';
      if (atCand !== '' && atCand !== null && atCand !== undefined) {
        const ts = this.parseDormlogTimestamp(atCand);
        if (ts.ms && !target.atMs) target.atMs = ts.ms;
        if (ts.timeHHMM && !target.timeHHMM) target.timeHHMM = ts.timeHHMM;
        if (ts.dateISO && !target.dateISO) target.dateISO = ts.dateISO;
      }
    };

    const walk = (node, periodHint = '', depth = 0) => {
      if (!node || typeof node !== 'object' || depth > 3) return;
      if (Array.isArray(node)) {
        node.forEach(item => walk(item, periodHint, depth + 1));
        return;
      }
      if (depth === 0) absorbMeta(node, meta);

      const rawNote = node.note ?? node.dailyNote ?? node.text ?? node.message;
      const localMeta = { byRaw: '', timeHHMM: '', atMs: 0, dateISO: '' };
      absorbMeta(node, localMeta);

      if (typeof rawNote === 'string') {
        const cleanNote = this.normalizeDormlogNoteText(rawNote);
        if (cleanNote && !this.isJsonLikeString(cleanNote)) {
          const pHint = periodHint || (String(node.period || '').trim().toLowerCase());
          let tStr = localMeta.timeHHMM || '';
          if (!tStr && (pHint === 'e' || pHint === 'evening' || pHint === 'เย็น')) tStr = '18:00';
          else if (!tStr && (pHint === 'm' || pHint === 'morning' || pHint === 'เช้า')) tStr = '08:00';
          entries.push({
            note: cleanNote,
            byRaw: localMeta.byRaw || '',
            timeHHMM: tStr,
            atMs: localMeta.atMs || 0,
            dateISO: localMeta.dateISO || ''
          });
        }
      }

      // ไล่เฉพาะคีย์ย่อยที่อาจเก็บ note (ข้าม behavior/maid/shift/duty/staff)
      Object.entries(node).forEach(([k, v]) => {
        if (!v || typeof v !== 'object') return;
        const kLow = k.toLowerCase();
        if (skipSubKeys.has(kLow)) return;
        const nextHint = (kLow === 'm' || kLow === 'morning' || kLow === 'am')
          ? 'morning'
          : (kLow === 'e' || kLow === 'evening' || kLow === 'pm' || kLow === 'n' || kLow === 'night')
            ? 'evening'
            : periodHint;
        walk(v, nextHint, depth + 1);
      });
    };

    if (parsed) {
      walk(parsed, '', 0);
      return { isJson: true, entries, meta };
    }

    // Fallback กรณีเซลล์ JSON ยาวเกิน 32,767 ตัวอักษรจนโดน Excel ตัดท้ายหรือมี quote เพี้ยน
    const mNote = str.match(/"(?:note|dailyNote|text|message)"\s*:\s*"((?:\\.|[^"\\])*)"/);
    const mBy = str.match(/"(?:by|updatedBy|createdBy|author|email)"\s*:\s*"((?:\\.|[^"\\])*)"/);
    const mAt = str.match(/"(?:at|updatedAt|createdAt|timestamp)"\s*:\s*(\d{10,14})/);

    if (mBy && this.isValidRecorderId(mBy[1])) meta.byRaw = mBy[1].trim();
    if (mAt) {
      const ts = this.parseDormlogTimestamp(Number(mAt[1]));
      meta.atMs = ts.ms || 0;
      meta.timeHHMM = ts.timeHHMM || '';
      meta.dateISO = ts.dateISO || '';
    }
    if (mNote && mNote[1]) {
      let decoded = mNote[1];
      try { decoded = JSON.parse(`"${mNote[1]}"`); } catch (_) { decoded = this.normalizeDormlogNoteText(mNote[1]); }
      const cleanNote = this.normalizeDormlogNoteText(decoded);
      if (cleanNote && !this.isJsonLikeString(cleanNote)) {
        entries.push({
          note: cleanNote,
          byRaw: meta.byRaw || '',
          timeHHMM: meta.timeHHMM || '',
          atMs: meta.atMs || 0,
          dateISO: meta.dateISO || ''
        });
      }
    }
    return { isJson: true, entries, meta };
  },

  parseExcelTimeHHMM(val) {
    if (val === null || val === undefined || val === '') return '';
    if (typeof val === 'number' && val >= 0 && val < 1) {
      const totalMins = Math.round(val * 1440);
      const hh = Math.floor(totalMins / 60) % 24;
      const mm = totalMins % 60;
      return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    }
    const s = String(val).trim();
    const m = s.match(/(\d{1,2})[:.](\d{2})/);
    if (m) return `${String(Number(m[1])).padStart(2, '0')}:${m[2]}`;
    return '';
  },

  normalizeImportMood(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    if (s.includes('ร่าเริง') || s.includes('สดใส') || s.includes('ยิ้ม') || s.includes('ปกติ') || s.includes('ดี')) return 'ดี';
    if (s.includes('ง่วง') || s.includes('ซึม') || s.includes('อ่อนเพลีย')) return 'ซึม/ง่วง';
    if (s.includes('หงุดหงิด') || s.includes('โกรธ') || s.includes('ร้องไห้') || s.includes('งอแง')) return 'หงุดหงิด/งอแง';
    return s;
  },

  resolveImportStaffDisplay(rawEmail, plan) {
    const clean = String(rawEmail || '').trim();
    if (!clean) return '';
    const low = clean.toLowerCase();
    const ov = plan?.emailOverrides?.[low];
    if (ov) return ov;
    const hit = (this.staffList || []).find(u => String(u.id || '').trim().toLowerCase() === low);
    if (hit && hit.name) return hit.name;
    return clean;
  },

  showAttUndoToast(msg, actionLabel, onUndo, type = 'success') {
    const area = document.getElementById('toastArea');
    if (!area) return this.toast(msg, type);
    const bg = type === 'success' ? 'bg-emerald-700' : type === 'error' ? 'bg-rose-600' : 'bg-[#203A3C]';
    const el = document.createElement('div');
    el.className = `${bg} text-white px-3.5 py-2.5 rounded-2xl shadow-xl text-xs font-medium flex items-center justify-between gap-2.5 pointer-events-auto`;
    const span = document.createElement('span');
    span.className = 'min-w-0 leading-snug';
    span.textContent = msg;
    el.appendChild(span);
    if (actionLabel && typeof onUndo === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'shrink-0 px-2.5 py-1 rounded-xl bg-white/20 hover:bg-white/30 text-white font-bold text-[11px] transition';
      btn.textContent = actionLabel;
      btn.onclick = () => {
        try { onUndo(); } finally { el.remove(); }
      };
      el.appendChild(btn);
    }
    area.appendChild(el);
    setTimeout(() => { try { el.remove(); } catch (_) {} }, 4800);
  },

  setAttImportStep(step) {
    const p = this._attImportPlan;
    if (!p) return;
    const hasDormlog = Boolean(p.counts?.dormlogRows);
    let next = Number(step) || 1;
    if (next === 2 && !hasDormlog) next = 3;
    next = Math.max(1, Math.min(3, next));
    this._attImportStep = next;
    // ล้างสถานะการ์ดกำลังยุบเมื่อสลับขั้น
    this._attImportCompletingDayKeys = new Set();
    Object.values(this._attImportFlashTimers || {}).forEach(t => clearTimeout(t));
    this._attImportFlashTimers = {};
    this.renderAttendanceExcelImportSheet(true);
  },

  resolveConflictOutcome(item) {
    const p = this._attImportPlan;
    if (!item || !p) return 'IN_SCHOOL';
    if (item.overrideMode === 'SKIP' || item.include === false) return 'SKIP';
    if (item.overrideMode === 'IN_SCHOOL' || item.overrideMode === 'AT_HOME') return item.overrideMode;
    return p.opts?.conflictRule === 'event' ? item.eventStatusCode : item.rawStatusCode;
  },

  getConflictStats() {
    const list = this._attImportPlan?.anomalies?.conflict || [];
    let inSchool = 0, atHome = 0, skip = 0, customCnt = 0;
    list.forEach(item => {
      if (item.overrideMode) customCnt++;
      const out = this.resolveConflictOutcome(item);
      if (out === 'SKIP') skip++;
      else if (out === 'AT_HOME') atHome++;
      else inSchool++;
    });
    return { total: list.length, inSchool, atHome, skip, customCnt };
  },

  setConflictGlobalRule(rule) {
    const p = this._attImportPlan;
    if (!p) return;
    p.opts.conflictRule = rule === 'event' ? 'event' : 'status';
    this._attImportOverwritePreview = null;
    this.renderAttendanceExcelImportSheet();
  },

  setConflictRowChoice(idx, mode) {
    const p = this._attImportPlan;
    const item = p?.anomalies?.conflict?.[idx];
    if (!item) return;
    if (mode === 'SKIP') {
      item.overrideMode = 'SKIP';
      item.include = false;
    } else if (mode === 'IN_SCHOOL' || mode === 'AT_HOME') {
      const def = p.opts.conflictRule === 'event' ? item.eventStatusCode : item.rawStatusCode;
      item.overrideMode = (mode === def) ? null : mode;
      item.include = true;
    } else {
      item.overrideMode = null;
      item.include = true;
    }
    this._attImportOverwritePreview = null;
    this.renderAttendanceExcelImportSheet();
  },

  resetAllConflictOverrides() {
    const list = this._attImportPlan?.anomalies?.conflict || [];
    list.forEach(item => { item.overrideMode = null; item.include = true; });
    this._attImportConflictFilter = 'all';
    this._attImportOverwritePreview = null;
    this.renderAttendanceExcelImportSheet();
    this.toast('รีเซตแถวขัดแย้งกลับตามกติกาหลักทั้งหมดแล้วค่ะ', 'info');
  },

  toggleAttAnomItem(groupKey, idx, checked) {
    const p = this._attImportPlan;
    if (!p || !p.anomalies?.[groupKey]?.[idx]) return;
    const item = p.anomalies[groupKey][idx];
    item.include = Boolean(checked);
    if (groupKey === 'conflict') {
      item.overrideMode = checked ? null : 'SKIP';
    }
    const card = document.getElementById(`attAnomCard_${groupKey}_${idx}`);
    const skipTag = document.getElementById(`attAnomSkip_${groupKey}_${idx}`);
    if (card) card.style.opacity = checked ? '1' : '0.52';
    if (skipTag) skipTag.classList.toggle('hidden', Boolean(checked));
    this._attImportOverwritePreview = null;
    this.refreshAttAnomBadgesDom();
  },

  setAllAttAnomGroup(groupKey, includeAll) {
    const p = this._attImportPlan;
    if (!p || !Array.isArray(p.anomalies?.[groupKey])) return;
    p.anomalies[groupKey].forEach((item, idx) => {
      item.include = Boolean(includeAll);
      if (groupKey === 'conflict') item.overrideMode = includeAll ? null : 'SKIP';
      const cb = document.getElementById(`attAnomCb_${groupKey}_${idx}`);
      const card = document.getElementById(`attAnomCard_${groupKey}_${idx}`);
      const skipTag = document.getElementById(`attAnomSkip_${groupKey}_${idx}`);
      if (cb) cb.checked = Boolean(includeAll);
      if (card) card.style.opacity = includeAll ? '1' : '0.52';
      if (skipTag) skipTag.classList.toggle('hidden', Boolean(includeAll));
    });
    this._attImportOverwritePreview = null;
    this.refreshAttAnomBadgesDom();
  },

  getActionableIssuesCount() {
    const p = this._attImportPlan;
    if (!p) return 0;
    return (p.unmatchedEmails?.length || 0)
      + (p.anomalies?.gate?.length || 0)
      + (p.anomalies?.tempLow?.length || 0)
      + (p.anomalies?.conflict?.length || 0);
  },

  refreshAttAnomBadgesDom() {
    const p = this._attImportPlan;
    if (!p) return;
    ['gate', 'tempLow', 'tempFever', 'conflict', 'pair'].forEach(k => {
      const list = p.anomalies?.[k] || [];
      const inc = list.filter(x => x.include !== false).length;
      const badge = document.getElementById(`attAnomBadge_${k}`);
      if (badge) badge.textContent = `นำเข้า ${inc}/${list.length}`;
    });
  },

  parseUnixMsToBangkok(ms) {
    const num = Number(ms);
    if (!num || isNaN(num) || num < 100000000000) return { dateISO: '', timeHHMM: '', ms: 0 };
    const d = new Date(num + 7 * 3600 * 1000);
    if (isNaN(d.getTime())) return { dateISO: '', timeHHMM: '', ms: 0 };
    let y = d.getUTCFullYear();
    if (y > 2400) y -= 543;
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mm = String(d.getUTCMinutes()).padStart(2, '0');
    return { dateISO: `${y}-${m}-${day}`, timeHHMM: `${hh}:${mm}`, ms: num };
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

  isDormlogNoteNeedsReview(item) {
    if (!item) return false;
    return (item.confidence !== 'exact' && item.confidence !== 'custom') || !item.sid;
  },

  getDormlogDayMeta(dlDay) {
    const p = this._attImportPlan;
    const dlNotes = p?.dormlogStudentNotes || [];
    const children = [];
    dlNotes.forEach((item, idx) => {
      const dk = item.dayKey || `${item.date}_${item.dormId}`;
      if (dk === dlDay.key) children.push({ item, idx });
    });
    const isDel = Boolean(dlDay.deleted);
    const reviewChildren = !isDel ? children.filter(c => this.isDormlogNoteNeedsReview(c.item)) : [];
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
  },

  getDormlogStats() {
    const p = this._attImportPlan;
    if (!p) return { activeGeneralDays: 0, activeDays: 0, totalDays: 0, deletedDays: 0, splitDays: 0, generalOnlyDays: 0, reviewDays: 0, activeNotesInc: 0, activeNotesTotal: 0, dupCount: 0 };
    const dlDays = p.dormlogDays || [];
    const dlNotes = p.dormlogStudentNotes || [];
    const deletedKeys = new Set(dlDays.filter(d => d.deleted).map(d => d.key));
    const activeNotes = dlNotes.filter(x => !deletedKeys.has(x.dayKey || `${x.date}_${x.dormId}`));
    const activeNotesInc = activeNotes.filter(x => x.include && x.sid).length;
    const notesDaySet = new Set(activeNotes.map(x => x.dayKey || `${x.date}_${x.dormId}`));
    const reviewDaySet = new Set(activeNotes.filter(x => this.isDormlogNoteNeedsReview(x)).map(x => x.dayKey || `${x.date}_${x.dormId}`));

    let activeGeneralDays = 0;
    let splitDays = 0;
    let generalOnlyDays = 0;
    dlDays.forEach(d => {
      if (d.deleted) return;
      if (d.generalMode !== 'none' && d.saveGeneral && String(d.generalNoteText || '').trim()) activeGeneralDays++;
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
      reviewDays: reviewDaySet.size,
      activeNotesInc,
      activeNotesTotal: activeNotes.length,
      dupCount: this.countDormlogDuplicates()
    };
  },

  // ไฮไลต์ประโยคที่เกี่ยวข้องในกล่องข้อความต้นฉบับที่ปักหมุดค้างอยู่ (ไม่แตะต้อง input focus)
  highlightDormlogOriginal(dayKey, noteIdx = -1) {
    const p = this._attImportPlan;
    const dlDay = (p?.dormlogDays || []).find(d => d.key === dayKey);
    if (!dlDay) return;
    const item = noteIdx >= 0 ? p?.dormlogStudentNotes?.[noteIdx] : null;
    const snippet = String(item?.rawSnippet || item?.matchedToken || '').trim();
    this._attImportActiveHighlight = { dayKey, snippet };

    const bodyEl = document.getElementById(`dlOrigBody_${dayKey}`);
    if (!bodyEl) return;
    const fullTxt = dlDay.fullOriginalDisplay || '';
    if (!snippet || snippet.length < 2) {
      bodyEl.innerHTML = esc(fullTxt);
      return;
    }

    const pos = fullTxt.toLowerCase().indexOf(snippet.toLowerCase());
    if (pos >= 0) {
      const before = esc(fullTxt.slice(0, pos));
      const mid = esc(fullTxt.slice(pos, pos + snippet.length));
      const after = esc(fullTxt.slice(pos + snippet.length));
      bodyEl.innerHTML = `${before}<mark class="bg-amber-200 text-ink rounded px-0.5 font-semibold">${mid}</mark>${after}`;
    } else {
      // fallback: ไฮไลต์บรรทัดที่มีคำว่า matchedToken
      const tok = String(item?.matchedToken || '').trim();
      if (tok.length >= 2) {
        const lines = fullTxt.split('\n').map(ln =>
          ln.toLowerCase().includes(tok.toLowerCase())
            ? `<mark class="bg-amber-200/85 text-ink rounded px-0.5 font-medium">${esc(ln)}</mark>`
            : esc(ln)
        );
        bodyEl.innerHTML = lines.join('\n');
      } else {
        bodyEl.innerHTML = esc(fullTxt);
      }
    }
    const markEl = bodyEl.querySelector('mark');
    if (markEl) {
      const targetTop = Math.max(0, markEl.offsetTop - Math.max(18, Math.floor(bodyEl.clientHeight / 3)));
      bodyEl.scrollTo({ top: targetTop, behavior: 'smooth' });
    }
  },

  triggerReviewCompleteFlashIfDone(dayKey, undoSnapshot = null) {
    const p = this._attImportPlan;
    if (!p || this._attImportDormlogFilter !== 'review') return false;
    const dlDay = (p.dormlogDays || []).find(d => d.key === dayKey);
    if (!dlDay || dlDay.deleted) return false;
    const meta = this.getDormlogDayMeta(dlDay);
    if (meta.reviewChildren.length > 0) return false;

    if (!this._attImportCompletingDayKeys) this._attImportCompletingDayKeys = new Set();
    this._attImportCompletingDayKeys.add(dayKey);
    if (this._attImportFlashTimers?.[dayKey]) clearTimeout(this._attImportFlashTimers[dayKey]);

    const dmMeta = getDorm(dlDay.dormId);
    const label = `${formatThaiDate(dlDay.date)} · หอ${dmMeta.short}`;
    const remainCnt = Math.max(0, this.getDormlogStats().reviewDays);

    this.refreshDormlogPanelDom();

    this.showAttUndoToast(
      `ตรวจ "${label}" ครบแล้ว ✓${remainCnt > 0 ? ` · เหลือต้องเช็กอีก ${remainCnt} วัน` : ' · ครบทุกรายการแล้ว'}`,
      undoSnapshot ? 'เลิกทำ' : 'ดูทั้งหมด',
      () => {
        if (this._attImportFlashTimers?.[dayKey]) {
          clearTimeout(this._attImportFlashTimers[dayKey]);
          delete this._attImportFlashTimers[dayKey];
        }
        this._attImportCompletingDayKeys.delete(dayKey);
        if (undoSnapshot && typeof undoSnapshot === 'function') {
          undoSnapshot();
        } else {
          this.setDormlogFilterMode('all');
        }
      },
      'success'
    );

    this._attImportFlashTimers[dayKey] = setTimeout(() => {
      delete this._attImportFlashTimers[dayKey];
      this._attImportCompletingDayKeys.delete(dayKey);
      this.refreshDormlogPanelDom();
    }, 1050);
    return true;
  },

  openDormlogStuDropdown(idx, showAllOnFocus = false) {
    const p = this._attImportPlan;
    const item = p?.dormlogStudentNotes?.[idx];
    if (!item) return;
    this.highlightDormlogOriginal(item.dayKey || `${item.date}_${item.dormId}`, idx);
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

    const prevState = { sid: item.sid, include: item.include, confidence: item.confidence, badge: item.badge };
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
          bEl.className = 'px-1.5 py-0.5 rounded font-bold text-[10px] shrink-0 bg-[#E6F1F4] text-[#203A3C]';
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
    if (card) card.style.opacity = item.include ? '1' : '0.6';

    const dk = item.dayKey || `${item.date}_${item.dormId}`;
    const flashed = this.triggerReviewCompleteFlashIfDone(dk, () => {
      item.sid = prevState.sid;
      item.include = prevState.include;
      item.confidence = prevState.confidence;
      item.badge = prevState.badge;
      this.refreshDormlogPanelDom();
    });
    if (!flashed) {
      if (this.countDormlogDuplicates(dk) > 0) this.refreshDormlogPanelDom();
      else this.refreshDormlogBadgesDom();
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
    if (card) card.style.opacity = '0.6';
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
    if (card) card.style.opacity = item.include ? '1' : '0.6';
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
      btn.className = `px-2 py-0.5 rounded-lg font-bold text-[10px] ${nextP === 'morning' ? 'bg-amber-50 text-amber-900 border border-amber-200' : 'bg-[#E6F1F4] text-[#203A3C] border border-[#C3DCE2]'}`;
      btn.setAttribute('onclick', `APP.setDormlogNotePeriod(${idx}, '${nextP === 'morning' ? 'evening' : 'morning'}')`);
    }
  },

  setDormlogNoteText(idx, val) {
    const p = this._attImportPlan;
    if (!p || !p.dormlogStudentNotes?.[idx]) return;
    p.dormlogStudentNotes[idx].noteText = String(val || '');
  },

  // ย้ายรายการป่วยรายคนนี้ -> ไปต่อท้ายใน "บันทึกประจำวันของหอ" ของการ์ดเดียวกัน
  moveDormlogItemToGeneral(idx) {
    const p = this._attImportPlan;
    const item = p?.dormlogStudentNotes?.[idx];
    if (!item) return;
    const dk = item.dayKey || `${item.date}_${item.dormId}`;
    const dlDay = (p.dormlogDays || []).find(d => d.key === dk);
    const prevNotesBackup = JSON.parse(JSON.stringify(p.dormlogStudentNotes));
    const prevGeneral = dlDay ? { mode: dlDay.generalMode, gen: dlDay.generalTextGeneric, full: dlDay.generalTextFull, txt: dlDay.generalNoteText, save: dlDay.saveGeneral } : null;

    if (dlDay) {
      const snippet = String(item.rawSnippet || item.noteText || '').trim();
      if (snippet) {
        const cur = String(dlDay.generalTextGeneric || '').trim();
        const nextTxt = !cur ? snippet : (cur.includes(snippet) ? cur : `${cur}\n${snippet}`);
        dlDay.generalTextGeneric = nextTxt;
        if (dlDay.generalMode !== 'full') {
          dlDay.generalMode = 'generic';
          dlDay.generalNoteText = nextTxt;
        }
      }
      dlDay.saveGeneral = dlDay.generalMode !== 'none';
      p.opts.importDormlogDaily = true;
    }
    p.dormlogStudentNotes.splice(idx, 1);

    const flashed = this.triggerReviewCompleteFlashIfDone(dk, () => {
      p.dormlogStudentNotes = prevNotesBackup;
      if (dlDay && prevGeneral) {
        dlDay.generalMode = prevGeneral.mode;
        dlDay.generalTextGeneric = prevGeneral.gen;
        dlDay.generalTextFull = prevGeneral.full;
        dlDay.generalNoteText = prevGeneral.txt;
        dlDay.saveGeneral = prevGeneral.save;
      }
      this.refreshDormlogPanelDom();
    });
    if (!flashed) {
      this.refreshDormlogPanelDom();
      this.showAttUndoToast('ย้ายไปไว้ใน "บันทึกประจำวันของหอ" แล้ว', 'เลิกทำ', () => {
        p.dormlogStudentNotes = prevNotesBackup;
        if (dlDay && prevGeneral) {
          dlDay.generalMode = prevGeneral.mode;
          dlDay.generalTextGeneric = prevGeneral.gen;
          dlDay.generalTextFull = prevGeneral.full;
          dlDay.generalNoteText = prevGeneral.txt;
          dlDay.saveGeneral = prevGeneral.save;
        }
        this.refreshDormlogPanelDom();
      }, 'info');
    }
  },

  setDormlogDayGeneralMode(dayKey, mode) {
    const p = this._attImportPlan;
    const dlDay = (p?.dormlogDays || []).find(d => d.key === dayKey);
    if (!dlDay) return;
    const nextMode = (mode === 'full' || mode === 'none') ? mode : 'generic';
    dlDay.generalMode = nextMode;
    if (nextMode === 'full') {
      dlDay.saveGeneral = true;
      if (dlDay.generalTextFull === undefined) dlDay.generalTextFull = dlDay.fullOriginalDisplay || '';
      dlDay.generalNoteText = dlDay.generalTextFull;
    } else if (nextMode === 'generic') {
      dlDay.saveGeneral = true;
      if (dlDay.generalTextGeneric === undefined) dlDay.generalTextGeneric = dlDay.genericOnlyText || '';
      dlDay.generalNoteText = dlDay.generalTextGeneric;
    } else {
      dlDay.saveGeneral = false;
      dlDay.generalNoteText = '';
    }
    this.refreshDormlogPanelDom();
  },

  resetDormlogDayGeneralText(dayKey) {
    const p = this._attImportPlan;
    const dlDay = (p?.dormlogDays || []).find(d => d.key === dayKey);
    if (!dlDay) return;
    if (dlDay.generalMode === 'full') {
      dlDay.generalTextFull = dlDay.fullOriginalDisplay || '';
      dlDay.generalNoteText = dlDay.generalTextFull;
    } else {
      dlDay.generalMode = 'generic';
      dlDay.saveGeneral = true;
      dlDay.generalTextGeneric = dlDay.genericOnlyText || '';
      dlDay.generalNoteText = dlDay.generalTextGeneric;
    }
    this.refreshDormlogPanelDom();
  },

  setDormlogDayGeneralText(dayKey, val) {
    const p = this._attImportPlan;
    const dlDay = (p?.dormlogDays || []).find(d => d.key === dayKey);
    if (!dlDay) return;
    const str = String(val || '');
    if (dlDay.generalMode === 'full') dlDay.generalTextFull = str;
    else dlDay.generalTextGeneric = str;
    dlDay.generalNoteText = str;
    dlDay.saveGeneral = dlDay.generalMode !== 'none';
    const baseTxt = dlDay.generalMode === 'full' ? (dlDay.fullOriginalDisplay || '') : (dlDay.genericOnlyText || '');
    const rstBtn = document.getElementById(`dlGenReset_${dayKey}`);
    if (rstBtn) rstBtn.classList.toggle('hidden', str.trim() === baseTxt.trim());
    this.refreshDormlogBadgesDom();
  },

  toggleDormlogDayDeleted(dayKey, isDel) {
    const p = this._attImportPlan;
    const dlDay = (p?.dormlogDays || []).find(d => d.key === dayKey);
    if (!dlDay) return;
    dlDay.deleted = Boolean(isDel);
    this.refreshDormlogPanelDom();
    if (isDel) {
      this.showAttUndoToast(`ข้าม "${formatThaiDate(dlDay.date)} · หอ${getDorm(dlDay.dormId).short}" แล้ว`, 'นำกลับมา', () => {
        dlDay.deleted = false;
        this.refreshDormlogPanelDom();
      }, 'info');
    }
  },

  toggleDormlogDayPinned(dayKey) {
    const p = this._attImportPlan;
    const dlDay = (p?.dormlogDays || []).find(d => d.key === dayKey);
    if (!dlDay) return;
    dlDay.pinned = !dlDay.pinned;
    this.refreshDormlogPanelDom();
  },

  toggleDormlogDayPinExpanded(dayKey) {
    const p = this._attImportPlan;
    const dlDay = (p?.dormlogDays || []).find(d => d.key === dayKey);
    if (!dlDay) return;
    dlDay.pinExpanded = !dlDay.pinExpanded;
    this.refreshDormlogPanelDom();
  },

  clearDormlogDayStudents(dayKey) {
    const p = this._attImportPlan;
    if (!p) return;
    const prev = JSON.parse(JSON.stringify(p.dormlogStudentNotes || []));
    p.dormlogStudentNotes = (p.dormlogStudentNotes || []).filter(x => (x.dayKey || `${x.date}_${x.dormId}`) !== dayKey);
    const flashed = this.triggerReviewCompleteFlashIfDone(dayKey, () => {
      p.dormlogStudentNotes = prev;
      this.refreshDormlogPanelDom();
    });
    if (!flashed) {
      this.refreshDormlogPanelDom();
      this.showAttUndoToast('ล้างรายการป่วยรายคนของวันนี้แล้ว', 'เลิกทำ', () => {
        p.dormlogStudentNotes = prev;
        this.refreshDormlogPanelDom();
      }, 'info');
    }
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
    if (!p || !Array.isArray(p.dormlogStudentNotes) || !p.dormlogStudentNotes[idx]) return;
    const dk = p.dormlogStudentNotes[idx].dayKey || `${p.dormlogStudentNotes[idx].date}_${p.dormlogStudentNotes[idx].dormId}`;
    const prev = JSON.parse(JSON.stringify(p.dormlogStudentNotes));
    p.dormlogStudentNotes.splice(idx, 1);
    const flashed = this.triggerReviewCompleteFlashIfDone(dk, () => {
      p.dormlogStudentNotes = prev;
      this.refreshDormlogPanelDom();
    });
    if (!flashed) {
      this.refreshDormlogPanelDom();
      this.showAttUndoToast('ลบรายการป่วยรายคนนี้แล้ว', 'เลิกทำ', () => {
        p.dormlogStudentNotes = prev;
        this.refreshDormlogPanelDom();
      }, 'info');
    }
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
    const prevFlags = p.dormlogStudentNotes.map(x => Boolean(x.include));
    p.dormlogStudentNotes.forEach((item, idx) => {
      if (deletedKeys.has(item.dayKey || `${item.date}_${item.dormId}`)) return;
      if (mode === 'all') item.include = Boolean(item.sid);
      else if (mode === 'exact') item.include = Boolean(item.sid && item.confidence === 'exact');
      else item.include = false;
      const cb = document.getElementById(`dlNoteCb_${idx}`);
      const card = document.getElementById(`dlNoteCard_${idx}`);
      if (cb) cb.checked = item.include;
      if (card) card.style.opacity = item.include ? '1' : '0.6';
    });
    this.refreshDormlogBadgesDom();
    if (mode === 'none') {
      this.showAttUndoToast('เอาติ๊กโน้ตป่วยรายคนออกทั้งหมดแล้ว', 'เลิกทำ', () => {
        p.dormlogStudentNotes.forEach((item, idx) => { item.include = prevFlags[idx]; });
        this.refreshDormlogPanelDom();
      }, 'info');
    } else if (mode === 'exact') {
      this.toast('ติ๊กเฉพาะรายการที่ระบบจับคู่ชื่อตรงแล้วค่ะ', 'info');
    } else {
      this.toast('ติ๊กทุกรายการที่มีชื่อนักเรียนแล้วค่ะ', 'info');
    }
  },

  refreshDormlogBadgesDom() {
    const p = this._attImportPlan;
    if (!p) return;
    const st = this.getDormlogStats();
    p.counts.dormlogNotesCount = st.activeNotesTotal;
    const stepBadge2 = document.getElementById('attStepBadge_2');
    if (stepBadge2) {
      stepBadge2.textContent = st.reviewDays > 0 ? String(st.reviewDays) : '✓';
      stepBadge2.className = `ml-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold tnums ${st.reviewDays > 0 ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-800'}`;
    }
    const optDaily = document.getElementById('optDormlogDailyCnt');
    if (optDaily) optDaily.textContent = `${st.activeGeneralDays}/${st.totalDays}`;
    const optStu = document.getElementById('optDormlogStuCnt');
    if (optStu) optStu.textContent = `${st.activeNotesInc}/${st.activeNotesTotal}`;
    const dlSummary = document.getElementById('attDormlogStepSummary');
    if (dlSummary) dlSummary.textContent = `เลือกนำเข้าป่วยรายคน ${st.activeNotesInc}/${st.activeNotesTotal} · บันทึกประจำวันหอ ${st.activeGeneralDays}/${st.totalDays}`;
  },

  setDormlogFilterMode(fMode) {
    this._attImportDormlogFilter = fMode;
    this._attImportShowAll.dormlog = false;
    this._attImportCompletingDayKeys = new Set();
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
    const sa = this._attImportShowAll;
    const dlDays = p.dormlogDays || [];
    const completingSet = this._attImportCompletingDayKeys || new Set();

    const dayMetaList = dlDays.map(dlDay => this.getDormlogDayMeta(dlDay));
    const st = this.getDormlogStats();
    const reviewCardCnt = dayMetaList.filter(d => d.reviewChildren.length > 0).length;
    const generalOnlyCardCnt = st.generalOnlyDays;
    const deletedCardCnt = st.deletedDays;
    const allCardCnt = dayMetaList.length;
    const fMode = this._attImportDormlogFilter || 'review';

    const visibleCards = dayMetaList.filter(d => {
      if (fMode === 'review') return d.reviewChildren.length > 0 || completingSet.has(d.dlDay.key);
      if (fMode === 'general') return !d.dlDay.deleted && d.children.length === 0;
      if (fMode === 'deleted') return Boolean(d.dlDay.deleted);
      return true;
    });
    const cardLimit = sa.dormlog ? visibleCards.length : 25;

    return `
      <div class="space-y-3 text-xs">
        <!-- แถบตัวกรอง + ปุ่มจัดการโน้ตป่วย (วางให้เห็นเลย ไม่ซ่อนในเมนู ⋯) -->
        <div class="px-3 pt-3 space-y-2">
          <div class="bg-[#EBF1F6] p-1 rounded-2xl grid ${deletedCardCnt ? 'grid-cols-4' : 'grid-cols-3'} gap-1">
            <button type="button" onclick="APP.setDormlogFilterMode('review')" class="py-1.5 rounded-xl text-[11px] transition tnums ${fMode==='review'?'bg-white text-ink font-bold shadow-sm':'text-muted font-semibold'}">ต้องเช็ก (${reviewCardCnt})</button>
            <button type="button" onclick="APP.setDormlogFilterMode('all')" class="py-1.5 rounded-xl text-[11px] transition tnums ${fMode==='all'?'bg-white text-ink font-bold shadow-sm':'text-muted font-semibold'}">ทั้งหมด (${allCardCnt})</button>
            <button type="button" onclick="APP.setDormlogFilterMode('general')" class="py-1.5 rounded-xl text-[11px] transition tnums ${fMode==='general'?'bg-white text-ink font-bold shadow-sm':'text-muted font-semibold'}">ไม่มีเด็กป่วย (${generalOnlyCardCnt})</button>
            ${deletedCardCnt ? `<button type="button" onclick="APP.setDormlogFilterMode('deleted')" class="py-1.5 rounded-xl text-[11px] transition tnums ${fMode==='deleted'?'bg-white text-rose-700 font-bold shadow-sm':'text-rose-700/80 font-semibold'}">ข้ามแล้ว (${deletedCardCnt})</button>` : ''}
          </div>

          <div class="flex items-center justify-between gap-1.5 flex-wrap">
            <div class="flex items-center gap-1.5 flex-wrap">
              <button type="button" onclick="APP.setAllDormlogNotes('all')" class="h-8 px-2.5 rounded-xl bg-white text-ink border border-line/80 font-semibold text-[11px] active:scale-95 transition">ติ๊กทั้งหมดที่มีชื่อ</button>
              <button type="button" onclick="APP.setAllDormlogNotes('exact')" class="h-8 px-2.5 rounded-xl bg-white text-ink border border-line/80 font-semibold text-[11px] active:scale-95 transition">ติ๊กเฉพาะที่ชื่อตรง</button>
              ${st.dupCount > 0 ? `<button type="button" onclick="APP.mergeDormlogDuplicates('')" class="h-8 px-2.5 rounded-xl bg-amber-100 text-amber-950 font-bold text-[11px] active:scale-95 transition tnums">รวมชื่อซ้ำ (${st.dupCount})</button>` : ''}
            </div>
            <button type="button" onclick="APP.setAllDormlogNotes('none')" class="h-8 px-2.5 rounded-xl bg-rose-50 text-rose-700 font-semibold text-[11px] active:scale-95 transition">เอาติ๊กออกหมด</button>
          </div>

          <p id="attDormlogStepSummary" class="text-[11px] text-muted px-0.5 tnums">เลือกนำเข้าป่วยรายคน ${st.activeNotesInc}/${st.activeNotesTotal} · บันทึกประจำวันหอ ${st.activeGeneralDays}/${st.totalDays}</p>
        </div>

        <!-- การ์ดบันทึกหอแต่ละวัน (วางตรงบนพื้น #F2F7FD ไม่มีกล่องม่วงซ้อน และไม่มี overflow-hidden เพื่อไม่ให้ sticky พัง!) -->
        <div class="px-3 pb-4 space-y-4">
          ${visibleCards.slice(0, cardLimit).map(({ dlDay, children, reviewChildren, activeChildren, dupKeys, cardDupCount }) => {
            const dmMeta = getDorm(dlDay.dormId);
            const isDeleted = Boolean(dlDay.deleted);
            const isCompleting = completingSet.has(dlDay.key);
            const fullOriginalDisplay = dlDay.fullOriginalDisplay || dlDay.entries.map(ent => {
              const byDisp = ent.byRaw ? this.resolveImportStaffDisplay(ent.byRaw, p) : '';
              const meta = [ent.timeHHMM ? `${ent.timeHHMM} น.` : '', byDisp].filter(Boolean).join(' · ');
              return meta ? `[${meta}]\n${ent.note}` : ent.note;
            }).join('\n\n');
            const isPinned = dlDay.pinned !== false; // Default TRUE!
            const isPinExpanded = Boolean(dlDay.pinExpanded);
            const gMode = dlDay.generalMode === 'full' ? 'full' : (dlDay.generalMode === 'none' ? 'none' : 'generic');
            const curGenText = gMode === 'full'
              ? (dlDay.generalTextFull !== undefined ? dlDay.generalTextFull : fullOriginalDisplay)
              : (dlDay.generalTextGeneric !== undefined ? dlDay.generalTextGeneric : (dlDay.genericOnlyText || ''));
            const baseGenText = gMode === 'full' ? fullOriginalDisplay : (dlDay.genericOnlyText || '');
            const isGenEdited = curGenText.trim() !== baseGenText.trim();

            const cardStatusPill = isDeleted
              ? `<span class="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 font-bold text-[10px]">ข้ามวันนี้แล้ว</span>`
              : isCompleting
                ? `<span class="px-2 py-0.5 rounded-full bg-emerald-600 text-white font-bold text-[10px]">ตรวจครบแล้ว ✓</span>`
                : reviewChildren.length
                  ? `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-bold text-[10px] tnums">ต้องเช็ก ${reviewChildren.length}</span>`
                  : children.length
                    ? `<span class="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 font-bold text-[10px] tnums">ป่วย ${activeChildren.length}/${children.length} คน</span>`
                    : `<span class="px-2 py-0.5 rounded-full bg-[#E6F1F4] text-[#203A3C] font-bold text-[10px]">ไม่มีเด็กป่วย</span>`;

            const canRestoreAuto = !isDeleted && children.length === 0 && (dlDay.autoNotesBackup || []).length > 0;
            const safeDayKey = esc(dlDay.key);

            return `
              <div class="rounded-2xl ${isCompleting ? 'bg-emerald-50/75 border-emerald-400 ring-2 ring-emerald-200' : isDeleted ? 'bg-rose-50/60 border-rose-200' : 'bg-white border-line/80'} border transition">
                <!-- หัวการ์ดวัน×หอ -->
                <div class="px-3.5 py-2.5 border-b ${isCompleting ? 'border-emerald-200' : isDeleted ? 'border-rose-200/70' : 'border-line/60'} flex items-center justify-between gap-2 flex-wrap">
                  <div class="flex items-center gap-2 min-w-0">
                    <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${dmMeta.main};"></span>
                    <b class="text-[13px] text-ink truncate tnums">${formatThaiDate(dlDay.date)} · หอ${esc(dmMeta.short)}</b>
                    ${cardStatusPill}
                  </div>
                  <div class="flex items-center gap-1.5 shrink-0">
                    ${!isDeleted && cardDupCount > 0 ? `<button type="button" onclick="APP.mergeDormlogDuplicates('${safeDayKey}')" class="px-2 py-1 rounded-lg bg-amber-100 text-amber-950 font-bold text-[10.5px] tnums">รวมซ้ำ (${cardDupCount})</button>` : ''}
                    ${isDeleted ? `
                      <button type="button" onclick="APP.toggleDormlogDayDeleted('${safeDayKey}', false)" class="px-2.5 py-1 rounded-lg bg-white border border-rose-200 text-rose-700 font-bold text-[10.5px]">นำกลับมา</button>
                    ` : `
                      <button type="button" onclick="APP.toggleDormlogDayDeleted('${safeDayKey}', true)" class="px-2.5 py-1 rounded-lg bg-[#F2F7FD] hover:bg-rose-50 text-muted hover:text-rose-700 font-semibold text-[10.5px] transition">ข้ามวันนี้</button>
                    `}
                  </div>
                </div>

                ${isDeleted ? `
                  <div class="p-3 space-y-1.5">
                    <div class="p-2.5 rounded-xl bg-white/75 text-muted line-through border border-rose-100 text-[11px] whitespace-pre-line leading-relaxed">${esc(fullOriginalDisplay)}</div>
                    <p class="text-[10.5px] text-rose-700 font-semibold">ข้ามรายการวันนี้แล้ว (ไม่บันทึกทั้งเรื่องรวมของหอและโน้ตป่วยรายคน)</p>
                  </div>
                ` : `
                  <!-- สำคัญ: ใช้ block บนมือถือ (ห้ามใช้ grid-cols-1) เพื่อให้ position:sticky ทำงานเต็มความสูงการ์ดและไม่โดนดันหาย! -->
                  <div class="block md:grid md:grid-cols-12 md:gap-3 md:items-start px-3 pb-3 pt-2">
                    <!-- ฝั่งซ้าย (จอคอม) / ด้านบน (มือถือ · ปักหมุดเป็นค่าเริ่มต้น) -->
                    <div class="md:col-span-5 ${isPinned ? 'sticky top-0 z-20 pt-1.5 pb-2 bg-white' : 'md:sticky md:top-0 pb-2 md:pb-0'}" style="${isPinned ? 'position:-webkit-sticky;position:sticky;top:0;' : ''}">
                      <div class="rounded-xl bg-[#F2F7FD] border ${isPinned ? 'border-[#3F8897]/65 shadow-[0_6px_16px_-6px_rgba(32,58,60,0.22)]' : 'border-line/70'}">
                        <div class="px-2.5 py-1.5 bg-[#E6F1F4] rounded-t-xl border-b border-line/60 flex items-center justify-between gap-2">
                          <div class="flex items-center gap-1.5 min-w-0">
                            <span class="w-2 h-2 rounded-full shrink-0 md:hidden" style="background:${dmMeta.main};"></span>
                            <span class="font-bold text-[11px] text-[#203A3C] truncate">ข้อความต้นฉบับ<span class="md:hidden font-normal text-muted tnums"> · ${formatThaiDate(dlDay.date)}</span></span>
                          </div>
                          <div class="flex items-center gap-1 shrink-0">
                            ${isPinned ? `
                              <button type="button" onclick="APP.toggleDormlogDayPinExpanded('${safeDayKey}')" class="md:hidden w-7 h-7 rounded-lg bg-white text-[#203A3C] border border-line/80 flex items-center justify-center active:scale-95 transition" title="${isPinExpanded ? 'ย่อความสูง' : 'ขยายความสูง'}" aria-label="${isPinExpanded ? 'ย่อความสูง' : 'ขยายความสูง'}">
                                <i data-lucide="${isPinExpanded ? 'minimize-2' : 'maximize-2'}" class="w-3.5 h-3.5"></i>
                              </button>
                            ` : ''}
                            <button type="button" onclick="APP.toggleDormlogDayPinned('${safeDayKey}')" class="w-7 h-7 rounded-lg flex items-center justify-center active:scale-95 transition ${isPinned ? 'bg-[#203A3C] text-white' : 'bg-white text-muted border border-line/80'}" title="${isPinned ? 'เลิกปักหมุด' : 'ปักหมุดค้างบนจอ'}" aria-label="${isPinned ? 'เลิกปักหมุด' : 'ปักหมุดค้างบนจอ'}">
                              <i data-lucide="${isPinned ? 'pin' : 'pin-off'}" class="w-3.5 h-3.5"></i>
                            </button>
                          </div>
                        </div>
                        <div id="dlOrigBody_${safeDayKey}" class="relative p-2.5 text-[11.5px] text-ink whitespace-pre-line leading-relaxed ${isPinned ? (isPinExpanded ? 'max-h-[44vh]' : 'max-h-[24vh]') + ' min-h-[48px] overflow-y-auto overscroll-contain md:max-h-[60vh]' : 'md:max-h-[60vh] md:overflow-y-auto md:overscroll-contain'}">${esc(fullOriginalDisplay)}</div>
                      </div>
                    </div>

                    <!-- ฝั่งขวา (จอคอม) / ด้านล่าง (มือถือ): บันทึกประจำวันของหอ + โน้ตป่วยรายคน -->
                    <div class="md:col-span-7 space-y-3 mt-1 md:mt-0">
                      <!-- 1) บันทึกประจำวันของหอ (ค่าเริ่มต้น: ตัดชื่อเด็กป่วยออก + แสดง preview ที่แก้ไขได้ทันทีทั้ง 2 โหมด!) -->
                      <div class="p-2.5 rounded-xl bg-[#F2F7FD]/80 border border-line/70 space-y-2">
                        <div class="flex items-center justify-between gap-2">
                          <span class="font-bold text-[#203A3C] text-[11.5px]">บันทึกประจำวันของหอ</span>
                          ${gMode !== 'none' ? `
                            <button id="dlGenReset_${safeDayKey}" type="button" onclick="APP.resetDormlogDayGeneralText('${safeDayKey}')" class="${isGenEdited ? '' : 'hidden'} text-[10.5px] font-bold text-[#3F8897] flex items-center gap-1">
                              <i data-lucide="rotate-ccw" class="w-3 h-3"></i> คืนค่าเดิม
                            </button>
                          ` : ''}
                        </div>

                        <div class="bg-[#EBF1F6] p-1 rounded-xl grid grid-cols-3 gap-1">
                          <button type="button" onclick="APP.setDormlogDayGeneralMode('${safeDayKey}', 'full')" class="py-1.5 rounded-lg text-[10.5px] transition ${gMode==='full'?'bg-white text-ink font-bold shadow-sm':'text-muted font-semibold'}">เก็บทั้งหมด</button>
                          <button type="button" onclick="APP.setDormlogDayGeneralMode('${safeDayKey}', 'generic')" class="py-1.5 rounded-lg text-[10.5px] transition ${gMode==='generic'?'bg-white text-ink font-bold shadow-sm':'text-muted font-semibold'}">ตัดชื่อเด็กป่วยออก</button>
                          <button type="button" onclick="APP.setDormlogDayGeneralMode('${safeDayKey}', 'none')" class="py-1.5 rounded-lg text-[10.5px] transition ${gMode==='none'?'bg-white text-ink font-bold shadow-sm':'text-muted font-semibold'}">ไม่บันทึก</button>
                        </div>

                        ${gMode === 'none' ? `
                          <p class="text-[11px] text-muted px-0.5">จะไม่บันทึกข้อความภาพรวมของหอในวันนี้</p>
                        ` : `
                          <p class="text-[10.5px] text-muted px-0.5 leading-snug">
                            ${gMode === 'generic'
                              ? 'เหลือเฉพาะเรื่องรวมของหอ (ตัดบรรทัดที่เป็นอาการป่วยรายคนออกแล้ว — แก้ไขด้านล่างได้)'
                              : 'เก็บข้อความต้นฉบับครบทุกบรรทัด (แก้ไขด้านล่างได้)'}
                          </p>
                          <textarea rows="${Math.min(5, Math.max(2, (curGenText.match(/\n/g) || []).length + 1))}" oninput="APP.setDormlogDayGeneralText('${safeDayKey}', this.value)" placeholder="${gMode === 'generic' ? 'ไม่มีข้อความเรื่องรวมแยกออกมา (พิมพ์เพิ่มเองได้ หรือเลือก เก็บทั้งหมด)' : 'พิมพ์หรือแก้ไขบันทึกประจำวันของหอ...'}" class="w-full bg-white border border-line/90 focus:border-[#3F8897] rounded-xl px-2.5 py-2 text-[11.5px] text-ink leading-snug outline-none resize-y">${esc(curGenText)}</textarea>
                        `}
                      </div>

                      <!-- 2) โน้ตป่วยรายคน -->
                      <div class="space-y-2">
                        <div class="flex items-center justify-between gap-2 flex-wrap">
                          <span class="font-bold text-[#203A3C] text-[11.5px] tnums">โน้ตป่วยรายคน (${activeChildren.length}/${children.length})</span>
                          <div class="flex items-center gap-1.5 flex-wrap">
                            <button type="button" onclick="APP.addCustomDormlogNote('${safeDayKey}')" class="px-2.5 py-1 rounded-lg bg-[#E6F1F4] text-[#203A3C] font-bold text-[10.5px]">+ เพิ่มคน</button>
                            ${children.length ? `<button type="button" onclick="APP.clearDormlogDayStudents('${safeDayKey}')" class="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 font-semibold text-[10.5px]">ล้างทั้งหมด</button>` : ''}
                            ${canRestoreAuto ? `<button type="button" onclick="APP.restoreDormlogDaySuggestions('${safeDayKey}')" class="px-2 py-1 rounded-lg bg-[#EBF1F6] text-ink font-semibold text-[10.5px]">กู้ข้อเสนอแนะ (${dlDay.autoNotesBackup.length})</button>` : ''}
                          </div>
                        </div>

                        ${children.length ? children.map(({ item, idx }) => {
                          const on = Boolean(item.include && item.sid);
                          const stObj = item.sid ? (p.studentsByDorm?.[item.dormId] || []).find(s => s.id === item.sid) : null;
                          const selLabel = stObj ? this.getDormlogStudentLabel(stObj) : '';
                          const isDupRow = Boolean(item.sid && dupKeys.has(`${item.period || 'morning'}__${item.sid}`));
                          const badgeStyle = item.confidence === 'exact'
                            ? 'bg-emerald-50 text-emerald-800'
                            : item.confidence === 'custom'
                              ? 'bg-[#E6F1F4] text-[#203A3C]'
                              : item.confidence === 'unmatched'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-amber-100 text-amber-900';
                          return `
                            <div id="dlNoteCard_${idx}" onclick="APP.highlightDormlogOriginal('${safeDayKey}', ${idx})" style="opacity:${on ? '1' : '0.6'};" class="p-2.5 rounded-xl scroll-mt-[210px] md:scroll-mt-4 bg-[#FAFBFD] border ${isDupRow ? 'border-amber-400 bg-amber-50/35' : 'border-line/80'} space-y-1.5 transition">
                              <div class="flex items-center justify-between gap-1.5 flex-wrap">
                                <label class="flex items-center gap-1.5 cursor-pointer min-w-0">
                                  <input id="dlNoteCb_${idx}" type="checkbox" ${on ? 'checked' : ''} onchange="APP.toggleDormlogNoteItem(${idx}, this.checked)" class="w-4 h-4 accent-[#203A3C] shrink-0" />
                                  <span id="dlNoteBadge_${idx}" class="px-1.5 py-0.5 rounded font-bold text-[10px] shrink-0 ${badgeStyle}">${esc(item.badge)}</span>
                                  ${isDupRow ? `<span class="px-1.5 py-0.5 rounded bg-amber-200 text-amber-950 font-bold text-[9.5px] shrink-0">ซ้ำ</span>` : ''}
                                </label>
                                <div class="flex items-center gap-1 shrink-0">
                                  <button id="dlPeriodBtn_${idx}" type="button" onclick="event.stopPropagation();APP.setDormlogNotePeriod(${idx}, '${item.period==='morning'?'evening':'morning'}')" class="px-2 py-0.5 rounded-lg font-bold text-[10px] ${item.period==='morning'?'bg-amber-50 text-amber-900 border border-amber-200':'bg-[#E6F1F4] text-[#203A3C] border border-[#C3DCE2]'}" title="แตะสลับช่วงเช้า/เย็น">
                                    ${item.period === 'morning' ? 'เช้า' : 'เย็น'} ⇄
                                  </button>
                                  <button type="button" onclick="event.stopPropagation();APP.moveDormlogItemToGeneral(${idx})" class="px-1.5 py-0.5 rounded-lg bg-[#EBF1F6] text-ink font-semibold text-[9.5px]" title="ย้ายข้อความนี้ไปไว้ในบันทึกประจำวันของหอ">→ เรื่องรวม</button>
                                  <button type="button" onclick="event.stopPropagation();APP.removeDormlogNoteItem(${idx})" class="w-6 h-6 rounded-lg bg-rose-50 text-rose-600 font-bold text-xs flex items-center justify-center" title="ลบรายการนี้">×</button>
                                </div>
                              </div>

                              <div class="relative z-10 focus-within:z-30">
                                <div class="flex items-center gap-1.5 bg-[#F2F7FD] rounded-lg px-2 border border-transparent focus-within:border-[#3F8897] focus-within:bg-white transition">
                                  <i data-lucide="search" class="w-3.5 h-3.5 text-muted shrink-0"></i>
                                  <input
                                    id="dlStuSearch_${idx}"
                                    type="text"
                                    value="${esc(selLabel)}"
                                    placeholder="พิมพ์ค้นหาชื่อเล่น / ชื่อจริง / ห้อง..."
                                    autocomplete="off"
                                    onfocus="APP.openDormlogStuDropdown(${idx}, true)"
                                    oninput="APP.filterDormlogStuDropdown(${idx}, this.value)"
                                    onblur="setTimeout(()=>APP.closeDormlogStuDropdown(${idx}), 180)"
                                    class="w-full h-8 bg-transparent text-xs font-semibold text-ink outline-none"
                                  />
                                  <button id="dlStuClear_${idx}" type="button" onmousedown="event.preventDefault()" onclick="APP.clearDormlogStuSelection(${idx})" class="${item.sid ? '' : 'hidden'} text-muted hover:text-rose-600 font-bold text-sm px-1 shrink-0" title="ล้างชื่อ">×</button>
                                </div>
                                <div id="dlStuList_${idx}" class="hidden mt-1 max-h-44 overflow-y-auto rounded-xl bg-white border border-line shadow-lg divide-y divide-line/50"></div>
                              </div>

                              <input type="text" value="${esc(item.noteText)}" onfocus="APP.highlightDormlogOriginal('${safeDayKey}', ${idx})" oninput="APP.setDormlogNoteText(${idx}, this.value)" placeholder="ระบุอาการหรือการดูแลของนักเรียนคนนี้..." class="w-full h-8 bg-white border border-line rounded-lg px-2 text-xs text-ink outline-none focus:border-[#3F8897]" />
                            </div>
                          `;
                        }).join('') : '<p class="text-[11px] text-muted px-1 py-1">ไม่มีโน้ตป่วยรายคนในวันนี้ (กด "+ เพิ่มคน" เพื่อกำหนดเองได้)</p>'}
                      </div>
                    </div>
                  </div>
                `}
              </div>
            `;
          }).join('') || (fMode === 'review' ? `
            <div class="p-6 rounded-2xl bg-white border border-emerald-200 text-center space-y-3">
              <div class="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center mx-auto">
                <i data-lucide="check-check" class="w-6 h-6"></i>
              </div>
              <div>
                <p class="font-bold text-sm text-ink">ตรวจบันทึกหอครบทุกรายการแล้ว</p>
                <p class="text-xs text-muted mt-0.5 tnums">${allCardCnt}/${allCardCnt} วัน×หอ · เลือกนำเข้าโน้ตป่วยรายคน ${st.activeNotesInc}/${st.activeNotesTotal} รายการ</p>
              </div>
              <div class="flex flex-col sm:flex-row gap-2 justify-center pt-1">
                <button type="button" onclick="APP.setDormlogFilterMode('all')" class="h-10 px-4 rounded-xl bg-[#EBF1F6] text-ink font-bold text-xs">ดูรายการทั้งหมด (${allCardCnt})</button>
                <button type="button" onclick="APP.setAttImportStep(3)" class="h-10 px-4 rounded-xl bg-[#203A3C] text-white font-bold text-xs">ไปขั้นที่ 3: ตั้งค่า & นำเข้า →</button>
              </div>
            </div>
          ` : '<p class="text-center text-muted py-6 bg-white rounded-2xl">ไม่มีรายการในตัวกรองนี้</p>')}

          ${visibleCards.length > cardLimit ? `
            <button type="button" onclick="APP.showAllDormlogCards()" class="w-full py-2.5 rounded-2xl bg-white border border-line text-[#203A3C] font-bold text-xs">แสดงทั้งหมดอีก ${visibleCards.length - cardLimit} วัน×หอ</button>
          ` : ''}
        </div>
      </div>
    `;
  },

  async loadAttOverwritePreview() {
    const p = this._attImportPlan;
    if (!p || !p.dormDays?.length) return;
    this._attImportOverwritePreview = { loading: true, items: [], zeroRowDays: 0, error: '' };
    this.renderAttendanceExcelImportSheet();

    try {
      const o = p.opts;
      const excludedDailyRowKeys = new Set((p.anomalies.pair || []).filter(x => x.include === false).map(x => x.rowKey));
      const conflictOverrides = new Map();
      (p.anomalies.conflict || []).forEach(x => {
        const out = this.resolveConflictOutcome(x);
        if (out === 'SKIP') excludedDailyRowKeys.add(x.rowKey);
        else conflictOverrides.set(x.rowKey, out);
      });

      const items = [];
      let zeroRowDays = 0;
      for (const item of p.dormDays) {
        const dateKey = `${item.date}_${item.dormId}`;
        const existingPub = await FB.getDocOnce(['dailyDormPublic', dateKey]).catch(() => null);
        if (!item.rowCount) {
          if (existingPub?.counts) {
            zeroRowDays++;
            items.push({ date: item.date, dormId: item.dormId, zeroRows: true, oldIn: existingPub.counts.inSchool ?? '-', oldTotal: existingPub.counts.total ?? '-' });
          }
          continue;
        }
        const dormStudents = p.studentsByDorm[item.dormId] || [];
        const nextStatuses = {};
        Object.entries(item.statuses || {}).forEach(([sid, eventSt]) => {
          const rk = `${item.date}__${item.dormId}__${sid}`;
          if (excludedDailyRowKeys.has(rk)) return;
          if (o.blankAsAtHome && item.blankZeroSids?.has(sid)) nextStatuses[sid] = 'AT_HOME';
          else if (conflictOverrides.has(rk)) nextStatuses[sid] = conflictOverrides.get(rk);
          else nextStatuses[sid] = eventSt;
        });
        if (o.missingAsAtHome) {
          dormStudents.forEach(st => {
            if (!Object.prototype.hasOwnProperty.call(item.statuses || {}, st.id)) nextStatuses[st.id] = 'AT_HOME';
          });
        }
        const stuIds = dormStudents.length ? dormStudents.map(s => s.id) : Object.keys(nextStatuses);
        let newIn = 0, newHome = 0;
        stuIds.forEach(sid => {
          const code = nextStatuses[sid] || 'IN_SCHOOL';
          if (code === 'AT_HOME') newHome++;
          else newIn++;
        });
        const oldIn = existingPub?.counts?.inSchool;
        const oldTotal = existingPub?.counts?.total;
        if (existingPub && (oldIn !== newIn || oldTotal !== stuIds.length)) {
          items.push({ date: item.date, dormId: item.dormId, zeroRows: false, oldIn: oldIn ?? '-', oldTotal: oldTotal ?? '-', newIn, newTotal: stuIds.length, newHome });
        }
      }
      this._attImportOverwritePreview = { loading: false, items, zeroRowDays, error: '' };
    } catch (err) {
      this._attImportOverwritePreview = { loading: false, items: [], zeroRowDays: 0, error: err.message };
    }
    this.renderAttendanceExcelImportSheet();
  },

  async handleAttendanceExcelFile(file) {
    if (!file) return;
    if (!window.XLSX) return this.toast('กำลังโหลดไลบรารีอ่านไฟล์ Excel กรุณาลองอีกครั้งค่ะ', 'error');

    this.showLoadingOverlay('กำลังอ่านและตรวจสอบไฟล์ Excel', 'กำลังเทียบข้อมูลนักเรียน อีเมลครู และตรวจความผิดปกติทั้ง 5 แท็บ...');
    this.syncBusy = true; this.render();

    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const sheetNames = wb.SheetNames || [];
      const readRows = (name) => {
        if (!wb.Sheets[name]) return [];
        return XLSX.utils.sheet_to_json(wb.Sheets[name], { defval: '' });
      };

      const dailyRows = readRows('เช็คชื่อรายวัน');
      const confirmRows = readRows('ยืนยันแต่ละขั้น');
      const gateRows = readRows('ป้อมยาม');
      const pickupRows = readRows('ผู้มารับ');
      const dormlogSheetName = sheetNames.find(n => String(n || '').trim().toLowerCase() === 'dormlog')
        || sheetNames.find(n => String(n || '').trim().toLowerCase().replace(/[\s_\-]+/g, '').includes('dormlog'))
        || '';
      const dormlogMatrix = dormlogSheetName ? XLSX.utils.sheet_to_json(wb.Sheets[dormlogSheetName], { header: 1, defval: '' }) : [];

      if (!dailyRows.length && !confirmRows.length && !gateRows.length && !pickupRows.length && !dormlogMatrix.length) {
        throw new Error('ไม่พบแท็บที่รองรับ (เช็คชื่อรายวัน / ยืนยันแต่ละขั้น / ป้อมยาม / ผู้มารับ / dormlog)');
      }

      // โหลดรายชื่อนักเรียนปัจจุบันครบทั้ง 8 ถัง (6 หอ + ไป-กลับ + เรียนตามบ้าน)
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
        if (!this.isValidRecorderId(em)) return;
        const low = em.toLowerCase();
        if (!staffByEmail.has(low)) {
          const cur = unmatchedEmailMap.get(low) || { email: em, low, sheets: new Set(), count: 0 };
          cur.sheets.add(shName);
          cur.count++;
          unmatchedEmailMap.set(low, cur);
        }
      };

      const feverTh = Number(this.getCfg().feverThreshold) || 37.5;
      const lateTime = this.getCfg().lateTime || '08:00';

      // แยกข้อมูลผิดปกติ (tempLow < 35°C vs tempFever >= feverTh)
      const anomGate = [];
      const anomTempLow = [];
      const anomTempFever = [];
      const anomConflict = [];
      const anomPair = [];

      const dormDaysMap = new Map();
      const dutyDaysMap = new Map();
      const gateDaysMap = new Map();
      const dailyDateSidSet = new Set();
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

        const isHomeStatus = this.isAtHomeExcelStatus(rawStatus);
        const rawStatusCode = isHomeStatus ? 'AT_HOME' : 'IN_SCHOOL';
        let eventStatusCode = rawStatusCode;
        let conflictReason = '';
        if (eInOut === 'กลับบ้าน') {
          eventStatusCode = 'AT_HOME';
          if (!isHomeStatus) conflictReason = `เย็นระบุ "กลับบ้าน" แต่ช่องสถานะเป็น "${rawStatus || 'อยู่โรงเรียน'}"`;
        } else if (eInOut === 'เพิ่งมา') {
          eventStatusCode = 'IN_SCHOOL';
          if (isHomeStatus) conflictReason = `เย็นระบุ "เพิ่งมา" แต่ช่องสถานะเป็น "${rawStatus}"`;
        } else if (mInOut === 'กลับบ้าน') {
          eventStatusCode = 'AT_HOME';
          if (!isHomeStatus) conflictReason = `เช้าระบุ "กลับบ้าน" แต่ช่องสถานะเป็น "${rawStatus || 'อยู่โรงเรียน'}"`;
        }

        const parseTemp = (val, label, periodKey) => {
          if (val === '' || val === null || val === undefined) return '';
          const n = parseFloat(String(val).trim());
          if (isNaN(n)) return '';
          const tStr = n.toFixed(1);
          const rowKey = `${date}__${dormId}__${sid}`;
          if (n < 35.0) {
            anomTempLow.push({
              id: `tpl_${rowKey}_${periodKey}`,
              tempKey: `${rowKey}__${periodKey}`,
              periodKey,
              date, dormId, sid, name,
              reason: `อุณหภูมิ${label}ต่ำกว่า 35.0°C (${tStr}°C) — อาจวัดหรือพิมพ์ผิด`,
              include: true
            });
          } else if (n >= feverTh) {
            anomTempFever.push({
              id: `tpf_${rowKey}_${periodKey}`,
              tempKey: `${rowKey}__${periodKey}`,
              periodKey,
              date, dormId, sid, name,
              reason: n >= 39.5 ? `ไข้สูง${label} (${tStr}°C)` : `มีไข้${label} (${tStr}°C)`,
              include: true
            });
          }
          return tStr;
        };
        const mTemp = parseTemp(r['อุณหภูมิเช้า'], 'เช้า', 'morning');
        const eTemp = parseTemp(r['อุณหภูมิเย็น'], 'เย็น', 'evening');
        if (mTemp) bucket.morningTemps[sid] = mTemp;
        if (eTemp) bucket.eveningTemps[sid] = eTemp;

        const rowKey = `${date}__${dormId}__${sid}`;
        if (conflictReason) {
          const evParts = [
            `สถานะ: ${rawStatus || '(ว่าง)'}`,
            mInOut ? `เช้า: ${mInOut}` : '',
            eInOut ? `เย็น: ${eInOut}` : '',
            (mTemp || eTemp) ? `อุณหภูมิ ${mTemp ? `เช้า ${mTemp}°C` : ''}${mTemp && eTemp ? '/' : ''}${eTemp ? `เย็น ${eTemp}°C` : ''}` : 'ไม่มีอุณหภูมิ',
            `ส่งเช้า${sMorningOut ? '✓' : '—'} รับเช้า${sMorningIn ? '✓' : '—'} ส่งเย็น${sEveningOut ? '✓' : '—'} รับเย็น${sEveningIn ? '✓' : '—'}`,
            recTime ? `${recTime} น.` : ''
          ].filter(Boolean);
          anomConflict.push({
            id: `cf_${rowKey}`,
            rowKey,
            date, dormId, sid, name,
            reason: conflictReason,
            evidenceText: evParts.join(' · '),
            rawStatusLabel: rawStatus || 'อยู่โรงเรียน',
            rawStatusCode,
            eventStatusCode,
            mInOut, eInOut, mTemp, eTemp,
            overrideMode: null,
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

      // 2) แปลงแท็บ "ยืนยันแต่ละขั้น"
      confirmRows.forEach(r => {
        const date = this.parseExcelDateISO(r['วันที่']);
        const dormRaw = String(r['เรือนนอน'] || '').trim();
        const dormId = this.parseExcelDormId(dormRaw);
        const step = String(r['ขั้น'] || '').trim();
        const byRaw = String(r['ผู้ยืนยัน'] || '').trim();
        const hhmm = this.parseExcelTimeHHMM(r['เวลา']) || '';
        if (!date || !dormId || !step) return;

        allDatesSet.add(date);
        trackEmail(byRaw, 'ยืนยันส่ง–รับนักเรียน');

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

      // 3) แปลงแท็บ "ผู้มารับ"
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

      // 4) แปลงแท็บ "ป้อมยาม"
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
        const gObj = gateDaysMap.get(date);
        const status = depT ? 'DEPARTED' : 'ARRIVED';
        const isLate = Boolean(arrT && arrT > lateTime);
        gObj.records[sid] = {
          status,
          arrivedAt: arrT,
          departedAt: depT,
          isLate,
          actorRaw: byRaw,
          note: 'นำเข้าจากประวัติ Excel'
        };
      });

      // 5) แปลงแท็บ "dormlog" (รองรับทั้งข้อความล้วนและ JSON object จาก Firebase backup + กัน JSON หลุดเข้าชื่อผู้บันทึก)
      const dormlogDaysMap = new Map();
      const dormlogStudentNotes = [];
      let dormlogJsonNoNoteSkipped = 0;
      const headerMap = this.detectDormlogHeaderMap(dormlogMatrix);
      const isEmailStr = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
      const isPeriodWord = (s) => /^(เช้า|เย็น|กลางวัน|กลางคืน|ดึก|รอบเช้า|รอบเย็น)$/.test(s);
      const isHeaderWord = (s) => /^(บันทึก|ข้อความ|โน้ต|note|dailynote|text|log|ผู้บันทึก|updatedby|author|วันที่|date|เรือนนอน|หอนอน|เวลา|timestamp)$/i.test(s);
      const isTeacherName = (s) => /^(ครู|นาย|นาง|นางสาว|น\.ส\.|ว่าที่|ดร\.|ผอ\.|รอง)/.test(s) && !s.includes('\n') && s.length <= 45;

      const classifyRestCols = (row, usedIdxSet, preferFirstTextAsNote = false) => {
        let byRaw = '';
        let timeHHMM = '';
        let atMs = 0;
        let tsDateISO = '';
        let periodWord = '';
        const textCandidates = [];

        for (let c = 0; c < row.length; c++) {
          if (usedIdxSet.has(c)) continue;
          const rawVal = row[c];
          const strVal = String(rawVal ?? '').trim();
          if (!strVal || this.isJsonLikeString(strVal)) continue;
          if (isEmailStr(strVal)) {
            if (!byRaw) byRaw = strVal;
            continue;
          }
          const ts = this.parseDormlogTimestamp(rawVal);
          if (ts.ms || ts.timeHHMM) {
            if (ts.ms && !atMs) atMs = ts.ms;
            if (ts.timeHHMM && !timeHHMM) timeHHMM = ts.timeHHMM;
            if (ts.dateISO && !tsDateISO) tsDateISO = ts.dateISO;
            continue;
          }
          if (this.parseStrictDormId(strVal)) continue;
          if (this.isStandaloneDateCell(rawVal)) continue;
          if (/^\d+$/.test(strVal)) continue;
          if (isPeriodWord(strVal)) {
            if (!periodWord) periodWord = strVal;
            continue;
          }
          if (isHeaderWord(strVal)) continue;
          textCandidates.push({ idx: c, val: strVal });
        }

        let noteText = '';
        if (textCandidates.length === 1) {
          noteText = textCandidates[0].val;
        } else if (textCandidates.length >= 2) {
          const teacherIdx = !byRaw ? textCandidates.findIndex(t => isTeacherName(t.val)) : -1;
          if (teacherIdx >= 0 && textCandidates.length === 2) {
            byRaw = textCandidates[teacherIdx].val;
            noteText = textCandidates[teacherIdx === 0 ? 1 : 0].val;
          } else if (preferFirstTextAsNote && textCandidates[0].val.length + 8 >= textCandidates[1].val.length) {
            noteText = textCandidates[0].val;
            if (!byRaw && this.isValidRecorderId(textCandidates[1].val)) byRaw = textCandidates[1].val;
          } else {
            const sortedByLen = [...textCandidates].sort((a, b) => b.val.length - a.val.length);
            noteText = sortedByLen[0].val;
            if (!byRaw) {
              const other = sortedByLen.find(x => x.idx !== sortedByLen[0].idx);
              if (other && other.val.length <= 50 && this.isValidRecorderId(other.val)) byRaw = other.val;
            }
          }
        }
        return { noteText, byRaw, timeHHMM, atMs, tsDateISO, periodWord };
      };

      const pushDormlogEntry = (dlDate, dlDormId, rawNoteVal, rawByVal, timeVal, msVal) => {
        const cleanNote = this.normalizeDormlogNoteText(rawNoteVal);
        if (!dlDate || !dlDormId || !cleanNote || this.isJsonLikeString(cleanNote)) return;
        const cleanBy = this.isValidRecorderId(rawByVal) ? String(rawByVal).trim() : '';
        if (isHeaderWord(cleanNote) && (!cleanBy || isHeaderWord(cleanBy))) return;

        allDatesSet.add(dlDate);
        if (cleanBy) trackEmail(cleanBy, 'dormlog');

        const dlKey = `${dlDate}_${dlDormId}`;
        if (!dormlogDaysMap.has(dlKey)) {
          dormlogDaysMap.set(dlKey, { key: dlKey, date: dlDate, dormId: dlDormId, entries: [] });
        }
        const bucket = dormlogDaysMap.get(dlKey).entries;
        const normKey = cleanNote.replace(/\s+/g, ' ').trim();
        const dupIdx = bucket.findIndex(e => e.note.replace(/\s+/g, ' ').trim() === normKey);
        if (dupIdx >= 0) {
          // รวมข้อมูล metadata (เวลา/ผู้บันทึก) แทนการแสดงซ้ำ
          if (!bucket[dupIdx].byRaw && cleanBy) bucket[dupIdx].byRaw = cleanBy;
          if (!bucket[dupIdx].timeHHMM && timeVal) bucket[dupIdx].timeHHMM = timeVal;
          if (!bucket[dupIdx].at && msVal) bucket[dupIdx].at = msVal;
          return;
        }
        bucket.push({ note: cleanNote, byRaw: cleanBy, timeHHMM: timeVal || '', at: msVal || 0 });
      };

      dormlogMatrix.forEach((row, rIdx) => {
        if (!Array.isArray(row)) return;
        if (headerMap && rIdx <= headerMap.headerRowIdx) return;
        if (!row.some(cell => String(cell ?? '').trim() !== '')) return;

        // 0) ตรวจจับและแกะคอลัมน์ที่เป็น JSON string ทั้งหมดในแถวก่อน เพื่อไม่ให้ JSON ดิบหลุดเข้า noteText หรือ byRaw
        const jsonColIdxs = new Set();
        const jsonEntries = [];
        const jsonMeta = { byRaw: '', timeHHMM: '', atMs: 0, dateISO: '' };
        for (let c = 0; c < row.length; c++) {
          const parsedCell = this.extractDormlogFromJsonCell(row[c]);
          if (parsedCell.isJson) {
            jsonColIdxs.add(c);
            parsedCell.entries.forEach(e => jsonEntries.push(e));
            if (!jsonMeta.byRaw && parsedCell.meta.byRaw) jsonMeta.byRaw = parsedCell.meta.byRaw;
            if (!jsonMeta.timeHHMM && parsedCell.meta.timeHHMM) jsonMeta.timeHHMM = parsedCell.meta.timeHHMM;
            if (!jsonMeta.atMs && parsedCell.meta.atMs) jsonMeta.atMs = parsedCell.meta.atMs;
            if (!jsonMeta.dateISO && parsedCell.meta.dateISO) jsonMeta.dateISO = parsedCell.meta.dateISO;
          }
        }

        let date = '';
        let dormId = '';
        let noteText = '';
        let byRaw = '';
        let timeHHMM = '';
        let atMs = 0;

        if (headerMap) {
          if (headerMap.pathCol >= 0 && !jsonColIdxs.has(headerMap.pathCol)) {
            const pk = this.parseDormlogPathKey(row[headerMap.pathCol]);
            if (pk) { date = pk.date; dormId = pk.dormId; }
          }
          if (!date && headerMap.dateCol >= 0 && !jsonColIdxs.has(headerMap.dateCol)) {
            date = this.parseExcelDateISO(row[headerMap.dateCol]);
          }
          if (!dormId && headerMap.dormCol >= 0 && !jsonColIdxs.has(headerMap.dormCol)) {
            dormId = this.parseExcelDormId(row[headerMap.dormCol]);
          }
          if (headerMap.noteCol >= 0 && !jsonColIdxs.has(headerMap.noteCol)) {
            const cand = String(row[headerMap.noteCol] ?? '').trim();
            if (!this.isJsonLikeString(cand)) noteText = cand;
          }
          if (headerMap.byCol >= 0 && !jsonColIdxs.has(headerMap.byCol)) {
            const cand = String(row[headerMap.byCol] ?? '').trim();
            if (this.isValidRecorderId(cand)) byRaw = cand;
          }
          if (headerMap.timeCol >= 0 && !jsonColIdxs.has(headerMap.timeCol)) {
            const ts = this.parseDormlogTimestamp(row[headerMap.timeCol]);
            timeHHMM = ts.timeHHMM || '';
            atMs = ts.ms || 0;
            if (!date && ts.dateISO) date = ts.dateISO;
          }
          if (!timeHHMM && headerMap.periodCol >= 0 && !jsonColIdxs.has(headerMap.periodCol)) {
            const pv = String(row[headerMap.periodCol] ?? '').trim();
            if (/เย็น|ค่ำ|ดึก|กลางคืน/.test(pv)) timeHHMM = '18:00';
            else if (/เช้า/.test(pv)) timeHHMM = '08:00';
          }
        }

        // Fallback 1: หา pathKey (YYYY-MM-DD_dorm หรือ dailyDormPrivate/...) จากทุกคอลัมน์ที่ไม่ใช่ JSON
        let usedMetaIdxs = new Set([...jsonColIdxs]);
        if (!date || !dormId) {
          for (let c = 0; c < row.length; c++) {
            if (jsonColIdxs.has(c)) continue;
            const pk = this.parseDormlogPathKey(row[c]);
            if (pk) { date = pk.date; dormId = pk.dormId; usedMetaIdxs.add(c); break; }
          }
        }

        // Fallback 2: แยกคอลัมน์วันที่ + คอลัมน์หอนอน อยู่ตรงไหนก็ได้
        if (!date || !dormId) {
          let dateIdx = -1, dormIdx = -1;
          for (let c = 0; c < row.length; c++) {
            if (jsonColIdxs.has(c)) continue;
            if (!date && this.isStandaloneDateCell(row[c])) {
              date = this.parseExcelDateISO(row[c]);
              dateIdx = c;
              usedMetaIdxs.add(c);
            }
          }
          for (let c = 0; c < row.length; c++) {
            if (jsonColIdxs.has(c) || c === dateIdx) continue;
            if (!dormId) {
              const dm = this.parseStrictDormId(row[c]);
              if (dm) { dormId = dm; dormIdx = c; usedMetaIdxs.add(c); break; }
            }
          }
          if (!date && dormId && jsonMeta.dateISO) {
            date = jsonMeta.dateISO;
          }
          if (!date && dormId) {
            for (let c = 0; c < row.length; c++) {
              if (jsonColIdxs.has(c) || c === dormIdx) continue;
              const ts = this.parseDormlogTimestamp(row[c]);
              if (ts.dateISO) {
                date = ts.dateISO;
                if (!timeHHMM) timeHHMM = ts.timeHHMM || '';
                if (!atMs) atMs = ts.ms || 0;
                usedMetaIdxs.add(c);
                break;
              }
            }
          }
        }

        // กรณีพบ entry ที่แกะจาก JSON (มี note จริง)
        if (jsonEntries.length > 0) {
          const rest = classifyRestCols(row, usedMetaIdxs, true);
          const fallbackBy = byRaw || rest.byRaw || jsonMeta.byRaw || '';
          const fallbackTime = timeHHMM || rest.timeHHMM || jsonMeta.timeHHMM || '';
          const fallbackMs = atMs || rest.atMs || jsonMeta.atMs || 0;
          jsonEntries.forEach(je => {
            const entDate = date || je.dateISO || jsonMeta.dateISO;
            if (!entDate || !dormId) return;
            pushDormlogEntry(
              entDate,
              dormId,
              je.note,
              je.byRaw || fallbackBy,
              je.timeHHMM || fallbackTime,
              je.atMs || fallbackMs
            );
          });
          // เผื่อมีข้อความบันทึกธรรมดาที่ต่างจาก JSON อยู่ในคอลัมน์อื่นของแถวเดียวกัน
          if (noteText && date && dormId) {
            pushDormlogEntry(date, dormId, noteText, fallbackBy, fallbackTime, fallbackMs);
          }
          return;
        }

        // กรณีไม่ใช่ JSON note (อาจเป็นแถวข้อความล้วน หรือแถว JSON ที่มีแต่ behavior/maid/shift ไม่มี note)
        if (!noteText) {
          const rest = classifyRestCols(row, usedMetaIdxs, true);
          noteText = rest.noteText;
          if (!byRaw) byRaw = rest.byRaw;
          if (!timeHHMM) timeHHMM = rest.timeHHMM;
          if (!atMs) atMs = rest.atMs;
          if (!timeHHMM && rest.periodWord) {
            if (/เย็น|ค่ำ|ดึก|กลางคืน/.test(rest.periodWord)) timeHHMM = '18:00';
            else if (/เช้า/.test(rest.periodWord)) timeHHMM = '08:00';
          }
        }

        // ผสานข้อมูล metadata จากคอลัมน์ JSON (ถ้ามีแถวแบบ [path, plainNote, jsonMeta])
        if (!byRaw && jsonMeta.byRaw) byRaw = jsonMeta.byRaw;
        if (!timeHHMM && jsonMeta.timeHHMM) timeHHMM = jsonMeta.timeHHMM;
        if (!atMs && jsonMeta.atMs) atMs = jsonMeta.atMs;
        if (!timeHHMM && !atMs && row.length > 4 && !jsonColIdxs.has(4)) {
          const tsE = this.parseDormlogTimestamp(row[4]);
          if (tsE.ms || tsE.timeHHMM) { timeHHMM = tsE.timeHHMM; atMs = tsE.ms; }
        }

        if (!noteText || !date || !dormId) {
          if (jsonColIdxs.size > 0) dormlogJsonNoNoteSkipped++;
          return;
        }

        pushDormlogEntry(date, dormId, noteText, byRaw, timeHHMM, atMs);
      });

      const dormlogDebug = (dormlogSheetName && dormlogMatrix.length > 0 && dormlogDaysMap.size === 0 && dormlogJsonNoNoteSkipped === 0)
        ? {
            sheetName: dormlogSheetName,
            rowCount: dormlogMatrix.length,
            sampleRows: dormlogMatrix
              .filter(r => Array.isArray(r) && r.some(c => String(c ?? '').trim() !== ''))
              .slice(0, 3)
              .map(r => r.slice(0, 6).map((c, idx) => `${String.fromCharCode(65 + idx)}: ${String(c ?? '').replace(/\s+/g, ' ').trim().slice(0, 42)}`))
          }
        : null;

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
        // ค่าเริ่มต้น: "ตัดชื่อเด็กป่วยออก" (generic) + พรีวิวแก้ไขได้ทันที + ปักหมุดเป็นค่าเริ่มต้น!
        dlDay.generalMode = 'generic';
        dlDay.generalTextGeneric = dlDay.genericOnlyText;
        dlDay.generalTextFull = fullOriginalDisplay;
        dlDay.generalNoteText = dlDay.genericOnlyText;
        dlDay.saveGeneral = true;
        dlDay.deleted = false;
        dlDay.pinned = true;
        dlDay.pinExpanded = false;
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
        dormlogDebug,
        studentsByDorm,
        studentById,
        unmatchedStudents: Array.from(unmatchedStuMap.values()).map(x => ({ ...x, sheets: Array.from(x.sheets) })),
        homeschoolStudents: Array.from(homeschoolMatchedMap.values()).map(x => ({ ...x, sheets: Array.from(x.sheets) })),
        unmatchedEmails: Array.from(unmatchedEmailMap.values()).map(x => ({ ...x, sheets: Array.from(x.sheets) })),
        emailOverrides: {},
        anomalies: {
          gate: anomGate,
          tempLow: anomTempLow,
          tempFever: anomTempFever,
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
          conflictRule: 'status', // 'status' | 'event'
          missingAsAtHome: true,
          blankAsAtHome: true,
          updateRollup: true,
          updateCurrentStatus: false
        }
      };

      const dlNeedsReview = dormlogStudentNotes.some(x => this.isDormlogNoteNeedsReview(x));
      this._attImportStep = 1;
      this._attImportOpen = {
        stu: false,
        hs: false,
        email: unmatchedEmailMap.size > 0,
        gate: false,
        tempLow: false,
        tempFever: false,
        conflict: anomConflict.length > 0 && anomConflict.length <= 10,
        pair: false,
        infoGroup: false
      };
      this._attImportShowAll = { dormlog: false, gate: false, tempLow: false, tempFever: false, conflict: false, pair: false };
      this._attImportDormlogFilter = dlNeedsReview ? 'review' : 'all';
      this._attImportConflictFilter = 'all';
      this._attImportCompletingDayKeys = new Set();
      this._attImportOverwritePreview = null;
      this.renderAttendanceExcelImportSheet(true);
    } catch (err) {
      this.toast(`อ่านไฟล์ Excel ไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.syncBusy = false;
      this.hideLoadingOverlay();
      this.render();
    }
  },

  renderAttendanceExcelImportSheet(resetScroll = false) {
    const p = this._attImportPlan;
    if (!p) return;
    const prevScroll = resetScroll ? 0 : (document.getElementById('attImportScrollBody')?.scrollTop || 0);
    const o = p.opts;
    const op = this._attImportOpen;
    const sa = this._attImportShowAll;
    const hasDormlog = Boolean(p.counts.dormlogRows);
    const curStep = (this._attImportStep === 2 && !hasDormlog) ? 3 : (this._attImportStep || 1);
    this._attImportStep = curStep;

    const dlSt = this.getDormlogStats();
    const issueCnt = this.getActionableIssuesCount();
    const cfStats = this.getConflictStats();
    const infoCount = (p.unmatchedStudents?.length || 0)
      + (p.homeschoolStudents?.length || 0)
      + (p.anomalies.tempFever?.length || 0)
      + (p.anomalies.pair?.length || 0);
    const staffOpts = (this.staffList || []).filter(u => u.name).map(u => u.name).sort((a, b) => a.localeCompare(b, 'th'));

    const renderSimpleAnomRow = (key, icon, tone, title, helperNote, list) => {
      if (!list.length) return '';
      const isOpen = Boolean(op[key]);
      const incCnt = list.filter(x => x.include !== false).length;
      const limit = sa[key] ? list.length : 50;
      const iconCls = tone === 'danger' ? 'bg-rose-50 text-rose-600' : tone === 'warn' ? 'bg-amber-50 text-amber-700' : 'bg-[#E6F1F4] text-[#3F8897]';
      return `
        <div>
          <button type="button" onclick="APP._attImportOpen['${key}']=!APP._attImportOpen['${key}'];APP.renderAttendanceExcelImportSheet();" class="w-full px-3.5 py-3 flex items-center justify-between gap-2.5 text-left active:bg-[#F2F7FD] transition">
            <div class="flex items-center gap-3 min-w-0">
              <span class="w-8 h-8 rounded-[10px] ${iconCls} flex items-center justify-center shrink-0"><i data-lucide="${icon}" class="w-4 h-4"></i></span>
              <div class="min-w-0">
                <p class="font-semibold text-[13px] text-ink truncate">${title}</p>
                ${helperNote ? `<p class="text-[10.5px] text-muted truncate">${helperNote}</p>` : ''}
              </div>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <span id="attAnomBadge_${key}" class="text-[11px] font-bold text-muted tnums">นำเข้า ${incCnt}/${list.length}</span>
              <i data-lucide="${isOpen ? 'chevron-up' : 'chevron-down'}" class="w-4 h-4 text-muted opacity-60"></i>
            </div>
          </button>
          ${isOpen ? `
            <div class="px-3.5 pb-3 pt-2 border-t border-line/50 bg-[#FAFBFD] space-y-2 text-[11px]">
              <div class="flex items-center justify-between gap-1.5">
                <span class="text-[10.5px] text-muted">ติ๊ก ✓ = นำเข้า · เอาติ๊กออก = ข้าม</span>
                <div class="flex items-center gap-1.5 shrink-0">
                  <button type="button" onclick="APP.setAllAttAnomGroup('${key}', true)" class="px-2 py-1 rounded-lg bg-white border border-line font-semibold text-ink text-[10.5px]">นำเข้าทั้งหมด</button>
                  <button type="button" onclick="APP.setAllAttAnomGroup('${key}', false)" class="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 font-semibold text-[10.5px]">ข้ามทั้งหมด</button>
                </div>
              </div>
              <div class="max-h-56 overflow-y-auto space-y-1.5 pr-0.5">
                ${list.slice(0, limit).map((item, idx) => {
                  const on = item.include !== false;
                  return `
                    <label id="attAnomCard_${key}_${idx}" style="opacity:${on ? '1' : '0.52'};" class="p-2.5 rounded-xl bg-white border border-line/60 flex items-start gap-2 cursor-pointer transition">
                      <input id="attAnomCb_${key}_${idx}" type="checkbox" ${on ? 'checked' : ''} onchange="APP.toggleAttAnomItem('${key}', ${idx}, this.checked)" class="w-4 h-4 mt-0.5 accent-[#203A3C] shrink-0" />
                      <div class="min-w-0 flex-1 space-y-0.5">
                        <div class="flex items-center justify-between gap-2">
                          <b class="text-ink truncate">${esc(item.sid)} · ${esc(item.name || '-')}</b>
                          <div class="flex items-center gap-1 shrink-0">
                            <span id="attAnomSkip_${key}_${idx}" class="${on ? 'hidden' : ''} px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 font-bold text-[9.5px]">ข้าม</span>
                            <span class="text-muted tnums">${formatThaiDate(item.date)}</span>
                          </div>
                        </div>
                        <p class="text-muted leading-snug">${esc(item.reason)}</p>
                      </div>
                    </label>
                  `;
                }).join('')}
                ${list.length > limit ? `
                  <button type="button" onclick="APP._attImportShowAll['${key}']=true;APP.renderAttendanceExcelImportSheet();" class="w-full py-1.5 rounded-xl bg-[#EBF1F6] text-ink font-bold text-[11px]">แสดงทั้งหมดอีก ${list.length - limit} รายการ</button>
                ` : ''}
              </div>
            </div>
          ` : ''}
        </div>
      `;
    };

    const renderConflictSection = () => {
      const list = p.anomalies.conflict || [];
      if (!list.length) return '';
      const isOpen = Boolean(op.conflict);
      const cfFilter = this._attImportConflictFilter || 'all';
      const indexed = list.map((item, idx) => ({ item, idx }));
      const shown = cfFilter === 'custom' ? indexed.filter(x => Boolean(x.item.overrideMode)) : indexed;
      const limit = sa.conflict ? shown.length : 40;

      return `
        <div>
          <button type="button" onclick="APP._attImportOpen.conflict=!APP._attImportOpen.conflict;APP.renderAttendanceExcelImportSheet();" class="w-full px-3.5 py-3 flex items-center justify-between gap-2.5 text-left active:bg-[#F2F7FD] transition">
            <div class="flex items-center gap-3 min-w-0">
              <span class="w-8 h-8 rounded-[10px] bg-amber-50 text-amber-700 flex items-center justify-center shrink-0"><i data-lucide="git-compare" class="w-4 h-4"></i></span>
              <div class="min-w-0">
                <p class="font-semibold text-[13px] text-ink truncate">สถานะขัดแย้ง: กลับบ้าน / เพิ่งมา (${cfStats.total})</p>
                <p class="text-[10.5px] text-muted truncate tnums">ผลลัพธ์: อยู่ รร. ${cfStats.inSchool} · กลับบ้าน ${cfStats.atHome}${cfStats.skip ? ` · ข้าม ${cfStats.skip}` : ''}${cfStats.customCnt ? ` · ปรับเอง ${cfStats.customCnt}` : ''}</p>
              </div>
            </div>
            <i data-lucide="${isOpen ? 'chevron-up' : 'chevron-down'}" class="w-4 h-4 text-muted opacity-60 shrink-0"></i>
          </button>

          <!-- แสดงตัวเลือกกติกาหลักให้เห็นเลยบนแถว ไม่ซ่อน! -->
          <div class="px-3.5 pb-2.5 bg-white flex items-center justify-between gap-2 flex-wrap">
            <div class="bg-[#EBF1F6] p-0.5 rounded-xl inline-grid grid-cols-2 gap-0.5">
              <button type="button" onclick="APP.setConflictGlobalRule('status')" class="px-2.5 py-1 rounded-lg text-[10.5px] transition ${o.conflictRule==='status'?'bg-white text-ink font-bold shadow-sm':'text-muted font-semibold'}">ยึดช่องสถานะ (แนะนำ)</button>
              <button type="button" onclick="APP.setConflictGlobalRule('event')" class="px-2.5 py-1 rounded-lg text-[10.5px] transition ${o.conflictRule==='event'?'bg-white text-ink font-bold shadow-sm':'text-muted font-semibold'}">ยึดช่องกลับบ้าน/เพิ่งมา</button>
            </div>
            ${cfStats.customCnt ? `<button type="button" onclick="APP.resetAllConflictOverrides()" class="text-[10.5px] font-bold text-[#3F8897]">รีเซตที่ปรับเอง (${cfStats.customCnt})</button>` : `<button type="button" onclick="APP._attImportOpen.conflict=!APP._attImportOpen.conflict;APP.renderAttendanceExcelImportSheet();" class="text-[10.5px] font-bold text-[#3F8897]">${isOpen ? 'ซ่อนรายคน' : 'ปรับรายคน'}</button>`}
          </div>

          ${isOpen ? `
            <div class="px-3.5 pb-3 pt-2 border-t border-line/50 bg-[#FAFBFD] space-y-2 text-[11px]">
              ${cfStats.customCnt ? `
                <div class="flex items-center gap-1.5">
                  <button type="button" onclick="APP._attImportConflictFilter='all';APP.renderAttendanceExcelImportSheet();" class="px-2.5 py-1 rounded-lg font-bold text-[10.5px] ${cfFilter==='all'?'bg-[#203A3C] text-white':'bg-white border border-line text-ink'}">ทั้งหมด (${cfStats.total})</button>
                  <button type="button" onclick="APP._attImportConflictFilter='custom';APP.renderAttendanceExcelImportSheet();" class="px-2.5 py-1 rounded-lg font-bold text-[10.5px] ${cfFilter==='custom'?'bg-[#3F8897] text-white':'bg-white border border-line text-ink'}">ปรับเอง (${cfStats.customCnt})</button>
                </div>
              ` : ''}
              <div class="max-h-72 overflow-y-auto space-y-2 pr-0.5">
                ${shown.slice(0, limit).map(({ item, idx }) => {
                  const dmMeta = getDorm(item.dormId);
                  const outcome = this.resolveConflictOutcome(item);
                  const isCustom = Boolean(item.overrideMode);
                  return `
                    <div class="p-2.5 rounded-xl bg-white border ${isCustom ? 'border-[#3F8897]/60' : 'border-line/70'} space-y-1.5">
                      <div class="flex items-center justify-between gap-2">
                        <div class="flex items-center gap-1.5 min-w-0">
                          <span class="w-2 h-2 rounded-full shrink-0" style="background:${dmMeta.main};"></span>
                          <b class="text-ink truncate">${esc(item.name || item.sid)}</b>
                          ${isCustom ? '<span class="px-1.5 py-0.5 rounded bg-[#E6F1F4] text-[#203A3C] font-bold text-[9.5px] shrink-0">ปรับเอง</span>' : ''}
                        </div>
                        <span class="text-[10.5px] text-muted tnums shrink-0">${formatThaiDate(item.date)} · หอ${esc(dmMeta.short)}</span>
                      </div>
                      <p class="text-[10.5px] text-muted leading-snug tnums">${esc(item.evidenceText)}</p>
                      <div class="flex items-center justify-between gap-1.5 pt-0.5">
                        <div class="flex items-center gap-1 flex-wrap">
                          <button type="button" onclick="APP.setConflictRowChoice(${idx}, 'IN_SCHOOL')" class="h-7 px-2.5 rounded-lg font-bold text-[10.5px] transition ${outcome==='IN_SCHOOL'?'bg-[#203A3C] text-white':'bg-[#F2F7FD] text-ink'}">${outcome==='IN_SCHOOL'?'✓ ':''}อยู่โรงเรียน</button>
                          <button type="button" onclick="APP.setConflictRowChoice(${idx}, 'AT_HOME')" class="h-7 px-2.5 rounded-lg font-bold text-[10.5px] transition ${outcome==='AT_HOME'?'bg-[#3F8897] text-white':'bg-[#F2F7FD] text-ink'}">${outcome==='AT_HOME'?'✓ ':''}กลับบ้าน</button>
                        </div>
                        <button type="button" onclick="APP.setConflictRowChoice(${idx}, 'SKIP')" class="h-7 px-2 rounded-lg font-semibold text-[10.5px] transition ${outcome==='SKIP'?'bg-rose-600 text-white':'bg-rose-50 text-rose-700'}">${outcome==='SKIP'?'✓ ข้ามแถวนี้':'ข้ามแถวนี้'}</button>
                      </div>
                    </div>
                  `;
                }).join('')}
                ${shown.length > limit ? `
                  <button type="button" onclick="APP._attImportShowAll.conflict=true;APP.renderAttendanceExcelImportSheet();" class="w-full py-1.5 rounded-xl bg-[#EBF1F6] text-ink font-bold text-[11px]">แสดงทั้งหมดอีก ${shown.length - limit} รายการ</button>
                ` : ''}
              </div>
            </div>
          ` : ''}
        </div>
      `;
    };

    const step1Html = `
      <div class="p-3.5 space-y-4 text-xs">
        <!-- แถบสรุป 5 แท็บ (สีหมึกเดียว #203A3C + โชว์ 2 หน่วยคู่กันให้เข้าใจตรงกัน) -->
        <div class="grid ${hasDormlog ? 'grid-cols-2 sm:grid-cols-5' : 'grid-cols-2 sm:grid-cols-4'} gap-2 tnums">
          <div class="bg-white rounded-2xl p-2.5 text-center border border-line/60">
            <b class="text-base text-[#203A3C] block leading-tight">${p.counts.dailyRows.toLocaleString()}</b>
            <p class="text-[10.5px] font-semibold text-ink mt-0.5">เช็คชื่อรายวัน</p>
            <p class="text-[10px] text-muted">${p.counts.dormDays} หอ×วัน</p>
          </div>
          <div class="bg-white rounded-2xl p-2.5 text-center border border-line/60">
            <b class="text-base text-[#203A3C] block leading-tight">${p.counts.confirmRows.toLocaleString()}</b>
            <p class="text-[10.5px] font-semibold text-ink mt-0.5">ยืนยันส่ง–รับ</p>
            <p class="text-[10px] text-muted">${p.counts.dutyDays} วัน</p>
          </div>
          <div class="bg-white rounded-2xl p-2.5 text-center border border-line/60">
            <b class="text-base text-[#203A3C] block leading-tight">${p.counts.gateRows.toLocaleString()}</b>
            <p class="text-[10.5px] font-semibold text-ink mt-0.5">ป้อมยาม</p>
            <p class="text-[10px] text-muted">${p.counts.gateDays} วัน</p>
          </div>
          <div class="bg-white rounded-2xl p-2.5 text-center border border-line/60">
            <b class="text-base text-[#203A3C] block leading-tight">${p.counts.pickupRows.toLocaleString()}</b>
            <p class="text-[10.5px] font-semibold text-ink mt-0.5">ผู้มารับ</p>
            <p class="text-[10px] text-muted">รายการ</p>
          </div>
          ${hasDormlog ? `
            <div class="bg-white rounded-2xl p-2.5 text-center border border-line/60 col-span-2 sm:col-span-1">
              <b class="text-base text-[#203A3C] block leading-tight">${p.counts.dormlogRows}</b>
              <p class="text-[10.5px] font-semibold text-ink mt-0.5">บันทึกหอ</p>
              <p class="text-[10px] text-muted">ป่วย ${dlSt.activeNotesInc}/${dlSt.activeNotesTotal}</p>
            </div>
          ` : ''}
        </div>

        <!-- กลุ่ม A: ต้องตรวจสอบก่อนนำเข้า -->
        <div class="space-y-1.5">
          <p class="text-[11.5px] font-bold text-muted px-2">ต้องตรวจสอบก่อนนำเข้า ${issueCnt > 0 ? `(${issueCnt})` : ''}</p>
          ${issueCnt > 0 ? `
            <section class="bg-white rounded-2xl border border-line/70 divide-y divide-line/60 overflow-hidden">
              ${p.unmatchedEmails.length ? `
                <div>
                  <button type="button" onclick="APP._attImportOpen.email=!APP._attImportOpen.email;APP.renderAttendanceExcelImportSheet();" class="w-full px-3.5 py-3 flex items-center justify-between gap-2.5 text-left active:bg-[#F2F7FD] transition">
                    <div class="flex items-center gap-3 min-w-0">
                      <span class="w-8 h-8 rounded-[10px] bg-amber-50 text-amber-700 flex items-center justify-center shrink-0"><i data-lucide="user-x" class="w-4 h-4"></i></span>
                      <div class="min-w-0">
                        <p class="font-semibold text-[13px] text-ink truncate">อีเมลครูไม่พบในระบบ (${p.unmatchedEmails.length} อีเมล)</p>
                        <p class="text-[10.5px] text-muted truncate">แตะจับคู่ชื่อครูผู้บันทึก/ผู้ยืนยัน</p>
                      </div>
                    </div>
                    <i data-lucide="${op.email ? 'chevron-up' : 'chevron-down'}" class="w-4 h-4 text-muted opacity-60 shrink-0"></i>
                  </button>
                  ${op.email ? `
                    <div class="px-3.5 pb-3 pt-2 border-t border-line/50 bg-[#FAFBFD] space-y-2 text-[11px]">
                      ${p.unmatchedEmails.map(em => `
                        <div class="p-2.5 rounded-xl bg-white border border-line/60 space-y-1">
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
              ` : ''}
              ${renderSimpleAnomRow('gate', 'clock-alert', 'warn', 'เวลาป้อมยามผิดปกติ / รหัสซ้อน', 'เอาติ๊กออก = ข้ามไม่นำเข้าแถวป้อมยามนั้น', p.anomalies.gate)}
              ${renderSimpleAnomRow('tempLow', 'thermometer-snowflake', 'danger', 'อุณหภูมิต่ำผิดปกติ (<35.0°C)', 'แยกจากเคสมีไข้แล้ว · เอาติ๊กออก = ข้ามเฉพาะค่าอุณหภูมินี้', p.anomalies.tempLow)}
              ${renderConflictSection()}
            </section>
          ` : `
            <div class="bg-white rounded-2xl border border-line/70 px-4 py-3 flex items-center gap-2.5">
              <span class="w-7 h-7 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0"><i data-lucide="check" class="w-4 h-4"></i></span>
              <p class="font-semibold text-ink/90">ไม่พบจุดติดขัดที่ต้องแก้ไขก่อนนำเข้า ✓</p>
            </div>
          `}
        </div>

        ${p.dormlogDebug ? `
          <div class="rounded-2xl bg-amber-50 border border-amber-200 px-3.5 py-3 space-y-1.5 text-[11px] text-amber-950">
            <p class="font-bold flex items-center gap-1.5">
              <i data-lucide="alert-triangle" class="w-4 h-4 text-amber-700 shrink-0"></i>
              <span>พบแท็บ "${esc(p.dormlogDebug.sheetName)}" (${p.dormlogDebug.rowCount} แถว) แต่จับคู่คอลัมน์ไม่ได้</span>
            </p>
            <p class="text-amber-900/85">ตัวอย่าง 3 แถวแรกในไฟล์ (แคปส่งให้ผู้พัฒนาดูเพื่อเพิ่มรูปแบบได้เลยค่ะ):</p>
            <div class="bg-white/85 rounded-xl p-2 space-y-1 text-[10.5px] font-mono break-all">
              ${p.dormlogDebug.sampleRows.map((sr, i) => `<p><b>แถว ${i + 1}:</b> ${esc(sr.join(' | '))}</p>`).join('')}
            </div>
          </div>
        ` : ''}

        <!-- กลุ่ม B: ข้อมูลรับทราบ (พับเก็บเป็นค่าเริ่มต้น โทนนิ่ง ไม่สาดสีแดง/ส้ม) -->
        ${infoCount > 0 ? `
          <div class="space-y-1.5">
            <button type="button" onclick="APP._attImportOpen.infoGroup=!APP._attImportOpen.infoGroup;APP.renderAttendanceExcelImportSheet();" class="w-full px-2 py-0.5 flex items-center justify-between text-left">
              <span class="text-[11.5px] font-bold text-muted tnums">ข้อมูลรับทราบเพิ่มเติม (${infoCount} รายการ · นำเข้าตามปกติ)</span>
              <span class="text-[11px] font-bold text-[#3F8897]">${op.infoGroup ? 'ซ่อน' : 'ดูรายละเอียด'}</span>
            </button>
            ${op.infoGroup ? `
              <section class="bg-white rounded-2xl border border-line/70 divide-y divide-line/60 overflow-hidden">
                ${p.unmatchedStudents.length ? `
                  <div>
                    <button type="button" onclick="APP._attImportOpen.stu=!APP._attImportOpen.stu;APP.renderAttendanceExcelImportSheet();" class="w-full px-3.5 py-3 flex items-center justify-between gap-2.5 text-left">
                      <div class="flex items-center gap-3 min-w-0">
                        <span class="w-8 h-8 rounded-[10px] bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="user-minus" class="w-4 h-4"></i></span>
                        <div class="min-w-0">
                          <p class="font-semibold text-[13px] text-ink truncate">รหัสไม่พบในทะเบียนนักเรียน (${p.unmatchedStudents.length} รหัส)</p>
                          <p class="text-[10.5px] text-muted truncate">อาจย้ายออกแล้ว · ยังนำเข้าย้อนหลังตามรหัสเดิมได้</p>
                        </div>
                      </div>
                      <i data-lucide="${op.stu ? 'chevron-up' : 'chevron-down'}" class="w-4 h-4 text-muted opacity-60 shrink-0"></i>
                    </button>
                    ${op.stu ? `
                      <div class="px-3.5 pb-3 pt-1.5 bg-[#FAFBFD] max-h-36 overflow-y-auto space-y-1 text-[11px] text-ink/85">
                        ${p.unmatchedStudents.map(u => `<p>• <b class="tnums">${esc(u.sid)}</b> ${esc(u.name)} (${esc(u.dormRaw)}) · ${u.count} แถว</p>`).join('')}
                      </div>
                    ` : ''}
                  </div>
                ` : ''}

                ${(p.homeschoolStudents || []).length ? `
                  <div>
                    <button type="button" onclick="APP._attImportOpen.hs=!APP._attImportOpen.hs;APP.renderAttendanceExcelImportSheet();" class="w-full px-3.5 py-3 flex items-center justify-between gap-2.5 text-left">
                      <div class="flex items-center gap-3 min-w-0">
                        <span class="w-8 h-8 rounded-[10px] bg-[#E6F1F4] text-[#3F8897] flex items-center justify-center shrink-0"><i data-lucide="home" class="w-4 h-4"></i></span>
                        <div class="min-w-0">
                          <p class="font-semibold text-[13px] text-ink truncate">จับคู่นักเรียน "เรียนตามบ้าน" แล้ว (${p.homeschoolStudents.length} รหัส) ✓</p>
                          <p class="text-[10.5px] text-muted truncate">อยู่ในถัง homeschool ไม่นับเป็นรหัสผิด</p>
                        </div>
                      </div>
                      <i data-lucide="${op.hs ? 'chevron-up' : 'chevron-down'}" class="w-4 h-4 text-muted opacity-60 shrink-0"></i>
                    </button>
                    ${op.hs ? `
                      <div class="px-3.5 pb-3 pt-1.5 bg-[#FAFBFD] max-h-36 overflow-y-auto space-y-1 text-[11px] text-ink/85">
                        ${p.homeschoolStudents.map(u => `<p>• <b class="tnums">${esc(u.sid)}</b> ${esc(u.name)}${u.className ? ` (${esc(u.className)})` : ''} · ${u.count} แถว</p>`).join('')}
                      </div>
                    ` : ''}
                  </div>
                ` : ''}

                ${renderSimpleAnomRow('tempFever', 'thermometer', 'info', 'นักเรียนมีไข้ / ไข้สูง (≥เกณฑ์ไข้)', 'ข้อมูลจริง · นำเข้าตามปกติ (ไม่ปนกับอุณหภูมิเพี้ยน <35°C)', p.anomalies.tempFever)}
                ${renderSimpleAnomRow('pair', 'unlink', 'info', 'ติ๊กส่ง–รับไม่ครบคู่ (ไม่มีผลต่อยอดรวม)', 'แค่ฝั่งรับไม่ได้ติ๊ก · ปล่อยนำเข้าได้ตามปกติ', p.anomalies.pair)}
              </section>
            ` : ''}
          </div>
        ` : ''}
      </div>
    `;

    const step2Html = `<div id="attDormlogPanelHost">${this.buildDormlogReviewHtml()}</div>`;

    const ovPv = this._attImportOverwritePreview;
    const step3Html = `
      <div class="p-3.5 space-y-4 text-xs">
        <!-- 1. เลือกข้อมูลที่จะนำเข้า -->
        <div class="space-y-1.5">
          <p class="text-[11.5px] font-bold text-muted px-2">ข้อมูลที่จะนำเข้า</p>
          <section class="bg-white rounded-2xl border border-line/70 divide-y divide-line/60 overflow-hidden">
            <label class="px-4 py-3 flex items-center justify-between gap-3 cursor-pointer ${p.counts.dailyRows ? '' : 'opacity-45 pointer-events-none'}">
              <div class="flex items-center gap-3 min-w-0">
                <input type="checkbox" ${o.importDaily?'checked':''} onchange="APP._attImportPlan.opts.importDaily=this.checked;APP.renderAttendanceExcelImportSheet();" class="w-4 h-4 accent-[#203A3C] shrink-0" />
                <div class="min-w-0"><p class="font-semibold text-[13px] text-ink">เช็คชื่อรายวัน</p><p class="text-[10.5px] text-muted tnums">${p.counts.dormDays} หอ×วัน (${p.counts.dailyRows.toLocaleString()} แถว)</p></div>
              </div>
            </label>
            <label class="px-4 py-3 flex items-center justify-between gap-3 cursor-pointer ${p.counts.confirmRows ? '' : 'opacity-45 pointer-events-none'}">
              <div class="flex items-center gap-3 min-w-0">
                <input type="checkbox" ${o.importConfirm?'checked':''} onchange="APP._attImportPlan.opts.importConfirm=this.checked;APP.renderAttendanceExcelImportSheet();" class="w-4 h-4 accent-[#203A3C] shrink-0" />
                <div class="min-w-0"><p class="font-semibold text-[13px] text-ink">ยืนยันส่ง–รับนักเรียน</p><p class="text-[10.5px] text-muted tnums">เช้า–เย็น ระหว่างครูหอ ↔ ครูเวร (${p.counts.confirmRows} รายการ · ${p.counts.dutyDays} วัน)</p></div>
              </div>
            </label>
            <label class="px-4 py-3 flex items-center justify-between gap-3 cursor-pointer ${p.counts.gateRows ? '' : 'opacity-45 pointer-events-none'}">
              <div class="flex items-center gap-3 min-w-0">
                <input type="checkbox" ${o.importGate?'checked':''} onchange="APP._attImportPlan.opts.importGate=this.checked;APP.renderAttendanceExcelImportSheet();" class="w-4 h-4 accent-[#203A3C] shrink-0" />
                <div class="min-w-0"><p class="font-semibold text-[13px] text-ink">ป้อมยาม</p><p class="text-[10.5px] text-muted tnums">${p.counts.gateDays} วัน (${p.counts.gateRows} แถว)</p></div>
              </div>
            </label>
            <label class="px-4 py-3 flex items-center justify-between gap-3 cursor-pointer ${p.counts.pickupRows ? '' : 'opacity-45 pointer-events-none'}">
              <div class="flex items-center gap-3 min-w-0">
                <input type="checkbox" ${o.importPickup?'checked':''} onchange="APP._attImportPlan.opts.importPickup=this.checked;APP.renderAttendanceExcelImportSheet();" class="w-4 h-4 accent-[#203A3C] shrink-0" />
                <div class="min-w-0"><p class="font-semibold text-[13px] text-ink">ผู้มารับ</p><p class="text-[10.5px] text-muted tnums">${p.counts.pickupRows} รายการ (แนบตามวันในไฟล์)</p></div>
              </div>
            </label>
            ${hasDormlog ? `
              <div class="px-4 py-3 flex items-center justify-between gap-3">
                <label class="flex items-center gap-3 min-w-0 flex-1 cursor-pointer">
                  <input type="checkbox" ${o.importDormlogDaily?'checked':''} onchange="APP._attImportPlan.opts.importDormlogDaily=this.checked;APP.renderAttendanceExcelImportSheet();" class="w-4 h-4 accent-[#203A3C] shrink-0" />
                  <div class="min-w-0"><p class="font-semibold text-[13px] text-ink">บันทึกประจำวันของหอ</p><p class="text-[10.5px] text-muted tnums"><span id="optDormlogDailyCnt">${dlSt.activeGeneralDays}/${dlSt.totalDays}</span> วัน×หอ (ค่าเริ่มต้น: ตัดชื่อเด็กป่วยออก)</p></div>
                </label>
                <button type="button" onclick="APP.setAttImportStep(2)" class="text-[11px] font-bold text-[#3F8897] shrink-0">ตรวจแก้</button>
              </div>
              <div class="px-4 py-3 flex items-center justify-between gap-3">
                <label class="flex items-center gap-3 min-w-0 flex-1 cursor-pointer">
                  <input type="checkbox" ${o.importDormlogStudent?'checked':''} onchange="APP._attImportPlan.opts.importDormlogStudent=this.checked;APP.renderAttendanceExcelImportSheet();" class="w-4 h-4 accent-[#203A3C] shrink-0" />
                  <div class="min-w-0"><p class="font-semibold text-[13px] text-ink">โน้ตป่วยรายคนจากบันทึกหอ</p><p class="text-[10.5px] text-muted tnums"><span id="optDormlogStuCnt">${dlSt.activeNotesInc}/${dlSt.activeNotesTotal}</span> รายการ</p></div>
                </label>
                <button type="button" onclick="APP.setAttImportStep(2)" class="text-[11px] font-bold text-[#3F8897] shrink-0">ตรวจแก้</button>
              </div>
            ` : ''}
          </section>
        </div>

        <!-- 2. กติกาการบันทึกข้อมูล -->
        <div class="space-y-1.5">
          <p class="text-[11.5px] font-bold text-muted px-2">กติกาการบันทึกข้อมูล</p>
          <section class="bg-white rounded-2xl border border-line/70 p-3.5 space-y-3">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button type="button" onclick="APP._attImportPlan.opts.mergeMode='safe';APP._attImportOverwritePreview=null;APP.renderAttendanceExcelImportSheet();" class="p-3 rounded-xl text-left border transition ${o.mergeMode==='safe'?'bg-[#E6F1F4] border-[#3F8897] text-[#203A3C]':'bg-[#F2F7FD] border-transparent text-muted'}">
                <p class="font-bold text-[12.5px]">${o.mergeMode==='safe'?'✓ ':''}เติมเฉพาะวันที่ยังว่าง (แนะนำ)</p>
                <p class="text-[10.5px] font-normal mt-0.5">ไม่เขียนทับข้อมูลที่มีในแอปแล้ว</p>
              </button>
              <button type="button" onclick="APP._attImportPlan.opts.mergeMode='overwrite';APP.renderAttendanceExcelImportSheet();" class="p-3 rounded-xl text-left border transition ${o.mergeMode==='overwrite'?'bg-amber-50 border-amber-400 text-amber-950':'bg-[#F2F7FD] border-transparent text-muted'}">
                <p class="font-bold text-[12.5px]">${o.mergeMode==='overwrite'?'✓ ':''}เขียนทับเฉพาะวันที่อยู่ในไฟล์</p>
                <p class="text-[10.5px] font-normal mt-0.5">ล้างยอด Snapshot เก่า (แก้ปัญหา 41/41)</p>
              </button>
            </div>

            ${o.mergeMode === 'overwrite' ? `
              <div class="p-3 rounded-xl bg-amber-50/80 border border-amber-200 space-y-2 text-[11px] text-amber-950">
                <div class="flex items-start justify-between gap-2 flex-wrap">
                  <p class="leading-snug flex-1 min-w-0">โหมดเขียนทับจะล้างและคำนวณ <b>ยอดเช็คชื่อและ Snapshot เช้า–เย็นใหม่ทั้งหมด</b> ในวันที่มีแถวอยู่ในแท็บ "เช็คชื่อรายวัน" (คงโน้ตอาการเดิมไว้)</p>
                  <button type="button" onclick="APP.loadAttOverwritePreview()" ${ovPv?.loading?'disabled':''} class="shrink-0 h-8 px-3 rounded-lg bg-white border border-amber-300 text-amber-950 font-bold text-[10.5px]">${ovPv?.loading?'กำลังเทียบ...':'ตรวจเทียบยอดเดิม↔ใหม่'}</button>
                </div>
                ${ovPv && !ovPv.loading ? (
                  ovPv.error ? `<p class="text-rose-700 font-semibold">ตรวจเทียบไม่สำเร็จ: ${esc(ovPv.error)}</p>`
                  : ovPv.items.length ? `
                    <div class="max-h-36 overflow-y-auto space-y-1 bg-white/80 rounded-lg p-2 tnums">
                      ${ovPv.items.slice(0, 20).map(it => it.zeroRows
                        ? `<p class="text-amber-900">• ${formatThaiDate(it.date)} หอ${getDorm(it.dormId).short}: ไม่มีแถวใน "เช็คชื่อรายวัน" (คงเดิม ${it.oldIn}/${it.oldTotal})</p>`
                        : `<p>• <b>${formatThaiDate(it.date)} หอ${getDorm(it.dormId).short}:</b> เดิม ${it.oldIn}/${it.oldTotal} → <b class="text-emerald-800">ใหม่ ${it.newIn}/${it.newTotal}</b> (กลับบ้าน ${it.newHome})</p>`
                      ).join('')}
                      ${ovPv.items.length > 20 ? `<p class="text-muted">...และอีก ${ovPv.items.length - 20} หอ×วัน</p>` : ''}
                    </div>
                  ` : '<p class="text-emerald-800 font-semibold">ยอดทุกวันตรงกับข้อมูลในระบบอยู่แล้วค่ะ</p>'
                ) : ''}
              </div>
            ` : ''}

            <div class="pt-1 border-t border-line/60 space-y-2.5">
              <label class="flex items-center justify-between gap-3 cursor-pointer">
                <span class="min-w-0">
                  <b class="text-ink block">เด็กในหอนอนที่ไม่มีแถวในวันนั้น → นับเป็นกลับบ้าน</b>
                  <span class="text-[10.5px] text-muted tnums">พบ ${p.counts.missingDormSlotCount || 0} ช่อง · ป้องกันยอดมาเรียนขึ้นเต็ม 100%</span>
                </span>
                <input type="checkbox" ${o.missingAsAtHome?'checked':''} onchange="APP._attImportPlan.opts.missingAsAtHome=this.checked;APP._attImportOverwritePreview=null;" class="w-5 h-5 accent-[#203A3C] shrink-0" />
              </label>
              <label class="flex items-center justify-between gap-3 cursor-pointer">
                <span class="min-w-0">
                  <b class="text-ink block">แถวที่ไม่มีการติ๊กรับ–ส่งและไม่มีอุณหภูมิ → นับเป็นกลับบ้าน</b>
                  <span class="text-[10.5px] text-muted tnums">พบ ${p.counts.blankZeroCount || 0} แถว</span>
                </span>
                <input type="checkbox" ${o.blankAsAtHome?'checked':''} onchange="APP._attImportPlan.opts.blankAsAtHome=this.checked;APP._attImportOverwritePreview=null;" class="w-5 h-5 accent-[#203A3C] shrink-0" />
              </label>
              <label class="flex items-center justify-between gap-3 cursor-pointer">
                <span class="min-w-0">
                  <b class="text-ink block">คำนวณตารางเช็คชื่อรายเดือน (A4) ให้อัตโนมัติ</b>
                  <span class="text-[10.5px] text-muted">อัปเดตสรุปรายเดือนให้ตรงกับไฟล์ทันที</span>
                </span>
                <input type="checkbox" ${o.updateRollup?'checked':''} onchange="APP._attImportPlan.opts.updateRollup=this.checked;" class="w-5 h-5 accent-[#203A3C] shrink-0" />
              </label>
            </div>
          </section>
        </div>

        <!-- 3. ขั้นสูง (พับเก็บไว้ป้องกันกดพลาด) -->
        <details class="bg-white rounded-2xl border border-line/70 px-4 py-3">
          <summary class="font-bold text-ink cursor-pointer">ตั้งค่าขั้นสูง (ใช้เฉพาะตอนเริ่มระบบครั้งแรก)</summary>
          <label class="flex items-start justify-between gap-3 pt-3 cursor-pointer text-amber-950">
            <span class="min-w-0 leading-snug">
              <b>อัปเดตสถานะหอนอนปัจจุบันจากวันล่าสุดในไฟล์</b> (${formatThaiDate(p.maxDate)})
              <span class="block text-[10.5px] text-muted mt-0.5">ปิดไว้เป็นค่าเริ่มต้นเพื่อไม่ทับงานหน้างานวันนี้ของครูหอนอน</span>
            </span>
            <input type="checkbox" ${o.updateCurrentStatus?'checked':''} onchange="APP._attImportPlan.opts.updateCurrentStatus=this.checked;" class="w-5 h-5 accent-[#203A3C] shrink-0 mt-0.5" />
          </label>
        </details>
      </div>
    `;

    const summaryLine = [
      `จะนำเข้า ${p.totalDates} วัน (${o.mergeMode === 'overwrite' ? 'เขียนทับ' : 'เติมวันว่าง'})`,
      o.importDaily ? `หอนอน ${p.counts.dormDays}` : '',
      o.importGate ? `ป้อมยาม ${p.counts.gateDays}` : '',
      (hasDormlog && o.importDormlogStudent) ? `โน้ตป่วย ${dlSt.activeNotesInc}` : '',
      cfStats.skip ? `ข้าม ${cfStats.skip}` : ''
    ].filter(Boolean).join(' · ');

    const footerHtml = curStep === 1 ? `
      <button type="button" onclick="APP.closeSheet(true)" class="plp-btn plp-btn-secondary flex-1">ยกเลิก</button>
      <button type="button" onclick="APP.setAttImportStep(${hasDormlog ? 2 : 3})" class="plp-btn plp-btn-primary flex-[1.7]">${hasDormlog ? 'ถัดไป: ตรวจบันทึกหอ →' : 'ถัดไป: ตั้งค่า & นำเข้า →'}</button>
    ` : curStep === 2 ? `
      <button type="button" onclick="APP.setAttImportStep(1)" class="plp-btn plp-btn-secondary flex-1">← ตรวจไฟล์</button>
      <button type="button" onclick="APP.setAttImportStep(3)" class="plp-btn plp-btn-primary flex-[1.7]">ถัดไป: ตั้งค่า & นำเข้า →</button>
    ` : `
      <button type="button" onclick="APP.setAttImportStep(${hasDormlog ? 2 : 1})" class="plp-btn plp-btn-secondary flex-1">${hasDormlog ? '← บันทึกหอ' : '← ตรวจไฟล์'}</button>
      <button type="button" onclick="APP.commitAttendanceExcelImport(this)" class="plp-btn plp-btn-primary flex-[1.7]">ยืนยันนำเข้าข้อมูล</button>
    `;

    this.openSheet(`
      <div class="p-4 pb-2.5 border-b border-line/60 flex items-center justify-between shrink-0 bg-white">
        <div class="min-w-0">
          <h3 class="plp-t-section text-ink truncate">นำเข้าประวัติเช็คชื่อ (.xlsx)</h3>
          <p class="text-[11px] text-muted truncate tnums">${esc(p.fileName)} · ${formatThaiDate(p.minDate)} – ${formatThaiDate(p.maxDate)} (${p.totalDates} วัน)</p>
        </div>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>

      <!-- Wizard Stepper (แตะสลับได้อิสระ) -->
      <div class="px-3.5 py-2 bg-white border-b border-line/70 shrink-0">
        <div class="bg-[#EBF1F6] p-1 rounded-2xl grid ${hasDormlog ? 'grid-cols-3' : 'grid-cols-2'} gap-1 text-[11px]">
          <button type="button" onclick="APP.setAttImportStep(1)" class="py-1.5 px-1 rounded-xl flex items-center justify-center transition ${curStep===1?'bg-white text-ink font-bold shadow-sm':'text-muted font-semibold'}">
            <span>1. ตรวจไฟล์</span>
            <span class="ml-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold tnums ${issueCnt > 0 ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-800'}">${issueCnt > 0 ? issueCnt : '✓'}</span>
          </button>
          ${hasDormlog ? `
            <button type="button" onclick="APP.setAttImportStep(2)" class="py-1.5 px-1 rounded-xl flex items-center justify-center transition ${curStep===2?'bg-white text-ink font-bold shadow-sm':'text-muted font-semibold'}">
              <span>2. บันทึกหอ</span>
              <span id="attStepBadge_2" class="ml-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold tnums ${dlSt.reviewDays > 0 ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-800'}">${dlSt.reviewDays > 0 ? dlSt.reviewDays : '✓'}</span>
            </button>
          ` : ''}
          <button type="button" onclick="APP.setAttImportStep(3)" class="py-1.5 px-1 rounded-xl flex items-center justify-center transition ${curStep===3?'bg-white text-ink font-bold shadow-sm':'text-muted font-semibold'}">
            <span>${hasDormlog ? '3. นำเข้า' : '2. นำเข้า'}</span>
          </button>
        </div>
      </div>

      <!-- พื้นที่เลื่อนหลัก (padding-top: 0 ในขั้น 2 เพื่อให้ sticky top: 0 แนบสนิทไม่มีช่องโหว่) -->
      <div id="attImportScrollBody" class="bg-[#F2F7FD] overflow-y-auto flex-1" style="${curStep===2 ? 'scroll-padding-top:210px;' : ''}">
        ${curStep === 1 ? step1Html : curStep === 2 ? step2Html : step3Html}
      </div>

      <div class="bg-white border-t border-line/70 shrink-0 sheet-safe-pb">
        ${curStep === 3 ? `<p class="px-4 pt-2.5 text-[11px] font-semibold text-muted text-center truncate tnums">${esc(summaryLine)}</p>` : ''}
        <div class="p-3.5 flex gap-2">${footerHtml}</div>
      </div>
    `, false, true, false, Boolean(hasDormlog && curStep === 2));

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
      return this.toast('กรุณาติ๊กเลือกอย่างน้อย 1 รายการก่อนนำเข้าค่ะ', 'error');
    }

    const excludedGateKeys = new Set((p.anomalies.gate || []).filter(x => x.include === false).map(x => x.gateKey));
    const excludedTempKeys = new Set([
      ...(p.anomalies.tempLow || []).filter(x => x.include === false).map(x => x.tempKey),
      ...(p.anomalies.tempFever || []).filter(x => x.include === false).map(x => x.tempKey)
    ]);

    const excludedDailyRowKeys = new Set();
    const conflictOverrides = new Map();
    (p.anomalies.conflict || []).forEach(x => {
      const out = this.resolveConflictOutcome(x);
      if (out === 'SKIP') excludedDailyRowKeys.add(x.rowKey);
      else conflictOverrides.set(x.rowKey, out);
    });
    (p.anomalies.pair || []).filter(x => x.include === false).forEach(x => excludedDailyRowKeys.add(x.rowKey));

    this.showLoadingOverlay('กำลังนำเข้าประวัติเช็คชื่อเข้าสู่ระบบ', 'กำลังยืนยันสิทธิ์และเขียนข้อมูล อย่าเพิ่งปิดหน้านี้...');
    this.syncBusy = true;
    let writtenDormDays = 0, skippedDormDays = 0, writtenDutyDays = 0, writtenGateDays = 0, writtenDormlogDays = 0, writtenDormlogNotes = 0;
    let currentWriteTarget = 'เริ่มต้นการนำเข้า';

    try {
      if (typeof FB.refreshAuthToken === 'function') {
        await FB.refreshAuthToken(true);
      }
      const feverTh = Number(this.getCfg().feverThreshold) || 37.5;
      const isSafe = o.mergeMode === 'safe';

      // 1) เขียนข้อมูลหอนอนรายวัน (เช็คชื่อรายวัน + ยืนยันส่ง–รับนักเรียน + ผู้มารับ)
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
              } else if (conflictOverrides.has(rk)) {
                filteredStatuses[sid] = conflictOverrides.get(rk);
              } else {
                filteredStatuses[sid] = eventSt;
              }
            });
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
            // แก้บั๊ก 41/41: เขียนทับทั้งก้อน statuses/temps/counts และลบ Snapshot เก่าทิ้งถ้าไม่ได้ยืนยันใหม่
            const fullPubDoc = { ...(existingPub || {}), ...pubPatch };
            if (!confM) delete fullPubDoc.morningSnapshot;
            if (!confE) delete fullPubDoc.eveningSnapshot;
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

      // 2) เขียนข้อมูลครูเวรรับเช้า / ส่งเย็น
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

      // 3) เขียนข้อมูลป้อมยาม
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

      // 4) เขียนบันทึกประจำวันของหอ (dailyDormPrivate.dailyNote)
      if (o.importDormlogDaily && (p.dormlogDays || []).length) {
        for (const dlDay of p.dormlogDays) {
          if (dlDay.deleted || dlDay.generalMode === 'none' || !dlDay.saveGeneral) continue;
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

      // 5) เขียนโน้ตป่วยรายคนจาก dormlog -> dailyDormPublic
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
        ? `, บันทึกประจำวันหอ ${writtenDormlogDays} วัน / โน้ตป่วยรายคน ${writtenDormlogNotes} รายการ`
        : '';
      await FB.logAudit(`นำเข้าไฟล์เช็คชื่อ Excel (${p.fileName}): หอนอน ${writtenDormDays} หอ×วัน (ข้ามซ้ำ ${skippedDormDays}), ยืนยันส่ง–รับ ${writtenDutyDays} วัน, ป้อมยาม ${writtenGateDays} วัน${dlLogSuffix} (ข้ามรายการผิดปกติ ${skippedAnomTotal})`).catch(() => {});
      this.closeSheet(true);
      this._attImportPlan = null;
      const summaryToast = [
        writtenDormDays ? `หอนอน ${writtenDormDays} หอ×วัน` : '',
        writtenDutyDays ? `ยืนยันส่ง–รับ ${writtenDutyDays} วัน` : '',
        writtenGateDays ? `ป้อมยาม ${writtenGateDays} วัน` : '',
        writtenDormlogDays ? `บันทึกหอ ${writtenDormlogDays} วัน` : '',
        writtenDormlogNotes ? `โน้ตป่วย ${writtenDormlogNotes} รายการ` : ''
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
