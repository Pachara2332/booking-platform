import { messengerLinkSecret } from "@/lib/messenger/link-token";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function MessengerOptIn({ slug, shopId, customerId }: { slug: string; shopId: string; customerId: string }) {
  if (!messengerLinkSecret()) return null;
  const db = supabaseAdmin();
  const [{ data: shop }, { count }] = await Promise.all([
    db.from("shops").select("messenger_page_id").eq("id", shopId).maybeSingle<{ messenger_page_id: string | null }>(),
    db.from("customer_identities").select("identity_id", { count: "exact", head: true }).eq("shop_id", shopId).eq("customer_id", customerId).like("identity_id", "messenger:%"),
  ]);
  if (!shop?.messenger_page_id) return null;
  return (
    <section className="grid gap-2 rounded-2xl border border-hairline bg-white p-4">
      <p className="text-base text-stone">{count ? "เชื่อม Messenger แล้ว ร้านจะแจ้งสถานะการจองและออเดอร์ในแชทของเพจ" : "รับแจ้งเตือนการจองและออเดอร์ทาง Messenger ของร้าน"}</p>
      <p className="text-sm text-stone">Messenger ให้ร้านส่งแจ้งเตือนได้ภายใน 24 ชั่วโมงหลังคุณทักเพจล่าสุด แจ้งเตือนที่เกินช่วงนั้นจะถูกข้าม</p>
      <div>
        <a href={`/api/messenger/link/${slug}`} rel="nofollow" className="inline-flex min-h-11 items-center rounded-full bg-[var(--brand)] px-4 text-base font-semibold text-white">
          {count ? "เปิดแชทร้านอีกครั้ง" : "รับแจ้งเตือนทาง Messenger"}
        </a>
      </div>
    </section>
  );
}
