import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import { nowSql } from '../src/time.js';
import { seedDemoCatalog } from './seed-demo.js';

const config = {
  host: process.env.DB_HOST || 'db',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_ROOT_USER || 'root',
  password: process.env.DB_ROOT_PASSWORD || '',
  database: process.env.DB_NAME || 'lms',
  charset: 'utf8mb4_unicode_ci'
};

const MAIN_CATEGORIES = [
  ['000', 'วิทยาการคอมพิวเตอร์ สารสนเทศ และงานทั่วไป (เบ็ดเตล็ด)'],
  ['100', 'ปรัชญาและจิตวิทยา'],
  ['200', 'ศาสนา'],
  ['300', 'สังคมศาสตร์'],
  ['400', 'ภาษา'],
  ['500', 'วิทยาศาสตร์ (และคณิตศาสตร์)'],
  ['600', 'เทคโนโลยี (วิทยาศาสตร์ประยุกต์)'],
  ['700', 'ศิลปะและนันทนาการ'],
  ['800', 'วรรณกรรม'],
  ['900', 'ประวัติศาสตร์และภูมิศาสตร์']
];

async function main() {
  const conn = await mysql.createConnection(config);
  try {
    const now = nowSql();
    for (const [dcode, name] of MAIN_CATEGORIES) {
      // INSERT IGNORE keeps existing user edits and never overwrites seeded rows.
      await conn.query(
        'INSERT IGNORE INTO categories_main (dcode, name, created_at, updated_at) VALUES (?, ?, ?, ?)',
        [dcode, name, now, now]
      );
    }
    const defaults = [
      ['loan_days', String(process.env.LOAN_DAYS || 14)],
      ['max_loans', String(process.env.MAX_LOANS || 5)]
    ];
    for (const [k, v] of defaults) {
      await conn.query('INSERT IGNORE INTO settings (skey, svalue) VALUES (?, ?)', [k, v]);
    }

    const accounts = [
      ['admin', process.env.ADMIN_USERNAME || 'admin', process.env.ADMIN_PASSWORD],
      ['librarian', process.env.LIBRARIAN_USERNAME || 'librarian', process.env.LIBRARIAN_PASSWORD]
    ];
    const rounds = Number(process.env.BCRYPT_ROUNDS || 10);
    for (const [label, username, password] of accounts) {
      if (!username || !password) {
        console.warn(`[seed] skip ${label}: missing username/password env`);
        continue;
      }
      const [rows] = await conn.query('SELECT id FROM users WHERE code = ? LIMIT 1', [username]);
      if (rows.length > 0) {
        console.log(`[seed] ${label} exists, keep as-is`);
        continue;
      }
      const hash = await bcrypt.hash(password, rounds);
      await conn.query(
        `INSERT INTO users (code, name, role, password_hash, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [username, label === 'admin' ? 'ผู้ดูแลระบบ' : 'บรรณารักษ์', label, hash, now, now]
      );
      console.log(`[seed] created ${label} account`);
    }
    await seedDemoCatalog(conn, now);
    console.log('[seed] done');
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error('[seed] failed:', err.message);
  process.exit(1);
});
