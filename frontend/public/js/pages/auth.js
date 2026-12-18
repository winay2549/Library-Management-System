import { api } from '../api.js';
import * as ui from '../ui.js';

function defaultPath(role) {
  return role === 'student' ? '/search' : '/dashboard';
}

export async function renderLogin(container, ctx) {
  document.title = 'เข้าสู่ระบบ | ระบบห้องสมุด';
  container.innerHTML = `
    <div class="auth-wrap">
      <div class="auth-card">
        <div class="auth-brand">
          <div class="brand-mark" aria-hidden="true">📚</div>
          <div>
            <h1>ระบบห้องสมุด</h1>
            <p>ระบบยืม–คืนหนังสือสำหรับสถานศึกษา</p>
          </div>
        </div>
        <form id="login-form" novalidate>
          <div class="field">
            <label for="login-id">รหัสผู้ใช้ / รหัสนักเรียน</label>
            <input id="login-id" name="identifier" type="text" autocomplete="username" maxlength="64" required>
          </div>
          <div class="field">
            <label for="login-pass">รหัสผ่าน</label>
            <input id="login-pass" name="password" type="password" autocomplete="current-password" maxlength="72" required>
          </div>
          <button type="submit" class="btn btn-primary btn-block" id="login-submit">เข้าสู่ระบบ</button>
        </form>
        <div class="auth-links">
          <a href="#/register">สมัครสมาชิกใหม่</a>
          <a class="guest-link" href="#/visitor">ค้นหาหนังสือโดยไม่เข้าสู่ระบบ</a>
        </div>
      </div>
    </div>`;

  const form = container.querySelector('#login-form');
  const btn = container.querySelector('#login-submit');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const identifier = form.identifier.value.trim();
    const password = form.password.value;
    if (!identifier || !password) {
      await ui.alertWarning('ข้อมูลไม่ครบ', 'กรุณากรอกรหัสผู้ใช้และรหัสผ่าน');
      return;
    }
    ui.setBusy(btn, true, 'กำลังเข้าสู่ระบบ...');
    try {
      const data = await api('/auth/login', { method: 'POST', body: { identifier, password } });
      ctx.setSession(data.user, data.csrfToken);
      ctx.navigate(defaultPath(data.user.role));
    } catch (err) {
      await ui.alertError('เข้าสู่ระบบไม่สำเร็จ', err.message);
    } finally {
      ui.setBusy(btn, false);
    }
  });

}

export async function renderRegister(container, ctx) {
  document.title = 'สมัครสมาชิก | ระบบห้องสมุด';
  container.innerHTML = `
    <div class="auth-wrap">
      <div class="auth-card" style="max-width:470px">
        <div class="auth-brand">
          <div class="brand-mark" aria-hidden="true">📚</div>
          <div>
            <h1>สมัครสมาชิก</h1>
            <p>สำหรับนักเรียน/นักศึกษา รับรหัสสมาชิกอัตโนมัติ</p>
          </div>
        </div>
        <form id="reg-form" novalidate>
          <div class="field">
            <label for="reg-name">ชื่อ–นามสกุล</label>
            <input id="reg-name" type="text" maxlength="100" autocomplete="name" required>
          </div>
          <div class="field">
            <label for="reg-phone">เบอร์โทรศัพท์ (ช่องทางติดต่อ)</label>
            <input id="reg-phone" type="tel" maxlength="20" autocomplete="tel" required>
          </div>
          <div class="field">
            <label for="reg-email">อีเมล (ไม่บังคับ)</label>
            <input id="reg-email" type="email" maxlength="190" autocomplete="email">
          </div>
          <div class="field">
            <label for="reg-pass">รหัสผ่าน (8–72 ตัวอักษร)</label>
            <input id="reg-pass" type="password" maxlength="72" autocomplete="new-password" required>
          </div>
          <div class="field">
            <label for="reg-confirm">ยืนยันรหัสผ่าน</label>
            <input id="reg-confirm" type="password" maxlength="72" autocomplete="new-password" required>
          </div>
          <div class="field">
            <div class="checkbox-row">
              <input id="reg-consent" type="checkbox">
              <label for="reg-consent">ข้าพเจ้ายอมรับการนำข้อมูลของข้าพเจ้าไปใช้ในการสมัครสมาชิกและบริหารงานห้องสมุด</label>
            </div>
          </div>
          <button type="submit" class="btn btn-primary btn-block" id="reg-submit">สมัครสมาชิก</button>
        </form>
        <div class="auth-links">
          <a href="#/login">← กลับหน้าเข้าสู่ระบบ</a>
          <a class="guest-link" href="#/visitor">ค้นหาหนังสือโดยไม่เข้าสู่ระบบ</a>
        </div>
      </div>
    </div>`;

  const form = container.querySelector('#reg-form');
  const btn = container.querySelector('#reg-submit');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = form.querySelector('#reg-name').value.trim();
    const phone = form.querySelector('#reg-phone').value.trim();
    const email = form.querySelector('#reg-email').value.trim();
    const password = form.querySelector('#reg-pass').value;
    const confirmPass = form.querySelector('#reg-confirm').value;
    const consent = form.querySelector('#reg-consent').checked;

    if (!name || !phone) {
      await ui.alertWarning('ข้อมูลไม่ครบ', 'กรุณากรอกชื่อ–นามสกุลและเบอร์โทรศัพท์');
      return;
    }
    if (password.length < 8) {
      await ui.alertWarning('รหัสผ่านสั้นเกินไป', 'รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร');
      return;
    }
    if (password !== confirmPass) {
      await ui.alertWarning('รหัสผ่านไม่ตรงกัน', 'กรุณายืนยันรหัสผ่านให้ตรงกัน');
      return;
    }
    if (!consent) {
      await ui.alertWarning('กรุณายอมรับก่อนสมัคร', 'ต้องยอมรับการนำข้อมูลไปใช้ในการสมัครสมาชิกก่อนจึงจะสมัครได้');
      form.querySelector('#reg-consent').focus();
      return;
    }
    ui.setBusy(btn, true, 'กำลังสมัครสมาชิก...');
    try {
      const data = await api('/auth/register', { method: 'POST', body: { name, phone, email: email || undefined, password, consent: true } });
      const res = await Swal.fire({
        ...ui.SWAL_BASE,
        icon: 'success',
        title: 'สมัครสมาชิกสำเร็จ',
        html: `<p style="margin:0 0 8px">รหัสสมาชิกของคุณคือ</p>
               <div style="font-family:ui-monospace,Consolas,monospace;font-size:24px;font-weight:800;letter-spacing:2px;color:#1D4ED8;background:#EFF6FF;border:2px dashed #2563EB;border-radius:10px;padding:10px">${ui.esc(data.code)}</div>
               <p style="margin:12px 0 0;font-size:13px;color:#475569">กรุณาจดรหัสนี้ไว้สำหรับเข้าสู่ระบบ</p>`,
        confirmButtonText: 'ไปหน้าเข้าสู่ระบบ',
        allowOutsideClick: false
      });
      if (res.isConfirmed) ctx.navigate('/login');
    } catch (err) {
      await ui.alertError('สมัครสมาชิกไม่สำเร็จ', err.message);
    } finally {
      ui.setBusy(btn, false);
    }
  });
}
