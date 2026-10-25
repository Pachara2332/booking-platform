import { notFound } from "next/navigation";
import { getShopAccess } from "@/lib/auth";
import { StaffForm } from "../forms";
import { OwnerOnly } from "../owner-only";
import { StaffHoursForm } from "./staff-hours-form";
import { canManageShop } from "@/lib/shop-access";

export default async function StaffPage(props: PageProps<"/dashboard/[slug]/staff">) {
  const { slug } = await props.params;
  const { supabase, shop, role } = await getShopAccess(slug);
  if (shop.type === "food") notFound();
  if (!canManageShop(role)) return <OwnerOnly />;
  const [{ data }, { data: hours }, { data: shopHours }] = await Promise.all([
    supabase.from("staff").select("id, name, title, active, weekly_hours_enabled").eq("shop_id", shop.id).order("sort").order("name"),
    supabase.from("staff_weekly_hours").select("staff_id, weekday, opens, closes").eq("shop_id", shop.id),
    supabase.from("opening_hours").select("weekday, opens, closes").eq("shop_id", shop.id),
  ]);
  return (
    <div className="grid gap-4">
      {(data ?? []).map((s) => (
        <div key={s.id} className="grid gap-3">
          <StaffForm slug={slug} staff={s} />
          <details className="rounded-xl border border-zinc-200 bg-white shadow-sm">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl p-4 font-medium marker:hidden [&::-webkit-details-marker]:hidden">
              <span>ตารางเวร</span>
              <span className="text-right text-sm font-normal text-zinc-500">{s.weekly_hours_enabled ? "ใช้เวรรายสัปดาห์" : "ใช้เวลาเปิดร้าน"}</span>
            </summary>
            <div className="border-t border-zinc-100 p-3">
              <StaffHoursForm slug={slug} staff={s} hours={(hours ?? []).filter((h) => h.staff_id === s.id)} shopHours={shopHours ?? []} />
            </div>
          </details>
        </div>
      ))}
      <h2 className="mt-2 text-lg font-semibold">เพิ่มช่าง</h2>
      <StaffForm slug={slug} />
    </div>
  );
}

export const instant = false;
