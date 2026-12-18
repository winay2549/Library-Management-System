import { api } from '../api.js';
import * as ui from '../ui.js';

export async function renderSearch(view, ctx) {
  const isGuest = !ctx.user;
  document.title = 'ค้นหาหนังสือ | ระบบห้องสมุด';
  view.innerHTML = `
    <div class="page-head">
      <div>
        <h1>ค้นหาหนังสือ</h1>
        <p>ค้นหาชื่อหนังสือ ผู้แต่ง หมวดหมู่ รหัสเล่ม หรือตำแหน่งจัดเก็บ</p>
      </div>
    </div>
    <div class="card catalog-search">
      <div class="toolbar">
        <div class="search-field">
          <label class="sr-only" for="search-q">ค้นหาหนังสือหรือหมวดหมู่</label>
          <input id="search-q" type="search" placeholder="เช่น Python, 000, ล็อก A ชั้น 1..." maxlength="100" autocomplete="off">
        </div>
      </div>
      <div id="search-meta" class="search-meta" role="status" aria-live="polite"></div>
      <div id="search-results">${ui.loadingHtml()}</div>
    </div>`;

  const input = view.querySelector('#search-q');
  const meta = view.querySelector('#search-meta');
  const results = view.querySelector('#search-results');
  let seq = 0;
  let controller = null;

  function cardHtml(data) {
    if (data.items.length === 0) {
      return ui.emptyHtml(data.query ? `ไม่พบหนังสือที่ตรงกับ “${data.query}”` : 'ไม่พบข้อมูลหนังสือในระบบ');
    }
    return `
      <div class="book-grid">
        ${data.items.map((r) => {
          const cover = typeof r.coverKey === 'string' && /^[a-z0-9-]{1,64}$/.test(r.coverKey) ? r.coverKey : 'placeholder';
          return `
          <article class="book-card">
            <div class="book-cover">
              <img src="/images/covers/${cover}.png" alt="ปกหนังสือ ${ui.esc(r.title)}" width="360" height="500" loading="lazy">
              <div class="book-availability">${ui.statusBadge(r.status)}</div>
            </div>
            <div class="book-info">
              <div class="book-category"><span class="book-dewey">${ui.esc(r.main.code)}</span> ${ui.esc(r.sub.name)}</div>
              <h2>${ui.esc(r.title)}</h2>
              <p class="book-author">${r.author ? 'ผู้แต่ง: ' + ui.esc(r.author) : 'ไม่ระบุผู้แต่ง'}</p>
              <div class="book-main-category">${ui.esc(r.main.name)}</div>
              <div class="book-location">
                <div><span>ล็อก</span><strong>${ui.esc(r.location.lockName)}</strong></div>
                <div><span>ชั้น</span><strong>${ui.esc(r.location.shelfName)}</strong></div>
              </div>
              <div class="book-copy-code">รหัสเล่ม <strong>${ui.esc(r.copyCode)}</strong></div>
            </div>
          </article>`;
        }).join('')}
      </div>
      ${ui.paginationHtml(data.page, data.totalPages, data.total)}`;
  }

  async function load(q, targetPage) {
    const mySeq = ++seq;
    if (controller) controller.abort();
    controller = new AbortController();
    results.innerHTML = ui.loadingHtml('กำลังค้นหา...');
    try {
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      params.set('page', String(targetPage));
      const data = await api((isGuest ? '/search/public?' : '/search?') + params.toString(), { signal: controller.signal });
      if (mySeq !== seq) return;
      meta.textContent = data.query ? `คำค้น “${data.query}” — พบ ${data.total} รายการ` : `หนังสือทั้งหมด ${data.total} รายการ`;
      results.innerHTML = cardHtml(data);
      results.querySelectorAll('.book-cover img').forEach((img) => {
        const fallback = () => {
          if (!img.src.endsWith('/placeholder.png')) img.src = '/images/covers/placeholder.png';
        };
        img.addEventListener('error', fallback);
        if (img.complete && !img.naturalWidth) fallback();
      });
      ui.bindPagination(results, data, (p) => load(q, p));
    } catch (err) {
      if (err?.name === 'AbortError' || mySeq !== seq) return;
      results.innerHTML = ui.emptyHtml('ไม่สามารถค้นหาได้');
      await ui.alertError('ค้นหาไม่สำเร็จ', err.message);
    }
  }

  const onInput = ui.debounce(() => load(input.value.trim(), 1), 300);
  input.addEventListener('input', onInput);
  void load('', 1);
  return () => {
    seq++;
    onInput.cancel();
    if (controller) controller.abort();
  };
}

