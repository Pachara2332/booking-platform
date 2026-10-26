import { getShopAccess } from "@/lib/auth";
import { getShopSetupReadiness } from "@/lib/shop-setup";
import { redirect } from "next/navigation";

export default async function ShopHome(props: PageProps<"/dashboard/[slug]">) {
  const { slug } = await props.params;
  const { supabase, shop, role } = await getShopAccess(slug);
  if (shop.type === "food") redirect(`/dashboard/${slug}/kitchen`);
  if (role === "owner") {
    const [{ data: hours }, { data: services }, { data: staff }, { data: assignments }] = await Promise.all([
      supabase.from("opening_hours").select("weekday").eq("shop_id", shop.id),
      supabase.from("services").select("id").eq("shop_id", shop.id).eq("active", true),
      supabase.from("staff").select("id").eq("shop_id", shop.id).eq("active", true),
      supabase.from("staff_services").select("service_id, staff_id").eq("shop_id", shop.id),
    ]);
    const readiness = getShopSetupReadiness({
      hasShopContact: Boolean(shop.address?.trim() || shop.phone?.trim()),
      openingDayCount: hours?.length ?? 0,
      activeServiceIds: (services ?? []).map((service) => service.id),
      activeStaffIds: (staff ?? []).map((member) => member.id),
      assignments: (assignments ?? []).map((assignment) => ({ serviceId: assignment.service_id, staffId: assignment.staff_id })),
    });
    if (!readiness.ready) redirect(`/dashboard/${slug}/setup`);
  }
  redirect(`/dashboard/${slug}/${role === "kitchen" ? "settings" : "bookings"}`);
}

export const instant = false;
