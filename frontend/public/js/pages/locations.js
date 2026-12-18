import { api } from '../api.js';
import * as ui from '../ui.js';

export async function renderLocations(view, ctx) {
  document.title = 'ล็อกและชั้น | ระบบห้องสมุด';
  view.innerHTML = `
    <div class="page-head">
      <div>
        <h1>ล็อกและชั้นของหนังสือ</h1>
        <p>จัดการตำแหน่งจัดเก็บหนังสือสำหรับค้นหาง่าย</p>
      </div>
    </div>
    <div class="card">
      <div class="toolbar">
        <div class="search-field">
          <label class="sr-only" for="loc-q">ค้นหาล็อกและชั้น</label>
          <input id="loc-q" type="search" placeholder="ค้นหาล็อก ชั้น หรือหมายเหตุ..." maxlength="100" autocomplete="off">
        </div>
        <button type="button" class="btn btn-primary" id="loc-add">+ เพิ่มตำแหน่ง</button>
        <button type="button" class="btn btn-danger" id="loc-bulk" disabled>ลบที่เลือก (0)</button>
      </div>
      <div id="loc-list">${ui.loadingHtml()}</div>
    </div>`;

  const listEl = view.querySelector('#loc-list');
  const qInput = view.querySelector('#loc-q');
  const bulkBtn = view.querySelector('#loc-bulk');
  const state = { q: '', page: 1 };

  function updateBulk() {
    const n = listEl.querySelectorAll('tbody input[type="checkbox"]:checked').length;
    bulkBtn.textContent = `ลบที่เลือก (${n})`;
    bulkBtn.disabled = n === 0;
  }

  function openForm(item = null) {
    ui.openModal({
      title: item ? 'แก้ไขตำแหน่ง' : 'เพิ่มตำแหน่งใหม่',
      body: `
        <form id="loc-form" novalidate>
          <div class="field">
            <label for="lf-lock">ชื่อล็อก</label>
            <input id="lf-lock" type="text" maxlength="50" required value="${item ? ui.esc(item.lockName) : ''}">
          </div>
          <div class="field">
            <label for="lf-shelf">ชื่อชั้น</label>
            <input id="lf-shelf" type="text" maxlength="50" required value="${item ? ui.esc(item.shelfName) : ''}">
          </div>
          <div class="field">
            <label for="lf-note">หมายเหตุ (ไม่บังคับ)</label>
            <input id="lf-note" type="text" maxlength="150" value="${item?.note ? ui.esc(item.note) : ''}">
          </div>
        </form>`,
      footer: `
        <button type="button" class="btn btn-ghost" data-cancel>ยกเลิก</button>
        <button type="submit" form="loc-form" class="btn btn-primary" id="lf-save">บันทึก</button>`,
      onMount: (dlg, close) => {
        dlg.querySelector('[data-cancel]').addEventListener('click', close);
        const form = dlg.querySelector('#loc-form');
        const save = dlg.querySelector('#lf-save');
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const lockName = form.querySelector('#lf-lock').value.trim();
          const shelfName = form.querySelector('#lf-shelf').value.trim();
          const note = form.querySelector('#lf-note').value.trim();
          if (!lockName || !shelfName) {
            await ui.alertWarning('ข้อมูลไม่ครบ', 'กรุณากรอกชื่อล็อกและชื่อชั้น');
            return;
          }
          ui.setBusy(save, true);
          try {
            if (item) await api(`/locations/${item.id}`, { method: 'PUT', body: { lockName, shelfName, note } });
            else await api('/locations', { method: 'POST', body: { lockName, shelfName, note } });
            close();
            await ui.alertSuccess('บันทึกสำเร็จ', item ? 'แก้ไขตำแหน่งเรียบร้อยแล้ว' : 'เพิ่มตำแหน่งเรียบร้อยแล้ว');
            load();
          } catch (err) {
            await ui.alertError('บันทึกไม่สำเร็จ', err.message);
          } finally {
            ui.setBusy(save, false);
          }
        });
      }
    });
  }

  async function load() {
    listEl.innerHTML = ui.loadingHtml();
    try {
      const params = new URLSearchParams();
      if (state.q) params.set('q', state.q);
      params.set('page', String(state.page));
      const data = await api('/locations?' + params.toString());
      if (data.items.length === 0) {
        listEl.innerHTML = ui.emptyHtml(state.q ? 'ไม่พบตำแหน่งที่ค้นหา' : 'ยังไม่มีตำแหน่งในระบบ');
        updateBulk();
        return;
      }
      listEl.innerHTML = `
        <div class="table-wrap">
          <table class="data-table responsive">
            <thead>
              <tr>
                <th class="col-check"><input type="checkbox" id="loc-check-all" aria-label="เลือกทั้งหมดในหน้านี้"></th>
                <th>ล็อก</th><th>ชั้น</th><th>หมายเหตุ</th><th>จำนวนเล่ม</th><th>จัดการ</th>
              </tr>
            </thead>
            <tbody>
              ${data.items.map((r) => `
                <tr>
                  <td class="col-check"><input type="checkbox" data-id="${r.id}" aria-label="เลือกล็อก ${ui.esc(r.lockName)} ชั้น ${ui.esc(r.shelfName)}"></td>
                  <td data-label="ล็อก"><span class="cell-main">${ui.esc(r.lockName)}</span></td>
                  <td data-label="ชั้น">${ui.esc(r.shelfName)}</td>
                  <td data-label="หมายเหตุ">${r.note ? ui.esc(r.note) : '-'}</td>
                  <td data-label="จำนวนเล่ม">${r.copy_count}</td>
                  <td data-label="จัดการ" class="actions">
                    <button type="button" class="btn btn-secondary btn-sm" data-edit="${r.id}">แก้ไข</button>
                    <button type="button" class="btn btn-danger btn-sm" data-del="${r.id}">ลบ</button>
                  </td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
        ${ui.paginationHtml(data.page, data.totalPages, data.total)}`;
      ui.bindPagination(listEl, data, (p) => { state.page = p; load(); });
      const checkAll = listEl.querySelector('#loc-check-all');
      checkAll.addEventListener('change', () => {
        listEl.querySelectorAll('tbody input[type="checkbox"]').forEach((cb) => { cb.checked = checkAll.checked; });
        updateBulk();
      });
      listEl.querySelectorAll('tbody input[type="checkbox"]').forEach((cb) => cb.addEventListener('change', updateBulk));
      const byId = new Map(data.items.map((r) => [r.id, r]));
      listEl.querySelectorAll('[data-edit]').forEach((btn) => btn.addEventListener('click', () => openForm(byId.get(Number(btn.dataset.edit)))));
      listEl.querySelectorAll('[data-del]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const item = byId.get(Number(btn.dataset.del));
          const ok = await ui.confirmDialog({
            title: 'ยืนยันการลบตำแหน่ง',
            html: `ต้องการลบ <b>ล็อก ${ui.esc(item.lockName)} ชั้น ${ui.esc(item.shelfName)}</b> หรือไม่?`,
            confirmText: 'ลบตำแหน่ง', danger: true
          });
          if (!ok) return;
          try {
            await api(`/locations/${item.id}`, { method: 'DELETE' });
            await ui.alertSuccess('ลบสำเร็จ', 'ลบตำแหน่งเรียบร้อยแล้ว');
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

  const onSearch = ui.debounce(() => { state.q = qInput.value.trim(); state.page = 1; load(); }, 300);
  qInput.addEventListener('input', onSearch);
  view.querySelector('#loc-add').addEventListener('click', () => openForm(null));
  bulkBtn.addEventListener('click', async () => {
    const ids = [...listEl.querySelectorAll('tbody input[type="checkbox"]:checked')].map((cb) => Number(cb.dataset.id));
    if (ids.length === 0) return;
    const ok = await ui.confirmDialog({
      title: 'ยืนยันการลบหลายรายการ',
      html: `คุณเลือก <b>${ids.length}</b> รายการ ต้องการลบทั้งหมดนี้หรือไม่?`,
      confirmText: `ลบ ${ids.length} รายการ`, danger: true
    });
    if (!ok) return;
    try {
      await api('/locations/bulk-delete', { method: 'POST', body: { ids } });
      await ui.alertSuccess('ลบสำเร็จ', `ลบตำแหน่ง ${ids.length} รายการเรียบร้อยแล้ว`);
      load();
    } catch (err) {
      await ui.alertError('ลบไม่สำเร็จ', err.message);
    }
  });

  await load();
  return () => onSearch.cancel();
}
