"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getShopAccess } from "@/lib/auth";
import { canManageShop } from "@/lib/shop-access";
import { dbErrorMessage, type ActionState } from "@/lib/action";
import { zonedTime } from "@/lib/booking/availability";
import { validateShopImage } from "@/lib/shop-image";
import { addDays } from "@/lib/shop-public";
import { normalizeCustomerPhone } from "@/lib/phone";
import { discountCodeSchema, eventSchema, eventZoneSchema, fieldErrors } from "@/lib/validation";

const uuid = z.string().uuid();
const RESERVATION_STATUSES = ["confirmed", "arrived", "no_show", "cancelled"] as const;
const POSTER_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
type OpsResult = { ok: true } | { ok: false; message: string };
const CANCELLED = "งานนี้ยกเลิกแล้ว แก้ไขไม่ได้";

async function owner(formData: FormData) {
  const access = await getShopAccess(String(formData.get("slug") ?? ""));
  if (!canManageShop(access.role) || access.shop.type !== "event") return { denied: { message: "ไม่มีสิทธิ์จัดการร้านนี้" } as ActionState, access };
  return { denied: null, access };
}

function refresh(slug: string) {
  revalidatePath(`/dashboard/${slug}/events`);
  revalidatePath(`/dashboard/${slug}/check-in`);
  revalidatePath(`/s/${slug}`);
  revalidatePath(`/s/${slug}/me`);
}

function zoneFailure(error: { code?: string; details?: string } | null, kind: string): ActionState {
  if (error?.code === "P0018") return { errors: { tableCount: `จองแล้ว ${error.details} ${kind === "ticket" ? "ที่นั่ง" : "โต๊ะ"} ลดจำนวนให้ต่ำกว่านี้ไม่ได้` } };
  if (error?.code === "P0019") return { errors: { kind: "โซนนี้มีการจองแล้ว เปลี่ยนประเภทไม่ได้ เพิ่มโซนใหม่แทน" } };
  if (error?.code === "P0007") return { message: CANCELLED };
  return { message: dbErrorMessage(error) };
}

function optionalId(formData: FormData, key: string) {
  const value = formData.get(key);
  if (!value) return { ok: true as const, id: null };
  const parsed = uuid.safeParse(value);
  return parsed.success ? { ok: true as const, id: parsed.data } : { ok: false as const, id: null };
}

export async function saveEvent(_: ActionState, formData: FormData): Promise<ActionState> {
  const { denied, access } = await owner(formData);
  if (denied) return denied;
  const id = optionalId(formData, "id");
  if (!id.ok) return { message: "ข้อมูลไม่ถูกต้อง" };
  const fields = Object.fromEntries(formData);
  const parsed = eventSchema.safeParse(fields);
  const zone = id.id ? null : eventZoneSchema.safeParse(fields);
  if (!parsed.success || (zone && !zone.success)) return { errors: { ...(parsed.success ? {} : fieldErrors(parsed.error)), ...(zone && !zone.success ? fieldErrors(zone.error) : {}) } };
  const checked = await validateShopImage(formData.get("poster"), "poster");
  if (checked.error) return { errors: { poster: checked.error } };
  const d = parsed.data;
  const tz = access.shop.timezone;
  const startsAt = zonedTime(d.date, d.startTime, tz);
  const doorsOpenAt = d.doorsOpen === null ? null : zonedTime(d.doorsOpen <= d.startTime ? d.date : addDays(d.date, -1), d.doorsOpen, tz);
  if (!id.id && startsAt.getTime() <= Date.now()) return { errors: { date: "เวลาเริ่มงานต้องอยู่ในอนาคต" } };
  const at = (value: string | null) => (value ? zonedTime(value.slice(0, 10), value.slice(11), tz) : null);
  const bookingOpensAt = at(d.bookingOpens);
  const bookingClosesAt = at(d.bookingCloses);
  if (bookingClosesAt && bookingClosesAt > startsAt) return { errors: { bookingCloses: "ต้องปิดรับจองก่อนหรือตอนเริ่มงาน" } };
  if (bookingOpensAt && bookingClosesAt && bookingOpensAt >= bookingClosesAt) return { errors: { bookingCloses: "เวลาปิดรับจองต้องหลังเวลาเปิดจอง" } };
  if (zone?.success && zone.data.deposit > 0 && !access.shop.deposits_enabled) return { errors: { deposit: "เปิดรับมัดจำผ่าน QR ที่หน้าข้อมูลร้านก่อน" } };

  const storage = access.supabase.storage.from("event-posters");
  const posterPath = checked.file ? `${access.shop.id}/${randomUUID()}.${POSTER_TYPES[checked.file.type]}` : null;
  if (checked.file && posterPath) {
    const { error: uploadError } = await storage.upload(posterPath, checked.file, { contentType: checked.file.type, cacheControl: "31536000", upsert: false });
    if (uploadError) return { message: "อัปโหลดโปสเตอร์ไม่สำเร็จ" };
  }
  const removePoster = formData.get("removePoster") === "on";
  const row = {
    title: d.title,
    description: d.description,
    starts_at: startsAt.toISOString(),
    doors_open_at: doorsOpenAt?.toISOString() ?? null,
    booking_opens_at: bookingOpensAt?.toISOString() ?? null,
    booking_closes_at: bookingClosesAt?.toISOString() ?? null,
    venue_name: d.venueName,
    venue_address: d.venueAddress,
    venue_map_url: d.venueMapUrl,
    active: d.active,
    ...(posterPath ? { poster_path: posterPath } : removePoster ? { poster_path: null } : {}),
  };

  if (id.id) {
    const { data: before } = await access.supabase.from("events").select("poster_path").eq("id", id.id).eq("shop_id", access.shop.id).maybeSingle<{ poster_path: string | null }>();
    const { error } = await access.supabase.from("events").update(row).eq("id", id.id).eq("shop_id", access.shop.id);
    if (error) {
      if (posterPath) await storage.remove([posterPath]);
      return { message: error.code === "P0007" ? CANCELLED : dbErrorMessage(error) };
    }
    if (before?.poster_path && (posterPath || removePoster)) await storage.remove([before.poster_path]);
    refresh(access.shop.slug);
    return { ok: true, message: "บันทึกแล้ว" };
  }

  const { data: created, error } = await access.supabase.from("events").insert({ ...row, shop_id: access.shop.id }).select("id").single<{ id: string }>();
  if (error || !created) {
    if (posterPath) await storage.remove([posterPath]);
    return { message: dbErrorMessage(error) };
  }
  if (!zone?.success) return { message: "ข้อมูลไม่ถูกต้อง" };
  const { error: zoneError } = await access.supabase.from("event_zones").insert({
    shop_id: access.shop.id,
    event_id: created.id,
    name: zone.data.zoneName,
    kind: zone.data.kind,
    table_count: zone.data.tableCount,
    max_party_size: zone.data.maxPartySize,
    deposit_satang: zone.data.deposit,
  });
  if (zoneError) {
    await access.supabase.from("events").delete().eq("id", created.id).eq("shop_id", access.shop.id);
    if (posterPath) await storage.remove([posterPath]);
    return { message: dbErrorMessage(zoneError) };
  }
  refresh(access.shop.slug);
  return { ok: true, message: "เพิ่มงานแล้ว" };
}

export async function saveZone(_: ActionState, formData: FormData): Promise<ActionState> {
  const { denied, access } = await owner(formData);
  if (denied) return denied;
  const id = optionalId(formData, "id");
  const eventId = uuid.safeParse(formData.get("eventId"));
  if (!id.ok || !eventId.success) return { message: "ข้อมูลไม่ถูกต้อง" };
  const parsed = eventZoneSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const z0 = parsed.data;
  if (z0.deposit > 0 && !access.shop.deposits_enabled) return { errors: { deposit: "เปิดรับมัดจำผ่าน QR ที่หน้าข้อมูลร้านก่อน" } };
  const row = { name: z0.zoneName, kind: z0.kind, table_count: z0.tableCount, max_party_size: z0.maxPartySize, deposit_satang: z0.deposit, min_spend_satang: z0.kind === "table" ? z0.minSpend : 0 };
  const { error } = id.id
    ? await access.supabase.from("event_zones").update(row).eq("id", id.id).eq("event_id", eventId.data).eq("shop_id", access.shop.id)
    : await access.supabase.from("event_zones").insert({ ...row, shop_id: access.shop.id, event_id: eventId.data });
  if (error) return zoneFailure(error, z0.kind);
  refresh(access.shop.slug);
  return { ok: true, message: id.id ? "บันทึกแล้ว" : "เพิ่มโซนแล้ว" };
}

export async function cancelEvent(_: ActionState, formData: FormData): Promise<ActionState> {
  const { denied, access } = await owner(formData);
  if (denied) return denied;
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) return { message: "ข้อมูลไม่ถูกต้อง" };
  if (formData.get("confirm") !== "on") return { errors: { confirm: "ติ๊กยืนยันก่อนยกเลิกงาน" } };
  const { data, error } = await access.supabase.rpc("cancel_event", { p_event: id.data });
  if (error) return { message: error.code === "P0002" ? "งานเริ่มไปแล้ว ยกเลิกทั้งงานไม่ได้" : dbErrorMessage(error) };
  refresh(access.shop.slug);
  return { ok: true, message: `ยกเลิกงานแล้ว ยกเลิกการจอง ${Number(data ?? 0)} รายการ` };
}

export async function saveDiscountCode(_: ActionState, formData: FormData): Promise<ActionState> {
  const { denied, access } = await owner(formData);
  if (denied) return denied;
  const eventId = uuid.safeParse(formData.get("eventId"));
  const parsed = discountCodeSchema.safeParse(Object.fromEntries(formData));
  if (!eventId.success) return { message: "ข้อมูลไม่ถูกต้อง" };
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const d = parsed.data;
  if (d.kind === "percent" && (!Number.isInteger(d.value) || d.value > 100)) return { errors: { value: "เปอร์เซ็นต์ต้องเป็นจำนวนเต็ม 1–100" } };
  const value = d.kind === "percent" ? d.value : Math.round(d.value * 100);
  if (d.kind === "amount" && (Math.abs(d.value * 100 - value) > 1e-6 || value > 100_000_000)) return { errors: { value: "กรอกจำนวนเงินไม่เกิน 2 ตำแหน่งทศนิยมและไม่เกิน 1,000,000 บาท" } };
  const expiresAt = d.expires ? zonedTime(d.expires.slice(0, 10), d.expires.slice(11), access.shop.timezone).toISOString() : null;
  const { error } = await access.supabase.from("event_discount_codes").insert({ shop_id: access.shop.id, event_id: eventId.data, code: d.code, kind: d.kind, value, max_uses: d.maxUses, expires_at: expiresAt });
  if (error) return error.code === "23505" ? { errors: { code: "งานนี้มีโค้ดนี้แล้ว" } } : { message: dbErrorMessage(error) };
  refresh(access.shop.slug);
  return { ok: true, message: `เพิ่มโค้ด ${d.code} แล้ว` };
}

export async function setDiscountActive(slug: string, id: string, active: boolean): Promise<OpsResult> {
  const { supabase, shop, role } = await getShopAccess(slug);
  if (shop.type !== "event" || !canManageShop(role) || !uuid.safeParse(id).success) return { ok: false, message: "ไม่มีสิทธิ์" };
  const { error, count } = await supabase.from("event_discount_codes").update({ active }, { count: "exact" }).eq("id", id).eq("shop_id", shop.id);
  if (error) return { ok: false, message: dbErrorMessage(error) };
  if (!count) return { ok: false, message: "ไม่พบโค้ด" };
  refresh(slug);
  return { ok: true };
}

export async function deleteZone(_: ActionState, formData: FormData): Promise<ActionState> {
  const { denied, access } = await owner(formData);
  if (denied) return denied;
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) return { message: "ข้อมูลไม่ถูกต้อง" };
  const { error, count } = await access.supabase.from("event_zones").delete({ count: "exact" }).eq("id", id.data).eq("shop_id", access.shop.id);
  if (error) return { message: error.code === "23503" ? "โซนนี้มีการจองแล้ว ลบไม่ได้ ลดจำนวนโต๊ะหรือซ่อนงานแทน" : dbErrorMessage(error) };
  if (!count) return { message: "ไม่พบโซน" };
  refresh(access.shop.slug);
  return { ok: true, message: "ลบโซนแล้ว" };
}

export async function setReservationStatus(slug: string, id: string, status: string): Promise<OpsResult> {
  const { supabase, shop, role } = await getShopAccess(slug);
  const s = z.enum(RESERVATION_STATUSES).safeParse(status);
  if (shop.type !== "event" || role === "kitchen" || !uuid.safeParse(id).success || !s.success) return { ok: false, message: "ข้อมูลไม่ถูกต้อง" };
  const { error, count } = await supabase.from("event_reservations").update({ status: s.data }, { count: "exact" }).eq("id", id).eq("shop_id", shop.id);
  if (error) return { ok: false, message: error.code === "P0001" ? "เปลี่ยนเป็นสถานะนี้ไม่ได้" : dbErrorMessage(error) };
  if (!count) return { ok: false, message: "ไม่พบรายการ" };
  refresh(slug);
  return { ok: true };
}

export async function checkInReservation(slug: string, id: string, people: number): Promise<OpsResult> {
  const { supabase, shop, role } = await getShopAccess(slug);
  if (shop.type !== "event" || role === "kitchen" || !uuid.safeParse(id).success || !Number.isInteger(people) || people < 1 || people > 50) return { ok: false, message: "ข้อมูลไม่ถูกต้อง" };
  const { error } = await supabase.rpc("check_in_event_reservation", { p_reservation: id, p_people: people });
  if (error) return { ok: false, message: error.code === "P0020" ? "จำนวนคนเกินที่จองไว้ อาจมีคนเช็คอินจากอีกเครื่องไปแล้ว" : error.code === "P0001" ? "ตั๋วนี้เช็คอินไม่ได้" : dbErrorMessage(error) };
  refresh(slug);
  return { ok: true };
}

const walkInSchema = z.object({
  eventId: z.string().uuid(),
  zoneId: z.string().uuid(),
  partySize: z.coerce.number().int().min(1).max(50),
  name: z.string().trim().min(1, "กรอกชื่อ").max(60, "ยาวไม่เกิน 60 ตัวอักษร"),
  phone: z.string().trim().max(20).default(""),
});

export async function addEventWalkIn(slug: string, input: unknown): Promise<OpsResult> {
  const { supabase, shop, role } = await getShopAccess(slug);
  if (shop.type !== "event" || role === "kitchen") return { ok: false, message: "ไม่มีสิทธิ์" };
  const parsed = walkInSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "ข้อมูลไม่ถูกต้อง" };
  const d = parsed.data;
  const phone = d.phone ? normalizeCustomerPhone(d.phone) : null;
  if (d.phone && !phone) return { ok: false, message: "เบอร์โทรไม่ถูกต้อง" };
  const { error } = await supabase.rpc("create_event_walk_in", { p_shop: shop.id, p_event: d.eventId, p_zone: d.zoneId, p_party_size: d.partySize, p_name: d.name, p_phone: phone });
  if (error) {
    const known: Record<string, string> = { P0017: "โซนนี้เต็มแล้ว", P0015: "จำนวนคนเกินที่โซนนี้รับได้ต่อการจอง", P0006: "งานหรือโซนนี้รับ walk-in ไม่ได้แล้ว" };
    return { ok: false, message: known[error.code] ?? dbErrorMessage(error) };
  }
  refresh(slug);
  return { ok: true };
}

export async function moveReservation(slug: string, id: string, zoneId: string, partySize: number): Promise<OpsResult> {
  const { supabase, shop, role } = await getShopAccess(slug);
  if (shop.type !== "event" || role === "kitchen" || !uuid.safeParse(id).success || !uuid.safeParse(zoneId).success || !Number.isInteger(partySize) || partySize < 1 || partySize > 50) return { ok: false, message: "ข้อมูลไม่ถูกต้อง" };
  const { error } = await supabase.rpc("staff_update_event_reservation", { p_reservation: id, p_zone: zoneId, p_party_size: partySize });
  if (error) {
    const known: Record<string, string> = { P0021: "ราคาไม่เท่าเดิม ย้ายไม่ได้ ให้ยกเลิกแล้วจองใหม่", P0017: "โซนนี้เต็มแล้ว", P0015: "จำนวนคนเกินที่โซนนี้รับได้ต่อการจอง", P0007: "รายการนี้แก้ไขไม่ได้แล้ว" };
    return { ok: false, message: known[error.code] ?? dbErrorMessage(error) };
  }
  refresh(slug);
  return { ok: true };
}

export async function setReservationTable(slug: string, id: string, label: string): Promise<OpsResult> {
  const { supabase, shop, role } = await getShopAccess(slug);
  const value = label.trim();
  if (shop.type !== "event" || role === "kitchen" || !uuid.safeParse(id).success || value.length > 20) return { ok: false, message: "เลขโต๊ะยาวไม่เกิน 20 ตัวอักษร" };
  const { error, count } = await supabase.from("event_reservations").update({ table_label: value || null }, { count: "exact" }).eq("id", id).eq("shop_id", shop.id);
  if (error) return { ok: false, message: dbErrorMessage(error) };
  if (!count) return { ok: false, message: "ไม่พบรายการ" };
  refresh(slug);
  return { ok: true };
}

const pinSchema = z.object({
  eventId: uuid,
  zoneId: uuid,
  label: z.string().trim().min(1, "ใส่เลขโต๊ะ").max(20, "เลขโต๊ะยาวไม่เกิน 20 ตัวอักษร"),
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
});

async function ownerOf(slug: string) {
  const access = await getShopAccess(slug);
  return canManageShop(access.role) && access.shop.type === "event" ? access : null;
}

export async function uploadFloorPlan(_: ActionState, formData: FormData): Promise<ActionState> {
  const { denied, access } = await owner(formData);
  if (denied) return denied;
  const eventId = uuid.safeParse(formData.get("eventId"));
  if (!eventId.success) return { message: "ข้อมูลไม่ถูกต้อง" };
  const checked = await validateShopImage(formData.get("plan"), "poster");
  if (checked.error) return { errors: { plan: checked.error.replace("โปสเตอร์", "แผนผัง") } };
  if (!checked.file) return { errors: { plan: "เลือกรูปแผนผังร้าน" } };
  const { data: before } = await access.supabase.from("events").select("floor_plan_path, cancelled_at").eq("id", eventId.data).eq("shop_id", access.shop.id).maybeSingle<{ floor_plan_path: string | null; cancelled_at: string | null }>();
  if (!before) return { message: "ไม่พบงาน" };
  if (before.cancelled_at) return { message: CANCELLED };
  const storage = access.supabase.storage.from("event-posters");
  const path = `${access.shop.id}/plan-${randomUUID()}.${POSTER_TYPES[checked.file.type]}`;
  const { error: uploadError } = await storage.upload(path, checked.file, { contentType: checked.file.type, cacheControl: "31536000", upsert: false });
  if (uploadError) return { message: "อัปโหลดรูปไม่สำเร็จ ลองใหม่อีกครั้ง" };
  const { error } = await access.supabase.from("events").update({ floor_plan_path: path }).eq("id", eventId.data).eq("shop_id", access.shop.id);
  if (error) {
    await storage.remove([path]);
    return { message: dbErrorMessage(error) };
  }
  if (before.floor_plan_path) await storage.remove([before.floor_plan_path]);
  refresh(access.shop.slug);
  return { ok: true, message: "บันทึกแผนผังแล้ว แตะบนรูปเพื่อวางโต๊ะ" };
}

export async function removeFloorPlan(slug: string, eventId: string): Promise<OpsResult> {
  const access = await ownerOf(slug);
  if (!access || !uuid.safeParse(eventId).success) return { ok: false, message: "ไม่มีสิทธิ์จัดการร้านนี้" };
  const { data: before } = await access.supabase.from("events").select("floor_plan_path").eq("id", eventId).eq("shop_id", access.shop.id).maybeSingle<{ floor_plan_path: string | null }>();
  if (!before?.floor_plan_path) return { ok: true };
  const { error: pinError } = await access.supabase.from("event_tables").delete().eq("event_id", eventId).eq("shop_id", access.shop.id);
  if (pinError) return { ok: false, message: dbErrorMessage(pinError) };
  const { error } = await access.supabase.from("events").update({ floor_plan_path: null }).eq("id", eventId).eq("shop_id", access.shop.id);
  if (error) return { ok: false, message: dbErrorMessage(error) };
  await access.supabase.storage.from("event-posters").remove([before.floor_plan_path]);
  refresh(slug);
  return { ok: true };
}

export async function addTablePin(slug: string, input: unknown): Promise<OpsResult> {
  const access = await ownerOf(slug);
  if (!access) return { ok: false, message: "ไม่มีสิทธิ์จัดการร้านนี้" };
  const parsed = pinSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "ข้อมูลไม่ถูกต้อง" };
  const p = parsed.data;
  const { error } = await access.supabase.from("event_tables").insert({ shop_id: access.shop.id, event_id: p.eventId, zone_id: p.zoneId, label: p.label, x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 });
  if (error) return { ok: false, message: error.code === "23505" ? `มีโต๊ะ ${p.label} ในงานนี้แล้ว` : error.code === "42501" ? "วางโต๊ะได้เฉพาะโซนแบบโต๊ะของงานนี้" : dbErrorMessage(error) };
  refresh(slug);
  return { ok: true };
}

export async function deleteTablePin(slug: string, id: string): Promise<OpsResult> {
  const access = await ownerOf(slug);
  if (!access || !uuid.safeParse(id).success) return { ok: false, message: "ไม่มีสิทธิ์จัดการร้านนี้" };
  const { error } = await access.supabase.from("event_tables").delete().eq("id", id).eq("shop_id", access.shop.id);
  if (error) return { ok: false, message: dbErrorMessage(error) };
  refresh(slug);
  return { ok: true };
}

export async function copyFloorPlan(slug: string, fromEventId: string, toEventId: string): Promise<OpsResult> {
  const access = await ownerOf(slug);
  if (!access || !uuid.safeParse(fromEventId).success || !uuid.safeParse(toEventId).success || fromEventId === toEventId) return { ok: false, message: "ข้อมูลไม่ถูกต้อง" };
  const db = access.supabase;
  const [{ data: source }, { data: target }] = await Promise.all([
    db.from("events").select("floor_plan_path, event_zones(id, name, kind), event_tables(zone_id, label, x, y)").eq("id", fromEventId).eq("shop_id", access.shop.id).maybeSingle<{ floor_plan_path: string | null; event_zones: { id: string; name: string; kind: string }[]; event_tables: { zone_id: string; label: string; x: number; y: number }[] }>(),
    db.from("events").select("floor_plan_path, cancelled_at, event_zones(id, name, kind)").eq("id", toEventId).eq("shop_id", access.shop.id).maybeSingle<{ floor_plan_path: string | null; cancelled_at: string | null; event_zones: { id: string; name: string; kind: string }[] }>(),
  ]);
  if (!source?.floor_plan_path || !target) return { ok: false, message: "ไม่พบแผนผังที่จะคัดลอก" };
  if (target.cancelled_at) return { ok: false, message: CANCELLED };
  if (target.floor_plan_path) return { ok: false, message: "งานนี้มีแผนผังแล้ว ลบแผนผังเดิมก่อน" };
  const storage = db.storage.from("event-posters");
  const path = `${access.shop.id}/plan-${randomUUID()}.${source.floor_plan_path.split(".").pop()}`;
  const original = await fetch(storage.getPublicUrl(source.floor_plan_path).data.publicUrl).catch(() => null);
  const type = original?.headers.get("content-type") ?? "";
  if (!original?.ok || !POSTER_TYPES[type]) return { ok: false, message: "คัดลอกรูปแผนผังไม่สำเร็จ ลองอัปโหลดใหม่" };
  const { error: copyError } = await storage.upload(path, await original.blob(), { contentType: type, cacheControl: "31536000", upsert: false });
  if (copyError) return { ok: false, message: "คัดลอกรูปแผนผังไม่สำเร็จ ลองอัปโหลดใหม่" };
  const { error } = await db.from("events").update({ floor_plan_path: path }).eq("id", toEventId).eq("shop_id", access.shop.id);
  if (error) {
    await storage.remove([path]);
    return { ok: false, message: dbErrorMessage(error) };
  }
  const zoneByName = new Map(target.event_zones.filter((z) => z.kind === "table").map((z) => [z.name, z.id]));
  const nameOf = new Map(source.event_zones.map((z) => [z.id, z.name]));
  const pins = source.event_tables.flatMap((t) => {
    const zoneId = zoneByName.get(nameOf.get(t.zone_id) ?? "");
    return zoneId ? [{ shop_id: access.shop.id, event_id: toEventId, zone_id: zoneId, label: t.label, x: t.x, y: t.y }] : [];
  });
  if (pins.length) {
    const { error: pinError } = await db.from("event_tables").insert(pins);
    if (pinError) return { ok: false, message: dbErrorMessage(pinError) };
  }
  refresh(slug);
  return { ok: true };
}

export async function recordBillCredit(slug: string, id: string, amountSatang: number): Promise<{ ok: boolean; message: string }> {
  const { supabase, shop, role } = await getShopAccess(slug);
  if (shop.type !== "event" || role === "kitchen" || !uuid.safeParse(id).success || !z.number().int().positive().safeParse(amountSatang).success) return { ok: false, message: "ยอดไม่ถูกต้อง" };
  const { error } = await supabase.rpc("use_event_bill_credit", { p_reservation: id, p_amount: amountSatang });
  if (error) return { ok: false, message: error.code === "P0026" ? "ยอดเกินมัดจำที่เหลือ" : error.code === "P0007" ? "โต๊ะนี้ไม่มีมัดจำหักบิล" : dbErrorMessage(error) };
  revalidatePath(`/dashboard/${slug}/check-in`);
  revalidatePath(`/dashboard/${slug}/events`);
  return { ok: true, message: "บันทึกหักบิลแล้ว" };
}
