# Booking Platform

ระบบจองคิวและสั่งล่วงหน้าแบบหลายร้าน (ร้านเสริมสวย, บาร์เบอร์, ร้านอาหาร) — Next.js + Supabase

แผนและการตัดสินใจทั้งหมด: [docs/PLAN.md](docs/PLAN.md)

Runbook เมื่อระบบมีปัญหาใน production: [docs/RUNBOOK.md](docs/RUNBOOK.md) · คู่มือเริ่มต้นสำหรับเจ้าของร้าน: [docs/SHOP-GUIDE.md](docs/SHOP-GUIDE.md)

## สถานะ

- M0 โครงโปรเจกต์ + schema + RLS + test — เสร็จ
- M1 แอดมินสร้างร้าน, login หลังร้าน, ตั้งค่าร้าน/เวลาเปิด/ช่าง/บริการ/เมนู/เวลารับ — เสร็จ (ยังไม่ได้ทดสอบกับ Supabase จริง)
- M2 จองคิว/เลื่อน/ยกเลิก (ลูกค้า), ตารางนัด + walk-in (ร้าน), สั่งอาหาร + ติดตามคิว (ลูกค้า), หน้าจอครัว realtime — เสร็จ (ยังไม่ได้ทดสอบกับ Supabase จริง)

- M3 ชำระเงิน: จ่ายมัดจำ/จ่ายก่อนและชำระยอดบริการคงเหลือหลังร้านทำเครื่องหมายเสร็จด้วย QR, แนบสลิป, ร้านตรวจยืนยัน, ดูยอดรับ/ค้างชำระ และบันทึกการคืนเงิน — พร้อมทดสอบกับ Supabase dev
- M4 LIFF และ LINE outbox — โค้ดพร้อมใช้งานเมื่อแต่ละร้านตั้งค่าช่องทางและ scheduler สำหรับ LINE worker
- M5 เวรประจำรายช่าง, จองกับช่างคนไหนก็ได้ และเลื่อนนัดจากหลังร้าน — ใช้กฎเวลาและการกันจองซ้ำจากฐานข้อมูล
- ก่อน pilot ร้านจริงต้องทำรายการใน [docs/PLAN.md §10](docs/PLAN.md) ให้ครบ

หน้าลูกค้า: `/s/{slug}` · นัด/ออเดอร์ของฉัน: `/s/{slug}/me`

ร้านที่ตั้งค่า LINE Login สามารถให้ลูกค้าเปิด LIFF หรือใช้เบราว์เซอร์ต่อได้ ลูกค้าไม่ต้องเชื่อม LINE เพื่อจองหรือสั่งอาหาร Guest ที่ใช้อุปกรณ์และเบราว์เซอร์เดียวกันจะผูกกับ LINE เมื่อยืนยันตัวตน หากทั้งสองประวัติมีเบอร์ที่ยืนยันแล้วไม่ตรงกัน ระบบจะไม่รวมประวัติและไม่ออก LINE session เพื่อป้องกันข้อมูลข้ามคน ลูกค้ายังใช้ประวัติเดิมผ่านเว็บได้ การเชื่อมประวัติจากคนละช่องทางทำได้ที่ `/s/{slug}/me` ด้วย OTP ของเบอร์เดียวกันและความยินยอม การรวมประวัติจำกัดอยู่ภายในร้าน และเบอร์ที่กรอกตอนจองอย่างเดียวไม่ทำให้บัญชีถูกรวม

ตั้งค่าในหน้าข้อมูลร้าน: สร้าง LINE Login channel และ LIFF app ของร้านโดยเปิด `openid` scope แล้วกรอก LIFF ID กับ LINE Login channel ID ให้ครบทั้งคู่ ถ้าจะใช้ LINE OA ให้ LINE Login channel และ Messaging API channel อยู่ภายใต้ provider เดียวกัน ร้านที่ยังไม่ตั้งค่า LIFF ใช้ guest cookie ต่อไปได้

เชื่อม LINE OA ของร้าน: แต่ละร้านใช้ Messaging API channel และ OA ของตัวเอง ตั้งค่า channel ID, long-lived channel access token, channel secret และ LINE user ID สำหรับรับแจ้งร้านที่หน้า `/dashboard/{slug}/line` ระบบตรวจ token กับ LINE แล้วเก็บ token และ channel secret ใน Supabase Vault ต่อร้าน ไม่เก็บใน env หรือโค้ด ตั้ง webhook URL ตามที่หน้าแสดงใน LINE Developers, เปิด Use webhook และ Webhook redelivery แล้วปิดข้อความตอบกลับอัตโนมัติใน LINE OA Manager ผู้รับต้องเพิ่มเพื่อนหรือเริ่มแชทกับ OA ก่อน

เจ้าของร้านเผยแพร่ Rich Menu สามปุ่มตามประเภทร้านได้ในหน้า LINE เดียวกันหลังเชื่อม OA แล้ว ต้องตั้ง `APP_BASE_URL` เป็น URL คงที่ของสภาพแวดล้อมนั้น เช่นโดเมน UAT หรือ production ห้ามใช้ URL เฉพาะ deployment ร้านเสริมสวยและบาร์เบอร์ใช้ปุ่มจองบริการ ดูบริการ ติดต่อร้าน ร้านอาหารใช้เมนูร้าน จองบริการ ติดต่อร้าน ร้านจองโต๊ะใช้งานที่จะมาถึง จองโต๊ะ ติดต่อร้าน สองปุ่มแรกเปิดหน้าร้าน ปุ่มติดต่อร้านโทรหาเบอร์ร้าน หรือเปิดหน้าร้านถ้ายังไม่ตั้งเบอร์ ภาพเมนูอยู่ที่ `public/rich-menu/{salon,barber,food,event}.png` เป็นภาพเริ่มต้น เจ้าของร้านอัปโหลดภาพ PNG 2500×843 ของร้านเองแทนได้ในหน้าเดียวกันแล้วกดเผยแพร่ใหม่ได้ทุกเมื่อ (ปุ่มยังแบ่ง 3 ช่องเท่ากันตามประเภทร้าน) ขนาด 2500×843 PNG ไม่เกิน 1 MB ระบบขอให้ยืนยันก่อนแทนที่เมนูเริ่มต้นของ OA และเก็บเมนูก่อนหน้าไว้ให้กู้คืน เมนูที่ทำใน LINE OA Manager นำเข้าหรือแก้จากระบบนี้ไม่ได้

เชื่อมเพจ Facebook ของร้าน: แต่ละร้านสร้าง Meta app ของตัวเอง เพิ่ม Messenger แล้วกรอก Page ID, App secret และ Page access token แบบไม่หมดอายุที่หน้า `/dashboard/{slug}/messenger` ระบบตรวจ token กับ Graph API ด้วย `appsecret_proof` แล้วเก็บทั้งสองค่าใน Supabase Vault ตั้ง Callback URL และ Verify token ตามที่หน้าแสดง แล้วกด "เผยแพร่เมนู" เพื่อ subscribe เพจและตั้งปุ่มเริ่มต้นกับเมนูถาวร Messenger ให้ร้านตอบได้ภายใน 24 ชั่วโมงหลังลูกค้าทักล่าสุด ตั้ง Webhook fields `messages`, `messaging_postbacks`, `messaging_referrals` ใน Meta app แล้วกด "เผยแพร่เมนู" อีกครั้ง (ร้านที่เชื่อมไว้ก่อนหน้าต้องกดใหม่เพื่อ subscribe `messaging_referrals`)

แจ้งเตือนลูกค้าทาง Messenger: ลูกค้ากด "รับแจ้งเตือนทาง Messenger" ในหน้า `/s/{slug}/me` ระบบสร้างคำขอเชื่อมแบบใช้ครั้งเดียวใน `messenger_link_requests` (หมดอายุ 10 นาที) แล้วส่งเฉพาะ id สุ่มที่เซ็นด้วย `MESSENGER_LINK_SECRET` ผูกกับร้าน ไม่มี customer id หรือข้อมูลส่วนบุคคลใน URL ไปที่ `m.me/<page>` webhook ตรวจลายเซ็นแล้วใช้คำขอทิ้งทันที ผูก PSID กับลูกค้าใน `customer_identities` (`messenger:<psid>`) จากนั้นแจ้งยืนยัน/เลื่อน/ยกเลิก/เตือนนัด ออเดอร์พร้อมรับ/ยกเลิก และการจองงานอีเวนต์ ด้วยข้อความเดียวกับ LINE ผ่านคิว `messenger_notifications` (ถ้า PSID ถูกผูกกับลูกค้าคนใหม่ ข้อความที่ค้างของคนเดิมจะถูกยกเลิก) Meta ปิด message tag `CONFIRMED_EVENT_UPDATE`/`POST_PURCHASE_UPDATE`/`ACCOUNT_UPDATE` ไปแล้วในปี 2026 ระบบจึงส่งเฉพาะภายใน 24 ชั่วโมงหลังลูกค้าทักเพจหรือกดลิงก์ล่าสุด (`messaging_type: UPDATE`) รายการที่ถึงเวลาส่งนอกช่วงนั้นถูกข้ามเป็น `cancelled` เช่น เตือนนัดล่วงหน้า 1 วันมักถูกข้ามถ้าลูกค้าไม่ได้ทักเพจ การส่งนอก 24 ชั่วโมงต้องใช้ Utility template ของ Meta ซึ่งยังไม่รองรับ ไม่มีแจ้งเตือนฝั่งร้านทาง Messenger

เจ้าของร้านและพนักงานตอบข้อความได้ที่ `/dashboard/{slug}/inbox` ระบบตรวจลายเซ็น webhook แยกตาม channel ของร้าน เก็บข้อความตัวอักษรและข้อความแทนสื่อ 180 วัน แล้วลบเก่าอัตโนมัติ รูปและไฟล์เปิดดูจาก LINE OA Manager; เมื่อผู้ใช้ยกเลิกส่ง ข้อความจะถูกลบจาก inbox ด้วย worker ส่งข้อความตอบผ่าน LINE push API พร้อม retry ลูกค้าที่ไม่ได้เพิ่ม OA เป็นเพื่อนตอบกลับได้ภายใน 7 วันหลังส่งข้อความล่าสุด; หลังจากนั้นให้ลูกค้าทัก OA ใหม่หรือเพิ่ม/ปลดบล็อก OA ก่อน ตั้ง scheduler ให้เรียก worker ตามคำสั่งด้านล่าง

ลูกค้าสมัครสมาชิกด้วย OTP ได้ที่ `/s/{slug}/me` โดยใช้เบอร์มือถือที่ normalize เป็น E.164 ระบบเชื่อมประวัติเฉพาะภายในร้านเดียว และจะไม่รวมจากเบอร์ที่ลูกค้ากรอกตอนจองอย่างเดียว ต้องตั้ง Supabase Phone Auth พร้อม SMS provider ก่อนใช้งานจริง ระบบจำกัดการขอ/ตรวจ OTP และบันทึก consent เวอร์ชันกับเวลาที่ยืนยัน

ลูกค้าที่มีประวัติในร้านดาวน์โหลดสำเนาข้อมูลของตัวเองได้จาก `/s/{slug}/me` ไฟล์ JSON รวมประวัตินัด ออเดอร์ การชำระเงิน และบทสนทนา LINE ที่เชื่อมกับตัวตนของลูกค้า แต่ไม่รวมบันทึกภายในร้านหรือข้อมูลสลิป; ลิงก์รูปอ้างอิงเป็น signed URL อายุ 1 ชั่วโมง และจำกัดการดาวน์โหลดต่อ IP

ตั้ง `CRON_SECRET` เป็นค่าสุ่มอย่างน้อย 32 ตัว แล้วตั้ง scheduler ให้เรียก `GET /api/cron/line-notifications` ทุกนาทีด้วย header `Authorization: Bearer <CRON_SECRET>` การส่งข้อความใช้ outbox: ถ้า LINE ไม่พร้อม รายการจองและออเดอร์ยังบันทึกได้ worker จะลองส่งใหม่และใช้ LINE retry key เดิมเพื่อกันส่งซ้ำ

Vercel แผนฟรีตั้ง cron ได้วันละครั้ง จึงให้ Supabase เรียก worker แทน: migration `20261119180000_notification_worker_and_waitlist_leave.sql` เปิด `pg_net` กับ `pg_cron` แล้วตั้ง job `notification-worker` ให้รัน `public.invoke_notification_worker()` ทุกนาที ฟังก์ชันอ่าน URL และ secret จาก Supabase Vault และไม่ทำอะไรจนกว่าจะมี secret ครบสองตัว เจ้าของรันครั้งเดียวใน Supabase SQL editor (แทน placeholder ด้วยค่าจริง ห้ามใส่ค่าจริงในโค้ดหรือ migration):

```sql
select vault.create_secret('<APP_BASE_URL>/api/cron/line-notifications', 'notification_worker_url');
select vault.create_secret('<CRON_SECRET>', 'notification_worker_secret');
```

ตรวจว่า job ทำงานด้วย `select jobid, status, return_message, start_time from cron.job_run_details where jobid = (select jobid from cron.job where jobname = 'notification-worker') order by start_time desc limit 10;` และดูผล HTTP ล่าสุดได้ที่ `select status_code, content, created from net._http_response order by created desc limit 10;` ถ้าเปลี่ยน `CRON_SECRET` หรือโดเมน ให้แก้ secret ด้วย `vault.update_secret` ไม่ต้องสร้างใหม่

บริการตัดผมตั้งค่า “ลูกค้าแนบรูปทรงผมหรือภาพอ้างอิงได้” แยกเป็นรายบริการได้ ไม่ขึ้นกับประเภทร้าน ร้านเสริมสวยที่รับตัดผมชายจึงเปิดตัวเลือกนี้ให้บริการตัดผมชายได้โดยไม่ต้องเปลี่ยนประเภทร้าน ลูกค้าแนบได้ 1 รูป ระบบบีบอัดเป็น JPG และให้ร้านดูได้จากรายละเอียดนัดเท่านั้น รูปเก็บใน private storage และลบอัตโนมัติเมื่อนัดถูกยกเลิก หรือ 30 วันหลังเวลานัด; ไฟล์ที่อัปโหลดแต่จองไม่สำเร็จลบหลัง 1 ชั่วโมง worker เดิมที่เรียกทุกนาทีจะลบไฟล์และ metadata ที่หมดอายุ

## เริ่มต้น

```bash
npm install --legacy-peer-deps
cp .env.example .env.local
```

สร้าง `CUSTOMER_SESSION_SECRET` ยาวอย่างน้อย 32 ตัว เช่น `openssl rand -base64 48`

สร้าง `MESSENGER_LINK_SECRET` ยาวอย่างน้อย 32 ตัวแยกจากค่าอื่น ใช้เซ็น ref ของปุ่มรับแจ้งเตือนทาง Messenger ถ้าไม่ตั้ง ปุ่มจะไม่แสดงและ webhook จะไม่ผูก PSID

ใส่ค่า Supabase ใน `.env.local` จาก Supabase project สำหรับ dev (ไม่ใช่ production)

ตั้ง `PRIVACY_OPERATOR_NAME` (ชื่อผู้ให้บริการแพลตฟอร์ม) และ `PRIVACY_CONTACT_EMAIL` (อีเมลติดต่อเรื่องข้อมูลส่วนบุคคล) ใน `.env.local` และ Vercel หน้า `/privacy` และ `/s/{slug}/privacy` จะ error ถ้าไม่ได้ตั้ง

ติดตาม error ด้วย Sentry: ตั้ง `SENTRY_DSN` (server) และ `NEXT_PUBLIC_SENTRY_DSN` (browser ใช้ค่าเดียวกันได้) ใน Vercel ไม่ตั้ง = ปิด Sentry ทั้งหมด ไม่มีการส่งข้อมูลออก (local, test, CI ไม่ต้องตั้ง) `SENTRY_ENVIRONMENT` ไม่บังคับ ถ้าไม่ตั้งใช้ค่าจาก Vercel ถ้าต้องการ stack trace ที่อ่านได้ให้เพิ่ม `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` เพื่ออัปโหลด source map ตอน build ระบบไม่ส่ง PII, ไม่มี replay, ไม่เก็บ trace และ breadcrumb, ตัด cookie/header/body/query string และปิดเบอร์โทรในข้อความ error ก่อนส่ง (`src/lib/sentry.ts`) ใน Sentry ให้เปิด Data Scrubbing และ "Prevent Storing of IP Addresses" ด้วย

### Database

migration อยู่ที่ `supabase/migrations/` และข้อมูลตัวอย่าง 7 ร้าน (คลินิก 4 ประเภท) อยู่ที่ `supabase/seed.sql`

- รันในเครื่อง (ต้องมี Docker): `npx supabase start` แล้ว `npx supabase db reset`
- ขึ้น Supabase cloud (dev project): `npx supabase link --project-ref <ref>` แล้ว `npx supabase db push --linked`
- ร้านเดโม: `npm run demo:seed -- you@gmail.com` ใส่รูปเมนู/บริการให้อัตโนมัติ ร้านเดโมที่มีอยู่แล้วใส่หรือเปลี่ยนรูปอย่างเดียวด้วย `npm run demo:photos` (รูปและเครดิตอยู่ที่ `scripts/demo-photos/`)

ก่อนใช้ LINE Rich Menu ใน UAT ให้ apply migration `20261027170000_line_rich_menu.sql` กับ Supabase dev/UAT และตั้ง `APP_BASE_URL` ใน Vercel Preview เป็น URL คงที่ของ UAT ก่อน; production ต้องทำ migration และตั้ง URL แยกเมื่อพร้อมเปิดใช้งาน

### ตั้งค่า Supabase Auth (ทำครั้งเดียวต่อ project)

1. Authentication → Settings: เปิด `Allow new users to sign up` เพื่อให้สมัครด้วยเบอร์ได้
2. Email provider: ต้องเปิดไว้ (`auth.email.enable_signup=true`) เพราะบัญชีหลังร้านทุกบัญชี รวมชื่อผู้ใช้ที่เก็บเป็น `<ชื่อ>@users.queuedesk.invalid` ล็อกอินผ่าน Email/password ถ้าปิด จะไม่มีใครล็อกอินหลังร้านได้และหน้า login จะขึ้นว่ารหัสผ่านไม่ถูกต้อง บัญชีที่สมัครเองทางอีเมลไม่มีสิทธิ์หลังร้านจนกว่าแอดมินจะเพิ่มเป็นสมาชิกร้าน; Phone provider ต้องเปิดการสมัครผ่าน SMS และการยืนยันเบอร์ (`auth.sms.enable_signup=true`, `auth.sms.enable_confirmations=true`) ลูกค้าที่สมัครด้วยเบอร์ไม่มีสิทธิ์หลังร้านจนกว่าแอดมินจะเพิ่มสมาชิกให้ร้าน
3. Authentication → Sign In / Providers → Phone: เปิด Phone และเชื่อม SMS provider ที่ Supabase รองรับ โดยตรวจสอบเส้นทางส่งไปยังเครือข่ายมือถือในไทยก่อนเลือก เช่น Twilio หรือ Vonage ตั้งค่า OTP เป็นรหัสตัวเลขและทดสอบรับรหัสบนเบอร์จริงก่อน pilot; การเชื่อมต่อ MessageBird ของ Supabase ใช้ API รุ่นก่อนเปลี่ยนเป็น Bird จึงไม่ควรเลือกกับบัญชี Bird ใหม่
   หรือส่งผ่าน ThaiBulkSMS: ลงทะเบียน sender name และสร้าง API key/secret ใน ThaiBulkSMS แล้วตั้ง `THAIBULKSMS_API_KEY`, `THAIBULKSMS_API_SECRET`, `THAIBULKSMS_SENDER` ใน Vercel จากนั้น Authentication → Auth Hooks → Send SMS hook เลือก HTTPS ชี้ไป `{APP_BASE_URL}/api/auth/send-sms` กด Generate secret แล้วนำค่า `v1,whsec_...` ไปตั้งเป็น `SEND_SMS_HOOK_SECRET` ระบบตรวจลายเซ็น hook และส่งได้เฉพาะเบอร์มือถือไทย
4. ตั้ง Supabase Auth rate limits ให้เหมาะกับงบ SMS และทดสอบ cooldown, OTP หมดอายุ และส่งซ้ำก่อน pilot คู่มือ: [Supabase Phone sign-in](https://supabase.com/docs/guides/auth/phone-login) และ [Supabase rate limits](https://supabase.com/docs/guides/auth/rate-limits)
5. สร้าง super admin คนแรก (สร้างบัญชี + รหัสผ่านชั่วคราว + สิทธิ์แอดมิน ในคำสั่งเดียว รันซ้ำ = รีเซ็ตรหัส)
   ```bash
   npm run admin:create -- you@example.com
   ```
   หรือใช้ชื่อผู้ใช้แทนอีเมล
   ```bash
   npm run admin:create -- myadmin
   ```
6. เข้า `/login` ด้วยรหัสที่ได้ → ระบบบังคับตั้งรหัสผ่านใหม่ → `/admin` สร้างร้านและบัญชีเจ้าของ (รหัสผ่านแสดงครั้งเดียว); ใส่โลโก้และภาพปกได้ตั้งแต่สร้างร้าน หรือให้เจ้าของเพิ่มภายหลังในตั้งค่าร้าน · super admin เปลี่ยน slug (ลิงก์ร้าน) และเปิด/ปิดร้านได้ที่ `/admin/shops/{id}` ลิงก์และ QR เดิมจะพาไป slug ใหม่อัตโนมัติ แต่ต้องตั้ง LINE/Messenger webhook, LIFF endpoint และเผยแพร่เมนูใหม่ · สีแบรนด์หน้าลูกค้าตั้งได้เฉพาะ super admin ที่ปุ่ม "สีแบรนด์" ของแต่ละร้าน (ไม่ตั้ง = ใช้สีตามประเภทร้าน)
7. เจ้าของร้านเพิ่มพนักงาน/ครัวเองได้ที่หน้า "ทีมงาน" และรีเซ็ตรหัสให้ได้

ไม่ต้องพึ่งอีเมลในการเข้าระบบ: ตอนสร้างร้านหรือเพิ่มสมาชิกใส่ชื่อผู้ใช้ (a-z 0-9 . _ - ยาว 3–32 ตัว) ได้เลย ระบบเก็บเป็นอีเมลภายใน `<ชื่อผู้ใช้>@users.queuedesk.invalid` ใน Supabase Auth และ login ได้ทั้งชื่อผู้ใช้หรืออีเมล บัญชีเดิมที่ใช้อีเมลยังใช้ได้เหมือนเดิม · ประวัติเข้าระบบดูได้ที่ `/admin/auth-log`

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

## Monitoring และ backup

- **Uptime:** GitHub Actions `.github/workflows/uptime.yml` เรียก `https://queuedesk-th.vercel.app/api/health` ทุก 30 นาที (รันบน `main`) ถ้าไม่ได้ 200 หลังลองซ้ำ 3 ครั้ง workflow จะ fail และ GitHub ส่งอีเมลแจ้งเจ้าของ repo ถ้าต้องการถี่กว่านี้ ตั้งบริการตรวจ uptime (เช่น UptimeRobot หรือ Better Stack) ให้เรียก `GET {APP_BASE_URL}/api/health` ทุก 5 นาที และแจ้งเตือนเข้า LINE หรืออีเมลเมื่อไม่ได้ 200 endpoint นี้ตอบ `{ ok, database, worker }` และขึ้น 503 เมื่อ DB ตอบไม่ได้ หรือมีแจ้งเตือน LINE ค้างเกิน 15 นาที (แปลว่า cron worker ไม่ทำงาน) ไม่มีข้อมูลลับในคำตอบ
- **Backup ฐานข้อมูล:** ตรวจว่าแผน Supabase ของ project มี daily backup หรือ PITR หรือไม่ ถ้าไม่มี ให้ dump เองอย่างน้อยวันละครั้งก่อนรับข้อมูลร้านจริง แล้วเก็บไฟล์นอกเครื่อง (เข้ารหัสไว้ เพราะมีข้อมูลลูกค้า)
  ```bash
  npx supabase db dump --linked -f backup-schema.sql
  npx supabase db dump --linked --data-only -f backup-data.sql
  ```
  ไฟล์ใน Storage (โลโก้ โปสเตอร์ สลิป) ไม่อยู่ใน dump ต้องสำรองแยก
- **ซ้อม restore:** อย่างน้อยหนึ่งครั้งก่อน pilot ให้ restore dump เข้า Supabase project เปล่าแล้วเปิดหน้าร้านดูว่าข้อมูลครบ

## หมายเหตุ

ค่า retention เริ่มต้นสำหรับ pilot อยู่ใน [ร่างแนวทางเก็บและลบข้อมูล](docs/PRIVACY-RETENTION-DRAFT.md): ข้อความ LINE 180 วัน, รูปอ้างอิงตามสถานะ/30 วัน, รูปสลิป 90 วัน, anonymize โปรไฟล์หลังไม่มีกิจกรรม 2 ปี และบันทึกการเข้าระบบหลังร้าน (`auth_events`) 1 ปี; worker ตาม schedule ต้องทำงานเพื่อให้ cleanup เกิดขึ้น ประกาศความเป็นส่วนตัวอยู่ที่ `/privacy` (บัญชีหลังร้าน) และ `/s/{slug}/privacy` (ลูกค้าของแต่ละร้าน) อ่านชื่อและอีเมลติดต่อจาก env ข้อความยังเป็นร่าง ต้องให้ผู้รู้ PDPA ตรวจก่อนเปิด pilot เงื่อนไขการใช้บริการสำหรับร้านค้าอยู่ที่ `/terms` อ่านชื่อและอีเมลจาก env เดียวกัน ข้อความยังเป็นร่าง ([docs/TERMS-DRAFT.md](docs/TERMS-DRAFT.md)) ต้องให้ที่ปรึกษากฎหมายตรวจก่อนเปิด pilot

หน้า login มีช่อง "จดจำฉันไว้บนเครื่องนี้" ติ๊กไว้เป็นค่าเริ่มต้น (cookie login อายุ 400 วัน) ถ้าไม่ติ๊ก ระบบตั้ง `remember_login=0` แล้ว server, proxy และ browser client เขียน cookie login อายุ 12 ชั่วโมงนับจากครั้งล่าสุดที่ token ต่ออายุ ฝั่งลูกค้าเลือก "จำชื่อและเบอร์ไว้บนเครื่องนี้" ได้ (ไม่ได้ติ๊กไว้ให้) ระบบเก็บเป็น cookie `remember_contact_<shopId>` แยกตามร้าน แสดงเบอร์แบบปิดบางส่วนเท่านั้น และปุ่ม "ไม่ใช่ฉัน" ล้างตัวตน guest บนเครื่องนั้น

- `SLIP_PROVIDER=mock` ใช้ได้เฉพาะ dev — mock ให้ผ่านทุกสลิป (ชื่อไฟล์มีคำว่า `fail` = ยอดไม่ตรง, `wrong` = บัญชีผิด, `old` = สลิปเก่า, `blur` = อ่านไม่ได้, รูปเดิมซ้ำ = สลิปซ้ำ) ใน production ระบบจะไม่ยอมใช้ mock
- `SLIP_PROVIDER=manual` เป็นโหมดรับชำระปกติ: ร้านกรอกพร้อมเพย์เพื่อสร้าง QR ตามยอด หรืออัปโหลด QR รับเงินแบบไม่ระบุยอดในหน้าข้อมูลร้าน (เมื่อมี QR อัปโหลดจะเลือกใช้รูปนั้น) ลูกค้าแนบสลิป ระบบลองอ่าน QR/OCR ในอุปกรณ์ลูกค้าเพื่อเติมยอดและเลขอ้างอิง (แก้ไขได้) แล้วส่งให้เจ้าของร้านตรวจเทียบกับบัญชีธนาคารที่หน้า `/dashboard/{slug}/payments` ก่อนยืนยัน ยอดที่อ่านหรือแจ้งมาไม่ใช่หลักฐานว่าเงินเข้าจริง ยอด dashboard แยกยอดรอตรวจออกจากยอดที่เจ้าของร้านยืนยันแล้ว
- `SLIP_PROVIDER=slipok` ตรวจสลิปอัตโนมัติผ่าน [SlipOK](https://slipok.com) (`src/lib/slip/slipok.ts`) ต้องตั้ง `SLIPOK_API_KEY` และ `SLIPOK_BRANCH_ID` (จากหน้า API ของสาขาใน SlipOK) ถ้าขาดตัวใดตัวหนึ่ง หน้าชำระเงินขึ้น "ร้านยังไม่พร้อมรับชำระออนไลน์" แทนที่จะพัง ใช้เฉพาะร้านที่กรอกพร้อมเพย์ (เบอร์ 10 หลักหรือเลข 13 หลัก) ร้านที่อัปโหลดรูป QR รับเงินยังให้เจ้าของร้านตรวจเองเหมือนโหมด manual server ส่งรูปสลิป (JPG, PNG, WebP; HEIC ถูกปฏิเสธก่อนเรียก API) ไปที่ `POST https://api.slipok.com/api/line/apikey/<branch>` พร้อม header `x-authorization` timeout 15 วินาที ไม่ส่ง `log`/`amount` จึงไม่ใช้การเช็คบัญชีผู้รับและสลิปซ้ำของ SlipOK (บัญชีเดียวต่อสาขา ใช้กับหลายร้านไม่ได้) ระบบเช็คเองว่ายอด ≥ ยอดที่ต้องโอน, เวลาโอนไม่ก่อนเริ่มชำระเกิน 5 นาที, `transRef` ไม่ซ้ำ (unique ใน DB) และพร้อมเพย์ผู้รับตรงกับร้าน: SlipOK ส่งเลขพร้อมเพย์ผู้รับแบบปิดบางส่วน (เช่น `081xxx5678`) ระบบเทียบเฉพาะตัวเลขที่เห็นตามตำแหน่ง ต้องยาวเท่ากัน ตัวเลขที่เห็นต่างจากของร้านถูกปฏิเสธทันที ยืนยันอัตโนมัติเมื่อเห็นอย่างน้อย 7 หลักและตรงทั้งหมด ถ้าเห็นน้อยกว่านั้น (เช่น `xxx-xxx-5678` ซึ่งเบอร์มงคลเลขท้ายซ้ำกันได้) หรือสลิปไม่มีพร้อมเพย์ผู้รับ ระบบส่งสลิปพร้อมยอดและเลขอ้างอิงที่อ่านได้ไปให้เจ้าของร้านตรวจที่หน้า `/dashboard/{slug}/payments` แทน ระบบ SlipOK ล่ม/timeout/โควตาหมดลูกค้าเห็น "ระบบตรวจสลิปขัดข้อง กรุณาลองอีกครั้ง" และไม่นับครั้ง ดู `docs/RUNBOOK.md` หัวข้อ 6
- สำหรับ salon/barber/clinic ผู้ที่มีสิทธิ์ทำรายการนัดกด “บริการเสร็จ” ได้ตามปกติ หรือเมื่อนัดอยู่ในสถานะกำลังใช้บริการ ลูกค้ายืนยันจาก `/s/{slug}/me` เองได้; จากนั้นลูกค้าเห็นยอดบริการ ยอดที่ร้านยืนยันรับแล้ว และยอดคงเหลือพร้อมปุ่มชำระ โดยระบบหักมัดจำที่ยืนยันแล้วให้เอง ร้านตรวจสลิปของยอดคงเหลือในหน้าเดิม ไม่มีขั้นตอนออกบิลเพิ่ม
- ใช้ Node.js 22.12 ขึ้นไป ตาม engine ที่กำหนด (`@supabase/supabase-js` ต้องการ Node 22; Vitest ต้องการ 22.12)

- ต้องใช้ `--legacy-peer-deps` เพราะ npm 10 ติดตั้ง vitest แบบปกติแล้ว error (`Cannot read properties of null (reading 'edgesOut')`)
- เงินทุกจุดเก็บเป็นสตางค์ (integer)
