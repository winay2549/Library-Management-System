import { api } from '../api.js';
import * as ui from '../ui.js';

export async function renderDashboard(view, ctx) {
  document.title = 'แดชบอร์ด | ระบบห้องสมุด';
  view.innerHTML = `
    <div class="page-head">
      <div>
        <h1>แดชบอร์ด</h1>
        <p>ภาพรวมสถิติห้องสมุดรายเดือน</p>
      </div>
      <div class="field" style="margin:0;min-width:170px">
        <label for="dash-month">เลือกเดือน</label>
        <input id="dash-month" type="month" aria-label="เลือกเดือน">
      </div>
    </div>
    <div id="dash-content">${ui.loadingHtml()}</div>`;

  const monthInput = view.querySelector('#dash-month');
  const content = view.querySelector('#dash-content');
  let expanded = false;
  let topChart = null;
  let dailyChart = null;
  let currentData = null;
  let requestSeq = 0;

  function destroyCharts() {
    if (topChart) { topChart.destroy(); topChart = null; }
    if (dailyChart) { dailyChart.destroy(); dailyChart = null; }
  }

  function renderCharts() {
    if (!currentData) return;
    const d = currentData;
    const items = expanded ? d.topCategories : d.topCategories.slice(0, 5);
    const topCanvas = content.querySelector('#top-chart');
    if (topCanvas) {
      if (topChart) topChart.destroy();
      const ctx2d = topCanvas.getContext('2d');
      topChart = new Chart(ctx2d, {
        type: 'bar',
        data: {
          labels: items.map((c) => `${c.code} ${c.name}`),
          datasets: [{
            label: 'จำนวนครั้งที่ยืม',
            data: items.map((c) => c.borrowCount),
            backgroundColor: items.map((_, i) => (i < 3 ? '#2563EB' : '#93C5FD')),
            borderRadius: 8,
            maxBarThickness: 26
          }]
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          animation: { duration: 500 },
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                afterLabel: (c) => {
                  const cat = items[c.dataIndex];
                  const subs = (cat.subCategories || []).slice(0, 2).map((s) => `${s.name}: ${s.borrowCount}`).join(', ');
                  return subs ? `หมวดย่อยเด่น: ${subs}` : '';
                }
              }
            }
          },
          scales: {
            x: { beginAtZero: true, ticks: { precision: 0, color: '#475569' }, grid: { color: '#E2E8F0' } },
            y: { ticks: { color: '#0F172A', font: { size: 11.5 } }, grid: { display: false } }
          }
        }
      });
    }

    const dailyCanvas = content.querySelector('#daily-chart');
    if (dailyCanvas) {
      if (dailyChart) dailyChart.destroy();
      const ctx2d = dailyCanvas.getContext('2d');
      dailyChart = new Chart(ctx2d, {
        type: 'bar',
        data: {
          labels: d.daily.map((r) => r.day),
          datasets: [
            {
              label: 'ยืม',
              data: d.daily.map((r) => r.borrows),
              backgroundColor: '#2563EB',
              borderRadius: 5,
              maxBarThickness: 16
            },
            {
              label: 'คืน',
              data: d.daily.map((r) => r.returns),
              backgroundColor: '#16A34A',
              borderRadius: 5,
              maxBarThickness: 16
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: { duration: 500 },
          plugins: { legend: { position: 'top', labels: { usePointStyle: true, color: '#0F172A' } } },
          scales: {
            x: { title: { display: true, text: 'วันที่ในเดือน', color: '#475569' }, ticks: { maxRotation: 0, autoSkip: true, color: '#475569' }, grid: { display: false } },
            y: { beginAtZero: true, ticks: { precision: 0, color: '#475569' }, grid: { color: '#E2E8F0' } }
          }
        }
      });
    }
  }

  function render() {
    if (!currentData) return;
    const d = currentData;
    const topItems = expanded ? d.topCategories : d.topCategories.slice(0, 5);
    content.innerHTML = `
      <div class="stat-grid">
        <div class="stat-card" style="animation-delay:.02s">
          <div class="stat-icon" aria-hidden="true">🗂️</div>
          <div><p class="stat-label">หมวดหมู่หนังสือ</p><p class="stat-value" id="stat-cat">${d.cards.categories}</p></div>
        </div>
        <div class="stat-card" style="animation-delay:.06s">
          <div class="stat-icon sky" aria-hidden="true">📚</div>
          <div><p class="stat-label">หนังสือทั้งหมด (เล่ม)</p><p class="stat-value" id="stat-books">${d.cards.books}</p></div>
        </div>
        <div class="stat-card" style="animation-delay:.1s">
          <div class="stat-icon amber" aria-hidden="true">📤</div>
          <div><p class="stat-label">การยืมเดือนนี้</p><p class="stat-value" id="stat-borrows">${d.cards.borrows}</p></div>
        </div>
        <div class="stat-card" style="animation-delay:.14s">
          <div class="stat-icon green" aria-hidden="true">📥</div>
          <div><p class="stat-label">การคืนเดือนนี้</p><p class="stat-value" id="stat-returns">${d.cards.returns}</p></div>
        </div>
      </div>

      <div class="card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:12px">
          <h2 class="card-title" style="margin:0">หมวดหมู่ที่ถูกยืมมากที่สุด${expanded ? '' : ' 5 อันดับแรก'} (${ui.esc(d.month)})</h2>
          <button type="button" class="btn btn-secondary btn-sm" id="toggle-rank">${expanded ? 'ย่ออันดับ' : 'ดูอันดับเพิ่มเติม'}</button>
        </div>
        <div class="chart-box tall"><canvas id="top-chart" aria-label="กราฟหมวดหมู่ที่ถูกยืมมากที่สุด" role="img"></canvas></div>
        <h3 style="font-size:14px;margin:14px 0 0;color:#475569">อันดับทั้งหมด (${d.topCategories.length} หมวดหมู่หลัก)</h3>
        <ol class="rank-list" id="rank-list">
          ${d.topCategories.map((c) => `
            <li>
              <span class="rank-no">${c.rank}</span>
              <span>${ui.esc(c.code)} ${ui.esc(c.name)}</span>
              <span class="rank-count">${c.borrowCount} ครั้ง</span>
            </li>`).join('')}
        </ol>
      </div>

      <div class="card">
        <h2 class="card-title">เปรียบเทียบการยืม–คืนตลอดเดือน ${ui.esc(d.month)}</h2>
        <div class="chart-box tall"><canvas id="daily-chart" aria-label="กราฟเปรียบเทียบการยืมและคืนรายวัน" role="img"></canvas></div>
      </div>
    `;
    content.querySelector('#toggle-rank').addEventListener('click', () => {
      expanded = !expanded;
      render();
    });
    renderCharts();
    if (topItems.length === 0) {
      // nothing to do; the empty chart still renders
    }
  }

  async function load(month) {
    const seq = ++requestSeq;
    content.innerHTML = ui.loadingHtml('กำลังโหลดสถิติ...');
    try {
      const data = await api('/dashboard' + (month ? `?month=${encodeURIComponent(month)}` : ''));
      if (seq !== requestSeq) return;
      currentData = data;
      monthInput.value = data.month;
      render();
    } catch (err) {
      if (seq !== requestSeq) return;
      content.innerHTML = ui.emptyHtml('ไม่สามารถโหลดสถิติได้');
      await ui.alertError('โหลดข้อมูลไม่สำเร็จ', err.message);
    }
  }

  monthInput.addEventListener('change', () => {
    if (monthInput.value) {
      expanded = false;
      load(monthInput.value);
    }
  });

  await load('');
  return () => destroyCharts();
}
