import { api } from '../api.js';
import * as ui from '../ui.js';

export async function renderCirculation(view, ctx) {
  document.title = 'ยืม–คืนหนังสือ | ระบบห้องสมุด';
  view.innerHTML = `
    <div class="page-head">
      <div>
        <h1>ยืม–คืนหนังสือ</h1>
        <p>กรอกรหัสผู้ใช้และรหัสหนังสือเล่ม แล้วเลือกยืมหรือคืน</p>
      </div>
    </div>
    <div class="card" style="max-width:820px">
      <form id="circ-form" novalidate>
        <div class="field">
          <label for="circ-user">รหัสผู้ใช้ (นักเรียน/นักศึกษา)</label>
          <input id="circ-user" type="text" maxlength="32" autocomplete="off" placeholder="เช่น 202612180001" required>
        </div>
        <div class="field">
          <label for="circ-copy">รหัสหนังสือ (รหัสเล่ม)</label>
          <input id="circ-copy" type="text" maxlength="32" autocomplete="off" placeholder="เช่น BK00001" required>
        </div>
        <div class="action-row">
          <button type="submit" class="btn btn-primary" id="btn-borrow">ยืมหนังสือ</button>
          <button type="button" class="btn btn-secondary" id="btn-return">คืนหนังสือ</button>
        </div>
      </form>
      <div id="circ-preview" class="preview-grid"></div>
    </div>`;

  const form = view.querySelector('#circ-form');
  const userInput = view.querySelector('#circ-user');
  const copyInput = view.querySelector('#circ-copy');
  const preview = view.querySelector('#circ-preview');
  const btnBorrow = view.querySelector('#btn-borrow');
  const btnReturn = view.querySelector('#btn-return');
  let seq = 0;
  let controller = null;

  async function refreshPreview() {
    const userCode = userInput.value.trim();
    const copyCode = copyInput.value.trim();
    if (!userCode && !copyCode) {
      preview.innerHTML = '';
      return;
    }
    const mySeq = ++seq;
    if (controller) controller.abort();
    controller = new AbortController();
    try {
      const params = new URLSearchParams();
      if (userCode) params.set('userCode', userCode);
      if (copyCode) params.set('copyCode', copyCode);
      const data = await api('/circulation/lookup?' + params.toString(), { signal: controller.signal });
      if (mySeq !== seq) return;
      let userHtml = '<p style="color:#475569;margin:0">ยังไม่พบข้อมูลผู้ใช้</p>';
      if (data.user) {
        userHtml = data.user.invalid
          ? `<div class="big" style="color:#DC2626">ไม่ใช่บัญชีนักเรียน/นักศึกษา</div><div class="cell-sub">${ui.esc(data.user.name)} (${ui.roleLabel(data.user.role)})</div>`
          : `<div class="big">${ui.esc(data.user.name)}</div><div class="cell-sub">ยืมค้างอยู่ ${data.user.activeLoans} / ${data.maxLoans} เล่ม</div>`;
      }
      let copyHtml = '<p style="color:#475569;margin:0">ยังไม่พบข้อมูลหนังสือ</p>';
      if (data.copy) {
        copyHtml = `<div class="big">${ui.esc(data.copy.title)}</div>
          <div class="cell-sub">รหัส ${ui.esc(data.copy.copyCode)} • ล็อก ${ui.esc(data.copy.location.lockName)} ชั้น ${ui.esc(data.copy.location.shelfName)}</div>
          <div style="margin-top:6px">${ui.statusBadge(data.copy.status === 'available' ? 'available' : 'borrowed')}</div>`;
      }
      let loanHtml = '';
      if (data.activeLoan) {
        loanHtml = `<div class="preview-card" style="grid-column:1/-1;background:#FEF3C7;border-color:#FCD34D">
          <h4>รายการยืมปัจจุบันของเล่มนี้</h4>
          <div>ผู้ยืม: <b>${ui.esc(data.activeLoan.userName)}</b> (${ui.esc(data.activeLoan.userCode)}) • กำหนดคืน ${ui.fmtDate(data.activeLoan.dueAt)}</div>
        </div>`;
      }
      preview.innerHTML = `
        <div class="preview-card"><h4>ผู้ใช้</h4>${userHtml}</div>
        <div class="preview-card"><h4>หนังสือ</h4>${copyHtml}</div>
        ${loanHtml}`;
    } catch (err) {
      if (err?.name === 'AbortError') return;
    }
  }

  const debouncedPreview = ui.debounce(refreshPreview, 350);
  userInput.addEventListener('input', debouncedPreview);
  copyInput.addEventListener('input', debouncedPreview);

  async function submitAction(action) {
    const userCode = userInput.value.trim();
    const copyCode = copyInput.value.trim();
    if (!userCode || !copyCode) {
      await ui.alertWarning('ข้อมูลไม่ครบ', 'กรุณากรอกรหัสผู้ใช้และรหัสหนังสือ');
      return;
    }
    const isBorrow = action === 'borrow';
    const ok = await ui.confirmDialog({
      title: isBorrow ? 'ยืนยันการยืมหนังสือ' : 'ยืนยันการคืนหนังสือ',
      html: `<p style="margin:0 0 6px">รหัสผู้ใช้: <b>${ui.esc(userCode)}</b></p><p style="margin:0">รหัสหนังสือ: <b>${ui.esc(copyCode)}</b></p>`,
      confirmText: isBorrow ? 'ยืมหนังสือ' : 'คืนหนังสือ'
    });
    if (!ok) return;
    const btn = isBorrow ? btnBorrow : btnReturn;
    btnBorrow.disabled = true;
    btnReturn.disabled = true;
    ui.setBusy(btn, true, isBorrow ? 'กำลังบันทึกการยืม...' : 'กำลังบันทึกการคืน...');
    try {
      const data = await api(`/circulation/${isBorrow ? 'borrow' : 'return'}`, { method: 'POST', body: { userCode, copyCode } });
      if (isBorrow) {
        await ui.alertSuccess('ยืมหนังสือสำเร็จ', `${data.copy.title} • ${data.user.name} • กำหนดคืน ${ui.fmtDate(data.dueAt)}`);
      } else {
        const extra = data.overdueDays > 0 ? ` (เลยกำหนด ${data.overdueDays} วัน)` : '';
        await ui.alertSuccess('คืนหนังสือสำเร็จ', `${data.copy.title} • ${data.user.name}${extra}`);
      }
      form.reset();
      preview.innerHTML = '';
    } catch (err) {
      await ui.alertError(isBorrow ? 'ยืมหนังสือไม่สำเร็จ' : 'คืนหนังสือไม่สำเร็จ', err.message);
      refreshPreview();
    } finally {
      btnBorrow.disabled = false;
      btnReturn.disabled = false;
      ui.setBusy(btn, false);
    }
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    submitAction('borrow');
  });
  btnReturn.addEventListener('click', () => submitAction('return'));

  return () => {
    debouncedPreview.cancel();
    if (controller) controller.abort();
  };
}
