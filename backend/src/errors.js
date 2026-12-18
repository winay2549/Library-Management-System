export class AppError extends Error {
  constructor(status, message, code = 'ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function asyncWrap(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

export function requireString(value, field, { min = 1, max = 200 } = {}) {
  if (typeof value !== 'string') throw new AppError(400, `กรุณากรอก${field}`, 'VALIDATION');
  const v = value.trim();
  if (v.length < min || v.length > max) {
    throw new AppError(400, `${field}ต้องมีความยาว ${min}–${max} ตัวอักษร`, 'VALIDATION');
  }
  return v;
}

export function optionalString(value, field, { max = 200 } = {}) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw new AppError(400, `ข้อมูล${field}ไม่ถูกต้อง`, 'VALIDATION');
  const v = value.trim();
  if (v.length > max) throw new AppError(400, `${field}ยาวเกิน ${max} ตัวอักษร`, 'VALIDATION');
  return v || null;
}

export function requireInt(value, field) {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new AppError(400, `${field}ไม่ถูกต้อง`, 'VALIDATION');
  return n;
}

export function parsePage(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) return 1;
  return Math.min(n, 100000);
}

export function parseIdArray(value, max = 100) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new AppError(400, 'กรุณาเลือกรายการอย่างน้อย 1 รายการ', 'VALIDATION');
  }
  if (value.length > max) throw new AppError(400, `เลือกได้สูงสุด ${max} รายการ`, 'VALIDATION');
  const ids = value.map((v) => requireInt(v, 'รหัสรายการ'));
  return [...new Set(ids)];
}

export function escapeLike(q) {
  return q.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export const PAGE_SIZE = 10;
