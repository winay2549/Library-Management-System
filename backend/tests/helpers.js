import mysql from 'mysql2/promise';

export const BASE = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';

export const db = mysql.createPool({
  host: process.env.DB_HOST || 'db',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'lms_app',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'lms_test',
  waitForConnections: true,
  connectionLimit: 5,
  dateStrings: true
});

export class Client {
  constructor() {
    this.cookie = '';
    this.csrf = '';
  }

  async req(path, { method = 'GET', body, headers = {} } = {}) {
    const h = { ...headers };
    if (this.cookie) h.Cookie = this.cookie;
    if (body !== undefined) h['Content-Type'] = 'application/json';
    if (method !== 'GET' && this.csrf && !('X-CSRF-Token' in headers)) h['X-CSRF-Token'] = this.csrf;
    const res = await fetch(BASE + '/api' + path, {
      method,
      headers: h,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const c of setCookies) {
      const kv = c.split(';')[0];
      if (kv.startsWith('lms_session=')) {
        const val = kv.slice('lms_session='.length);
        this.cookie = val ? kv : '';
      }
    }
    let data = null;
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('application/json')) data = await res.json().catch(() => null);
    return { status: res.status, data, headers: res.headers };
  }

  get(path) { return this.req(path); }
  post(path, body, opts = {}) { return this.req(path, { method: 'POST', body: body ?? {}, ...opts }); }
  put(path, body, opts = {}) { return this.req(path, { method: 'PUT', body: body ?? {}, ...opts }); }
  del(path, opts = {}) { return this.req(path, { method: 'DELETE', ...opts }); }

  async login(identifier, password) {
    this.cookie = '';
    this.csrf = '';
    const r = await this.post('/auth/login', { identifier, password });
    if (r.status === 200) this.csrf = r.data.csrfToken;
    return r;
  }
}

export async function cleanTestDb() {
  await db.query('DELETE FROM audit_logs');
  await db.query('DELETE FROM loans');
  await db.query('DELETE FROM book_copies');
  await db.query('DELETE FROM books');
  await db.query('DELETE FROM categories_sub');
  await db.query("DELETE FROM categories_main WHERE dcode NOT IN ('000','100','200','300','400','500','600','700','800','900')");
  await db.query('DELETE FROM locations');
  await db.query('DELETE FROM password_resets');
  await db.query('DELETE FROM sessions');
  await db.query("DELETE FROM users WHERE role = 'student'");
  await db.query('DELETE FROM member_counters');
  await db.query("UPDATE settings SET svalue = '14' WHERE skey = 'loan_days'");
  await db.query("UPDATE settings SET svalue = '5' WHERE skey = 'max_loans'");
}

export function phone(n) {
  return '08' + String(10000000 + (n % 89999999)).padStart(8, '0');
}

export function uniqueSuffix() {
  return Date.now().toString(36) + Math.floor(Math.random() * 1000).toString(36);
}

export async function createSub(admin, mainId, name) {
  const r = await admin.post('/categories/sub', { mainId, name });
  if (r.status !== 201) throw new Error(`createSub failed: ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
}

export async function createLocation(admin, lockName, shelfName, note) {
  const r = await admin.post('/locations', { lockName, shelfName, note });
  if (r.status !== 201) throw new Error(`createLocation failed: ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
}

export async function createBook(admin, title, subId, copies) {
  const r = await admin.post('/books', { title, author: 'ผู้ทดสอบ', subId, copies });
  if (r.status !== 201) throw new Error(`createBook failed: ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
}

export async function registerStudent(name, phoneNumber, password = 'Student@1234') {
  const c = new Client();
  const r = await c.post('/auth/register', { name, phone: phoneNumber, password, consent: true });
  if (r.status !== 201) throw new Error(`register failed: ${r.status} ${JSON.stringify(r.data)}`);
  c.csrf = '';
  const login = await c.login(r.data.code, password);
  if (login.status !== 200) throw new Error(`student login failed: ${login.status} ${JSON.stringify(login.data)}`);
  return { code: r.data.code, password, client: c, id: login.data.user.id };
}
