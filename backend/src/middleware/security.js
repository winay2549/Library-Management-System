import crypto from 'node:crypto';
import { pool } from '../db.js';
import { config } from '../config.js';
import { AppError } from '../errors.js';
import { nowSql } from '../time.js';

export const SESSION_COOKIE = 'lms_session';

export function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) {
      try { out[k] = decodeURIComponent(v); } catch { out[k] = v; }
    }
  }
  return out;
}

export function setSessionCookie(res, token, maxAgeMs) {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(maxAgeMs / 1000)}`
  ];
  if (config.cookieSecure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(res) {
  const parts = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (config.cookieSecure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  next();
}

export function cors(req, res, next) {
  const origin = req.headers.origin;
  if (origin && config.frontendOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Vary', 'Origin');
  }
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
}

export function checkOrigin(req, res, next) {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const origin = req.headers.origin;
    if (origin && !config.frontendOrigins.includes(origin)) {
      return next(new AppError(403, 'แหล่งที่มาของคำขอไม่ได้รับอนุญาต', 'CSRF'));
    }
  }
  next();
}

export async function attachSession(req, res, next) {
  try {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE];
    req.user = null;
    req.session = null;
    if (!token || typeof token !== 'string' || token.length < 20) return next();
    const id = sha256(token);
    const [rows] = await pool.query(
      `SELECT s.id AS session_id, s.user_id, s.csrf_token, s.expires_at,
              u.code, u.name, u.role, u.is_active, u.must_change_password
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.id = ? AND s.expires_at > ? LIMIT 1`,
      [id, nowSql()]
    );
    if (rows.length === 0 || !rows[0].is_active) {
      clearSessionCookie(res);
      return next();
    }
    const row = rows[0];
    req.session = { id: row.session_id, csrfToken: row.csrf_token };
    req.user = {
      id: row.user_id,
      code: row.code,
      name: row.name,
      role: row.role,
      mustChangePassword: Number(row.must_change_password) === 1
    };
    next();
  } catch (err) {
    next(err);
  }
}

export function requireAuth(req, res, next) {
  if (!req.user) return next(new AppError(401, 'กรุณาเข้าสู่ระบบก่อนใช้งาน', 'UNAUTHENTICATED'));
  next();
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return next(new AppError(401, 'กรุณาเข้าสู่ระบบก่อนใช้งาน', 'UNAUTHENTICATED'));
    if (!roles.includes(req.user.role)) {
      return next(new AppError(403, 'คุณไม่มีสิทธิ์ทำรายการนี้', 'FORBIDDEN'));
    }
    next();
  };
}

export function requireCsrf(req, res, next) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  if (!req.session || !req.user) return next(new AppError(401, 'กรุณาเข้าสู่ระบบก่อนใช้งาน', 'UNAUTHENTICATED'));
  const header = req.headers['x-csrf-token'];
  const expected = req.session.csrfToken;
  if (typeof header !== 'string' || header.length !== expected.length ||
      !crypto.timingSafeEqual(Buffer.from(header), Buffer.from(expected))) {
    return next(new AppError(403, 'โทเคนความปลอดภัยไม่ถูกต้อง กรุณารีเฟรชหน้า', 'CSRF'));
  }
  next();
}

const buckets = new Map();

export function rateLimit({ windowMs, max, keyPrefix, keyFn }) {
  return (req, res, next) => {
    const now = Date.now();
    if (buckets.size > 5000) {
      for (const [k, v] of buckets) if (v.resetAt <= now) buckets.delete(k);
    }
    const key = `${keyPrefix}:${keyFn(req)}`;
    let b = buckets.get(key);
    if (!b || b.resetAt <= now) {
      b = { count: 0, resetAt: now + windowMs };
      buckets.set(key, b);
    }
    b.count += 1;
    if (b.count > max) {
      return next(new AppError(429, 'ลองบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่', 'RATE_LIMIT'));
    }
    next();
  };
}
