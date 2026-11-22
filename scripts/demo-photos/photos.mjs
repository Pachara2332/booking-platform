import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

export const DEMO_PHOTOS = {
  "กะเพราไก่ + ไข่ดาว": "kaprao-fried-egg.webp",
  "ข้าวผัดหมู": "pork-fried-rice.webp",
  "ผัดซีอิ๊ว": "pad-see-ew.webp",
  "ต้มยำน้ำใส": "tom-yum.webp",
  "ข้าวมันไก่": "chicken-rice.webp",
  "ตัดผม + สระไดร์": "salon-haircut-blowdry.webp",
  "ทำสีผม": "salon-hair-color.webp",
  "ทรีตเมนต์": "salon-treatment.webp",
  "ดัดวอลลุ่ม": "salon-volume-perm.webp",
  "ตัดผมชาย": "barber-mens-haircut.webp",
  "ตัดเฟด + สระ": "barber-fade.webp",
  "โกนหนวด + ผ้าร้อน": "barber-shave.webp",
  "ทำความสะอาดผิวหน้า": "clinic-facial-cleanse.webp",
  "ทรีตเมนต์ผิวหน้า": "clinic-facial-treatment.webp",
  "ตรวจสุขภาพช่องปาก": "clinic-dental-exam.webp",
  "ขูดหินปูน": "clinic-dental-cleaning.webp",
  "ประเมินการเคลื่อนไหว": "clinic-physio-assessment.webp",
  "กายภาพบำบัดด้วยการออกกำลังกาย": "clinic-physio-exercise.webp",
  "นวดผ่อนคลายหลังและไหล่": "clinic-massage.webp",
  "นวดศีรษะและบ่า": "clinic-head-massage.webp",
};

export async function attachDemoPhotos(db, shopId, table) {
  const { data: rows, error } = await db.from(table).select("id, name, photo_path").eq("shop_id", shopId);
  if (error) throw new Error(`${table} lookup failed: ${error.message}`);
  const storage = db.storage.from("item-photos");
  let count = 0;
  for (const row of rows) {
    const file = DEMO_PHOTOS[row.name];
    if (!file) continue;
    const bytes = await readFile(new URL(file, import.meta.url));
    const path = `${shopId}/${randomUUID()}.webp`;
    const uploaded = await storage.upload(path, bytes, { contentType: "image/webp", cacheControl: "31536000", upsert: false });
    if (uploaded.error) throw new Error(`upload ${row.name} failed: ${uploaded.error.message}`);
    const updated = await db.from(table).update({ photo_path: path }).eq("id", row.id).eq("shop_id", shopId);
    if (updated.error) {
      await storage.remove([path]);
      throw new Error(`photo_path ${row.name} failed: ${updated.error.message}`);
    }
    if (row.photo_path && row.photo_path !== path) await storage.remove([row.photo_path]);
    count += 1;
  }
  return count;
}
