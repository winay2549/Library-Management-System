import express from 'express';
import { pool } from '../db.js';
import { AppError, asyncWrap } from '../errors.js';
import { currentMonth, monthRange } from '../time.js';
import { requireAuth, requireRole } from '../middleware/security.js';

const router = express.Router();

// FR01 dashboard stats for admin and librarian.
router.get('/', requireAuth, requireRole('admin', 'librarian'), asyncWrap(async (req, res) => {
  const month = typeof req.query.month === 'string' && req.query.month ? req.query.month : currentMonth();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw new AppError(400, 'รูปแบบเดือนไม่ถูกต้อง (YYYY-MM)', 'VALIDATION');
  }
  const { start, end, daysInMonth } = monthRange(month);

  const [[cat]] = await pool.query(
    `SELECT (SELECT COUNT(*) FROM categories_main) + (SELECT COUNT(*) FROM categories_sub) AS total`
  );
  const [[books]] = await pool.query('SELECT COUNT(*) AS total FROM book_copies');
  const [[borrowCnt]] = await pool.query(
    'SELECT COUNT(*) AS total FROM loans WHERE borrowed_at >= ? AND borrowed_at < ?',
    [start, end]
  );
  const [[returnCnt]] = await pool.query(
    'SELECT COUNT(*) AS total FROM loans WHERE returned_at IS NOT NULL AND returned_at >= ? AND returned_at < ?',
    [start, end]
  );

  // Ranking of main categories by borrow count in the selected month (same dataset for top 5 and "show more").
  const [rankRows] = await pool.query(
    `SELECT m.id, m.dcode AS code, m.name, COUNT(l.id) AS borrowCount
     FROM categories_main m
     LEFT JOIN categories_sub s ON s.main_id = m.id
     LEFT JOIN books b ON b.sub_id = s.id
     LEFT JOIN book_copies c ON c.book_id = b.id
     LEFT JOIN loans l ON l.copy_id = c.id AND l.borrowed_at >= ? AND l.borrowed_at < ?
     GROUP BY m.id, m.dcode, m.name
     ORDER BY borrowCount DESC, m.dcode ASC`,
    [start, end]
  );
  const [subRows] = await pool.query(
    `SELECT s.id, s.main_id AS mainId, s.name, COUNT(l.id) AS borrowCount
     FROM categories_sub s
     LEFT JOIN books b ON b.sub_id = s.id
     LEFT JOIN book_copies c ON c.book_id = b.id
     LEFT JOIN loans l ON l.copy_id = c.id AND l.borrowed_at >= ? AND l.borrowed_at < ?
     GROUP BY s.id, s.main_id, s.name
     ORDER BY s.name ASC`,
    [start, end]
  );
  const subsByMain = new Map();
  for (const s of subRows) {
    if (!subsByMain.has(s.mainId)) subsByMain.set(s.mainId, []);
    subsByMain.get(s.mainId).push({ id: s.id, name: s.name, borrowCount: Number(s.borrowCount) });
  }
  const topCategories = rankRows.map((r, i) => ({
    rank: i + 1,
    id: r.id,
    code: r.code,
    name: r.name,
    borrowCount: Number(r.borrowCount),
    subCategories: (subsByMain.get(r.id) || []).sort((a, b) => b.borrowCount - a.borrowCount || a.name.localeCompare(b.name, 'th'))
  }));

  const [borrowDaily] = await pool.query(
    `SELECT DATE_FORMAT(borrowed_at, '%Y-%m-%d') AS d, COUNT(*) AS total
     FROM loans WHERE borrowed_at >= ? AND borrowed_at < ? GROUP BY d`,
    [start, end]
  );
  const [returnDaily] = await pool.query(
    `SELECT DATE_FORMAT(returned_at, '%Y-%m-%d') AS d, COUNT(*) AS total
     FROM loans WHERE returned_at IS NOT NULL AND returned_at >= ? AND returned_at < ? GROUP BY d`,
    [start, end]
  );
  const bMap = new Map(borrowDaily.map((r) => [r.d, Number(r.total)]));
  const rMap = new Map(returnDaily.map((r) => [r.d, Number(r.total)]));
  const daily = [];
  for (let day = 1; day <= daysInMonth; day += 1) {
    const key = `${month}-${String(day).padStart(2, '0')}`;
    daily.push({ day, date: key, borrows: bMap.get(key) || 0, returns: rMap.get(key) || 0 });
  }

  res.json({
    month,
    cards: {
      categories: Number(cat.total),
      books: Number(books.total),
      borrows: Number(borrowCnt.total),
      returns: Number(returnCnt.total)
    },
    topCategories,
    daily
  });
}));

export default router;
