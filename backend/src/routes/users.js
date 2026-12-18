import express from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { pool, withTransaction } from '../db.js';
import { config } from '../config.js';
import {
  AppError, asyncWrap, requireString, optionalString, requireInt,
  parsePage, parseIdArray, escapeLike, PAGE_SIZE
} from '../errors.js';
import { audit } from '../audit.js';
import { nowSql, addMinutesSql } from '../time.js';
import { requireAuth, requireRole, rateLimit } from '../middleware/security.js';
import { generateMemberCode } from './auth.js';

const router = express.Router();
const TEMP_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateTempCode(length = 10) {
  let out = '';
  for (let i = 0; i < length; i += 1) out += TEMP_ALPHABET[crypto.randomInt(TEMP_ALPHABET.length)];
  return out;
}

function assertCanManageTarget(actor, target) {
  if (actor.role === 'admin') return;
  if (actor.role === 'librarian' && target.role === 'student') return;
  throw new AppError(403, 'คุณไม่มีสิทธิ์จัดการบัญชีนี้', 'FORBIDDEN');
}

// GET /api/users?role=&q=&page=
router.get('/', requireAuth, requireRole('admin', 'librarian'), asyncWrap(async (req, res) => {
  const requestedRole = req.query.role ? String(req.query.role) : '';
  const validRoles = ['admin', 'librarian', 'student'];
  if (requestedRole && !validRoles.includes(requestedRole)) {
    throw new AppError(400, 'บทบาทไม่ถูกต้อง', 'VALIDATION');
  }
  let role = requestedRole || null;
  if (req.user.role === 'librarian') {
    if (role && role !== 'student') throw new AppError(403, 'บรรณารักษ์ดูได้เฉพาะบัญชีนักเรียน/นักศึกษา', 'FORBIDDEN');
    role = 'student';
  }
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  const page = parsePage(req.query.page);
  const where = [];
  const params = [];
  if (role) { where.push('role = ?'); params.push(role); }
  if (q) {
    const like = `%${escapeLike(q)}%`;
    where.push('(code LIKE ? OR name LIKE ?)');
    params.push(like, like);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [[cnt]] = await pool.query(`SELECT COUNT(*) AS total FROM users ${whereSql}`, params);
  const total = Number(cnt.total);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const isAdmin = req.user.role === 'admin';
  const cols = isAdmin
    ? 'id, code, name, role, email, phone, must_change_password, created_at'
    : 'id, code, name, role, must_change_password, created_at';
  const [rows] = await pool.query(
    `SELECT ${cols} FROM users ${whereSql} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
    [...params, PAGE_SIZE, (safePage - 1) * PAGE_SIZE]
  );
  res.json({ items: rows, page: safePage, pageSize: PAGE_SIZE, total, totalPages });
}));

// POST /api/users
router.post('/', requireAuth, requireRole('admin', 'librarian'), asyncWrap(async (req, res) => {
  const role = String(req.body?.role || '');
  if (!['admin', 'librarian', 'student'].includes(role)) {
    throw new AppError(400, 'กรุณาเลือกบทบาท', 'VALIDATION');
  }
  assertCanManageTarget(req.user, { role });
  const name = requireString(req.body?.name, 'ชื่อ–นามสกุล', { min: 2, max: 100 });
  const email = optionalString(req.body?.email, 'อีเมล', { max: 190 });
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError(400, 'กรุณากรอกอีเมลให้ถูกต้อง', 'VALIDATION');
  }
  const phone = optionalString(req.body?.phone, 'ช่องทางติดต่อ', { max: 30 });
  const providedPassword = req.body?.password;
  let passwordHash;
  let tempPassword = null;
  if (providedPassword !== undefined && providedPassword !== null && providedPassword !== '') {
    if (typeof providedPassword !== 'string' || providedPassword.length < 8 || providedPassword.length > 72) {
      throw new AppError(400, 'รหัสผ่านต้องมีความยาว 8–72 ตัวอักษร', 'VALIDATION');
    }
    passwordHash = await bcrypt.hash(providedPassword, config.bcryptRounds);
  } else {
    // Temporary password works for one login and forces an immediate password change.
    tempPassword = generateTempCode();
    passwordHash = await bcrypt.hash(tempPassword, config.bcryptRounds);
  }
  const now = nowSql();
  const expiresAt = addMinutesSql(config.resetTtlMinutes);

  const created = await withTransaction(async (conn) => {
    let code;
    if (role === 'student') {
      const rawCode = optionalString(req.body?.code, 'รหัสผู้ใช้', { max: 32 });
      if (rawCode) {
        if (!/^[A-Za-z0-9-]{4,32}$/.test(rawCode)) {
          throw new AppError(400, 'รหัสผู้ใช้ต้องเป็นตัวอักษรหรือตัวเลข 4–32 ตัว', 'VALIDATION');
        }
        const [dup] = await conn.query('SELECT id FROM users WHERE code = ? LIMIT 1', [rawCode]);
        if (dup.length) throw new AppError(409, 'รหัสผู้ใช้นี้มีอยู่แล้ว', 'DUPLICATE');
        code = rawCode;
      } else {
        code = await generateMemberCode(conn);
      }
    } else {
      code = requireString(req.body?.code, 'ชื่อผู้ใช้', { min: 3, max: 32 });
      if (!/^[A-Za-z0-9._-]{3,32}$/.test(code)) {
        throw new AppError(400, 'ชื่อผู้ใช้ต้องเป็น a-z, A-Z, 0-9, จุด, ขีดกลาง หรือขีดล่าง 3–32 ตัว', 'VALIDATION');
      }
      const [dup] = await conn.query('SELECT id FROM users WHERE code = ? LIMIT 1', [code]);
      if (dup.length) throw new AppError(409, 'ชื่อผู้ใช้นี้มีอยู่แล้ว', 'DUPLICATE');
    }
    const [ins] = await conn.query(
      `INSERT INTO users (code, name, role, email, phone, password_hash, must_change_password, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [code, name, role, email, phone, passwordHash, tempPassword ? 1 : 0, now, now]
    );
    if (tempPassword) {
      const hash = await bcrypt.hash(tempPassword, config.bcryptRounds);
      await conn.query(
        `INSERT INTO password_resets (user_id, code_hash, expires_at, created_by, created_at)
         VALUES (?, ?, ?, ?, ?)`,
        [ins.insertId, hash, expiresAt, req.user.id, now]
      );
    }
    await audit(conn, {
      actor: req.user, action: 'create_user', targetType: 'user', targetId: ins.insertId,
      result: 'success', meta: `role=${role}`
    });
    return { id: ins.insertId, code, name, role };
  });

  res.setHeader('Cache-Control', 'no-store');
  res.status(201).json(tempPassword ? { ...created, tempPassword, expiresAt } : created);
}));

// POST /api/users/bulk-delete  { ids: [] }
router.post('/bulk-delete', requireAuth, requireRole('admin', 'librarian'), asyncWrap(async (req, res) => {
  const ids = parseIdArray(req.body?.ids);
  const deleted = await withTransaction(async (conn) => {
    const [targets] = await conn.query('SELECT id, code, role FROM users WHERE id IN (?) FOR UPDATE', [ids]);
    if (targets.length !== ids.length) throw new AppError(404, 'ไม่พบบัญชีผู้ใช้บางรายการ', 'NOT_FOUND');
    for (const t of targets) {
      assertCanManageTarget(req.user, t);
      if (t.id === req.user.id) throw new AppError(409, 'ไม่สามารถลบบัญชีของตนเองได้', 'CONFLICT');
    }
    const [loanRows] = await conn.query('SELECT DISTINCT user_id FROM loans WHERE user_id IN (?) LIMIT 1', [ids]);
    if (loanRows.length > 0) {
      throw new AppError(409, 'บัญชีที่เลือกมีประวัติการยืม–คืน ไม่สามารถลบได้', 'HAS_HISTORY');
    }
    await conn.query('DELETE FROM users WHERE id IN (?)', [ids]);
    for (const t of targets) {
      await audit(conn, { actor: req.user, action: 'delete_user', targetType: 'user', targetId: t.id, result: 'success' });
    }
    return targets.length;
  });
  res.json({ deleted });
}));

const resetLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 30,
  keyPrefix: 'reset',
  keyFn: (req) => `${req.user?.id || 'anon'}:${req.params.id}`
});

// POST /api/users/:id/reset-password
router.post('/:id/reset-password', requireAuth, requireRole('admin', 'librarian'), resetLimiter, asyncWrap(async (req, res) => {
  const id = requireInt(req.params.id, 'รหัสบัญชี');
  const now = nowSql();
  const expiresAt = addMinutesSql(config.resetTtlMinutes);
  const tempPassword = generateTempCode();
  const codeHash = await bcrypt.hash(tempPassword, config.bcryptRounds);

  await withTransaction(async (conn) => {
    const [rows] = await conn.query('SELECT id, code, role FROM users WHERE id = ? FOR UPDATE', [id]);
    if (rows.length === 0) throw new AppError(404, 'ไม่พบบัญชีผู้ใช้', 'NOT_FOUND');
    const target = rows[0];
    assertCanManageTarget(req.user, target);
    // Revoke all previous unused codes so only the newest one works.
    await conn.query(
      'UPDATE password_resets SET revoked_at = ? WHERE user_id = ? AND used_at IS NULL AND revoked_at IS NULL',
      [now, id]
    );
    await conn.query(
      `INSERT INTO password_resets (user_id, code_hash, expires_at, created_by, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      [id, codeHash, expiresAt, req.user.id, now]
    );
        // Old password stops working immediately; the temporary password works for one login
    // and the user must set a new password right after signing in.
    await conn.query(
      'UPDATE users SET password_hash = ?, must_change_password = 1, updated_at = ? WHERE id = ?',
      [codeHash, now, id]
    );
    await conn.query('DELETE FROM sessions WHERE user_id = ?', [id]);
    await audit(conn, { actor: req.user, action: 'reset_password', targetType: 'user', targetId: id, result: 'success' });
  });

  res.setHeader('Cache-Control', 'no-store');
  res.json({ tempPassword, expiresAt });
}));

// DELETE /api/users/:id
router.delete('/:id', requireAuth, requireRole('admin', 'librarian'), asyncWrap(async (req, res) => {
  const id = requireInt(req.params.id, 'รหัสบัญชี');
  await withTransaction(async (conn) => {
    const [rows] = await conn.query('SELECT id, code, role FROM users WHERE id = ? FOR UPDATE', [id]);
    if (rows.length === 0) throw new AppError(404, 'ไม่พบบัญชีผู้ใช้', 'NOT_FOUND');
    assertCanManageTarget(req.user, rows[0]);
    if (id === req.user.id) throw new AppError(409, 'ไม่สามารถลบบัญชีของตนเองได้', 'CONFLICT');
    const [loanRows] = await conn.query('SELECT id FROM loans WHERE user_id = ? LIMIT 1', [id]);
    if (loanRows.length > 0) {
      throw new AppError(409, 'บัญชีนี้มีประวัติการยืม–คืน ไม่สามารถลบได้', 'HAS_HISTORY');
    }
    await conn.query('DELETE FROM users WHERE id = ?', [id]);
    await audit(conn, { actor: req.user, action: 'delete_user', targetType: 'user', targetId: id, result: 'success' });
  });
  res.json({ deleted: 1 });
}));

export default router;
