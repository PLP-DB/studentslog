/**
 * js/role-nurse.js (v4.9.26 — Sleep Report Excel Export (ป.1–ม.6 / Dorms) + Crisp Word Borders)
 * หน้างานจริงของ ครูพยาบาล (งานส่งเสริมสุขภาพ)
 * - Anti-Flicker: scheduleRender() Coalescing, Delayed Skeleton 180ms, ตรึงแถบสมุดบัตร ปชช. + แถบวันไม่กระโดด
 * - สมุดบัตร ปชช. 6 หอ: แถบสรุป 1 บรรทัดด้านบนสุด + ช่องแก้จำนวนบัตรที่นับได้จริง + โน้ตพยาบาล
 * - เรือนพยาบาล: เฝ้าระวังค้างจนกว่าผู้ปกครองรับกลับหรือกดจบเฝ้าระวัง + กล่องโรคติดต่อเฉพาะ
 *   + แทรกเวลาอาการระหว่างพัก + ถามเวลารับเคสย้อนหลังเมื่อเปิดเคสข้ามสถานะ
 * - Formal LINE & Export PNG: แสดงช่อง "การดูแล / รักษา" แทนอาการเสมอ + การ์ด PNG โฉมเว็บแอปพร้อมรูปนักเรียน + เลือกชื่อได้
 * - คัดกรอง: ไม่บันทึกเวลาตอนเรียกคิว เริ่มจับเวลาเมื่อมาถึงจริง + ดึงไข้/อาการเช้า–เย็น 6 หอ & ป้อมยาม + ปุ่มย้อนกลับ
 * - เฝ้าระวังโรค: ใช้โครงสร้าง Array surveillanceDiseases (threshold/windowDays) ตรงกับ shared-utils + ตัวกรองสถิติโปร่ง 2 แถว + Co-infection
 * - สถิติ & เฝ้าระวังโรค (Phase 1+2): กราฟ 3 โหมด + แยกโรคเดี่ยว/ร่วม + Epi-Curve + หอนอนแบบ B + Export Word (.docx) ทางการ 2 รายงาน (ครบทุกกลุ่มอาการ & ฝังกราฟ 2x)
 */
import { FB } from './firebase-core.js?v=4.9.14';
import { where } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import {
  DORMS, DAY_STUDENT_COLOR, DEFAULT_SYMPTOMS, DEFAULT_SURVEILLANCE_RULES, getSurveillanceConfig,
  esc, getDorm, todayISO, nowHHMM, addDaysISO, daysBetweenISO,
  isWeekendISO, formatThaiDate, formatThaiDateBE, getWeekId, calcSleepHours, minSleepByAge, calcParacetamolDose, avatarHTML, exportCardAsPng,
  parseKnownMultiSelect, updateMonthlyRollupCase,
  sortStudentsMap, showUndoToast, openEmergencyCardSheet,
  THAI_WEEKDAYS_SHORT, THAI_MONTHS_FULL, THAI_MONTHS_SHORT, isHolidayOrWeekend, getWeekDatesISO, formatDurationThai,
  normalizeCaseStatus, DOCTOR_SPECS, addMonthsISO, weekSwipeAttrs,
  isDateLocked, renderReadOnlyBannerHTML, formatStudentLabel, formatStudentNameHTML,
  openThaiDatePicker, openThaiTimePicker, renderSkeletonListHTML,
  plpAutoGrow, renderSearchBoxHTML, renderWeekDayRingHTML, resolveStudyRoom
} from './shared-utils.js?v=4.9.14';

const ACTIVE_STATUSES = [
  { key: 'รอตรวจ', label: 'รอตรวจ', barBg: '#EAF5D3', barText: '#203A3C', dot: '#65A30D' },
  { key: 'พักสังเกตอาการ', label: 'พักสังเกตอาการ', barBg: '#FEF0C3', barText: '#203A3C', dot: '#D97706' },
  { key: 'รอกลับห้อง/หอ', label: 'รอกลับห้อง/หอ', barBg: '#DCF0F3', barText: '#203A3C', dot: '#3F8897' },
  { key: 'รอส่งต่อบ้าน', label: 'รอส่งต่อบ้าน', barBg: '#EDE6FA', barText: '#203A3C', dot: '#7C3AED' },
  { key: 'รอส่งต่อ รพ.', label: 'รอส่งต่อ รพ.', barBg: '#FFE4E8', barText: '#9F1239', dot: '#E11D48' }
];
const CLOSED_STATUS_META = [
  { key: 'ครูรับกลับแล้ว', label: 'ครูรับกลับแล้ว', barBg: '#D5E2EC', barText: '#203A3C', dot: '#475569' },
  { key: 'ผู้ปกครองรับกลับแล้ว', label: 'ผู้ปกครองรับกลับแล้ว', barBg: '#D5E2EC', barText: '#203A3C', dot: '#475569' }
];
const CLOSED_STATUSES = CLOSED_STATUS_META.map(s => s.key);
const ALL_STATUS_META = [...ACTIVE_STATUSES, ...CLOSED_STATUS_META];
const DOWNSTREAM_STATUSES = ['รอกลับห้อง/หอ', 'รอส่งต่อบ้าน', 'รอส่งต่อ รพ.', 'ครูรับกลับแล้ว', 'ผู้ปกครองรับกลับแล้ว'];

const CARE_OPTIONS = [
  'ไป-กลับเรือนพยาบาล',
  'ดูอาการที่เรือนนอน (วันหยุด, ยามวิกาล)',
  'นอนเรือนพยาบาล',
  'ส่งต่อโรงพยาบาล (เจ็บป่วย)',
  'ส่งต่อโรงพยาบาล (นัดหมาย)',
  'ส่งต่อโรงพยาบาล (อุบัติเหตุฉุกเฉิน)',
  'ส่งกลับบ้าน',
  'ดูแลนอกเวลาราชการ (ยามวิกาล)'
];

const COMMON_SYMPTOMS_QUICK = ['ไข้', 'ไข้ร่วมกับอาการระบบทางเดินหายใจ', 'ปวดศีรษะ', 'ปวดท้อง , ท้องเสีย', 'อาเจียน', 'อุบัติเหตุ'];
const REFERRER_TYPES = ['นักเรียน', 'ผู้ปกครอง', 'ครู'];

const SCOPE_LABELS = {
  class: 'ห้องเรียนเดียวกัน',
  dorm: 'หอนอนเดียวกัน',
  dorm_or_class: 'ห้องเรียนหรือหอนอนเดียวกัน',
  school: 'ทั้งโรงเรียน'
};

function shiftHHMM(hhmm, deltaMins) {
  const parts = String(hhmm || nowHHMM()).split(':').map(Number);
  const h = isNaN(parts[0]) ? 8 : parts[0];
  const m = isNaN(parts[1]) ? 0 : parts[1];
  let total = (h * 60 + m + deltaMins) % 1440;
  if (total < 0) total += 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

// ชุดสีสดเฉพาะโหมด "ปฏิทิน" (โหมดอื่นใช้ชุดสีตาม Thai Waterlily UI เดิม)
const CALENDAR_VIVID_COLORS = {
  chai1: '#8B5CF6',
  chai2: '#0EA5E9',
  chai3: '#10B981',
  chai4: '#F59E0B',
  ying1: '#EF4444',
  ying2: '#EC4899',
  day: '#64748B'
};

// ชุดสีสำหรับกราฟคลื่นการระบาดรายวัน (Epi-Curve) กลมกลืนกับ Thai Waterlily UI
const EPI_DISEASE_COLORS = {
  'RSV': '#3F8897',
  'ไข้หวัดใหญ่สายพันธุ์ A': '#203A3C',
  'ไข้หวัดใหญ่สายพันธุ์ B': '#2B825C',
  'Covid-19': '#B35C16',
  'โรคพบร่วม': '#7A5EC2'
};
const EPI_FALLBACK_COLORS = ['#C24656', '#2B79AE', '#B54B80', '#64798A', '#0F766E'];

// ชุดสีความเข้ม 4 ระดับมาตรฐาน Thai Waterlily ใช้ร่วมกันทั้งปฏิทิน Heat Map และช่วงเวลาเคสหนาแน่น
const WATERLILY_HEAT_LEVELS = [
  { bg: '#EAF5D3', fg: '#203A3C', dark: false }, // ระดับ 1: 1–25%
  { bg: '#CDE59F', fg: '#203A3C', dark: false }, // ระดับ 2: 26–50%
  { bg: '#3F8897', fg: '#FFFFFF', dark: true },  // ระดับ 3: 51–75%
  { bg: '#203A3C', fg: '#FFFFFF', dark: true }   // ระดับ 4: 76–100%
];

function getWaterlilyHeatStyle(val, maxVal, customHex = '') {
  if (!val || maxVal <= 0) {
    return { bg: '#F4F8FB', fg: '#7A8E92', totFg: '#94A3B8', dark: false };
  }
  const ratio = val / maxVal;
  const lvlIdx = ratio <= 0.25 ? 0 : ratio <= 0.50 ? 1 : ratio <= 0.75 ? 2 : 3;
  if (customHex) {
    const alphas = [0.16, 0.38, 0.68, 0.94];
    const isDark = lvlIdx >= 2;
    return {
      bg: hexToRgba(customHex, alphas[lvlIdx]),
      fg: isDark ? '#FFFFFF' : '#203A3C',
      totFg: isDark ? '#FFFFFF' : '#203A3C',
      dark: isDark
    };
  }
  const st = WATERLILY_HEAT_LEVELS[lvlIdx];
  return { bg: st.bg, fg: st.fg, totFg: st.fg, dark: st.dark };
}

function formatCompactThaiRange(startISO, endISO) {
  if (!startISO || !endISO || startISO.length < 10 || endISO.length < 10) {
    return `${formatThaiDate(startISO)} – ${formatThaiDate(endISO)}`;
  }
  const [sy, sm, sd] = startISO.slice(0, 10).split('-').map(Number);
  const [ey, em, ed] = endISO.slice(0, 10).split('-').map(Number);
  const sMon = THAI_MONTHS_SHORT[sm - 1] || '';
  const eMon = THAI_MONTHS_SHORT[em - 1] || '';
  const sYr = String(sy + 543).slice(-2);
  const eYr = String(ey + 543).slice(-2);
  if (sy === ey && sm === em) {
    return sd === ed ? `${sd} ${sMon} ${sYr}` : `${sd}–${ed} ${sMon} ${sYr}`;
  }
  if (sy === ey) {
    return `${sd} ${sMon} – ${ed} ${eMon} ${eYr}`;
  }
  return `${sd} ${sMon} ${sYr} – ${ed} ${eMon} ${eYr}`;
}

function hexToRgba(hex, alpha = 1) {
  const h = String(hex || '#203A3C').replace('#', '').trim();
  const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h.padEnd(6, '0').slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function canonicalizeDiseaseName(raw) {
  const s = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!s) return '';
  const low = s.toLowerCase();
  if (low === 'covid-19' || low === 'covid 19' || low === 'covid19' || low === 'โควิด-19' || low === 'โควิด 19' || low === 'โควิด') {
    return 'Covid-19';
  }
  if (low === 'flu a' || low === 'influenza a' || low === 'ไข้หวัดใหญ่ a' || low === 'ไข้หวัดใหญ่สายพันธ์ a' || low === 'ไข้หวัดใหญ่สายพันธุ์ a') {
    return 'ไข้หวัดใหญ่สายพันธุ์ A';
  }
  if (low === 'flu b' || low === 'influenza b' || low === 'ไข้หวัดใหญ่ b' || low === 'ไข้หวัดใหญ่สายพันธ์ b' || low === 'ไข้หวัดใหญ่สายพันธุ์ b') {
    return 'ไข้หวัดใหญ่สายพันธุ์ B';
  }
  if (low === 'rsv') return 'RSV';
  return s;
}

function diseaseSortRank(name) {
  if (name === 'Covid-19') return 1;
  if (name === 'ไข้หวัดใหญ่สายพันธุ์ A') return 2;
  if (name === 'ไข้หวัดใหญ่สายพันธุ์ B') return 3;
  if (name === 'RSV') return 4;
  return 10;
}

function formatDiseaseCombinationLabel(diseasesArr = []) {
  const unique = [...new Set((diseasesArr || []).map(canonicalizeDiseaseName).filter(Boolean))];
  if (!unique.length) return '-';
  unique.sort((a, b) => {
    const ra = diseaseSortRank(a);
    const rb = diseaseSortRank(b);
    if (ra !== rb) return ra - rb;
    return a.localeCompare(b, 'th');
  });
  const hasFluA = unique.includes('ไข้หวัดใหญ่สายพันธุ์ A');
  const hasFluB = unique.includes('ไข้หวัดใหญ่สายพันธุ์ B');
  if (hasFluA && hasFluB) {
    const parts = [];
    unique.forEach(d => {
      if (d === 'ไข้หวัดใหญ่สายพันธุ์ A') parts.push('ไข้หวัดใหญ่สายพันธุ์ A + B');
      else if (d === 'ไข้หวัดใหญ่สายพันธุ์ B') return;
      else parts.push(d);
    });
    return parts.join(' + ');
  }
  return unique.join(' + ');
}

function getShortDiseaseColLabel(name) {
  const s = String(name || '').trim();
  if (s === 'ไข้หวัดใหญ่สายพันธุ์ A') return 'Flu A';
  if (s === 'ไข้หวัดใหญ่สายพันธุ์ B') return 'Flu B';
  if (s === 'Covid-19' || s === 'COVID-19') return 'Covid';
  if (s === 'โรคพบร่วม') return 'พบร่วม';
  if (s === 'อุจจาระร่วง/อาหารเป็นพิษ') return 'ท้องเสีย';
  return s.length > 9 ? s.slice(0, 8) + '…' : s;
}

function normalizeStudentNameForMatch(raw) {
  return String(raw || '')
    .replace(/^(เด็กชาย|เด็กหญิง|ด\.ช\.|ด\.ญ\.|นาย|นางสาว|น\.ส\.|นาง)\s*/gi, '')
    .replace(/\s*\([^)]*\)\s*/g, '')
    .replace(/\s+/g, '')
    .trim()
    .toLowerCase();
}

function getEpiDiseaseColor(seriesName, fallbackIdx = 0) {
  if (EPI_DISEASE_COLORS[seriesName]) return EPI_DISEASE_COLORS[seriesName];
  return EPI_FALLBACK_COLORS[fallbackIdx % EPI_FALLBACK_COLORS.length];
}

/* ============================================================================
 * ตัวสร้างไฟล์ Microsoft Word (.docx / OOXML) แท้ตามมาตรฐาน thai-docx skill
 * - ฟอนต์ภาษาไทย TH SarabunPSK ครบฝั่ง Complex Script (w:cs / w:szCs / w:bCs / w:hint="cs")
 * - แทรก Zero-Width Space (U+200B) ด้วย Intl.Segmenter('th') ให้ตัดบรรทัดไทยเต็มขอบ
 * - จัดย่อหน้าความเรียงแบบกระจายไทย (thaiDistribute) + ขอบกระดาษสารบรรณ + เลขหน้าอัตโนมัติ
 * - ปิดเส้นแดงหยักด้วย word/settings.xml + <w:noProof/> + th-TH
 * ============================================================================ */
const THAI_WEEKDAYS_FULL = ['วันอาทิตย์', 'วันจันทร์', 'วันอังคาร', 'วันพุธ', 'วันพฤหัสบดี', 'วันศุกร์', 'วันเสาร์'];

const WORD_DORM_COLORS = {
  chai1: { fill: 'B184D6', text: '111827', short: 'ชาย 1' },
  chai2: { fill: 'A9D0E8', text: '111827', short: 'ชาย 2' },
  chai3: { fill: 'B8DCAC', text: '111827', short: 'ชาย 3' },
  chai4: { fill: 'F4C8A2', text: '111827', short: 'ชาย 4' },
  ying1: { fill: 'EF4444', text: '111827', short: 'หญิง 1' },
  ying2: { fill: 'F48CD4', text: '111827', short: 'หญิง 2' },
  day:   { fill: 'E2E8F0', text: '111827', short: 'ไป-กลับ' },
  staff: { fill: 'E2E8F0', text: '111827', short: 'ครู/บุคลากร' }
};

const WORD_DISEASE_PALETTE = [
  { rowFill: 'FDE9D9', labelColor: 'C25E00' }, // RSV / พีชอ่อน
  { rowFill: 'E8F1FA', labelColor: '1F5C87' }, // ฟ้าอ่อน
  { rowFill: 'EBF6EE', labelColor: '1E6144' }, // เขียวอ่อน
  { rowFill: 'F2ECFA', labelColor: '5F46A1' }, // ม่วงอ่อน
  { rowFill: 'FDF2F8', labelColor: '8F3562' }, // ชมพูอ่อน
  { rowFill: 'FEF9E7', labelColor: '9A6700' }  // เหลืองอ่อน
];

function getWordDiseasePalette(label, idx = 0) {
  const s = String(label || '');
  if (s === 'RSV') return WORD_DISEASE_PALETTE[0];
  if (s === 'ไข้หวัดใหญ่สายพันธุ์ A') return WORD_DISEASE_PALETTE[1];
  if (s === 'Covid-19') return WORD_DISEASE_PALETTE[2];
  if (s.includes('+')) return WORD_DISEASE_PALETTE[3 + (idx % 3)];
  return WORD_DISEASE_PALETTE[idx % WORD_DISEASE_PALETTE.length];
}

function xmlEsc(val) {
  return String(val ?? '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// ตัดคำภาษาไทยแทรก Zero-Width Space (U+200B) ตามหลัก thai-docx เพื่อให้ข้อความไทยเต็มบรรทัด
let _plpThaiSegmenter = null;
function insertThaiZwsp(raw) {
  const text = String(raw ?? '');
  if (!text || !/[\u0E00-\u0E7F]/.test(text)) return text;
  if (typeof Intl === 'undefined' || typeof Intl.Segmenter !== 'function') return text;
  try {
    if (!_plpThaiSegmenter) {
      _plpThaiSegmenter = new Intl.Segmenter('th', { granularity: 'word' });
    }
    const segs = Array.from(_plpThaiSegmenter.segment(text), s => s.segment);
    if (segs.length <= 1) return text;
    let out = '';
    for (let i = 0; i < segs.length; i++) {
      const cur = segs[i];
      out += cur;
      if (i < segs.length - 1) {
        const nxt = segs[i + 1];
        // แทรก U+200B เฉพาะรอยต่อระหว่างคำไทยด้วยกันเท่านั้น (ไม่ยุ่งกับตัวเลข/อังกฤษ/ช่องว่าง)
        if (/[\u0E00-\u0E7F]$/.test(cur) && /^[\u0E00-\u0E7F]/.test(nxt)) {
          out += '\u200B';
        }
      }
    }
    return out;
  } catch (_) {
    return text;
  }
}

// รูปแบบวันที่ภาษาไทยเต็ม ไม่ใช้คำย่อ (เช่น "22 ธันวาคม 2569" หรือ "วันอังคารที่ 22 ธันวาคม 2569")
function formatWordFullThaiDate(iso, withWeekday = false) {
  if (!iso || iso.length < 10) return '-';
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return iso;
  const monthFull = THAI_MONTHS_FULL[m - 1] || '';
  const yearBE = y + 543;
  if (withWeekday) {
    const dt = new Date(y, m - 1, d);
    const wdFull = THAI_WEEKDAYS_FULL[dt.getDay()] || '';
    return `${wdFull}ที่ ${d} ${monthFull} ${yearBE}`;
  }
  return `${d} ${monthFull} ${yearBE}`;
}

// รูปแบบระยะเวลาภาษาไทยเต็ม ไม่ใช้คำย่อ ชม./น.
function formatWordDurationFull(mins) {
  if (mins === null || mins === undefined || isNaN(mins) || mins <= 0) return '';
  const m = Math.round(mins);
  if (m < 60) return `${m} นาที`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem ? `${h} ชั่วโมง ${rem} นาที (${m} นาที)` : `${h} ชั่วโมง (${m} นาที)`;
}

function docxRun(text, opts = {}) {
  const font = opts.font || 'TH SarabunPSK';
  const sz = Math.round((opts.sizePt || 16) * 2);
  const parts = [
    `<w:rFonts w:ascii="${xmlEsc(font)}" w:hAnsi="${xmlEsc(font)}" w:cs="${xmlEsc(font)}" w:eastAsia="${xmlEsc(font)}" w:hint="cs"/>`
  ];
  if (opts.bold) parts.push('<w:b/><w:bCs/>');
  if (opts.italic) parts.push('<w:i/><w:iCs/>');
  if (opts.noProof !== false) parts.push('<w:noProof/>');
  if (opts.color) parts.push(`<w:color w:val="${String(opts.color).replace('#', '')}"/>`);
  parts.push(`<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>`);
  parts.push('<w:lang w:val="th-TH" w:eastAsia="th-TH" w:bidi="th-TH"/>');
  const rawStr = String(text ?? '');
  const processed = opts.zwsp ? insertThaiZwsp(rawStr) : rawStr;
  const lines = processed.split('\n');
  const inner = lines.map((ln, idx) => `${idx > 0 ? '<w:br/>' : ''}<w:t xml:space="preserve">${xmlEsc(ln)}</w:t>`).join('');
  return `<w:r><w:rPr>${parts.join('')}</w:rPr>${inner}</w:r>`;
}

function docxPara(content, opts = {}) {
  const pPr = [];
  if (opts.align) pPr.push(`<w:jc w:val="${opts.align}"/>`);
  if (opts.keepNext) pPr.push('<w:keepNext/>');
  if (opts.keepLines) pPr.push('<w:keepLines/>');
  if (opts.pageBreakBefore) pPr.push('<w:pageBreakBefore/>');
  const spParts = [];
  if (opts.before !== undefined) spParts.push(`w:before="${opts.before}"`);
  if (opts.after !== undefined) spParts.push(`w:after="${opts.after}"`);
  if (opts.line !== undefined) spParts.push(`w:line="${opts.line}" w:lineRule="auto"`);
  if (spParts.length) pPr.push(`<w:spacing ${spParts.join(' ')}/>`);
  const indParts = [];
  if (opts.indentLeft) indParts.push(`w:left="${opts.indentLeft}"`);
  if (opts.firstLine) indParts.push(`w:firstLine="${opts.firstLine}"`);
  if (indParts.length) pPr.push(`<w:ind ${indParts.join(' ')}/>`);
  if (opts.shading) pPr.push(`<w:shd w:val="clear" w:color="auto" w:fill="${String(opts.shading).replace('#', '')}"/>`);
  if (opts.borderBottom) {
    pPr.push(`<w:pBdr><w:bottom w:val="single" w:sz="${opts.borderBottomSz || 6}" w:space="4" w:color="${String(opts.borderBottom).replace('#', '')}"/></w:pBdr>`);
  }
  const body = Array.isArray(content)
    ? content.join('')
    : (typeof content === 'string' && content.startsWith('<w:r'))
      ? content
      : docxRun(content, opts);
  return `<w:p>${pPr.length ? `<w:pPr>${pPr.join('')}</w:pPr>` : ''}${body}</w:p>`;
}

function docxCellBorders({ top = true, bottom = true, left = true, right = true, color = '334155', sz = 4 } = {}) {
  const c = String(color || '334155').replace('#', '');
  const mk = (side, on) => on
    ? `<w:${side} w:val="single" w:sz="${sz}" w:space="0" w:color="${c}"/>`
    : `<w:${side} w:val="none" w:sz="0" w:space="0" w:color="auto"/>`;
  return `${mk('top', top)}${mk('left', left)}${mk('bottom', bottom)}${mk('right', right)}`;
}

function docxCell(innerXml, opts = {}) {
  // เรียงลำดับแท็กใน <w:tcPr> ให้ตรงมาตรฐาน OOXML (tcW -> gridSpan -> vMerge -> tcBorders -> shd -> tcMar -> vAlign)
  const tcPr = [];
  if (opts.width) tcPr.push(`<w:tcW w:w="${opts.width}" w:type="dxa"/>`);
  if (opts.gridSpan && opts.gridSpan > 1) tcPr.push(`<w:gridSpan w:val="${opts.gridSpan}"/>`);
  if (opts.vMerge === 'restart') tcPr.push('<w:vMerge w:val="restart"/>');
  else if (opts.vMerge === 'continue') tcPr.push('<w:vMerge/>');
  if (opts.borders) tcPr.push(`<w:tcBorders>${opts.borders}</w:tcBorders>`);
  if (opts.fill) tcPr.push(`<w:shd w:val="clear" w:color="auto" w:fill="${String(opts.fill).replace('#', '')}"/>`);
  const pt = opts.padTop ?? 80;
  const pb = opts.padBottom ?? 80;
  const pl = opts.padLeft ?? 100;
  const pr = opts.padRight ?? 100;
  tcPr.push(`<w:tcMar><w:top w:w="${pt}" w:type="dxa"/><w:bottom w:w="${pb}" w:type="dxa"/><w:left w:w="${pl}" w:type="dxa"/><w:right w:w="${pr}" w:type="dxa"/></w:tcMar>`);
  if (opts.vAlign) tcPr.push(`<w:vAlign w:val="${opts.vAlign}"/>`);
  const content = opts.vMerge === 'continue' ? '<w:p><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr></w:p>' : (innerXml || '<w:p/>');
  return `<w:tc><w:tcPr>${tcPr.join('')}</w:tcPr>${content}</w:tc>`;
}

function docxRow(cellsXml, opts = {}) {
  const trPr = [];
  if (opts.header) trPr.push('<w:tblHeader/>');
  if (opts.cantSplit !== false) trPr.push('<w:cantSplit/>');
  if (opts.height) trPr.push(`<w:trHeight w:val="${opts.height}" w:hRule="atLeast"/>`);
  return `<w:tr>${trPr.length ? `<w:trPr>${trPr.join('')}</w:trPr>` : ''}${cellsXml.join('')}</w:tr>`;
}

function docxTable(rowsXml, colWidths, opts = {}) {
  const totalW = colWidths.reduce((a, w) => a + w, 0);
  const bordered = opts.bordered !== false;
  const bColor = String(opts.borderColor || '94A3B8').replace('#', '');
  const bSz = opts.borderSz || 4;
  const bordersXml = bordered
    ? `<w:tblBorders><w:top w:val="single" w:sz="${bSz}" w:space="0" w:color="${bColor}"/><w:left w:val="single" w:sz="${bSz}" w:space="0" w:color="${bColor}"/><w:bottom w:val="single" w:sz="${bSz}" w:space="0" w:color="${bColor}"/><w:right w:val="single" w:sz="${bSz}" w:space="0" w:color="${bColor}"/><w:insideH w:val="single" w:sz="${bSz}" w:space="0" w:color="${bColor}"/><w:insideV w:val="single" w:sz="${bSz}" w:space="0" w:color="${bColor}"/></w:tblBorders>`
    : '<w:tblBorders><w:top w:val="none" w:sz="0" w:space="0" w:color="auto"/><w:left w:val="none" w:sz="0" w:space="0" w:color="auto"/><w:bottom w:val="none" w:sz="0" w:space="0" w:color="auto"/><w:right w:val="none" w:sz="0" w:space="0" w:color="auto"/><w:insideH w:val="none" w:sz="0" w:space="0" w:color="auto"/><w:insideV w:val="none" w:sz="0" w:space="0" w:color="auto"/></w:tblBorders>';
  // เรียงลำดับแท็กใน <w:tblPr> ตามมาตรฐาน OOXML (tblW -> jc -> tblCellSpacing -> tblInd -> tblBorders -> tblLayout -> tblCellMar)
  const tblPr = [
    `<w:tblW w:w="${totalW}" w:type="dxa"/>`,
    opts.align ? `<w:jc w:val="${opts.align}"/>` : '',
    '<w:tblCellSpacing w:w="0" w:type="dxa"/>',
    opts.indent ? `<w:tblInd w:w="${opts.indent}" w:type="dxa"/>` : '',
    bordersXml,
    '<w:tblLayout w:type="fixed"/>',
    '<w:tblCellMar><w:top w:w="80" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar>'
  ].filter(Boolean).join('');
  const gridXml = colWidths.map(w => `<w:gridCol w:w="${w}"/>`).join('');
  return `<w:tbl><w:tblPr>${tblPr}</w:tblPr><w:tblGrid>${gridXml}</w:tblGrid>${rowsXml.join('')}</w:tbl>`;
}

function docxImagePara(rId, docPrId, cxEmu, cyEmu, caption = '') {
  const drawing = `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cxEmu}" cy="${cyEmu}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${docPrId}" name="Chart_${docPrId}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${docPrId}" name="Chart_${docPrId}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cxEmu}" cy="${cyEmu}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  const imgP = docxPara(drawing, { align: 'center', before: 80, after: caption ? 40 : 120, keepNext: Boolean(caption) });
  if (!caption) return imgP;
  return imgP + docxPara(docxRun(caption, { sizePt: 14, italic: true, color: '475569' }), { align: 'center', before: 0, after: 140 });
}

function dataUrlToUint8Array(dataUrl) {
  const base64 = String(dataUrl || '').split(',')[1] || '';
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ตัวสร้าง ZIP แบบ STORE สำรอง (ทำงานได้แม้ไม่มี JSZip CDN)
function buildStoreZipUint8(files) {
  const enc = new TextEncoder();
  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[i] = c >>> 0;
  }
  const crc32 = (u8) => {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < u8.length; i++) c = crcTable[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  };
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  files.forEach(({ name, data }) => {
    const nameBytes = enc.encode(name);
    const body = data instanceof Uint8Array ? data : enc.encode(String(data));
    const crc = crc32(body);
    const len = body.length;

    const lh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, len, true);
    lv.setUint32(22, len, true);
    lv.setUint16(26, nameBytes.length, true);
    lh.set(nameBytes, 30);
    localParts.push(lh, body);

    const ch = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, len, true);
    cv.setUint32(24, len, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    ch.set(nameBytes, 46);
    centralParts.push(ch);

    offset += lh.length + body.length;
  });

  const centralSize = centralParts.reduce((a, b) => a + b.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const totalSize = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalSize);
  let pos = 0;
  [...localParts, ...centralParts, eocd].forEach(chunk => {
    out.set(chunk, pos);
    pos += chunk.length;
  });
  return out;
}

async function buildDocxBlob(bodyXml, images = [], pageOpts = 1080) {
  const opts = typeof pageOpts === 'number'
    ? { top: pageOpts, right: pageOpts, bottom: pageOpts, left: pageOpts, pageNumber: true, lineSpacing: 240 }
    : { top: 1417, right: 1134, bottom: 1134, left: 1701, pageNumber: true, lineSpacing: 240, ...(pageOpts || {}) };
  const hasFooter = opts.pageNumber !== false;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
${hasFooter ? '  <Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' : ''}
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const imgRels = images.map(img =>
    `  <Relationship Id="${img.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${img.filename}"/>`
  ).join('\n');

  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>
${hasFooter ? '  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>' : ''}
${imgRels}
</Relationships>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="TH SarabunPSK" w:hAnsi="TH SarabunPSK" w:cs="TH SarabunPSK" w:eastAsia="TH SarabunPSK" w:hint="cs"/>
        <w:noProof/>
        <w:sz w:val="32"/>
        <w:szCs w:val="32"/>
        <w:lang w:val="th-TH" w:eastAsia="th-TH" w:bidi="th-TH"/>
      </w:rPr>
    </w:rPrDefault>
    <w:pPrDefault>
      <w:pPr>
        <w:spacing w:after="60" w:line="${opts.lineSpacing || 240}" w:lineRule="auto"/>
      </w:pPr>
    </w:pPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:qFormat/>
  </w:style>
</w:styles>`;

  const settingsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:proofState w:spelling="clean" w:grammar="clean"/>
  <w:hideSpellingErrors/>
  <w:hideGrammaticalErrors/>
  <w:compat>
    <w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/>
  </w:compat>
  <w:themeFontLang w:val="th-TH" w:eastAsia="th-TH" w:bidi="th-TH"/>
</w:settings>`;

  const footerRPr = '<w:rPr><w:rFonts w:ascii="TH SarabunPSK" w:hAnsi="TH SarabunPSK" w:cs="TH SarabunPSK" w:eastAsia="TH SarabunPSK" w:hint="cs"/><w:noProof/><w:color w:val="475569"/><w:sz w:val="28"/><w:szCs w:val="28"/><w:lang w:val="th-TH" w:eastAsia="th-TH" w:bidi="th-TH"/></w:rPr>';
  const footerXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:p>
    <w:pPr><w:jc w:val="center"/><w:spacing w:before="0" w:after="0"/></w:pPr>
    <w:r>${footerRPr}<w:t xml:space="preserve">หน้า </w:t></w:r>
    <w:r>${footerRPr}<w:fldChar w:fldCharType="begin"/></w:r>
    <w:r>${footerRPr}<w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>
    <w:r>${footerRPr}<w:fldChar w:fldCharType="separate"/></w:r>
    <w:r>${footerRPr}<w:t>1</w:t></w:r>
    <w:r>${footerRPr}<w:fldChar w:fldCharType="end"/></w:r>
  </w:p>
</w:ftr>`;

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
  <w:body>
    ${bodyXml}
    <w:sectPr>
      ${hasFooter ? '<w:footerReference w:type="default" r:id="rId3"/>' : ''}
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="${opts.top}" w:right="${opts.right}" w:bottom="${opts.bottom}" w:left="${opts.left}" w:header="720" w:footer="567" w:gutter="0"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (typeof window !== 'undefined' && window.JSZip) {
    const zip = new window.JSZip();
    zip.file('[Content_Types].xml', contentTypes);
    zip.file('_rels/.rels', rootRels);
    zip.file('word/document.xml', documentXml);
    zip.file('word/_rels/document.xml.rels', docRels);
    zip.file('word/styles.xml', stylesXml);
    zip.file('word/settings.xml', settingsXml);
    if (hasFooter) zip.file('word/footer1.xml', footerXml);
    images.forEach(img => {
      zip.file(`word/media/${img.filename}`, img.bytes);
    });
    return await zip.generateAsync({ type: 'blob', mimeType: mime, compression: 'DEFLATE' });
  }

  const entries = [
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rootRels },
    { name: 'word/document.xml', data: documentXml },
    { name: 'word/_rels/document.xml.rels', data: docRels },
    { name: 'word/styles.xml', data: stylesXml },
    { name: 'word/settings.xml', data: settingsXml },
    ...(hasFooter ? [{ name: 'word/footer1.xml', data: footerXml }] : []),
    ...images.map(img => ({ name: `word/media/${img.filename}`, data: img.bytes }))
  ];
  return new Blob([buildStoreZipUint8(entries)], { type: mime });
}

async function saveDocxBlob(blob, filename, toastFn) {
  const safeName = filename.endsWith('.docx') ? filename : `${filename}.docx`;
  const ua = navigator.userAgent || '';
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  if (isIOS && typeof File === 'function' && typeof navigator.share === 'function') {
    try {
      const f = new File([blob], safeName, { type: blob.type });
      if (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [f] })) {
        await navigator.share({ files: [f], title: safeName });
        if (toastFn) toastFn(`ส่งออกไฟล์ Word (${safeName}) เรียบร้อยแล้วค่ะ`, 'success');
        return;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => { try { URL.revokeObjectURL(url); } catch (_) {} }, 5000);
  if (toastFn) {
    toastFn(
      isIOS
        ? `ดาวน์โหลดไฟล์ Word แล้ว (เปิดดูได้ในแอป "ไฟล์" → "รายการดาวน์โหลด" ค่ะ)`
        : `ส่งออกไฟล์ Word (${safeName}) เรียบร้อยแล้วค่ะ`,
      'success'
    );
  }
}

export const NurseRole = {
  app: null,
  dateISO: todayISO(),
  tab: 'infirmary',        // 'screening' | 'infirmary' | 'pathogen' | 'history' | 'stats'
  infirmarySearch: '',
  infirmarySearchOpen: false,
  dashFilter: 'all',
  groupSearchMap: {},
  closedOpenMap: { 'ครูรับกลับแล้ว': false, 'ผู้ปกครองรับกลับแล้ว': false },
  monthlyStatsCache: {},
  statsLoading: false,
  exportingExcel: false,
  exportingWord: false,
  _sarWordDraft: null,
  _sleepExportDraft: null,
  exportingSleep: false,
  _pathogenWordDraft: null,
  weekCaseMap: {},
  _loadedNurseWeek: '',
  syncingToday: false,
  _loadingDaily: false,
  _showSkeleton: false,
  _skelTimer: null,

  // Screening state
  screeningSearch: '',
  dormPubTodayMap: {},
  gateTodayDoc: null,
  customCallDraft: { studentId: '', reason: '' },

  // ID Card Book state (6 หอ)
  idCardBookDoc: null,
  _idBookCountsDraft: {},
  _idBookNotesDraft: {},

  // Pathogen & Surveillance Analytics state
  pathogenSubTab: 'list',          // 'list' | 'analytics'
  pathogenSearch: '',
  pathogenDiseaseFilter: 'ทั้งหมด',
  pathogenGroupByDisease: false,
  pathogenStatsPreset: '14d',      // '7d' | '14d' | 'month' | 'term' | 'year' | 'custom'
  pathogenStatsMonthIdx: new Date().getMonth(),
  pathogenStatsYearBE: new Date().getFullYear() + 543,
  pathogenStatsTerm: (new Date().getMonth() + 1 >= 5 && new Date().getMonth() + 1 <= 10) ? '1' : '2',
  pathogenStatsStart: addDaysISO(todayISO(), -13),
  pathogenStatsEnd: todayISO(),
  pathogenStatsScope: 'in_school', // 'in_school' | 'pre_entry' | 'all'
  pathogenStatsDisease: 'ทั้งหมด',
  pathogenStatsDorm: 'all',
  pathogenStatsClass: 'all',
  pathogenFiltersOpen: false,
  pathogenExpandedDisease: {},
  pathogenEpiMode: 'bar',          // 'bar' | 'calendar' | 'cluster'
  pathogenEpiFilter: 'all',
  pathogenCalMonthKey: '',
  pathogenCalSelectedDay: null,
  pathogenClusterHotspotOnly: false,
  pathogenClusterSelected: null,
  pathogenSelectedDormDetail: '',
  pathogenShowAllClasses: false,
  pathogenTrendDetailOpen: false,
  _diseaseRuleDraft: null,
  _pathogenForm: null,

  // Export Selection state
  _exportSelectState: null,

  // History tab state
  historySearch: '',
  historyDormFilter: 'all',
  historyClassFilter: 'all',
  historySelectedSid: '',
  historyRowsCache: [],
  historyLoading: false,

  // Stats tab state (SAR เต็มรูปแบบ)
  statsSubTab: 'sar',
  statsGranularity: 'month',       // 'month' | 'term' | 'year'
  statsMonthIdx: new Date().getMonth(),
  statsYearBE: new Date().getFullYear() + 543,
  statsTerm: '1',
  statsScope: 'in_school',         // 'in_school' | 'entry_atk' | 'all'
  _pathogenExportMenuOpen: false,
  _statsExportMenuOpen: false,
  medsFilterType: 'all',
  sarDailyMode: 'bar',             // 'bar' | 'calendar' | 'matrix'
  sarHideZeroDays: false,
  sarDormFilter: 'all',
  sarCalSelectedDay: null,
  sarShowAllSymptoms: false,

  // Case modal draft
  caseDraft: null,
  savingCase: false,
  apptDraft: null,
  symptomFilter: '',
  showAllSymptoms: false,
  allStudentsIndex: [],
  _allStudentsLoaded: false,
  allMedicalMap: {},
  _allMedicalLoaded: false,

  // Listeners & data
  unsbs: [],
  cases: [],
  nurseCallDoc: null,
  pathogenLogs: [],
  monthlyStatsDoc: null,
  monthlyStatsMonthKey: '',
  sleepWeekDocs: {},
  dormPrivWeekDocs: {},
  _medsWeekLoaded: '',

  // Chart instances
  dormChart: null,
  dailyChart: null,
  trendChart: null,
  epiChart: null,

  scheduleAppRender() {
    if (!this.app) return;
    if (typeof this.app.scheduleRender === 'function') this.app.scheduleRender();
    else this.app.render();
  },

  mount(app) {
    this.app = app;
    this.dateISO = todayISO();
    this.tab = 'infirmary';
    this.infirmarySearch = '';
    this.infirmarySearchOpen = false;
    this.dashFilter = 'all';
    this.groupSearchMap = {};
    this._loadedNurseWeek = '';
    this.ensureAllStudentsLoaded();
    this.subscribeAll();
  },

  isReadOnly() {
    return isDateLocked(this.dateISO, this.app, 'nurse');
  },

  destroyCharts() {
    [this.dormChart, this.dailyChart, this.trendChart, this.epiChart].forEach(ch => {
      try { if (ch) ch.destroy(); } catch (_) {}
    });
    this.dormChart = null;
    this.dailyChart = null;
    this.trendChart = null;
    this.epiChart = null;
  },

  getTheme() {
    return {
      main: '#203A3C',
      dark: '#152729',
      soft: '#E6F1F4',
      border: '#C3DCE2',
      title: 'งานส่งเสริมสุขภาพ',
      icon: 'heart-pulse'
    };
  },

  getContinuousCareCases() {
    return this.cases.filter(c => {
      if (!String(c.continuousCare || '').trim()) return false;
      if (c.careResolved) return false;
      return normalizeCaseStatus(c.status) !== 'ผู้ปกครองรับกลับแล้ว';
    });
  },

  getContagiousCasesToday() {
    return this.cases.filter(c => this.getCaseDiseasesList(c).length > 0);
  },

  getCaseDiseasesList(c) {
    const set = new Set();
    const add = (v) => {
      const s = String(v || '').trim();
      if (s && s !== '-') set.add(s);
    };
    if (Array.isArray(c.atkDiseases)) c.atkDiseases.forEach(add);
    if (Array.isArray(c.contagiousDiseases)) c.contagiousDiseases.forEach(add);
    if (c.otherDisease) String(c.otherDisease).split(',').forEach(add);
    if (!set.size && (c.pathogen || c.atkText)) {
      String(c.pathogen || c.atkText).split(',').forEach(add);
    }
    return Array.from(set);
  },

  getNavItems() {
    const careCnt = this.getContinuousCareCases().length;
    const activeCnt = this.cases.filter(c => !CLOSED_STATUSES.includes(normalizeCaseStatus(c.status))).length;
    return [
      { id: 'screening', label: 'คัดกรอง', icon: 'clipboard-check', badge: (this.nurseCallDoc?.items || []).filter(it => !it.arrived).length },
      { id: 'infirmary', label: 'เรือนพยบ.', icon: 'heart-pulse', badge: activeCnt },
      { id: 'pathogen', label: 'เฝ้าระวัง', icon: 'shield-alert', badge: careCnt, red: careCnt > 0 },
      { id: 'history', label: 'ประวัติ', icon: 'user-search', badge: 0 },
      { id: 'stats', label: 'สถิติ', icon: 'bar-chart-3', badge: 0 }
    ];
  },

  getFixedBarConfig() {
    return null;
  },

  clearListeners() {
    this.unsbs.forEach(fn => { try { fn(); } catch (_) {} });
    this.unsbs = [];
    if (this._skelTimer) { clearTimeout(this._skelTimer); this._skelTimer = null; }
  },

  async ensureAllStudentsLoaded() {
    if (this._allStudentsLoaded && this.allStudentsIndex.length) return this.allStudentsIndex;
    const syncVer = this.app.syncMeta?.lastStudentSyncIso || '';
    const list = [];
    const buckets = [...DORMS, { id: 'day', short: 'ไป-กลับ', full: 'ไป-กลับ', main: '#3F8897', soft: '#E6F1F4' }];
    for (const dm of buckets) {
      try {
        const data = await FB.getStudentsBucketCached(dm.id, syncVer);
        const arr = sortStudentsMap(data?.items);
        arr.forEach(st => {
          list.push({
            ...st,
            dormId: st.dormId || dm.id,
            dormShort: dm.short,
            dormFull: dm.full,
            dormColor: dm.main,
            dormSoft: dm.soft,
            isDayStudent: dm.id === 'day',
            studyRoom: String(st.studyRoom || '').trim()
          });
        });
      } catch (_) {}
    }
    this.allStudentsIndex = list;
    this._allStudentsLoaded = true;
    return list;
  },

  async ensureAllMedicalLoaded() {
    if (this._allMedicalLoaded && Object.keys(this.allMedicalMap).length) return this.allMedicalMap;
    const map = {};
    await Promise.all(DORMS.map(async dm => {
      try {
        const docData = await FB.getDocOnce(['studentMedical', dm.id]);
        Object.assign(map, docData?.items || {});
      } catch (_) {}
    }));
    this.allMedicalMap = map;
    this._allMedicalLoaded = true;
    return map;
  },

  findStudentById(sid) {
    return this.allStudentsIndex.find(x => x.id === sid) || null;
  },

  getWeekDatesISO(refISO) {
    return getWeekDatesISO(refISO);
  },

  loadWeekCaseDots(refISO) {
    const days = this.getWeekDatesISO(refISO);
    const key = days[0];
    if (this._loadedNurseWeek === key) return;
    this._loadedNurseWeek = key;
    Promise.all(days.map(iso =>
      FB.getDocsQuery('infirmaryCases', [where('date', '==', iso)])
        .then(rows => {
          let total = 0, urgent = 0;
          (rows || []).forEach(v => {
            if (v.date && v.date !== iso) return;
            total++;
            const st = normalizeCaseStatus(v.status);
            if (st === 'รอส่งต่อ รพ.' || (v.pathogen || '').trim()) urgent++;
          });
          return { iso, total, urgent };
        })
        .catch(() => ({ iso, total: 0, urgent: 0 }))
    )).then(rows => {
      rows.forEach(r => { this.weekCaseMap[r.iso] = { total: r.total, urgent: r.urgent }; });
      if (this.tab === 'infirmary') this.scheduleAppRender();
    });
  },

  loadScreeningSourcesForDate(iso) {
    Promise.all([
      ...DORMS.map(dm => FB.getDocOnce(['dailyDormPublic', `${iso}_${dm.id}`]).then(d => ({ dormId: dm.id, data: d || {} })).catch(() => ({ dormId: dm.id, data: {} }))),
      FB.getDocOnce(['dailyGate', iso]).catch(() => null)
    ]).then(res => {
      const gDoc = res.pop();
      const map = {};
      res.forEach(x => { map[x.dormId] = x.data; });
      this.dormPubTodayMap = map;
      this.gateTodayDoc = gDoc || { records: {} };
      if (this.tab === 'screening' || this.tab === 'infirmary' || this.tab === 'stats') this.scheduleAppRender();
    });
  },

  subscribeAll() {
    this.clearListeners();
    this.destroyCharts();
    this._loadingDaily = true;
    this._showSkeleton = false;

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

    this.loadWeekCaseDots(this.dateISO);
    this.loadScreeningSourcesForDate(this.dateISO);

    const u1 = FB.watchCollection('infirmaryCases', [where('date', '==', this.dateISO)], (rows) => {
      markLoaded();
      this.cases = rows
        .filter(r => !r.date || r.date === this.dateISO)
        .map(r => ({ ...r, status: normalizeCaseStatus(r.status) }))
        .sort((a, b) => String(b.time || '').localeCompare(String(a.time || '')));
      const curDay = this.dateISO;
      const careCnt = this.getContinuousCareCases().length;
      const urgentCnt = this.cases.filter(c => c.status === 'รอส่งต่อ รพ.' || this.getCaseDiseasesList(c).length > 0).length;
      this.weekCaseMap[curDay] = { total: this.cases.length, urgent: urgentCnt + careCnt };
      this.scheduleAppRender();
      if (this.tab === 'stats' && this.statsSubTab === 'sar') setTimeout(() => this.renderSarCharts(), 50);
    });

    const u2 = FB.watchCollection('pathogenLogs', [], (rows) => {
      this.pathogenLogs = rows.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
      this.scheduleAppRender();
    });

    const u3 = FB.watchDoc(['nurseCalls', this.dateISO], (data) => {
      this.nurseCallDoc = data || { date: this.dateISO, items: [] };
      if (this.tab === 'screening') this.scheduleAppRender();
    });

    const u4 = FB.watchDoc(['idCardBookLogs', this.dateISO], (data) => {
      this.idCardBookDoc = data || { date: this.dateISO, dorms: {} };
      if (this.tab === 'infirmary' || this.tab === 'screening') this.scheduleAppRender();
    });

    this.unsbs.push(u1, u2, u3, u4);
    this.loadStatsForCurrentPeriod();
  },

  changeDate(delta) {
    this.pickDate(addDaysISO(this.dateISO, delta));
  },

  pickDate(newISO) {
    if (!newISO || newISO === this.dateISO) return;
    this.dateISO = newISO;
    this.dashFilter = 'all';
    this.infirmarySearch = '';
    this._medsWeekLoaded = '';
    this.subscribeAll();
  },

  openCalendarPicker() {
    openThaiDatePicker({
      value: this.dateISO,
      title: 'เลือกวันที่เรือนพยาบาล',
      onSelect: (iso) => this.pickDate(iso)
    });
  },

  async syncTodayFromSheet() {
    if (this.syncingToday) return;
    const cfg = this.app.getCfg();
    if (!cfg.gasBridgeUrl) return this.app.toast('ยังไม่ได้ตั้งค่าลิงก์เชื่อมชีตในหน้าผู้ดูแลระบบค่ะ', 'error');
    this.syncingToday = true;
    this.app.showLoadingOverlay?.('กำลังดึงข้อมูลจากชีต', 'กรุณารอสักครู่...');
    this.app.render();
    try {
      FB.setBridgeConfig(cfg.gasBridgeUrl, cfg.gasBridgeSecret || 'PLP-BRIDGE-2569');
      const params = this.dateISO === todayISO()
        ? { mode: 'today' }
        : { mode: 'range', start: this.dateISO, end: this.dateISO };
      const res = await FB.callBridgeGet('pullInfirmary', params);
      if (res.cases?.length) {
        await FB.importInfirmaryHistoryBatch(res.cases);
        const symMaster = cfg.symptomsList?.length ? cfg.symptomsList : DEFAULT_SYMPTOMS;
        await FB.recomputeMonthlyStatsForMonth(this.dateISO.slice(0, 7), symMaster).catch(() => {});
        this.app.toast(`ซิงก์ข้อมูลจากชีตเรียบร้อย (${res.cases.length} เคส)`, 'success');
      } else {
        this.app.toast('ข้อมูลในวันนี้ตรงกับชีตแล้วค่ะ', 'info');
      }
    } catch (err) {
      this.app.toast(`ซิงก์ไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.syncingToday = false;
      this.app.hideLoadingOverlay?.();
      this.app.render();
    }
  },

  /* ========================================================================
   * แถบเลือกวันที่ 7 วัน (SVG Ring + สไลด์ตามทิศปัด)
   * ======================================================================== */
  renderWeeklyStripHTML() {
    const days = this.getWeekDatesISO(this.dateISO);
    const today = todayISO();
    const swipeDir = window.__wkSwipeDir || '';
    if (swipeDir) window.__wkSwipeDir = '';
    const animCls = swipeDir === 'next' ? 'plp-slide-next' : swipeDir === 'prev' ? 'plp-slide-prev' : '';

    return `
      <section ${weekSwipeAttrs('window.ROLE_NURSE')} class="soft-card px-2.5 py-2 flex items-center gap-1 select-none overflow-hidden">
        <div class="grid grid-cols-7 gap-0.5 flex-1 text-center ${animCls}">
          ${days.map((iso, i) => {
            const info = this.weekCaseMap[iso] || { total: 0, urgent: 0 };
            const isSel = iso === this.dateISO;
            const isToday = iso === today;
            const dayNum = Number(iso.slice(8, 10));
            const ratio = info.total > 0 ? 1 : 0;
            const ringColor = info.urgent > 0 ? '#E11D48' : '#3F8897';

            return `
              <button type="button" onclick="window.ROLE_NURSE.pickDate('${iso}')" class="flex flex-col items-center gap-0.5 py-1 rounded-2xl transition ${isSel ? 'bg-[#EBF1F6]' : 'hover:bg-[#F2F7FD]'}">
                <span class="text-[10px] font-semibold ${isSel ? 'text-ink' : 'text-muted'}">${THAI_WEEKDAYS_SHORT[i]}</span>
                ${renderWeekDayRingHTML(dayNum, ratio, ringColor, isSel, isToday)}
              </button>
            `;
          }).join('')}
        </div>

        <div class="relative shrink-0 pl-1 border-l border-line/70">
          <button type="button" onclick="window.ROLE_NURSE.openCalendarPicker()" class="w-9 h-12 rounded-2xl bg-[#EBF1F6] text-ink/80 flex items-center justify-center active:scale-95 transition" title="เลือกวันที่ (${formatThaiDateBE(this.dateISO)})">
            <i data-lucide="calendar" class="w-4 h-4"></i>
          </button>
        </div>
      </section>
    `;
  },

  /* ========================================================================
   * แถบรับสมุดรวมบัตรประชาชน 6 หอ (1 บรรทัดกระชับ + แก้ยอดนับจริงได้)
   * ======================================================================== */
  renderIdCardBookTopBarHTML() {
    const dormsMap = this.idCardBookDoc?.dorms || {};
    let sentWaiting = 0, received = 0, returned = 0;
    DORMS.forEach(dm => {
      const st = dormsMap[dm.id]?.status || 'NONE';
      if (st === 'SENT_TO_NURSE') sentWaiting++;
      else if (st === 'NURSE_RECEIVED') received++;
      else if (st === 'RETURNED_TO_DORM') returned++;
    });
    const doneCnt = received + returned;
    const summaryTxt = sentWaiting > 0
      ? `สมุดบัตร ปชช. รอรับ ${sentWaiting} หอ · รับแล้ว ${doneCnt}/6 หอ`
      : `สมุดบัตร ปชช. รับแล้ว ${doneCnt}/6 หอ`;
    const badgeCls = sentWaiting > 0 ? 'plp-badge-amber' : doneCnt === 6 ? 'plp-badge-green' : 'plp-badge-neutral';

    return `
      <button type="button" onclick="window.ROLE_NURSE.openIdCardBookReceiveSheet()" class="soft-card w-full h-11 px-3.5 flex items-center justify-between gap-2 text-left active:scale-[0.99] transition">
        <div class="flex items-center gap-2 min-w-0">
          <i data-lucide="id-card" class="w-4 h-4 text-[#3F8897] shrink-0"></i>
          <span class="font-bold text-xs text-ink truncate tnums">${summaryTxt}</span>
        </div>
        <div class="flex items-center gap-1 shrink-0">
          ${sentWaiting > 0 ? `<span class="plp-badge ${badgeCls} !py-0.5 !px-2 text-[10.5px] tnums">รอรับ ${sentWaiting}</span>` : ''}
          <i data-lucide="chevron-right" class="w-4 h-4 text-muted"></i>
        </div>
      </button>
    `;
  },

  openIdCardBookReceiveSheet() {
    const dormsMap = this.idCardBookDoc?.dorms || {};
    const locked = this.isReadOnly();
    const waitingDorms = DORMS.filter(dm => dormsMap[dm.id]?.status === 'SENT_TO_NURSE');
    this._idBookCountsDraft = {};
    this._idBookNotesDraft = {};
    DORMS.forEach(dm => {
      const rec = dormsMap[dm.id] || {};
      this._idBookCountsDraft[dm.id] = rec.nurseReceivedCount ?? rec.sentCount ?? rec.expectedCount ?? 0;
      this._idBookNotesDraft[dm.id] = rec.nurseNote || '';
    });

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div>
          <h3 class="plp-t-section text-ink">รับสมุดรวมบัตรประชาชน 6 หอนอน</h3>
          <p class="text-xs text-muted tnums">${formatThaiDate(this.dateISO, true)}</p>
        </div>
        <button type="button" onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>

      <div class="p-4 space-y-3 overflow-y-auto flex-1 text-xs sheet-safe-pb">
        ${!locked && waitingDorms.length > 1 ? `
          <button type="button" onclick="window.ROLE_NURSE.confirmReceiveAllSentIdBooks(this)" class="plp-btn-checkall w-full">✓ กดรับสมุดทั้งหมดที่ส่งมาแล้ว (${waitingDorms.length} หอ)</button>
        ` : ''}

        ${DORMS.map(dm => {
          const rec = dormsMap[dm.id] || {};
          const st = rec.status || 'NONE';
          const sentCnt = rec.sentCount ?? 0;
          const nurseCnt = typeof rec.nurseReceivedCount === 'number' ? rec.nurseReceivedCount : sentCnt;
          const expCnt = rec.expectedCount;
          const mismatch = st !== 'NONE' && ((typeof expCnt === 'number' && sentCnt !== expCnt) || (st === 'NURSE_RECEIVED' && nurseCnt !== sentCnt));

          const badge = st === 'RETURNED_TO_DORM'
            ? { cls: 'plp-badge-green', txt: `หอรับคืนแล้ว (${rec.returnedAt || '-'})` }
            : st === 'NURSE_RECEIVED'
              ? { cls: 'plp-badge-green', txt: `รับแล้ว ${nurseCnt} ใบ (${rec.nurseReceivedAt || '-'})` }
              : st === 'SENT_TO_NURSE'
                ? { cls: 'plp-badge-amber', txt: `รอรับ (${rec.sentAt || '-'})` }
                : { cls: 'plp-badge-neutral', txt: 'ยังไม่ส่ง' };

          return `
            <div class="p-3.5 rounded-2xl bg-[#F2F7FD] space-y-2">
              <div class="flex items-center justify-between gap-2">
                <div class="flex items-center gap-2 min-w-0">
                  <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${dm.main};"></span>
                  <b class="text-sm text-ink truncate">หอ${dm.full}</b>
                </div>
                <span class="plp-badge ${badge.cls} tnums shrink-0">${badge.txt}</span>
              </div>

              ${st !== 'NONE' ? `
                <div class="flex items-center justify-between gap-2 text-[11.5px] tnums">
                  <span>หอส่งมา: <b class="text-ink">${sentCnt} ใบ</b>${typeof expCnt === 'number' ? ` (ยอดควรมี ${expCnt} ใบ)` : ''}</span>
                  ${mismatch ? '<span class="plp-badge plp-badge-red !py-0.5 !px-2 text-[10px]">ยอดไม่ตรง</span>' : ''}
                </div>
                ${rec.sentNote ? `<p class="text-[11px] text-amber-900 bg-amber-50 rounded-xl px-2.5 py-1.5">โน้ตหอ: ${esc(rec.sentNote)}</p>` : ''}
                ${rec.nurseNote && st !== 'SENT_TO_NURSE' ? `<p class="text-[11px] text-[#203A3C] bg-[#E6F1F4] rounded-xl px-2.5 py-1.5">โน้ตพยาบาล: ${esc(rec.nurseNote)}</p>` : ''}
                ${rec.returnNote ? `<p class="text-[11px] text-emerald-900 bg-emerald-50 rounded-xl px-2.5 py-1.5">โน้ตตอนรับคืน: ${esc(rec.returnNote)}</p>` : ''}
              ` : '<p class="text-[11px] text-muted">ยังไม่มีการกดส่งสมุดจากหอนอนนี้</p>'}

              ${!locked && st === 'SENT_TO_NURSE' ? `
                <div class="space-y-1.5 pt-1">
                  <div class="flex items-center gap-1.5">
                    <div class="flex items-center gap-1 bg-white rounded-xl px-2.5 h-9 shrink-0">
                      <span class="text-[11px] text-muted">นับได้</span>
                      <input type="number" min="0" inputmode="numeric" data-no-dirty value="${esc(this._idBookCountsDraft[dm.id])}" oninput="window.ROLE_NURSE._idBookCountsDraft['${dm.id}']=this.value;" class="w-11 text-center font-bold text-xs text-ink outline-none tnums" />
                      <span class="text-[11px] text-muted">ใบ</span>
                    </div>
                    <input type="text" data-no-dirty value="${esc(this._idBookNotesDraft[dm.id] || '')}" oninput="window.ROLE_NURSE._idBookNotesDraft['${dm.id}']=this.value;" placeholder="โน้ตแจ้งกลับหอ (ถ้ามี)..." class="flex-1 min-w-0 h-9 bg-white rounded-xl px-2.5 text-xs outline-none" />
                  </div>
                  <button type="button" onclick="window.ROLE_NURSE.confirmReceiveIdBook('${dm.id}', this)" class="w-full h-9 rounded-xl bg-[#059669] text-white font-bold text-xs active:scale-95 transition">✓ รับสมุดหอ${dm.short}แล้ว</button>
                </div>
              ` : ''}
            </div>
          `;
        }).join('')}
      </div>
    `, false, true, false);
  },

  async confirmReceiveIdBook(dormId, btnEl) {
    if (this.isReadOnly()) return;
    const rawCnt = Number(this._idBookCountsDraft[dormId]);
    if (isNaN(rawCnt) || rawCnt < 0) return this.app.toast('กรุณากรอกจำนวนบัตรที่นับได้ให้ถูกต้องค่ะ', 'error');
    const run = async () => {
      const actor = this.app.profile?.name || this.app.profile?.email || 'พยาบาล';
      const nowT = nowHHMM();
      const note = (this._idBookNotesDraft[dormId] || '').trim();
      await FB.saveDocMerge(['idCardBookLogs', this.dateISO], {
        date: this.dateISO,
        dorms: {
          [dormId]: {
            status: 'NURSE_RECEIVED',
            nurseReceivedCount: rawCnt,
            nurseReceivedAt: nowT,
            nurseReceivedBy: actor,
            nurseNote: note
          }
        }
      });
      this.app.toast(`รับสมุดบัตร ปชช. หอ${getDorm(dormId).short} (${rawCnt} ใบ) เรียบร้อยแล้วค่ะ`, 'success');
      setTimeout(() => this.openIdCardBookReceiveSheet(), 120);
    };
    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังรับ...');
    else await run();
  },

  async confirmReceiveAllSentIdBooks(btnEl) {
    if (this.isReadOnly()) return;
    const dormsMap = this.idCardBookDoc?.dorms || {};
    const waitingDorms = DORMS.filter(dm => dormsMap[dm.id]?.status === 'SENT_TO_NURSE');
    if (!waitingDorms.length) return;
    const run = async () => {
      const actor = this.app.profile?.name || this.app.profile?.email || 'พยาบาล';
      const nowT = nowHHMM();
      const patchDorms = {};
      waitingDorms.forEach(dm => {
        const cntVal = Number(this._idBookCountsDraft[dm.id]);
        patchDorms[dm.id] = {
          status: 'NURSE_RECEIVED',
          nurseReceivedCount: isNaN(cntVal) ? (dormsMap[dm.id]?.sentCount ?? 0) : cntVal,
          nurseReceivedAt: nowT,
          nurseReceivedBy: actor,
          nurseNote: (this._idBookNotesDraft[dm.id] || '').trim()
        };
      });
      await FB.saveDocMerge(['idCardBookLogs', this.dateISO], { date: this.dateISO, dorms: patchDorms });
      this.app.closeSheet(true);
      this.app.toast(`รับสมุดบัตร ปชช. ครบทั้ง ${waitingDorms.length} หอแล้วค่ะ`, 'success');
    };
    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังรับ...');
    else await run();
  },

  /* ========================================================================
   * Formal LINE Formatter + Export PNG โฉมการ์ดหน้าเว็บแอปเป๊ะ (มีรูป นร. + ใช้ช่อง การดูแล/รักษา แทนอาการเสมอ)
   * ======================================================================== */
  formatFormalThaiDate(iso) {
    if (!iso || iso.length < 10) return '-';
    const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    const wd = THAI_WEEKDAYS_SHORT[dt.getDay()] || '';
    const monthFull = THAI_MONTHS_FULL[m - 1] || '';
    return `${wd}. ${d} ${monthFull} ${y + 543}`;
  },

  formatFormalStudentPrefix(st) {
    const full = String(st?.fullName || st?.studentName || st?.fullNameNoTitle || st?.studentNameNoTitle || '-').trim();
    const nick = String(st?.nickname || '').trim();
    const cls = String(st?.className || '').trim();
    const nickPart = (nick && !full.includes(nick)) ? ` ${nick}` : '';
    const clsPart = cls ? ` ห้อง ${cls}` : '';
    return `${full}${nickPart}${clsPart}`;
  },

_photoDataUrlCache: {},

  extractDriveFileId(url) {
    const s = String(url || '').trim();
    if (!s) return '';
    const m1 = s.match(/\/d\/([a-zA-Z0-9_-]{15,})/);
    if (m1) return m1[1];
    const m2 = s.match(/[?&]id=([a-zA-Z0-9_-]{15,})/);
    if (m2) return m2[1];
    return '';
  },

  cropDataUrlToSquare(dataUrl, size = 160) {
    return new Promise((resolve) => {
      if (!dataUrl || typeof Image === 'undefined') return resolve(dataUrl || '');
      const img = new Image();
      img.onload = () => {
        try {
          const iw = img.naturalWidth || img.width || 0;
          const ih = img.naturalHeight || img.height || 0;
          if (!iw || !ih) return resolve(dataUrl);
          const side = Math.min(iw, ih);
          const sx = Math.round((iw - side) / 2);
          // ภาพแนวตั้งให้ขยับจุดครอปขึ้นด้านบนเล็กน้อยเพื่อไม่ให้ตัดศีรษะ
          const sy = ih > iw ? Math.round((ih - side) * 0.18) : Math.round((ih - side) / 2);
          const cv = document.createElement('canvas');
          cv.width = size;
          cv.height = size;
          const ctx = cv.getContext('2d');
          ctx.fillStyle = '#EBF1F6';
          ctx.fillRect(0, 0, size, size);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
          resolve(cv.toDataURL('image/jpeg', 0.92));
        } catch (_) {
          resolve(dataUrl);
        }
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    });
  },

  async preloadExportPhotos(items = []) {
    const cfg = this.app.getCfg();
    const missingIds = [];
    const inlineTasks = [];

    items.forEach(it => {
      const rawPhoto = String(it.st?.photoUrl || it.st?.photo || '').trim();
      if (!rawPhoto) return;
      const fid = this.extractDriveFileId(rawPhoto);
      if (fid) {
        if (!this._photoDataUrlCache[fid] && !missingIds.includes(fid)) {
          missingIds.push(fid);
        }
      } else if (rawPhoto.startsWith('data:image/')) {
        const inlineKey = `inline_${rawPhoto.length}_${rawPhoto.slice(0, 48)}`;
        if (!this._photoDataUrlCache[inlineKey]) {
          inlineTasks.push({ key: inlineKey, dataUrl: rawPhoto });
        }
      }
    });

    if (missingIds.length && cfg.gasBridgeUrl) {
      try {
        FB.setBridgeConfig(cfg.gasBridgeUrl, cfg.gasBridgeSecret || 'PLP-BRIDGE-2569');
        const res = await FB.callBridgeGet('getPhotosBase64', { ids: missingIds.join(',') });
        if (res?.photos) {
          const entries = Object.entries(res.photos);
          await Promise.all(entries.map(async ([fid, dUrl]) => {
            this._photoDataUrlCache[fid] = await this.cropDataUrlToSquare(dUrl, 160);
          }));
        }
      } catch (_) {}
    }

    if (inlineTasks.length) {
      await Promise.all(inlineTasks.map(async ({ key, dataUrl }) => {
        this._photoDataUrlCache[key] = await this.cropDataUrlToSquare(dataUrl, 160);
      }));
    }
  },

  buildExportAvatarHTML(st, dormColor = '#3F8897') {
    const nick = String(st?.nickname || st?.fullNameNoTitle || '?').trim();
    const initials = nick.slice(0, 2);
    const rawPhoto = String(st?.photoUrl || st?.photo || '').trim();
    const fid = this.extractDriveFileId(rawPhoto);
    let cachedDataUrl = '';
    if (fid) {
      cachedDataUrl = this._photoDataUrlCache[fid] || '';
    } else if (rawPhoto.startsWith('data:image/')) {
      const inlineKey = `inline_${rawPhoto.length}_${rawPhoto.slice(0, 48)}`;
      cachedDataUrl = this._photoDataUrlCache[inlineKey] || rawPhoto;
    }

    if (cachedDataUrl) {
      return `
        <div style="width:40px;height:40px;border-radius:999px;background:#EBF1F6;border:2px solid #FFFFFF;box-shadow:0 1px 3px rgba(32,58,60,0.12);overflow:hidden;flex-shrink:0;">
          <img src="${cachedDataUrl}" width="40" height="40" style="width:40px;height:40px;display:block;border-radius:999px;" />
        </div>
      `;
    }
    return `
      <div style="width:40px;height:40px;border-radius:999px;background:#EBF1F6;border:2px solid #FFFFFF;box-shadow:0 1px 3px rgba(32,58,60,0.12);flex-shrink:0;text-align:center;line-height:36px;font-weight:700;font-size:13px;color:${dormColor};">
        ${esc(initials)}
      </div>
    `;
  },

  buildFormalLineText({ heading, dateISO, items }) {
    const particle = this.app.profile?.particle || 'ค่ะ';
    const lines = [
      heading,
      `วันที่ ${this.formatFormalThaiDate(dateISO || this.dateISO)} จำนวน ${items.length} คน`,
      ''
    ];
    items.forEach((it, idx) => {
      lines.push(`${idx + 1}. ${it.formalLine}`);
    });
    if (!items.length) lines.push('ไม่มีรายชื่อนักเรียน');
    lines.push('', `ขอบคุณ${particle} 🙏🏻`);
    return lines.join('\n');
  },

buildUILikeExportPngHTML({ heading, dateISO, barBg, barText, dot, items, emptyText }) {
    const schoolName = this.app.getCfg().schoolName || 'โรงเรียนพิษณุโลกปัญญานุกูล';
    return `
      <div style="font-family:'Sarabun',sans-serif;background:#F2F7FD;color:#203A3C;width:100%;box-sizing:border-box;padding:14px;line-height:1.45;">
        <div style="background:#FFFFFF;border-radius:22px;overflow:hidden;box-shadow:0 6px 20px rgba(32,58,60,0.08);border:1px solid #E4EDF2;">
          <div style="background:${barBg || '#DCF0F3'};color:${barText || '#203A3C'};padding:12px 16px 13px;">
            <div style="font-size:11px;opacity:0.8;font-weight:600;line-height:1.3;margin-bottom:5px;">
              ${esc(schoolName)} · งานส่งเสริมสุขภาพ · วันที่ ${esc(this.formatFormalThaiDate(dateISO || this.dateISO))}
            </div>
            <table style="width:100%;border-collapse:collapse;">
              <tr>
                <td style="vertical-align:middle;width:16px;padding:0;">
                  <span style="display:inline-block;width:10px;height:10px;border-radius:999px;background:${dot || '#3F8897'};position:relative;top:1px;"></span>
                </td>
                <td style="vertical-align:middle;padding:0 8px 0 4px;">
                  <span style="font-size:16.5px;font-weight:700;line-height:1.25;display:inline-block;">${esc(heading)}</span>
                </td>
                <td style="vertical-align:middle;text-align:right;white-space:nowrap;padding:0;">
                  <span style="display:inline-block;background:rgba(255,255,255,0.88);color:#203A3C;padding:2px 11px 4px;border-radius:999px;font-size:12.5px;font-weight:700;line-height:1.2;">${items.length} คน</span>
                </td>
              </tr>
            </table>
          </div>

          <div style="background:#FFFFFF;">
            ${items.map((it, idx) => `
              <div style="padding:13px 15px;${idx > 0 ? 'border-top:1px solid #E6EEF2;' : ''}">
                <table style="width:100%;border-collapse:collapse;">
                  <tr>
                    <td style="vertical-align:top;width:50px;padding:2px 10px 0 0;">
                      ${this.buildExportAvatarHTML(it.st, it.dormColor || '#3F8897')}
                    </td>
                    <td style="vertical-align:top;padding:0;">
                      <div style="line-height:1.4;">
                        <span style="font-weight:700;font-size:14.5px;color:#203A3C;">${esc(it.st?.nickname || it.cardTitle)}</span>
                        <span style="font-size:13px;color:#334E52;margin-left:5px;">${esc(it.st?.fullNameNoTitle || '')}</span>
                        ${it.st?.className ? `<span style="font-size:12px;color:#5E7275;margin-left:4px;">(${esc(it.st.className)})</span>` : ''}
                      </div>
                      <div style="margin-top:2px;font-size:11.5px;color:#5E7275;line-height:1.4;">
                        ${it.locTag ? `<span style="font-weight:700;color:${it.dormColor || '#203A3C'};margin-right:6px;">● ${esc(it.locTag)}</span>` : ''}
                        ${it.metaLine ? `<span>${esc(it.metaLine)}</span>` : ''}
                        ${it.temp ? `<span style="color:#BE123C;font-weight:700;margin-left:4px;">· ${esc(it.temp)}°C</span>` : ''}
                      </div>
                      ${it.serviceLine ? `<div style="margin-top:6px;font-size:13px;color:#203A3C;white-space:pre-line;line-height:1.45;"><b style="color:#3F8897;">การดูแล:</b> ${esc(it.serviceLine)}</div>` : ''}
                      ${it.diseaseLine ? `<div style="margin-top:4px;font-size:12.5px;font-weight:700;color:#BE123C;">โรคติดต่อ/ATK: ${esc(it.diseaseLine)}</div>` : ''}
                      ${it.careActionLine ? `<div style="margin-top:3px;font-size:12px;font-weight:600;color:#3F8897;">การดูแลและส่งต่อ: ${esc(it.careActionLine)}</div>` : ''}
                      ${it.hospitalLine ? `<div style="margin-top:3px;font-size:12px;font-weight:700;color:#9F1239;">สถานพยาบาล: ${esc(it.hospitalLine)}</div>` : ''}
                      ${it.continuousCareLine ? `<div style="margin-top:4px;font-size:13px;font-weight:700;color:#6D28D9;">เฝ้าระวัง: ${esc(it.continuousCareLine)}</div>` : ''}
                      ${it.queueReasonLine ? `<div style="margin-top:5px;font-size:13px;font-weight:600;color:#203A3C;">เหตุผลที่เรียก: ${esc(it.queueReasonLine)}</div>` : ''}
                      ${it.noteLine ? `<div style="margin-top:3px;font-size:12px;color:#5E7275;white-space:pre-line;">หมายเหตุ: ${esc(it.noteLine)}</div>` : ''}
                    </td>
                  </tr>
                </table>
              </div>
            `).join('') || `<div style="padding:20px;text-align:center;font-size:12.5px;color:#5E7275;">${esc(emptyText || 'ไม่มีรายชื่อนักเรียน')}</div>`}
          </div>
        </div>
      </div>
    `;
  },

  openExportSelectSheet({ heading, filenamePrefix, barBg, barText, dot, items, emptyText }) {
    if (!items.length) return this.app.toast(emptyText || 'ไม่มีรายชื่อให้ส่งออกค่ะ', 'info');
    this._exportSelectState = {
      heading,
      filenamePrefix,
      barBg,
      barText,
      dot,
      items,
      emptyText,
      selectedIds: new Set(items.map(it => it.id))
    };
    this.renderExportSelectSheet();
  },

  toggleExportItemDom(itemId, checked) {
    const st = this._exportSelectState;
    if (!st) return;
    if (checked) st.selectedIds.add(itemId);
    else st.selectedIds.delete(itemId);
    this.updateExportSelectButtonsDom();
  },

  toggleExportSelectAll(all) {
    const st = this._exportSelectState;
    if (!st) return;
    st.selectedIds = all ? new Set(st.items.map(it => it.id)) : new Set();
    document.querySelectorAll('[data-exp-chk]').forEach(cb => { cb.checked = all; });
    this.updateExportSelectButtonsDom();
  },

  updateExportSelectButtonsDom() {
    const st = this._exportSelectState;
    if (!st) return;
    const cnt = st.selectedIds.size;
    const bCopy = document.getElementById('btnExpCopySel');
    const bPng = document.getElementById('btnExpPngSel');
    if (bCopy) { bCopy.disabled = cnt === 0; bCopy.textContent = `คัดลอกข้อความ (${cnt})`; }
    if (bPng) { bPng.disabled = cnt === 0; bPng.textContent = `บันทึกภาพ PNG (${cnt})`; }
  },

  renderExportSelectSheet() {
    const st = this._exportSelectState;
    if (!st) return;
    const cnt = st.selectedIds.size;
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="plp-t-section text-ink truncate">เลือกรายชื่อที่จะส่งออก</h3>
          <p class="text-xs text-muted truncate">${esc(st.heading)} (${st.items.length} คน)</p>
        </div>
        <button type="button" onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="px-4 py-2.5 bg-[#F2F7FD] border-b border-line/60 flex items-center justify-between text-xs shrink-0">
        <span class="font-semibold text-muted">ติ๊กเลือกเฉพาะคนที่ต้องการส่ง LINE</span>
        <div class="flex items-center gap-2">
          <button type="button" onclick="window.ROLE_NURSE.toggleExportSelectAll(true)" class="font-bold text-[#3F8897]">เลือกทั้งหมด</button>
          <span class="text-muted">·</span>
          <button type="button" onclick="window.ROLE_NURSE.toggleExportSelectAll(false)" class="font-bold text-muted">ล้างทั้งหมด</button>
        </div>
      </div>
      <div class="p-4 space-y-2 overflow-y-auto flex-1 text-xs">
        ${st.items.map((it, idx) => `
          <label class="p-3 rounded-2xl bg-[#F2F7FD] flex items-start gap-2.5 cursor-pointer">
            <input type="checkbox" data-exp-chk checked onchange="window.ROLE_NURSE.toggleExportItemDom('${esc(it.id)}',this.checked)" class="w-4 h-4 mt-1 accent-[#203A3C] shrink-0" />
            ${avatarHTML(it.st, 'sm')}
            <div class="min-w-0 flex-1">
              <p class="font-bold text-ink">${idx + 1}. ${esc(it.cardTitle)}</p>
              ${it.serviceLine ? `<p class="text-[11px] text-ink/85 line-clamp-2">การดูแล: ${esc(it.serviceLine)}</p>` : ''}
              ${it.continuousCareLine ? `<p class="text-[11px] font-semibold text-purple-800">เฝ้าระวัง: ${esc(it.continuousCareLine)}</p>` : ''}
              ${it.diseaseLine ? `<p class="text-[11px] font-semibold text-rose-700">โรคติดต่อ: ${esc(it.diseaseLine)}</p>` : ''}
              ${it.queueReasonLine ? `<p class="text-[11px] text-muted">${esc(it.queueReasonLine)}</p>` : ''}
            </div>
          </label>
        `).join('')}
      </div>
      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb grid grid-cols-2 gap-2">
        <button id="btnExpCopySel" type="button" onclick="window.ROLE_NURSE.executeSelectedExport('copy')" class="plp-btn plp-btn-secondary text-xs">คัดลอกข้อความ (${cnt})</button>
        <button id="btnExpPngSel" type="button" onclick="window.ROLE_NURSE.executeSelectedExport('png', this)" class="plp-btn plp-btn-primary text-xs">บันทึกภาพ PNG (${cnt})</button>
      </div>
    `, false, true, false);
  },

  async executeSelectedExport(mode, btnEl) {
    const st = this._exportSelectState;
    if (!st) return;
    const picked = st.items.filter(it => st.selectedIds.has(it.id));
    if (!picked.length) return this.app.toast('กรุณาเลือกอย่างน้อย 1 รายชื่อค่ะ', 'error');

    if (mode === 'copy') {
      const txt = this.buildFormalLineText({ heading: st.heading, dateISO: this.dateISO, items: picked });
      this.app.closeSheet(true);
      this.app.copyText(txt);
      return;
    }

    const run = async () => {
      await this.preloadExportPhotos(picked);
      const html = this.buildUILikeExportPngHTML({
        heading: st.heading,
        dateISO: this.dateISO,
        barBg: st.barBg,
        barText: st.barText,
        dot: st.dot,
        items: picked,
        emptyText: st.emptyText
      });
      this.app.closeSheet(true);
      await exportCardAsPng(html, `${st.filenamePrefix}_${this.dateISO}.png`, (m, t) => this.app.toast(m, t));
    };
    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังเตรียมรูป...');
    else await run();
  },

  getStudentMetaForCase(c) {
    const st = this.findStudentById(c.studentId) || {
      id: c.studentId || '',
      nickname: c.nickname || c.studentNameNoTitle || '-',
      fullNameNoTitle: c.studentNameNoTitle || c.studentName || '-',
      fullName: c.studentName || c.studentNameNoTitle || '-',
      className: c.className || '',
      dormId: c.dormId || '',
      weight: c.weight || ''
    };
    const dormId = c.dormId || st.dormId || '';
    const dm = dormId && dormId !== 'day' ? getDorm(dormId) : null;
    const isDay = dormId === 'day' || (c.className || '').includes('ไป-กลับ');
    const houseBadge = isDay
      ? `<span class="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5E7275]"><i data-lucide="backpack" class="w-3 h-3 text-[#3F8897]"></i><span>ไป-กลับ</span></span>`
      : dm
        ? `<span class="inline-flex items-center gap-1 text-[11px] font-semibold text-ink"><i data-lucide="home" class="w-3 h-3" style="color:${dm.main};"></i><span>${esc(dm.short)}</span></span>`
        : '';
    const weightVal = st.weight || c.weight || '';
    return { st, dormId, dm, houseBadge, weightVal };
  },

  /* ========================================================================
   * แท็บ 2 (หน้าหลัก): เรือนพยาบาล
   * ======================================================================== */
  render(root) {
    if (this.tab === 'screening') this.renderScreeningTab(root);
    else if (this.tab === 'pathogen') this.renderPathogenTab(root);
    else if (this.tab === 'history') this.renderHistoryTab(root);
    else if (this.tab === 'stats') this.renderStatsTab(root);
    else this.renderInfirmaryTab(root);
  },

  filterGlobalInfirmaryDom(qVal) {
    this.infirmarySearch = qVal;
    const q = qVal.trim().toLowerCase();
    const resBox = document.getElementById('nurseGlobalSearchResults');
    const secWrap = document.getElementById('nurseStatusSectionsWrap');
    if (!resBox || !secWrap) return;

    if (!q) {
      resBox.classList.add('hidden');
      resBox.innerHTML = '';
      secWrap.classList.remove('hidden');
      return;
    }

    const symMaster = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;
    const matched = this.cases.filter(c => {
      const hay = `${c.nickname || ''} ${c.studentNameNoTitle || ''} ${c.studentName || ''} ${c.className || ''} ${c.symptoms || ''} ${c.service || ''} ${c.pathogen || ''} ${c.note || ''} ${c.status || ''}`.toLowerCase();
      return hay.includes(q);
    });

    secWrap.classList.add('hidden');
    resBox.classList.remove('hidden');
    resBox.innerHTML = `
      <div class="px-4 py-2.5 bg-[#EBF1F6] flex items-center justify-between gap-2">
        <span class="font-bold text-sm text-ink tnums">ผลการค้นหา (${matched.length} เคส)</span>
        <button type="button" onclick="window.ROLE_NURSE.clearGlobalSearch()" class="text-xs font-semibold text-[#3F8897]">ล้างคำค้นหา</button>
      </div>
      <div class="divide-y divide-line/60 bg-white">
        ${matched.map(c => this.renderCaseCardHTML(c, symMaster, '', true)).join('') || '<div class="p-5 text-center text-muted">ไม่พบเคสที่ตรงกับคำค้นหา</div>'}
      </div>
    `;
    if (window.lucide) lucide.createIcons();
  },

  clearGlobalSearch() {
    this.infirmarySearch = '';
    const inp = document.getElementById('nurseGlobalSearchInp');
    if (inp) {
      inp.value = '';
      const cb = document.getElementById('nurseGlobalSearchInp_clr');
      if (cb) cb.classList.add('hidden');
    }
    this.filterGlobalInfirmaryDom('');
  },

  filterGroupDom(statusKey, qVal) {
    this.groupSearchMap[statusKey] = qVal;
    const q = qVal.trim().toLowerCase();
    const box = document.getElementById(`groupCards_${encodeURIComponent(statusKey)}`);
    if (!box) return;
    box.querySelectorAll('[data-case-card]').forEach(el => {
      const hay = el.getAttribute('data-hay') || '';
      el.style.display = (!q || hay.includes(q)) ? '' : 'none';
    });
  },

  toggleGroupSearch(statusKey) {
    if (this.groupSearchMap[statusKey] === undefined) {
      this.groupSearchMap[statusKey] = '';
      if (CLOSED_STATUSES.includes(statusKey)) this.closedOpenMap[statusKey] = true;
    } else {
      delete this.groupSearchMap[statusKey];
    }
    this.app.render();
    if (this.groupSearchMap[statusKey] !== undefined) {
      const inp = document.getElementById(`grpSearchInp_${encodeURIComponent(statusKey)}`);
      if (inp) inp.focus();
    }
  },

  getCaseActionButtonsHTML(c) {
    if (this.isReadOnly()) return '';
    const st = normalizeCaseStatus(c.status);
    if (CLOSED_STATUSES.includes(st)) return '';

    const btns = [];
    const addBtn = (nextStatus, label, primary = false) => {
      btns.push(`
        <button type="button" onclick="window.ROLE_NURSE.transitionCaseStatus('${esc(c.id)}','${nextStatus}')" class="h-10 px-3 rounded-2xl text-xs font-bold transition active:scale-[0.98] ${primary ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}">${label}</button>
      `);
    };

    if (st === 'รอตรวจ') {
      addBtn('พักสังเกตอาการ', 'พักสังเกตอาการ', true);
      addBtn('รอกลับห้อง/หอ', 'รอกลับห้อง/หอ', false);
      addBtn('รอส่งต่อ รพ.', 'รอส่งต่อ รพ.', false);
    } else if (st === 'พักสังเกตอาการ') {
      addBtn('รอกลับห้อง/หอ', 'รอกลับห้อง/หอ', true);
      addBtn('รอส่งต่อบ้าน', 'รอส่งต่อบ้าน', false);
      addBtn('รอส่งต่อ รพ.', 'รอส่งต่อ รพ.', false);
    } else if (st === 'รอส่งต่อ รพ.') {
      addBtn('รอกลับห้อง/หอ', 'รอกลับห้อง/หอ', true);
      addBtn('ผู้ปกครองรับกลับแล้ว', 'ผู้ปกครองรับกลับแล้ว', false);
    } else if (st === 'รอกลับห้อง/หอ') {
      addBtn('ครูรับกลับแล้ว', 'ครูรับกลับแล้ว', true);
    } else if (st === 'รอส่งต่อบ้าน') {
      addBtn('ผู้ปกครองรับกลับแล้ว', 'ผู้ปกครองรับกลับแล้ว', true);
    }

    return btns.length ? `<div class="flex flex-wrap gap-1.5 pt-1">${btns.join('')}</div>` : '';
  },

  renderStatusGroupCardHTML(g, list, symMaster, collapsible = false) {
    const gKeyEnc = encodeURIComponent(g.key);
    const gQ = (this.groupSearchMap[g.key] || '').trim().toLowerCase();
    const showGrpSearch = this.groupSearchMap[g.key] !== undefined;
    const isExpanded = !collapsible || this.dashFilter === 'รับกลับแล้ว' || Boolean(this.closedOpenMap[g.key]) || showGrpSearch;

    return `
      <section class="soft-card overflow-hidden">
        <div class="px-3.5 py-2.5 flex items-center justify-between gap-2" style="background:${g.barBg};color:${g.barText};">
          <div class="flex items-center gap-2 min-w-0 flex-1 ${collapsible ? 'cursor-pointer' : ''}" ${collapsible ? `onclick="window.ROLE_NURSE.closedOpenMap['${esc(g.key)}']=!window.ROLE_NURSE.closedOpenMap['${esc(g.key)}'];window.APP.render();"` : ''}>
            <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${g.dot};"></span>
            <h3 class="font-bold text-sm shrink-0">${g.label}</h3>
            <span class="px-2 py-0.5 rounded-full bg-white/75 text-xs font-bold tnums shrink-0">${list.length}</span>
            ${showGrpSearch ? `
              <input id="grpSearchInp_${gKeyEnc}" type="search" value="${esc(this.groupSearchMap[g.key] || '')}" onclick="event.stopPropagation()" oninput="window.ROLE_NURSE.filterGroupDom('${esc(g.key)}',this.value)" placeholder="ค้นหาในกลุ่ม..." class="flex-1 min-w-0 h-7 bg-white/85 rounded-xl px-2.5 text-xs text-ink outline-none" />
            ` : ''}
          </div>
          <div class="flex items-center gap-0.5 shrink-0">
            <button type="button" onclick="window.ROLE_NURSE.toggleGroupSearch('${esc(g.key)}')" class="w-8 h-8 rounded-xl hover:bg-black/5 text-ink flex items-center justify-center" title="ค้นหาในกลุ่มนี้">
              <i data-lucide="${showGrpSearch ? 'x' : 'search'}" class="w-4 h-4"></i>
            </button>
            <button type="button" onclick="window.ROLE_NURSE.copyStatusGroupText('${esc(g.key)}')" class="w-8 h-8 rounded-xl hover:bg-black/5 text-ink flex items-center justify-center" title="คัดลอกข้อความ">
              <i data-lucide="copy" class="w-4 h-4"></i>
            </button>
            <button type="button" onclick="window.ROLE_NURSE.openStatusGroupExportSheet('${esc(g.key)}')" class="w-8 h-8 rounded-xl hover:bg-black/5 text-ink flex items-center justify-center" title="เลือกรายชื่อ / บันทึกภาพ PNG">
              <i data-lucide="image" class="w-4 h-4"></i>
            </button>
            ${collapsible ? `
              <button type="button" onclick="window.ROLE_NURSE.closedOpenMap['${esc(g.key)}']=!window.ROLE_NURSE.closedOpenMap['${esc(g.key)}'];window.APP.render();" class="w-8 h-8 rounded-xl hover:bg-black/5 text-muted flex items-center justify-center">
                <i data-lucide="${isExpanded ? 'chevron-up' : 'chevron-down'}" class="w-4 h-4"></i>
              </button>
            ` : ''}
          </div>
        </div>

        ${isExpanded ? `
          <div id="groupCards_${gKeyEnc}" class="divide-y divide-line/60 bg-white">
            ${list.map(c => this.renderCaseCardHTML(c, symMaster, gQ)).join('') || `<div class="p-4 text-center text-muted">ไม่มีเคสในสถานะ${g.label}</div>`}
          </div>
        ` : ''}
      </section>
    `;
  },

  renderInfirmaryTab(root) {
    const locked = this.isReadOnly();
    if (this._showSkeleton) {
      root.innerHTML = `<div class="space-y-4 text-xs">${this.renderIdCardBookTopBarHTML()}${this.renderWeeklyStripHTML()}${renderSkeletonListHTML(3)}</div>`;
      return;
    }

    const symMaster = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;
    const careCases = this.getContinuousCareCases();
    const contagiousCases = this.getContagiousCasesToday();
    const waitExamCnt = this.cases.filter(c => c.status === 'รอตรวจ').length;
    const obsCnt = this.cases.filter(c => c.status === 'พักสังเกตอาการ').length;
    const referCnt = this.cases.filter(c => ['รอส่งต่อบ้าน', 'รอส่งต่อ รพ.'].includes(c.status)).length;
    const closedCnt = this.cases.filter(c => CLOSED_STATUSES.includes(c.status)).length;
    const curMonthKey = this.dateISO.slice(0, 7);
    const curMonthDoc = this.monthlyStatsCache[curMonthKey] || this.monthlyStatsDoc;
    const monthTotal = curMonthDoc?.totalVisits ?? curMonthDoc?.totalCases ?? this.cases.length;

    const globalQ = (this.infirmarySearch || '').trim().toLowerCase();
    const filteredAll = this.cases.filter(c => {
      if (this.dashFilter === 'care') return careCases.some(x => x.id === c.id);
      if (this.dashFilter === 'ส่งต่อ') return ['รอส่งต่อบ้าน', 'รอส่งต่อ รพ.'].includes(c.status);
      if (this.dashFilter === 'รับกลับแล้ว') return CLOSED_STATUSES.includes(c.status);
      if (this.dashFilter !== 'all') return c.status === this.dashFilter;
      return true;
    });

    const dashCards = [
      { key: 'care', label: 'เฝ้าระวัง', cnt: careCases.length, bg: '#EDE6FA', fg: '#5B21B6' },
      { key: 'รอตรวจ', label: 'รอตรวจ', cnt: waitExamCnt, bg: '#EAF5D3', fg: '#203A3C' },
      { key: 'พักสังเกตอาการ', label: 'สังเกต', cnt: obsCnt, bg: '#FEF0C3', fg: '#203A3C' },
      { key: 'ส่งต่อ', label: 'ส่งต่อ', cnt: referCnt, bg: '#FFE4E8', fg: '#9F1239' },
      { key: 'รับกลับแล้ว', label: 'รับกลับแล้ว', cnt: closedCnt, bg: '#EBF1F6', fg: '#203A3C' }
    ];

    const groupsToShow = this.dashFilter === 'รับกลับแล้ว'
      ? []
      : ACTIVE_STATUSES.filter(g => this.dashFilter === 'all' || this.dashFilter === g.key || (this.dashFilter === 'ส่งต่อ' && ['รอส่งต่อบ้าน', 'รอส่งต่อ รพ.'].includes(g.key)));
    const showClosedGroups = (this.dashFilter === 'all' || this.dashFilter === 'รับกลับแล้ว');

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        ${this.renderIdCardBookTopBarHTML()}
        ${this.renderWeeklyStripHTML()}
        ${locked ? renderReadOnlyBannerHTML(this.dateISO) : ''}

        <section class="soft-card plp-elevated p-4 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <div class="min-w-0">
              <div class="flex items-baseline gap-2">
                <span class="font-bold text-lg text-ink tnums">${this.cases.length} เคส</span>
                <span class="text-[11px] text-muted tnums">· ${formatThaiDate(this.dateISO)}</span>
              </div>
              <p class="text-[11px] text-muted tnums">สะสมเดือนนี้ ${monthTotal} เคส</p>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button type="button" onclick="window.ROLE_NURSE.syncTodayFromSheet()" ${this.syncingToday ? 'disabled' : ''} class="w-10 h-10 rounded-2xl bg-[#EBF1F6] text-ink flex items-center justify-center active:scale-95 transition" title="ดึงข้อมูลจากชีต">
                <i data-lucide="refresh-cw" class="w-4 h-4 ${this.syncingToday ? 'animate-spin' : ''}"></i>
              </button>
              <button type="button" onclick="window.ROLE_NURSE.infirmarySearchOpen=!window.ROLE_NURSE.infirmarySearchOpen;if(!window.ROLE_NURSE.infirmarySearchOpen)window.ROLE_NURSE.infirmarySearch='';window.APP.render();setTimeout(()=>document.getElementById('nurseGlobalSearchInp')?.focus(),40);" class="w-10 h-10 rounded-2xl ${this.infirmarySearchOpen ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'} flex items-center justify-center active:scale-95 transition" title="ค้นหาทั้งหมด">
                <i data-lucide="search" class="w-4 h-4"></i>
              </button>
              ${!locked ? `
                <button type="button" onclick="window.ROLE_NURSE.openCaseSheet(null)" class="h-10 px-3.5 rounded-2xl bg-[#203A3C] text-white font-bold text-xs flex items-center gap-1 active:scale-95 transition">
                  <i data-lucide="plus" class="w-4 h-4"></i> <span>เปิดเคส</span>
                </button>
              ` : ''}
            </div>
          </div>

          ${this.infirmarySearchOpen ? renderSearchBoxHTML({
            id: 'nurseGlobalSearchInp',
            value: this.infirmarySearch,
            oninputExpr: 'window.ROLE_NURSE.filterGlobalInfirmaryDom(this.value)',
            placeholder: 'ค้นหาชื่อเล่น ชื่อจริง ห้อง โรค หรืออาการ...',
            bgClass: 'bg-[#EBF1F6]'
          }) : ''}

          <div class="grid grid-cols-5 gap-1 text-center tnums">
            ${dashCards.map(dc => {
              const on = this.dashFilter === dc.key;
              return `
                <button type="button" onclick="window.ROLE_NURSE.dashFilter=window.ROLE_NURSE.dashFilter==='${dc.key}'?'all':'${dc.key}';window.APP.render();" class="py-2 px-1 rounded-2xl transition ${on ? 'ring-2 ring-[#203A3C]' : ''}" style="background:${dc.bg};color:${dc.fg};">
                  <p class="font-bold text-sm leading-none">${dc.cnt}</p>
                  <p class="text-[10px] font-semibold mt-1 truncate">${dc.label}</p>
                </button>
              `;
            }).join('')}
          </div>
        </section>

        <section id="nurseGlobalSearchResults" class="soft-card overflow-hidden hidden"></section>

        <div id="nurseStatusSectionsWrap" class="space-y-4">
          ${careCases.length ? `
            <section class="soft-card plp-elevated overflow-hidden">
              <div class="px-4 py-2.5 bg-[#EDE6FA] flex items-center justify-between gap-2">
                <div class="flex items-center gap-2 min-w-0">
                  <span class="w-2.5 h-2.5 rounded-full bg-[#7C3AED] shrink-0"></span>
                  <h2 class="font-bold text-sm text-ink truncate tnums">ดูแลต่อเนื่อง / เฝ้าระวัง (${careCases.length})</h2>
                </div>
                <div class="flex items-center gap-1 shrink-0">
                  <button type="button" onclick="window.ROLE_NURSE.copyCareListText()" class="w-8 h-8 rounded-xl hover:bg-black/5 text-ink flex items-center justify-center" title="คัดลอกข้อความ">
                    <i data-lucide="copy" class="w-4 h-4"></i>
                  </button>
                  <button type="button" onclick="window.ROLE_NURSE.openCareListExportSheet()" class="w-8 h-8 rounded-xl hover:bg-black/5 text-ink flex items-center justify-center" title="เลือกรายชื่อ / บันทึกภาพ PNG">
                    <i data-lucide="image" class="w-4 h-4"></i>
                  </button>
                </div>
              </div>
              <div class="divide-y divide-line/60 bg-white">
                ${careCases.map(c => {
                  const { st, houseBadge, dormId } = this.getStudentMetaForCase(c);
                  const stNorm = normalizeCaseStatus(c.status);
                  const backInRoom = stNorm === 'ครูรับกลับแล้ว';
                  const dormMarkedHome = dormId && dormId !== 'day' && this.dormPubTodayMap?.[dormId]?.statuses?.[c.studentId] === 'AT_HOME';
                  return `
                    <div class="p-3.5 flex items-start justify-between gap-2">
                      <div class="flex items-start gap-2.5 min-w-0">
                        ${avatarHTML(st, 'sm')}
                        <div class="min-w-0">
                          <div class="flex items-center gap-1.5 flex-wrap">
                            <span class="plp-t-card truncate">${formatStudentNameHTML(st)}</span>
                            ${houseBadge}
                          </div>
                          <div class="flex flex-wrap items-center gap-1 mt-1">
                            <span class="plp-badge ${backInRoom ? 'plp-badge-neutral' : 'plp-badge-amber'} !py-0.5 !px-2 text-[10px]">${backInRoom ? 'กลับห้อง/หอแล้ว' : esc(stNorm)}</span>
                            ${dormMarkedHome ? '<span class="plp-badge plp-badge-green !py-0.5 !px-2 text-[10px]">หอแจ้งกลับบ้านแล้ว</span>' : ''}
                          </div>
                          <p class="text-rose-700 font-semibold mt-1 leading-snug">${esc(c.continuousCare)}</p>
                        </div>
                      </div>
                      ${!locked ? `
                        <button type="button" onclick="window.ROLE_NURSE.resolveContinuousCare('${esc(c.id)}')" class="shrink-0 h-8 px-2.5 rounded-xl bg-[#EBF1F6] text-ink font-bold text-[11px] active:scale-95 transition">จบเฝ้าระวัง</button>
                      ` : ''}
                    </div>
                  `;
                }).join('')}
              </div>
            </section>
          ` : ''}

          ${contagiousCases.length ? `
            <section class="soft-card plp-elevated overflow-hidden">
              <div class="px-4 py-2.5 bg-[#FFE4E8] flex items-center justify-between gap-2">
                <div class="flex items-center gap-2 min-w-0">
                  <span class="w-2.5 h-2.5 rounded-full bg-[#E11D48] shrink-0"></span>
                  <h2 class="font-bold text-sm text-[#9F1239] truncate tnums">นักเรียนมีอาการโรคติดต่อ (${contagiousCases.length})</h2>
                </div>
                <div class="flex items-center gap-1 shrink-0">
                  <button type="button" onclick="window.ROLE_NURSE.copyContagiousListText()" class="w-8 h-8 rounded-xl hover:bg-black/5 text-[#9F1239] flex items-center justify-center" title="คัดลอกข้อความ">
                    <i data-lucide="copy" class="w-4 h-4"></i>
                  </button>
                  <button type="button" onclick="window.ROLE_NURSE.openContagiousExportSheet()" class="w-8 h-8 rounded-xl hover:bg-black/5 text-[#9F1239] flex items-center justify-center" title="เลือกรายชื่อ / บันทึกภาพ PNG">
                    <i data-lucide="image" class="w-4 h-4"></i>
                  </button>
                </div>
              </div>
              <div class="divide-y divide-line/60 bg-white">
                ${contagiousCases.map(c => {
                  const { st, houseBadge } = this.getStudentMetaForCase(c);
                  const disList = this.getCaseDiseasesList(c);
                  return `
                    <div class="p-3.5 flex items-start justify-between gap-2">
                      <div class="flex items-start gap-2.5 min-w-0">
                        ${avatarHTML(st, 'sm')}
                        <div class="min-w-0">
                          <div class="flex items-center gap-1.5 flex-wrap">
                            <span class="plp-t-card truncate">${formatStudentNameHTML(st)}</span>
                            ${houseBadge}
                          </div>
                          <div class="flex flex-wrap gap-1 mt-1">
                            ${disList.map(dis => `<span class="plp-badge plp-badge-red !py-0.5 !px-2 text-[10.5px]">${esc(dis)}</span>`).join('')}
                            <span class="plp-badge plp-badge-neutral !py-0.5 !px-2 text-[10px]">${esc(normalizeCaseStatus(c.status))}</span>
                          </div>
                        </div>
                      </div>
                      ${!locked ? `<button type="button" onclick="window.ROLE_NURSE.openCaseSheet('${esc(c.id)}')" class="shrink-0 h-8 px-2.5 rounded-xl bg-[#EBF1F6] text-ink font-semibold text-[11px]">แก้ไข</button>` : ''}
                    </div>
                  `;
                }).join('')}
              </div>
            </section>
          ` : ''}

          ${groupsToShow.map(g => this.renderStatusGroupCardHTML(g, filteredAll.filter(c => c.status === g.key), symMaster, false)).join('')}

          ${showClosedGroups ? CLOSED_STATUS_META.map(g => {
            const list = filteredAll.filter(c => c.status === g.key);
            if (!list.length && this.dashFilter !== 'รับกลับแล้ว') return '';
            return this.renderStatusGroupCardHTML(g, list, symMaster, true);
          }).join('') : ''}
        </div>
      </div>
    `;

    if (globalQ) this.filterGlobalInfirmaryDom(this.infirmarySearch);
  },

  renderCaseCardHTML(c, symMaster, localQ = '', showStatusBadge = false) {
    const locked = this.isReadOnly();
    const { st, houseBadge } = this.getStudentMetaForCase(c);
    const syms = parseKnownMultiSelect(c.symptoms, symMaster);
    const careList = parseKnownMultiSelect(c.careActions || c.referral, CARE_OPTIONS);
    const disList = this.getCaseDiseasesList(c);
    const hay = `${st.nickname || ''} ${st.fullNameNoTitle || ''} ${st.fullName || ''} ${c.className || ''} ${c.symptoms || ''} ${c.service || ''} ${disList.join(' ')}`.toLowerCase();
    const hide = (localQ && !hay.includes(localQ)) ? 'style="display:none;"' : '';

    return `
      <article data-case-card data-hay="${esc(hay)}" ${hide} class="p-4 space-y-2">
        <div class="flex items-start justify-between gap-2">
          <button type="button" onclick="window.ROLE_NURSE.openStudentProfileSheet('${esc(c.studentId || '')}','${esc(c.id)}')" class="flex items-center gap-2.5 min-w-0 text-left">
            ${avatarHTML(st, 'sm')}
            <div class="min-w-0">
              <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
              <div class="flex items-center gap-1.5 flex-wrap mt-0.5">${houseBadge}</div>
            </div>
          </button>

          <div class="flex items-center gap-1.5 shrink-0">
            ${!locked ? `<button type="button" onclick="window.ROLE_NURSE.openCaseSheet('${esc(c.id)}')" class="h-9 px-3 rounded-xl bg-[#EBF1F6] text-ink font-semibold text-xs">แก้ไข</button>` : ''}
            <button type="button" onclick="window.ROLE_NURSE.openCaseMoreSheet('${esc(c.id)}')" class="w-9 h-9 rounded-xl bg-[#EBF1F6] text-ink flex items-center justify-center" title="เพิ่มเติม">
              <i data-lucide="more-horizontal" class="w-4 h-4"></i>
            </button>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted tnums">
          ${showStatusBadge ? `<span class="plp-badge plp-badge-neutral">${esc(c.status || '-')}</span>` : ''}
          <span>${esc(c.time || '-')} น.${c.closedTime ? ` – ${esc(c.closedTime)} น.` : ''}</span>
          ${(c.referrer || c.sender) ? `<span>· ผู้ส่งต่อ: ${esc(c.referrer || c.sender)}</span>` : ''}
          ${c.temp ? `<span class="text-rose-700 font-semibold">· ${esc(c.temp)}°C</span>` : ''}
          ${(c._syncPending || c.sheetSyncStatus === 'FAILED') ? '<span class="text-amber-700 font-semibold">· รอส่งชีต</span>' : ''}
        </div>

        ${syms.length ? `<p class="text-[13.5px] font-bold text-ink leading-snug">${esc(syms.join(' · '))}</p>` : ''}
        ${c.service ? `<p class="text-[13px] text-ink/90 whitespace-pre-line leading-relaxed">การดูแล: ${esc(c.service)}</p>` : ''}
        ${disList.length ? `<p class="text-[13px] font-bold text-rose-700 leading-snug">โรคติดต่อ/ATK: ${esc(disList.join(', '))}</p>` : ''}
        ${careList.length ? `<p class="text-[12px] text-[#3F8897] font-semibold leading-snug">การดูแลและส่งต่อ: ${esc(careList.join(' · '))}</p>` : ''}
        ${c.hospital ? `<p class="text-[12px] text-muted">สถานพยาบาล: ${esc(c.hospital)}${c.referralReason ? ` (${esc(c.referralReason)})` : ''}</p>` : ''}
        ${c.continuousCare ? `<p class="text-[13px] font-semibold text-rose-700 leading-snug">เฝ้าระวัง: ${esc(c.continuousCare)}${c.careResolved ? ' (จบเฝ้าระวังแล้ว)' : ''}</p>` : ''}
        ${c.note ? `<p class="text-[12.5px] text-muted whitespace-pre-line leading-relaxed">หมายเหตุ: ${esc(c.note)}</p>` : ''}

        ${this.getCaseActionButtonsHTML(c)}
      </article>
    `;
  },

  async resolveContinuousCare(caseId) {
    if (this.isReadOnly()) return;
    const c = this.cases.find(x => x.id === caseId);
    if (!c) return;
    await FB.updateDocPath(['infirmaryCases', caseId], { careResolved: true, careResolvedAt: nowHHMM() });
    showUndoToast(`จบการเฝ้าระวังของ ${c.nickname || 'นักเรียน'} แล้ว`, async () => {
      await FB.updateDocPath(['infirmaryCases', caseId], { careResolved: false, careResolvedAt: '' });
      this.app.toast('นำกลับเข้ากล่องเฝ้าระวังแล้วค่ะ', 'info');
    });
  },

  formatStatusTimeline(logs = []) {
    if (!Array.isArray(logs) || !logs.length) return '';
    return logs.map(l => `${l.time || '-'} ${l.status || '-'}`).join(' → ');
  },

  openCaseTimelineSheet(caseId) {
    const c = this.cases.find(x => x.id === caseId);
    if (!c) return;
    const { st } = this.getStudentMetaForCase(c);
    const logs = Array.isArray(c.statusLogs) && c.statusLogs.length
      ? c.statusLogs
      : [{ status: normalizeCaseStatus(c.status), time: c.time || '-', by: c.updatedBy || 'พยาบาล' }];

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0 gap-2">
        <div class="flex items-center gap-2 min-w-0">
          <button type="button" onclick="window.ROLE_NURSE.openCaseMoreSheet('${esc(c.id)}')" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-ink flex items-center justify-center shrink-0" aria-label="ย้อนกลับ"><i data-lucide="arrow-left" class="w-4 h-4"></i></button>
          <div class="min-w-0">
            <h3 class="plp-t-section text-ink truncate">ไทม์ไลน์สถานะ · ${esc(st.nickname)}</h3>
            <p class="text-xs text-muted truncate">${formatStudentNameHTML(st)}</p>
          </div>
        </div>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3 overflow-y-auto flex-1 text-xs sheet-safe-pb">
        <div class="relative pl-5 space-y-4 before:content-[''] before:absolute before:left-[7px] before:top-2 before:bottom-2 before:w-0.5 before:bg-line">
          ${logs.map((l, idx) => {
            const isLast = idx === logs.length - 1;
            return `
              <div class="relative">
                <span class="absolute -left-5 top-1 w-3.5 h-3.5 rounded-full border-2 border-white ${isLast ? 'bg-[#3F8897]' : 'bg-slate-400'}"></span>
                <div class="p-3 rounded-2xl ${isLast ? 'bg-[#E6F1F4]/70' : 'bg-[#F2F7FD]'} space-y-0.5">
                  <div class="flex items-center justify-between gap-2">
                    <b class="text-sm text-ink">${esc(l.status || '-')}</b>
                    <span class="font-bold text-xs text-[#3F8897] tnums">${esc(l.time || '-')} น.</span>
                  </div>
                  <p class="text-[11px] text-muted">ผู้บันทึก: ${esc(l.by || '-')}</p>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `, false, false, false);
  },

  openCaseMoreSheet(caseId) {
    const c = this.cases.find(x => x.id === caseId);
    if (!c) return;
    const locked = this.isReadOnly();
    const { st } = this.getStudentMetaForCase(c);
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="plp-t-section truncate">${formatStudentNameHTML(st)}</h3>
          <p class="text-xs text-muted">${esc(c.status || '')}</p>
        </div>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-2 text-xs sheet-safe-pb">
        <button type="button" onclick="window.ROLE_NURSE.openCaseTimelineSheet('${esc(c.id)}');" class="w-full h-11 px-4 rounded-2xl bg-[#E6F1F4] text-[#203A3C] font-bold flex items-center justify-between">
          <span>ดูไทม์ไลน์การเปลี่ยนสถานะ</span><i data-lucide="clock" class="w-4 h-4 text-[#3F8897]"></i>
        </button>
        <button type="button" onclick="APP.closeSheet(true);window.ROLE_NURSE.openStudentHistoryById('${esc(c.studentId || '')}');" class="w-full h-11 px-4 rounded-2xl bg-[#F2F7FD] text-ink font-semibold flex items-center justify-between">
          <span>ประวัติเจ็บป่วยย้อนหลัง</span><i data-lucide="chevron-right" class="w-4 h-4 text-muted"></i>
        </button>
        <button type="button" onclick="APP.closeSheet(true);window.ROLE_NURSE.openEmergencyById('${esc(c.studentId || '')}');" class="w-full h-11 px-4 rounded-2xl bg-rose-50 text-rose-800 font-semibold flex items-center justify-between">
          <span>การ์ดฉุกเฉินส่ง รพ.</span><i data-lucide="chevron-right" class="w-4 h-4 text-rose-700"></i>
        </button>
        ${(c._syncPending || c.sheetSyncStatus === 'FAILED') ? `
          <button type="button" onclick="APP.closeSheet(true);window.ROLE_NURSE.retrySyncCase('${esc(c.id)}');" class="w-full h-11 px-4 rounded-2xl bg-[#EBF1F6] text-ink font-semibold flex items-center justify-between">
            <span>ส่งลงตารางซ้ำ</span><i data-lucide="refresh-cw" class="w-4 h-4 text-muted"></i>
          </button>
        ` : ''}
        ${!locked ? `
          <button type="button" onclick="window.ROLE_NURSE.confirmDeleteCaseSheet('${esc(c.id)}');" class="w-full h-11 px-4 rounded-2xl bg-rose-50/70 text-rose-700 font-bold flex items-center justify-between mt-3">
            <span>ลบเคสนี้</span><i data-lucide="trash-2" class="w-4 h-4"></i>
          </button>
        ` : ''}
      </div>
    `, false, false, false);
  },

  confirmDeleteCaseSheet(caseId) {
    const c = this.cases.find(x => x.id === caseId);
    if (!c) return;
    const { st } = this.getStudentMetaForCase(c);
    this.app.openSheet(`
      <div class="p-5 space-y-4 sheet-safe-pb text-xs">
        <div class="space-y-1">
          <h3 class="plp-t-section text-rose-800">ยืนยันการลบเคสเรือนพยาบาล?</h3>
          <p class="text-sm text-ink">${formatStudentNameHTML(st)}</p>
          <p class="text-muted">การลบเคสจะลบออกจากระบบและชีต (ไม่สามารถกู้คืนได้)</p>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <button type="button" onclick="APP.closeSheet(true);window.ROLE_NURSE.deleteCase('${esc(c.id)}');" class="plp-btn plp-btn-danger-soft">ยืนยันลบเคส</button>
          <button type="button" onclick="APP.closeSheet(true)" class="plp-btn plp-btn-primary">ยกเลิก</button>
        </div>
      </div>
    `, false, false, false);
  },

  openStudentProfileSheet(sid, caseId = '') {
    const st = this.findStudentById(sid);
    if (!st) return this.isReadOnly() ? null : this.openCaseSheet(caseId || null);
    const locked = this.isReadOnly();
    this._lastProfileContext = { sid, caseId };
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="flex items-center gap-2.5 min-w-0">
          ${avatarHTML(st, 'sm')}
          <div class="min-w-0">
            <h3 class="plp-t-section truncate">${formatStudentNameHTML(st)}</h3>
            <p class="text-xs text-muted tnums">${st.isDayStudent ? 'ไป-กลับ' : `หอ${esc(st.dormShort || '-')}`}</p>
          </div>
        </div>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-2.5 text-xs sheet-safe-pb">
        <div class="grid grid-cols-3 gap-2">
          <button type="button" onclick="APP.closeSheet(true);window.ROLE_NURSE.openStudentHistoryById('${esc(st.id)}');" class="h-11 rounded-2xl bg-[#F2F7FD] text-ink font-bold flex items-center justify-center gap-1 text-[11px]">
            <i data-lucide="history" class="w-3.5 h-3.5 text-[#3F8897]"></i> ประวัติ
          </button>
          <button type="button" onclick="window.ROLE_NURSE.openAppointmentSheet('${esc(st.id)}', 'profile');" class="h-11 rounded-2xl bg-[#EBF1F6] text-[#203A3C] font-bold flex items-center justify-center gap-1 text-[11px]">
            <i data-lucide="calendar" class="w-3.5 h-3.5 text-[#3F8897]"></i> วันนัดแพทย์
          </button>
          <button type="button" onclick="APP.closeSheet(true);window.ROLE_NURSE.openEmergencyById('${esc(st.id)}');" class="h-11 rounded-2xl bg-[#DC2626] text-white font-bold flex items-center justify-center gap-1 text-[11px]">
            <i data-lucide="ambulance" class="w-3.5 h-3.5"></i> ฉุกเฉิน
          </button>
        </div>
        ${caseId && !locked ? `
          <button type="button" onclick="window.ROLE_NURSE.openCaseSheet('${esc(caseId)}');" class="plp-btn plp-btn-primary w-full">แก้ไขรายละเอียดเคสนี้</button>
        ` : ''}
      </div>
    `, false, false, false);
  },

  async openEmergencyById(sid) {
    const st = this.findStudentById(sid);
    if (!st) return this.app.toast('ไม่พบข้อมูลนักเรียนค่ะ', 'error');
    const medDoc = st.dormId ? await FB.getDocOnce(['studentMedical', st.dormId]).catch(() => null) : null;
    openEmergencyCardSheet(this.app, st, medDoc?.items?.[sid] || {});
  },

  async openAppointmentSheet(sid, backTarget = '') {
    await this.ensureAllStudentsLoaded();
    const st = this.findStudentById(sid);
    if (!st) return this.app.toast('ไม่พบข้อมูลนักเรียนค่ะ', 'error');
    let cur = {};
    if (st.dormId && st.dormId !== 'day') {
      const ds = await FB.getDocOnce(['dormCurrentStatus', st.dormId]).catch(() => null);
      cur = ds?.appointments?.[sid] || {};
    }
    this.apptDraft = {
      sid,
      backTarget: backTarget || '',
      dormId: st.dormId || 'day',
      date: cur.date || todayISO(),
      doctor: cur.doctor || '',
      hospital: cur.hospital || (this.app.getCfg().hospitals?.[0] || '')
    };
    this.renderAppointmentSheet(st);
  },

  backFromAppointmentSheet() {
    const bt = this.apptDraft?.backTarget || '';
    this.app.sheetDirty = false;
    if (bt === 'profile' && this._lastProfileContext) {
      return this.openStudentProfileSheet(this._lastProfileContext.sid, this._lastProfileContext.caseId);
    }
    if (bt === 'case' && this.caseDraft) {
      return this.renderCaseSheet();
    }
    this.app.closeSheet(true);
  },

  pickNurseApptDate() {
    openThaiDatePicker({
      value: this.apptDraft?.date || todayISO(),
      title: 'วันที่นัดพบแพทย์',
      onSelect: (iso) => {
        if (!this.apptDraft) return;
        this.apptDraft.date = iso;
        const lbl = document.getElementById('nurseApptDateLbl');
        if (lbl) lbl.textContent = formatThaiDateBE(iso);
        this.app.sheetDirty = true;
      }
    });
  },

  setApptQuickMonths(m) {
    if (!this.apptDraft) return;
    this.apptDraft.date = addMonthsISO(todayISO(), m);
    const lbl = document.getElementById('nurseApptDateLbl');
    if (lbl) lbl.textContent = formatThaiDateBE(this.apptDraft.date);
    this.app.sheetDirty = true;
  },

  renderAppointmentSheet(st) {
    const d = this.apptDraft;
    const hospitals = this.app.getCfg().hospitals || [];
    const hasBack = Boolean(d.backTarget);
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0 gap-2">
        <div class="flex items-center gap-2 min-w-0">
          ${hasBack ? `<button type="button" onclick="window.ROLE_NURSE.backFromAppointmentSheet()" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-ink flex items-center justify-center shrink-0" aria-label="ย้อนกลับ"><i data-lucide="arrow-left" class="w-4 h-4"></i></button>` : ''}
          <div class="min-w-0">
            <h3 class="plp-t-section text-[#203A3C] truncate">อัปเดตวันนัดพบแพทย์</h3>
            <p class="text-xs text-muted truncate">${formatStudentNameHTML(st)}</p>
          </div>
        </div>
        <button type="button" onclick="APP.requestCloseSheet()" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-4 overflow-y-auto flex-1 text-xs">
        <div class="space-y-1.5">
          <label class="plp-label">1. วันที่นัดพบแพทย์</label>
          <div class="grid grid-cols-4 gap-1.5">
            ${[1, 2, 3, 6].map(m => `<button type="button" onclick="window.ROLE_NURSE.setApptQuickMonths(${m})" class="h-8 rounded-full bg-[#EBF1F6] text-[#203A3C] font-bold text-[11px] active:scale-95 transition">+${m} เดือน</button>`).join('')}
          </div>
          <button type="button" onclick="window.ROLE_NURSE.pickNurseApptDate()" class="plp-picker-btn w-full tnums">
            <span id="nurseApptDateLbl">${formatThaiDateBE(d.date)}</span>
            <i data-lucide="calendar" class="w-4 h-4 text-[#3F8897]"></i>
          </button>
        </div>
        <div class="space-y-1.5">
          <label class="plp-label">2. แพทย์ / คลินิกที่พบ</label>
          <div class="flex flex-wrap gap-1.5">
            ${DOCTOR_SPECS.map(sp => `<button type="button" onclick="window.ROLE_NURSE.apptDraft.doctor='${sp}';const inp=document.getElementById('nurseApptDocInp');if(inp)inp.value='${sp}';window.APP.sheetDirty=true;" class="px-2.5 py-1.5 rounded-full font-semibold ${d.doctor===sp?'bg-[#203A3C] text-white':'bg-[#EBF1F6] text-ink'}">${sp}</button>`).join('')}
          </div>
          <input id="nurseApptDocInp" type="text" value="${esc(d.doctor)}" oninput="window.ROLE_NURSE.apptDraft.doctor=this.value;" placeholder="ระบุแพทย์/คลินิก..." class="plp-input" />
        </div>
        <div class="plp-field">
          <label class="plp-label">3. โรงพยาบาล (เลือกหรือพิมพ์ชื่อใหม่ได้)</label>
          <input type="text" list="nurseApptHospDatalist" value="${esc(d.hospital)}" oninput="window.ROLE_NURSE.apptDraft.hospital=this.value;" placeholder="เลือกหรือพิมพ์ชื่อโรงพยาบาล..." class="plp-input font-semibold" />
          <datalist id="nurseApptHospDatalist">
            ${hospitals.map(h => `<option value="${esc(h)}"></option>`).join('')}
          </datalist>
        </div>
      </div>
      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb">
        <button type="button" onclick="window.ROLE_NURSE.saveAppointment(this)" class="plp-btn plp-btn-primary w-full">บันทึกวันนัดพบแพทย์</button>
      </div>
    `, true, false, true);
  },

  async saveAppointment(btnEl) {
    const d = this.apptDraft;
    if (!d.date || !d.doctor.trim()) {
      const inp = document.getElementById('nurseApptDocInp');
      if (window.PLP?.setFieldError && inp) window.PLP.setFieldError(inp, 'กรุณาระบุชื่อแพทย์หรือคลินิกที่นัดพบค่ะ');
      else this.app.toast('กรุณาเลือกวันที่และระบุแพทย์ที่พบค่ะ', 'error');
      return;
    }
    const run = async () => {
      const st = this.findStudentById(d.sid);
      const hospName = (d.hospital || '').trim();
      if (hospName) {
        const curHosp = this.app.getCfg().hospitals || [];
        if (!curHosp.includes(hospName)) {
          await FB.saveDocMerge(['config', 'main'], { hospitals: [...curHosp, hospName] }).catch(() => {});
        }
      }
      const apptText = `${formatThaiDate(d.date)} · ${d.doctor.trim()} · ${hospName || '-'}`;

      if (d.dormId && d.dormId !== 'day') {
        await FB.saveDocMerge(['dormCurrentStatus', d.dormId], {
          appointments: {
            [d.sid]: { date: d.date, doctor: d.doctor.trim(), hospital: d.hospital || '-', text: apptText, updatedAt: todayISO() }
          }
        }).catch(() => {});
      }
      await FB.saveDocMerge(['studentMedical', d.dormId || 'day'], {
        items: { [d.sid]: { appointment: apptText } }
      }).catch(() => {});

      const sheetRes = await FB.updateStudentAppointmentToSheet(d.sid, apptText);
      await FB.logAudit(`อัปเดตวันนัดพบแพทย์ (พยาบาล): ${st?.nickname || d.sid} (${apptText})`);
      this.app.toast(sheetRes?.sheetOk ? 'บันทึกวันนัดและลงชีตเรียบร้อยแล้วค่ะ' : 'บันทึกวันนัดเรียบร้อยแล้วค่ะ', 'success');
      if (d.backTarget === 'case' && this.caseDraft) this.renderCaseSheet();
      else this.app.closeSheet(true);
    };
    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังบันทึก...');
    else await run();
  },

  async openStudentHistoryById(sid) {
    if (!sid) return;
    this.tab = 'history';
    this.historySelectedSid = sid;
    this.app.render();
    await this.loadHistoryForStudent(sid);
  },

  computeSuggestedCareActions(d, prevStatus = '') {
    const set = new Set(Array.isArray(d.careActions) ? d.careActions : []);
    const st = d.status || '';
    const hhmm = d.time || nowHHMM();
    const isNightOrHoliday = hhmm < '08:00' || hhmm >= '16:30' || isHolidayOrWeekend(this.dateISO, this.app?.getCfg()?.holidays);

    if (st === 'พักสังเกตอาการ') {
      set.add('นอนเรือนพยาบาล');
      set.delete('ไป-กลับเรือนพยาบาล');
    } else if (st === 'รอกลับห้อง/หอ' || st === 'ครูรับกลับแล้ว') {
      if (!set.has('นอนเรือนพยาบาล') && prevStatus !== 'พักสังเกตอาการ') {
        set.add('ไป-กลับเรือนพยาบาล');
      }
    } else if (st === 'รอส่งต่อบ้าน' || st === 'ผู้ปกครองรับกลับแล้ว') {
      set.add('ส่งกลับบ้าน');
    } else if (st === 'รอส่งต่อ รพ.') {
      const hasRef = [...set].some(x => x.startsWith('ส่งต่อโรงพยาบาล'));
      if (!hasRef) set.add('ส่งต่อโรงพยาบาล (เจ็บป่วย)');
    }

    if (isNightOrHoliday) {
      set.add('ดูแลนอกเวลาราชการ (ยามวิกาล)');
    }
    return Array.from(set);
  },

  async refreshDormSummaryForDate(dateISO, dormId) {
    if (!dateISO || !dormId) return;
    try {
      const rows = await FB.getDocsQuery('infirmaryCases', [where('date', '==', dateISO), where('dormId', '==', dormId)]);
      let sick = 0, hospital = 0, fever = 0;
      const feverTh = Number(this.app?.getCfg()?.feverThreshold) || 37.5;
      (rows || []).forEach(v => {
        if (v.date !== dateISO || v.dormId !== dormId) return;
        const st = normalizeCaseStatus(v.status);
        if (!CLOSED_STATUSES.includes(st)) {
          if (st === 'รอส่งต่อ รพ.') hospital++;
          else sick++;
        }
        const t = parseFloat(v.temp);
        if (!isNaN(t) && t >= feverTh) fever++;
      });
      await FB.saveDocMerge(['dailySummary', dateISO], {
        date: dateISO,
        dorms: { [dormId]: { sick, hospital, fever } }
      });
    } catch (_) {}
  },

  async transitionCaseStatus(caseId, nextStatus) {
    if (this.isReadOnly()) return this.app.toast('ข้อมูลย้อนหลังถูกล็อกการแก้ไขแล้วค่ะ', 'error');
    const c = this.cases.find(x => x.id === caseId);
    if (!c) return;
    const prevStatus = c.status || 'รอตรวจ';
    const isClosing = CLOSED_STATUSES.includes(nextStatus);
    const closedTime = isClosing ? (c.closedTime || nowHHMM()) : (c.closedTime || '');
    const mergedDraft = { ...c, status: nextStatus, closedTime };
    const nextCare = this.computeSuggestedCareActions(mergedDraft, prevStatus);

    this.app.showSavingPill?.('กำลังอัปเดตสถานะ...');
    try {
      const actor = this.app.profile?.name || this.app.profile?.email || 'พยาบาล';
      const prevLogs = Array.isArray(c.statusLogs) && c.statusLogs.length
        ? [...c.statusLogs]
        : [{ status: prevStatus, time: c.time || nowHHMM(), by: c.updatedBy || actor }];
      const nextLogs = [...prevLogs, { status: nextStatus, time: nowHHMM(), by: actor }];
      const mergedPayload = {
        ...c,
        status: nextStatus,
        statusLogs: nextLogs,
        statusTimeline: this.formatStatusTimeline(nextLogs),
        careActions: nextCare,
        referral: nextCare,
        ...(isClosing ? { closedTime } : {})
      };
      delete mergedPayload.id;
      const res = await FB.saveInfirmaryCase(caseId, mergedPayload);
      this.refreshDormSummaryForDate(this.dateISO, c.dormId).catch(() => {});
      updateMonthlyRollupCase(this.dateISO, c.dormId, c.studentId, c.studentNameNoTitle, c.className, nextStatus, c.temp, Number(this.app.getCfg().feverThreshold) || 37.5).catch(() => {});
      this.invalidateAndRecomputeMonthStats(c.date || this.dateISO).catch(() => {});
      this.app.toast(res?.sheetOk ? `เปลี่ยนสถานะเป็น "${nextStatus}" แล้วค่ะ` : `เปลี่ยนสถานะแล้ว (รอซิงก์ชีต)`, 'success');
    } catch (err) {
      this.app.toast(`เปลี่ยนสถานะไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.app.hideSavingPill?.();
    }
  },

  async retrySyncCase(caseId) {
    const c = this.cases.find(x => x.id === caseId);
    if (!c) return;
    this.app.showSavingPill?.('กำลังส่งข้อมูลลงชีต...');
    try {
      const payload = { ...c };
      delete payload.id;
      const res = await FB.saveInfirmaryCase(caseId, payload);
      if (res?.sheetOk) {
        await FB.updateDocPath(['infirmaryCases', caseId], { _syncPending: false }).catch(() => {});
        this.app.toast('ส่งข้อมูลลงตารางสำเร็จแล้วค่ะ', 'success');
      } else {
        this.app.toast(res?.error || 'ยังส่งลงชีตไม่สำเร็จค่ะ', 'error');
      }
    } catch (err) {
      this.app.toast(`ส่งซ้ำไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.app.hideSavingPill?.();
    }
  },

  async callBridgePostNurse(action, extraPayload = {}) {
    const cfg = this.app?.getCfg?.() || {};
    const url = String(cfg.gasBridgeUrl || '').trim();
    if (!url) return { sheetOk: false, skipped: true };
    const sec = String(cfg.gasBridgeSecret || 'PLP-BRIDGE-2569').trim();
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action, secret: sec, ...extraPayload })
      });
      const res = await resp.json();
      if (res?.status && res.status !== 'success') {
        return { sheetOk: false, error: res.message || res.error || 'ชีตตอบกลับผิดพลาด' };
      }
      return { sheetOk: true, ...(res || {}) };
    } catch (err) {
      return { sheetOk: false, error: err.message };
    }
  },

  async openCaseSheetByAnyDate(caseId, evId = '') {
    const ev = evId
      ? this.getNormalizedPathogenEvents().find(x => x.id === evId || (x.rawIds || []).includes(evId))
      : (caseId ? this.getNormalizedPathogenEvents().find(x => x.caseId === caseId) : null);
    const evDiseases = ev?.diseases || [];
    const evRawIds = ev?.rawIds || [];

    const openMatched = async (foundCase) => {
      if (isDateLocked(foundCase.date || this.dateISO, this.app, 'nurse')) {
        return this.app.toast(`เคสวันที่ ${formatThaiDate(foundCase.date)} ถูกล็อกการแก้ไขแล้วค่ะ (ให้ผู้ดูแลระบบปลดล็อกก่อน)`, 'error');
      }
      await this.openCaseSheet(foundCase.id, foundCase, evDiseases, evRawIds);
    };

    // 1) ค้นหาในเคสของวันที่เปิดอยู่ก่อน
    if (caseId) {
      const local = this.cases.find(x => x.id === caseId);
      if (local) return await openMatched(local);
    }

    this.app.showSavingPill?.('กำลังค้นหาเคสต้นทาง...');
    try {
      // 2) ค้นหาตรงด้วย caseId ใน infirmaryCases
      if (caseId) {
        const remote = await FB.getDocOnce(['infirmaryCases', caseId]).catch(() => null);
        if (remote) {
          return await openMatched({ id: caseId, ...remote });
        }
      }

      // 3) ค้นหาสำรองด้วย วันที่ + รหัสนักเรียน (หรือชื่อ) กรณีเคสเก่าจากชีตเดิมที่รหัสยังไม่ได้เชื่อมกัน
      if (ev && ev.date && !ev.preEntry) {
        const sameDayCases = await FB.getDocsQuery('infirmaryCases', [where('date', '==', ev.date)]).catch(() => []);
        const targetSid = String(ev.studentId || '').trim();
        const targetNorm = normalizeStudentNameForMatch(ev.st?.fullNameNoTitle || ev.studentName || '');
        const hit = (sameDayCases || []).find(c => {
          if (targetSid && String(c.studentId || '').trim() === targetSid) return true;
          const cNorm = normalizeStudentNameForMatch(c.studentNameNoTitle || c.studentName || '');
          return Boolean(targetNorm && cNorm && (cNorm === targetNorm || cNorm.includes(targetNorm) || targetNorm.includes(cNorm)));
        });
        if (hit) {
          return await openMatched(hit);
        }
      }

      // 4) หากเป็นรายการ Pre-entry หรือยังไม่มีเคสเรือนพยาบาลจริง -> เปิดแก้ไขรายการเฝ้าระวังเป็นตัวสำรอง
      if (ev && ev.id) {
        this.app.toast('รายการนี้ไม่มีเคสเรือนพยาบาลต้นทาง เปิดหน้าแก้ไขรายการเฝ้าระวังแทนค่ะ', 'info');
        await this.openPathogenFormSheet(ev.id);
      } else {
        this.app.toast('ไม่พบเคสต้นทางในระบบค่ะ', 'info');
      }
    } catch (err) {
      this.app.toast(`เปิดเคสไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.app.hideSavingPill?.();
    }
  },

  async deleteCase(caseId) {
    if (this.isReadOnly()) return this.app.toast('ข้อมูลย้อนหลังถูกล็อกการลบแล้วค่ะ', 'error');
    const c = this.cases.find(x => x.id === caseId);
    if (!c) return;
    this.app.showSavingPill?.('กำลังลบเคส...');
    try {
      const res = await FB.deleteInfirmaryCase(c);
      await FB.deleteDocPath(['pathogenLogs', `case_${caseId}`]).catch(() => {});
      this.callBridgePostNurse('deletePathogenLogRow', { caseId }).catch(() => {});
      const qItems = Array.isArray(this.nurseCallDoc?.items) ? this.nurseCallDoc.items : [];
      if (qItems.some(it => it.caseId === caseId)) {
        const nextItems = qItems.filter(it => it.caseId !== caseId);
        await FB.saveDocMerge(['nurseCalls', this.dateISO], { date: this.dateISO, items: nextItems }).catch(() => {});
      }
      this.refreshDormSummaryForDate(this.dateISO, c.dormId).catch(() => {});
      this.invalidateAndRecomputeMonthStats(c.date || this.dateISO).catch(() => {});
      this.app.toast(`ลบเคสเรียบร้อย (${res?.sheetNote || ''})`, 'info');
    } catch (err) {
      this.app.toast(`ลบเคสไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.app.hideSavingPill?.();
    }
  },

  /* ========================================================================
   * หน้าต่างเปิดเคสใหม่ / แก้ไขเคส (แทรกเวลาอาการระหว่างพัก + ถามเวลารับเคสย้อนหลัง)
   * ======================================================================== */
  async openCaseSheet(caseId = null, preloadedCase = null, prefillDiseases = [], oldPathogenDocIds = []) {
    const targetDate = preloadedCase?.date || this.dateISO;
    if (isDateLocked(targetDate, this.app, 'nurse')) return this.app.toast('ข้อมูลย้อนหลังถูกล็อกการแก้ไขแล้วค่ะ', 'error');
    await this.ensureAllStudentsLoaded();
    this.symptomFilter = '';
    this.showAllSymptoms = false;
    const symMaster = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;
    const surv = getSurveillanceConfig(this.app.getCfg());
    const allKnownDiseases = [...surv.atk, ...surv.symptom];

    // จับคู่ชื่อโรคให้ตรงกับชิปมาตรฐาน (เช่น ไข้หวัดใหญ่สายพันธุ์ A -> Flu A)
    const mapToKnownDisease = (raw) => {
      const s = String(raw || '').trim();
      if (!s) return '';
      if (allKnownDiseases.includes(s)) return s;
      const canon = canonicalizeDiseaseName(s);
      const hit = allKnownDiseases.find(k => canonicalizeDiseaseName(k) === canon);
      return hit || s;
    };

    if (caseId) {
      const ex = preloadedCase || this.cases.find(x => x.id === caseId);
      if (!ex) return;
      const st = this.findStudentById(ex.studentId);
      const refRaw = ex.referrer || ex.sender || '';
      const refParts = String(refRaw).split(':');
      const refType = REFERRER_TYPES.includes(refParts[0]) ? refParts[0] : (refRaw ? 'ครู' : 'นักเรียน');
      const refName = refParts.length > 1 ? refParts.slice(1).join(':').trim() : (refType === 'ครู' ? refRaw : '');
      const rawExisting = this.getCaseDiseasesList(ex);
      const mergedRaw = rawExisting.length ? rawExisting : (Array.isArray(prefillDiseases) ? prefillDiseases : []);
      const existingPathogens = [...new Set(mergedRaw.map(mapToKnownDisease).filter(Boolean))];

      this.caseDraft = {
        id: ex.id,
        isLegacySheet: Boolean(ex.isLegacySheet || String(ex.id || '').startsWith('LEG_R')),
        origDate: ex.date || this.dateISO,
        replacePathogenDocIds: Array.isArray(oldPathogenDocIds) ? [...oldPathogenDocIds] : [],
        sheetRowKey: ex.sheetRowKey || '',
        date: ex.date || this.dateISO,
        time: ex.time || nowHHMM(),
        timeEdited: true,
        closedTime: ex.closedTime || '',
        studentId: ex.studentId || '',
        studentSearch: st ? formatStudentLabel(st, 'dropdown') : (ex.studentName || ex.studentNameNoTitle || ''),
        dormId: ex.dormId || st?.dormId || '',
        className: ex.className || st?.className || '',
        studentNameNoTitle: ex.studentNameNoTitle || st?.fullNameNoTitle || '',
        studentName: ex.studentName || st?.fullName || '',
        nickname: ex.nickname || st?.nickname || '',
        weight: ex.weight || st?.weight || '',
        temp: ex.temp || '',
        referrerType: refType,
        referrerName: refName,
        symptoms: parseKnownMultiSelect(ex.symptoms, symMaster),
        service: ex.service || '',
        status: normalizeCaseStatus(ex.status),
        careActions: parseKnownMultiSelect(ex.careActions || ex.referral, CARE_OPTIONS),
        hospital: ex.hospital || '',
        referralReason: ex.referralReason || 'เจ็บป่วย',
        pathogens: existingPathogens.filter(p => allKnownDiseases.includes(p)),
        otherPathogen: existingPathogens.filter(p => !allKnownDiseases.includes(p)).join(', '),
        continuousCare: ex.continuousCare || '',
        note: ex.note || ''
      };
    } else {
      const defTime = nowHHMM();
      const base = {
        id: '',
        sheetRowKey: '',
        date: this.dateISO,
        time: defTime,
        timeEdited: false,
        closedTime: '',
        studentId: '',
        studentSearch: '',
        dormId: '',
        className: '',
        studentNameNoTitle: '',
        studentName: '',
        nickname: '',
        weight: '',
        temp: '',
        referrerType: 'นักเรียน',
        referrerName: '',
        symptoms: [],
        service: '',
        status: '',
        careActions: [],
        hospital: '',
        referralReason: 'เจ็บป่วย',
        pathogens: [],
        otherPathogen: '',
        continuousCare: '',
        note: ''
      };
      base.careActions = this.computeSuggestedCareActions(base, '');
      this.caseDraft = base;
    }
    this.renderCaseSheet();
  },

  openCaseTimePicker() {
    if (!this.caseDraft) return;
    openThaiTimePicker({
      value: this.caseDraft.time || nowHHMM(),
      title: 'เวลาที่รับเคส',
      presets: ['ตอนนี้', '08:00', '10:30', '13:00', '15:00'],
      onSelect: (hhmm) => {
        this.caseDraft.time = hhmm;
        this.caseDraft.timeEdited = true;
        const lbl = document.getElementById('caseTimeValLbl');
        if (lbl) lbl.textContent = `${hhmm} น.`;
        this.app.sheetDirty = true;
      }
    });
  },

  appendTimestampedCareNote() {
    if (!this.caseDraft) return;
    const ta = document.getElementById('caseServiceTextarea');
    const stamp = `[${nowHHMM()} น.] `;
    const cur = String(this.caseDraft.service || '').trimEnd();
    const nextVal = cur ? `${cur}\n${stamp}` : stamp;
    this.caseDraft.service = nextVal;
    if (ta) {
      ta.value = nextVal;
      plpAutoGrow(ta);
      ta.focus();
      ta.setSelectionRange(nextVal.length, nextVal.length);
    }
    this.app.sheetDirty = true;
  },

  shouldShowParacetamolHint(d) {
    const feverTh = Number(this.app.getCfg().feverThreshold) || 37.5;
    const t = parseFloat(d.temp);
    const hasHighTemp = !isNaN(t) && t >= feverTh;
    const hasFeverSym = (d.symptoms || []).some(s => s === 'ไข้' || s === 'ไข้ร่วมกับอาการระบบทางเดินหายใจ');
    return hasHighTemp || hasFeverSym;
  },

  updateParacetamolHintDom() {
    const col = document.getElementById('caseParaHintCollapse');
    const box = document.getElementById('caseParaHintBox');
    if (!col || !box || !this.caseDraft) return;
    const d = this.caseDraft;
    if (!this.shouldShowParacetamolHint(d)) {
      col.classList.remove('is-open');
      return;
    }
    const dose = calcParacetamolDose(d.weight);
    box.innerHTML = `
      <div class="p-3 rounded-2xl bg-rose-50/85 text-xs">
        <p class="font-bold text-rose-900">คำแนะนำขนาดยาพาราเซตามอล ${d.weight ? `(นน. ${esc(d.weight)} กก.)` : ''}</p>
        <p class="text-rose-800 mt-0.5">${esc(dose.primary || 'ยังไม่มีข้อมูลน้ำหนักตัว')}</p>
        ${dose.alt ? `<p class="text-[11px] text-rose-800/80">${esc(dose.alt)}</p>` : ''}
      </div>
    `;
    col.classList.add('is-open');
  },

  onCaseStudentSearchDom(val) {
    this.caseDraft.studentId = '';
    this.caseDraft.studentSearch = val;
    const listBox = document.getElementById('caseStuMatchList');
    const clearBtn = document.getElementById('caseStuClearBtn');
    if (clearBtn) clearBtn.classList.add('hidden');
    if (!listBox) return;
    const q = val.trim().toLowerCase();
    if (!q) {
      listBox.classList.add('hidden');
      listBox.innerHTML = '';
      return;
    }
    const matched = this.allStudentsIndex.filter(st => `${st.nickname} ${st.fullName} ${st.fullNameNoTitle} ${st.className} ${st.dormShort}`.toLowerCase().includes(q)).slice(0, 8);
    if (!matched.length) {
      listBox.classList.remove('hidden');
      listBox.innerHTML = `<div class="p-3 text-center text-xs text-rose-700 bg-rose-50/70 font-semibold">ไม่พบรายชื่อนักเรียนในระบบ — กรุณาแจ้งผู้ดูแลระบบเพื่อเพิ่มชื่อนักเรียนค่ะ</div>`;
      return;
    }
    listBox.classList.remove('hidden');
    listBox.innerHTML = matched.map(st => `
      <button type="button" onclick="window.ROLE_NURSE.selectCaseStudent('${esc(st.id)}')" class="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-white/70">
        <div class="flex items-center gap-2 min-w-0">
          ${avatarHTML(st, 'sm')}
          <div class="min-w-0">
            <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
            <p class="text-[11px] text-muted">${esc(st.dormShort || '-')}</p>
          </div>
        </div>
      </button>
    `).join('');
  },

  selectCaseStudent(sid) {
    const st = this.findStudentById(sid);
    if (!st) return;
    this.caseDraft.studentId = st.id;
    this.caseDraft.studentSearch = formatStudentLabel(st, 'dropdown');
    this.caseDraft.dormId = st.dormId || (st.isDayStudent ? 'day' : '');
    this.caseDraft.className = st.className || '';
    this.caseDraft.studentNameNoTitle = st.fullNameNoTitle || '';
    this.caseDraft.studentName = st.fullName || st.fullNameNoTitle || '';
    this.caseDraft.nickname = st.nickname || '';
    if (st.weight) this.caseDraft.weight = st.weight;

    const openSameDay = !this.caseDraft.id
      ? this.cases.find(c => c.studentId === st.id && !CLOSED_STATUSES.includes(normalizeCaseStatus(c.status)))
      : null;
    const warnBox = document.getElementById('caseActiveDuplicateHint');
    if (warnBox) {
      if (openSameDay) {
        warnBox.classList.remove('hidden');
        warnBox.innerHTML = `
          <div class="p-3 rounded-2xl bg-amber-50 text-amber-950 flex items-center justify-between gap-2">
            <p class="text-[11.5px] leading-snug"><b>${esc(st.nickname)}</b> กำลังพักอยู่ที่เรือนพยาบาลอยู่แล้ว (${esc(openSameDay.status)}) หากมีอาการใหม่ระหว่างพักแนะนำให้บันทึกต่อในเคสเดิมค่ะ</p>
            <button type="button" onclick="window.ROLE_NURSE.openCaseSheet('${esc(openSameDay.id)}')" class="shrink-0 h-8 px-2.5 rounded-xl bg-[#203A3C] text-white font-bold text-[11px]">เปิดเคสเดิม</button>
          </div>
        `;
      } else {
        warnBox.classList.add('hidden');
        warnBox.innerHTML = '';
      }
    }

    const inp = document.getElementById('caseStuSearchInp');
    if (inp) {
      inp.value = this.caseDraft.studentSearch;
      window.PLP?.clearFieldError?.(inp);
    }
    const listBox = document.getElementById('caseStuMatchList');
    if (listBox) { listBox.classList.add('hidden'); listBox.innerHTML = ''; }
    const clearBtn = document.getElementById('caseStuClearBtn');
    if (clearBtn) clearBtn.classList.remove('hidden');
    this.app.sheetDirty = true;
    this.updateParacetamolHintDom();
  },

  clearCaseStudentDom() {
    this.caseDraft.studentId = '';
    this.caseDraft.studentSearch = '';
    this.caseDraft.weight = '';
    const inp = document.getElementById('caseStuSearchInp');
    if (inp) { inp.value = ''; inp.focus(); }
    const clearBtn = document.getElementById('caseStuClearBtn');
    if (clearBtn) clearBtn.classList.add('hidden');
    const warnBox = document.getElementById('caseActiveDuplicateHint');
    if (warnBox) { warnBox.classList.add('hidden'); warnBox.innerHTML = ''; }
    this.updateParacetamolHintDom();
  },

  setCaseReferrerTypeDom(rt) {
    this.caseDraft.referrerType = rt;
    document.querySelectorAll('[data-ref-type]').forEach(btn => {
      const on = btn.getAttribute('data-ref-type') === rt;
      btn.className = `h-9 rounded-2xl font-bold text-xs transition ${on ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}`;
    });
    const col = document.getElementById('caseTeacherRefCollapse');
    if (col) col.classList.toggle('is-open', rt === 'ครู');
    this.app.sheetDirty = true;
  },

  renderSymptomsChipsDom() {
    const box = document.getElementById('caseSymChipsWrap');
    const lbl = document.getElementById('caseSymCountLbl');
    const toggleBtn = document.getElementById('caseSymToggleBtn');
    if (!box) return;
    const d = this.caseDraft;
    const symMaster = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;
    const qSym = (this.symptomFilter || '').trim().toLowerCase();
    const visibleSymptoms = qSym
      ? symMaster.filter(s => s.toLowerCase().includes(qSym))
      : this.showAllSymptoms
        ? symMaster
        : [...new Set([...COMMON_SYMPTOMS_QUICK.filter(s => symMaster.includes(s)), ...d.symptoms])];

    if (lbl) lbl.textContent = `อาการ (${d.symptoms.length} ข้อ)`;
    if (toggleBtn) toggleBtn.textContent = this.showAllSymptoms ? 'ย่อรายการ' : `ดูทั้งหมด (${symMaster.length})`;

    box.innerHTML = visibleSymptoms.map(sym => {
      const on = d.symptoms.includes(sym);
      return `<button type="button" onclick="window.ROLE_NURSE.toggleCaseSymptomDom('${esc(sym)}')" class="px-2.5 py-1.5 rounded-full text-[11.5px] font-semibold transition ${on ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}">${on ? '✓ ' : ''}${esc(sym)}</button>`;
    }).join('');
  },

  toggleCaseSymptomDom(sym) {
    const arr = this.caseDraft.symptoms;
    const i = arr.indexOf(sym);
    if (i === -1) arr.push(sym);
    else arr.splice(i, 1);
    this.app.sheetDirty = true;
    this.renderSymptomsChipsDom();
    this.updateParacetamolHintDom();
  },

  setCaseStatusInSheetDom(nextSt) {
    const prevSt = this.caseDraft.status;
    this.caseDraft.status = nextSt;
    if (CLOSED_STATUSES.includes(nextSt) && !this.caseDraft.closedTime) {
      this.caseDraft.closedTime = nowHHMM();
    }
    this.caseDraft.careActions = this.computeSuggestedCareActions(this.caseDraft, prevSt);

    document.querySelectorAll('[data-case-status-btn]').forEach(btn => {
      const k = btn.getAttribute('data-case-status-btn');
      const on = k === nextSt;
      btn.classList.toggle('ring-2', on);
      btn.classList.toggle('ring-[#203A3C]', on);
      btn.classList.toggle('opacity-85', !on);
    });
    this.app.sheetDirty = true;
    this.renderCareChipsDom();
    this.updateHospitalBoxVisibilityDom();
  },

  renderCareChipsDom() {
    const box = document.getElementById('caseCareChipsWrap');
    if (!box) return;
    const d = this.caseDraft;
    box.innerHTML = CARE_OPTIONS.map(act => {
      const on = d.careActions.includes(act);
      return `<button type="button" onclick="window.ROLE_NURSE.toggleCaseCareActionDom('${esc(act)}')" class="px-2.5 py-1.5 rounded-full text-[11px] font-semibold transition ${on ? 'bg-[#3F8897] text-white' : 'bg-[#EBF1F6] text-ink'}">${on ? '✓ ' : ''}${esc(act)}</button>`;
    }).join('');
  },

  toggleCaseCareActionDom(act) {
    const arr = this.caseDraft.careActions;
    const i = arr.indexOf(act);
    if (i === -1) arr.push(act);
    else arr.splice(i, 1);
    this.app.sheetDirty = true;
    this.renderCareChipsDom();
    this.updateHospitalBoxVisibilityDom();
  },

  updateHospitalBoxVisibilityDom() {
    const col = document.getElementById('caseHospitalCollapse');
    if (!col) return;
    const d = this.caseDraft;
    const show = d.status === 'รอส่งต่อ รพ.' || d.careActions.some(x => x.startsWith('ส่งต่อโรงพยาบาล'));
    col.classList.toggle('is-open', show);
  },

  setCaseReferralReasonDom(rr) {
    this.caseDraft.referralReason = rr;
    document.querySelectorAll('[data-ref-reason]').forEach(btn => {
      const on = btn.getAttribute('data-ref-reason') === rr;
      btn.className = `h-8 rounded-full font-semibold text-[11px] ${on ? 'bg-[#203A3C] text-white' : 'bg-white text-ink'}`;
    });
    this.app.sheetDirty = true;
  },

  toggleCasePathogenDom(dis, btnEl) {
    const arr = this.caseDraft.pathogens;
    const i = arr.indexOf(dis);
    const nowOn = i === -1;
    if (nowOn) arr.push(dis);
    else arr.splice(i, 1);
    if (btnEl) {
      btnEl.className = `px-2.5 py-1.5 rounded-full text-[11px] font-semibold transition ${nowOn ? 'bg-[#DC2626] text-white' : 'bg-[#EBF1F6] text-ink'}`;
      btnEl.textContent = `${nowOn ? '✓ ' : ''}${dis}`;
    }
    this.app.sheetDirty = true;
  },

  renderCaseSheet() {
    const d = this.caseDraft;
    const symMaster = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;
    const hospitals = this.app.getCfg().hospitals || [];
    const surv = getSurveillanceConfig(this.app.getCfg());
    const showHospitalBox = d.status === 'รอส่งต่อ รพ.' || d.careActions.some(x => x.startsWith('ส่งต่อโรงพยาบาล'));

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <h3 class="plp-t-section text-ink">${d.id ? 'แก้ไขเคสเรือนพยาบาล' : 'เปิดเคสเรือนพยาบาล'}</h3>
        <button type="button" onclick="APP.requestCloseSheet()" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>

      <div class="p-4 space-y-4 overflow-y-auto flex-1 text-xs">
        ${d.isLegacySheet ? `
          <div class="p-3 rounded-2xl bg-amber-50 border border-amber-200/80 text-[11.5px] text-amber-950 leading-relaxed">
            <b>เคสย้อนหลังจากชีตเก่า (${esc(d.id)}):</b> เมื่อบันทึก ระบบจะเก็บฉบับแก้ไขไว้ในแท็บ "บันทึกเจ็บป่วย_App" โดยไม่นับยอดซ้ำในแอปและจะคำนวณสถิติเดือนนั้นให้อัตโนมัติ <span class="text-amber-800">(งดแทรกหรือลบแถวในแท็บชีตเก่า)</span>
          </div>
        ` : ''}
        <div class="grid grid-cols-2 gap-2.5">
          <div class="bg-[#F2F7FD] rounded-2xl p-2.5">
            <label class="text-[11px] text-muted block">เวลาที่รับเคส</label>
            <button type="button" onclick="window.ROLE_NURSE.openCaseTimePicker()" class="w-full text-left font-bold text-sm text-ink mt-0.5 flex items-center justify-between tnums">
              <span id="caseTimeValLbl">${esc(d.time)} น.</span>
              <i data-lucide="clock" class="w-3.5 h-3.5 text-[#3F8897]"></i>
            </button>
          </div>
          <div class="bg-[#F2F7FD] rounded-2xl p-2.5">
            <label class="text-[11px] text-muted block">อุณหภูมิ (°C)</label>
            <input type="number" step="0.1" min="34" max="43" inputmode="decimal" value="${esc(d.temp)}" oninput="window.ROLE_NURSE.caseDraft.temp=this.value;window.ROLE_NURSE.updateParacetamolHintDom();" placeholder="เช่น 36.5" class="w-full font-bold text-sm text-ink bg-transparent outline-none mt-0.5 tnums" />
          </div>
        </div>

        <div class="space-y-1.5">
          <div class="flex items-center justify-between">
            <label class="plp-label">นักเรียน <span class="text-rose-600">*</span></label>
            <button id="caseStuClearBtn" type="button" onclick="window.ROLE_NURSE.clearCaseStudentDom()" class="${d.studentId ? '' : 'hidden'} text-[11px] text-[#3F8897] font-semibold">เปลี่ยนคน</button>
          </div>
          <input id="caseStuSearchInp" type="text" value="${esc(d.studentSearch)}" oninput="window.ROLE_NURSE.onCaseStudentSearchDom(this.value)" placeholder="พิมพ์ค้นหาชื่อเล่น ชื่อจริง หรือห้อง..." class="plp-input" />
          <div id="caseStuMatchList" class="hidden bg-[#F2F7FD] rounded-2xl divide-y divide-line/60 overflow-hidden"></div>
          <div id="caseActiveDuplicateHint" class="hidden"></div>
        </div>

        <div class="plp-collapse-group">
          <div id="caseParaHintCollapse" class="plp-collapse">
            <div id="caseParaHintBox"></div>
          </div>
        </div>

        <div class="space-y-1.5">
          <label class="plp-label">ผู้ส่งต่อ</label>
          <div class="grid grid-cols-3 gap-1.5">
            ${REFERRER_TYPES.map(rt => {
              const on = d.referrerType === rt;
              return `<button type="button" data-ref-type="${rt}" onclick="window.ROLE_NURSE.setCaseReferrerTypeDom('${rt}')" class="h-9 rounded-2xl font-bold text-xs transition ${on ? 'bg-[#203A3C] text-white' : 'bg-[#EBF1F6] text-ink'}">${rt}</button>`;
            }).join('')}
          </div>
          <div class="plp-collapse-group">
            <div id="caseTeacherRefCollapse" class="plp-collapse ${d.referrerType === 'ครู' ? 'is-open' : ''}">
              <div class="pt-1.5">
                <input id="caseTeacherRefInp" type="text" list="staffNameDatalist" value="${esc(d.referrerName)}" oninput="window.ROLE_NURSE.caseDraft.referrerName=this.value;" placeholder="พิมพ์ค้นหาชื่อครูผู้ส่งต่อ..." class="plp-input" />
              </div>
            </div>
          </div>
        </div>

        <div class="space-y-1.5">
          <div class="flex items-center justify-between">
            <label id="caseSymCountLbl" class="plp-label">อาการ (${d.symptoms.length} ข้อ)</label>
            <button id="caseSymToggleBtn" type="button" onclick="window.ROLE_NURSE.showAllSymptoms=!window.ROLE_NURSE.showAllSymptoms;window.ROLE_NURSE.renderSymptomsChipsDom();" class="text-[11px] font-semibold text-[#3F8897]">
              ${this.showAllSymptoms ? 'ย่อรายการ' : `ดูทั้งหมด (${symMaster.length})`}
            </button>
          </div>
          ${renderSearchBoxHTML({
            id: 'caseSymSearchInp',
            value: this.symptomFilter,
            oninputExpr: 'window.ROLE_NURSE.symptomFilter=this.value;window.ROLE_NURSE.renderSymptomsChipsDom();',
            placeholder: 'ค้นหาอาการ...',
            bgClass: 'bg-[#EBF1F6]',
            extraAttrs: 'data-no-dirty'
          })}
          <div id="caseSymChipsWrap" class="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto pt-0.5"></div>
        </div>

        <div class="plp-field">
          <div class="flex items-center justify-between gap-2">
            <label class="plp-label">การดูแล / รักษา</label>
            <button type="button" onclick="window.ROLE_NURSE.appendTimestampedCareNote()" class="px-2.5 py-1 rounded-full bg-[#E6F1F4] text-[#203A3C] font-bold text-[11px] active:scale-95 transition">+ แทรกเวลา/อาการระหว่างพัก</button>
          </div>
          <textarea id="caseServiceTextarea" rows="2" oninput="window.plpAutoGrow(this);window.ROLE_NURSE.caseDraft.service=this.value;" placeholder="เช่น ล้างแผล เช็ดตัวลดไข้ จ่ายยา... (กด + แทรกเวลาเมื่อเกิดอาการใหม่ระหว่างพัก)" class="plp-autogrow">${esc(d.service)}</textarea>
        </div>

        <div class="space-y-1.5">
          <label class="plp-label">สถานะเคส <span class="text-rose-600">*</span></label>
          <div class="grid grid-cols-2 gap-1.5">
            ${ALL_STATUS_META.map(stCfg => {
              const on = d.status === stCfg.key;
              return `<button type="button" data-case-status-btn="${stCfg.key}" onclick="window.ROLE_NURSE.setCaseStatusInSheetDom('${stCfg.key}')" class="h-10 px-3 rounded-2xl font-bold text-xs flex items-center justify-start gap-2 transition ${on ? 'ring-2 ring-[#203A3C]' : 'opacity-85'}" style="background:${stCfg.barBg};color:${stCfg.barText};"><span class="w-2 h-2 rounded-full shrink-0" style="background:${stCfg.dot};"></span><span class="truncate">${stCfg.label}</span></button>`;
            }).join('')}
          </div>
        </div>

        <div class="space-y-1.5">
          <label class="plp-label">การดูแลและส่งต่อ</label>
          <div id="caseCareChipsWrap" class="flex flex-wrap gap-1.5"></div>
        </div>

        <div class="plp-collapse-group">
          <div id="caseHospitalCollapse" class="plp-collapse ${showHospitalBox ? 'is-open' : ''}">
            <div class="p-3.5 rounded-2xl bg-[#F2F7FD] space-y-2.5">
              <label class="plp-label">สถานพยาบาล (เลือกหรือพิมพ์ชื่อใหม่ได้)</label>
              <input type="text" list="nurseHospitalDatalist" value="${esc(d.hospital)}" oninput="window.ROLE_NURSE.caseDraft.hospital=this.value;" placeholder="ชื่อโรงพยาบาล..." class="plp-input !bg-white" />
              <datalist id="nurseHospitalDatalist">
                ${hospitals.map(h => `<option value="${esc(h)}"></option>`).join('')}
              </datalist>
              <div class="grid grid-cols-3 gap-1.5">
                ${['เจ็บป่วย', 'นัดหมาย', 'อุบัติเหตุฉุกเฉิน'].map(rr => `
                  <button type="button" data-ref-reason="${rr}" onclick="window.ROLE_NURSE.setCaseReferralReasonDom('${rr}')" class="h-8 rounded-full font-semibold text-[11px] ${d.referralReason===rr ? 'bg-[#203A3C] text-white' : 'bg-white text-ink'}">${rr}</button>
                `).join('')}
              </div>
              <button type="button" onclick="if(!window.ROLE_NURSE.caseDraft.studentId){window.APP.toast('กรุณาเลือกนักเรียนก่อนค่ะ','error');return;}window.ROLE_NURSE.openAppointmentSheet(window.ROLE_NURSE.caseDraft.studentId,'case');" class="w-full h-9 rounded-2xl bg-white text-[#203A3C] font-bold text-xs flex items-center justify-center gap-1">
                <i data-lucide="calendar-plus" class="w-3.5 h-3.5 text-[#3F8897]"></i> + อัปเดตวันนัดครั้งถัดไป
              </button>
            </div>
          </div>
        </div>

        <div class="p-3.5 rounded-2xl bg-rose-50/55 space-y-2.5">
          <label class="font-bold text-rose-950 block">โรคติดต่อ / เฝ้าระวัง (เลือกได้หลายโรคหากพบเชื้อร่วม)</label>
          <div class="space-y-1.5">
            <p class="text-[11px] text-rose-900 font-semibold">ตรวจยืนยัน ATK (${surv.atk.length} โรค)</p>
            <div class="flex flex-wrap gap-1.5">
              ${surv.atk.map(dis => {
                const on = d.pathogens.includes(dis);
                return `<button type="button" onclick="window.ROLE_NURSE.toggleCasePathogenDom('${esc(dis)}',this)" class="px-2.5 py-1.5 rounded-full text-[11px] font-semibold transition ${on ? 'bg-[#DC2626] text-white' : 'bg-[#EBF1F6] text-ink'}">${on ? '✓ ' : ''}${esc(dis)}</button>`;
              }).join('')}
            </div>
          </div>
          <div class="space-y-1.5 pt-1">
            <p class="text-[11px] text-rose-900 font-semibold">โรคติดต่อสังเกตอาการ (${surv.symptom.length} โรค)</p>
            <div class="flex flex-wrap gap-1.5">
              ${surv.symptom.map(dis => {
                const on = d.pathogens.includes(dis);
                return `<button type="button" onclick="window.ROLE_NURSE.toggleCasePathogenDom('${esc(dis)}',this)" class="px-2.5 py-1.5 rounded-full text-[11px] font-semibold transition ${on ? 'bg-[#DC2626] text-white' : 'bg-[#EBF1F6] text-ink'}">${on ? '✓ ' : ''}${esc(dis)}</button>`;
              }).join('')}
            </div>
          </div>
          <input type="text" value="${esc(d.otherPathogen)}" oninput="window.ROLE_NURSE.caseDraft.otherPathogen=this.value;" placeholder="โรคติดต่ออื่นๆ (ถ้ามี คั่นด้วยเครื่องหมายจุลภาค)..." class="w-full h-10 bg-white rounded-2xl px-3.5 text-xs text-ink outline-none" />
        </div>

        <div class="space-y-2.5">
          <input type="text" value="${esc(d.continuousCare)}" oninput="window.ROLE_NURSE.caseDraft.continuousCare=this.value;" placeholder="ดูแลต่อเนื่อง / เฝ้าระวัง (จะค้างจนกว่าผู้ปกครองรับกลับหรือจบเฝ้าระวัง)..." class="plp-input" />
          <textarea rows="1" oninput="window.plpAutoGrow(this);window.ROLE_NURSE.caseDraft.note=this.value;" placeholder="หมายเหตุ..." class="plp-autogrow">${esc(d.note)}</textarea>
        </div>
      </div>

      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb">
        <button id="btnSaveNurseCase" type="button" onclick="window.ROLE_NURSE.saveCaseForm(this, false)" class="plp-btn plp-btn-primary w-full">บันทึกเคส</button>
      </div>
    `, true, true, true);

    this.renderSymptomsChipsDom();
    this.renderCareChipsDom();
    this.updateParacetamolHintDom();
    setTimeout(() => {
      document.querySelectorAll('#sheetPanel textarea.plp-autogrow').forEach(el => plpAutoGrow(el));
    }, 30);
  },

  openRetroactiveTimeDialog() {
    const d = this.caseDraft;
    if (!d) return;
    const isClosed = CLOSED_STATUSES.includes(d.status);
    const curNow = nowHHMM();
    if (isClosed && !d.closedTime) d.closedTime = curNow;

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="flex items-center gap-2 min-w-0">
          <button type="button" onclick="window.ROLE_NURSE.renderCaseSheet()" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-ink flex items-center justify-center shrink-0" aria-label="ย้อนกลับ"><i data-lucide="arrow-left" class="w-4 h-4"></i></button>
          <div class="min-w-0">
            <h3 class="plp-t-section text-amber-900 truncate">ระบุเวลารับเคสจริงก่อนบันทึก</h3>
            <p class="text-xs text-muted truncate">บันทึกเคสใหม่ในสถานะ "${esc(d.status)}"</p>
          </div>
        </div>
        <button type="button" onclick="window.ROLE_NURSE.renderCaseSheet()" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-4 text-xs">
        <p class="p-3 rounded-2xl bg-amber-50 text-amber-950 leading-relaxed">
          เพื่อคำนวณระยะเวลาการให้บริการและช่วงเวลาที่เคสหนาแน่นได้ถูกต้อง <b>${esc(d.nickname || 'นักเรียน')}</b> มารับบริการที่เรือนพยาบาลตั้งแต่กี่โมงคะ?
        </p>

        <div class="space-y-2">
          <label class="plp-label">เวลารับเคสเข้าเรือนพยาบาล</label>
          <div class="grid grid-cols-4 gap-1.5">
            ${[[-15,'-15 นาที'],[-30,'-30 นาที'],[-60,'-1 ชม.'],[0,'ตอนนี้']].map(([mins, lbl]) => `
              <button type="button" onclick="window.ROLE_NURSE.setRetroCaseTimeOffset(${mins})" class="h-9 rounded-full bg-[#EBF1F6] text-ink font-bold text-[11px] active:scale-95 transition">${lbl}</button>
            `).join('')}
          </div>
          <button type="button" onclick="window.ROLE_NURSE.pickRetroTime('time')" class="plp-picker-btn w-full tnums">
            <span id="retroTimeInLbl">${esc(d.time)} น.</span>
            <i data-lucide="clock" class="w-4 h-4 text-[#3F8897]"></i>
          </button>
        </div>

        ${isClosed ? `
          <div class="space-y-1.5">
            <label class="plp-label">เวลาปิดเคส / รับกลับ</label>
            <button type="button" onclick="window.ROLE_NURSE.pickRetroTime('closedTime')" class="plp-picker-btn w-full tnums">
              <span id="retroTimeOutLbl">${esc(d.closedTime || curNow)} น.</span>
              <i data-lucide="clock" class="w-4 h-4 text-[#3F8897]"></i>
            </button>
          </div>
        ` : ''}
      </div>
      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb flex gap-2">
        <button type="button" onclick="window.ROLE_NURSE.renderCaseSheet()" class="plp-btn plp-btn-secondary flex-1">กลับไปแก้ฟอร์ม</button>
        <button type="button" onclick="window.ROLE_NURSE.saveCaseForm(this, true)" class="plp-btn plp-btn-primary flex-[1.5]">ยืนยันเวลาและบันทึกเคส</button>
      </div>
    `, false, false, true);
  },

  setRetroCaseTimeOffset(deltaMins) {
    if (!this.caseDraft) return;
    const t = deltaMins === 0 ? nowHHMM() : shiftHHMM(nowHHMM(), deltaMins);
    this.caseDraft.time = t;
    this.caseDraft.timeEdited = true;
    const lbl = document.getElementById('retroTimeInLbl');
    if (lbl) lbl.textContent = `${t} น.`;
  },

  pickRetroTime(field) {
    if (!this.caseDraft) return;
    openThaiTimePicker({
      value: this.caseDraft[field] || nowHHMM(),
      title: field === 'closedTime' ? 'เวลาปิดเคส / รับกลับ' : 'เวลารับเคสเข้าเรือนพยาบาล',
      presets: ['ตอนนี้', '08:30', '10:30', '13:00', '15:00'],
      onSelect: (hhmm) => {
        this.caseDraft[field] = hhmm;
        if (field === 'time') this.caseDraft.timeEdited = true;
        const lbl = document.getElementById(field === 'closedTime' ? 'retroTimeOutLbl' : 'retroTimeInLbl');
        if (lbl) lbl.textContent = `${hhmm} น.`;
      }
    });
  },

  async saveCaseForm(btnEl, bypassRetroCheck = false) {
    const d = this.caseDraft;
    if (this.savingCase || !d) return;
    if (isDateLocked(d.date || this.dateISO, this.app, 'nurse')) return;
    if (!d.studentId) {
      const inp = document.getElementById('caseStuSearchInp');
      if (window.PLP?.setFieldError && inp) window.PLP.setFieldError(inp, 'กรุณาแตะเลือกรายชื่อนักเรียนจากรายการที่ค้นหาค่ะ');
      else this.app.toast('กรุณากดเลือกนักเรียนจากรายการค่ะ', 'error');
      return;
    }
    if (!d.status) {
      return this.app.toast('กรุณาเลือกสถานะเคสก่อนบันทึกค่ะ', 'error');
    }

    if (!bypassRetroCheck && !d.id && !d.timeEdited && DOWNSTREAM_STATUSES.includes(d.status)) {
      this.openRetroactiveTimeDialog();
      return;
    }

    const run = async () => {
      this.savingCase = true;
      this.app.showSavingPill?.('กำลังบันทึกและส่งลงชีต...');
      try {
        const surv = getSurveillanceConfig(this.app.getCfg());
        const careActions = this.computeSuggestedCareActions(d, '');
        const isHospitalRefer = d.status === 'รอส่งต่อ รพ.' || careActions.some(x => x.startsWith('ส่งต่อโรงพยาบาล'));
        const hospName = isHospitalRefer ? (d.hospital || '').trim() : '';
        if (hospName) {
          const curHosp = this.app.getCfg().hospitals || [];
          if (!curHosp.includes(hospName)) {
            FB.saveDocMerge(['config', 'main'], { hospitals: [...curHosp, hospName] }).catch(() => {});
          }
        }

        const referrerStr = d.referrerType === 'ครู'
          ? (d.referrerName.trim() ? `ครู: ${d.referrerName.trim()}` : 'ครู')
          : d.referrerType;

        const atkDis = (d.pathogens || []).filter(p => surv.atk.includes(p));
        const contDis = (d.pathogens || []).filter(p => surv.symptom.includes(p));
        const otherList = String(d.otherPathogen || '').split(',').map(s => s.trim()).filter(Boolean);
        const allDiseases = [...new Set([...atkDis, ...contDis, ...otherList])];
        const pathogenStr = allDiseases.join(', ');
        const matchedStu = d.studentId ? this.findStudentById(d.studentId) : null;
        const finalDormId = matchedStu ? (matchedStu.dormId || (matchedStu.isDayStudent ? 'day' : '')) : (d.dormId || '');
        const isKnownDorm = DORMS.some(dm => dm.id === finalDormId);
        const dormName = isKnownDorm ? getDorm(finalDormId).short : (finalDormId === 'day' ? 'ไป-กลับ' : '-');

        const symMasterSave = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;
        const isEntryAtkSave = typeof FB.isEntryAtkCase === 'function'
          ? FB.isEntryAtkCase({ symptoms: d.symptoms || [] }, symMasterSave)
          : (d.symptoms || []).some(s => {
              const low = String(s || '').toLowerCase();
              return low.includes('รับเข้า') && (low.includes('atk') || low.includes('covid') || low.includes('โควิด'));
            });
        const record = {
          date: d.date || this.dateISO,
          preEntry: isEntryAtkSave,
          time: d.time || nowHHMM(),
          closedTime: CLOSED_STATUSES.includes(d.status) ? (d.closedTime || nowHHMM()) : (d.closedTime || ''),
          studentId: d.studentId || '',
          dormId: finalDormId,
          dormitory: dormName,
          className: d.className || '',
          studentNameNoTitle: d.studentNameNoTitle || '',
          studentName: d.studentName || d.studentNameNoTitle || '',
          nickname: d.nickname || '',
          weight: d.weight || '',
          temp: d.temp || '',
          referrer: referrerStr,
          sender: referrerStr,
          symptoms: [...(d.symptoms || [])],
          service: (d.service || '').trim(),
          status: d.status,
          careActions,
          referral: careActions,
          hospital: hospName,
          referralReason: isHospitalRefer ? (d.referralReason || 'เจ็บป่วย') : '',
          pathogen: pathogenStr,
          atkResult: atkDis.length ? 'POSITIVE' : '',
          atkDiseases: atkDis,
          contagiousDiseases: contDis,
          otherDisease: otherList.join(', '),
          continuousCare: (d.continuousCare || '').trim(),
          careResolved: false,
          note: (d.note || '').trim()
        };

        const existingCase = d.id ? this.cases.find(x => x.id === d.id) : null;
        const actor = this.app.profile?.name || this.app.profile?.email || 'พยาบาล';
        let statusLogs = Array.isArray(existingCase?.statusLogs) ? [...existingCase.statusLogs] : [];
        if (!statusLogs.length) {
          statusLogs.push({ status: d.status, time: record.time || nowHHMM(), by: actor });
        } else if (statusLogs[statusLogs.length - 1]?.status !== d.status) {
          statusLogs.push({ status: d.status, time: nowHHMM(), by: actor });
        }
        record.statusLogs = statusLogs;
        record.statusTimeline = this.formatStatusTimeline(statusLogs);

        const docId = d.id || ('C' + Date.now());
        this.app.closeSheet(true);

        const res = await FB.saveInfirmaryCase(docId, record);
        this.refreshDormSummaryForDate(record.date, record.dormId).catch(() => {});
        updateMonthlyRollupCase(record.date, record.dormId, record.studentId, record.studentNameNoTitle, record.className, record.status, record.temp, Number(this.app.getCfg().feverThreshold) || 37.5).catch(() => {});
        this.invalidateAndRecomputeMonthStats([record.date, d.origDate || '']).catch(() => {});

        if (allDiseases.length) {
          const logPayload = {
            date: record.date,
            studentId: record.studentId,
            studentName: matchedStu ? formatStudentLabel(matchedStu, 'dropdown') : (record.studentName || record.studentNameNoTitle),
            dormId: record.dormId,
            className: resolveStudyRoom(matchedStu, record.className) || record.className,
            diseases: allDiseases,
            pathogen: pathogenStr,
            preEntry: Boolean(record.preEntry),
            caseId: docId,
            source: record.preEntry ? 'ตรวจพบก่อนเข้า รร. (รับเข้า)' : 'เรือนพยาบาล',
            updatedBy: actor
          };
          const canonicalDocId = `case_${docId}`;
          await FB.saveDocMerge(['pathogenLogs', canonicalDocId], logPayload).catch(() => {});
          for (const oldPid of (d.replacePathogenDocIds || [])) {
            if (oldPid && oldPid !== canonicalDocId) {
              await FB.deleteDocPath(['pathogenLogs', oldPid]).catch(() => {});
              const oldCid = oldPid.startsWith('case_') ? oldPid.slice(5) : oldPid;
              if (oldCid && oldCid !== docId) {
                this.callBridgePostNurse('deletePathogenLogRow', { caseId: oldCid }).catch(() => {});
              }
            }
          }
          this.callBridgePostNurse('upsertPathogenLogRow', {
            caseId: docId,
            data: { ...record, diseases: allDiseases, preEntry: Boolean(record.preEntry), source: record.preEntry ? 'ตรวจพบก่อนเข้า รร. (รับเข้า)' : 'เรือนพยาบาล', updatedBy: actor }
          }).catch(() => {});
          this.checkAndShowOutbreakAlertModal(allDiseases, { id: canonicalDocId, ...logPayload });
        } else {
          // หากเอาติ๊กโรคติดต่อออก ให้ลบออกจากทั้ง Firestore และแท็บ PathogenLogs ในชีตทันที
          await FB.deleteDocPath(['pathogenLogs', `case_${docId}`]).catch(() => {});
          this.callBridgePostNurse('deletePathogenLogRow', { caseId: docId }).catch(() => {});
          for (const oldPid of (d.replacePathogenDocIds || [])) {
            if (oldPid && oldPid !== `case_${docId}`) {
              await FB.deleteDocPath(['pathogenLogs', oldPid]).catch(() => {});
              const oldCid = oldPid.startsWith('case_') ? oldPid.slice(5) : oldPid;
              if (oldCid && oldCid !== docId) {
                this.callBridgePostNurse('deletePathogenLogRow', { caseId: oldCid }).catch(() => {});
              }
            }
          }
        }

        if (res?.sheetOk) {
          this.app.toast('บันทึกเคสและลงตารางเรียบร้อยแล้วค่ะ', 'success');
        } else {
          this.app.toast(res?.queued ? 'บันทึกในระบบแล้ว (ค้างส่งชีตอัตโนมัติ)' : `บันทึกในระบบแล้ว (${res?.error || 'รอส่งชีต'})`, 'info');
        }
      } catch (err) {
        this.app.toast(`บันทึกไม่สำเร็จ: ${err.message}`, 'error');
      } finally {
        this.savingCase = false;
        this.app.hideSavingPill?.();
      }
    };

    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังบันทึก...');
    else await run();
  },

  /* ========================================================================
   * Export Helpers: บังคับใช้ช่อง "การดูแล / รักษา" (service) แทนอาการเสมอ
   * ======================================================================== */
  mapCaseToExportItem(c, mode = 'status') {
    const { st, dm } = this.getStudentMetaForCase(c);
    const locTag = dm ? `หอ${dm.short}` : 'ไป-กลับ';
    const dormColor = dm ? dm.main : '#3F8897';
    const prefix = this.formatFormalStudentPrefix(st);
    const serviceTxt = String(c.service || '').trim();
    const serviceSingleLine = serviceTxt.replace(/\s*\n+\s*/g, ' / ');
    const disList = this.getCaseDiseasesList(c);
    const careList = parseKnownMultiSelect(c.careActions || c.referral, CARE_OPTIONS);
    const refStr = c.referrer || c.sender || '';
    const timePart = `${c.time || '-'} น.${c.closedTime ? ` – ${c.closedTime} น.` : ''}`;
    const metaLine = [timePart, refStr ? `ผู้ส่งต่อ: ${refStr}` : ''].filter(Boolean).join(' · ');

    const baseCard = {
      id: c.id,
      st,
      cardTitle: prefix,
      locTag,
      dormColor,
      metaLine,
      temp: c.temp || '',
      serviceLine: serviceTxt,
      diseaseLine: disList.join(', '),
      careActionLine: careList.join(' · '),
      hospitalLine: c.hospital ? `${c.hospital}${c.referralReason ? ` (${c.referralReason})` : ''}` : '',
      continuousCareLine: String(c.continuousCare || '').trim(),
      noteLine: String(c.note || '').trim()
    };

    if (mode === 'care') {
      return {
        ...baseCard,
        formalLine: `${prefix} เฝ้าระวัง ${c.continuousCare || '-'}${serviceSingleLine ? ` การดูแล ${serviceSingleLine}` : ''}`
      };
    }

    if (mode === 'contagious') {
      const disStr = disList.join(' , ');
      return {
        ...baseCard,
        formalLine: `${prefix} โรคติดต่อ ${disStr}${serviceSingleLine ? ` การดูแล ${serviceSingleLine}` : ''}`
      };
    }

    const extraParts = [];
    if (serviceSingleLine) extraParts.push(`การดูแล ${serviceSingleLine}`);
    if (c.hospital) extraParts.push(`ส่งต่อ ${c.hospital}`);
    return {
      ...baseCard,
      formalLine: `${prefix}${extraParts.length ? ` ${extraParts.join(' ')}` : ''}`
    };
  },

  copyCareListText() {
    const items = this.getContinuousCareCases().map(c => this.mapCaseToExportItem(c, 'care'));
    this.app.copyText(this.buildFormalLineText({
      heading: 'รายชื่อนักเรียนที่ต้องดูแลต่อเนื่องและเฝ้าระวัง',
      dateISO: this.dateISO,
      items
    }));
  },

  openCareListExportSheet() {
    const items = this.getContinuousCareCases().map(c => this.mapCaseToExportItem(c, 'care'));
    this.openExportSelectSheet({
      heading: 'ดูแลต่อเนื่อง / เฝ้าระวัง',
      filenamePrefix: 'ดูแลต่อเนื่อง',
      barBg: '#EDE6FA',
      barText: '#203A3C',
      dot: '#7C3AED',
      items,
      emptyText: 'ไม่มีรายการเฝ้าระวังต่อเนื่อง'
    });
  },

  copyContagiousListText() {
    const items = this.getContagiousCasesToday().map(c => this.mapCaseToExportItem(c, 'contagious'));
    this.app.copyText(this.buildFormalLineText({
      heading: 'รายชื่อนักเรียนที่มีอาการโรคติดต่อ',
      dateISO: this.dateISO,
      items
    }));
  },

  openContagiousExportSheet() {
    const items = this.getContagiousCasesToday().map(c => this.mapCaseToExportItem(c, 'contagious'));
    this.openExportSelectSheet({
      heading: 'นักเรียนมีอาการโรคติดต่อ',
      filenamePrefix: 'โรคติดต่อ',
      barBg: '#FFE4E8',
      barText: '#9F1239',
      dot: '#E11D48',
      items,
      emptyText: 'ไม่มีรายชื่อนักเรียนที่มีอาการโรคติดต่อ'
    });
  },

  getStatusFormalHeading(statusKey) {
    const map = {
      'รอตรวจ': 'รายชื่อนักเรียนที่รอตรวจเรือนพยาบาล',
      'พักสังเกตอาการ': 'รายชื่อนักเรียนที่พักสังเกตอาการเรือนพยาบาล',
      'รอกลับห้อง/หอ': 'รายชื่อนักเรียนที่รอกลับห้องเรียนและหอนอน',
      'รอส่งต่อบ้าน': 'รายชื่อนักเรียนที่รอผู้ปกครองรับกลับบ้าน',
      'รอส่งต่อ รพ.': 'รายชื่อนักเรียนที่รอส่งต่อโรงพยาบาล',
      'ครูรับกลับแล้ว': 'รายชื่อนักเรียนที่ครูรับกลับแล้ว',
      'ผู้ปกครองรับกลับแล้ว': 'รายชื่อนักเรียนที่ผู้ปกครองรับกลับแล้ว'
    };
    return map[statusKey] || `รายชื่อนักเรียนสถานะ ${statusKey}`;
  },

  copyStatusGroupText(statusKey) {
    const items = this.cases.filter(c => c.status === statusKey).map(c => this.mapCaseToExportItem(c, 'status'));
    this.app.copyText(this.buildFormalLineText({
      heading: this.getStatusFormalHeading(statusKey),
      dateISO: this.dateISO,
      items
    }));
  },

  openStatusGroupExportSheet(statusKey) {
    const meta = ALL_STATUS_META.find(m => m.key === statusKey) || { barBg: '#DCF0F3', barText: '#203A3C', dot: '#3F8897' };
    const items = this.cases.filter(c => c.status === statusKey).map(c => this.mapCaseToExportItem(c, 'status'));
    this.openExportSelectSheet({
      heading: statusKey,
      filenamePrefix: `สถานะ_${statusKey}`,
      barBg: meta.barBg,
      barText: meta.barText,
      dot: meta.dot,
      items,
      emptyText: `ไม่มีเคสในสถานะ${statusKey}`
    });
  },

/* ========================================================================
   * แท็บ 1: คัดกรองและคิวเรียกพบ (ไม่เก็บเวลาตอนเรียก · เช้า–เย็น 6 หอ + ป้อมยาม + ปุ่มย้อนกลับ)
   * ======================================================================== */
  getDormScreeningFlaggedList() {
    const feverTh = Number(this.app?.getCfg()?.feverThreshold) || 37.5;
    const flagged = [];
    const seen = new Set();

    DORMS.forEach(dm => {
      const pub = this.dormPubTodayMap?.[dm.id] || {};
      const mTemps = pub.morningTemps || {};
      const mNotes = pub.morningNotes || {};
      const eTemps = pub.eveningTemps || {};
      const eNotes = pub.eveningNotes || {};
      const ovMap = pub.overnightFollowUp || {};
      const stMap = pub.statuses || {};

      const stuIds = new Set([
        ...Object.keys(mTemps),
        ...Object.keys(mNotes),
        ...Object.keys(eTemps),
        ...Object.keys(eNotes),
        ...Object.keys(ovMap)
      ]);

      stuIds.forEach(sid => {
        if (stMap[sid] === 'AT_HOME') return;
        const mT = parseFloat(mTemps[sid]);
        const eT = parseFloat(eTemps[sid]);
        const mFever = !isNaN(mT) && mT >= feverTh;
        const eFever = !isNaN(eT) && eT >= feverTh;
        const mNote = String(mNotes[sid] || '').trim();
        const eNote = String(eNotes[sid] || '').trim();
        const isPersisting = ovMap[sid] === 'PERSISTING';

        if (!mFever && !eFever && !mNote && !eNote && !isPersisting) return;
        const st = this.findStudentById(sid);
        if (!st) return;

        const reasons = [];
        if (mFever) reasons.push(`ไข้เช้า ${mTemps[sid]}°C`);
        if (isPersisting) reasons.push('อาการต่อเนื่องจากเมื่อคืน');
        if (mNote) reasons.push(`เช้า: ${mNote}`);
        if (eFever) reasons.push(`ไข้เย็น ${eTemps[sid]}°C`);
        if (eNote) reasons.push(`เย็น: ${eNote}`);

        seen.add(sid);
        flagged.push({
          studentId: sid,
          st,
          dormId: dm.id,
          dormShort: dm.short,
          dormColor: dm.main,
          temp: eFever ? eTemps[sid] : (mFever ? mTemps[sid] : ''),
          reason: reasons.join(' · '),
          urgent: mFever || eFever || isPersisting
        });
      });
    });

    // รวมเด็กไป-กลับที่ป้อมยามแจ้งไข้ / ตรวจร่างกายผิดปกติ / ATK พบเชื้อ
    const gateRecs = this.gateTodayDoc?.records || {};
    Object.entries(gateRecs).forEach(([sid, rec]) => {
      if (!rec || seen.has(sid)) return;
      const gT = parseFloat(rec.temp);
      const gFever = !isNaN(gT) && gT >= feverTh;
      const bodyAbnormal = rec.bodyOk === false;
      const atkPos = rec.atkStatus === 'POS';
      const gNote = String(rec.note || rec.symptom || '').trim();
      if (!gFever && !bodyAbnormal && !atkPos && !gNote) return;

      const st = this.findStudentById(sid);
      if (!st) return;

      const parts = [];
      if (atkPos) parts.push(`ATK พบเชื้อ (${(rec.positiveDiseases || []).join('+') || 'บวก'})`);
      if (gFever) parts.push(`ป้อมยาม ${rec.temp}°C`);
      if (bodyAbnormal) parts.push(rec.bodyNote || 'ตรวจร่างกายพบความผิดปกติ');
      if (gNote) parts.push(gNote);

      flagged.push({
        studentId: sid,
        st,
        dormId: 'day',
        dormShort: 'ไป-กลับ',
        dormColor: DAY_STUDENT_COLOR || '#3F8897',
        temp: gFever ? rec.temp : '',
        reason: parts.join(' · '),
        urgent: atkPos || gFever || bodyAbnormal
      });
    });

    return flagged.sort((a, b) => Number(b.urgent) - Number(a.urgent));
  },

  renderScreeningTab(root) {
    const locked = this.isReadOnly();
    const queueItems = Array.isArray(this.nurseCallDoc?.items) ? this.nurseCallDoc.items : [];
    const waitingQueue = queueItems.filter(it => !it.arrived);
    const arrivedQueue = queueItems.filter(it => it.arrived);
    const queuedIds = new Set(queueItems.map(it => it.studentId));
    const activeCaseIds = new Set(this.cases.map(c => c.studentId));
    const flaggedList = this.getDormScreeningFlaggedList();
    const q = (this.screeningSearch || '').trim().toLowerCase();

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        ${this.renderIdCardBookTopBarHTML()}
        ${this.renderWeeklyStripHTML()}
        ${locked ? renderReadOnlyBannerHTML(this.dateISO) : ''}

        <!-- กล่องบน: คิวเรียกพบเรือนพยาบาล (ไม่จับเวลาตอนเรียก เริ่มจับเวลาจริงเมื่อกดมาถึงแล้ว + มีปุ่มย้อนกลับ) -->
        <section class="soft-card plp-elevated overflow-hidden">
          <div class="px-4 py-3 bg-[#DCF0F3] flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 min-w-0">
              <span class="w-2.5 h-2.5 rounded-full bg-[#3F8897] shrink-0"></span>
              <h2 class="font-bold text-sm text-ink truncate tnums">คิวเรียกพบเรือนพยาบาล (${waitingQueue.length})</h2>
            </div>
            <div class="flex items-center gap-1 shrink-0">
              ${!locked ? `
                <button type="button" onclick="window.ROLE_NURSE.openAddQueueSheet()" class="h-8 px-2.5 rounded-xl bg-[#203A3C] text-white font-bold text-[11px] flex items-center gap-1">
                  <i data-lucide="plus" class="w-3.5 h-3.5"></i> เพิ่มชื่อ
                </button>
              ` : ''}
              <button type="button" onclick="window.ROLE_NURSE.copyScreeningQueueText()" class="w-8 h-8 rounded-xl hover:bg-black/5 text-ink flex items-center justify-center" title="คัดลอกข้อความ">
                <i data-lucide="copy" class="w-4 h-4"></i>
              </button>
              <button type="button" onclick="window.ROLE_NURSE.openScreeningQueueExportSheet()" class="w-8 h-8 rounded-xl hover:bg-black/5 text-ink flex items-center justify-center" title="เลือกรายชื่อ / บันทึกภาพ PNG">
                <i data-lucide="image" class="w-4 h-4"></i>
              </button>
            </div>
          </div>

          <div class="divide-y divide-line/60 bg-white">
            ${waitingQueue.map(it => {
              const st = this.findStudentById(it.studentId) || it;
              const dm = it.dormId && it.dormId !== 'day' ? getDorm(it.dormId) : null;
              return `
                <div class="p-3.5 space-y-2">
                  <div class="flex items-start justify-between gap-2">
                    <div class="flex items-center gap-2.5 min-w-0">
                      ${avatarHTML(st, 'sm')}
                      <div class="min-w-0">
                        <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
                        <p class="text-[11px] text-muted">${dm ? `หอ${esc(dm.short)}` : 'ไป-กลับ'}${it.reason ? ` · ${esc(it.reason)}` : ''}</p>
                      </div>
                    </div>
                    ${!locked ? `
                      <button type="button" onclick="window.ROLE_NURSE.removeQueueItem('${esc(it.id)}')" class="w-8 h-8 rounded-xl bg-[#EBF1F6] text-muted hover:text-rose-600 flex items-center justify-center shrink-0" title="นำออกจากคิว">×</button>
                    ` : ''}
                  </div>
                  ${!locked ? `
                    <button type="button" onclick="window.ROLE_NURSE.markQueueArrived('${esc(it.id)}', this)" class="w-full h-10 rounded-2xl bg-[#203A3C] text-white font-bold text-xs flex items-center justify-center gap-1.5 active:scale-[0.98] transition">
                      <i data-lucide="check-circle-2" class="w-4 h-4"></i> มาถึงแล้ว → ส่งเข้ารอตรวจ (เริ่มจับเวลาจริง)
                    </button>
                  ` : ''}
                </div>
              `;
            }).join('') || '<div class="p-6 text-center text-muted">ยังไม่มีนักเรียนรอเรียกมาเรือนพยาบาล</div>'}
          </div>

          ${arrivedQueue.length ? `
            <div class="p-3.5 bg-[#F2F7FD] border-t border-line/60 space-y-2">
              <p class="text-[11px] font-bold text-muted tnums">มาถึงเรือนพยาบาลแล้ว (${arrivedQueue.length} คน)</p>
              <div class="space-y-1.5">
                ${arrivedQueue.map(it => {
                  const st = this.findStudentById(it.studentId) || it;
                  return `
                    <div class="p-2.5 rounded-2xl bg-white flex items-center justify-between gap-2">
                      <div class="flex items-center gap-2 min-w-0">
                        ${avatarHTML(st, 'sm')}
                        <div class="min-w-0">
                          <p class="font-bold text-ink truncate">${esc(st.nickname || it.nickname || '-')} <span class="font-normal text-muted tnums">(${esc(it.arrivedAt || '-')} น.)</span></p>
                          <p class="text-[10.5px] text-emerald-700 font-semibold">✓ เข้ารอตรวจแล้ว</p>
                        </div>
                      </div>
                      ${!locked ? `
                        <div class="flex items-center gap-1 shrink-0">
                          <button type="button" onclick="window.ROLE_NURSE.undoQueueArrived('${esc(it.id)}')" class="h-8 px-2.5 rounded-xl bg-[#EBF1F6] text-muted font-bold text-[11px]">ย้อนกลับ</button>
                          ${it.caseId ? `<button type="button" onclick="window.ROLE_NURSE.openCaseSheet('${esc(it.caseId)}')" class="h-8 px-2.5 rounded-xl bg-[#203A3C] text-white font-bold text-[11px]">ดูเคส</button>` : ''}
                        </div>
                      ` : ''}
                    </div>
                  `;
                }).join('')}
              </div>
            </div>
          ` : ''}
        </section>

        <!-- กล่องล่าง: แจ้งเตือนไข้/อาการจากหอนอน 6 หอ (เช้า+เย็น) และป้อมยาม -->
        <section class="soft-card overflow-hidden">
          <div class="px-4 py-3 bg-[#FEF0C3] flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 min-w-0">
              <span class="w-2.5 h-2.5 rounded-full bg-[#D97706] shrink-0"></span>
              <h2 class="font-bold text-sm text-ink truncate tnums">แจ้งเตือนไข้/อาการจากหอนอนและป้อมยาม (${flaggedList.length})</h2>
            </div>
          </div>

          <div class="p-3 bg-white border-b border-line/60">
            ${renderSearchBoxHTML({
              id: 'nurseScreenFlagSearch',
              value: this.screeningSearch,
              oninputExpr: 'window.ROLE_NURSE.filterScreeningFlagDom(this.value)',
              placeholder: 'ค้นหาชื่อเล่น หอนอน หรืออาการ...',
              bgClass: 'bg-[#EBF1F6]'
            })}
          </div>

          <div id="nurseScreeningFlagList" class="divide-y divide-line/60 bg-white">
            ${flaggedList.map(item => {
              const inQueue = queuedIds.has(item.studentId);
              const inCase = activeCaseIds.has(item.studentId);
              const hay = `${item.st.nickname || ''} ${item.st.fullNameNoTitle || ''} ${item.st.className || ''} ${item.dormShort || ''} ${item.reason || ''}`.toLowerCase();
              return `
                <div data-flag-row data-hay="${esc(hay)}" ${q && !hay.includes(q) ? 'style="display:none;"' : ''} class="p-3.5 flex items-start justify-between gap-2">
                  <div class="flex items-start gap-2.5 min-w-0">
                    ${avatarHTML(item.st, 'sm', item.urgent)}
                    <div class="min-w-0">
                      <p class="plp-t-card truncate">${formatStudentNameHTML(item.st)}</p>
                      <p class="text-[11px] font-semibold mt-0.5" style="color:${item.dormColor};">${item.dormId === 'day' ? 'ไป-กลับ (ป้อมยาม)' : `หอ${esc(item.dormShort)}`}</p>
                      <p class="text-[12px] ${item.urgent ? 'text-rose-700 font-semibold' : 'text-ink/85'} leading-snug mt-0.5">${esc(item.reason)}</p>
                    </div>
                  </div>
                  <div class="shrink-0">
                    ${inCase ? `
                      <span class="plp-badge plp-badge-green">เปิดเคสแล้ว</span>
                    ` : inQueue ? `
                      <span class="plp-badge plp-badge-neutral">อยู่ในคิวแล้ว</span>
                    ` : !locked ? `
                      <button type="button" onclick="window.ROLE_NURSE.addStudentToQueue('${esc(item.studentId)}','${esc(item.reason)}','${esc(item.temp || '')}')" class="h-9 px-3 rounded-2xl bg-[#203A3C] text-white font-bold text-xs active:scale-95 transition">+ ดึงเข้าคิว</button>
                    ` : ''}
                  </div>
                </div>
              `;
            }).join('') || '<div class="p-6 text-center text-muted">ยังไม่มีรายการแจ้งเตือนไข้หรืออาการวันนี้ ✓</div>'}
          </div>
        </section>
      </div>
    `;
  },

  filterScreeningFlagDom(qVal) {
    this.screeningSearch = qVal;
    const q = qVal.trim().toLowerCase();
    const box = document.getElementById('nurseScreeningFlagList');
    if (!box) return;
    box.querySelectorAll('[data-flag-row]').forEach(el => {
      const hay = el.getAttribute('data-hay') || '';
      el.style.display = (!q || hay.includes(q)) ? '' : 'none';
    });
  },

  async addStudentToQueue(sid, reason = '', temp = '') {
    if (this.isReadOnly()) return;
    const st = this.findStudentById(sid);
    if (!st) return;
    const cur = Array.isArray(this.nurseCallDoc?.items) ? [...this.nurseCallDoc.items] : [];
    if (cur.some(x => x.studentId === sid && !x.arrived)) {
      return this.app.toast('นักเรียนอยู่ในคิวเรียกแล้วค่ะ', 'info');
    }
    // ไม่บันทึกเวลาตอนเรียกคิวตาม requirement
    cur.push({
      id: 'q_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
      studentId: st.id,
      nickname: st.nickname || '',
      studentName: st.fullName || st.fullNameNoTitle || '',
      studentNameNoTitle: st.fullNameNoTitle || '',
      className: st.className || '',
      dormId: st.dormId || (st.isDayStudent ? 'day' : ''),
      temp: temp || '',
      reason: String(reason || '').trim(),
      arrived: false
    });
    await FB.saveDocMerge(['nurseCalls', this.dateISO], { date: this.dateISO, items: cur });
    this.app.toast(`เพิ่ม ${st.nickname} เข้าคิวเรียกแล้วค่ะ`, 'success');
  },

  async openAddQueueSheet() {
    if (this.isReadOnly()) return;
    await this.ensureAllStudentsLoaded();
    this.customCallDraft = { studentId: '', studentSearch: '', reason: '' };
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <h3 class="plp-t-section text-ink">เพิ่มรายชื่อเข้าคิวเรียกพบ</h3>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3 text-xs">
        <div class="space-y-1.5">
          <label class="plp-label">เลือกนักเรียน</label>
          <input id="qStuSearchInp" type="text" oninput="window.ROLE_NURSE.onQueueStudentSearchDom(this.value)" placeholder="พิมพ์ชื่อเล่น ชื่อจริง หรือห้อง..." class="plp-input" />
          <div id="qStuMatchList" class="hidden bg-[#F2F7FD] rounded-2xl divide-y divide-line/60 overflow-hidden max-h-48 overflow-y-auto"></div>
        </div>
        <div class="plp-field">
          <label class="plp-label">เหตุผลที่เรียก (ถ้ามี)</label>
          <input type="text" oninput="window.ROLE_NURSE.customCallDraft.reason=this.value;" placeholder="เช่น นัดทำแผล, ติดตามอาการไข้..." class="plp-input" />
        </div>
      </div>
      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb">
        <button type="button" onclick="window.ROLE_NURSE.submitCustomQueueItem(this)" class="plp-btn plp-btn-primary w-full">เพิ่มเข้าคิวเรียกพบ</button>
      </div>
    `, false, false, false);
  },

  onQueueStudentSearchDom(val) {
    this.customCallDraft.studentId = '';
    const box = document.getElementById('qStuMatchList');
    if (!box) return;
    const q = val.trim().toLowerCase();
    if (!q) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    const matched = this.allStudentsIndex.filter(st => `${st.nickname} ${st.fullName} ${st.fullNameNoTitle} ${st.className} ${st.dormShort}`.toLowerCase().includes(q)).slice(0, 8);
    box.classList.remove('hidden');
    box.innerHTML = matched.map(st => `
      <button type="button" onclick="window.ROLE_NURSE.selectQueueStudentDom('${esc(st.id)}')" class="w-full px-3 py-2 text-left flex items-center justify-between gap-2 hover:bg-white">
        <span class="font-bold text-ink truncate">${formatStudentNameHTML(st)}</span>
        <span class="text-[11px] text-muted shrink-0">${esc(st.dormShort || '-')}</span>
      </button>
    `).join('') || '<div class="p-3 text-center text-muted">ไม่พบรายชื่อนักเรียน</div>';
  },

  selectQueueStudentDom(sid) {
    const st = this.findStudentById(sid);
    if (!st) return;
    this.customCallDraft.studentId = st.id;
    const inp = document.getElementById('qStuSearchInp');
    if (inp) inp.value = formatStudentLabel(st, 'dropdown');
    const box = document.getElementById('qStuMatchList');
    if (box) { box.classList.add('hidden'); box.innerHTML = ''; }
  },

  async submitCustomQueueItem(btnEl) {
    const sid = this.customCallDraft?.studentId;
    if (!sid) {
      const inp = document.getElementById('qStuSearchInp');
      if (window.PLP?.setFieldError && inp) window.PLP.setFieldError(inp, 'กรุณาแตะเลือกนักเรียนจากรายการค่ะ');
      else this.app.toast('กรุณาเลือกนักเรียนก่อนค่ะ', 'error');
      return;
    }
    const run = async () => {
      await this.addStudentToQueue(sid, this.customCallDraft.reason || '');
      this.app.closeSheet(true);
    };
    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังเพิ่ม...');
    else await run();
  },

  async removeQueueItem(qId) {
    if (this.isReadOnly()) return;
    const prev = Array.isArray(this.nurseCallDoc?.items) ? [...this.nurseCallDoc.items] : [];
    const removed = prev.find(x => x.id === qId);
    const next = prev.filter(x => x.id !== qId);
    await FB.saveDocMerge(['nurseCalls', this.dateISO], { date: this.dateISO, items: next });
    showUndoToast(`นำ ${removed?.nickname || 'นักเรียน'} ออกจากคิวแล้ว`, async () => {
      await FB.saveDocMerge(['nurseCalls', this.dateISO], { date: this.dateISO, items: prev });
    });
  },

  async markQueueArrived(qId, btnEl) {
    if (this.isReadOnly()) return;
    const cur = Array.isArray(this.nurseCallDoc?.items) ? [...this.nurseCallDoc.items] : [];
    const target = cur.find(x => x.id === qId);
    if (!target || target.arrived) return;

    const run = async () => {
      const arrivedTime = nowHHMM(); // เริ่มจับเวลาจริงเมื่อมาถึงเรือนพยาบาลเท่านั้น
      const st = this.findStudentById(target.studentId);
      const docId = 'C' + Date.now();
      const dormId = target.dormId || st?.dormId || 'day';
      const isKnownDorm = DORMS.some(dm => dm.id === dormId);
      const actor = this.app.profile?.name || this.app.profile?.email || 'พยาบาล';
      const statusLogs = [{ status: 'รอตรวจ', time: arrivedTime, by: actor }];

      const record = {
        date: this.dateISO,
        time: arrivedTime,
        closedTime: '',
        studentId: target.studentId || '',
        dormId,
        dormitory: isKnownDorm ? getDorm(dormId).short : 'ไป-กลับ',
        className: target.className || st?.className || '',
        studentNameNoTitle: target.studentNameNoTitle || st?.fullNameNoTitle || '',
        studentName: target.studentName || st?.fullName || '',
        nickname: target.nickname || st?.nickname || '',
        weight: st?.weight || '',
        temp: target.temp || '',
        referrer: 'ครู',
        sender: 'ครู',
        symptoms: [],
        service: '',
        status: 'รอตรวจ',
        statusLogs,
        statusTimeline: this.formatStatusTimeline(statusLogs),
        careActions: this.computeSuggestedCareActions({ status: 'รอตรวจ', time: arrivedTime }, ''),
        referral: [],
        hospital: '',
        referralReason: '',
        pathogen: '',
        continuousCare: '',
        careResolved: false,
        fromCallQueue: true,
        note: target.reason ? `เรียกคิว: ${target.reason}` : ''
      };

      await FB.saveInfirmaryCase(docId, record);
      const nextQueue = cur.map(x => x.id === qId ? { ...x, arrived: true, arrivedAt: arrivedTime, caseId: docId } : x);
      await FB.saveDocMerge(['nurseCalls', this.dateISO], { date: this.dateISO, items: nextQueue });
      this.refreshDormSummaryForDate(this.dateISO, dormId).catch(() => {});
      this.invalidateAndRecomputeMonthStats(this.dateISO).catch(() => {});
      showUndoToast(`รับ ${target.nickname} เข้ารอตรวจเวลา ${arrivedTime} น. แล้ว`, () => this.undoQueueArrived(qId));
    };

    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังรับเข้าตรวจ...');
    else await run();
  },

  async undoQueueArrived(qId) {
    if (this.isReadOnly()) return;
    const cur = Array.isArray(this.nurseCallDoc?.items) ? [...this.nurseCallDoc.items] : [];
    const target = cur.find(x => x.id === qId);
    if (!target || !target.arrived) return;
    this.app.showSavingPill?.('กำลังย้อนกลับสถานะคิว...');
    try {
      if (target.caseId) {
        const targetCase = this.cases.find(c => c.id === target.caseId) || {
          id: target.caseId, date: this.dateISO, dormId: target.dormId, studentId: target.studentId, studentNameNoTitle: target.studentNameNoTitle
        };
        await FB.deleteInfirmaryCase(targetCase).catch(() => {});
        await FB.deleteDocPath(['pathogenLogs', `case_${target.caseId}`]).catch(() => {});
        this.callBridgePostNurse('deletePathogenLogRow', { caseId: target.caseId }).catch(() => {});
        this.refreshDormSummaryForDate(this.dateISO, target.dormId).catch(() => {});
        this.invalidateAndRecomputeMonthStats(this.dateISO).catch(() => {});
      }
      const nextQueue = cur.map(x => x.id === qId ? { ...x, arrived: false, arrivedAt: '', caseId: '' } : x);
      await FB.saveDocMerge(['nurseCalls', this.dateISO], { date: this.dateISO, items: nextQueue });
      this.app.toast(`ย้อนกลับคิว ${target.nickname} เป็นยังไม่มาถึงแล้วค่ะ`, 'info');
    } catch (err) {
      this.app.toast(`ย้อนกลับไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.app.hideSavingPill?.();
    }
  },

  mapQueueToExportItems() {
    const waiting = (this.nurseCallDoc?.items || []).filter(it => !it.arrived);
    return waiting.map(it => {
      const st = this.findStudentById(it.studentId) || {
        id: it.studentId, nickname: it.nickname, fullName: it.studentName, fullNameNoTitle: it.studentNameNoTitle, className: it.className
      };
      const dm = it.dormId && it.dormId !== 'day' ? getDorm(it.dormId) : null;
      const prefix = this.formatFormalStudentPrefix(st);
      const reasonTxt = String(it.reason || '').trim();
      return {
        id: it.id,
        st,
        cardTitle: prefix,
        locTag: dm ? `หอ${dm.short}` : 'ไป-กลับ',
        dormColor: dm ? dm.main : '#3F8897',
        queueReasonLine: reasonTxt || 'เรียกพบพยาบาล',
        formalLine: `${prefix}${reasonTxt ? ` ${reasonTxt}` : ''}`
      };
    });
  },

  copyScreeningQueueText() {
    const items = this.mapQueueToExportItems();
    this.app.copyText(this.buildFormalLineText({
      heading: 'รายชื่อนักเรียนที่เรียกพบเรือนพยาบาล',
      dateISO: this.dateISO,
      items
    }));
  },

  openScreeningQueueExportSheet() {
    const items = this.mapQueueToExportItems();
    this.openExportSelectSheet({
      heading: 'คิวเรียกพบเรือนพยาบาล',
      filenamePrefix: 'คิวเรียกพบพยาบาล',
      barBg: '#DCF0F3',
      barText: '#203A3C',
      dot: '#3F8897',
      items,
      emptyText: 'ยังไม่มีนักเรียนในคิวเรียกพบ'
    });
  },

  /* ========================================================================
   * แท็บ 3: เฝ้าระวังโรคติดต่อ (แก้บั๊กโครงสร้าง Array surveillanceDiseases + ตัวกรองสถิติโปร่ง 2 แถว)
   * ======================================================================== */
  getSurveillanceRulesArray() {
    const surv = getSurveillanceConfig(this.app?.getCfg() || {});
    if (Array.isArray(surv.rules)) return surv.rules;
    return Array.isArray(DEFAULT_SURVEILLANCE_RULES) ? DEFAULT_SURVEILLANCE_RULES : [];
  },

  getNormalizedPathogenEvents(extraLog = null) {
    const raw = [...(this.pathogenLogs || [])];
    if (extraLog && !raw.some(r => r.id === extraLog.id)) raw.unshift(extraLog);

    const eventMap = new Map();
    raw.forEach(r => {
      const date = String(r.date || '').slice(0, 10);
      if (!date) return;
      const disArr = Array.isArray(r.diseases) && r.diseases.length
        ? r.diseases.map(x => String(x || '').trim()).filter(Boolean)
        : String(r.pathogen || '').split(',').map(x => x.trim()).filter(Boolean);
      if (!disArr.length) return;

      const sid = String(r.studentId || r.studentName || r.id || '');
      const preEntry = Boolean(r.preEntry);
      const key = `${date}__${sid}__${preEntry ? 'PRE' : 'IN'}`;

      if (!eventMap.has(key)) {
        const st = r.studentId ? this.findStudentById(r.studentId) : null;
        const dormId = r.dormId || st?.dormId || 'day';
        eventMap.set(key, {
          id: r.id,
          rawIds: [r.id],
          date,
          studentId: r.studentId || '',
          studentName: r.studentName || (st ? formatStudentLabel(st, 'dropdown') : '-'),
          st,
          dormId,
          dormShort: dormId === 'day' ? 'ไป-กลับ' : (DORMS.some(d => d.id === dormId) ? getDorm(dormId).short : '-'),
          className: resolveStudyRoom(st, r.className) || '-',
          registeredClassName: r.className || st?.className || '-',
          diseases: [...new Set(disArr)],
          preEntry,
          source: r.source || '',
          caseId: r.caseId || '',
          note: r.note || ''
        });
      } else {
        const ex = eventMap.get(key);
        ex.rawIds.push(r.id);
        disArr.forEach(d => { if (!ex.diseases.includes(d)) ex.diseases.push(d); });
      }
    });

    return Array.from(eventMap.values()).sort((a, b) => b.date.localeCompare(a.date));
  },

  evaluateOutbreaks(refDateISO = todayISO(), extraLog = null) {
    const rulesArr = this.getSurveillanceRulesArray();
    const inSchoolEvents = this.getNormalizedPathogenEvents(extraLog).filter(ev => !ev.preEntry);
    const alerts = [];

    rulesArr.forEach(rule => {
      if (!rule || rule.enabled === false) return;
      const dis = String(rule.name || '').trim();
      if (!dis) return;
      const limit = Math.max(1, Number(rule.threshold) || 2);
      const winDays = Math.max(1, Number(rule.windowDays) || 7);
      const scope = rule.scope || 'dorm_or_class';
      const minDate = addDaysISO(refDateISO, -(winDays - 1));

      // Co-infection: นับแยกอิสระทุกโรคใน ev.diseases
      const hits = inSchoolEvents.filter(ev => ev.date >= minDate && ev.date <= refDateISO && ev.diseases.includes(dis));
      if (!hits.length) return;

      const buckets = {};
      const addToBucket = (bKey, bLabel, ev) => {
        if (!buckets[bKey]) buckets[bKey] = { key: bKey, label: bLabel, studentsMap: new Map() };
        const stuKey = ev.studentId || ev.studentName;
        if (!buckets[bKey].studentsMap.has(stuKey)) buckets[bKey].studentsMap.set(stuKey, ev);
      };

      hits.forEach(ev => {
        if (scope === 'school') {
          addToBucket('school', 'ทั้งโรงเรียน', ev);
        } else if (scope === 'class') {
          if (ev.className && ev.className !== '-') addToBucket(`class:${ev.className}`, `ห้อง ${ev.className}`, ev);
        } else if (scope === 'dorm') {
          if (ev.dormId && ev.dormId !== 'day') addToBucket(`dorm:${ev.dormId}`, `หอ${ev.dormShort}`, ev);
        } else {
          if (ev.className && ev.className !== '-') addToBucket(`class:${ev.className}`, `ห้อง ${ev.className}`, ev);
          if (ev.dormId && ev.dormId !== 'day') addToBucket(`dorm:${ev.dormId}`, `หอ${ev.dormShort}`, ev);
        }
      });

      Object.values(buckets).forEach(b => {
        const list = Array.from(b.studentsMap.values());
        if (list.length >= limit) {
          alerts.push({
            disease: dis,
            scopeLabel: b.label,
            count: list.length,
            threshold: limit,
            days: winDays,
            measure: rule.measure || 'แจ้งผู้บริหาร ครูหอนอน และครูประจำชั้นเพื่อเฝ้าระวังและทำความสะอาดพื้นที่',
            events: list
          });
        }
      });
    });

    return alerts;
  },

  checkAndShowOutbreakAlertModal(recordedDiseases = [], newLog = null) {
    if (!recordedDiseases.length || newLog?.preEntry) return;
    const refDate = newLog?.date || this.dateISO || todayISO();
    const matchedAlerts = this.evaluateOutbreaks(refDate, newLog).filter(a => recordedDiseases.includes(a.disease));
    if (!matchedAlerts.length) return;

    this._lastTriggeredAlerts = matchedAlerts;
    setTimeout(() => {
      this.app.openSheet(`
        <div class="p-4 pb-3 border-b border-rose-200 bg-rose-50 flex items-center justify-between shrink-0">
          <div class="flex items-center gap-2 min-w-0">
            <span class="w-8 h-8 rounded-full bg-[#DC2626] text-white flex items-center justify-center shrink-0"><i data-lucide="alert-triangle" class="w-4 h-4"></i></span>
            <div class="min-w-0">
              <h3 class="plp-t-section text-rose-900 truncate">แจ้งเตือนถึงเกณฑ์การระบาด!</h3>
              <p class="text-xs text-rose-800">พบยอดถึงเกณฑ์ที่ตั้งค่าไว้ ${matchedAlerts.length} รายการ</p>
            </div>
          </div>
          <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-white text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
        </div>
        <div class="p-4 space-y-3 overflow-y-auto flex-1 text-xs">
          ${matchedAlerts.map(al => `
            <div class="p-3.5 rounded-2xl bg-rose-50/75 border border-rose-200 space-y-2">
              <div class="flex items-center justify-between gap-2">
                <b class="text-sm text-rose-950">${esc(al.disease)} · ${esc(al.scopeLabel)}</b>
                <span class="plp-badge plp-badge-red tnums">พบ ${al.count} คน (เกณฑ์ ≥${al.threshold}/${al.days} วัน)</span>
              </div>
              <div class="p-2.5 rounded-xl bg-white text-rose-900 leading-relaxed">
                <b>มาตรการแนะนำ:</b> ${esc(al.measure)}
              </div>
              <div class="text-[11px] text-rose-950 space-y-0.5">
                ${al.events.map((ev, i) => `<p>${i + 1}. ${esc(ev.studentName)} (${formatThaiDate(ev.date)})</p>`).join('')}
              </div>
            </div>
          `).join('')}
        </div>
        <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb flex gap-2">
          <button type="button" onclick="APP.closeSheet(true)" class="plp-btn plp-btn-secondary flex-1">ปิด</button>
          <button type="button" onclick="window.ROLE_NURSE.copyTriggeredOutbreakAlert()" class="plp-btn !bg-[#DC2626] text-white flex-[1.6]">คัดลอกแจ้งผู้บริหาร/ครูหอ</button>
        </div>
      `, false, false, false);
    }, 180);
  },

  copyOutbreakAlertText(alertsList) {
    const list = Array.isArray(alertsList) ? alertsList : [];
    if (!list.length) return;
    const particle = this.app.profile?.particle || 'ค่ะ';
    const lines = [
      'แจ้งเตือนเฝ้าระวังโรคติดต่อถึงเกณฑ์การระบาด',
      `วันที่ ${this.formatFormalThaiDate(todayISO())}`,
      ''
    ];
    list.forEach((al, idx) => {
      lines.push(`${idx + 1}. โรค ${al.disease} (${al.scopeLabel}) พบจำนวน ${al.count} คน ภายใน ${al.days} วัน`);
      al.events.forEach((ev, j) => {
        const prefix = ev.st ? this.formatFormalStudentPrefix(ev.st) : ev.studentName;
        const co = ev.diseases.filter(x => x !== al.disease);
        lines.push(`   ${j + 1}) ${prefix} วันที่ ${formatThaiDate(ev.date)}${co.length ? ` (พบร่วม ${co.join(', ')})` : ''}`);
      });
      lines.push(`   มาตรการ: ${al.measure}`);
      lines.push('');
    });
    lines.push(`ขอบคุณ${particle} 🙏🏻`);
    this.app.copyText(lines.join('\n'));
  },

  copyTriggeredOutbreakAlert() {
    this.copyOutbreakAlertText(this._lastTriggeredAlerts || []);
    this.app.closeSheet(true);
  },

  renderPathogenTab(root) {
    const locked = this.isReadOnly();
    root.innerHTML = `
      <div class="space-y-4 text-xs">
        <div class="flex items-center justify-between gap-2">
          <div class="bg-[#EBF1F6] p-1 rounded-2xl grid grid-cols-2 gap-1 flex-1">
            <button type="button" onclick="window.ROLE_NURSE.pathogenSubTab='list';window.APP.render();" class="py-2 rounded-xl font-bold transition ${this.pathogenSubTab==='list'?'bg-white text-ink plp-elevated':'text-muted'}">เฝ้าระวัง & แจ้งเตือน</button>
            <button type="button" onclick="window.ROLE_NURSE.pathogenSubTab='analytics';window.APP.render();" class="py-2 rounded-xl font-bold transition ${this.pathogenSubTab==='analytics'?'bg-white text-ink plp-elevated':'text-muted'}">สรุปสถิติ & ส่งออก</button>
          </div>
          <button type="button" onclick="window.ROLE_NURSE.openSurveillanceSettingsSheet()" class="h-10 px-3 rounded-2xl bg-white text-ink font-bold flex items-center gap-1.5 shrink-0 active:scale-95 transition" title="ตั้งค่าโรคและเกณฑ์ระบาด">
            <i data-lucide="sliders-horizontal" class="w-4 h-4 text-[#3F8897]"></i>
            <span class="hidden sm:inline">ตั้งค่าโรค & เกณฑ์เตือน</span>
          </button>
        </div>
        <div id="nursePathogenSubMount"></div>
      </div>
    `;
    const mnt = document.getElementById('nursePathogenSubMount');
    if (this.pathogenSubTab === 'analytics') this.renderPathogenAnalyticsSubTab(mnt);
    else this.renderPathogenListSubTab(mnt, locked);
  },

  renderPathogenListSubTab(root, locked) {
    const alerts = this.evaluateOutbreaks(todayISO());
    const allEvents = this.getNormalizedPathogenEvents();
    const inSchoolEvents = allEvents.filter(ev => !ev.preEntry);
    const preEntryEvents = allEvents.filter(ev => ev.preEntry);

    const diseaseCountMap = {};
    inSchoolEvents.forEach(ev => ev.diseases.forEach(d => { diseaseCountMap[d] = (diseaseCountMap[d] || 0) + 1; }));
    const activeDiseaseChips = Object.entries(diseaseCountMap).sort((a, b) => b[1] - a[1]);

    const q = (this.pathogenSearch || '').trim().toLowerCase();
    const filteredInSchool = inSchoolEvents.filter(ev => {
      if (this.pathogenDiseaseFilter !== 'ทั้งหมด' && !ev.diseases.includes(this.pathogenDiseaseFilter)) return false;
      if (q) {
        const hay = `${ev.studentName} ${ev.className} ${ev.dormShort} ${ev.diseases.join(' ')} ${ev.date}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    root.innerHTML = `
      <div class="space-y-4">
        <div class="px-3.5 py-2.5 rounded-2xl bg-white/85 border border-line/70 flex items-center justify-between gap-2 text-[11.5px] text-muted">
          <span class="min-w-0 leading-snug">บันทึกหรือแก้ไขโรคติดต่อได้จากหน้า <b>เปิดเคส / แก้ไขเคสเรือนพยาบาล</b> เพื่อข้อมูลตรงกันทุกจุด</span>
          <button type="button" onclick="window.ROLE_NURSE.openSurveillanceSettingsSheet()" class="shrink-0 h-8 px-2.5 rounded-xl bg-[#F2F7FD] text-ink font-bold text-[11px] flex items-center gap-1 active:scale-95 transition">
            <i data-lucide="sliders-horizontal" class="w-3.5 h-3.5 text-[#3F8897]"></i> เกณฑ์เตือน
          </button>
        </div>

        ${alerts.length ? `
          <section class="soft-card plp-elevated bg-rose-50 p-4 space-y-2.5 border border-rose-200">
            <div class="flex items-center justify-between gap-2">
              <h2 class="font-bold text-sm text-rose-900 flex items-center gap-1.5">
                <i data-lucide="siren" class="w-4 h-4 text-[#DC2626]"></i> แจ้งเตือนการระบาด (${alerts.length})
              </h2>
              <button type="button" onclick="window.ROLE_NURSE.copyOutbreakAlertText(window.ROLE_NURSE.evaluateOutbreaks())" class="px-3 py-1.5 rounded-full bg-[#DC2626] text-white font-bold text-[11px]">คัดลอกแจ้งผู้บริหาร</button>
            </div>
            ${alerts.map(al => `
              <div class="p-3 rounded-2xl bg-white space-y-1.5">
                <div class="flex items-center justify-between gap-2">
                  <b class="text-sm text-rose-950">${esc(al.disease)} · ${esc(al.scopeLabel)}</b>
                  <span class="plp-badge plp-badge-red tnums">พบ ${al.count} คน (เกณฑ์ ≥${al.threshold}/${al.days} วัน)</span>
                </div>
                <p class="text-[11.5px] text-rose-800 leading-snug"><b>มาตรการ:</b> ${esc(al.measure)}</p>
                <p class="text-[11px] text-muted leading-snug">${al.events.map(e => `${esc(e.studentName)} (${formatThaiDate(e.date)})`).join(', ')}</p>
              </div>
            `).join('')}
          </section>
        ` : `
          <div class="soft-card p-3.5 bg-[#ECFDF5] text-[#065F46] flex items-center gap-2 font-semibold">
            <i data-lucide="shield-check" class="w-4 h-4 shrink-0"></i>
            <span>ยังไม่พบกลุ่มก้อนโรคติดต่อถึงเกณฑ์การระบาดในโรงเรียนขณะนี้</span>
          </div>
        `}

        <section class="soft-card p-4 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <h3 id="pathogenInSchoolCountLbl" class="plp-t-card text-ink tnums">ผู้ป่วยโรคติดต่อในโรงเรียน (${filteredInSchool.length} รายการ)</h3>
            <button type="button" onclick="window.ROLE_NURSE.pathogenGroupByDisease=!window.ROLE_NURSE.pathogenGroupByDisease;window.APP.render();" class="px-2.5 py-1 rounded-full bg-[#EBF1F6] text-ink font-semibold text-[11px]">
              ${this.pathogenGroupByDisease ? 'ดูเรียงวันที่' : 'จัดกลุ่มตามโรค'}
            </button>
          </div>

          ${renderSearchBoxHTML({
            id: 'pathogenSearchInp',
            value: this.pathogenSearch,
            oninputExpr: 'window.ROLE_NURSE.filterPathogenListDom(this.value)',
            placeholder: 'ค้นหาชื่อนักเรียน ห้อง หอ หรือโรค...',
            bgClass: 'bg-[#EBF1F6]'
          })}

          ${activeDiseaseChips.length ? `
            <div class="flex gap-1.5 overflow-x-auto no-scrollbar">
              <button type="button" onclick="window.ROLE_NURSE.pathogenDiseaseFilter='ทั้งหมด';window.APP.render();" class="shrink-0 h-8 px-3 rounded-full font-bold text-[11px] ${this.pathogenDiseaseFilter==='ทั้งหมด'?'bg-[#203A3C] text-white':'bg-[#EBF1F6] text-ink'}">ทั้งหมด (${inSchoolEvents.length})</button>
              ${activeDiseaseChips.map(([d, cnt]) => `
                <button type="button" onclick="window.ROLE_NURSE.pathogenDiseaseFilter='${esc(d)}';window.APP.render();" class="shrink-0 h-8 px-3 rounded-full font-bold text-[11px] tnums ${this.pathogenDiseaseFilter===d?'bg-[#DC2626] text-white':'bg-[#EBF1F6] text-ink'}">${esc(d)} (${cnt})</button>
              `).join('')}
            </div>
          ` : ''}

          <div id="pathogenInSchoolListWrap">
            ${this.pathogenGroupByDisease ? this.renderPathogenGroupedHTML(filteredInSchool, locked) : `
              <div class="space-y-2">
                ${filteredInSchool.map(ev => this.renderPathogenEventRowHTML(ev, locked)).join('') || '<p class="text-center text-muted py-5">ยังไม่มีรายการบันทึกโรคติดต่อในโรงเรียน</p>'}
              </div>
            `}
          </div>
        </section>

        <section class="soft-card p-4 bg-amber-50/60 space-y-2.5">
          <div>
            <h3 class="plp-t-card text-amber-950 tnums">พบเชื้อก่อนเข้า รร. · Pre-entry (${preEntryEvents.length})</h3>
            <p class="text-[11px] text-amber-900/80">แยกออกจากยอดระบาดในโรงเรียนและสถิติ SAR เพื่อติดตามวันกลับมาเรียน</p>
          </div>
          <div class="space-y-2">
            ${preEntryEvents.map(ev => this.renderPathogenEventRowHTML(ev, locked, true)).join('') || '<p class="text-center text-amber-900/60 py-3">ไม่มีรายการพบเชื้อก่อนเข้าโรงเรียน</p>'}
          </div>
        </section>
      </div>
    `;
  },

  filterPathogenListDom(qVal) {
    this.pathogenSearch = qVal || '';
    const q = this.pathogenSearch.trim().toLowerCase();
    const locked = this.isReadOnly();
    const inSchoolEvents = this.getNormalizedPathogenEvents().filter(ev => !ev.preEntry);
    const filteredInSchool = inSchoolEvents.filter(ev => {
      if (this.pathogenDiseaseFilter !== 'ทั้งหมด' && !ev.diseases.includes(this.pathogenDiseaseFilter)) return false;
      if (q) {
        const hay = `${ev.studentName} ${ev.className} ${ev.dormShort} ${ev.diseases.join(' ')} ${ev.date}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const lbl = document.getElementById('pathogenInSchoolCountLbl');
    if (lbl) lbl.textContent = `ผู้ป่วยโรคติดต่อในโรงเรียน (${filteredInSchool.length} รายการ)`;

    const wrap = document.getElementById('pathogenInSchoolListWrap');
    if (wrap) {
      wrap.innerHTML = this.pathogenGroupByDisease
        ? this.renderPathogenGroupedHTML(filteredInSchool, locked)
        : `<div class="space-y-2">${filteredInSchool.map(ev => this.renderPathogenEventRowHTML(ev, locked)).join('') || '<p class="text-center text-muted py-5">ไม่พบรายการที่ตรงกับคำค้นหา</p>'}</div>`;
      if (window.lucide) lucide.createIcons();
    }
  },

  renderPathogenGroupedHTML(events, locked) {
    const byDis = {};
    events.forEach(ev => {
      ev.diseases.forEach(dis => {
        if (!byDis[dis]) byDis[dis] = [];
        byDis[dis].push(ev);
      });
    });
    const entries = Object.entries(byDis).sort((a, b) => b[1].length - a[1].length);
    if (!entries.length) return '<p class="text-center text-muted py-5">ไม่พบรายการ</p>';
    return `
      <div class="space-y-3">
        ${entries.map(([dis, list]) => `
          <div class="p-3 rounded-2xl bg-[#F2F7FD] space-y-2">
            <div class="flex items-center justify-between">
              <b class="text-sm text-rose-800">${esc(dis)}</b>
              <span class="plp-badge plp-badge-red tnums">${list.length} รายการ</span>
            </div>
            <div class="space-y-1.5">
              ${list.map(ev => {
                const co = ev.diseases.filter(x => x !== dis);
                return `
                  <div class="p-2.5 rounded-xl bg-white flex items-center justify-between gap-2">
                    <div class="min-w-0">
                      <p class="font-bold text-ink truncate">${esc(ev.studentName)}</p>
                      <p class="text-[11px] text-muted tnums">${formatThaiDate(ev.date)} · ${ev.dormId === 'day' ? 'ไป-กลับ' : `หอ${esc(ev.dormShort)}`} · ${esc(ev.className)}</p>
                      ${co.length ? `<span class="inline-block mt-0.5 plp-badge plp-badge-amber !py-0.5 !px-2 text-[10px]">พบร่วม: ${esc(co.join(', '))}</span>` : ''}
                    </div>
                    <button type="button" onclick="window.ROLE_NURSE.openCaseSheetByAnyDate('${esc(ev.caseId || '')}','${esc(ev.id)}')" class="shrink-0 h-8 px-2.5 rounded-xl bg-[#EBF1F6] text-ink font-semibold text-[11px]">ดู/แก้เคส</button>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        `).join('')}
      </div>
    `;
  },

  renderPathogenEventRowHTML(ev, locked, isPre = false) {
    const isCo = ev.diseases.length > 1;
    return `
      <div class="p-3 rounded-2xl ${isPre ? 'bg-white' : 'bg-[#F2F7FD]'} space-y-1.5">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <p class="font-bold text-ink">${esc(ev.studentName)}</p>
            <p class="text-[11px] text-muted tnums">${formatThaiDate(ev.date)} · ${ev.dormId === 'day' ? 'ไป-กลับ' : `หอ${esc(ev.dormShort)}`} · ห้อง ${esc(ev.className)}</p>
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <button type="button" onclick="window.ROLE_NURSE.openCaseSheetByAnyDate('${esc(ev.caseId || '')}','${esc(ev.id)}')" class="h-8 px-2.5 rounded-xl bg-white text-ink font-semibold text-[11px]">ดู/แก้เคส</button>
            ${!locked ? `<button type="button" onclick="window.ROLE_NURSE.confirmDeletePathogenLog('${esc(ev.id)}')" class="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center" title="ลบรายการ"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>` : ''}
          </div>
        </div>
        <div class="flex flex-wrap gap-1">
          ${ev.diseases.map(d => `<span class="plp-badge ${isPre ? 'plp-badge-amber' : 'plp-badge-red'} text-[10.5px]">${esc(d)}</span>`).join('')}
          ${isCo ? '<span class="plp-badge plp-badge-neutral !bg-white text-[10px]">พบร่วม</span>' : ''}
          ${isPre ? '<span class="plp-badge plp-badge-neutral text-[10px]">ตรวจพบก่อนเข้า รร.</span>' : ''}
        </div>
        ${ev.note ? `<p class="text-[11px] text-muted">${esc(ev.note)}</p>` : ''}
      </div>
    `;
  },

  /* ========================================================================
   * สรุปสถิติโรคเฝ้าระวังแบบละเอียด (UI ตัวกรองโปร่ง 2 แถว + ปุ่มส่งออกมุมขวาบน)
   * ======================================================================== */
  syncPathogenStatsRangeFromPreset() {
    const today = todayISO();
    const preset = this.pathogenStatsPreset || '14d';
    const yCE = (Number(this.pathogenStatsYearBE) || (new Date().getFullYear() + 543)) - 543;

    if (preset === '7d') {
      this.pathogenStatsStart = addDaysISO(today, -6);
      this.pathogenStatsEnd = today;
    } else if (preset === '14d') {
      this.pathogenStatsStart = addDaysISO(today, -13);
      this.pathogenStatsEnd = today;
    } else if (preset === 'month') {
      const mIdx = Math.max(0, Math.min(11, Number(this.pathogenStatsMonthIdx) || 0));
      const mNum = mIdx + 1;
      const lastDay = new Date(yCE, mNum, 0).getDate();
      const ym = `${yCE}-${String(mNum).padStart(2, '0')}`;
      this.pathogenStatsStart = `${ym}-01`;
      this.pathogenStatsEnd = `${ym}-${String(lastDay).padStart(2, '0')}`;
    } else if (preset === 'term') {
      if (String(this.pathogenStatsTerm) === '1') {
        this.pathogenStatsStart = `${yCE}-05-01`;
        this.pathogenStatsEnd = `${yCE}-10-31`;
      } else {
        this.pathogenStatsStart = `${yCE}-11-01`;
        this.pathogenStatsEnd = `${yCE + 1}-04-30`;
      }
    } else if (preset === 'year') {
      this.pathogenStatsStart = `${yCE}-05-01`;
      this.pathogenStatsEnd = `${yCE + 1}-04-30`;
    }
  },

  getPathogenPeriodLabel() {
    const preset = this.pathogenStatsPreset || '14d';
    const yBE = Number(this.pathogenStatsYearBE) || (new Date().getFullYear() + 543);
    if (preset === 'month') {
      const mIdx = Math.max(0, Math.min(11, Number(this.pathogenStatsMonthIdx) || 0));
      return `ประจำเดือน${THAI_MONTHS_FULL[mIdx]} ${yBE}`;
    }
    if (preset === 'term') {
      return `ภาคเรียนที่ ${String(this.pathogenStatsTerm) === '1' ? '1' : '2'} ปีการศึกษา ${yBE}`;
    }
    if (preset === 'year') {
      return `ปีการศึกษา ${yBE}`;
    }
    return `ตั้งแต่วันที่ ${formatWordFullThaiDate(this.pathogenStatsStart)} ถึงวันที่ ${formatWordFullThaiDate(this.pathogenStatsEnd)}`;
  },

  setPathogenStatsPreset(preset) {
    this.pathogenStatsPreset = preset;
    if (preset !== 'custom') this.syncPathogenStatsRangeFromPreset();
    this.app.render();
  },

  pickPathogenStatsDate(which) {
    openThaiDatePicker({
      value: which === 'start' ? this.pathogenStatsStart : this.pathogenStatsEnd,
      title: which === 'start' ? 'วันที่เริ่มต้น' : 'วันที่สิ้นสุด',
      onSelect: (iso) => {
        this.pathogenStatsPreset = 'custom';
        if (which === 'start') this.pathogenStatsStart = iso;
        else this.pathogenStatsEnd = iso;
        this.app.render();
      }
    });
  },

  computeFilteredPathogenAnalytics() {
    const start = this.pathogenStatsStart || addDaysISO(todayISO(), -13);
    const end = this.pathogenStatsEnd || todayISO();
    const allEvents = this.getNormalizedPathogenEvents();

    const filtered = allEvents.filter(ev => {
      if (ev.date < start || ev.date > end) return false;
      if (this.pathogenStatsScope === 'in_school' && ev.preEntry) return false;
      if (this.pathogenStatsScope === 'pre_entry' && !ev.preEntry) return false;
      if (this.pathogenStatsDorm !== 'all' && ev.dormId !== this.pathogenStatsDorm) return false;
      if (this.pathogenStatsClass !== 'all' && ev.className !== this.pathogenStatsClass) return false;
      if (this.pathogenStatsDisease !== 'ทั้งหมด') {
        const canonFilter = canonicalizeDiseaseName(this.pathogenStatsDisease);
        const hasMatch = ev.diseases.some(d => d === this.pathogenStatsDisease || canonicalizeDiseaseName(d) === canonFilter);
        if (!hasMatch) return false;
      }
      return true;
    });

    const uniqueStudents = new Set();
    let coInfectionCount = 0;
    let totalDiseaseHits = 0;

    // จัดกลุ่มตาม Exact Combination (1 เคสอยู่กลุ่มเดียวเท่านั้น -> ผลรวมตรงกับผู้ป่วยจริง 100%)
    const comboBuckets = {};
    const individualHits = {};
    const byDorm = {};
    const byDormId = {};
    const byClass = {};

    const fixedDormMeta = [
      ...DORMS.map(dm => ({ id: dm.id, short: dm.short, full: dm.full, main: dm.main, soft: dm.soft })),
      { id: 'day', short: 'ไป-กลับ', full: 'นักเรียนไป-กลับ', main: DAY_STUDENT_COLOR, soft: '#F1F5F9' }
    ];
    fixedDormMeta.forEach(dm => {
      byDormId[dm.id] = { ...dm, count: 0, events: [], comboCounts: {} };
    });

    filtered.forEach(ev => {
      const stuKey = ev.studentId || ev.studentName;
      uniqueStudents.add(stuKey);

      const canonList = [...new Set(ev.diseases.map(canonicalizeDiseaseName).filter(Boolean))];
      const isCombo = canonList.length > 1;
      if (isCombo) coInfectionCount++;

      const comboLabel = formatDiseaseCombinationLabel(canonList);
      const dormIdKey = byDormId[ev.dormId] ? ev.dormId : 'day';
      const dormLabel = dormIdKey === 'day' ? 'ไป-กลับ' : `หอ${byDormId[dormIdKey].short}`;

      byDorm[dormLabel] = (byDorm[dormLabel] || 0) + 1;
      byDormId[dormIdKey].count += 1;
      byDormId[dormIdKey].events.push(ev);
      byDormId[dormIdKey].comboCounts[comboLabel] = (byDormId[dormIdKey].comboCounts[comboLabel] || 0) + 1;

      if (ev.className && ev.className !== '-') {
        byClass[ev.className] = (byClass[ev.className] || 0) + 1;
      }

      if (!comboBuckets[comboLabel]) {
        comboBuckets[comboLabel] = {
          key: comboLabel,
          label: comboLabel,
          disease: comboLabel,
          isCombo,
          diseaseCount: canonList.length,
          canonDiseases: canonList,
          events: [],
          uniqueStu: new Set(),
          dorms: {},
          dormIds: {},
          classes: {}
        };
      }
      const cb = comboBuckets[comboLabel];
      cb.events.push({ ...ev, comboLabel, canonDiseases: canonList, dormIdKey });
      cb.uniqueStu.add(stuKey);
      cb.dorms[dormLabel] = (cb.dorms[dormLabel] || 0) + 1;
      cb.dormIds[dormIdKey] = (cb.dormIds[dormIdKey] || 0) + 1;
      if (ev.className && ev.className !== '-') {
        cb.classes[ev.className] = (cb.classes[ev.className] || 0) + 1;
      }

      canonList.forEach(dis => {
        totalDiseaseHits++;
        individualHits[dis] = (individualHits[dis] || 0) + 1;
      });
    });

    const totalEventsCount = filtered.length;
    const mapGroupItem = (b) => ({
      key: b.key,
      label: b.label,
      disease: b.label,
      isCombo: b.isCombo,
      diseaseCount: b.diseaseCount,
      canonDiseases: b.canonDiseases,
      count: b.events.length,
      uniqueCount: b.uniqueStu.size,
      pct: totalEventsCount ? Math.round((b.events.length / totalEventsCount) * 1000) / 10 : 0,
      dorms: Object.entries(b.dorms).sort((a, c) => c[1] - a[1]),
      dormBreakdown: fixedDormMeta
        .map(dm => ({ id: dm.id, short: dm.short, main: dm.main, count: b.dormIds[dm.id] || 0 }))
        .filter(x => x.count > 0)
        .sort((a, c) => c.count - a.count),
      classes: Object.entries(b.classes).sort((a, c) => c[1] - a[1]),
      events: b.events.sort((a, c) => c.date.localeCompare(a.date))
    });

    const allGroups = Object.values(comboBuckets).map(mapGroupItem);
    const singleGroups = allGroups
      .filter(g => !g.isCombo)
      .sort((a, b) => b.count - a.count || diseaseSortRank(a.label) - diseaseSortRank(b.label) || a.label.localeCompare(b.label, 'th'));
    const comboGroups = allGroups
      .filter(g => g.isCombo)
      .sort((a, b) => a.diseaseCount - b.diseaseCount || b.count - a.count || a.label.localeCompare(b.label, 'th'));
    const combinedGroups = [...singleGroups, ...comboGroups];

    const dormStatusGrid = fixedDormMeta.map(dm => {
      const b = byDormId[dm.id];
      return {
        ...dm,
        count: b.count,
        events: b.events.sort((a, c) => c.date.localeCompare(a.date)),
        comboSummary: Object.entries(b.comboCounts).sort((a, c) => c[1] - a[1])
      };
    });

    // คำนวณข้อมูล "สถานะการระบาด" ทั้ง 3 โหมด: แท่งซ้อน (รายวัน/สัปดาห์/เดือนอัตโนมัติ) + ปฏิทิน + ตารางคลัสเตอร์ (หอนอน × โรค)
    const dateSpan = Math.max(0, daysBetweenISO(start, end));
    const bucketGranularity = dateSpan <= 31 ? 'day' : dateSpan <= 90 ? 'week' : 'month';

    const epiSeriesCounts = {};
    const epiByDateSeries = {};
    const epiDailyTotals = {};
    const monthTotals = {};
    const clusterCells = {}; // key: dormId -> seriesName -> { count, events, comboCounts }
    fixedDormMeta.forEach(dm => { clusterCells[dm.id] = {}; });

    filtered.forEach(ev => {
      const canonList = [...new Set(ev.diseases.map(canonicalizeDiseaseName).filter(Boolean))];
      const sName = canonList.length > 1 ? 'โรคพบร่วม' : (canonList[0] || 'อื่นๆ');
      const comboLabel = formatDiseaseCombinationLabel(canonList);
      const dormIdKey = byDormId[ev.dormId] ? ev.dormId : 'day';

      epiSeriesCounts[sName] = (epiSeriesCounts[sName] || 0) + 1;
      if (!epiByDateSeries[ev.date]) epiByDateSeries[ev.date] = {};
      epiByDateSeries[ev.date][sName] = (epiByDateSeries[ev.date][sName] || 0) + 1;
      epiDailyTotals[ev.date] = (epiDailyTotals[ev.date] || 0) + 1;

      const ym = ev.date.slice(0, 7);
      monthTotals[ym] = (monthTotals[ym] || 0) + 1;

      if (!clusterCells[dormIdKey][sName]) {
        clusterCells[dormIdKey][sName] = { count: 0, events: [], comboCounts: {} };
      }
      const cc = clusterCells[dormIdKey][sName];
      cc.count += 1;
      cc.events.push({ ...ev, comboLabel, dormIdKey });
      cc.comboCounts[comboLabel] = (cc.comboCounts[comboLabel] || 0) + 1;
    });

    // สร้างแกน X ของกราฟแท่งซ้อนตามความยาวช่วงเวลา เพื่อไม่ให้แท่งเบียดหรือเลขชนกัน
    const barBuckets = [];
    if (bucketGranularity === 'day') {
      for (let i = 0; i <= dateSpan; i++) {
        const d = addDaysISO(start, i);
        const [, mm, dd] = d.split('-').map(Number);
        barBuckets.push({
          key: d,
          label: `${dd}/${mm}`,
          title: formatThaiDate(d),
          bySeries: epiByDateSeries[d] || {}
        });
      }
    } else if (bucketGranularity === 'week') {
      let cur = start;
      while (cur <= end) {
        const wEnd = addDaysISO(cur, 6) <= end ? addDaysISO(cur, 6) : end;
        const [, sm, sd] = cur.split('-').map(Number);
        const bySeries = {};
        let d = cur;
        while (d <= wEnd) {
          const dayMap = epiByDateSeries[d];
          if (dayMap) {
            Object.entries(dayMap).forEach(([sn, cnt]) => { bySeries[sn] = (bySeries[sn] || 0) + cnt; });
          }
          d = addDaysISO(d, 1);
        }
        barBuckets.push({
          key: cur,
          label: `${sd}/${sm}`,
          title: `สัปดาห์ ${formatCompactThaiRange(cur, wEnd)}`,
          bySeries
        });
        cur = addDaysISO(cur, 7);
      }
    } else {
      const [sy, sm] = start.slice(0, 7).split('-').map(Number);
      const [ey, em] = end.slice(0, 7).split('-').map(Number);
      let cy = sy, cm = sm;
      let guard = 0;
      while ((cy < ey || (cy === ey && cm <= em)) && guard < 36) {
        const ym = `${cy}-${String(cm).padStart(2, '0')}`;
        const bySeries = {};
        Object.entries(epiByDateSeries).forEach(([dIso, dayMap]) => {
          if (dIso.slice(0, 7) !== ym) return;
          Object.entries(dayMap).forEach(([sn, cnt]) => { bySeries[sn] = (bySeries[sn] || 0) + cnt; });
        });
        barBuckets.push({
          key: ym,
          label: `${THAI_MONTHS_SHORT[cm - 1]} ${String(cy + 543).slice(-2)}`,
          title: `เดือน${THAI_MONTHS_FULL[cm - 1]} ${cy + 543}`,
          bySeries
        });
        cm++;
        if (cm > 12) { cm = 1; cy++; }
        guard++;
      }
    }

    const epiSeriesOrder = Object.entries(epiSeriesCounts)
      .sort((a, b) => {
        if (a[0] === 'โรคพบร่วม') return 1;
        if (b[0] === 'โรคพบร่วม') return -1;
        return b[1] - a[1];
      })
      .map(([name, total], idx) => ({
        name,
        shortLabel: getShortDiseaseColLabel(name),
        total,
        color: getEpiDiseaseColor(name, idx),
        data: barBuckets.map(bk => bk.bySeries[name] || 0)
      }));

    // หาช่วงเดือนทั้งหมดใน period สำหรับตัวเลื่อนเดือนในโหมดปฏิทิน
    const periodMonths = [];
    {
      const [sy, sm] = start.slice(0, 7).split('-').map(Number);
      const [ey, em] = end.slice(0, 7).split('-').map(Number);
      let cy = sy, cm = sm, guard = 0;
      while ((cy < ey || (cy === ey && cm <= em)) && guard < 36) {
        periodMonths.push(`${cy}-${String(cm).padStart(2, '0')}`);
        cm++;
        if (cm > 12) { cm = 1; cy++; }
        guard++;
      }
    }
    let peakMonthKey = periodMonths[periodMonths.length - 1] || end.slice(0, 7);
    let bestMonthCnt = -1;
    periodMonths.forEach(ym => {
      const cnt = monthTotals[ym] || 0;
      if (cnt > bestMonthCnt) { bestMonthCnt = cnt; peakMonthKey = ym; }
    });

    // ข้อมูลตารางคลัสเตอร์ (7 แถวหอนอน × โรคทั้งหมด)
    let clusterMaxCell = 0;
    const clusterRows = fixedDormMeta.map(dm => {
      const cells = {};
      let rowTotal = 0;
      epiSeriesOrder.forEach(s => {
        const cObj = clusterCells[dm.id]?.[s.name] || { count: 0, events: [], comboCounts: {} };
        cells[s.name] = {
          count: cObj.count,
          events: cObj.events.sort((a, b) => b.date.localeCompare(a.date)),
          comboSummary: Object.entries(cObj.comboCounts).sort((a, b) => b[1] - a[1])
        };
        rowTotal += cObj.count;
        if (cObj.count > clusterMaxCell) clusterMaxCell = cObj.count;
      });
      return { ...dm, cells, total: rowTotal };
    });

    // คำนวณแนวโน้ม 3 วันล่าสุด (แสดงเฉพาะช่วงระยะสั้น เช่น 7 วัน / 14 วัน / เดือนปัจจุบัน)
    const today = todayISO();
    const isShortCurrentWindow = dateSpan <= 31 && end >= addDaysISO(today, -3) && start <= today;
    const refEnd = (end > today && start <= today) ? today : end;
    let last3 = 0;
    let prev3 = 0;
    for (let i = 0; i < 3; i++) {
      last3 += (epiDailyTotals[addDaysISO(refEnd, -i)] || 0);
      prev3 += (epiDailyTotals[addDaysISO(refEnd, -(i + 3))] || 0);
    }

    let trend;
    if (totalEventsCount === 0) {
      trend = { label: 'ยังไม่พบเชื้อ', tone: 'neutral', last3: 0, prev3: 0, detail: 'ไม่พบผู้ป่วยในช่วงเวลาที่เลือก', show: isShortCurrentWindow };
    } else if (prev3 === 0 && last3 > 0) {
      trend = { label: 'เริ่มพบเชื้อใหม่', tone: 'warn', last3, prev3, detail: `3 วันล่าสุด ${last3} ราย เทียบ 3 วันก่อนหน้า 0 ราย`, show: isShortCurrentWindow };
    } else if (last3 === 0 && prev3 > 0) {
      trend = { label: 'กำลังชะลอตัว', tone: 'good', last3, prev3, detail: `3 วันล่าสุด 0 ราย เทียบ 3 วันก่อนหน้า ${prev3} ราย`, show: isShortCurrentWindow };
    } else if (last3 === 0 && prev3 === 0) {
      trend = { label: 'ไม่พบรายใหม่ล่าสุด', tone: 'good', last3, prev3, detail: '3 วันล่าสุด 0 ราย (6 วันล่าสุดไม่พบรายใหม่)', show: isShortCurrentWindow };
    } else if (last3 > prev3 * 1.2) {
      trend = { label: 'แนวโน้มเพิ่มขึ้น', tone: 'alert', last3, prev3, detail: `3 วันล่าสุด ${last3} ราย เทียบ 3 วันก่อนหน้า ${prev3} ราย`, show: isShortCurrentWindow };
    } else if (last3 < prev3 * 0.8) {
      trend = { label: 'กำลังชะลอตัว', tone: 'good', last3, prev3, detail: `3 วันล่าสุด ${last3} ราย เทียบ 3 วันก่อนหน้า ${prev3} ราย`, show: isShortCurrentWindow };
    } else {
      trend = { label: 'ทรงตัว', tone: 'neutral', last3, prev3, detail: `3 วันล่าสุด ${last3} ราย เทียบ 3 วันก่อนหน้า ${prev3} ราย`, show: isShortCurrentWindow };
    }

    return {
      start,
      end,
      dateSpan,
      filtered,
      uniqueStudentsCount: uniqueStudents.size,
      totalEventsCount,
      singleEventsCount: totalEventsCount - coInfectionCount,
      comboEventsCount: coInfectionCount,
      totalDiseaseHits,
      coInfectionCount,
      singleGroups,
      comboGroups,
      combinedGroups,
      diseaseList: combinedGroups,
      individualHits: Object.entries(individualHits).sort((a, b) => b[1] - a[1]),
      dormStatusGrid,
      byDorm: Object.entries(byDorm).sort((a, b) => b[1] - a[1]),
      byClass: Object.entries(byClass).sort((a, b) => b[1] - a[1]),
      epiCurve: {
        granularity: bucketGranularity,
        granularityLabel: bucketGranularity === 'day' ? 'รายวัน' : bucketGranularity === 'week' ? 'รายสัปดาห์' : 'รายเดือน',
        buckets: barBuckets,
        labels: barBuckets.map(bk => bk.label),
        titles: barBuckets.map(bk => bk.title),
        series: epiSeriesOrder,
        totals: barBuckets.map(bk => Object.values(bk.bySeries).reduce((a, v) => a + v, 0)),
        dailyBySeries: epiByDateSeries,
        periodMonths,
        peakMonthKey,
        trend
      },
      cluster: {
        columns: epiSeriesOrder,
        rows: clusterRows,
        maxCell: clusterMaxCell,
        hotspotThreshold: clusterMaxCell >= 5 ? 5 : Math.max(2, Math.ceil(clusterMaxCell * 0.6))
      }
    };
  },

  togglePathogenExpand(key) {
    if (!key) return;
    this.pathogenExpandedDisease[key] = !this.pathogenExpandedDisease[key];
    this.app.render();
  },

  setPathogenEpiMode(mode) {
    if (!['bar', 'calendar', 'cluster'].includes(mode)) return;
    this.pathogenEpiMode = mode;
    if (mode !== 'calendar') this.pathogenCalSelectedDay = null;
    if (mode !== 'cluster') this.pathogenClusterSelected = null;
    this.refreshOutbreakStatusSection();
  },

  togglePathogenEpiFilter(seriesName) {
    this.pathogenEpiFilter = this.pathogenEpiFilter === seriesName ? 'all' : seriesName;
    this.refreshOutbreakStatusSection();
  },

  stepPathogenCalMonth(delta) {
    const an = this.computeFilteredPathogenAnalytics();
    const months = an.epiCurve.periodMonths || [];
    if (!months.length) return;
    const curYm = months.includes(this.pathogenCalMonthKey) ? this.pathogenCalMonthKey : an.epiCurve.peakMonthKey;
    const idx = months.indexOf(curYm);
    const nextIdx = Math.max(0, Math.min(months.length - 1, idx + delta));
    this.pathogenCalMonthKey = months[nextIdx];
    this.pathogenCalSelectedDay = null;
    this.refreshOutbreakStatusSection();
  },

  selectPathogenCalDay(dayNum) {
    this.pathogenCalSelectedDay = this.pathogenCalSelectedDay === dayNum ? null : dayNum;
    this.refreshOutbreakStatusSection();
  },

  togglePathogenClusterHotspot() {
    this.pathogenClusterHotspotOnly = !this.pathogenClusterHotspotOnly;
    this.refreshOutbreakStatusSection();
  },

  selectPathogenClusterCell(dormId, seriesName) {
    if (!dormId || !seriesName) {
      this.pathogenClusterSelected = null;
    } else if (this.pathogenClusterSelected?.dormId === dormId && this.pathogenClusterSelected?.seriesName === seriesName) {
      this.pathogenClusterSelected = null;
    } else {
      this.pathogenClusterSelected = { dormId, seriesName };
    }
    this.refreshOutbreakStatusSection();
  },

  refreshOutbreakStatusSection() {
    const sec = document.getElementById('nurseOutbreakStatusSection');
    if (!sec) {
      this.app.render();
      return;
    }
    const an = this.computeFilteredPathogenAnalytics();
    sec.innerHTML = this.renderOutbreakStatusSectionHTML(an);
    if (window.lucide) lucide.createIcons();
    if (this.pathogenEpiMode === 'bar' && an.totalEventsCount > 0) {
      setTimeout(() => this.renderPathogenEpiChart(an), 20);
    } else if (this.epiChart) {
      try { this.epiChart.destroy(); } catch (_) {}
      this.epiChart = null;
    }
  },

  selectPathogenDormDetail(dormId) {
    this.pathogenSelectedDormDetail = this.pathogenSelectedDormDetail === dormId ? '' : dormId;
    this.app.render();
  },

  renderOutbreakLegendPillsHTML(seriesList) {
    const filterKey = this.pathogenEpiFilter || 'all';
    return `
      <div class="flex flex-wrap items-center justify-center gap-1.5 pt-1">
        ${seriesList.map(s => {
          const isSelected = filterKey === s.name;
          const isDimmed = filterKey !== 'all' && !isSelected;
          return `
            <button type="button" data-epi-legend-btn="${esc(s.name)}" onclick="window.ROLE_NURSE.togglePathogenEpiFilter(this.dataset.epiLegendBtn)"
              class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold transition tnums ${isSelected ? 'ring-1 ring-[#203A3C]' : ''}"
              style="background:${isSelected ? hexToRgba(s.color, 0.14) : '#F4F8FB'};color:#203A3C;opacity:${isDimmed ? '0.38' : '1'};">
              <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${s.color};"></span>
              <span>${esc(s.name)}</span>
              <span class="text-muted">${s.total}</span>
            </button>
          `;
        }).join('')}
        ${filterKey !== 'all' ? `
          <button type="button" onclick="window.ROLE_NURSE.togglePathogenEpiFilter('all')" class="px-2 py-1 rounded-full text-[10.5px] font-bold text-[#3F8897]">ดูทั้งหมด</button>
        ` : ''}
      </div>
    `;
  },

  renderOutbreakCalendarHTML(an) {
    const epi = an.epiCurve;
    const months = epi.periodMonths || [];
    const activeYm = months.includes(this.pathogenCalMonthKey) ? this.pathogenCalMonthKey : (epi.peakMonthKey || an.end.slice(0, 7));
    this.pathogenCalMonthKey = activeYm;
    const mIdxInPeriod = months.indexOf(activeYm);

    const [yy, mm] = activeYm.split('-').map(Number);
    const daysInMonth = new Date(yy, mm, 0).getDate();
    const firstWeekday = new Date(yy, mm - 1, 1).getDay();

    const filterKey = this.pathogenEpiFilter || 'all';
    const filterSeries = epi.series.find(s => s.name === filterKey);
    const isSingleDisease = filterKey !== 'all' && Boolean(filterSeries);
    const customHex = isSingleDisease ? filterSeries.color : '';

    const dayInfoList = [];
    let maxVal = 0;
    let monthTotal = 0;
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${activeYm}-${String(d).padStart(2, '0')}`;
      const dayMap = epi.dailyBySeries[iso] || {};
      const breakdown = epi.series
        .map(s => ({ name: s.name, shortLabel: s.shortLabel, color: s.color, count: dayMap[s.name] || 0 }))
        .filter(x => x.count > 0)
        .sort((a, b) => b.count - a.count);
      const val = isSingleDisease
        ? (dayMap[filterKey] || 0)
        : breakdown.reduce((acc, x) => acc + x.count, 0);
      if (val > maxVal) maxVal = val;
      monthTotal += val;
      dayInfoList.push({ day: d, iso, total: val, breakdown });
    }

    const selDayObj = this.pathogenCalSelectedDay ? dayInfoList[this.pathogenCalSelectedDay - 1] : null;
    const cellHeightCls = isSingleDisease ? 'h-[54px]' : 'h-[62px]';
    const emptyCells = Array.from({ length: firstWeekday }, () => `<div class="${cellHeightCls} rounded-xl bg-transparent"></div>`).join('');

    const dayCells = dayInfoList.map(info => {
      const st = getWaterlilyHeatStyle(info.total, maxVal, customHex);
      const isSel = this.pathogenCalSelectedDay === info.day;
      let segments = [];
      if (info.total > 0 && !isSingleDisease) {
        if (info.breakdown.length > 4) {
          const top3 = info.breakdown.slice(0, 3);
          const restCnt = info.breakdown.slice(3).reduce((acc, x) => acc + x.count, 0);
          segments = [...top3.map(x => ({ color: x.color, count: x.count })), { color: '#94A3B8', count: restCnt }];
        } else {
          segments = info.breakdown.map(x => ({ color: x.color, count: x.count }));
        }
      }
      return `
        <button type="button" ${info.total > 0 ? `onclick="window.ROLE_NURSE.selectPathogenCalDay(${info.day})"` : 'disabled'}
          class="${cellHeightCls} rounded-xl px-1.5 py-1 flex flex-col justify-between transition text-left relative ${info.total > 0 ? 'cursor-pointer active:scale-95' : 'cursor-default'} ${isSel ? 'ring-2 ring-[#203A3C] ring-offset-1' : ''}"
          style="background:${st.bg};">
          <span class="text-[9.5px] font-medium leading-none tnums" style="color:${st.fg};opacity:${info.total > 0 ? '0.72' : '0.55'};">${info.day}</span>
          <div class="flex-1 flex items-center justify-center leading-none">
            ${info.total > 0 ? `<span class="text-[15px] font-extrabold leading-none tnums" style="color:${st.totFg};">${info.total}</span>` : ''}
          </div>
          ${!isSingleDisease ? (
            segments.length ? `
              <div class="w-full h-1.5 rounded-full overflow-hidden flex bg-white/95" style="border:1px solid rgba(255,255,255,0.92);">
                ${segments.map((sg, sIdx) => {
                  const w = Math.max(8, (sg.count / info.total) * 100);
                  return `<div style="width:${w.toFixed(1)}%;background:${sg.color};${sIdx > 0 ? 'border-left:1px solid rgba(255,255,255,0.9);' : ''}"></div>`;
                }).join('')}
              </div>
            ` : '<div class="h-1.5"></div>'
          ) : ''}
        </button>
      `;
    }).join('');

    const legendSwatches = isSingleDisease
      ? [0.16, 0.38, 0.68, 0.94].map(op => `<span class="w-3 h-3 rounded-sm" style="background:${hexToRgba(customHex, op)};"></span>`).join('')
      : WATERLILY_HEAT_LEVELS.map(lv => `<span class="w-3 h-3 rounded-sm" style="background:${lv.bg};"></span>`).join('');

    return `
      <div class="space-y-2.5">
        <div class="flex items-center justify-between gap-2 bg-[#F2F7FD] rounded-xl px-2.5 py-1.5">
          <button type="button" ${mIdxInPeriod <= 0 ? 'disabled' : ''} onclick="window.ROLE_NURSE.stepPathogenCalMonth(-1)" class="w-7 h-7 rounded-lg bg-white text-ink font-bold flex items-center justify-center disabled:opacity-35">‹</button>
          <div class="text-center">
            <span class="font-bold text-xs text-ink">${THAI_MONTHS_FULL[mm - 1]} ${yy + 543}</span>
            <span class="text-[10.5px] text-muted ml-1.5 tnums">(${monthTotal} ราย)</span>
          </div>
          <button type="button" ${mIdxInPeriod >= months.length - 1 ? 'disabled' : ''} onclick="window.ROLE_NURSE.stepPathogenCalMonth(1)" class="w-7 h-7 rounded-lg bg-white text-ink font-bold flex items-center justify-center disabled:opacity-35">›</button>
        </div>

        <div class="grid grid-cols-7 gap-1 text-center text-[10px] font-bold text-muted">
          ${THAI_WEEKDAYS_SHORT.map(wd => `<div>${wd}</div>`).join('')}
        </div>
        <div class="grid grid-cols-7 gap-1">${emptyCells}${dayCells}</div>

        <div class="flex items-center justify-between gap-2 text-[10px] text-muted pt-0.5">
          <span>เลขมุมซ้าย = วันที่ · เลขกลาง = จำนวนราย</span>
          <div class="flex items-center gap-1 shrink-0">
            <span>น้อย</span>${legendSwatches}<span>มาก</span>
          </div>
        </div>

        ${selDayObj && selDayObj.total > 0 ? `
          <div class="pt-2.5 border-t border-line/60 space-y-1.5">
            <div class="flex items-center justify-between gap-2">
              <p class="font-bold text-xs text-ink tnums">วันที่ ${selDayObj.day} ${THAI_MONTHS_SHORT[mm - 1]} ${yy + 543} · รวม ${selDayObj.total} ราย</p>
              <button type="button" onclick="window.ROLE_NURSE.selectPathogenCalDay(null)" class="text-[11px] text-muted">ปิด</button>
            </div>
            <div class="flex flex-wrap gap-x-3 gap-y-1 text-[11.5px] tnums">
              ${selDayObj.breakdown.map(b => `
                <span class="inline-flex items-center gap-1.5">
                  <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${b.color};"></span>
                  <span class="font-semibold text-ink">${esc(b.name)}</span>
                  <span class="text-muted">${b.count} ราย</span>
                </span>
              `).join('')}
            </div>
          </div>
        ` : ''}

        ${this.renderOutbreakLegendPillsHTML(epi.series)}
      </div>
    `;
  },

  renderOutbreakClusterHTML(an) {
    const cl = an.cluster;
    const cols = cl.columns || [];
    const rows = cl.rows || [];
    const maxCell = cl.maxCell || 0;
    const hotTh = cl.hotspotThreshold || 2;
    const sel = this.pathogenClusterSelected;

    let selDetail = null;
    if (sel) {
      const rObj = rows.find(r => r.id === sel.dormId);
      const cObj = cols.find(c => c.name === sel.seriesName);
      const cell = rObj?.cells?.[sel.seriesName];
      if (rObj && cObj && cell && cell.count > 0) {
        selDetail = { row: rObj, col: cObj, cell };
      }
    }

    return `
      <div class="space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <span class="text-[10.5px] text-muted">แตะช่องตัวเลขเพื่อดูรายชื่อในหอนอน</span>
          <label class="inline-flex items-center gap-1.5 cursor-pointer select-none shrink-0">
            <span class="text-[11px] font-semibold text-muted tnums">เน้นจุดกระจุก (≥${hotTh})</span>
            <button type="button" role="switch" aria-checked="${this.pathogenClusterHotspotOnly ? 'true' : 'false'}" onclick="window.ROLE_NURSE.togglePathogenClusterHotspot()"
              class="w-9 h-5 rounded-full p-0.5 transition flex items-center ${this.pathogenClusterHotspotOnly ? 'bg-[#203A3C] justify-end' : 'bg-[#CBD5E1] justify-start'}">
              <span class="w-4 h-4 rounded-full bg-white shadow-sm block"></span>
            </button>
          </label>
        </div>

        <div class="overflow-x-auto pb-1" style="scrollbar-width:thin;" onwheel="if(Math.abs(event.deltaY)>Math.abs(event.deltaX)){this.scrollLeft+=event.deltaY;event.preventDefault();}">
          <table class="border-separate border-spacing-1 text-[11px] tnums min-w-full">
            <thead>
              <tr>
                <th class="sticky left-0 z-10 bg-white pr-2 py-1 text-left font-bold text-muted whitespace-nowrap">หอนอน</th>
                ${cols.map(c => `
                  <th class="px-1 py-1 text-center font-bold text-ink min-w-[44px] whitespace-nowrap" title="${esc(c.name)}">
                    <span class="inline-flex items-center justify-center gap-1">
                      <span class="w-2 h-2 rounded-full shrink-0" style="background:${c.color};"></span>
                      <span>${esc(c.shortLabel)}</span>
                    </span>
                  </th>
                `).join('')}
                <th class="pl-2 py-1 text-right font-bold text-ink whitespace-nowrap">รวม</th>
              </tr>
            </thead>
            <tbody>
              ${rows.map(r => `
                <tr>
                  <td class="sticky left-0 z-10 bg-white pr-2 py-1 font-semibold text-ink whitespace-nowrap">
                    <span class="inline-flex items-center gap-1.5">
                      <span class="w-2 h-2 rounded-full shrink-0" style="background:${r.main};"></span>
                      <span>${esc(r.short)}</span>
                    </span>
                  </td>
                  ${cols.map(c => {
                    const cell = r.cells[c.name] || { count: 0 };
                    const val = cell.count || 0;
                    if (!val) {
                      return `<td class="h-8 rounded-lg text-center bg-[#F4F8FB] text-muted/35">·</td>`;
                    }
                    const st = getWaterlilyHeatStyle(val, maxCell);
                    const isSel = sel && sel.dormId === r.id && sel.seriesName === c.name;
                    const isHot = val >= hotTh;
                    const dimCls = (this.pathogenClusterHotspotOnly && !isHot) ? 'opacity-25' : '';
                    const ringStyle = isSel
                      ? 'box-shadow:inset 0 0 0 2px #203A3C;'
                      : (this.pathogenClusterHotspotOnly && isHot)
                        ? 'box-shadow:inset 0 0 0 1.5px #E11D48;'
                        : '';
                    return `
                      <td class="p-0">
                        <button type="button" data-cl-dorm="${esc(r.id)}" data-cl-dis="${esc(c.name)}"
                          onclick="window.ROLE_NURSE.selectPathogenClusterCell(this.dataset.clDorm, this.dataset.clDis)"
                          class="w-full h-8 rounded-lg font-extrabold text-[12px] flex items-center justify-center transition active:scale-95 ${dimCls}"
                          style="background:${st.bg};color:${st.fg};${ringStyle}">
                          ${val}
                        </button>
                      </td>
                    `;
                  }).join('')}
                  <td class="pl-2 py-1 text-right font-extrabold text-ink">${r.total}</td>
                </tr>
              `).join('')}
              <tr>
                <td class="sticky left-0 z-10 bg-white pr-2 pt-1.5 font-bold text-ink border-t border-line/60 whitespace-nowrap">รวมโรค</td>
                ${cols.map(c => `<td class="pt-1.5 text-center font-bold text-ink border-t border-line/60">${c.total}</td>`).join('')}
                <td class="pl-2 pt-1.5 text-right font-extrabold text-[#203A3C] border-t border-line/60">${an.totalEventsCount}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="flex items-center justify-between gap-2 text-[10px] text-muted pt-0.5">
          <span>เลื่อนซ้าย–ขวาดูครบทุกโรค</span>
          <div class="flex items-center gap-1 shrink-0">
            <span>น้อย</span>
            ${WATERLILY_HEAT_LEVELS.map(lv => `<span class="w-3 h-3 rounded-sm" style="background:${lv.bg};"></span>`).join('')}
            <span>มาก</span>
          </div>
        </div>

        ${selDetail ? `
          <div class="p-3 rounded-2xl bg-[#F2F7FD] border border-line/70 space-y-2">
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <p class="font-bold text-xs text-ink flex items-center gap-1.5 flex-wrap">
                  <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${selDetail.row.main};"></span>
                  <span>${selDetail.row.id === 'day' ? 'นักเรียนไป-กลับ' : `หอ${esc(selDetail.row.full)}`} × ${esc(selDetail.col.name)}</span>
                </p>
                <p class="text-[11px] text-muted mt-0.5 tnums">
                  พบ <b class="text-ink">${selDetail.cell.count} ราย</b> (คิดเป็น ${Math.round((selDetail.cell.count / Math.max(1, selDetail.col.total)) * 100)}% ของยอด ${esc(selDetail.col.shortLabel)} ทั้งหมด)
                </p>
              </div>
              <button type="button" onclick="window.ROLE_NURSE.selectPathogenClusterCell('','')" class="text-[11px] text-muted shrink-0">ปิด</button>
            </div>

            ${selDetail.col.name === 'โรคพบร่วม' && selDetail.cell.comboSummary.length ? `
              <div class="flex flex-wrap gap-1 pt-0.5">
                ${selDetail.cell.comboSummary.map(([lbl, cnt]) => `<span class="px-2 py-0.5 rounded-lg bg-white text-[10.5px] font-semibold text-[#5B21B6] tnums">${esc(lbl)} (${cnt})</span>`).join('')}
              </div>
            ` : ''}

            <div class="space-y-1 pt-1 border-t border-line/60 max-h-36 overflow-y-auto text-[11px]">
              ${selDetail.cell.events.slice(0, 12).map(ev => `
                <div class="flex items-center justify-between gap-2">
                  <span class="text-ink font-medium truncate">${esc(ev.studentName)}</span>
                  <span class="text-muted shrink-0 tnums">${formatThaiDate(ev.date)}</span>
                </div>
              `).join('')}
              ${selDetail.cell.events.length > 12 ? `<p class="text-[10.5px] text-muted text-center">และอีก ${selDetail.cell.events.length - 12} ราย</p>` : ''}
            </div>
          </div>
        ` : ''}
      </div>
    `;
  },

  renderOutbreakStatusSectionHTML(an) {
    const mode = ['bar', 'calendar', 'cluster'].includes(this.pathogenEpiMode) ? this.pathogenEpiMode : 'bar';
    const trend = an.epiCurve.trend;
    const trendStyle = trend.tone === 'alert'
      ? 'background:#FCEEEF;color:#9A313F;'
      : trend.tone === 'warn'
        ? 'background:#FCF2E8;color:#9A4C0C;'
        : trend.tone === 'good'
          ? 'background:#EAF6F0;color:#1E6144;'
          : 'background:#EBF1F6;color:#475569;';

    return `
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <div class="min-w-0">
          <div class="flex items-center gap-2 flex-wrap">
            <h3 class="plp-t-card text-ink">สถานะการระบาด</h3>
            ${trend.show ? `<button type="button" onclick="window.ROLE_NURSE.pathogenTrendDetailOpen=!window.ROLE_NURSE.pathogenTrendDetailOpen;window.ROLE_NURSE.refreshOutbreakStatusSection();" title="${esc(trend.detail)}" class="px-2 py-0.5 rounded-full text-[10.5px] font-bold tnums transition" style="${trendStyle}">${esc(trend.label)}</button>` : ''}
          </div>
          ${trend.show && this.pathogenTrendDetailOpen ? `<p class="text-[11px] text-muted mt-1 tnums">${esc(trend.detail)}</p>` : ''}
        </div>
        <div class="bg-[#EBF1F6] p-0.5 rounded-xl flex items-center shrink-0">
          ${[['bar','แท่งซ้อน'],['calendar','ปฏิทิน'],['cluster','คลัสเตอร์']].map(([mk, ml]) => `
            <button type="button" data-epi-mode-btn="${mk}" onclick="window.ROLE_NURSE.setPathogenEpiMode('${mk}')" class="px-2.5 py-1 rounded-lg font-bold text-[11px] transition ${mode===mk ? 'bg-white text-ink shadow-sm' : 'text-muted'}">${ml}</button>
          `).join('')}
        </div>
      </div>

      ${an.totalEventsCount <= 0
        ? '<p class="text-center text-muted py-6">ยังไม่มีข้อมูลผู้ป่วยโรคเฝ้าระวังในช่วงเวลาที่เลือก</p>'
        : mode === 'calendar'
          ? this.renderOutbreakCalendarHTML(an)
          : mode === 'cluster'
            ? this.renderOutbreakClusterHTML(an)
            : `
              <div class="flex items-center justify-between gap-2 text-[10.5px] text-muted">
                <div class="flex items-center gap-3">
                  <span class="inline-flex items-center gap-1"><span class="text-[#DC2626] font-bold">▲</span> สูงสุด</span>
                  <span class="inline-flex items-center gap-1"><span class="inline-block w-3 border-t border-dashed border-[#5E7275]"></span> เฉลี่ย</span>
                </div>
                <span class="font-semibold text-ink/75">มุมมอง${esc(an.epiCurve.granularityLabel)}</span>
              </div>
              <div class="relative w-full max-w-full h-52 overflow-hidden"><canvas id="nursePathogenEpiChart"></canvas></div>
              ${this.renderOutbreakLegendPillsHTML(an.epiCurve.series)}
            `
      }
    `;
  },

  renderPathogenEpiChart(an) {
    if (!window.Chart) return;
    if (this.epiChart) {
      try { this.epiChart.destroy(); } catch (_) {}
      this.epiChart = null;
    }
    const ctx = document.getElementById('nursePathogenEpiChart');
    if (!ctx) return;

    const epi = an?.epiCurve;
    if (!epi || !epi.labels.length) return;

    const filterKey = this.pathogenEpiFilter || 'all';
    const activeSeries = filterKey === 'all'
      ? epi.series
      : epi.series.filter(s => s.name === filterKey);
    const seriesToPlot = activeSeries.length ? activeSeries : epi.series;

    const totals = epi.labels.map((_, idx) =>
      seriesToPlot.reduce((acc, s) => acc + (Number(s.data[idx]) || 0), 0)
    );
    const positiveTotals = totals.filter(v => v > 0);
    const meanVal = positiveTotals.length ? (positiveTotals.reduce((a, v) => a + v, 0) / positiveTotals.length) : 0;
    const maxVal = positiveTotals.length ? Math.max(...positiveTotals) : 0;

    const datasets = seriesToPlot.map(s => ({
      label: s.name,
      data: s.data,
      backgroundColor: s.color,
      borderColor: '#FFFFFF',
      borderWidth: 0.8,
      borderRadius: 4,
      maxBarThickness: epi.granularity === 'month' ? 32 : 22
    }));

    const epiOverlayPlugin = {
      id: 'plpEpiTotalsAndMean',
      afterDatasetsDraw(chart) {
        const { ctx: c, chartArea, scales } = chart;
        if (!chartArea || !scales.x || !scales.y) return;

        // เส้นประค่าเฉลี่ย
        if (meanVal > 0 && positiveTotals.length > 1) {
          const yMean = scales.y.getPixelForValue(meanVal);
          if (yMean >= chartArea.top && yMean <= chartArea.bottom) {
            c.save();
            c.beginPath();
            c.setLineDash([4, 4]);
            c.strokeStyle = 'rgba(32, 58, 60, 0.42)';
            c.lineWidth = 1.2;
            c.moveTo(chartArea.left, yMean);
            c.lineTo(chartArea.right, yMean);
            c.stroke();
            c.setLineDash([]);
            const tag = `เฉลี่ย ${meanVal.toFixed(1)}`;
            c.font = '600 9.5px Sarabun, sans-serif';
            const tw = c.measureText(tag).width + 8;
            const tx = chartArea.right - tw - 2;
            const ty = Math.max(chartArea.top + 2, yMean - 15);
            c.fillStyle = 'rgba(255, 255, 255, 0.92)';
            c.fillRect(tx, ty, tw, 13);
            c.fillStyle = '#5E7275';
            c.textAlign = 'left';
            c.textBaseline = 'middle';
            c.fillText(tag, tx + 4, ty + 6.5);
            c.restore();
          }
        }

        // วาดตัวเลขบนยอดแท่งแบบกันชนกัน (เช็กพิกัด X ไม่ให้ซ้อนทับ)
        const n = epi.labels.length;
        const barStepPx = chartArea.width / Math.max(1, n);
        const dense = barStepPx < 22;
        c.save();
        c.textAlign = 'center';
        c.textBaseline = 'bottom';

        let lastDrawnX = -999;
        for (let i = 0; i < n; i++) {
          const sum = totals[i] || 0;
          if (sum <= 0) continue;
          const x = scales.x.getPixelForValue(i);
          const y = scales.y.getPixelForValue(sum);
          const isMax = maxVal > 0 && sum === maxVal;

          if (isMax) {
            c.font = '700 10.5px Sarabun, sans-serif';
            c.fillStyle = '#DC2626';
            c.fillText(`▲${sum}`, x, y - 4);
            lastDrawnX = x;
          } else if (!dense || (sum >= meanVal && (x - lastDrawnX) >= 20)) {
            if ((x - lastDrawnX) < 15) continue;
            c.font = '700 9.5px Sarabun, sans-serif';
            c.fillStyle = '#203A3C';
            c.fillText(String(sum), x, y - 4);
            lastDrawnX = x;
          }
        }
        c.restore();
      }
    };

    this.epiChart = new Chart(ctx, {
      type: 'bar',
      data: { labels: epi.labels, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        layout: { padding: { top: 22, right: 6, left: 0, bottom: 0 } },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#203A3C',
            titleColor: '#FFFFFF',
            bodyColor: '#F1F5F9',
            padding: 10,
            cornerRadius: 12,
            boxWidth: 10,
            boxHeight: 10,
            boxPadding: 4,
            filter: (item) => Number(item.raw) > 0,
            callbacks: {
              title: (items) => {
                if (!items || !items.length) return '';
                const idx = items[0].dataIndex;
                const tot = totals[idx] || 0;
                const tag = (maxVal > 0 && tot === maxVal) ? ' · ▲ สูงสุด' : '';
                return `${epi.titles[idx] || epi.labels[idx]} · รวม ${tot} ราย${tag}`;
              },
              label: (item) => ` ${item.dataset.label}: ${item.raw} ราย`
            }
          }
        },
        scales: {
          x: {
            stacked: true,
            grid: { display: false },
            border: { color: '#E2ECF2' },
            ticks: {
              color: '#5E7275',
              font: { size: 10, family: 'Sarabun, sans-serif' },
              maxRotation: 0,
              autoSkip: true,
              maxTicksLimit: epi.granularity === 'month' ? 12 : 10
            }
          },
          y: {
            stacked: true,
            beginAtZero: true,
            grace: '18%',
            border: { display: false },
            grid: { color: '#E8F0F5', borderDash: [4, 4] },
            ticks: {
              stepSize: 1,
              precision: 0,
              color: '#5E7275',
              font: { size: 10, family: 'Sarabun, sans-serif' }
            }
          }
        }
      },
      plugins: [epiOverlayPlugin]
    });
  },

  renderPathogenComboRowHTML(item, maxGroupCnt) {
    const isOpen = Boolean(this.pathogenExpandedDisease[item.key]);
    const barPct = Math.max(6, Math.round((item.count / Math.max(1, maxGroupCnt)) * 100));
    const barColor = item.isCombo ? '#7A5EC2' : '#3F8897';
    const dormTotal = item.dormBreakdown.reduce((acc, d) => acc + d.count, 0) || 1;

    // จัดกลุ่มรายชื่อตามวันที่พบ (ไทม์ไลน์)
    const byDateMap = [];
    item.events.forEach(ev => {
      let grp = byDateMap.find(x => x.date === ev.date);
      if (!grp) { grp = { date: ev.date, list: [] }; byDateMap.push(grp); }
      grp.list.push(ev);
    });

    return `
      <div class="py-2.5">
        <button type="button" data-combo-key="${esc(item.key)}" onclick="window.ROLE_NURSE.togglePathogenExpand(this.dataset.comboKey)" class="w-full text-left space-y-1.5 group">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-1.5 min-w-0">
              <span class="w-2 h-2 rounded-full shrink-0" style="background:${barColor};"></span>
              <span class="font-bold text-[13px] text-ink truncate">${esc(item.label)}</span>
            </div>
            <div class="flex items-center gap-1.5 shrink-0 tnums">
              <span class="font-bold text-[13px] text-ink">${item.count} คน</span>
              <span class="text-[11px] text-muted">(${item.pct}%)</span>
              <i data-lucide="${isOpen ? 'chevron-up' : 'chevron-down'}" class="w-4 h-4 text-muted"></i>
            </div>
          </div>
          <div class="w-full h-1.5 rounded-full bg-[#EDF3F7] overflow-hidden">
            <div class="h-full rounded-full transition-all" style="width:${barPct}%;background:${barColor};"></div>
          </div>
        </button>

        ${isOpen ? `
          <div class="mt-2.5 pt-2.5 border-t border-line/60 space-y-3 pl-3">
            <!-- แถบสัดส่วนสีหอนอน 1 เส้นยาว -->
            <div class="space-y-1.5">
              <div class="w-full h-2.5 rounded-full overflow-hidden flex bg-[#EDF3F7]">
                ${item.dormBreakdown.map(d => {
                  const w = Math.max(4, (d.count / dormTotal) * 100);
                  return `<div style="width:${w.toFixed(1)}%;background:${d.main};" title="${esc(d.short)}: ${d.count} คน"></div>`;
                }).join('')}
              </div>
              <div class="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted tnums">
                ${item.dormBreakdown.map(d => `
                  <span class="inline-flex items-center gap-1">
                    <span class="w-2 h-2 rounded-full shrink-0" style="background:${d.main};"></span>
                    <span class="text-ink font-medium">${esc(d.short)}</span>
                    <span>(${d.count})</span>
                  </span>
                `).join('')}
              </div>
            </div>

            <!-- ไทม์ไลน์รายวัน -->
            <div class="space-y-2">
              ${byDateMap.map(dg => `
                <div class="flex items-start gap-2.5 text-[11.5px]">
                  <span class="shrink-0 w-16 text-[11px] font-bold text-[#3F8897] tnums pt-0.5">${formatThaiDate(dg.date)}</span>
                  <div class="flex-1 min-w-0 space-y-1 border-l border-line/70 pl-2.5">
                    ${dg.list.map(ev => {
                      const dMeta = ev.dormIdKey && ev.dormIdKey !== 'day' ? getDorm(ev.dormIdKey) : null;
                      const dColor = dMeta ? dMeta.main : DAY_STUDENT_COLOR;
                      const dLabel = dMeta ? dMeta.short : 'ไป-กลับ';
                      return `
                        <div class="flex items-center justify-between gap-2">
                          <span class="text-ink font-medium truncate">${esc(ev.studentName)}</span>
                          <span class="shrink-0 inline-flex items-center gap-1 text-[10.5px] text-muted">
                            <span class="w-1.5 h-1.5 rounded-full" style="background:${dColor};"></span>
                            <span>${esc(dLabel)}</span>
                          </span>
                        </div>
                      `;
                    }).join('')}
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        ` : ''}
      </div>
    `;
  },

  renderPathogenAnalyticsSubTab(root) {
    const an = this.computeFilteredPathogenAnalytics();
    const allEvents = this.getNormalizedPathogenEvents();
    const allDisOpts = [...new Set(allEvents.flatMap(ev => ev.diseases.map(canonicalizeDiseaseName)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th'));
    const allClassOpts = [...new Set(allEvents.map(ev => ev.className).filter(c => c && c !== '-'))].sort((a, b) => a.localeCompare(b, 'th'));

    const activeExtraFilters = [];
    if (this.pathogenStatsDisease !== 'ทั้งหมด') activeExtraFilters.push({ key: 'disease', label: this.pathogenStatsDisease });
    if (this.pathogenStatsDorm !== 'all') {
      activeExtraFilters.push({ key: 'dorm', label: this.pathogenStatsDorm === 'day' ? 'ไป-กลับ' : `หอ${getDorm(this.pathogenStatsDorm).short}` });
    }
    if (this.pathogenStatsClass !== 'all') activeExtraFilters.push({ key: 'class', label: `ห้อง ${this.pathogenStatsClass}` });

    const trend = an.epiCurve.trend;
    const trendStyle = trend.tone === 'alert'
      ? 'background:#FCEEEF;color:#9A313F;'
      : trend.tone === 'warn'
        ? 'background:#FCF2E8;color:#9A4C0C;'
        : trend.tone === 'good'
          ? 'background:#EAF6F0;color:#1E6144;'
          : 'background:#EBF1F6;color:#475569;';

    const dormRow1 = an.dormStatusGrid.slice(0, 4); // ชาย 1-4
    const dormRow2 = an.dormStatusGrid.slice(4, 7); // หญิง 1, หญิง 2, ไป-กลับ
    const selDormObj = this.pathogenSelectedDormDetail
      ? an.dormStatusGrid.find(d => d.id === this.pathogenSelectedDormDetail && d.count > 0)
      : null;

    const visibleClasses = this.pathogenShowAllClasses ? an.byClass : an.byClass.slice(0, 6);
    const hiddenClassCnt = Math.max(0, an.byClass.length - 6);
    const maxClassCnt = Math.max(1, ...(an.byClass.map(x => x[1])));
    const maxGroupCnt = Math.max(1, ...(an.combinedGroups.map(g => g.count)));

    const renderDormCellB = (dm) => {
      const hasCases = dm.count > 0;
      const isSel = this.pathogenSelectedDormDetail === dm.id && hasCases;
      return `
        <button type="button" ${hasCases ? `onclick="window.ROLE_NURSE.selectPathogenDormDetail('${dm.id}')"` : 'disabled'}
          class="relative text-left rounded-2xl px-2.5 py-2.5 transition overflow-hidden ${hasCases ? 'cursor-pointer active:scale-[0.98]' : 'cursor-default'}"
          style="background:${isSel ? dm.soft : hasCases ? '#F8FBFD' : '#F6F9FC'};${isSel ? `box-shadow:inset 0 0 0 1.5px ${dm.main};` : ''}">
          ${hasCases ? `<span class="absolute left-0 top-2 bottom-2 w-1 rounded-r-full" style="background:${dm.main};"></span>` : ''}
          <p class="text-[11px] font-semibold ${hasCases ? 'text-ink pl-1.5' : 'text-muted/70'} truncate">${esc(dm.short)}</p>
          ${hasCases ? `
            <p class="text-lg font-bold leading-tight mt-0.5 pl-1.5 tnums" style="color:${dm.main};">${dm.count}<span class="text-[10px] font-normal text-muted ml-0.5">คน</span></p>
          ` : `
            <p class="text-[11px] text-muted/65 mt-1">ปกติ</p>
          `}
        </button>
      `;
    };

    root.innerHTML = `
      <div class="space-y-4">
        <!-- แผงตัวกรอง 2 แถวถาวร (Dropdown ล้วน + ปุ่มส่งออกรวม 1 ปุ่ม) -->
        ${this._pathogenExportMenuOpen ? `<div onclick="window.ROLE_NURSE.closeExportMenus()" class="fixed inset-0 z-30"></div>` : ''}
        <section class="soft-card p-3 space-y-2 min-w-0 max-w-full relative ${this._pathogenExportMenuOpen ? 'z-40' : ''}">
          <!-- แถว 1: ช่วงเวลา + ตัวเลือกย่อย + ปุ่มส่งออก ▾ -->
          <div class="flex items-center gap-1.5 min-w-0">
            <select onchange="window.ROLE_NURSE.setPathogenStatsPreset(this.value)" class="h-9 bg-[#F2F7FD] rounded-xl px-2 text-[11.5px] font-bold text-ink outline-none shrink-0">
              ${[['7d','7 วัน'],['14d','14 วัน'],['month','รายเดือน'],['term','ภาคเรียน'],['year','ปีการศึกษา'],['custom','กำหนดเอง']].map(([k, lbl]) => `
                <option value="${k}" ${this.pathogenStatsPreset===k?'selected':''}>${lbl}</option>
              `).join('')}
            </select>

            ${this.pathogenStatsPreset === 'month' ? `
              <select onchange="window.ROLE_NURSE.pathogenStatsMonthIdx=Number(this.value);window.ROLE_NURSE.syncPathogenStatsRangeFromPreset();window.APP.render();" class="flex-1 min-w-0 h-9 bg-[#F2F7FD] rounded-xl px-2 font-semibold text-ink outline-none text-[11.5px]">
                ${THAI_MONTHS_FULL.map((mn, idx) => `<option value="${idx}" ${this.pathogenStatsMonthIdx===idx?'selected':''}>${mn}</option>`).join('')}
              </select>
              <input type="number" value="${this.pathogenStatsYearBE}" onchange="window.ROLE_NURSE.pathogenStatsYearBE=Number(this.value)||2569;window.ROLE_NURSE.syncPathogenStatsRangeFromPreset();window.APP.render();" class="w-[58px] shrink-0 h-9 bg-[#F2F7FD] rounded-xl px-1.5 font-semibold text-ink outline-none tnums text-center text-[11.5px]" />
            ` : this.pathogenStatsPreset === 'term' ? `
              <select onchange="window.ROLE_NURSE.pathogenStatsTerm=this.value;window.ROLE_NURSE.syncPathogenStatsRangeFromPreset();window.APP.render();" class="flex-1 min-w-0 h-9 bg-[#F2F7FD] rounded-xl px-2 font-semibold text-ink outline-none text-[11.5px]">
                <option value="1" ${String(this.pathogenStatsTerm)==='1'?'selected':''}>เทอม 1</option>
                <option value="2" ${String(this.pathogenStatsTerm)!=='1'?'selected':''}>เทอม 2</option>
              </select>
              <input type="number" value="${this.pathogenStatsYearBE}" onchange="window.ROLE_NURSE.pathogenStatsYearBE=Number(this.value)||2569;window.ROLE_NURSE.syncPathogenStatsRangeFromPreset();window.APP.render();" class="w-[58px] shrink-0 h-9 bg-[#F2F7FD] rounded-xl px-1.5 font-semibold text-ink outline-none tnums text-center text-[11.5px]" />
            ` : this.pathogenStatsPreset === 'year' ? `
              <input type="number" value="${this.pathogenStatsYearBE}" onchange="window.ROLE_NURSE.pathogenStatsYearBE=Number(this.value)||2569;window.ROLE_NURSE.syncPathogenStatsRangeFromPreset();window.APP.render();" class="flex-1 min-w-0 h-9 bg-[#F2F7FD] rounded-xl px-2.5 font-semibold text-ink outline-none tnums text-center text-[11.5px]" />
            ` : this.pathogenStatsPreset === 'custom' ? `
              <div class="flex-1 min-w-0 grid grid-cols-2 gap-1">
                <button type="button" onclick="window.ROLE_NURSE.pickPathogenStatsDate('start')" class="h-9 px-2 rounded-xl bg-[#F2F7FD] text-[11px] font-semibold text-ink truncate tnums">${formatThaiDate(an.start)}</button>
                <button type="button" onclick="window.ROLE_NURSE.pickPathogenStatsDate('end')" class="h-9 px-2 rounded-xl bg-[#F2F7FD] text-[11px] font-semibold text-ink truncate tnums">${formatThaiDate(an.end)}</button>
              </div>
            ` : `
              <div class="flex-1 min-w-0 h-9 px-2.5 rounded-xl bg-[#F2F7FD] flex items-center text-[11px] font-semibold text-muted truncate tnums">${esc(formatCompactThaiRange(an.start, an.end))}</div>
            `}

            <div class="relative shrink-0">
              <button type="button" onclick="window.ROLE_NURSE.togglePathogenExportMenu()" class="h-9 px-2.5 rounded-xl bg-[#203A3C] text-white font-bold text-[11.5px] inline-flex items-center gap-1 active:scale-95 transition">
                <i data-lucide="share" class="w-3.5 h-3.5"></i>
                <span>ส่งออก</span>
                <i data-lucide="chevron-down" class="w-3 h-3 opacity-80"></i>
              </button>
              ${this._pathogenExportMenuOpen ? `
                <div class="absolute right-0 mt-1.5 w-48 rounded-2xl bg-white border border-line shadow-xl py-1.5 z-40 text-xs">
                  <button type="button" onclick="window.ROLE_NURSE.closeExportMenus();window.ROLE_NURSE.copyPathogenAnalyticsLine();" class="w-full px-3.5 py-2.5 text-left font-semibold text-ink hover:bg-[#F2F7FD] flex items-center gap-2.5">
                    <i data-lucide="copy" class="w-4 h-4 text-[#2B825C] shrink-0"></i><span>คัดลอกข้อความ LINE</span>
                  </button>
                  <button type="button" onclick="window.ROLE_NURSE.closeExportMenus();window.ROLE_NURSE.openPathogenWordSheet();" ${this.exportingWord ? 'disabled' : ''} class="w-full px-3.5 py-2.5 text-left font-semibold text-ink hover:bg-[#F2F7FD] flex items-center gap-2.5">
                    <i data-lucide="file-text" class="w-4 h-4 text-[#2B79AE] shrink-0"></i><span>รายงาน Word (.docx)</span>
                  </button>
                  <button type="button" onclick="window.ROLE_NURSE.closeExportMenus();window.ROLE_NURSE.exportPathogenAnalyticsExcel();" class="w-full px-3.5 py-2.5 text-left font-semibold text-ink hover:bg-[#F2F7FD] flex items-center gap-2.5">
                    <i data-lucide="file-spreadsheet" class="w-4 h-4 text-[#203A3C] shrink-0"></i><span>ไฟล์ Excel (.xlsx)</span>
                  </button>
                  <div class="my-1 border-t border-line/60"></div>
                  <button type="button" onclick="window.ROLE_NURSE.closeExportMenus();window.ROLE_NURSE.syncPathogenPreEntryFromCases();" class="w-full px-3.5 py-2.5 text-left font-semibold text-muted hover:bg-[#F2F7FD] flex items-center gap-2.5">
                    <i data-lucide="refresh-cw" class="w-4 h-4 shrink-0"></i><span>ซิงก์แยกเคสรับเข้าเดิม</span>
                  </button>
                </div>
              ` : ''}
            </div>
          </div>

          <!-- แถว 2: ขอบเขต + โรค + หอนอน + ห้องเรียน (4 Dropdown ครบจบในแถวเดียว) -->
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            <select onchange="window.ROLE_NURSE.pathogenStatsScope=this.value;window.APP.render();" class="w-full min-w-0 h-9 rounded-xl px-2 text-[11.5px] font-bold outline-none border-0 ${this.pathogenStatsScope!=='in_school' ? 'bg-[#E6F1F4] text-[#203A3C]' : 'bg-[#F2F7FD] text-ink'}">
              <option value="in_school" ${this.pathogenStatsScope==='in_school'?'selected':''}>ใน รร.</option>
              <option value="pre_entry" ${this.pathogenStatsScope==='pre_entry'?'selected':''}>รับเข้า รร.</option>
              <option value="all" ${this.pathogenStatsScope==='all'?'selected':''}>ทั้งหมด</option>
            </select>
            <select onchange="window.ROLE_NURSE.pathogenStatsDisease=this.value;window.APP.render();" class="w-full min-w-0 h-9 rounded-xl px-2 text-[11.5px] font-semibold outline-none border-0 ${this.pathogenStatsDisease!=='ทั้งหมด' ? 'bg-[#E6F1F4] text-[#203A3C]' : 'bg-[#F2F7FD] text-ink'}">
              <option value="ทั้งหมด">ทุกโรค</option>
              ${allDisOpts.map(d => `<option value="${esc(d)}" ${this.pathogenStatsDisease===d?'selected':''}>${esc(d)}</option>`).join('')}
            </select>
            <select onchange="window.ROLE_NURSE.pathogenStatsDorm=this.value;window.APP.render();" class="w-full min-w-0 h-9 rounded-xl px-2 text-[11.5px] font-semibold outline-none border-0 ${this.pathogenStatsDorm!=='all' ? 'bg-[#E6F1F4] text-[#203A3C]' : 'bg-[#F2F7FD] text-ink'}">
              <option value="all">ทุกหอ</option>
              ${DORMS.map(dm => `<option value="${dm.id}" ${this.pathogenStatsDorm===dm.id?'selected':''}>หอ${dm.short}</option>`).join('')}
              <option value="day" ${this.pathogenStatsDorm==='day'?'selected':''}>ไป-กลับ</option>
            </select>
            <select onchange="window.ROLE_NURSE.pathogenStatsClass=this.value;window.APP.render();" class="w-full min-w-0 h-9 rounded-xl px-2 text-[11.5px] font-semibold outline-none border-0 ${this.pathogenStatsClass!=='all' ? 'bg-[#E6F1F4] text-[#203A3C]' : 'bg-[#F2F7FD] text-ink'}">
              <option value="all">ทุกห้อง</option>
              ${allClassOpts.map(cl => `<option value="${esc(cl)}" ${this.pathogenStatsClass===cl?'selected':''}>${esc(cl)}</option>`).join('')}
            </select>
          </div>
        </section>

        ${this.pathogenStatsScope === 'pre_entry' && an.totalEventsCount === 0 ? `
          <div class="soft-card p-3.5 bg-amber-50/85 border border-amber-200/80 space-y-2 text-[11.5px] text-amber-950">
            <p class="leading-snug"><b>หน้าเฝ้าระวังแสดงเฉพาะเคสที่พบเชื้อ/เป็นโรคติดต่อ</b> หากต้องการดูยอดตรวจ ATK รับเข้าทั้งหมด (รวมผลลบ) ให้ดูที่แท็บ <b>สถิติ → รับเข้า รร.</b> หรือกดซิงก์เคสพบเชื้อรับเข้าเดิมด้านล่างค่ะ</p>
            <div class="flex flex-wrap gap-1.5">
              <button type="button" onclick="window.ROLE_NURSE.syncPathogenPreEntryFromCases()" class="h-8 px-3 rounded-xl bg-[#203A3C] text-white font-bold text-[11px] active:scale-95 transition">ซิงก์แยกเคสพบเชื้อรับเข้าเดิม</button>
              <button type="button" onclick="window.ROLE_NURSE.goToStatsEntryAtkTab()" class="h-8 px-3 rounded-xl bg-white text-ink font-bold text-[11px] border border-amber-300/80 active:scale-95 transition">เปิดแท็บ สถิติ → รับเข้า รร.</button>
            </div>
          </div>
        ` : ''}

        <!-- การ์ด KPI 3 ช่อง (ยอดโรคเดี่ยว + โรคพบร่วม = ผู้ป่วยจริง 100%) -->
        <div class="grid grid-cols-3 gap-2.5 text-center tnums">
          <div class="soft-card py-3.5 px-2">
            <p class="font-bold text-2xl text-[#203A3C] leading-none">${an.totalEventsCount}</p>
            <p class="text-[11px] text-muted mt-1.5">ผู้ป่วยรวม (ราย)</p>
          </div>
          <div class="soft-card py-3.5 px-2">
            <p class="font-bold text-2xl text-[#3F8897] leading-none">${an.singleEventsCount}</p>
            <p class="text-[11px] text-muted mt-1.5">โรคพบเดี่ยว</p>
          </div>
          <div class="soft-card py-3.5 px-2">
            <p class="font-bold text-2xl text-[#7A5EC2] leading-none">${an.comboEventsCount}</p>
            <p class="text-[11px] text-muted mt-1.5">โรคพบร่วม</p>
          </div>
        </div>

        <!-- สถานะการระบาด (3 โหมด: แท่งซ้อน / ปฏิทิน / ตารางคลัสเตอร์ หอนอน×โรค) -->
        <section id="nurseOutbreakStatusSection" class="soft-card p-4 space-y-3">
          ${this.renderOutbreakStatusSectionHTML(an)}
        </section>

        <!-- แยกตามหอนอน / ไป-กลับ (แบบ B: การ์ดสถานะ 7 ช่องตำแหน่งคงที่) -->
        <section class="soft-card p-4 space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <h3 class="plp-t-card text-ink">แยกตามหอนอน / ไป-กลับ</h3>
            <span class="text-[11px] text-muted tnums">พบเชื้อ ${an.dormStatusGrid.filter(d => d.count > 0).length}/7 กลุ่ม</span>
          </div>
          <div class="grid grid-cols-4 gap-2">
            ${dormRow1.map(renderDormCellB).join('')}
          </div>
          <div class="grid grid-cols-3 gap-2">
            ${dormRow2.map(renderDormCellB).join('')}
          </div>
          ${selDormObj ? `
            <div class="pt-2.5 mt-1 border-t border-line/60 space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <p class="font-bold text-xs text-ink flex items-center gap-1.5">
                  <span class="w-2 h-2 rounded-full" style="background:${selDormObj.main};"></span>
                  <span>${selDormObj.id === 'day' ? 'นักเรียนไป-กลับ' : `หอ${esc(selDormObj.full)}`} (${selDormObj.count} ราย)</span>
                </p>
                <button type="button" onclick="window.ROLE_NURSE.selectPathogenDormDetail('')" class="text-[11px] text-muted">ปิด</button>
              </div>
              <div class="space-y-1 text-[11.5px] tnums">
                ${selDormObj.comboSummary.map(([lbl, cnt]) => `
                  <div class="flex items-center justify-between gap-2 py-0.5">
                    <span class="text-ink">${esc(lbl)}</span>
                    <b class="text-ink">${cnt} คน</b>
                  </div>
                `).join('')}
              </div>
            </div>
          ` : ''}
        </section>

        <!-- แยกตามห้องเรียน (แถบแนวนอน + ไฮไลต์ห้องพบหลายราย) -->
        <section class="soft-card p-4 space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <h3 class="plp-t-card text-ink">แยกตามห้องเรียน</h3>
            <span class="text-[11px] text-muted tnums">${an.byClass.length} ห้อง</span>
          </div>
          ${an.byClass.length ? `
            <div class="divide-y divide-line/50">
              ${visibleClasses.map(([clsName, cnt]) => {
                const isCluster = cnt >= 2;
                const wPct = Math.max(8, Math.round((cnt / maxClassCnt) * 100));
                return `
                  <div class="py-2 space-y-1">
                    <div class="flex items-center justify-between gap-2">
                      <div class="flex items-center gap-1.5 min-w-0">
                        <span class="font-semibold text-[12.5px] text-ink truncate">ห้อง ${esc(clsName)}</span>
                        ${isCluster ? '<span class="shrink-0 px-1.5 py-0.5 rounded-md bg-[#FCF2E8] text-[#B35C16] font-bold text-[10px]">พบหลายราย</span>' : ''}
                      </div>
                      <span class="shrink-0 font-bold text-[12.5px] tnums ${isCluster ? 'text-[#B35C16]' : 'text-ink'}">${cnt} คน</span>
                    </div>
                    <div class="w-full h-1.5 rounded-full bg-[#EDF3F7] overflow-hidden">
                      <div class="h-full rounded-full" style="width:${wPct}%;background:${isCluster ? '#B35C16' : '#3F8897'};"></div>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
            ${hiddenClassCnt > 0 ? `
              <button type="button" onclick="window.ROLE_NURSE.pathogenShowAllClasses=!window.ROLE_NURSE.pathogenShowAllClasses;window.APP.render();" class="w-full pt-1 text-center text-[11.5px] font-bold text-[#3F8897]">
                ${this.pathogenShowAllClasses ? 'ย่อรายการห้องเรียน' : `ดูอีก ${hiddenClassCnt} ห้อง`}
              </button>
            ` : ''}
          ` : '<p class="text-center text-muted py-3">ยังไม่มีข้อมูลแยกห้องเรียน</p>'}
        </section>

        <!-- สรุปยอดแยกโรคที่พบเดี่ยว ๆ และโรคที่พบร่วม -->
        <section class="soft-card p-4 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <h3 class="plp-t-card text-ink">สรุปยอดแยกโรคเดี่ยว และโรคพบร่วม</h3>
            <span class="text-[11px] text-muted tnums">รวม ${an.totalEventsCount} คน</span>
          </div>

          ${an.combinedGroups.length ? `
            ${an.singleGroups.length ? `
              <div class="space-y-1">
                <p class="text-[11px] font-bold text-[#3F8897] tracking-wide">โรคที่พบเดี่ยว ๆ (${an.singleEventsCount} คน)</p>
                <div class="divide-y divide-line/50">
                  ${an.singleGroups.map(item => this.renderPathogenComboRowHTML(item, maxGroupCnt)).join('')}
                </div>
              </div>
            ` : ''}

            ${an.comboGroups.length ? `
              <div class="space-y-1 ${an.singleGroups.length ? 'pt-2 border-t border-line/70' : ''}">
                <p class="text-[11px] font-bold text-[#7A5EC2] tracking-wide">โรคที่พบร่วม (${an.comboEventsCount} คน)</p>
                <div class="divide-y divide-line/50">
                  ${an.comboGroups.map(item => this.renderPathogenComboRowHTML(item, maxGroupCnt)).join('')}
                </div>
              </div>
            ` : ''}
          ` : '<p class="text-center text-muted py-5">ไม่พบข้อมูลโรคเฝ้าระวังในช่วงตัวกรองที่เลือก</p>'}
        </section>
      </div>
    `;

    if (an.totalEventsCount > 0 && (this.pathogenEpiMode === 'bar' || !['calendar', 'cluster'].includes(this.pathogenEpiMode))) {
      setTimeout(() => this.renderPathogenEpiChart(an), 40);
    }
  },

  async syncPathogenPreEntryFromCases() {
    if (this._syncingPathogenPreEntry) return;
    const candidates = (this.pathogenLogs || []).filter(r => !r.preEntry && (r.caseId || String(r.id || '').startsWith('case_')));
    if (!candidates.length) {
      this.app.toast('ตรวจสอบแล้ว ไม่พบเคสพบเชื้อรับเข้าที่ค้างอยู่ค่ะ', 'info');
      return;
    }
    this._syncingPathogenPreEntry = true;
    this.app.showSavingPill?.('กำลังตรวจแยกเคสพบเชื้อรับเข้า...');
    try {
      const symMaster = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;
      let updated = 0;
      const chunk = 12;
      for (let i = 0; i < candidates.length; i += chunk) {
        const batch = candidates.slice(i, i + chunk);
        await Promise.all(batch.map(async (logDoc) => {
          const cid = logDoc.caseId || (String(logDoc.id || '').startsWith('case_') ? String(logDoc.id).slice(5) : '');
          if (!cid) return;
          const cDoc = await FB.getDocOnce(['infirmaryCases', cid]).catch(() => null);
          if (!cDoc) return;
          const isEntry = typeof FB.isEntryAtkCase === 'function'
            ? FB.isEntryAtkCase(cDoc, symMaster)
            : (() => {
                const raw = Array.isArray(cDoc.symptoms) ? cDoc.symptoms.join(' ') : String(cDoc.symptoms || '');
                const low = raw.toLowerCase();
                return low.includes('รับเข้า') && (low.includes('atk') || low.includes('covid') || low.includes('โควิด'));
              })();
          if (isEntry) {
            await FB.saveDocMerge(['pathogenLogs', logDoc.id], {
              preEntry: true,
              source: 'ตรวจพบก่อนเข้า รร. (รับเข้า)'
            }).catch(() => {});
            await FB.saveDocMerge(['infirmaryCases', cid], { preEntry: true }).catch(() => {});
            updated++;
          }
        }));
      }
      if (updated > 0) {
        this.app.toast(`แยกเคสพบเชื้อรับเข้าเรียบร้อย (${updated} รายการ)`, 'success');
      } else {
        this.app.toast('ไม่มีเคสที่พบเชื้อตอนรับเข้า (ยอดตรวจรับเข้าทั้งหมดรวมผลลบดูที่แท็บ สถิติ → รับเข้า รร.)', 'info');
      }
    } catch (err) {
      this.app.toast(`ซิงก์ไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this._syncingPathogenPreEntry = false;
      this.app.hideSavingPill?.();
      this.app.render();
    }
  },

  goToStatsEntryAtkTab() {
    this.tab = 'stats';
    this.statsSubTab = 'sar';
    this.statsScope = 'entry_atk';
    this.loadStatsForCurrentPeriod(false);
    this.app.render();
  },

  clearPathogenAnalyticsFilter(which) {
    if (which === 'disease' || which === 'all') this.pathogenStatsDisease = 'ทั้งหมด';
    if (which === 'dorm' || which === 'all') this.pathogenStatsDorm = 'all';
    if (which === 'class' || which === 'all') this.pathogenStatsClass = 'all';
    this.app.render();
  },

  copyPathogenAnalyticsLine() {
    const an = this.computeFilteredPathogenAnalytics();
    const particle = this.app.profile?.particle || 'ค่ะ';
    const scopeTxt = this.pathogenStatsScope === 'in_school' ? 'เฉพาะพบในโรงเรียน' : this.pathogenStatsScope === 'pre_entry' ? 'เฉพาะรับเข้าโรงเรียน' : 'ทั้งหมด';
    const schoolName = this.app.getCfg().schoolName || 'โรงเรียนพิษณุโลกปัญญานุกูล';

    const dMap = {};
    an.dormStatusGrid.forEach(d => { dMap[d.short] = d.count; });
    const dormLine1 = ['ชาย 1', 'ชาย 2', 'ชาย 3', 'ชาย 4'].map(k => `${k} : ${dMap[k] || 0}`).join(' · ');
    const dormLine2 = ['หญิง 1', 'หญิง 2', 'ไป-กลับ'].map(k => `${k} : ${dMap[k] || 0}`).join(' · ');

    const lines = [
      `สรุปรายงานสถานการณ์โรคเฝ้าระวัง ${schoolName} (${scopeTxt})`,
      `ช่วงวันที่ ${this.formatFormalThaiDate(an.start)} ถึง ${this.formatFormalThaiDate(an.end)}`,
      `ยอดผู้ติดเชื้อรวม จำนวน ${an.totalEventsCount} คน (โรคเดี่ยว ${an.singleEventsCount} · โรคพบร่วม ${an.comboEventsCount})`,
      dormLine1,
      dormLine2,
      ''
    ];

    if (an.singleGroups.length) {
      lines.push('【โรคที่พบเดี่ยว ๆ】');
      an.singleGroups.forEach(g => {
        lines.push(`• ${g.label} จำนวน ${g.count} คน`);
      });
      lines.push('');
    }
    if (an.comboGroups.length) {
      lines.push('【โรคที่พบร่วม】');
      an.comboGroups.forEach(g => {
        lines.push(`• ${g.label} จำนวน ${g.count} คน`);
      });
      lines.push('');
    }
    if (!an.combinedGroups.length) lines.push('ไม่พบรายการในช่วงเวลาที่เลือก', '');
    lines.push(`ขอบคุณ${particle} 🙏🏻`);
    this.app.copyText(lines.join('\n'));
  },

  exportPathogenAnalyticsExcel() {
    if (!window.XLSX) return this.app.toast('กำลังโหลดตัวสร้างไฟล์ Excel กรุณาลองอีกครั้งค่ะ', 'error');
    const an = this.computeFilteredPathogenAnalytics();

    const summaryRows = [
      ['สรุปยอดโรคติดต่อเฝ้าระวัง (แยกโรคเดี่ยวและโรคพบร่วม)', `${formatThaiDate(an.start)} ถึง ${formatThaiDate(an.end)}`],
      ['ผู้ป่วยรวม (ราย)', an.totalEventsCount, 'โรคพบเดี่ยว (ราย)', an.singleEventsCount, 'โรคพบร่วม (ราย)', an.comboEventsCount],
      [],
      ['หมวด', 'ชื่อโรค / ชุดโรคที่พบร่วม', 'จำนวน (คน)', 'ร้อยละ (%)', 'แยกตามหอนอน', 'แยกตามห้องเรียน']
    ];
    an.singleGroups.forEach(g => {
      summaryRows.push([
        'โรคที่พบเดี่ยว ๆ',
        g.label,
        g.count,
        `${g.pct}%`,
        g.dorms.map(([k, v]) => `${k}(${v})`).join(', ') || '-',
        g.classes.map(([k, v]) => `${k}(${v})`).join(', ') || '-'
      ]);
    });
    an.comboGroups.forEach(g => {
      summaryRows.push([
        'โรคที่พบร่วม',
        g.label,
        g.count,
        `${g.pct}%`,
        g.dorms.map(([k, v]) => `${k}(${v})`).join(', ') || '-',
        g.classes.map(([k, v]) => `${k}(${v})`).join(', ') || '-'
      ]);
    });

    const detailRows = [['ที่', 'วันที่พบ', 'ชื่อนักเรียน', 'ห้องเรียน', 'หอนอน', 'กลุ่มโรค (เดี่ยว/ร่วม)', 'ประเภท', 'หมวดพื้นที่', 'แหล่งบันทึก', 'หมายเหตุ']];
    an.filtered.forEach((ev, i) => {
      const canon = [...new Set(ev.diseases.map(canonicalizeDiseaseName).filter(Boolean))];
      detailRows.push([
        i + 1,
        formatThaiDate(ev.date),
        ev.st ? this.formatFormalStudentPrefix(ev.st) : ev.studentName,
        ev.className,
        ev.dormId === 'day' ? 'ไป-กลับ' : `หอ${ev.dormShort}`,
        formatDiseaseCombinationLabel(canon),
        canon.length > 1 ? 'โรคพบร่วม' : 'โรคพบเดี่ยว',
        ev.preEntry ? 'รับเข้า รร. (Pre-entry)' : 'ในโรงเรียน',
        ev.source || '-',
        ev.note || '-'
      ]);
    });

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryRows), 'สรุปยอดเดี่ยว-ร่วม');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(detailRows), 'รายชื่อละเอียด');
    XLSX.writeFile(wb, `สถิติโรคเฝ้าระวัง_${an.start}_${an.end}.xlsx`);
    this.app.toast('ส่งออกไฟล์ Excel สถิติโรคเฝ้าระวังเรียบร้อยแล้วค่ะ', 'success');
  },

  /* --- Export Word (.docx) รายงานสถานการณ์โรคเฝ้าระวัง ตามแบบฟอร์มโรงเรียน --- */
  openPathogenWordSheet() {
    const an = this.computeFilteredPathogenAnalytics();
    const cfg = this.app.getCfg();
    const schoolName = cfg.schoolName || 'โรงเรียนพิษณุโลกปัญญานุกูล';
    const periodLine = this.getPathogenPeriodLabel();
    const rangeLine = `ตั้งแต่วันที่ ${formatWordFullThaiDate(an.start)} ถึงวันที่ ${formatWordFullThaiDate(an.end)}`;

    this._pathogenWordDraft = {
      titleLine1: `สรุปรายงานสถานการณ์โรคระบบทางเดินหายใจ ${schoolName}`,
      titleLine2: periodLine,
      rangeLine,
      defaultTermLine: periodLine,
      teacherCount: 0,
      teacherRows: []
    };
    this.renderPathogenWordSheet();
  },

  addPathogenWordTeacherRow() {
    const d = this._pathogenWordDraft;
    if (!d) return;
    d.teacherRows.push({
      date: todayISO(),
      name: '',
      disease: 'RSV',
      note: ''
    });
    d.teacherCount = Math.max(Number(d.teacherCount) || 0, d.teacherRows.length);
    this.renderPathogenWordSheet();
  },

  removePathogenWordTeacherRow(idx) {
    const d = this._pathogenWordDraft;
    if (!d) return;
    d.teacherRows.splice(idx, 1);
    d.teacherCount = d.teacherRows.length;
    this.renderPathogenWordSheet();
  },

  renderPathogenWordSheet() {
    const d = this._pathogenWordDraft;
    if (!d) return;
    const an = this.computeFilteredPathogenAnalytics();
    const allDisChoices = [...new Set([
      ...an.combinedGroups.map(g => g.label),
      'RSV', 'ไข้หวัดใหญ่สายพันธุ์ A', 'ไข้หวัดใหญ่สายพันธุ์ B', 'Covid-19'
    ])];

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="plp-t-section text-ink truncate">ส่งออก Word รายงานสถานการณ์โรค</h3>
          <p class="text-xs text-muted tnums">นักเรียน ${an.totalEventsCount} คน (โรคเดี่ยว ${an.singleEventsCount} · พบร่วม ${an.comboEventsCount})</p>
        </div>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>

      <div class="p-4 space-y-3.5 overflow-y-auto flex-1 text-xs">
        <div class="space-y-1.5">
          <label class="plp-label">ขอบเขตข้อมูลในรายงาน</label>
          <div class="bg-[#F2F7FD] p-1 rounded-xl grid grid-cols-3 gap-1">
            ${[['in_school','ใน รร.'],['pre_entry','รับเข้า รร.'],['all','ทั้งหมด']].map(([sk, sl]) => `
              <button type="button" onclick="window.ROLE_NURSE.pathogenStatsScope='${sk}';window.ROLE_NURSE.renderPathogenWordSheet();" class="h-8 rounded-lg font-bold text-[11px] transition ${this.pathogenStatsScope===sk ? 'bg-white text-ink shadow-sm' : 'text-muted'}">${sl}</button>
            `).join('')}
          </div>
        </div>

        <div class="plp-field">
          <label class="plp-label">ชื่อหัวรายงาน (บรรทัดที่ 1)</label>
          <input type="text" value="${esc(d.titleLine1)}" oninput="window.ROLE_NURSE._pathogenWordDraft.titleLine1=this.value;" class="plp-input font-semibold" />
        </div>

        <div class="plp-field">
          <div class="flex items-center justify-between gap-2">
            <label class="plp-label">ภาคเรียน / ช่วงเวลา (บรรทัดที่ 2)</label>
            <div class="flex gap-1.5">
              <button type="button" onclick="window.ROLE_NURSE._pathogenWordDraft.titleLine2=window.ROLE_NURSE._pathogenWordDraft.defaultTermLine;window.ROLE_NURSE.renderPathogenWordSheet();" class="text-[11px] font-bold text-[#3F8897]">ใช้ช่วงที่เลือก</button>
              <span class="text-muted">·</span>
              <button type="button" onclick="window.ROLE_NURSE._pathogenWordDraft.titleLine2=window.ROLE_NURSE._pathogenWordDraft.rangeLine;window.ROLE_NURSE.renderPathogenWordSheet();" class="text-[11px] font-bold text-[#3F8897]">ใช้ช่วงวันที่</button>
            </div>
          </div>
          <input type="text" value="${esc(d.titleLine2)}" oninput="window.ROLE_NURSE._pathogenWordDraft.titleLine2=this.value;" class="plp-input" />
        </div>

        <div class="p-3.5 rounded-2xl bg-[#F2F7FD] space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <div>
              <p class="font-bold text-ink">จำนวนครู / บุคลากรที่ติดเชื้อ (เสริม)</p>
              <p class="text-[11px] text-muted">ใส่จำนวนครูเพิ่มได้หากมี (หรือเพิ่มรายชื่อลงตารางด้านล่าง)</p>
            </div>
            <input type="number" min="0" inputmode="numeric" value="${esc(d.teacherCount)}" oninput="window.ROLE_NURSE._pathogenWordDraft.teacherCount=Math.max(0,parseInt(this.value,10)||0);" class="w-16 h-9 bg-white rounded-xl text-center font-bold text-sm text-ink outline-none tnums" />
          </div>

          ${d.teacherRows.length ? `
            <div class="space-y-2 pt-1">
              ${d.teacherRows.map((tr, idx) => `
                <div class="p-2.5 rounded-xl bg-white space-y-1.5">
                  <div class="flex items-center justify-between gap-1.5">
                    <span class="font-bold text-[11px] text-muted">ครูคนที่ ${idx + 1}</span>
                    <button type="button" onclick="window.ROLE_NURSE.removePathogenWordTeacherRow(${idx})" class="text-rose-600 font-bold text-[11px]">ลบ</button>
                  </div>
                  <div class="grid grid-cols-2 gap-1.5">
                    <input type="text" value="${esc(tr.name)}" oninput="window.ROLE_NURSE._pathogenWordDraft.teacherRows[${idx}].name=this.value;" placeholder="ชื่อ-สกุลครู" class="h-8 bg-[#F2F7FD] rounded-lg px-2 text-xs outline-none" />
                    <input type="date" value="${esc(tr.date)}" onchange="window.ROLE_NURSE._pathogenWordDraft.teacherRows[${idx}].date=this.value;" class="h-8 bg-[#F2F7FD] rounded-lg px-2 text-xs outline-none" />
                  </div>
                  <div class="grid grid-cols-2 gap-1.5">
                    <select onchange="window.ROLE_NURSE._pathogenWordDraft.teacherRows[${idx}].disease=this.value;" class="h-8 bg-[#F2F7FD] rounded-lg px-2 text-xs outline-none">
                      ${allDisChoices.map(opt => `<option value="${esc(opt)}" ${tr.disease===opt?'selected':''}>${esc(opt)}</option>`).join('')}
                    </select>
                    <input type="text" value="${esc(tr.note)}" oninput="window.ROLE_NURSE._pathogenWordDraft.teacherRows[${idx}].note=this.value;" placeholder="หมายเหตุ (ถ้ามี)" class="h-8 bg-[#F2F7FD] rounded-lg px-2 text-xs outline-none" />
                  </div>
                </div>
              `).join('')}
            </div>
          ` : ''}

          <button type="button" onclick="window.ROLE_NURSE.addPathogenWordTeacherRow()" class="w-full h-9 rounded-xl bg-white text-[#203A3C] font-bold text-[11.5px] active:scale-[0.98] transition">+ เพิ่มรายชื่อครูลงในตารางด้วย</button>
        </div>

      </div>

      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb">
        <button type="button" onclick="window.ROLE_NURSE.exportPathogenAnalyticsWord(this)" class="plp-btn plp-btn-primary w-full">สร้างและดาวน์โหลดไฟล์ Word (.docx)</button>
      </div>
    `, false, true, false);
  },

  async exportPathogenAnalyticsWord(btnEl) {
    if (this.exportingWord) return;
    const d = this._pathogenWordDraft || {};
    const an = this.computeFilteredPathogenAnalytics();
    const cfg = this.app.getCfg();
    const schoolName = cfg.schoolName || 'โรงเรียนพิษณุโลกปัญญานุกูล';

    const run = async () => {
      this.exportingWord = true;
      this.app.showLoadingOverlay?.('กำลังสร้างไฟล์ Word (.docx)', 'กำลังจัดผสานเซลล์ตารางและลงสีประจำหอนอน...');
      try {
        const teacherRowsValid = (d.teacherRows || []).filter(r => r && String(r.name || '').trim());
        const teacherCount = Math.max(Number(d.teacherCount) || 0, teacherRowsValid.length);
        const studentCount = an.totalEventsCount;
        const grandTotal = studentCount + teacherCount;

        // รวมกลุ่มโรคของนักเรียน + รายชื่อครู (ถ้ากรอกเพิ่ม)
        const groupMap = new Map();
        const addToGroup = (label, isCombo, diseaseCount, rowItem) => {
          if (!groupMap.has(label)) {
            groupMap.set(label, { label, isCombo, diseaseCount, rows: [] });
          }
          groupMap.get(label).rows.push(rowItem);
        };

        an.combinedGroups.forEach(g => {
          g.events.forEach(ev => {
            const fullName = ev.st?.fullName || ev.st?.fullNameNoTitle || ev.studentName || '-';
            const dormKey = ev.dormIdKey || (ev.dormId && WORD_DORM_COLORS[ev.dormId] ? ev.dormId : 'day');
            addToGroup(g.label, g.isCombo, g.diseaseCount, {
              date: ev.date,
              name: fullName,
              className: ev.st?.className || ev.className || '-',
              dormKey,
              dormLabel: WORD_DORM_COLORS[dormKey]?.short || 'ไป-กลับ',
              note: ev.note || ''
            });
          });
        });

        teacherRowsValid.forEach(tr => {
          const canon = String(tr.disease || 'RSV').split('+').map(s => canonicalizeDiseaseName(s)).filter(Boolean);
          const lbl = formatDiseaseCombinationLabel(canon);
          addToGroup(lbl, canon.length > 1, canon.length || 1, {
            date: tr.date || todayISO(),
            name: tr.name.trim(),
            className: 'ครู',
            dormKey: 'staff',
            dormLabel: 'บุคลากร',
            note: tr.note || ''
          });
        });

        const allGroups = Array.from(groupMap.values());
        const singleGrps = allGroups
          .filter(g => !g.isCombo)
          .sort((a, b) => diseaseSortRank(a.label) - diseaseSortRank(b.label) || b.rows.length - a.rows.length || a.label.localeCompare(b.label, 'th'));
        const comboGrps = allGroups
          .filter(g => g.isCombo)
          .sort((a, b) => a.diseaseCount - b.diseaseCount || b.rows.length - a.rows.length || a.label.localeCompare(b.label, 'th'));
        const orderedGroups = [...singleGrps, ...comboGrps];

        // ยอดรายหอนอน 2 แถว
        const dMap = {};
        an.dormStatusGrid.forEach(dm => { dMap[dm.short] = dm.count; });

        const bodyParts = [];
        // หัวเรื่องกึ่งกลาง 2 บรรทัด
        bodyParts.push(docxPara(docxRun(d.titleLine1 || `สรุปรายงานสถานการณ์โรคระบบทางเดินหายใจ ${schoolName}`, { bold: true, sizePt: 18 }), { align: 'center', before: 0, after: 40 }));
        bodyParts.push(docxPara(docxRun(d.titleLine2 || `ภาคเรียนที่ ${cfg.term || '2'} ปีการศึกษา ${cfg.academicYear || '2569'}`, { bold: true, sizePt: 18 }), { align: 'center', before: 0, after: 180 }));

        // ยอดติดเชื้อรวม (ข้ามเมื่อเป็น 0)
        if (grandTotal > 0) {
          bodyParts.push(docxPara(docxRun(`ยอดการติดเชื้อใน${schoolName} จำนวน ${grandTotal} คน`, { bold: true, sizePt: 16 }), { before: 40, after: 60 }));
        }

        // ตารางสรุปครู / นักเรียน (ข้ามรายการที่เป็น 0)
        const roleSumRows = [];
        if (teacherCount > 0) {
          roleSumRows.push(docxRow([
            docxCell(docxPara(docxRun('ครู', { sizePt: 16 }), { before: 0, after: 0 }), { width: 1700, padTop: 20, padBottom: 20 }),
            docxCell(docxPara(docxRun(String(teacherCount), { sizePt: 16 }), { align: 'right', before: 0, after: 0 }), { width: 900, padTop: 20, padBottom: 20 }),
            docxCell(docxPara(docxRun('คน', { sizePt: 16 }), { before: 0, after: 0 }), { width: 1200, padTop: 20, padBottom: 20 })
          ]));
        }
        if (studentCount > 0) {
          roleSumRows.push(docxRow([
            docxCell(docxPara(docxRun('นักเรียน', { sizePt: 16 }), { before: 0, after: 0 }), { width: 1700, padTop: 20, padBottom: 20 }),
            docxCell(docxPara(docxRun(String(studentCount), { sizePt: 16 }), { align: 'right', before: 0, after: 0 }), { width: 900, padTop: 20, padBottom: 20 }),
            docxCell(docxPara(docxRun('คน', { sizePt: 16 }), { before: 0, after: 0 }), { width: 1200, padTop: 20, padBottom: 20 })
          ]));
        }
        if (roleSumRows.length) {
          bodyParts.push(docxTable(roleSumRows, [1700, 900, 1200], { bordered: false, indent: 600 }));
        }

        // ตารางยอดรายหอนอน (แสดงเฉพาะหอนอน / กลุ่มที่มียอดมากกว่า 0)
        const nonZeroDorms = ['ชาย 1', 'ชาย 2', 'ชาย 3', 'ชาย 4', 'หญิง 1', 'หญิง 2', 'ไป-กลับ']
          .map(label => ({ label, count: dMap[label] || 0 }))
          .filter(x => x.count > 0);
        if (nonZeroDorms.length) {
          const dormSumRows = [];
          for (let i = 0; i < nonZeroDorms.length; i += 4) {
            const slice = nonZeroDorms.slice(i, i + 4);
            while (slice.length < 4) slice.push(null);
            dormSumRows.push(docxRow(slice.map(item =>
              docxCell(
                docxPara(docxRun(item ? `${item.label} : ${item.count}` : '', { sizePt: 16 }), { before: 0, after: 0 }),
                { width: 2200, padTop: 20, padBottom: 20 }
              )
            )));
          }
          bodyParts.push(docxTable(dormSumRows, [2200, 2200, 2200, 2200], { bordered: false, indent: 600 }));
          bodyParts.push(docxPara('', { before: 0, after: 40 }));
        }

        // ตารางสรุปแยกโรคเดี่ยวและโรคพบร่วม (เฉพาะโรคที่จำนวน > 0)
        const nonZeroGroups = orderedGroups.filter(g => g.rows.length > 0);
        if (nonZeroGroups.length) {
          const disSumRows = nonZeroGroups.map(g => docxRow([
            docxCell(docxPara(docxRun(g.label, { bold: g.label.includes('ไข้หวัดใหญ่'), sizePt: 16 }), { before: 0, after: 0 }), { width: 4700, padTop: 25, padBottom: 25, padLeft: 0 }),
            docxCell(docxPara(docxRun('จำนวน', { sizePt: 16 }), { align: 'left', before: 0, after: 0 }), { width: 1400, padTop: 25, padBottom: 25 }),
            docxCell(docxPara(docxRun(String(g.rows.length), { sizePt: 16 }), { align: 'right', before: 0, after: 0 }), { width: 900, padTop: 25, padBottom: 25 }),
            docxCell(docxPara(docxRun('คน', { sizePt: 16 }), { align: 'left', before: 0, after: 0 }), { width: 1200, padTop: 25, padBottom: 25 })
          ]));
          bodyParts.push(docxTable(disSumRows, [4700, 1400, 900, 1200], { bordered: false }));
        } else {
          bodyParts.push(docxPara(docxRun('ไม่พบรายการผู้ติดเชื้อในช่วงเวลาที่เลือก', { sizePt: 16, zwsp: true }), { align: 'thaiDistribute', before: 40, after: 100 }));
        }

        bodyParts.push(docxPara('', { before: 60, after: 60 }));

        // ตารางรายชื่อ 6 คอลัมน์ (เส้นตาราง 0.5pt สม่ำเสมอทุกช่องตอนส่งออก PDF + ผสานเซลล์แนวตั้ง + ตัดคำโรคสวยงาม)
        const tblBorderColor = '334155';
        const tblBorderSz = 4; // 0.5 pt มาตรฐาน Word ลดอาการเส้นหนา-บางไม่เท่ากันตอนแปลงเป็น PDF
        const bFull = docxCellBorders({ top: true, bottom: true, left: true, right: true, color: tblBorderColor, sz: tblBorderSz });
        const colW = [2120, 1750, 2630, 900, 1000, 1346]; // รวม 9,746 twips (เต็มหน้า A4 ขอบ 1.9 ซม.)
        const tableRows = [
          docxRow([
            docxCell(docxPara(docxRun('โรค', { bold: true, sizePt: 15 }), { align: 'center', before: 0, after: 0 }), { width: colW[0], fill: 'E2E8F0', borders: bFull, vAlign: 'center' }),
            docxCell(docxPara(docxRun('วันที่', { bold: true, sizePt: 15 }), { align: 'center', before: 0, after: 0 }), { width: colW[1], fill: 'E2E8F0', borders: bFull, vAlign: 'center' }),
            docxCell(docxPara(docxRun('ชื่อ-สกุล', { bold: true, sizePt: 15 }), { align: 'center', before: 0, after: 0 }), { width: colW[2], fill: 'E2E8F0', borders: bFull, vAlign: 'center' }),
            docxCell(docxPara(docxRun('ชั้น', { bold: true, sizePt: 15 }), { align: 'center', before: 0, after: 0 }), { width: colW[3], fill: 'E2E8F0', borders: bFull, vAlign: 'center' }),
            docxCell(docxPara(docxRun('หอนอน', { bold: true, sizePt: 15 }), { align: 'center', before: 0, after: 0 }), { width: colW[4], fill: 'E2E8F0', borders: bFull, vAlign: 'center' }),
            docxCell(docxPara(docxRun('หมายเหตุ', { bold: true, sizePt: 15 }), { align: 'center', before: 0, after: 0 }), { width: colW[5], fill: 'E2E8F0', borders: bFull, vAlign: 'center' })
          ], { header: true, height: 480 })
        ];

        nonZeroGroups.forEach((g, gIdx) => {
          const pal = getWordDiseasePalette(g.label, gIdx);
          const sortedRows = [...g.rows].sort((a, b) =>
            String(a.date || '').localeCompare(String(b.date || '')) ||
            String(a.name || '').localeCompare(String(b.name || ''), 'th')
          );
          const formattedDisLabel = String(g.label || '').includes(' + ')
            ? String(g.label).replace(/\s*\+\s*/g, '\n+ ')
            : String(g.label || '');

          sortedRows.forEach((row, rIdx) => {
            const isFirstInGroup = rIdx === 0;
            const isLastInGroup = rIdx === sortedRows.length - 1;
            const isFirstOfDate = rIdx === 0 || sortedRows[rIdx - 1].date !== row.date;
            const isLastOfDate = rIdx === sortedRows.length - 1 || sortedRows[rIdx + 1].date !== row.date;
            const dStyle = WORD_DORM_COLORS[row.dormKey] || WORD_DORM_COLORS.day;

            const bDisCell = docxCellBorders({
              top: isFirstInGroup,
              bottom: isLastInGroup,
              left: true,
              right: true,
              color: tblBorderColor,
              sz: tblBorderSz
            });
            const bDateCell = docxCellBorders({
              top: isFirstOfDate,
              bottom: isLastOfDate,
              left: true,
              right: true,
              color: tblBorderColor,
              sz: tblBorderSz
            });

            tableRows.push(docxRow([
              docxCell(
                isFirstInGroup
                  ? docxPara(docxRun(formattedDisLabel, { bold: true, sizePt: 15, color: pal.labelColor, zwsp: true }), { align: 'center', before: 0, after: 0 })
                  : '',
                { width: colW[0], fill: pal.rowFill, borders: bDisCell, vAlign: 'center', vMerge: isFirstInGroup ? 'restart' : 'continue' }
              ),
              docxCell(
                isFirstOfDate
                  ? docxPara(docxRun(formatWordFullThaiDate(row.date, false), { sizePt: 15 }), { align: 'center', before: 0, after: 0 })
                  : '',
                { width: colW[1], fill: pal.rowFill, borders: bDateCell, vAlign: 'center', vMerge: isFirstOfDate ? 'restart' : 'continue' }
              ),
              docxCell(
                docxPara(docxRun(row.name, { sizePt: 15 }), { align: 'left', before: 0, after: 0 }),
                { width: colW[2], fill: pal.rowFill, borders: bFull, vAlign: 'center' }
              ),
              docxCell(
                docxPara(docxRun(row.className || '-', { sizePt: 15, color: dStyle.text }), { align: 'center', before: 0, after: 0 }),
                { width: colW[3], fill: dStyle.fill, borders: bFull, vAlign: 'center' }
              ),
              docxCell(
                docxPara(docxRun(row.dormLabel || '-', { sizePt: 15, color: dStyle.text }), { align: 'center', before: 0, after: 0 }),
                { width: colW[4], fill: dStyle.fill, borders: bFull, vAlign: 'center' }
              ),
              docxCell(
                docxPara(docxRun(row.note || '', { sizePt: 14, zwsp: true }), { align: 'left', before: 0, after: 0 }),
                { width: colW[5], fill: pal.rowFill, borders: bFull, vAlign: 'center' }
              )
            ], { height: 440 }));
          });
        });

        if (tableRows.length === 1) {
          tableRows.push(docxRow([
            docxCell(docxPara(docxRun('ไม่พบรายชื่อผู้ติดเชื้อในช่วงเวลาที่เลือก', { sizePt: 15, color: '5E7275' }), { align: 'center', before: 0, after: 0 }), { width: 9746, gridSpan: 6, borders: bFull })
          ], { height: 440 }));
        }

        bodyParts.push(docxTable(tableRows, colW, { bordered: true, borderColor: tblBorderColor, borderSz: tblBorderSz }));

        const blob = await buildDocxBlob(bodyParts.join('\n'), [], { top: 1080, right: 1080, bottom: 1080, left: 1080, pageNumber: true, lineSpacing: 240 });
        this.app.closeSheet(true);
        await saveDocxBlob(blob, `รายงานสถานการณ์โรคเฝ้าระวัง_${an.start}_${an.end}.docx`, (m, t) => this.app.toast(m, t));
      } catch (err) {
        console.error('Pathogen Word export error:', err);
        this.app.toast(`ส่งออก Word ไม่สำเร็จ: ${err.message}`, 'error');
      } finally {
        this.exportingWord = false;
        this.app.hideLoadingOverlay?.();
        this.app.render();
      }
    };

    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังสร้างไฟล์ Word...');
    else await run();
  },

  /* --- เพิ่ม / แก้ไข / ลบ รายการใน pathogenLogs --- */
  async openPathogenFormSheet(logId = null) {
    if (this.isReadOnly()) return this.app.toast('ข้อมูลย้อนหลังถูกล็อกการแก้ไขแล้วค่ะ', 'error');
    await this.ensureAllStudentsLoaded();
    const ex = logId ? this.pathogenLogs.find(r => r.id === logId) : null;
    const exDis = ex
      ? (Array.isArray(ex.diseases) && ex.diseases.length ? [...ex.diseases] : String(ex.pathogen || '').split(',').map(x => x.trim()).filter(Boolean))
      : [];

    this._pathogenForm = {
      id: ex?.id || '',
      date: ex?.date || this.dateISO,
      studentId: ex?.studentId || '',
      studentSearch: ex?.studentName || '',
      dormId: ex?.dormId || '',
      className: ex?.className || '',
      diseases: exDis,
      otherDisease: '',
      preEntry: Boolean(ex?.preEntry),
      note: ex?.note || ''
    };
    this.renderPathogenFormSheet();
  },

  renderPathogenFormSheet() {
    const f = this._pathogenForm;
    const surv = getSurveillanceConfig(this.app.getCfg());
    const allDis = [...new Set([...(surv.atk || []), ...(surv.symptom || [])])];

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <h3 class="plp-t-section text-ink">${f.id ? 'แก้ไขรายการโรคเฝ้าระวัง' : 'บันทึกพบเชื้อ / โรคติดต่อ'}</h3>
        <button type="button" onclick="APP.requestCloseSheet()" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-3.5 overflow-y-auto flex-1 text-xs">
        <div class="space-y-1.5">
          <label class="plp-label">วันที่พบ</label>
          <button type="button" onclick="window.ROLE_NURSE.pickPathogenFormDate()" class="plp-picker-btn w-full tnums">
            <span id="pathFormDateLbl">${formatThaiDateBE(f.date)}</span>
            <i data-lucide="calendar" class="w-4 h-4 text-[#3F8897]"></i>
          </button>
        </div>

        <div class="space-y-1.5">
          <label class="plp-label">นักเรียน <span class="text-rose-600">*</span></label>
          <input id="pathStuSearchInp" type="text" value="${esc(f.studentSearch)}" oninput="window.ROLE_NURSE.onPathogenStuSearchDom(this.value)" placeholder="พิมพ์ชื่อเล่น ชื่อจริง หรือห้อง..." class="plp-input" />
          <div id="pathStuMatchList" class="hidden bg-[#F2F7FD] rounded-2xl divide-y divide-line/60 overflow-hidden max-h-44 overflow-y-auto"></div>
        </div>

        <div class="space-y-1.5">
          <label class="plp-label">เลือกโรคที่พบ (เลือกได้หลายโรคกรณีติดเชื้อร่วม)</label>
          <div class="flex flex-wrap gap-1.5">
            ${allDis.map(dis => {
              const on = f.diseases.includes(dis);
              return `<button type="button" onclick="window.ROLE_NURSE.togglePathogenFormDisDom('${esc(dis)}',this)" class="px-2.5 py-1.5 rounded-full text-[11px] font-bold transition ${on ? 'bg-[#DC2626] text-white' : 'bg-[#EBF1F6] text-ink'}">${on ? '✓ ' : ''}${esc(dis)}</button>`;
            }).join('')}
          </div>
          <input type="text" value="${esc(f.otherDisease)}" oninput="window.ROLE_NURSE._pathogenForm.otherDisease=this.value;" placeholder="โรคอื่นๆ (ถ้ามี คั่นด้วยจุลภาค)..." class="plp-input mt-1" />
        </div>

        <label class="flex items-center justify-between p-3 rounded-2xl bg-amber-50/80 font-semibold text-amber-950">
          <span>พบเชื้อก่อนเข้า รร. (Pre-entry · ไม่นับในยอดระบาด รร.)</span>
          <input type="checkbox" ${f.preEntry ? 'checked' : ''} onchange="window.ROLE_NURSE._pathogenForm.preEntry=this.checked;" class="w-5 h-5 accent-amber-600" />
        </label>

        <div class="plp-field">
          <label class="plp-label">หมายเหตุ (ถ้ามี)</label>
          <input type="text" value="${esc(f.note)}" oninput="window.ROLE_NURSE._pathogenForm.note=this.value;" placeholder="เช่น ผู้ปกครองรับกลับกักตัว 5 วัน..." class="plp-input" />
        </div>
      </div>
      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb">
        <button type="button" onclick="window.ROLE_NURSE.savePathogenForm(this)" class="plp-btn plp-btn-primary w-full">บันทึกรายการเฝ้าระวัง</button>
      </div>
    `, true, false, true);
  },

  pickPathogenFormDate() {
    openThaiDatePicker({
      value: this._pathogenForm?.date || this.dateISO,
      title: 'วันที่พบเชื้อ / อาการ',
      onSelect: (iso) => {
        if (!this._pathogenForm) return;
        this._pathogenForm.date = iso;
        const lbl = document.getElementById('pathFormDateLbl');
        if (lbl) lbl.textContent = formatThaiDateBE(iso);
      }
    });
  },

  onPathogenStuSearchDom(val) {
    this._pathogenForm.studentId = '';
    this._pathogenForm.studentSearch = val;
    const box = document.getElementById('pathStuMatchList');
    if (!box) return;
    const q = val.trim().toLowerCase();
    if (!q) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    const matched = this.allStudentsIndex.filter(st => `${st.nickname} ${st.fullName} ${st.fullNameNoTitle} ${st.className} ${st.dormShort}`.toLowerCase().includes(q)).slice(0, 8);
    box.classList.remove('hidden');
    box.innerHTML = matched.map(st => `
      <button type="button" onclick="window.ROLE_NURSE.selectPathogenStuDom('${esc(st.id)}')" class="w-full px-3 py-2 text-left flex items-center justify-between gap-2 hover:bg-white">
        <span class="font-bold text-ink truncate">${formatStudentNameHTML(st)}</span>
        <span class="text-[11px] text-muted shrink-0">${esc(st.dormShort || '-')}</span>
      </button>
    `).join('') || '<div class="p-3 text-center text-muted">ไม่พบรายชื่อนักเรียน</div>';
  },

  selectPathogenStuDom(sid) {
    const st = this.findStudentById(sid);
    if (!st) return;
    this._pathogenForm.studentId = st.id;
    this._pathogenForm.studentSearch = formatStudentLabel(st, 'dropdown');
    this._pathogenForm.dormId = st.dormId || (st.isDayStudent ? 'day' : '');
    this._pathogenForm.className = resolveStudyRoom(st, st.className) || '';
    const inp = document.getElementById('pathStuSearchInp');
    if (inp) inp.value = this._pathogenForm.studentSearch;
    const box = document.getElementById('pathStuMatchList');
    if (box) { box.classList.add('hidden'); box.innerHTML = ''; }
    this.app.sheetDirty = true;
  },

  togglePathogenFormDisDom(dis, btnEl) {
    const arr = this._pathogenForm.diseases;
    const i = arr.indexOf(dis);
    const on = i === -1;
    if (on) arr.push(dis); else arr.splice(i, 1);
    if (btnEl) {
      btnEl.className = `px-2.5 py-1.5 rounded-full text-[11px] font-bold transition ${on ? 'bg-[#DC2626] text-white' : 'bg-[#EBF1F6] text-ink'}`;
      btnEl.textContent = `${on ? '✓ ' : ''}${dis}`;
    }
    this.app.sheetDirty = true;
  },

  async savePathogenForm(btnEl) {
    const f = this._pathogenForm;
    if (!f) return;
    if (!f.studentId && !f.studentSearch.trim()) {
      const inp = document.getElementById('pathStuSearchInp');
      if (window.PLP?.setFieldError && inp) window.PLP.setFieldError(inp, 'กรุณาเลือกนักเรียนก่อนบันทึกค่ะ');
      else this.app.toast('กรุณาเลือกนักเรียนก่อนค่ะ', 'error');
      return;
    }
    const extra = String(f.otherDisease || '').split(',').map(x => x.trim()).filter(Boolean);
    const diseases = [...new Set([...(f.diseases || []), ...extra])];
    if (!diseases.length) return this.app.toast('กรุณาเลือกโรคอย่างน้อย 1 โรคค่ะ', 'error');

    const run = async () => {
      const st = f.studentId ? this.findStudentById(f.studentId) : null;
      const payload = {
        date: f.date || this.dateISO,
        studentId: f.studentId || '',
        studentName: f.studentSearch.trim(),
        dormId: f.dormId || 'day',
        className: resolveStudyRoom(st, f.className) || f.className || '-',
        diseases,
        pathogen: diseases.join(', '),
        preEntry: Boolean(f.preEntry),
        source: f.preEntry ? 'ตรวจพบก่อนเข้า รร.' : 'พยาบาลบันทึกเฝ้าระวัง',
        note: (f.note || '').trim()
      };
      const docId = f.id || ('P' + Date.now());
      await FB.saveDocMerge(['pathogenLogs', docId], payload);
      const sheetCid = docId.startsWith('case_') ? docId.slice(5) : docId;
      const dormName = DORMS.some(dm => dm.id === payload.dormId) ? getDorm(payload.dormId).short : 'ไป-กลับ';
      this.callBridgePostNurse('upsertPathogenLogRow', {
        caseId: sheetCid,
        data: {
          ...payload,
          studentNameNoTitle: st?.fullNameNoTitle || payload.studentName,
          dormitory: dormName,
          updatedBy: this.app.profile?.name || this.app.profile?.email || 'พยาบาล'
        }
      }).catch(() => {});
      this.app.closeSheet(true);
      this.app.toast('บันทึกรายการเฝ้าระวังเรียบร้อยแล้วค่ะ', 'success');
      this.checkAndShowOutbreakAlertModal(diseases, { id: docId, ...payload });
    };
    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังบันทึก...');
    else await run();
  },

  confirmDeletePathogenLog(logId) {
    const ev = this.getNormalizedPathogenEvents().find(x => x.id === logId || x.rawIds.includes(logId));
    if (!ev) return;
    this.app.openSheet(`
      <div class="p-5 space-y-4 sheet-safe-pb text-xs">
        <div class="space-y-1">
          <h3 class="plp-t-section text-rose-800">ยืนยันลบรายการเฝ้าระวังโรค?</h3>
          <p class="text-sm font-bold text-ink">${esc(ev.studentName)}</p>
          <p class="text-muted">${esc(ev.diseases.join(', '))} · ${formatThaiDate(ev.date)}</p>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <button type="button" onclick="window.ROLE_NURSE.deletePathogenEvent('${esc(ev.id)}')" class="plp-btn plp-btn-danger-soft">ยืนยันลบ</button>
          <button type="button" onclick="APP.closeSheet(true)" class="plp-btn plp-btn-primary">ยกเลิก</button>
        </div>
      </div>
    `, false, false, false);
  },

  async deletePathogenEvent(evId) {
    const ev = this.getNormalizedPathogenEvents().find(x => x.id === evId);
    const idsToDelete = ev?.rawIds?.length ? ev.rawIds : [evId];
    for (const id of idsToDelete) {
      await FB.deleteDocPath(['pathogenLogs', id]).catch(() => {});
      const cid = (ev?.caseId) || (String(id).startsWith('case_') ? String(id).slice(5) : String(id));
      if (cid) this.callBridgePostNurse('deletePathogenLogRow', { caseId: cid }).catch(() => {});
    }
    this.app.closeSheet(true);
    this.app.toast('ลบรายการเฝ้าระวังโรคแล้วค่ะ', 'info');
  },

  /* ========================================================================
   * หน้าตั้งค่าคัสตอมโรคเฝ้าระวังและเกณฑ์ระบาด (ยึด Array surveillanceDiseases ตรงกับ shared-utils)
   * ======================================================================== */
  openSurveillanceSettingsSheet() {
    const rules = this.getSurveillanceRulesArray();
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="plp-t-section text-ink truncate">ตั้งค่าโรคเฝ้าระวัง & เกณฑ์ระบาด</h3>
          <p class="text-xs text-muted">อัปเดตเกณฑ์แจ้งเตือนและตัวเลือกทุกหน้าทันที</p>
        </div>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>

      <div class="p-4 space-y-3 overflow-y-auto flex-1 text-xs sheet-safe-pb">
        <button type="button" onclick="window.ROLE_NURSE.openDiseaseRuleEditorSheet(null)" class="plp-btn plp-btn-primary w-full text-xs">
          <i data-lucide="plus" class="w-4 h-4"></i> + เพิ่มโรคเฝ้าระวังใหม่
        </button>

        <div class="space-y-2.5">
          ${rules.map(r => `
            <div class="p-3.5 rounded-2xl bg-[#F2F7FD] space-y-2 ${r.enabled === false ? 'opacity-60' : ''}">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <div class="flex items-center gap-1.5 flex-wrap">
                    <b class="text-sm text-ink">${esc(r.name)}</b>
                    <span class="plp-badge ${r.category === 'atk' ? 'plp-badge-red' : 'plp-badge-amber'} !py-0.5 !px-2 text-[10px]">${r.category === 'atk' ? 'ตรวจ ATK' : 'สังเกตอาการ'}</span>
                  </div>
                  <p class="text-[11px] text-muted mt-0.5 tnums">เตือนเมื่อพบ ≥ ${r.threshold || 2} คน ใน ${r.windowDays || 7} วัน · ${esc(SCOPE_LABELS[r.scope] || SCOPE_LABELS.dorm_or_class)}</p>
                  ${r.measure ? `<p class="text-[11px] text-ink/85 mt-0.5 line-clamp-2">มาตรการ: ${esc(r.measure)}</p>` : ''}
                </div>
                <label class="inline-flex items-center gap-1.5 shrink-0 cursor-pointer">
                  <input type="checkbox" ${r.enabled !== false ? 'checked' : ''} onchange="window.ROLE_NURSE.toggleDiseaseRuleEnabled('${esc(r.id)}',this.checked)" class="w-4 h-4 accent-[#059669]" />
                  <span class="text-[11px] font-bold">${r.enabled !== false ? 'เปิด' : 'ปิด'}</span>
                </label>
              </div>
              <div class="flex gap-2 pt-1">
                <button type="button" onclick="window.ROLE_NURSE.openDiseaseRuleEditorSheet('${esc(r.id)}')" class="flex-1 h-8 rounded-xl bg-white text-ink font-bold text-[11px]">แก้ไขเกณฑ์ / มาตรการ</button>
                <button type="button" onclick="window.ROLE_NURSE.deleteDiseaseRule('${esc(r.id)}')" class="h-8 px-3 rounded-xl bg-rose-50 text-rose-700 font-bold text-[11px]">ลบ</button>
              </div>
            </div>
          `).join('')}
        </div>

        <button type="button" onclick="window.ROLE_NURSE.resetSurveillanceRulesToDefault()" class="w-full h-9 rounded-2xl bg-[#EBF1F6] text-muted font-semibold text-[11px]">คืนค่ารายการโรคมาตรฐาน</button>
      </div>
    `, false, true, false);
  },

  openDiseaseRuleEditorSheet(ruleId = null) {
    const rules = this.getSurveillanceRulesArray();
    const ex = ruleId ? rules.find(r => r.id === ruleId) : null;
    this._diseaseRuleDraft = ex
      ? { ...ex }
      : {
          id: '',
          name: '',
          category: 'atk',
          enabled: true,
          threshold: 2,
          windowDays: 7,
          scope: 'dorm_or_class',
          measure: 'แยกกักตัว ทำความสะอาดพื้นที่ และประสานผู้ปกครอง'
        };
    const d = this._diseaseRuleDraft;

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="flex items-center gap-2 min-w-0">
          <button type="button" onclick="window.ROLE_NURSE.openSurveillanceSettingsSheet()" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-ink flex items-center justify-center shrink-0"><i data-lucide="arrow-left" class="w-4 h-4"></i></button>
          <h3 class="plp-t-section text-ink truncate">${d.id ? 'แก้ไขโรคเฝ้าระวัง' : 'เพิ่มโรคเฝ้าระวังใหม่'}</h3>
        </div>
        <button type="button" onclick="window.ROLE_NURSE.openSurveillanceSettingsSheet()" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="p-4 space-y-4 overflow-y-auto flex-1 text-xs">
        <div class="plp-field">
          <label class="plp-label">ชื่อโรค <span class="text-rose-600">*</span></label>
          <input id="inpDisRuleName" type="text" value="${esc(d.name)}" oninput="window.ROLE_NURSE._diseaseRuleDraft.name=this.value;" placeholder="เช่น โนโรไวรัส, ไข้หวัดใหญ่สายพันธุ์ใหม่..." class="plp-input" />
        </div>

        <div class="space-y-1.5">
          <label class="plp-label">หมวดหมู่</label>
          <div class="grid grid-cols-2 gap-2">
            <button type="button" onclick="window.ROLE_NURSE._diseaseRuleDraft.category='atk';document.getElementById('catBtnAtk').className='h-10 rounded-2xl font-bold bg-[#DC2626] text-white';document.getElementById('catBtnSym').className='h-10 rounded-2xl font-bold bg-[#EBF1F6] text-ink';" id="catBtnAtk" class="h-10 rounded-2xl font-bold ${d.category==='atk'?'bg-[#DC2626] text-white':'bg-[#EBF1F6] text-ink'}">ตรวจยืนยัน ATK</button>
            <button type="button" onclick="window.ROLE_NURSE._diseaseRuleDraft.category='symptom';document.getElementById('catBtnSym').className='h-10 rounded-2xl font-bold bg-[#203A3C] text-white';document.getElementById('catBtnAtk').className='h-10 rounded-2xl font-bold bg-[#EBF1F6] text-ink';" id="catBtnSym" class="h-10 rounded-2xl font-bold ${d.category!=='atk'?'bg-[#203A3C] text-white':'bg-[#EBF1F6] text-ink'}">โรคติดต่อสังเกตอาการ</button>
          </div>
        </div>

        <div class="grid grid-cols-2 gap-2.5">
          <div class="plp-field">
            <label class="plp-label">เกณฑ์แจ้งเตือน (≥ คน)</label>
            <input id="inpDisRuleThreshold" type="number" min="1" max="50" inputmode="numeric" value="${esc(d.threshold)}" oninput="window.ROLE_NURSE._diseaseRuleDraft.threshold=this.value;" class="plp-input tnums font-bold" />
          </div>
          <div class="plp-field">
            <label class="plp-label">ภายในระยะเวลา (วัน)</label>
            <input id="inpDisRuleDays" type="number" min="1" max="60" inputmode="numeric" value="${esc(d.windowDays)}" oninput="window.ROLE_NURSE._diseaseRuleDraft.windowDays=this.value;" class="plp-input tnums font-bold" />
          </div>
        </div>

        <div class="plp-field">
          <label class="plp-label">ขอบเขตการนับระบาด</label>
          <select onchange="window.ROLE_NURSE._diseaseRuleDraft.scope=this.value;" class="plp-select">
            ${Object.entries(SCOPE_LABELS).map(([k, lbl]) => `<option value="${k}" ${d.scope===k?'selected':''}>${lbl}</option>`).join('')}
          </select>
        </div>

        <div class="plp-field">
          <label class="plp-label">ข้อความมาตรการแจ้งเตือน</label>
          <textarea rows="3" oninput="window.plpAutoGrow(this);window.ROLE_NURSE._diseaseRuleDraft.measure=this.value;" placeholder="ระบุแนวทางปฏิบัติเมื่อพบการระบาดเกินเกณฑ์..." class="plp-autogrow">${esc(d.measure || '')}</textarea>
        </div>
      </div>
      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb flex gap-2">
        <button type="button" onclick="window.ROLE_NURSE.openSurveillanceSettingsSheet()" class="plp-btn plp-btn-secondary flex-1">ย้อนกลับ</button>
        <button type="button" onclick="window.ROLE_NURSE.saveDiseaseRule(this)" class="plp-btn plp-btn-primary flex-[1.5]">บันทึกการตั้งค่าโรค</button>
      </div>
    `, true, false, true);
  },

  async saveDiseaseRule(btnEl) {
    const d = this._diseaseRuleDraft;
    const name = String(d?.name || '').trim();
    const threshold = Number(d?.threshold);
    const windowDays = Number(d?.windowDays);
    if (!name) {
      const inp = document.getElementById('inpDisRuleName');
      if (window.PLP?.setFieldError && inp) window.PLP.setFieldError(inp, 'กรุณากรอกชื่อโรคก่อนบันทึกค่ะ');
      return;
    }
    if (isNaN(threshold) || threshold < 1) {
      const inp = document.getElementById('inpDisRuleThreshold');
      if (window.PLP?.setFieldError && inp) window.PLP.setFieldError(inp, 'กรุณากรอกจำนวนคนตั้งแต่ 1 ขึ้นไปค่ะ');
      return;
    }
    if (isNaN(windowDays) || windowDays < 1) {
      const inp = document.getElementById('inpDisRuleDays');
      if (window.PLP?.setFieldError && inp) window.PLP.setFieldError(inp, 'กรุณากรอกจำนวนวันตั้งแต่ 1 ขึ้นไปค่ะ');
      return;
    }

    const run = async () => {
      const curRules = [...this.getSurveillanceRulesArray()];
      const nextItem = {
        id: d.id || `dis_${Date.now()}`,
        name,
        category: d.category === 'atk' ? 'atk' : 'symptom',
        enabled: d.enabled !== false,
        threshold,
        windowDays,
        scope: d.scope || 'dorm_or_class',
        measure: String(d.measure || '').trim()
      };
      const idx = curRules.findIndex(r => r.id === nextItem.id);
      if (idx >= 0) curRules[idx] = nextItem;
      else curRules.push(nextItem);

      await FB.saveDocMerge(['config', 'main'], { surveillanceDiseases: curRules });
      if (this.app.config) this.app.config.surveillanceDiseases = curRules;
      await FB.logAudit(`อัปเดตโรคเฝ้าระวัง (พยาบาล): ${name} (≥${threshold} คน/${windowDays} วัน)`);
      this.app.toast(`บันทึก "${name}" (≥${threshold} คน / ${windowDays} วัน) เรียบร้อยแล้วค่ะ`, 'success');
      this.openSurveillanceSettingsSheet();
    };
    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังบันทึก...');
    else await run();
  },

  async toggleDiseaseRuleEnabled(ruleId, enabled) {
    const nextRules = this.getSurveillanceRulesArray().map(r => r.id === ruleId ? { ...r, enabled: Boolean(enabled) } : r);
    await FB.saveDocMerge(['config', 'main'], { surveillanceDiseases: nextRules });
    if (this.app.config) this.app.config.surveillanceDiseases = nextRules;
    this.openSurveillanceSettingsSheet();
  },

  async deleteDiseaseRule(ruleId) {
    const prevRules = [...this.getSurveillanceRulesArray()];
    const target = prevRules.find(r => r.id === ruleId);
    if (!target) return;
    const nextRules = prevRules.filter(r => r.id !== ruleId);
    await FB.saveDocMerge(['config', 'main'], { surveillanceDiseases: nextRules });
    if (this.app.config) this.app.config.surveillanceDiseases = nextRules;
    this.openSurveillanceSettingsSheet();
    showUndoToast(`ลบโรค "${target.name}" แล้ว`, async () => {
      await FB.saveDocMerge(['config', 'main'], { surveillanceDiseases: prevRules });
      if (this.app.config) this.app.config.surveillanceDiseases = prevRules;
      this.app.toast('คืนค่ารายการโรคเดิมแล้วค่ะ', 'info');
    });
  },

  async resetSurveillanceRulesToDefault() {
    await FB.saveDocMerge(['config', 'main'], { surveillanceDiseases: DEFAULT_SURVEILLANCE_RULES });
    if (this.app.config) this.app.config.surveillanceDiseases = DEFAULT_SURVEILLANCE_RULES;
    this.app.toast('คืนค่ารายการโรคเฝ้าระวังมาตรฐานเรียบร้อยแล้วค่ะ', 'success');
    this.openSurveillanceSettingsSheet();
  },
/* ========================================================================
   * แท็บ 4: ประวัติการเจ็บป่วยรายบุคคล (รองรับห้องคละ + ช่องค้นหามีปุ่ม ×)
   * ======================================================================== */
  renderHistoryTab(root) {
    const sel = this.findStudentById(this.historySelectedSid);
    if (sel) {
      root.innerHTML = `
        <div class="space-y-4 text-xs">
          <section class="soft-card p-4 space-y-3">
            <div class="flex items-center justify-between gap-2">
              <button type="button" onclick="window.ROLE_NURSE.historySelectedSid='';window.APP.render();" class="h-9 px-3 rounded-2xl bg-[#EBF1F6] text-ink font-bold flex items-center gap-1">
                <i data-lucide="arrow-left" class="w-3.5 h-3.5"></i> <span>เปลี่ยนคน</span>
              </button>
              <div class="flex items-center gap-1.5">
                <button type="button" onclick="window.ROLE_NURSE.openAppointmentSheet('${esc(sel.id)}')" class="h-9 px-3 rounded-2xl bg-[#EBF1F6] text-[#203A3C] font-bold">วันนัดแพทย์</button>
                <button type="button" onclick="window.ROLE_NURSE.openEmergencyById('${esc(sel.id)}')" class="h-9 px-3 rounded-2xl bg-rose-50 text-rose-800 font-bold">การ์ดฉุกเฉิน</button>
              </div>
            </div>

            <div class="flex items-center gap-3 p-3 rounded-2xl bg-[#F2F7FD]">
              ${avatarHTML(sel, 'sm')}
              <div class="min-w-0">
                <h3 class="plp-t-card truncate">${formatStudentNameHTML(sel)}</h3>
                <p class="text-[11px] text-muted tnums">${sel.isDayStudent ? 'ไป-กลับ' : `หอ${esc(sel.dormShort || '')}`}${sel.studyRoom ? ` · ห้องคละ ${esc(sel.studyRoom)}` : ''}</p>
              </div>
            </div>

            ${this.historyLoading ? renderSkeletonListHTML(3) : `
              <div class="space-y-2">
                ${this.historyRowsCache.map(r => `
                  <div class="p-3 rounded-2xl bg-[#F2F7FD] space-y-0.5">
                    <div class="flex items-center justify-between gap-2">
                      <b class="text-ink tnums">${formatThaiDate(r.date)} ${r.time ? `· ${esc(r.time)} น.` : ''}</b>
                      <span class="plp-badge plp-badge-neutral !bg-white">${esc(normalizeCaseStatus(r.status) || '-')}</span>
                    </div>
                    ${(() => {
                      const symMaster = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;
                      const cleaned = parseKnownMultiSelect(r.symptoms, symMaster).filter(s => s && s !== '-' && !/^["'\s,]+$/.test(s));
                      return cleaned.length ? `<p class="font-semibold text-ink">${esc(cleaned.join(' · '))}</p>` : '';
                    })()}
                    ${r.service ? `<p class="text-muted whitespace-pre-line">การดูแล: ${esc(r.service)}</p>` : ''}
                    ${r.hospital ? `<p class="text-rose-700 font-semibold">ส่งต่อ รพ.: ${esc(r.hospital)}</p>` : ''}
                  </div>
                `).join('') || '<p class="text-center text-muted py-4">ไม่พบประวัติย้อนหลัง</p>'}
              </div>
            `}
          </section>
        </div>
      `;
      return;
    }

    const classOptions = [...new Set(this.allStudentsIndex.map(s => resolveStudyRoom(s, s.className)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th'));

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        <section class="soft-card p-4 space-y-2.5">
          <h2 class="plp-t-card text-ink">ค้นหาประวัติการเจ็บป่วยรายบุคคล</h2>
          ${renderSearchBoxHTML({
            id: 'nurseHistorySearchInp',
            value: this.historySearch,
            oninputExpr: 'window.ROLE_NURSE.filterHistoryDom(this.value)',
            placeholder: 'พิมพ์ชื่อเล่น ชื่อจริง หรือห้อง...',
            bgClass: 'bg-[#EBF1F6]'
          })}
          <div class="grid grid-cols-2 gap-2">
            <select onchange="window.ROLE_NURSE.historyDormFilter=this.value;window.ROLE_NURSE.filterHistoryDom(window.ROLE_NURSE.historySearch);" class="plp-select !min-h-[40px] !py-1.5 text-xs font-semibold">
              <option value="all" ${this.historyDormFilter==='all'?'selected':''}>ทุกหอนอน</option>
              ${DORMS.map(dm => `<option value="${dm.id}" ${this.historyDormFilter===dm.id?'selected':''}>หอ${dm.short}</option>`).join('')}
              <option value="day" ${this.historyDormFilter==='day'?'selected':''}>ไป-กลับ</option>
            </select>
            <select onchange="window.ROLE_NURSE.historyClassFilter=this.value;window.ROLE_NURSE.filterHistoryDom(window.ROLE_NURSE.historySearch);" class="plp-select !min-h-[40px] !py-1.5 text-xs font-semibold">
              <option value="all" ${this.historyClassFilter==='all'?'selected':''}>ทุกห้องเรียน</option>
              ${classOptions.map(cn => `<option value="${esc(cn)}" ${this.historyClassFilter===cn?'selected':''}>${esc(cn)}</option>`).join('')}
            </select>
          </div>
        </section>

        <section id="nurseHistoryListBox" class="soft-card overflow-hidden divide-y divide-line/60"></section>
      </div>
    `;
    this.filterHistoryDom(this.historySearch);
  },

  filterHistoryDom(qVal) {
    this.historySearch = qVal || '';
    const box = document.getElementById('nurseHistoryListBox');
    if (!box) return;
    const q = this.historySearch.trim().toLowerCase();
    const list = this.allStudentsIndex.filter(st => {
      if (this.historyDormFilter !== 'all' && st.dormId !== this.historyDormFilter) return false;
      if (this.historyClassFilter !== 'all') {
        const room = resolveStudyRoom(st, st.className);
        if (room !== this.historyClassFilter && st.className !== this.historyClassFilter) return false;
      }
      if (q && !`${st.nickname} ${st.fullName || ''} ${st.fullNameNoTitle} ${st.className} ${st.studyRoom || ''} ${st.dormShort || ''}`.toLowerCase().includes(q)) return false;
      return true;
    }).slice(0, 50);

    box.innerHTML = list.map(st => `
      <button type="button" onclick="window.ROLE_NURSE.openStudentHistoryById('${esc(st.id)}')" class="w-full py-3 px-4 bg-white flex items-center justify-between gap-2 text-left hover:bg-[#F2F7FD] transition">
        <div class="flex items-center gap-2.5 min-w-0">
          ${avatarHTML(st, 'sm')}
          <div class="min-w-0">
            <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
            <p class="text-[11px] text-muted truncate">${st.isDayStudent ? 'ไป-กลับ' : `หอ${esc(st.dormShort || '')}`}${st.studyRoom ? ` · ห้องคละ ${esc(st.studyRoom)}` : ''}</p>
          </div>
        </div>
        <i data-lucide="chevron-right" class="w-4 h-4 text-muted shrink-0"></i>
      </button>
    `).join('') || '<p class="text-center text-muted py-6 bg-white">ไม่พบรายชื่อนักเรียนที่ตรงกับตัวกรอง</p>';
    if (window.lucide) lucide.createIcons();
  },

  async loadHistoryForStudent(sid) {
    this.historyLoading = true;
    this.scheduleAppRender();
    try {
      this.historyRowsCache = await FB.getStudentIllnessHistoryCached(sid, false);
    } catch (_) {
      this.historyRowsCache = [];
    } finally {
      this.historyLoading = false;
      this.scheduleAppRender();
    }
  },

  /* ========================================================================
   * แท็บ 5: สถิติ SAR เต็มรูปแบบ (คืนโครงสร้างเดิม + แก้บั๊กนับยอดโรคเฝ้าระวัง)
   *         และ การกินยาและนอน (เช็กมื้อยาตามเวลาจริง)
   * ======================================================================== */
  getStatsMonthKey() {
    const yCE = (Number(this.statsYearBE) || 2569) - 543;
    const mStr = String((Number(this.statsMonthIdx) || 0) + 1).padStart(2, '0');
    return `${yCE}-${mStr}`;
  },

  getPeriodMonthKeys() {
    const yCE = (Number(this.statsYearBE) || 2569) - 543;
    if (this.statsGranularity === 'month') {
      return [this.getStatsMonthKey()];
    }
    if (this.statsGranularity === 'term') {
      if (this.statsTerm === '1') {
        return [5, 6, 7, 8, 9, 10].map(m => `${yCE}-${String(m).padStart(2, '0')}`);
      }
      return [
        `${yCE}-11`, `${yCE}-12`,
        `${yCE + 1}-01`, `${yCE + 1}-02`, `${yCE + 1}-03`, `${yCE + 1}-04`
      ];
    }
    return [
      ...[5, 6, 7, 8, 9, 10, 11, 12].map(m => `${yCE}-${String(m).padStart(2, '0')}`),
      ...[1, 2, 3, 4].map(m => `${yCE + 1}-${String(m).padStart(2, '0')}`)
    ];
  },

  getStatsRangeISO() {
    const yms = this.getPeriodMonthKeys();
    const firstYm = yms[0];
    const lastYm = yms[yms.length - 1];
    const [ly, lm] = lastYm.split('-').map(Number);
    const lastDay = new Date(ly, lm, 0).getDate();
    const label = this.statsGranularity === 'month'
      ? `${THAI_MONTHS_FULL[this.statsMonthIdx]} ${this.statsYearBE}`
      : this.statsGranularity === 'term'
        ? `ภาคเรียนที่ ${this.statsTerm} ปีการศึกษา ${this.statsYearBE}`
        : `ปีการศึกษา ${this.statsYearBE}`;
    return { start: `${firstYm}-01`, end: `${lastYm}-${String(lastDay).padStart(2, '0')}`, label };
  },

  async invalidateAndRecomputeMonthStats(dateISOs) {
    const arr = Array.isArray(dateISOs) ? dateISOs : [dateISOs];
    const yms = [...new Set(arr.map(d => String(d || '').slice(0, 7)).filter(ym => /^\d{4}-\d{2}$/.test(ym)))];
    if (!yms.length) return;
    const symMaster = this.app?.getCfg()?.symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;

    await Promise.all(yms.map(async ym => {
      delete this.monthlyStatsCache[ym];
      try {
        if (typeof FB.recomputeMonthlyStatsForMonth === 'function') {
          const fresh = await FB.recomputeMonthlyStatsForMonth(ym, symMaster);
          if (fresh) this.monthlyStatsCache[ym] = fresh;
        }
      } catch (_) {}
    }));

    const curYm = this.getStatsMonthKey();
    if (this.monthlyStatsCache[curYm]) {
      this.monthlyStatsDoc = this.monthlyStatsCache[curYm];
    }
    if (this.tab === 'stats' && this.statsSubTab === 'sar') {
      this.scheduleAppRender();
      setTimeout(() => this.renderSarCharts(), 50);
    }
  },

  closeExportMenus() {
    if (!this._pathogenExportMenuOpen && !this._statsExportMenuOpen) return;
    this._pathogenExportMenuOpen = false;
    this._statsExportMenuOpen = false;
    this.app.render();
  },

  togglePathogenExportMenu() {
    this._statsExportMenuOpen = false;
    this._pathogenExportMenuOpen = !this._pathogenExportMenuOpen;
    this.app.render();
  },

  toggleStatsExportMenu() {
    this._pathogenExportMenuOpen = false;
    this._statsExportMenuOpen = !this._statsExportMenuOpen;
    this.app.render();
  },

  getStatsScopeMeta(scope = this.statsScope) {
    if (scope === 'entry_atk') {
      return {
        key: 'entry_atk',
        short: 'รับเข้า รร.',
        full: 'เฉพาะการตรวจ ATK รับเข้าโรงเรียน (รวมกรณีมีอาการร่วม)',
        fileTag: 'รับเข้าโรงเรียน'
      };
    }
    if (scope === 'all') {
      return {
        key: 'all',
        short: 'ทั้งหมด',
        full: 'ทั้งหมด (รวมเคสในโรงเรียนและการตรวจ ATK รับเข้า)',
        fileTag: 'ทั้งหมด'
      };
    }
    return {
      key: 'in_school',
      short: 'ใน รร.',
      full: 'เฉพาะเคสเจ็บป่วยในโรงเรียน (ไม่รวมการตรวจ ATK รับเข้า)',
      fileTag: 'ในโรงเรียน'
    };
  },

  isCaseMatchingStatsScope(c, scope = this.statsScope) {
    if (scope === 'all') return true;
    const symMaster = this.app?.getCfg()?.symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;
    const isEntry = typeof FB.isEntryAtkCase === 'function'
      ? FB.isEntryAtkCase(c, symMaster)
      : (Boolean(c?.preEntry) || (() => {
          const raw = Array.isArray(c?.symptoms) ? c.symptoms.join(' ') : String(c?.symptoms || '');
          const low = raw.toLowerCase();
          return low.includes('รับเข้า') && (low.includes('atk') || low.includes('covid') || low.includes('โควิด'));
        })());
    return scope === 'entry_atk' ? isEntry : !isEntry;
  },

  getScopedStatsSlice(stDoc, scope = this.statsScope) {
    if (!stDoc || stDoc._empty) return null;
    if (scope === 'all') return stDoc;
    if (stDoc.byScope) {
      return scope === 'entry_atk' ? (stDoc.byScope.entryAtk || null) : (stDoc.byScope.inSchool || null);
    }
    // fallback สำหรับเดือนเก่าที่ปิดปีการศึกษาไปแล้ว (ไม่มีเคสดิบใน Firestore ให้คำนวณแยกย้อนหลัง)
    return scope === 'in_school' ? stDoc : null;
  },

  setStatsScope(scope) {
    const next = (scope === 'entry_atk' || scope === 'all') ? scope : 'in_school';
    if (this.statsScope === next) return;
    this.statsScope = next;
    this._statsExportMenuOpen = false;
    this.loadStatsForCurrentPeriod(false);
  },

  async loadStatsForCurrentPeriod(forceRefresh = false) {
    const yms = this.getPeriodMonthKeys();
    const needsScopeUpgrade = (doc) => Boolean(
      doc && !doc._empty && !doc._archivedLegacy && !doc.byScope && (doc.totalVisits ?? doc.totalCases ?? 0) > 0
    );
    const missing = forceRefresh
      ? yms
      : yms.filter(ym => !this.monthlyStatsCache[ym] || (this.statsScope !== 'all' && needsScopeUpgrade(this.monthlyStatsCache[ym])));

    if (missing.length) {
      this.statsLoading = true;
      if (this.tab === 'stats') this.scheduleAppRender();
      const symMaster = this.app.getCfg().symptomsList?.length ? this.app.getCfg().symptomsList : DEFAULT_SYMPTOMS;

      await Promise.all(missing.map(async ym => {
        try {
          let data = null;
          if (forceRefresh && typeof FB.recomputeMonthlyStatsForMonth === 'function') {
            data = await FB.recomputeMonthlyStatsForMonth(ym, symMaster);
          }
          if (!data) {
            data = typeof FB.getMonthlyStatsCached === 'function'
              ? await FB.getMonthlyStatsCached(ym, forceRefresh)
              : await FB.getDocOnce(['infirmaryMonthlyStats', ym]);
          }
          // อัปเกรดเอกสารเดือนเก่าที่ยังไม่มี byScope ครั้งเดียวจบ (ปลอดภัยกับปีที่ปิดปีการศึกษาไปแล้วด้วย preserveIfEmpty)
          if (data && !data.byScope && !data._archivedLegacy && (data.totalVisits ?? data.totalCases ?? 0) > 0 && typeof FB.recomputeMonthlyStatsForMonth === 'function') {
            const upgraded = await FB.recomputeMonthlyStatsForMonth(ym, symMaster, { preserveIfEmpty: true });
            if (upgraded) data = upgraded;
          }
          this.monthlyStatsCache[ym] = data || { ym, _empty: true };
        } catch (_) {
          this.monthlyStatsCache[ym] = { ym, _empty: true };
        }
      }));
      this.statsLoading = false;
    }

    const curYm = this.getStatsMonthKey();
    this.monthlyStatsMonthKey = curYm;
    this.monthlyStatsDoc = this.monthlyStatsCache[curYm] || null;

    if (this.tab === 'stats') {
      this.scheduleAppRender();
      if (this.statsSubTab === 'sar') setTimeout(() => this.renderSarCharts(), 50);
      else this.loadMedsAndSleepStats();
    }
  },

  aggregateStatsForPeriod(scopeOverride = null) {
    const activeScope = scopeOverride || this.statsScope || 'in_school';
    const yms = this.getPeriodMonthKeys();
    const holidays = this.app.getCfg().holidays || [];
    const dormIds = [...DORMS.map(d => d.id), 'day'];
    const dormCnt = {};
    dormIds.forEach(id => { dormCnt[id] = 0; });
    const symCnt = {};
    const diseaseCounts = {};
    const peakHours = { morning: 0, lateMorning: 0, noon: 0, afternoon: 0, afterHours: 0 };
    const freqMap = {};
    const refStats = { opd: 0, dormCare: 0, admit: 0, refer: 0, home: 0, referDurationTotalMins: 0, referDurationCount: 0 };

    let totalVisits = 0, uniqueSum = 0;
    let workDayVisits = 0, workDaysWithData = 0, totalCalendarWorkdays = 0;
    let holidayVisits = 0, holidaysWithData = 0, totalCalendarHolidays = 0;
    let peakDayCount = 0, peakDayISO = '';
    let hasLegacyUnscopedMonths = false;

    const monthlySeries = yms.map(ym => {
      const [yy, mm] = ym.split('-').map(Number);
      const row = { ym, label: `${THAI_MONTHS_SHORT[mm - 1]} ${String(yy + 543).slice(-2)}`, counts: {} };
      dormIds.forEach(id => { row.counts[id] = 0; });
      return row;
    });

    yms.forEach((ym, mIdx) => {
      const [yy, mm] = ym.split('-').map(Number);
      const dLen = new Date(yy, mm, 0).getDate();
      for (let d = 1; d <= dLen; d++) {
        const iso = `${ym}-${String(d).padStart(2, '0')}`;
        if (isHolidayOrWeekend(iso, holidays)) totalCalendarHolidays++;
        else totalCalendarWorkdays++;
      }

      const rawDoc = this.monthlyStatsCache[ym];
      if (!rawDoc || rawDoc._empty) return;
      if (activeScope !== 'all' && !rawDoc.byScope && (rawDoc.totalVisits ?? rawDoc.totalCases ?? 0) > 0) {
        hasLegacyUnscopedMonths = true;
      }

      const stDoc = this.getScopedStatsSlice(rawDoc, activeScope);
      if (!stDoc) return;

      totalVisits += (stDoc.totalVisits ?? stDoc.totalCases ?? 0);
      uniqueSum += (stDoc.uniqueCount || 0);

      dormIds.forEach(id => {
        const v = stDoc.dormCnt?.[id] || 0;
        dormCnt[id] += v;
        monthlySeries[mIdx].counts[id] = v;
      });

      Object.entries(stDoc.symCnt || {}).forEach(([k, v]) => {
        const ck = String(k || '').replace(/[\[\]"'“”‘’`´]/g, '').replace(/^[\s,;:\-]+|[\s,;:\-]+$/g, '').trim();
        if (!ck || ck === '-') return;
        symCnt[ck] = (symCnt[ck] || 0) + v;
      });

      Object.entries(stDoc.diseaseCounts || {}).forEach(([k, v]) => {
        diseaseCounts[k] = (diseaseCounts[k] || 0) + v;
      });

      Object.keys(peakHours).forEach(k => {
        peakHours[k] += (stDoc.peakHours?.[k] || 0);
      });

      (stDoc.frequentVisitors || []).forEach(fv => {
        const key = fv.id || fv.name;
        if (!freqMap[key]) freqMap[key] = { ...fv, count: 0 };
        freqMap[key].count += (fv.count || 0);
      });

      const r = stDoc.refStats || {};
      refStats.opd += (r.opd || 0);
      refStats.dormCare += (r.dormCare || 0);
      refStats.admit += (r.admit || 0);
      refStats.refer += (r.refer || 0);
      refStats.home += (r.home || 0);
      refStats.referDurationTotalMins += (r.referDurationTotalMins || 0);
      refStats.referDurationCount += (r.referDurationCount || 0);

      for (let d = 1; d <= dLen; d++) {
        let dayCnt = Array.isArray(stDoc.dailyTotal) ? (stDoc.dailyTotal[d - 1] || 0) : 0;
        if (!Array.isArray(stDoc.dailyTotal) && stDoc.dailyStack) {
          dormIds.forEach(id => { dayCnt += (stDoc.dailyStack[id]?.[d - 1] || 0); });
        }
        if (dayCnt > 0) {
          const iso = `${ym}-${String(d).padStart(2, '0')}`;
          if (dayCnt > peakDayCount) { peakDayCount = dayCnt; peakDayISO = iso; }
          if (isHolidayOrWeekend(iso, holidays)) {
            holidayVisits += dayCnt;
            holidaysWithData++;
          } else {
            workDayVisits += dayCnt;
            workDaysWithData++;
          }
        }
      }
    });

    const topStudentsList = Object.values(freqMap).sort((a, b) => b.count - a.count).slice(0, 3);
    const peakDayLabel = peakDayISO ? `${formatThaiDate(peakDayISO)} (${peakDayCount} ครั้ง)` : '-';
    const refAvgMins = refStats.referDurationCount ? Math.round(refStats.referDurationTotalMins / refStats.referDurationCount) : 0;
    const singleRawDoc = yms.length === 1 ? (this.monthlyStatsCache[yms[0]] || null) : null;
    const singleScopedSlice = singleRawDoc ? this.getScopedStatsSlice(singleRawDoc, activeScope) : null;
    const singleDoc = singleRawDoc
      ? { ym: singleRawDoc.ym, daysInMonth: singleRawDoc.daysInMonth, ...(singleScopedSlice || {}) }
      : null;

    return {
      scope: activeScope,
      yms,
      totalVisits,
      uniqueCount: uniqueSum,
      dormCnt,
      symCnt,
      diseaseCounts,
      peakHours,
      refStats,
      refAvgMins,
      workDayVisits,
      workDaysWithData,
      totalCalendarWorkdays,
      holidayVisits,
      holidaysWithData,
      totalCalendarHolidays,
      peakDayISO,
      peakDayCount,
      peakDayLabel,
      topStudentsList,
      monthlySeries,
      singleDoc,
      hasLegacyUnscopedMonths
    };
  },

  async loadMedsAndSleepStats() {
    if (this._medsWeekLoaded === this.dateISO) return;
    this._medsWeekLoaded = this.dateISO;
    await this.ensureAllMedicalLoaded();
    const wkId = getWeekId(this.dateISO);
    const sleepMap = {};
    const privMap = {};
    await Promise.all(DORMS.map(async dm => {
      const [sDoc, pDoc] = await Promise.all([
        FB.getDocOnce(['sleepLogs', `${wkId}_${dm.id}`]).catch(() => null),
        FB.getDocOnce(['dailyDormPrivate', `${this.dateISO}_${dm.id}`]).catch(() => null)
      ]);
      if (sDoc) sleepMap[dm.id] = sDoc;
      if (pDoc) privMap[dm.id] = pDoc;
    }));
    this.sleepWeekDocs = sleepMap;
    this.dormPrivWeekDocs = privMap;
    if (this.tab === 'stats' && this.statsSubTab === 'meds') this.scheduleAppRender();
  },

  renderStatsTab(root) {
    const isMonth = this.statsGranularity === 'month';
    const range = this.getStatsRangeISO();
    const agg = this.aggregateStatsForPeriod();

    const avgWorkOpen = agg.workDaysWithData ? (agg.workDayVisits / agg.workDaysWithData).toFixed(2) : '0.00';
    const avgHolOpen = agg.holidaysWithData ? (agg.holidayVisits / agg.holidaysWithData).toFixed(2) : '0.00';
    const avgWorkAll = agg.totalCalendarWorkdays ? (agg.workDayVisits / agg.totalCalendarWorkdays).toFixed(2) : '0.00';
    const avgHolAll = agg.totalCalendarHolidays ? (agg.holidayVisits / agg.totalCalendarHolidays).toFixed(2) : '0.00';

    const peakSlots = [
      { lbl: 'เช้า', sub: '06.00-09.00', cnt: agg.peakHours.morning || 0 },
      { lbl: 'สาย', sub: '09.00-12.00', cnt: agg.peakHours.lateMorning || 0 },
      { lbl: 'เที่ยง', sub: '12.00-14.00', cnt: agg.peakHours.noon || 0 },
      { lbl: 'บ่าย', sub: '14.00-17.00', cnt: agg.peakHours.afternoon || 0 },
      { lbl: 'นอกเวลา', sub: 'หลัง 17.00', cnt: agg.peakHours.afterHours || 0 }
    ];
    const maxPeak = Math.max(1, ...peakSlots.map(p => p.cnt));

    const allSymRows = Object.entries(agg.symCnt).sort((a, b) => b[1] - a[1]);
    const topSymRows = this.sarShowAllSymptoms ? allSymRows : allSymRows.slice(0, 8);
    const maxSymCnt = Math.max(1, ...allSymRows.map(x => x[1]));

    const scopeMeta = this.getStatsScopeMeta();
    const livePathogenMap = {};
    this.getNormalizedPathogenEvents()
      .filter(ev => {
        if (ev.date < range.start || ev.date > range.end) return false;
        if (this.statsScope === 'in_school') return !ev.preEntry;
        if (this.statsScope === 'entry_atk') return Boolean(ev.preEntry);
        return true;
      })
      .forEach(ev => {
        ev.diseases.forEach(dis => {
          livePathogenMap[dis] = (livePathogenMap[dis] || 0) + 1;
        });
      });
    const pathogenMap = { ...agg.diseaseCounts };
    Object.entries(livePathogenMap).forEach(([dis, cnt]) => {
      pathogenMap[dis] = Math.max(pathogenMap[dis] || 0, cnt);
    });
    const pathogenEntries = Object.entries(pathogenMap).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    const pathogenCardTitle = this.statsScope === 'entry_atk'
      ? 'สรุปโรคระบาด / โรคติดต่อ (รับเข้า รร.)'
      : this.statsScope === 'all'
        ? 'สรุปโรคระบาด / โรคติดต่อ (ทั้งหมด)'
        : 'สรุปโรคระบาด / โรคติดต่อในโรงเรียน';

    root.innerHTML = `
      <div class="space-y-4 text-xs">
        <div class="bg-[#EBF1F6] p-1 rounded-2xl grid grid-cols-2 gap-1">
          <button type="button" onclick="window.ROLE_NURSE.statsSubTab='sar';window.APP.render();setTimeout(()=>window.ROLE_NURSE.renderSarCharts(),40);" class="py-2 rounded-xl font-bold transition ${this.statsSubTab==='sar'?'bg-white text-ink plp-elevated':'text-muted'}">สถิติ</button>
          <button type="button" onclick="window.ROLE_NURSE.statsSubTab='meds';window.ROLE_NURSE.loadMedsAndSleepStats();window.APP.render();" class="py-2 rounded-xl font-bold transition ${this.statsSubTab==='meds'?'bg-white text-ink plp-elevated':'text-muted'}">การกินยาและนอน</button>
        </div>

        ${this.statsSubTab === 'meds' ? this.renderMedsAndSleepSubTabHTML() : `
          ${this._statsExportMenuOpen ? `<div onclick="window.ROLE_NURSE.closeExportMenus()" class="fixed inset-0 z-30"></div>` : ''}
          <section class="soft-card p-3 space-y-2 min-w-0 max-w-full relative ${this._statsExportMenuOpen ? 'z-40' : ''}">
            <!-- แถว 1: ช่วงเวลา (Dropdown) + เดือน/เทอม/ปี + ปุ่มส่งออก ▾ -->
            <div class="flex items-center gap-1.5 min-w-0">
              <select onchange="window.ROLE_NURSE.statsGranularity=this.value;window.ROLE_NURSE.loadStatsForCurrentPeriod();" class="h-9 bg-[#F2F7FD] rounded-xl px-2 text-[11.5px] font-bold text-ink outline-none shrink-0">
                <option value="month" ${this.statsGranularity==='month'?'selected':''}>รายเดือน</option>
                <option value="term" ${this.statsGranularity==='term'?'selected':''}>ภาคเรียน</option>
                <option value="year" ${this.statsGranularity==='year'?'selected':''}>ปีการศึกษา</option>
              </select>

              ${this.statsGranularity === 'month' ? `
                <select onchange="window.ROLE_NURSE.statsMonthIdx=Number(this.value);window.ROLE_NURSE.loadStatsForCurrentPeriod();" class="flex-1 min-w-0 h-9 bg-[#F2F7FD] rounded-xl px-2 font-semibold text-ink outline-none text-[11.5px]">
                  ${THAI_MONTHS_FULL.map((mn, idx) => `<option value="${idx}" ${this.statsMonthIdx===idx?'selected':''}>${mn}</option>`).join('')}
                </select>
                <input type="number" value="${this.statsYearBE}" onchange="window.ROLE_NURSE.statsYearBE=Number(this.value)||2569;window.ROLE_NURSE.loadStatsForCurrentPeriod();" class="w-[58px] shrink-0 h-9 bg-[#F2F7FD] rounded-xl px-1.5 font-semibold text-ink outline-none tnums text-center text-[11.5px]" />
              ` : this.statsGranularity === 'term' ? `
                <select onchange="window.ROLE_NURSE.statsTerm=this.value;window.ROLE_NURSE.loadStatsForCurrentPeriod();" class="flex-1 min-w-0 h-9 bg-[#F2F7FD] rounded-xl px-2 font-semibold text-ink outline-none text-[11.5px]">
                  <option value="1" ${this.statsTerm==='1'?'selected':''}>เทอม 1</option>
                  <option value="2" ${this.statsTerm==='2'?'selected':''}>เทอม 2</option>
                </select>
                <input type="number" value="${this.statsYearBE}" onchange="window.ROLE_NURSE.statsYearBE=Number(this.value)||2569;window.ROLE_NURSE.loadStatsForCurrentPeriod();" class="w-[58px] shrink-0 h-9 bg-[#F2F7FD] rounded-xl px-1.5 font-semibold text-ink outline-none tnums text-center text-[11.5px]" />
              ` : `
                <input type="number" value="${this.statsYearBE}" onchange="window.ROLE_NURSE.statsYearBE=Number(this.value)||2569;window.ROLE_NURSE.loadStatsForCurrentPeriod();" class="flex-1 min-w-0 h-9 bg-[#F2F7FD] rounded-xl px-2.5 font-semibold text-ink outline-none tnums text-center text-[11.5px]" />
              `}

              <div class="relative shrink-0">
                <button type="button" onclick="window.ROLE_NURSE.toggleStatsExportMenu()" class="h-9 px-2.5 rounded-xl bg-[#203A3C] text-white font-bold text-[11.5px] inline-flex items-center gap-1 active:scale-95 transition">
                  <i data-lucide="share" class="w-3.5 h-3.5"></i>
                  <span>ส่งออก</span>
                  <i data-lucide="chevron-down" class="w-3 h-3 opacity-80"></i>
                </button>
                ${this._statsExportMenuOpen ? `
                  <div class="absolute right-0 mt-1.5 w-48 rounded-2xl bg-white border border-line shadow-xl py-1.5 z-40 text-xs">
                    <button type="button" onclick="window.ROLE_NURSE.closeExportMenus();window.ROLE_NURSE.openNurseSarWordSheet();" ${this.exportingWord ? 'disabled' : ''} class="w-full px-3.5 py-2.5 text-left font-semibold text-ink hover:bg-[#F2F7FD] flex items-center gap-2.5">
                      <i data-lucide="file-text" class="w-4 h-4 text-[#2B79AE] shrink-0"></i><span>${this.exportingWord ? 'กำลังสร้าง Word...' : 'รายงาน Word (.docx)'}</span>
                    </button>
                    <button type="button" onclick="window.ROLE_NURSE.closeExportMenus();window.ROLE_NURSE.exportNurseExcel();" ${this.exportingExcel ? 'disabled' : ''} class="w-full px-3.5 py-2.5 text-left font-semibold text-ink hover:bg-[#F2F7FD] flex items-center gap-2.5">
                      <i data-lucide="file-spreadsheet" class="w-4 h-4 text-[#203A3C] shrink-0"></i><span>${this.exportingExcel ? 'กำลังสร้าง Excel...' : 'ไฟล์ Excel (.xlsx)'}</span>
                    </button>
                    <div class="my-1 border-t border-line/60"></div>
                    <button type="button" onclick="window.ROLE_NURSE.closeExportMenus();window.ROLE_NURSE.loadStatsForCurrentPeriod(true);" ${this.statsLoading ? 'disabled' : ''} class="w-full px-3.5 py-2.5 text-left font-semibold text-muted hover:bg-[#F2F7FD] flex items-center gap-2.5">
                      <i data-lucide="refresh-cw" class="w-4 h-4 shrink-0 ${this.statsLoading ? 'animate-spin' : ''}"></i><span>อัปเดตสถิติล่าสุด</span>
                    </button>
                  </div>
                ` : ''}
              </div>
            </div>

            <!-- แถว 2: ขอบเขตเคส 3 ปุ่ม (ใน รร. | รับเข้า รร. | ทั้งหมด) -->
            <div class="bg-[#F2F7FD] p-1 rounded-xl grid grid-cols-3 gap-1">
              ${[['in_school','ใน รร.'],['entry_atk','รับเข้า รร.'],['all','ทั้งหมด']].map(([sk, sl]) => `
                <button type="button" onclick="window.ROLE_NURSE.setStatsScope('${sk}')" class="h-7 rounded-lg font-bold text-[11px] transition ${this.statsScope===sk ? 'bg-white text-ink shadow-sm' : 'text-muted'}">${sl}</button>
              `).join('')}
            </div>

            ${agg.hasLegacyUnscopedMonths ? `
              <p class="text-[10.5px] text-amber-800 bg-amber-50/80 rounded-xl px-2.5 py-1.5 leading-snug">บางเดือนเป็นข้อมูลปีเก่าที่ปิดปีการศึกษาแล้ว จึงแสดงยอดรวมเดิมของเดือนนั้นไว้ค่ะ</p>
            ` : ''}
          </section>

          ${this.statsLoading ? renderSkeletonListHTML(3) : `
            <div class="grid grid-cols-2 gap-3 tnums">
              <div class="rounded-[24px] p-4 bg-[#203A3C] text-white plp-elevated">
                <p class="text-[11.5px] text-white/75">${isMonth ? 'เจ็บป่วย (รายคน)' : 'สะสมรายคน'}</p>
                <p class="font-bold text-2xl mt-1">${agg.uniqueCount} <span class="text-xs font-normal text-white/75">คน</span></p>
              </div>
              <div class="rounded-[24px] p-4 bg-[#3F8897] text-white plp-elevated">
                <p class="text-[11.5px] text-white/80">รับบริการทั้งหมด</p>
                <p class="font-bold text-2xl mt-1">${agg.totalVisits} <span class="text-xs font-normal text-white/80">ครั้ง</span></p>
              </div>
            </div>

            <div class="grid grid-cols-2 gap-3 tnums">
              <div class="soft-card p-4">
                <p class="text-[11.5px] text-muted">วันทำการ (${agg.workDaysWithData} วัน)</p>
                <p class="font-bold text-2xl text-[#2B79AE] mt-1">${agg.workDayVisits} <span class="text-xs font-normal text-muted">ครั้ง</span></p>
                <p class="text-[11px] text-muted mt-1">เฉลี่ยวันเปิด ${avgWorkOpen} · ทุกวัน ${avgWorkAll}</p>
              </div>
              <div class="soft-card p-4">
                <p class="text-[11.5px] text-muted">วันหยุด (${agg.holidaysWithData} วัน)</p>
                <p class="font-bold text-2xl text-[#B35C16] mt-1">${agg.holidayVisits} <span class="text-xs font-normal text-muted">ครั้ง</span></p>
                <p class="text-[11px] text-muted mt-1">เฉลี่ยวันเปิด ${avgHolOpen} · ทุกวัน ${avgHolAll}</p>
              </div>
            </div>

            <section class="soft-card p-4 space-y-2.5 tnums">
              <div class="flex justify-between gap-2"><span class="text-muted">วันที่มีเคสมากสุด</span><b class="text-[#2B79AE] text-right">${esc(agg.peakDayLabel)}</b></div>
              <div class="pt-1 border-t border-line/60 space-y-1">
                <p class="text-muted font-semibold">นักเรียนใช้บริการมากสุด (Top 3)</p>
                ${(agg.topStudentsList || []).length ? agg.topStudentsList.map((s, idx) => `
                  <div class="flex justify-between gap-2">
                    <span class="text-ink truncate">${idx + 1}. ${esc(s.name)} <span class="text-muted">${esc(s.className || '')}</span></span>
                    <b class="text-[#203A3C] shrink-0">${s.count} ครั้ง</b>
                  </div>
                `).join('') : '<p class="text-muted">-</p>'}
              </div>
            </section>

            <section class="soft-card p-4 bg-rose-50/55 space-y-2">
              <h3 class="plp-t-card text-rose-900">${esc(pathogenCardTitle)}</h3>
              ${pathogenEntries.length ? `
                <div class="flex flex-wrap gap-1.5">
                  ${pathogenEntries.map(([k, v]) => `<span class="plp-badge plp-badge-red !bg-white tnums">${esc(k)}: ${v} ราย</span>`).join('')}
                </div>
              ` : '<p class="text-muted">ไม่พบรายงานโรคระบาด/โรคติดต่อในช่วงเวลานี้</p>'}
            </section>

            <section class="soft-card p-4 space-y-2.5">
              <div class="flex items-center justify-between gap-2">
                <h3 class="plp-t-card text-ink">รายหอนอน</h3>
                <span class="text-[11px] text-muted tnums">รวม ${agg.totalVisits} ครั้ง</span>
              </div>
              <div class="relative w-full max-w-full h-52 overflow-hidden"><canvas id="nurseDormChart"></canvas></div>
            </section>

            <section id="nurseSarDailySection" class="soft-card p-4 space-y-3">
              ${this.renderSarDailySectionHTML(agg, isMonth)}
            </section>

            <section class="soft-card p-4 space-y-2.5 tnums">
              <h3 class="plp-t-card text-ink">ข้อมูลการดูแลและส่งต่อ</h3>
              <div class="grid grid-cols-2 gap-2">
                <div class="p-3 rounded-2xl bg-[#F2F7FD] flex items-center justify-between"><span class="text-ink">ไป-กลับเรือนพยบ.</span><b class="text-sm text-[#2B79AE]">${agg.refStats.opd || 0}</b></div>
                <div class="p-3 rounded-2xl bg-[#FCF2E8] flex items-center justify-between"><span class="text-ink">ดูแลที่เรือนนอน</span><b class="text-sm text-[#B35C16]">${agg.refStats.dormCare || 0}</b></div>
                <div class="p-3 rounded-2xl bg-[#F2F7FD] flex items-center justify-between"><span class="text-ink">นอน/พักสังเกต</span><b class="text-sm text-ink">${agg.refStats.admit || 0}</b></div>
                <div class="p-3 rounded-2xl bg-[#F2EFFB] flex items-center justify-between"><span class="text-ink">ส่งกลับบ้าน</span><b class="text-sm text-[#7A5EC2]">${agg.refStats.home || 0}</b></div>
              </div>
              <button type="button" onclick="window.ROLE_NURSE.openReferListSheet()" class="w-full p-3 rounded-2xl bg-[#FCEEEF] flex items-center justify-between text-[#9A313F] font-semibold active:scale-[0.99] transition">
                <span>ส่งต่อโรงพยาบาล</span>
                <span class="flex items-center gap-1"><b class="text-sm tnums">${agg.refStats.refer || 0} ครั้ง</b><i data-lucide="chevron-right" class="w-4 h-4"></i></span>
              </button>
              ${agg.refStats.referDurationCount ? `
                <p class="text-[11px] text-muted">เวลาส่งต่อ รพ. เฉลี่ย ${formatDurationThai(agg.refAvgMins)} · รวม ${formatDurationThai(agg.refStats.referDurationTotalMins)}</p>
              ` : ''}
            </section>

            <section class="soft-card p-4 space-y-2.5 tnums">
              <div class="flex items-center justify-between gap-2">
                <h3 class="plp-t-card text-ink">ช่วงเวลาที่เคสหนาแน่น</h3>
                <div class="flex items-center gap-1 text-[10px] text-muted shrink-0">
                  <span>น้อย</span>
                  ${WATERLILY_HEAT_LEVELS.map(lv => `<span class="w-2.5 h-2.5 rounded-sm" style="background:${lv.bg};"></span>`).join('')}
                  <span>มาก</span>
                </div>
              </div>
              <div class="grid grid-cols-5 gap-1 text-center">
                ${peakSlots.map(ps => {
                  const st = getWaterlilyHeatStyle(ps.cnt, maxPeak);
                  return `
                    <div class="py-2.5 px-1 rounded-2xl transition" style="background:${st.bg};color:${st.fg};">
                      <p class="font-extrabold text-base leading-none">${ps.cnt}</p>
                      <p class="text-[10px] font-semibold mt-1">${ps.lbl}</p>
                      <p class="text-[8.5px] opacity-80 leading-tight mt-0.5">${ps.sub}</p>
                    </div>
                  `;
                }).join('')}
              </div>
            </section>

            <section class="soft-card p-4 space-y-2.5 tnums">
              <div class="flex items-center justify-between gap-2">
                <h3 class="plp-t-card text-ink">อันดับกลุ่มอาการ</h3>
                ${allSymRows.length > 8 ? `
                  <button type="button" onclick="window.ROLE_NURSE.sarShowAllSymptoms=!window.ROLE_NURSE.sarShowAllSymptoms;window.APP.render();" class="text-[11px] font-bold text-[#3F8897]">
                    ${this.sarShowAllSymptoms ? 'ย่อเหลือ 8 อันดับ' : `ดูครบทั้ง ${allSymRows.length} กลุ่ม`}
                  </button>
                ` : ''}
              </div>
              ${topSymRows.map(([sym, cnt], idx) => {
                const pct = Math.max(8, Math.round((cnt / maxSymCnt) * 100));
                const barCol = idx === 0 ? '#203A3C' : idx === 1 ? '#3F8897' : '#7AAAB4';
                return `
                  <div class="space-y-1">
                    <div class="flex justify-between text-xs gap-2"><span class="font-semibold text-ink">${idx + 1}. ${esc(sym)}</span><b class="shrink-0">${cnt}</b></div>
                    <div class="w-full h-2 rounded-full bg-[#EBF1F6] overflow-hidden"><div class="h-full rounded-full" style="width:${pct}%;background:${barCol};"></div></div>
                  </div>
                `;
              }).join('') || '<p class="text-muted">ยังไม่มีข้อมูลอาการในช่วงเวลานี้</p>'}
            </section>
          `}
        `}
      </div>
    `;

    if (this.statsSubTab === 'sar' && !this.statsLoading) {
      setTimeout(() => this.renderSarCharts(), 40);
    }
  },

  renderMedsAndSleepSubTabHTML() {
    const incompleteMeds = [];
    const lowSleepList = [];
    const isPastDay = this.dateISO < todayISO();
    const curHHMM = nowHHMM();

    const mealsToCheck = [];
    if (isPastDay || curHHMM >= '09:00') mealsToCheck.push({ key: 'morning', label: 'เช้า' });
    if (isPastDay || curHHMM >= '13:30') mealsToCheck.push({ key: 'afternoon', label: 'กลางวัน' });
    if (isPastDay || curHHMM >= '19:00') mealsToCheck.push({ key: 'evening', label: 'เย็น' });
    if (isPastDay || curHHMM >= '21:30') mealsToCheck.push({ key: 'bedtime', label: 'ก่อนนอน' });

    this.allStudentsIndex.forEach(st => {
      if (st.isDayStudent) return;
      const pub = this.dormPubTodayMap[st.dormId] || {};
      if ((pub.statuses?.[st.id] || 'IN_SCHOOL') === 'AT_HOME') return;

      const priv = this.dormPrivWeekDocs[st.dormId] || {};
      const meds = priv.medLogs || {};
      const activeMeds = this.allMedicalMap[st.id]?.activeMeds || [];
      const missedMeals = [];

      mealsToCheck.forEach(m => {
        const hasScheduledDose = activeMeds.some(am => am.doses && am.doses[m.key]);
        if (hasScheduledDose && meds[m.key]?.[st.id] !== 'กินแล้ว') {
          missedMeals.push(m.label);
        }
      });

      if (missedMeals.length) {
        incompleteMeds.push({ st, detail: `ยังไม่กินมื้อ${missedMeals.join(', ')}` });
      }

      const sleepDoc = this.sleepWeekDocs[st.dormId] || {};
      const sl = sleepDoc.entriesByDate?.[this.dateISO]?.[st.id] || sleepDoc.entries?.[st.id] || priv.sleepEntries?.[st.id];
      const minHrs = this.getMinSleepHoursForStudent(st);
      if (sl && typeof sl.hours === 'number' && sl.hours < minHrs) {
        lowSleepList.push({ st, detail: `นอน ${sl.hours} ชม.` });
      }
    });

    const showMed = this.medsFilterType === 'all' || this.medsFilterType === 'med';
    const showSleep = this.medsFilterType === 'all' || this.medsFilterType === 'sleep';

    return `
      <div class="space-y-4">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="flex gap-1.5 flex-wrap">
            ${[['all','ทั้งหมด'],['med','กินยาไม่ครบ'],['sleep','นอนต่ำกว่าเกณฑ์']].map(([k, l]) => `
              <button type="button" onclick="window.ROLE_NURSE.medsFilterType='${k}';window.APP.render();" class="h-8 px-3 rounded-full text-[11px] font-bold transition ${this.medsFilterType===k ? 'bg-[#203A3C] text-white' : 'bg-white text-ink'}">${l}</button>
            `).join('')}
          </div>
          <button type="button" onclick="window.ROLE_NURSE.openSleepExportSheet()" ${this.exportingSleep ? 'disabled' : ''} class="h-8 px-3 rounded-full bg-[#203A3C] text-white font-bold text-[11px] inline-flex items-center gap-1.5 shrink-0 active:scale-95 transition">
            <i data-lucide="file-spreadsheet" class="w-3.5 h-3.5"></i>
            <span>${this.exportingSleep ? 'กำลังส่งออก...' : 'ส่งออกเวลานอน'}</span>
          </button>
        </div>

        ${showMed ? `
          <section class="soft-card p-4 space-y-2.5">
            <div class="flex items-center justify-between gap-2">
              <h3 class="plp-t-card text-ink tnums">นักเรียนกินยาไม่ครบ (${incompleteMeds.length})</h3>
              <span class="text-[10.5px] text-muted">${mealsToCheck.length ? `เช็กมื้อ: ${mealsToCheck.map(m => m.label).join('·')}` : 'ยังไม่ถึงเวลาเช็กมื้อเช้า'}</span>
            </div>
            ${incompleteMeds.map(({ st, detail }) => `
              <div class="p-3 rounded-2xl bg-[#F2F7FD] flex items-center justify-between gap-2">
                <div class="flex items-center gap-2.5 min-w-0">
                  ${avatarHTML(st, 'sm')}
                  <div class="min-w-0">
                    <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
                    <p class="text-[11px] text-muted truncate">หอ${esc(st.dormShort || '')}</p>
                  </div>
                </div>
                <span class="plp-badge plp-badge-red shrink-0">${esc(detail)}</span>
              </div>
            `).join('') || '<p class="text-center text-muted py-3">ครบทุกคน ✓</p>'}
          </section>
        ` : ''}

        ${showSleep ? `
          <section class="soft-card p-4 space-y-2.5">
            <h3 class="plp-t-card text-ink tnums">นักเรียนนอนต่ำกว่าเกณฑ์ (${lowSleepList.length})</h3>
            ${lowSleepList.map(({ st, detail }) => `
              <div class="p-3 rounded-2xl bg-[#F2F7FD] flex items-center justify-between gap-2">
                <div class="flex items-center gap-2.5 min-w-0">
                  ${avatarHTML(st, 'sm')}
                  <div class="min-w-0">
                    <p class="plp-t-card truncate">${formatStudentNameHTML(st)}</p>
                    <p class="text-[11px] text-muted truncate">หอ${esc(st.dormShort || '')}</p>
                  </div>
                </div>
                <span class="plp-badge plp-badge-amber shrink-0 tnums">${esc(detail)}</span>
              </div>
            `).join('') || '<p class="text-center text-muted py-3">ไม่มีรายการ</p>'}
          </section>
        ` : ''}
      </div>
    `;
  },

  /* ========================================================================
   * ส่งออกรายงานเวลานอนของนักเรียน (.xlsx แบบ B — SheetJS พร้อมสูตรและแยกแท็บ ป.1–ม.6 / หอนอน)
   * - เกณฑ์ตามอายุ: 6–12 ปี >= 9 ชม./วัน · 13–18 ปี >= 8 ชม./วัน (เกินเกณฑ์บนนับรวมเป็น นอนเพียงพอ)
   * - กรณีเด็กหอไม่มีบันทึก ส.–อา. (กลับบ้านวันหยุด) เติมค่า Default จากหน้าตั้งค่าแอดมินอัตโนมัติ
   * ======================================================================== */
  getMinSleepHoursForStudent(st) {
    if (!st) return 9;
    const rawAge = Number(st.age);
    if (!isNaN(rawAge) && rawAge >= 3 && rawAge <= 25) {
      return rawAge <= 12 ? 9 : 8;
    }
    const bRaw = String(st.birthDate || st.dob || '').trim();
    if (bRaw) {
      let yCE = 0, m = 1, d = 1;
      if (/^\d{4}-\d{1,2}-\d{1,2}/.test(bRaw)) {
        const parts = bRaw.slice(0, 10).split('-').map(Number);
        yCE = parts[0] > 2400 ? parts[0] - 543 : parts[0];
        m = parts[1] || 1;
        d = parts[2] || 1;
      } else if (/^\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4}/.test(bRaw)) {
        const parts = bRaw.split(/[\/\-]/).map(Number);
        d = parts[0] || 1;
        m = parts[1] || 1;
        yCE = parts[2] > 2400 ? parts[2] - 543 : parts[2];
      }
      if (yCE >= 1990 && yCE <= new Date().getFullYear()) {
        const now = new Date();
        let calcAge = now.getFullYear() - yCE;
        if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) calcAge--;
        if (calcAge >= 3 && calcAge <= 25) return calcAge <= 12 ? 9 : 8;
      }
    }
    const cls = String(st.className || '').replace(/\s+/g, '');
    if (/^ม\./.test(cls)) return 8;
    return 9;
  },

  extractSleepGradeTab(className) {
    const s = String(className || '').replace(/\s+/g, '');
    const m = s.match(/^(ป\.[1-6]|ม\.[1-6])/);
    return m ? m[1] : 'อื่นๆ';
  },

  parseHHMMToMins(hhmm) {
    const s = String(hhmm || '').trim();
    const m = s.match(/^(\d{1,2}):(\d{2})/);
    if (!m) return null;
    const h = Number(m[1]);
    const mm = Number(m[2]);
    if (isNaN(h) || isNaN(mm) || h < 0 || h > 23 || mm < 0 || mm > 59) return null;
    return h * 60 + mm;
  },

  averageCircularMinutes(minsList) {
    const valid = (minsList || []).filter(v => typeof v === 'number' && !isNaN(v));
    if (!valid.length) return null;
    if (valid.every(v => v === valid[0])) return ((valid[0] % 1440) + 1440) % 1440;
    let sumSin = 0, sumCos = 0;
    valid.forEach(m => {
      const rad = (m / 1440) * 2 * Math.PI;
      sumSin += Math.sin(rad);
      sumCos += Math.cos(rad);
    });
    let angle = Math.atan2(sumSin, sumCos);
    if (angle < 0) angle += 2 * Math.PI;
    const avg = Math.round((angle / (2 * Math.PI)) * 1440) % 1440;
    return avg;
  },

  pickModeMood(moodArr, fallback = 'ปกติ') {
    const clean = (moodArr || []).map(x => String(x || '').trim()).filter(Boolean);
    if (!clean.length) return fallback;
    const cnt = {};
    clean.forEach(m => { cnt[m] = (cnt[m] || 0) + 1; });
    const sorted = Object.entries(cnt).sort((a, b) => b[1] - a[1]);
    return sorted[0]?.[0] || fallback;
  },

  openSleepExportSheet() {
    const now = new Date();
    this._sleepExportDraft = {
      rangeMode: '7d',           // '7d' | 'month'
      endDate: this.dateISO || todayISO(),
      monthIdx: this.statsMonthIdx ?? now.getMonth(),
      yearBE: this.statsYearBE || (now.getFullYear() + 543),
      groupBy: 'grade',          // 'grade' | 'dorm'
      includeDayStudents: true,
      fillMissingWeekdayDefault: false,
      hideEmptyTabs: false
    };
    this.renderSleepExportSheet();
  },

  getSleepExportDateRange() {
    const d = this._sleepExportDraft || {};
    const today = todayISO();
    if (d.rangeMode === 'month') {
      const yCE = (Number(d.yearBE) || (new Date().getFullYear() + 543)) - 543;
      const mIdx = Math.max(0, Math.min(11, Number(d.monthIdx) || 0));
      const mNum = mIdx + 1;
      const lastDay = new Date(yCE, mNum, 0).getDate();
      const ym = `${yCE}-${String(mNum).padStart(2, '0')}`;
      const start = `${ym}-01`;
      let end = `${ym}-${String(lastDay).padStart(2, '0')}`;
      if (end > today && start <= today) end = today;
      return {
        start,
        end,
        monthLabel: `${THAI_MONTHS_FULL[mIdx]} ${yCE + 543}`,
        periodTitle: `ประจำเดือน${THAI_MONTHS_FULL[mIdx]} ${yCE + 543}`,
        fileTag: `${ym}`
      };
    }
    const end = d.endDate || today;
    const start = addDaysISO(end, -6);
    const [ey, em] = end.split('-').map(Number);
    return {
      start,
      end,
      monthLabel: `${THAI_MONTHS_FULL[(em || 1) - 1]} ${(ey || 2026) + 543}`,
      periodTitle: `รอบ 7 วัน (${formatThaiDate(start)} – ${formatThaiDate(end)})`,
      fileTag: `7d_${start}_${end}`
    };
  },

  pickSleepExportEndDate() {
    openThaiDatePicker({
      value: this._sleepExportDraft?.endDate || todayISO(),
      max: todayISO(),
      title: 'วันสุดท้ายของรอบ 7 วัน',
      onSelect: (iso) => {
        if (!this._sleepExportDraft) return;
        this._sleepExportDraft.endDate = iso;
        this.renderSleepExportSheet();
      }
    });
  },

  renderSleepExportSheet() {
    const d = this._sleepExportDraft;
    if (!d) return;
    const cfg = this.app.getCfg();
    const wkdayBed = cfg.weekdayBed || '21:00';
    const wkdayWake = cfg.weekdayWake || '06:00';
    const wkndBed = cfg.weekendBed || '22:00';
    const wkndWake = cfg.weekendWake || '07:00';
    const rng = this.getSleepExportDateRange();

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="plp-t-section text-ink truncate">ส่งออกรายงานเวลานอน (.xlsx)</h3>
          <p class="text-xs text-muted truncate">คอลัมน์ A–L ตรงแม่แบบพร้อมสูตรคำนวณ Excel</p>
        </div>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>

      <div class="p-4 space-y-3.5 overflow-y-auto flex-1 text-xs">
        <div class="space-y-1.5">
          <label class="plp-label">ช่วงข้อมูลที่นำมาเฉลี่ย</label>
          <div class="bg-[#F2F7FD] p-1 rounded-xl grid grid-cols-2 gap-1">
            <button type="button" onclick="window.ROLE_NURSE._sleepExportDraft.rangeMode='7d';window.ROLE_NURSE.renderSleepExportSheet();" class="h-8 rounded-lg font-bold text-[11.5px] transition ${d.rangeMode==='7d'?'bg-white text-ink shadow-sm':'text-muted'}">7 วันล่าสุด (แนะนำ)</button>
            <button type="button" onclick="window.ROLE_NURSE._sleepExportDraft.rangeMode='month';window.ROLE_NURSE.renderSleepExportSheet();" class="h-8 rounded-lg font-bold text-[11.5px] transition ${d.rangeMode==='month'?'bg-white text-ink shadow-sm':'text-muted'}">รายเดือน</button>
          </div>

          ${d.rangeMode === '7d' ? `
            <button type="button" onclick="window.ROLE_NURSE.pickSleepExportEndDate()" class="plp-picker-btn w-full tnums">
              <span>${formatThaiDate(rng.start)} – ${formatThaiDate(rng.end)}</span>
              <i data-lucide="calendar" class="w-4 h-4 text-[#3F8897]"></i>
            </button>
          ` : `
            <div class="flex items-center gap-1.5">
              <select onchange="window.ROLE_NURSE._sleepExportDraft.monthIdx=Number(this.value);window.ROLE_NURSE.renderSleepExportSheet();" class="flex-1 h-10 bg-[#F2F7FD] rounded-xl px-2.5 font-semibold text-ink outline-none">
                ${THAI_MONTHS_FULL.map((mn, idx) => `<option value="${idx}" ${d.monthIdx===idx?'selected':''}>${mn}</option>`).join('')}
              </select>
              <input type="number" value="${d.yearBE}" onchange="window.ROLE_NURSE._sleepExportDraft.yearBE=Number(this.value)||2569;window.ROLE_NURSE.renderSleepExportSheet();" class="w-20 h-10 bg-[#F2F7FD] rounded-xl px-2 font-semibold text-ink text-center tnums outline-none" />
            </div>
          `}
        </div>

        <div class="space-y-1.5">
          <label class="plp-label">การจัดแยกแท็บในไฟล์ Excel</label>
          <div class="bg-[#F2F7FD] p-1 rounded-xl grid grid-cols-2 gap-1">
            <button type="button" onclick="window.ROLE_NURSE._sleepExportDraft.groupBy='grade';window.ROLE_NURSE.renderSleepExportSheet();" class="h-8 rounded-lg font-bold text-[11.5px] transition ${d.groupBy==='grade'?'bg-white text-ink shadow-sm':'text-muted'}">ระดับชั้น (ป.1–ม.6)</button>
            <button type="button" onclick="window.ROLE_NURSE._sleepExportDraft.groupBy='dorm';window.ROLE_NURSE.renderSleepExportSheet();" class="h-8 rounded-lg font-bold text-[11.5px] transition ${d.groupBy==='dorm'?'bg-white text-ink shadow-sm':'text-muted'}">หอนอน (6 หอ)</button>
          </div>
        </div>

        <div class="p-3 rounded-2xl bg-[#E6F1F4]/70 space-y-1 text-[11.5px] text-[#203A3C] tnums">
          <p class="font-bold">ค่ามาตรฐานเวลานอนจากหน้าแอดมิน (ใช้อัตโนมัติ)</p>
          <p>• วันเรียน (จ.–ศ.): <b>${esc(wkdayBed)} – ${esc(wkdayWake)} น.</b> · วันหยุด (ส.–อา.): <b>${esc(wkndBed)} – ${esc(wkndWake)} น.</b></p>
          <p class="text-[11px] text-muted">เด็กหอที่กลับบ้าน ส.–อา. (มีบันทึกเฉพาะ จ.–ศ.) จะเติมค่าวันหยุดมาตรฐานให้อัตโนมัติ · เกณฑ์เพียงพอ: อายุ 6–12 ปี ≥ 9 ชม. · 13–18 ปี ≥ 8 ชม.</p>
        </div>

        <div class="space-y-2 pt-0.5">
          <label class="flex items-start gap-2.5 p-2.5 rounded-xl bg-[#F2F7FD] cursor-pointer">
            <input type="checkbox" ${d.includeDayStudents ? 'checked' : ''} onchange="window.ROLE_NURSE._sleepExportDraft.includeDayStudents=this.checked;" class="w-4 h-4 mt-0.5 accent-[#203A3C] shrink-0" />
            <span><b>รวมรายชื่อนักเรียนไป-กลับ</b> (เว้นช่องเวลานอนว่างไว้ให้กรอกเพิ่ม)</span>
          </label>
          <label class="flex items-start gap-2.5 p-2.5 rounded-xl bg-[#F2F7FD] cursor-pointer">
            <input type="checkbox" ${d.fillMissingWeekdayDefault ? 'checked' : ''} onchange="window.ROLE_NURSE._sleepExportDraft.fillMissingWeekdayDefault=this.checked;" class="w-4 h-4 mt-0.5 accent-[#203A3C] shrink-0" />
            <span>เติมค่ามาตรฐานวันเรียนให้เด็กหอที่ยังไม่มีบันทึก จ.–ศ. ในช่วงนี้ด้วย</span>
          </label>
          <label class="flex items-start gap-2.5 p-2.5 rounded-xl bg-[#F2F7FD] cursor-pointer">
            <input type="checkbox" ${d.hideEmptyTabs ? 'checked' : ''} onchange="window.ROLE_NURSE._sleepExportDraft.hideEmptyTabs=this.checked;" class="w-4 h-4 mt-0.5 accent-[#203A3C] shrink-0" />
            <span>ซ่อนแท็บระดับชั้นที่ไม่มีรายชื่อนักเรียน</span>
          </label>
        </div>
      </div>

      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb">
        <button type="button" onclick="window.ROLE_NURSE.exportSleepExcel(this)" class="plp-btn plp-btn-primary w-full">สร้างและดาวน์โหลด Excel (.xlsx)</button>
      </div>
    `, false, false, false);
  },

  async fetchSleepExportDocs(datesList) {
    const startISO = datesList[0];
    const endISO = datesList[datesList.length - 1];
    const dormIds = DORMS.map(dm => dm.id);
    const pubByKey = {};    // `${iso}_${dormId}` -> doc
    const sleepByKey = {};  // `${iso}_${dormId}` -> { [sid]: { bed, wake, hours } }

    // 1) ดึง sleepLogs รายสัปดาห์ (6–30 reads)
    const weekIds = [...new Set(datesList.map(iso => getWeekId(iso)))];
    const weekTasks = [];
    weekIds.forEach(wkId => {
      dormIds.forEach(dormId => {
        weekTasks.push({ wkId, dormId });
      });
    });
    for (let i = 0; i < weekTasks.length; i += 12) {
      const chunk = weekTasks.slice(i, i + 12);
      await Promise.all(chunk.map(async ({ wkId, dormId }) => {
        const sDoc = await FB.getDocOnce(['sleepLogs', `${wkId}_${dormId}`]).catch(() => null);
        if (!sDoc) return;
        const byDate = sDoc.entriesByDate || {};
        datesList.forEach(iso => {
          if (byDate[iso] && typeof byDate[iso] === 'object') {
            sleepByKey[`${iso}_${dormId}`] = byDate[iso];
          }
        });
      }));
    }

    // 2) ดึง dailyDormPublic สำหรับ statuses + morningMoods (ลอง query แบบช่วงวันก่อน ถ้า Rules ไม่เปิด list ให้ fallback เป็น getDocOnce)
    let queriedPub = null;
    try {
      queriedPub = await FB.getDocsQuery('dailyDormPublic', [
        where('date', '>=', startISO),
        where('date', '<=', endISO)
      ]);
    } catch (_) {
      queriedPub = null;
    }

    if (Array.isArray(queriedPub)) {
      queriedPub.forEach(docData => {
        const iso = String(docData.date || '').slice(0, 10);
        const dmId = docData.dormId || String(docData.id || '').split('_')[1] || '';
        if (iso && dmId) pubByKey[`${iso}_${dmId}`] = docData;
      });
    } else {
      const pubTasks = [];
      datesList.forEach(iso => {
        dormIds.forEach(dormId => pubTasks.push({ iso, dormId }));
      });
      for (let i = 0; i < pubTasks.length; i += 18) {
        const chunk = pubTasks.slice(i, i + 18);
        await Promise.all(chunk.map(async ({ iso, dormId }) => {
          const pDoc = await FB.getDocOnce(['dailyDormPublic', `${iso}_${dormId}`]).catch(() => null);
          if (pDoc) pubByKey[`${iso}_${dormId}`] = pDoc;
        }));
      }
    }

    // 3) Fallback เฉพาะวันที่มี dailyDormPublic แต่ไม่มีใน sleepLogs.entriesByDate -> ดึง dailyDormPrivate.sleepEntries
    const missingPriv = [];
    Object.keys(pubByKey).forEach(k => {
      if (!sleepByKey[k]) missingPriv.push(k);
    });
    for (let i = 0; i < missingPriv.length; i += 18) {
      const chunk = missingPriv.slice(i, i + 18);
      await Promise.all(chunk.map(async (key) => {
        const prDoc = await FB.getDocOnce(['dailyDormPrivate', key]).catch(() => null);
        if (prDoc?.sleepEntries && typeof prDoc.sleepEntries === 'object') {
          sleepByKey[key] = prDoc.sleepEntries;
        }
      }));
    }

    return { pubByKey, sleepByKey };
  },

  async exportSleepExcel(btnEl) {
    if (this.exportingSleep) return;
    if (!window.XLSX) return this.app.toast('กำลังโหลดตัวสร้างไฟล์ Excel กรุณาลองอีกครั้งค่ะ', 'error');

    const run = async () => {
      this.exportingSleep = true;
      this.app.showLoadingOverlay?.('กำลังรวบรวมข้อมูลเวลานอน', 'กำลังดึงบันทึกเวลานอนและอารมณ์ตอนเช้าของทุกหอนอน...');
      try {
        await this.ensureAllStudentsLoaded();
        const d = this._sleepExportDraft || {};
        const cfg = this.app.getCfg();
        const schoolName = cfg.schoolName || 'โรงเรียนพิษณุโลกปัญญานุกูล';
        const rng = this.getSleepExportDateRange();

        // สร้างรายการวันที่ทั้งหมดในช่วงที่เลือก
        const datesList = [];
        let cur = rng.start;
        let guard = 0;
        while (cur <= rng.end && guard < 35) {
          datesList.push(cur);
          if (cur === rng.end) break;
          cur = addDaysISO(cur, 1);
          guard++;
        }

        const { pubByKey, sleepByKey } = await this.fetchSleepExportDocs(datesList);

        const defWkdayBedMin = this.parseHHMMToMins(cfg.weekdayBed || '21:00') ?? 1260;
        const defWkdayWakeMin = this.parseHHMMToMins(cfg.weekdayWake || '06:00') ?? 360;
        const defWkndBedMin = this.parseHHMMToMins(cfg.weekendBed || '22:00') ?? 1320;
        const defWkndWakeMin = this.parseHHMMToMins(cfg.weekendWake || '07:00') ?? 420;

        // คำนวณสรุปเวลานอนรายคน
        const stuRecords = [];
        this.allStudentsIndex.forEach(st => {
          if (st.isDayStudent && !d.includeDayStudents) return;
          const minHrs = this.getMinSleepHoursForStudent(st);
          const gradeTab = this.extractSleepGradeTab(st.className);
          const dormTab = st.isDayStudent ? 'ไป-กลับ' : (st.dormShort || getDorm(st.dormId).short);
          const displayName = st.fullName || st.fullNameNoTitle || st.nickname || '-';

          let wkdayBeds = [], wkdayWakes = [], wkdayMoods = [];
          let wkndBeds = [], wkndWakes = [], wkndMoods = [];

          if (!st.isDayStudent && st.dormId) {
            datesList.forEach(iso => {
              const key = `${iso}_${st.dormId}`;
              const pub = pubByKey[key];
              const slMap = sleepByKey[key];
              if (!pub && !slMap) return;
              if (pub?.statuses?.[st.id] === 'AT_HOME') return; // กลับบ้านไม่นับจากค่าตั้งต้นหอ

              const sl = slMap?.[st.id];
              const bMin = this.parseHHMMToMins(sl?.bed);
              const wMin = this.parseHHMMToMins(sl?.wake);
              const mood = String(pub?.morningMoods?.[st.id] || '').trim();
              const isWknd = isWeekendISO(iso);

              if (bMin !== null && wMin !== null) {
                if (isWknd) {
                  wkndBeds.push(bMin);
                  wkndWakes.push(wMin);
                  if (mood) wkndMoods.push(mood);
                } else {
                  wkdayBeds.push(bMin);
                  wkdayWakes.push(wMin);
                  if (mood) wkdayMoods.push(mood);
                }
              }
            });
          }

          let wdBedMin = this.averageCircularMinutes(wkdayBeds);
          let wdWakeMin = this.averageCircularMinutes(wkdayWakes);
          let wdMood = wkdayMoods.length ? this.pickModeMood(wkdayMoods, 'ปกติ') : (wdBedMin !== null ? 'ปกติ' : '');

          if (!st.isDayStudent && wdBedMin === null && d.fillMissingWeekdayDefault) {
            wdBedMin = defWkdayBedMin;
            wdWakeMin = defWkdayWakeMin;
            wdMood = 'ปกติ';
          }

          let weBedMin = this.averageCircularMinutes(wkndBeds);
          let weWakeMin = this.averageCircularMinutes(wkndWakes);
          let weMood = wkndMoods.length ? this.pickModeMood(wkndMoods, wdMood || 'ปกติ') : '';

          // กรณีเด็กหอกลับบ้าน ส.–อา. (มีบันทึก จ.–ศ. แต่ไม่มีข้อมูล ส.–อา.) -> เติมค่า Default จากหน้าแอดมินอัตโนมัติ
          if (!st.isDayStudent && weBedMin === null && (wdBedMin !== null || d.fillMissingWeekdayDefault)) {
            weBedMin = defWkndBedMin;
            weWakeMin = defWkndWakeMin;
            weMood = wdMood || 'ปกติ';
          } else if (weBedMin !== null && !weMood) {
            weMood = wdMood || 'ปกติ';
          }

          const calcDurFrac = (bM, wM) => {
            if (bM === null || wM === null) return null;
            let diff = wM - bM;
            if (diff <= 0) diff += 1440;
            return diff / 1440;
          };
          const wdDur = calcDurFrac(wdBedMin, wdWakeMin);
          const weDur = calcDurFrac(weBedMin, weWakeMin);
          let avgDur = null;
          if (wdDur !== null && weDur !== null) avgDur = ((wdDur * 5) + (weDur * 2)) / 7;
          else if (wdDur !== null) avgDur = wdDur;
          else if (weDur !== null) avgDur = weDur;

          const summaryTxt = avgDur === null
            ? ''
            : (Math.round(avgDur * 1440) >= minHrs * 60 ? 'นอนเพียงพอ' : 'ควรเพิ่มเวลานอน');

          stuRecords.push({
            st,
            displayName,
            className: st.className || '',
            gradeTab,
            dormTab,
            minHrs,
            wdBedFrac: wdBedMin !== null ? wdBedMin / 1440 : null,
            wdWakeFrac: wdWakeMin !== null ? wdWakeMin / 1440 : null,
            wdDur,
            wdMood,
            weBedFrac: weBedMin !== null ? weBedMin / 1440 : null,
            weWakeFrac: weWakeMin !== null ? weWakeMin / 1440 : null,
            weDur,
            weMood,
            avgDur,
            summaryTxt
          });
        });

        // จัดกลุ่มเป็นแท็บตามที่เลือก
        const GRADE_ORDER = ['ป.1', 'ป.2', 'ป.3', 'ป.4', 'ป.5', 'ป.6', 'ม.1', 'ม.2', 'ม.3', 'ม.4', 'ม.5', 'ม.6'];
        const DORM_ORDER = [...DORMS.map(dm => dm.short), ...(d.includeDayStudents ? ['ไป-กลับ'] : [])];

        const grouped = new Map();
        const tabOrder = d.groupBy === 'dorm' ? [...DORM_ORDER] : [...GRADE_ORDER];
        tabOrder.forEach(t => grouped.set(t, []));

        stuRecords.forEach(rec => {
          const k = d.groupBy === 'dorm' ? rec.dormTab : rec.gradeTab;
          if (!grouped.has(k)) grouped.set(k, []);
          grouped.get(k).push(rec);
        });

        // เรียงรายชื่อภายในแต่ละแท็บตามห้องเรียน -> ชื่อ-สกุล
        grouped.forEach(list => {
          list.sort((a, b) =>
            String(a.className || '').localeCompare(String(b.className || ''), 'th') ||
            String(a.displayName || '').localeCompare(String(b.displayName || ''), 'th')
          );
        });

        const wb = XLSX.utils.book_new();
        const overviewRows = [
          [`สรุปภาพรวมการนอนหลับของนักเรียน · ${schoolName}`],
          [`ช่วงข้อมูล: ${rng.periodTitle} · เกณฑ์อายุ 6–12 ปี ≥ 9 ชม. · 13–18 ปี ≥ 8 ชม.`],
          [],
          [d.groupBy === 'dorm' ? 'หอนอน' : 'ระดับชั้น', 'นักเรียนทั้งหมด (คน)', 'มีข้อมูลเวลานอน (คน)', 'นอนเพียงพอ (คน)', 'ควรเพิ่มเวลานอน (คน)', 'ร้อยละนอนเพียงพอ', 'เฉลี่ยชั่วโมงนอน/วัน']
        ];

        const setCell = (ws, r1, c0, cellObj) => {
          const addr = XLSX.utils.encode_cell({ r: r1 - 1, c: c0 });
          ws[addr] = cellObj;
        };

        let sheetsAdded = 0;
        for (const [tabName, list] of grouped.entries()) {
          if (d.hideEmptyTabs && list.length === 0) continue;
          if (tabName === 'อื่นๆ' && list.length === 0) continue;

          const aoa = [
            [`รายงานข้อมูลการนอนหลับของนักเรียน (${rng.periodTitle})`],
            ['วิธีคำนวณ: ชั่วโมงการนอนเฉลี่ยรายคน ต่อวันในรอบ 7 วัน = [(ชั่วโมงการนอนวันจันทร์–ศุกร์ × 5) + (ชั่วโมงการนอนวันเสาร์–อาทิตย์ × 2)] ÷ 7'],
            ['เกณฑ์การนอนเพียงพอตามอายุ: 6–12 ปี ≥ 9 ชม./วัน · 13–18 ปี ≥ 8 ชม./วัน (นอนเกินเกณฑ์บนนับรวมเป็น นอนเพียงพอ)'],
            [],
            ['ชื่อโรงเรียน', '', schoolName, '', '', '', 'ประจำเดือน', rng.monthLabel, '', '', d.groupBy === 'dorm' ? 'หอนอน' : 'ระดับชั้น', tabName],
            [],
            ['ลำดับ', 'ชื่อ-สกุล', 'จันทร์ - ศุกร์', '', '', '', 'วันเสาร์ - อาทิตย์', '', '', '', 'ชั่วโมงการนอนเฉลี่ยต่อวัน', 'สรุป'],
            ['', '', 'เวลาเข้านอน', 'เวลาตื่นนอน', 'ชั่วโมงนอน', 'ความรู้สึกตอนเช้า', 'เวลาเข้านอน', 'เวลาตื่นนอน', 'ชั่วโมงนอน', 'ความรู้สึกตอนเช้า', '', '']
          ];

          const ws = XLSX.utils.aoa_to_sheet(aoa);
          const merges = [
            { s: { r: 0, c: 0 }, e: { r: 0, c: 11 } },
            { s: { r: 1, c: 0 }, e: { r: 1, c: 11 } },
            { s: { r: 2, c: 0 }, e: { r: 2, c: 11 } },
            { s: { r: 4, c: 0 }, e: { r: 4, c: 1 } },
            { s: { r: 4, c: 2 }, e: { r: 4, c: 5 } },
            { s: { r: 4, c: 7 }, e: { r: 4, c: 9 } },
            { s: { r: 6, c: 0 }, e: { r: 7, c: 0 } },
            { s: { r: 6, c: 1 }, e: { r: 7, c: 1 } },
            { s: { r: 6, c: 2 }, e: { r: 6, c: 5 } },
            { s: { r: 6, c: 6 }, e: { r: 6, c: 9 } },
            { s: { r: 6, c: 10 }, e: { r: 7, c: 10 } },
            { s: { r: 6, c: 11 }, e: { r: 7, c: 11 } }
          ];

          const firstDataRow = 9;
          let withDataCnt = 0, okCnt = 0, lowCnt = 0, durSumFrac = 0;

          list.forEach((rec, idx) => {
            const r = firstDataRow + idx;
            setCell(ws, r, 0, { t: 'n', v: idx + 1 });
            setCell(ws, r, 1, { t: 's', v: rec.displayName });

            if (rec.wdBedFrac !== null) setCell(ws, r, 2, { t: 'n', v: rec.wdBedFrac, z: 'hh:mm' });
            if (rec.wdWakeFrac !== null) setCell(ws, r, 3, { t: 'n', v: rec.wdWakeFrac, z: 'hh:mm' });
            setCell(ws, r, 4, rec.wdDur !== null
              ? { t: 'n', f: `IF(OR(C${r}="",D${r}=""),"",MOD(D${r}-C${r},1))`, v: rec.wdDur, z: 'hh:mm' }
              : { t: 's', f: `IF(OR(C${r}="",D${r}=""),"",MOD(D${r}-C${r},1))`, v: '', z: 'hh:mm' }
            );
            if (rec.wdMood) setCell(ws, r, 5, { t: 's', v: rec.wdMood });

            if (rec.weBedFrac !== null) setCell(ws, r, 6, { t: 'n', v: rec.weBedFrac, z: 'hh:mm' });
            if (rec.weWakeFrac !== null) setCell(ws, r, 7, { t: 'n', v: rec.weWakeFrac, z: 'hh:mm' });
            setCell(ws, r, 8, rec.weDur !== null
              ? { t: 'n', f: `IF(OR(G${r}="",H${r}=""),"",MOD(H${r}-G${r},1))`, v: rec.weDur, z: 'hh:mm' }
              : { t: 's', f: `IF(OR(G${r}="",H${r}=""),"",MOD(H${r}-G${r},1))`, v: '', z: 'hh:mm' }
            );
            if (rec.weMood) setCell(ws, r, 9, { t: 's', v: rec.weMood });

            const avgFormula = `IF(AND(E${r}="",I${r}=""),"",IF(I${r}="",E${r},IF(E${r}="",I${r},((E${r}*5)+(I${r}*2))/7)))`;
            setCell(ws, r, 10, rec.avgDur !== null
              ? { t: 'n', f: avgFormula, v: rec.avgDur, z: 'hh:mm' }
              : { t: 's', f: avgFormula, v: '', z: 'hh:mm' }
            );

            const minMins = rec.minHrs * 60;
            const sumFormula = `IF(K${r}="","",IF(ROUND(K${r}*1440,0)>=${minMins},"นอนเพียงพอ","ควรเพิ่มเวลานอน"))`;
            setCell(ws, r, 11, { t: 's', f: sumFormula, v: rec.summaryTxt });

            if (rec.avgDur !== null) {
              withDataCnt++;
              durSumFrac += rec.avgDur;
              if (rec.summaryTxt === 'นอนเพียงพอ') okCnt++;
              else lowCnt++;
            }
          });

          let finalRow = Math.max(firstDataRow, firstDataRow + list.length - 1);
          if (list.length > 0) {
            const lastDataRow = firstDataRow + list.length - 1;
            const avgRow = lastDataRow + 2;
            const pctRow = lastDataRow + 3;
            const meanFrac = withDataCnt ? (durSumFrac / withDataCnt) : null;
            const okRatio = withDataCnt ? (okCnt / withDataCnt) : 0;

            setCell(ws, avgRow, 0, { t: 's', v: `ค่าเฉลี่ยชั่วโมงการนอนของ${d.groupBy === 'dorm' ? 'หอนอน' : 'ระดับชั้น'} ${tabName}` });
            merges.push({ s: { r: avgRow - 1, c: 0 }, e: { r: avgRow - 1, c: 9 } });
            setCell(ws, avgRow, 10, meanFrac !== null
              ? { t: 'n', f: `IF(COUNT(K${firstDataRow}:K${lastDataRow})=0,"",AVERAGE(K${firstDataRow}:K${lastDataRow}))`, v: meanFrac, z: 'hh:mm' }
              : { t: 's', f: `IF(COUNT(K${firstDataRow}:K${lastDataRow})=0,"",AVERAGE(K${firstDataRow}:K${lastDataRow}))`, v: '', z: 'hh:mm' }
            );
            setCell(ws, avgRow, 11, { t: 's', v: 'ชม./วัน' });

            setCell(ws, pctRow, 0, { t: 's', v: 'จำนวนและร้อยละของนักเรียนที่นอนหลับเพียงพอ' });
            merges.push({ s: { r: pctRow - 1, c: 0 }, e: { r: pctRow - 1, c: 9 } });
            setCell(ws, pctRow, 10, { t: 'n', f: `COUNTIF(L${firstDataRow}:L${lastDataRow},"นอนเพียงพอ")`, v: okCnt });
            setCell(ws, pctRow, 11, { t: 'n', f: `IF(COUNT(K${firstDataRow}:K${lastDataRow})=0,0,COUNTIF(L${firstDataRow}:L${lastDataRow},"นอนเพียงพอ")/COUNT(K${firstDataRow}:K${lastDataRow}))`, v: okRatio, z: '0.0%' });
            finalRow = pctRow;
          }

          ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: finalRow - 1, c: 11 } });
          ws['!merges'] = merges;
          ws['!cols'] = [
            { wch: 7 },  // A ลำดับ
            { wch: 28 }, // B ชื่อ-สกุล
            { wch: 12 }, // C เข้านอน จ-ศ
            { wch: 12 }, // D ตื่นนอน จ-ศ
            { wch: 12 }, // E ชม.นอน จ-ศ
            { wch: 16 }, // F ความรู้สึก จ-ศ
            { wch: 12 }, // G เข้านอน ส-อา
            { wch: 12 }, // H ตื่นนอน ส-อา
            { wch: 12 }, // I ชม.นอน ส-อา
            { wch: 16 }, // J ความรู้สึก ส-อา
            { wch: 18 }, // K เฉลี่ยต่อวัน
            { wch: 18 }  // L สรุป
          ];

          const safeTabName = String(tabName).replace(/[\\/?*\[\]:]/g, '').slice(0, 31) || `Tab${sheetsAdded + 1}`;
          XLSX.utils.book_append_sheet(wb, ws, safeTabName);
          sheetsAdded++;

          const avgMinsTab = withDataCnt ? Math.round((durSumFrac / withDataCnt) * 1440) : null;
          const avgStrTab = avgMinsTab !== null
            ? `${String(Math.floor(avgMinsTab / 60)).padStart(2, '0')}:${String(avgMinsTab % 60).padStart(2, '0')}`
            : '-';
          overviewRows.push([
            tabName,
            list.length,
            withDataCnt,
            okCnt,
            lowCnt,
            withDataCnt ? `${((okCnt / withDataCnt) * 100).toFixed(1)}%` : '-',
            avgStrTab
          ]);
        }

        const wsOverview = XLSX.utils.aoa_to_sheet(overviewRows);
        wsOverview['!merges'] = [
          { s: { r: 0, c: 0 }, e: { r: 0, c: 6 } },
          { s: { r: 1, c: 0 }, e: { r: 1, c: 6 } }
        ];
        wsOverview['!cols'] = [{ wch: 14 }, { wch: 18 }, { wch: 18 }, { wch: 16 }, { wch: 18 }, { wch: 16 }, { wch: 18 }];
        XLSX.utils.book_append_sheet(wb, wsOverview, 'สรุปภาพรวม');

        const fname = `รายงานเวลานอนนักเรียน_${d.groupBy === 'dorm' ? 'แยกหอนอน' : 'ป1-ม6'}_${rng.fileTag}.xlsx`;
        XLSX.writeFile(wb, fname);
        this.app.closeSheet(true);
        this.app.toast(`ส่งออกรายงานเวลานอนเรียบร้อย (${sheetsAdded} แท็บ) ค่ะ`, 'success');
      } catch (err) {
        console.error('Sleep export error:', err);
        this.app.toast(`ส่งออกเวลานอนไม่สำเร็จ: ${err.message}`, 'error');
      } finally {
        this.exportingSleep = false;
        this.app.hideLoadingOverlay?.();
        this.app.render();
      }
    };

    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังสร้างไฟล์ Excel...');
    else await run();
  },

  async openReferListSheet() {
    const range = this.getStatsRangeISO();
    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div>
          <h3 class="plp-t-section text-[#9A313F]">รายการส่งต่อโรงพยาบาล</h3>
          <p class="text-xs text-muted">${esc(range.label)} · ${esc(this.getStatsScopeMeta().short)}</p>
        </div>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div id="nurseReferListBody" class="p-4">${renderSkeletonListHTML(3)}</div>
    `, false, false, false);

    try {
      const allRows = await FB.getDocsQuery('infirmaryCases', [
        where('date', '>=', range.start),
        where('date', '<=', range.end)
      ]);
      const rows = (allRows || [])
        .filter(c => {
          if (c.date && (c.date < range.start || c.date > range.end)) return false;
          if (!this.isCaseMatchingStatsScope(c)) return false;
          const st = normalizeCaseStatus(c.status);
          const care = Array.isArray(c.careActions || c.referral) ? (c.careActions || c.referral).join(' ') : String(c.careActions || c.referral || '');
          return st === 'รอส่งต่อ รพ.' || Boolean((c.hospital || '').trim()) || care.includes('ส่งต่อโรงพยาบาล');
        })
        .sort((a, b) => `${b.date || ''} ${b.time || ''}`.localeCompare(`${a.date || ''} ${a.time || ''}`));

      const box = document.getElementById('nurseReferListBody');
      if (!box) return;
      box.className = 'p-4 space-y-2.5 overflow-y-auto flex-1 text-xs sheet-safe-pb text-left';
      box.innerHTML = rows.length ? rows.map(c => {
        const { st } = this.getStudentMetaForCase(c);
        return `
          <div class="p-3 rounded-2xl bg-[#F2F7FD] space-y-1">
            <div class="flex items-center justify-between gap-2">
              <span class="plp-t-card truncate">${formatStudentNameHTML(st)}</span>
              <span class="text-[11px] text-muted tnums shrink-0">${formatThaiDate(c.date)} ${c.time ? `· ${esc(c.time)} น.` : ''}</span>
            </div>
            ${c.hospital ? `<p class="font-bold text-[#9A313F]">${esc(c.hospital)}${c.referralReason ? ` (${esc(c.referralReason)})` : ''}</p>` : ''}
            ${c.service ? `<p class="text-ink whitespace-pre-line">การดูแล: ${esc(c.service)}</p>` : ''}
            ${c.symptoms ? `<p class="text-muted">อาการ: ${esc(Array.isArray(c.symptoms) ? c.symptoms.join(', ') : c.symptoms)}</p>` : ''}
          </div>
        `;
      }).join('') : '<p class="text-center text-muted py-8">ไม่มีรายการส่งต่อโรงพยาบาลในช่วงเวลานี้</p>';
    } catch (err) {
      const box = document.getElementById('nurseReferListBody');
      if (box) box.innerHTML = `<p class="text-rose-600 text-xs">โหลดข้อมูลไม่สำเร็จ: ${esc(err.message)}</p>`;
    }
  },

  getSarChartBuckets(vivid = false) {
    return [
      ...DORMS.map(dm => ({
        id: dm.id,
        label: dm.short,
        color: vivid ? (CALENDAR_VIVID_COLORS[dm.id] || dm.main) : dm.main
      })),
      {
        id: 'day',
        label: 'ไป-กลับ',
        color: vivid ? CALENDAR_VIVID_COLORS.day : DAY_STUDENT_COLOR
      }
    ];
  },

  setSarDailyMode(mode) {
    if (!['bar', 'calendar', 'matrix'].includes(mode)) return;
    this.sarDailyMode = mode;
    if (mode !== 'calendar') this.sarCalSelectedDay = null;
    this.refreshSarDailySection();
  },

  toggleSarHideZeroDays() {
    this.sarHideZeroDays = !this.sarHideZeroDays;
    this.refreshSarDailySection();
  },

  toggleSarDormFilter(dormId) {
    this.sarDormFilter = this.sarDormFilter === dormId ? 'all' : dormId;
    this.refreshSarDailySection();
  },

  selectSarCalDay(dayNum) {
    this.sarCalSelectedDay = this.sarCalSelectedDay === dayNum ? null : dayNum;
    this.refreshSarDailySection();
  },

  refreshSarDailySection() {
    const sec = document.getElementById('nurseSarDailySection');
    if (!sec) {
      this.app.render();
      return;
    }
    const agg = this.aggregateStatsForPeriod();
    const isMonth = this.statsGranularity === 'month';
    sec.innerHTML = this.renderSarDailySectionHTML(agg, isMonth);
    if (window.lucide) lucide.createIcons();
    if (!isMonth || this.sarDailyMode === 'bar') {
      setTimeout(() => this.renderSarDailyBarChart(agg, isMonth), 20);
    } else if (this.dailyChart) {
      try { this.dailyChart.destroy(); } catch (_) {}
      this.dailyChart = null;
    }
  },

  renderSarDormLegendBelowHTML(buckets, totalsById = {}, vivid = false) {
    const activeFilter = this.sarDormFilter || 'all';
    return `
      <div class="flex flex-wrap items-center justify-center gap-1.5 pt-1">
        ${buckets.map(b => {
          const val = totalsById[b.id] || 0;
          const isSelected = activeFilter === b.id;
          const isDimmed = activeFilter !== 'all' && !isSelected;
          return `
            <button type="button" onclick="window.ROLE_NURSE.toggleSarDormFilter('${b.id}')"
              class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold transition tnums ${isSelected ? 'ring-1 ring-[#203A3C]' : ''}"
              style="background:${isSelected ? (vivid ? hexToRgba(b.color, 0.14) : '#E6F1F4') : '#F4F8FB'};color:#203A3C;opacity:${isDimmed ? '0.38' : '1'};">
              <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${b.color};"></span>
              <span>${esc(b.label)}</span>
              <span class="text-muted">${val}</span>
            </button>
          `;
        }).join('')}
        ${activeFilter !== 'all' ? `
          <button type="button" onclick="window.ROLE_NURSE.toggleSarDormFilter('all')" class="px-2 py-1 rounded-full text-[10.5px] font-bold text-[#3F8897]">ดูทั้งหมด</button>
        ` : ''}
      </div>
    `;
  },

  renderSarDailySectionHTML(agg, isMonth) {
    const mode = isMonth ? (this.sarDailyMode || 'bar') : 'bar';
    const uiBuckets = this.getSarChartBuckets(false);
    const vividBuckets = this.getSarChartBuckets(true);
    const showZeroToggle = isMonth && (mode === 'bar' || mode === 'matrix');

    return `
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <h3 class="plp-t-card text-ink">${isMonth ? 'รายวัน (จำแนกตามหอ)' : 'รายเดือน (จำแนกตามหอ)'}</h3>
        ${isMonth ? `
          <div class="bg-[#EBF1F6] p-0.5 rounded-xl flex items-center shrink-0">
            ${[['bar','แท่งรายวัน'],['calendar','ปฏิทิน'],['matrix','แบบตาราง']].map(([mk, ml]) => `
              <button type="button" onclick="window.ROLE_NURSE.setSarDailyMode('${mk}')" class="px-2.5 py-1 rounded-lg font-bold text-[11px] transition ${mode===mk ? 'bg-white text-ink shadow-sm' : 'text-muted'}">${ml}</button>
            `).join('')}
          </div>
        ` : ''}
      </div>

      ${showZeroToggle ? `
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-3 text-[10.5px] text-muted">
            ${mode === 'bar' ? `
              <span class="inline-flex items-center gap-1"><span class="text-[#DC2626] font-bold">▲</span> สูงสุด</span>
              <span class="inline-flex items-center gap-1"><span class="text-[#2563EB] font-bold">▼</span> ต่ำสุด</span>
              <span class="inline-flex items-center gap-1"><span class="inline-block w-3 border-t border-dashed border-[#5E7275]"></span> เฉลี่ย</span>
            ` : '<span>เลื่อนซ้าย–ขวาดูครบทุกวัน</span>'}
          </div>
          <label class="inline-flex items-center gap-1.5 cursor-pointer select-none shrink-0">
            <span class="text-[11px] font-semibold text-muted">ซ่อนวันที่เป็น 0</span>
            <button type="button" role="switch" aria-checked="${this.sarHideZeroDays ? 'true' : 'false'}" onclick="window.ROLE_NURSE.toggleSarHideZeroDays()"
              class="w-9 h-5 rounded-full p-0.5 transition flex items-center ${this.sarHideZeroDays ? 'bg-[#203A3C] justify-end' : 'bg-[#CBD5E1] justify-start'}">
              <span class="w-4 h-4 rounded-full bg-white shadow-sm block"></span>
            </button>
          </label>
        </div>
      ` : (!isMonth ? `
        <div class="flex items-center gap-3 text-[10.5px] text-muted">
          <span class="inline-flex items-center gap-1"><span class="text-[#DC2626] font-bold">▲</span> สูงสุด</span>
          <span class="inline-flex items-center gap-1"><span class="text-[#2563EB] font-bold">▼</span> ต่ำสุด</span>
          <span class="inline-flex items-center gap-1"><span class="inline-block w-3 border-t border-dashed border-[#5E7275]"></span> เฉลี่ย</span>
        </div>
      ` : '')}

      ${mode === 'calendar' && isMonth
        ? `${this.renderSarCalendarHeatmapHTML(agg, vividBuckets)}${this.renderSarDormLegendBelowHTML(vividBuckets, agg.dormCnt, true)}`
        : mode === 'matrix' && isMonth
          ? this.renderSarMatrixHTML(agg, uiBuckets)
          : `
            <div class="relative w-full max-w-full h-56 overflow-hidden"><canvas id="nurseDailyChart"></canvas></div>
            ${this.renderSarDormLegendBelowHTML(uiBuckets, agg.dormCnt, false)}
          `
      }
    `;
  },

  renderSarCalendarHeatmapHTML(agg, vividBuckets) {
    const mk = this.getStatsMonthKey();
    const [yy, mm] = mk.split('-').map(Number);
    const daysInMonth = new Date(yy, mm, 0).getDate();
    const firstWeekday = new Date(yy, mm - 1, 1).getDay(); // 0 = Sun
    const dailyStack = agg.singleDoc?.dailyStack || {};
    const activeFilter = this.sarDormFilter || 'all';
    const filterBucket = vividBuckets.find(b => b.id === activeFilter);

    const dayInfoList = [];
    let maxVal = 0;
    for (let d = 1; d <= daysInMonth; d++) {
      const breakdown = vividBuckets
        .map(b => ({ ...b, count: Number(dailyStack[b.id]?.[d - 1]) || 0 }))
        .filter(x => x.count > 0)
        .sort((a, b) => b.count - a.count);
      const val = activeFilter === 'all'
        ? breakdown.reduce((acc, x) => acc + x.count, 0)
        : (Number(dailyStack[activeFilter]?.[d - 1]) || 0);
      if (val > maxVal) maxVal = val;
      dayInfoList.push({ day: d, total: val, breakdown });
    }

    const isFilteredSingleDorm = activeFilter !== 'all' && Boolean(filterBucket);
    const customHex = isFilteredSingleDorm ? filterBucket.color : '';
    const selDayObj = this.sarCalSelectedDay ? dayInfoList[this.sarCalSelectedDay - 1] : null;
    const cellHeightCls = isFilteredSingleDorm ? 'h-[54px]' : 'h-[62px]';

    const emptyCells = Array.from({ length: firstWeekday }, () => `<div class="${cellHeightCls} rounded-xl bg-transparent"></div>`).join('');
    const dayCells = dayInfoList.map(info => {
      const st = getWaterlilyHeatStyle(info.total, maxVal, customHex);
      const isSel = this.sarCalSelectedDay === info.day;

      // แสดงแถบสีสัดส่วนหอนอนเฉพาะตอนดู "ทั้งหมด" (หากกรองเหลือหอเดียว ซ่อนแถบสีออกเพื่อความสะอาดตา)
      let segments = [];
      if (info.total > 0 && !isFilteredSingleDorm) {
        if (info.breakdown.length > 4) {
          const top3 = info.breakdown.slice(0, 3);
          const restCnt = info.breakdown.slice(3).reduce((acc, x) => acc + x.count, 0);
          segments = [...top3.map(x => ({ color: x.color, count: x.count })), { color: '#94A3B8', count: restCnt }];
        } else {
          segments = info.breakdown.map(x => ({ color: x.color, count: x.count }));
        }
      }

      return `
        <button type="button" ${info.total > 0 ? `onclick="window.ROLE_NURSE.selectSarCalDay(${info.day})"` : 'disabled'}
          class="${cellHeightCls} rounded-xl px-1.5 py-1 flex flex-col justify-between transition text-left relative ${info.total > 0 ? 'cursor-pointer active:scale-95' : 'cursor-default'} ${isSel ? 'ring-2 ring-[#203A3C] ring-offset-1' : ''}"
          style="background:${st.bg};">
          <!-- ชั้นที่ 1: เลขวันที่ตัวเล็กบางมุมซ้ายบน -->
          <span class="text-[9.5px] font-medium leading-none tnums" style="color:${st.fg};opacity:${info.total > 0 ? '0.72' : '0.55'};">${info.day}</span>
          <!-- ชั้นที่ 2: ยอดรายวันตัวใหญ่หนากึ่งกลางช่อง -->
          <div class="flex-1 flex items-center justify-center leading-none">
            ${info.total > 0
              ? `<span class="text-[15px] font-extrabold leading-none tnums" style="color:${st.totFg};">${info.total}</span>`
              : ''}
          </div>
          <!-- ชั้นที่ 3: แถบสีสัดส่วนหอนอน (แสดงเฉพาะเมื่อดูรวมทุกหอ) -->
          ${!isFilteredSingleDorm ? (
            segments.length ? `
              <div class="w-full h-1.5 rounded-full overflow-hidden flex bg-white/95" style="border:1px solid rgba(255,255,255,0.92);">
                ${segments.map((sg, sIdx) => {
                  const w = Math.max(8, (sg.count / info.total) * 100);
                  return `<div style="width:${w.toFixed(1)}%;background:${sg.color};${sIdx > 0 ? 'border-left:1px solid rgba(255,255,255,0.9);' : ''}"></div>`;
                }).join('')}
              </div>
            ` : '<div class="h-1.5"></div>'
          ) : ''}
        </button>
      `;
    }).join('');

    const legendSwatches = isFilteredSingleDorm
      ? [0.16, 0.38, 0.68, 0.94].map(op => `<span class="w-3 h-3 rounded-sm" style="background:${hexToRgba(customHex, op)};"></span>`).join('')
      : WATERLILY_HEAT_LEVELS.map(lv => `<span class="w-3 h-3 rounded-sm" style="background:${lv.bg};"></span>`).join('');

    return `
      <div class="space-y-2.5">
        <div class="grid grid-cols-7 gap-1 text-center text-[10px] font-bold text-muted">
          ${THAI_WEEKDAYS_SHORT.map(wd => `<div>${wd}</div>`).join('')}
        </div>
        <div class="grid grid-cols-7 gap-1">
          ${emptyCells}${dayCells}
        </div>
        <div class="flex items-center justify-between gap-2 text-[10px] text-muted pt-0.5">
          <span>เลขมุมซ้าย = วันที่ · เลขกลาง = จำนวนครั้ง</span>
          <div class="flex items-center gap-1 shrink-0">
            <span>น้อย</span>
            ${legendSwatches}
            <span>มาก</span>
          </div>
        </div>

        ${selDayObj && selDayObj.total > 0 ? `
          <div class="pt-2.5 border-t border-line/60 space-y-1.5">
            <div class="flex items-center justify-between gap-2">
              <p class="font-bold text-xs text-ink tnums">วันที่ ${selDayObj.day} ${THAI_MONTHS_SHORT[mm - 1]} ${this.statsYearBE} · รวม ${selDayObj.total} ครั้ง</p>
              <button type="button" onclick="window.ROLE_NURSE.selectSarCalDay(null)" class="text-[11px] text-muted">ปิด</button>
            </div>
            <div class="flex flex-wrap gap-x-3 gap-y-1 text-[11.5px] tnums">
              ${selDayObj.breakdown.map(b => {
                const pct = Math.round((b.count / selDayObj.total) * 100);
                return `
                  <span class="inline-flex items-center gap-1.5">
                    <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${b.color};"></span>
                    <span class="font-semibold text-ink">${esc(b.label)}</span>
                    <span class="text-muted">${b.count} (${pct}%)</span>
                  </span>
                `;
              }).join('')}
            </div>
          </div>
        ` : ''}
      </div>
    `;
  },

  renderSarMatrixHTML(agg, uiBuckets) {
    const mk = this.getStatsMonthKey();
    const [yy, mm] = mk.split('-').map(Number);
    const daysInMonth = new Date(yy, mm, 0).getDate();
    const dailyStack = agg.singleDoc?.dailyStack || {};

    const dayIndices = [];
    for (let i = 0; i < daysInMonth; i++) {
      let sum = 0;
      uiBuckets.forEach(b => { sum += (Number(dailyStack[b.id]?.[i]) || 0); });
      if (!this.sarHideZeroDays || sum > 0) dayIndices.push({ idx: i, day: i + 1, sum });
    }

    if (!dayIndices.length) {
      return '<p class="text-center text-muted py-6">ไม่มีข้อมูลเคสในเดือนนี้</p>';
    }

    let maxCell = 1;
    uiBuckets.forEach(b => {
      dayIndices.forEach(d => {
        const v = Number(dailyStack[b.id]?.[d.idx]) || 0;
        if (v > maxCell) maxCell = v;
      });
    });

    return `
      <div class="overflow-x-auto pb-1" style="scrollbar-width:thin;" onwheel="if(Math.abs(event.deltaY)>Math.abs(event.deltaX)){this.scrollLeft+=event.deltaY;event.preventDefault();}">
        <table class="border-separate border-spacing-0.5 text-[10.5px] tnums min-w-full">
          <thead>
            <tr>
              <th class="sticky left-0 z-10 bg-white pr-2 py-1 text-left font-bold text-muted whitespace-nowrap">หอนอน</th>
              ${dayIndices.map(d => `<th class="px-1 py-1 text-center font-semibold text-muted min-w-[24px]">${d.day}</th>`).join('')}
              <th class="pl-2 py-1 text-right font-bold text-ink whitespace-nowrap">รวม</th>
            </tr>
          </thead>
          <tbody>
            ${uiBuckets.map(b => {
              const rowTotal = dayIndices.reduce((acc, d) => acc + (Number(dailyStack[b.id]?.[d.idx]) || 0), 0);
              return `
                <tr>
                  <td class="sticky left-0 z-10 bg-white pr-2 py-1 font-semibold text-ink whitespace-nowrap">
                    <span class="inline-flex items-center gap-1.5">
                      <span class="w-2 h-2 rounded-full shrink-0" style="background:${b.color};"></span>
                      <span>${esc(b.label)}</span>
                    </span>
                  </td>
                  ${dayIndices.map(d => {
                    const v = Number(dailyStack[b.id]?.[d.idx]) || 0;
                    if (!v) {
                      return `<td class="h-7 rounded-md text-center bg-[#F4F8FB] text-muted/35">·</td>`;
                    }
                    const ratio = v / maxCell;
                    const alpha = ratio <= 0.25 ? 0.22 : ratio <= 0.5 ? 0.45 : ratio <= 0.75 ? 0.74 : 0.96;
                    const fg = ratio > 0.45 ? '#FFFFFF' : '#203A3C';
                    return `<td class="h-7 rounded-md text-center font-bold" style="background:${hexToRgba(b.color, alpha)};color:${fg};" title="${esc(b.label)} วันที่ ${d.day}: ${v} ครั้ง">${v}</td>`;
                  }).join('')}
                  <td class="pl-2 py-1 text-right font-bold text-ink">${rowTotal}</td>
                </tr>
              `;
            }).join('')}
            <tr>
              <td class="sticky left-0 z-10 bg-white pr-2 pt-1.5 font-bold text-ink border-t border-line/60 whitespace-nowrap">รวมวัน</td>
              ${dayIndices.map(d => `<td class="pt-1.5 text-center font-bold border-t border-line/60 ${d.sum > 0 ? 'text-ink' : 'text-muted/40'}">${d.sum || ''}</td>`).join('')}
              <td class="pl-2 pt-1.5 text-right font-extrabold text-[#203A3C] border-t border-line/60">${dayIndices.reduce((a, d) => a + d.sum, 0)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    `;
  },

  renderSarCharts() {
    if (!window.Chart) return;
    if (this.dormChart) { try { this.dormChart.destroy(); } catch (_) {} this.dormChart = null; }
    if (this.dailyChart) { try { this.dailyChart.destroy(); } catch (_) {} this.dailyChart = null; }

    const agg = this.aggregateStatsForPeriod();
    const isMonth = this.statsGranularity === 'month';
    const uiBuckets = this.getSarChartBuckets(false);

    // 1) กราฟรายหอนอน (สีเดิมตาม UI, ไล่เฉดแนวตั้ง, ตัวเลขลอยบนยอดแท่ง, Tooltip แสดง %)
    const dormCtx = document.getElementById('nurseDormChart');
    if (dormCtx) {
      const dormVals = uiBuckets.map(b => agg.dormCnt[b.id] || 0);
      const totalAll = dormVals.reduce((a, v) => a + v, 0) || 1;

      const dormLabelsPlugin = {
        id: 'plpDormBarLabels',
        afterDatasetsDraw(chart) {
          const { ctx: c } = chart;
          const meta = chart.getDatasetMeta(0);
          if (!meta || !meta.data) return;
          c.save();
          c.font = '700 11px Sarabun, sans-serif';
          c.fillStyle = '#203A3C';
          c.textAlign = 'center';
          c.textBaseline = 'bottom';
          meta.data.forEach((bar, idx) => {
            const val = dormVals[idx] || 0;
            if (val > 0) c.fillText(String(val), bar.x, bar.y - 5);
          });
          c.restore();
        }
      };

      this.dormChart = new Chart(dormCtx, {
        type: 'bar',
        data: {
          labels: uiBuckets.map(b => b.label),
          datasets: [{
            data: dormVals,
            backgroundColor: (ctx) => {
              const base = uiBuckets[ctx.dataIndex]?.color || '#3F8897';
              const { ctx: c, chartArea } = ctx.chart;
              if (!chartArea) return base;
              const grad = c.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
              grad.addColorStop(0, base);
              grad.addColorStop(1, hexToRgba(base, 0.72));
              return grad;
            },
            borderRadius: { topLeft: 10, topRight: 10, bottomLeft: 0, bottomRight: 0 },
            borderSkipped: 'bottom',
            maxBarThickness: 36
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          layout: { padding: { top: 20, right: 6, left: 0, bottom: 0 } },
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: '#203A3C',
              titleColor: '#FFFFFF',
              bodyColor: '#F1F5F9',
              padding: 10,
              cornerRadius: 12,
              displayColors: false,
              callbacks: {
                label: (item) => {
                  const v = Number(item.raw) || 0;
                  const pct = ((v / totalAll) * 100).toFixed(1);
                  return `${v} ครั้ง (${pct}%)`;
                }
              }
            }
          },
          scales: {
            x: {
              grid: { display: false },
              border: { color: '#E2ECF2' },
              ticks: { color: '#203A3C', font: { size: 11, weight: '600', family: 'Sarabun, sans-serif' } }
            },
            y: {
              beginAtZero: true,
              grace: '18%',
              border: { display: false },
              grid: { color: '#E8F0F5', borderDash: [4, 4] },
              ticks: { stepSize: 1, precision: 0, color: '#5E7275', font: { size: 10, family: 'Sarabun, sans-serif' } }
            }
          }
        },
        plugins: [dormLabelsPlugin]
      });
    }

    // 2) กราฟรายวัน/รายเดือน (เฉพาะเมื่ออยู่โหมด bar หรือเป็นรายภาคเรียน/ปี)
    if (!isMonth || this.sarDailyMode === 'bar') {
      this.renderSarDailyBarChart(agg, isMonth);
    }
  },

  renderSarDailyBarChart(agg, isMonth) {
    if (!window.Chart) return;
    if (this.dailyChart) { try { this.dailyChart.destroy(); } catch (_) {} this.dailyChart = null; }
    const dailyCtx = document.getElementById('nurseDailyChart');
    if (!dailyCtx) return;

    const uiBuckets = this.getSarChartBuckets(false);
    const activeFilter = this.sarDormFilter || 'all';
    const bucketsToPlot = activeFilter === 'all'
      ? uiBuckets
      : uiBuckets.filter(b => b.id === activeFilter);

    let labels = [];
    let rawSeriesByBucket = {};
    let fullTitles = [];

    if (isMonth) {
      const mk = this.getStatsMonthKey();
      const [yy, mm] = mk.split('-').map(Number);
      const daysInMonth = new Date(yy, mm, 0).getDate();
      const dailyStack = agg.singleDoc?.dailyStack || {};

      const keptIdx = [];
      for (let i = 0; i < daysInMonth; i++) {
        let sum = 0;
        bucketsToPlot.forEach(b => { sum += (Number(dailyStack[b.id]?.[i]) || 0); });
        if (!this.sarHideZeroDays || sum > 0) keptIdx.push(i);
      }
      if (!keptIdx.length) {
        for (let i = 0; i < daysInMonth; i++) keptIdx.push(i);
      }

      labels = keptIdx.map(i => String(i + 1));
      fullTitles = keptIdx.map(i => `วันที่ ${i + 1} ${THAI_MONTHS_SHORT[mm - 1]} ${this.statsYearBE}`);
      bucketsToPlot.forEach(b => {
        rawSeriesByBucket[b.id] = keptIdx.map(i => Number(dailyStack[b.id]?.[i]) || 0);
      });
    } else {
      labels = agg.monthlySeries.map(m => m.label);
      fullTitles = agg.monthlySeries.map(m => m.label);
      bucketsToPlot.forEach(b => {
        rawSeriesByBucket[b.id] = agg.monthlySeries.map(m => Number(m.counts[b.id]) || 0);
      });
    }

    const totals = labels.map((_, idx) =>
      bucketsToPlot.reduce((acc, b) => acc + (rawSeriesByBucket[b.id]?.[idx] || 0), 0)
    );
    const positiveTotals = totals.filter(v => v > 0);
    const meanVal = positiveTotals.length
      ? positiveTotals.reduce((a, v) => a + v, 0) / positiveTotals.length
      : 0;
    const maxVal = positiveTotals.length ? Math.max(...positiveTotals) : 0;
    const minVal = positiveTotals.length ? Math.min(...positiveTotals) : 0;
    const showMinMarker = positiveTotals.length > 1 && minVal < maxVal;

    const datasets = bucketsToPlot
      .map(b => ({
        label: b.label,
        data: rawSeriesByBucket[b.id] || [],
        backgroundColor: b.color,
        borderColor: '#FFFFFF',
        borderWidth: 0.8,
        borderRadius: 3,
        maxBarThickness: isMonth ? 20 : 34
      }))
      .filter(ds => ds.data.some(v => v > 0));

    const dailyOverlayPlugin = {
      id: 'plpDailyMeanAndExtremes',
      afterDatasetsDraw(chart) {
        const { ctx: c, chartArea, scales } = chart;
        if (!chartArea || !scales.x || !scales.y) return;

        // เส้นประค่าเฉลี่ย (Mean)
        if (meanVal > 0) {
          const yMean = scales.y.getPixelForValue(meanVal);
          if (yMean >= chartArea.top && yMean <= chartArea.bottom) {
            c.save();
            c.beginPath();
            c.setLineDash([4, 4]);
            c.strokeStyle = 'rgba(32, 58, 60, 0.42)';
            c.lineWidth = 1.2;
            c.moveTo(chartArea.left, yMean);
            c.lineTo(chartArea.right, yMean);
            c.stroke();
            c.setLineDash([]);
            const tag = `เฉลี่ย ${meanVal.toFixed(1)}`;
            c.font = '600 9.5px Sarabun, sans-serif';
            const tw = c.measureText(tag).width + 8;
            const tx = chartArea.right - tw - 2;
            const ty = Math.max(chartArea.top + 2, yMean - 15);
            c.fillStyle = 'rgba(255, 255, 255, 0.9)';
            c.fillRect(tx, ty, tw, 13);
            c.fillStyle = '#5E7275';
            c.textAlign = 'left';
            c.textBaseline = 'middle';
            c.fillText(tag, tx + 4, ty + 6.5);
            c.restore();
          }
        }

        // ยอดรวม + สัญลักษณ์ ▲ สูงสุด / ▼ ต่ำสุด บนยอดแท่ง
        c.save();
        c.textAlign = 'center';
        c.textBaseline = 'bottom';
        const compact = labels.length > 22;
        totals.forEach((tot, i) => {
          if (tot <= 0) return;
          const x = scales.x.getPixelForValue(i);
          const y = scales.y.getPixelForValue(tot);
          const isMax = maxVal > 0 && tot === maxVal;
          const isMin = showMinMarker && tot === minVal;

          if (isMax) {
            c.font = '700 10px Sarabun, sans-serif';
            c.fillStyle = '#DC2626';
            c.fillText(`▲${tot}`, x, y - 4);
          } else if (isMin) {
            c.font = '700 10px Sarabun, sans-serif';
            c.fillStyle = '#2563EB';
            c.fillText(`▼${tot}`, x, y - 4);
          } else if (!compact || tot >= meanVal) {
            c.font = '600 9.5px Sarabun, sans-serif';
            c.fillStyle = '#475569';
            c.fillText(String(tot), x, y - 3);
          }
        });
        c.restore();
      }
    };

    this.dailyChart = new Chart(dailyCtx, {
      type: 'bar',
      data: { labels, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        layout: { padding: { top: 22, right: 6, left: 0, bottom: 0 } },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#203A3C',
            titleColor: '#FFFFFF',
            bodyColor: '#F1F5F9',
            padding: 10,
            cornerRadius: 12,
            boxWidth: 10,
            boxHeight: 10,
            boxPadding: 4,
            filter: (item) => Number(item.raw) > 0,
            callbacks: {
              title: (items) => {
                if (!items || !items.length) return '';
                const idx = items[0].dataIndex;
                const tot = totals[idx] || 0;
                const tag = (maxVal > 0 && tot === maxVal) ? ' · ▲ สูงสุด' : (showMinMarker && tot === minVal) ? ' · ▼ ต่ำสุด' : '';
                return `${fullTitles[idx] || labels[idx]} · รวม ${tot} ครั้ง${tag}`;
              },
              label: (item) => {
                const idx = item.dataIndex;
                const tot = totals[idx] || 1;
                const v = Number(item.raw) || 0;
                const pct = Math.round((v / tot) * 100);
                return ` ${item.dataset.label}: ${v} ครั้ง (${pct}%)`;
              }
            }
          }
        },
        scales: {
          x: {
            stacked: true,
            grid: { display: false },
            border: { color: '#E2ECF2' },
            ticks: {
              color: '#5E7275',
              font: { size: 10, family: 'Sarabun, sans-serif' },
              maxRotation: 0,
              minRotation: 0,
              autoSkip: true,
              maxTicksLimit: isMonth ? 16 : 12
            }
          },
          y: {
            stacked: true,
            beginAtZero: true,
            grace: '18%',
            border: { display: false },
            grid: { color: '#E8F0F5', borderDash: [4, 4] },
            ticks: { stepSize: 1, precision: 0, color: '#5E7275', font: { size: 10, family: 'Sarabun, sans-serif' } }
          }
        }
      },
      plugins: [dailyOverlayPlugin]
    });
  },

  async exportNurseExcel() {
    if (!window.XLSX) return this.app.toast('กำลังโหลดตัวสร้างไฟล์ Excel ค่ะ', 'error');
    if (this.exportingExcel) return;
    this.exportingExcel = true;
    this.app.showLoadingOverlay?.('กำลังสร้างไฟล์ Excel', 'กำลังรวบรวมรายการเคส...');
    this.app.render();

    try {
      const range = this.getStatsRangeISO();
      const scopeMeta = this.getStatsScopeMeta();
      const agg = this.aggregateStatsForPeriod();
      const rawCases = await FB.getDocsQuery('infirmaryCases', [
        where('date', '>=', range.start),
        where('date', '<=', range.end)
      ]);
      const allCases = (rawCases || [])
        .filter(c => (!c.date || (c.date >= range.start && c.date <= range.end)) && this.isCaseMatchingStatsScope(c))
        .sort((a, b) => `${a.date || ''} ${a.time || ''}`.localeCompare(`${b.date || ''} ${b.time || ''}`));

      const summaryRows = [
        ['รายงานสถิติเรือนพยาบาล', range.label],
        ['ขอบเขตข้อมูล', scopeMeta.full],
        ['โรงเรียน', this.app.getCfg().schoolName || ''],
        [],
        ['รายการ', 'จำนวน'],
        ['รับบริการทั้งหมด (ครั้ง)', agg.totalVisits],
        ['วันทำการ (ครั้ง)', agg.workDayVisits],
        ['วันหยุด (ครั้ง)', agg.holidayVisits],
        [],
        ['จำแนกรายหอนอน', 'จำนวน (ครั้ง)'],
        ...DORMS.map(dm => [`หอ${dm.full}`, agg.dormCnt[dm.id] || 0]),
        ['นักเรียนไป-กลับ', agg.dormCnt.day || 0]
      ];

      const detailRows = [['วันที่', 'เวลา', 'ชื่อเล่น', 'ชื่อ–สกุล', 'ห้องเรียน', 'หอนอน', 'อาการ', 'การดูแล', 'สถานะ', 'สถานพยาบาล']];
      allCases.forEach(c => {
        const dm = c.dormId && c.dormId !== 'day' ? getDorm(c.dormId).short : 'ไป-กลับ';
        const symTxt = Array.isArray(c.symptoms) ? c.symptoms.join(', ') : (c.symptoms || '');
        detailRows.push([
          c.date || '', c.time || '', c.nickname || '', c.studentName || c.studentNameNoTitle || '',
          c.className || '', dm, symTxt, c.service || '', normalizeCaseStatus(c.status), c.hospital || ''
        ]);
      });

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryRows), 'สรุปสถิติ');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(detailRows), 'รายการเคสทั้งหมด');
      XLSX.writeFile(wb, `สถิติเรือนพยาบาล_${scopeMeta.fileTag}_${range.start}_${range.end}.xlsx`);
      this.app.toast(`ส่งออก Excel เรียบร้อยแล้ว (${allCases.length} เคส)`, 'success');
    } catch (err) {
      this.app.toast(`ส่งออก Excel ไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      this.exportingExcel = false;
      this.app.hideLoadingOverlay?.();
      this.app.render();
      if (this.tab === 'stats' && this.statsSubTab === 'sar') this.renderSarCharts();
    }
  },

  /* ========================================================================
   * Export Word (.docx) รายงานสถิติเรือนพยาบาล ภาษาสุภาพทางการ
   * รองรับรายเดือน / รายภาคเรียน / รายปีการศึกษา · ฝังภาพกราฟ 2x · แสดงกลุ่มอาการครบทั้งหมด
   * ======================================================================== */
  openNurseSarWordSheet() {
    const range = this.getStatsRangeISO();
    const periodPrefix = this.statsGranularity === 'month'
      ? `ประจำเดือน${range.label}`
      : `ประจำ${range.label}`;

    this._sarWordDraft = {
      reportTitle: 'รายงานสถิติการให้บริการงานส่งเสริมสุขภาพ',
      periodLabel: periodPrefix,
      includeCharts: true,
      includeTopStudents: true,
      reporterName: this.app.profile?.name || '',
      reporterRole: 'ครูพยาบาล / เจ้าหน้าที่งานส่งเสริมสุขภาพ',
      directorName: this.app?.getCfg?.()?.directorName || ''
    };
    this.renderNurseSarWordSheet();
  },

  renderNurseSarWordSheet() {
    const d = this._sarWordDraft;
    if (!d) return;
    const agg = this.aggregateStatsForPeriod();
    const symCount = Object.values(agg.symCnt || {}).filter(v => v > 0).length;

    this.app.openSheet(`
      <div class="p-4 pb-3 border-b border-line/70 flex items-center justify-between shrink-0">
        <div class="min-w-0">
          <h3 class="plp-t-section text-ink truncate">ส่งออก Word รายงานสถิติทางการ</h3>
          <p class="text-xs text-muted truncate">${esc(d.periodLabel)} · ${esc(this.getStatsScopeMeta().short)} · ${agg.totalVisits} ครั้ง · ${symCount} กลุ่มอาการ</p>
        </div>
        <button type="button" onclick="APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-[#EBF1F6] text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>

      <div class="p-4 space-y-3.5 overflow-y-auto flex-1 text-xs">
        <div class="space-y-1.5">
          <label class="plp-label">ขอบเขตข้อมูลในรายงาน</label>
          <div class="bg-[#F2F7FD] p-1 rounded-xl grid grid-cols-3 gap-1">
            ${[['in_school','ใน รร.'],['entry_atk','รับเข้า รร.'],['all','ทั้งหมด']].map(([sk, sl]) => `
              <button type="button" onclick="window.ROLE_NURSE.statsScope='${sk}';window.ROLE_NURSE.renderNurseSarWordSheet();" class="h-8 rounded-lg font-bold text-[11px] transition ${this.statsScope===sk ? 'bg-white text-ink shadow-sm' : 'text-muted'}">${sl}</button>
            `).join('')}
          </div>
          <p class="text-[11px] text-muted">${esc(this.getStatsScopeMeta().full)}</p>
        </div>

        <div class="plp-field">
          <label class="plp-label">ชื่อหัวรายงาน</label>
          <input type="text" value="${esc(d.reportTitle)}" oninput="window.ROLE_NURSE._sarWordDraft.reportTitle=this.value;" class="plp-input font-semibold" />
        </div>

        <div class="plp-field">
          <label class="plp-label">ช่วงเวลาที่ระบุบนหัวรายงาน</label>
          <input type="text" value="${esc(d.periodLabel)}" oninput="window.ROLE_NURSE._sarWordDraft.periodLabel=this.value;" class="plp-input" />
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div class="plp-field">
            <label class="plp-label">ชื่อผู้รายงาน (ครูพยาบาล)</label>
            <input type="text" value="${esc(d.reporterName)}" oninput="window.ROLE_NURSE._sarWordDraft.reporterName=this.value;" placeholder="เว้นว่างเพื่อพิมพ์เส้นประ" class="plp-input" />
          </div>
          <div class="plp-field">
            <label class="plp-label">ชื่อผู้อำนวยการโรงเรียน (ถ้ามี)</label>
            <input type="text" value="${esc(d.directorName)}" oninput="window.ROLE_NURSE._sarWordDraft.directorName=this.value;" placeholder="เว้นว่างเพื่อพิมพ์เส้นประ" class="plp-input" />
          </div>
        </div>

      </div>

      <div class="p-4 bg-white border-t border-line/70 shrink-0 sheet-safe-pb">
        <button type="button" onclick="window.ROLE_NURSE.exportNurseSarWord(this)" class="plp-btn plp-btn-primary w-full">สร้างและดาวน์โหลดไฟล์ Word (.docx)</button>
      </div>
    `, false, true, false);
  },

  async renderOffscreenChartPngBytes(config, width = 1160, height = 440) {
    if (!window.Chart) return null;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.style.cssText = 'position:fixed;left:-99999px;top:0;visibility:hidden;pointer-events:none;';
    document.body.appendChild(canvas);

    const whiteBgPlugin = {
      id: 'plpWordWhiteBg',
      beforeDraw(chart) {
        const { ctx } = chart;
        ctx.save();
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, chart.width, chart.height);
        ctx.restore();
      }
    };

    let ch = null;
    try {
      const mergedPlugins = [whiteBgPlugin, ...(config.plugins || [])];
      ch = new Chart(canvas.getContext('2d'), {
        ...config,
        options: {
          ...(config.options || {}),
          responsive: false,
          maintainAspectRatio: false,
          animation: false,
          devicePixelRatio: 1
        },
        plugins: mergedPlugins
      });
      ch.update('none');
      const dataUrl = canvas.toDataURL('image/png', 1.0);
      return dataUrlToUint8Array(dataUrl);
    } catch (err) {
      console.error('Offscreen chart render error:', err);
      return null;
    } finally {
      try { if (ch) ch.destroy(); } catch (_) {}
      canvas.remove();
    }
  },

  async buildSarWordChartImages(agg, isMonth) {
    const uiBuckets = this.getSarChartBuckets(false);
    const images = [];

    // ภาพที่ 1: กราฟแท่งรายหอนอน 2x (ข้ามหอนอนที่มียอดเป็น 0)
    const activeDormBuckets = uiBuckets.filter(b => (agg.dormCnt[b.id] || 0) > 0);
    if (activeDormBuckets.length) {
      const dormVals = activeDormBuckets.map(b => agg.dormCnt[b.id] || 0);
      const dormLabelPlugin = {
        id: 'plpWordDormLabels',
        afterDatasetsDraw(chart) {
          const { ctx: c } = chart;
          const meta = chart.getDatasetMeta(0);
          if (!meta?.data) return;
          c.save();
          c.font = '700 22px Sarabun, sans-serif';
          c.fillStyle = '#203A3C';
          c.textAlign = 'center';
          c.textBaseline = 'bottom';
          meta.data.forEach((bar, i) => {
            const v = dormVals[i] || 0;
            if (v > 0) c.fillText(String(v), bar.x, bar.y - 10);
          });
          c.restore();
        }
      };

      const img1Bytes = await this.renderOffscreenChartPngBytes({
        type: 'bar',
        data: {
          labels: activeDormBuckets.map(b => b.label),
          datasets: [{
            data: dormVals,
            backgroundColor: activeDormBuckets.map(b => b.color),
            borderRadius: { topLeft: 14, topRight: 14, bottomLeft: 0, bottomRight: 0 },
            borderSkipped: 'bottom',
            maxBarThickness: 78
          }]
        },
        options: {
          layout: { padding: { top: 44, right: 24, left: 16, bottom: 12 } },
          plugins: { legend: { display: false } },
          scales: {
            x: {
              grid: { display: false },
              border: { color: '#CBD5E1' },
              ticks: { color: '#1E293B', font: { size: 22, weight: '700', family: 'Sarabun, sans-serif' } }
            },
            y: {
              beginAtZero: true,
              grace: '18%',
              border: { display: false },
              grid: { color: '#E2E8F0', borderDash: [6, 6] },
              ticks: { stepSize: 1, precision: 0, color: '#475569', font: { size: 19, family: 'Sarabun, sans-serif' } }
            }
          }
        },
        plugins: [dormLabelPlugin]
      }, 1160, 430);

      if (img1Bytes) {
        images.push({
          rId: 'rId10',
          docPrId: 101,
          filename: 'chart_dorm.png',
          bytes: img1Bytes,
          cxEmu: 5760000,
          cyEmu: Math.round(5760000 * 430 / 1160),
          caption: 'แผนภูมิที่ 1 จำนวนครั้งการรับบริการงานส่งเสริมสุขภาพจำแนกตามหอนอนและนักเรียนไป-กลับ'
        });
      }
    }

    // ภาพที่ 2: กราฟรายวัน / รายเดือนจำแนกตามหอ (ข้ามวัน/เดือนที่เป็น 0 + ใช้ชื่อเดือนเต็มไม่ใช้คำย่อ)
    let labels = [];
    const seriesByBucket = {};
    if (isMonth) {
      const mk = this.getStatsMonthKey();
      const [yy, mm] = mk.split('-').map(Number);
      const daysInMonth = new Date(yy, mm, 0).getDate();
      const dailyStack = agg.singleDoc?.dailyStack || {};
      const keptDays = [];
      for (let i = 0; i < daysInMonth; i++) {
        const daySum = uiBuckets.reduce((acc, b) => acc + (Number(dailyStack[b.id]?.[i]) || 0), 0);
        if (daySum > 0) keptDays.push(i);
      }
      labels = keptDays.map(i => String(i + 1));
      uiBuckets.forEach(b => {
        seriesByBucket[b.id] = keptDays.map(i => Number(dailyStack[b.id]?.[i]) || 0);
      });
    } else {
      const keptMonths = agg.monthlySeries.filter(m =>
        uiBuckets.reduce((acc, b) => acc + (Number(m.counts[b.id]) || 0), 0) > 0
      );
      labels = keptMonths.map(m => {
        const [, mm] = String(m.ym || '').split('-').map(Number);
        return THAI_MONTHS_FULL[(mm || 1) - 1] || m.label;
      });
      uiBuckets.forEach(b => {
        seriesByBucket[b.id] = keptMonths.map(m => Number(m.counts[b.id]) || 0);
      });
    }

    if (labels.length) {
      const totals = labels.map((_, idx) => uiBuckets.reduce((acc, b) => acc + (seriesByBucket[b.id]?.[idx] || 0), 0));
      const posTotals = totals.filter(v => v > 0);
      const meanVal = posTotals.length ? posTotals.reduce((a, v) => a + v, 0) / posTotals.length : 0;
      const maxVal = posTotals.length ? Math.max(...posTotals) : 0;
      const minVal = posTotals.length ? Math.min(...posTotals) : 0;
      const showMin = posTotals.length > 1 && minVal < maxVal;

      const dailyWordOverlay = {
        id: 'plpWordDailyOverlay',
        afterDatasetsDraw(chart) {
          const { ctx: c, chartArea, scales } = chart;
          if (!chartArea || !scales.x || !scales.y) return;
          if (meanVal > 0) {
            const yMean = scales.y.getPixelForValue(meanVal);
            if (yMean >= chartArea.top && yMean <= chartArea.bottom) {
              c.save();
              c.beginPath();
              c.setLineDash([8, 6]);
              c.strokeStyle = 'rgba(32, 58, 60, 0.55)';
              c.lineWidth = 2;
              c.moveTo(chartArea.left, yMean);
              c.lineTo(chartArea.right, yMean);
              c.stroke();
              c.setLineDash([]);
              const tag = `ค่าเฉลี่ย ${meanVal.toFixed(1)} ครั้ง`;
              c.font = '700 18px Sarabun, sans-serif';
              const tw = c.measureText(tag).width + 14;
              const tx = chartArea.right - tw - 6;
              const ty = Math.max(chartArea.top + 4, yMean - 28);
              c.fillStyle = 'rgba(255,255,255,0.94)';
              c.fillRect(tx, ty, tw, 24);
              c.fillStyle = '#334155';
              c.textAlign = 'left';
              c.textBaseline = 'middle';
              c.fillText(tag, tx + 7, ty + 12);
              c.restore();
            }
          }
          c.save();
          c.textAlign = 'center';
          c.textBaseline = 'bottom';
          totals.forEach((tot, i) => {
            if (tot <= 0) return;
            const x = scales.x.getPixelForValue(i);
            const y = scales.y.getPixelForValue(tot);
            if (maxVal > 0 && tot === maxVal) {
              c.font = '700 19px Sarabun, sans-serif';
              c.fillStyle = '#DC2626';
              c.fillText(`▲${tot}`, x, y - 6);
            } else if (showMin && tot === minVal) {
              c.font = '700 19px Sarabun, sans-serif';
              c.fillStyle = '#2563EB';
              c.fillText(`▼${tot}`, x, y - 6);
            } else {
              c.font = '600 17px Sarabun, sans-serif';
              c.fillStyle = '#334155';
              c.fillText(String(tot), x, y - 5);
            }
          });
          c.restore();
        }
      };

      const img2Bytes = await this.renderOffscreenChartPngBytes({
        type: 'bar',
        data: {
          labels,
          datasets: uiBuckets.map(b => ({
            label: b.label,
            data: seriesByBucket[b.id] || [],
            backgroundColor: b.color,
            borderColor: '#FFFFFF',
            borderWidth: 1.5,
            borderRadius: 4,
            maxBarThickness: isMonth ? 34 : 62
          })).filter(ds => ds.data.some(v => v > 0))
        },
        options: {
          layout: { padding: { top: 44, right: 20, left: 12, bottom: 8 } },
          plugins: {
            legend: {
              position: 'bottom',
              labels: {
                usePointStyle: true,
                pointStyle: 'circle',
                boxWidth: 14,
                padding: 18,
                color: '#1E293B',
                font: { size: 19, weight: '600', family: 'Sarabun, sans-serif' }
              }
            }
          },
          scales: {
            x: {
              stacked: true,
              grid: { display: false },
              border: { color: '#CBD5E1' },
              ticks: {
                color: '#334155',
                font: { size: isMonth ? 17 : (labels.length > 8 ? 15 : 19), weight: '600', family: 'Sarabun, sans-serif' },
                maxRotation: 0,
                minRotation: 0
              }
            },
            y: {
              stacked: true,
              beginAtZero: true,
              grace: '18%',
              border: { display: false },
              grid: { color: '#E2E8F0', borderDash: [6, 6] },
              ticks: { stepSize: 1, precision: 0, color: '#475569', font: { size: 18, family: 'Sarabun, sans-serif' } }
            }
          }
        },
        plugins: [dailyWordOverlay]
      }, 1160, 470);

      if (img2Bytes) {
        images.push({
          rId: 'rId11',
          docPrId: 102,
          filename: 'chart_daily.png',
          bytes: img2Bytes,
          cxEmu: 5760000,
          cyEmu: Math.round(5760000 * 470 / 1160),
          caption: isMonth
            ? `แผนภูมิที่ ${images.length + 1} แนวโน้มจำนวนผู้รับบริการรายวันจำแนกตามหอนอน พร้อมค่าเฉลี่ย (เส้นประ) และวันที่มีจำนวนสูงสุดและต่ำสุด`
            : `แผนภูมิที่ ${images.length + 1} แนวโน้มจำนวนผู้รับบริการรายเดือนจำแนกตามหอนอน พร้อมค่าเฉลี่ย (เส้นประ) และเดือนที่มีจำนวนสูงสุดและต่ำสุด`
        });
      }
    }

    return images;
  },

  async exportNurseSarWord(btnEl) {
    if (this.exportingWord) return;
    const d = this._sarWordDraft || {};
    const cfg = this.app.getCfg();
    const schoolName = cfg.schoolName || 'โรงเรียนพิษณุโลกปัญญานุกูล';
    const isMonth = this.statsGranularity === 'month';
    const range = this.getStatsRangeISO();
    const agg = this.aggregateStatsForPeriod();

    const run = async () => {
      this.exportingWord = true;
      this.app.showLoadingOverlay?.('กำลังสร้างรายงาน Word ทางการ (.docx)', 'กำลังจัดรูปแบบสารบรรณและแผนภูมิความคมชัดสูง...');
      try {
        const totalV = agg.totalVisits || 0;
        const pctNum = (v, base = totalV) => base > 0 ? ((v / base) * 100).toFixed(1) : '0.0';

        const avgWorkOpen = agg.workDaysWithData ? (agg.workDayVisits / agg.workDaysWithData).toFixed(2) : '0.00';
        const avgHolOpen = agg.holidaysWithData ? (agg.holidayVisits / agg.holidaysWithData).toFixed(2) : '0.00';
        const avgWorkAll = agg.totalCalendarWorkdays ? (agg.workDayVisits / agg.totalCalendarWorkdays).toFixed(2) : '0.00';
        const avgHolAll = agg.totalCalendarHolidays ? (agg.holidayVisits / agg.totalCalendarHolidays).toFixed(2) : '0.00';
        const peakDayWordLabel = (agg.peakDayISO && agg.peakDayCount > 0)
          ? `${formatWordFullThaiDate(agg.peakDayISO, false)} (${agg.peakDayCount} ครั้ง)`
          : '';

        // กรองเฉพาะรายการที่ค่า > 0 ทุกหมวด (ข้ามสถิติที่เป็น 0)
        const dormRowsData = [
          ...DORMS.map(dm => ({ id: dm.id, label: `หอ${dm.full}`, count: agg.dormCnt[dm.id] || 0 })),
          { id: 'day', label: 'นักเรียนไป-กลับ', count: agg.dormCnt.day || 0 }
        ].filter(r => r.count > 0);
        const topDorm = [...dormRowsData].sort((a, b) => b.count - a.count)[0];

        const allSymRows = Object.entries(agg.symCnt || {})
          .filter(([, cnt]) => cnt > 0)
          .sort((a, b) => b[1] - a[1]);
        const totalSymMentions = allSymRows.reduce((acc, [, v]) => acc + v, 0);
        const topSym = allSymRows[0];

        const scopeMeta = this.getStatsScopeMeta();
        // โรคติดต่อในช่วงเวลาและขอบเขตที่เลือก (แยกโรคเดี่ยว vs โรคพบร่วม, เฉพาะ > 0)
        const periodPathogenEvents = this.getNormalizedPathogenEvents()
          .filter(ev => {
            if (ev.date < range.start || ev.date > range.end) return false;
            if (this.statsScope === 'in_school') return !ev.preEntry;
            if (this.statsScope === 'entry_atk') return Boolean(ev.preEntry);
            return true;
          });
        const pComboMap = {};
        periodPathogenEvents.forEach(ev => {
          const canon = [...new Set(ev.diseases.map(canonicalizeDiseaseName).filter(Boolean))];
          const lbl = formatDiseaseCombinationLabel(canon);
          if (!pComboMap[lbl]) pComboMap[lbl] = { label: lbl, isCombo: canon.length > 1, count: 0 };
          pComboMap[lbl].count += 1;
        });
        const pSingleList = Object.values(pComboMap).filter(x => !x.isCombo && x.count > 0).sort((a, b) => b.count - a.count);
        const pComboList = Object.values(pComboMap).filter(x => x.isCombo && x.count > 0).sort((a, b) => b.count - a.count);

        const images = (d.includeCharts && totalV > 0) ? await this.buildSarWordChartImages(agg, isMonth) : [];

        // ความกว้างเนื้อหาหน้า A4 แบบ Preset สารบรรณ (ขอบซ้าย 3.0 ซม. + ขวา 2.0 ซม. = 9,071 twips)
        const secTitle = (txt) => docxPara(
          docxRun(txt, { bold: true, sizePt: 16, color: '152729' }),
          { before: 180, after: 80, keepNext: true, borderBottom: 'CBD5E1', borderBottomSz: 6 }
        );
        const thCell = (txt, w, align = 'center') => docxCell(
          docxPara(docxRun(txt, { bold: true, sizePt: 15, color: '152729' }), { align, before: 0, after: 0 }),
          { width: w, fill: 'E6F1F4', vAlign: 'center' }
        );
        const tdCell = (txt, w, align = 'left', bold = false, fill = '') => docxCell(
          docxPara(docxRun(txt, { bold, sizePt: 15, color: '1F2937' }), { align, before: 0, after: 0 }),
          { width: w, fill: fill || undefined, vAlign: 'center' }
        );

        const bodyParts = [];

        // ส่วนหัวเอกสารทางการ (ไม่ใช้คำย่อ)
        bodyParts.push(docxPara(docxRun(d.reportTitle || 'รายงานสถิติการให้บริการงานส่งเสริมสุขภาพ', { bold: true, sizePt: 18, color: '152729' }), { align: 'center', before: 0, after: 30 }));
        bodyParts.push(docxPara(docxRun(schoolName, { bold: true, sizePt: 17, color: '152729' }), { align: 'center', before: 0, after: 30 }));
        bodyParts.push(docxPara(docxRun(`${d.periodLabel || range.label} (ตั้งแต่${formatWordFullThaiDate(range.start, true)} ถึง${formatWordFullThaiDate(range.end, true)})`, { sizePt: 16, color: '334155' }), { align: 'center', before: 0, after: 20 }));
        bodyParts.push(docxPara(docxRun(`ขอบเขตข้อมูล: ${scopeMeta.full}`, { sizePt: 14, color: '5E7275' }), { align: 'center', before: 0, after: 140, borderBottom: '203A3C', borderBottomSz: 12 }));

        // 1. สรุปภาพรวม (ความเรียงภาษาสุภาพทางการ · ตัดคำไทย U+200B · จัดกระจายไทย · ย่อหน้า 1.25 ซม.)
        let secNum = 1;
        bodyParts.push(secTitle(`${secNum}. สรุปภาพรวมการให้บริการ`));
        secNum++;

        const periodWord = this.statsGranularity === 'month' ? 'ในรอบเดือนดังกล่าว' : this.statsGranularity === 'term' ? 'ตลอดภาคเรียนดังกล่าว' : 'ตลอดปีการศึกษาดังกล่าว';

        if (totalV > 0) {
          const uniquePart = agg.uniqueCount > 0
            ? ` (${isMonth ? 'คิดเป็นรายบุคคลจำนวน' : 'ยอดสะสมรายบุคคลจำนวน'} ${agg.uniqueCount.toLocaleString()} คน)`
            : '';
          let daySplitPart = '';
          if (agg.workDayVisits > 0 && agg.holidayVisits > 0) {
            daySplitPart = ` แบ่งเป็นการรับบริการในวันทำการจำนวน ${agg.workDayVisits.toLocaleString()} ครั้ง (เฉลี่ย ${avgWorkOpen} ครั้งต่อวันเปิดทำการ) และในวันหยุดจำนวน ${agg.holidayVisits.toLocaleString()} ครั้ง (เฉลี่ย ${avgHolOpen} ครั้งต่อวันที่มีผู้รับบริการ)`;
          } else if (agg.workDayVisits > 0) {
            daySplitPart = ` เป็นการรับบริการในวันทำการจำนวน ${agg.workDayVisits.toLocaleString()} ครั้ง (เฉลี่ย ${avgWorkOpen} ครั้งต่อวันเปิดทำการ)`;
          } else if (agg.holidayVisits > 0) {
            daySplitPart = ` เป็นการรับบริการในวันหยุดจำนวน ${agg.holidayVisits.toLocaleString()} ครั้ง (เฉลี่ย ${avgHolOpen} ครั้งต่อวันที่มีผู้รับบริการ)`;
          }
          const peakPart = peakDayWordLabel ? ` โดยมีวันที่มีผู้มารับบริการสูงสุด คือ วันที่ ${peakDayWordLabel}` : '';
          const p1Text = `งานส่งเสริมสุขภาพ ${schoolName} ได้ดำเนินการดูแลสุขภาพ ปฐมพยาบาล และติดตามอาการเจ็บป่วยของนักเรียน${periodWord} มีนักเรียนเข้ารับบริการรวมทั้งสิ้น ${totalV.toLocaleString()} ครั้ง${uniquePart}${daySplitPart}${peakPart}`;
          bodyParts.push(docxPara(docxRun(p1Text, { sizePt: 16, zwsp: true }), { align: 'thaiDistribute', firstLine: 709, before: 40, after: 80 }));

          const p2Clauses = [];
          if (topDorm && topDorm.count > 0) {
            p2Clauses.push(`กลุ่มที่เข้ารับบริการมากที่สุด ได้แก่ ${topDorm.label} จำนวน ${topDorm.count.toLocaleString()} ครั้ง (ร้อยละ ${pctNum(topDorm.count)})`);
          }
          if (topSym && topSym[1] > 0) {
            p2Clauses.push(`อาการที่พบมากเป็นอันดับแรก คือ ${topSym[0]} จำนวน ${topSym[1].toLocaleString()} ครั้ง (ร้อยละ ${pctNum(topSym[1], totalSymMentions)})`);
          }
          if (agg.refStats.refer > 0) {
            const durFull = agg.refStats.referDurationCount ? formatWordDurationFull(agg.refAvgMins) : '';
            p2Clauses.push(`มีการส่งต่อนักเรียนไปรับการรักษา ณ สถานพยาบาลภายนอกจำนวน ${agg.refStats.refer.toLocaleString()} ครั้ง${durFull ? ` (ใช้ระยะเวลาดำเนินการเฉลี่ย ${durFull})` : ''}`);
          }
          const p2Lead = p2Clauses.length ? p2Clauses.join(' สำหรับ') + ' ' : '';
          const p2Text = `${p2Lead}ทั้งนี้ งานส่งเสริมสุขภาพได้บันทึกและติดตามอาการของนักเรียนอย่างใกล้ชิดตามมาตรฐานความปลอดภัยของสถานศึกษา`;
          bodyParts.push(docxPara(docxRun(p2Text, { sizePt: 16, zwsp: true }), { align: 'thaiDistribute', firstLine: 709, before: 0, after: 100 }));
        } else {
          const pEmpty = `งานส่งเสริมสุขภาพ ${schoolName} ไม่มีรายการบันทึกการเข้ารับบริการของนักเรียนในช่วงเวลาดังกล่าว`;
          bodyParts.push(docxPara(docxRun(pEmpty, { sizePt: 16, zwsp: true }), { align: 'thaiDistribute', firstLine: 709, before: 40, after: 100 }));
        }

        // ตารางสรุปตัวเลขหลัก (แสดงเฉพาะแถวที่ค่า > 0)
        const kpiW = [4971, 1950, 2150];
        const kpiDataRows = [];
        if (agg.uniqueCount > 0) {
          kpiDataRows.push(docxRow([
            tdCell(isMonth ? 'นักเรียนที่มารับบริการ (รายบุคคล)' : 'ยอดสะสมนักเรียนที่มารับบริการ (รายบุคคล)', kpiW[0]),
            tdCell(`${agg.uniqueCount.toLocaleString()} คน`, kpiW[1], 'right', true),
            tdCell('-', kpiW[2], 'center')
          ]));
        }
        if (totalV > 0) {
          kpiDataRows.push(docxRow([
            tdCell('จำนวนครั้งการรับบริการทั้งหมด', kpiW[0]),
            tdCell(`${totalV.toLocaleString()} ครั้ง`, kpiW[1], 'right', true),
            tdCell('รวมทุกช่วงเวลา', kpiW[2], 'center')
          ]));
        }
        if (agg.workDayVisits > 0) {
          kpiDataRows.push(docxRow([
            tdCell(`การรับบริการในวันทำการ (มีผู้รับบริการ ${agg.workDaysWithData} วัน)`, kpiW[0]),
            tdCell(`${agg.workDayVisits.toLocaleString()} ครั้ง`, kpiW[1], 'right', true),
            tdCell(`เฉลี่ยวันเปิด ${avgWorkOpen} / ทุกวัน ${avgWorkAll}`, kpiW[2], 'center')
          ]));
        }
        if (agg.holidayVisits > 0) {
          kpiDataRows.push(docxRow([
            tdCell(`การรับบริการในวันหยุด (มีผู้รับบริการ ${agg.holidaysWithData} วัน)`, kpiW[0]),
            tdCell(`${agg.holidayVisits.toLocaleString()} ครั้ง`, kpiW[1], 'right', true),
            tdCell(`เฉลี่ยวันเปิด ${avgHolOpen} / ทุกวัน ${avgHolAll}`, kpiW[2], 'center')
          ]));
        }
        if (peakDayWordLabel) {
          kpiDataRows.push(docxRow([
            tdCell('วันที่รับบริการสูงสุด', kpiW[0]),
            docxCell(docxPara(docxRun(peakDayWordLabel, { bold: true, sizePt: 15, color: '1F5C87' }), { align: 'right', before: 0, after: 0 }), { width: kpiW[1] + kpiW[2], gridSpan: 2, vAlign: 'center' })
          ]));
        }
        if (kpiDataRows.length) {
          const kpiRows = [
            docxRow([thCell('รายการตัวชี้วัดสำคัญ', kpiW[0], 'left'), thCell('จำนวน / ค่าเฉลี่ย', kpiW[1]), thCell('หมายเหตุ', kpiW[2])], { header: true }),
            ...kpiDataRows
          ];
          bodyParts.push(docxTable(kpiRows, kpiW, { bordered: true, borderColor: 'CBD5E1' }));
        }

        // 2. แผนภูมิฝังความคมชัดสูง 2x
        if (images.length) {
          bodyParts.push(secTitle(`${secNum}. แผนภูมิแสดงสถิติการให้บริการ`));
          secNum++;
          images.forEach(img => {
            bodyParts.push(docxImagePara(img.rId, img.docPrId, img.cxEmu, img.cyEmu, img.caption));
          });
        }

        // 3. ตารางจำแนกรายหอนอน (เฉพาะหอที่มีข้อมูล > 0, ลบ % ออกจากเซลล์และหัวคอลัมน์)
        if (dormRowsData.length) {
          bodyParts.push(secTitle(`${secNum}. สถิติการรับบริการจำแนกตามหอนอนและนักเรียนไป-กลับ`));
          secNum++;
          const dColW = [900, 4871, 1700, 1600];
          const dormTblRows = [
            docxRow([thCell('ลำดับ', dColW[0]), thCell('หอนอน / กลุ่มนักเรียน', dColW[1], 'left'), thCell('จำนวน (ครั้ง)', dColW[2]), thCell('ร้อยละ', dColW[3])], { header: true }),
            ...dormRowsData.map((r, i) => docxRow([
              tdCell(String(i + 1), dColW[0], 'center', false, i % 2 === 1 ? 'F8FAFC' : ''),
              tdCell(r.label, dColW[1], 'left', false, i % 2 === 1 ? 'F8FAFC' : ''),
              tdCell(r.count.toLocaleString(), dColW[2], 'right', true, i % 2 === 1 ? 'F8FAFC' : ''),
              tdCell(pctNum(r.count), dColW[3], 'right', false, i % 2 === 1 ? 'F8FAFC' : '')
            ])),
            docxRow([
              docxCell(docxPara(docxRun('รวมทั้งสิ้น', { bold: true, sizePt: 15 }), { align: 'center', before: 0, after: 0 }), { width: dColW[0] + dColW[1], gridSpan: 2, fill: 'F1F5F9', vAlign: 'center' }),
              tdCell(totalV.toLocaleString(), dColW[2], 'right', true, 'F1F5F9'),
              tdCell('100.0', dColW[3], 'right', true, 'F1F5F9')
            ])
          ];
          bodyParts.push(docxTable(dormTblRows, dColW, { bordered: true, borderColor: 'CBD5E1' }));
        }

        // 4. การดูแลและส่งต่อ (ข้ามรายการที่เป็น 0 และข้ามทั้งหัวข้อหากทุกค่าเป็น 0)
        const refList = [
          ['ไป-กลับงานส่งเสริมสุขภาพ (ตรวจรักษาและกลับเข้าชั้นเรียนหรือหอนอน)', agg.refStats.opd || 0],
          ['ดูแลอาการที่เรือนนอน (วันหยุดหรือนอกเวลาราชการ)', agg.refStats.dormCare || 0],
          ['นอนพักสังเกตอาการ ณ ห้องพยาบาล', agg.refStats.admit || 0],
          ['ส่งต่อผู้ปกครองรับกลับบ้าน', agg.refStats.home || 0],
          ['ส่งต่อโรงพยาบาลเพื่อรับการรักษาเพิ่มเติม', agg.refStats.refer || 0]
        ].filter(([, v]) => v > 0);
        if (refList.length) {
          bodyParts.push(secTitle(`${secNum}. ข้อมูลการดูแลรักษาและการส่งต่อ`));
          secNum++;
          const refTotal = refList.reduce((acc, [, v]) => acc + v, 0) || totalV;
          const rColW = [5771, 1700, 1600];
          const refTblRows = [
            docxRow([thCell('ประเภทการดูแลและส่งต่อ', rColW[0], 'left'), thCell('จำนวน (ครั้ง)', rColW[1]), thCell('ร้อยละ', rColW[2])], { header: true }),
            ...refList.map(([lbl, v], i) => docxRow([
              tdCell(lbl, rColW[0], 'left', false, i % 2 === 1 ? 'F8FAFC' : ''),
              tdCell(v.toLocaleString(), rColW[1], 'right', true, i % 2 === 1 ? 'F8FAFC' : ''),
              tdCell(pctNum(v, refTotal), rColW[2], 'right', false, i % 2 === 1 ? 'F8FAFC' : '')
            ]))
          ];
          bodyParts.push(docxTable(refTblRows, rColW, { bordered: true, borderColor: 'CBD5E1' }));
          if (agg.refStats.referDurationCount > 0 && agg.refStats.referDurationTotalMins > 0) {
            bodyParts.push(docxPara(docxRun(`หมายเหตุ: ระยะเวลาในการส่งต่อโรงพยาบาลเฉลี่ย ${formatWordDurationFull(agg.refAvgMins)} ต่อครั้ง (ระยะเวลารวมทั้งหมด ${formatWordDurationFull(agg.refStats.referDurationTotalMins)})`, { sizePt: 14.5, italic: true, color: '475569', zwsp: true }), { align: 'thaiDistribute', before: 60, after: 80 }));
          }
        }

        // 5. ช่วงเวลาที่เคสหนาแน่น (ไม่ใช้คำย่อ "น." และข้ามช่วงเวลาที่เป็น 0)
        const peakData = [
          ['ช่วงเช้า', 'เวลา 06.00 – 09.00 นาฬิกา', agg.peakHours.morning || 0],
          ['ช่วงสาย', 'เวลา 09.00 – 12.00 นาฬิกา', agg.peakHours.lateMorning || 0],
          ['ช่วงเที่ยง', 'เวลา 12.00 – 14.00 นาฬิกา', agg.peakHours.noon || 0],
          ['ช่วงบ่าย', 'เวลา 14.00 – 17.00 นาฬิกา', agg.peakHours.afternoon || 0],
          ['นอกเวลาราชการ', 'หลังเวลา 17.00 นาฬิกา', agg.peakHours.afterHours || 0]
        ].filter(([, , v]) => v > 0);
        if (peakData.length) {
          bodyParts.push(secTitle(`${secNum}. ช่วงเวลาที่มีผู้มารับบริการหนาแน่น`));
          secNum++;
          const peakTotal = peakData.reduce((a, x) => a + x[2], 0) || totalV;
          const pColW = [2400, 3371, 1700, 1600];
          const peakTblRows = [
            docxRow([thCell('ช่วงเวลา', pColW[0], 'left'), thCell('กรอบเวลา', pColW[1]), thCell('จำนวน (ครั้ง)', pColW[2]), thCell('ร้อยละ', pColW[3])], { header: true }),
            ...peakData.map(([lbl, sub, v], i) => docxRow([
              tdCell(lbl, pColW[0], 'left', false, i % 2 === 1 ? 'F8FAFC' : ''),
              tdCell(sub, pColW[1], 'center', false, i % 2 === 1 ? 'F8FAFC' : ''),
              tdCell(v.toLocaleString(), pColW[2], 'right', true, i % 2 === 1 ? 'F8FAFC' : ''),
              tdCell(pctNum(v, peakTotal), pColW[3], 'right', false, i % 2 === 1 ? 'F8FAFC' : '')
            ]))
          ];
          bodyParts.push(docxTable(peakTblRows, pColW, { bordered: true, borderColor: 'CBD5E1' }));
        }

        // 6. ตารางกลุ่มอาการ (แสดงครบทุกกลุ่มอาการที่มีข้อมูล > 0 ไม่ตัดทอน)
        if (allSymRows.length) {
          bodyParts.push(secTitle(`${secNum}. สถิติจำแนกตามกลุ่มอาการ (แสดงครบทุกกลุ่มอาการจำนวน ${allSymRows.length} กลุ่ม)`));
          secNum++;
          const sColW = [900, 5071, 1600, 1500];
          const symTblRows = [
            docxRow([thCell('ลำดับ', sColW[0]), thCell('กลุ่มอาการเจ็บป่วย / การรับบริการ', sColW[1], 'left'), thCell('จำนวน (ครั้ง)', sColW[2]), thCell('ร้อยละ', sColW[3])], { header: true }),
            ...allSymRows.map(([sym, cnt], i) => docxRow([
              tdCell(String(i + 1), sColW[0], 'center', false, i % 2 === 1 ? 'F8FAFC' : ''),
              tdCell(sym, sColW[1], 'left', false, i % 2 === 1 ? 'F8FAFC' : ''),
              tdCell(cnt.toLocaleString(), sColW[2], 'right', true, i % 2 === 1 ? 'F8FAFC' : ''),
              tdCell(pctNum(cnt, totalSymMentions), sColW[3], 'right', false, i % 2 === 1 ? 'F8FAFC' : '')
            ])),
            docxRow([
              docxCell(docxPara(docxRun(`รวมจำนวนการบันทึกกลุ่มอาการทั้งหมด (${allSymRows.length} กลุ่ม)`, { bold: true, sizePt: 15 }), { align: 'center', before: 0, after: 0 }), { width: sColW[0] + sColW[1], gridSpan: 2, fill: 'F1F5F9', vAlign: 'center' }),
              tdCell(totalSymMentions.toLocaleString(), sColW[2], 'right', true, 'F1F5F9'),
              tdCell('100.0', sColW[3], 'right', true, 'F1F5F9')
            ])
          ];
          bodyParts.push(docxTable(symTblRows, sColW, { bordered: true, borderColor: 'CBD5E1' }));
        }

        // 7. สรุปโรคติดต่อ / โรคเฝ้าระวังในโรงเรียน (ข้ามทั้งหัวข้อหากไม่มีรายงานโรคติดต่อ)
        if (pSingleList.length || pComboList.length) {
          bodyParts.push(secTitle(`${secNum}. สรุปสถานการณ์โรคติดต่อและโรคเฝ้าระวังในโรงเรียน`));
          secNum++;
          const pdColW = [2100, 4071, 1450, 1450];
          const pTotal = periodPathogenEvents.length || 1;
          const pRows = [
            docxRow([thCell('ประเภท', pdColW[0]), thCell('ชื่อโรค / ชุดโรคที่พบร่วม', pdColW[1], 'left'), thCell('จำนวน (ราย)', pdColW[2]), thCell('ร้อยละ', pdColW[3])], { header: true }),
            ...pSingleList.map(x => docxRow([tdCell('โรคที่พบเดี่ยว ๆ', pdColW[0], 'center'), tdCell(x.label, pdColW[1]), tdCell(x.count.toLocaleString(), pdColW[2], 'right', true), tdCell(pctNum(x.count, pTotal), pdColW[3], 'right')])),
            ...pComboList.map(x => docxRow([tdCell('โรคที่พบร่วม', pdColW[0], 'center', false, 'F5F3FF'), tdCell(x.label, pdColW[1], 'left', false, 'F5F3FF'), tdCell(x.count.toLocaleString(), pdColW[2], 'right', true, 'F5F3FF'), tdCell(pctNum(x.count, pTotal), pdColW[3], 'right', false, 'F5F3FF')])),
            docxRow([
              docxCell(docxPara(docxRun('รวมผู้ป่วยโรคติดต่อในโรงเรียนทั้งสิ้น', { bold: true, sizePt: 15 }), { align: 'center', before: 0, after: 0 }), { width: pdColW[0] + pdColW[1], gridSpan: 2, fill: 'F1F5F9', vAlign: 'center' }),
              tdCell(periodPathogenEvents.length.toLocaleString(), pdColW[2], 'right', true, 'F1F5F9'),
              tdCell('100.0', pdColW[3], 'right', true, 'F1F5F9')
            ])
          ];
          bodyParts.push(docxTable(pRows, pdColW, { bordered: true, borderColor: 'CBD5E1' }));
        }

        // 8. รายชื่อนักเรียนที่ใช้บริการบ่อย (3 อันดับแรก — ข้ามคนที่เป็น 0)
        const nonZeroTopStudents = (agg.topStudentsList || []).filter(s => (s.count || 0) > 0);
        if (d.includeTopStudents && nonZeroTopStudents.length) {
          bodyParts.push(secTitle(`${secNum}. รายชื่อนักเรียนที่เข้ารับบริการบ่อย (3 อันดับแรก เพื่อการดูแลติดตามใกล้ชิด)`));
          secNum++;
          const tColW = [950, 4621, 1900, 1600];
          const topRows = [
            docxRow([thCell('อันดับ', tColW[0]), thCell('ชื่อ–สกุลนักเรียน', tColW[1], 'left'), thCell('ชั้นเรียน', tColW[2]), thCell('จำนวน (ครั้ง)', tColW[3])], { header: true }),
            ...nonZeroTopStudents.map((s, idx) => docxRow([
              tdCell(String(idx + 1), tColW[0], 'center'),
              tdCell(s.name || '-', tColW[1], 'left'),
              tdCell(s.className || '-', tColW[2], 'center'),
              tdCell(String(s.count || 0), tColW[3], 'right', true)
            ]))
          ];
          bodyParts.push(docxTable(topRows, tColW, { bordered: true, borderColor: 'CBD5E1' }));
        }

        // กรอบลงนามผู้รายงาน และผู้อำนวยการโรงเรียน (ความกว้างรวม 9,071 twips)
        bodyParts.push(docxPara('', { before: 200, after: 60 }));
        const repNameLine = d.reporterName?.trim() ? `(${d.reporterName.trim()})` : '(............................................................)';
        const dirNameLine = d.directorName?.trim() ? `(${d.directorName.trim()})` : '(............................................................)';

        const sigRows = [
          docxRow([
            docxCell([
              docxPara(docxRun('ลงชื่อ .................................................... ผู้รายงาน', { sizePt: 15.5 }), { align: 'center', before: 40, after: 40 }),
              docxPara(docxRun(repNameLine, { sizePt: 15.5 }), { align: 'center', before: 0, after: 40 }),
              docxPara(docxRun(d.reporterRole || 'ครูพยาบาล / เจ้าหน้าที่งานส่งเสริมสุขภาพ', { sizePt: 15 }), { align: 'center', before: 0, after: 40 }),
              docxPara(docxRun('วันที่ ......... / ................. / ...............', { sizePt: 15 }), { align: 'center', before: 0, after: 40 })
            ].join(''), { width: 4535, padTop: 120, padBottom: 120 }),
            docxCell([
              docxPara(docxRun('ความเห็นผู้อำนวยการสถานศึกษา', { bold: true, sizePt: 15.5 }), { align: 'center', before: 0, after: 40 }),
              docxPara(docxRun('☐ ทราบ    ☐ ดำเนินการต่อไปตามเสนอ', { sizePt: 15 }), { align: 'center', before: 0, after: 80 }),
              docxPara(docxRun('ลงชื่อ ....................................................', { sizePt: 15.5 }), { align: 'center', before: 20, after: 40 }),
              docxPara(docxRun(dirNameLine, { sizePt: 15.5 }), { align: 'center', before: 0, after: 40 }),
              docxPara(docxRun(`ผู้อำนวยการ${schoolName}`, { sizePt: 15 }), { align: 'center', before: 0, after: 40 })
            ].join(''), { width: 4536, padTop: 120, padBottom: 120 })
          ])
        ];
        bodyParts.push(docxTable(sigRows, [4535, 4536], { bordered: false }));

        // Preset สารบรรณ: บน 2.5 ซม. (1417) / ล่าง 2.0 ซม. (1134) / ซ้าย 3.0 ซม. (1701) / ขวา 2.0 ซม. (1134) / เลขหน้าอัตโนมัติ
        const blob = await buildDocxBlob(bodyParts.join('\n'), images, {
          top: 1417,
          bottom: 1134,
          left: 1701,
          right: 1134,
          pageNumber: true,
          lineSpacing: 240
        });
        this.app.closeSheet(true);
        const periodTag = this.statsGranularity === 'month' ? this.getStatsMonthKey() : this.statsGranularity === 'term' ? `ภาคเรียนที่${this.statsTerm}_${this.statsYearBE}` : `ปีการศึกษา${this.statsYearBE}`;
        await saveDocxBlob(blob, `รายงานสถิติงานส่งเสริมสุขภาพ_${periodTag}.docx`, (m, t) => this.app.toast(m, t));
      } catch (err) {
        console.error('SAR Word export error:', err);
        this.app.toast(`ส่งออกรายงาน Word ไม่สำเร็จ: ${err.message}`, 'error');
      } finally {
        this.exportingWord = false;
        this.app.hideLoadingOverlay?.();
        this.app.render();
        if (this.tab === 'stats' && this.statsSubTab === 'sar') setTimeout(() => this.renderSarCharts(), 40);
      }
    };

    if (window.PLP?.withButtonLock && btnEl) await window.PLP.withButtonLock(btnEl, run, 'กำลังสร้างไฟล์ Word...');
    else await run();
  }
};
