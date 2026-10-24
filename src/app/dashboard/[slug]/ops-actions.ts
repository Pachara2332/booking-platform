"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getShopAccess } from "@/lib/auth";
import { dbErrorMessage } from "@/lib/action";
import { customerErrorMessage } from "@/lib/customer-errors";

export type OpsResult = { ok: true } | { ok: false; message: string };

const uuid = z.string().uuid();
const BOOKING_STATUSES = ["confirmed", "arrived", "completed", "no_show", "cancelled"] as const;
const ORDER_STATUSES = ["wait", "cooking", "ready", "picked"] as const;

export async function setBookingStatus(slug: string, id: string, status: string): Promise<OpsResult> {
  const { supabase, shop, role } = await getShopAccess(slug);
  if (role === "kitchen") return { ok: false, message: "ไม่มีสิทธิ์" };
  const s = z.enum(BOOKING_STATUSES).safeParse(status);
  if (!uuid.safeParse(id).success || !s.success) return { ok: false, message: "ข้อมูลไม่ถูกต้อง" };
  const { error, count } = await supabase.from("bookings").update({ status: s.data }, { count: "exact" }).eq("id", id).eq("shop_id", shop.id);
  if (error) return { ok: false, message: error.code === "P0001" ? "เปลี่ยนเป็นสถานะนี้ไม่ได้" : dbErrorMessage(error) };
  if (!count) return { ok: false, message: "ไม่พบรายการ" };
  revalidatePath(`/dashboard/${slug}/bookings`);
  return { ok: true };
}

const walkinSchema = z.object({
  staffId: z.string().uuid(),
  serviceId: z.string().uuid(),
  startsAt: z.string().datetime({ offset: true }),
  name: z.string().trim().max(60).default(""),
});

export async function addWalkin(slug: string, input: unknown): Promise<OpsResult> {
  const { supabase, shop, role } = await getShopAccess(slug);
  if (role === "kitchen" || shop.type === "food") return { ok: false, message: "ไม่มีสิทธิ์" };
  const parsed = walkinSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "ข้อมูลไม่ถูกต้อง" };
  const { data: svc } = await supabase
    .from("services")
    .select("duration_min, price_satang")
    .eq("id", parsed.data.serviceId)
    .eq("shop_id", shop.id)
    .maybeSingle<{ duration_min: number; price_satang: number }>();
  if (!svc) return { ok: false, message: "ไม่พบบริการ" };
  const starts = new Date(parsed.data.startsAt);
  const { error } = await supabase.from("bookings").insert({
    shop_id: shop.id,
    staff_id: parsed.data.staffId,
    service_id: parsed.data.serviceId,
    starts_at: starts.toISOString(),
    ends_at: new Date(starts.getTime() + svc.duration_min * 60000).toISOString(),
    status: "confirmed",
    source: "walkin",
    walkin_name: parsed.data.name || null,
    price_satang: svc.price_satang,
    code: "W" + Math.random().toString(36).slice(2, 7).toUpperCase(),
  });
  if (error) return { ok: false, message: error.code === "23P01" ? customerErrorMessage(error) : dbErrorMessage(error) };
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
