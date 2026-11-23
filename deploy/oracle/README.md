# Self-host บน Oracle Cloud (สำรอง ยังไม่ได้ใช้งานจริง)

ชุดนี้รันแอปบน VM เครื่องเดียวด้วย Docker: `app` (Next.js `next start`) หลัง `caddy` (HTTPS อัตโนมัติจาก Let's Encrypt) ฐานข้อมูลยังเป็น Supabase เดิม ไม่ได้ย้าย

## 1. เตรียม VM

1. Oracle Cloud → Compute → Instance: Ubuntu 24.04, shape `VM.Standard.A1.Flex` (ARM) 2 OCPU / 12 GB ขึ้นไป (build Next.js ใช้ RAM เยอะ)
2. VCN → Security List เปิด ingress TCP 80, 443 (และ UDP 443) จาก `0.0.0.0/0`
3. บนเครื่อง Ubuntu ของ Oracle iptables ปิดพอร์ตไว้ ต้องเปิดเอง:
   ```bash
   sudo iptables -I INPUT 6 -p tcp -m multiport --dports 80,443 -j ACCEPT
   sudo iptables -I INPUT 6 -p udp --dport 443 -j ACCEPT
   sudo netfilter-persistent save
   ```
4. ลง Docker: `curl -fsSL https://get.docker.com | sh` แล้ว `sudo usermod -aG docker $USER` (logout/login ใหม่)
5. ชี้ DNS `A` record ของโดเมนไปที่ public IP ของ VM ก่อนเริ่ม Caddy

## 2. ตั้งค่าและรัน

```bash
git clone <repo> booking-platform && cd booking-platform/deploy/oracle
cp ../../.env.example .env
```

แก้ `deploy/oracle/.env`: ใส่ค่าเดียวกับ Vercel Production ทุกตัว (`vercel env pull` ได้) และเพิ่ม

- `DOMAIN=<โดเมนใหม่>` (Caddy ใช้ออก cert)
- `APP_BASE_URL=https://<โดเมนใหม่>`
- `NEXT_PUBLIC_*` ถูกฝังตอน build เปลี่ยนค่าแล้วต้อง build ใหม่

```bash
docker compose up -d --build
docker compose logs -f app
curl https://<โดเมนใหม่>/api/health
```

อัปเดตเวอร์ชัน: `git pull && docker compose up -d --build` (ระหว่าง build เว็บยังเป็นตัวเก่า สลับตอนจบ ดับไม่กี่วินาที)

ย้อนเวอร์ชัน: `git checkout <commit เดิม> && docker compose up -d --build`

## 3. เปลี่ยน URL ทุกจุดก่อนสลับ (เจ้าของทำเองใน prod)

- Supabase Vault: `notification_worker_url` → `https://<โดเมนใหม่>/api/cron/line-notifications`
- Supabase Auth → URL Configuration: Site URL และ Redirect URLs
- Supabase Auth Hooks → Send SMS hook → `https://<โดเมนใหม่>/api/auth/send-sms`
- LINE Developers ทุกร้าน: Webhook URL `/api/line/webhook/<slug>` และ LIFF Endpoint URL
- Meta ทุกเพจ: Messenger webhook `/api/messenger/webhook/<slug>`
- Rich Menu ทุกร้าน: กดส่ง Rich Menu ใหม่ในหน้า LINE ของร้าน (ลิงก์ในปุ่มสร้างจาก `APP_BASE_URL`)
- `.github/workflows/uptime.yml`: URL ของ `/api/health`

## 4. สิ่งที่ไม่มีเมื่อเทียบกับ Vercel

- Preview deploy ต่อ PR, rollback กดปุ่มเดียว, CDN, scale อัตโนมัติ
- เครื่องเดียว ถ้า VM ล่มทุกร้านล่ม ต้องตั้ง uptime alert และ patch OS เอง (`sudo apt upgrade`)
- log อยู่ที่ `docker compose logs app` ไม่ได้เก็บถาวร Sentry ยังใช้ได้ตามเดิม
