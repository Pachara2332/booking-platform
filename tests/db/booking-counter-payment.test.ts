import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createDb } from "./harness";

const SHOP = "4f4f4f4f-4f4f-4f4f-8f4f-4f4f4f4f4f4f";
const OWNER = "abababab-0000-4000-8000-0000000009a1";
const STAFF = "abababab-0000-4000-8000-0000000009a2";
const OTHER = "abababab-0000-4000-8000-0000000009a3";
let db: PGlite;
let staffId: string;
let serviceId: string;
let customer: string;
let code = 0;

async function as<T>(user: string, run: () => Promise<T>) {
  let out: T | undefined;
  await asUser(db, user, async () => {
    out = await run();
  });
  return out as T;
}

const record = (user: string, booking: string, method: string, amount: number) =>
  as(user, () => db.query<{ paid_satang: number; purpose: string; provider: string }>(`select paid_satang, purpose, provider from record_booking_counter_payment($1, $2, $3)`, [booking, method, amount])).then((r) => r.rows[0]);

async function booking(status: string, hour: number) {
  const { rows } = await db.query<{ id: string }>(
    `insert into bookings (shop_id, customer_id, staff_id, service_id, starts_at, ends_at, status, source, price_satang, code)
     values ($1, $2, $3, $4, now() - make_interval(hours => $5), now() - make_interval(hours => $5) + interval '1 hour', $6, 'online', 220000, $7) returning id`,
    [SHOP, customer, staffId, serviceId, hour, status, `CP${++code}`],
  );
  return rows[0].id;
}

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ('${OWNER}'), ('${STAFF}'), ('${OTHER}');
    insert into shops (id, slug, type, name) values ('${SHOP}', 'counter-salon', 'salon', 'Counter Salon');
    insert into shop_members (shop_id, user_id, role) values ('${SHOP}', '${OWNER}', 'owner'), ('${SHOP}', '${STAFF}', 'staff');
  `);
  staffId = (await db.query<{ id: string }>(`insert into staff (shop_id, name) values ($1, 'ช่างนัท') returning id`, [SHOP])).rows[0].id;
  serviceId = (await db.query<{ id: string }>(`insert into services (shop_id, name, duration_min, price_satang) values ($1, 'ทำสี', 60, 220000) returning id`, [SHOP])).rows[0].id;
  customer = (await db.query<{ id: string }>(`insert into customers (shop_id, line_user_id) values ($1, 'guest:counter') returning id`, [SHOP])).rows[0].id;
});

describe("record_booking_counter_payment", () => {
  it("records the rest of a completed booking paid at the shop, also in parts", async () => {
    const id = await booking("completed", 3);
    await db.query(`insert into payments (shop_id, booking_id, expected_satang, paid_satang, status, purpose, verified_at) values ($1, $2, 50000, 50000, 'verified', 'deposit', now())`, [SHOP, id]);
    expect(await record(STAFF, id, "cash", 100000)).toEqual({ paid_satang: 100000, purpose: "balance", provider: "counter" });
    await expect(record(STAFF, id, "promptpay", 70001)).rejects.toMatchObject({ code: "P0026" });
    expect(await record(OWNER, id, "promptpay", 70000)).toMatchObject({ paid_satang: 70000 });
    await expect(record(OWNER, id, "cash", 1)).rejects.toMatchObject({ code: "P0026" });
  });

  it("refuses bookings that are not completed, bad methods and other shops", async () => {
    const pending = await booking("arrived", 5);
    await expect(record(STAFF, pending, "cash", 1000)).rejects.toMatchObject({ code: "P0007" });
    const done = await booking("completed", 7);
    await expect(record(STAFF, done, "card", 1000)).rejects.toMatchObject({ code: "22023" });
    await expect(record(OTHER, done, "cash", 1000)).rejects.toMatchObject({ code: "42501" });
    await expect(record(STAFF, done, "cash", 0)).rejects.toMatchObject({ code: "P0026" });
  });

  it("keeps counter payments out of the online payment total", async () => {
    const id = await booking("completed", 9);
    await record(STAFF, id, "cash", 220000);
    const { rows } = await as(OWNER, () => db.query<{ confirmed_satang: string }>(`select confirmed_satang from shop_payment_metrics($1, now() - interval '1 hour', now() + interval '1 hour')`, [SHOP]));
    expect(Number(rows[0].confirmed_satang)).toBe(50000);
  });
});
