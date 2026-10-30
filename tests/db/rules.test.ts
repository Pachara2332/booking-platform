import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { bangkokAt, createDb, FOOD, FOOD_DAYS, SALON } from "./harness";

let db: PGlite;
let customer: string;
let staff: string;
let cut: string;
let foodCustomer: string;
let item: string;

async function code(sql: string, params: unknown[] = []) {
  try {
    await db.query(sql, params);
  } catch (e) {
    return (e as { code?: string }).code;
  }
  return "ok";
}

const book = (starts: string, cust = customer) =>
  code(`select * from create_booking($1, $2, $3, $4, $5)`, [SALON, cust, cut, staff, starts]);
const order = (pickup: string) =>
  code(`select * from create_order($1, $2, $3, 'prepaid', '{}', $4::jsonb)`, [FOOD, foodCustomer, pickup, JSON.stringify([{ menu_item_id: item, qty: 1 }])]);

beforeAll(async () => {
  db = await createDb();
  const one = async (sql: string, params: unknown[] = []) => (await db.query<{ v: string }>(sql, params)).rows[0].v;
  await db.query(`update shops set deposits_enabled = true where id = $1`, [FOOD]);
  customer = await one(`select upsert_customer($1, 'guest:r', 'R', null, 'v1') as v`, [SALON]);
  foodCustomer = await one(`select upsert_customer($1, 'guest:r', 'R', null, 'v1') as v`, [FOOD]);
  staff = await one(`select id as v from staff where shop_id = $1 and sort = 1`, [SALON]);
  cut = await one(`select id as v from services where shop_id = $1 and sort = 1`, [SALON]);
  item = await one(`select id as v from menu_items where shop_id = $1 and sort = 1`, [FOOD]);
});

describe("booking rules", () => {
  it("requires starts on the shop's slot grid", async () => {
    expect(await book(bangkokAt(2, "10:15"))).toBe("P0010");
    expect(await book(bangkokAt(2, "10:30"))).toBe("ok");
  });

  it("rejects bookings beyond the booking horizon", async () => {
    expect(await book(bangkokAt(31, "11:00"))).toBe("P0009");
  });

  it("caps active bookings per customer", async () => {
    await db.query(`update shops set max_active_per_customer = 2 where id = $1`, [SALON]);
    const limited = (await db.query<{ v: string }>(`select upsert_customer($1, 'guest:cap', 'C', null, 'v1') as v`, [SALON])).rows[0].v;
    expect(await book(bangkokAt(3, "10:00"), limited)).toBe("ok");
    expect(await book(bangkokAt(3, "12:00"), limited)).toBe("ok");
    expect(await book(bangkokAt(3, "14:00"), limited)).toBe("P0011");
    await db.query(`update shops set max_active_per_customer = 50 where id = $1`, [SALON]);
  });

  it("blocks rescheduling with a staff member who no longer takes bookings", async () => {
    const b = (await db.query<{ id: string }>(`select * from create_booking($1, $2, $3, $4, $5)`, [SALON, customer, cut, staff, bangkokAt(5, "10:00")])).rows[0];
    await db.query(`update staff set active = false where id = $1`, [staff]);
    expect(await code(`select * from reschedule_booking($1, $2, $3)`, [b.id, customer, bangkokAt(5, "11:00")])).toBe("P0006");
    await db.query(`update staff set active = true where id = $1`, [staff]);
    expect(await code(`select * from reschedule_booking($1, $2, $3)`, [b.id, customer, bangkokAt(5, "11:15")])).toBe("P0010");
  });
});

describe("pickup rules", () => {
  it("requires pickup inside opening hours, on the interval grid and not on closures", async () => {
    expect(await order(bangkokAt(3, "09:00", FOOD_DAYS))).toBe("P0005");
    expect(await order(bangkokAt(3, "13:50", FOOD_DAYS))).toBe("P0005");
    expect(await order(bangkokAt(3, "12:07", FOOD_DAYS))).toBe("P0010");
    expect(await order(bangkokAt(3, "11:00", FOOD_DAYS))).toBe("ok");
    const closed = bangkokAt(4, "11:00", FOOD_DAYS);
    await db.query(`insert into shop_closures (shop_id, day) values ($1, ($2::timestamptz at time zone 'Asia/Bangkok')::date)`, [FOOD, closed]);
    expect(await order(closed)).toBe("P0005");
    expect(await order(bangkokAt(40, "11:00", FOOD_DAYS))).toBe("P0009");
  });
});

describe("consent and rate limits", () => {
  it("refuses to store a customer without consent", async () => {
    expect(await code(`select upsert_customer($1, 'guest:nc', 'N', null, null)`, [SALON])).toBe("P0001");
    const row = (await db.query<{ consent_version: string }>(`select consent_version from customers where id = $1`, [customer])).rows[0];
    expect(row.consent_version).toBe("v1");
  });

  it("counts hits per key within a window", async () => {
    const hit = async () => (await db.query<{ v: boolean }>(`select hit_rate_limit('ip:1:book', 600, 2) as v`)).rows[0].v;
    expect([await hit(), await hit(), await hit()]).toEqual([true, true, false]);
    await db.query(`update rate_limits set window_start = now() - interval '11 minutes' where key = 'ip:1:book'`);
    expect(await hit()).toBe(true);
  });
});
