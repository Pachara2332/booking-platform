import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, bangkokAt, createDb, FOOD, FOOD_DAYS, SALON } from "./harness";

const KITCHEN = "cccccccc-0000-4000-8000-000000000001";

let db: PGlite;
let customer: string;
let other: string;
let staff: string;
let cut: string;
let color: string;
let fon: string;

async function sqlError(sql: string, params: unknown[] = []) {
  try {
    await db.query(sql, params);
  } catch (e) {
    return e as { code?: string; message: string };
  }
  throw new Error("expected query to fail: " + sql);
}

function bangkok(daysAhead: number, time: string) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysAhead);
  const date = d.toISOString().slice(0, 10);
  return `${date}T${time}:00+07:00`;
}

async function create(starts: string, svc = cut, st = staff, cust = customer) {
  const r = await db.query<{ id: string; status: string; code: string; ends_at: Date; price_satang: number; deposit_satang: number }>(
    `select * from create_booking($1, $2, $3, $4, $5)`,
    [SALON, cust, svc, st, starts],
  );
  return r.rows[0];
}

beforeAll(async () => {
  db = await createDb();
  const id = async (sql: string, params: unknown[] = []) => (await db.query<{ id: string }>(sql, params)).rows[0].id;
  customer = (await db.query<{ v: string }>(`select upsert_customer($1, 'guest:a', 'ลูกค้า A', '0811111111', 'v1') as v`, [SALON])).rows[0].v;
  other = (await db.query<{ v: string }>(`select upsert_customer($1, 'guest:b', 'ลูกค้า B', null, 'v1') as v`, [SALON])).rows[0].v;
  staff = await id(`select id from staff where shop_id = $1 and name = 'ช่างมิ้นท์'`, [SALON]);
  fon = await id(`select id from staff where shop_id = $1 and name = 'ช่างฝน'`, [SALON]);
  cut = await id(`select id from services where shop_id = $1 and sort = 1`, [SALON]);
  color = await id(`select id from services where shop_id = $1 and sort = 2`, [SALON]);
  await db.exec(`
    insert into auth.users (id) values ('${KITCHEN}');
    insert into shop_members (shop_id, user_id, role) values ('${FOOD}', '${KITCHEN}', 'kitchen');
  `);
});

describe("upsert_customer", () => {
  it("keeps one row per shop and LINE id, updating contact details", async () => {
    const again = (await db.query<{ v: string }>(`select upsert_customer($1, 'guest:a', '', '0822222222', 'v1') as v`, [SALON])).rows[0].v;
    expect(again).toBe(customer);
    const row = (await db.query<{ display_name: string; phone: string }>(`select display_name, phone from customers where id = $1`, [customer])).rows[0];
    expect(row).toEqual({ display_name: "ลูกค้า A", phone: "0822222222" });
  });
});

describe("create_booking", () => {
  it("keeps services that are referenced by booking history", async () => {
    const b = await create(bangkok(3, "10:00"));
    const error = await sqlError(`delete from services where id = $1 and shop_id = $2`, [cut, SALON]);
    expect(error.code).toBe("23503");
    expect((await db.query(`select id from bookings where id = $1`, [b.id])).rows).toHaveLength(1);
  });

  it("books inside opening hours with server-computed end, price and code", async () => {
    const b = await create(bangkok(2, "10:00"));
    expect(b.status).toBe("confirmed");
    expect(b.price_satang).toBe(35000);
    expect(b.code).toMatch(/^[A-Z2-9]{6}$/);
    expect(new Date(b.ends_at).toISOString()).toBe(new Date(bangkok(2, "11:00")).toISOString());
  });

  it("rejects outside opening hours, in the past and overlapping", async () => {
    expect((await sqlError(`select * from create_booking($1,$2,$3,$4,$5)`, [SALON, customer, cut, staff, bangkok(2, "09:00")])).code).toBe("P0005");
    expect((await sqlError(`select * from create_booking($1,$2,$3,$4,$5)`, [SALON, customer, color, staff, bangkok(2, "18:00")])).code).toBe("P0005");
    expect((await sqlError(`select * from create_booking($1,$2,$3,$4,$5)`, [SALON, customer, cut, staff, bangkok(-1, "12:00")])).code).toBe("P0002");
    expect((await sqlError(`select * from create_booking($1,$2,$3,$4,$5)`, [SALON, other, cut, staff, bangkok(2, "10:30")])).code).toBe("23P01");
  });

  it("rejects staff who do not offer the service, closures and time off", async () => {
    await db.query(`delete from staff_services where staff_id = $1 and service_id = $2`, [fon, color]);
    expect((await sqlError(`select * from create_booking($1,$2,$3,$4,$5)`, [SALON, customer, color, fon, bangkok(3, "10:00")])).code).toBe("P0006");
    await db.query(`insert into shop_closures (shop_id, day) values ($1, ($2::timestamptz at time zone 'Asia/Bangkok')::date)`, [SALON, bangkok(4, "10:00")]);
    expect((await sqlError(`select * from create_booking($1,$2,$3,$4,$5)`, [SALON, customer, cut, staff, bangkok(4, "12:00")])).code).toBe("P0005");
    await db.query(`insert into staff_time_off (shop_id, staff_id, period) values ($1, $2, tstzrange($3, $4))`, [SALON, staff, bangkok(5, "12:00"), bangkok(5, "14:00")]);
    expect((await sqlError(`select * from create_booking($1,$2,$3,$4,$5)`, [SALON, customer, cut, staff, bangkok(5, "13:00")])).code).toBe("P0005");
    await create(bangkok(5, "14:00"));
  });

  it("holds bookings that need a deposit only when the shop enables deposits", async () => {
    expect((await create(bangkok(6, "10:00"), color)).status).toBe("confirmed");
    await db.query(`update shops set deposits_enabled = true where id = $1`, [SALON]);
    const b = await create(bangkok(6, "13:00"), color);
    expect(b).toMatchObject({ status: "pending_payment", deposit_satang: 20000 });
    await db.query(`update shops set deposits_enabled = false where id = $1`, [SALON]);
  });
});

describe("customer changes", () => {
  it("reschedules and cancels own bookings", async () => {
    const b = await create(bangkok(8, "10:00"));
    const moved = (await db.query<{ starts_at: Date; ends_at: Date }>(`select * from reschedule_booking($1, $2, $3)`, [b.id, customer, bangkok(8, "15:00")])).rows[0];
    expect(new Date(moved.ends_at).toISOString()).toBe(new Date(bangkok(8, "16:00")).toISOString());
    expect((await sqlError(`select * from cancel_booking($1, $2)`, [b.id, other])).code).toBe("P0001");
    const c = (await db.query<{ status: string }>(`select * from cancel_booking($1, $2)`, [b.id, customer])).rows[0];
    expect(c.status).toBe("cancelled");
    expect((await sqlError(`select * from cancel_booking($1, $2)`, [b.id, customer])).code).toBe("P0007");
  });

  it("blocks changes inside the cancellation window", async () => {
    await db.query(`update shops set cancel_before_hours = 168 where id = $1`, [SALON]);
    const b = await create(bangkok(3, "15:00"));
    expect((await sqlError(`select * from cancel_booking($1, $2)`, [b.id, customer])).code).toBe("P0008");
    expect((await sqlError(`select * from reschedule_booking($1, $2, $3)`, [b.id, customer, bangkok(3, "16:00")])).code).toBe("P0008");
    await db.query(`update shops set cancel_before_hours = 2 where id = $1`, [SALON]);
  });

  it("counts visits on completion and undo", async () => {
    const b = await create(bangkok(9, "10:00"));
    await db.query(`update bookings set status = 'arrived' where id = $1`, [b.id]);
    await db.query(`update bookings set status = 'completed' where id = $1`, [b.id]);
    expect((await db.query<{ visit_count: number }>(`select visit_count from customers where id = $1`, [customer])).rows[0].visit_count).toBe(1);
    await db.query(`update bookings set status = 'arrived' where id = $1`, [b.id]);
    expect((await db.query<{ visit_count: number }>(`select visit_count from customers where id = $1`, [customer])).rows[0].visit_count).toBe(0);
  });
});

describe("orders", () => {
  let foodCustomer: string;
  let item: string;

  beforeAll(async () => {
    await db.query(`update shops set deposits_enabled = true where id = $1`, [FOOD]);
    foodCustomer = (await db.query<{ v: string }>(`select upsert_customer($1, 'guest:a', 'ลูกค้า A', null, 'v1') as v`, [FOOD])).rows[0].v;
    item = (await db.query<{ id: string }>(`select id from menu_items where shop_id = $1 and sort = 1`, [FOOD])).rows[0].id;
  });

  async function order() {
    return (await db.query<{ id: string }>(`select * from create_order($1, $2, $3, 'prepaid', '{}', $4::jsonb)`, [
      FOOD, foodCustomer, bangkokAt(10, "12:00", FOOD_DAYS), JSON.stringify([{ menu_item_id: item, qty: 1 }]),
    ])).rows[0].id;
  }

  async function paidOrder() {
    const id = await order();
    const payment = (await db.query<{ id: string; expected_satang: number }>(`select * from begin_payment($1, null, $2)`, [foodCustomer, id])).rows[0];
    await db.query(`select * from record_slip_result($1, true, $2, $3, 'mock', '{}'::jsonb, null, $4)`, [
      payment.id, `TX-ORDER-${id}`, payment.expected_satang, `${FOOD}/${payment.id}.jpg`,
    ]);
    return id;
  }

  it("customer cancels only while waiting", async () => {
    const id = await paidOrder();
    await db.query(`select * from cancel_order($1, $2)`, [id, foodCustomer]);
    const id2 = await paidOrder();
    await db.query(`update orders set status = 'cooking' where id = $1`, [id2]);
    expect((await sqlError(`select * from cancel_order($1, $2)`, [id2, foodCustomer])).code).toBe("P0007");
  });

  it("kitchen moves orders through the flow but cannot edit totals", async () => {
    const id = await paidOrder();
    await asUser(db, KITCHEN, async () => {
      await db.query(`update orders set status = 'cooking' where id = $1`, [id]);
      await db.query(`update orders set status = 'ready' where id = $1`, [id]);
      expect((await sqlError(`update orders set total_satang = 1 where id = $1`, [id])).code).toBe("42501");
      expect((await sqlError(`update orders set status = 'wait' where id = $1`, [id])).message).toMatch(/not allowed/);
    });
  });
});

describe("staff_busy", () => {
  it("returns active bookings and time off, skipping cancelled, expired holds and the ignored booking", async () => {
    const day = bangkok(12, "00:00");
    const end = bangkok(13, "00:00");
    const keep = await create(bangkok(12, "10:00"));
    const gone = await create(bangkok(12, "12:00"));
    await db.query(`select * from cancel_booking($1, $2)`, [gone.id, customer]);
    await db.query(
      `insert into bookings (shop_id, customer_id, staff_id, service_id, starts_at, ends_at, status, price_satang, code, hold_expires_at)
       values ($1, $2, $3, $4, $5, $6, 'pending_payment', 1, 'EXPIRD', now() - interval '1 minute')`,
      [SALON, customer, staff, cut, bangkok(12, "14:00"), bangkok(12, "15:00")],
    );
    await db.query(`insert into staff_time_off (shop_id, staff_id, period) values ($1, $2, tstzrange($3, $4))`, [SALON, staff, bangkok(12, "16:00"), bangkok(12, "17:00")]);
    const rows = (await db.query<{ starts_at: Date }>(`select * from staff_busy($1, $2, $3) order by starts_at`, [staff, day, end])).rows;
    expect(rows.map((r) => new Date(r.starts_at).toISOString())).toEqual([
      new Date(bangkok(12, "10:00")).toISOString(),
      new Date(bangkok(12, "16:00")).toISOString(),
    ]);
    const ignored = (await db.query(`select * from staff_busy($1, $2, $3, $4)`, [staff, day, end, keep.id])).rows;
    expect(ignored).toHaveLength(1);
  });
});
