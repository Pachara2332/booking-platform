import { notFound } from "next/navigation";
import { getShopAccess } from "@/lib/auth";
import { ServiceForm } from "../forms";
import { OwnerOnly } from "../owner-only";
import { canManageShop, isAppointmentShop } from "@/lib/shop-access";
import { ServiceItem } from "./service-item";
import { OwnerBarberProfile } from "../staff/owner-barber-profile";
import { appointmentLabels } from "@/lib/format";

export default async function ServicesPage(props: PageProps<"/dashboard/[slug]/services">) {
  const { slug } = await props.params;
  const { supabase, shop, role } = await getShopAccess(slug);
  if (!isAppointmentShop(shop.type)) notFound();
  if (!canManageShop(role)) return <OwnerOnly />;
  const labels = appointmentLabels(shop.type);
  const [{ data: services }, { data: staff }, { data: links }, { data: referenceFlags }, { data: ownerProfile }] = await Promise.all([
    supabase.from("services").select("id, name, category, description, duration_min, price_satang, deposit_satang, active, photo_path").eq("shop_id", shop.id).order("sort").order("name"),
    supabase.from("staff").select("id, name").eq("shop_id", shop.id).eq("active", true).order("sort"),
    supabase.from("staff_services").select("staff_id, service_id").eq("shop_id", shop.id),
    supabase.from("services").select("id, accepts_reference_photo").eq("shop_id", shop.id),
    supabase.from("staff").select("id, title").eq("shop_id", shop.id).eq("title", "เจ้าของร้าน · ช่าง").maybeSingle(),
  ]);
  const referenceFlagsByService = new Map(((referenceFlags ?? []) as { id: string; accepts_reference_photo: boolean }[]).map((service) => [service.id, service.accepts_reference_photo]));
  const activeServices = (services ?? []).filter((service) => service.active).map(({ id, name }) => ({ id, name }));
  const ownerServiceIds = (links ?? []).filter((link) => link.staff_id === ownerProfile?.id).map((link) => link.service_id);
  return <div className="grid gap-4">
    <header className="grid gap-2">
      <h1 className="text-2xl font-bold">{labels.service}</h1>
      <p className="text-base text-zinc-600">จัดการรายการและราคาที่ลูกค้าเลือกจองได้เอง</p>
    </header>
    {activeServices.length ? (
      <OwnerBarberProfile slug={slug} shopType={shop.type} services={activeServices} staffId={ownerProfile?.id} selectedServiceIds={ownerServiceIds} />
    ) : (
      <section className="grid gap-2 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm sm:p-5">
        <h2 className="text-lg font-bold">เจ้าของร้านรับงานเอง</h2>
        <p className="text-base text-zinc-600">เปิด{labels.service}ที่รับจองอย่างน้อยหนึ่งรายการก่อน แล้วจึงสร้างโปรไฟล์{labels.staff}และเลือก{labels.service}ที่คุณรับทำได้</p>
      </section>
    )}
    <details className="group rounded-2xl border-2 border-brand/20 bg-white shadow-sm">
      <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 sm:px-5">
        <span><span className="block text-lg font-bold">เพิ่ม{labels.service}ใหม่</span><span className="block text-base text-zinc-600">เริ่มรับจอง{labels.service}ใหม่ได้ทันที</span></span>
        <span aria-hidden="true" className="rounded-lg bg-brand px-4 py-2 text-base font-semibold text-white group-open:hidden">เพิ่ม</span>
        <span aria-hidden="true" className="hidden rounded-lg bg-zinc-100 px-4 py-2 text-base font-semibold text-zinc-700 group-open:block">ปิด</span>
      </summary>
      <div className="border-t border-zinc-100 p-3 sm:p-5">
        <ServiceForm slug={slug} shopType={shop.type} allStaff={staff ?? []} />
      </div>
    </details>
    <section className="grid gap-3">
      <h2 className="text-xl font-bold">{labels.service}ที่ตั้งไว้ <span className="text-base font-medium text-zinc-500">({(services ?? []).length})</span></h2>
      <p className="text-base text-zinc-600">เปิดรายการเพื่อแก้ไขหรือปิดรับจอง บริการที่มีนัดเก่าจะเก็บไว้ในประวัติและลบถาวรไม่ได้</p>
      {(services ?? []).map((s) => {
        const staffIds = (links ?? []).filter((link) => link.service_id === s.id).map((link) => link.staff_id);
        const staffNames = (staff ?? []).filter((member) => staffIds.includes(member.id)).map((member) => member.name);
        return <ServiceItem key={s.id} slug={slug} shopType={shop.type} allStaff={staff ?? []} service={{ ...s, photoUrl: s.photo_path ? supabase.storage.from("item-photos").getPublicUrl(s.photo_path).data.publicUrl : null, accepts_reference_photo: referenceFlagsByService.get(s.id) ?? false, staffIds, staffNames }} />;
      })}
      {!services?.length && <p className="rounded-2xl border border-dashed border-zinc-300 bg-white p-5 text-base text-zinc-600">ยังไม่มีบริการ เพิ่มรายการแรกได้จากปุ่มด้านบน</p>}
    </section>
  </div>;
}

export const instant = false;
