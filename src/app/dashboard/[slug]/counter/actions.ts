"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getShopAccess } from "@/lib/auth";
import { dbErrorMessage } from "@/lib/action";
import { promptPayQrSvg } from "@/lib/promptpay";
import { ITEM_NOTE_MAX } from "@/lib/validation";

export type CounterResult<T> = { ok: true; data: T } | { ok: false; message: string };

const satang = z.number().int().positive().max(2_147_483_647);
const itemsSchema = z
  .array(
    z.object({
      menuItemId: z.string().uuid(),
      qty: z.number().int().min(1).max(50),
      choiceIds: z.array(z.string().uuid()).max(60).default([]),
      note: z.string().trim().max(ITEM_NOTE_MAX).default(""),
    }),
  )
  .min(1)
  .max(50);
const paymentSchema = z.object({
  orderId: z.string().uuid(),
  method: z.enum(["cash", "promptpay"]),
  amountSatang: satang,
  receivedSatang: satang.nullable(),
});

async function seller(slug: string) {
  const access = await getShopAccess(slug);
  return access.shop.type === "food" && access.role !== "kitchen" ? access : null;
}

function counterError(error: { code?: string }) {
  switch (error.code) {
    case "P0004":
      return "บางเมนูหรือตัวเลือกเพิ่งหมดหรือเปลี่ยนไป ลองเลือกใหม่อีกครั้ง";
    case "P0026":
      return "ยอดที่รับเกินยอดค้างชำระ";
    case "P0007":
      return "ออเดอร์นี้ชำระครบหรือยกเลิกไปแล้ว";
    case "23514":
      return "เงินที่รับมาน้อยกว่ายอดที่ต้องชำระ";
    default:
      return dbErrorMessage(error);
  }
}

function refresh(slug: string) {
  revalidatePath(`/dashboard/${slug}/counter`);
  revalidatePath(`/dashboard/${slug}/kitchen`);
}

export async function createCounterOrder(slug: string, input: unknown): Promise<CounterResult<{ id: string; queueNo: number; totalSatang: number; paid: boolean }>> {
  const access = await seller(slug);
  if (!access) return { ok: false, message: "ไม่มีสิทธิ์" };
  const parsed = itemsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "เลือกเมนูอย่างน้อย 1 รายการ" };
  const { data, error } = await access.supabase
    .rpc("create_counter_order", { p_shop: access.shop.id, p_items: parsed.data.map((i) => ({ menu_item_id: i.menuItemId, qty: i.qty, choice_ids: i.choiceIds, note: i.note })) })
    .single<{ id: string; queue_no: number; total_satang: number; status: string }>();
  if (error || !data) return { ok: false, message: error ? counterError(error) : dbErrorMessage(null) };
  refresh(slug);
  return { ok: true, data: { id: data.id, queueNo: data.queue_no, totalSatang: data.total_satang, paid: data.status !== "pending_payment" } };
}

export async function recordCounterPayment(slug: string, input: unknown): Promise<CounterResult<{ paid: boolean }>> {
  const access = await seller(slug);
  if (!access) return { ok: false, message: "ไม่มีสิทธิ์" };
  const parsed = paymentSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "ยอดเงินไม่ถูกต้อง" };
  const { orderId, method, amountSatang, receivedSatang } = parsed.data;
  const { data, error } = await access.supabase
    .rpc("record_counter_payment", { p_order: orderId, p_method: method, p_amount: amountSatang, p_received: method === "cash" ? receivedSatang : null })
    .single<{ status: string }>();
  if (error || !data) return { ok: false, message: error ? counterError(error) : dbErrorMessage(null) };
  refresh(slug);
  return { ok: true, data: { paid: data.status !== "pending_payment" } };
}

export async function cancelCounterOrder(slug: string, orderId: string): Promise<CounterResult<null>> {
  const access = await seller(slug);
  if (!access) return { ok: false, message: "ไม่มีสิทธิ์" };
  if (!z.string().uuid().safeParse(orderId).success) return { ok: false, message: "ไม่พบออเดอร์" };
  const { error } = await access.supabase.rpc("cancel_counter_order", { p_order: orderId });
  if (error) return { ok: false, message: counterError(error) };
  refresh(slug);
  return { ok: true, data: null };
}

export async function counterPromptPayQr(slug: string, amountSatang: number): Promise<CounterResult<string>> {
  const access = await seller(slug);
  if (!access?.shop.promptpay_id) return { ok: false, message: "ร้านยังไม่ได้ตั้งค่าพร้อมเพย์" };
  if (!satang.safeParse(amountSatang).success) return { ok: false, message: "ยอดเงินไม่ถูกต้อง" };
  try {
    return { ok: true, data: await promptPayQrSvg(access.shop.promptpay_id, amountSatang) };
  } catch {
    return { ok: false, message: "สร้าง QR ไม่สำเร็จ ตรวจเลขพร้อมเพย์ในข้อมูลร้าน" };
  }
}
