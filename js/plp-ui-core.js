/* ==========================================================================
   PLP Care UI Core & Guardrails (v4.9.14)
   ========================================================================== */
(function (global) {
  'use strict';

  const TH_MONTHS_FULL = [
    'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
    'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
  ];
  const TH_MONTHS_SHORT = [
    'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
    'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'
  ];

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* ------------------------------------------------------------------------
     1. Default Config Patch (ล็อกข้ามเที่ยงคืน + เวลาตัดรอบมาตรฐาน)
     ------------------------------------------------------------------------ */
  if (global.DEFAULT_CONFIG) {
    global.DEFAULT_CONFIG.morningCutoffTime = global.DEFAULT_CONFIG.morningCutoffTime || '08:00';
    global.DEFAULT_CONFIG.eveningCutoffTime = global.DEFAULT_CONFIG.eveningCutoffTime || '20:00';
    global.DEFAULT_CONFIG.lockAfterMidnight = true;
  }

  /* ------------------------------------------------------------------------
     2. Student Name Rule (Consistency ทั้งแอป)
        mode: 'card' (HTML) | 'dropdown' (Text) | 'line' (Text)
     ------------------------------------------------------------------------ */
  function formatStudentName(student, mode = 'card') {
    if (!student) return '';
    const nick = (student.nickname || student.nick || '').trim();
    const full = (student.fullName || student.name || '').trim();
    const room = (student.classroom || student.room || '').trim();

    if (mode === 'dropdown') {
      const base = nick && full ? `${nick} · ${full}` : (nick || full);
      return room ? `${base} (${room})` : base;
    }
    if (mode === 'line') {
      const base = full && nick ? `${full} (${nick})` : (full || nick);
      return room ? `${base} ห้อง ${room}` : base;
    }
    // default 'card' / 'list' (HTML)
    const primary = escapeHtml(nick || full);
    const subParts = [];
    if (nick && full) subParts.push(escapeHtml(full));
    if (room) subParts.push(escapeHtml(room));
    const subHtml = subParts.length
      ? `<span class="text-xs font-normal text-slate-500 ml-1.5">${subParts.join(' · ')}</span>`
      : '';
    return `<span class="font-bold text-[#203A3C]">${primary}</span>${subHtml}`;
  }

  /* ------------------------------------------------------------------------
     3. Thai Buddhist Date Formatter (ว/ด/ป พ.ศ.)
     ------------------------------------------------------------------------ */
  function formatThaiDate(isoStr, style = 'slash') {
    if (!isoStr || !/^\d{4}-\d{2}-\d{2}$/.test(isoStr)) return isoStr || '-';
    const [y, m, d] = isoStr.split('-').map(Number);
    const beYear = y + 543;
    if (style === 'short') return `${d} ${TH_MONTHS_SHORT[m - 1]} ${beYear}`;
    if (style === 'full')  return `${d} ${TH_MONTHS_FULL[m - 1]} ${beYear}`;
    const dd = String(d).padStart(2, '0');
    const mm = String(m).padStart(2, '0');
    return `${dd}/${mm}/${beYear}`;
  }

  /* ------------------------------------------------------------------------
     4. Bottom Sheet + Auto-Dirty Guard + Exit Animation
     ------------------------------------------------------------------------ */
  function openSheet({ title = '', bodyHtml = '', footerHtml = '', trackDirty = true, onOpen = null }) {
    let isDirty = false;
    const backdrop = document.createElement('div');
    backdrop.className = 'plp-sheet-backdrop';
    backdrop.innerHTML = `
      <div class="plp-sheet-panel" role="dialog" aria-modal="true">
        <div class="plp-sheet-header">
          <h3 class="plp-t-section text-[#203A3C] m-0">${escapeHtml(title)}</h3>
          <button type="button" class="plp-btn plp-btn-ghost !min-h-0 !p-2 rounded-full" data-plp-close aria-label="ปิด">✕</button>
        </div>
        <div class="plp-sheet-body">${bodyHtml}</div>
        ${footerHtml ? `<div class="plp-sheet-footer">${footerHtml}</div>` : ''}
      </div>
    `;

    const closeNow = () => {
      if (backdrop.classList.contains('is-closing')) return;
      backdrop.classList.add('is-closing');
      setTimeout(() => backdrop.remove(), 160);
    };

    const requestClose = () => {
      if (trackDirty && isDirty) {
        if (!global.confirm('มีข้อมูลที่กรอกค้างไว้และยังไม่ได้บันทึก ต้องการปิดหน้าต่างนี้หรือไม่?')) {
          return;
        }
      }
      closeNow();
    };

    if (trackDirty) {
      backdrop.addEventListener('input', () => { isDirty = true; });
      backdrop.addEventListener('change', () => { isDirty = true; });
    }

    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop || e.target.closest('[data-plp-close]')) {
        requestClose();
      }
    });

    document.body.appendChild(backdrop);
    const api = { el: backdrop, close: closeNow, markClean: () => { isDirty = false; } };
    if (typeof onOpen === 'function') onOpen(api);
    return api;
  }

  /* ------------------------------------------------------------------------
     5. Samsung Health-Style Thai Buddhist Calendar Picker
     ------------------------------------------------------------------------ */
  function openDatePicker({ value = '', min = '', max = '', title = 'เลือกวันที่', onSelect }) {
    const todayIso = new Date().toLocaleDateString('en-CA');
    const selectedIso = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : todayIso;
    let [viewY, viewM] = selectedIso.split('-').map(Number); // viewM: 1-12

    const sheet = openSheet({
      title,
      trackDirty: false,
      bodyHtml: `<div id="plpCalRoot"></div>`
    });

    function renderCal() {
      const root = sheet.el.querySelector('#plpCalRoot');
      const firstDay = new Date(viewY, viewM - 1, 1);
      // เริ่มวันจันทร์ (MON=0 ... SUN=6) ตามแบบ Samsung Health
      const startOffset = (firstDay.getDay() + 6) % 7;
      const daysInMonth = new Date(viewY, viewM, 0).getDate();
      const prevDays = new Date(viewY, viewM - 1, 0).getDate();

      let cells = '';
      for (let i = startOffset - 1; i >= 0; i--) {
        cells += `<button type="button" class="plp-cal-day is-outside tnums">${prevDays - i}</button>`;
      }
      for (let d = 1; d <= daysInMonth; d++) {
        const iso = `${viewY}-${String(viewM).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const isSun = new Date(viewY, viewM - 1, d).getDay() === 0;
        const isDisabled = (min && iso < min) || (max && iso > max);
        const cls = [
          'plp-cal-day tnums',
          isSun ? 'is-sun' : '',
          iso === todayIso ? 'is-today' : '',
          iso === selectedIso ? 'is-selected' : '',
          isDisabled ? 'is-disabled' : ''
        ].filter(Boolean).join(' ');
        cells += `<button type="button" class="${cls}" ${isDisabled ? 'disabled' : ''} data-iso="${iso}">${d}</button>`;
      }

      root.innerHTML = `
        <div class="flex items-center justify-between mb-3 px-1">
          <button type="button" class="plp-btn plp-btn-ghost !min-h-0 !p-2 rounded-full" data-cal-nav="-1">‹</button>
          <div class="plp-t-section tnums text-[#203A3C]">${TH_MONTHS_FULL[viewM - 1]} ${viewY + 543}</div>
          <button type="button" class="plp-btn plp-btn-ghost !min-h-0 !p-2 rounded-full" data-cal-nav="1">›</button>
        </div>
        <div class="plp-cal-grid mb-1">
          <div class="plp-cal-dow">จ.</div><div class="plp-cal-dow">อ.</div>
          <div class="plp-cal-dow">พ.</div><div class="plp-cal-dow">พฤ.</div>
          <div class="plp-cal-dow">ศ.</div><div class="plp-cal-dow">ส.</div>
          <div class="plp-cal-dow is-sun">อา.</div>
        </div>
        <div class="plp-cal-grid">${cells}</div>
        <div class="flex justify-end mt-3">
          <button type="button" class="plp-btn plp-btn-secondary !min-h-[36px] text-xs rounded-full" data-iso="${todayIso}">วันนี้ (${formatThaiDate(todayIso, 'short')})</button>
        </div>
      `;

      root.querySelectorAll('[data-cal-nav]').forEach(btn => {
        btn.onclick = () => {
          viewM += Number(btn.dataset.calNav);
          if (viewM < 1) { viewM = 12; viewY--; }
          if (viewM > 12) { viewM = 1; viewY++; }
          renderCal();
        };
      });
      root.querySelectorAll('[data-iso]').forEach(btn => {
        btn.onclick = () => {
          const picked = btn.dataset.iso;
          if (typeof onSelect === 'function') onSelect(picked, formatThaiDate(picked, 'slash'));
          sheet.close();
        };
      });
    }
    renderCal();
  }

  /* ------------------------------------------------------------------------
     6. Custom Time Picker Popup
     ------------------------------------------------------------------------ */
  function openTimePicker({ value = '', title = 'เลือกเวลา', presets = ['ตอนนี้', '08:00', '17:00', '20:00'], onSelect }) {
    const now = new Date();
    const nowStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    let [hh, mm] = (/^\d{2}:\d{2}$/.test(value) ? value : nowStr).split(':');

    const sheet = openSheet({
      title,
      trackDirty: false,
      bodyHtml: `
        <div class="flex flex-wrap gap-2 mb-4" id="plpTimePresets">
          ${presets.map(p => `<button type="button" class="plp-btn plp-btn-secondary !min-h-[36px] text-xs rounded-full tnums" data-preset="${p}">${p}</button>`).join('')}
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div class="plp-field">
            <label class="plp-label">ชั่วโมง</label>
            <select class="plp-select tnums" id="plpTimeH">
              ${Array.from({ length: 24 }, (_, i) => {
                const v = String(i).padStart(2, '0');
                return `<option value="${v}" ${v === hh ? 'selected' : ''}>${v} น.</option>`;
              }).join('')}
            </select>
          </div>
          <div class="plp-field">
            <label class="plp-label">นาที</label>
            <select class="plp-select tnums" id="plpTimeM">
              ${Array.from({ length: 60 }, (_, i) => {
                const v = String(i).padStart(2, '0');
                return `<option value="${v}" ${v === mm ? 'selected' : ''}>${v} นาที</option>`;
              }).join('')}
            </select>
          </div>
        </div>
      `,
      footerHtml: `
        <button type="button" class="plp-btn plp-btn-secondary flex-1" data-plp-close>ยกเลิก</button>
        <button type="button" class="plp-btn plp-btn-primary flex-1" id="plpTimeConfirm">ยืนยันเวลา</button>
      `
    });

    sheet.el.querySelectorAll('[data-preset]').forEach(btn => {
      btn.onclick = () => {
        const picked = btn.dataset.preset === 'ตอนนี้' ? nowStr : btn.dataset.preset;
        if (typeof onSelect === 'function') onSelect(picked);
        sheet.close();
      };
    });
    sheet.el.querySelector('#plpTimeConfirm').onclick = () => {
      const picked = `${sheet.el.querySelector('#plpTimeH').value}:${sheet.el.querySelector('#plpTimeM').value}`;
      if (typeof onSelect === 'function') onSelect(picked);
      sheet.close();
    };
  }

  /* ------------------------------------------------------------------------
     7. Button Lock & Loading Morph (กันกดส่งซ้ำทุกปุ่ม)
     ------------------------------------------------------------------------ */
  async function withButtonLock(btn, asyncFn, loadingText = 'กำลังบันทึก...') {
    if (!btn || btn.disabled) return;
    const origHtml = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span class="plp-spinner"></span><span>${escapeHtml(loadingText)}</span>`;
    try {
      return await asyncFn();
    } finally {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  }

  /* ------------------------------------------------------------------------
     8. Inline Validation Helper (ตีกรอบแดง + สั่น + เลื่อนจอ + บอกวิธีแก้)
     ------------------------------------------------------------------------ */
  function setFieldError(el, message) {
    if (!el) return;
    el.classList.remove('plp-input-error');
    void el.offsetWidth; // trigger reflow for shake
    el.classList.add('plp-input-error');
    let err = el.parentElement?.querySelector('.plp-error-msg');
    if (!err) {
      err = document.createElement('div');
      err.className = 'plp-error-msg';
      el.insertAdjacentElement('afterend', err);
    }
    err.textContent = message;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.focus({ preventScroll: true });
    el.addEventListener('input', () => clearFieldError(el), { once: true });
  }

  function clearFieldError(el) {
    if (!el) return;
    el.classList.remove('plp-input-error');
    el.parentElement?.querySelector('.plp-error-msg')?.remove();
  }

  /* ------------------------------------------------------------------------
     9. Undo Toast + 6-Second Shrinking Progress Bar
     ------------------------------------------------------------------------ */
  let activeUndoTimer = null;
  function showUndoToast(message, onUndo, durationMs = 6000) {
    document.querySelectorAll('.plp-undo-toast').forEach(el => el.remove());
    if (activeUndoTimer) clearTimeout(activeUndoTimer);

    const toast = document.createElement('div');
    toast.className = 'plp-undo-toast';
    toast.innerHTML = `
      <div class="flex items-center justify-between gap-3 px-4 py-3 text-sm">
        <span>${escapeHtml(message)}</span>
        <button type="button" class="text-emerald-300 font-bold whitespace-nowrap px-2 py-1" id="plpUndoBtn">ย้อนกลับ</button>
      </div>
      <div class="plp-undo-bar" style="animation-duration:${durationMs}ms"></div>
    `;
    document.body.appendChild(toast);

    const dismiss = () => {
      if (activeUndoTimer) clearTimeout(activeUndoTimer);
      toast.remove();
    };
    toast.querySelector('#plpUndoBtn').onclick = () => {
      dismiss();
      if (typeof onUndo === 'function') onUndo();
    };
    activeUndoTimer = setTimeout(dismiss, durationMs);
  }

  global.PLP = Object.assign(global.PLP || {}, {
    formatStudentName,
    formatThaiDate,
    openSheet,
    openDatePicker,
    openTimePicker,
    withButtonLock,
    setFieldError,
    clearFieldError,
    showUndoToast
  });
})(window);