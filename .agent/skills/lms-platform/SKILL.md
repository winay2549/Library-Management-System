---
name: lms-platform
description: "ตั้งค่า Node.js, frontend/backend, Docker Compose, MariaDB, phpMyAdmin และ migration สำหรับระบบห้องสมุด"
---

# ตั้งค่า Node.js, frontend/backend, Docker Compose, MariaDB, phpMyAdmin และ migration สำหรับระบบห้องสมุด

อ่าน `REQUIREMENTS.md` ที่รากโปรเจกต์ก่อนเริ่ม แยกข้อเสนอออกจากเงื่อนไขที่ยืนยันแล้ว

1. ตรวจ package.json, lockfile และ Compose เดิม ใช้ JavaScript แยก frontend กับ backend ให้เว็บเข้าฐานผ่าน API เท่านั้น
2. แยกบริการเว็บ API MariaDB และ phpMyAdmin ใช้ชื่อ service เชื่อมฐานภายใน กำหนด healthcheck รอฐานพร้อมก่อน migrate ใช้ utf8mb4 และ named volume
3. ทำ .env.example ด้วยค่าตัวอย่าง ตรวจ .gitignore ใช้บัญชีแอปแยกจากผู้ดูแล เปิด phpMyAdmin ผ่านโปรไฟล์จัดการผูก loopback
4. ระบุ primary key, foreign key, unique และดัชนีตามงาน แยก seed จาก migration ห้ามเขียนทับข้อมูลเดิม
5. ตรวจด้วย docker compose config --quiet ในชุดทดสอบแยกใช้ docker compose up -d --build และ docker compose ps ตรวจ API อ่านไทยและคงข้อมูลหลัง restart ห้ามล้าง volume ผู้ใช้ ส่งคำสั่งเริ่ม URL ตามพอร์ตจริงและผล SYS01/SEC04 โดยปิดบัง secrets
