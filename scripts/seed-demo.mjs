import { webcrypto } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const base = (process.argv[2] ?? "").trim().toLowerCase();
const match = /^([^@\s+]+)@([^@\s]+\.[^@\s]+)$/.exec(base);
if (!match) {
  console.error("usage: npm run demo:seed -- you@gmail.com   (accounts are created as you+demo-salon@gmail.com etc.)");
  process.exit(1);
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in .env.local");
  process.exit(1);
}
const alias = (tag) => `${match[1]}+${tag}@${match[2]}`;

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
function generatePassword() {
  const chars = [];
  const limit = 256 - (256 % ALPHABET.length);
  while (chars.length < 12) {
    for (const b of webcrypto.getRandomValues(new Uint8Array(32))) if (b < limit && chars.length < 12) chars.push(ALPHABET[b % ALPHABET.length]);
  }
  return [0, 4, 8].map((i) => chars.slice(i, i + 4).join("")).join("-");
}

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

function must(result, what) {
  if (result.error) {
    console.error(`${what} failed:`, result.error.message);
    process.exit(1);
  }
  return result.data;
}

async function ensureAccount(email) {
  const password = generatePassword();
  const existing = must(await db.rpc("find_user_id_by_email", { p_email: email }), `lookup ${email}`);
  let id = existing;
  if (id) must(await db.auth.admin.updateUserById(id, { password, email_confirm: true }), `reset ${email}`);
  else id = must(await db.auth.admin.createUser({ email, password, email_confirm: true }), `create ${email}`).user.id;
  must(await db.from("account_flags").upsert({ user_id: id, must_change_password: true, updated_at: new Date().toISOString() }), "flag");
  return { id, email, password };
}

const SHOPS = [
  {
    slug: "demo-salon",
    type: "salon",
    name: "Mali Hair Studio (เดโม)",
    member: "staff",
    staff: [["ช่างมิ้นท์", "ถนัดตัดซอย"], ["ช่างเจ", "ถนัดทำสี · ดัด"], ["ช่างฝน", "ช่างอาวุโส"]],
    services: [
      ["ตัดผม + สระไดร์", "ตัดตามทรงที่ต้องการ พร้อมสระไดร์", 60, 35000, 0],
      ["ทำสีผม", "สีแฟชั่น/ปิดผมขาว รวมล็อกสี", 120, 180000, 20000],
      ["ทรีตเมนต์", "บำรุงผมแห้งเสีย นุ่มลื่นทันที", 60, 69000, 0],
      ["ดัดวอลลุ่ม", "ลอนธรรมชาติ ผมดูหนาขึ้น", 120, 220000, 20000],
    ],
  },
  {
    slug: "demo-barber",
    type: "barber",
    name: "Soi 7 Barber (เดโม)",
    member: "staff",
    staff: [["ช่างโต้ง", "ถนัดเฟด · สกินเฮด"], ["ช่างบอย", "ถนัดรองทรงคลาสสิก"], ["ช่างเก่ง", "ช่างอาวุโส · โกนหนวด"]],
    services: [
      ["ตัดผมชาย", "รองทรง สกินเฮด อันเดอร์คัต", 30, 25000, 0],
      ["ตัดเฟด + สระ", "เฟดเนียนไล่ระดับ พร้อมจัดทรง", 60, 35000, 0],
      ["โกนหนวด + ผ้าร้อน", "โกนด้วยมีดพับ ประคบผ้าร้อน", 30, 20000, 0],
      ["ทำสีผมชาย", "ปิดผมขาว/สีเทาแฟชั่น", 120, 90000, 10000],
    ],
  },
  {
    slug: "demo-food",
    type: "food",
    name: "ครัวบ้านสวน (เดโม)",
    member: "kitchen",
    menu: [
      ["กะเพราไก่ + ไข่ดาว", "ไก่สับผัดใบกะเพรา เผ็ดกลาง ไข่ดาวกรอบ", 5500, false],
      ["ข้าวผัดหมู", "ผัดไฟแรง หอมกระทะ เสิร์ฟพร้อมมะนาว", 5500, false],
      ["ผัดซีอิ๊ว", "เส้นใหญ่ผัดซีอิ๊วดำ คะน้ากรอบ", 6000, false],
      ["ต้มยำน้ำใส", "กุ้งสด เห็ด ข่าตะไคร้", 7000, false],
      ["ข้าวมันไก่", "ไก่ต้มนุ่ม น้ำจิ้มเต้าเจี้ยวสูตรร้าน", 5000, true],
    ],
  },
];

const report = [];
for (const s of SHOPS) {
  const taken = must(await db.from("shops").select("id").eq("slug", s.slug).maybeSingle(), "check slug");
  if (taken) {
    report.push({ shop: s.name, note: "มีอยู่แล้ว ข้าม (ลบร้านเดิมก่อนถ้าต้องการสร้างใหม่)" });
    continue;
  }
  const owner = await ensureAccount(alias(s.slug));
  const shop = must(await db.rpc("admin_create_shop", { p_slug: s.slug, p_type: s.type, p_name: s.name, p_owner: owner.id, p_actor: null }).single(), `create ${s.slug}`);

  if (s.type === "food") {
    must(await db.from("opening_hours").delete().eq("shop_id", shop.id), "hours");
    must(await db.from("opening_hours").insert([1, 2, 3, 4, 5, 6].map((d) => ({ shop_id: shop.id, weekday: d, opens: "10:30", closes: "20:00" }))), "hours");
    must(await db.from("pickup_settings").update({ interval_min: 15, capacity: 3, lead_min: 20 }).eq("shop_id", shop.id), "pickup");
    must(await db.from("menu_items").insert(s.menu.map(([name, description, price, soldOut], i) => ({ shop_id: shop.id, name, description, price_satang: price, sold_out: soldOut, sort: i + 1 }))), "menu");
  } else {
    const staff = must(await db.from("staff").insert(s.staff.map(([name, title], i) => ({ shop_id: shop.id, name, title, sort: i + 1 }))).select("id"), "staff");
    const services = must(
      await db.from("services").insert(s.services.map(([name, description, duration, price, deposit], i) => ({
        shop_id: shop.id, name, description, duration_min: duration, price_satang: price, deposit_satang: deposit, sort: i + 1,
      }))).select("id"),
      "services",
    );
    must(await db.from("staff_services").insert(staff.flatMap((st) => services.map((sv) => ({ shop_id: shop.id, staff_id: st.id, service_id: sv.id })))), "staff_services");
  }

  const member = await ensureAccount(alias(`${s.slug}-${s.member}`));
  must(await db.from("shop_members").upsert({ shop_id: shop.id, user_id: member.id, role: s.member }), "member");

  report.push({ shop: s.name, page: `/s/${s.slug}`, owner, member: { ...member, role: s.member } });
}

console.log("\nร้านเดโม\n");
for (const r of report) {
  console.log(`■ ${r.shop}`);
  if (r.note) {
    console.log(`  ${r.note}\n`);
    continue;
  }
  console.log(`  หน้าลูกค้า   ${r.page}`);
  console.log(`  เจ้าของร้าน  ${r.owner.email}  /  ${r.owner.password}`);
  console.log(`  ${r.member.role === "kitchen" ? "ครัว" : "พนักงาน"}       ${r.member.email}  /  ${r.member.password}\n`);
}
console.log("รหัสทั้งหมดเป็นรหัสชั่วคราว เข้าครั้งแรกจะถูกบังคับตั้งใหม่");
console.log("ทดสอบมัดจำ/จ่ายก่อน: ใส่พร้อมเพย์ของคุณเองที่หน้าข้อมูลร้าน แล้วเปิดสวิตช์รับชำระออนไลน์\n");
