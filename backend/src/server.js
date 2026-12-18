import express from 'express';
import { config } from './config.js';
import { pool } from './db.js';
import { AppError } from './errors.js';
import {
  securityHeaders, cors, checkOrigin, attachSession, requireCsrf
} from './middleware/security.js';
import authRoutes from './routes/auth.js';
import userRoutes from './routes/users.js';
import categoryRoutes from './routes/categories.js';
import bookRoutes from './routes/books.js';
import locationRoutes from './routes/locations.js';
import searchRoutes from './routes/search.js';
import circulationRoutes from './routes/circulation.js';
import overdueRoutes from './routes/overdue.js';
import dashboardRoutes from './routes/dashboard.js';

const app = express();
app.disable('x-powered-by');
if (config.trustProxy) app.set('trust proxy', 1);

app.use(securityHeaders);
app.use(cors);
app.use(checkOrigin);
app.use(express.json({ limit: '100kb' }));

app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok' });
  } catch {
    res.status(503).json({ status: 'db_unavailable' });
  }
});

app.use(attachSession);

// While a temporary password is active, only password change, profile read of session, and logout are allowed.
app.use('/api', (req, res, next) => {
  if (!req.user || !req.user.mustChangePassword) return next();
  const p = req.originalUrl.split('?')[0];
  const allowed = p === '/api/auth/me' || p === '/api/auth/logout' || p === '/api/auth/change-password';
  if (!allowed) {
    return next(new AppError(403, 'กรุณาเปลี่ยนรหัสผ่านชั่วคราวก่อนใช้งาน', 'PASSWORD_CHANGE_REQUIRED'));
  }
  next();
});

app.use('/api/auth', authRoutes);
// CSRF check applies to all authenticated state-changing routes.
const csrf = requireCsrf;
app.use('/api/users', csrf, userRoutes);
app.use('/api/categories', csrf, categoryRoutes);
app.use('/api/books', csrf, bookRoutes);
app.use('/api/locations', csrf, locationRoutes);
app.use('/api/search', searchRoutes);
app.use('/api/circulation', csrf, circulationRoutes);
app.use('/api/overdue', overdueRoutes);
app.use('/api/dashboard', dashboardRoutes);

app.use('/api', (req, res, next) => next(new AppError(404, 'ไม่พบเส้นทางที่ร้องขอ', 'NOT_FOUND')));

// Central error handler — never expose stack traces or SQL details to clients.
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof AppError) {
    return res.status(err.status).json({ error: { code: err.code, message: err.message } });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { code: 'VALIDATION', message: 'ข้อมูลที่ส่งมาไม่ถูกต้อง' } });
  }
  console.error(`[error] ${req.method} ${req.path}:`, err?.code || err?.message || 'unknown');
  res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'เกิดข้อผิดพลาดภายในระบบ กรุณาลองใหม่' } });
});

app.listen(config.port, '0.0.0.0', () => {
  console.log(`[api] listening on port ${config.port}`);
});
