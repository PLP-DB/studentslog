/**
 * js/shared-utils.js (v4.9.14 — Thai Waterlily Native UI)
 * ค่าคงที่กลาง, Multi-Role & ครูนอนหอแทน (subDorm), Midnight Auto-Lock,
 * Student Name Rule 3 รูปแบบ (card / dropdown / line), Custom Surveillance Diseases Config,
 * 6-Second Undo Toast, Samsung Health Thai Date Picker & Time Picker Wrappers, Skeleton Shimmer
 */
import { FB } from './firebase-core.js?v=4.9.14';

export const DORMS = [
  { id: 'chai1', short: 'ชาย 1', sheetKey: 'ชาย1', name: 'พุทธรักษา', full: 'พุทธรักษา (ชาย 1)', main: '#7A5EC2', dark: '#5F46A1', soft: '#F2EFFB', border: '#DDD4F5' },
  { id: 'chai2', short: 'ชาย 2', sheetKey: 'ชาย2', name: 'กาสะลอง', full: 'กาสะลอง (ชาย 2)', main: '#2B79AE', dark: '#1F5C87', soft: '#EBF5FC', border: '#C7E2F4' },
  { id: 'chai3', short: 'ชาย 3', sheetKey: 'ชาย3', name: 'ทองปาริชาติ', full: 'ทองปาริชาติ (ชาย 3)', main: '#2B825C', dark: '#1E6144', soft: '#EAF6F0', border: '#C3E5D5' },
  { id: 'chai4', short: 'ชาย 4', sheetKey: 'ชาย4', name: 'ราชพฤกษ์', full: 'ราชพฤกษ์ (ชาย 4)', main: '#B35C16', dark: '#8C440C', soft: '#FCF2E8', border: '#F2D6BC' },
  { id: 'ying1', short: 'หญิง 1', sheetKey: 'หญิง1', name: 'ลีลาวดี', full: 'ลีลาวดี (หญิง 1)', main: '#C24656', dark: '#9A313F', soft: '#FCEEEF', border: '#F3CCD1' },
  { id: 'ying2', short: 'หญิง 2', sheetKey: 'หญิง2', name: 'ศรีตรัง', full: 'ศรีตรัง (หญิง 2)', main: '#B54B80', dark: '#8F3562', soft: '#FBF0F6', border: '#EFCDE0' }
];

export const DAY_STUDENT_COLOR = '#64798A';

export const ROLES = [
  { id: 'admin', label: 'ผู้ดูแลระบบ', icon: 'settings', color: '#2C3E50', dark: '#1A2633', soft: '#EEF2F6', border: '#CBD5E1' },
  { id: 'dorm', label: 'ครูหอนอน', icon: 'home', color: '#7A5EC2', dark: '#5F46A1', soft: '#F2EFFB', border: '#DDD4F5' },
  { id: 'duty', label: 'ครูเวรประจำวัน', icon: 'clipboard-check', color: '#3B5B8C', dark: '#274066', soft: '#EEF3F9', border: '#D2E0F0' },
  { id: 'sport', label: 'ครูกีฬาปรับพฤติกรรม', icon: 'footprints', color: '#C86A2B', dark: '#9B4D1A', soft: '#FDF4ED', border: '#F6DAC5' },
  { id: 'homeroom', label: 'ครูประจำชั้น', icon: 'book-open', color: '#2D6E6B', dark: '#1E4E4C', soft: '#EDF7F6', border: '#C6E4E2' },
  { id: 'nurse', label: 'ครูพยาบาล', icon: 'stethoscope', color: '#256F8A', dark: '#1B556B', soft: '#EDF6F9', border: '#C7E2EC' },
  { id: 'exec', label: 'ผู้บริหาร', icon: 'bar-chart-3', color: '#3B5B8C', dark: '#274066', soft: '#EEF3F9', border: '#D2E0F0' },
  { id: 'clerk', label: 'ครูธุรการ', icon: 'printer', color: '#475569', dark: '#334155', soft: '#F1F5F9', border: '#CBD5E1' },
  { id: 'general', label: 'ครูทั่วไป', icon: 'eye', color: '#347A58', dark: '#245A40', soft: '#EFF8F3', border: '#CAE9D8' }
];

export const ATK_DISEASES = ['COVID-19', 'Flu A', 'Flu B', 'RSV'];

export const CONTAGIOUS_DISEASES = [
  'ไข้เลือดออก',
  'มือเท้าปาก',
  'สุกใส',
  'อุจจาระร่วง/อาหารเป็นพิษ',
  'ตาแดง',
  'หิด/เหา'
];

export const ALL_SURVEILLANCE_DISEASES = [...ATK_DISEASES, ...CONTAGIOUS_DISEASES];

export const DEFAULT_SURVEILLANCE_RULES = [
  ...ATK_DISEASES.map(name => ({
    id: `atk_${name.replace(/[^a-zA-Z0-9ก-๙]/g, '_')}`,
    name,
    category: 'atk',
    enabled: true,
    threshold: 2,
    windowDays: 7,
    scope: 'dorm_or_class',
    measure: 'แยกกักตัว สวมหน้ากากอนามัย ทำความสะอาดจุดสัมผัสร่วม และคัดกรองผู้สัมผัสใกล้ชิด'
  })),
  ...CONTAGIOUS_DISEASES.map(name => ({
    id: `sym_${name.replace(/[^a-zA-Z0-9ก-๙]/g, '_')}`,
    name,
    category: 'symptom',
    enabled: true,
    threshold: 2,
    windowDays: 7,
    scope: 'dorm_or_class',
    measure: 'เฝ้าระวังอาการใกล้ชิด แยกของใช้ส่วนตัว ทำความสะอาดห้อง/หอนอน และประสานผู้ปกครอง'
  }))
];

export function getSurveillanceConfig(cfg) {
  const rules = Array.isArray(cfg?.surveillanceDiseases) && cfg.surveillanceDiseases.length
    ? cfg.surveillanceDiseases
    : DEFAULT_SURVEILLANCE_RULES;
  const atk = rules.filter(r => r.category === 'atk').map(r => r.name);
  const symptom = rules.filter(r => r.category !== 'atk').map(r => r.name);
  return {
    rules,
    atk: atk.length ? atk : ATK_DISEASES,
    symptom: symptom.length ? symptom : CONTAGIOUS_DISEASES
  };
}

export const MOOD_CRITERIA = [
  { key: 'ปกติ', desc: 'ยิ้มแย้ม ทำกิจวัตรประจำวันเองได้ สื่อสารและตอบสนองตามปกติ', badgeCls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  { key: 'อ่อนเพลีย', desc: 'ลุกช้า เดินช้า หาวบ่อย ฟุบหลับ หรือดูไม่มีแรง', badgeCls: 'bg-amber-50 text-amber-800 border-amber-200' },
  { key: 'หงุดหงิด', desc: 'สีหน้าบึ้งตึง โวยวาย ไม่ยอมทำตามคำสั่ง หรือมีท่าทีต่อต้าน', badgeCls: 'bg-rose-50 text-rose-800 border-rose-200' },
  { key: 'มึนงง', desc: 'เหม่อลอย ตอบสนองช้า สับสนขั้นตอนกิจวัตร (พบบ่อยเมื่อปรับยาหรือนอนน้อย)', badgeCls: 'bg-purple-50 text-purple-800 border-purple-200' },
  { key: 'เศร้าซึม', desc: 'เงียบผิดปกติ แยกตัว ไม่สบตา หรือร้องไห้', badgeCls: 'bg-sky-50 text-sky-800 border-sky-200' }
];

export const FEVER_CARE_ACTIONS = [
  'เช็ดตัวลดไข้',
  'ให้ดื่มน้ำ/เกลือแร่',
  'สวมเสื้อผ้าโปร่ง',
  'ใส่หน้ากากอนามัย/แยกนอน',
  'ให้ยาลดไข้แล้ว'
];

export const FEVER_DANGER_SIGNS = 'ไข้สูง ≥ 39.0°C เช็ดตัวแล้วไม่ลง · ชัก/เกร็ง · ซึมปลุกไม่ตื่น · หายใจหอบเหนื่อย · อาเจียนจนกินน้ำไม่ได้';

export const INFIRMARY_STATUSES = [
  { key: 'รอตรวจ', short: 'รอตรวจ', tone: 'blue' },
  { key: 'ตรวจ/รักษาแล้ว - พักสังเกตอาการ', short: 'พักสังเกตอาการ', tone: 'amber' },
  { key: 'ตรวจ/รักษาแล้ว - รอกลับห้อง/หอ', short: 'รอกลับห้อง/หอ', tone: 'emerald' },
  { key: 'รอส่งต่อรพ.', short: 'รอส่งต่อ รพ.', tone: 'purple' },
  { key: 'รอส่งต่อบ้าน', short: 'รอส่งต่อบ้าน', tone: 'rose' },
  { key: 'ดูแลต่อเนื่อง', short: 'ดูแลต่อเนื่อง', tone: 'purple' },
  { key: 'ครูรับกลับห้อง/หอแล้ว', short: 'ครูรับกลับแล้ว', tone: 'slate' },
  { key: 'ผู้ปกครองรับกลับแล้ว', short: 'ผู้ปกครองรับกลับ', tone: 'slate' }
];

export const INFIRMARY_REFERRALS = [
  'ไป-กลับเรือนพยาบาล',
  'ดูอาการที่เรือนนอน (วันหยุด, ยามวิกาล)',
  'นอนเรือนพยาบาล',
  'ส่งต่อโรงพยาบาล (เจ็บป่วย)',
  'ส่งต่อโรงพยาบาล (นัดหมาย)',
  'ส่งต่อโรงพยาบาล (อุบัติเหตุฉุกเฉิน)',
  'ส่งกลับบ้าน',
  'ดูแลนอกเวลาราชการ (ยามวิกาล)'
];

export const DEFAULT_SYMPTOMS = [
  'ไข้',
  'ไข้ร่วมกับอาการระบบทางเดินหายใจ',
  'ระบบทางเดินหายใจ (คัดจมูก , มีน้ำมูก , ไอ , เจ็บคอ)',
  'ปวดศีรษะ',
  'ปวดท้อง , ท้องเสีย',
  'อาเจียน',
  'แผล,แผลต่อเนื่อง,ตัดไหม',
  'อุบัติเหตุ',
  'แผล (ผิวหนังอักเสบ)',
  'ระบบผิวหนังอื่น ๆ เช่น ฟกช้ำ',
  'ผื่นคัน , ลมพิษ',
  'ตาแดง , กุ้งยิง, ตาอักเสบ',
  'ปากร้อนใน',
  'กลาก , เกลื้อน',
  'เล็บขบ',
  'กระดูกและข้อ',
  'แมลงสัตว์กัดต่อย',
  'ระบบหัวใจและหลอดเลือด',
  'ตรวจ ATK Covid-19 (รับเข้า)',
  'ตรวจ ATK (ระหว่างอยู่ในโรงเรียน)',
  'อื่นๆ'
];

export const DEFAULT_CONFIG = {
  schoolName: 'โรงเรียนพิษณุโลกปัญญานุกูล',
  academicYear: '2569',
  term: '2',
  morningCutoffTime: '08:00',
  eveningCutoffTime: '20:00',
  lockAfterMidnight: true,
  lateTime: '08:00',
  dismissalTime: '16:00',
  infirmaryCloseTime: '16:30',
  sundayShiftTime: '17:00',
  dutyStartTime: '06:30',
  dutyEndTime: '18:00',
  feverThreshold: 37.5,
  atkReturnDays: 7,
  outbreakCount: 2,
  outbreakWindowDays: 7,
  weekdayBed: '21:00',
  weekdayWake: '06:00',
  weekendBed: '22:00',
  weekendWake: '07:00',
  hospitals: ['รพ.พุทธชินราช พิษณุโลก', 'รพ.มหาวิทยาลัยนเรศวร', 'รพ.สต.มะขามสูง'],
  gasBridgeUrl: '',
  gasBridgeSecret: 'PLP-BRIDGE-2569',
  symptomsList: DEFAULT_SYMPTOMS,
  surveillanceDiseases: DEFAULT_SURVEILLANCE_RULES,
  holidays: []
};

export const THAI_MONTHS_FULL = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];
export const THAI_MONTHS_SHORT = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
export const THAI_DAYS_SHORT = ['อา.','จ.','อ.','พ.','พฤ.','ศ.','ส.'];

export function esc(v) {
  return String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

export function getDorm(id) {
  return DORMS.find(d => d.id === id) || DORMS[0];
}

export function getRoleMeta(id) {
  return ROLES.find(r => r.id === id) || ROLES[ROLES.length - 1];
}

export function getMoodMeta(moodKey) {
  return MOOD_CRITERIA.find(m => m.key === moodKey) || MOOD_CRITERIA[0];
}

/* ============================================================================
 * กฎมาตรฐาน v4.9.14: Midnight Auto-Lock / Name Rule 3 รูปแบบ / Pickers / Skeleton
 * ============================================================================ */
export function isDateLocked(dateISO, app, targetId = '') {
  if (!dateISO || dateISO >= todayISO()) return false;
  if (app?.profile && userHasRole(app.profile, 'admin')) return false;
  if (targetId && app?.unlocks && app.unlocks[`${dateISO}_${targetId}`]) return false;
  if (app?.unlocks && app.unlocks[`${dateISO}_all`]) return false;
  return true;
}

export function renderReadOnlyBannerHTML(dateISO, customMsg = '') {
  const msg = customMsg || `ข้อมูลย้อนหลัง (${formatThaiDateBE(dateISO)}) ถูกล็อกอัตโนมัติหลังเที่ยงคืน — แสดงผลโหมดดูอย่างเดียว (Read-only)`;
  return `
    <div class="soft-card plp-elevated p-3.5 bg-amber-50/95 text-amber-950 flex items-center gap-2.5 text-xs">
      <span class="w-8 h-8 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
        <i data-lucide="lock" class="w-4 h-4"></i>
      </span>
      <div class="min-w-0">
        <p class="font-bold text-amber-950">โหมดดูอย่างเดียว (ล็อกข้อมูลย้อนหลัง)</p>
        <p class="text-[11px] text-amber-900/90 leading-snug">${esc(msg)}</p>
      </div>
    </div>
  `;
}

/**
 * Student Name Rule (Plain text):
 * - 'card': "ชื่อเล่น · ชื่อจริง"
 * - 'dropdown' / 'summary': "ชื่อเล่น · ชื่อจริง (ชั้นเรียน)"
 * - 'line': "ชื่อจริง (ชื่อเล่น) ห้อง ชั้นเรียน"
 */
export function formatStudentLabel(st, mode = 'card') {
  if (!st) return '-';
  const nick = String(st.nickname || st.nick || '').trim();
  const full = String(
    st.fullName ||
    `${st.title || ''}${st.firstName || ''} ${st.lastName || ''}`.trim() ||
    st.studentName ||
    st.fullNameNoTitle ||
    st.studentNameNoTitle ||
    ''
  ).trim();
  const room = String(st.className || st.classroom || '').trim();

  if (mode === 'line') {
    const base = (full && nick) ? `${full} (${nick})` : (full || nick || '-');
    return room ? `${base} ห้อง ${room}` : base;
  }
  const base = (nick && full) ? `${nick} · ${full}` : (nick || full || '-');
  if (mode === 'summary' || mode === 'dropdown') {
    return room ? `${base} (${room})` : base;
  }
  return base;
}

/**
 * Student Name Rule (HTML สำหรับการ์ด / ลิสต์ / สรุป):
 * ชื่อเล่นตัวหนา ตามด้วย ชื่อจริงตัวบาง · ชั้นเรียน
 */
export function formatStudentNameHTML(st, showRoom = true) {
  if (!st) return '-';
  const nick = String(st.nickname || st.nick || '').trim();
  const full = String(
    st.fullName ||
    `${st.title || ''}${st.firstName || ''} ${st.lastName || ''}`.trim() ||
    st.studentName ||
    st.fullNameNoTitle ||
    st.studentNameNoTitle ||
    ''
  ).trim();
  const room = String(st.className || st.classroom || '').trim();
  const primary = esc(nick || full || '-');
  const subParts = [];
  if (nick && full) subParts.push(esc(full));
  if (showRoom && room) subParts.push(esc(room));
  const sub = subParts.length
    ? `<span class="text-xs font-normal text-muted ml-1.5">${subParts.join(' · ')}</span>`
    : '';
  return `<span class="font-bold text-[#203A3C]">${primary}</span>${sub}`;
}

export function getAutoReportPeriodLabel(hhmm = nowHHMM()) {
  const t = String(hhmm || nowHHMM()).trim();
  if (t < '11:00') return 'รอบเช้า';
  if (t < '14:00') return 'รอบกลางวัน';
  return 'รอบบ่าย-เย็น';
}

export function formatThaiDateBE(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '-';
  const [y, m, d] = iso.split('-').map(Number);
  return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y + 543}`;
}

export function openThaiDatePicker({ value = todayISO(), min = '', max = '', title = 'เลือกวันที่', onSelect }) {
  if (window.PLP && typeof window.PLP.openDatePicker === 'function') {
    window.PLP.openDatePicker({ value, min, max, title, onSelect });
  }
}

export function openThaiTimePicker({ value = nowHHMM(), title = 'เลือกเวลา', presets = ['ตอนนี้', '08:00', '17:00', '20:00'], onSelect }) {
  if (window.PLP && typeof window.PLP.openTimePicker === 'function') {
    window.PLP.openTimePicker({ value, title, presets, onSelect });
  }
}

export function renderSkeletonListHTML(count = 3) {
  return `
    <div class="space-y-3 plp-fade-enter">
      ${Array.from({ length: count }, () => `
        <div class="soft-card p-4 space-y-2.5">
          <div class="flex items-center gap-3">
            <div class="plp-skeleton w-9 h-9 rounded-2xl shrink-0"></div>
            <div class="flex-1 space-y-1.5">
              <div class="plp-skeleton h-3.5 w-2/3"></div>
              <div class="plp-skeleton h-2.5 w-1/3"></div>
            </div>
          </div>
          <div class="plp-skeleton h-8 w-full"></div>
        </div>
      `).join('')}
    </div>
  `;
}

export function addMinutesHHMM(hhmm, addMins) {
  if (!hhmm || !hhmm.includes(':')) return '-';
  const [h, m] = hhmm.split(':').map(Number);
  if (isNaN(h) || isNaN(m)) return '-';
  const total = ((h * 60 + m + addMins) % (24 * 60) + (24 * 60)) % (24 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export function calcDurationMinutes(startHHMM, endHHMM) {
  if (!startHHMM || !endHHMM || !startHHMM.includes(':') || !endHHMM.includes(':')) return null;
  const [sh, sm] = startHHMM.split(':').map(Number);
  const [eh, em] = endHHMM.split(':').map(Number);
  if ([sh, sm, eh, em].some(isNaN)) return null;
  let diff = (eh * 60 + em) - (sh * 60 + sm);
  if (diff < 0) diff += 24 * 60;
  return diff;
}

export function formatDurationThai(mins) {
  if (mins === null || mins === undefined || isNaN(mins) || mins <= 0) return '-';
  const m = Math.round(mins);
  if (m < 60) return `${m} นาที`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem ? `${h} ชม. ${rem} น. (${m} นาที)` : `${h} ชม. (${m} นาที)`;
}

export function isHolidayOrWeekend(iso, holidays = []) {
  if (isWeekendISO(iso)) return true;
  if (!Array.isArray(holidays) || !holidays.length) return false;
  return holidays.some(h => {
    if (typeof h === 'string') return h === iso;
    if (!h?.date) return false;
    if (h.endDate && h.endDate >= h.date) return iso >= h.date && iso <= h.endDate;
    return h.date === iso;
  });
}

export function getThaiPublicHolidays(yearCE) {
  const y = Number(yearCE) || new Date().getFullYear();
  return [
    { date: `${y}-01-01`, label: 'วันขึ้นปีใหม่' },
    { date: `${y}-04-06`, label: 'วันจักรี' },
    { date: `${y}-04-13`, label: 'วันสงกรานต์' },
    { date: `${y}-04-14`, label: 'วันสงกรานต์' },
    { date: `${y}-04-15`, label: 'วันสงกรานต์' },
    { date: `${y}-05-01`, label: 'วันแรงงานแห่งชาติ' },
    { date: `${y}-05-04`, label: 'วันฉัตรมงคล' },
    { date: `${y}-06-03`, label: 'วันเฉลิมพระชนมพรรษาพระราชินี' },
    { date: `${y}-07-28`, label: 'วันเฉลิมพระชนมพรรษา ร.10' },
    { date: `${y}-08-12`, label: 'วันแม่แห่งชาติ' },
    { date: `${y}-10-13`, label: 'วันนวมินทรมหาราช' },
    { date: `${y}-10-23`, label: 'วันปิยมหาราช' },
    { date: `${y}-12-05`, label: 'วันพ่อแห่งชาติ' },
    { date: `${y}-12-10`, label: 'วันรัฐธรรมนูญ' },
    { date: `${y}-12-31`, label: 'วันสิ้นปี' }
  ];
}

export function calcParacetamolDose(weightRaw) {
  const w = parseFloat(weightRaw);
  if (isNaN(w) || w <= 0) {
    return {
      valid: false,
      weight: null,
      primary: 'ยังไม่มีข้อมูลน้ำหนักตัว — กรุณากรอกน้ำหนักเพื่อคำนวณขนาดยา',
      alt: '',
      note: 'เกณฑ์ปลอดภัย 10–15 มก./กก./ครั้ง ห่างกันอย่างน้อย 4–6 ชม.',
      isLiquid: false
    };
  }
  const minMg = Math.round(w * 10);
  const maxMg = Math.round(w * 15);
  if (w < 22) {
    const minMl = Math.round((minMg / 50) * 2) / 2;
    const maxMl = Math.round((maxMg / 50) * 2) / 2;
    const midMl = (minMl + maxMl) / 2;
    const tspVal = Math.round((midMl / 5) * 4) / 4;
    const tspLabel = tspVal === 0.25 ? '¼ ช้อนชา'
      : tspVal === 0.5 ? '½ ช้อนชา'
      : tspVal === 0.75 ? '¾ ช้อนชา'
      : tspVal === 1 ? '1 ช้อนชา'
      : tspVal === 1.25 ? '1¼ ช้อนชา'
      : tspVal === 1.5 ? '1½ ช้อนชา'
      : `${tspVal} ช้อนชา`;
    return {
      valid: true, weight: w, minMg, maxMg, isLiquid: true,
      primary: `ยาน้ำพาราฯ (250 มก./5 ซีซี): ${minMl}–${maxMl} ซีซี (ประมาณ ${tspLabel})`,
      alt: `ขนาดตามน้ำหนัก ${minMg}–${maxMg} มก./ครั้ง · แนะนำใช้ไซริงค์ดูดยา`,
      note: 'ห้ามให้ซ้ำก่อนครบ 4 ชม. (ไม่ควรหักยาเม็ด 500 มก. ให้เด็กน้ำหนักน้อยกว่า 22 กก.)'
    };
  }
  if (w <= 33) {
    return {
      valid: true, weight: w, minMg, maxMg, isLiquid: false,
      primary: 'พาราฯ 325 มก. จำนวน 1 เม็ด',
      alt: `ขนาดตามน้ำหนัก ${minMg}–${maxMg} มก./ครั้ง`,
      note: 'ห้ามให้ซ้ำก่อนครบ 4 ชม. (สูงสุดไม่เกิน 5 ครั้ง/วัน)'
    };
  }
  if (w <= 50) {
    return {
      valid: true, weight: w, minMg, maxMg, isLiquid: false,
      primary: 'พาราฯ 500 มก. จำนวน 1 เม็ด',
      alt: 'หรือ พาราฯ 325 มก. จำนวน 1.5 เม็ด',
      note: 'ห้ามให้ซ้ำก่อนครบ 4 ชม. (สูงสุดไม่เกิน 5 ครั้ง/วัน)'
    };
  }
  if (w <= 67) {
    return {
      valid: true, weight: w, minMg, maxMg, isLiquid: false,
      primary: 'พาราฯ 500 มก. จำนวน 1.5 เม็ด',
      alt: 'หรือ พาราฯ 325 มก. จำนวน 2 เม็ด',
      note: 'ห้ามให้ซ้ำก่อนครบ 4 ชม. (สูงสุดไม่เกิน 4,000 มก./วัน)'
    };
  }
  return {
    valid: true, weight: w, minMg, maxMg, isLiquid: false,
    primary: 'พาราฯ 500 มก. จำนวน 2 เม็ด',
    alt: 'ไม่เกิน 1,000 มก./ครั้ง',
    note: 'ห้ามให้ซ้ำก่อนครบ 4 ชม. และไม่เกิน 4,000 มก./วัน (8 เม็ด/วัน)'
  };
}

export function isSubDormActive(subDorm, refDateISO = todayISO()) {
  if (!subDorm || subDorm.active !== true || !subDorm.dormId) return false;
  if (subDorm.startDate && refDateISO < subDorm.startDate) return false;
  if (subDorm.endDate && refDateISO > subDorm.endDate) return false;
  return true;
}

export function getUserRoles(profile) {
  if (!profile) return [];
  if (Array.isArray(profile.roles) && profile.roles.length) return [...new Set(profile.roles)];
  return profile.role ? [profile.role] : [];
}

export function getEffectiveRoles(profile, refDateISO = todayISO()) {
  const base = getUserRoles(profile);
  if (isSubDormActive(profile?.subDorm, refDateISO) && !base.includes('dorm')) {
    return [...base, 'dorm'];
  }
  return base;
}

export function userHasRole(profile, roleId) {
  return getEffectiveRoles(profile).includes(roleId);
}

export function normalizeDrivePhotoUrl(raw) {
  const s = String(raw || '').trim();
  if (!s || s === '-') return '';
  if (s.includes('drive.google.com') || s.includes('docs.google.com')) {
    const fileMatch = s.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    const idMatch = s.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    const fileId = (fileMatch && fileMatch[1]) || (idMatch && idMatch[1]) || '';
    if (fileId) {
      return `https://drive.google.com/thumbnail?id=${fileId}&sz=w240`;
    }
  }
  return s.startsWith('http') ? s : '';
}

export function parseKnownMultiSelect(rawInput, dictionary) {
  const cleanPiece = (val) => String(val ?? '')
    .replace(/[\[\]"'“”‘’]/g, '')
    .replace(/^[\s,]+|[\s,]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (Array.isArray(rawInput)) {
    return rawInput.map(cleanPiece).filter(Boolean);
  }
  let remaining = cleanPiece(rawInput);
  if (!remaining) return [];

  const found = [];
  const sortedDict = [...(dictionary || [])].map(cleanPiece).filter(Boolean).sort((a, b) => b.length - a.length);

  for (const term of sortedDict) {
    if (remaining.includes(term)) {
      found.push(term);
      remaining = remaining.split(term).join(' ');
    }
  }

  const leftovers = remaining
    .split(',')
    .map(cleanPiece)
    .filter(Boolean);

  return [...found, ...leftovers];
}

export function todayISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function nowHHMM() {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

export function addDaysISO(iso, days) {
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function daysBetweenISO(startISO, endISO) {
  if (!startISO || !endISO) return 0;
  const a = new Date(startISO + 'T00:00:00');
  const b = new Date(endISO + 'T00:00:00');
  return Math.round((b - a) / 86400000);
}

export function isWeekendISO(iso) {
  const d = new Date(iso + 'T00:00:00');
  const day = d.getDay();
  return day === 0 || day === 6;
}

export function formatThaiDate(iso, withWeekday = false) {
  if (!iso || !iso.includes('-')) return '-';
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const wd = withWeekday ? `${THAI_DAYS_SHORT[dt.getDay()]} ` : '';
  return `${wd}${d} ${THAI_MONTHS_SHORT[m - 1] || ''} ${y + 543}`;
}

export function formatTimestamp(ts) {
  if (!ts) return 'เพิ่งบันทึก';
  const d = typeof ts.toDate === 'function' ? ts.toDate() : new Date(ts);
  if (isNaN(d.getTime())) return '-';
  return `${d.getDate()} ${THAI_MONTHS_SHORT[d.getMonth()]} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
}

export function getWeekId(iso = todayISO()) {
  const d = new Date(iso + 'T00:00:00');
  const day = d.getDay() || 7;
  d.setDate(d.getDate() - day + 1);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

export function isLineBrowser() {
  const ua = navigator.userAgent || navigator.vendor || window.opera || '';
  return ua.indexOf('Line') > -1;
}

export function calcSleepHours(bedHHMM, wakeHHMM) {
  if (!bedHHMM || !wakeHHMM) return null;
  const [bh, bm] = bedHHMM.split(':').map(Number);
  const [wh, wm] = wakeHHMM.split(':').map(Number);
  if ([bh, bm, wh, wm].some(isNaN)) return null;
  let diff = (wh * 60 + wm) - (bh * 60 + bm);
  if (diff <= 0) diff += 24 * 60;
  return Math.round((diff / 60) * 10) / 10;
}

export function minSleepByAge(age) {
  if (!age || isNaN(age)) return 9;
  if (age <= 12) return 9;
  return 8;
}

export function setupDayRolloverWatcher(onNewDay) {
  let trackedDay = todayISO();
  const check = () => {
    const nowDay = todayISO();
    if (nowDay !== trackedDay) {
      const prev = trackedDay;
      trackedDay = nowDay;
      onNewDay(nowDay, prev);
    }
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') check();
  });
  setInterval(check, 60000);
}

export function renderDatePickerBarHTML({ dateISO, onDeltaCall, onPickCall, subtitle = '', subtitleClass = 'text-muted', accentColor = '#203A3C' }) {
  const isToday = dateISO === todayISO();
  return `
    <div class="bg-white rounded-2xl p-1.5 flex items-center justify-between gap-1">
      <button type="button" onclick="${onDeltaCall}(-1)" class="w-9 h-9 rounded-xl hover:bg-canvas text-muted flex items-center justify-center shrink-0 active:scale-95 transition">
        <i data-lucide="chevron-left" class="w-4 h-4"></i>
      </button>
      <button type="button" onclick="window.PLP && window.PLP.openDatePicker({ value: '${esc(dateISO)}', onSelect: (iso) => ${onPickCall}(iso) })" class="flex-1 text-center min-w-0 px-1 rounded-xl hover:bg-canvas/70 py-0.5 transition">
        <div class="inline-flex items-center justify-center gap-1.5 font-display font-bold text-sm text-ink tnums">
          <i data-lucide="calendar" class="w-3.5 h-3.5 text-muted shrink-0"></i>
          <span class="truncate">${formatThaiDate(dateISO, true)}</span>
        </div>
        ${subtitle ? `<p class="text-[11px] truncate ${subtitleClass}">${subtitle}</p>` : ''}
      </button>
      <div class="flex items-center gap-1 shrink-0">
        ${!isToday ? `<button type="button" onclick="${onPickCall}('${todayISO()}')" class="px-2.5 h-8 rounded-xl text-white text-[11px] font-bold active:scale-95 transition" style="background:${accentColor};">วันนี้</button>` : ''}
        <button type="button" onclick="${onDeltaCall}(1)" class="w-9 h-9 rounded-xl hover:bg-canvas text-muted flex items-center justify-center active:scale-95 transition">
          <i data-lucide="chevron-right" class="w-4 h-4"></i>
        </button>
      </div>
    </div>
  `;
}

/**
 * แถบแจ้งเตือนพร้อมปุ่ม "เลิกทำ (Undo)" และเส้น Progress ถอยหลัง 6 วินาที
 */
export function showUndoToast(msg, onUndo, durationMs = 6000) {
  if (window.PLP && typeof window.PLP.showUndoToast === 'function') {
    window.PLP.showUndoToast(msg, onUndo, durationMs);
    return;
  }
  const el = document.createElement('div');
  el.className = 'plp-undo-toast';
  el.innerHTML = `
    <div class="flex items-center justify-between gap-3 px-4 py-3 text-xs font-medium">
      <span class="truncate">${esc(msg)}</span>
      <button type="button" class="shrink-0 px-3 py-1 rounded-xl bg-amber-400 text-[#203A3C] font-bold">เลิกทำ</button>
    </div>
    <div class="plp-undo-bar" style="animation-duration:${durationMs}ms"></div>
  `;
  const btn = el.querySelector('button');
  btn.onclick = async () => {
    el.remove();
    try { await onUndo(); } catch (err) { console.error('Undo error:', err); }
  };
  document.body.appendChild(el);
  setTimeout(() => el.remove(), durationMs);
}

export function buildEmergencyCardHTML(st, med, schoolName = 'โรงเรียนพิษณุโลกปัญญานุกูล') {
  const activeMeds = med?.activeMeds || [];
  const medLines = activeMeds.map(m => {
    const d = m.doses || {};
    const parts = [];
    if (d.morning) parts.push(`เช้า ${d.morning}`);
    if (d.afternoon) parts.push(`กลางวัน ${d.afternoon}`);
    if (d.evening) parts.push(`เย็น ${d.evening}`);
    if (d.bedtime) parts.push(`ก่อนนอน ${d.bedtime}`);
    if (d.prn) parts.push(`PRN ${d.prn}`);
    return `• <b>${esc(m.name)}</b>: ${esc(parts.join(' / ') || '-')} (${esc(m.timingLabel || '')})`;
  });

  const cid = st.citizenId || med?.citizenId || med?.idCard || '-';
  const bDate = st.birthDate || med?.birthDate || '-';
  const ageTxt = st.age ? `${st.age} ปี` : '-';
  const wt = st.weight || med?.weight || '';
  const ht = st.height || med?.height || '';
  const wtTxt = wt ? `${wt} กก.` : '-';
  const htTxt = ht ? `${ht} ซม.` : '-';

  return `
    <div style="font-family:'Google Sans','Sarabun',sans-serif;background:#fff;color:#203A3C;width:100%;box-sizing:border-box;">
      <div style="background:linear-gradient(145deg,#B84343,#8E2E2E);color:#fff;padding:16px 18px;">
        <div style="font-size:11px;opacity:.92;">บัตรข้อมูลสุขภาพฉุกเฉินส่งต่อโรงพยาบาล · ${esc(schoolName)}</div>
        <div style="font-family:'Playpen Sans Thai',sans-serif;font-size:20px;font-weight:700;margin-top:4px;">${esc(formatStudentLabel(st, 'line'))}</div>
        <div style="font-size:12px;opacity:.95;">รหัส ${esc(st.id)} · ${esc(st.dormitory || '-')}</div>
      </div>
      <div style="padding:14px 18px;display:flex;flex-direction:column;gap:9px;font-size:12px;">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <div style="background:#F2F7FD;border-radius:10px;padding:8px 10px;"><div style="font-size:10px;color:#5E7275;">เลขบัตรประจำตัวประชาชน</div><b style="font-size:12px;">${esc(cid)}</b></div>
          <div style="background:#F2F7FD;border-radius:10px;padding:8px 10px;"><div style="font-size:10px;color:#5E7275;">วันเกิด / อายุ</div><b style="font-size:12px;">${esc(bDate)} (${esc(ageTxt)})</b></div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <div style="background:#F2F7FD;border-radius:10px;padding:8px 10px;"><div style="font-size:10px;color:#5E7275;">น้ำหนัก / ส่วนสูง</div><b style="font-size:12px;">${esc(wtTxt)} · ${esc(htTxt)}</b></div>
          <div style="background:#F2F7FD;border-radius:10px;padding:8px 10px;"><div style="font-size:10px;color:#5E7275;">HN ศอ.2 / สิทธิ</div><b style="font-size:12px;">${esc(med?.hn || '-')} · ${esc(med?.coverage || '-')}</b></div>
        </div>
        <div style="background:#FEF2F2;border:1px solid #FECACA;border-radius:12px;padding:9px 11px;">
          <div style="color:#991B1B;font-weight:700;">ประวัติการแพ้</div>
          <div>แพ้ยา: <b style="color:#B91C1C;">${esc(med?.drugAllergy || 'ไม่มีประวัติแพ้ยา')}</b></div>
          <div>แพ้อาหาร: <b>${esc(st.foodAllergy || 'ไม่มีประวัติแพ้อาหาร')}</b></div>
        </div>
        <div style="background:#F2F7FD;border-radius:12px;padding:9px 11px;">
          <div style="font-weight:700;">โรคประจำตัวและหมายเหตุแพทย์</div>
          <div>โรคประจำตัว: <b>${esc(med?.medicalCondition || med?.chronicDisease || '-')}</b></div>
          ${med?.disability ? `<div>ความพิการ: ${esc(med.disability)}</div>` : ''}
          ${med?.hospital ? `<div>รพ.ประจำ: ${esc(med.hospital)}</div>` : ''}
          ${med?.medicalNotes ? `<div>บันทึกแพทย์: ${esc(med.medicalNotes)}</div>` : ''}
        </div>
        <div style="background:#F2F7FD;border-radius:12px;padding:9px 11px;">
          <div style="font-weight:700;margin-bottom:3px;">ยาที่รับประทานอยู่ปัจจุบัน (${activeMeds.length} รายการ)</div>
          ${medLines.length ? medLines.join('<br/>') : (med?.medicationNote || med?.medDetail ? esc(med.medicationNote || med.medDetail) : 'ไม่มียาประจำตัว')}
        </div>
        <div style="background:#ECFDF5;border:1px solid #A7F3D0;border-radius:12px;padding:9px 11px;">
          <div style="font-size:10.5px;color:#065F46;">เบอร์โทรฉุกเฉินผู้ปกครอง</div>
          <div style="font-size:15px;font-weight:700;color:#064E3B;">${esc(med?.emergencyTel || med?.guardianPhone || '-')}</div>
        </div>
      </div>
    </div>
  `;
}

export function openEmergencyCardSheet(app, st, med) {
  if (!st) return;
  const schoolName = app.getCfg().schoolName || 'โรงเรียนพิษณุโลกปัญญานุกูล';
  const cardHtml = buildEmergencyCardHTML(st, med, schoolName);
  const telDigits = String(med?.emergencyTel || med?.guardianPhone || '').replace(/[^0-9+]/g, '');
  const activeMeds = med?.activeMeds || [];
  const cidPlain = st.citizenId || med?.citizenId || med?.idCard || '-';
  const bdPlain = st.birthDate || med?.birthDate || '-';
  const wtPlain = st.weight || med?.weight || '-';
  const htPlain = st.height || med?.height || '-';
  const plainText = [
    `[ข้อมูลฉุกเฉินส่งต่อโรงพยาบาล]`,
    `ชื่อ: ${formatStudentLabel(st, 'line')}`,
    `หอนอน/ประเภท: ${st.dormitory || '-'}`,
    `เลขบัตร ปชช.: ${cidPlain} · วันเกิด: ${bdPlain}${st.age ? ` (อายุ ${st.age} ปี)` : ''}`,
    `น้ำหนัก: ${wtPlain}${wtPlain !== '-' ? ' กก.' : ''} · ส่วนสูง: ${htPlain}${htPlain !== '-' ? ' ซม.' : ''}`,
    `HN ศอ.2: ${med?.hn || '-'} · สิทธิ: ${med?.coverage || '-'}`,
    `แพ้ยา: ${med?.drugAllergy || 'ไม่มี'} · แพ้อาหาร: ${st.foodAllergy || 'ไม่มี'}`,
    `โรคประจำตัว: ${med?.medicalCondition || med?.chronicDisease || '-'}`,
    `ยาปัจจุบัน: ${activeMeds.length ? activeMeds.map(m => m.name).join(', ') : (med?.medicationNote || med?.medDetail || 'ไม่มี')}`,
    `เบอร์ฉุกเฉิน: ${med?.emergencyTel || med?.guardianPhone || '-'}`
  ].join('\n');

  window.__EMERGENCY_CARD_TMP = { cardHtml, plainText, filename: `ข้อมูลฉุกเฉิน_${st.nickname || st.id}_${todayISO()}.png` };

  app.openSheet(`
    <div class="p-4 pb-3 border-b border-line flex items-center justify-between shrink-0">
      <div class="min-w-0">
        <h3 class="font-display font-bold text-base text-rose-700 truncate">การ์ดข้อมูลฉุกเฉินส่งต่อ รพ.</h3>
        <p class="text-xs text-muted truncate">${formatStudentNameHTML(st)}</p>
      </div>
      <button onclick="window.APP.closeSheet(true)" class="w-8 h-8 rounded-full bg-canvas text-muted flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
    </div>
    <div class="p-4 bg-canvas overflow-y-auto flex-1 space-y-3">
      <div class="rounded-2xl overflow-hidden bg-white">${cardHtml}</div>
    </div>
    <div class="p-4 bg-white border-t border-line shrink-0 sheet-safe-pb space-y-2">
      <div class="grid grid-cols-2 gap-2">
        ${telDigits ? `<a href="tel:${esc(telDigits)}" class="h-11 rounded-2xl bg-emerald-600 text-white font-display font-bold text-xs flex items-center justify-center gap-1.5"><i data-lucide="phone-call" class="w-4 h-4"></i> โทรฉุกเฉิน</a>` : `<button disabled class="h-11 rounded-2xl bg-canvas text-muted font-semibold text-xs">ไม่มีเบอร์โทร</button>`}
        <button onclick="window.APP.copyText(window.__EMERGENCY_CARD_TMP.plainText)" class="h-11 rounded-2xl bg-canvas border border-line text-ink font-display font-bold text-xs flex items-center justify-center gap-1.5"><i data-lucide="copy" class="w-4 h-4"></i> คัดลอกข้อความ</button>
      </div>
      <button onclick="window.APP.exportEmergencyCardPng()" class="w-full h-11 rounded-2xl bg-rose-600 text-white font-display font-bold text-sm flex items-center justify-center gap-1.5"><i data-lucide="download" class="w-4 h-4"></i> บันทึกภาพการ์ดฉุกเฉินส่ง LINE</button>
    </div>
  `, false, false, false);
}

export function avatarHTML(st, size = 'sm', alertDot = false) {
  const dm = st?.dormId ? getDorm(st.dormId) : null;
  const sz = size === 'sm' ? 'w-9 h-9 text-xs' : 'w-11 h-11 text-sm';
  const initial = (st?.nickname || st?.firstName || st?.fullName || '?').substring(0, 2);
  const dot = alertDot ? `<span class="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-rose-500 border-2 border-white"></span>` : '';
  const bgStyle = dm ? `background:${dm.soft};color:${dm.main};border-color:${dm.border};` : '';
  const photoUrl = normalizeDrivePhotoUrl(st?.photo || st?.photoUrl);

  if (photoUrl) {
    return `
      <div class="relative ${sz} shrink-0">
        <img src="${esc(photoUrl)}" alt="${esc(st.nickname)}"
             referrerpolicy="no-referrer" loading="lazy"
             onerror="this.style.display='none';this.nextElementSibling.style.display='flex';"
             class="w-full h-full rounded-2xl object-cover border border-black/5 bg-canvas" />
        <div style="display:none;${bgStyle}" class="w-full h-full rounded-2xl ${dm ? 'border' : 'bg-canvas text-ink border border-line'} font-display font-bold items-center justify-center">${esc(initial)}</div>
        ${dot}
      </div>
    `;
  }
  return `
    <div class="relative ${sz} shrink-0">
      <div style="${bgStyle}" class="w-full h-full rounded-2xl ${dm ? 'border' : 'bg-canvas text-ink border border-line'} font-display font-bold flex items-center justify-center">${esc(initial)}</div>
      ${dot}
    </div>
  `;
}

export function dormTagHTML(st) {
  if (!st) return '';
  if (st.studentType === 'ไป-กลับ' || st.dormitory === 'ไป-กลับ') {
    return '<span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-semibold">ไป-กลับ</span>';
  }
  if (st.studentType === 'เรียนตามบ้าน' || st.dormitory === 'เรียนบ้าน') {
    return '<span class="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 text-[11px] font-semibold">เรียนบ้าน</span>';
  }
  const dm = st.dormId ? getDorm(st.dormId) : null;
  if (!dm) return '';
  return `<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold" style="background:${dm.soft};color:${dm.main};">หอ${dm.short}</span>`;
}

export function resolveActiveDormTeam(roster, dormId, dateISO, clockHHMM, sundayShiftTime = '17:00') {
  const schedule = roster?.schedule || [];
  const teams = roster?.teams?.[dormId] || {};
  const teamKeys = Object.keys(teams);
  let activeTeamNo = teamKeys[0] || 'ชุด 1';

  const dObj = new Date(dateISO + 'T00:00:00');
  const isSunday = dObj.getDay() === 0;
  const afterCut = (clockHHMM || nowHHMM()) >= sundayShiftTime;

  for (const sc of schedule) {
    if (!sc.start || !sc.end) continue;
    if (dateISO > sc.start && dateISO < sc.end) {
      activeTeamNo = sc.teamNo;
      break;
    }
    if (isSunday && dateISO === sc.start && afterCut) {
      activeTeamNo = sc.teamNo;
      break;
    }
    if (isSunday && dateISO === sc.end && !afterCut) {
      activeTeamNo = sc.teamNo;
      break;
    }
  }

  const baseMembers = (teams[activeTeamNo] || []).filter(m => m && m.name && m.name.trim());
  const subs = (roster?.substitutions || []).filter(s =>
    s && s.dormId === dormId && s.active !== false &&
    (!s.startDate || dateISO >= s.startDate) &&
    (!s.endDate || dateISO <= s.endDate)
  );

  const displayNames = baseMembers.map(m => m.name.trim());
  subs.forEach(s => {
    const subLabel = s.replacingName
      ? `${s.subName} (แทน ${s.replacingName})`
      : `${s.subName} (นอนหอแทน)`;
    const idx = s.replacingName ? displayNames.findIndex(n => n === s.replacingName.trim()) : -1;
    if (idx !== -1) displayNames[idx] = subLabel;
    else displayNames.push(subLabel);
  });

  return {
    teamNo: activeTeamNo,
    members: baseMembers,
    substitutions: subs,
    displayNames,
    namesText: displayNames.length ? displayNames.join(', ') : 'ยังไม่กำหนดชื่อครูเวร'
  };
}

export function isIOSDevice() {
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function openPngPreviewModal({ dataUrl, blob, filename, toastFn }) {
  const existing = document.getElementById('plpPngPreviewModal');
  if (existing) existing.remove();

  const safeName = String(filename || 'image.png');
  const isIOS = isIOSDevice();
  const inLine = isLineBrowser();

  let shareFile = null;
  let canShareFile = false;
  try {
    if (blob && typeof File === 'function' && typeof navigator.share === 'function') {
      shareFile = new File([blob], safeName, { type: 'image/png' });
      canShareFile = typeof navigator.canShare === 'function'
        ? navigator.canShare({ files: [shareFile] })
        : isIOS;
    }
  } catch (_) {
    canShareFile = false;
  }

  let objectUrl = '';
  try {
    if (blob) objectUrl = URL.createObjectURL(blob);
  } catch (_) {}

  const tipText = inLine
    ? 'เปิดในแอป LINE อยู่: แตะค้างที่รูปภาพด้านบน แล้วเลือก "บันทึกลงรูปภาพ" หรือ "แชร์" ได้ทันทีค่ะ'
    : isIOS
      ? 'บน iPhone / iPad: กด "แชร์ / บันทึกลงรูปภาพ" แล้วเลือก "บันทึกภาพ" (Save Image) หรือแตะค้างที่รูปภาพด้านบนได้เลยค่ะ'
      : 'กด "ดาวน์โหลด PNG" เพื่อบันทึกไฟล์ลงเครื่อง หรือกดแชร์ส่งต่อได้ทันทีค่ะ';

  const modal = document.createElement('div');
  modal.id = 'plpPngPreviewModal';
  modal.style.cssText = [
    'position:fixed', 'inset:0', 'z-index:9999',
    'background:rgba(15,23,42,0.58)', 'backdrop-filter:blur(4px)',
    'display:flex', 'align-items:center', 'justify-content:center',
    'padding:14px', 'box-sizing:border-box'
  ].join(';');

  modal.innerHTML = `
    <div style="width:100%;max-width:460px;max-height:92vh;background:#FFFFFF;border-radius:24px;overflow:hidden;display:flex;flex-direction:column;box-shadow:0 20px 50px rgba(15,23,42,0.28);font-family:'Google Sans','Sarabun',sans-serif;color:#203A3C;">
      <div style="padding:14px 16px;border-bottom:1px solid #E4EDF2;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-shrink:0;">
        <div style="min-width:0;">
          <div style="font-weight:700;font-size:15px;color:#203A3C;line-height:1.25;">พร้อมบันทึก / แชร์รูปภาพ</div>
          <div style="font-size:11px;color:#5E7275;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;">${esc(safeName)}</div>
        </div>
        <button type="button" data-png-close aria-label="ปิด" style="width:32px;height:32px;border-radius:999px;border:none;background:#EBF1F6;color:#475569;font-size:18px;font-weight:700;cursor:pointer;display:flex;align-items:center;justify-content:center;flex-shrink:0;">×</button>
      </div>

      <div style="padding:14px;background:#F2F7FD;overflow-y:auto;flex:1;-webkit-overflow-scrolling:touch;">
        <img src="${dataUrl}" alt="${esc(safeName)}" style="width:100%;height:auto;display:block;border-radius:16px;background:#FFFFFF;box-shadow:0 4px 16px rgba(32,58,60,0.10);-webkit-touch-callout:default;user-select:auto;" />
        <div style="margin-top:10px;padding:10px 12px;border-radius:14px;background:#E6F1F4;color:#203A3C;font-size:11.5px;line-height:1.45;">
          ${esc(tipText)}
        </div>
      </div>

      <div style="padding:12px 14px calc(14px + env(safe-area-inset-bottom, 0px));background:#FFFFFF;border-top:1px solid #E4EDF2;display:flex;gap:8px;flex-shrink:0;">
        ${canShareFile ? `
          <button type="button" data-png-share style="flex:1.4;height:44px;border:none;border-radius:16px;background:#203A3C;color:#FFFFFF;font-weight:700;font-size:13px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:6px;">แชร์ / บันทึกลงรูปภาพ</button>
          <button type="button" data-png-download style="flex:1;height:44px;border:none;border-radius:16px;background:#EBF1F6;color:#203A3C;font-weight:700;font-size:12.5px;cursor:pointer;">ดาวน์โหลด PNG</button>
        ` : `
          <button type="button" data-png-download style="flex:1;height:44px;border:none;border-radius:16px;background:#203A3C;color:#FFFFFF;font-weight:700;font-size:13px;cursor:pointer;">ดาวน์โหลดไฟล์ PNG</button>
          <button type="button" data-png-close style="padding:0 18px;height:44px;border:none;border-radius:16px;background:#EBF1F6;color:#203A3C;font-weight:700;font-size:12.5px;cursor:pointer;">ปิด</button>
        `}
      </div>
    </div>
  `;

  const cleanup = () => {
    document.removeEventListener('keydown', onEsc);
    if (objectUrl) {
      try { URL.revokeObjectURL(objectUrl); } catch (_) {}
    }
    modal.remove();
  };
  const onEsc = (ev) => { if (ev.key === 'Escape') cleanup(); };

  modal.addEventListener('click', (ev) => {
    if (ev.target === modal) cleanup();
  });
  modal.querySelectorAll('[data-png-close]').forEach(btn => btn.addEventListener('click', cleanup));
  document.addEventListener('keydown', onEsc);

  const shareBtn = modal.querySelector('[data-png-share]');
  if (shareBtn && shareFile) {
    shareBtn.addEventListener('click', async () => {
      try {
        await navigator.share({ files: [shareFile], title: safeName });
        if (toastFn) toastFn('เปิดเมนูแชร์ / บันทึกรูปภาพแล้วค่ะ', 'success');
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        if (toastFn) toastFn('แตะค้างที่รูปด้านบนแล้วเลือก "บันทึกลงรูปภาพ" ได้เลยค่ะ', 'info');
      }
    });
  }

  const dlBtn = modal.querySelector('[data-png-download]');
  if (dlBtn) {
    dlBtn.addEventListener('click', () => {
      try {
        const a = document.createElement('a');
        a.href = objectUrl || dataUrl;
        a.download = safeName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        if (toastFn) {
          toastFn(
            isIOS
              ? 'ดาวน์โหลดแล้ว (ไฟล์อยู่ในแอป "ไฟล์" → "รายการดาวน์โหลด" หรือแตะค้างที่รูปเพื่อเซฟลงแอปรูปภาพค่ะ)'
              : 'บันทึกภาพลงเครื่องเรียบร้อยแล้วค่ะ',
            'success'
          );
        }
      } catch (_) {
        if (toastFn) toastFn('แตะค้างที่รูปภาพด้านบนเพื่อบันทึกลงเครื่องได้เลยค่ะ', 'info');
      }
    });
  }

  document.body.appendChild(modal);
}

export async function exportCardAsPng(htmlContent, filename, toastFn, width = 460) {
  try {
    const cap = document.getElementById('captureArea');
    if (!cap) throw new Error('ไม่พบพื้นที่สร้างภาพ');
    cap.style.width = `${width}px`;
    cap.innerHTML = htmlContent;
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    const canvas = await window.html2canvas(cap, {
      scale: 2, useCORS: true, backgroundColor: '#ffffff', width, windowWidth: width
    });
    const dataUrl = canvas.toDataURL('image/png');
    const blob = await new Promise(resolve => {
      try {
        canvas.toBlob(b => resolve(b), 'image/png');
      } catch (_) {
        resolve(null);
      }
    });
    cap.innerHTML = '';
    openPngPreviewModal({ dataUrl, blob, filename, toastFn });
    return true;
  } catch (err) {
    console.error('PNG export error:', err);
    if (toastFn) toastFn('ไม่สามารถสร้างภาพได้ในขณะนี้', 'error');
    return false;
  }
}

export async function updateDailySummaryDorm(dateISO, dormId, countsObj) {
  await FB.saveDocMerge(['dailySummary', dateISO], {
    date: dateISO,
    dorms: { [dormId]: countsObj }
  });
}

export async function updateDailySummaryDay(dateISO, dayCounts) {
  await FB.saveDocMerge(['dailySummary', dateISO], {
    date: dateISO,
    day: dayCounts
  });
}

export async function updateMonthlyRollupDay(dateISO, dormId, studentsList, statusMap, tempMap, feverThreshold = 37.5) {
  const ym = dateISO.slice(0, 7);
  const dayNum = String(Number(dateISO.slice(8, 10)));
  const rows = {};

  studentsList.forEach(st => {
    const status = statusMap[st.id] || 'IN_DORM';
    const temp = parseFloat(tempMap[st.id]);
    let sym = '●';
    if (status === 'AT_HOME') sym = 'ก';
    else if (status === 'HOSPITAL') sym = 'ร';
    else if (status === 'INFIRMARY') sym = 'พ';
    else if (!isNaN(temp) && temp >= feverThreshold) sym = 'ข';
    else if (status === 'IN_SCHOOL' || status === 'IN_DORM') sym = '●';

    rows[st.id] = {
      id: st.id,
      nickname: st.nickname || st.firstName,
      fullName: st.fullName || `${st.title || ''}${st.firstName || ''} ${st.lastName || ''}`.trim(),
      className: st.className || '',
      days: { [dayNum]: sym }
    };
  });

  await FB.saveDocMerge(['monthlyRollup', `${ym}_${dormId}`], {
    ym,
    dormId,
    students: rows
  });
}

export function sortStudentsMap(itemsMap) {
  return Object.values(itemsMap || {})
    .filter(st => st && st.active !== false)
    .sort((a, b) => (a.className || '').localeCompare(b.className || '', 'th') || (a.nickname || '').localeCompare(b.nickname || '', 'th'));
}

export const THAI_WEEKDAYS_SHORT = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];

export const DOCTOR_SPECS = [
  'แพทย์พัฒนาการ',
  'จิตเวช',
  'ลมชัก/ระบบประสาท',
  'ไทรอยด์/ต่อมไร้ท่อ',
  'โรคหัวใจ',
  'ตา/หูคอจมูก'
];

export function isRealAllergy(val) {
  const s = String(val ?? '').trim();
  return Boolean(s && !['-', 'ไม่มี', 'ปฏิเสธ', 'ไม่แพ้ยา', 'ไม่มีประวัติแพ้ยา'].includes(s));
}

export function getWeekDatesISO(refISO = todayISO()) {
  const [y, m, d] = refISO.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const start = addDaysISO(refISO, -dt.getDay());
  return Array.from({ length: 7 }, (_, i) => addDaysISO(start, i));
}

export async function updateMonthlyRollupCase(dateISO, dormId, studentId, studentNameNoTitle, className, status, temp, feverThreshold = 37.5) {
  if (!dateISO || !dormId || !studentId) return;
  const ym = dateISO.slice(0, 7);
  const dayNum = String(Number(dateISO.slice(8, 10)));
  const t = parseFloat(temp);
  const sym = (status === 'รอส่งต่อ รพ.' || status === 'รอส่งต่อรพ.') ? 'ร'
    : (status === 'พักสังเกตอาการ') ? 'พ'
    : (!isNaN(t) && t >= feverThreshold) ? 'ข'
    : 'พ';

  await FB.saveDocMerge(['monthlyRollup', `${ym}_${dormId}`], {
    ym,
    dormId,
    students: {
      [studentId]: {
        id: studentId,
        fullName: studentNameNoTitle || '',
        className: className || '',
        days: { [dayNum]: sym }
      }
    }
  });
}

export function normalizeCaseStatus(rawStatus) {
  const s = String(rawStatus || '').trim();
  if (!s) return 'รอตรวจ';
  if (s === 'รอตรวจ') return 'รอตรวจ';
  if (s === 'พักสังเกตอาการ' || s === 'ตรวจ/รักษาแล้ว - พักสังเกตอาการ' || s === 'ดูแลต่อเนื่อง') return 'พักสังเกตอาการ';
  if (s === 'รอกลับห้อง/หอ' || s === 'ตรวจ/รักษาแล้ว - รอกลับห้อง/หอ') return 'รอกลับห้อง/หอ';
  if (s === 'รอส่งต่อบ้าน') return 'รอส่งต่อบ้าน';
  if (s === 'รอส่งต่อ รพ.' || s === 'รอส่งต่อรพ.') return 'รอส่งต่อ รพ.';
  if (s === 'ครูรับกลับแล้ว' || s === 'ครูรับกลับห้อง/หอแล้ว') return 'ครูรับกลับแล้ว';
  if (s === 'ผู้ปกครองรับกลับแล้ว') return 'ผู้ปกครองรับกลับแล้ว';
  return s;
}

export function addMonthsISO(iso, months) {
  const [y, m, d] = (iso || todayISO()).split('-').map(Number);
  const dt = new Date(y, (m - 1) + months, d);
  const ny = dt.getFullYear();
  const nm = String(dt.getMonth() + 1).padStart(2, '0');
  const nd = String(dt.getDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

export function getHolidayLabel(iso, holidays = []) {
  if (!iso || !Array.isArray(holidays) || !holidays.length) return '';
  for (const h of holidays) {
    if (typeof h === 'string' && h === iso) return 'วันหยุดโรงเรียน';
    if (h?.date) {
      if (h.endDate && h.endDate >= h.date) {
        if (iso >= h.date && iso <= h.endDate) return h.label || 'วันหยุดโรงเรียน';
      } else if (h.date === iso) {
        return h.label || 'วันหยุดโรงเรียน';
      }
    }
  }
  return '';
}

export function weekSwipeAttrs(roleGlobalExpr) {
  return `ontouchstart="window.__wkSwipeX=event.touches[0].clientX;window.__wkSwipeY=event.touches[0].clientY;" ontouchend="if(window.__wkSwipeX!=null){const dx=event.changedTouches[0].clientX-window.__wkSwipeX;const dy=event.changedTouches[0].clientY-window.__wkSwipeY;window.__wkSwipeX=null;if(Math.abs(dx)>48 && Math.abs(dx)>Math.abs(dy)*1.3){${roleGlobalExpr}.changeDate(dx<0?7:-7);}}"`;
}

/* ============================================================================
 * Helpers เพิ่มเติมสำหรับ Anti-Flicker, Auto-Grow, Search Clear และ SVG Ring
 * ============================================================================ */
export function plpAutoGrow(el) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${Math.max(40, el.scrollHeight)}px`;
}
if (typeof window !== 'undefined') window.plpAutoGrow = plpAutoGrow;

export function renderSearchBoxHTML({ id = '', value = '', oninputExpr = '', placeholder = 'ค้นหา...', bgClass = 'bg-white', extraAttrs = '' }) {
  const hasVal = String(value || '').trim().length > 0;
  const uid = id || `plpSearch_${Math.random().toString(36).slice(2, 8)}`;
  const clearFn = `const i=document.getElementById('${uid}');if(i){i.value='';i.dispatchEvent(new Event('input'));i.focus();}`;
  return `
    <div class="plp-search-wrap">
      <i data-lucide="search" class="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"></i>
      <input id="${esc(uid)}" type="search" value="${esc(value)}" ${extraAttrs}
        oninput="const cb=document.getElementById('${uid}_clr');if(cb)cb.classList.toggle('hidden',!this.value);${oninputExpr}"
        placeholder="${esc(placeholder)}"
        class="w-full h-11 ${bgClass} rounded-2xl pl-10 pr-10 text-sm text-ink outline-none" />
      <button id="${esc(uid)}_clr" type="button" aria-label="ล้างคำค้นหา" onclick="${clearFn}" class="plp-search-clear ${hasVal ? '' : 'hidden'}">×</button>
    </div>
  `;
}

export function renderWeekDayRingHTML(dayNum, ratio0to1, strokeColor, isSel, isToday) {
  const r = 11;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(1, Number(ratio0to1) || 0));
  const offset = c * (1 - clamped);
  const numCls = isSel ? 'text-ink font-bold' : isToday ? 'text-[#3F8897] font-bold' : 'text-ink/85 font-semibold';
  return `
    <div class="relative w-7 h-7 flex items-center justify-center">
      ${clamped > 0 ? `
        <svg class="plp-ring-svg absolute inset-0" viewBox="0 0 28 28">
          <circle class="plp-ring-track" cx="14" cy="14" r="${r}" />
          <circle class="plp-ring-fill" cx="14" cy="14" r="${r}" stroke="${esc(strokeColor)}" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}" />
        </svg>
      ` : ''}
      <span class="relative z-10 text-[12px] tnums leading-none ${numCls}">${dayNum}</span>
    </div>
  `;
}

/* ============================================================================
 * ระบบคำนวณเวรประจำวัน 9 ชุด (แบบ A: 1 วัน = 1 ชุดเวรกลางวัน วนต่อเนื่องไม่เว้นวันหยุด)
 * ============================================================================ */
export function createDefaultDailyDutyRoster() {
  const teams = {};
  for (let i = 1; i <= 9; i++) {
    teams[String(i)] = [{ name: '', particle: 'ค่ะ' }];
  }
  return {
    anchorDate: todayISO(),
    anchorTeam: 1,
    teams,
    overrides: {}
  };
}

export function resolveDailyDutyTeam(rosterDoc, dateISO = todayISO(), clockHHMM = nowHHMM(), cfg = {}) {
  const dd = rosterDoc?.dailyDuty || createDefaultDailyDutyRoster();
  const startTime = cfg?.dutyStartTime || '06:30';
  const endTime = cfg?.dutyEndTime || '18:00';
  const anchorDate = dd.anchorDate || todayISO();
  const anchorTeam = Math.max(1, Math.min(9, parseInt(dd.anchorTeam, 10) || 1));

  const overrideVal = dd.overrides?.[dateISO];
  const isOverridden = overrideVal != null && overrideVal !== '';
  let teamNum;
  if (isOverridden) {
    teamNum = Math.max(1, Math.min(9, parseInt(overrideVal, 10) || 1));
  } else {
    const diffDays = daysBetweenISO(anchorDate, dateISO);
    teamNum = ((((anchorTeam - 1) + diffDays) % 9) + 9) % 9 + 1;
  }

  const rawMembers = Array.isArray(dd.teams?.[String(teamNum)]) ? dd.teams[String(teamNum)] : [];
  const members = rawMembers.filter(m => m && String(m.name || '').trim() !== '');
  const names = members.map(m => String(m.name).trim());

  const isToday = dateISO === todayISO();
  let shiftPhase = 'ACTIVE';
  let shiftStatusText = `เวรกลางวัน ${startTime}–${endTime} น.`;
  if (isToday) {
    if (clockHHMM < startTime) {
      shiftPhase = 'BEFORE_SHIFT';
      shiftStatusText = `ยังไม่ถึงเวลาเปลี่ยนชุดเวร (เริ่ม ${startTime} น.)`;
    } else if (clockHHMM > endTime) {
      shiftPhase = 'AFTER_SHIFT';
      shiftStatusText = `เลยเวลาเวรกลางวัน (${endTime} น.) · ช่วงเวรยามวิกาล`;
    }
  }

  return {
    teamNum,
    teamLabel: `ชุดที่ ${teamNum}`,
    members,
    names,
    namesText: names.length ? names.join(', ') : 'ยังไม่กำหนดรายชื่อครูเวรชุดนี้',
    startTime,
    endTime,
    shiftPhase,
    shiftStatusText,
    isOverridden
  };
}

/* ============================================================================
 * คืนชื่อห้องที่นักเรียนนั่งเรียนจริง (รองรับห้องเรียนคละออทิสติกจาก StudentData)
 * ============================================================================ */
export function resolveStudyRoom(st, fallbackClassName = '') {
  return String(st?.studyRoom || st?.className || fallbackClassName || '').trim();
}