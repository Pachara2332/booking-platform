import { notFound } from "next/navigation";
import { getShopAccess } from "@/lib/auth";
import { MenuForm } from "../forms";
import { OwnerOnly } from "../owner-only";
import { canManageShop } from "@/lib/shop-access";

export default async function MenuPage(props: PageProps<"/dashboard/[slug]/menu">) {
  const { slug } = await props.params;
  const { supabase, shop, role } = await getShopAccess(slug);
  if (shop.type !== "food") notFound();
  if (!canManageShop(role)) return <OwnerOnly />;
  const { data } = await supabase.from("menu_items").select("id, name, description, price_satang, active, sold_out").eq("shop_id", shop.id).order("sort").order("name");
  return (
    <div className="grid gap-4">
      {(data ?? []).map((m) => (
        <MenuForm key={m.id} slug={slug} item={m} />
      ))}
      <h2 className="mt-2 text-lg font-semibold">เพิ่มเมนู</h2>
      <MenuForm slug={slug} />
    </div>
  );
}

export const instant = false;
