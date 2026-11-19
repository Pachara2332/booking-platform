import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { createClient } from "@supabase/supabase-js";

const SLUG = "demo-nr-sports";
const NAME_PREFIX = "LoadTest ";
const PHONE_PREFIX = "+66900000";
const TITLE_PREFIX = "LoadTest ";

const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith("--")).map((a) => {
  const [k, ...v] = a.slice(2).split("=");
  return [k, v.join("=")];
}));
const n = Number(flags.n ?? 200);
const concurrency = Number(flags.concurrency ?? n);
const zoneCount = Number(flags.zones ?? 2);
const capacity = Number(flags.capacity ?? 20);
const deposit = Number(flags.deposit ?? 10000);
const cleanupOnly = flags["cleanup-only"] ?? null;
if (!flags.project || ![n, concurrency, zoneCount, capacity, deposit].every(Number.isInteger) || n < 1 || n > 999 || concurrency < 1 || zoneCount < 1 || zoneCount > 5 || capacity < 1 || deposit < 1) {
  console.error("usage: node --experimental-websocket --env-file=.env.local scripts/load-test-event.mjs --project=<project ref prefix> [--n=200] [--concurrency=200] [--zones=2] [--capacity=20] [--deposit=10000] [--cleanup-only=<eventId>]");
  process.exit(1);
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in .env.local");
  process.exit(1);
}
if (!new URL(url).hostname.startsWith(flags.project)) {
  console.error("NEXT_PUBLIC_SUPABASE_URL does not match --project, refusing to run");
  process.exit(1);
}

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

function must(result, what) {
  if (result.error) throw new Error(`${what} failed: ${result.error.code ?? ""} ${result.error.message}`);
  return result.data;
}

function chunks(list, size = 100) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

async function inChunks(ids, run) {
  let total = 0;
  for (const part of chunks(ids)) total += await run(part);
  return total;
}

async function pool(items, limit, run) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await run(items[i], i);
    }
  }));
  return results;
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

async function shopRow() {
  const shop = must(await db.from("shops")
    .select("id, type, active, deposits_enabled, line_notify_user_id, line_channel_id, messenger_page_id")
    .eq("slug", SLUG).maybeSingle(), "shop");
  if (!shop || shop.type !== "event" || !shop.active) throw new Error(`${SLUG} is missing or not an active event shop`);
  return shop;
}

async function loadTestCustomerIds(shopId) {
  const rows = must(await db.from("customers").select("id").eq("shop_id", shopId)
    .like("display_name", `${NAME_PREFIX}%`).like("phone", `${PHONE_PREFIX}%`), "find customers");
  return rows.map((r) => r.id);
}

async function reservationIds(eventId) {
  return must(await db.from("event_reservations").select("id").eq("event_id", eventId), "find reservations").map((r) => r.id);
}

async function notificationCount(ids) {
  const countOf = (table) => inChunks(ids, async (part) => {
    const result = await db.from(table).select("id", { count: "exact", head: true }).in("payload->>reservationId", part);
    must(result, `count ${table}`);
    return result.count ?? 0;
  });
  return { line: await countOf("notifications_outbox"), messenger: await countOf("messenger_notifications") };
}

async function cleanup(shopId, eventId) {
  if (eventId) {
    const event = must(await db.from("events").select("id, title").eq("id", eventId).eq("shop_id", shopId).maybeSingle(), "find event");
    if (event && !event.title.startsWith(TITLE_PREFIX)) throw new Error("event is not a load test event, refusing to delete it");
    if (event) {
      const ids = await reservationIds(eventId);
      for (const part of chunks(ids)) {
        must(await db.from("notifications_outbox").delete().in("payload->>reservationId", part), "delete outbox");
        must(await db.from("messenger_notifications").delete().in("payload->>reservationId", part), "delete messenger outbox");
        must(await db.from("audit_log").delete().eq("entity", "event_reservation").in("entity_id", part), "delete audit");
      }
      must(await db.from("event_waitlist").delete().eq("event_id", eventId), "delete waitlist");
      must(await db.from("event_reservations").delete().eq("event_id", eventId), "delete reservations");
      must(await db.from("event_zones").delete().eq("event_id", eventId), "delete zones");
      must(await db.from("events").delete().eq("id", eventId), "delete event");
    }
  }
  const customerIds = await loadTestCustomerIds(shopId);
  for (const part of chunks(customerIds)) {
    must(await db.from("customer_identities").delete().in("customer_id", part), "delete identities");
    must(await db.from("customers").delete().in("id", part), "delete customers");
  }
  const left = {
    events: eventId ? (await db.from("events").select("id", { count: "exact", head: true }).eq("id", eventId)).count : 0,
    zones: eventId ? (await db.from("event_zones").select("id", { count: "exact", head: true }).eq("event_id", eventId)).count : 0,
    reservations: eventId ? (await db.from("event_reservations").select("id", { count: "exact", head: true }).eq("event_id", eventId)).count : 0,
    waitlist: eventId ? (await db.from("event_waitlist").select("id", { count: "exact", head: true }).eq("event_id", eventId)).count : 0,
    customers: (await loadTestCustomerIds(shopId)).length,
    identities: customerIds.length ? await inChunks(customerIds, async (part) => (await db.from("customer_identities").select("customer_id", { count: "exact", head: true }).in("customer_id", part)).count ?? 0) : 0,
  };
  console.log("cleanup leftover rows:", left);
  return Object.values(left).every((v) => v === 0);
}

async function run(shop) {
  if (!shop.deposits_enabled) throw new Error(`${SLUG} has deposits disabled; the load test needs the payment hold path so no reservation is confirmed and no shop notice is queued`);
  const startsAt = new Date(Date.now() + 7 * 86_400_000).toISOString();
  const event = must(await db.from("events").insert({
    shop_id: shop.id,
    title: `${TITLE_PREFIX}${new Date().toISOString()}`,
    starts_at: startsAt,
    booking_opens_at: new Date(Date.now() - 60_000).toISOString(),
  }).select("id").single(), "create event");
  console.log(`event ${event.id} (recover with --cleanup-only=${event.id})`);
  let ok = false;
  try {
    const zones = must(await db.from("event_zones").insert(Array.from({ length: zoneCount }, (_, i) => ({
      shop_id: shop.id, event_id: event.id, name: `${TITLE_PREFIX}zone ${i + 1}`, kind: "table", table_count: capacity, max_party_size: 6, deposit_satang: deposit, sort: i + 1,
    }))).select("id, table_count"), "create zones");

    const customers = await pool(Array.from({ length: n }, (_, i) => i), 20, async (i) => {
      const tag = String(i + 1).padStart(3, "0");
      return must(await db.rpc("upsert_customer", {
        p_shop: shop.id,
        p_line_user_id: `guest:${randomUUID()}`,
        p_name: `${NAME_PREFIX}${tag}`,
        p_phone: `${PHONE_PREFIX}${tag}`,
        p_consent_version: "load-test",
      }), `customer ${tag}`);
    });
    const withLine = await inChunks(customers, async (part) => {
      const result = await db.from("customer_identities").select("customer_id", { count: "exact", head: true }).in("customer_id", part).not("identity_id", "like", "guest:%");
      must(result, "identity check");
      const lineIds = await db.from("customers").select("id", { count: "exact", head: true }).in("id", part).not("line_user_id", "like", "guest:%");
      must(lineIds, "line id check");
      return (result.count ?? 0) + (lineIds.count ?? 0);
    });
    if (withLine) throw new Error("synthetic customers have LINE ids");
    console.log(`created ${customers.length} synthetic customers (guest identities only, no LINE or Messenger ids)`);

    const started = performance.now();
    const outcomes = await pool(customers, concurrency, async (customerId, i) => {
      const t = performance.now();
      const { data, error } = await db
        .rpc("create_event_reservation", { p_shop: shop.id, p_customer: customerId, p_event: event.id, p_zone: zones[i % zones.length].id, p_party_size: 1 + (i % 6), p_code: null })
        .single();
      const ms = performance.now() - t;
      return { ms, ok: !error && !!data, error: error ? `${error.code ?? "no-code"} ${error.message}` : data ? null : "no data" };
    });
    const wall = performance.now() - started;

    const latencies = outcomes.map((o) => o.ms).sort((a, b) => a - b);
    const errors = {};
    for (const o of outcomes) if (!o.ok) errors[o.error] = (errors[o.error] ?? 0) + 1;
    console.log({
      n,
      concurrency,
      zones: zones.length,
      capacityPerZone: capacity,
      success: outcomes.filter((o) => o.ok).length,
      errors,
      wallMs: Math.round(wall),
      p50Ms: Math.round(percentile(latencies, 50)),
      p95Ms: Math.round(percentile(latencies, 95)),
      maxMs: Math.round(latencies.at(-1)),
    });

    const rows = must(await db.from("event_reservations").select("id, zone_id, status, customer_id").eq("event_id", event.id), "read reservations");
    const active = rows.filter((r) => r.status === "pending_payment" || r.status === "confirmed");
    const phones = new Map();
    for (const part of chunks(active.map((r) => r.customer_id))) {
      for (const c of must(await db.from("customers").select("id, phone").in("id", part), "read phones")) phones.set(c.id, c.phone);
    }
    const perZone = zones.map((z) => ({ zone: z.id.slice(0, 8), capacity: z.table_count, active: active.filter((r) => r.zone_id === z.id).length }));
    const phoneCounts = {};
    for (const r of active) phoneCounts[phones.get(r.customer_id)] = (phoneCounts[phones.get(r.customer_id)] ?? 0) + 1;
    const statuses = {};
    for (const r of rows) statuses[r.status] = (statuses[r.status] ?? 0) + 1;
    const notifications = await notificationCount(rows.map((r) => r.id));
    console.log({
      statuses,
      perZone,
      overbooked: perZone.some((z) => z.active > z.capacity),
      phonesWithTwoActive: Object.values(phoneCounts).filter((c) => c > 1).length,
      notificationsQueued: notifications,
    });
    ok = true;
  } finally {
    const clean = await cleanup(shop.id, event.id);
    if (!clean) process.exitCode = 1;
    if (!ok) process.exitCode = 1;
  }
}

const shop = await shopRow();
if (cleanupOnly) process.exitCode = (await cleanup(shop.id, cleanupOnly)) ? 0 : 1;
else await run(shop);
