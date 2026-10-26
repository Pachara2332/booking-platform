import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, bangkokAt, createDb, FOOD, FOOD_DAYS, SALON } from "./harness";

const OWNER = "dddddddd-0000-4000-8000-000000000001";
let db: PGlite;
let customer: string;
let other: string;
let foodCustomer: string;
let staff: string;
let color: string;
let item: string;
let slot = 0;

async function code(sql: string, params: unknown[] = []) {
  try {
    await db.query(sql, params);
  } catch (e) {
    return (e as { code?: string }).code;
  }
  return "ok";
}

async function pendingBooking() {
  slot += 1;
  const r = await db.query<{ id: string; status: string }>(`select * from create_booking($1, $2, $3, $4, $5)`, [
    SALON, customer, color, staff, bangkokAt(slot, "10:00"),
  ]);
  return r.rows[0];
}

const begin = async (booking: string | null, order: string | null, cust = customer) =>
  (await db.query<{ id: string; expected_satang: number; status: string }>(`select * from begin_payment($1, $2, $3)`, [cust, booking, order])).rows[0];

const record = async (payment: string, ok: boolean, ref: string | null, reason: string | null = null) =>
  (await db.query<{ status: string; reject_reason: string | null; attempts: number }>(
    `select * from record_slip_result($1, $2, $3, $4, 'mock', '{}'::jsonb, $5, $6)`,
    [payment, ok, ref, ok ? 20000 : null, reason, `${SALON}/${payment}.jpg`],
  )).rows[0];

beforeAll(async () => {
  db = await createDb();
  const one = async (sql: string, params: unknown[] = []) => (await db.query<{ v: string }>(sql, params)).rows[0].v;
  await db.query(`update shops set deposits_enabled = true where id in ($1, $2)`, [SALON, FOOD]);
  customer = await one(`select upsert_customer($1, 'guest:p', 'P', null, 'v1') as v`, [SALON]);
  other = await one(`select upsert_customer($1, 'guest:q', 'Q', null, 'v1') as v`, [SALON]);
  foodCustomer = await one(`select upsert_customer($1, 'guest:p', 'P', null, 'v1') as v`, [FOOD]);
  staff = await one(`select id as v from staff where shop_id = $1 and sort = 1`, [SALON]);
  color = await one(`select id as v from services where shop_id = $1 and sort = 2`, [SALON]);
  item = await one(`select id as v from menu_items where shop_id = $1 and sort = 1`, [FOOD]);
  await db.exec(`insert into auth.users (id) values ('${OWNER}'); insert into shop_members values ('${SALON}', '${OWNER}', 'owner', now());`);
});

describe("deposit payments", () => {
  it("requires promptpay before deposits can be enabled", async () => {
    expect(await code(`update shops set promptpay_id = null where id = $1`, [SALON])).toBe("23514");
  });

  it("creates one pending payment per booking for the deposit amount", async () => {
    const b = await pendingBooking();
    expect(b.status).toBe("pending_payment");
    const p1 = await begin(b.id, null);
    const p2 = await begin(b.id, null);
    expect(p1.id).toBe(p2.id);
    expect(p1.expected_satang).toBe(20000);
    expect(await code(`select * from begin_payment($1, $2, null)`, [other, b.id])).toBe("P0001");
  });

  it("keeps the payment pending on a rejected slip, then confirms the booking on a good one", async () => {
    const b = await pendingBooking();
    const p = await begin(b.id, null);
    const bad = await record(p.id, false, null, "amount_mismatch");
    expect(bad).toMatchObject({ status: "pending", reject_reason: "amount_mismatch", attempts: 1 });
    expect((await db.query<{ slip_uploaded_at: string | null }>(`select slip_uploaded_at from payments where id = $1`, [p.id])).rows[0].slip_uploaded_at).not.toBeNull();
    const good = await record(p.id, true, "TX-GOOD-1");
    expect(good).toMatchObject({ status: "verified", attempts: 2 });
    const row = (await db.query<{ status: string; hold_expires_at: string | null }>(`select status, hold_expires_at from bookings where id = $1`, [b.id])).rows[0];
    expect(row).toEqual({ status: "confirmed", hold_expires_at: null });
    expect(await code(`select * from record_slip_result($1, true, 'TX-AGAIN', 1, 'mock', '{}', null, null)`, [p.id])).toBe("P0007");
  });

  it("rejects a slip already used for another payment", async () => {
    const b = await pendingBooking();
    const p = await begin(b.id, null);
    const dup = await record(p.id, true, "TX-GOOD-1");
    expect(dup).toMatchObject({ status: "pending", reject_reason: "duplicate_slip" });
    expect((await db.query<{ status: string }>(`select status from bookings where id = $1`, [b.id])).rows[0].status).toBe("pending_payment");
  });

  it("marks money received after the hold expired as refund_pending", async () => {
    const b = await pendingBooking();
    const p = await begin(b.id, null);
    await db.query(`update bookings set hold_expires_at = now() - interval '1 minute' where id = $1`, [b.id]);
    await db.query(`select release_expired_holds()`);
    expect(await code(`select * from begin_payment($1, $2, null)`, [customer, b.id])).toBe("P0007");
    const late = await record(p.id, true, "TX-LATE-1");
    expect(late.status).toBe("refund_pending");
  });

  it("flags a verified deposit for refund when the customer cancels in time", async () => {
    const b = await pendingBooking();
    const p = await begin(b.id, null);
    await record(p.id, true, "TX-CANCEL-1");
    await db.query(`select * from cancel_booking($1, $2)`, [b.id, customer]);
    expect((await db.query<{ status: string }>(`select status from payments where id = $1`, [p.id])).rows[0].status).toBe("refund_pending");
  });

  it("lets the owner mark refunds done but nothing else", async () => {
    const pending = (await db.query<{ id: string }>(`select id from payments where status = 'refund_pending' and shop_id = $1 limit 1`, [SALON])).rows[0].id;
    const verified = (await db.query<{ id: string }>(`select id from payments where status = 'verified' and shop_id = $1 limit 1`, [SALON])).rows[0].id;
    await asUser(db, OWNER, async () => {
      await db.query(`update payments set status = 'refunded' where id = $1`, [pending]);
      expect(await code(`update payments set status = 'refunded' where id = $1`, [verified])).toBe("P0001");
      expect(await code(`update payments set paid_satang = 1 where id = $1`, [pending])).toBe("42501");
    });
  });

  it("finds a payment only for its own customer", async () => {
    const b = await pendingBooking();
    const p = await begin(b.id, null);
    expect((await db.query(`select * from customer_payment($1, $2) where id is not null`, [p.id, customer])).rows).toHaveLength(1);
    expect((await db.query(`select * from customer_payment($1, $2) where id is not null`, [p.id, other])).rows).toHaveLength(0);
  });
});

describe("prepaid orders", () => {
  it("moves a prepaid order to the kitchen once paid", async () => {
    const o = (await db.query<{ id: string; status: string; total_satang: number }>(
      `select * from create_order($1, $2, $3, 'prepaid', '{}', $4::jsonb)`,
      [FOOD, foodCustomer, bangkokAt(3, "11:30", FOOD_DAYS), JSON.stringify([{ menu_item_id: item, qty: 2 }])],
    )).rows[0];
    expect(o.status).toBe("pending_payment");
    const p = await begin(null, o.id, foodCustomer);
    expect(p.expected_satang).toBe(o.total_satang);
    await record(p.id, true, "TX-FOOD-1");
    expect((await db.query<{ status: string }>(`select status from orders where id = $1`, [o.id])).rows[0].status).toBe("wait");
  });
});
