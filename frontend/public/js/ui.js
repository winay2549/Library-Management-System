export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const ROLE_LABELS = {
  admin: 'แอดมิน',
  librarian: 'บรรณารักษ์',
  student: 'นักเรียน/นักศึกษา'
};

export function roleLabel(role) {
  return ROLE_LABELS[role] || role;
}

const STATUS_LABELS = {
  available: 'ว่าง',
  returned: 'คืนแล้ว',
  borrowed: 'ถูกยืม',
  overdue: 'เกินกำหนด',
  reserved: 'จองไว้'
};

export function statusBadge(status) {
  const label = STATUS_LABELS[status] || status;
  return `<span class="badge badge-${esc(status)}">${esc(label)}</span>`;
}

export function fmtDateTime(sql) {
  if (!sql) return '-';
  const s = String(sql);
  // stored as YYYY-MM-DD HH:mm:ss in Asia/Bangkok
  if (s.length >= 16) return `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)} ${s.slice(11, 16)}`;
  return s;
}

export function fmtDate(sql) {
  if (!sql) return '-';
  const s = String(sql);
  if (s.length >= 10) return `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
  return s;
}

const SWAL_BASE = {
  buttonsStyling: false,
  customClass: {
    confirmButton: 'swal-confirm-primary',
    cancelButton: 'swal-cancel',
    denyButton: 'swal-cancel'
  }
};

export async function alertSuccess(title, text = '') {
  return Swal.fire({
    ...SWAL_BASE,
    icon: 'success',
    title,
    text,
    confirmButtonText: 'ตกลง'
  });
}

export async function alertError(title, text = '') {
  return Swal.fire({
    ...SWAL_BASE,
    icon: 'error',
    title,
    text,
    confirmButtonText: 'ตกลง'
  });
}

export async function alertWarning(title, text = '') {
  return Swal.fire({
    ...SWAL_BASE,
    icon: 'warning',
    title,
    text,
    confirmButtonText: 'ตกลง'
  });
}

export async function confirmDialog({ title, html, text = '', confirmText = 'ยืนยัน', danger = false }) {
  const result = await Swal.fire({
    ...SWAL_BASE,
    icon: danger ? 'warning' : 'question',
    title,
    html: html || undefined,
    text: html ? undefined : text,
    showCancelButton: true,
    confirmButtonText: confirmText,
    cancelButtonText: 'ยกเลิก',
    reverseButtons: true,
    customClass: {
      confirmButton: danger ? 'swal-confirm-danger' : 'swal-confirm-primary',
      cancelButton: 'swal-cancel'
    }
  });
  return result.isConfirmed;
}

// Temporary password dialog: copies only when the user presses confirm.
// If clipboard fails, shows a message and lets the user copy from the same box.
export async function showTempCode(code, { title = 'รหัสผ่านชั่วคราว', note = 'ใช้เข้าสู่ระบบได้ครั้งเดียวและมีวันหมดอายุ ระบบจะบังคับให้ตั้งรหัสผ่านใหม่ทันทีหลังเข้าสู่ระบบ' } = {}) {
  let value = code;
  try {
    await Swal.fire({
      icon: 'success',
      title,
      html: `
        <p style="margin:0 0 12px">${esc(note)}</p>
        <input id="lms-temp-code" class="swal2-input code-display" readonly value="${esc(value)}" aria-label="รหัสผ่านชั่วคราว">
        <p style="margin:10px 0 0;font-size:12.5px;color:#475569">กด “ตกลงและคัดลอก” เพื่อคัดลอกรหัสผ่านชั่วคราวอัตโนมัติ หากคัดลอกไม่สำเร็จให้คัดลอกจากช่องด้านบนด้วยตนเอง</p>
      `,
      confirmButtonText: 'ตกลงและคัดลอก',
      cancelButtonText: 'ปิด',
      showCancelButton: true,
      allowOutsideClick: false,
      customClass: {
        confirmButton: 'swal-confirm-primary',
        cancelButton: 'swal-cancel',
        popup: 'swal-wide'
      },
      didOpen: () => {
        const inp = document.getElementById('lms-temp-code');
        if (inp) {
          inp.addEventListener('click', () => {
            inp.focus();
            inp.select();
            Swal.resetValidationMessage();
          });
          inp.focus();
          inp.select();
        }
      },
      preConfirm: async () => {
        try {
          if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
            throw new Error('clipboard unavailable');
          }
          await navigator.clipboard.writeText(value);
          return true;
        } catch {
          Swal.showValidationMessage('คัดลอกอัตโนมัติไม่สำเร็จ กรุณาคัดลอกรหัสผ่านชั่วคราวจากช่องด้านบนด้วยตนเอง');
          const inp = document.getElementById('lms-temp-code');
          if (inp) { inp.focus(); inp.select(); }
          return false;
        }
      }
    });
  } finally {
    value = null;
  }
}

export function openModal({ title, body, footer = '', onMount }) {
  const dlg = document.createElement('dialog');
  dlg.className = 'modal';
  dlg.setAttribute('aria-label', title);
  dlg.innerHTML = `
    <div class="modal-head">
      <h2>${esc(title)}</h2>
      <button type="button" class="btn btn-ghost btn-sm" data-close aria-label="ปิดหน้าต่าง">✕</button>
    </div>
    <div class="modal-body">${body}</div>
    ${footer ? `<div class="modal-foot">${footer}</div>` : ''}
  `;
  document.body.appendChild(dlg);
  const close = () => { if (dlg.open) dlg.close(); };
  dlg.addEventListener('close', () => dlg.remove());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  dlg.querySelector('[data-close]')?.addEventListener('click', close);
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dlg.showModal();
  if (onMount) onMount(dlg, close);
  return { dialog: dlg, close };
}

export function debounce(fn, ms = 300) {
  let timer = null;
  const wrapped = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
  wrapped.cancel = () => clearTimeout(timer);
  return wrapped;
}

export function paginationHtml(page, totalPages, total) {
  const from = total === 0 ? 0 : (page - 1) * 10 + 1;
  const to = Math.min(total, page * 10);
  return `
    <div class="pagination">
      <span>แสดง ${from}–${to} จากทั้งหมด ${total} รายการ</span>
      <div class="pages">
        <button type="button" class="btn btn-ghost btn-sm" data-page="prev" ${page <= 1 ? 'disabled' : ''}>ก่อนหน้า</button>
        <span>หน้า ${page} / ${Math.max(1, totalPages)}</span>
        <button type="button" class="btn btn-ghost btn-sm" data-page="next" ${page >= totalPages ? 'disabled' : ''}>ถัดไป</button>
      </div>
    </div>`;
}

export function bindPagination(container, data, onPage) {
  container.querySelectorAll('[data-page]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.page === 'prev' ? data.page - 1 : data.page + 1;
      if (target >= 1 && target <= data.totalPages) onPage(target);
    });
  });
}

export function loadingHtml(text = 'กำลังโหลดข้อมูล...') {
  return `<div class="loading-state" role="status"><div class="spinner" aria-hidden="true"></div><p>${esc(text)}</p></div>`;
}

export function emptyHtml(text = 'ไม่พบข้อมูล') {
  return `<div class="empty-state"><span class="emoji" aria-hidden="true">📭</span><p>${esc(text)}</p></div>`;
}

export function setBusy(btn, busy, busyText = 'กำลังบันทึก...') {
  if (!btn) return;
  if (busy) {
    btn.dataset.label = btn.textContent;
    btn.textContent = busyText;
    btn.disabled = true;
  } else {
    if (btn.dataset.label) btn.textContent = btn.dataset.label;
    btn.disabled = false;
  }
}

export { SWAL_BASE };
