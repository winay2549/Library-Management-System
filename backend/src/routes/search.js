import express from 'express';
import { pool } from '../db.js';
import { asyncWrap, parsePage, escapeLike, PAGE_SIZE } from '../errors.js';
import { requireAuth, rateLimit } from '../middleware/security.js';
import { nowSql } from '../time.js';

const router = express.Router();

// Read-only catalog. No borrower or contact data is returned.
const searchCatalog = asyncWrap(async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  const page = parsePage(req.query.page);
  const now = nowSql();
  const params = [];
  let whereSql = '';
  if (q) {
    const like = `%${escapeLike(q)}%`;
    whereSql = `WHERE (b.title LIKE ? OR b.author LIKE ? OR m.name LIKE ? OR m.dcode LIKE ? OR s.name LIKE ? OR c.copy_code LIKE ? OR l.lock_name LIKE ? OR l.shelf_name LIKE ? OR CONCAT('ล็อก ', l.lock_name, ' ชั้น ', l.shelf_name) LIKE ?)`;
    const locationLike = `%${escapeLike(q.replace(/ล็อค/g, 'ล็อก'))}%`;
    params.push(like, like, like, like, like, like, like, like, locationLike);
  }
  const fromSql = `FROM book_copies c
    JOIN books b ON b.id = c.book_id
    JOIN categories_sub s ON s.id = b.sub_id
    JOIN categories_main m ON m.id = s.main_id
    JOIN locations l ON l.id = c.location_id
    LEFT JOIN loans ln ON ln.copy_id = c.id AND ln.status = 'borrowed'`;
  const [[cnt]] = await pool.query(`SELECT COUNT(*) AS total ${fromSql} ${whereSql}`, params);
  const total = Number(cnt.total);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const [rows] = await pool.query(
    `SELECT c.id AS copyId, c.copy_code AS copyCode,
            b.title, b.author, b.cover_key AS coverKey,
            m.dcode AS mainCode, m.name AS mainName,
            s.id AS subId, s.name AS subName,
            l.lock_name AS lockName, l.shelf_name AS shelfName,
            c.status,
            CASE WHEN ln.id IS NULL THEN NULL
                 WHEN ln.due_at < ? THEN 'overdue'
                 ELSE 'borrowed' END AS active_state
     ${fromSql} ${whereSql}
     ORDER BY b.title ASC, c.id ASC LIMIT ? OFFSET ?`,
    [now, ...params, PAGE_SIZE, (safePage - 1) * PAGE_SIZE]
  );
  const items = rows.map((r) => ({
    copyId: r.copyId,
    copyCode: r.copyCode,
    title: r.title,
    author: r.author,
    coverKey: r.coverKey,
    main: { code: r.mainCode, name: r.mainName },
    sub: { id: r.subId, name: r.subName },
    location: { lockName: r.lockName, shelfName: r.shelfName },
    status: r.active_state === 'overdue' ? 'overdue' : (r.active_state === 'borrowed' || r.status === 'borrowed' ? 'borrowed' : 'available')
  }));
  res.json({ items, query: q, page: safePage, pageSize: PAGE_SIZE, total, totalPages });
});

router.get('/', requireAuth, searchCatalog);
router.get('/public', rateLimit({ windowMs: 60000, max: 180, keyPrefix: 'public-catalog', keyFn: (req) => req.ip }), searchCatalog);

export default router;
