import express from 'express';
import { pool } from '../db.js';
import { AppError, asyncWrap, requireInt, parsePage, PAGE_SIZE } from '../errors.js';
import { audit } from '../audit.js';
import { nowSql, diffDaysCeil } from '../time.js';
import { requireAuth, requireRole } from '../middleware/security.js';

const router = express.Router();

// FR05 overdue list — admin only. Only active loans past due date.
router.get('/', requireAuth, requireRole('admin'), asyncWrap(async (req, res) => {
  const page = parsePage(req.query.page);
  const now = nowSql();
  const fromSql = `FROM loans l JOIN users u ON u.id = l.user_id
    WHERE l.returned_at IS NULL AND l.status = 'borrowed' AND l.due_at < ?`;
  const [[cnt]] = await pool.query(
    `SELECT COUNT(DISTINCT l.user_id) AS total ${fromSql}`, [now]
  );
  const total = Number(cnt.total);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const [rows] = await pool.query(
    `SELECT u.id AS userId, u.code, u.name, COUNT(*) AS overdueCount,
            MIN(l.due_at) AS earliestDue
     ${fromSql}
     GROUP BY u.id, u.code, u.name
     ORDER BY earliestDue ASC, u.id ASC
     LIMIT ? OFFSET ?`,
    [now, PAGE_SIZE, (safePage - 1) * PAGE_SIZE]
  );
  const items = rows.map((r) => ({
    userId: r.userId,
    code: r.code,
    name: r.name,
    overdueCount: Number(r.overdueCount),
    earliestDue: r.earliestDue
  }));
  res.json({ items, page: safePage, pageSize: PAGE_SIZE, total, totalPages });
}));

// Contact channels for one overdue user — admin only, no caching, audited without contact values.
router.get('/:userId/contact', requireAuth, requireRole('admin'), asyncWrap(async (req, res) => {
  const userId = requireInt(req.params.userId, 'รหัสผู้ใช้');
  const now = nowSql();
  const [u] = await pool.query(
    "SELECT id, code, name, phone, email FROM users WHERE id = ? AND role = 'student'",
    [userId]
  );
  if (u.length === 0) throw new AppError(404, 'ไม่พบผู้ใช้', 'NOT_FOUND');
  const [loans] = await pool.query(
    `SELECT l.id AS loanId, b.title, c.copy_code AS copyCode, l.borrowed_at AS borrowedAt,
            l.due_at AS dueAt, DATEDIFF(?, l.due_at) AS overdueDays
     FROM loans l JOIN book_copies c ON c.id = l.copy_id JOIN books b ON b.id = c.book_id
     WHERE l.user_id = ? AND l.returned_at IS NULL AND l.status = 'borrowed' AND l.due_at < ?
     ORDER BY l.due_at ASC`,
    [now, userId, now]
  );
  if (loans.length === 0) {
    throw new AppError(404, 'ผู้ใช้นี้ไม่มีรายการเกินกำหนด', 'NOT_FOUND');
  }
  await audit(null, { actor: req.user, action: 'view_overdue_contact', targetType: 'user', targetId: userId, result: 'success' });
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    user: { id: u[0].id, code: u[0].code, name: u[0].name, phone: u[0].phone, email: u[0].email },
    loans: loans.map((l) => ({
      loanId: l.loanId, title: l.title, copyCode: l.copyCode,
      borrowedAt: l.borrowedAt, dueAt: l.dueAt, overdueDays: Math.max(0, Number(l.overdueDays))
    }))
  });
}));

export default router;
