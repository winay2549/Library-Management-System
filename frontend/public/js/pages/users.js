import { api } from '../api.js';
import * as ui from '../ui.js';

export async function renderUsers(view, ctx) {
  document.title = 'จัดการผู้ใช้ | ระบบห้องสมุด';
  const isAdmin = ctx.user.role === 'admin';
  const roleTabs = isAdmin
    ? [
        { value: 'admin', label: 'แอดมิน' },
        { value: 'librarian', label: 'บรรณารักษ์' },
        { value: 'student', label: 'นักเรียน/นักศึกษา' }
      ]
    : [{ value: 'student', label: 'นักเรียน/นักศึกษา' }];

  const states = {};
  for (const t of roleTabs) states[t.value] = { q: '', page: 1 };
  const state = { role: roleTabs[0].value };

  view.innerHTML = `
    <div class="page-head">
      <div>
        <h1>จัดการผู้ใช้</h1>
        <p>${isAdmin ? 'จัดการบัญชีแอดมิน บรรณารักษ์ และนักเรียน/นักศึกษา' : 'จัดการบัญชีนักเรียน/นักศึกษา'}</p>
      </div>
    </div>
    <div class="card">
      ${isAdmin ? `<div class="tabs" role="tablist">
        ${roleTabs.map((t) => `<button type="button" class="tab ${t.value === state.role ? 'active' : ''}" role="tab" data-role="${t.value}">${t.label}</button>`).join('')}
      </div>` : ''}
      <div class="toolbar">
        <div class="search-field">
          <label class="sr-only" for="user-q">ค้นหาผู้ใช้</label>
          <input id="user-q" type="search" placeholder="ค้นหาชื่อหรือรหัสผู้ใช้..." maxlength="100" autocomplete="off">
        </div>
        <button type="button" class="btn btn-primary" id="user-add">+ เพิ่มผู้ใช้</button>
        <button type="button" class="btn btn-danger" id="user-bulk" disabled>ลบที่เลือก (0)</button>
      </div>
      <div id="user-list">${ui.loadingHtml()}</div>
    </div>`;

  const listEl = view.querySelector('#user-list');
  const qInput = view.querySelector('#user-q');
  const bulkBtn = view.querySelector('#user-bulk');

  function updateBulk() {
    const n = listEl.querySelectorAll('tbody input[type="checkbox"]:checked').length;
    bulkBtn.textContent = `ลบที่เลือก (${n})`;
    bulkBtn.disabled = n === 0;
  }

  function openAddForm() {
    const allowedRoles = isAdmin ? ['admin', 'librarian', 'student'] : ['student'];
    ui.openModal({
      title: 'เพิ่มผู้ใช้',
      body: `
        <form id="user-form" novalidate>
          <div class="field">
            <label for="uf-name">ชื่อ–นามสกุล</label>
            <input id="uf-name" type="text" maxlength="100" required>
          </div>
          <div class="field">
            <label for="uf-role">บทบาท</label>
            <select id="uf-role">
              ${allowedRoles.map((r) => `<option value="${r}">${ui.roleLabel(r)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label id="uf-code-label" for="uf-code">รหัสผู้ใช้</label>
            <input id="uf-code" type="text" maxlength="32" autocomplete="off">
            <div class="hint" id="uf-code-hint"></div>
          </div>
          <div class="field">
            <label for="uf-email">อีเมล (ไม่บังคับ)</label>
            <input id="uf-email" type="email" maxlength="190">
          </div>
          <div class="field">
            <label for="uf-phone">เบอร์โทรศัพท์ (ไม่บังคับ)</label>
            <input id="uf-phone" type="tel" maxlength="30">
          </div>
          <div class="field">
            <label for="uf-pass">รหัสผ่านเริ่มต้น (ไม่บังคับ)</label>
            <input id="uf-pass" type="password" maxlength="72" autocomplete="new-password">
            <div class="hint">หากเว้นว่าง ระบบจะสร้างรหัสชั่วคราวใช้ครั้งเดียวให้</div>
          </div>
        </form>`,
      footer: `
        <button type="button" class="btn btn-ghost" data-cancel>ยกเลิก</button>
        <button type="submit" form="user-form" class="btn btn-primary" id="uf-save">บันทึก</button>`,
      onMount: (dlg, close) => {
        // fix hint text styling (static, no user input)
        const hint = dlg.querySelector('#uf-pass')?.parentElement.querySelector('.hint');
        if (hint) hint.textContent = 'หากเว้นว่าง ระบบจะสร้างรหัสชั่วคราวใช้ครั้งเดียวให้';
        const roleSel = dlg.querySelector('#uf-role');
        const codeLabel = dlg.querySelector('#uf-code-label');
        const codeHint = dlg.querySelector('#uf-code-hint');
        function syncRole() {
          if (roleSel.value === 'student') {
            codeLabel.textContent = 'รหัสผู้ใช้ (ไม่บังคับ)';
            codeHint.textContent = 'เว้นว่างเพื่อออกรหัสสมาชิกอัตโนมัติ รูปแบบ ปีเดือนวัน + ลำดับ 4 หลัก';
          } else {
            codeLabel.textContent = 'ชื่อผู้ใช้ (สำหรับเข้าสู่ระบบ)';
            codeHint.textContent = 'ใช้ a-z, A-Z, 0-9, จุด, ขีดกลาง หรือขีดล่าง 3–32 ตัว';
          }
        }
        roleSel.addEventListener('change', syncRole);
        syncRole();
        dlg.querySelector('[data-cancel]').addEventListener('click', close);
        const form = dlg.querySelector('#user-form');
        const save = dlg.querySelector('#uf-save');
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const body = {
            name: form.querySelector('#uf-name').value.trim(),
            role: roleSel.value,
            code: form.querySelector('#uf-code').value.trim() || undefined,
            email: form.querySelector('#uf-email').value.trim() || undefined,
            phone: form.querySelector('#uf-phone').value.trim() || undefined
          };
          const password = form.querySelector('#uf-pass').value;
          if (password) body.password = password;
          if (!body.name) {
            await ui.alertWarning('ข้อมูลไม่ครบ', 'กรุณากรอกชื่อ–นามสกุล');
            return;
          }
          if (body.role !== 'student' && !body.code) {
            await ui.alertWarning('ข้อมูลไม่ครบ', 'กรุณากรอกชื่อผู้ใช้สำหรับเจ้าหน้าที่');
            return;
          }
          ui.setBusy(save, true);
          try {
            const res = await api('/users', { method: 'POST', body });
            close();
            if (res.tempPassword) {
              await ui.showTempCode(res.tempPassword, {
                title: 'สร้างบัญชีและรหัสผ่านชั่วคราวสำเร็จ',
                note: `รหัสผู้ใช้ ${res.code} — ใช้รหัสผ่านชั่วคราวนี้เข้าสู่ระบบได้ครั้งเดียว (หมดอายุ ${ui.fmtDateTime(res.expiresAt)}) และระบบจะบังคับให้ตั้งรหัสผ่านใหม่ทันที`
              });
            } else {
              await ui.alertSuccess('เพิ่มผู้ใช้สำเร็จ', `สร้างบัญชี ${res.code} เรียบร้อยแล้ว`);
            }
            load();
          } catch (err) {
            await ui.alertError('เพิ่มผู้ใช้ไม่สำเร็จ', err.message);
          } finally {
            ui.setBusy(save, false);
          }
        });
      }
    });
  }

  async function load() {
    listEl.innerHTML = ui.loadingHtml();
    const st = states[state.role];
    try {
      const params = new URLSearchParams();
      params.set('role', state.role);
      if (st.q) params.set('q', st.q);
      params.set('page', String(st.page));
      const data = await api('/users?' + params.toString());
      if (data.items.length === 0) {
        listEl.innerHTML = ui.emptyHtml(st.q ? 'ไม่พบผู้ใช้ที่ค้นหา' : 'ยังไม่มีผู้ใช้ในบทบาทนี้');
        updateBulk();
        return;
      }
      const showContact = isAdmin;
      listEl.innerHTML = `
        <div class="table-wrap">
          <table class="data-table responsive">
            <thead>
              <tr>
                <th class="col-check"><input type="checkbox" id="user-check-all" aria-label="เลือกทั้งหมดในหน้านี้"></th>
                <th>ชื่อ–นามสกุล</th>
                <th>รหัสผู้ใช้</th>
                <th>บทบาท</th>
                ${showContact ? '<th>ช่องทางติดต่อ</th>' : ''}
                <th>สถานะบัญชี</th>
                <th>จัดการ</th>
              </tr>
            </thead>
            <tbody>
              ${data.items.map((r) => `
                <tr>
                  <td class="col-check"><input type="checkbox" data-id="${r.id}" aria-label="เลือก ${ui.esc(r.name)}"></td>
                  <td data-label="ชื่อ–นามสกุล"><span class="cell-main">${ui.esc(r.name)}</span></td>
                  <td data-label="รหัสผู้ใช้"><span style="font-family:ui-monospace,Consolas,monospace">${ui.esc(r.code)}</span></td>
                  <td data-label="บทบาท"><span class="badge badge-neutral">${ui.roleLabel(r.role)}</span></td>
                  ${showContact ? `<td data-label="ช่องทางติดต่อ">${r.phone ? ui.esc(r.phone) : '-'}${r.email ? `<div class="cell-sub">${ui.esc(r.email)}</div>` : ''}</td>` : ''}
                  <td data-label="สถานะบัญชี">${Number(r.must_change_password) === 1 ? '<span class="badge badge-borrowed">รอตั้งรหัสผ่าน</span>' : '<span class="badge badge-available">ใช้งานได้</span>'}</td>
                  <td data-label="จัดการ" class="actions">
                    <button type="button" class="btn btn-secondary btn-sm" data-reset="${r.id}">รีเซ็ตรหัส</button>
                    <button type="button" class="btn btn-danger btn-sm" data-del="${r.id}">ลบ</button>
                  </td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
        ${ui.paginationHtml(data.page, data.totalPages, data.total)}`;
      ui.bindPagination(listEl, data, (p) => { st.page = p; load(); });
      const checkAll = listEl.querySelector('#user-check-all');
      checkAll.addEventListener('change', () => {
        listEl.querySelectorAll('tbody input[type="checkbox"]').forEach((cb) => { cb.checked = checkAll.checked; });
        updateBulk();
      });
      listEl.querySelectorAll('tbody input[type="checkbox"]').forEach((cb) => cb.addEventListener('change', updateBulk));
      const byId = new Map(data.items.map((r) => [r.id, r]));
      listEl.querySelectorAll('[data-reset]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const user = byId.get(Number(btn.dataset.reset));
          const ok = await ui.confirmDialog({
            title: 'ยืนยันการรีเซ็ตรหัสผ่าน',
            html: `ต้องการสร้างรหัสชั่วคราวใหม่ให้ <b>${ui.esc(user.name)}</b> (${ui.esc(user.code)}) หรือไม่?<br><span style="font-size:13px;color:#475569">รหัสเดิมจะใช้ไม่ได้ทันทีและเซสชันเดิมจะถูกออกจากระบบ</span>`,
            confirmText: 'รีเซ็ตรหัส'
          });
          if (!ok) return;
          ui.setBusy(btn, true, 'กำลังรีเซ็ต...');
          try {
            const res = await api(`/users/${user.id}/reset-password`, { method: 'POST' });
            btn.disabled = false;
            await ui.showTempCode(res.tempPassword, {
              title: 'รหัสผ่านชั่วคราวใหม่',
              note: `สำหรับ ${user.name} (${user.code}) — ใช้เข้าสู่ระบบได้ครั้งเดียว (หมดอายุ ${ui.fmtDateTime(res.expiresAt)}) และระบบจะบังคับให้ตั้งรหัสผ่านใหม่ทันที`
            });
            load();
          } catch (err) {
            await ui.alertError('รีเซ็ตไม่สำเร็จ', err.message);
          } finally {
            ui.setBusy(btn, false);
          }
        });
      });
      listEl.querySelectorAll('[data-del]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const user = byId.get(Number(btn.dataset.del));
          const ok = await ui.confirmDialog({
            title: 'ยืนยันการลบผู้ใช้',
            html: `ต้องการลบบัญชี <b>${ui.esc(user.name)}</b> (${ui.esc(user.code)}) หรือไม่?`,
            confirmText: 'ลบผู้ใช้', danger: true
          });
          if (!ok) return;
          try {
            await api(`/users/${user.id}`, { method: 'DELETE' });
            await ui.alertSuccess('ลบสำเร็จ', 'ลบบัญชีผู้ใช้เรียบร้อยแล้ว');
            load();
          } catch (err) {
            await ui.alertError('ลบไม่สำเร็จ', err.message);
          }
        });
      });
      updateBulk();
    } catch (err) {
      listEl.innerHTML = ui.emptyHtml('ไม่สามารถโหลดข้อมูลได้');
      await ui.alertError('โหลดข้อมูลไม่สำเร็จ', err.message);
    }
  }

  const onSearch = ui.debounce(() => {
    states[state.role].q = qInput.value.trim();
    states[state.role].page = 1;
    load();
  }, 300);
  qInput.addEventListener('input', onSearch);

  if (isAdmin) {
    view.querySelectorAll('[data-role]').forEach((tab) => {
      tab.addEventListener('click', () => {
        state.role = tab.dataset.role;
        view.querySelectorAll('[data-role]').forEach((t) => t.classList.toggle('active', t === tab));
        qInput.value = states[state.role].q;
        load();
      });
    });
  }

  view.querySelector('#user-add').addEventListener('click', openAddForm);
  bulkBtn.addEventListener('click', async () => {
    const ids = [...listEl.querySelectorAll('tbody input[type="checkbox"]:checked')].map((cb) => Number(cb.dataset.id));
    if (ids.length === 0) return;
    const ok = await ui.confirmDialog({
      title: 'ยืนยันการลบหลายบัญชี',
      html: `คุณเลือก <b>${ids.length}</b> บัญชี ต้องการลบทั้งหมดนี้หรือไม่?`,
      confirmText: `ลบ ${ids.length} บัญชี`, danger: true
    });
    if (!ok) return;
    try {
      const res = await api('/users/bulk-delete', { method: 'POST', body: { ids } });
      await ui.alertSuccess('ลบสำเร็จ', `ลบบัญชีผู้ใช้ ${res.deleted} รายการเรียบร้อยแล้ว`);
      load();
    } catch (err) {
      await ui.alertError('ลบไม่สำเร็จ', err.message);
    }
  });

  await load();
  return () => onSearch.cancel();
}
