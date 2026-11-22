import { notFound } from "next/navigation";
import { getShopAccess } from "@/lib/auth";
import { StaffForm } from "../forms";
import { OwnerOnly } from "../owner-only";
import { StaffHoursForm } from "./staff-hours-form";
import { OwnerBarberProfile } from "./owner-barber-profile";
import { canManageShop, isAppointmentShop } from "@/lib/shop-access";
import Link from "next/link";
import { appointmentLabels } from "@/lib/format";

export default async function StaffPage(props: PageProps<"/dashboard/[slug]/staff">) {
  const { slug } = await props.params;
  const { supabase, shop, role } = await getShopAccess(slug);
  if (!isAppointmentShop(shop.type)) notFound();
  if (!canManageShop(role)) return <OwnerOnly />;
  const labels = appointmentLabels(shop.type);
  const [{ data }, { data: hours }, { data: shopHours }, { data: services }, { data: assignments }] = await Promise.all([
    supabase.from("staff").select("id, name, title, active, weekly_hours_enabled").eq("shop_id", shop.id).order("sort").order("name"),
    supabase.from("staff_weekly_hours").select("staff_id, weekday, opens, closes").eq("shop_id", shop.id),
    supabase.from("opening_hours").select("weekday, opens, closes").eq("shop_id", shop.id),
    supabase.from("services").select("id, name").eq("shop_id", shop.id).eq("active", true).order("sort").order("name"),
    supabase.from("staff_services").select("staff_id, service_id").eq("shop_id", shop.id),
  ]);
  const hasOwnerProfile = (data ?? []).some((staff) => staff.title === "เจ้าของร้าน · ช่าง");
  const ownerProfile = (data ?? []).find((staff) => staff.title === "เจ้าของร้าน · ช่าง");
  const ownerServiceIds = new Set((assignments ?? []).filter((assignment) => assignment.staff_id === ownerProfile?.id).map((assignment) => assignment.service_id));
  return (
    <div className="grid gap-4">
      {!hasOwnerProfile && (services?.length ? (
          <OwnerBarberProfile slug={slug} shopType={shop.type} services={services} />
      ) : (
        <section className="grid gap-2 rounded-2xl border-2 border-brand/20 bg-white p-5 shadow-sm">
          <h2 className="text-xl font-bold">เจ้าของรับงานเองด้วย?</h2>
          <p className="text-base text-zinc-600">เพิ่ม{labels.service}ก่อน แล้วจึงสร้างโปรไฟล์{labels.staff}ของคุณพร้อมเลือก{labels.service}ที่รับทำได้ในครั้งเดียว</p>
          <Link href={`/dashboard/${slug}/services`} className="min-h-12 w-fit rounded-xl bg-brand px-5 py-3 font-semibold text-white">ไปเพิ่ม{labels.service}</Link>
        </section>
      ))}
      {(data ?? []).map((s) => (
        <div key={s.id} className="grid gap-3">
          <StaffForm slug={slug} shopType={shop.type} staff={s} ownerProfile={s.title === "เจ้าของร้าน · ช่าง"} />
          {s.title === "เจ้าของร้าน · ช่าง" && services?.length ? (
            <OwnerBarberProfile slug={slug} shopType={shop.type} services={services} staffId={s.id} selectedServiceIds={[...ownerServiceIds]} />
          ) : null}
          <details className="rounded-xl border border-zinc-200 bg-white shadow-sm">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl p-4 font-medium marker:hidden [&::-webkit-details-marker]:hidden">
              <span>ตารางเวร</span>
              <span className="text-right text-sm font-normal text-zinc-500">{s.weekly_hours_enabled ? "ใช้เวรรายสัปดาห์" : "ใช้เวลาเปิดร้าน"}</span>
            </summary>
            <div className="border-t border-zinc-100 p-3">
              <StaffHoursForm slug={slug} shopType={shop.type} staff={s} hours={(hours ?? []).filter((h) => h.staff_id === s.id)} shopHours={shopHours ?? []} />
            </div>
          </details>
        </div>
      ))}
      <h2 className="mt-2 text-lg font-semibold">เพิ่ม{labels.staff}</h2>
      <StaffForm slug={slug} shopType={shop.type} />
    </div>
  );
}

export const instant = false;
