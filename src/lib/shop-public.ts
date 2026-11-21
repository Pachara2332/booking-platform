import "server-only";
import { cache } from "react";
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
  cancel_policy?: string | null;
  slot_step_min: number;
  booking_lead_min: number;
  booking_days_ahead: number;
  deposits_enabled: boolean;
  payment_qr_path: string | null;
  liff_id: string | null;
  liff_channel_id: string | null;
  theme?: { brand?: string } | null;
};

export type Hours = { weekday: number; opens: string; closes: string; is_24_hours: boolean };

export const getPublicShop = cache(async (slug: string) => {
  await connection();
  const { data } = await supabaseAdmin()
    .from("shops")
    .select("id, slug, type, name, address, phone, logo_path, banner_path, timezone, payment_qr_path, cancel_before_hours, cancel_policy, slot_step_min, booking_lead_min, booking_days_ahead, deposits_enabled, liff_id, liff_channel_id, theme")
    .eq("slug", slug)
    .eq("active", true)
    .maybeSingle<PublicShop>();
  return data;
});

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

export const getHours = cache(async (shopId: string, fromDay = new Date().toISOString().slice(0, 10)) => {
  const db = supabaseAdmin();
  const [{ data: hours }, { data: closures }] = await Promise.all([
    db.from("opening_hours").select("weekday, opens, closes, is_24_hours").eq("shop_id", shopId),
    db.from("shop_closures").select("day").eq("shop_id", shopId).gte("day", fromDay),
  ]);
  return { hours: (hours ?? []) as Hours[], closed: new Set((closures ?? []).map((c: { day: string }) => c.day)) };
});

export async function bookableDates(shop: PublicShop) {
  const today = localDate(new Date(), shop.timezone);
  const { hours, closed } = await getHours(shop.id, today);
  return Array.from({ length: shop.booking_days_ahead + 1 }, (_, i) => addDays(today, i)).map((date) => ({
    date,
    open: !closed.has(date) && hours.some((h) => h.weekday === weekdayOf(date)),
  }));
}

function itemPhotoUrl(path: string | null) {
  return path ? supabaseAdmin().storage.from("item-photos").getPublicUrl(path).data.publicUrl : null;
}

export async function getBookingCatalog(shopId: string) {
  const db = supabaseAdmin();
  const [{ data: services }, { data: staff }, { data: links }, { data: referenceFlags }] = await Promise.all([
    db.from("services").select("id, name, category, description, duration_min, price_satang, deposit_satang, photo_path").eq("shop_id", shopId).eq("active", true).order("sort").order("name"),
    db.from("staff").select("id, name, title").eq("shop_id", shopId).eq("active", true).order("sort").order("name"),
    db.from("staff_services").select("staff_id, service_id").eq("shop_id", shopId),
    db.from("services").select("id, accepts_reference_photo").eq("shop_id", shopId).eq("active", true),
  ]);
  const referenceFlagsByService = new Map(((referenceFlags ?? []) as { id: string; accepts_reference_photo: boolean }[]).map((service) => [service.id, service.accepts_reference_photo]));
  return {
    services: (services ?? []).map(({ photo_path, ...service }) => ({ ...service, photo_url: itemPhotoUrl(photo_path), accepts_reference_photo: referenceFlagsByService.get(service.id) ?? false })),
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
    getHours(shop.id, date),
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

type OptionRow = { id: string; name: string; sort: number; created_at: string };
const bySort = (a: OptionRow, b: OptionRow) => a.sort - b.sort || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);

export function menuOptions(groups: (OptionRow & { min_select: number; max_select: number; menu_option_choices: (OptionRow & { price_delta_satang: number; sold_out: boolean })[] | null })[]) {
  return [...groups].sort(bySort).map((g) => ({
    id: g.id,
    name: g.name,
    min: g.min_select,
    max: g.max_select,
    choices: [...(g.menu_option_choices ?? [])].sort(bySort).map((c) => ({ id: c.id, name: c.name, price_satang: c.price_delta_satang, sold_out: c.sold_out })),
  }));
}

export async function getFoodCatalog(shop: PublicShop) {
  const db = supabaseAdmin();
  const [{ data: menu }, { data: cfg }, { hours, closed }] = await Promise.all([
    db.from("menu_items").select("id, name, description, price_satang, sold_out, photo_path, menu_option_groups(id, name, min_select, max_select, sort, created_at, menu_option_choices(id, name, price_delta_satang, sold_out, sort, created_at))").eq("shop_id", shop.id).eq("active", true).order("sort").order("name"),
    db.from("pickup_settings").select("interval_min, capacity, lead_min").eq("shop_id", shop.id).maybeSingle<{ interval_min: number; capacity: number; lead_min: number }>(),
    getHours(shop.id, addDays(localDate(new Date(), shop.timezone), -1)),
  ]);
  const now = new Date();
  const today = localDate(now, shop.timezone);
  const horizon = now.getTime() + 24 * 60 * 60_000;
  const starts: Date[] = [];
  if (cfg) {
    for (const offset of [-1, 0, 1]) {
      const date = addDays(today, offset);
      const day = hours.find((h) => h.weekday === weekdayOf(date));
      if (!day || closed.has(date)) continue;
      starts.push(...availableStarts({
        date,
        timeZone: shop.timezone,
        opens: day.opens.slice(0, 5),
        closes: day.closes.slice(0, 5),
        allDay: day.is_24_hours,
        durationMin: cfg.interval_min,
        stepMin: cfg.interval_min,
        busy: [],
        now,
        leadMin: cfg.lead_min,
      }).filter((d) => d.getTime() <= horizon));
    }
  }
  const unique = [...new Map(starts.map((d) => [d.getTime(), d])).values()].sort((a, b) => a.getTime() - b.getTime());
  const takenBatches = await Promise.all(Array.from({ length: Math.ceil(unique.length / 80) }, (_, i) =>
    db.from("orders").select("pickup_at").eq("shop_id", shop.id).neq("status", "cancelled")
      .in("pickup_at", unique.slice(i * 80, (i + 1) * 80).map((d) => d.toISOString())),
  ));
  const taken = takenBatches.flatMap(({ data }) => data ?? []);
  const slots = unique.map((d) => {
    const used = (taken ?? []).filter((o) => new Date(o.pickup_at).getTime() === d.getTime()).length;
    return { at: d.toISOString(), left: Math.max(cfg!.capacity - used, 0), day: localDate(d, shop.timezone) === today ? "today" as const : "tomorrow" as const };
  });
  return { menu: (menu ?? []).map(({ photo_path, menu_option_groups, ...item }) => ({ ...item, photo_url: itemPhotoUrl(photo_path), options: menuOptions(menu_option_groups ?? []) })), slots };
}

export type ZoneKind = "table" | "ticket";
export type PublicZone = { id: string; name: string; kind: ZoneKind; max_party_size: number; deposit_satang: number; min_spend_satang: number; left: number };
export type PublicEvent = { id: string; title: string; description: string | null; starts_at: string; doors_open_at: string | null; booking_opens_at: string | null; booking_closes_at: string | null; venue_name: string | null; venue_address: string | null; venue_map_url: string | null; poster_url: string | null; floor_plan_url: string | null; tables: PublicTable[]; zones: PublicZone[] };
export type PublicTable = { id: string; zone_id: string; label: string; x: number; y: number; taken: boolean };

type EventCatalogRow = Omit<PublicEvent, "zones" | "poster_url" | "floor_plan_url" | "tables"> & {
  poster_path: string | null;
  floor_plan_path: string | null;
  event_tables: Omit<PublicTable, "taken">[];
  event_zones: (Omit<PublicZone, "left"> & { table_count: number; sort: number })[];
  event_reservations: { zone_id: string; party_size: number; status: string; hold_expires_at: string | null; table_label: string | null }[];
};

export async function getEventCatalog(shop: PublicShop): Promise<PublicEvent[]> {
  await connection();
  const db = supabaseAdmin();
  const now = new Date();
  const { data } = await db
    .from("events")
    .select("id, title, description, starts_at, doors_open_at, booking_opens_at, booking_closes_at, venue_name, venue_address, venue_map_url, poster_path, floor_plan_path, event_tables(id, zone_id, label, x, y), event_zones(id, name, kind, table_count, max_party_size, deposit_satang, min_spend_satang, sort), event_reservations(zone_id, party_size, status, hold_expires_at, table_label)")
    .eq("shop_id", shop.id)
    .eq("active", true)
    .gt("starts_at", now.toISOString())
    .order("starts_at")
    .limit(30);
  const holding = (r: EventCatalogRow["event_reservations"][number]) => r.status !== "cancelled" && !(r.status === "pending_payment" && r.hold_expires_at && new Date(r.hold_expires_at) < now);
  return ((data ?? []) as EventCatalogRow[]).map(({ poster_path, floor_plan_path, event_tables, event_zones, event_reservations, ...event }) => ({
    ...event,
    poster_url: poster_path ? db.storage.from("event-posters").getPublicUrl(poster_path).data.publicUrl : null,
    floor_plan_url: floor_plan_path ? db.storage.from("event-posters").getPublicUrl(floor_plan_path).data.publicUrl : null,
    tables: floor_plan_path
      ? event_tables.map((t) => ({ id: t.id, zone_id: t.zone_id, label: t.label, x: Number(t.x), y: Number(t.y), taken: event_reservations.some((r) => r.table_label === t.label && holding(r)) }))
      : [],
    zones: [...event_zones]
      .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name))
      .map((zone) => ({
        id: zone.id,
        name: zone.name,
        kind: zone.kind,
        max_party_size: zone.max_party_size,
        deposit_satang: zone.deposit_satang,
        min_spend_satang: zone.min_spend_satang,
        left: Math.max(zone.table_count - event_reservations
          .filter((r) => r.zone_id === zone.id && holding(r))
          .reduce((n, r) => n + (zone.kind === "ticket" ? r.party_size : 1), 0), 0),
      })),
  }));
}
