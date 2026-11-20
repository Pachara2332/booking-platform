import { notFound } from "next/navigation";
import { getShopAccess } from "@/lib/auth";
import { ItemPhotoForm, MenuForm } from "../forms";
import { OwnerOnly } from "../owner-only";
import { canManageShop } from "@/lib/shop-access";

export default async function MenuPage(props: PageProps<"/dashboard/[slug]/menu">) {
  const { slug } = await props.params;
  const { supabase, shop, role } = await getShopAccess(slug);
  if (shop.type !== "food") notFound();
  if (!canManageShop(role)) return <OwnerOnly />;
  const { data } = await supabase.from("menu_items").select("id, name, description, price_satang, active, sold_out, photo_path").eq("shop_id", shop.id).order("sort").order("name");
  return (
    <div className="grid gap-4">
      {(data ?? []).map((m) => (
        <div key={m.id} className="grid gap-3">
          <MenuForm slug={slug} item={m} />
          <ItemPhotoForm slug={slug} kind="menu" id={m.id} photoUrl={m.photo_path ? supabase.storage.from("item-photos").getPublicUrl(m.photo_path).data.publicUrl : null} />
        </div>
      ))}
      <h2 className="mt-2 text-lg font-semibold">เพิ่มเมนู</h2>
      <MenuForm slug={slug} />
    </div>
  );
}

export const instant = false;
