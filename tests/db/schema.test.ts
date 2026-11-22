import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, BARBER, bangkokAt, CLINIC, createDb, DENTAL_CLINIC, FOOD, FOOD_DAYS, MASSAGE_CLINIC, PHYSIO_CLINIC, SALON } from "./harness";

const OWNER_SALON = "aaaaaaaa-0000-4000-8000-000000000001";
const OWNER_BARBER = "aaaaaaaa-0000-4000-8000-000000000002";
const KITCHEN_FOOD = "aaaaaaaa-0000-4000-8000-000000000003";
const STAFF_SALON = "aaaaaaaa-0000-4000-8000-000000000004";
const PLATFORM_ADMIN = "aaaaaaaa-0000-4000-8000-000000000005";

let db: PGlite;
let staffId: string;
let colorId: string;
let customerId: string;

async function one<T>(sql: string, params: unknown[] = []) {
  const r = await db.query<T>(sql, params);
  return r.rows[0];
}

async function sqlError(sql: string, params: unknown[] = []) {
  try {
    await db.query(sql, params);
  } catch (e) {
    return e as { code?: string; message: string };
  }
  throw new Error("expected query to fail: " + sql);
}

async function book(start: string, end: string, status = "confirmed") {
  return db.query(
    `insert into bookings (shop_id, customer_id, staff_id, service_id, starts_at, ends_at, status, price_satang, code)
     values ($1, $2, $3, $4, $5, $6, $7, 180000, substr(md5(random()::text), 1, 8)) returning id`,
    [SALON, customerId, staffId, colorId, start, end, status],
  );
}

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ('${OWNER_SALON}'), ('${OWNER_BARBER}'), ('${KITCHEN_FOOD}'), ('${STAFF_SALON}'), ('${PLATFORM_ADMIN}');
    insert into shop_members (shop_id, user_id, role) values
      ('${SALON}', '${OWNER_SALON}', 'owner'),
      ('${BARBER}', '${OWNER_BARBER}', 'owner'),
      ('${FOOD}', '${KITCHEN_FOOD}', 'kitchen'),
      ('${SALON}', '${STAFF_SALON}', 'staff');
    insert into platform_admins (user_id) values ('${PLATFORM_ADMIN}');
  `);
  staffId = (await one<{ id: string }>(`select id from staff where shop_id = $1 and name = 'ช่างเจ'`, [SALON])).id;
  colorId = (await one<{ id: string }>(`select id from services where shop_id = $1 and name = 'ทำสีผม'`, [SALON])).id;
  customerId = (await one<{ id: string }>(
    `insert into customers (shop_id, line_user_id, display_name) values ($1, 'U-test', 'ลูกค้าทดสอบ') returning id`,
    [SALON],
  )).id;
});

describe("service categories", () => {
  it("stores an optional category and rejects blank or overlong values", async () => {
    await db.query(`update services set category = 'ตัดผมชาย' where id = $1`, [colorId]);
    expect((await one<{ category: string }>(`select category from services where id = $1`, [colorId])).category).toBe("ตัดผมชาย");
    expect((await sqlError(`update services set category = '  ' where id = $1`, [colorId])).code).toBe("23514");
    expect((await sqlError(`update services set category = $1 where id = $2`, ["x".repeat(61), colorId])).code).toBe("23514");
  });
});

describe("bookings", () => {
  it("rejects overlapping bookings for the same staff", async () => {
    await book("2030-01-01T03:00:00Z", "2030-01-01T05:00:00Z");
    const err = await sqlError(
      `insert into bookings (shop_id, customer_id, staff_id, service_id, starts_at, ends_at, status, price_satang, code)
       values ($1, $2, $3, $4, '2030-01-01T04:00:00Z', '2030-01-01T05:00:00Z', 'pending_payment', 180000, 'dup1')`,
      [SALON, customerId, staffId, colorId],
    );
    expect(err.code).toBe("23P01");
  });

  it("allows back-to-back bookings and booking over a cancelled slot", async () => {
    await book("2030-01-01T05:00:00Z", "2030-01-01T06:00:00Z");
    const r = await book("2030-01-02T03:00:00Z", "2030-01-02T04:00:00Z");
    await db.query(`update bookings set status = 'cancelled' where id = $1`, [r.rows[0] && (r.rows[0] as { id: string }).id]);
    await book("2030-01-02T03:00:00Z", "2030-01-02T04:00:00Z");
  });

  it("blocks invalid status transitions", async () => {
    const r = await book("2030-01-03T03:00:00Z", "2030-01-03T04:00:00Z");
    const id = (r.rows[0] as { id: string }).id;
    const err = await sqlError(`update bookings set status = 'completed' where id = $1`, [id]);
    expect(err.message).toMatch(/not allowed/);
    await db.query(`update bookings set status = 'arrived' where id = $1`, [id]);
    await db.query(`update bookings set status = 'completed' where id = $1`, [id]);
    const err2 = await sqlError(`update bookings set starts_at = starts_at + interval '1 hour', ends_at = ends_at + interval '1 hour' where id = $1`, [id]);
    expect(err2.message).toMatch(/cannot be rescheduled/);
  });

  it("releases expired holds", async () => {
    await db.query(
      `insert into bookings (shop_id, customer_id, staff_id, service_id, starts_at, ends_at, status, price_satang, code, hold_expires_at)
       values ($1, $2, $3, $4, '2030-02-01T03:00:00Z', '2030-02-01T04:00:00Z', 'pending_payment', 180000, 'hold1', now() - interval '1 minute')`,
      [SALON, customerId, staffId, colorId],
    );
    const n = await one<{ release_expired_holds: number }>(`select release_expired_holds()`);
    expect(n.release_expired_holds).toBeGreaterThanOrEqual(1);
    await book("2030-02-01T03:00:00Z", "2030-02-01T04:00:00Z");
  });

  it("rejects a staff member from another shop", async () => {
    const barberStaff = (await one<{ id: string }>(`select id from staff where shop_id = $1 limit 1`, [BARBER])).id;
    const err = await sqlError(
      `insert into bookings (shop_id, customer_id, staff_id, service_id, starts_at, ends_at, status, price_satang, code)
       values ($1, $2, $3, $4, '2030-03-01T03:00:00Z', '2030-03-01T04:00:00Z', 'confirmed', 1, 'x1')`,
      [SALON, customerId, barberStaff, colorId],
    );
    expect(err.code).toBe("23503");
  });
});

describe("orders", () => {
  let foodCustomer: string;
  let kaprao: string;
  let soldOut: string;
  const pickup = bangkokAt(3, "12:15", FOOD_DAYS);
  const items = () => JSON.stringify([{ menu_item_id: kaprao, qty: 2 }]);

  beforeAll(async () => {
    foodCustomer = (await one<{ id: string }>(
      `insert into customers (shop_id, line_user_id) values ($1, 'U-food') returning id`, [FOOD],
    )).id;
    kaprao = (await one<{ id: string }>(`select id from menu_items where shop_id = $1 and sort = 1`, [FOOD])).id;
    soldOut = (await one<{ id: string }>(`select id from menu_items where shop_id = $1 and sold_out`, [FOOD])).id;
  });

  it("requires a configured prepayment method for every food order", async () => {
    const unconfigured = await sqlError(
      `select * from create_order($1, $2, $3, 'prepaid', '{}', $4::jsonb)`,
      [FOOD, foodCustomer, pickup, items()],
    );
    expect(unconfigured.code).toBe("P0014");

    await db.query(`update shops set deposits_enabled = true where id = $1`, [FOOD]);
    const payAtShop = await sqlError(
      `select * from create_order($1, $2, $3, 'shop', '{}', $4::jsonb)`,
      [FOOD, foodCustomer, pickup, items()],
    );
    expect(payAtShop.code).toBe("P0013");
  });

  it("enforces pickup capacity and numbers the queue", async () => {
    await db.query(`update shops set deposits_enabled = true where id = $1`, [FOOD]);
    const nos: number[] = [];
    for (let i = 0; i < 3; i++) {
      const o = await one<{ queue_no: number; total_satang: number }>(
        `select * from create_order($1, $2, $3, 'prepaid', '{}', $4::jsonb)`, [FOOD, foodCustomer, pickup, items()],
      );
      nos.push(o.queue_no);
      expect(o.total_satang).toBe(11000);
    }
    expect(nos).toEqual([1, 2, 3]);
    const err = await sqlError(`select * from create_order($1, $2, $3, 'prepaid', '{}', $4::jsonb)`, [FOOD, foodCustomer, pickup, items()]);
    expect(err.code).toBe("P0003");
  });

  it("rejects sold-out items and empty orders", async () => {
    await db.query(`update shops set deposits_enabled = true where id = $1`, [FOOD]);
    const err = await sqlError(
      `select * from create_order($1, $2, $3, 'prepaid', '{}', $4::jsonb)`,
      [FOOD, foodCustomer, bangkokAt(3, "12:30", FOOD_DAYS), JSON.stringify([{ menu_item_id: soldOut, qty: 1 }])],
    );
    expect(err.code).toBe("P0004");
    const err2 = await sqlError(`select * from create_order($1, $2, $3, 'prepaid', '{}', '[]'::jsonb)`, [FOOD, foodCustomer, bangkokAt(3, "12:30", FOOD_DAYS)]);
    expect(err2.code).toBe("P0001");
  });

  it("holds prepaid orders as pending_payment", async () => {
    await db.query(`update shops set deposits_enabled = true where id = $1`, [FOOD]);
    const o = await one<{ status: string; hold_expires_at: string | null }>(
      `select * from create_order($1, $2, $3, 'prepaid', '{}', $4::jsonb)`, [FOOD, foodCustomer, bangkokAt(3, "12:45", FOOD_DAYS), items()],
    );
    expect(o.status).toBe("pending_payment");
    expect(o.hold_expires_at).not.toBeNull();
  });
});

describe("payments", () => {
  it("rejects a reused slip transaction ref", async () => {
    const b = await book("2030-06-01T03:00:00Z", "2030-06-01T04:00:00Z", "pending_payment");
    const id = (b.rows[0] as { id: string }).id;
    await db.query(`insert into payments (shop_id, booking_id, expected_satang, purpose, slip_trans_ref) values ($1, $2, 20000, 'deposit', 'TX-1')`, [SALON, id]);
    const err = await sqlError(`insert into payments (shop_id, booking_id, expected_satang, purpose, slip_trans_ref) values ($1, $2, 20000, 'deposit', 'TX-1')`, [SALON, id]);
    expect(err.code).toBe("23505");
  });
});

describe("row level security", () => {
  it("anon sees nothing", async () => {
    await asUser(db, null, async () => {
      expect((await db.query(`select * from shops`)).rows).toHaveLength(0);
      expect((await db.query(`select * from bookings`)).rows).toHaveLength(0);
    });
  });

  it("owners only see their own shop", async () => {
    await asUser(db, OWNER_BARBER, async () => {
      const shops = await db.query<{ id: string }>(`select id from shops`);
      expect(shops.rows.map((r) => r.id)).toEqual([BARBER]);
      expect((await db.query(`select * from bookings where shop_id = $1`, [SALON])).rows).toHaveLength(0);
      expect((await db.query(`select * from customers`)).rows).toHaveLength(0);
    });
    await asUser(db, OWNER_SALON, async () => {
      expect((await db.query(`select * from bookings`)).rows.length).toBeGreaterThan(0);
    });
  });

  it("owners cannot edit another shop", async () => {
    await asUser(db, OWNER_BARBER, async () => {
      const r = await db.query(`update services set price_satang = 1 where shop_id = $1`, [SALON]);
      expect(r.affectedRows).toBe(0);
    });
  });

  it("staff can access their shop's work but not another shop or its settings", async () => {
    await asUser(db, STAFF_SALON, async () => {
      const shops = await db.query<{ id: string }>(`select id from shops`);
      expect(shops.rows.map((row) => row.id)).toEqual([SALON]);
      expect((await db.query(`select * from services where shop_id = $1`, [BARBER])).rows).toHaveLength(0);
      expect((await db.query(`update services set price_satang = 1 where shop_id = $1`, [BARBER])).affectedRows).toBe(0);
      expect((await db.query(`update shops set phone = '0812345678' where id = $1`, [SALON])).affectedRows).toBe(0);
    });
  });

  it("kitchen access stays inside its food shop", async () => {
    await asUser(db, KITCHEN_FOOD, async () => {
      const shops = await db.query<{ id: string }>(`select id from shops`);
      expect(shops.rows.map((row) => row.id)).toEqual([FOOD]);
      expect((await db.query(`select * from services`)).rows).toHaveLength(0);
      expect((await db.query(`select * from menu_items`)).rows.length).toBeGreaterThan(0);
    });
  });

  it("platform admin has a separate global support scope", async () => {
    await asUser(db, PLATFORM_ADMIN, async () => {
      expect((await db.query<{ is_platform_admin: boolean }>(`select is_platform_admin()`)).rows[0].is_platform_admin).toBe(true);
      const shops = await db.query<{ id: string }>(`select id from shops order by id`);
      expect(shops.rows.map((row) => row.id)).toEqual([SALON, BARBER, FOOD, CLINIC, DENTAL_CLINIC, PHYSIO_CLINIC, MASSAGE_CLINIC].sort());
    });
  });

  it("owners cannot change protected booking fields", async () => {
    const b = await book("2030-07-01T03:00:00Z", "2030-07-01T04:00:00Z");
    const id = (b.rows[0] as { id: string }).id;
    await asUser(db, OWNER_SALON, async () => {
      const err = await sqlError(`update bookings set price_satang = 1 where id = $1`, [id]);
      expect(err.code).toBe("42501");
      await db.query(`update bookings set status = 'arrived' where id = $1`, [id]);
    });
  });

  it("kitchen can only toggle sold_out", async () => {
    await asUser(db, KITCHEN_FOOD, async () => {
      const r = await db.query(`update menu_items set sold_out = true where shop_id = $1 and sort = 2`, [FOOD]);
      expect(r.affectedRows).toBe(1);
      const err = await sqlError(`update menu_items set price_satang = 1 where shop_id = $1 and sort = 2`, [FOOD]);
      expect(err.code).toBe("42501");
    });
  });

  it("owners cannot change slug or LINE token", async () => {
    await asUser(db, OWNER_SALON, async () => {
      const err = await sqlError(`update shops set slug = 'hijack' where id = $1`, [SALON]);
      expect(err.code).toBe("42501");
      await db.query(`update shops set promptpay_id = '0811111111' where id = $1`, [SALON]);
    });
  });

  it("customer-facing functions are not callable by clients", async () => {
    await asUser(db, OWNER_SALON, async () => {
      const err = await sqlError(`select release_expired_holds()`);
      expect(err.code).toBe("42501");
    });
  });
});
