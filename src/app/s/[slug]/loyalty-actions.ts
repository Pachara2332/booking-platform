"use server";

import { supabaseAdmin } from "@/lib/supabase/admin";
import { findCustomer } from "@/lib/customer";
import { getPublicShop } from "@/lib/shop-public";

export type LoyaltyCard = { stampsRequired: number; reward: string; stamps: number };

export async function myLoyaltyCard(slug: string): Promise<LoyaltyCard | null> {
  const shop = await getPublicShop(slug);
  if (!shop) return null;
  const customer = await findCustomer(shop.id);
  const { data, error } = await supabaseAdmin().rpc("customer_loyalty_card", { p_shop: shop.id, p_customer: customer?.id ?? null });
  const row = (data as { stamps_required: number; reward: string; stamps: number }[] | null)?.[0];
  if (error || !row) return null;
  return { stampsRequired: row.stamps_required, reward: row.reward, stamps: row.stamps };
}
