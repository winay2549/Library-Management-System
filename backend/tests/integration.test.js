import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  Client, db, cleanTestDb, phone, registerStudent,
  createSub, createLocation, createBook, uniqueSuffix
} from './helpers.js';

const ADMIN_USER = process.env.ADMIN_USERNAME || 'admin';
const ADMIN_PW = process.env.ADMIN_PASSWORD;
const LIB_USER = process.env.LIBRARIAN_USERNAME || 'librarian';
const LIB_PW = process.env.LIBRARIAN_PASSWORD;

let admin;
let librarian;
let librarianId;
let adminId;
let suffix;
let counter = 0;
const nextPhone = () => phone(Date.now() % 10000000 + (++counter));
const openClients = [];

function newClient() {
  const c = new Client();
  openClients.push(c);
  return c;
}

function bkkDateKey() {
  const d = new Date(Date.now() + 7 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}`;
}

async function createStudentByAdmin(name, password = 'Student@1234') {
  const r = await admin.post('/users', { name, role: 'student', password });
  if (r.status !== 201) throw new Error(`createStudentByAdmin failed ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
}

async function searchAs(client, q, page = 1) {
  const r = await client.get(`/search?q=${encodeURIComponent(q)}&page=${page}`);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data;
}

before(async () => {
  suffix = uniqueSuffix();
  await cleanTestDb();
  admin = new Client();
  librarian = new Client();
  const a = await admin.login(ADMIN_USER, ADMIN_PW);
  assert.equal(a.status, 200, `admin login failed: ${JSON.stringify(a.data)}`);
  adminId = a.data.user.id;
  const l = await librarian.login(LIB_USER, LIB_PW);
  assert.equal(l.status, 200, `librarian login failed: ${JSON.stringify(l.data)}`);
  librarianId = l.data.user.id;
});

after(async () => {
  await db.end();
});

test('SYS01 API and database are reachable', async () => {
  const c = new Client();
  const r = await c.get('/health');
  assert.equal(r.status, 200);
  assert.equal(r.data.status, 'ok');
});

test('SEC01 unauthenticated and role guards reject without changes', async () => {
  const anon = newClient();
  assert.equal((await anon.get('/dashboard')).status, 401);
  assert.equal((await anon.get('/users')).status, 401);
  assert.equal((await anon.get('/search')).status, 401);
  assert.equal((await anon.get('/search/public')).status, 200);
  assert.equal((await anon.post('/search/public', {})).status, 404);
  assert.equal((await anon.post('/categories/main', { dcode: '999', name: 'x' })).status, 401);

  const student = await registerStudent(`นักศึกษาทดสอบสิทธิ์ ${suffix}`, nextPhone());
  assert.equal((await student.client.get('/dashboard')).status, 403);
  assert.equal((await student.client.get('/users')).status, 403);
  assert.equal((await student.client.get('/overdue')).status, 403);
  assert.equal((await student.client.post('/categories/main', { dcode: '998', name: 'x' })).status, 403);
  assert.equal((await student.client.post('/circulation/borrow', { userCode: student.code, copyCode: 'X' })).status, 403);
  assert.equal((await student.client.post('/locations', { lockName: 'X', shelfName: 'Y' })).status, 403);

  // Admin cannot perform librarian borrow/return actions.
  assert.equal((await admin.post('/circulation/borrow', { userCode: student.code, copyCode: 'X' })).status, 403);
  assert.equal((await admin.get('/overdue')).status, 200);
  console.log('ROLE_STUDENT_ID=' + student.id);
  globalThis.__studentId = student.id;
  globalThis.__studentCode = student.code;
  globalThis.__studentClient = student.client;
});

test('SEC01 CSRF token is required for state changes', async () => {
  const student = newClient();
  const login = await student.login(globalThis.__studentCode, 'Student@1234');
  assert.equal(login.status, 200);
  const res = await student.req('/locations', { method: 'POST', body: { lockName: 'NoCsrf', shelfName: '1' }, headers: { 'X-CSRF-Token': 'wrong-token' } });
  assert.equal(res.status, 403);
  assert.equal(res.data.error.code, 'CSRF');
  const res2 = await student.req('/locations', { method: 'POST', body: { lockName: 'NoCsrf', shelfName: '1' }, headers: { 'X-CSRF-Token': student.csrf } });
  assert.equal(res2.status, 403); // student still has no permission
});

test('FR08 register requires consent and issues zero-padded daily member codes', async () => {
  const c = newClient();
  const before = await admin.get(`/users?role=student&q=${encodeURIComponent('สมัครทดสอบ')}`);
  const noConsent = await c.post('/auth/register', {
    name: `สมัครทดสอบ ${suffix}`, phone: nextPhone(), password: 'Student@1234', consent: false
  });
  assert.equal(noConsent.status, 400);
  const noConsentField = await c.post('/auth/register', {
    name: `สมัครทดสอบ ${suffix}`, phone: nextPhone(), password: 'Student@1234'
  });
  assert.equal(noConsentField.status, 400);
  const afterNoConsent = await admin.get(`/users?role=student&q=${encodeURIComponent('สมัครทดสอบ')}`);
  assert.equal(afterNoConsent.data.total, before.data.total, 'consent rejection must not create an account');

  // The first registration of the day (SEC01 test) must start at 0001.
  assert.ok(globalThis.__studentCode.startsWith(bkkDateKey()));
  assert.ok(globalThis.__studentCode.endsWith('0001'));
  const [ctrRows] = await db.query('SELECT last_seq FROM member_counters WHERE counter_date = ?', [`${bkkDateKey().slice(0, 4)}-${bkkDateKey().slice(4, 6)}-${bkkDateKey().slice(6, 8)}`]);
  assert.equal(ctrRows.length, 1, 'daily counter row must exist');
  const nextSeq = Number(ctrRows[0].last_seq) + 1;
  const pad4 = (n) => String(n).padStart(4, '0');
  const r = await c.post('/auth/register', {
    name: `สมัครทดสอบ ${suffix}`, phone: nextPhone(), email: `t${suffix}@example.com`,
    password: 'Student@1234', consent: true
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.code, `${bkkDateKey()}${pad4(nextSeq)}`);
  const login = await c.login(r.data.code, 'Student@1234');
  assert.equal(login.status, 200);

  const [rows] = await db.query('SELECT consented_at FROM users WHERE code = ?', [r.data.code]);
  assert.ok(rows[0].consented_at, 'consent timestamp must be stored');

  // Concurrent registrations: sequential unique codes with leading zeros.
  const c1 = newClient();
  const c2 = newClient();
  const [r1, r2] = await Promise.all([
    c1.post('/auth/register', { name: `สมัครพร้อมกัน 1 ${suffix}`, phone: nextPhone(), password: 'Student@1234', consent: true }),
    c2.post('/auth/register', { name: `สมัครพร้อมกัน 2 ${suffix}`, phone: nextPhone(), password: 'Student@1234', consent: true })
  ]);
  assert.equal(r1.status, 201, JSON.stringify(r1.data));
  assert.equal(r2.status, 201, JSON.stringify(r2.data));
  assert.notEqual(r1.data.code, r2.data.code);
  const codes = [r1.data.code, r2.data.code].sort();
  assert.deepEqual(codes, [`${bkkDateKey()}${pad4(nextSeq + 1)}`, `${bkkDateKey()}${pad4(nextSeq + 2)}`]);
});

test('FR04 users pagination, reset code flow, concurrency and permissions', async () => {
  const prefix = `นักเรียนทดสอบ ${suffix}`;
  const ids = [];
  for (let i = 1; i <= 11; i += 1) {
    const u = await createStudentByAdmin(`${prefix} ${i}`);
    ids.push(u);
  }
  const p1 = await admin.get(`/users?role=student&q=${encodeURIComponent(prefix)}&page=1`);
  assert.equal(p1.status, 200);
  assert.equal(p1.data.total, 11);
  assert.equal(p1.data.items.length, 10);
  assert.equal(p1.data.items[0].password_hash, undefined);
  const p2 = await admin.get(`/users?role=student&q=${encodeURIComponent(prefix)}&page=2`);
  assert.equal(p2.data.items.length, 1);

  // Admin can create staff accounts; librarian cannot.
  assert.equal((await librarian.post('/users', { name: 'x', role: 'admin', code: 'hack' + suffix, password: 'Hack@12345' })).status, 403);
  assert.equal((await librarian.get('/users?role=admin')).status, 403);
  assert.equal((await librarian.post(`/users/${adminId}/reset-password`)).status, 403);
  const libList = await librarian.get('/users?page=1');
  assert.equal(libList.status, 200);
  assert.ok(libList.data.items.every((u) => u.role === 'student'), 'librarian sees students only');
  assert.ok(libList.data.items.every((u) => u.email === undefined && u.phone === undefined), 'librarian gets no contact data');

  // Mixed bulk delete by librarian must reject the whole batch.
  const mixed = await librarian.post('/users/bulk-delete', { ids: [adminId, ids[0].id] });
  assert.equal(mixed.status, 403);
  const stillStudent = await admin.get(`/users?role=student&q=${encodeURIComponent(ids[0].code)}`);
  assert.equal(stillStudent.data.total, 1, 'no account deleted in rejected batch');
  assert.equal((await admin.get('/auth/me')).status, 200);
  assert.equal((await librarian.del(`/users/${adminId}`)).status, 403);

  // Reset password: one-time code, invalidates previous code, revokes sessions.
  const target = ids[0];
  const studentClient = newClient();
  assert.equal((await studentClient.login(target.code, 'Student@1234')).status, 200);
  assert.equal((await studentClient.get('/auth/me')).status, 200);

  const reset1 = await admin.post(`/users/${target.id}/reset-password`);
  assert.equal(reset1.status, 200);
  assert.match(reset1.data.tempPassword, /^[A-Z2-9]{10}$/);
  assert.equal(reset1.headers.get('cache-control'), 'no-store');
  globalThis.__lastTempCode = reset1.data.tempPassword;
  assert.equal((await studentClient.get('/auth/me')).status, 401, 'old session revoked after reset');
  assert.equal((await newClient().login(target.code, 'Student@1234')).status, 401, 'old password must not work after reset');

  // Re-reset invalidates the previous temporary password.
  const reset2 = await admin.post(`/users/${target.id}/reset-password`);
  assert.equal(reset2.status, 200);
  assert.notEqual(reset2.data.tempPassword, reset1.data.tempPassword);
  assert.equal((await newClient().login(target.code, reset1.data.tempPassword)).status, 401, 'old temp password must not work');

  // Login with temporary password works normally, then forces an immediate change.
  const tempClient = newClient();
  const tempLogin = await tempClient.login(target.code, reset2.data.tempPassword);
  assert.equal(tempLogin.status, 200, JSON.stringify(tempLogin.data));
  assert.equal(tempLogin.data.user.mustChangePassword, true);
  const blocked = await tempClient.get('/search');
  assert.equal(blocked.status, 403);
  assert.equal(blocked.data.error.code, 'PASSWORD_CHANGE_REQUIRED');
  assert.equal((await tempClient.get('/auth/profile')).status, 403);

  // Forced change needs only the new password (temporary password is not asked again).
  const forced = await tempClient.post('/auth/change-password', { newPassword: 'NewPass@1234' });
  assert.equal(forced.status, 200, JSON.stringify(forced.data));
  assert.equal((await tempClient.get('/auth/me')).data.user.mustChangePassword, false);
  assert.equal((await tempClient.get('/search')).status, 200);
  assert.equal((await newClient().login(target.code, reset2.data.tempPassword)).status, 401, 'temp password is single use');
  assert.equal((await newClient().login(target.code, 'NewPass@1234')).status, 200);

  // Concurrent forced change: only one request succeeds.
  const reset3 = await admin.post(`/users/${target.id}/reset-password`);
  const t1 = newClient();
  const t2 = newClient();
  assert.equal((await t1.login(target.code, reset3.data.tempPassword)).status, 200);
  assert.equal((await t2.login(target.code, reset3.data.tempPassword)).status, 200);
  const [ra, rb] = await Promise.all([
    t1.post('/auth/change-password', { newPassword: 'FinalPass@1234' }),
    t2.post('/auth/change-password', { newPassword: 'FinalPass@1234' })
  ]);
  assert.deepEqual([ra.status, rb.status].sort(), [200, 400]);
  assert.equal((await newClient().login(target.code, 'FinalPass@1234')).status, 200);

  // Admin-created account without password gets a temporary password with the same forced flow.
  const stuTemp = await admin.post('/users', { name: `นักเรียนรหัสชั่วคราว ${suffix}`, role: 'student' });
  assert.equal(stuTemp.status, 201, JSON.stringify(stuTemp.data));
  assert.match(stuTemp.data.tempPassword, /^[A-Z2-9]{10}$/);
  const tempStudent = newClient();
  const tsLogin = await tempStudent.login(stuTemp.data.code, stuTemp.data.tempPassword);
  assert.equal(tsLogin.status, 200);
  assert.equal(tsLogin.data.user.mustChangePassword, true);
  assert.equal((await tempStudent.get('/search')).status, 403);
  assert.equal((await tempStudent.post('/auth/change-password', { newPassword: 'TempNew@1234' })).status, 200);
  assert.equal((await tempStudent.get('/search')).status, 200);

  // Librarian can manage students (reset/delete).
  const stu = await createStudentByAdmin(`นักเรียนทดสอบลบ ${suffix}`);
  const libReset = await librarian.post(`/users/${stu.id}/reset-password`);
  assert.equal(libReset.status, 200);
  assert.match(libReset.data.tempPassword, /^[A-Z2-9]{10}$/);

  // Bulk delete 2 then single delete.
  const bulk = await admin.post('/users/bulk-delete', { ids: [ids[1].id, ids[2].id] });
  assert.equal(bulk.status, 200);
  assert.equal(bulk.data.deleted, 2);
  const single = await admin.del(`/users/${ids[3].id}`);
  assert.equal(single.status, 200);
  const [auditRows] = await db.query("SELECT COUNT(*) AS n FROM audit_logs WHERE action IN ('reset_password','delete_user') AND result = 'success'");
  assert.ok(Number(auditRows[0].n) >= 5);
});

test('FR02/FR03 catalog, locations, books and FR06 live search', async () => {
  const mains = await admin.get('/categories/main/all');
  assert.equal(mains.status, 200);
  assert.match(mains.data.items.find((m) => m.dcode === '000').name, /วิทยาการคอมพิวเตอร์/);
  assert.equal(typeof mains.data.items.find((m) => m.dcode === '000').dcode, 'string');

  // Main category CRUD and leading zeros.
  const badCode = await admin.post('/categories/main', { dcode: '95', name: 'bad' });
  assert.equal(badCode.status, 400);
  const main = await admin.post('/categories/main', { dcode: '950', name: `หมวดทดสอบ ${suffix}` });
  assert.equal(main.status, 201);
  assert.equal(main.data.dcode, '950');
  assert.equal((await admin.post('/categories/main', { dcode: '950', name: 'dup' })).status, 409);
  const upd = await admin.put(`/categories/main/${main.data.id}`, { dcode: '950', name: `หมวดทดสอบแก้ไข ${suffix}` });
  assert.equal(upd.status, 200);
  const found = await admin.get('/categories/main?q=950');
  assert.equal(found.data.items[0].name, `หมวดทดสอบแก้ไข ${suffix}`);
  const zero = await admin.get('/categories/main?q=000');
  assert.equal(zero.data.items[0].dcode, '000');

  // Sub categories
  const mainsAll = mains.data.items;
  const cat000 = mainsAll.find((m) => m.dcode === '000');
  const cat400 = mainsAll.find((m) => m.dcode === '400');
  const cat500 = mainsAll.find((m) => m.dcode === '500');
  const cat800 = mainsAll.find((m) => m.dcode === '800');
  const cat900 = mainsAll.find((m) => m.dcode === '900');
  const subMain = await createSub(admin, main.data.id, 'หมวดย่อยทดสอบ');
  assert.equal((await admin.post('/categories/sub', { mainId: main.data.id, name: 'หมวดย่อยทดสอบ' })).status, 409);
  const delMainWithSub = await admin.del(`/categories/main/${main.data.id}`);
  assert.equal(delMainWithSub.status, 409);
  assert.equal(delMainWithSub.data.error.code, 'HAS_CHILDREN');
  const cat000Sub = await admin.post('/categories/main', { dcode: '959', name: `หมวดลบ ${suffix}` });
  await createSub(admin, cat000Sub.data.id, 'ลูก');

  // Locations FR03
  const locA = await createLocation(admin, `LOCK-A-${suffix}`, '2', 'ชั้นทดสอบ');
  assert.equal((await admin.post('/locations', { lockName: locA.lockName, shelfName: '2' })).status, 409);
  const locB = await createLocation(admin, `LOCK-B-${suffix}`, '1', '');
  const locSearch = await admin.get(`/locations?q=${encodeURIComponent(locA.lockName)}`);
  assert.equal(locSearch.data.total, 1);
  assert.equal(locSearch.data.items[0].shelfName, '2');
  const locUpd = await admin.put(`/locations/${locB.id}`, { lockName: locB.lockName, shelfName: '3', note: 'ย้ายชั้น' });
  assert.equal(locUpd.status, 200);

  // Sub categories under seed categories.
  const subLang = await createSub(admin, cat400.id, 'ภาษาอังกฤษ');
  await createSub(admin, cat500.id, 'คณิตศาสตร์');
  await createSub(admin, cat500.id, 'วิทยาศาสตร์');
  await createSub(admin, cat800.id, 'วรรณกรรม');
  await createSub(admin, cat900.id, 'ประวัติศาสตร์');
  const subMath = (await admin.get(`/categories/sub?q=${encodeURIComponent('คณิตศาสตร์')}&page=1`)).data.items.find((s) => s.mainId === cat500.id);
  const subSci = (await admin.get(`/categories/sub?q=${encodeURIComponent('วิทยาศาสตร์')}&page=1`)).data.items.find((s) => s.mainId === cat500.id);
  const subLit = (await admin.get(`/categories/sub?q=${encodeURIComponent('วรรณกรรม')}&page=1`)).data.items.find((s) => s.mainId === cat800.id);
  const subHist = (await admin.get(`/categories/sub?q=${encodeURIComponent('ประวัติศาสตร์')}&page=1`)).data.items.find((s) => s.mainId === cat900.id);

  const bookThai = await createBook(admin, 'ภาษาไทยเบื้องต้น', subLang.id, [{ copyCode: `TH-${suffix}`, locationId: locA.id }]);
  const bookEng = await createBook(admin, 'English Grammar Basics', subLang.id, [{ copyCode: `EN-${suffix}`, locationId: locA.id }]);
  const bookMath = await createBook(admin, 'คณิตศาสตร์พื้นฐาน', subMath.id, [{ locationId: locA.id }]);
  const bookSci = await createBook(admin, 'วิทยาศาสตร์ทั่วไป', subSci.id, [{ locationId: locA.id }]);
  const bookLit = await createBook(admin, 'วรรณกรรมไทย', subLit.id, [{ locationId: locA.id }]);
  const bookHist = await createBook(admin, 'ประวัติศาสตร์ไทย', subHist.id, [{ locationId: locA.id }]);

  assert.equal((await admin.del(`/categories/sub/${subLang.id}`)).status, 409, 'sub with books cannot be deleted');
  assert.equal((await admin.del(`/locations/${locA.id}`)).status, 409, 'location with copies cannot be deleted');

  // 11 copies with a unique keyword for pagination.
  const kw = `KW${suffix}`;
  const titles = [];
  titles.push(await createBook(admin, `หนังสือทดสอบ ${kw} เล่มคู่`, subLang.id, [
    { copyCode: `DUP1-${suffix}`, locationId: locA.id }, { copyCode: `DUP2-${suffix}`, locationId: locA.id }
  ]));
  for (let i = 1; i <= 9; i += 1) {
    titles.push(await createBook(admin, `หนังสือทดสอบ ${kw} ลำดับ ${i}`, subLang.id, [
      { copyCode: `S${i}-${suffix}`, locationId: locA.id }
    ]));
  }

  // Student and librarian search see pagination 10 + 1, location and status, no contact/hash.
  const studentC = newClient();
  const studentLogin = await studentC.login(globalThis.__studentCode, 'Student@1234');
  assert.equal(studentLogin.status, 200);
  for (const client of [studentC, librarian]) {
    const page1 = await searchAs(client, kw, 1);
    assert.equal(page1.total, 11);
    assert.equal(page1.totalPages, 2);
    assert.equal(page1.items.length, 10);
    assert.ok(page1.items.every((it) => it.location.lockName === locA.lockName && it.location.shelfName === '2'));
    assert.ok(page1.items.every((it) => it.status === 'available'));
    const page2 = await searchAs(client, kw, 2);
    assert.equal(page2.items.length, 1);
    const raw = JSON.stringify(page1);
    assert.ok(!raw.includes('password_hash'));
    assert.ok(!raw.includes('"phone"'));
    assert.ok(!raw.includes('"email"'));
    assert.ok(!raw.includes('userName'));
  }

  // Thai and English keyword search.
  const thai = await searchAs(studentC, 'ภาษา', 1);
  assert.ok(thai.items.some((it) => it.title === 'ภาษาไทยเบื้องต้น'));
  assert.ok(thai.items.some((it) => it.main.code === '400'), 'category match on main category name');
  const eng = await searchAs(studentC, 'English', 1);
  assert.ok(eng.items.some((it) => it.title === 'English Grammar Basics'));
  const guest = await newClient().get('/search/public?q=English%20Grammar');
  assert.equal(guest.status, 200);
  assert.equal(guest.data.items[0].title, 'English Grammar Basics');
  assert.equal(guest.data.items[0].location.lockName, locA.lockName);
  assert.equal(guest.data.items[0].coverKey, null);
  assert.equal(guest.data.items[0].userId, undefined);
  assert.equal(guest.data.items[0].phone, undefined);
  assert.equal(guest.data.items[0].email, undefined);
  const byLocation = await newClient().get('/search/public?q=' + encodeURIComponent('ล็อก ' + locA.lockName + ' ชั้น 2'));
  assert.equal(byLocation.status, 200);
  assert.ok(byLocation.data.items.every((it) => it.location.lockName === locA.lockName && it.location.shelfName === '2'));
  assert.ok(byLocation.data.total > 0);
  const none = await searchAs(librarian, 'zzzz-no-match-' + suffix, 1);
  assert.equal(none.total, 0);
  assert.equal(none.items.length, 0);

  // Move a copy and both roles see the new location.
  const copyRow = eng.items.find((it) => it.title === 'English Grammar Basics');
  const move = await admin.put(`/books/copies/${copyRow.copyId}`, { locationId: locB.id });
  assert.equal(move.status, 200);
  const afterMoveStudent = await searchAs(studentC, 'English Grammar', 1);
  assert.equal(afterMoveStudent.items[0].location.shelfName, '3');
  const afterMoveLib = await searchAs(librarian, 'English Grammar', 1);
  assert.equal(afterMoveLib.items[0].location.lockName, locB.lockName);

  // Admin book list + bulk delete all-or-nothing.
  const bookList = await admin.get(`/books?q=${encodeURIComponent(kw)}&page=1`);
  assert.equal(bookList.data.total, 10);
  assert.equal(bookList.data.items.length, 10);
  const bookList2 = await admin.get(`/books?q=${encodeURIComponent(kw)}&page=2`);
  assert.equal(bookList2.data.page, 1, 'out-of-range page clamps to the last page');
  assert.equal(bookList2.data.items.length, 10);

  const deleteTwo = await admin.post('/books/bulk-delete', { ids: [titles[1].id, titles[2].id] });
  assert.equal(deleteTwo.status, 200);
  assert.equal(deleteTwo.data.deleted, 2);

  globalThis.__fixtures = { locA, locB, bookThai, bookEng, bookMath, bookSci, bookLit, bookHist, subMain, mainId: main.data.id, kw, subLang };
});

test('FR07 circulation: borrow, return, concurrent borrow, limits, rollback', async () => {
  const f = globalThis.__fixtures;
  const s1 = await registerStudent(`ยืมทดสอบ 1 ${suffix}`, nextPhone());
  const s2 = await registerStudent(`ยืมทดสอบ 2 ${suffix}`, nextPhone());
  const copyThai = `TH-${suffix}`;

  const borrow1 = await librarian.post('/circulation/borrow', { userCode: s1.code, copyCode: copyThai });
  assert.equal(borrow1.status, 201, JSON.stringify(borrow1.data));
  assert.ok(borrow1.data.dueAt);
  let search = await searchAs(s1.client, 'ภาษาไทยเบื้องต้น', 1);
  assert.ok(search.items.some((it) => it.copyCode === copyThai && it.status === 'borrowed'));

  const borrowAgain = await librarian.post('/circulation/borrow', { userCode: s2.code, copyCode: copyThai });
  assert.equal(borrowAgain.status, 409);
  assert.equal(borrowAgain.data.error.code, 'ALREADY_BORROWED');

  const wrongReturn = await librarian.post('/circulation/return', { userCode: s2.code, copyCode: copyThai });
  assert.equal(wrongReturn.status, 409);
  assert.equal(wrongReturn.data.error.code, 'WRONG_USER');
  const [[stillActive]] = await db.query("SELECT COUNT(*) AS n FROM loans WHERE status = 'borrowed' AND copy_id = (SELECT id FROM book_copies WHERE copy_code = ?)", [copyThai]);
  assert.equal(Number(stillActive.n), 1);

  const okReturn = await librarian.post('/circulation/return', { userCode: s1.code, copyCode: copyThai });
  assert.equal(okReturn.status, 200, JSON.stringify(okReturn.data));
  assert.equal(okReturn.data.overdueDays, 0);
  search = await searchAs(s1.client, 'ภาษาไทยเบื้องต้น', 1);
  assert.ok(search.items.some((it) => it.copyCode === copyThai && it.status === 'available'));
  const [[cnt]] = await db.query('SELECT COUNT(*) AS n FROM loans WHERE copy_id = (SELECT id FROM book_copies WHERE copy_code = ?)', [copyThai]);
  assert.equal(Number(cnt.n), 1, 'returning twice must not create extra rows');

  const returnAgain = await librarian.post('/circulation/return', { userCode: s1.code, copyCode: copyThai });
  assert.equal(returnAgain.status, 409);

  // Concurrent borrow of the same copy: exactly one success.
  const s3 = await registerStudent(`ยืมพร้อมกัน 1 ${suffix}`, nextPhone());
  const s4 = await registerStudent(`ยืมพร้อมกัน 2 ${suffix}`, nextPhone());
  const copyEng = `EN-${suffix}`;
  const [ca, cb] = await Promise.all([
    librarian.post('/circulation/borrow', { userCode: s3.code, copyCode: copyEng }),
    librarian.post('/circulation/borrow', { userCode: s4.code, copyCode: copyEng })
  ]);
  assert.deepEqual([ca.status, cb.status].sort(), [201, 409]);
  const [[activeEng]] = await db.query("SELECT COUNT(*) AS n FROM loans WHERE status = 'borrowed' AND copy_id = (SELECT id FROM book_copies WHERE copy_code = ?)", [copyEng]);
  assert.equal(Number(activeEng.n), 1);
  const [loanRows] = await db.query('SELECT COUNT(*) AS n FROM loans WHERE copy_id = (SELECT id FROM book_copies WHERE copy_code = ?)', [copyEng]);
  assert.equal(Number(loanRows[0].n), 1, 'failed borrow leaves no loan row');

  // Max loans limit and retry after return.
  const s5 = await registerStudent(`ยืมครบกำหนด ${suffix}`, nextPhone());
  const copyCodes = [];
  for (let i = 1; i <= 6; i += 1) {
    const b = await createBook(admin, `หนังสือจำกัดเล่ม ${i} ${suffix}`, f.subLang.id, [{ copyCode: `LIM${i}-${suffix}`, locationId: f.locA.id }]);
    assert.equal(b.title.startsWith('หนังสือจำกัดเล่ม'), true);
    copyCodes.push(`LIM${i}-${suffix}`);
  }
  for (let i = 0; i < 5; i += 1) {
    const r = await librarian.post('/circulation/borrow', { userCode: s5.code, copyCode: copyCodes[i] });
    assert.equal(r.status, 201, JSON.stringify(r.data));
  }
  const sixth = await librarian.post('/circulation/borrow', { userCode: s5.code, copyCode: copyCodes[5] });
  assert.equal(sixth.status, 409);
  assert.equal(sixth.data.error.code, 'LIMIT_REACHED');
  assert.equal((await librarian.post('/circulation/return', { userCode: s5.code, copyCode: copyCodes[0] })).status, 200);
  assert.equal((await librarian.post('/circulation/borrow', { userCode: s5.code, copyCode: copyCodes[5] })).status, 201);

  // Student code that is not a student or not found.
  assert.equal((await librarian.post('/circulation/borrow', { userCode: ADMIN_USER, copyCode: copyCodes[0] })).status, 404);
  assert.equal((await librarian.post('/circulation/borrow', { userCode: s1.code, copyCode: 'NO-SUCH-COPY' })).status, 404);
  assert.equal((await librarian.post('/circulation/borrow', { userCode: s5.code, copyCode: copyCodes[1] })).status, 409);

  globalThis.__circ = { s1, s2, s3, s4, s5, copyThai, copyEng, copyCodes };
});

test('FR05 overdue list, admin-only contact and data separation', async () => {
  const c = globalThis.__circ;
  const [active] = await db.query("SELECT id, copy_id FROM loans WHERE user_id = ? AND status = 'borrowed' ORDER BY id ASC LIMIT 1", [c.s5.id]);
  assert.ok(active.length > 0);
  await db.query("UPDATE loans SET due_at = '2025-01-01 00:00:00' WHERE id = ?", [active[0].id]);

  const list = await admin.get('/overdue?page=1');
  assert.equal(list.status, 200);
  const row = list.data.items.find((u) => u.userId === c.s5.id);
  assert.ok(row, 'overdue user must appear');
  assert.ok(row.overdueCount >= 1);
  assert.equal(row.phone, undefined, 'overdue list has no contact fields');

  assert.equal((await librarian.get('/overdue')).status, 403);
  assert.equal((await c.s1.client.get('/overdue')).status, 403);
  const contact = await admin.get(`/overdue/${c.s5.id}/contact`);
  assert.equal(contact.status, 200);
  assert.ok(contact.data.user.phone);
  assert.equal(contact.headers.get('cache-control'), 'no-store');
  assert.ok(contact.data.loans.length >= 1);
  assert.equal((await librarian.get(`/overdue/${c.s5.id}/contact`)).status, 403);

  const dash = await admin.get('/dashboard');
  assert.equal(dash.status, 200);
  const dashRaw = JSON.stringify(dash.data);
  assert.ok(!dashRaw.includes('"phone"') && !dashRaw.includes('"email"') && !dashRaw.includes('password_hash'));

  // Return the overdue copy -> disappears from overdue list.
  const [copyRow] = await db.query('SELECT copy_code FROM book_copies WHERE id = ?', [active[0].copy_id]);
  const ret = await librarian.post('/circulation/return', { userCode: c.s5.code, copyCode: copyRow[0].copy_code });
  assert.equal(ret.status, 200);
  assert.ok(ret.data.overdueDays > 0);
  const afterList = await admin.get('/overdue?page=1');
  assert.ok(!afterList.data.items.some((u) => u.userId === c.s5.id));

  // User with loan history cannot be deleted; mixed batch rejected entirely.
  const delWithHistory = await admin.del(`/users/${c.s5.id}`);
  assert.equal(delWithHistory.status, 409);
  assert.equal(delWithHistory.data.error.code, 'HAS_HISTORY');
  const fresh = await createStudentByAdmin(`นักเรียนทดสอบลบปน ${suffix}`);
  const mixedBooks = await admin.post('/users/bulk-delete', { ids: [c.s5.id, fresh.id] });
  assert.equal(mixedBooks.status, 409);
  const freshCheck = await admin.get(`/users?role=student&q=${encodeURIComponent(fresh.code)}`);
  assert.equal(freshCheck.data.total, 1, 'mixed batch must not delete any account');
});

test('FR01 dashboard month separation, daily series and top ranking with 6+ categories', async () => {
  const c = globalThis.__circ;
  const [copyRow] = await db.query("SELECT c.id, c.copy_code FROM book_copies c JOIN books b ON b.id = c.book_id WHERE b.title = 'คณิตศาสตร์พื้นฐาน' LIMIT 1");
  // Borrow then return via API on a fresh student to create a real loan.
  const s6 = await registerStudent(`เดือนทดสอบ ${suffix}`, nextPhone());
  const borrow = await librarian.post('/circulation/borrow', { userCode: s6.code, copyCode: copyRow[0].copy_code });
  assert.equal(borrow.status, 201);
  const ret = await librarian.post('/circulation/return', { userCode: s6.code, copyCode: copyRow[0].copy_code });
  assert.equal(ret.status, 200);

  const beforeJan = (await admin.get('/dashboard?month=2026-01')).data;
  const beforeFeb = (await admin.get('/dashboard?month=2026-02')).data;
  // Move that loan to Jan 31 borrow, Feb 1 return.
  await db.query(
    "UPDATE loans SET borrowed_at = '2026-01-31 10:00:00', due_at = '2026-02-14 10:00:00', returned_at = '2026-02-01 09:00:00', returned_by = ? WHERE id = ?",
    [librarianId, borrow.data.loanId]
  );
  const afterJan = (await admin.get('/dashboard?month=2026-01')).data;
  const afterFeb = (await admin.get('/dashboard?month=2026-02')).data;
  assert.equal(afterJan.cards.borrows, beforeJan.cards.borrows + 1);
  assert.equal(afterJan.cards.returns, beforeJan.cards.returns);
  assert.equal(afterFeb.cards.borrows, beforeFeb.cards.borrows);
  assert.equal(afterFeb.cards.returns, beforeFeb.cards.returns + 1);
  assert.equal(afterJan.daily.length, 31);
  assert.equal(afterFeb.daily.length, 28);
  assert.equal(afterJan.daily[30].borrows, beforeJan.daily[30].borrows + 1);
  assert.equal(afterFeb.daily[0].returns, beforeFeb.daily[0].returns + 1);

  // Top 6 categories in March 2026.
  const f = globalThis.__fixtures;
  const students = [];
  for (let i = 0; i < 3; i += 1) students.push(await registerStudent(`อันดับทดสอบ ${i} ${suffix}`, nextPhone()));
  for (let i = 0; i < 6; i += 1) {
    const dcode = String(951 + i);
    const m = await admin.post('/categories/main', { dcode, name: `หมวดอันดับ ${dcode} ${suffix}` });
    assert.equal(m.status, 201, JSON.stringify(m.data));
    const s = await createSub(admin, m.data.id, `หมวดย่อย ${dcode}`);
    const copyCode = `RANK${dcode}-${i}`;
    await createBook(admin, `หนังสืออันดับ ${dcode}`, s.id, [{ copyCode, locationId: f.locA.id }]);
    const st = students[i % 3];
    const br = await librarian.post('/circulation/borrow', { userCode: st.code, copyCode });
    assert.equal(br.status, 201, JSON.stringify(br.data));
    await db.query("UPDATE loans SET borrowed_at = '2026-03-15 11:00:00' WHERE id = ?", [br.data.loanId]);
  }
  const march = (await admin.get('/dashboard?month=2026-03')).data;
  assert.equal(march.daily.length, 31);
  assert.ok(march.daily[14].borrows >= 6);
  const topCodes = march.topCategories.slice(0, 6).map((x) => x.code);
  assert.deepEqual(topCodes, ['951', '952', '953', '954', '955', '956']);
  assert.ok(march.topCategories.length >= 6);
  assert.equal(march.topCategories[5].rank, 6);
  assert.ok(march.topCategories[0].subCategories.length === 1);

  // Card totals match DB.
  const [[counts]] = await db.query(`SELECT
    ((SELECT COUNT(*) FROM categories_main) + (SELECT COUNT(*) FROM categories_sub)) AS cats,
    (SELECT COUNT(*) FROM book_copies) AS copies`);
  assert.equal(march.cards.categories, Number(counts.cats));
  assert.equal(march.cards.books, Number(counts.copies));
  const april = (await admin.get('/dashboard?month=2026-04')).data;
  assert.equal(april.daily.length, 30);
  assert.equal(april.cards.borrows, 0);
  assert.equal(april.cards.returns, 0);
  assert.equal((await admin.get('/dashboard?month=2026-13')).status, 400);

  const student = globalThis.__studentClient;
  assert.equal((await student.get('/dashboard')).status, 403);
  // Admin cannot borrow (role table).
  assert.equal((await admin.post('/circulation/borrow', { userCode: c.s1.code, copyCode: c.copyThai })).status, 403);
});

test('SEC03 audit logs record actions without secrets or contact data', async () => {
  const [rows] = await db.query("SELECT action, meta FROM audit_logs WHERE action IN ('borrow','return','reset_password','delete_user','change_temp_password','change_password')");
  assert.ok(rows.length > 0);
  const tempCode = globalThis.__lastTempCode;
  for (const r of rows) {
    const meta = r.meta || '';
    assert.ok(!meta.includes(tempCode), 'audit meta must not contain temp codes');
    assert.ok(!/@/.test(meta), 'audit meta must not contain email');
    assert.ok(!/\d{9,}/.test(meta), 'audit meta must not contain phone numbers');
  }
  const [borrowCount] = await db.query("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'borrow' AND result = 'success'");
  const [returnCount] = await db.query("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'return' AND result = 'success'");
  assert.ok(Number(borrowCount[0].n) > 0);
  assert.ok(Number(returnCount[0].n) > 0);
});
