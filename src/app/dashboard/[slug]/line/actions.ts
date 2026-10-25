"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getShopAccess } from "@/lib/auth";
import { canManageShop } from "@/lib/shop-access";
import { dbErrorMessage, type ActionState } from "@/lib/action";
import { verifyLineChannelToken } from "@/lib/line/channel-token";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { fieldErrors } from "@/lib/validation";

const schema = z.object({
  slug: z.string().min(1),
  channelId: z.string().trim().regex(/^\d{8,20}$/, "LINE Messaging channel ID ไม่ถูกต้อง"),
  token: z.string().trim().transform((value) => value || null).refine((value) => value === null || (value.length >= 20 && value.length <= 1024), "Channel access token ไม่ถูกต้อง"),
  notifyUserId: z.string().trim().transform((value) => value || null).refine((value) => value === null || /^U[0-9a-f]{32}$/.test(value), "LINE user ID ไม่ถูกต้อง"),
});

export async function updateLineChannel(_: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const access = await getShopAccess(parsed.data.slug);
  if (!canManageShop(access.role)) return { message: "ไม่มีสิทธิ์จัดการร้านนี้" };
  if (parsed.data.token && !await verifyLineChannelToken(parsed.data.token, parsed.data.channelId)) {
    return { message: "ตรวจสอบ Channel access token กับ LINE ไม่ผ่าน กรุณาตรวจสอบ token และ channel ID" };
  }
  const { error } = await supabaseAdmin().rpc("configure_line_channel", {
    p_shop: access.shop.id,
    p_channel_id: parsed.data.channelId,
    p_token: parsed.data.token,
    p_notify_user_id: parsed.data.notifyUserId,
  });
  if (error) return { message: dbErrorMessage(error) };
  revalidatePath(`/dashboard/${access.shop.slug}/line`);
  return { ok: true, message: "บันทึกช่องทาง LINE แล้ว" };
}
