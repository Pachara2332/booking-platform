"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getShopAccess } from "@/lib/auth";
import { canManageShop } from "@/lib/shop-access";
import { dbErrorMessage, type ActionState } from "@/lib/action";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { fieldErrors } from "@/lib/validation";
import { setMessengerProfile, subscribePage, verifyPageToken } from "@/lib/messenger/graph";
import { messengerProfile } from "@/lib/messenger/menu";
import { deliverQueuedMessengerReply, messengerCredentials } from "@/lib/messenger/outbox";

const optional = (check: (value: string) => boolean, message: string) =>
  z.string().trim().transform((value) => value || null).refine((value) => value === null || check(value), message);

const schema = z.object({
  slug: z.string().min(1),
  pageId: z.string().trim().regex(/^\d{5,30}$/, "Page ID ต้องเป็นตัวเลข"),
  appSecret: optional((value) => /^[0-9a-f]{32}$/.test(value), "App secret ต้องเป็นตัวอักษร 0-9 a-f 32 ตัว"),
  token: optional((value) => value.length >= 20 && value.length <= 1024, "Page access token ไม่ถูกต้อง"),
});

const replySchema = z.object({
  slug: z.string().min(1),
  conversationId: z.string().uuid(),
  body: z.string().trim().min(1, "พิมพ์ข้อความก่อนส่ง").max(2000, "ข้อความยาวเกิน 2,000 ตัวอักษร"),
});

export async function updateMessengerChannel(_: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const access = await getShopAccess(parsed.data.slug);
  if (!canManageShop(access.role)) return { message: "ไม่มีสิทธิ์จัดการร้านนี้" };
  const stored = parsed.data.token && parsed.data.appSecret ? null : await messengerCredentials(access.shop.id).catch(() => null);
  const token = parsed.data.token ?? stored?.token;
  const appSecret = parsed.data.appSecret ?? stored?.appSecret;
  if (!token || !appSecret) return { message: "กรอก App secret และ Page access token ให้ครบ" };
  if (!await verifyPageToken(token, appSecret, parsed.data.pageId)) {
    return { message: "ตรวจสอบกับ Facebook ไม่ผ่าน กรุณาตรวจว่า token เป็นของเพจนี้และ App secret ตรงกับแอปที่สร้าง token" };
  }
  const { error } = await supabaseAdmin().rpc("configure_messenger_channel", {
    p_shop: access.shop.id,
    p_page_id: parsed.data.pageId,
    p_token: parsed.data.token,
    p_app_secret: parsed.data.appSecret,
  });
  if (error?.code === "23505") return { message: "เพจนี้เชื่อมกับร้านอื่นแล้ว กรุณาใช้เพจของร้านนี้" };
  if (error?.code === "22023") return { message: "เปลี่ยนเพจต้องกรอก App secret และ Page access token ใหม่ทั้งคู่" };
  if (error) return { message: dbErrorMessage(error) };
  revalidatePath(`/dashboard/${access.shop.slug}/messenger`);
  return { ok: true, message: "บันทึกการเชื่อมเพจแล้ว" };
}

export async function publishMessengerMenu(_: ActionState, formData: FormData): Promise<ActionState> {
  const slug = z.string().min(1).max(80).safeParse(formData.get("slug"));
  if (!slug.success) return { message: "ข้อมูลร้านไม่ถูกต้อง" };
  const access = await getShopAccess(slug.data);
  if (!canManageShop(access.role)) return { message: "เฉพาะเจ้าของร้านหรือผู้ดูแลระบบเท่านั้นที่เผยแพร่เมนูได้" };
  const base = process.env.APP_BASE_URL;
  if (!base) return { message: "ยังไม่ได้ตั้งค่า APP_BASE_URL สำหรับระบบนี้" };
  const { data: shop } = await access.supabase.from("shops").select("messenger_page_id").eq("id", access.shop.id).maybeSingle<{ messenger_page_id: string | null }>();
  if (!shop?.messenger_page_id) return { message: "เชื่อมเพจก่อนเผยแพร่เมนู" };
  try {
    const profile = messengerProfile(access.shop.type, new URL(`/s/${encodeURIComponent(access.shop.slug)}`, base).toString());
    const { token, appSecret } = await messengerCredentials(access.shop.id);
    await subscribePage(token, appSecret, shop.messenger_page_id);
    await setMessengerProfile(token, appSecret, profile);
  } catch (error) {
    return { message: error instanceof Error && error.message.startsWith("Messenger") ? `เผยแพร่ไม่สำเร็จ: ${error.message}` : "เผยแพร่ไม่สำเร็จ กรุณาลองใหม่" };
  }
  return { ok: true, message: "เผยแพร่เมนูแล้ว Messenger อาจใช้เวลาถึง 24 ชั่วโมงกว่าลูกค้าจะเห็นเมนูใหม่" };
}

export async function sendMessengerReply(_: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = replySchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const access = await getShopAccess(parsed.data.slug);
  if (access.role === "kitchen") return { message: "ไม่มีสิทธิ์ตอบแชท Messenger" };
  const { data: conversation } = await access.supabase.from("messenger_conversations").select("id").eq("id", parsed.data.conversationId).eq("shop_id", access.shop.id).maybeSingle();
  if (!conversation) return { message: "ไม่พบแชทของร้านนี้" };
  const { data: messageId, error } = await access.supabase.rpc("queue_messenger_reply", {
    p_conversation: parsed.data.conversationId,
    p_body: parsed.data.body,
  });
  if (error?.code === "P0002") return { message: "เกิน 24 ชั่วโมงหลังลูกค้าทักล่าสุด ตอบผ่าน Messenger ไม่ได้แล้ว" };
  if (error) return { message: dbErrorMessage(error) };
  let outcome: string | null = null;
  if (typeof messageId === "string") {
    try { outcome = await deliverQueuedMessengerReply(access.shop.id, messageId); } catch { outcome = null; }
  }
  revalidatePath(`/dashboard/${access.shop.slug}/inbox`);
  if (outcome === "sent") return { ok: true, message: "ส่งข้อความแล้ว" };
  if (outcome === "failed") return { message: "ส่งข้อความไม่สำเร็จ กรุณาตรวจสอบสถานะข้อความ" };
  return { ok: true, message: "ส่งข้อความเข้าคิวแล้ว ระบบจะลองส่งอีกครั้ง" };
}

export async function markMessengerConversationRead(formData: FormData) {
  const slug = z.string().min(1).safeParse(formData.get("slug"));
  const conversationId = z.string().uuid().safeParse(formData.get("conversationId"));
  const lastMessageAt = z.string().datetime({ offset: true }).safeParse(formData.get("lastMessageAt"));
  if (!slug.success || !conversationId.success || !lastMessageAt.success) return;
  const access = await getShopAccess(slug.data);
  if (access.role === "kitchen") return;
  const { data: conversation } = await access.supabase.from("messenger_conversations").select("id").eq("id", conversationId.data).eq("shop_id", access.shop.id).maybeSingle();
  if (!conversation) return;
  await access.supabase.rpc("mark_messenger_conversation_read_if_current", { p_conversation: conversationId.data, p_last_message_at: lastMessageAt.data });
  revalidatePath(`/dashboard/${access.shop.slug}/inbox`);
}
