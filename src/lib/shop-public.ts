import "server-only";
import { connection } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { availableStarts, zonedTime, type Interval } from "@/lib/booking/availability";
import type { ShopType } from "@/lib/auth";

export type PublicShop = {
  id: string;
  slug: string;
  type: ShopType;
  name: string;
  address: string | null;
  phone: string | null;
  logo_path: string | null;
  banner_path: string | null;
  timezone: string;
  cancel_before_hours: number;
  slot_step_min: number;
  booking_lead_min: number;
  booking_days_ahead: number;
  deposits_enabled: boolean;
  liff_id: string | null;
  liff_channel_id: string | null;
};

export type Hours = { weekday: number; opens: string; closes: string };

export async function getPublicShop(slug: string) {
  await connection();
  const { data } = await supabaseAdmin()
    .from("shops")
    .select("id, slug, type, name, address, phone, logo_path, banner_path, timezone, cancel_before_hours, slot_step_min, booking_lead_min, booking_days_ahead, deposits_enabled, liff_id, liff_channel_id")
    .eq("slug", slug)
    .eq("active", true)
    .maybeSingle<PublicShop>();
  return data;
}

export function localDate(at: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

export function weekdayOf(date: string) {
  return new Date(`${date}T12:00:00Z`).getUTCDay();
}

export function addDays(date: string, n: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export async function getHours(shopId: string) {
  const db = supabaseAdmin();
  const [{ data: hours }, { data: closures }] = await Promise.all([
    db.from("opening_hours").select("weekday, opens, closes").eq("shop_id", shopId),
    db.from("shop_closures").select("day").eq("shop_id", shopId).gte("day", new Date().toISOString().slice(0, 10)),
  ]);
  return { hours: (hours ?? []) as Hours[], closed: new Set((closures ?? []).map((c: { day: string }) => c.day)) };
}

export async function bookableDates(shop: PublicShop) {
  const { hours, closed } = await getHours(shop.id);
  const today = localDate(new Date(), shop.timezone);
  return Array.from({ length: shop.booking_days_ahead + 1 }, (_, i) => addDays(today, i)).map((date) => ({
    date,
    open: !closed.has(date) && hours.some((h) => h.weekday === weekdayOf(date)),
  }));
}

export async function getBookingCatalog(shopId: string) {
  const db = supabaseAdmin();
  const [{ data: services }, { data: staff }, { data: links }, { data: referenceFlags }] = await Promise.all([
    db.from("services").select("id, name, description, duration_min, price_satang, deposit_satang").eq("shop_id", shopId).eq("active", true).order("sort").order("name"),
    db.from("staff").select("id, name, title").eq("shop_id", shopId).eq("active", true).order("sort").order("name"),
    db.from("staff_services").select("staff_id, service_id").eq("shop_id", shopId),
    db.from("services").select("id, accepts_reference_photo").eq("shop_id", shopId).eq("active", true),
  ]);
  const referenceFlagsByService = new Map(((referenceFlags ?? []) as { id: string; accepts_reference_photo: boolean }[]).map((service) => [service.id, service.accepts_reference_photo]));
  return {
    services: (services ?? []).map((service) => ({ ...service, accepts_reference_photo: referenceFlagsByService.get(service.id) ?? false })),
    staff: (staff ?? []).map((s) => ({
      ...s,
      serviceIds: (links ?? []).filter((l) => l.staff_id === s.id).map((l) => l.service_id as string),
    })),
  };
}

export async function slotsFor(shop: PublicShop, serviceId: string, staffId: string, date: string, ignoreBookingId?: string) {
  const db = supabaseAdmin();
  const [{ data: svc }, { data: link }, { hours, closed }, { data: staff }] = await Promise.all([
    db.from("services").select("duration_min").eq("id", serviceId).eq("shop_id", shop.id).eq("active", true).maybeSingle<{ duration_min: number }>(),
    db.from("staff_services").select("staff_id").eq("staff_id", staffId).eq("service_id", serviceId).eq("shop_id", shop.id).maybeSingle(),
    getHours(shop.id),
    db.from("staff").select("weekly_hours_enabled").eq("id", staffId).eq("shop_id", shop.id).eq("active", true).maybeSingle<{ weekly_hours_enabled: boolean }>(),
  ]);
  const shopDay = hours.find((h) => h.weekday === weekdayOf(date));
  if (!svc || !link || !staff || !shopDay || closed.has(date)) return [];
  const { data: staffDay } = staff.weekly_hours_enabled
    ? await db.from("staff_weekly_hours").select("opens, closes").eq("shop_id", shop.id).eq("staff_id", staffId).eq("weekday", weekdayOf(date)).maybeSingle<{ opens: string; closes: string }>()
    : { data: null };
  if (staff.weekly_hours_enabled && !staffDay) return [];
  const opens = staffDay && staffDay.opens > shopDay.opens ? staffDay.opens : shopDay.opens;
  const closes = staffDay && staffDay.closes < shopDay.closes ? staffDay.closes : shopDay.closes;
  if (opens >= closes) return [];

  const dayStart = zonedTime(date, "00:00", shop.timezone);
  const dayEnd = zonedTime(addDays(date, 1), "00:00", shop.timezone);
  const { data: rows } = await db.rpc("staff_busy", {
    p_staff: staffId,
    p_from: dayStart.toISOString(),
    p_to: dayEnd.toISOString(),
    p_ignore: ignoreBookingId ?? null,
  });
  const busy: Interval[] = ((rows ?? []) as { starts_at: string; ends_at: string }[]).map((r) => ({
    start: new Date(r.starts_at),
    end: new Date(r.ends_at),
  }));
  return availableStarts({
    date,
    timeZone: shop.timezone,
    opens: opens.slice(0, 5),
    closes: closes.slice(0, 5),
    durationMin: svc.duration_min,
    stepMin: shop.slot_step_min,
    busy,
    now: new Date(),
    leadMin: shop.booking_lead_min,
  }).map((d) => d.toISOString());
}

export async function getFoodCatalog(shop: PublicShop) {
  const db = supabaseAdmin();
  const [{ data: menu }, { data: cfg }, { hours, closed }] = await Promise.all([
    db.from("menu_items").select("id, name, description, price_satang, sold_out").eq("shop_id", shop.id).eq("active", true).order("sort").order("name"),
    db.from("pickup_settings").select("interval_min, capacity, lead_min").eq("shop_id", shop.id).maybeSingle<{ interval_min: number; capacity: number; lead_min: number }>(),
    getHours(shop.id),
  ]);
  const today = localDate(new Date(), shop.timezone);
  const day = hours.find((h) => h.weekday === weekdayOf(today));
  let slots: { at: string; left: number }[] = [];
  if (cfg && day && !closed.has(today)) {
    const starts = availableStarts({
      date: today,
      timeZone: shop.timezone,
      opens: day.opens.slice(0, 5),
      closes: day.closes.slice(0, 5),
      durationMin: cfg.interval_min,
      stepMin: cfg.interval_min,
      busy: [],
      now: new Date(),
      leadMin: cfg.lead_min,
    });
    const { data: taken } = await db
      .from("orders")
      .select("pickup_at")
      .eq("shop_id", shop.id)
      .neq("status", "cancelled")
      .in("pickup_at", starts.map((d) => d.toISOString()));
    slots = starts.map((d) => {
      const used = (taken ?? []).filter((o) => new Date(o.pickup_at).getTime() === d.getTime()).length;
      return { at: d.toISOString(), left: Math.max(cfg.capacity - used, 0) };
    });
  }
  return { menu: menu ?? [], slots };
}
