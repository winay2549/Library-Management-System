import { api } from '../api.js';
import * as ui from '../ui.js';

export async function renderOverdue(view, ctx) {
  document.title = 'ผู้ยืมเกินกำหนด | ระบบห้องสมุด';
  view.innerHTML = `
    <div class="page-head">
      <div>
        <h1>ผู้ยืมเกินกำหนด</h1>
        <p>รายชื่อผู้ที่ยืมหนังสือเลยกำหนดและยังไม่คืน</p>
      </div>
    </div>
    <div class="card">
      <div id="overdue-list">${ui.loadingHtml()}</div>
    </div>`;

  const list = view.querySelector('#overdue-list');
  let page = 1;

  async function load() {
    list.innerHTML = ui.loadingHtml('กำลังโหลดรายชื่อ...');
    try {
      const data = await api(`/overdue?page=${page}`);
      if (data.items.length === 0) {
        list.innerHTML = ui.emptyHtml('ไม่มีผู้ยืมเกินกำหนดในขณะนี้');
        return;
      }
      list.innerHTML = `
        <div class="table-wrap">
          <table class="data-table responsive">
            <thead>
              <tr><th>ชื่อ–นามสกุล</th><th>รหัสผู้ใช้</th><th>จำนวนเล่มเกินกำหนด</th><th>กำหนดคืนแรกสุด</th><th>จัดการ</th></tr>
            </thead>
            <tbody>
              ${data.items.map((r) => `
                <tr>
                  <td data-label="ชื่อ–นามสกุล"><span class="cell-main">${ui.esc(r.name)}</span></td>
                  <td data-label="รหัสผู้ใช้"><span style="font-family:ui-monospace,Consolas,monospace">${ui.esc(r.code)}</span></td>
                  <td data-label="เกินกำหนด">${ui.statusBadge('overdue')} <b>${r.overdueCount} เล่ม</b></td>
                  <td data-label="กำหนดคืนแรกสุด">${ui.fmtDate(r.earliestDue)}</td>
                  <td data-label="จัดการ" class="actions">
                    <button type="button" class="btn btn-secondary btn-sm" data-contact="${r.userId}">ดูช่องทางติดต่อ</button>
                  </td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
        ${ui.paginationHtml(data.page, data.totalPages, data.total)}`;
      ui.bindPagination(list, data, (p) => { page = p; load(); });
      list.querySelectorAll('[data-contact]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            const detail = await api(`/overdue/${btn.dataset.contact}/contact`);
            const loansHtml = detail.loans.map((l) => `
              <tr>
                <td style="text-align:left;padding:6px 8px">${ui.esc(l.title)}<br><span class="cell-sub">${ui.esc(l.copyCode)}</span></td>
                <td style="text-align:right;padding:6px 8px">${ui.fmtDate(l.dueAt)}</td>
                <td style="text-align:right;padding:6px 8px;color:#DC2626;font-weight:700">${l.overdueDays} วัน</td>
              </tr>`).join('');
            await Swal.fire({
              ...ui.SWAL_BASE,
              icon: 'info',
              title: 'ช่องทางติดต่อ',
              width: 560,
              html: `
                <div style="text-align:left">
                  <p style="margin:0 0 8px"><b>${ui.esc(detail.user.name)}</b> (${ui.esc(detail.user.code)})</p>
                  <div class="contact-box">
                    <div class="label">เบอร์โทรศัพท์</div>
                    <div class="value">${detail.user.phone ? ui.esc(detail.user.phone) : 'ไม่ได้ระบุ'}</div>
                  </div>
                  <div class="contact-box">
                    <div class="label">อีเมล</div>
                    <div class="value">${detail.user.email ? ui.esc(detail.user.email) : 'ไม่ได้ระบุ'}</div>
                  </div>
                  <h4 style="margin:12px 0 6px;font-size:14px">รายการที่เกินกำหนด</h4>
                  <table style="width:100%;border-collapse:collapse;font-size:13px">
                    <thead><tr style="background:#F1F5F9"><th style="text-align:left;padding:6px 8px">หนังสือ</th><th style="text-align:right;padding:6px 8px">กำหนดคืน</th><th style="text-align:right;padding:6px 8px">เกิน</th></tr></thead>
                    <tbody>${loansHtml}</tbody>
                  </table>
                </div>`,
              confirmButtonText: 'ปิด'
            });
          } catch (err) {
            await ui.alertError('ไม่สามารถดูข้อมูลได้', err.message);
          }
        });
      });
    } catch (err) {
      list.innerHTML = ui.emptyHtml('ไม่สามารถโหลดข้อมูลได้');
      await ui.alertError('โหลดข้อมูลไม่สำเร็จ', err.message);
    }
  }

  await load();
}
