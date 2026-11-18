import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin, type ShopType } from "@/lib/auth";
import { AdminShell } from "@/components/admin-header";
import { Icon } from "@/components/icons";
import { BRAND } from "@/lib/format";
import { ShopThemeForm } from "./theme-form";
import { ShopIdentityForm } from "./identity-form";

const TYPE_LABEL: Record<ShopType, string> = { salon: "ร้านเสริมสวย", barber: "บาร์เบอร์", food: "ร้านอาหาร", event: "จองโต๊ะ/อีเวนต์" };

export default async function AdminShopPage(props: PageProps<"/admin/shops/[id]">) {
  const { supabase } = await requireAdmin();
  const { id } = await props.params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) notFound();
  const { data: shop } = await supabase
    .from("shops")
    .select("id, slug, name, type, active, theme")
    .eq("id", id)
    .maybeSingle<{ id: string; slug: string; name: string; type: ShopType; active: boolean; theme: { brand?: string } | null }>();
  if (!shop) notFound();
  const custom = shop.theme?.brand ?? null;

  return (
    <AdminShell active="shops">
      <div className="grid gap-6">
        <Link href="/admin" className="inline-flex min-h-11 w-fit items-center text-base font-medium text-zinc-700 underline">← ร้านทั้งหมด</Link>
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-bold text-zinc-900">{shop.name}</h1>
            <p className="mt-0.5 text-sm text-zinc-500">/s/{shop.slug} · {TYPE_LABEL[shop.type]} · {shop.active ? "เปิดใช้งาน" : "ปิดใช้งาน"}</p>
          </div>
          <a href={`/s/${shop.slug}`} target="_blank" rel="noreferrer" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-zinc-300 px-4 font-medium text-zinc-800 transition hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"><Icon name="external" className="size-4" />ดูหน้าลูกค้า</a>
        </header>
        <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          <h2 className="mb-1 text-lg font-semibold">ลิงก์และสถานะร้าน</h2>
          <p className="mb-4 text-sm text-zinc-500">เฉพาะผู้ดูแลระบบเท่านั้นที่เปลี่ยนได้</p>
          <ShopIdentityForm shopId={shop.id} slug={shop.slug} active={shop.active} />
        </section>
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="min-w-0">
            <h2 className="mb-1 text-lg font-semibold">ข้อมูลร้าน</h2>
            <p className="text-sm text-zinc-500">ชื่อร้าน โลโก้ ภาพปก ที่อยู่ เบอร์โทร QR รับเงิน และกติกาการจอง</p>
          </div>
          <Link href={`/dashboard/${shop.slug}/settings`} className="inline-flex min-h-12 items-center justify-center rounded-xl border border-zinc-300 px-4 font-medium text-zinc-800 transition hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2">แก้ข้อมูลร้าน</Link>
        </section>
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="min-w-0">
            <h2 className="mb-1 text-lg font-semibold">ทีมงานและรหัสผ่าน</h2>
            <p className="text-sm text-zinc-500">เจ้าของร้านลืมรหัสผ่าน รีเซ็ตให้ได้ที่หน้าทีมงาน ระบบสร้างรหัสชั่วคราวและบังคับตั้งใหม่ตอนเข้าครั้งแรก</p>
          </div>
          <Link href={`/dashboard/${shop.slug}/team`} className="inline-flex min-h-12 items-center justify-center rounded-xl border border-zinc-300 px-4 font-medium text-zinc-800 transition hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2">ทีมงาน</Link>
        </section>
        <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          <h2 className="mb-1 text-lg font-semibold">สีแบรนด์หน้าลูกค้า</h2>
          <p className="mb-4 text-sm text-zinc-500">{custom ? `ตอนนี้ใช้สีที่กำหนดเอง ${custom}` : `ตอนนี้ใช้สีเริ่มต้นของ${TYPE_LABEL[shop.type]} ${BRAND[shop.type]}`}</p>
          <ShopThemeForm shopId={shop.id} current={custom} fallback={BRAND[shop.type]} />
        </section>
      </div>
    </AdminShell>
  );
}

export const instant = false;
