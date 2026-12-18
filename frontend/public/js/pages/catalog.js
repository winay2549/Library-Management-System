import { api } from '../api.js';
import * as ui from '../ui.js';

export async function renderCatalog(view, ctx) {
  document.title = 'หมวดหมู่และหนังสือ | ระบบห้องสมุด';
  view.innerHTML = `
    <div class="page-head">
      <div>
        <h1>หมวดหมู่และหนังสือ</h1>
        <p>จัดการหมวดหมู่หลัก (ดิวอี้) หมวดหมู่ย่อย และรายการหนังสือพร้อมเล่มหนังสือ</p>
      </div>
    </div>
    <div class="card">
      <div class="tabs" role="tablist">
        <button type="button" class="tab active" data-tab="main" role="tab">หมวดหมู่หลัก (ดิวอี้)</button>
        <button type="button" class="tab" data-tab="sub" role="tab">หมวดหมู่ย่อย</button>
        <button type="button" class="tab" data-tab="books" role="tab">หนังสือ</button>
      </div>
      <div id="cat-area"></div>
    </div>`;

  const area = view.querySelector('#cat-area');
  const states = {
    main: { q: '', page: 1 },
    sub: { q: '', page: 1 },
    books: { q: '', page: 1 }
  };
  let currentTab = 'main';
  let searchTimer = null;

  async function getMainAll() {
    const res = await api('/categories/main/all');
    return res.items;
  }
  async function getSubAll() {
    const res = await api('/categories/sub/all');
    return res.items;
  }
  async function getLocationsAll() {
    const res = await api('/locations/all');
    return res.items;
  }

  /* ================= Main categories ================= */
  function mainToolbarHtml(st) {
    return `
      <div class="toolbar">
        <div class="search-field">
          <label class="sr-only" for="cat-q">ค้นหาข้อมูล</label>
          <input id="cat-q" type="search" placeholder="ค้นหารหัสหรือชื่อหมวดหมู่..." maxlength="100" value="${ui.esc(st.q)}" autocomplete="off">
        </div>
        <button type="button" class="btn btn-primary" id="main-add">+ เพิ่มหมวดหมู่หลัก</button>
        <button type="button" class="btn btn-danger" id="main-bulk" disabled>ลบที่เลือก (0)</button>
      </div>`;
  }

  function openMainForm(item) {
    ui.openModal({
      title: item ? 'แก้ไขหมวดหมู่หลัก' : 'เพิ่มหมวดหมู่หลัก',
      body: `
        <form id="main-form" novalidate>
          <div class="field">
            <label for="mf-dcode">รหัสดิวอี้ (3 หลัก)</label>
            <input id="mf-dcode" type="text" maxlength="3" inputmode="numeric" placeholder="เช่น 000" value="${item ? ui.esc(item.dcode) : ''}" required>
            <div class="hint">ต้องเป็นตัวเลข 3 หลัก และคงศูนย์นำหน้า เช่น 000, 100</div>
          </div>
          <div class="field">
            <label for="mf-name">ชื่อหมวดหมู่หลัก</label>
            <input id="mf-name" type="text" maxlength="150" value="${item ? ui.esc(item.name) : ''}" required>
          </div>
        </form>`,
      footer: `
        <button type="button" class="btn btn-ghost" data-cancel>ยกเลิก</button>
        <button type="submit" form="main-form" class="btn btn-primary" id="mf-save">บันทึก</button>`,
      onMount: (dlg, close) => {
        dlg.querySelector('[data-cancel]').addEventListener('click', close);
        const form = dlg.querySelector('#main-form');
        const save = dlg.querySelector('#mf-save');
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const dcode = form.querySelector('#mf-dcode').value.trim();
          const name = form.querySelector('#mf-name').value.trim();
          if (!/^\d{3}$/.test(dcode)) {
            await ui.alertWarning('รหัสไม่ถูกต้อง', 'รหัสดิวอี้ต้องเป็นตัวเลข 3 หลัก เช่น 000');
            return;
          }
          if (!name) {
            await ui.alertWarning('ข้อมูลไม่ครบ', 'กรุณากรอกชื่อหมวดหมู่หลัก');
            return;
          }
          ui.setBusy(save, true);
          try {
            if (item) await api(`/categories/main/${item.id}`, { method: 'PUT', body: { dcode, name } });
            else await api('/categories/main', { method: 'POST', body: { dcode, name } });
            close();
            await ui.alertSuccess('บันทึกสำเร็จ', item ? 'แก้ไขหมวดหมู่หลักแล้ว' : 'เพิ่มหมวดหมู่หลักแล้ว');
            loadMain();
          } catch (err) {
            await ui.alertError('บันทึกไม่สำเร็จ', err.message);
          } finally {
            ui.setBusy(save, false);
          }
        });
      }
    });
  }

  async function loadMain() {
    const st = states.main;
    area.innerHTML = mainToolbarHtml(st) + ui.loadingHtml();
    bindSearch();
    area.querySelector('#main-add').addEventListener('click', () => openMainForm(null));
    try {
      const params = new URLSearchParams();
      if (st.q) params.set('q', st.q);
      params.set('page', String(st.page));
      const data = await api('/categories/main?' + params.toString());
      const listEl = document.createElement('div');
      if (data.items.length === 0) {
        area.innerHTML = mainToolbarHtml(st) + ui.emptyHtml(st.q ? 'ไม่พบหมวดหมู่ที่ค้นหา' : 'ยังไม่มีหมวดหมู่หลัก');
        bindMainEvents(data, new Map());
        bindSearch();
        return;
      }
      area.innerHTML = mainToolbarHtml(st) + `
        <div class="table-wrap">
          <table class="data-table responsive">
            <thead>
              <tr>
                <th class="col-check"><input type="checkbox" id="check-all" aria-label="เลือกทั้งหมดในหน้านี้"></th>
                <th>รหัสดิวอี้</th><th>ชื่อหมวดหมู่หลัก</th><th>จำนวนหมวดหมู่ย่อย</th><th>จัดการ</th>
              </tr>
            </thead>
            <tbody>
              ${data.items.map((r) => `
                <tr>
                  <td class="col-check"><input type="checkbox" data-id="${r.id}" aria-label="เลือกหมวดหมู่ ${ui.esc(r.dcode)}"></td>
                  <td data-label="รหัสดิวอี้"><span class="cell-main" style="font-family:ui-monospace,Consolas,monospace">${ui.esc(r.dcode)}</span></td>
                  <td data-label="ชื่อหมวดหมู่หลัก">${ui.esc(r.name)}</td>
                  <td data-label="หมวดหมู่ย่อย">${r.sub_count} หมวด</td>
                  <td data-label="จัดการ" class="actions">
                    <button type="button" class="btn btn-secondary btn-sm" data-edit="${r.id}">แก้ไข</button>
                    <button type="button" class="btn btn-danger btn-sm" data-del="${r.id}">ลบ</button>
                  </td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
        ${ui.paginationHtml(data.page, data.totalPages, data.total)}`;
      bindMainEvents(data, new Map(data.items.map((r) => [r.id, r])));
      bindSearch();
    } catch (err) {
      area.innerHTML = mainToolbarHtml(st) + ui.emptyHtml('ไม่สามารถโหลดข้อมูลได้');
      bindSearch();
      await ui.alertError('โหลดข้อมูลไม่สำเร็จ', err.message);
    }
  }

  function bindMainEvents(data, byId) {
    const bulkBtn = area.querySelector('#main-bulk');
    const updateBulk = () => {
      const n = area.querySelectorAll('tbody input[type="checkbox"]:checked').length;
      bulkBtn.textContent = `ลบที่เลือก (${n})`;
      bulkBtn.disabled = n === 0;
    };
    const checkAll = area.querySelector('#check-all');
    if (checkAll) {
      checkAll.addEventListener('change', () => {
        area.querySelectorAll('tbody input[type="checkbox"]').forEach((cb) => { cb.checked = checkAll.checked; });
        updateBulk();
      });
    }
    area.querySelectorAll('tbody input[type="checkbox"]').forEach((cb) => cb.addEventListener('change', updateBulk));
    if (bulkBtn) {
      bulkBtn.addEventListener('click', async () => {
        const ids = [...area.querySelectorAll('tbody input[type="checkbox"]:checked')].map((cb) => Number(cb.dataset.id));
        if (ids.length === 0) return;
        const ok = await ui.confirmDialog({
          title: 'ยืนยันการลบหลายรายการ',
          html: `คุณเลือก <b>${ids.length}</b> รายการ ต้องการลบทั้งหมดนี้หรือไม่?`,
          confirmText: `ลบ ${ids.length} รายการ`, danger: true
        });
        if (!ok) return;
        try {
          await api('/categories/main/bulk-delete', { method: 'POST', body: { ids } });
          await ui.alertSuccess('ลบสำเร็จ', `ลบหมวดหมู่หลัก ${ids.length} รายการแล้ว`);
          loadMain();
        } catch (err) {
          await ui.alertError('ลบไม่สำเร็จ', err.message);
        }
      });
    }
    ui.bindPagination(area, data, (p) => { states.main.page = p; loadMain(); });
    area.querySelectorAll('[data-edit]').forEach((btn) => btn.addEventListener('click', () => openMainForm(byId.get(Number(btn.dataset.edit)))));
    area.querySelectorAll('[data-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const item = byId.get(Number(btn.dataset.del));
        const ok = await ui.confirmDialog({
          title: 'ยืนยันการลบหมวดหมู่หลัก',
          html: `ต้องการลบ <b>${ui.esc(item.dcode)} ${ui.esc(item.name)}</b> หรือไม่?`,
          confirmText: 'ลบหมวดหมู่', danger: true
        });
        if (!ok) return;
        try {
          await api(`/categories/main/${item.id}`, { method: 'DELETE' });
          await ui.alertSuccess('ลบสำเร็จ', 'ลบหมวดหมู่หลักแล้ว');
          loadMain();
        } catch (err) {
          await ui.alertError('ลบไม่สำเร็จ', err.message);
        }
      });
    });
  }

  /* ================= Sub categories ================= */
  function subToolbarHtml(st) {
    return `
      <div class="toolbar">
        <div class="search-field">
          <label class="sr-only" for="cat-q">ค้นหาข้อมูล</label>
          <input id="cat-q" type="search" placeholder="ค้นหาชื่อหมวดหมู่ย่อย..." maxlength="100" value="${ui.esc(st.q)}" autocomplete="off">
        </div>
        <button type="button" class="btn btn-primary" id="sub-add">+ เพิ่มหมวดหมู่ย่อย</button>
        <button type="button" class="btn btn-danger" id="sub-bulk" disabled>ลบที่เลือก (0)</button>
      </div>`;
  }

  async function openSubForm(item) {
    let mains = [];
    try { mains = await getMainAll(); } catch (err) { await ui.alertError('โหลดข้อมูลไม่สำเร็จ', err.message); return; }
    if (mains.length === 0) {
      await ui.alertWarning('ยังไม่มีหมวดหมู่หลัก', 'กรุณาเพิ่มหมวดหมู่หลักก่อนเพิ่มหมวดหมู่ย่อย');
      return;
    }
    ui.openModal({
      title: item ? 'แก้ไขหมวดหมู่ย่อย' : 'เพิ่มหมวดหมู่ย่อย',
      body: `
        <form id="sub-form" novalidate>
          <div class="field">
            <label for="sf-main">หมวดหมู่หลัก</label>
            <select id="sf-main">
              ${mains.map((m) => `<option value="${m.id}" ${item && item.mainId === m.id ? 'selected' : ''}>${ui.esc(m.dcode)} ${ui.esc(m.name)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="sf-name">ชื่อหมวดหมู่ย่อย</label>
            <input id="sf-name" type="text" maxlength="150" value="${item ? ui.esc(item.name) : ''}" required>
          </div>
        </form>`,
      footer: `
        <button type="button" class="btn btn-ghost" data-cancel>ยกเลิก</button>
        <button type="submit" form="sub-form" class="btn btn-primary" id="sf-save">บันทึก</button>`,
      onMount: (dlg, close) => {
        dlg.querySelector('[data-cancel]').addEventListener('click', close);
        const form = dlg.querySelector('#sub-form');
        const save = dlg.querySelector('#sf-save');
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const mainId = Number(form.querySelector('#sf-main').value);
          const name = form.querySelector('#sf-name').value.trim();
          if (!name) {
            await ui.alertWarning('ข้อมูลไม่ครบ', 'กรุณากรอกชื่อหมวดหมู่ย่อย');
            return;
          }
          ui.setBusy(save, true);
          try {
            if (item) await api(`/categories/sub/${item.id}`, { method: 'PUT', body: { mainId, name } });
            else await api('/categories/sub', { method: 'POST', body: { mainId, name } });
            close();
            await ui.alertSuccess('บันทึกสำเร็จ', item ? 'แก้ไขหมวดหมู่ย่อยแล้ว' : 'เพิ่มหมวดหมู่ย่อยแล้ว');
            loadSub();
          } catch (err) {
            await ui.alertError('บันทึกไม่สำเร็จ', err.message);
          } finally {
            ui.setBusy(save, false);
          }
        });
      }
    });
  }

  async function loadSub() {
    const st = states.sub;
    area.innerHTML = subToolbarHtml(st) + ui.loadingHtml();
    bindSearch();
    area.querySelector('#sub-add').addEventListener('click', () => openSubForm(null));
    try {
      const params = new URLSearchParams();
      if (st.q) params.set('q', st.q);
      params.set('page', String(st.page));
      const data = await api('/categories/sub?' + params.toString());
      if (data.items.length === 0) {
        area.innerHTML = subToolbarHtml(st) + ui.emptyHtml(st.q ? 'ไม่พบหมวดหมู่ย่อยที่ค้นหา' : 'ยังไม่มีหมวดหมู่ย่อย');
        bindSearch();
        return;
      }
      area.innerHTML = subToolbarHtml(st) + `
        <div class="table-wrap">
          <table class="data-table responsive">
            <thead>
              <tr>
                <th class="col-check"><input type="checkbox" id="check-all" aria-label="เลือกทั้งหมดในหน้านี้"></th>
                <th>หมวดหมู่หลัก</th><th>ชื่อหมวดหมู่ย่อย</th><th>จำนวนหนังสือ</th><th>จัดการ</th>
              </tr>
            </thead>
            <tbody>
              ${data.items.map((r) => `
                <tr>
                  <td class="col-check"><input type="checkbox" data-id="${r.id}" aria-label="เลือก ${ui.esc(r.name)}"></td>
                  <td data-label="หมวดหมู่หลัก">${ui.esc(r.mainCode)} ${ui.esc(r.mainName)}</td>
                  <td data-label="ชื่อหมวดหมู่ย่อย"><span class="cell-main">${ui.esc(r.name)}</span></td>
                  <td data-label="จำนวนหนังสือ">${r.book_count} ชื่อเรื่อง</td>
                  <td data-label="จัดการ" class="actions">
                    <button type="button" class="btn btn-secondary btn-sm" data-edit="${r.id}">แก้ไข</button>
                    <button type="button" class="btn btn-danger btn-sm" data-del="${r.id}">ลบ</button>
                  </td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
        ${ui.paginationHtml(data.page, data.totalPages, data.total)}`;
      const byId = new Map(data.items.map((r) => [r.id, r]));
      const bulkBtn = area.querySelector('#sub-bulk');
      const updateBulk = () => {
        const n = area.querySelectorAll('tbody input[type="checkbox"]:checked').length;
        bulkBtn.textContent = `ลบที่เลือก (${n})`;
        bulkBtn.disabled = n === 0;
      };
      const checkAll = area.querySelector('#check-all');
      checkAll.addEventListener('change', () => {
        area.querySelectorAll('tbody input[type="checkbox"]').forEach((cb) => { cb.checked = checkAll.checked; });
        updateBulk();
      });
      area.querySelectorAll('tbody input[type="checkbox"]').forEach((cb) => cb.addEventListener('change', updateBulk));
      bulkBtn.addEventListener('click', async () => {
        const ids = [...area.querySelectorAll('tbody input[type="checkbox"]:checked')].map((cb) => Number(cb.dataset.id));
        if (ids.length === 0) return;
        const ok = await ui.confirmDialog({
          title: 'ยืนยันการลบหลายรายการ',
          html: `คุณเลือก <b>${ids.length}</b> รายการ ต้องการลบทั้งหมดนี้หรือไม่?`,
          confirmText: `ลบ ${ids.length} รายการ`, danger: true
        });
        if (!ok) return;
        try {
          await api('/categories/sub/bulk-delete', { method: 'POST', body: { ids } });
          await ui.alertSuccess('ลบสำเร็จ', `ลบหมวดหมู่ย่อย ${ids.length} รายการแล้ว`);
          loadSub();
        } catch (err) {
          await ui.alertError('ลบไม่สำเร็จ', err.message);
        }
      });
      ui.bindPagination(area, data, (p) => { states.sub.page = p; loadSub(); });
      area.querySelectorAll('[data-edit]').forEach((btn) => btn.addEventListener('click', () => openSubForm(byId.get(Number(btn.dataset.edit)))));
      area.querySelectorAll('[data-del]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const item = byId.get(Number(btn.dataset.del));
          const ok = await ui.confirmDialog({
            title: 'ยืนยันการลบหมวดหมู่ย่อย',
            html: `ต้องการลบ <b>${ui.esc(item.name)}</b> (${ui.esc(item.mainCode)}) หรือไม่?`,
            confirmText: 'ลบหมวดหมู่', danger: true
          });
          if (!ok) return;
          try {
            await api(`/categories/sub/${item.id}`, { method: 'DELETE' });
            await ui.alertSuccess('ลบสำเร็จ', 'ลบหมวดหมู่ย่อยแล้ว');
            loadSub();
          } catch (err) {
            await ui.alertError('ลบไม่สำเร็จ', err.message);
          }
        });
      });
      bindSearch();
    } catch (err) {
      area.innerHTML = subToolbarHtml(st) + ui.emptyHtml('ไม่สามารถโหลดข้อมูลได้');
      bindSearch();
      await ui.alertError('โหลดข้อมูลไม่สำเร็จ', err.message);
    }
  }

  /* ================= Books ================= */
  function booksToolbarHtml(st) {
    return `
      <div class="toolbar">
        <div class="search-field">
          <label class="sr-only" for="cat-q">ค้นหาข้อมูล</label>
          <input id="cat-q" type="search" placeholder="ค้นหาชื่อหนังสือ ผู้แต่ง หรือหมวดหมู่..." maxlength="100" value="${ui.esc(st.q)}" autocomplete="off">
        </div>
        <button type="button" class="btn btn-primary" id="book-add">+ เพิ่มหนังสือ</button>
        <button type="button" class="btn btn-danger" id="book-bulk" disabled>ลบที่เลือก (0)</button>
      </div>`;
  }

  function locationOptions(locations, selectedId) {
    return `<option value="">-- เลือกตำแหน่ง --</option>` + locations.map((l) =>
      `<option value="${l.id}" ${Number(selectedId) === l.id ? 'selected' : ''}>ล็อก ${ui.esc(l.lockName)} ชั้น ${ui.esc(l.shelfName)}</option>`
    ).join('');
  }

  function copyRowHtml(locations) {
    return `
      <div class="copy-row">
        <select class="copy-location" aria-label="ตำแหน่งหนังสือ">${locationOptions(locations)}</select>
        <input class="copy-code" type="text" maxlength="32" placeholder="รหัสเล่ม (เว้นว่างเพื่ออัตโนมัติ)" aria-label="รหัสเล่ม">
        <button type="button" class="btn btn-ghost btn-sm copy-remove" aria-label="ลบแถวเล่มนี้">✕</button>
      </div>`;
  }

  async function openBookCreate() {
    let subs = [];
    let locations = [];
    try {
      [subs, locations] = await Promise.all([getSubAll(), getLocationsAll()]);
    } catch (err) {
      await ui.alertError('โหลดข้อมูลไม่สำเร็จ', err.message);
      return;
    }
    if (subs.length === 0) {
      await ui.alertWarning('ยังไม่มีหมวดหมู่ย่อย', 'กรุณาเพิ่มหมวดหมู่หลักและหมวดหมู่ย่อยก่อนเพิ่มหนังสือ');
      return;
    }
    const mains = await getMainAll();
    const grouped = mains.map((m) => {
      const children = subs.filter((s) => s.mainId === m.id);
      if (children.length === 0) return '';
      return `<optgroup label="${ui.esc(m.dcode)} ${ui.esc(m.name)}">${children.map((s) => `<option value="${s.id}">${ui.esc(s.name)}</option>`).join('')}</optgroup>`;
    }).join('');

    ui.openModal({
      title: 'เพิ่มหนังสือ',
      body: `
        <form id="book-form" novalidate>
          <div class="field">
            <label for="bf-title">ชื่อหนังสือ</label>
            <input id="bf-title" type="text" maxlength="200" required>
          </div>
          <div class="field">
            <label for="bf-author">ผู้แต่ง (ไม่บังคับ)</label>
            <input id="bf-author" type="text" maxlength="150">
          </div>
          <div class="field">
            <label for="bf-sub">หมวดหมู่ย่อย</label>
            <select id="bf-sub" required>${grouped}</select>
          </div>
          <div class="field">
            <label>เล่มหนังสือ (ต้องระบุตำแหน่งล็อกและชั้น)</label>
            ${locations.length === 0 ? '<p style="color:#DC2626;font-size:13px">ยังไม่มีตำแหน่งในระบบ กรุณาเพิ่มล็อกและชั้นก่อน</p>' : ''}
            <div id="copy-rows">${locations.length ? copyRowHtml(locations) : ''}</div>
            <button type="button" class="btn btn-secondary btn-sm" id="add-copy-row" ${locations.length === 0 ? 'disabled' : ''}>+ เพิ่มเล่ม</button>
          </div>
        </form>`,
      footer: `
        <button type="button" class="btn btn-ghost" data-cancel>ยกเลิก</button>
        <button type="submit" form="book-form" class="btn btn-primary" id="bf-save" ${locations.length === 0 ? 'disabled' : ''}>บันทึกหนังสือ</button>`,
      onMount: (dlg, close) => {
        dlg.querySelector('[data-cancel]').addEventListener('click', close);
        const rowsEl = dlg.querySelector('#copy-rows');
        dlg.querySelector('#add-copy-row').addEventListener('click', () => {
          rowsEl.insertAdjacentHTML('beforeend', copyRowHtml(locations));
        });
        rowsEl.addEventListener('click', (e) => {
          const rm = e.target.closest('.copy-remove');
          if (rm) {
            if (rowsEl.querySelectorAll('.copy-row').length > 1) rm.closest('.copy-row').remove();
          }
        });
        const form = dlg.querySelector('#book-form');
        const save = dlg.querySelector('#bf-save');
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const title = form.querySelector('#bf-title').value.trim();
          const author = form.querySelector('#bf-author').value.trim();
          const subId = Number(form.querySelector('#bf-sub').value);
          if (!title) { await ui.alertWarning('ข้อมูลไม่ครบ', 'กรุณากรอกชื่อหนังสือ'); return; }
          const copies = [];
          let invalid = false;
          rowsEl.querySelectorAll('.copy-row').forEach((row) => {
            const locationId = Number(row.querySelector('.copy-location').value);
            const copyCode = row.querySelector('.copy-code').value.trim();
            if (!locationId) invalid = true;
            copies.push({ locationId, copyCode: copyCode || undefined });
          });
          if (invalid) { await ui.alertWarning('ตำแหน่งไม่ครบ', 'กรุณาเลือกตำแหน่งล็อกและชั้นให้ทุกเล่ม'); return; }
          if (copies.length === 0) { await ui.alertWarning('ไม่มีเล่มหนังสือ', 'กรุณาเพิ่มเล่มหนังสืออย่างน้อย 1 เล่ม'); return; }
          ui.setBusy(save, true);
          try {
            await api('/books', { method: 'POST', body: { title, author: author || undefined, subId, copies } });
            close();
            await ui.alertSuccess('เพิ่มหนังสือสำเร็จ', `เพิ่ม “${title}” จำนวน ${copies.length} เล่มแล้ว`);
            loadBooks();
          } catch (err) {
            await ui.alertError('เพิ่มหนังสือไม่สำเร็จ', err.message);
          } finally {
            ui.setBusy(save, false);
          }
        });
      }
    });
  }

  async function openBookEdit(bookId) {
    let book;
    let subs = [];
    let locations = [];
    let mains = [];
    try {
      [book, subs, locations, mains] = await Promise.all([
        api(`/books/${bookId}`), getSubAll(), getLocationsAll(), getMainAll()
      ]);
    } catch (err) {
      await ui.alertError('โหลดข้อมูลไม่สำเร็จ', err.message);
      return;
    }
    const grouped = mains.map((m) => {
      const children = subs.filter((s) => s.mainId === m.id);
      if (children.length === 0) return '';
      return `<optgroup label="${ui.esc(m.dcode)} ${ui.esc(m.name)}">${children.map((s) => `<option value="${s.id}" ${s.id === book.subId ? 'selected' : ''}>${ui.esc(s.name)}</option>`).join('')}</optgroup>`;
    }).join('');

    ui.openModal({
      title: `แก้ไขหนังสือ #${book.id}`,
      body: `
        <form id="book-edit-form" novalidate>
          <div class="field">
            <label for="be-title">ชื่อหนังสือ</label>
            <input id="be-title" type="text" maxlength="200" value="${ui.esc(book.title)}" required>
          </div>
          <div class="field">
            <label for="be-author">ผู้แต่ง (ไม่บังคับ)</label>
            <input id="be-author" type="text" maxlength="150" value="${book.author ? ui.esc(book.author) : ''}">
          </div>
          <div class="field">
            <label for="be-sub">หมวดหมู่ย่อย</label>
            <select id="be-sub">${grouped}</select>
          </div>
        </form>
        <div class="field" style="margin-top:16px">
          <label>เล่มหนังสือที่มีอยู่ (${book.copies.length} เล่ม)</label>
          <div id="existing-copies">
            ${book.copies.length === 0 ? '<p style="color:#475569">ยังไม่มีเล่ม</p>' : book.copies.map((c) => `
              <div class="copy-existing" data-copy-id="${c.id}">
                <span class="code">${ui.esc(c.copyCode)}</span>
                ${ui.statusBadge(c.status === 'available' ? 'available' : 'borrowed')}
                <select class="copy-loc-change" aria-label="ย้ายตำแหน่ง ${ui.esc(c.copyCode)}">${locationOptions(locations, c.locationId)}</select>
                <button type="button" class="btn btn-secondary btn-sm copy-move">ย้าย</button>
                <button type="button" class="btn btn-danger btn-sm copy-del" ${c.status === 'borrowed' || c.loanCount > 0 ? 'disabled title="มีประวัติการยืม–คืน"' : ''}>ลบเล่ม</button>
              </div>`).join('')}
          </div>
        </div>
        <div class="field">
          <label>เพิ่มเล่มใหม่</label>
          <div class="copy-row">
            <select id="new-copy-location" aria-label="ตำแหน่งเล่มใหม่">${locationOptions(locations)}</select>
            <input id="new-copy-code" type="text" maxlength="32" placeholder="รหัสเล่ม (เว้นว่างเพื่ออัตโนมัติ)" aria-label="รหัสเล่มใหม่">
            <button type="button" class="btn btn-secondary btn-sm" id="new-copy-add">เพิ่มเล่ม</button>
          </div>
        </div>`,
      footer: `
        <button type="button" class="btn btn-ghost" data-cancel>ปิด</button>
        <button type="submit" form="book-edit-form" class="btn btn-primary" id="be-save">บันทึกการแก้ไข</button>`,
      onMount: (dlg, close) => {
        dlg.querySelector('[data-cancel]').addEventListener('click', close);
        const form = dlg.querySelector('#book-edit-form');
        const save = dlg.querySelector('#be-save');
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const title = form.querySelector('#be-title').value.trim();
          const author = form.querySelector('#be-author').value.trim();
          const subId = Number(form.querySelector('#be-sub').value);
          if (!title) { await ui.alertWarning('ข้อมูลไม่ครบ', 'กรุณากรอกชื่อหนังสือ'); return; }
          ui.setBusy(save, true);
          try {
            await api(`/books/${book.id}`, { method: 'PUT', body: { title, author: author || undefined, subId } });
            close();
            await ui.alertSuccess('บันทึกสำเร็จ', 'แก้ไขข้อมูลหนังสือแล้ว');
            loadBooks();
          } catch (err) {
            await ui.alertError('บันทึกไม่สำเร็จ', err.message);
          } finally {
            ui.setBusy(save, false);
          }
        });
        dlg.querySelectorAll('[data-copy-id]').forEach((row) => {
          const copyId = Number(row.dataset.copyId);
          row.querySelector('.copy-move').addEventListener('click', async () => {
            const locationId = Number(row.querySelector('.copy-loc-change').value);
            if (!locationId) { await ui.alertWarning('เลือกตำแหน่ง', 'กรุณาเลือกตำแหน่งก่อนย้าย'); return; }
            try {
              await api(`/books/copies/${copyId}`, { method: 'PUT', body: { locationId } });
              await ui.alertSuccess('ย้ายตำแหน่งสำเร็จ', 'อัปเดตตำแหน่งหนังสือเล่มนี้แล้ว');
              close();
              openBookEdit(book.id);
            } catch (err) {
              await ui.alertError('ย้ายไม่สำเร็จ', err.message);
            }
          });
          row.querySelector('.copy-del').addEventListener('click', async () => {
            const ok = await ui.confirmDialog({
              title: 'ยืนยันการลบเล่มหนังสือ',
              html: `ต้องการลบเล่มรหัส <b>${ui.esc(row.querySelector('.code').textContent)}</b> หรือไม่?`,
              confirmText: 'ลบเล่ม', danger: true
            });
            if (!ok) return;
            try {
              await api(`/books/copies/${copyId}`, { method: 'DELETE' });
              await ui.alertSuccess('ลบสำเร็จ', 'ลบเล่มหนังสือแล้ว');
              close();
              openBookEdit(book.id);
            } catch (err) {
              await ui.alertError('ลบไม่สำเร็จ', err.message);
            }
          });
        });
        dlg.querySelector('#new-copy-add').addEventListener('click', async () => {
          const locationId = Number(dlg.querySelector('#new-copy-location').value);
          const copyCode = dlg.querySelector('#new-copy-code').value.trim();
          if (!locationId) { await ui.alertWarning('เลือกตำแหน่ง', 'กรุณาเลือกตำแหน่งล็อกและชั้น'); return; }
          try {
            const res = await api(`/books/${book.id}/copies`, { method: 'POST', body: { locationId, copyCode: copyCode || undefined } });
            await ui.alertSuccess('เพิ่มเล่มสำเร็จ', `เพิ่มเล่มรหัส ${res.copyCode} แล้ว`);
            close();
            openBookEdit(book.id);
          } catch (err) {
            await ui.alertError('เพิ่มเล่มไม่สำเร็จ', err.message);
          }
        });
      }
    });
  }

  async function loadBooks() {
    const st = states.books;
    area.innerHTML = booksToolbarHtml(st) + ui.loadingHtml();
    bindSearch();
    area.querySelector('#book-add').addEventListener('click', openBookCreate);
    try {
      const params = new URLSearchParams();
      if (st.q) params.set('q', st.q);
      params.set('page', String(st.page));
      const data = await api('/books?' + params.toString());
      if (data.items.length === 0) {
        area.innerHTML = booksToolbarHtml(st) + ui.emptyHtml(st.q ? 'ไม่พบหนังสือที่ค้นหา' : 'ยังไม่มีหนังสือในระบบ');
        bindSearch();
        return;
      }
      area.innerHTML = booksToolbarHtml(st) + `
        <div class="table-wrap">
          <table class="data-table responsive">
            <thead>
              <tr>
                <th class="col-check"><input type="checkbox" id="check-all" aria-label="เลือกทั้งหมดในหน้านี้"></th>
                <th>ชื่อหนังสือ</th><th>หมวดหมู่</th><th>เล่มหนังสือ</th><th>จัดการ</th>
              </tr>
            </thead>
            <tbody>
              ${data.items.map((r) => {
                const total = r.copies.length;
                const avail = r.copies.filter((c) => c.status === 'available').length;
                return `
                <tr>
                  <td class="col-check"><input type="checkbox" data-id="${r.id}" aria-label="เลือกหนังสือ ${ui.esc(r.title)}"></td>
                  <td data-label="ชื่อหนังสือ">
                    <div class="cell-main">${ui.esc(r.title)}</div>
                    <div class="cell-sub">${r.author ? 'ผู้แต่ง: ' + ui.esc(r.author) : 'ไม่ระบุผู้แต่ง'}</div>
                  </td>
                  <td data-label="หมวดหมู่">
                    <div class="cell-main">${ui.esc(r.mainCode)} ${ui.esc(r.mainName)}</div>
                    <div class="cell-sub">${ui.esc(r.subName)}</div>
                  </td>
                  <td data-label="เล่มหนังสือ">
                    <span class="badge badge-available">ว่าง ${avail}</span>
                    <span class="badge badge-neutral" style="margin-left:4px">ทั้งหมด ${total}</span>
                    <div class="cell-sub">${r.copies.map((c) => `${ui.esc(c.copyCode)} • ล็อก ${ui.esc(c.location.lockName)} ชั้น ${ui.esc(c.location.shelfName)} • ${c.status === 'available' ? 'ว่าง' : 'ถูกยืม'}`).join('<br>')}</div>
                  </td>
                  <td data-label="จัดการ" class="actions">
                    <button type="button" class="btn btn-secondary btn-sm" data-edit="${r.id}">แก้ไข</button>
                    <button type="button" class="btn btn-danger btn-sm" data-del="${r.id}">ลบ</button>
                  </td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
        ${ui.paginationHtml(data.page, data.totalPages, data.total)}`;
      const byId = new Map(data.items.map((r) => [r.id, r]));
      const bulkBtn = area.querySelector('#book-bulk');
      const updateBulk = () => {
        const n = area.querySelectorAll('tbody input[type="checkbox"]:checked').length;
        bulkBtn.textContent = `ลบที่เลือก (${n})`;
        bulkBtn.disabled = n === 0;
      };
      const checkAll = area.querySelector('#check-all');
      checkAll.addEventListener('change', () => {
        area.querySelectorAll('tbody input[type="checkbox"]').forEach((cb) => { cb.checked = checkAll.checked; });
        updateBulk();
      });
      area.querySelectorAll('tbody input[type="checkbox"]').forEach((cb) => cb.addEventListener('change', updateBulk));
      bulkBtn.addEventListener('click', async () => {
        const ids = [...area.querySelectorAll('tbody input[type="checkbox"]:checked')].map((cb) => Number(cb.dataset.id));
        if (ids.length === 0) return;
        const ok = await ui.confirmDialog({
          title: 'ยืนยันการลบหลายรายการ',
          html: `คุณเลือก <b>${ids.length}</b> รายการ ต้องการลบหนังสือทั้งหมดนี้หรือไม่?`,
          confirmText: `ลบ ${ids.length} รายการ`, danger: true
        });
        if (!ok) return;
        try {
          await api('/books/bulk-delete', { method: 'POST', body: { ids } });
          await ui.alertSuccess('ลบสำเร็จ', `ลบหนังสือ ${ids.length} รายการแล้ว`);
          loadBooks();
        } catch (err) {
          await ui.alertError('ลบไม่สำเร็จ', err.message);
        }
      });
      ui.bindPagination(area, data, (p) => { states.books.page = p; loadBooks(); });
      area.querySelectorAll('[data-edit]').forEach((btn) => btn.addEventListener('click', () => openBookEdit(Number(btn.dataset.edit))));
      area.querySelectorAll('[data-del]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const item = byId.get(Number(btn.dataset.del));
          const ok = await ui.confirmDialog({
            title: 'ยืนยันการลบหนังสือ',
            html: `ต้องการลบ <b>${ui.esc(item.title)}</b> พร้อมเล่มทั้งหมดหรือไม่?`,
            confirmText: 'ลบหนังสือ', danger: true
          });
          if (!ok) return;
          try {
            await api(`/books/${item.id}`, { method: 'DELETE' });
            await ui.alertSuccess('ลบสำเร็จ', 'ลบหนังสือแล้ว');
            loadBooks();
          } catch (err) {
            await ui.alertError('ลบไม่สำเร็จ', err.message);
          }
        });
      });
      bindSearch();
    } catch (err) {
      area.innerHTML = booksToolbarHtml(st) + ui.emptyHtml('ไม่สามารถโหลดข้อมูลได้');
      bindSearch();
      await ui.alertError('โหลดข้อมูลไม่สำเร็จ', err.message);
    }
  }

  function bindSearch() {
    const input = area.querySelector('#cat-q');
    if (!input) return;
    if (searchTimer) searchTimer.cancel();
    searchTimer = ui.debounce(() => {
      states[currentTab].q = input.value.trim();
      states[currentTab].page = 1;
      if (currentTab === 'main') loadMain();
      else if (currentTab === 'sub') loadSub();
      else loadBooks();
    }, 300);
    input.addEventListener('input', searchTimer);
  }

  async function switchTab(tab) {
    currentTab = tab;
    view.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tab));
    if (tab === 'main') await loadMain();
    else if (tab === 'sub') await loadSub();
    else await loadBooks();
  }

  view.querySelectorAll('.tab').forEach((tab) => tab.addEventListener('click', () => switchTab(tab.dataset.tab)));
  await switchTab('main');

  return () => { if (searchTimer) searchTimer.cancel(); };
}
