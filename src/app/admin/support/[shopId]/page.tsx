import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { AdminShell } from "@/components/admin-header";
import { SupportThread, type SupportMessage } from "@/components/support-thread";
import { sendAdminSupportMessage } from "../actions";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export default async function AdminSupportThreadPage(props: PageProps<"/admin/support/[shopId]">) {
  const { shopId } = await props.params;
  const { supabase } = await requireAdmin();
  if (!UUID.test(shopId)) notFound();
  const { data: shop } = await supabase.from("shops").select("id, name, slug, timezone").eq("id", shopId).maybeSingle<{ id: string; name: string; slug: string; timezone: string }>();
  if (!shop) notFound();
  await supabase.rpc("mark_support_read", { p_shop: shop.id });
  const { data } = await supabase.from("support_messages").select("id, body, from_admin, created_at").eq("shop_id", shop.id).order("created_at").limit(500);
  return (
    <AdminShell active="support">
      <div className="grid max-w-2xl gap-4">
        <Link href="/admin/support" className="text-base font-medium text-brand underline">← ข้อความทั้งหมด</Link>
        <h1 className="text-xl font-bold">{shop.name}</h1>
        <p className="text-base text-zinc-600"><Link href={`/admin/shops/${shop.id}`} className="underline">ดูข้อมูลร้าน</Link> · /{shop.slug}</p>
        <SupportThread messages={(data ?? []) as SupportMessage[]} mine="admin" timeZone={shop.timezone} empty="ยังไม่มีข้อความ ทักร้านได้เลย" send={sendAdminSupportMessage.bind(null, shop.id)} />
      </div>
    </AdminShell>
  );
}

export const instant = false;
