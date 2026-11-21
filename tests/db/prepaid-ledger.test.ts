import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createDb } from "./harness";

const SHOP = "5a5a5a5a-5a5a-4a5a-8a5a-5a5a5a5a5a5a";
const BAR = "5b5b5b5b-5b5b-4b5b-8b5b-5b5b5b5b5b5b";
const OWNER = "abababab-0000-4000-8000-00000000aaa1";
const STAFF = "abababab-0000-4000-8000-00000000aaa2";
const OTHER = "abababab-0000-4000-8000-00000000aaa3";
let db: PGlite;
let staffId: string;
let color: string;
let cut: string;
let credit: string;
let course: string;
let code = 0;

async function as<T>(user: string, run: () => Promise<T>) {
  let out: T | undefined;
  await asUser(db, user, async () => {
    out = await run();
  });
  return out as T;
}

const id = async (sql: string, params: unknown[]) => (await db.query<{ id: string }>(`${sql} returning id`, params)).rows[0].id;
const customer = (shop: string, line: string) => id(`insert into customers (shop_id, line_user_id) values ($1, $2)`, [shop, line]);
const sell = (user: string, product: string, cust: string, method = "cash") =>
  as(user, () => db.query<{ id: string; amount_satang: number; sessions: number; paid_satang: number }>(`select id, amount_satang, sessions, paid_satang from sell_prepaid($1, $2, $3)`, [product, cust, method])).then((r) => r.rows[0]);
const balance = async (cust: string) => (await db.query<{ credit_satang: number; courses: { name: string; sessions: number }[] }>(`select * from prepaid_balance($1, $2)`, [SHOP, cust])).rows[0];
const use = (user: string, booking: string, kind: string, amount: number | null = null) =>
  as(user, () => db.query<{ paid_satang: number; provider: string }>(`select paid_satang, provider from use_prepaid_on_booking($1, $2, $3)`, [booking, kind, amount])).then((r) => r.rows[0]);
const booking = (cust: string, service: string, price: number) =>
  id(
    `insert into bookings (shop_id, customer_id, staff_id, service_id, starts_at, ends_at, status, source, price_satang, code)
     values ($1, $2, $3, $4, now() - make_interval(hours => $5), now() - make_interval(hours => $5) + interval '30 minutes', 'completed', 'online', $6, $7)`,
    [SHOP, cust, staffId, service, ++code, price, `PP${code}`],
  );

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ('${OWNER}'), ('${STAFF}'), ('${OTHER}');
    insert into shops (id, slug, type, name, promptpay_id, deposits_enabled) values
      ('${SHOP}', 'prepaid-salon', 'salon', 'Prepaid Salon', null, false),
      ('${BAR}', 'prepaid-bar', 'event', 'Prepaid Bar', '0812345678', true);
    insert into shop_members (shop_id, user_id, role) values ('${SHOP}', '${OWNER}', 'owner'), ('${SHOP}', '${STAFF}', 'staff'), ('${BAR}', '${STAFF}', 'staff');
  `);
  staffId = await id(`insert into staff (shop_id, name) values ($1, 'ช่างนัท')`, [SHOP]);
  color = await id(`insert into services (shop_id, name, duration_min, price_satang) values ($1, 'ทำสี', 60, 150000)`, [SHOP]);
  cut = await id(`insert into services (shop_id, name, duration_min, price_satang) values ($1, 'ตัดผม', 30, 40000)`, [SHOP]);
  credit = (await as(OWNER, () => db.query<{ id: string }>(`insert into prepaid_products (shop_id, kind, name, price_satang, credit_satang) values ($1, 'credit', 'เติม 1,000 ได้ 1,100', 100000, 110000) returning id`, [SHOP]))).rows[0].id;
  course = (await as(OWNER, () => db.query<{ id: string }>(`insert into prepaid_products (shop_id, kind, name, price_satang, service_id, sessions) values ($1, 'course', 'ตัดผม 5 ครั้ง', 180000, $2, 5) returning id`, [SHOP, cut]))).rows[0].id;
});

describe("prepaid products", () => {
  it("are owner-only, salon/barber-only and need the right fields per kind", async () => {
    await expect(as(STAFF, () => db.query(`insert into prepaid_products (shop_id, kind, name, price_satang, credit_satang) values ($1, 'credit', 'x', 100, 100)`, [SHOP]))).rejects.toMatchObject({ code: "42501" });
    await expect(as(STAFF, () => db.query(`insert into prepaid_products (shop_id, kind, name, price_satang, credit_satang) values ($1, 'credit', 'x', 100, 100)`, [BAR]))).rejects.toMatchObject({ code: "42501" });
    await expect(db.query(`insert into prepaid_products (shop_id, kind, name, price_satang) values ($1, 'credit', 'x', 100)`, [SHOP])).rejects.toMatchObject({ code: "23514" });
    await expect(db.query(`insert into prepaid_products (shop_id, kind, name, price_satang, credit_satang, service_id, sessions) values ($1, 'course', 'x', 100, 100, $2, 3)`, [SHOP, cut])).rejects.toMatchObject({ code: "23514" });
  });
});

describe("prepaid credit and courses", () => {
  it("sells credit and courses at the counter and shows the balance", async () => {
    const c = await customer(SHOP, "pp-1");
    expect(await sell(STAFF, credit, c, "promptpay")).toMatchObject({ amount_satang: 110000, sessions: 0, paid_satang: 100000 });
    expect(await sell(STAFF, course, c)).toMatchObject({ amount_satang: 0, sessions: 5, paid_satang: 180000 });
    expect(await balance(c)).toEqual({ credit_satang: 110000, courses: [{ service_id: cut, name: "ตัดผม", sessions: 5 }] });
    await expect(sell(STAFF, credit, c, "card")).rejects.toMatchObject({ code: "22023" });
    await expect(sell(OTHER, credit, c)).rejects.toMatchObject({ code: "42501" });
  });

  it("pays a completed booking from credit, partly or in full, never beyond credit or balance", async () => {
    const c = await customer(SHOP, "pp-2");
    await sell(STAFF, credit, c);
    const b = await booking(c, color, 150000);
    expect(await use(STAFF, b, "credit", 50000)).toEqual({ paid_satang: 50000, provider: "prepaid" });
    await expect(use(STAFF, b, "credit", 100001)).rejects.toMatchObject({ code: "P0026" });
    expect(await use(STAFF, b, "credit")).toEqual({ paid_satang: 60000, provider: "prepaid" });
    expect((await balance(c)).credit_satang).toBe(0);
    await expect(use(STAFF, b, "credit", 100)).rejects.toMatchObject({ code: "P0026" });
  });

  it("uses one course session for the matching service and covers the remaining price", async () => {
    const c = await customer(SHOP, "pp-3");
    await sell(STAFF, course, c);
    const b = await booking(c, cut, 40000);
    await db.query(`insert into payments (shop_id, booking_id, expected_satang, paid_satang, status, purpose, verified_at) values ($1, $2, 10000, 10000, 'verified', 'deposit', now())`, [SHOP, b]);
    expect(await use(STAFF, b, "course")).toEqual({ paid_satang: 30000, provider: "prepaid" });
    expect((await balance(c)).courses[0].sessions).toBe(4);
    const wrongService = await booking(c, color, 150000);
    await expect(use(STAFF, wrongService, "course")).rejects.toMatchObject({ code: "P0026" });
  });

  it("refuses bookings that are not completed and other shops", async () => {
    const c = await customer(SHOP, "pp-4");
    await sell(STAFF, credit, c);
    const b = await booking(c, cut, 40000);
    await db.query(`update bookings set status = 'arrived' where id = $1`, [b]);
    await expect(use(STAFF, b, "credit")).rejects.toMatchObject({ code: "P0007" });
    await expect(use(OTHER, b, "credit")).rejects.toMatchObject({ code: "42501" });
  });

  it("lets only the owner refund an unused sale, once", async () => {
    const c = await customer(SHOP, "pp-5");
    const sale = await sell(STAFF, course, c);
    await expect(as(STAFF, () => db.query(`select refund_prepaid_sale($1)`, [sale.id]))).rejects.toMatchObject({ code: "42501" });
    await as(OWNER, () => db.query(`select refund_prepaid_sale($1)`, [sale.id]));
    expect((await balance(c)).courses).toEqual([]);
    await expect(as(OWNER, () => db.query(`select refund_prepaid_sale($1)`, [sale.id]))).rejects.toMatchObject({ code: "P0007" });
    const used = await sell(STAFF, credit, c);
    await use(STAFF, await booking(c, cut, 40000), "credit");
    await expect(as(OWNER, () => db.query(`select refund_prepaid_sale($1)`, [used.id]))).rejects.toMatchObject({ code: "P0026" });
  });

  it("keeps prepaid use out of the online payment total and follows customer merges", async () => {
    const before = Number((await as(OWNER, () => db.query<{ confirmed_satang: string }>(`select confirmed_satang from shop_payment_metrics($1, now() - interval '1 day', now() + interval '1 hour')`, [SHOP]))).rows[0].confirmed_satang);
    const c = await customer(SHOP, "pp-6");
    await sell(STAFF, credit, c);
    await use(STAFF, await booking(c, cut, 40000), "credit");
    const after = Number((await as(OWNER, () => db.query<{ confirmed_satang: string }>(`select confirmed_satang from shop_payment_metrics($1, now() - interval '1 day', now() + interval '1 hour')`, [SHOP]))).rows[0].confirmed_satang);
    expect(after).toBe(before);
    const keep = await customer(SHOP, "pp-keep");
    await db.query(`select merge_customer_records($1, $2, $3)`, [SHOP, keep, c]);
    expect((await balance(keep)).credit_satang).toBe(70000);
  });
});

describe("event minimum spend", () => {
  it("credits a verified deposit to the bill only on minimum-spend zones", async () => {
    const event = await id(`insert into events (shop_id, title, starts_at) values ($1, 'บอลคืนนี้', now() + interval '2 days')`, [BAR]);
    const vip = await id(`insert into event_zones (shop_id, event_id, name, kind, table_count, max_party_size, deposit_satang, min_spend_satang) values ($1, $2, 'VIP', 'table', 5, 8, 100000, 300000)`, [BAR, event]);
    const plain = await id(`insert into event_zones (shop_id, event_id, name, kind, table_count, max_party_size, deposit_satang) values ($1, $2, 'ทั่วไป', 'table', 5, 8, 50000)`, [BAR, event]);
    const reserve = async (zone: string, line: string) => {
      const guest = await customer(BAR, line);
      const r = await id(`insert into event_reservations (shop_id, event_id, zone_id, customer_id, party_size, status, deposit_satang) values ($1, $2, $3, $4, 4, 'confirmed', 100000)`, [BAR, event, zone, guest]);
      await db.query(`insert into payments (shop_id, event_reservation_id, expected_satang, paid_satang, purpose, status) values ($1, $2, 100000, 100000, 'deposit', 'verified')`, [BAR, r]);
      return r;
    };
    const r = await reserve(vip, "bar-1");
    const left = () => as(STAFF, () => db.query<{ l: number }>(`select event_bill_credit_left($1) as l`, [r])).then((x) => x.rows[0].l);
    expect(await left()).toBe(100000);
    await as(STAFF, () => db.query(`select use_event_bill_credit($1, 60000)`, [r]));
    expect(await left()).toBe(40000);
    await expect(as(STAFF, () => db.query(`select use_event_bill_credit($1, 40001)`, [r]))).rejects.toMatchObject({ code: "P0026" });
    await expect(as(OTHER, () => db.query(`select use_event_bill_credit($1, 100)`, [r]))).rejects.toMatchObject({ code: "42501" });
    const other = await reserve(plain, "bar-2");
    await expect(as(STAFF, () => db.query(`select use_event_bill_credit($1, 100)`, [other]))).rejects.toMatchObject({ code: "P0007" });
  });
});
