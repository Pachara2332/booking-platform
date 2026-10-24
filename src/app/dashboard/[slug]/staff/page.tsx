import { notFound } from "next/navigation";
import { getShopAccess } from "@/lib/auth";
import { StaffForm } from "../forms";
import { OwnerOnly } from "../owner-only";

export default async function StaffPage(props: PageProps<"/dashboard/[slug]/staff">) {
  const { slug } = await props.params;
  const { supabase, shop, role } = await getShopAccess(slug);
  if (shop.type === "food") notFound();
  if (role !== "owner") return <OwnerOnly />;
  const { data } = await supabase.from("staff").select("id, name, title, active").eq("shop_id", shop.id).order("sort").order("name");
  return (
    <div className="grid gap-4">
      {(data ?? []).map((s) => (
        <StaffForm key={s.id} slug={slug} staff={s} />
      ))}
      <h2 className="mt-2 text-lg font-semibold">เพิ่มช่าง</h2>
      <StaffForm slug={slug} />
    </div>
  );
}

export const instant = false;
