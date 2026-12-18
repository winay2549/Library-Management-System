import express from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { pool, withTransaction } from '../db.js';
import { config } from '../config.js';
import { AppError, asyncWrap, requireString, optionalString } from '../errors.js';
import { audit } from '../audit.js';
import { nowSql, todayKey, addMinutesSql } from '../time.js';
import {
  setSessionCookie, clearSessionCookie, sha256, SESSION_COOKIE, parseCookies,
  requireAuth, requireCsrf, rateLimit
} from '../middleware/security.js';

const router = express.Router();

function newSessionToken() {
  return crypto.randomBytes(32).toString('hex');
}

export async function generateMemberCode(conn) {
  const day = todayKey();
  const isoDate = `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`;
  await conn.query(
    'INSERT IGNORE INTO member_counters (counter_date, last_seq) VALUES (?, 0)',
    [isoDate]
  );
  const [rows] = await conn.query(
    'SELECT last_seq FROM member_counters WHERE counter_date = ? FOR UPDATE',
    [isoDate]
  );
  const last = Number(rows[0].last_seq);
  if (last >= 9999) {
    throw new AppError(409, 'ลำดับรหัสสมาชิกของวันนี้ครบ 9999 แล้ว กรุณาติดต่อเจ้าหน้าที่', 'CODE_EXHAUSTED');
  }
  const next = last + 1;
  await conn.query('UPDATE member_counters SET last_seq = ? WHERE counter_date = ?', [next, isoDate]);
  return `${day}${String(next).padStart(4, '0')}`;
}

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyPrefix: 'login',
  keyFn: (req) => `${req.ip}:${String(req.body?.identifier || '').toLowerCase().slice(0, 40)}`
});

router.post('/login', loginLimiter, asyncWrap(async (req, res) => {
  const identifier = requireString(req.body?.identifier, 'รหัสผู้ใช้', { min: 1, max: 64 });
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!password || password.length > 200) throw new AppError(400, 'กรุณากรอกรหัสผ่าน', 'VALIDATION');

  const [rows] = await pool.query(
    'SELECT id, code, name, role, password_hash, is_active, must_change_password FROM users WHERE code = ? LIMIT 1',
    [identifier]
  );
  const user = rows[0];
  const hash = user ? user.password_hash : '$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidin';
  const ok = await bcrypt.compare(password, hash);
  if (!user || !ok || !user.is_active) {
    await audit(null, { actor: null, action: 'login', targetType: 'user', targetId: identifier.slice(0, 40), result: 'failure' });
    throw new AppError(401, 'รหัสผู้ใช้หรือรหัสผ่านไม่ถูกต้อง', 'LOGIN_FAILED');
  }

  const mustChange = Number(user.must_change_password) === 1;
  if (mustChange) {
    // A temporary password must still have an active, unexpired one-time record.
    const [resets] = await pool.query(
      `SELECT id FROM password_resets
       WHERE user_id = ? AND used_at IS NULL AND revoked_at IS NULL AND expires_at > ?
       ORDER BY id DESC LIMIT 1`,
      [user.id, nowSql()]
    );
    if (resets.length === 0) {
      await audit(null, { actor: { id: user.id, role: user.role }, action: 'login', targetType: 'user', targetId: user.id, result: 'temp_expired' });
      throw new AppError(401, 'รหัสผ่านชั่วคราวหมดอายุ กรุณาติดต่อเจ้าหน้าที่', 'TEMP_EXPIRED');
    }
  }

  const token = newSessionToken();
  const csrfToken = crypto.randomBytes(32).toString('hex');
  const ttlMs = config.sessionTtlHours * 60 * 60 * 1000;
  const expiresAt = addMinutesSql(config.sessionTtlHours * 60);
  await pool.query(
    'INSERT INTO sessions (id, user_id, csrf_token, expires_at, created_at) VALUES (?, ?, ?, ?, ?)',
    [sha256(token), user.id, csrfToken, expiresAt, nowSql()]
  );
  setSessionCookie(res, token, ttlMs);
  res.setHeader('Cache-Control', 'no-store');
  await audit(null, { actor: user, action: 'login', targetType: 'user', targetId: user.id, result: 'success', meta: mustChange ? 'temp_password' : null });
  res.json({
    user: { id: user.id, code: user.code, name: user.name, role: user.role, mustChangePassword: mustChange },
    csrfToken
  });
}));

router.post('/logout', requireAuth, requireCsrf, asyncWrap(async (req, res) => {
  await pool.query('DELETE FROM sessions WHERE id = ?', [req.session.id]);
  clearSessionCookie(res);
  res.json({ ok: true });
}));

router.get('/me', requireAuth, asyncWrap(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ user: req.user, csrfToken: req.session.csrfToken });
}));

router.get('/profile', requireAuth, asyncWrap(async (req, res) => {
  const [rows] = await pool.query(
    'SELECT id, code, name, role, email, phone FROM users WHERE id = ? LIMIT 1',
    [req.user.id]
  );
  if (rows.length === 0) throw new AppError(404, 'ไม่พบบัญชีผู้ใช้', 'NOT_FOUND');
  res.setHeader('Cache-Control', 'no-store');
  res.json({ user: rows[0] });
}));

// Users edit their own name and contact channels (role and code cannot be changed here).
router.put('/profile', requireAuth, requireCsrf, asyncWrap(async (req, res) => {
  const name = requireString(req.body?.name, 'ชื่อ–นามสกุล', { min: 2, max: 100 });
  const email = optionalString(req.body?.email, 'อีเมล', { max: 190 });
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError(400, 'กรุณากรอกอีเมลให้ถูกต้อง', 'VALIDATION');
  }
  const phone = optionalString(req.body?.phone, 'ช่องทางติดต่อ', { max: 30 });
  if (phone && !/^[0-9+\-\s]{9,20}$/.test(phone)) {
    throw new AppError(400, 'กรุณากรอกเบอร์โทรศัพท์ให้ถูกต้อง', 'VALIDATION');
  }
  await pool.query(
    'UPDATE users SET name = ?, email = ?, phone = ?, updated_at = ? WHERE id = ?',
    [name, email, phone, nowSql(), req.user.id]
  );
  await audit(null, { actor: req.user, action: 'update_profile', targetType: 'user', targetId: req.user.id, result: 'success' });
  res.setHeader('Cache-Control', 'no-store');
  res.json({ user: { id: req.user.id, code: req.user.code, name, role: req.user.role, email, phone, mustChangePassword: req.user.mustChangePassword } });
}));

const changePasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyPrefix: 'change-password',
  keyFn: (req) => String(req.user?.id || req.ip)
});

// Normal change requires the current password.
// When must_change_password = 1 (temporary password), the authenticated user sets a new
// password directly — the temporary password is not requested again — and the one-time
// record is consumed atomically so concurrent requests succeed only once.
router.post('/change-password', requireAuth, requireCsrf, changePasswordLimiter, asyncWrap(async (req, res) => {
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (newPassword.length < 8 || newPassword.length > 72) {
    throw new AppError(400, 'รหัสผ่านใหม่ต้องมีความยาว 8–72 ตัวอักษร', 'VALIDATION');
  }
  const now = nowSql();
  const newHash = await bcrypt.hash(newPassword, config.bcryptRounds);

  await withTransaction(async (conn) => {
    const [rows] = await conn.query(
      'SELECT id, role, password_hash, must_change_password, is_active FROM users WHERE id = ? FOR UPDATE',
      [req.user.id]
    );
    if (rows.length === 0 || !rows[0].is_active) throw new AppError(401, 'กรุณาเข้าสู่ระบบใหม่', 'UNAUTHENTICATED');
    const user = rows[0];

    if (Number(user.must_change_password) === 1) {
      const [resets] = await conn.query(
        `SELECT id, expires_at FROM password_resets
         WHERE user_id = ? AND used_at IS NULL AND revoked_at IS NULL
         ORDER BY id DESC LIMIT 1 FOR UPDATE`,
        [user.id]
      );
      if (resets.length === 0 || resets[0].expires_at <= now) {
        throw new AppError(400, 'รหัสผ่านชั่วคราวหมดอายุ กรุณาติดต่อเจ้าหน้าที่', 'TEMP_EXPIRED');
      }
      const [updReset] = await conn.query(
        'UPDATE password_resets SET used_at = ? WHERE id = ? AND used_at IS NULL',
        [now, resets[0].id]
      );
      if (updReset.affectedRows !== 1) throw new AppError(400, 'รหัสผ่านชั่วคราวถูกใช้งานแล้ว', 'TEMP_USED');
      await conn.query(
        'UPDATE password_resets SET revoked_at = ? WHERE user_id = ? AND used_at IS NULL AND revoked_at IS NULL',
        [now, user.id]
      );
      await conn.query(
        'UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE id = ?',
        [newHash, now, user.id]
      );
      await audit(conn, { actor: { id: user.id, role: user.role }, action: 'change_temp_password', targetType: 'user', targetId: user.id, result: 'success' });
    } else {
      const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
      if (!currentPassword || currentPassword.length > 200) {
        throw new AppError(400, 'กรุณากรอกรหัสผ่านปัจจุบัน', 'VALIDATION');
      }
      const ok = await bcrypt.compare(currentPassword, user.password_hash);
      if (!ok) throw new AppError(400, 'รหัสผ่านปัจจุบันไม่ถูกต้อง', 'WRONG_PASSWORD');
      await conn.query(
        'UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?',
        [newHash, now, user.id]
      );
      await audit(conn, { actor: { id: user.id, role: user.role }, action: 'change_password', targetType: 'user', targetId: user.id, result: 'success' });
    }

    // Keep the current session; sign out every other session.
    await conn.query('DELETE FROM sessions WHERE user_id = ? AND id <> ?', [user.id, req.session.id]);
    // Other sessions of the same user could not be tracked here; the current one stays valid.
  });

  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true });
}));

router.post('/register', rateLimit({
  windowMs: 15 * 60 * 1000, max: 20, keyPrefix: 'register', keyFn: (req) => req.ip
}), asyncWrap(async (req, res) => {
  const name = requireString(req.body?.name, 'ชื่อ–นามสกุล', { min: 2, max: 100 });
  const phone = requireString(req.body?.phone, 'ช่องทางติดต่อ', { min: 9, max: 20 });
  if (!/^[0-9+\-\s]{9,20}$/.test(phone)) throw new AppError(400, 'กรุณากรอกเบอร์โทรศัพท์ให้ถูกต้อง', 'VALIDATION');
  const emailRaw = req.body?.email;
  let email = null;
  if (emailRaw !== undefined && emailRaw !== null && String(emailRaw).trim() !== '') {
    email = String(emailRaw).trim();
    if (email.length > 190 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new AppError(400, 'กรุณากรอกอีเมลให้ถูกต้อง', 'VALIDATION');
    }
  }
  if (req.body?.consent !== true) {
    throw new AppError(400, 'กรุณายอมรับการนำข้อมูลไปใช้ในการสมัครสมาชิก', 'CONSENT_REQUIRED');
  }
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (password.length < 8 || password.length > 72) {
    throw new AppError(400, 'รหัสผ่านต้องมีความยาว 8–72 ตัวอักษร', 'VALIDATION');
  }
  const passwordHash = await bcrypt.hash(password, config.bcryptRounds);
  const now = nowSql();

  const result = await withTransaction(async (conn) => {
    const code = await generateMemberCode(conn);
    const [ins] = await conn.query(
      `INSERT INTO users (code, name, role, email, phone, password_hash, consented_at, created_at, updated_at)
       VALUES (?, ?, 'student', ?, ?, ?, ?, ?, ?)`,
      [code, name, email, phone, passwordHash, now, now, now]
    );
    return { id: ins.insertId, code };
  });

  await audit(null, { actor: null, action: 'register', targetType: 'user', targetId: result.id, result: 'success' });
  res.status(201).json({ code: result.code, name });
}));

router.post('/session-check', (req, res) => {
  const cookies = parseCookies(req.headers.cookie);
  res.json({ hasCookie: Boolean(cookies[SESSION_COOKIE]) });
});

export default router;
