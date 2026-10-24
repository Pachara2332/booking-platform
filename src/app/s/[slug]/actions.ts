"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { findCustomer, upsertCustomer } from "@/lib/customer";
import { customerErrorMessage } from "@/lib/customer-errors";
import { addDays, getPublicShop, localDate, slotsFor } from "@/lib/shop-public";
import { allow, RATE_LIMITED } from "@/lib/rate-limit";
import { bookSchema, fieldErrors, orderSchema, type FieldErrors } from "@/lib/validation";

export type Result<T = undefined> = { ok: true; data: T } | { ok: false; message: string; errors?: FieldErrors };

const uuid = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

async function shopOf(slug: string, kind: "booking" | "food") {
  const shop = await getPublicShop(slug);
  if (!shop) return null;
  if (kind === "food" ? shop.type !== "food" : shop.type === "food") return null;
  return shop;
}

export async function fetchSlots(slug: string, serviceId: string, staffId: string, date: string, ignoreBookingId?: string): Promise<string[]> {
  const shop = await shopOf(slug, "booking");
  if (!shop || !uuid.safeParse(serviceId).success || !uuid.safeParse(staffId).success || !isoDate.safeParse(date).success) return [];
  const today = localDate(new Date(), shop.timezone);
  if (date < today || date > addDays(today, shop.booking_days_ahead)) return [];
  if (!(await allow("slots"))) return [];
  const ignore = ignoreBookingId && uuid.safeParse(ignoreBookingId).success ? ignoreBookingId : undefined;
  if (ignore) {
    const customer = await findCustomer(shop.id);
    const { data } = await supabaseAdmin().from("bookings").select("id").eq("id", ignore).eq("customer_id", customer?.id ?? "").maybeSingle();
    if (!data) return [];
  }
  return slotsFor(shop, serviceId, staffId, date, ignore);
}

export async function book(slug: string, input: unknown): Promise<Result<{ id: string; code: string; status: string }>> {
  const shop = await shopOf(slug, "booking");
  if (!shop) return { ok: false, message: "ไม่พบร้าน" };
  const parsed = bookSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "กรุณาตรวจสอบข้อมูล", errors: fieldErrors(parsed.error) };
  if (!(await allow("book"))) return { ok: false, message: RATE_LIMITED };
  const d = parsed.data;
  const customerId = await upsertCustomer(shop.id, d.name, d.phone);
  if (!customerId) return { ok: false, message: "กรุณาเข้าสู่ระบบ LINE ใหม่" };
  const { data, error } = await supabaseAdmin()
    .rpc("create_booking", { p_shop: shop.id, p_customer: customerId, p_service: d.serviceId, p_staff: d.staffId, p_starts_at: d.startsAt })
    .single<{ id: string; code: string; status: string }>();
  if (error || !data) return { ok: false, message: customerErrorMessage(error) };
  revalidatePath(`/s/${slug}/me`);
  return { ok: true, data: { id: data.id, code: data.code, status: data.status } };
}

export async function reschedule(slug: string, bookingId: string, startsAt: string): Promise<Result> {
  const shop = await shopOf(slug, "booking");
  const customer = shop && (await findCustomer(shop.id));
  if (!shop || !customer || !uuid.safeParse(bookingId).success || !z.string().datetime({ offset: true }).safeParse(startsAt).success) {
    return { ok: false, message: "ไม่พบรายการ" };
  }
  if (!(await allow("change"))) return { ok: false, message: RATE_LIMITED };
  const { error } = await supabaseAdmin().rpc("reschedule_booking", { p_booking: bookingId, p_customer: customer.id, p_starts_at: startsAt });
  if (error) return { ok: false, message: customerErrorMessage(error) };
  revalidatePath(`/s/${slug}/me`);
  return { ok: true, data: undefined };
}

export async function cancelBooking(slug: string, bookingId: string): Promise<Result> {
  const shop = await shopOf(slug, "booking");
  const customer = shop && (await findCustomer(shop.id));
  if (!shop || !customer || !uuid.safeParse(bookingId).success) return { ok: false, message: "ไม่พบรายการ" };
  if (!(await allow("change"))) return { ok: false, message: RATE_LIMITED };
  const { error } = await supabaseAdmin().rpc("cancel_booking", { p_booking: bookingId, p_customer: customer.id });
  if (error) return { ok: false, message: customerErrorMessage(error) };
  revalidatePath(`/s/${slug}/me`);
  return { ok: true, data: undefined };
}

export async function placeOrder(slug: string, input: unknown): Promise<Result<{ id: string; queueNo: number; status: string }>> {
  const shop = await shopOf(slug, "food");
  if (!shop) return { ok: false, message: "ไม่พบร้าน" };
  const parsed = orderSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "กรุณาตรวจสอบข้อมูล", errors: fieldErrors(parsed.error) };
  if (!(await allow("order"))) return { ok: false, message: RATE_LIMITED };
  const d = parsed.data;
  if (d.payMethod === "prepaid" && !shop.deposits_enabled) return { ok: false, message: "ร้านนี้ยังไม่เปิดรับชำระออนไลน์" };
  const customerId = await upsertCustomer(shop.id, d.name, d.phone);
  if (!customerId) return { ok: false, message: "กรุณาเข้าสู่ระบบ LINE ใหม่" };
  const { data, error } = await supabaseAdmin()
    .rpc("create_order", {
      p_shop: shop.id,
      p_customer: customerId,
      p_pickup_at: d.pickupAt,
      p_pay_method: d.payMethod,
      p_notes: d.notes,
      p_items: d.items.map((i) => ({ menu_item_id: i.menuItemId, qty: i.qty })),
    })
    .single<{ id: string; queue_no: number; status: string }>();
  if (error || !data) return { ok: false, message: customerErrorMessage(error) };
  revalidatePath(`/s/${slug}/me`);
  return { ok: true, data: { id: data.id, queueNo: data.queue_no, status: data.status } };
}

export async function cancelOrder(slug: string, orderId: string): Promise<Result> {
  const shop = await shopOf(slug, "food");
  const customer = shop && (await findCustomer(shop.id));
  if (!shop || !customer || !uuid.safeParse(orderId).success) return { ok: false, message: "ไม่พบรายการ" };
  if (!(await allow("change"))) return { ok: false, message: RATE_LIMITED };
  const { error } = await supabaseAdmin().rpc("cancel_order", { p_order: orderId, p_customer: customer.id });
  if (error) return { ok: false, message: customerErrorMessage(error) };
  revalidatePath(`/s/${slug}/me`);
  return { ok: true, data: undefined };
}
