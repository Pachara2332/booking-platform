import { getShopAccess } from "@/lib/auth";
import { OwnerOnly } from "../owner-only";
import { SlipProviderForm } from "./form";
import { canManageShop } from "@/lib/shop-access";

export default async function SlipProviderPage(props: PageProps<"/dashboard/[slug]/slip-provider">) {
  const { slug } = await props.params;
  const { shop, role, supabase } = await getShopAccess(slug);
  if (!canManageShop(role)) return <OwnerOnly />;
  const { data } = await supabase.from("shops")
    .select("slip_bank_number, slip_token_secret_id")
    .eq("id", shop.id)
    .single<{ slip_bank_number: string | null; slip_token_secret_id: string | null }>();
  return <SlipProviderForm slug={slug} bankNumber={data?.slip_bank_number ?? null} hasToken={Boolean(data?.slip_token_secret_id)} />;
}

export const instant = false;
