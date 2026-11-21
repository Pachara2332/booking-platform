import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createDb } from "./harness";

const SALON = "61616161-6161-4161-8161-616161616161";
const OTHER_SALON = "62626262-6262-4262-8262-626262626262";
const FOOD = "63636363-6363-4363-8363-636363636363";
const EVENT_SHOP = "64646464-6464-4464-8464-646464646464";
const OWNER = "abababab-0000-4000-8000-0000000006a1";
const STAFF = "abababab-0000-4000-8000-0000000006a2";
const OTHER = "abababab-0000-4000-8000-0000000006a3";
const ADMIN = "abababab-0000-4000-8000-0000000006a4";
let db: PGlite;

async function report(user: string, shop: string, from = "2026-03-10", to = "2026-03-11") {
  let out: Record<string, unknown> | undefined;
  await asUser(db, user, async () => {
    const { rows } = await db.query<{ r: Record<string, unknown> }>(`select shop_report($1, $2, $3) as r`, [shop, from, to]);
    out = rows[0].r;
  });
  return out as Record<string, unknown>;
}

async function id(sql: string, params: unknown[]) {
  return (await db.query<{ id: string }>(`${sql} returning id`, params)).rows[0].id;
}

beforeAll(async () => {
  db = await createDb(false);
  await db.exec(`
    insert into auth.users (id) values ('${OWNER}'), ('${STAFF}'), ('${OTHER}'), ('${ADMIN}');
    insert into platform_admins (user_id) values ('${ADMIN}');
    insert into shops (id, slug, type, name) values
      ('${SALON}', 'report-salon', 'salon', 'Report Salon'),
      ('${OTHER_SALON}', 'report-other', 'salon', 'Other Salon'),
      ('${FOOD}', 'report-food', 'food', 'Report Food'),
      ('${EVENT_SHOP}', 'report-event', 'event', 'Report Event');
    insert into shop_members (shop_id, user_id, role) values
      ('${SALON}', '${OWNER}', 'owner'), ('${SALON}', '${STAFF}', 'staff'),
      ('${FOOD}', '${OWNER}', 'owner'), ('${EVENT_SHOP}', '${OWNER}', 'owner'),
      ('${OTHER_SALON}', '${OTHER}', 'owner');
  `);

  const staffA = await id(`insert into staff (shop_id, name) values ($1, 'ช่างเอ')`, [SALON]);
  const staffB = await id(`insert into staff (shop_id, name) values ($1, 'ช่างบี')`, [SALON]);
  const cut = await id(`insert into services (shop_id, name, duration_min, price_satang) values ($1, 'ตัดผม', 30, 50000)`, [SALON]);
  const color = await id(`insert into services (shop_id, name, duration_min, price_satang) values ($1, 'ทำสี', 60, 150000)`, [SALON]);
  const customer = (shop: string, line: string) => id(`insert into customers (shop_id, line_user_id) values ($1, $2)`, [shop, line]);
  const [c1, c2, c3] = [await customer(SALON, "r-c1"), await customer(SALON, "r-c2"), await customer(SALON, "r-c3")];
  let code = 0;
  const book = (shop: string, cust: string | null, staffId: string, serviceId: string, at: string, status: string, price: number, hold: string | null = null) =>
    db.query(
      `insert into bookings (shop_id, customer_id, staff_id, service_id, starts_at, ends_at, status, source, walkin_name, price_satang, code, hold_expires_at)
       values ($1, $2, $3, $4, $5::timestamptz, $5::timestamptz + interval '30 minutes', $6, $7, $8, $9, $10, $11)`,
      [shop, cust, staffId, serviceId, at, status, cust ? "online" : "walkin", cust ? null : "เดินเข้า", price, `R${++code}`, hold],
    );
  await book(SALON, c1, staffA, cut, "2026-02-01T10:00:00+07:00", "completed", 50000);
  await book(SALON, c1, staffA, cut, "2026-03-10T23:30:00+07:00", "completed", 50000);
  await book(SALON, c2, staffB, color, "2026-03-11T00:30:00+07:00", "completed", 150000);
  await book(SALON, c2, staffA, cut, "2026-03-11T10:00:00+07:00", "no_show", 50000);
  await book(SALON, c3, staffA, cut, "2026-03-11T11:00:00+07:00", "cancelled", 50000);
  await book(SALON, c3, staffB, cut, "2026-03-11T12:00:00+07:00", "cancelled", 50000, "2026-03-11T12:00:00+07:00");
  await book(SALON, c1, staffB, cut, "2026-03-11T13:00:00+07:00", "pending_payment", 50000, "2099-01-01T00:00:00Z");
  await book(SALON, c1, staffB, cut, "2026-03-12T00:00:00+07:00", "completed", 50000);
  const otherStaff = await id(`insert into staff (shop_id, name) values ($1, 'ร้านอื่น')`, [OTHER_SALON]);
  const otherService = await id(`insert into services (shop_id, name, duration_min, price_satang) values ($1, 'ร้านอื่น', 30, 99900)`, [OTHER_SALON]);
  await book(OTHER_SALON, null, otherStaff, otherService, "2026-03-10T12:00:00+07:00", "completed", 99900);

  const rice = await id(`insert into menu_items (shop_id, name, price_satang) values ($1, 'ข้าวผัด', 5000)`, [FOOD]);
  const tea = await id(`insert into menu_items (shop_id, name, price_satang) values ($1, 'ชาเย็น', 2000)`, [FOOD]);
  const diner = await customer(FOOD, "r-diner");
  let queue = 0;
  const order = async (day: string, source: string, status: string, total: number, items: [string, number, number][], hold: string | null = null) => {
    const orderId = await id(
      `insert into orders (shop_id, customer_id, business_date, queue_no, pickup_at, status, pay_method, total_satang, source, hold_expires_at)
       values ($1, $2, $3, $4, $3::date + time '12:00', $5, 'prepaid', $6, $7, $8)`,
      [FOOD, source === "online" ? diner : null, day, ++queue, status, total, source, hold],
    );
    for (const [item, qty, price] of items) {
      await db.query(`insert into order_items (shop_id, order_id, menu_item_id, name_snapshot, qty, unit_price_satang) values ($1, $2, $3, 'snapshot', $4, $5)`, [FOOD, orderId, item, qty, price]);
    }
    return orderId;
  };
  const counterPay = (orderId: string, method: string, amount: number, received: number | null) =>
    db.query(`insert into order_counter_payments (shop_id, order_id, method, amount_satang, received_satang, recorded_by) values ($1, $2, $3, $4, $5, $6)`, [FOOD, orderId, method, amount, received, OWNER]);
  await order("2026-03-10", "online", "picked", 12000, [[rice, 2, 5000], [tea, 1, 2000]]);
  const o2 = await order("2026-03-10", "walkin", "wait", 7000, [[rice, 1, 5000], [tea, 1, 2000]]);
  await counterPay(o2, "cash", 7000, 10000);
  const o3 = await order("2026-03-11", "walkin", "picked", 4000, [[tea, 2, 2000]]);
  await counterPay(o3, "cash", 1000, 1000);
  await counterPay(o3, "promptpay", 3000, null);
  await order("2026-03-11", "online", "cancelled", 5000, [[rice, 1, 5000]], "2026-03-11T10:00:00+07:00");
  await order("2026-03-11", "walkin", "cancelled", 5000, [[rice, 1, 5000]]);
  const open = await order("2026-03-11", "walkin", "pending_payment", 6000, [[rice, 1, 5000], [tea, 1, 1000]]);
  await counterPay(open, "cash", 2000, 2000);
  await order("2026-03-11", "walkin", "pending_payment", 5000, [[rice, 1, 5000]]);
  await order("2026-03-11", "online", "pending_payment", 5000, [[rice, 1, 5000]], "2099-01-01T00:00:00Z");
  await order("2026-03-12", "online", "picked", 5000, [[rice, 1, 5000]]);

  const match = await id(`insert into events (shop_id, title, starts_at) values ($1, 'ดูบอลนัดใหญ่', '2026-03-10T19:00:00+07:00')`, [EVENT_SHOP]);
  await db.query(`insert into events (shop_id, title, starts_at) values ($1, 'งานเดือนหน้า', '2026-04-01T19:00:00+07:00')`, [EVENT_SHOP]);
  const zone = await id(`insert into event_zones (shop_id, event_id, name, table_count, max_party_size, deposit_satang) values ($1, $2, 'หน้าจอ', 10, 6, 10000)`, [EVENT_SHOP, match]);
  const reserve = async (line: string, party: number, status: string, arrived: number, hold: string | null, payment: string | null) => {
    const guest = await customer(EVENT_SHOP, line);
    const reservation = await id(
      `insert into event_reservations (shop_id, event_id, zone_id, customer_id, party_size, status, arrived_count, deposit_satang, hold_expires_at) values ($1, $2, $3, $4, $5, $6, $7, 10000, $8)`,
      [EVENT_SHOP, match, zone, guest, party, status, arrived, hold],
    );
    if (payment) {
      await db.query(`insert into payments (shop_id, event_reservation_id, expected_satang, paid_satang, purpose, status) values ($1, $2, 10000, 10000, 'deposit', $3)`, [EVENT_SHOP, reservation, payment]);
    }
  };
  await reserve("e1", 4, "arrived", 3, null, "verified");
  await reserve("e2", 2, "no_show", 0, null, "verified");
  await reserve("e3", 3, "confirmed", 0, null, null);
  await reserve("e4", 2, "cancelled", 0, null, "refund_pending");
  await reserve("e5", 2, "cancelled", 0, "2026-03-09T10:00:00+07:00", null);
});

describe("shop_report", () => {
  it("sums salon bookings per shop-time-zone day and excludes abandoned holds and other shops", async () => {
    const r = await report(OWNER, SALON);
    expect(r.kind).toBe("appointment");
    expect(r.days).toEqual([
      { day: "2026-03-10", bookings: 1, completed: 1, revenue_satang: 50000 },
      { day: "2026-03-11", bookings: 2, completed: 1, revenue_satang: 150000 },
    ]);
    expect(r.totals).toEqual({ bookings: 3, completed: 2, revenue_satang: 200000, no_show: 1, cancelled: 1, new_customers: 1, returning_customers: 1 });
    expect(r.staff).toEqual([
      { name: "ช่างบี", bookings: 1, completed: 1, revenue_satang: 150000 },
      { name: "ช่างเอ", bookings: 2, completed: 1, revenue_satang: 50000 },
    ]);
    expect(r.services).toEqual([
      { name: "ตัดผม", bookings: 2, revenue_satang: 50000 },
      { name: "ทำสี", bookings: 1, revenue_satang: 150000 },
    ]);
  });

  it("splits food sales by day, channel and payment method and counts money taken on unfinished counter orders", async () => {
    const r = await report(OWNER, FOOD);
    expect(r.days).toEqual([
      { day: "2026-03-10", orders: 2, revenue_satang: 19000 },
      { day: "2026-03-11", orders: 1, revenue_satang: 6000 },
    ]);
    expect(r.totals).toEqual({ orders: 3, revenue_satang: 25000, partial_satang: 2000, partial_orders: 1, cancelled: 1 });
    expect(r.channels).toEqual([
      { channel: "online", orders: 1, revenue_satang: 12000 },
      { channel: "walkin", orders: 2, revenue_satang: 13000 },
    ]);
    expect(r.methods).toEqual([
      { method: "slip", revenue_satang: 12000 },
      { method: "cash", revenue_satang: 10000 },
      { method: "promptpay", revenue_satang: 3000 },
    ]);
    expect(r.items).toEqual([
      { name: "ชาเย็น", qty: 4, revenue_satang: 8000 },
      { name: "ข้าวผัด", qty: 3, revenue_satang: 15000 },
    ]);
  });

  it("summarises each event in the range with verified deposits only", async () => {
    const r = await report(OWNER, EVENT_SHOP);
    expect(r.events).toMatchObject([
      { title: "ดูบอลนัดใหญ่", cancelled: false, reservations: 3, guests: 9, arrived_guests: 3, no_show: 1, cancelled_reservations: 1, deposit_satang: 20000 },
    ]);
  });

  it("fills empty days with zeros and lets platform admins read", async () => {
    const r = await report(ADMIN, SALON, "2026-03-01", "2026-03-02");
    expect(r.days).toEqual([
      { day: "2026-03-01", bookings: 0, completed: 0, revenue_satang: 0 },
      { day: "2026-03-02", bookings: 0, completed: 0, revenue_satang: 0 },
    ]);
    expect(r.staff).toEqual([]);
  });

  it("refuses staff, other shops' owners, anonymous callers and bad ranges", async () => {
    await expect(report(STAFF, SALON)).rejects.toMatchObject({ code: "42501" });
    await expect(report(OTHER, SALON)).rejects.toMatchObject({ code: "42501" });
    await expect(report(OWNER, OTHER_SALON)).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(db, null, async () => {
      await db.query(`select shop_report($1, '2026-03-10', '2026-03-11')`, [SALON]);
    })).rejects.toMatchObject({ code: "42501" });
    await expect(report(OWNER, SALON, "2026-03-11", "2026-03-10")).rejects.toMatchObject({ code: "22023" });
    await expect(report(OWNER, SALON, "2025-01-01", "2026-03-10")).rejects.toMatchObject({ code: "22023" });
  });
});
