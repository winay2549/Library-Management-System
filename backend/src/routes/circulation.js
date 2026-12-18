import express from 'express';
import { pool, withTransaction } from '../db.js';
import { AppError, asyncWrap, requireString } from '../errors.js';
import { audit } from '../audit.js';
import { nowSql, addDaysSql, diffDaysCeil } from '../time.js';
import { requireAuth, requireRole } from '../middleware/security.js';

const router = express.Router();

async function readSetting(key, fallback) {
  const [rows] = await pool.query('SELECT svalue FROM settings WHERE skey = ?', [key]);
  if (rows.length === 0) return fallback;
  const n = Number(rows[0].svalue);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

// GET /api/circulation/lookup?userCode=&copyCode=  (librarian preview)
router.get('/lookup', requireAuth, requireRole('librarian'), asyncWrap(async (req, res) => {
  const userCode = String(req.query.userCode || '').trim();
  const copyCode = String(req.query.copyCode || '').trim();
  const out = { user: null, copy: null, activeLoan: null, maxLoans: await readSetting('max_loans', 5) };
  if (userCode) {
    const [u] = await pool.query(
      `SELECT u.id, u.code, u.name, u.role, u.is_active,
              (SELECT COUNT(*) FROM loans l WHERE l.user_id = u.id AND l.status = 'borrowed') AS active_loans
       FROM users u WHERE u.code = ? LIMIT 1`,
      [userCode]
    );
    if (u.length && u[0].role === 'student' && u[0].is_active) {
      out.user = { code: u[0].code, name: u[0].name, activeLoans: Number(u[0].active_loans) };
    } else if (u.length) {
      out.user = { code: u[0].code, name: u[0].name, role: u[0].role, invalid: true };
    }
  }
  if (copyCode) {
    const [c] = await pool.query(
      `SELECT c.id, c.copy_code AS copyCode, c.status, b.title, l.lock_name AS lockName, l.shelf_name AS shelfName
       FROM book_copies c JOIN books b ON b.id = c.book_id JOIN locations l ON l.id = c.location_id
       WHERE c.copy_code = ? LIMIT 1`,
      [copyCode]
    );
    if (c.length) {
      out.copy = { copyCode: c[0].copyCode, status: c[0].status, title: c[0].title, location: { lockName: c[0].lockName, shelfName: c[0].shelfName } };
    }
    const [ln] = await pool.query(
      `SELECT l.id, l.due_at AS dueAt, u.code AS userCode, u.name AS userName
       FROM loans l JOIN book_copies c ON c.id = l.copy_id JOIN users u ON u.id = l.user_id
       WHERE c.copy_code = ? AND l.status = 'borrowed' LIMIT 1`,
      [copyCode]
    );
    if (ln.length) out.activeLoan = { dueAt: ln[0].dueAt, userCode: ln[0].userCode, userName: ln[0].userName };
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json(out);
}));

// FR07 borrow — librarian only, atomic with locking user then copy.
router.post('/borrow', requireAuth, requireRole('librarian'), asyncWrap(async (req, res) => {
  const userCode = requireString(req.body?.userCode, 'รหัสผู้ใช้', { min: 1, max: 32 });
  const copyCode = requireString(req.body?.copyCode, 'รหัสหนังสือ', { min: 1, max: 32 });
  const maxLoans = await readSetting('max_loans', 5);
  const loanDays = await readSetting('loan_days', 14);
  const now = nowSql();
  const dueAt = addDaysSql(loanDays);

  const result = await withTransaction(async (conn) => {
    const [users] = await conn.query(
      'SELECT id, code, name, role, is_active FROM users WHERE code = ? FOR UPDATE',
      [userCode]
    );
    if (users.length === 0 || users[0].role !== 'student' || !users[0].is_active) {
      throw new AppError(404, 'ไม่พบผู้ใช้ที่เป็นนักเรียน/นักศึกษาที่ใช้งานได้', 'USER_NOT_FOUND');
    }
    const user = users[0];
    const [[cnt]] = await conn.query(
      "SELECT COUNT(*) AS active FROM loans WHERE user_id = ? AND status = 'borrowed'",
      [user.id]
    );
    if (Number(cnt.active) >= maxLoans) {
      throw new AppError(409, `ผู้ใช้นี้ยืมครบ ${maxLoans} เล่มแล้ว ต้องคืนก่อนจึงจะยืมเพิ่มได้`, 'LIMIT_REACHED');
    }
    const [copies] = await conn.query(
      `SELECT c.id, c.copy_code AS copyCode, c.status, b.title
       FROM book_copies c JOIN books b ON b.id = c.book_id WHERE c.copy_code = ? FOR UPDATE`,
      [copyCode]
    );
    if (copies.length === 0) throw new AppError(404, 'ไม่พบรหัสหนังสือเล่มนี้', 'COPY_NOT_FOUND');
    const copy = copies[0];
    if (copy.status !== 'available') {
      throw new AppError(409, 'หนังสือเล่มนี้ถูกยืมอยู่แล้ว ไม่สามารถยืมซ้ำได้', 'ALREADY_BORROWED');
    }
    const [[active]] = await conn.query(
      "SELECT id FROM loans WHERE copy_id = ? AND status = 'borrowed' LIMIT 1",
      [copy.id]
    );
    if (active) throw new AppError(409, 'หนังสือเล่มนี้ถูกยืมอยู่แล้ว ไม่สามารถยืมซ้ำได้', 'ALREADY_BORROWED');

    const [loans] = await conn.query(
      `INSERT INTO loans (copy_id, user_id, borrowed_by, borrowed_at, due_at, status)
       VALUES (?, ?, ?, ?, ?, 'borrowed')`,
      [copy.id, user.id, req.user.id, now, dueAt]
    );
    await conn.query(
      "UPDATE book_copies SET status = 'borrowed', updated_at = ? WHERE id = ?",
      [now, copy.id]
    );
    await audit(conn, {
      actor: req.user, action: 'borrow', targetType: 'loan', targetId: loans.insertId,
      result: 'success', meta: `copy=${copy.copyCode}`
    });
    return { loanId: loans.insertId, user: { code: user.code, name: user.name }, copy: { code: copy.copyCode, title: copy.title }, borrowedAt: now, dueAt };
  });

  res.status(201).json(result);
}));

// FR07 return — must match the same user and copy, updates returned_at once.
router.post('/return', requireAuth, requireRole('librarian'), asyncWrap(async (req, res) => {
  const userCode = requireString(req.body?.userCode, 'รหัสผู้ใช้', { min: 1, max: 32 });
  const copyCode = requireString(req.body?.copyCode, 'รหัสหนังสือ', { min: 1, max: 32 });
  const now = nowSql();

  const result = await withTransaction(async (conn) => {
    const [users] = await conn.query(
      'SELECT id, code, name, role, is_active FROM users WHERE code = ? FOR UPDATE',
      [userCode]
    );
    if (users.length === 0 || users[0].role !== 'student') {
      throw new AppError(404, 'ไม่พบผู้ใช้ที่เป็นนักเรียน/นักศึกษา', 'USER_NOT_FOUND');
    }
    const user = users[0];
    const [copies] = await conn.query(
      `SELECT c.id, c.copy_code AS copyCode, c.status, b.title
       FROM book_copies c JOIN books b ON b.id = c.book_id WHERE c.copy_code = ? FOR UPDATE`,
      [copyCode]
    );
    if (copies.length === 0) throw new AppError(404, 'ไม่พบรหัสหนังสือเล่มนี้', 'COPY_NOT_FOUND');
    const copy = copies[0];

    const [loans] = await conn.query(
      "SELECT id, user_id, borrowed_at, due_at FROM loans WHERE copy_id = ? AND status = 'borrowed' ORDER BY id DESC LIMIT 1 FOR UPDATE",
      [copy.id]
    );
    if (loans.length === 0) {
      throw new AppError(409, 'ไม่พบรายการยืมที่ยังไม่คืนสำหรับหนังสือเล่มนี้', 'NOT_BORROWED');
    }
    const loan = loans[0];
    if (loan.user_id !== user.id) {
      throw new AppError(409, 'หนังสือเล่มนี้ยืมโดยผู้ใช้อื่น ไม่สามารถคืนให้ผู้ใช้นี้ได้', 'WRONG_USER');
    }
    const [upd] = await conn.query(
      "UPDATE loans SET returned_at = ?, returned_by = ?, status = 'returned' WHERE id = ? AND returned_at IS NULL",
      [now, req.user.id, loan.id]
    );
    if (upd.affectedRows !== 1) throw new AppError(409, 'รายการนี้ถูกคืนแล้ว', 'ALREADY_RETURNED');
    await conn.query("UPDATE book_copies SET status = 'available', updated_at = ? WHERE id = ?", [now, copy.id]);
    await audit(conn, {
      actor: req.user, action: 'return', targetType: 'loan', targetId: loan.id,
      result: 'success', meta: `copy=${copy.copyCode}`
    });
    const overdueDays = loan.due_at < now ? diffDaysCeil(loan.due_at, now) : 0;
    return {
      loanId: loan.id,
      user: { code: user.code, name: user.name },
      copy: { code: copy.copyCode, title: copy.title },
      returnedAt: now,
      dueAt: loan.due_at,
      overdueDays
    };
  });

  res.json(result);
}));

export default router;
