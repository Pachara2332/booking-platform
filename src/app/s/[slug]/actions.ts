"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { findCustomer, GUEST_COOKIE, rememberContactCookie, upsertCustomer } from "@/lib/customer";
import { customerErrorMessage } from "@/lib/customer-errors";
import { addDays, bookableDates, getBookingCatalog, getPublicShop, localDate, slotsFor } from "@/lib/shop-public";
import { allow, RATE_LIMITED } from "@/lib/rate-limit";
import { isAppointmentShop } from "@/lib/shop-access";
import { ticketQrDataUrl } from "@/lib/event-ticket";
import { bookSchema, fieldErrors, orderSchema, reserveTableSchema, type FieldErrors } from "@/lib/validation";
import { readReferencePhoto } from "@/lib/booking/reference-photo";

export type Result<T = undefined> = { ok: true; data: T } | { ok: false; message: string; errors?: FieldErrors };

const uuid = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const bookingInputSchema = bookSchema.extend({
  staffId: z.union([uuid, z.literal("any")]),
  customerRequest: z.string().trim().max(500).default(""),
});

async function shopOf(slug: string, kind: "booking" | "food" | "event") {
  const shop = await getPublicShop(slug);
  if (!shop) return null;
  if (kind === "booking" ? !isAppointmentShop(shop.type) : shop.type !== kind) return null;
  return shop;
}

async function savedPhone(shopId: string) {
  return (await findCustomer(shopId))?.phone ?? "";
}

async function rememberContact(shopId: string, keep: boolean) {
  const store = await cookies();
  if (!keep) return store.delete(rememberContactCookie(shopId));
  store.set(rememberContactCookie(shopId), "1", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
}

export type SlotLookupResult = { status: "ready"; slots: string[] } | { status: "rate_limited" };
export type NextSlotResult = { status: "found"; date: string; startsAt: string } | { status: "unavailable" } | { status: "rate_limited" };

async function slotsForSelection(shop: NonNullable<Awaited<ReturnType<typeof getPublicShop>>>, serviceId: string, staffId: string, date: string, ignoreBookingId?: string, eligibleStaffIds?: string[]) {
  if (staffId !== "any") return slotsFor(shop, serviceId, staffId, date, ignoreBookingId);
  const eligible = eligibleStaffIds ?? (await getBookingCatalog(shop.id)).staff.filter((s) => s.serviceIds.includes(serviceId)).map((s) => s.id);
  const slots = await Promise.all(eligible.map((id) => slotsFor(shop, serviceId, id, date, ignoreBookingId)));
  return [...new Set(slots.flat())].sort((a, b) => Date.parse(a) - Date.parse(b));
}

export async function fetchSlots(slug: string, serviceId: string, staffId: string, date: string, ignoreBookingId?: string): Promise<SlotLookupResult> {
  const shop = await shopOf(slug, "booking");
  if (!shop || !uuid.safeParse(serviceId).success || (staffId !== "any" && !uuid.safeParse(staffId).success) || !isoDate.safeParse(date).success) return { status: "ready", slots: [] };
  const today = localDate(new Date(), shop.timezone);
  if (date < today || date > addDays(today, shop.booking_days_ahead)) return { status: "ready", slots: [] };
  if (!(await allow("slots"))) return { status: "rate_limited" };
  const ignore = ignoreBookingId && uuid.safeParse(ignoreBookingId).success ? ignoreBookingId : undefined;
  if (ignore) {
    const customer = await findCustomer(shop.id);
    const { data } = await supabaseAdmin().from("bookings").select("id").eq("id", ignore).eq("customer_id", customer?.id ?? "").maybeSingle();
    if (!data) return { status: "ready", slots: [] };
  }
  return { status: "ready", slots: await slotsForSelection(shop, serviceId, staffId, date, ignore) };
}

export async function findNextSlot(slug: string, serviceId: string, staffId: string, fromDate: string): Promise<NextSlotResult> {
  const shop = await shopOf(slug, "booking");
  const parsedDate = new Date(`${fromDate}T00:00:00Z`);
  if (!shop || !uuid.safeParse(serviceId).success || (staffId !== "any" && !uuid.safeParse(staffId).success) || !isoDate.safeParse(fromDate).success || !Number.isFinite(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== fromDate) return { status: "unavailable" };
  const today = localDate(new Date(), shop.timezone);
  if (fromDate < today || fromDate > addDays(today, shop.booking_days_ahead)) return { status: "unavailable" };
  if (!(await allow("slots"))) return { status: "rate_limited" };
  const dates = await bookableDates(shop);
  let eligibleStaffIds: string[] | undefined;
  for (const day of dates) {
    if (!day.open || day.date < fromDate) continue;
    if (staffId === "any" && !eligibleStaffIds) {
      const { staff } = await getBookingCatalog(shop.id);
      eligibleStaffIds = staff.filter((member) => member.serviceIds.includes(serviceId)).map((member) => member.id);
    }
    const startsAt = (await slotsForSelection(shop, serviceId, staffId, day.date, undefined, eligibleStaffIds))[0];
    if (startsAt) return { status: "found", date: day.date, startsAt };
  }
  return { status: "unavailable" };
}

export async function book(slug: string, formData: FormData): Promise<Result<{ id: string; code: string; status: string; staffId: string }>> {
  const shop = await shopOf(slug, "booking");
  if (!shop) return { ok: false, message: "ไม่พบร้าน" };
  if (shop.type === "clinic" && ((formData.get("customerRequest") ?? "").toString().trim() || formData.getAll("referencePhoto").some((value) => !(value instanceof File) || value.size > 0))) {
    return { ok: false, message: "คลินิกไม่รับข้อความหรือรูปแนบในการจอง" };
  }
  const parsed = bookingInputSchema.safeParse({
    serviceId: formData.get("serviceId"),
    staffId: formData.get("staffId"),
    startsAt: formData.get("startsAt"),
    name: formData.get("name"),
    phone: formData.get("useSavedPhone") === "true" ? await savedPhone(shop.id) : formData.get("phone"),
    consent: formData.get("consent") === "true",
    customerRequest: formData.get("customerRequest") ?? "",
  });
  if (!parsed.success) return { ok: false, message: "กรุณาตรวจสอบข้อมูล", errors: fieldErrors(parsed.error) };
  if (!(await allow("book"))) return { ok: false, message: RATE_LIMITED };
  const d = parsed.data;
  const submittedPhotos = formData.getAll("referencePhoto").filter((value) => !(value instanceof File) || value.size > 0);
  if (submittedPhotos.length > 1) return { ok: false, message: "แนบรูปได้ครั้งละ 1 รูป", errors: { referencePhoto: "แนบรูปได้ครั้งละ 1 รูป" } };
  const submittedPhoto = submittedPhotos[0];
  if (submittedPhoto !== undefined && !(submittedPhoto instanceof File)) return { ok: false, message: "ไฟล์รูปไม่ถูกต้อง" };
  const photo = submittedPhoto instanceof File ? await readReferencePhoto(submittedPhoto) : null;
  if (photo && !photo.ok) return { ok: false, message: "รองรับรูป JPG ที่เปิดอ่านได้ ขนาดไม่เกิน 2 MB และไม่เกิน 24 ล้านพิกเซล", errors: { referencePhoto: "เลือกรูป JPG ที่เปิดอ่านได้ ขนาดไม่เกิน 2 MB และไม่เกิน 6,000 × 6,000 พิกเซล" } };
  const db = supabaseAdmin();
  const { data: referenceService, error: referenceFeatureError } = await db
    .from("services")
    .select("accepts_reference_photo")
    .eq("id", d.serviceId)
    .eq("shop_id", shop.id)
    .eq("active", true)
    .maybeSingle<{ accepts_reference_photo: boolean }>();
  const bookingDetailsEnabled = !referenceFeatureError;
  if (submittedPhoto instanceof File && referenceService?.accepts_reference_photo !== true) {
    return { ok: false, message: "บริการนี้ยังไม่เปิดรับรูปทรงผม" };
  }
  if (d.customerRequest && !bookingDetailsEnabled) return { ok: false, message: "ระบบยังไม่ได้เปิดรับรายละเอียดถึงช่าง กรุณาลองใหม่ภายหลัง" };
  const customerId = await upsertCustomer(shop.id, d.name, d.phone);
  if (!customerId) return { ok: false, message: "กรุณาเข้าสู่ระบบ LINE ใหม่" };
  let referencePhotoId: string | null = null;
  let referencePhotoPath: string | null = null;
  if (photo?.ok) {
    referencePhotoId = randomUUID();
    referencePhotoPath = `${shop.id}/${customerId}/${referencePhotoId}.jpg`;
    const { error: stageError } = await db.from("booking_reference_photos").insert({
      id: referencePhotoId,
      shop_id: shop.id,
      customer_id: customerId,
      object_path: referencePhotoPath,
    });
    if (stageError) return { ok: false, message: "เตรียมรูปไม่สำเร็จ กรุณาลองอีกครั้ง" };
    const { error: uploadError } = await db.storage.from("booking-reference-photos").upload(referencePhotoPath, photo.bytes, {
      contentType: "image/jpeg",
      cacheControl: "0",
      upsert: false,
    });
    if (uploadError) {
      await db.from("booking_reference_photos").delete().eq("id", referencePhotoId).eq("shop_id", shop.id);
      return { ok: false, message: "อัปโหลดรูปไม่สำเร็จ กรุณาลองอีกครั้ง" };
    }
  }
  const response = d.staffId === "any" && bookingDetailsEnabled
    ? await db.rpc("create_booking_any_staff_with_details", {
        p_shop: shop.id,
        p_customer: customerId,
        p_service: d.serviceId,
        p_starts_at: d.startsAt,
        p_customer_request: d.customerRequest,
        p_reference_photo_id: referencePhotoId,
      })
      .single<{ id: string; code: string; status: string; staff_id: string }>()
    : d.staffId !== "any" && bookingDetailsEnabled
      ? await db.rpc("create_booking_with_details", {
        p_shop: shop.id,
        p_customer: customerId,
        p_service: d.serviceId,
        p_staff: d.staffId,
        p_starts_at: d.startsAt,
        p_customer_request: d.customerRequest,
        p_reference_photo_id: referencePhotoId,
      })
        .single<{ id: string; code: string; status: string; staff_id: string }>()
      : d.staffId === "any"
        ? await db.rpc("create_booking_any_staff", { p_shop: shop.id, p_customer: customerId, p_service: d.serviceId, p_starts_at: d.startsAt })
          .single<{ id: string; code: string; status: string; staff_id: string }>()
        : await db.rpc("create_booking", { p_shop: shop.id, p_customer: customerId, p_service: d.serviceId, p_staff: d.staffId, p_starts_at: d.startsAt })
          .single<{ id: string; code: string; status: string; staff_id: string }>();
  const { data, error } = response;
  if (error || !data) {
    if (referencePhotoPath && referencePhotoId) {
      await db.storage.from("booking-reference-photos").remove([referencePhotoPath]);
      await db.from("booking_reference_photos").delete().eq("id", referencePhotoId).eq("shop_id", shop.id);
    }
    return { ok: false, message: customerErrorMessage(error) };
  }
  await rememberContact(shop.id, formData.get("rememberContact") === "true");
  revalidatePath(`/s/${slug}/me`);
  return { ok: true, data: { id: data.id, code: data.code, status: data.status, staffId: data.staff_id } };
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

export async function confirmServiceCompleted(slug: string, bookingId: string): Promise<Result> {
  const shop = await shopOf(slug, "booking");
  const customer = shop && (await findCustomer(shop.id));
  if (!shop || !customer || !uuid.safeParse(bookingId).success) return { ok: false, message: "ไม่พบรายการนัด" };
  if (!(await allow("change"))) return { ok: false, message: RATE_LIMITED };
  const { error } = await supabaseAdmin().rpc("customer_complete_booking", {
    p_booking: bookingId,
    p_customer: customer.id,
  });
  if (error) return { ok: false, message: customerErrorMessage(error) };
  revalidatePath(`/s/${slug}/me`);
  revalidatePath(`/dashboard/${slug}/bookings`);
  return { ok: true, data: undefined };
}

export async function placeOrder(slug: string, input: unknown): Promise<Result<{ id: string; queueNo: number; status: string }>> {
  const shop = await shopOf(slug, "food");
  if (!shop) return { ok: false, message: "ไม่พบร้าน" };
  const fields: Record<string, unknown> = typeof input === "object" && input ? { ...input } : {};
  const parsed = orderSchema.safeParse(fields.useSavedPhone === true ? { ...fields, phone: await savedPhone(shop.id) } : fields);
  if (!parsed.success) return { ok: false, message: "กรุณาตรวจสอบข้อมูล", errors: fieldErrors(parsed.error) };
  if (!(await allow("order"))) return { ok: false, message: RATE_LIMITED };
  const d = parsed.data;
  if (!shop.deposits_enabled) return { ok: false, message: "ร้านยังไม่ได้ตั้งค่ารับชำระเงินออนไลน์ จึงยังรับออเดอร์ผ่านระบบนี้ไม่ได้" };
  const customerId = await upsertCustomer(shop.id, d.name, d.phone);
  if (!customerId) return { ok: false, message: "กรุณาเข้าสู่ระบบ LINE ใหม่" };
  const { data, error } = await supabaseAdmin()
    .rpc("create_order", {
      p_shop: shop.id,
      p_customer: customerId,
      p_pickup_at: d.pickupAt,
      p_pay_method: "prepaid",
      p_notes: d.notes,
      p_items: d.items.map((i) => ({ menu_item_id: i.menuItemId, qty: i.qty, choice_ids: i.choiceIds, note: i.note })),
    })
    .single<{ id: string; queue_no: number; status: string }>();
  if (error || !data) return { ok: false, message: customerErrorMessage(error) };
  await rememberContact(shop.id, fields.rememberContact === true);
  revalidatePath(`/s/${slug}/me`);
  return { ok: true, data: { id: data.id, queueNo: data.queue_no, status: data.status } };
}

const discountPreviewSchema = z.object({
  eventId: z.string().uuid(),
  zoneId: z.string().uuid(),
  partySize: z.number().int().min(1).max(50),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,20}$/),
});

export async function previewDiscount(slug: string, input: unknown): Promise<Result<{ code: string; discount: number }>> {
  const shop = await shopOf(slug, "event");
  if (!shop) return { ok: false, message: "ไม่พบร้าน" };
  const parsed = discountPreviewSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "โค้ดส่วนลดใช้ไม่ได้ หรือหมดอายุแล้ว" };
  if (!(await allow("change"))) return { ok: false, message: RATE_LIMITED };
  const d = parsed.data;
  const { data, error } = await supabaseAdmin().rpc("preview_event_discount", { p_shop: shop.id, p_event: d.eventId, p_zone: d.zoneId, p_party_size: d.partySize, p_code: d.code }).single<{ base: number; discount: number }>();
  if (error || !data) return { ok: false, message: customerErrorMessage(error) };
  return { ok: true, data: { code: d.code, discount: data.discount } };
}

export async function joinWaitlist(slug: string, input: unknown): Promise<Result> {
  const shop = await shopOf(slug, "event");
  if (!shop) return { ok: false, message: "ไม่พบร้าน" };
  const fields: Record<string, unknown> = typeof input === "object" && input ? { ...input } : {};
  const parsed = reserveTableSchema.safeParse(fields.useSavedPhone === true ? { ...fields, phone: await savedPhone(shop.id) } : fields);
  if (!parsed.success) return { ok: false, message: "กรุณาตรวจสอบข้อมูล", errors: fieldErrors(parsed.error) };
  if (!(await allow("book"))) return { ok: false, message: RATE_LIMITED };
  const d = parsed.data;
  const customerId = await upsertCustomer(shop.id, d.name, d.phone);
  if (!customerId) return { ok: false, message: "กรุณาเข้าสู่ระบบ LINE ใหม่" };
  const { error } = await supabaseAdmin().rpc("join_event_waitlist", { p_shop: shop.id, p_customer: customerId, p_event: d.eventId, p_zone: d.zoneId, p_party_size: d.partySize });
  if (error) return { ok: false, message: error.code === "P0022" ? "โซนนี้เพิ่งมีที่ว่าง จองได้เลย" : error.code === "P0006" ? "งานหรือโซนนี้ไม่เปิดรับแล้ว" : customerErrorMessage(error) };
  await rememberContact(shop.id, fields.rememberContact === true);
  revalidatePath(`/dashboard/${slug}/events`);
  return { ok: true, data: undefined };
}

export async function leaveWaitlist(slug: string, entryId: string): Promise<Result> {
  const shop = await shopOf(slug, "event");
  const customer = shop && (await findCustomer(shop.id));
  if (!shop || !customer || !uuid.safeParse(entryId).success) return { ok: false, message: "ไม่พบรายการ" };
  if (!(await allow("change"))) return { ok: false, message: RATE_LIMITED };
  const { error } = await supabaseAdmin().rpc("leave_event_waitlist", { p_customer: customer.id, p_entry: entryId });
  if (error) return { ok: false, message: error.code === "P0001" ? "รายการนี้ออกจากคิวไปแล้ว" : customerErrorMessage(error) };
  revalidatePath(`/s/${slug}/me`);
  revalidatePath(`/dashboard/${slug}/events`);
  return { ok: true, data: undefined };
}

export async function forgetThisDevice(slug: string): Promise<Result> {
  const shop = await getPublicShop(slug);
  if (!shop) return { ok: false, message: "ไม่พบร้าน" };
  if (!(await allow("change"))) return { ok: false, message: RATE_LIMITED };
  const store = await cookies();
  store.delete(GUEST_COOKIE);
  store.delete(rememberContactCookie(shop.id));
  revalidatePath(`/s/${slug}`);
  revalidatePath(`/s/${slug}/me`);
  return { ok: true, data: undefined };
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

export async function reserveTable(slug: string, input: unknown): Promise<Result<{ id: string; status: string; ticketCode: string; qr: string | null }>> {
  const shop = await shopOf(slug, "event");
  if (!shop) return { ok: false, message: "ไม่พบร้าน" };
  const fields: Record<string, unknown> = typeof input === "object" && input ? { ...input } : {};
  const parsed = reserveTableSchema.safeParse(fields.useSavedPhone === true ? { ...fields, phone: await savedPhone(shop.id) } : fields);
  if (!parsed.success) return { ok: false, message: "กรุณาตรวจสอบข้อมูล", errors: fieldErrors(parsed.error) };
  if (!(await allow("book"))) return { ok: false, message: RATE_LIMITED };
  const d = parsed.data;
  const customerId = await upsertCustomer(shop.id, d.name, d.phone);
  if (!customerId) return { ok: false, message: "กรุณาเข้าสู่ระบบ LINE ใหม่" };
  const { data, error } = await supabaseAdmin()
    .rpc("create_event_reservation", { p_shop: shop.id, p_customer: customerId, p_event: d.eventId, p_zone: d.zoneId, p_party_size: d.partySize, p_code: d.discountCode || null, p_table: d.tableId })
    .single<{ id: string; status: string; ticket_code: string }>();
  if (error || !data) return { ok: false, message: error?.code === "P0006" ? "งานหรือโซนนี้ไม่เปิดรับจองแล้ว" : customerErrorMessage(error) };
  await rememberContact(shop.id, fields.rememberContact === true);
  revalidatePath(`/s/${slug}`);
  revalidatePath(`/s/${slug}/me`);
  revalidatePath(`/dashboard/${slug}/events`);
  return { ok: true, data: { id: data.id, status: data.status, ticketCode: data.ticket_code, qr: data.status === "confirmed" ? await ticketQrDataUrl(slug, data.ticket_code) : null } };
}

export async function cancelReservation(slug: string, reservationId: string): Promise<Result> {
  const shop = await shopOf(slug, "event");
  const customer = shop && (await findCustomer(shop.id));
  if (!shop || !customer || !uuid.safeParse(reservationId).success) return { ok: false, message: "ไม่พบรายการ" };
  if (!(await allow("change"))) return { ok: false, message: RATE_LIMITED };
  const { error } = await supabaseAdmin().rpc("cancel_event_reservation", { p_reservation: reservationId, p_customer: customer.id });
  if (error) return { ok: false, message: customerErrorMessage(error) };
  revalidatePath(`/s/${slug}`);
  revalidatePath(`/s/${slug}/me`);
  revalidatePath(`/dashboard/${slug}/events`);
  return { ok: true, data: undefined };
}
