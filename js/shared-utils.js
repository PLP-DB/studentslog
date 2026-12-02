/**
 * js/shared-utils.js (v3)
 * ค่าคงที่กลาง, Multi-Role Helpers, แปลงรูป Google Drive, ตัวจับคู่กลุ่มอาการแบบไม่ตัดลูกน้ำ,
 * ตัวตรวจจับข้ามวันอัตโนมัติ, บันทึกภาพ PNG, และอัปเดต Summary/Rollup
 */
import { FB } from './firebase-core.js';

export const DORMS = [
  { id: 'chai1', short: 'ชาย 1', sheetKey: 'ชาย1', name: 'พุทธรักษา', full: 'พุทธรักษา (ชาย 1)', main: '#6D4C9E', dark: '#51347B', soft: '#F4F0FA', border: '#DFD5F2' },
  { id: 'chai2', short: 'ชาย 2', sheetKey: 'ชาย2', name: 'กาสะลอง', full: 'กาสะลอง (ชาย 2)', main: '#2E7DA6', dark: '#1F5C7C', soft: '#EEF7FC', border: '#CBE5F5' },
  { id: 'chai3', short: 'ชาย 3', sheetKey: 'ชาย3', name: 'ทองปาริชาติ', full: 'ทองปาริชาติ (ชาย 3)', main: '#347A58', dark: '#23573E', soft: '#EFF8F3', border: '#CAE9D8' },
  { id: 'chai4', short: 'ชาย 4', sheetKey: 'ชาย4', name: 'ราชพฤกษ์', full: 'ราชพฤกษ์ (ชาย 4)', main: '#C86A2B', dark: '#9B4D1A', soft: '#FDF4ED', border: '#F6DAC5' },
  { id: 'ying1', short: 'หญิง 1', sheetKey: 'หญิง1', name: 'ลีลาวดี', full: 'ลีลาวดี (หญิง 1)', main: '#B84343', dark: '#8E2E2E', soft: '#FDF1F1', border: '#F4D0D0' },
  { id: 'ying2', short: 'หญิง 2', sheetKey: 'หญิง2', name: 'ศรีตรัง', full: 'ศรีตรัง (หญิง 2)', main: '#B94E7D', dark: '#8F365D', soft: '#FDF1F6', border: '#F4D2E1' }
];

export const ROLES = [
  { id: 'admin', label: 'ผู้ดูแลระบบ', icon: 'settings', color: '#2C3E50', dark: '#1A2633', soft: '#EEF2F6', border: '#CBD5E1' },
  { id: 'dorm', label: 'ครูหอนอน', icon: 'home', color: '#6D4C9E', dark: '#51347B', soft: '#F4F0FA', border: '#DFD5F2' },
  { id: 'duty', label: 'ครูเวรประจำวัน', icon: 'clipboard-check', color: '#3B5B8C', dark: '#274066', soft: '#EEF3F9', border: '#D2E0F0' },
  { id: 'sport', label: 'ครูกีฬาปรับพฤติกรรม', icon: 'footprints', color: '#C86A2B', dark: '#9B4D1A', soft: '#FDF4ED', border: '#F6DAC5' },
  { id: 'homeroom', label: 'ครูประจำชั้น', icon: 'book-open', color: '#2D6E6B', dark: '#1E4E4C', soft: '#EDF7F6', border: '#C6E4E2' },
  { id: 'nurse', label: 'ครูพยาบาล', icon: 'stethoscope', color: '#256F8A', dark: '#1B556B', soft: '#EDF6F9', border: '#C7E2EC' },
  { id: 'exec', label: 'ผู้บริหาร', icon: 'bar-chart-3', color: '#3B5B8C', dark: '#274066', soft: '#EEF3F9', border: '#D2E0F0' },
  { id: 'clerk', label: 'ครูธุรการ', icon: 'printer', color: '#475569', dark: '#334155', soft: '#F1F5F9', border: '#CBD5E1' },
  { id: 'general', label: 'ครูทั่วไป', icon: 'eye', color: '#347A58', dark: '#245A40', soft: '#EFF8F3', border: '#CAE9D8' }
];

export const ATK_DISEASES = ['COVID-19', 'Flu A', 'Flu B', 'RSV'];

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
  lateTime: '08:00',
  dismissalTime: '16:00',
  infirmaryCloseTime: '16:30',
  sundayShiftTime: '17:00',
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
  symptomsList: DEFAULT_SYMPTOMS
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

export function getUserRoles(profile) {
  if (!profile) return [];
  if (Array.isArray(profile.roles) && profile.roles.length) return [...new Set(profile.roles)];
  return profile.role ? [profile.role] : [];
}

export function userHasRole(profile, roleId) {
  return getUserRoles(profile).includes(roleId);
}

/**
 * แปลงลิงก์ Google Drive ทุกรูปแบบให้เป็น Direct Image URL (ทั้งข้อมูลเก่าและใหม่)
 * รองรับ: https://drive.google.com/file/d/(FILE_ID)/view?usp=drive_link
 */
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

/**
 * จับคู่รายการจากพจนานุกรมคำยาวก่อน เพื่อไม่ให้รายการที่มีลูกน้ำข้างใน (เช่น "แผล,แผลต่อเนื่อง,ตัดไหม") แยกออกจากกัน
 */
export function parseKnownMultiSelect(rawInput, dictionary) {
  if (Array.isArray(rawInput)) return rawInput.filter(Boolean);
  let remaining = String(rawInput || '').trim();
  if (!remaining) return [];

  const found = [];
  const sortedDict = [...(dictionary || [])].sort((a, b) => b.length - a.length);

  for (const term of sortedDict) {
    if (remaining.includes(term)) {
      found.push(term);
      remaining = remaining.split(term).join(' ');
    }
  }

  const leftovers = remaining
    .split(',')
    .map(s => s.replace(/^[\s,]+|[\s,]+$/g, '').trim())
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

/**
 * ตรวจจับเมื่อครูเปิดเว็บค้างข้ามคืนบนมือถือ แล้วตื่นมาเปิดจอในวันใหม่
 */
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

export function avatarHTML(st, size = 'sm', alertDot = false) {
  const dm = st?.dormId ? getDorm(st.dormId) : null;
  const sz = size === 'sm' ? 'w-9 h-9 text-xs' : 'w-11 h-11 text-sm';
  const initial = (st?.nickname || st?.firstName || st?.fullName || '?').substring(0, 2);
  const dot = alertDot ? `<span class="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-rose-500 border-2 border-white"></span>` : '';
  const bgStyle = dm ? `background:${dm.soft};color:${dm.main};border-color:${dm.border};` : '';
  const photoUrl = normalizeDrivePhotoUrl(st?.photo);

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
    return '<span class="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-semibold">ไป-กลับ</span>';
  }
  if (st.studentType === 'เรียนตามบ้าน' || st.dormitory === 'เรียนบ้าน') {
    return '<span class="px-2 py-0.5 rounded-lg bg-amber-50 text-amber-800 text-[11px] font-semibold">เรียนบ้าน</span>';
  }
  const dm = st.dormId ? getDorm(st.dormId) : null;
  if (!dm) return '';
  return `<span class="px-2 py-0.5 rounded-lg text-[11px] font-semibold" style="background:${dm.soft};color:${dm.main};">หอ${dm.short}</span>`;
}

export function resolveActiveDormTeam(roster, dormId, dateISO, clockHHMM, sundayShiftTime = '17:00') {
  const schedule = roster?.schedule || [];
  const teams = roster?.teams?.[dormId] || {};
  let activeTeamNo = 'ชุด 1';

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

  const members = (teams[activeTeamNo] || []).filter(m => m && m.name && m.name.trim());
  return {
    teamNo: activeTeamNo,
    members,
    namesText: members.length ? members.map(m => m.name.trim()).join(', ') : 'ยังไม่กำหนดชื่อครูเวร'
  };
}

export async function exportCardAsPng(htmlContent, filename, toastFn, width = 460) {
  if (isLineBrowser()) {
    toastFn('กรุณาเปิดเว็บใน Chrome หรือ Safari เพื่อบันทึกภาพลงเครื่องค่ะ', 'error');
    return false;
  }
  try {
    const cap = document.getElementById('captureArea');
    if (!cap) throw new Error('ไม่พบพื้นที่สร้างภาพ');
    cap.style.width = `${width}px`;
    cap.innerHTML = htmlContent;
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    const canvas = await window.html2canvas(cap, {
      scale: 2, useCORS: true, backgroundColor: '#ffffff', width, windowWidth: width
    });
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = filename;
    a.click();
    cap.innerHTML = '';
    toastFn('บันทึกภาพลงเครื่องเรียบร้อยแล้วค่ะ', 'success');
    return true;
  } catch (err) {
    console.error('PNG export error:', err);
    toastFn('ไม่สามารถบันทึกภาพได้ในขณะนี้', 'error');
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
