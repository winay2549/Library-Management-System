import express from 'express';
import { pool, withTransaction } from '../db.js';
import {
  AppError, asyncWrap, requireString, optionalString, requireInt, parsePage, parseIdArray, escapeLike, PAGE_SIZE
} from '../errors.js';
import { audit } from '../audit.js';
import { nowSql } from '../time.js';
import { requireAuth, requireRole } from '../middleware/security.js';

const router = express.Router();

async function loadCopies(bookIds) {
  if (bookIds.length === 0) return new Map();
  const [rows] = await pool.query(
    `SELECT c.id, c.book_id, c.copy_code AS copyCode, c.status, c.location_id AS locationId,
            l.lock_name AS lockName, l.shelf_name AS shelfName,
            (SELECT COUNT(*) FROM loans ln WHERE ln.copy_id = c.id) AS loan_count
     FROM book_copies c JOIN locations l ON l.id = c.location_id
     WHERE c.book_id IN (?) ORDER BY c.id ASC`,
    [bookIds]
  );
  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.book_id)) map.set(r.book_id, []);
    map.get(r.book_id).push({
      id: r.id,
      copyCode: r.copyCode,
      status: r.status,
      locationId: r.locationId,
      location: { lockName: r.lockName, shelfName: r.shelfName },
      loanCount: Number(r.loan_count)
    });
  }
  return map;
}

// GET /api/books?q=&page=  (admin management)
router.get('/', requireAuth, requireRole('admin'), asyncWrap(async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  const page = parsePage(req.query.page);
  const where = [];
  const params = [];
  if (q) {
    const like = `%${escapeLike(q)}%`;
    where.push('(b.title LIKE ? OR b.author LIKE ? OR s.name LIKE ? OR m.name LIKE ? OR m.dcode LIKE ? OR EXISTS (SELECT 1 FROM book_copies c2 WHERE c2.book_id = b.id AND c2.copy_code LIKE ?))');
    params.push(like, like, like, like, like, like);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const fromSql = `FROM books b
    JOIN categories_sub s ON s.id = b.sub_id
    JOIN categories_main m ON m.id = s.main_id`;
  const [[cnt]] = await pool.query(`SELECT COUNT(*) AS total ${fromSql} ${whereSql}`, params);
  const total = Number(cnt.total);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const [rows] = await pool.query(
    `SELECT b.id, b.title, b.author, b.sub_id AS subId, s.name AS subName,
            m.id AS mainId, m.dcode AS mainCode, m.name AS mainName, b.created_at AS createdAt
     ${fromSql} ${whereSql}
     ORDER BY b.title ASC, b.id ASC LIMIT ? OFFSET ?`,
    [...params, PAGE_SIZE, (safePage - 1) * PAGE_SIZE]
  );
  const copiesMap = await loadCopies(rows.map((r) => r.id));
  const items = rows.map((r) => ({ ...r, copies: copiesMap.get(r.id) || [] }));
  res.json({ items, page: safePage, pageSize: PAGE_SIZE, total, totalPages });
}));

router.get('/:id', requireAuth, requireRole('admin'), asyncWrap(async (req, res) => {
  const id = requireInt(req.params.id, 'รหัสหนังสือ');
  const [rows] = await pool.query(
    `SELECT b.id, b.title, b.author, b.sub_id AS subId, s.name AS subName,
            m.id AS mainId, m.dcode AS mainCode, m.name AS mainName
     FROM books b JOIN categories_sub s ON s.id = b.sub_id JOIN categories_main m ON m.id = s.main_id
     WHERE b.id = ?`,
    [id]
  );
  if (rows.length === 0) throw new AppError(404, 'ไม่พบหนังสือ', 'NOT_FOUND');
  const copiesMap = await loadCopies([id]);
  res.json({ ...rows[0], copies: copiesMap.get(id) || [] });
}));

function parseCopiesInput(copies) {
  if (copies === undefined || copies === null) return [];
  if (!Array.isArray(copies) || copies.length > 100) {
    throw new AppError(400, 'รายการเล่มหนังสือไม่ถูกต้อง', 'VALIDATION');
  }
  return copies.map((c) => ({
    copyCode: optionalString(c?.copyCode, 'รหัสเล่ม', { max: 32 }),
    locationId: requireInt(c?.locationId, 'ตำแหน่งหนังสือ')
  }));
}

async function validateLocations(conn, locationIds) {
  const unique = [...new Set(locationIds)];
  if (unique.length === 0) return;
  const [rows] = await conn.query('SELECT id FROM locations WHERE id IN (?)', [unique]);
  if (rows.length !== unique.length) throw new AppError(400, 'ไม่พบตำแหน่งหนังสือที่เลือก', 'VALIDATION');
}

async function validateSub(conn, subId) {
  const [rows] = await conn.query('SELECT id FROM categories_sub WHERE id = ?', [subId]);
  if (rows.length === 0) throw new AppError(400, 'ไม่พบหมวดหมู่ย่อยที่เลือก', 'VALIDATION');
}

async function insertCopy(conn, bookId, copy) {
  const now = nowSql();
  if (copy.copyCode) {
    const [dup] = await conn.query('SELECT id FROM book_copies WHERE copy_code = ? LIMIT 1', [copy.copyCode]);
    if (dup.length) throw new AppError(409, `รหัสเล่ม ${copy.copyCode} มีอยู่แล้ว`, 'DUPLICATE');
  }
  const code = copy.copyCode || `TMP${Date.now()}${Math.floor(Math.random() * 100000)}`;
  const [ins] = await conn.query(
    `INSERT INTO book_copies (book_id, copy_code, location_id, status, created_at, updated_at)
     VALUES (?, ?, ?, 'available', ?, ?)`,
    [bookId, code, copy.locationId, now, now]
  );
  if (!copy.copyCode) {
    const finalCode = `BK${String(ins.insertId).padStart(5, '0')}`;
    await conn.query('UPDATE book_copies SET copy_code = ? WHERE id = ?', [finalCode, ins.insertId]);
    return finalCode;
  }
  return code;
}

router.post('/', requireAuth, requireRole('admin'), asyncWrap(async (req, res) => {
  const title = requireString(req.body?.title, 'ชื่อหนังสือ', { min: 1, max: 200 });
  const author = optionalString(req.body?.author, 'ผู้แต่ง', { max: 150 });
  const subId = requireInt(req.body?.subId, 'หมวดหมู่ย่อย');
  const copies = parseCopiesInput(req.body?.copies);
  if (copies.length === 0) throw new AppError(400, 'กรุณาเพิ่มเล่มหนังสืออย่างน้อย 1 เล่ม', 'VALIDATION');

  const created = await withTransaction(async (conn) => {
    await validateSub(conn, subId);
    await validateLocations(conn, copies.map((c) => c.locationId));
    const now = nowSql();
    const [ins] = await conn.query(
      'INSERT INTO books (title, author, sub_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      [title, author, subId, now, now]
    );
    for (const copy of copies) await insertCopy(conn, ins.insertId, copy);
    await audit(conn, { actor: req.user, action: 'create_book', targetType: 'book', targetId: ins.insertId, result: 'success' });
    return { id: ins.insertId, title };
  });
  res.status(201).json(created);
}));

router.put('/:id', requireAuth, requireRole('admin'), asyncWrap(async (req, res) => {
  const id = requireInt(req.params.id, 'รหัสหนังสือ');
  const title = requireString(req.body?.title, 'ชื่อหนังสือ', { min: 1, max: 200 });
  const author = optionalString(req.body?.author, 'ผู้แต่ง', { max: 150 });
  const subId = requireInt(req.body?.subId, 'หมวดหมู่ย่อย');
  await withTransaction(async (conn) => {
    await validateSub(conn, subId);
    const [upd] = await conn.query(
      'UPDATE books SET title = ?, author = ?, sub_id = ?, updated_at = ? WHERE id = ?',
      [title, author, subId, nowSql(), id]
    );
    if (upd.affectedRows === 0) throw new AppError(404, 'ไม่พบหนังสือ', 'NOT_FOUND');
    await audit(conn, { actor: req.user, action: 'update_book', targetType: 'book', targetId: id, result: 'success' });
  });
  res.json({ id, title, author, subId });
}));

router.post('/:id/copies', requireAuth, requireRole('admin'), asyncWrap(async (req, res) => {
  const bookId = requireInt(req.params.id, 'รหัสหนังสือ');
  const copyCode = optionalString(req.body?.copyCode, 'รหัสเล่ม', { max: 32 });
  const locationId = requireInt(req.body?.locationId, 'ตำแหน่งหนังสือ');
  const result = await withTransaction(async (conn) => {
    const [b] = await conn.query('SELECT id FROM books WHERE id = ? FOR UPDATE', [bookId]);
    if (b.length === 0) throw new AppError(404, 'ไม่พบหนังสือ', 'NOT_FOUND');
    await validateLocations(conn, [locationId]);
    const finalCode = await insertCopy(conn, bookId, { copyCode, locationId });
    await audit(conn, { actor: req.user, action: 'add_copy', targetType: 'book_copy', targetId: bookId, result: 'success' });
    return { copyCode: finalCode, locationId };
  });
  res.status(201).json(result);
}));

router.put('/copies/:copyId', requireAuth, requireRole('admin'), asyncWrap(async (req, res) => {
  const copyId = requireInt(req.params.copyId, 'รหัสเล่ม');
  const locationId = requireInt(req.body?.locationId, 'ตำแหน่งหนังสือ');
  await withTransaction(async (conn) => {
    await validateLocations(conn, [locationId]);
    const [upd] = await conn.query(
      'UPDATE book_copies SET location_id = ?, updated_at = ? WHERE id = ?',
      [locationId, nowSql(), copyId]
    );
    if (upd.affectedRows === 0) throw new AppError(404, 'ไม่พบเล่มหนังสือ', 'NOT_FOUND');
    await audit(conn, { actor: req.user, action: 'update_copy_location', targetType: 'book_copy', targetId: copyId, result: 'success' });
  });
  res.json({ id: copyId, locationId });
}));

router.delete('/copies/:copyId', requireAuth, requireRole('admin'), asyncWrap(async (req, res) => {
  const copyId = requireInt(req.params.copyId, 'รหัสเล่ม');
  await withTransaction(async (conn) => {
    const [rows] = await conn.query('SELECT id, status FROM book_copies WHERE id = ? FOR UPDATE', [copyId]);
    if (rows.length === 0) throw new AppError(404, 'ไม่พบเล่มหนังสือ', 'NOT_FOUND');
    const [loans] = await conn.query('SELECT id FROM loans WHERE copy_id = ? LIMIT 1', [copyId]);
    if (rows[0].status === 'borrowed' || loans.length > 0) {
      throw new AppError(409, 'เล่มนี้ถูกยืมหรือมีประวัติการยืม–คืน ไม่สามารถลบได้', 'HAS_HISTORY');
    }
    await conn.query('DELETE FROM book_copies WHERE id = ?', [copyId]);
    await audit(conn, { actor: req.user, action: 'delete_copy', targetType: 'book_copy', targetId: copyId, result: 'success' });
  });
  res.json({ deleted: 1 });
}));

async function deleteBooks(conn, ids) {
  const [targets] = await conn.query('SELECT id FROM books WHERE id IN (?) FOR UPDATE', [ids]);
  if (targets.length !== ids.length) throw new AppError(404, 'ไม่พบหนังสือบางรายการ', 'NOT_FOUND');
  const [history] = await conn.query(
    `SELECT 1 FROM loans ln JOIN book_copies c ON c.id = ln.copy_id
     WHERE c.book_id IN (?) LIMIT 1`,
    [ids]
  );
  if (history.length > 0) {
    throw new AppError(409, 'หนังสือที่เลือกมีประวัติการยืม–คืน ไม่สามารถลบได้', 'HAS_HISTORY');
  }
  await conn.query('DELETE FROM book_copies WHERE book_id IN (?)', [ids]);
  await conn.query('DELETE FROM books WHERE id IN (?)', [ids]);
}

router.delete('/:id', requireAuth, requireRole('admin'), asyncWrap(async (req, res) => {
  const id = requireInt(req.params.id, 'รหัสหนังสือ');
  await withTransaction(async (conn) => {
    await deleteBooks(conn, [id]);
    await audit(conn, { actor: req.user, action: 'delete_book', targetType: 'book', targetId: id, result: 'success' });
  });
  res.json({ deleted: 1 });
}));

router.post('/bulk-delete', requireAuth, requireRole('admin'), asyncWrap(async (req, res) => {
  const ids = parseIdArray(req.body?.ids);
  const deleted = await withTransaction(async (conn) => {
    await deleteBooks(conn, ids);
    for (const id of ids) {
      await audit(conn, { actor: req.user, action: 'delete_book', targetType: 'book', targetId: id, result: 'success' });
    }
    return ids.length;
  });
  res.json({ deleted });
}));

export default router;
