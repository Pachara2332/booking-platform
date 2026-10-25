# Booking Platform

ระบบจองคิวและสั่งล่วงหน้าแบบหลายร้าน (ร้านเสริมสวย, บาร์เบอร์, ร้านอาหาร) — Next.js + Supabase

แผนและการตัดสินใจทั้งหมด: [docs/PLAN.md](docs/PLAN.md)

## สถานะ

- M0 โครงโปรเจกต์ + schema + RLS + test — เสร็จ
- M1 แอดมินสร้างร้าน, login หลังร้าน, ตั้งค่าร้าน/เวลาเปิด/ช่าง/บริการ/เมนู/เวลารับ — เสร็จ (ยังไม่ได้ทดสอบกับ Supabase จริง)
- M2 จองคิว/เลื่อน/ยกเลิก (ลูกค้า), ตารางนัด + walk-in (ร้าน), สั่งอาหาร + ติดตามคิว (ลูกค้า), หน้าจอครัว realtime — เสร็จ (ยังไม่ได้ทดสอบกับ Supabase จริง)

- M3 มัดจำ/จ่ายก่อน: QR พร้อมเพย์ตามยอด, แนบสลิป, ตรวจผ่าน adapter (ตอนนี้ mock), คืนเงินเมื่อยกเลิก, หน้าการชำระเงินหลังร้าน — เสร็จ (ยังไม่ได้ทดสอบกับ Supabase จริง)
- M4 LIFF, LINE outbox และตัวเชื่อม EasySlip — โค้ดพร้อมใช้งานเมื่อแต่ละร้านตั้งค่าช่องทาง/กุญแจ; dev ยังใช้ mock หากไม่มี EasySlip key และต้องตั้ง scheduler ให้ LINE worker
- M5 เวรประจำรายช่าง, จองกับช่างคนไหนก็ได้ และเลื่อนนัดจากหลังร้าน — ใช้กฎเวลาและการกันจองซ้ำจากฐานข้อมูล
- ก่อน pilot ร้านจริงต้องทำรายการใน [docs/PLAN.md §10](docs/PLAN.md) ให้ครบ

หน้าลูกค้า: `/s/{slug}` · นัด/ออเดอร์ของฉัน: `/s/{slug}/me`

ร้านที่ตั้งค่า LINE Login สามารถให้ลูกค้าเปิด LIFF หรือใช้เบราว์เซอร์ต่อได้ ลูกค้าไม่ต้องเชื่อม LINE เพื่อจองหรือสั่งอาหาร Guest ที่ใช้อุปกรณ์และเบราว์เซอร์เดียวกันจะผูกกับ LINE เมื่อยืนยันตัวตน หากทั้งสองประวัติมีเบอร์ที่ยืนยันแล้วไม่ตรงกัน ระบบจะไม่รวมประวัติและไม่ออก LINE session เพื่อป้องกันข้อมูลข้ามคน ลูกค้ายังใช้ประวัติเดิมผ่านเว็บได้ การเชื่อมประวัติจากคนละช่องทางทำได้ที่ `/s/{slug}/me` ด้วย OTP ของเบอร์เดียวกันและความยินยอม การรวมประวัติจำกัดอยู่ภายในร้าน และเบอร์ที่กรอกตอนจองอย่างเดียวไม่ทำให้บัญชีถูกรวม

ตั้งค่าในหน้าข้อมูลร้าน: สร้าง LINE Login channel และ LIFF app ของร้านโดยเปิด `openid` scope แล้วกรอก LIFF ID กับ LINE Login channel ID ให้ครบทั้งคู่ ถ้าจะใช้ LINE OA ให้ LINE Login channel และ Messaging API channel อยู่ภายใต้ provider เดียวกัน ร้านที่ยังไม่ตั้งค่า LIFF ใช้ guest cookie ต่อไปได้

เชื่อม LINE OA ของร้าน: แต่ละร้านใช้ Messaging API channel และ OA ของตัวเอง ตั้งค่า channel ID, long-lived channel access token, channel secret และ LINE user ID สำหรับรับแจ้งร้านที่หน้า `/dashboard/{slug}/line` ระบบตรวจ token กับ LINE แล้วเก็บ token และ channel secret ใน Supabase Vault ต่อร้าน ไม่เก็บใน env หรือโค้ด ตั้ง webhook URL ตามที่หน้าแสดงใน LINE Developers, เปิด Use webhook และ Webhook redelivery แล้วปิดข้อความตอบกลับอัตโนมัติใน LINE OA Manager ผู้รับต้องเพิ่มเพื่อนหรือเริ่มแชทกับ OA ก่อน

เจ้าของร้านและพนักงานตอบข้อความได้ที่ `/dashboard/{slug}/inbox` ระบบตรวจลายเซ็น webhook แยกตาม channel ของร้าน เก็บข้อความตัวอักษรและข้อความแทนสื่อ 180 วัน แล้วลบเก่าอัตโนมัติ รูปและไฟล์เปิดดูจาก LINE OA Manager; เมื่อผู้ใช้ยกเลิกส่ง ข้อความจะถูกลบจาก inbox ด้วย worker ส่งข้อความตอบผ่าน LINE push API พร้อม retry ลูกค้าที่ไม่ได้เพิ่ม OA เป็นเพื่อนตอบกลับได้ภายใน 7 วันหลังส่งข้อความล่าสุด; หลังจากนั้นให้ลูกค้าทัก OA ใหม่หรือเพิ่ม/ปลดบล็อก OA ก่อน ตั้ง scheduler ให้เรียก worker ตามคำสั่งด้านล่าง

ลูกค้าสมัครสมาชิกด้วย OTP ได้ที่ `/s/{slug}/me` โดยใช้เบอร์มือถือที่ normalize เป็น E.164 ระบบเชื่อมประวัติเฉพาะภายในร้านเดียว และจะไม่รวมจากเบอร์ที่ลูกค้ากรอกตอนจองอย่างเดียว ต้องตั้ง Supabase Phone Auth พร้อม SMS provider ก่อนใช้งานจริง ระบบจำกัดการขอ/ตรวจ OTP และบันทึก consent เวอร์ชันกับเวลาที่ยืนยัน

ลูกค้าที่มีประวัติในร้านดาวน์โหลดสำเนาข้อมูลของตัวเองได้จาก `/s/{slug}/me` ไฟล์ JSON รวมประวัตินัด ออเดอร์ การชำระเงิน และบทสนทนา LINE ที่เชื่อมกับตัวตนของลูกค้า แต่ไม่รวมบันทึกภายในร้านหรือข้อมูลสลิป; ลิงก์รูปอ้างอิงเป็น signed URL อายุ 1 ชั่วโมง และจำกัดการดาวน์โหลดต่อ IP

ตั้ง `CRON_SECRET` เป็นค่าสุ่มอย่างน้อย 32 ตัว แล้วตั้ง scheduler ให้เรียก `GET /api/cron/line-notifications` ทุกนาทีด้วย header `Authorization: Bearer <CRON_SECRET>` การส่งข้อความใช้ outbox: ถ้า LINE ไม่พร้อม รายการจองและออเดอร์ยังบันทึกได้ worker จะลองส่งใหม่และใช้ LINE retry key เดิมเพื่อกันส่งซ้ำ

บริการตัดผมตั้งค่า “ลูกค้าแนบรูปทรงผมหรือภาพอ้างอิงได้” แยกเป็นรายบริการได้ ไม่ขึ้นกับประเภทร้าน ร้านเสริมสวยที่รับตัดผมชายจึงเปิดตัวเลือกนี้ให้บริการตัดผมชายได้โดยไม่ต้องเปลี่ยนประเภทร้าน ลูกค้าแนบได้ 1 รูป ระบบบีบอัดเป็น JPG และให้ร้านดูได้จากรายละเอียดนัดเท่านั้น รูปเก็บใน private storage และลบอัตโนมัติเมื่อนัดถูกยกเลิก หรือ 30 วันหลังเวลานัด; ไฟล์ที่อัปโหลดแต่จองไม่สำเร็จลบหลัง 1 ชั่วโมง worker เดิมที่เรียกทุกนาทีจะลบไฟล์และ metadata ที่หมดอายุ

## เริ่มต้น

```bash
npm install --legacy-peer-deps
cp .env.example .env.local
```

สร้าง `CUSTOMER_SESSION_SECRET` ยาวอย่างน้อย 32 ตัว เช่น `openssl rand -base64 48`

ใส่ค่า Supabase ใน `.env.local` จาก Supabase project สำหรับ dev (ไม่ใช่ production)

### Database

migration อยู่ที่ `supabase/migrations/` และข้อมูลตัวอย่าง 3 ร้านอยู่ที่ `supabase/seed.sql`

- รันในเครื่อง (ต้องมี Docker): `npx supabase start` แล้ว `npx supabase db reset`
- ขึ้น Supabase cloud (dev project): `npx supabase link --project-ref <ref>` แล้ว `npx supabase db push --linked`

### ตั้งค่า Supabase Auth (ทำครั้งเดียวต่อ project)

1. Authentication → Settings: เปิด `Allow new users to sign up` เพื่อให้สมัครด้วยเบอร์ได้
2. Email provider: เปิด Email/password สำหรับพนักงาน แต่ปิดการสร้างผู้ใช้ใหม่ผ่าน Email (`auth.email.enable_signup=false`); Phone provider ต้องเปิดการสมัครผ่าน SMS และการยืนยันเบอร์ (`auth.sms.enable_signup=true`, `auth.sms.enable_confirmations=true`) ลูกค้าที่สมัครด้วยเบอร์ไม่มีสิทธิ์หลังร้านจนกว่าแอดมินจะเพิ่มสมาชิกให้ร้าน
3. Authentication → Sign In / Providers → Phone: เปิด Phone และเชื่อม SMS provider ที่ Supabase รองรับ โดยตรวจสอบเส้นทางส่งไปยังเครือข่ายมือถือในไทยก่อนเลือก เช่น Twilio หรือ Vonage ตั้งค่า OTP เป็นรหัสตัวเลขและทดสอบรับรหัสบนเบอร์จริงก่อน pilot; การเชื่อมต่อ MessageBird ของ Supabase ใช้ API รุ่นก่อนเปลี่ยนเป็น Bird จึงไม่ควรเลือกกับบัญชี Bird ใหม่
4. ตั้ง Supabase Auth rate limits ให้เหมาะกับงบ SMS และทดสอบ cooldown, OTP หมดอายุ และส่งซ้ำก่อน pilot คู่มือ: [Supabase Phone sign-in](https://supabase.com/docs/guides/auth/phone-login) และ [Supabase rate limits](https://supabase.com/docs/guides/auth/rate-limits)
5. สร้าง super admin คนแรก (สร้างบัญชี + รหัสผ่านชั่วคราว + สิทธิ์แอดมิน ในคำสั่งเดียว รันซ้ำ = รีเซ็ตรหัส)
   ```bash
   npm run admin:create -- you@example.com
   ```
6. เข้า `/login` ด้วยรหัสที่ได้ → ระบบบังคับตั้งรหัสผ่านใหม่ → `/admin` สร้างร้าน (ได้รหัสผ่านเจ้าของร้านแสดงครั้งเดียว)
7. เจ้าของร้านเพิ่มพนักงาน/ครัวเองได้ที่หน้า "ทีมงาน" และรีเซ็ตรหัสให้ได้

ไม่ต้องพึ่งอีเมลในการเข้าระบบ · ประวัติเข้าระบบดูได้ที่ `/admin/auth-log`

สิทธิ์หลังร้านแยกตามสมาชิกของแต่ละร้าน: เจ้าของร้าน พนักงาน และครัวเห็นข้อมูลเฉพาะร้านที่ผูกบัญชีไว้ โดยข้อมูลร้านและบริการแยกด้วย `shop_id` และหน้าร้านใช้ URL `/s/{slug}` ส่วน super admin เข้าศูนย์จัดการ `/admin` เพื่อเลือกร้านช่วยดูแลได้ และจะแสดงบทบาทผู้ดูแลระบบแยกจากเจ้าของร้าน

เจ้าของร้านตั้งเวรรายสัปดาห์ของช่างแต่ละคนที่หน้า "ช่าง" ได้ ถ้ายังไม่กำหนดเวร ระบบใช้เวลาเปิดร้านเหมือนเดิม ลูกค้าเลือก "ช่างคนไหนก็ได้" ได้ และร้านเลื่อนนัดไปยังช่าง/เวลาที่ว่างจากตารางนัด

## คำสั่ง

| คำสั่ง | ทำอะไร |
|---|---|
| `npm run dev` | เปิด dev server |
| `npm run admin:create -- <email>` | สร้าง/รีเซ็ต super admin |
| `npm test` | รัน unit test + DB test ทั้งหมด |
| `npm run db:test` | รันเฉพาะ DB test (migration, RLS, constraint) บน PGlite ในเครื่อง ไม่ต่อ DB จริง |
| `npm run typecheck` | ตรวจ type |
| `npm run lint` | ตรวจ lint |

## หมายเหตุ

- `SLIP_PROVIDER=mock` ใช้ได้เฉพาะ dev — mock ให้ผ่านทุกสลิป (ชื่อไฟล์มีคำว่า `fail` = ยอดไม่ตรง, `wrong` = บัญชีผิด, `old` = สลิปเก่า, `blur` = อ่านไม่ได้, รูปเดิมซ้ำ = สลิปซ้ำ) ใน production ระบบจะไม่ยอมใช้ mock
- `SLIP_PROVIDER=easyslip` ใช้ EasySlip v2 ตรวจสลิปจริง เจ้าของร้านตั้ง API key ของ branch ที่แยกเฉพาะร้านและเลขบัญชีรับเงินที่ผูกกับพร้อมเพย์ในหน้า `/dashboard/{slug}/slip-provider` โดย branch ต้องมีบัญชีเดียว ระบบเก็บ key ใน Supabase Vault และตรวจบัญชีที่ EasySlip จับคู่ให้ตรงกับบัญชีร้านก่อนยืนยันเงิน หาก EasySlip ขัดข้องจะไม่หักจำนวนครั้งที่ลูกค้าแนบสลิป
- ควรใช้ Node.js 22 ขึ้นไป (`@supabase/supabase-js` เตือนว่าจะเลิกรองรับ Node 20)

- ต้องใช้ `--legacy-peer-deps` เพราะ npm 10 ติดตั้ง vitest แบบปกติแล้ว error (`Cannot read properties of null (reading 'edgesOut')`)
- เงินทุกจุดเก็บเป็นสตางค์ (integer)
