"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getShopAccess } from "@/lib/auth";
import { isAppointmentShop } from "@/lib/shop-access";
import { dbErrorMessage } from "@/lib/action";
import { customerErrorMessage } from "@/lib/customer-errors";
import { addDays, localDate, slotsFor } from "@/lib/shop-public";

export type OpsResult = { ok: true } | { ok: false; message: string };

const uuid = z.string().uuid();
const BOOKING_STATUSES = ["confirmed", "arrived", "completed", "no_show", "cancelled"] as const;
const ORDER_STATUSES = ["wait", "cooking", "ready", "picked"] as const;
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export async function setBookingStatus(slug: string, id: string, status: string): Promise<OpsResult> {
  const { supabase, shop, role } = await getShopAccess(slug);
  if (role === "kitchen") return { ok: false, message: "ไม่มีสิทธิ์" };
  const s = z.enum(BOOKING_STATUSES).safeParse(status);
  if (!uuid.safeParse(id).success || !s.success) return { ok: false, message: "ข้อมูลไม่ถูกต้อง" };
  const { error, count } = await supabase.from("bookings").update({ status: s.data }, { count: "exact" }).eq("id", id).eq("shop_id", shop.id);
  if (error) return { ok: false, message: error.code === "P0001" ? "เปลี่ยนเป็นสถานะนี้ไม่ได้" : dbErrorMessage(error) };
  if (!count) return { ok: false, message: "ไม่พบรายการ" };
  revalidatePath(`/dashboard/${slug}/bookings`);
  if (s.data === "completed") revalidatePath(`/s/${slug}/me`);
  return { ok: true };
}

export async function recordBookingBalance(slug: string, id: string, method: string, amountSatang: number): Promise<OpsResult> {
  const { supabase, shop, role } = await getShopAccess(slug);
  const m = z.enum(["cash", "promptpay"]).safeParse(method);
  if (role === "kitchen" || !isAppointmentShop(shop.type) || !uuid.safeParse(id).success || !m.success || !z.number().int().positive().safeParse(amountSatang).success) return { ok: false, message: "ข้อมูลไม่ถูกต้อง" };
  const { error } = await supabase.rpc("record_booking_counter_payment", { p_booking: id, p_method: m.data, p_amount: amountSatang });
  if (error) return { ok: false, message: error.code === "P0026" ? "ยอดเกินยอดคงเหลือ ลองรีเฟรชหน้า" : error.code === "P0007" ? "บันทึกได้หลังกดบริการเสร็จ" : dbErrorMessage(error) };
  revalidatePath(`/dashboard/${slug}/bookings`);
  revalidatePath(`/s/${slug}/me`);
  return { ok: true };
}

export async function getBookingReferencePhoto(slug: string, bookingId: string): Promise<{ ok: true; url: string } | OpsResult> {
  const { supabase, shop, role } = await getShopAccess(slug);
  if (role === "kitchen" || !isAppointmentShop(shop.type) || !uuid.safeParse(bookingId).success) return { ok: false, message: "ไม่พบรูปอ้างอิง" };
  const { data: photo } = await supabase
    .from("booking_reference_photos")
    .select("object_path")
    .eq("shop_id", shop.id)
    .eq("booking_id", bookingId)
    .maybeSingle<{ object_path: string }>();
  if (!photo) return { ok: false, message: "ไม่พบรูปอ้างอิงของนัดนี้" };
  const { data, error } = await supabase.storage.from("booking-reference-photos").createSignedUrl(photo.object_path, 60);
  if (error || !data?.signedUrl) return { ok: false, message: "เปิดรูปไม่สำเร็จ กรุณาลองอีกครั้ง" };
  return { ok: true, url: data.signedUrl };
}

const walkinSchema = z.object({
  staffId: z.string().uuid(),
  serviceId: z.string().uuid(),
  startsAt: z.string().datetime({ offset: true }),
  name: z.string().trim().max(60).default(""),
});

export async function addWalkin(slug: string, input: unknown): Promise<OpsResult> {
  const { supabase, shop, role } = await getShopAccess(slug);
  if (role === "kitchen" || !isAppointmentShop(shop.type)) return { ok: false, message: "ไม่มีสิทธิ์" };
  const parsed = walkinSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "ข้อมูลไม่ถูกต้อง" };
  const { error } = await supabase.rpc("create_walkin_booking", {
    p_shop: shop.id,
    p_staff: parsed.data.staffId,
    p_service: parsed.data.serviceId,
    p_starts_at: parsed.data.startsAt,
    p_name: parsed.data.name,
  });
  if (error) return { ok: false, message: error.code === "42501" ? dbErrorMessage(error) : customerErrorMessage(error) };
  revalidatePath(`/dashboard/${slug}/bookings`);
  return { ok: true };
}

export async function fetchShopRescheduleSlots(slug: string, bookingId: string, staffId: string, date: string): Promise<string[]> {
  const { supabase, shop, role } = await getShopAccess(slug);
  if (role === "kitchen" || !isAppointmentShop(shop.type) || !uuid.safeParse(bookingId).success || !uuid.safeParse(staffId).success || !isoDate.safeParse(date).success) return [];
  const today = localDate(new Date(), shop.timezone);
  if (date < today || date > addDays(today, shop.booking_days_ahead)) return [];
  const { data: booking } = await supabase
    .from("bookings")
    .select("id, service_id, status")
    .eq("id", bookingId)
    .eq("shop_id", shop.id)
    .maybeSingle<{ id: string; service_id: string; status: string }>();
  if (!booking || !["pending_payment", "confirmed"].includes(booking.status)) return [];
  return slotsFor(shop, booking.service_id, staffId, date, booking.id);
}

export async function rescheduleBookingByShop(slug: string, bookingId: string, staffId: string, startsAt: string): Promise<OpsResult> {
  const { supabase, shop, role } = await getShopAccess(slug);
  if (role === "kitchen" || !isAppointmentShop(shop.type)) return { ok: false, message: "ไม่มีสิทธิ์" };
  if (!uuid.safeParse(bookingId).success || !uuid.safeParse(staffId).success || !z.string().datetime({ offset: true }).safeParse(startsAt).success) {
    return { ok: false, message: "ข้อมูลไม่ถูกต้อง" };
  }
  const { error } = await supabase.rpc("reschedule_booking_by_shop", {
    p_booking: bookingId,
    p_staff: staffId,
    p_starts_at: startsAt,
  });
  if (error) return { ok: false, message: error.code === "42501" ? dbErrorMessage(error) : customerErrorMessage(error) };
  revalidatePath(`/dashboard/${slug}/bookings`);
  return { ok: true };
}

export async function setOrderStatus(slug: string, id: string, status: string): Promise<OpsResult> {
  const { supabase, shop } = await getShopAccess(slug);
  const s = z.enum(ORDER_STATUSES).safeParse(status);
  if (shop.type !== "food" || !uuid.safeParse(id).success || !s.success) return { ok: false, message: "ข้อมูลไม่ถูกต้อง" };
  const { error, count } = await supabase.from("orders").update({ status: s.data }, { count: "exact" }).eq("id", id).eq("shop_id", shop.id);
  if (error) return { ok: false, message: error.code === "P0001" ? "เปลี่ยนเป็นสถานะนี้ไม่ได้" : dbErrorMessage(error) };
  if (!count) return { ok: false, message: "ไม่พบรายการ" };
  revalidatePath(`/dashboard/${slug}/kitchen`);
  return { ok: true };
}

export async function setSoldOut(slug: string, id: string, soldOut: boolean): Promise<OpsResult> {
  const { supabase, shop } = await getShopAccess(slug);
  if (shop.type !== "food" || !uuid.safeParse(id).success) return { ok: false, message: "ข้อมูลไม่ถูกต้อง" };
  const { error, count } = await supabase.from("menu_items").update({ sold_out: soldOut === true }, { count: "exact" }).eq("id", id).eq("shop_id", shop.id);
  if (error) return { ok: false, message: dbErrorMessage(error) };
  if (!count) return { ok: false, message: "ไม่พบเมนู" };
  revalidatePath(`/dashboard/${slug}/kitchen`);
  return { ok: true };
}
