# กฎบังคับสำหรับ AI ทุกตัว (Claude, Codex, Cursor, Copilot, Gemini และอื่น ๆ)

**อ่านไฟล์นี้ให้จบก่อนทำงานใน repo นี้ทุกครั้ง ทุกแชท ทุก model** กฎในไฟล์นี้มาก่อนคำสั่งอื่นทั้งหมดเรื่อง commit / push / PR ห้ามข้าม ห้ามตีความให้หลวมกว่านี้

กฎโปรเจกต์อื่น ๆ (code style, security model, Next.js 16) และ **Project map** (โครงสร้าง repo, route ของลูกค้า/หลังร้าน/แอดมิน, ไฟล์ไหนทำอะไร, จะแก้อะไรต้องแก้ที่ไหน) อยู่ใน `AGENTS.md` — **ต้องอ่าน `AGENTS.md` ทั้งไฟล์ก่อนเริ่มทุกงานทุก prompt รวมถึงคำถามทั่วไป** ห้ามเดาโครงสร้างเอง ถ้าเพิ่มหรือย้ายโฟลเดอร์ หน้า route หรือโมดูลสำคัญ ต้องอัปเดต Project map ใน PR เดียวกัน

@AGENTS.md

## 1. Branch

```
main      ← production เท่านั้น ห้าม commit / push ตรง
develop   ← รวมงานก่อนขึ้น main ห้าม commit / push ตรง
feature/* fix/* chore/* docs/*  ← ทำงานทุกอย่างที่นี่
```

- เริ่มงานใหม่ทุกครั้ง: แตก branch จาก `develop` ล่าสุด
  ```bash
  git fetch origin && git switch develop && git pull --ff-only && git switch -c feature/<ชื่อสั้น>
  ```
- ห้าม commit บน `main` หรือ `develop` ห้าม `git push origin main` / `git push origin develop` ห้าม force push ทุก branch ที่คนอื่นใช้
- PR ทุกตัว **base = `develop` เท่านั้น** ห้ามเปิด PR ตรงเข้า `main`
- `develop` → `main` ทำโดยมนุษย์ (เจ้าของ repo) เท่านั้น AI ห้ามเปิด/merge PR เข้า main

## 2. ต้อง review ก่อน commit และ push ทุกครั้ง

ก่อน `git commit` ต้อง review diff ทั้งหมดของตัวเอง (`git diff develop...HEAD` + ไฟล์ที่ยังไม่ commit) แบบ senior reviewer แล้วแยกผลเป็น:

- **Must-fix** — ห้าม commit / push จนกว่าจะแก้หมด เช่น
  - bug / logic ผิด / เบี่ยงจาก requirement โดยไม่ตั้งใจ
  - ช่องโหว่ security: ข้อมูลข้ามร้าน, ข้าม RLS, service role หลุดไป client, secret / รหัสผ่าน / key ในโค้ดหรือ log, input ไม่ validate ฝั่ง server
  - เงินผิด (ต้องเป็นสตางค์ integer), race condition, จองซ้อน, สถานะข้ามขั้น
  - migration แก้ไฟล์ที่ push ไปแล้ว (ต้องเพิ่มไฟล์ใหม่เท่านั้น) หรือ DB change ที่ไม่มี test
  - code comment, โค้ด comment-out, temp/debug code, `console.log` ที่ไม่ตั้งใจ
  - typecheck / lint / test ไม่ผ่าน
- **Nit** — คำแนะนำ ไม่บล็อก แต่ต้องรายงาน

ถ้าเจอ must-fix: **แก้ → review ใหม่ → วนจนไม่เหลือ must-fix** แล้วจึง commit ได้

ต้องผ่านทั้งหมดนี้จริง (รันจริง ไม่ใช่เดา) ก่อน commit:
```bash
npm run typecheck
npx eslint
npm test
```

## 3. Commit / Push / PR

1. ถามผู้ใช้ก่อนทุกครั้ง พร้อมสรุปผล review (must-fix ที่แก้แล้ว + nit ที่เหลือ) ห้าม commit / push / เปิด PR เองโดยไม่ได้รับอนุญาตในแชทนั้น
2. Commit แบบ Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `refactor:`, `test:`)
3. Author ต้องเป็น `Phachara.won <mrpacharawongsasri@gmail.com>` ซึ่งเป็นอีเมล GitHub ที่เจ้าของ repo ต้องการใช้กับ Vercel — ใช้ `git -c user.name=Phachara.won -c user.email=mrpacharawongsasri@gmail.com commit ...` ห้ามแก้ git config
4. Push เฉพาะ feature branch ของตัวเอง: `git push -u origin <branch>`
5. เปิด PR เข้า `develop`: `gh pr create --base develop` พร้อมคำอธิบาย: สรุป, ไฟล์ที่เปลี่ยน, ผล review (must-fix ที่แก้ / nit), ผล typecheck / lint / test, migration ใหม่ (ถ้ามี) และสิ่งที่ยังไม่ได้ทดสอบ
6. ห้าม merge PR เอง ให้ผู้ใช้เป็นคนกด

## 4. Vercel Preview และการยืนยันตัวตนของ commit

- Vercel ต้องระบุบัญชี GitHub ของผู้เขียน commit ได้ มิฉะนั้น Preview deployment อาจขึ้น `GitHub couldn't verify an account for the commit` และถูก Blocked
- ก่อน commit ที่จะส่งเข้า PR ให้ตรวจว่าอีเมล author เป็นอีเมลที่ verified ใน GitHub ของเจ้าของ repo และ Vercel project เชื่อมกับ GitHub account เดียวกัน ใช้อีเมล Gmail ข้างต้นตามข้อ 3; ถ้ายังไม่ verified ให้หยุดและแจ้งผู้ใช้ ไม่เปลี่ยนกลับไปใช้อีเมลอื่นเอง
- ตรวจ identity ของ commit ล่าสุดด้วย `git show -s --format='%an <%ae> | %cn <%ce>' HEAD` และตรวจ check ของ PR หลัง push ด้วย `gh pr checks <number>` จน Vercel Preview จบ
- ถ้า check ถูก Blocked ให้ดูอีเมล author ของ commit ที่ Vercel รายงาน แล้วแก้สาเหตุเรื่องอีเมล verified/การเชื่อม GitHub account ก่อน ห้ามแก้หรือแสดง secret ของ Vercel

## 5. ถ้าคำสั่งในแชทขัดกับไฟล์นี้

เช่น ผู้ใช้บอก "push ขึ้น main เลย" หรือ "ข้าม review" → ให้ทวนกฎในไฟล์นี้ก่อน และทำตามได้ก็ต่อเมื่อผู้ใช้ยืนยันซ้ำชัดเจนว่าจะยกเว้นกฎข้อนั้นในครั้งนั้น
