import { notFound } from "next/navigation";
import { getShopAccess } from "@/lib/auth";
import { ServiceForm } from "../forms";
import { OwnerOnly } from "../owner-only";
import { canManageShop } from "@/lib/shop-access";

export default async function ServicesPage(props: PageProps<"/dashboard/[slug]/services">) {
  const { slug } = await props.params;
  const { supabase, shop, role } = await getShopAccess(slug);
  if (shop.type === "food") notFound();
  if (!canManageShop(role)) return <OwnerOnly />;
  const [{ data: services }, { data: staff }, { data: links }] = await Promise.all([
    supabase.from("services").select("id, name, description, duration_min, price_satang, deposit_satang, active").eq("shop_id", shop.id).order("sort").order("name"),
    supabase.from("staff").select("id, name").eq("shop_id", shop.id).eq("active", true).order("sort"),
    supabase.from("staff_services").select("staff_id, service_id").eq("shop_id", shop.id),
  ]);
  return (
    <div className="grid gap-4">
      {(services ?? []).map((s) => (
        <ServiceForm
          key={s.id}
          slug={slug}
          allStaff={staff ?? []}
          service={{ ...s, staffIds: (links ?? []).filter((l) => l.service_id === s.id).map((l) => l.staff_id) }}
        />
      ))}
      <h2 className="mt-2 text-lg font-semibold">เพิ่มบริการ</h2>
      <ServiceForm slug={slug} allStaff={staff ?? []} />
    </div>
  );
}

export const instant = false;
