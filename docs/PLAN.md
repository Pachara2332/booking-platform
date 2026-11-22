# Booking Platform — แผนระบบจริง (ร่างให้ตรวจ)

SaaS หลายร้านในระบบเดียว รองรับ 5 ประเภทร้าน: ร้านเสริมสวย, บาร์เบอร์, คลินิก, ร้านอาหารสั่งล่วงหน้า, จองโต๊ะร่วมงานอีเวนต์ (เช่น ร้านจัดงานดูบอล)
ต่อยอดจาก use case ในเดโม (concept-demo-site)

> สถานะ: M0–M3, LIFF identity, LINE outbox, staff scheduling, branding, rate-limit hardening และ LINE inbox merge แล้ว · verified phone continuity และ UX/pilot hardening กำลังทำ

---

## 1. ปัญหาที่แก้

- ร้านเสียเวลาตอบแชทถามคิว/รับออเดอร์ทีละคน
- ลูกค้าจองแล้วไม่มา (no-show) ร้านเสียรายได้
- คิวซ้อน / ออเดอร์เกินกำลังครัวในช่วงพีค
- ร้านไม่มีข้อมูลลูกค้าประจำและรายได้สรุป

## 2. Architecture

```
ลูกค้า (LINE / เบราว์เซอร์มือถือ)          เจ้าของร้าน / พนักงาน / ครัว
        │  guest cookie + optional LIFF               │  Supabase Auth
        ▼                                            ▼
                Next.js (App Router, TypeScript)
     ├─ หน้าลูกค้า   /s/{shop-slug}
     ├─ หลังร้าน     /dashboard  (ตาราง, ครัว, ตั้งค่า, รายงาน)
     ├─ Route Handlers (server only) ── ตรวจสลิป API ภายนอก
     └─ Cron: เตือนนัด, หมดเวลาจองที่ไม่จ่ายมัดจำ
                          │
                    Supabase
     ├─ Postgres + RLS (แยกข้อมูลแต่ละร้าน)
     ├─ Storage (bucket สลิป แบบ private)
     ├─ Realtime (หน้าจอครัว / ตารางนัดอัปเดตเอง)
     ├─ customer_identities ──► เบอร์ OTP ที่ยืนยันภายในร้าน
     ├─ notifications_outbox ──► worker ──► LINE Messaging API (OA ของแต่ละร้าน)
     └─ LINE webhook ──► inbox รายร้าน ──► worker ส่งข้อความตอบกลับ
```

หลักการ:
- **ลูกค้าไม่เขียน DB ตรง** ทุก action ของลูกค้าผ่าน server route ที่ validate เอง
- **หลังร้านใช้ RLS** ผู้ใช้เห็นเฉพาะร้านที่เป็นสมาชิก
- **กันคิวซ้อนที่ระดับ DB** (exclusion constraint) ไม่พึ่งแค่โค้ดฝั่งแอป
- **เงินเก็บเป็นสตางค์ (integer)** ไม่ใช้ float
- **ส่ง LINE ผ่าน outbox** ถ้า LINE ล่ม การจอง/สั่งยังสำเร็จ แล้ว retry ทีหลัง

## 3. Data model (ร่าง)

| ตาราง | ฟิลด์สำคัญ |
|---|---|
| shops | slug, type (salon/barber/clinic/food/event), name, theme, timezone, opening_hours, promptpay_id, line_channel (เก็บ token ใน Vault), deposit_rule |
| shop_members | shop_id, user_id, role (owner/staff/kitchen) |
| staff | shop_id, name, title, active |
| services | shop_id, name, duration_min, price_satang, deposit_satang |
| staff_services | staff_id, service_id |
| staff_time_off | staff_id, range |
| customers | shop_id, line_user_id, display_name, phone (optional), note, visit_count |
| bookings | shop_id, customer_id, staff_id, service_id, starts_at, ends_at, status, source (online/walkin), price_satang, deposit_satang, code, hold_expires_at |
| waitlist | shop_id, staff_id, customer_id, date |
| reviews | booking_id/order_id, stars, tags |
| menu_items | shop_id, name, price_satang, sold_out, active |
| pickup_slots | shop_id, interval_min, capacity |
| orders | shop_id, customer_id, queue_no, pickup_at, status, notes[], pay_method, total_satang |
| order_items | order_id, menu_item_id, qty, unit_price_satang (snapshot ราคา ณ ตอนสั่ง) |
| events | shop_id, title, description, starts_at, doors_open_at, venue_name, venue_address, venue_map_url (งานแต่ละงานจัดคนละที่ได้ เช่น ร้านเหล้า โรงเรียน), poster_path (bucket `event-posters`), active, cancelled_at (ยกเลิกทั้งงานผ่าน RPC `cancel_event` เท่านั้น เจ้าของร้านเท่านั้น ยกเลิกการจองที่รอชำระ/ยืนยันแล้วทั้งหมด ย้อนกลับไม่ได้ และแก้งานหรือโซนต่อไม่ได้) |
| event_zones | shop_id, event_id, name, kind (`table` จองเป็นโต๊ะ / `ticket` ขายที่นั่งต่อคน), table_count (จำนวนโต๊ะ ≤500 หรือจำนวนที่นั่ง ≤5000 ตาม kind), max_party_size (คนต่อโต๊ะ หรือที่นั่งสูงสุดต่อการจอง), deposit_satang (ต่อโต๊ะ หรือค่าบัตรต่อคน; 0 = จองฟรี). trigger `event_zones_guard` ห้ามลดความจุต่ำกว่าที่จองแล้ว (P0018), ห้ามเปลี่ยน kind เมื่อมีการจอง (P0019), ห้ามแก้เมื่องานถูกยกเลิก |
| event_reservations | shop_id, event_id, zone_id, customer_id, party_size, ticket_code (10 ตัว hex ใช้เป็น QR เช็คอิน), table_label (ร้านกำหนด เฉพาะโซนโต๊ะ), deposit_satang (โซนบัตร = ค่าบัตร × party_size คิดใน SQL), hold_expires_at, status (โซนโต๊ะ 1 รายการ = 1 โต๊ะ, โซนบัตร 1 รายการใช้ party_size ที่นั่ง; ลูกค้า 1 คนจองได้ 1 รายการต่องาน) |
| payments | shop_id, ref (booking/order/event_reservation), amount_satang, status, slip_path, slip_trans_ref (UNIQUE กันสลิปซ้ำ), provider_response, verified_at |
| notifications_outbox | shop_id, to, template, payload, status, attempts, next_attempt_at |
| audit_log | shop_id, actor, action, entity, before/after |

สถานะ:
- booking: `pending_payment → confirmed → arrived → completed` / `no_show` / `cancelled`
- order: `pending_payment → wait → cooking → ready → picked` / `cancelled`
- event reservation: `pending_payment → confirmed → arrived` / `no_show` / `cancelled` (โซนที่มีมัดจำเริ่มที่ `pending_payment` และหมดเวลาตาม `hold_minutes`; ยกเลิกแล้วเปิดกลับไม่ได้; ยกเลิกหลังจ่ายมัดจำขึ้นรอคืนเงิน)
- payment: `pending → verified / rejected`, `refund_pending → refunded` (คืนเงินร้านทำเอง ระบบแค่บันทึก)

## 4. Flow หลัก

**จองคิว (เสริมสวย/บาร์เบอร์)**
1. คำนวณช่วงว่าง = เวลาเปิด − วันหยุดช่าง − นัดที่ active (ทำฝั่ง server)
2. กดจอง → สร้าง booking `pending_payment` (ถ้าต้องมัดจำ) พร้อม `hold_expires_at` +15 นาที — constraint กันคนอื่นจองช่วงเดียวกัน
3. แนบสลิป → เก็บใน bucket private → server เรียก API ตรวจสลิป → เช็ค: ยอด ≥ มัดจำ, บัญชีผู้รับตรง promptpay ร้าน, trans_ref ไม่ซ้ำ
4. ผ่าน → `confirmed` + outbox แจ้งลูกค้าและร้าน / ไม่ผ่าน → แจ้งเหตุผล แนบใหม่ได้จนหมดเวลา hold
5. Cron ปล่อย booking ที่หมดเวลา hold, ส่งเตือน 1 วันก่อนนัด
6. เลื่อน/ยกเลิก: ทำได้ก่อนนัด X ชม. (ตั้งค่าต่อร้าน) ยกเลิกที่มีมัดจำ → `refund_pending`

หลังบริการเสร็จ เจ้าของ/ช่างเปลี่ยนนัดเป็น `completed` จากตารางเดิม หรือลูกค้ายืนยันเองจาก `/s/{slug}/me` เมื่อนัดอยู่ในสถานะ `arrived`; ลูกค้าจ่ายยอดคงเหลือได้จากหน้าเดิม โดยยอดที่ต้องจ่ายเท่ากับราคาบริการลบยอดชำระที่ร้านยืนยันแล้ว มัดจำและยอดคงเหลือเป็น payment แยกประเภทแต่ใช้การตรวจสลิป/QR เดิม

**สั่งอาหารล่วงหน้า**
1. ตรวจ capacity ของช่วงเวลารับใน transaction (SQL function + lock) กันเกินกำลังครัว
2. ลูกค้าชำระยอดเต็มและส่งสลิป ร้านตรวจยอดก่อนเปลี่ยนจาก `pending_payment` เป็น `wait`; หมดเวลาชำระแล้วระบบปล่อยคิว
3. หน้าจอครัวรับ Realtime, กดเปลี่ยนสถานะ, เมนูหมดปิดได้ทันที
4. ลูกค้ายกเลิกได้เฉพาะ `wait`

## 5. Security / PDPA

- RLS ทุกตารางที่มี shop_id + test ว่าร้าน A อ่านข้อมูลร้าน B ไม่ได้
- สลิปเป็นข้อมูลการเงิน/ส่วนบุคคล: bucket private, เปิดด้วย signed URL อายุสั้น, ลบอัตโนมัติหลัง N วัน
- LINE channel token ของร้านเก็บใน Supabase Vault ไม่อยู่ใน env/โค้ด
- ตรวจ LIFF ID token ฝั่ง server ทุกครั้ง ไม่เชื่อ userId ที่ client ส่งมา
- Rate limit endpoint สาธารณะ (จอง, อัปโหลดสลิป)
- หน้า privacy policy + ขอความยินยอมก่อนเก็บเบอร์โทร
- Secret ทั้งหมดอยู่ใน env ของ hosting ไม่ commit

## 6. Milestones

ทำทั้ง 3 ประเภทร้าน แต่ไล่เป็นชั้น เพราะทั้งสามใช้แกนเดียวกัน (ร้าน, ผู้ใช้, ชำระเงิน, LINE)

| # | งาน | ได้อะไร |
|---|---|---|
| M0 | Repo, Next.js, Supabase (local + cloud), schema + RLS, lint/typecheck/test ใน CI | โครงพร้อมพัฒนา |
| M1 | Admin สร้างร้าน, login เจ้าของร้าน, ตั้งค่าร้าน/โลโก้/ภาพปก/บริการ/ช่าง/เมนู/เวลาเปิด | ร้านตั้งค่าได้ |
| M2a | Booking engine (เสริมสวย + บาร์เบอร์): ช่วงว่าง, จอง, เลื่อน/ยกเลิก, ตารางหลังร้าน, สถานะ, walk-in | จองคิวได้จริง (จ่ายที่ร้าน) |
| M2b | ร้านอาหาร: เมนู, capacity ช่วงเวลา, ออเดอร์, หน้าจอครัว realtime | สั่งล่วงหน้าได้จริง (ชำระเต็มจำนวนก่อนเข้าครัว) |
| M3 | ชำระเงิน: QR พร้อมเพย์ของร้าน + แนบสลิป + API ตรวจสลิป, มัดจำ, จ่ายก่อน | ลด no-show |
| M4 | LINE: LIFF login, แจ้งเตือนผ่าน outbox, inbox ตอบแชทแยกตาม OA ร้าน | จอง/ออเดอร์ไม่พังเมื่อ LINE ขัดข้อง และร้านตอบลูกค้าได้จากหลังร้าน |
| M5 | รีวิว, waitlist, รายงาน, ประวัติลูกค้า | ข้อมูลช่วยตัดสินใจ |
| M6 | Hardening: rate limit, e2e test, monitoring, backup, PDPA → pilot 1–2 ร้านจริง | พร้อมใช้งานจริง |

M2a กับ M2b ทำคู่กันได้หลัง M1 เสร็จ

## 7. Testing

- Unit: คำนวณช่วงว่าง (timezone, ข้ามวัน, บริการ 2 ชม.), เงิน (สตางค์), state machine สถานะ
- DB: RLS แยกร้าน, constraint กันจองซ้อน, capacity ช่วงเวลารับ, trans_ref สลิปซ้ำ
- E2E (Playwright): จอง → แนบสลิป → ร้านเห็น, สั่งอาหาร → ครัวกด → ลูกค้าเห็นสถานะ
- ตรวจสลิปใช้ mock provider ใน test, ไม่ยิง API จริง

## 8. นอกขอบเขต MVP

บัตรเครดิต/payment gateway, คืนเงินอัตโนมัติ, หลายสาขา, เชื่อม POS, SMS, ระบบเก็บเงินค่าบริการจากร้าน (subscription billing)

## 9. การตัดสินใจ

| เรื่อง | ตัดสินใจแล้ว |
|---|---|
| ขอบเขต | ทำทั้ง 3 ประเภทร้าน ไล่ตาม milestone |
| รูปแบบ | SaaS หลายร้านในระบบเดียว |
| Stack | Next.js + Supabase |
| LINE OA | แต่ละร้านใช้ OA ของตัวเอง |
| ตัวตนลูกค้า | LIFF ผ่าน LINE |
| Onboarding ร้าน | แอดมินสร้างร้านให้ |
| API ตรวจสลิป | ทำ adapter + mock ก่อน เลือกเจ้าตอน M3 |
| Hosting | ยังไม่ตัดสินใจ (Vercel หรือ Cloudflare) — ไม่บล็อก M0, Supabase region Singapore |

## 10. ความพร้อมก่อน pilot ร้านจริง

แยกสถานะ implementation ใน repo ออกจากการตั้งค่าบัญชีภายนอกและทดสอบกับร้านจริง เพื่อไม่ให้รายการที่มีโค้ดแล้วถูกนับเป็นงานพัฒนา หรือเข้าใจผิดว่า provider ผ่านการทดสอบแล้ว

| เรื่อง | สถานะใน repo | สิ่งที่ยังต้องทำก่อน pilot |
|---|---|---|
| รับชำระและตรวจสลิป | ร้านตั้งพร้อมเพย์เพื่อสร้าง QR ตามยอด หรืออัปโหลด QR รับเงินเอง; ลูกค้าแนบสลิปและร้านตรวจยืนยัน (`SLIP_PROVIDER=manual`) หรือตรวจอัตโนมัติผ่าน SlipOK (`SLIP_PROVIDER=slipok`, เฉพาะร้านที่ใช้พร้อมเพย์ เทียบพร้อมเพย์ผู้รับแบบปิดบางส่วนตามตัวเลขที่เห็น) ทดสอบด้วย fetch จำลองเท่านั้น | ตั้งค่า QR ของร้านจริงและทดสอบโอน/ยืนยัน/ปฏิเสธสลิปกับบัญชีร้าน; สมัคร SlipOK ตั้ง `SLIPOK_API_KEY`/`SLIPOK_BRANCH_ID` ใน Vercel แล้วโอนจริงจากหลายธนาคารเข้าพร้อมเพย์เบอร์และเลข 13 หลัก เพื่อยืนยันรูปแบบเลขที่ปิดบางส่วน (ถ้าธนาคารไหนเห็นไม่ถึง 4 หลัก หรือแสดงแค่เลขบัญชี สลิปจะถูกปฏิเสธ) และเช็คโควตาแพ็กเกจพอกับจำนวนสลิปต่อเดือน |
| เจ้าของร้าน/พนักงาน/ครัว | มีการจัดการทีมและแยกสิทธิ์ตาม role/ร้าน | สร้างบัญชีจริงและยืนยันว่าแต่ละ role เห็นเฉพาะหน้าที่ของตน |
| LIFF และสมาชิกด้วยเบอร์ OTP | มีการตรวจ LINE ID token ฝั่ง server, OTP, consent และเชื่อมประวัติภายในร้าน | เปิด Phone/SMS provider ใน Supabase, ตั้ง rate limit และทดสอบ OTP กับเบอร์ที่ควบคุมได้ รวม guest/LINE ที่ยืนยันเบอร์เดียวกัน |
| LINE OA, inbox, reply และ outbox | มี webhook แยก channel ต่อร้าน, inbox, reply queue, notification worker และ retention job | เชื่อม OA จริงของแต่ละร้าน, ตั้ง webhook/scheduler และทดสอบรับ-ตอบข้อความ, redelivery และกรณี LINE ขัดข้อง |
| Facebook Messenger | ร้านเชื่อมเพจผ่าน Meta app ของตัวเอง, webhook ตรวจ `X-Hub-Signature-256`, แท็บ Messenger ใน inbox ตอบได้ 24 ชั่วโมง, บอตตอบการ์ดร้าน, เมนูถาวร, สรุปยอดแชทในภาพรวมร้าน และแจ้งเตือนลูกค้าที่กดรับแจ้งเตือนจากหน้ารายการของฉัน (ref เซ็นแล้วผูก PSID) ภายใน 24 ชั่วโมงหลังลูกค้าทักล่าสุด | ทดสอบกับเพจและ Meta app จริง รวมบัญชีที่ไม่มีบทบาทในแอป เพื่อยืนยันว่าไม่ต้องผ่าน App Review; Meta ปิด message tag แล้ว แจ้งเตือนนอก 24 ชั่วโมง (เช่น เตือนนัดล่วงหน้า 1 วัน) ต้องใช้ Utility template ที่ยังไม่ทำ; ไม่มีแจ้งเตือนฝั่งร้านทาง Messenger |
| LINE Rich Menu | เจ้าของร้านเผยแพร่เมนูสามปุ่มตามประเภทร้านและกู้คืนเมนูก่อนหน้าผ่าน API ได้ | ตั้ง `APP_BASE_URL`, ทดสอบ publish/reconcile/restore กับ OA sandbox และตรวจการเปิดลิงก์ใน LINE iOS/Android |
| สิทธิ์ข้อมูลลูกค้าและ retention | มี customer data export, คำขอลบข้อมูลลูกค้า, ลบรูปอ้างอิงและสลิปตามนโยบาย, purge ข้อความ LINE เก่า และทำโปรไฟล์ที่ไม่มีการใช้งาน 2 ปีให้ไม่ระบุตัวตน | ตรวจคำขอลบ/cleanup กับร้านจริง และให้ผู้ทำบัญชียืนยันอายุเอกสารธุรกรรมของแต่ละร้าน |
| Privacy policy และเงื่อนไขการใช้ | มีหน้าประกาศ `/privacy` (บัญชีหลังร้าน) และ `/s/{slug}/privacy` (ลูกค้า) อ่านชื่อและอีเมลจาก `PRIVACY_OPERATOR_NAME`/`PRIVACY_CONTACT_EMAIL`; ข้อความยินยอมตรงกับการเก็บจริง (`CONSENT_VERSION` 2026-11-17); ร่างระยะเวลาเก็บใน `docs/PRIVACY-RETENTION-DRAFT.md`; `auth_events` ลบอัตโนมัติหลัง 1 ปีผ่าน `purge_auth_events()` ใน worker ทุกนาที; ร่างเงื่อนไขการใช้บริการสำหรับร้านที่ `/terms` (`docs/TERMS-DRAFT.md`) | ตั้ง env จริงใน Vercel และให้ผู้รู้ PDPA ตรวจข้อความประกาศ ข้อความยินยอม และเงื่อนไขการใช้; ยังไม่มีการกดยอมรับเงื่อนไขในระบบ |
| Monitoring, error tracking และ backup/restore | มี `GET /api/health` (DB และ cron worker) และคู่มือ backup/restore ใน README หัวข้อ Monitoring และ backup; Sentry เก็บ error เมื่อตั้ง `SENTRY_DSN`; runbook ใน `docs/RUNBOOK.md`; load test การจองอีเวนต์ `scripts/load-test-event.mjs` | ตั้งบริการตรวจ uptime ชี้ `/api/health`, ตั้ง backup schedule, ซ้อม restore, สร้างโปรเจกต์ Sentry และตั้ง DSN ก่อนรับข้อมูลร้านจริง |
| ตารางเวรรายสัปดาห์, เลื่อนนัดโดยร้าน และ "ช่างคนไหนก็ได้" | มี flow และ validation ที่ DB | ตรวจ flow กับเจ้าของร้านและช่างใน pilot |
| ตั้งร้านและแชร์ลิงก์จอง | มี checklist เวลาเปิดร้าน/บริการ/ช่าง/การจับคู่, ตัวเลือกโลโก้/ภาพปกตอนสร้างร้าน และปุ่มแชร์ลิงก์จอง | ทดลองตั้งร้านใหม่โดยเจ้าของร้านที่ไม่เคยใช้ระบบ แล้วแชร์และเปิดลิงก์จากมือถือของลูกค้า |

ทำแล้ว (กันหลุด): จองซ้อน, ข้ามร้าน, จองนอกเวลา/นอกรอบ/ไกลเกิน/ย้อนหลัง, เวลารับอาหารนอกเวลา/นอกรอบ/เกินกำลังครัว, กักคิวเกินจำนวนต่อคน, rate limit ต่อ IP (hash), เก็บหลักฐานยินยอม, สลิปซ้ำ/ยอดไม่ตรง/บัญชีผิด/สลิปเก่า, เงินเข้าหลังหมดเวลา → รอคืนเงิน, ยกเลิกทันเวลา → รอคืนเงิน, ปล่อยคิวที่ไม่จ่ายอัตโนมัติ (pg_cron ทุกนาที)
