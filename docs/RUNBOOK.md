# Runbook เมื่อระบบมีปัญหา (production)

ใช้ตอนมีเหตุใน production แต่ละเรื่องแบ่งเป็น อาการ · ดูที่ไหน · ทำอะไร · แจ้งใคร ทุกขั้นอิงจากโค้ดที่มีอยู่ เรื่องที่ระบบยังไม่รองรับเขียนว่า "ยังไม่มี"

กติกาเดิมของ repo ยังใช้: SQL ทุกคำสั่งในไฟล์นี้ให้เจ้าของ project รันเองใน Supabase SQL editor (ส่วนใหญ่เป็นคำสั่งอ่านอย่างเดียว คำสั่งที่แก้ข้อมูลเขียนกำกับไว้) ห้ามวาง secret, token หรือรหัสผ่านลงแชท issue หรือ log

## ผู้ติดต่อ

| บทบาท | ชื่อ / ช่องทาง |
|---|---|
| เจ้าของระบบ (เข้าถึง Vercel, Supabase, Vault) | ยังไม่มี กรอกก่อน go-live |
| ผู้ดูแลแพลตฟอร์ม (`/admin`) | ยังไม่มี กรอกก่อน go-live |
| ผู้ติดต่อของแต่ละร้าน | ดูเบอร์ร้านในหน้า `/admin/shops/{id}` หรือหน้าร้าน |

ช่องทางประกาศเหตุขัดข้องถึงทุกร้านพร้อมกัน (status page, กลุ่ม LINE ร้านค้า): ยังไม่มี

## เช็คเร็วก่อนเริ่ม

```bash
curl -s {APP_BASE_URL}/api/health
```

ตอบ `{ ok, database, worker }` (`src/app/api/health/route.ts`)

- `database: false` = อ่านตาราง `shops` ไม่ได้ ไปหัวข้อ 1
- `worker: false` = มีแจ้งเตือน LINE ใน `notifications_outbox` สถานะ `pending` ค้างเกิน 15 นาที ไปหัวข้อ 2
- ไม่ตอบเลย หรือได้หน้า error ของ Vercel ไปหัวข้อ 1

Error tracking: Sentry เมื่อตั้ง `SENTRY_DSN`/`NEXT_PUBLIC_SENTRY_DSN` (ดู README) ถ้ายังไม่ตั้ง ดู error ได้จาก Vercel → Project → Logs เท่านั้น

---

## 1. เว็บล่ม / เปิดหน้าร้านไม่ได้

**อาการ**
- บริการตรวจ uptime แจ้งว่า `/api/health` ไม่ได้ 200
- ลูกค้าเปิด `/s/{slug}` ไม่ได้ หรือร้านเข้า `/dashboard` ไม่ได้
- ทุกคน login ไม่ได้และเห็น "ลองเข้าระบบหลายครั้งเกินไป กรุณารอ 15 นาที" พร้อมกัน: rate limit (`src/lib/rate-limit.ts`) ปฏิเสธทุกคำขอเมื่อเรียก RPC `hit_rate_limit` ไม่สำเร็จ จึงมักแปลว่า DB มีปัญหา ไม่ใช่มีคนเดารหัส

**ดูที่ไหน**
1. ผล `/api/health` ด้านบน
2. Supabase: https://status.supabase.com และหน้า project (project ถูก pause หรือไม่, Database → Reports, Logs)
3. Vercel: https://www.vercel-status.com, Project → Deployments (deploy ล่าสุดสำเร็จไหม เพิ่ง deploy อะไรไป), Project → Logs
4. ถ้าเพิ่ง deploy: migration ใหม่ถูก `db push` ขึ้น production แล้วหรือยัง และ env ครบไหม โค้ดที่ throw ทันทีเมื่อ env ไม่ครบ: `serverEnv()` (`SUPABASE_SERVICE_ROLE_KEY`, `CUSTOMER_SESSION_SECRET` อย่างน้อย 32 ตัว) และ `privacyEnv()` (`PRIVACY_OPERATOR_NAME`, `PRIVACY_CONTACT_EMAIL`) ใน `src/lib/env.ts`

**ทำอะไร**
- Supabase ล่มทั้ง region: รอ ระหว่างนั้นระบบรับจองแทนไม่ได้ (โหมดสำรอง: ยังไม่มี) การจองที่หมดเวลาชำระจะถูกปล่อยเมื่อ DB กลับมา (job `release-expired-holds`)
- Project ถูก pause: กด Restore ในหน้า project
- Deploy ใหม่พัง: Vercel → Deployments เลือก deployment ก่อนหน้าที่ใช้ได้ → Promote / Instant Rollback แล้วค่อยแก้โค้ดใน branch ใหม่ตามขั้นตอน PR ปกติ ถ้า deploy นั้นมาพร้อม migration ห้ามแก้ไฟล์ migration เดิม ให้เพิ่ม migration ใหม่
- env หาย: เพิ่มใน Vercel → Settings → Environment Variables แล้ว redeploy (ค่า env มีผลเฉพาะ deployment ใหม่)

**แจ้งใคร**: เจ้าของระบบ และร้านที่กำลังเปิดรับจองหรือมีงานวันนั้น (ยังไม่มีช่องทางแจ้งทุกร้านพร้อมกัน)

---

## 2. แจ้งเตือนค้าง (worker นาทีละครั้งไม่ทำงาน)

worker คือ `GET /api/cron/line-notifications` (`src/app/api/cron/line-notifications/route.ts`) ต้องมี header `Authorization: Bearer <CRON_SECRET>` (ยาวอย่างน้อย 32 ตัว) ทุกครั้งที่รันจะ: ส่งแจ้งเตือน LINE, ส่งข้อความตอบ LINE, ส่งแจ้งเตือนและข้อความตอบ Messenger, ลบรูปอ้างอิงและสลิปที่หมดอายุ, purge ข้อความ inbox เก่า, anonymize โปรไฟล์ลูกค้าที่ไม่มีกิจกรรม 2 ปี ถ้าขั้นใดขั้นหนึ่งพัง ทั้งก้อนตอบ 503 `worker_failed` (ขั้นที่ทำไปแล้วไม่ถูกย้อน)

ตัวเรียกคือ pg_cron job `notification-worker` ใน Supabase ที่รัน `public.invoke_notification_worker()` ทุกนาที ฟังก์ชันอ่าน Vault secret `notification_worker_url` และ `notification_worker_secret` แล้วยิง HTTP ผ่าน `pg_net` ถ้า secret ตัวใดไม่มี ฟังก์ชันจบเงียบ ๆ ไม่มี error (migration `20261119180000_notification_worker_and_waitlist_leave.sql`, ตั้งค่าตาม README)

**อาการ**
- `/api/health` ได้ `worker: false`
- ลูกค้าไม่ได้ LINE ยืนยันการจอง เตือนนัด หรือ "อาหารพร้อมรับ"
- ร้านกดตอบแชทใน `/dashboard/{slug}/inbox` แล้วข้อความไม่ถึงลูกค้า
- ร้านไม่ได้ LINE "มีการจองใหม่" หรือ "มีสลิปรอตรวจ"

**ดูที่ไหน** (SQL editor)
1. job ยังอยู่และ active ไหม
   ```sql
   select jobid, jobname, schedule, active from cron.job;
   ```
   ต้องมี `notification-worker` และ `release-expired-holds`
2. ประวัติการรันและผล HTTP: ใช้คำสั่งสองตัวใน README หัวข้อการตั้ง scheduler (`cron.job_run_details` และ `net._http_response`) แล้วอ่านผล
   - ไม่มีแถวใน `net._http_response` เลย: secret ใน Vault ไม่ครบ หรือ `pg_net`/`pg_cron` ไม่ได้เปิด
   - `401` `unauthorized`: `notification_worker_secret` ใน Vault ไม่ตรงกับ `CRON_SECRET` ใน Vercel หรือ `CRON_SECRET` สั้นกว่า 32 ตัว
   - `404`: `notification_worker_url` ผิด (โดเมนเปลี่ยน หรือใส่ path ผิด)
   - `503` `worker_failed`: เรียกถึงแล้วแต่ขั้นใดขั้นหนึ่งพัง ดู Vercel Logs ของ route นี้
   - timeout: ฟังก์ชันตั้ง timeout 30 วินาที
3. ตรวจว่ามี secret ครบ (ไม่แสดงค่า)
   ```sql
   select name, updated_at from vault.secrets where name in ('notification_worker_url', 'notification_worker_secret');
   ```
4. ดูคิวที่ค้าง
   ```sql
   select status, count(*) from public.notifications_outbox group by status;
   select template, attempts, last_error, next_attempt_at from public.notifications_outbox where status in ('pending', 'failed') order by next_attempt_at desc limit 20;
   select status, count(*) from public.messenger_notifications group by status;
   ```

**ทำอะไร**
- secret ไม่ครบหรือผิด: สร้างหรือแก้ตาม README (`vault.create_secret` / `vault.update_secret`) ถ้าเปลี่ยน `CRON_SECRET` ใน Vercel ต้อง redeploy และแก้ Vault ให้ตรงกันทั้งคู่
- job หาย: รัน `cron.schedule` ตามที่อยู่ใน migration ข้างต้นอีกครั้ง (คำสั่งนี้แก้การตั้งค่า)
- ทดสอบเรียก worker เองครั้งเดียว (เจ้าของระบบรันในเครื่องตัวเอง ไม่วางค่า secret ในที่อื่น):
  ```bash
  curl -s -H "Authorization: Bearer $CRON_SECRET" {APP_BASE_URL}/api/cron/line-notifications
  ```
  ได้ JSON จำนวนที่ส่ง แปลว่า route ปกติ ปัญหาอยู่ฝั่ง pg_cron/Vault
- พอ worker กลับมา รายการ `pending` จะถูกส่งเอง ส่วนข้อความที่ไม่เกี่ยวแล้ว (นัดถูกยกเลิก เวลานัดผ่านไปแล้ว) ระบบเปลี่ยนเป็น `cancelled` ไม่ส่ง
- รายการที่ลองครบ 8 ครั้งแล้วเป็น `failed` จะไม่ถูกส่งซ้ำ วิธีส่งใหม่จากหลังร้านหรือแอดมิน: ยังไม่มี ให้ร้านติดต่อลูกค้าเอง
- job `release-expired-holds` ไม่ทำงานด้วย: การจองที่หมดเวลาชำระจะค้างสถานะรอชำระจน job กลับมา job นี้อยู่ใน pg_cron เหมือนกันแต่ไม่ผ่าน worker และไม่ใช้ Vault

**แจ้งใคร**: เจ้าของระบบ และร้านที่มีนัด/ออเดอร์/งานในช่วงที่ค้าง ให้ร้านโทรยืนยันลูกค้าที่จองในช่วงนั้น

---

## 3. LINE webhook หรือการส่ง LINE ล้มเหลว

webhook ต่อร้านคือ `POST /api/line/webhook/{slug}` (`src/app/api/line/webhook/[slug]/route.ts`) ตรวจ `x-line-signature` ด้วย channel secret ของร้านที่เก็บใน Vault ส่วนการส่งข้อความใช้ token ของร้านจาก Vault (`src/lib/line/outbox.ts`)

**อาการ**
- แชทลูกค้าไม่เข้า `/dashboard/{slug}/inbox`
- ปุ่ม Rich Menu "ดูบริการ" / "ติดต่อร้าน" ไม่ตอบการ์ด
- แจ้งเตือนของร้านเดียวไม่ถึงใครเลย ขณะที่ร้านอื่นปกติ

**ดูที่ไหน**
1. LINE Developers → channel ของร้าน → Messaging API → Webhook URL กด Verify และดูสถิติ error ของ webhook
2. Vercel Logs กรองด้วย `/api/line/webhook/{slug}` แล้วดู status
   - `404` `not_found`: slug ผิด ร้านถูกปิด (`active = false`) หรือแอดมินเปลี่ยน slug แล้ว webhook ไม่ตาม redirect ต้องแก้ URL ใน LINE Developers ให้เป็น slug ใหม่ (README: เปลี่ยน slug ต้องตั้ง webhook, LIFF endpoint และเผยแพร่เมนูใหม่)
   - `404` `not_configured`: ร้านยังไม่ได้บันทึก Channel secret
   - `401` `invalid_signature`: Channel secret ในระบบไม่ตรงกับ channel (เช่น ร้านกด reissue ใน LINE Developers)
   - `503` `event_processing_failed` / `card_reply_failed`: บันทึกลง DB หรือส่งการ์ดไม่สำเร็จ LINE จะส่งซ้ำเองถ้าเปิด Webhook redelivery
3. ฝั่งส่ง: `last_error` ใน `notifications_outbox` (SQL หัวข้อ 2) และ `line_messages` (ข้อความตอบจาก inbox)
   - `LINE HTTP 401`: token หมดอายุหรือถูก revoke ไม่ retry
   - `LINE HTTP 429` หรือ 5xx: retry สูงสุด 8 ครั้ง 429 ต่อเนื่องอาจเป็นโควตาข้อความรายเดือนของ OA หมด ดูใน LINE OA Manager
   - `LINE token unavailable` / `worker error`: อ่าน token จาก Vault ไม่ได้

**ทำอะไร**
- เจ้าของร้านเข้า `/dashboard/{slug}/line` (เมนู "แจ้งเตือน LINE") กรอก "Channel secret ใหม่" หรือ "Long-lived channel access token ใหม่" แล้ว "บันทึกการเชื่อมต่อ" ระบบตรวจ token กับ LINE ก่อนเก็บ
- ตรวจใน LINE Developers ว่าเปิด Use webhook และ Webhook redelivery และปิดข้อความตอบกลับอัตโนมัติใน LINE OA Manager
- ร้านไม่ได้รับแจ้งเตือนของร้านเอง: ตรวจ "LINE user ID สำหรับแจ้งร้าน" และให้คนนั้นเพิ่มเพื่อน OA ก่อน
- ตอบลูกค้าไม่ได้หลัง 7 วันนับจากข้อความล่าสุด (ลูกค้าไม่ได้เพิ่มเพื่อน): เป็นข้อจำกัดที่ตั้งใจ ให้ลูกค้าทักหรือเพิ่มเพื่อน OA ใหม่
- รูปและไฟล์จากลูกค้าไม่แสดงใน inbox โดยตั้งใจ ให้ร้านเปิดใน LINE OA Manager

**แจ้งใคร**: เจ้าของร้านนั้น (ร้านถือ channel และ token เอง ผู้ดูแลแพลตฟอร์มไม่มีค่าเหล่านี้)

---

## 4. Messenger ล้มเหลว

webhook ต่อร้านคือ `/api/messenger/webhook/{slug}` (`src/app/api/messenger/webhook/[slug]/route.ts`) GET ใช้ตรวจ Verify token ส่วน POST ตรวจ `X-Hub-Signature-256` ด้วย App secret ของร้าน

**อาการ**
- ตั้ง Callback URL ใน Meta แล้ว verify ไม่ผ่าน
- แชท Messenger ไม่เข้าแท็บ Messenger ใน inbox (`/dashboard/{slug}/inbox?channel=messenger`)
- ลูกค้ากด "รับแจ้งเตือนทาง Messenger" แล้วไม่ได้ข้อความยืนยัน หรือไม่เห็นปุ่มนี้เลย

**ดูที่ไหน**
1. Vercel Logs กรองด้วย `/api/messenger/webhook/{slug}`
   - GET `403`: Verify token ไม่ตรงกับที่หน้า `/dashboard/{slug}/messenger` แสดง
   - POST `401` `invalid_signature`: App secret ในระบบไม่ตรงกับ Meta app
   - POST `503` `event_processing_failed`: บันทึกหรือผูก PSID ไม่สำเร็จ
2. `last_error` ใน `messenger_messages` (ข้อความตอบ) และ `messenger_notifications` (แจ้งเตือน)
   - `Messenger: outside 24-hour reply window` และแจ้งเตือนสถานะ `cancelled`: ลูกค้าไม่ได้ทักเพจใน 24 ชั่วโมง เป็นข้อจำกัดของ Meta ไม่ใช่บั๊ก ส่งนอก 24 ชั่วโมง (Utility template): ยังไม่มี
   - `Messenger: customer is not receiving messages`: ลูกค้าปิดรับข้อความจากเพจ
   - `Messenger HTTP 400 code 190` หรือ 4xx อื่น: Page access token ใช้ไม่ได้
3. ปุ่มรับแจ้งเตือนไม่แสดง: ตรวจว่าตั้ง `MESSENGER_LINK_SECRET` ใน Vercel แล้ว ถ้าไม่ตั้ง ปุ่มไม่แสดงและ webhook ไม่ผูก PSID

**ทำอะไร**
- เจ้าของร้านกรอก App secret หรือ Page access token ใหม่ที่หน้า Messenger แล้ว "บันทึกการเชื่อมเพจ" จากนั้นกด "เผยแพร่เมนู" อีกครั้งเพื่อ subscribe เพจใหม่
- ตรวจ Webhook fields ใน Meta app: `messages`, `messaging_postbacks`, `messaging_referrals`
- รับแชทได้เฉพาะบัญชีที่มีบทบาทในแอป: แอปยังไม่ผ่าน App Review ทดสอบด้วยบัญชีอื่นตาม PLAN §10
- แจ้งเตือนฝั่งร้านทาง Messenger: ยังไม่มี (ร้านรับแจ้งเตือนทาง LINE เท่านั้น)

**แจ้งใคร**: เจ้าของร้านนั้น

---

## 5. SMS / OTP ไม่มา

ลูกค้าขอ OTP ที่ `/s/{slug}/me` ผ่าน `/api/customer/phone-otp` ซึ่งเรียก Supabase Phone Auth แล้ว Supabase เรียก Send SMS hook ที่ `/api/auth/send-sms` เพื่อส่งผ่าน ThaiBulkSMS (`src/app/api/auth/send-sms/route.ts`) OTP ใช้เฉพาะสมัครสมาชิกและเชื่อมประวัติ ลูกค้ายังจองและสั่งอาหารได้โดยไม่ต้องมี OTP

**อาการ**
- ลูกค้าเห็น "ระบบ SMS ยังไม่พร้อม กรุณาลองภายหลังหรือติดต่อร้าน"
- ลูกค้าเห็น "ขอรหัสหรือยืนยันถี่เกินไป กรุณารอสักครู่": ติด rate limit (ขอรหัสได้ 3 ครั้งต่อเบอร์ และ 5 ครั้งต่อ IP ใน 15 นาที) ไม่ใช่ระบบล่ม

**ดูที่ไหน**
1. Vercel Logs กรองด้วย `/api/auth/send-sms`
   - `500` "SMS provider is not configured": ขาด `SEND_SMS_HOOK_SECRET`, `THAIBULKSMS_API_KEY`, `THAIBULKSMS_API_SECRET` หรือ `THAIBULKSMS_SENDER`
   - `401` "Invalid signature": `SEND_SMS_HOOK_SECRET` ไม่ตรงกับ secret ของ hook ใน Supabase (เช่น มีคนกด Generate secret ใหม่)
   - `400` "รองรับเฉพาะเบอร์มือถือในประเทศไทย": เบอร์ไม่ใช่มือถือไทย ตั้งใจ
   - `502`: ThaiBulkSMS ตอบไม่สำเร็จ ไม่ตอบใน 4 วินาที หรือคืน `bad_phone_number_list`
   - ไม่มี log ของ route นี้เลย: Supabase ไม่ได้เรียก hook ดู Supabase → Authentication → Auth Hooks และ Supabase Logs (Auth) ว่าใช้ hook นี้หรือ provider อื่น และติด rate limit ของ Supabase Auth หรือไม่
2. หน้า ThaiBulkSMS: เครดิตคงเหลือ, sender name ยังอนุมัติอยู่, รายงานการส่ง

**ทำอะไร**
- env ขาดหรือ secret ไม่ตรง: แก้ใน Vercel แล้ว redeploy
- เครดิตหมด: เติมเครดิต ThaiBulkSMS
- ระหว่างรอ แจ้งร้านว่าลูกค้ายังจองได้ตามปกติ แค่สมัครสมาชิกด้วยเบอร์ไม่ได้ชั่วคราว
- ประวัติการขอ OTP ของลูกค้าในหน้า `/admin/auth-log`: ยังไม่มี (หน้านั้นเก็บเฉพาะการเข้าระบบหลังร้าน)

**แจ้งใคร**: เจ้าของระบบ (ถือบัญชี ThaiBulkSMS และ env) ถ้ากระทบหลายร้านให้แจ้งร้านที่ใช้สมาชิกด้วยเบอร์

---

## 6. สลิปค้างตรวจ

`SLIP_PROVIDER=manual`: ลูกค้าแนบสลิป แล้วเจ้าของร้านตรวจกับแอปธนาคารเองที่ `/dashboard/{slug}/payments` (เมนู "การชำระเงิน") `SLIP_PROVIDER=slipok`: ร้านที่ใช้พร้อมเพย์ตรวจอัตโนมัติผ่าน SlipOK ส่วนร้านที่อัปโหลดรูป QR รับเงินยังตรวจเองแบบ manual

### SlipOK ล่มหรือโควตาหมด

**อาการ**
- ลูกค้าแจ้งว่าแนบสลิปแล้วขึ้น "ระบบตรวจสลิปขัดข้อง กรุณาลองอีกครั้ง" ซ้ำ ๆ (ครั้งนี้ไม่นับเป็นการแนบ และลบรูปสลิปทิ้ง) หรือเปิดหน้าชำระแล้วขึ้น "ร้านยังไม่พร้อมรับชำระออนไลน์" (ไม่ได้ตั้ง `SLIPOK_API_KEY`/`SLIPOK_BRANCH_ID`)
- สลิปจากธนาคารหนึ่งถูกปฏิเสธว่า "บัญชีผู้รับไม่ใช่บัญชีของร้าน" ทั้งที่โอนเข้าพร้อมเพย์ร้านถูกต้อง

**ดูที่ไหน**
- แดชบอร์ด SlipOK ของสาขา: โควตาคงเหลือ วันหมดแพ็กเกจ และประวัติการเรียก หรือ `GET https://api.slipok.com/api/line/apikey/<branch>/quota` พร้อม header `x-authorization` (รันจากเครื่องผู้ถือ key อย่าวาง key ในแชทหรือ log)
- รหัสจาก SlipOK และสิ่งที่ลูกค้าเห็น: 1001–1004, 1015 (สาขา/key/แพ็กเกจหมดอายุ/โควตาหมด) และ 1009 (ธนาคารขัดข้อง), 1010 (สลิป BBL/SCB ต้องรอสักครู่), timeout 15 วินาที, HTTP 5xx → "ระบบตรวจสลิปขัดข้อง" ไม่นับครั้ง; 1006–1008, 1011 → "อ่านสลิปไม่ได้" นับครั้ง
- สลิปที่ถูกปฏิเสธเก็บรายละเอียดใน `payments.provider_response` (ยอด, เวลา, เลขพร้อมเพย์ผู้รับแบบปิดบางส่วน)
  ```sql
  select id, shop_id, reject_reason, provider_response, created_at from public.payments where provider = 'slipok' and status = 'pending' and reject_reason is not null order by created_at desc limit 50;
  ```

**ทำอะไร**
- โควตาหมด/แพ็กเกจหมดอายุ: เติมแพ็กเกจใน SlipOK ใช้ได้ทันทีไม่ต้อง deploy
- key ผิดหรือถูกเปลี่ยน: แก้ `SLIPOK_API_KEY`/`SLIPOK_BRANCH_ID` ใน Vercel แล้ว redeploy
- SlipOK ล่มนาน: เปลี่ยน `SLIP_PROVIDER=manual` ใน Vercel แล้ว redeploy ลูกค้าจะกรอกยอดและเลขอ้างอิงให้ร้านตรวจเองตามด้านล่าง แจ้งเจ้าของร้านให้เฝ้าหน้าการชำระเงิน กลับเป็น `slipok` เมื่อ SlipOK ปกติ
- เลขพร้อมเพย์ผู้รับที่ธนาคารปิดไว้จนเห็นไม่ถึง 4 หลัก หรือแสดงแค่เลขบัญชีธนาคาร: ระบบปฏิเสธเพื่อกันโอนเข้าบัญชีอื่น หน้าการชำระเงินของร้านเห็นเหตุผลล่าสุด แต่ปุ่มยืนยันขึ้นเฉพาะรายการที่ลูกค้าส่งให้ร้านตรวจ (โหมด manual) ร้านจึงยืนยันรายการนี้แทนไม่ได้ ให้แนะนำลูกค้าโอนจากแอปธนาคารอื่น ถ้าเกิดกับธนาคารหลักบ่อยให้เปลี่ยนเป็น `SLIP_PROVIDER=manual` ชั่วคราวและแจ้งเจ้าของระบบ

### สลิปรอเจ้าของร้านตรวจ (manual)

**อาการ**
- ลูกค้าแจ้งว่าโอนแล้วแต่การจองถูกยกเลิก หรือออเดอร์ไม่เข้าครัว
- หน้าการชำระเงินมีรายการ "รอตรวจสลิป" ค้างหลายรายการ

**ดูที่ไหน**
- หน้า "การชำระเงิน" ของร้าน ปุ่มยืนยันและปฏิเสธใช้ได้เฉพาะเจ้าของร้านและผู้ดูแลแพลตฟอร์ม พนักงานและครัวกดไม่ได้
- จำนวนค้างทุกร้าน (หน้ารวมสำหรับแอดมิน: ยังไม่มี)
  ```sql
  select shop_id, count(*), min(review_requested_at) from public.payments where status = 'pending' and review_requested_at is not null group by shop_id;
  ```
- ร้านได้ LINE "มีสลิปรอตรวจ" ไหม ถ้าไม่ได้ ดูหัวข้อ 2 และ 3

**ทำอะไร**
- ให้เจ้าของร้านเปิดแอปธนาคาร เทียบยอดและเวลาโอน แล้วกด "ยืนยันรับเงิน" (กรอกยอดที่เห็นในบัญชี) หรือ "ปฏิเสธและให้ส่งใหม่"
- การส่งสลิปไม่ได้ยืดเวลากันคิว ถ้าเกิน "เวลาให้โอนมัดจำ/ชำระก่อน (นาที)" ที่ตั้งในหน้าข้อมูลร้าน ระบบปล่อยคิวไปแล้ว การกดยืนยันหลังจากนั้นจะไม่คืนคิว รายการชำระจะขึ้น "รอคืนเงิน" ร้านต้องโอนคืนเองแล้วกด "คืนเงินแล้ว" ช่วงคนเยอะให้เจ้าของร้านเพิ่มเวลานี้ (5–120 นาที) หรือเฝ้าหน้าการชำระเงิน
- ร้านอาหาร: ออเดอร์เข้าหน้าจอครัวหลังเจ้าของร้านยืนยันรับเงินเท่านั้น
- ผู้ดูแลแพลตฟอร์มไม่เห็นบัญชีธนาคารของร้าน จึงยืนยันแทนร้านไม่ได้ ต้องให้เจ้าของร้านตรวจเอง

**แจ้งใคร**: เจ้าของร้าน ถ้าลูกค้าร้องเรียนเรื่องเงิน ให้ร้านเป็นผู้ตอบ (เงินเข้าพร้อมเพย์ของร้านโดยตรง แพลตฟอร์มไม่ได้ถือเงิน)

---

## 7. ลูกค้าขอสำเนาข้อมูลหรือขอลบข้อมูล

ร้านเป็นผู้ควบคุมข้อมูลลูกค้าของร้าน ผู้ให้บริการระบบเป็นผู้ประมวลผล (ตาม `/s/{slug}/privacy`) ระยะเวลาเก็บอยู่ใน [ร่างแนวทางเก็บและลบข้อมูล](PRIVACY-RETENTION-DRAFT.md)

**อาการ**
- ลูกค้าส่งคำขอทางอีเมล `PRIVACY_CONTACT_EMAIL` หรือผ่านร้าน
- ลูกค้ากดลบแล้วเห็น "กรุณาจัดการนัดหรือออเดอร์ที่ยังไม่เสร็จก่อนส่งคำขอลบข้อมูล"

**ทำอะไร**
- ขอสำเนา: ให้ลูกค้าเปิด `/s/{slug}/me` บนเครื่องหรือ LINE ที่ใช้จอง แล้วกด "ดาวน์โหลดข้อมูลของฉัน" ได้ไฟล์ JSON (จำกัด 3 ครั้งต่อ IP ใน 15 นาที) ถ้าเปลี่ยนเครื่องและเคยยืนยันเบอร์ไว้ ให้ยืนยันเบอร์ด้วย OTP บนเครื่องใหม่เพื่อเชื่อมประวัติก่อน เครื่องมือให้ร้านหรือแอดมินส่งออกข้อมูลแทนลูกค้า: ยังไม่มี
- ขอลบ: ให้ลูกค้ากด "ส่งคำขอลบข้อมูล" ที่ `/s/{slug}/me` ลบได้เมื่อไม่มีนัด/ออเดอร์ที่ยังไม่จบ ไม่มีรายการรอคืนเงิน และไม่มีการจองงานอีเวนต์ที่ยังเปิดอยู่ ถ้าติด ให้ร้านจัดการรายการเหล่านั้นก่อน (ยกเลิก หรือคืนเงินแล้วกด "คืนเงินแล้ว")
- ระบบทำโปรไฟล์ให้ไม่ระบุตัวตน (`anonymize_customer_profile`) ลบตัวเชื่อม LINE/Messenger/เบอร์ ข้อความแชท และคิวแจ้งเตือน แล้วลบรูปอ้างอิงและสลิป ประวัติการจองและการชำระเงินคงอยู่แบบไม่ผูกข้อมูลติดต่อ ถ้า URL ลงท้าย `files=pending` แปลว่าลบไฟล์ใน Storage ไม่สำเร็จ ให้ลบไฟล์ของลูกค้าคนนั้นใน bucket `booking-reference-photos` และ `slips` เอง หรือรอ worker ลบตามอายุ (รูปอ้างอิง 30 วันหลังนัด สลิป 90 วัน)
- ลูกค้าเข้า `/s/{slug}/me` ไม่ได้ (ไม่มีเครื่องเดิม ไม่เคยยืนยันเบอร์): ปุ่มลบในหลังร้าน: ยังไม่มี ทางสำรองคือหา `customers.id` ของร้านนั้นแล้วให้เจ้าของระบบรัน (คำสั่งนี้แก้ข้อมูล ได้ `false` ถ้ายังมีรายการค้าง) จากนั้นลบไฟล์ตามข้อก่อนหน้าเอง
  ```sql
  select public.anonymize_customer_profile('<shop_id>', '<customer_id>');
  ```
- ผู้ใช้ใน Supabase Auth ที่สร้างตอนลูกค้ายืนยันเบอร์ด้วย OTP ไม่ถูกลบโดยโค้ดปัจจุบัน ถ้าลูกค้าขอ ให้ลบที่ Supabase → Authentication → Users (ตรวจก่อนว่าไม่ใช่บัญชีหลังร้าน)

**แจ้งใคร**: เจ้าของร้านนั้นทุกครั้ง (ผู้ควบคุมข้อมูล) และตอบลูกค้าว่าดำเนินการแล้ว ระยะเวลาตอบตาม PDPA ให้ผู้รู้ PDPA ยืนยัน

---

## 8. เจ้าของร้านเข้าระบบไม่ได้

**อาการและสาเหตุที่พบในโค้ด**
- "ลองเข้าระบบหลายครั้งเกินไป กรุณารอ 15 นาที": ผิดเกิน 10 ครั้งต่อชื่อผู้ใช้ หรือ 30 ครั้งต่อ IP ใน 15 นาที (ถ้าเกิดกับทุกคนพร้อมกัน ดูหัวข้อ 1)
- "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง": ลืมรหัส หรือพิมพ์ชื่อผู้ใช้ผิด (login ได้ทั้งชื่อผู้ใช้หรืออีเมล)
- หลุดออกจากระบบบ่อย: ไม่ได้ติ๊ก "จดจำฉันไว้บนเครื่องนี้" cookie จะหมดหลังไม่ใช้งาน 12 ชั่วโมง

**ดูที่ไหน**: `/admin/auth-log` ค้นด้วยชื่อผู้ใช้หรืออีเมล ดู "รหัสผิด/หมดอายุ", "ใส่รหัสผิดถี่เกิน", "เข้าระบบสำเร็จ"

**ทำอะไร**
- ติด rate limit: รอ 15 นาที ยังไม่มีปุ่มปลดล็อกก่อนเวลา
- ลืมรหัส: รีเซ็ตด้วยตัวเองผ่านอีเมล: ยังไม่มี เจ้าของร้านด้วยกันรีเซ็ตรหัสให้เจ้าของร้านไม่ได้ ผู้ดูแลแพลตฟอร์มเข้า `/dashboard/{slug}/team` (หน้า "ทีมงาน") กด "รีเซ็ตรหัสผ่าน" ที่แถวเจ้าของร้าน ระบบแสดงรหัสผ่านชั่วคราวครั้งเดียว ส่งให้เจ้าของร้านทางช่องทางที่ยืนยันตัวตนแล้ว (โทรกลับเบอร์ร้าน) ห้ามส่งในกลุ่มแชท เข้าระบบครั้งแรกจะถูกบังคับตั้งรหัสใหม่
- พนักงานหรือครัวลืมรหัส: เจ้าของร้านรีเซ็ตเองได้ที่หน้า "ทีมงาน" ยกเว้นบัญชีที่ทำงานกับร้านอื่นด้วย ต้องให้ผู้ดูแลแพลตฟอร์มทำ
- ผู้ดูแลแพลตฟอร์มคนเดียวที่เหลือเข้าไม่ได้: ให้แอดมินอีกคนเข้า `/admin/admins` หรือเจ้าของระบบรัน `npm run admin:create -- <ชื่อผู้ใช้หรืออีเมล>` (รันซ้ำ = รีเซ็ตรหัส) ด้วย `.env.local` ที่ชี้ project production ต้องทำบนเครื่องของเจ้าของระบบเท่านั้น
- เจ้าของร้านเปลี่ยนตัว: ผู้ดูแลแพลตฟอร์มเพิ่มบัญชีเจ้าของใหม่ที่หน้า "ทีมงาน" แล้วนำบัญชีเดิมออก (ร้านต้องมีเจ้าของอย่างน้อย 1 คน)

**แจ้งใคร**: เจ้าของร้านคนนั้นโดยตรง ถ้าใน auth log เห็นการเดารหัสจำนวนมาก แจ้งเจ้าของระบบ

---

## 9. กู้ข้อมูลจาก backup

ขั้นตอน backup, dump และซ้อม restore อยู่ใน README หัวข้อ [Monitoring และ backup](../README.md#monitoring-และ-backup) ใช้ตามนั้น ไม่เขียนซ้ำที่นี่

ข้อควรจำตอนเกิดเหตุจริง
- หยุดการเขียนก่อน: ให้แอดมินปิดร้านที่ได้รับผลกระทบที่ `/admin/shops/{id}` หรือ rollback deploy ที่ทำข้อมูลเสีย (หัวข้อ 1) เพื่อไม่ให้ข้อมูลใหม่ทับ
- restore เข้า project ใหม่ก่อนเสมอ ตรวจหน้าร้านว่าข้อมูลครบ แล้วจึงตัดสินใจสลับ ห้าม restore ทับ production โดยไม่ตรวจ
- ไฟล์ใน Storage (โลโก้ ภาพปก โปสเตอร์ QR รับเงิน สลิป รูปอ้างอิง) ไม่อยู่ใน dump ต้องกู้แยก
- secret ใน Vault (token LINE/Messenger ของแต่ละร้าน และ secret ของ worker) อาจไม่ตามมากับ dump ถ้าหายต้องให้ร้านกรอก token ใหม่ และสร้าง secret ของ worker ใหม่ตาม README
- หลังสลับ project: แก้ env ใน Vercel (`NEXT_PUBLIC_SUPABASE_URL`, keys), Send SMS hook และ Auth settings ของ project ใหม่ตาม README, ตรวจ `cron.job` ว่ามีทั้งสอง job
- ข้อมูลที่เกิดหลังเวลา backup หายถาวร ร้านต้องตรวจการจองช่วงนั้นกับลูกค้าเอง

**แจ้งใคร**: เจ้าของระบบตัดสินใจ restore ทุกครั้ง แจ้งทุกร้านที่ได้รับผลกระทบพร้อมช่วงเวลาที่ข้อมูลหาย ถ้ามีข้อมูลส่วนบุคคลรั่วหรือสูญหาย ให้ผู้รู้ PDPA ประเมินหน้าที่แจ้งเหตุ
