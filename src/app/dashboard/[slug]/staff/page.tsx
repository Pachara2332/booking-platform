import { notFound } from "next/navigation";
import { getShopAccess } from "@/lib/auth";
import { StaffForm } from "../forms";
import { OwnerOnly } from "../owner-only";
import { StaffHoursForm } from "./staff-hours-form";

export default async function StaffPage(props: PageProps<"/dashboard/[slug]/staff">) {
  const { slug } = await props.params;
  const { supabase, shop, role } = await getShopAccess(slug);
  if (shop.type === "food") notFound();
  if (role !== "owner") return <OwnerOnly />;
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
          <StaffHoursForm slug={slug} staff={s} hours={(hours ?? []).filter((h) => h.staff_id === s.id)} shopHours={shopHours ?? []} />
        </div>
      ))}
      <h2 className="mt-2 text-lg font-semibold">เพิ่มช่าง</h2>
      <StaffForm slug={slug} />
    </div>
  );
}

export const instant = false;
