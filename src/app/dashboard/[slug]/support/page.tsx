import { notFound } from "next/navigation";
import { getShopAccess } from "@/lib/auth";
import { SupportThread, type SupportMessage } from "@/components/support-thread";
import { sendSupportMessage } from "./actions";

export default async function SupportPage(props: PageProps<"/dashboard/[slug]/support">) {
  const { slug } = await props.params;
  const { supabase, shop, role } = await getShopAccess(slug);
  if (role !== "owner") notFound();
  await supabase.rpc("mark_support_read", { p_shop: shop.id });
  const { data } = await supabase.from("support_messages").select("id, body, from_admin, created_at").eq("shop_id", shop.id).order("created_at").limit(500);
  return (
    <div className="grid max-w-2xl gap-4">
      <h1 className="text-xl font-bold">ติดต่อทีมงาน</h1>
      <p className="text-base text-zinc-600">พิมพ์ถามทีมงาน Queue Desk ได้ที่นี่ เช่น ตั้งค่าร้าน เปลี่ยนชื่อลิงก์ร้าน หรือแจ้งปัญหา ทีมงานตอบแล้วร้านจะได้แจ้งเตือนทาง LINE ที่เชื่อมไว้</p>
      <SupportThread messages={(data ?? []) as SupportMessage[]} mine="shop" timeZone={shop.timezone} empty="ยังไม่มีข้อความ เริ่มพิมพ์ได้เลย" send={sendSupportMessage.bind(null, slug)} />
    </div>
  );
}

export const instant = false;
