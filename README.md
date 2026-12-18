# Library Management System (ระบบยืม–คืนหนังสือ)

ระบบห้องสมุดด้วย JavaScript บน Node.js แยก frontend (`frontend/`) และ backend (`backend/`) ใช้ MariaDB เป็นฐานข้อมูล จัดการผ่าน phpMyAdmin และทำงานทั้งหมดบน Docker

## เริ่มใช้งาน

```bash
cp .env.example .env
# แก้รหัสผ่านใน .env ให้เป็นค่าจริงก่อนเริ่ม
docker compose up -d --build
```

- เว็บแอป: http://localhost:8080
- API: http://localhost:3000 (ตรวจสถานะที่ `/api/health`)
- รัน migration + seed ครั้งแรกอัตโนมัติ через service `migrate` (ไม่เขียนทับข้อมูลเดิม)
- บัญชีเริ่มต้น: `ADMIN_USERNAME` / `ADMIN_PASSWORD` และ `LIBRARIAN_USERNAME` / `LIBRARIAN_PASSWORD` ใน `.env`
- นักเรียน/นักศึกษาสมัครเองที่หน้า “สมัครสมาชิกใหม่” (ต้องยอมรับการใช้ข้อมูล)

### ข้อมูลตัวอย่างและหน้าผู้เยี่ยมชม

- เปิด http://localhost:8080 โดยไม่ต้องเข้าสู่ระบบเพื่อค้นหาหนังสือ หรือกด “เข้าสู่ระบบ” / “สมัครสมาชิก” จากเมนูด้านบน
- Build ครั้งแรกจะเพิ่มหมวดหมู่ย่อย 40 หมวด (4 หมวดต่อหมวดหลักดิวอี้ 10 หมวด) หนังสือสมมติ 160 ชื่อ (4 ชื่อต่อหมวดย่อย) พร้อมรายการเล่มตัวอย่าง 160 เล่มในฐานข้อมูล และตำแหน่งล็อก A–J ชั้น 1–4
- ภาพปกตัวอย่าง PNG 160 ภาพอยู่ใน `frontend/public/images/covers/` และถูกคัดลอกเข้า Docker image โดยอัตโนมัติ ไม่ต้องดาวน์โหลดภาพจากอินเทอร์เน็ต
- ตั้ง `SEED_DEMO=false` ใน `.env` ก่อนเริ่มต้นฐานข้อมูล หากไม่ต้องการข้อมูลตัวอย่าง ระบบจะไม่เพิ่มซ้ำหลังเคย seed สำเร็จ และไม่ลบ/เขียนทับข้อมูลเก่า
- ค้นหาชื่อหนังสือ ผู้แต่ง หมวดหมู่ รหัสเล่ม หรือพิมพ์ตำแหน่ง เช่น “ล็อก A ชั้น 1” ได้ทั้งผู้เยี่ยมชม นักเรียน และบรรณารักษ์
- หากใช้ฐานข้อมูลเดิม ให้รัน `docker compose up -d --build` ตามปกติ โดยไม่ลบ volume

### phpMyAdmin (เฉพาะสภาพแวดล้อมจัดการภายใน)

```bash
docker compose --profile admin up -d phpmyadmin
```

เปิด http://localhost:8081 แล้วเข้าด้วยบัญชีผู้ดูแลฐานข้อมูล (ค่าใน `.env`) พอร์ตผูกกับ 127.0.0.1 เท่านั้น

### ทดสอบ integration (ฐานข้อมูลแยก `lms_test`)

```bash
docker compose --profile test up -d --build api-test
docker compose --profile test exec -T api-test node --test tests/integration.test.js
docker compose --profile test rm -sf api-test
```

### หยุดระบบ

```bash
docker compose down            # ข้อมูลใน volume lms_db_data ยังอยู่
docker compose down -v         # ล้างข้อมูลทั้งหมด (ระวัง)
```

## โครงสร้าง

- `docker-compose.yml` — บริการ db (MariaDB), migrate, api, frontend, phpmyadmin (profile admin), api-test (profile test)
- `db/init.sh` — สร้างฐาน `lms`, `lms_test` และให้สิทธิ์บัญชีแอปเฉพาะ SELECT/INSERT/UPDATE/DELETE
- `backend/` — Express API, migration/seed, integration tests
- `frontend/` — หน้าเว็บ SPA ภาษาไทย (SweetAlert2, Chart.js) และ Node static server + proxy `/api`
- `PLAN.md` — แผนพัฒนา Phase, Checklist และผลตรวจรับ

## นโยบายที่ตั้งต้นไว้ (แก้ได้ในตาราง settings)

| ค่า | ค่าเริ่มต้น | ความหมาย |
|---|---|---|
| `loan_days` | 14 | จำนวนวันยืม |
| `max_loans` | 5 | จำนวนเล่มที่ยืมค้างได้ต่อคน |
| `RESET_TTL_MINUTES` | 1440 | อายุรหัสชั่วคราว (นาที) |
| `SESSION_TTL_HOURS` | 12 | อายุเซสชัน |

รหัสสมาชิกใช้ปี ค.ศ. ตามเวลา Asia/Bangkok รูปแบบ `YYYYMMDDNNNN` เริ่ม `0001` ทุกวัน และหยุดออกเลขเมื่อครบ `9999`

> ความปลอดภัย: ตั้ง `COOKIE_SECURE=true` เมื่อให้บริการผ่าน HTTPS และไม่ commit ไฟล์ `.env`
