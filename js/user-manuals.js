/**
 * js/user-manuals.js (v4.9.14)
 * คู่มือการใช้งานระบบแยกตามบทบาท (สั่งพิมพ์ / บันทึกเป็น PDF ได้ทันที)
 */
import { esc, todayISO, formatThaiDate, getRoleMeta } from './shared-utils.js?v=4.9.14';

const COMMON_TIPS_HTML = `
  <section class="manual-break p-3.5 rounded-2xl border border-sky-200 bg-sky-50/60 space-y-1.5">
    <h3 class="font-display font-bold text-sm text-sky-950">การใช้งานพื้นฐานที่ใช้เหมือนกันทุกบทบาท</h3>
    <ul class="list-disc pl-4 space-y-1 text-sky-950/90">
      <li><b>เข้าสู่ระบบ:</b> เปิดลิงก์ผ่าน Chrome หรือ Safari (หากเปิดจาก LINE ให้แตะจุด 3 จุดมุมขวา แล้วเลือก "เปิดในเบราว์เซอร์เริ่มต้น")</li>
      <li><b>เลือกดูวันที่ย้อนหลัง:</b> แตะวันที่บนแถบ 7 วันด้านบน หรือปัดซ้าย–ขวาเพื่อเปลี่ยนสัปดาห์ และแตะไอคอนปฏิทินเพื่อเลือกวันย้อนหลังได้</li>
      <li><b>ล็อกข้อมูลอัตโนมัติหลังเที่ยงคืน (Midnight Auto-Lock):</b> ข้อมูลย้อนหลัง (ก่อนวันนี้) จะเข้าสู่โหมดดูอย่างเดียวอัตโนมัติ หากจำเป็นต้องแก้ไขย้อนหลัง ให้แจ้งผู้ดูแลระบบปลดล็อกให้ค่ะ</li>
      <li><b>สลับตำแหน่ง:</b> หากมีหลายตำแหน่ง แตะชื่อบัญชีมุมขวาบนเพื่อสลับตำแหน่งหรือจัดเรียงลำดับตำแหน่งได้</li>
      <li><b>ทดลองฝึกใช้ (Sandbox):</b> แตะปุ่มตั้งค่ามุมขวาบน → <b>โหมดทดลอง (Sandbox)</b> เพื่อฝึกกดทุกปุ่มได้เต็มที่โดยไม่กระทบข้อมูลจริงและชีตจริง</li>
      <li><b>บันทึกขณะไม่มีเน็ต:</b> กรอกและกดบันทึกต่อได้ตามปกติ ระบบจะส่งข้อมูลให้อัตโนมัติเมื่อสัญญาณกลับมา</li>
    </ul>
  </section>
`;

function wrapManualHeader(roleId, title, subtitle, cfg) {
  const rm = getRoleMeta(roleId);
  return `
    <div class="manual-break p-4 rounded-2xl border bg-white space-y-1" style="border-left:5px solid ${rm.color};">
      <p class="text-[11px] font-semibold text-muted">คู่มือการใช้งานระบบ (v4.9.14) · ${esc(cfg.schoolName)}</p>
      <h1 class="font-display font-bold text-lg text-ink">${esc(title)}</h1>
      <p class="text-muted">${esc(subtitle)}</p>
      <p class="text-[10.5px] text-muted pt-0.5">ปีการศึกษา ${esc(cfg.academicYear)} ภาคเรียนที่ ${esc(cfg.term)} · จัดพิมพ์เมื่อ ${formatThaiDate(todayISO(), true)}</p>
    </div>
  `;
}

const ROLE_SECTIONS = {
  dorm: () => `
    <section class="manual-break p-4 rounded-2xl border border-line bg-white space-y-2">
      <h2 class="font-display font-bold text-sm text-purple-900 border-b border-line pb-1">1. งานประจำวัน — ช่วงเช้า (3 ขั้นตอน)</h2>
      <ul class="list-disc pl-4 space-y-1.5">
        <li><b>ขั้นที่ 1 ยอด & ยาเช้า:</b> ระบบพับรายชื่อเด็กไว้เป็นค่าเริ่มต้น หากมีเด็กกลับบ้าน/ป่วย ให้พิมพ์ค้นหาหรือกด <b>แสดงรายชื่อ</b> เพื่อเปลี่ยนสถานะ จากนั้นติ๊ก <b>ยามื้อเช้า</b> (กดยืนยันยาเช้าครบทุกคนได้ มีปุ่มเลิกทำ 6 วินาที)</li>
        <li><b>ขั้นที่ 2 ไข้ · อารมณ์ · เวลานอน–ตื่น:</b> ในการ์ดเด็กแต่ละคนจะมีครบทั้ง <b>อารมณ์ตอนตื่น</b>, <b>อุณหภูมิเช้า</b>, <b>เวลานอน–ตื่นเมื่อคืน</b> และช่องบันทึกอาการถึงพยาบาล</li>
        <li><b>ผู้ช่วยดูแลเด็กมีไข้:</b> เมื่อกรอกอุณหภูมิ ≥ เกณฑ์ไข้ กล่องคำนวณยาพาราฯ จะกางอัตโนมัติ พร้อมคำนวณเวลานัดวัดไข้ซ้ำ (+30 น.) ยารอบถัดไป (+4 ชม.) และปุ่มคัดลอกแจ้งไลน์กลุ่มสุขภาพ</li>
        <li><b>ขั้นที่ 3 ปิดรอบเช้า:</b> ประเมินความสะอาดแม่บ้านช่วงเช้า แล้วกด <b>ยืนยันส่งรายงานเช้า</b></li>
      </ul>
    </section>

    <section class="manual-break p-4 rounded-2xl border border-line bg-white space-y-2">
      <h2 class="font-display font-bold text-sm text-purple-900 border-b border-line pb-1">2. ช่วงกลางวัน · ช่วงเย็น · รับเข้า–ออก · ของใช้·เงิน · ภาพส่ง LINE</h2>
      <ul class="list-disc pl-4 space-y-1.5">
        <li><b>ช่วงกลางวัน & ช่วงเย็น:</b> ติ๊กยากลางวัน/ยาเย็น/ก่อนนอน วัดไข้เย็น ประเมินแม่บ้าน และกดยืนยันส่งรายงานเย็น</li>
        <li><b>แท็บ รับเข้า–ออก:</b> กดรับเด็กกลับจากบ้าน (เตือนตรวจ ATK อัตโนมัติหากอยู่บ้านครบเกณฑ์) และส่งเด็กกลับบ้านพร้อมเช็กส่งมอบยา/บัตร</li>
        <li><b>แท็บ ของใช้·เงิน:</b> เช็กลิสต์ของใช้รายคน บันทึกฝาก–ถอนค่าขนม (ส่งออก Excel และแจ้งผู้ปกครองได้) และแจ้งซ่อมอาคารหอนอน</li>
        <li><b>แท็บ ภาพส่ง LINE:</b> แยกภาพช่วงเช้าและช่วงเย็น ปุ่มบันทึกภาพจะปลดล็อกเมื่อกดยืนยันยอดของรอบนั้นแล้ว</li>
      </ul>
    </section>
  `,

  nurse: () => `
    <section class="manual-break p-4 rounded-2xl border border-line bg-white space-y-2">
      <h2 class="font-display font-bold text-sm text-sky-900 border-b border-line pb-1">1. แท็บคัดกรอง & แท็บเรือนพยาบาล</h2>
      <ul class="list-disc pl-4 space-y-1.5">
        <li><b>คัดกรอง:</b> ดึงรายชื่อนักเรียนที่มีไข้หรืออาการผิดปกติจากหอนอนทั้ง 6 หอและป้อมยามมาแสดงอัตโนมัติ สามารถเพิ่มเข้าคิวเรียกตัว คัดลอกหรือบันทึกภาพส่ง LINE และกด "มาถึงแล้ว → ส่งเข้ารอตรวจ" ได้ทันที</li>
        <li><b>เรือนพยบ.:</b> เปิดเคสใหม่/แก้ไขเคส เปลี่ยนสถานะตามลำดับ ดูไทม์ไลน์สถานะ อัปเดตวันนัดพบแพทย์ และเปิดการ์ดฉุกเฉินส่งต่อ รพ. ได้ในหน้าเดียว</li>
      </ul>
    </section>

    <section class="manual-break p-4 rounded-2xl border border-line bg-white space-y-2">
      <h2 class="font-display font-bold text-sm text-sky-900 border-b border-line pb-1">2. แท็บเฝ้าระวัง · ประวัติ · สถิติ (SAR) และยา</h2>
      <ul class="list-disc pl-4 space-y-1.5">
        <li><b>เฝ้าระวัง:</b> บันทึกผลตรวจ ATK 4 โรค และโรคติดต่อเฝ้าระวัง 6 โรค พร้อมแจ้งเตือนการระบาดเป็นกลุ่มก้อนอัตโนมัติ</li>
        <li><b>ประวัติ:</b> ค้นหาประวัติการเจ็บป่วยย้อนหลังรายบุคคล กรองตามหอนอนและห้องเรียนได้</li>
        <li><b>สถิติ & การกินยาและนอน:</b> ดูสถิติรายเดือน/ภาคเรียน/ปีการศึกษา ส่งออก Excel และตรวจเช็กนักเรียนที่กินยาไม่ครบตามเวลาจริงของแต่ละมื้อ</li>
      </ul>
    </section>
  `,

  duty: () => `
    <section class="manual-break p-4 rounded-2xl border border-line bg-white space-y-2">
      <h2 class="font-display font-bold text-sm text-indigo-900 border-b border-line pb-1">1. แท็บรับส่ง 6 หอ & แท็บป้อมยาม</h2>
      <ul class="list-disc pl-4 space-y-1.5">
        <li><b>รับส่ง 6 หอ:</b> ตรวจสอบยอดนักเรียนประจำทั้ง 6 หอนอนและแตะยืนยันรับเข้าเรียนเช้า / ส่งกลับหอเย็น</li>
        <li><b>ป้อมยาม:</b> รับนักเรียนไป-กลับเข้าโรงเรียนพร้อมเช็กลิสต์ตรวจร่างกาย 6 ข้อ, รับฝากยากลางวัน, ตรวจ ATK วันจันทร์ และส่งกลับเย็นพร้อมเช็กคืนยา</li>
      </ul>
    </section>
  `,

  sport: () => `
    <section class="manual-break p-4 rounded-2xl border border-line bg-white space-y-2">
      <h2 class="font-display font-bold text-sm text-amber-900 border-b border-line pb-1">การใช้งานสำหรับครูกีฬาปรับพฤติกรรม</h2>
      <ul class="list-disc pl-4 space-y-1.5">
        <li><b>เพิ่มรายชื่อนักเรียนเข้ากิจกรรมกีฬาเย็น:</b> ค้นหาชื่อเล่น ชื่อจริง หรือห้องเรียน แล้วแตะเพิ่มรายชื่อ</li>
        <li><b>ส่งนักเรียนกลับหอนอน:</b> กดปุ่มส่งกลับหอรายคนหรือทั้งหมด เพื่อให้ครูหอนอนกดรับเข้าหอครบทุกคน</li>
      </ul>
    </section>
  `,

  homeroom: () => `
    <section class="manual-break p-4 rounded-2xl border border-line bg-white space-y-2">
      <h2 class="font-display font-bold text-sm text-teal-900 border-b border-line pb-1">การใช้งานสำหรับครูประจำชั้น (3 แท็บ)</h2>
      <ul class="list-disc pl-4 space-y-1.5">
        <li><b>ห้องเรียน:</b> ดูยอดมาเรียนรวมทั้งห้อง (ไป-กลับ + ประจำ + เรียนบ้าน), รับมาสาย/บันทึกการลา และคัดลอกสรุปส่ง LINE</li>
        <li><b>ยาและพยบ.:</b> ติ๊กยากลางวันของนักเรียนไป-กลับ และติดตามสถานะนักเรียนในห้องที่อยู่เรือนพยาบาลแบบสด</li>
        <li><b>ส่งกลับ:</b> บันทึกผู้ปกครองรับนักเรียนไป-กลับก่อนเวลาพร้อมเช็กลิสต์ตรวจร่างกายและคืนยา (ตัดคิวป้อมยามอัตโนมัติ)</li>
      </ul>
    </section>
  `,

  exec: () => `
    <section class="manual-break p-4 rounded-2xl border border-line bg-white space-y-2">
      <h2 class="font-display font-bold text-sm text-sky-900 border-b border-line pb-1">การใช้งานสำหรับผู้บริหาร (4 แท็บ)</h2>
      <ul class="list-disc pl-4 space-y-1.5">
        <li><b>ภาพรวม:</b> ดูยอดมาเรียนรวมทั้งโรงเรียน คัดลอกยอดทั้ง รร. ตามยอดหอที่ยังไม่ยืนยัน และดูรายการแจ้งซ่อมอาคารหอนอน</li>
        <li><b>สุขภาพ:</b> ดูยอดเจ็บป่วยเดือนนี้ แยกตามหอนอน และ 5 อันดับกลุ่มอาการป่วย</li>
        <li><b>สรุป A4:</b> พิมพ์ตารางเช็คชื่อรายเดือน A4 แนวนอน หรือส่งออกไฟล์ Excel (<code>.xlsx</code>)</li>
        <li><b>รายชื่อ:</b> ค้นหาทะเบียนนักเรียนทั้งหมด แยกกรองตามประเภทได้</li>
      </ul>
    </section>
  `,

  clerk: () => `
    <section class="manual-break p-4 rounded-2xl border border-line bg-white space-y-2">
      <h2 class="font-display font-bold text-sm text-slate-800 border-b border-line pb-1">การใช้งานสำหรับครูธุรการ</h2>
      <ul class="list-disc pl-4 space-y-1.5">
        <li><b>สรุปเดือน A4:</b> เลือกหอนอนและเดือนที่ต้องการ สั่งพิมพ์ A4 แนวนอน หรือส่งออก Excel (<code>.xlsx</code>)</li>
        <li><b>ยอดวันนี้:</b> ดูสรุปยอดนักเรียนทั้งโรงเรียนแบบเฉพาะตัวเลข และคัดลอกส่ง LINE ได้ทันที</li>
      </ul>
    </section>
  `,

  general: () => `
    <section class="manual-break p-4 rounded-2xl border border-line bg-white space-y-2">
      <h2 class="font-display font-bold text-sm text-emerald-900 border-b border-line pb-1">การใช้งานสำหรับครูทั่วไป (2 แท็บ)</h2>
      <ul class="list-disc pl-4 space-y-1.5">
        <li><b>ยอดวันนี้:</b> ดูยอดนักเรียนทั้งโรงเรียนประจำวันและคัดลอกสรุปส่ง LINE</li>
        <li><b>เรือนพยาบาล:</b> ติดตามสถานะนักเรียนที่เข้ารับบริการเรือนพยาบาลวันนี้แบบโหมดดูอย่างเดียว พร้อมค้นหา คัดลอก และบันทึกภาพได้</li>
      </ul>
    </section>
  `
};

const ROLE_SUBTITLES = {
  dorm: 'คู่มือปฏิบัติงานประจำวัน 3 ช่วงเวลา · ยา · ไข้ · ค่าขนม · แจ้งซ่อม · ภาพส่ง LINE',
  nurse: 'คู่มือคัดกรอง · เรือนพยาบาล · เฝ้าระวังโรค · ประวัติ · สถิติ SAR',
  duty: 'คู่มือรับส่ง 6 หอนอน · ป้อมยามไป-กลับ · คัดลอกสรุปสาย/ยังไม่มา',
  sport: 'คู่มือบันทึกกิจกรรมกีฬาปรับพฤติกรรมช่วงเย็นและส่งกลับหอนอน',
  homeroom: 'คู่มือห้องเรียน · ยาและพยาบาล · รับกลับก่อนเวลา',
  exec: 'คู่มือติดตามภาพรวมทั้งโรงเรียน · แจ้งซ่อม 6 หอ · สถิติสุขภาพ · สรุปเดือน A4',
  clerk: 'คู่มือพิมพ์แบบสรุปเช็คชื่อรายเดือน A4 แนวนอน และส่งออกไฟล์ Excel',
  general: 'คู่มือตรวจสอบยอดนักเรียนประจำวันและสถานะเรือนพยาบาล'
};

export function buildRoleManualHTML(roleId, cfg, adminManualHtmlFn = null) {
  if (roleId === 'admin' && typeof adminManualHtmlFn === 'function') {
    return adminManualHtmlFn();
  }
  const rm = getRoleMeta(roleId);
  const bodyFn = ROLE_SECTIONS[roleId] || ROLE_SECTIONS.general;
  return `
    <div class="space-y-3.5 text-xs text-ink leading-relaxed">
      ${wrapManualHeader(roleId, `คู่มือการใช้งาน: ${rm.label}`, ROLE_SUBTITLES[roleId] || 'คู่มือการใช้งานระบบ', cfg)}
      ${bodyFn()}
      ${COMMON_TIPS_HTML}
    </div>
  `;
}