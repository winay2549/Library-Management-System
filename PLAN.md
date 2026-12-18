# แผนพัฒนาและผลตรวจรับ — Library Management System

อ้างอิง `promt.md` (UTF-16LE) และ `REQUIREMENTS.md` (FR01–FR08, SYS01–SYS02, SEC01–SEC05)

## Phase การพัฒนา

| Phase | งาน | รหัสที่ครอบคลุม | ไฟล์หลัก | เกณฑ์ผ่าน |
|---|---|---|---|---|
| 1 | วางโครงสร้าง Node.js แยก frontend/backend, Docker Compose, MariaDB, phpMyAdmin, migration/seed | SYS01, SEC04 | `docker-compose.yml`, `db/init.sh`, `backend/scripts/*`, `frontend/server.js` | `docker compose up -d --build` แล้ว `/api/health` = ok, ข้อมูลคงอยู่หลัง restart |
| 2 | Auth, RBAC, CSRF, rate limit, รหัสผ่าน bcrypt, ตัวนับรหัสสมาชิกรายวันแบบ transaction | SEC01, SEC02, FR08 | `backend/src/routes/auth.js`, `backend/src/middleware/security.js` | สมัครต้องยอมรับ, รหัส `YYYYMMDD0001`, สมัครพร้อมกันได้รหัสต่างกัน |
| 3 | จัดการผู้ใช้ แยกบทบาท ค้นหา เพิ่ม ลบเดี่ยว/ชุด รีเซ็ตรหัสครั้งเดียว + คัดลอกใน SweetAlert2 | FR04, SEC01, SEC02, SEC03 | `backend/src/routes/users.js`, `frontend/public/js/pages/users.js` | แบ่งหน้า 10+1, บรรณารักษ์จัดการได้เฉพาะผู้เรียน, รหัสเก่า/ใช้ซ้ำไม่ได้, บันทึก audit |
| 4 | หมวดหมู่ดิวอี้ หมวดย่อย หนังสือ เล่ม ล็อก/ชั้น และค้นหาแบบทันทีไทย–อังกฤษ | FR02, FR03, FR06 | `backend/src/routes/categories.js`, `books.js`, `locations.js`, `search.js`, `frontend/.../catalog.js`, `locations.js`, `search.js` | 10 หมวดเริ่มต้น, `000` คงศูนย์นำหน้า, ค้น 10+1 แถว, ลบแม่ที่มีลูก/หนังสือถูกปฏิเสธ |
| 5 | ยืม–คืนแบบธุรกรรม, เกินกำหนด, ช่องทางติดต่อเฉพาะแอดมิน, แดชบอร์ดรายเดือน Top 5 + ดูเพิ่ม | FR01, FR05, FR07, SEC05, SEC03 | `backend/src/routes/circulation.js`, `overdue.js`, `dashboard.js`, `frontend/.../circulation.js`, `overdue.js`, `dashboard.js` | ยืมพร้อมกันสำเร็จ 1, คืนผิดคนถูกปฏิเสธ, ยืม 31 ม.ค. คืน 1 ก.พ. แยกยอดถูกต้อง, ดูอันดับที่ 6 ได้ |
| 6 | UI/UX ฟ้า–ขาว responsive 360/768/1440, SweetAlert2, animation, reduced-motion, keyboard | SYS02, SEC03 | `frontend/public/css/styles.css`, `frontend/public/js/ui.js`, `app.js` | หน้าจอใช้งานได้จริงบนเดสก์ท็อปและมือถือ, ทุกการแจ้งเตือนเป็น SweetAlert2 |
| 7 | ทดสอบ integration, ตรวจความปลอดภัย, ตรวจการคงอยู่ของข้อมูลบน Docker | ทั้งหมด | `backend/tests/integration.test.js` | ทุกข้อผ่านในฐาน `lms_test` แยก |

## Checklist

### ระบบและแพลตฟอร์ม
- [x] JavaScript เท่านั้นบน Node.js แยก frontend/backend
- [x] MariaDB 11.4 + phpMyAdmin ผ่าน Docker Compose (profile `admin`, ผูก loopback)
- [x] healthcheck ฐานข้อมูล, รอฐานพร้อมก่อน migrate, utf8mb4, named volume
- [x] `.env.example` + `.env` ถูก ignore, บัญชีแอปมีสิทธิ์แค่ DML (ทดสอบ CREATE TABLE ถูกปฏิเสธ)
- [x] ข้อมูลและเซสชันคงอยู่หลัง restart db/api

### FR01–FR08
- [x] FR01 การ์ด 4 ค่า, กราฟ Top 5 + ปุ่มดูอันดับเพิ่มเติม (แสดงอันดับ 6 ได้), กราฟยืม–คืนรายวัน, เปลี่ยนเดือนแล้วตรงกัน
- [x] FR02 หมวดหมู่หลัก/ย่อย/หนังสือ CRUD เดี่ยวและชุด, ค้นหา, แบ่งหน้า 10 แถว, รหัส 000 คงศูนย์นำหน้า
- [x] FR03 ตารางล็อกและชั้น CRUD เดี่ยวและชุด, เลือกตำแหน่งตอนเพิ่มหนังสือ, ตำแหน่งเดียวกันในหน้าค้นหาของบรรณารักษ์และนักเรียน
- [x] FR04 รายชื่อแยกบทบาท, ค้นหา, เพิ่ม, ลบเดี่ยว/ชุด, รีเซ็ตเป็นรหัสผ่านชั่วคราวใช้ครั้งเดียว (เข้าสู่ระบบแล้วบังคับตั้งรหัสใหม่ทันที), คัดลอกเมื่อกดตกลงและมีทางคัดลอกเองเมื่อ clipboard ล้มเหลว
- [x] FR05 รายการเกินกำหนด (ยังไม่คืน), ดูช่องทางติดต่อรายคนเฉพาะแอดมิน, คืนครบแล้วหายจากรายการ
- [x] FR06 ค้นหาแบบทันที (หน่วง 300 ms + ยกเลิกคำขอเก่า), ไทย/อังกฤษ, แสดงตำแหน่งและสถานะ, เปลี่ยนคำค้นกลับหน้า 1
- [x] FR07 ยืม/คืนด้วยรหัสผู้ใช้+รหัสเล่ม, ตรวจคู่รหัส, สถานะเปลี่ยน, กดซ้ำ/คืนผิดคนไม่เพิ่มยอด
- [x] FR08 สมัครด้วยการยอมรับ, รหัส `YYYYMMDDNNNN`, สมัครพร้อมกันได้รหัสต่างกัน, เริ่ม 0001 รายวัน

### ความปลอดภัย
- [x] SEC01 ตรวจเซสชัน/บทบาททุก route, ปฏิเสธทั้งชุดเมื่อมีเป้าหมายเกินสิทธิ์, สมัครสาธารณะสร้างได้เฉพาะผู้เรียน
- [x] SEC02 bcrypt, จำกัดความถี่ login/change-password/register/reset, รหัสผ่านชั่วคราวสุ่มด้วย `node:crypto` มีอายุ ใช้เข้าสู่ระบบได้ครั้งเดียวแล้วบังคับเปลี่ยนรหัสทันทีแบบ atomic (ไม่ต้องกรอกรหัสชั่วคราวซ้ำ), ออกใหม่แล้วเก่าใช้ไม่ได้, ยกเลิกเซสชันและรหัสเดิมเมื่อรีเซ็ต
- [x] SEC03 SQL ผูกค่า, ตรวจข้อมูลฝั่งเซิร์ฟเวอร์, escape เนื้อหาผู้ใช้, แยกข้อมูลติดต่อออกจาก search/dashboard, audit log ไม่มีรหัสลับ/ข้อมูลติดต่อ, ไม่ส่ง stack trace
- [x] SEC04 secrets นอก Git, สิทธิ์ DB ขั้นต่ำ, phpMyAdmin แยก profile + loopback, named volume
- [x] SEC05 ธุรกรรมยืม–คืน + `FOR UPDATE` ล็อกผู้ใช้ก่อนเล่ม, กันยืมซ้ำพร้อมกัน, ห้ามลบข้อมูลที่มีประวัติ

### UI/UX
- [x] สีหลัก #2563EB, พื้น #F8FAFC, เน้น #F59E0B ตาม design tokens
- [x] สถานะมีข้อความคู่สี (ว่าง/คืนแล้ว #16A34A, ถูกยืม #F59E0B, เกินกำหนด #DC2626, จองไว้ #0EA5E9 — ยังไม่เปิดขั้นตอนจอง)
- [x] SweetAlert2 ทุกการแจ้งเตือน/ยืนยัน รวมข้อความจำนวนก่อนลบหลายรายการ
- [x] animation, `prefers-reduced-motion`, focus-visible, label ภาษาไทย, ปุ่มขั้นต่ำ 44px
- [x] ตรวจหน้าจอจริงเดสก์ท็อป 1440 px และมือถือ 360 px (ดูหมายเหตุการตรวจ)

## ผลทดสอบ (Docker)

| คำสั่ง | ผล |
|---|---|
| `docker compose config --quiet` | ผ่าน |
| `docker compose up -d --build` | ผ่าน, `/api/health` = `{"status":"ok"}`, frontend 200, proxy `/api` ผ่าน |
| `docker compose --profile admin up -d phpmyadmin` | ผ่าน, http://127.0.0.1:8081 ตอบ 200 |
| `docker compose --profile test exec -T api-test node --test tests/integration.test.js` | **ผ่าน 10/10** (SYS01, SEC01 x2, FR08, FR04, FR02/03/06, FR07, FR05, FR01, SEC03) |
| restart db+api บน stack หลัก | ข้อมูลตำแหน่งที่สร้างก่อน restart ยังอยู่ (`total=1`), เซสชันยังใช้ได้หลัง restart api |
| สิทธิ์ `lms_app` | `CREATE TABLE` ถูกปฏิเสธ (ERROR 1142) |

### ส่วนที่ยังไม่ได้เปิดตรวจด้วยตา
- หน้าจอ 768 px (แท็บเล็ต) ยังไม่ได้เปิดดูจริง — CSS ใช้ breakpoint 900/640 px ร่วมกับที่ตรวจ 1440 และ 360 px
- การคัดลอก clipboard สำเร็จจริง/ล้มเหลวจริงในเบราว์เซอร์ยังไม่ได้ทดสอบ (ทดสอบเฉพาะ logic และ fallback ในโค้ด); ต้องตรวจบน HTTPS หรือเครื่องที่ clipboard ถูกปฏิเสธ
- ฟอร์มสมัครสมาชิก, ฟอร์มยืม–คืน, หน้าผู้เกินกำหนด และ modal หนังสือ ตรวจผ่าน API/integration และ snapshot บางหน้า แต่ยังไม่ได้คลิกครบทุกฟอร์มด้วยตา
- ยังไม่ได้ทดสอบกับผู้ใช้จำนวนมากหรือ browser หลายรุ่น

## เรื่องที่ต้องตกลงก่อนใช้งานจริง

- ตัวเลขวันยืม/เพดานเล่ม/เวลาตัดรอบ (ปัจจุบัน `loan_days=14`, `max_loans=5` ในตาราง `settings`)
- ข้อความยินยอมและช่องทางติดต่อที่ต้องเก็บ (ปัจจุบันบังคับเบอร์โทรศัพท์, อีเมลไม่บังคับ)
- อายุรหัสชั่วคราว (1440 นาที) และวิธีส่งมอบรหัสให้เจ้าของบัญชี
- ยังไม่รวมขั้นตอนจองหรือเก็บค่าปรับตาม `REQUIREMENTS.md`
