import { createClient } from "@supabase/supabase-js";
import { attachDemoPhotos } from "./demo-photos/photos.mjs";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in .env.local");
  process.exit(1);
}

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const TARGETS = [
  ["demo-salon", "services"],
  ["demo-barber", "services"],
  ["demo-clinic", "services"],
  ["demo-dental-clinic", "services"],
  ["demo-physio-clinic", "services"],
  ["demo-massage-clinic", "services"],
  ["demo-food", "menu_items"],
];

for (const [slug, table] of TARGETS) {
  const { data: shop, error } = await db.from("shops").select("id").eq("slug", slug).maybeSingle();
  if (error) {
    console.error(`check ${slug} failed:`, error.message);
    process.exit(1);
  }
  if (!shop) {
    console.log(`■ ${slug}  ไม่พบร้าน ข้าม (รัน npm run demo:seed ก่อน)`);
    continue;
  }
  try {
    console.log(`■ ${slug}  ใส่รูปแล้ว ${await attachDemoPhotos(db, shop.id, table)} รายการ`);
  } catch (e) {
    console.error(`${slug}:`, e.message);
    process.exit(1);
  }
}
