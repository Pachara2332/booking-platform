import { notFound } from "next/navigation";
import { getShopAccess } from "@/lib/auth";
import { ItemPhotoForm, MenuForm } from "../forms";
import { OwnerOnly } from "../owner-only";
import { MenuOptions } from "./options";
import { canManageShop } from "@/lib/shop-access";

export default async function MenuPage(props: PageProps<"/dashboard/[slug]/menu">) {
  const { slug } = await props.params;
  const { supabase, shop, role } = await getShopAccess(slug);
  if (shop.type !== "food") notFound();
  if (!canManageShop(role)) return <OwnerOnly />;
  const { data } = await supabase
    .from("menu_items")
    .select("id, name, description, price_satang, active, sold_out, photo_path, menu_option_groups(id, name, min_select, max_select, menu_option_choices(id, name, price_delta_satang, sold_out))")
    .eq("shop_id", shop.id)
    .order("sort")
    .order("name")
    .order("sort", { referencedTable: "menu_option_groups" })
    .order("created_at", { referencedTable: "menu_option_groups" })
    .order("sort", { referencedTable: "menu_option_groups.menu_option_choices" })
    .order("created_at", { referencedTable: "menu_option_groups.menu_option_choices" });
  return (
    <div className="grid gap-4">
      {(data ?? []).map((m) => (
        <div key={m.id} className="grid gap-3">
          <MenuForm slug={slug} item={m} />
          <ItemPhotoForm slug={slug} kind="menu" id={m.id} photoUrl={m.photo_path ? supabase.storage.from("item-photos").getPublicUrl(m.photo_path).data.publicUrl : null} />
          <MenuOptions slug={slug} itemId={m.id} groups={(m.menu_option_groups ?? []).map(({ menu_option_choices, ...g }) => ({ ...g, choices: menu_option_choices ?? [] }))} />
        </div>
      ))}
      <h2 className="mt-2 text-lg font-semibold">เพิ่มเมนู</h2>
      <MenuForm slug={slug} />
    </div>
  );
}

export const instant = false;
