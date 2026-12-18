import { api, setCsrf } from './api.js';
import * as ui from './ui.js';
import { renderLogin, renderRegister } from './pages/auth.js?v=4';
import { renderDashboard } from './pages/dashboard.js';
import { renderCatalog } from './pages/catalog.js';
import { renderLocations } from './pages/locations.js';
import { renderUsers } from './pages/users.js?v=3';
import { renderOverdue } from './pages/overdue.js';
import { renderSearch } from './pages/search.js?v=4';
import { renderCirculation } from './pages/circulation.js';

const appEl = document.getElementById('app');

const state = {
  user: null,
  cleanup: null,
  cleanupTimer: null
};

const ROUTES = {
  '/visitor': { public: true, render: renderVisitor },
  '/login': { public: true, render: renderLogin },
  '/register': { public: true, render: renderRegister },
  '/dashboard': { roles: ['admin', 'librarian'], render: renderDashboard },
  '/catalog': { roles: ['admin'], render: renderCatalog },
  '/locations': { roles: ['admin'], render: renderLocations },
  '/users': { roles: ['admin', 'librarian'], render: renderUsers },
  '/overdue': { roles: ['admin'], render: renderOverdue },
  '/search': { roles: ['librarian', 'student'], render: renderSearch },
  '/circulation': { roles: ['librarian'], render: renderCirculation }
};

const NAV = {
  admin: [
    { path: '/dashboard', label: 'แดชบอร์ด', ico: '📊' },
    { path: '/catalog', label: 'หมวดหมู่และหนังสือ', ico: '📚' },
    { path: '/locations', label: 'ล็อกและชั้น', ico: '🗄️' },
    { path: '/users', label: 'จัดการผู้ใช้', ico: '👥' },
    { path: '/overdue', label: 'ผู้เกินกำหนด', ico: '⏰' }
  ],
  librarian: [
    { path: '/dashboard', label: 'แดชบอร์ด', ico: '📊' },
    { path: '/search', label: 'ค้นหาหนังสือ', ico: '🔍' },
    { path: '/circulation', label: 'ยืม–คืน', ico: '🔄' },
    { path: '/users', label: 'จัดการผู้ใช้', ico: '👥' }
  ],
  student: [
    { path: '/search', label: 'ค้นหาหนังสือ', ico: '🔍' }
  ]
};

function defaultPath(role) {
  return role === 'student' ? '/search' : '/dashboard';
}

function navigate(path) {
  const target = '#' + path;
  if (location.hash === target) {
    route();
  } else {
    location.hash = target;
  }
}

const ctx = {
  get user() { return state.user; },
  setSession(user, csrfToken) {
    state.user = user;
    setCsrf(csrfToken);
  },
  updateUser(partial) {
    state.user = { ...state.user, ...partial };
    refreshUserWidgets();
  },
  clearSession() {
    state.user = null;
    setCsrf(null);
  },
  navigate,
  defaultPath,
  async logout() {
    try { await api('/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
    state.user = null;
    setCsrf(null);
    navigate('/login');
  }
};

function initialLetter(name) {
  const s = String(name || '').trim();
  return s ? s.charAt(0).toUpperCase() : '?';
}

function refreshUserWidgets() {
  const u = state.user;
  if (!u) return;
  const nameEl = document.getElementById('user-name');
  const roleEl = document.getElementById('user-role');
  const avatarEl = document.getElementById('user-avatar');
  const sheetName = document.getElementById('account-sheet-name');
  if (nameEl) nameEl.textContent = u.name;
  if (roleEl) roleEl.textContent = ui.roleLabel(u.role);
  if (avatarEl) avatarEl.textContent = initialLetter(u.name);
  if (sheetName) sheetName.textContent = u.name;
}

async function doLogout() {
  const ok = await ui.confirmDialog({ title: 'ออกจากระบบ', text: 'ต้องการออกจากระบบหรือไม่?', confirmText: 'ออกจากระบบ' });
  if (ok) await ctx.logout();
}

async function openEditProfile() {
  let profile;
  try {
    const res = await api('/auth/profile');
    profile = res.user;
  } catch (err) {
    await ui.alertError('โหลดข้อมูลไม่สำเร็จ', err.message);
    return;
  }
  ui.openModal({
    title: 'แก้ไขข้อมูลส่วนตัว',
    body: `
      <form id="profile-form" novalidate>
        <div class="field">
          <label for="pf-code">รหัสผู้ใช้</label>
          <input id="pf-code" type="text" value="${ui.esc(profile.code)}" disabled>
        </div>
        <div class="field">
          <label for="pf-name">ชื่อ–นามสกุล</label>
          <input id="pf-name" type="text" maxlength="100" value="${ui.esc(profile.name)}" required>
        </div>
        <div class="field">
          <label for="pf-phone">เบอร์โทรศัพท์ (ไม่บังคับ)</label>
          <input id="pf-phone" type="tel" maxlength="30" value="${profile.phone ? ui.esc(profile.phone) : ''}">
        </div>
        <div class="field">
          <label for="pf-email">อีเมล (ไม่บังคับ)</label>
          <input id="pf-email" type="email" maxlength="190" value="${profile.email ? ui.esc(profile.email) : ''}">
        </div>
      </form>`,
    footer: `
      <button type="button" class="btn btn-ghost" data-cancel>ยกเลิก</button>
      <button type="submit" form="profile-form" class="btn btn-primary" id="pf-save">บันทึก</button>`,
    onMount: (dlg, close) => {
      dlg.querySelector('[data-cancel]').addEventListener('click', close);
      const form = dlg.querySelector('#profile-form');
      const save = dlg.querySelector('#pf-save');
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = form.querySelector('#pf-name').value.trim();
        const phone = form.querySelector('#pf-phone').value.trim();
        const email = form.querySelector('#pf-email').value.trim();
        if (name.length < 2) {
          await ui.alertWarning('ข้อมูลไม่ครบ', 'กรุณากรอกชื่อ–นามสกุลอย่างน้อย 2 ตัวอักษร');
          return;
        }
        ui.setBusy(save, true);
        try {
          const res = await api('/auth/profile', { method: 'PUT', body: { name, phone: phone || undefined, email: email || undefined } });
          ctx.updateUser(res.user);
          close();
          await ui.alertSuccess('บันทึกสำเร็จ', 'แก้ไขข้อมูลส่วนตัวเรียบร้อยแล้ว');
        } catch (err) {
          await ui.alertError('บันทึกไม่สำเร็จ', err.message);
        } finally {
          ui.setBusy(save, false);
        }
      });
    }
  });
}

function openChangePassword() {
  ui.openModal({
    title: 'เปลี่ยนรหัสผ่าน',
    body: `
      <form id="chpw-form" novalidate>
        <div class="field">
          <label for="cp-current">รหัสผ่านปัจจุบัน</label>
          <input id="cp-current" type="password" maxlength="72" autocomplete="current-password" required>
        </div>
        <div class="field">
          <label for="cp-new">รหัสผ่านใหม่ (8–72 ตัวอักษร)</label>
          <input id="cp-new" type="password" maxlength="72" autocomplete="new-password" required>
        </div>
        <div class="field">
          <label for="cp-confirm">ยืนยันรหัสผ่านใหม่</label>
          <input id="cp-confirm" type="password" maxlength="72" autocomplete="new-password" required>
        </div>
        <p style="font-size:12.5px;color:#475569;margin:0">เมื่อเปลี่ยนสำเร็จ ระบบจะออกจากระบบเซสชันอื่นทั้งหมด และคงเซสชันนี้ไว้</p>
      </form>`,
    footer: `
      <button type="button" class="btn btn-ghost" data-cancel>ยกเลิก</button>
      <button type="submit" form="chpw-form" class="btn btn-primary" id="cp-save">เปลี่ยนรหัสผ่าน</button>`,
    onMount: (dlg, close) => {
      dlg.querySelector('[data-cancel]').addEventListener('click', close);
      const form = dlg.querySelector('#chpw-form');
      const save = dlg.querySelector('#cp-save');
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const currentPassword = form.querySelector('#cp-current').value;
        const newPassword = form.querySelector('#cp-new').value;
        const confirmPass = form.querySelector('#cp-confirm').value;
        if (!currentPassword) {
          await ui.alertWarning('ข้อมูลไม่ครบ', 'กรุณากรอกรหัสผ่านปัจจุบัน');
          return;
        }
        if (newPassword.length < 8) {
          await ui.alertWarning('รหัสผ่านสั้นเกินไป', 'รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร');
          return;
        }
        if (newPassword !== confirmPass) {
          await ui.alertWarning('รหัสผ่านไม่ตรงกัน', 'กรุณายืนยันรหัสผ่านใหม่ให้ตรงกัน');
          return;
        }
        ui.setBusy(save, true);
        try {
          await api('/auth/change-password', { method: 'POST', body: { currentPassword, newPassword } });
          close();
          await ui.alertSuccess('เปลี่ยนรหัสผ่านสำเร็จ', 'ใช้รหัสผ่านใหม่ในการเข้าสู่ระบบครั้งถัดไป');
        } catch (err) {
          await ui.alertError('เปลี่ยนรหัสผ่านไม่สำเร็จ', err.message);
        } finally {
          ui.setBusy(save, false);
        }
      });
    }
  });
}

function openAccountSheet() {
  const u = state.user;
  if (!u) return;
  ui.openModal({
    title: 'บัญชีของฉัน',
    body: `
      <div class="account-sheet-user">
        <span class="avatar" aria-hidden="true">${ui.esc(initialLetter(u.name))}</span>
        <div class="user-meta">
          <span class="uname" id="account-sheet-name" style="font-size:15px">${ui.esc(u.name)}</span>
          <span class="urole">${ui.esc(ui.roleLabel(u.role))} • ${ui.esc(u.code)}</span>
        </div>
      </div>
      <div class="account-menu-list">
        <button type="button" data-account-action="edit"><span aria-hidden="true">✏️</span> แก้ไขข้อมูลส่วนตัว</button>
        <button type="button" data-account-action="password"><span aria-hidden="true">🔑</span> เปลี่ยนรหัสผ่าน</button>
        <button type="button" class="danger" data-account-action="logout"><span aria-hidden="true">🚪</span> ออกจากระบบ</button>
      </div>`,
    onMount: (dlg, close) => {
      dlg.querySelectorAll('[data-account-action]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const action = btn.dataset.accountAction;
          close();
          setTimeout(() => {
            if (action === 'edit') openEditProfile();
            else if (action === 'password') openChangePassword();
            else doLogout();
          }, 0);
        });
      });
    }
  });
}

function handleAccountAction(action) {
  if (action === 'edit') return openEditProfile();
  if (action === 'password') return openChangePassword();
  return doLogout();
}

function runCleanup() {
  if (typeof state.cleanup === 'function') {
    try { state.cleanup(); } catch { /* ignore */ }
  }
  state.cleanup = null;
}

async function renderVisitor(container, ctx) {
  container.innerHTML = `
    <header class="topbar visitor-header">
      <a class="brand" href="#/visitor">
        <div class="brand-mark" aria-hidden="true">📚</div>
        <span>ระบบห้องสมุด</span>
      </a>
      <nav class="visitor-actions" aria-label="เมนูผู้เยี่ยมชม">
        <a href="#/register" class="btn btn-ghost">สมัครสมาชิก</a>
        <a href="#/login" class="btn btn-primary">เข้าสู่ระบบ</a>
      </nav>
    </header>
    <main class="visitor-view" id="visitor-search"></main>`;
  return renderSearch(container.querySelector('#visitor-search'), ctx);
}

function renderAuthPage(def, path) {
  runCleanup();
  appEl.innerHTML = '';
  const view = document.createElement('div');
  appEl.appendChild(view);
  Promise.resolve(def.render(view, ctx)).then((cleanup) => {
    if (typeof cleanup === 'function') state.cleanup = cleanup;
  }).catch(() => {});
}

function renderShell(path, def) {
  runCleanup();
  const role = state.user.role;
  const items = NAV[role] || [];
  appEl.innerHTML = `
    <header class="topbar">
      <div class="brand">
        <div class="brand-mark" aria-hidden="true">📚</div>
        <span class="brand-text">ระบบห้องสมุด</span>
      </div>
    </header>
    <div class="layout">
      <aside class="sidebar" aria-label="เมนูหลัก">
        ${items.map((it) => `<a class="nav-item ${it.path === path ? 'active' : ''}" href="#${it.path}"><span class="ico" aria-hidden="true">${it.ico}</span>${it.label}</a>`).join('')}
        <div class="sidebar-footer">
          <div class="user-menu" id="user-menu">
            <button type="button" class="user-menu-btn" id="user-menu-btn" aria-haspopup="menu" aria-expanded="false" aria-controls="user-dropdown">
              <span class="avatar" id="user-avatar" aria-hidden="true">${ui.esc(initialLetter(state.user.name))}</span>
              <span class="user-meta">
                <span class="uname" id="user-name">${ui.esc(state.user.name)}</span>
                <span class="urole" id="user-role">${ui.esc(ui.roleLabel(role))}</span>
              </span>
              <span class="chev" aria-hidden="true">▴</span>
            </button>
            <div class="user-dropdown" id="user-dropdown" role="menu" aria-label="เมนูบัญชีผู้ใช้" hidden>
              <button type="button" role="menuitem" data-account-action="edit"><span aria-hidden="true">✏️</span> แก้ไขข้อมูลส่วนตัว</button>
              <button type="button" role="menuitem" data-account-action="password"><span aria-hidden="true">🔑</span> เปลี่ยนรหัสผ่าน</button>
              <button type="button" role="menuitem" class="danger" data-account-action="logout"><span aria-hidden="true">🚪</span> ออกจากระบบ</button>
            </div>
          </div>
        </div>
      </aside>
      <main class="view" id="view" tabindex="-1"></main>
    </div>
    <nav class="bottomnav" aria-label="เมนูหลักบนมือถือ">
      ${items.map((it) => `<a class="nav-item ${it.path === path ? 'active' : ''}" href="#${it.path}"><span class="ico" aria-hidden="true">${it.ico}</span><span>${it.label}</span></a>`).join('')}
      <button type="button" class="nav-item" id="mobile-account-btn"><span class="ico" aria-hidden="true">👤</span><span>บัญชี</span></button>
    </nav>`;

  // Sidebar bottom drop-up account menu
  const menu = appEl.querySelector('#user-menu');
  const menuBtn = appEl.querySelector('#user-menu-btn');
  const dropdown = appEl.querySelector('#user-dropdown');
  const closeMenu = (focusBtn = false) => {
    dropdown.hidden = true;
    menu.classList.remove('open');
    menuBtn.setAttribute('aria-expanded', 'false');
    if (focusBtn) menuBtn.focus();
  };
  const openMenu = () => {
    dropdown.hidden = false;
    menu.classList.add('open');
    menuBtn.setAttribute('aria-expanded', 'true');
  };
  menuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (dropdown.hidden) openMenu(); else closeMenu(true);
  });
  dropdown.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-account-action]');
    if (!btn) return;
    closeMenu(true);
    handleAccountAction(btn.dataset.accountAction);
  });
  document.addEventListener('click', (e) => {
    if (!menu.contains(e.target)) closeMenu();
  });
  menu.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); closeMenu(true); }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const btns = [...dropdown.querySelectorAll('[data-account-action]')];
      const idx = btns.indexOf(document.activeElement);
      const next = e.key === 'ArrowDown' ? (idx + 1) % btns.length : (idx - 1 + btns.length) % btns.length;
      btns[next].focus();
    }
  });

  appEl.querySelector('#mobile-account-btn').addEventListener('click', openAccountSheet);

  const view = appEl.querySelector('#view');
  Promise.resolve(def.render(view, ctx)).then((cleanup) => {
    if (typeof cleanup === 'function') state.cleanup = cleanup;
  }).catch(async (err) => {
    view.innerHTML = ui.emptyHtml('ไม่สามารถแสดงหน้านี้ได้');
    await ui.alertError('เกิดข้อผิดพลาด', err?.message || 'กรุณาลองใหม่อีกครั้ง');
  });
}

function renderForcePasswordChange() {
  runCleanup();
  appEl.innerHTML = `
    <div class="auth-wrap">
      <div class="auth-card">
        <div class="auth-brand">
          <div class="brand-mark" aria-hidden="true">🔑</div>
          <div>
            <h1>ตั้งรหัสผ่านใหม่</h1>
            <p>${ui.esc(state.user.name)} (${ui.esc(state.user.code)})</p>
          </div>
        </div>
        <p style="color:#475569;font-size:14px">คุณเข้าสู่ระบบด้วยรหัสผ่านชั่วคราว ต้องตั้งรหัสผ่านใหม่ก่อนใช้งานระบบ</p>
        <form id="force-pw-form" novalidate>
          <div class="field">
            <label for="fp-new">รหัสผ่านใหม่ (8–72 ตัวอักษร)</label>
            <input id="fp-new" type="password" maxlength="72" autocomplete="new-password" required>
          </div>
          <div class="field">
            <label for="fp-confirm">ยืนยันรหัสผ่านใหม่</label>
            <input id="fp-confirm" type="password" maxlength="72" autocomplete="new-password" required>
          </div>
          <button type="submit" class="btn btn-primary btn-block" id="fp-save">ตั้งรหัสผ่านใหม่</button>
        </form>
        <div class="auth-links">
          <a href="#" id="fp-logout">ออกจากระบบ</a>
        </div>
      </div>
    </div>`;

  const form = appEl.querySelector('#force-pw-form');
  const save = appEl.querySelector('#fp-save');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const newPassword = form.querySelector('#fp-new').value;
    const confirmPass = form.querySelector('#fp-confirm').value;
    if (newPassword.length < 8) {
      await ui.alertWarning('รหัสผ่านสั้นเกินไป', 'รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร');
      return;
    }
    if (newPassword !== confirmPass) {
      await ui.alertWarning('รหัสผ่านไม่ตรงกัน', 'กรุณายืนยันรหัสผ่านใหม่ให้ตรงกัน');
      return;
    }
    ui.setBusy(save, true, 'กำลังบันทึก...');
    try {
      await api('/auth/change-password', { method: 'POST', body: { newPassword } });
      ctx.updateUser({ mustChangePassword: false });
      await ui.alertSuccess('ตั้งรหัสผ่านใหม่สำเร็จ', 'เริ่มใช้งานระบบได้ทันที');
      navigate(defaultPath(state.user.role));
    } catch (err) {
      await ui.alertError('บันทึกไม่สำเร็จ', err.message);
    } finally {
      ui.setBusy(save, false);
    }
  });
  appEl.querySelector('#fp-logout').addEventListener('click', async (e) => {
    e.preventDefault();
    const ok = await ui.confirmDialog({ title: 'ออกจากระบบ', text: 'ต้องการออกจากระบบหรือไม่?', confirmText: 'ออกจากระบบ' });
    if (ok) await ctx.logout();
  });
}

async function route() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const path = raw.split('?')[0];
  const def = ROUTES[path];

  if (!def) {
    location.replace('#' + (state.user ? defaultPath(state.user.role) : '/visitor'));
    return;
  }
  if (!state.user) {
    if (!def.public) {
      location.replace('#/login');
      return;
    }
    renderAuthPage(def, path);
    return;
  }
  if (state.user.mustChangePassword) {
    renderForcePasswordChange();
    return;
  }
  if (def.public) {
    location.replace('#' + defaultPath(state.user.role));
    return;
  }
  if (def.roles && !def.roles.includes(state.user.role)) {
    await ui.alertError('ไม่มีสิทธิ์เข้าถึง', 'คุณไม่มีสิทธิ์ใช้งานหน้านี้');
    location.replace('#' + defaultPath(state.user.role));
    return;
  }
  renderShell(path, def);
}

async function boot() {
  window.addEventListener('hashchange', route);
  window.addEventListener('lms-unauthorized', () => {
    if (state.user) {
      state.user = null;
      setCsrf(null);
      navigate('/login');
    }
  });
  window.addEventListener('lms-force-password', () => {
    if (state.user && !state.user.mustChangePassword) {
      state.user = { ...state.user, mustChangePassword: true };
      route();
    }
  });
  try {
    const data = await api('/auth/me');
    state.user = data.user;
    setCsrf(data.csrfToken);
  } catch {
    state.user = null;
    setCsrf(null);
  }
  if (!location.hash) {
    location.replace('#' + (state.user ? defaultPath(state.user.role) : '/visitor'));
  }
  await route();
}

boot();
