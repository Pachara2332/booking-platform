"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getShopAccess } from "@/lib/auth";
import { canManageShop } from "@/lib/shop-access";
import { dbErrorMessage, type ActionState } from "@/lib/action";
import { fieldErrors } from "@/lib/validation";

const cardSchema = z.object({
  enabled: z.preprocess((v) => v === "on", z.boolean()),
  stampsRequired: z.coerce.number({ message: "ต้องเป็นตัวเลข" }).int("ต้องเป็นจำนวนเต็ม").min(2, "ต่ำสุด 2").max(20, "สูงสุด 20"),
  reward: z.string().trim().min(1, "กรุณากรอก").max(100, "ยาวไม่เกิน 100 ตัวอักษร"),
});

export async function saveLoyaltyCard(_: ActionState, formData: FormData): Promise<ActionState> {
  const access = await getShopAccess(String(formData.get("slug") ?? ""));
  if (!canManageShop(access.role)) return { message: "ไม่มีสิทธิ์จัดการร้านนี้" };
  const parsed = cardSchema.safeParse({ enabled: formData.get("enabled"), stampsRequired: formData.get("stampsRequired"), reward: formData.get("reward") ?? "" });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { error } = await access.supabase.from("loyalty_cards").upsert({
    shop_id: access.shop.id,
    enabled: parsed.data.enabled,
    stamps_required: parsed.data.stampsRequired,
    reward: parsed.data.reward,
  });
  if (error) return { message: dbErrorMessage(error) };
  revalidatePath(`/dashboard/${access.shop.slug}/loyalty`);
  return { ok: true, message: "บันทึกแล้ว" };
}

export async function redeemLoyaltyReward(slug: string, customerId: string): Promise<{ ok: boolean; message: string }> {
  const access = await getShopAccess(slug);
  if (access.role === "kitchen" || !z.string().uuid().safeParse(customerId).success) return { ok: false, message: "ไม่มีสิทธิ์ทำรายการนี้" };
  const { error } = await access.supabase.rpc("redeem_loyalty_reward", { p_shop: access.shop.id, p_customer: customerId });
  if (error) {
    return { ok: false, message: error.code === "P0040" ? "แสตมป์ยังไม่ครบ หรือเพิ่งแลกไปแล้ว" : error.code === "P0002" ? "ไม่พบลูกค้า" : dbErrorMessage(error) };
  }
  revalidatePath(`/dashboard/${slug}/loyalty`);
  return { ok: true, message: "แลกรางวัลแล้ว" };
}
