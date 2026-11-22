import { randomUUID, webcrypto } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import { attachDemoPhotos } from "./demo-photos/photos.mjs";

const base = (process.argv[2] ?? "").trim().toLowerCase();
const posterArg = process.argv.slice(3).find((arg) => arg.startsWith("--nr-poster="));
const nrPoster = posterArg ? posterArg.slice("--nr-poster=".length) : null;
const POSTER_TYPES = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
const match = /^([^@\s+]+)@([^@\s]+\.[^@\s]+)$/.exec(base);
if (!match) {
  console.error("usage: npm run demo:seed -- you@gmail.com [--nr-poster=/path/poster.webp]   (accounts are created as you+demo-salon@gmail.com etc.)");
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
    slug: "demo-clinic",
    type: "clinic",
    name: "คลินิกผิวใส (เดโม)",
    member: "staff",
    staff: [["คุณแพรว", "ผู้ดูแลผิวหน้า"], ["คุณฟ้า", "เจ้าหน้าที่คลินิก"], ["คุณต้น", "เจ้าหน้าที่คลินิก"]],
    services: [
      ["ปรึกษาบริการ", "พูดคุยรายละเอียดบริการก่อนนัดหมาย", 30, 0, 0],
      ["ทำความสะอาดผิวหน้า", "บริการดูแลผิวหน้า", 45, 80000, 10000],
      ["ทรีตเมนต์ผิวหน้า", "บริการดูแลผิวหน้าแบบนัดล่วงหน้า", 60, 150000, 20000],
    ],
    course: { name: "คอร์สทรีตเมนต์ผิวหน้า 3 ครั้ง", service: "ทรีตเมนต์ผิวหน้า", sessions: 3, price: 390000 },
  },
  {
    slug: "demo-dental-clinic",
    type: "clinic",
    name: "คลินิกทันตกรรมยิ้มดี (เดโม)",
    member: "staff",
    staff: [["คุณมินตรา", "ทันตแพทย์"], ["คุณกานต์", "ทันตแพทย์"]],
    services: [
      ["ตรวจสุขภาพช่องปาก", "ตรวจและปรึกษาบริการทันตกรรม", 30, 50000, 0],
      ["ขูดหินปูน", "บริการขูดหินปูนตามนัด", 60, 120000, 20000],
    ],
  },
  {
    slug: "demo-physio-clinic",
    type: "clinic",
    name: "คลินิกกายภาพขยับดี (เดโม)",
    member: "staff",
    staff: [["คุณแพท", "นักกายภาพบำบัด"], ["คุณนนท์", "นักกายภาพบำบัด"]],
    services: [
      ["ประเมินการเคลื่อนไหว", "นัดประเมินเบื้องต้นกับนักกายภาพบำบัด", 45, 80000, 10000],
      ["กายภาพบำบัดด้วยการออกกำลังกาย", "นัดทำกิจกรรมกับนักกายภาพบำบัด", 60, 120000, 20000],
    ],
    course: { name: "คอร์สกายภาพบำบัด 5 ครั้ง", service: "กายภาพบำบัดด้วยการออกกำลังกาย", sessions: 5, price: 550000 },
  },
  {
    slug: "demo-massage-clinic",
    type: "clinic",
    name: "คลินิกนวดผ่อนคลาย (เดโม)",
    member: "staff",
    staff: [["คุณพิม", "นักบำบัด"], ["คุณเมย์", "นักบำบัด"]],
    services: [
      ["นวดผ่อนคลายหลังและไหล่", "บริการนวดผ่อนคลายตามเวลาที่เลือก", 60, 90000, 10000],
      ["นวดศีรษะและบ่า", "บริการนวดผ่อนคลายศีรษะและบ่า", 45, 70000, 0],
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
  {
    slug: "demo-nr-sports",
    type: "event",
    name: "NR Sports Radio (เดโม)",
    member: "staff",
    brand: "#0b6b3a",
    events: [
      {
        title: "MATCH DAY PARTY · แมตช์แดงเดือด",
        startsAt: "2026-11-22T23:30:00+07:00",
        doorsOpenAt: "2026-11-22T19:00:00+07:00",
        venueName: "NINETY 9 GARDEN นครปฐม",
        venueAddress: "นครปฐม",
        venueMapUrl: "https://maps.app.goo.gl/cM4XYWkSQrEMFRhZ8",
        poster: true,
        description: "เชียร์บอล เชียร์บาว ดูบอลแมตช์แดงเดือดนัดแรกของฤดูกาลไปด้วยกัน พร้อมแขกรับเชิญพิเศษ\nประตูเปิด 19:00 น. · Kick off 23:30 น.\n\nหมายเหตุ\n1. ไม่อนุญาตให้นำอาหารและเครื่องดื่มจากภายนอกเข้ามาในร้าน\n2. โซนทั่วไปเข้าก่อนได้ก่อน จองไว้เพื่อการันตีโต๊ะ",
        zones: [
          { name: "โต๊ะหน้าจอใหญ่ (VIP)", kind: "table", capacity: 10, maxParty: 8, deposit: 50000 },
          { name: "โต๊ะโซนสวน", kind: "table", capacity: 30, maxParty: 6, deposit: 0 },
          { name: "ยืนเชียร์หน้าเวที", kind: "ticket", capacity: 100, maxParty: 4, deposit: 0 },
        ],
      },
      {
        title: "NR ครบรอบ 10 ปี (ตัวอย่างงานในโรงเรียน)",
        startsAt: "2026-12-20T17:00:00+07:00",
        doorsOpenAt: "2026-12-20T16:00:00+07:00",
        venueName: "หอประชุมโรงเรียน (ตัวอย่าง)",
        venueAddress: null,
        venueMapUrl: null,
        poster: false,
        description: "งานฉลองครบรอบ 10 ปี ทอล์ก มินิคอนเสิร์ต และกิจกรรมแจกของที่ระลึก\nตัวอย่างงานแบบขายบัตรรายคน ไม่มีโต๊ะ",
        zones: [
          { name: "บัตรหน้าเวที", kind: "ticket", capacity: 80, maxParty: 4, deposit: 19900 },
          { name: "บัตรทั่วไป", kind: "ticket", capacity: 300, maxParty: 6, deposit: 0 },
        ],
      },
    ],
  },
];

async function uploadPoster(shopId) {
  if (!nrPoster) return null;
  const type = POSTER_TYPES[nrPoster.split(".").pop()?.toLowerCase() ?? ""];
  if (!type) {
    console.error("--nr-poster must be a .jpg, .png or .webp file");
    process.exit(1);
  }
  const bytes = await readFile(nrPoster);
  if (bytes.byteLength > 2_097_152) {
    console.error("--nr-poster must be 2 MB or smaller");
    process.exit(1);
  }
  const path = `${shopId}/${randomUUID()}.${nrPoster.split(".").pop().toLowerCase()}`;
  must(await db.storage.from("event-posters").upload(path, bytes, { contentType: type, upsert: false }), "poster");
  return path;
}

const report = [];
for (const s of SHOPS) {
  const taken = must(await db.from("shops").select("id").eq("slug", s.slug).maybeSingle(), "check slug");
  if (taken) {
    report.push({ shop: s.name, note: "มีอยู่แล้ว ข้าม (ลบร้านเดิมก่อนถ้าต้องการสร้างใหม่)" });
    continue;
  }
  const owner = await ensureAccount(alias(s.slug));
  const shop = must(await db.rpc("admin_create_shop", { p_slug: s.slug, p_type: s.type, p_name: s.name, p_owner: owner.id, p_actor: null }).single(), `create ${s.slug}`);

  if (s.type === "event") {
    must(await db.from("shops").update({ theme: { brand: s.brand } }).eq("id", shop.id), "theme");
    const posterPath = await uploadPoster(shop.id);
    for (const e of s.events) {
      const event = must(await db.from("events").insert({
        shop_id: shop.id,
        title: e.title,
        description: e.description,
        starts_at: e.startsAt,
        doors_open_at: e.doorsOpenAt,
        venue_name: e.venueName,
        venue_address: e.venueAddress,
        venue_map_url: e.venueMapUrl,
        poster_path: e.poster ? posterPath : null,
      }).select("id").single(), `event ${e.title}`);
      must(await db.from("event_zones").insert(e.zones.map((z, i) => ({
        shop_id: shop.id, event_id: event.id, name: z.name, kind: z.kind, table_count: z.capacity, max_party_size: z.maxParty, deposit_satang: z.deposit, sort: i + 1,
      }))), `zones ${e.title}`);
    }
  } else if (s.type === "food") {
    must(await db.from("opening_hours").delete().eq("shop_id", shop.id), "hours");
    must(await db.from("opening_hours").insert([1, 2, 3, 4, 5, 6].map((d) => ({ shop_id: shop.id, weekday: d, opens: "10:30", closes: "20:00" }))), "hours");
    must(await db.from("pickup_settings").update({ interval_min: 15, capacity: 3, lead_min: 20 }).eq("shop_id", shop.id), "pickup");
    must(await db.from("menu_items").insert(s.menu.map(([name, description, price, soldOut], i) => ({ shop_id: shop.id, name, description, price_satang: price, sold_out: soldOut, sort: i + 1 }))), "menu");
    await attachDemoPhotos(db, shop.id, "menu_items");
  } else {
    const staff = must(await db.from("staff").insert(s.staff.map(([name, title], i) => ({ shop_id: shop.id, name, title, sort: i + 1 }))).select("id"), "staff");
    const services = must(
      await db.from("services").insert(s.services.map(([name, description, duration, price, deposit], i) => ({
        shop_id: shop.id, name, description, duration_min: duration, price_satang: price, deposit_satang: deposit, sort: i + 1,
      }))).select("id"),
      "services",
    );
    await attachDemoPhotos(db, shop.id, "services");
    must(await db.from("staff_services").insert(staff.flatMap((st) => services.map((sv) => ({ shop_id: shop.id, staff_id: st.id, service_id: sv.id })))), "staff_services");
    if (s.course) {
      const courseService = must(await db.from("services").select("id").eq("shop_id", shop.id).eq("name", s.course.service).single(), "course service");
      must(await db.from("prepaid_products").insert({ shop_id: shop.id, kind: "course", name: s.course.name, price_satang: s.course.price, service_id: courseService.id, sessions: s.course.sessions }), "course");
    }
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
