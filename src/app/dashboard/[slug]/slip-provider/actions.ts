"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getShopAccess } from "@/lib/auth";
import { canManageShop } from "@/lib/shop-access";
import { dbErrorMessage, type ActionState } from "@/lib/action";
import { verifyEasySlipSettings } from "@/lib/slip/easyslip";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { fieldErrors } from "@/lib/validation";

const schema = z.object({
  slug: z.string().min(1),
  bankNumber: z.string().trim().regex(/^[0-9]{8,15}$/, "เลขบัญชีธนาคารไม่ถูกต้อง"),
  token: z.string().trim().transform((value) => value || null).refine((value) => value === null || (value.length >= 20 && value.length <= 1024), "API key ไม่ถูกต้อง"),
});

export async function updateSlipProvider(_: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const access = await getShopAccess(parsed.data.slug);
  if (!canManageShop(access.role)) return { message: "ไม่มีสิทธิ์จัดการร้านนี้" };
  let token = parsed.data.token;
  if (!token) {
    const result = await supabaseAdmin().rpc("slip_provider_settings", { p_shop: access.shop.id });
    const settings = result.data as { token?: unknown } | null;
    if (result.error || typeof settings?.token !== "string") return { message: "กรุณาระบุ EasySlip API key" };
    token = settings.token;
  }
  if (!await verifyEasySlipSettings(token, parsed.data.bankNumber)) {
    return { message: "EasySlip API key ต้องเป็น branch ของร้านนี้และผูกบัญชีธนาคารที่ระบุเพียงบัญชีเดียว" };
  }
  const { error } = await supabaseAdmin().rpc("configure_slip_provider", {
    p_shop: access.shop.id,
    p_bank_number: parsed.data.bankNumber,
    p_token: parsed.data.token,
  });
  if (error) return { message: dbErrorMessage(error) };
  revalidatePath(`/dashboard/${access.shop.slug}/slip-provider`);
  return { ok: true, message: "บันทึกการตรวจสลิปแล้ว" };
}
