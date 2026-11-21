"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getShopAccess } from "@/lib/auth";
import { canManageShop, isAppointmentShop } from "@/lib/shop-access";
import { dbErrorMessage, type ActionState } from "@/lib/action";
import { fieldErrors, prepaidProductSchema } from "@/lib/validation";

type Result = { ok: boolean; message: string };
const uuid = z.string().uuid();

function refresh(slug: string) {
  revalidatePath(`/dashboard/${slug}/prepaid`);
  revalidatePath(`/dashboard/${slug}/bookings`);
  revalidatePath(`/s/${slug}/me`);
}

export async function saveProduct(_: ActionState, formData: FormData): Promise<ActionState> {
  const access = await getShopAccess(String(formData.get("slug") ?? ""));
  if (!canManageShop(access.role) || !isAppointmentShop(access.shop.type)) return { message: "ไม่มีสิทธิ์จัดการร้านนี้" };
  const parsed = prepaidProductSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const p = parsed.data;
  const { error } = await access.supabase.from("prepaid_products").insert({
    shop_id: access.shop.id,
    kind: p.kind,
    name: p.name,
    price_satang: p.price,
    credit_satang: p.credit,
    service_id: p.serviceId,
    sessions: p.sessions,
  });
  if (error) return { message: dbErrorMessage(error) };
  refresh(access.shop.slug);
  return { ok: true, message: "เพิ่มแพ็กเกจแล้ว" };
}

export async function setProductActive(slug: string, id: string, active: boolean): Promise<Result> {
  const access = await getShopAccess(slug);
  if (!canManageShop(access.role) || !uuid.safeParse(id).success) return { ok: false, message: "ไม่มีสิทธิ์" };
  const { error } = await access.supabase.from("prepaid_products").update({ active }).eq("id", id).eq("shop_id", access.shop.id);
  if (error) return { ok: false, message: dbErrorMessage(error) };
  refresh(slug);
  return { ok: true, message: active ? "เปิดขายแล้ว" : "ปิดขายแล้ว" };
}

export async function sellPrepaid(slug: string, productId: string, customerId: string, method: string): Promise<Result> {
  const access = await getShopAccess(slug);
  const m = z.enum(["cash", "promptpay"]).safeParse(method);
  if (access.role === "kitchen" || !uuid.safeParse(productId).success || !uuid.safeParse(customerId).success || !m.success) return { ok: false, message: "ข้อมูลไม่ถูกต้อง" };
  const { error } = await access.supabase.rpc("sell_prepaid", { p_product: productId, p_customer: customerId, p_method: m.data });
  if (error) return { ok: false, message: error.code === "P0002" ? "ไม่พบลูกค้า" : dbErrorMessage(error) };
  refresh(slug);
  return { ok: true, message: "บันทึกการขายแล้ว" };
}

export async function refundPrepaid(slug: string, entryId: string): Promise<Result> {
  const access = await getShopAccess(slug);
  if (!canManageShop(access.role) || !uuid.safeParse(entryId).success) return { ok: false, message: "ไม่มีสิทธิ์" };
  const { error } = await access.supabase.rpc("refund_prepaid_sale", { p_entry: entryId });
  if (error) return { ok: false, message: error.code === "P0026" ? "ลูกค้าใช้ยอดนี้ไปแล้ว คืนไม่ได้" : error.code === "P0007" ? "รายการนี้คืนไปแล้ว" : dbErrorMessage(error) };
  refresh(slug);
  return { ok: true, message: "บันทึกการคืนเงินแล้ว คืนเงินให้ลูกค้าเองตามยอดที่ขาย" };
}

export async function payBookingWithPrepaid(slug: string, bookingId: string, kind: string): Promise<Result> {
  const access = await getShopAccess(slug);
  const k = z.enum(["credit", "course"]).safeParse(kind);
  if (access.role === "kitchen" || !uuid.safeParse(bookingId).success || !k.success) return { ok: false, message: "ข้อมูลไม่ถูกต้อง" };
  const { error } = await access.supabase.rpc("use_prepaid_on_booking", { p_booking: bookingId, p_kind: k.data, p_amount: null });
  if (error) return { ok: false, message: error.code === "P0026" ? "เครดิตหรือคอร์สไม่พอ หรือไม่มียอดค้าง" : error.code === "P0007" ? "ใช้ได้หลังกดบริการเสร็จ" : dbErrorMessage(error) };
  refresh(slug);
  return { ok: true, message: "หักแล้ว" };
}
