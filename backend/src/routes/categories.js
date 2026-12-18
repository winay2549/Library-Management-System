import express from 'express';
import { pool, withTransaction } from '../db.js';
import {
  AppError, asyncWrap, requireString, requireInt, parsePage, parseIdArray, escapeLike, PAGE_SIZE
} from '../errors.js';
import { audit } from '../audit.js';
import { nowSql } from '../time.js';
import { requireAuth, requireRole } from '../middleware/security.js';

const router = express.Router();

/* ---------- Main categories (Dewey) ---------- */

router.get('/main/all', requireAuth, asyncWrap(async (req, res) => {
  const [rows] = await pool.query('SELECT id, dcode, name FROM categories_main ORDER BY dcode ASC');
  res.json({ items: rows });
}));

router.get('/main', requireAuth, requireRole('admin'), asyncWrap(async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  const page = parsePage(req.query.page);
  const where = [];
  const params = [];
  if (q) {
    const like = `%${escapeLike(q)}%`;
    where.push('(m.dcode LIKE ? OR m.name LIKE ?)');
    params.push(like, like);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [[cnt]] = await pool.query(`SELECT COUNT(*) AS total FROM categories_main m ${whereSql}`, params);
  const total = Number(cnt.total);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const [rows] = await pool.query(
    `SELECT m.id, m.dcode, m.name,
            (SELECT COUNT(*) FROM categories_sub s WHERE s.main_id = m.id) AS sub_count
     FROM categories_main m ${whereSql}
     ORDER BY m.dcode ASC LIMIT ? OFFSET ?`,
    [...params, PAGE_SIZE, (safePage - 1) * PAGE_SIZE]
  );
  res.json({ items: rows, page: safePage, pageSize: PAGE_SIZE, total, totalPages });
}));

router.post('/main', requireAuth, requireRole('admin'), asyncWrap(async (req, res) => {
  const dcode = requireString(req.body?.dcode, 'รหัสหมวดหมู่', { min: 3, max: 3 });
  if (!/^\d{3}$/.test(dcode)) throw new AppError(400, 'รหัสหมวดหมู่ต้องเป็นตัวเลข 3 หลัก เช่น 000', 'VALIDATION');
  const name = requireString(req.body?.name, 'ชื่อหมวดหมู่', { min: 1, max: 150 });
  const now = nowSql();
  try {
    const [ins] = await pool.query(
      'INSERT INTO categories_main (dcode, name, created_at, updated_at) VALUES (?, ?, ?, ?)',
      [dcode, name, now, now]
    );
    await audit(null, { actor: req.user, action: 'create_main_category', targetType: 'category_main', targetId: ins.insertId, result: 'success' });
    res.status(201).json({ id: ins.insertId, dcode, name });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw new AppError(409, 'รหัสหรือชื่อหมวดหมู่นี้มีอยู่แล้ว', 'DUPLICATE');
    throw err;
  }
}));

router.put('/main/:id', requireAuth, requireRole('admin'), asyncWrap(async (req, res) => {
  const id = requireInt(req.params.id, 'รหัสหมวดหมู่');
  const dcode = requireString(req.body?.dcode, 'รหัสหมวดหมู่', { min: 3, max: 3 });
  if (!/^\d{3}$/.test(dcode)) throw new AppError(400, 'รหัสหมวดหมู่ต้องเป็นตัวเลข 3 หลัก เช่น 000', 'VALIDATION');
  const name = requireString(req.body?.name, 'ชื่อหมวดหมู่', { min: 1, max: 150 });
  try {
    const [upd] = await pool.query(
      'UPDATE categories_main SET dcode = ?, name = ?, updated_at = ? WHERE id = ?',
      [dcode, name, nowSql(), id]
    );
    if (upd.affectedRows === 0) throw new AppError(404, 'ไม่พบหมวดหมู่', 'NOT_FOUND');
    await audit(null, { actor: req.user, action: 'update_main_category', targetType: 'category_main', targetId: id, result: 'success' });
    res.json({ id, dcode, name });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw new AppError(409, 'รหัสหรือชื่อหมวดหมู่นี้มีอยู่แล้ว', 'DUPLICATE');
    throw err;
  }
}));

async function deleteMain(conn, ids) {
  const [targets] = await conn.query('SELECT id FROM categories_main WHERE id IN (?) FOR UPDATE', [ids]);
  if (targets.length !== ids.length) throw new AppError(404, 'ไม่พบหมวดหมู่บางรายการ', 'NOT_FOUND');
  const [children] = await conn.query('SELECT DISTINCT main_id FROM categories_sub WHERE main_id IN (?) LIMIT 1', [ids]);
  if (children.length > 0) {
    throw new AppError(409, 'ไม่สามารถลบหมวดหมู่หลักที่มีหมวดหมู่ย่อยอยู่ได้', 'HAS_CHILDREN');
  }
  await conn.query('DELETE FROM categories_main WHERE id IN (?)', [ids]);
}

router.delete('/main/:id', requireAuth, requireRole('admin'), asyncWrap(async (req, res) => {
  const id = requireInt(req.params.id, 'รหัสหมวดหมู่');
  await withTransaction(async (conn) => {
    await deleteMain(conn, [id]);
    await audit(conn, { actor: req.user, action: 'delete_main_category', targetType: 'category_main', targetId: id, result: 'success' });
  });
  res.json({ deleted: 1 });
}));

router.post('/main/bulk-delete', requireAuth, requireRole('admin'), asyncWrap(async (req, res) => {
  const ids = parseIdArray(req.body?.ids);
  const deleted = await withTransaction(async (conn) => {
    await deleteMain(conn, ids);
    for (const id of ids) {
      await audit(conn, { actor: req.user, action: 'delete_main_category', targetType: 'category_main', targetId: id, result: 'success' });
    }
    return ids.length;
  });
  res.json({ deleted });
}));

/* ---------- Sub categories ---------- */

router.get('/sub/all', requireAuth, asyncWrap(async (req, res) => {
  const [rows] = await pool.query(
    `SELECT s.id, s.name, s.main_id AS mainId, m.dcode AS mainCode, m.name AS mainName
     FROM categories_sub s JOIN categories_main m ON m.id = s.main_id
     ORDER BY m.dcode ASC, s.name ASC`
  );
  res.json({ items: rows });
}));

router.get('/sub', requireAuth, requireRole('admin'), asyncWrap(async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  const mainIdRaw = req.query.mainId;
  const page = parsePage(req.query.page);
  const where = [];
  const params = [];
  if (mainIdRaw) {
    where.push('s.main_id = ?');
    params.push(requireInt(mainIdRaw, 'หมวดหมู่หลัก'));
  }
  if (q) {
    const like = `%${escapeLike(q)}%`;
    where.push('(s.name LIKE ? OR m.name LIKE ? OR m.dcode LIKE ?)');
    params.push(like, like, like);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const fromSql = 'FROM categories_sub s JOIN categories_main m ON m.id = s.main_id';
  const [[cnt]] = await pool.query(`SELECT COUNT(*) AS total ${fromSql} ${whereSql}`, params);
  const total = Number(cnt.total);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const [rows] = await pool.query(
    `SELECT s.id, s.name, s.main_id AS mainId, m.dcode AS mainCode, m.name AS mainName,
            (SELECT COUNT(*) FROM books b WHERE b.sub_id = s.id) AS book_count
     ${fromSql} ${whereSql}
     ORDER BY m.dcode ASC, s.name ASC, s.id ASC LIMIT ? OFFSET ?`,
    [...params, PAGE_SIZE, (safePage - 1) * PAGE_SIZE]
  );
  res.json({ items: rows, page: safePage, pageSize: PAGE_SIZE, total, totalPages });
}));

router.post('/sub', requireAuth, requireRole('admin'), asyncWrap(async (req, res) => {
  const mainId = requireInt(req.body?.mainId, 'หมวดหมู่หลัก');
  const name = requireString(req.body?.name, 'ชื่อหมวดหมู่ย่อย', { min: 1, max: 150 });
  const now = nowSql();
  const [main] = await pool.query('SELECT id FROM categories_main WHERE id = ?', [mainId]);
  if (main.length === 0) throw new AppError(404, 'ไม่พบหมวดหมู่หลัก', 'NOT_FOUND');
  try {
    const [ins] = await pool.query(
      'INSERT INTO categories_sub (main_id, name, created_at, updated_at) VALUES (?, ?, ?, ?)',
      [mainId, name, now, now]
    );
    await audit(null, { actor: req.user, action: 'create_sub_category', targetType: 'category_sub', targetId: ins.insertId, result: 'success' });
    res.status(201).json({ id: ins.insertId, mainId, name });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw new AppError(409, 'มีหมวดหมู่ย่อยชื่อนี้ในหมวดหมู่หลักแล้ว', 'DUPLICATE');
    throw err;
  }
}));

router.put('/sub/:id', requireAuth, requireRole('admin'), asyncWrap(async (req, res) => {
  const id = requireInt(req.params.id, 'รหัสหมวดหมู่ย่อย');
  const mainId = requireInt(req.body?.mainId, 'หมวดหมู่หลัก');
  const name = requireString(req.body?.name, 'ชื่อหมวดหมู่ย่อย', { min: 1, max: 150 });
  const [main] = await pool.query('SELECT id FROM categories_main WHERE id = ?', [mainId]);
  if (main.length === 0) throw new AppError(404, 'ไม่พบหมวดหมู่หลัก', 'NOT_FOUND');
  try {
    const [upd] = await pool.query(
      'UPDATE categories_sub SET main_id = ?, name = ?, updated_at = ? WHERE id = ?',
      [mainId, name, nowSql(), id]
    );
    if (upd.affectedRows === 0) throw new AppError(404, 'ไม่พบหมวดหมู่ย่อย', 'NOT_FOUND');
    await audit(null, { actor: req.user, action: 'update_sub_category', targetType: 'category_sub', targetId: id, result: 'success' });
    res.json({ id, mainId, name });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw new AppError(409, 'มีหมวดหมู่ย่อยชื่อนี้ในหมวดหมู่หลักแล้ว', 'DUPLICATE');
    throw err;
  }
}));

async function deleteSub(conn, ids) {
  const [targets] = await conn.query('SELECT id FROM categories_sub WHERE id IN (?) FOR UPDATE', [ids]);
  if (targets.length !== ids.length) throw new AppError(404, 'ไม่พบหมวดหมู่ย่อยบางรายการ', 'NOT_FOUND');
  const [books] = await conn.query('SELECT DISTINCT sub_id FROM books WHERE sub_id IN (?) LIMIT 1', [ids]);
  if (books.length > 0) {
    throw new AppError(409, 'ไม่สามารถลบหมวดหมู่ย่อยที่มีหนังสืออยู่ได้', 'HAS_BOOKS');
  }
  await conn.query('DELETE FROM categories_sub WHERE id IN (?)', [ids]);
}

router.delete('/sub/:id', requireAuth, requireRole('admin'), asyncWrap(async (req, res) => {
  const id = requireInt(req.params.id, 'รหัสหมวดหมู่ย่อย');
  await withTransaction(async (conn) => {
    await deleteSub(conn, [id]);
    await audit(conn, { actor: req.user, action: 'delete_sub_category', targetType: 'category_sub', targetId: id, result: 'success' });
  });
  res.json({ deleted: 1 });
}));

router.post('/sub/bulk-delete', requireAuth, requireRole('admin'), asyncWrap(async (req, res) => {
  const ids = parseIdArray(req.body?.ids);
  const deleted = await withTransaction(async (conn) => {
    await deleteSub(conn, ids);
    for (const id of ids) {
      await audit(conn, { actor: req.user, action: 'delete_sub_category', targetType: 'category_sub', targetId: id, result: 'success' });
    }
    return ids.length;
  });
  res.json({ deleted });
}));

export default router;
