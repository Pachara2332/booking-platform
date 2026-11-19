"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getShopAccess } from "@/lib/auth";
import { canManageShop } from "@/lib/shop-access";
import { dbErrorMessage, type ActionState } from "@/lib/action";
import { verifyLineChannelToken } from "@/lib/line/channel-token";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { fieldErrors } from "@/lib/validation";
import { deliverQueuedLineReply } from "@/lib/line/outbox";

const schema = z.object({
  slug: z.string().min(1),
  channelId: z.string().trim().regex(/^\d{8,20}$/, "LINE Messaging channel ID ไม่ถูกต้อง"),
  token: z.string().trim().transform((value) => value || null).refine((value) => value === null || (value.length >= 20 && value.length <= 1024), "Channel access token ไม่ถูกต้อง"),
  channelSecret: z.string().trim().transform((value) => value || null).refine((value) => value === null || (value.length >= 10 && value.length <= 256), "Channel secret ไม่ถูกต้อง"),
  notifyUserId: z.string().trim().transform((value) => value || null).refine((value) => value === null || /^U[0-9a-f]{32}$/.test(value), "LINE user ID ไม่ถูกต้อง"),
});

const replySchema = z.object({
  slug: z.string().min(1),
  conversationId: z.string().uuid(),
  body: z.string().trim().min(1, "พิมพ์ข้อความก่อนส่ง").max(5000, "ข้อความยาวเกิน 5,000 ตัวอักษร"),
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
    p_channel_secret: parsed.data.channelSecret,
    p_notify_user_id: parsed.data.notifyUserId,
  });
  if (error?.code === "23505") return { message: "LINE OA นี้เชื่อมกับร้านอื่นแล้ว กรุณาใช้ OA ของร้านนี้" };
  if (error) return { message: dbErrorMessage(error) };
  revalidatePath(`/dashboard/${access.shop.slug}/line`);
  return { ok: true, message: "บันทึกช่องทาง LINE แล้ว" };
}

export async function sendLineReply(_: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = replySchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const access = await getShopAccess(parsed.data.slug);
  if (access.role === "kitchen") return { message: "ไม่มีสิทธิ์ตอบแชท LINE" };
  const { data: conversation } = await access.supabase.from("line_conversations").select("id").eq("id", parsed.data.conversationId).eq("shop_id", access.shop.id).maybeSingle();
  if (!conversation) return { message: "ไม่พบแชทของร้านนี้" };
  const { data: messageId, error } = await access.supabase.rpc("queue_line_reply", {
    p_conversation: parsed.data.conversationId,
    p_body: parsed.data.body,
  });
  if (error) return { message: dbErrorMessage(error) };
  let outcome: string | null = null;
  if (typeof messageId === "string") {
    try { outcome = await deliverQueuedLineReply(access.shop.id, messageId); } catch { outcome = null; }
  }
  revalidatePath(`/dashboard/${access.shop.slug}/inbox`);
  if (outcome === "sent") return { ok: true, message: "ส่งข้อความแล้ว" };
  if (outcome === "failed") return { message: "ส่งข้อความไม่สำเร็จ กรุณาตรวจสอบสถานะข้อความ" };
  return { ok: true, message: "ส่งข้อความเข้าคิวแล้ว ระบบจะลองส่งอีกครั้ง" };
}

export async function markLineConversationRead(formData: FormData) {
  const slug = z.string().min(1).safeParse(formData.get("slug"));
  const conversationId = z.string().uuid().safeParse(formData.get("conversationId"));
  const lastMessageAt = z.string().datetime({ offset: true }).safeParse(formData.get("lastMessageAt"));
  if (!slug.success || !conversationId.success || !lastMessageAt.success) return;
  const access = await getShopAccess(slug.data);
  if (access.role === "kitchen") return;
  const { data: conversation } = await access.supabase.from("line_conversations").select("id").eq("id", conversationId.data).eq("shop_id", access.shop.id).maybeSingle();
  if (!conversation) return;
  await access.supabase.rpc("mark_line_conversation_read_if_current", { p_conversation: conversationId.data, p_last_message_at: lastMessageAt.data });
  revalidatePath(`/dashboard/${access.shop.slug}/inbox`);
}
