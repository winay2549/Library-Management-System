import express from 'express';
import { pool, withTransaction } from '../db.js';
import {
  AppError, asyncWrap, requireString, optionalString, requireInt, parsePage, parseIdArray, escapeLike, PAGE_SIZE
} from '../errors.js';
import { audit } from '../audit.js';
import { nowSql } from '../time.js';
import { requireAuth, requireRole } from '../middleware/security.js';

const router = express.Router();

router.get('/all', requireAuth, asyncWrap(async (req, res) => {
  const [rows] = await pool.query(
    `SELECT id, lock_name AS lockName, shelf_name AS shelfName, note
     FROM locations ORDER BY lock_name ASC, shelf_name ASC`
  );
  res.json({ items: rows });
}));

router.get('/', requireAuth, requireRole('admin', 'librarian'), asyncWrap(async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  const page = parsePage(req.query.page);
  const where = [];
  const params = [];
  if (q) {
    const like = `%${escapeLike(q)}%`;
    where.push('(lock_name LIKE ? OR shelf_name LIKE ? OR note LIKE ?)');
    params.push(like, like, like);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [[cnt]] = await pool.query(`SELECT COUNT(*) AS total FROM locations ${whereSql}`, params);
  const total = Number(cnt.total);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const [rows] = await pool.query(
    `SELECT id, lock_name AS lockName, shelf_name AS shelfName, note,
            (SELECT COUNT(*) FROM book_copies c WHERE c.location_id = locations.id) AS copy_count
     FROM locations ${whereSql}
     ORDER BY lock_name ASC, shelf_name ASC, id ASC LIMIT ? OFFSET ?`,
    [...params, PAGE_SIZE, (safePage - 1) * PAGE_SIZE]
  );
  res.json({ items: rows, page: safePage, pageSize: PAGE_SIZE, total, totalPages });
}));

function parseLocation(body) {
  const lockName = requireString(body?.lockName, 'ชื่อล็อก', { min: 1, max: 50 });
  const shelfName = requireString(body?.shelfName, 'ชื่อชั้น', { min: 1, max: 50 });
  const note = optionalString(body?.note, 'หมายเหตุ', { max: 150 });
  return { lockName, shelfName, note };
}

router.post('/', requireAuth, requireRole('admin'), asyncWrap(async (req, res) => {
  const { lockName, shelfName, note } = parseLocation(req.body);
  const now = nowSql();
  try {
    const [ins] = await pool.query(
      'INSERT INTO locations (lock_name, shelf_name, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      [lockName, shelfName, note, now, now]
    );
    await audit(null, { actor: req.user, action: 'create_location', targetType: 'location', targetId: ins.insertId, result: 'success' });
    res.status(201).json({ id: ins.insertId, lockName, shelfName, note });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw new AppError(409, 'มีล็อกและชั้นนี้อยู่แล้ว', 'DUPLICATE');
    throw err;
  }
}));

router.put('/:id', requireAuth, requireRole('admin'), asyncWrap(async (req, res) => {
  const id = requireInt(req.params.id, 'รหัสตำแหน่ง');
  const { lockName, shelfName, note } = parseLocation(req.body);
  try {
    const [upd] = await pool.query(
      'UPDATE locations SET lock_name = ?, shelf_name = ?, note = ?, updated_at = ? WHERE id = ?',
      [lockName, shelfName, note, nowSql(), id]
    );
    if (upd.affectedRows === 0) throw new AppError(404, 'ไม่พบตำแหน่ง', 'NOT_FOUND');
    await audit(null, { actor: req.user, action: 'update_location', targetType: 'location', targetId: id, result: 'success' });
    res.json({ id, lockName, shelfName, note });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw new AppError(409, 'มีล็อกและชั้นนี้อยู่แล้ว', 'DUPLICATE');
    throw err;
  }
}));

async function deleteLocations(conn, ids) {
  const [targets] = await conn.query('SELECT id FROM locations WHERE id IN (?) FOR UPDATE', [ids]);
  if (targets.length !== ids.length) throw new AppError(404, 'ไม่พบตำแหน่งบางรายการ', 'NOT_FOUND');
  const [used] = await conn.query('SELECT DISTINCT location_id FROM book_copies WHERE location_id IN (?) LIMIT 1', [ids]);
  if (used.length > 0) throw new AppError(409, 'ไม่สามารถลบตำแหน่งที่มีหนังสืออยู่ได้', 'IN_USE');
  await conn.query('DELETE FROM locations WHERE id IN (?)', [ids]);
}

router.delete('/:id', requireAuth, requireRole('admin'), asyncWrap(async (req, res) => {
  const id = requireInt(req.params.id, 'รหัสตำแหน่ง');
  await withTransaction(async (conn) => {
    await deleteLocations(conn, [id]);
    await audit(conn, { actor: req.user, action: 'delete_location', targetType: 'location', targetId: id, result: 'success' });
  });
  res.json({ deleted: 1 });
}));

router.post('/bulk-delete', requireAuth, requireRole('admin'), asyncWrap(async (req, res) => {
  const ids = parseIdArray(req.body?.ids);
  const deleted = await withTransaction(async (conn) => {
    await deleteLocations(conn, ids);
    for (const id of ids) {
      await audit(conn, { actor: req.user, action: 'delete_location', targetType: 'location', targetId: id, result: 'success' });
    }
    return ids.length;
  });
  res.json({ deleted });
}));

export default router;
