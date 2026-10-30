import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, bangkokAt, createDb, FOOD, FOOD_DAYS, SALON } from "./harness";

const OWNER = "dddddddd-0000-4000-8000-000000000001";
const FOOD_OWNER = "dddddddd-0000-4000-8000-000000000009";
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

const beginBalance = async (booking: string, cust = customer) =>
  (await db.query<{ id: string; expected_satang: number; purpose: string; status: string }>(`select * from begin_balance_payment($1, $2)`, [cust, booking])).rows[0];

const completeService = async (booking: string, cust = customer) =>
  (await db.query<{ id: string; status: string }>(`select * from customer_complete_booking($1, $2)`, [booking, cust])).rows[0];

const record = async (payment: string, ok: boolean, ref: string | null, reason: string | null = null) =>
  (await db.query<{ status: string; reject_reason: string | null; attempts: number }>(
    `select * from record_slip_result($1, $2, $3, $4, 'mock', '{}'::jsonb, $5, $6)`,
    [payment, ok, ref, ok ? 20000 : null, reason, `${SALON}/${payment}.jpg`],
  )).rows[0];

const submitForReview = async (payment: string, cust = customer, ref = `TX-MANUAL-${payment}`) =>
  (await db.query<{ status: string; review_requested_at: string | null; reported_trans_ref: string | null }>(
    `select * from record_slip_submission($1, $2, 20000, $3, $4)`,
    [payment, cust, ref, `${SALON}/${payment}/review.jpg`],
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
  await db.exec(`
    insert into auth.users (id) values ('${OWNER}'), ('${FOOD_OWNER}');
    insert into shop_members values ('${SALON}', '${OWNER}', 'owner', now()), ('${FOOD}', '${FOOD_OWNER}', 'owner', now());
  `);
});

describe("deposit payments", () => {
  it("requires promptpay before deposits can be enabled", async () => {
    expect(await code(`update shops set promptpay_id = null where id = $1`, [SALON])).toBe("23514");
  });

  it("allows a shop QR as the payment method and keeps deposits blocked if both methods are removed", async () => {
    await db.query(`update shops set payment_qr_path = $2 where id = $1`, [SALON, `${SALON}/pay-qr.png`]);
    await db.query(`update shops set promptpay_id = null where id = $1`, [SALON]);

    expect((await db.query<{ payment_qr_path: string }>(`select payment_qr_path from shops where id = $1`, [SALON])).rows[0].payment_qr_path).toBe(`${SALON}/pay-qr.png`);
    expect(await code(`update shops set payment_qr_path = null where id = $1`, [SALON])).toBe("23514");

    await db.query(`update shops set promptpay_id = '0812345678', payment_qr_path = null where id = $1`, [SALON]);
  });

  it("removes the external slip-provider settings functions and credential columns", async () => {
    expect((await db.query<{ settings: string | null }>(`select to_regprocedure('public.slip_provider_settings(uuid)')::text as settings`)).rows[0].settings).toBeNull();
    expect((await db.query<{ configure: string | null }>(`select to_regprocedure('public.configure_slip_provider(uuid,text,text)')::text as configure`)).rows[0].configure).toBeNull();
    expect((await db.query<{ exists: string | null }>(`select column_name as exists from information_schema.columns where table_schema = 'public' and table_name = 'shops' and column_name = 'slip_token_secret_id'`)).rows).toHaveLength(0);
  });

  it("limits shop payment QR uploads to owners of the matching shop", async () => {
    await asUser(db, OWNER, async () => {
      await db.query(`insert into storage.objects (bucket_id, name) values ('shop-payment-qrs', $1)`, [`${SALON}/qr.png`]);
    });
    let crossShop: string | undefined;
    await asUser(db, OWNER, async () => {
      crossShop = await code(`insert into storage.objects (bucket_id, name) values ('shop-payment-qrs', $1)`, [`${FOOD}/qr.png`]);
    });
    expect(crossShop).toBe("42501");
    const outsider = "dddddddd-0000-4000-8000-000000000004";
    await db.exec(`insert into auth.users (id) values ('${outsider}')`);
    let denied: string | undefined;
    await asUser(db, outsider, async () => {
      denied = await code(`insert into storage.objects (bucket_id, name) values ('shop-payment-qrs', $1)`, [`${SALON}/qr.png`]);
    });
    expect(denied).toBe("42501");
  });

  it("creates one pending payment per booking for the deposit amount", async () => {
    const b = await pendingBooking();
    expect(b.status).toBe("pending_payment");
    const p1 = await begin(b.id, null);
    const p2 = await begin(b.id, null);
    expect(p1.id).toBe(p2.id);
    expect(p1.expected_satang).toBe(20000);
    expect((await db.query<{ purpose: string }>(`select purpose from payments where id = $1`, [p1.id])).rows[0].purpose).toBe("deposit");
    expect(await code(`select * from begin_payment($1, $2, null)`, [other, b.id])).toBe("P0001");
  });

  it("creates one balance payment for the amount remaining after the verified deposit", async () => {
    const b = await pendingBooking();
    const deposit = await begin(b.id, null);
    await record(deposit.id, true, `TX-BALANCE-DEPOSIT-${deposit.id}`);
    await db.query(`update bookings set status = 'arrived' where id = $1`, [b.id]);
    await db.query(`update bookings set status = 'completed' where id = $1`, [b.id]);

    const first = await beginBalance(b.id);
    const second = await beginBalance(b.id);
    const total = (await db.query<{ price_satang: number }>(`select price_satang from bookings where id = $1`, [b.id])).rows[0].price_satang;

    expect(first).toMatchObject({ id: second.id, purpose: "balance", expected_satang: total - 20000, status: "pending" });
    expect((await db.query<{ paid_satang: number; balance_satang: number; balance_payment_id: string }>(
      `select * from customer_booking_payments($1) where booking_id = $2`, [customer, b.id],
    )).rows[0]).toMatchObject({ paid_satang: 20000, balance_satang: first.expected_satang, balance_payment_id: first.id });
    expect(await code(`select * from begin_balance_payment($1, $2)`, [other, b.id])).toBe("P0001");
    expect(await code(`update bookings set status = 'arrived' where id = $1`, [b.id])).toBe("P0001");
  });

  it("lets only the booking customer confirm an arrived service as complete", async () => {
    const b = await pendingBooking();
    const deposit = await begin(b.id, null);
    await record(deposit.id, true, `TX-CUSTOMER-COMPLETE-${deposit.id}`);
    await db.query(`update bookings set status = 'arrived' where id = $1`, [b.id]);

    expect(await code(`select * from customer_complete_booking($1, $2)`, [b.id, other])).toBe("P0001");
    expect((await db.query<{ status: string }>(`select status from bookings where id = $1`, [b.id])).rows[0].status).toBe("arrived");
    expect(await completeService(b.id)).toMatchObject({ id: b.id, status: "completed" });
    expect(await code(`select * from customer_complete_booking($1, $2)`, [b.id, customer])).toBe("P0007");
  });

  it("does not let a customer complete a service before arrival", async () => {
    const b = await pendingBooking();
    expect(await code(`select * from customer_complete_booking($1, $2)`, [b.id, customer])).toBe("P0007");
  });

  it("charges the full service price after completion when no deposit was taken", async () => {
    await db.query(`update shops set deposits_enabled = false where id = $1`, [SALON]);
    try {
      const b = await pendingBooking();
      expect(b.status).toBe("confirmed");
      await db.query(`update bookings set status = 'arrived' where id = $1`, [b.id]);
      await db.query(`update bookings set status = 'completed' where id = $1`, [b.id]);
      const payment = await beginBalance(b.id);
      const total = (await db.query<{ price_satang: number }>(`select price_satang from bookings where id = $1`, [b.id])).rows[0].price_satang;
      expect(payment.expected_satang).toBe(total);
    } finally {
      await db.query(`update shops set deposits_enabled = true where id = $1`, [SALON]);
    }
  });

  it("accepts a reviewed balance payment without changing the completed booking", async () => {
    const b = await pendingBooking();
    const deposit = await begin(b.id, null);
    await record(deposit.id, true, `TX-BALANCE-REVIEW-DEPOSIT-${deposit.id}`);
    await db.query(`update bookings set status = 'arrived' where id = $1`, [b.id]);
    await db.query(`update bookings set status = 'completed' where id = $1`, [b.id]);
    const balance = await beginBalance(b.id);
    await submitForReview(balance.id, customer, "TX-BALANCE-REVIEW");

    const confirmed = (await db.query<{ status: string; purpose: string }>(
      `select * from confirm_slip_review($1, $2, $3, $4)`, [SALON, balance.id, OWNER, balance.expected_satang],
    )).rows[0];
    const total = (await db.query<{ price_satang: number }>(`select price_satang from bookings where id = $1`, [b.id])).rows[0].price_satang;

    expect(confirmed).toMatchObject({ status: "verified", purpose: "balance" });
    expect((await db.query<{ status: string }>(`select status from bookings where id = $1`, [b.id])).rows[0].status).toBe("completed");
    expect(await code(`select * from begin_balance_payment($1, $2)`, [customer, b.id])).toBe("P0007");
    expect((await db.query<{ paid_satang: number; balance_satang: number }>(
      `select * from customer_booking_payments($1) where booking_id = $2`, [customer, b.id],
    )).rows[0]).toMatchObject({ paid_satang: total, balance_satang: 0 });
  });

  it("accepts a verified balance result without routing a completed booking to refund", async () => {
    const b = await pendingBooking();
    const deposit = await begin(b.id, null);
    await record(deposit.id, true, `TX-BALANCE-AUTO-DEPOSIT-${deposit.id}`);
    await db.query(`update bookings set status = 'arrived' where id = $1`, [b.id]);
    await db.query(`update bookings set status = 'completed' where id = $1`, [b.id]);
    const balance = await beginBalance(b.id);
    const result = (await db.query<{ status: string; purpose: string }>(
      `select * from record_slip_result($1, true, $2, $3, 'mock', '{}'::jsonb, null, $4)`,
      [balance.id, `TX-BALANCE-AUTO-${balance.id}`, balance.expected_satang, `${SALON}/${balance.id}/balance.jpg`],
    )).rows[0];

    expect(result).toMatchObject({ status: "verified", purpose: "balance" });
    expect((await db.query<{ status: string }>(`select status from bookings where id = $1`, [b.id])).rows[0].status).toBe("completed");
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

  it("stores a manual slip claim without confirming payment or booking", async () => {
    const b = await pendingBooking();
    const p = await begin(b.id, null);
    const submitted = await submitForReview(p.id, customer, "TX-MANUAL-1");

    expect(submitted).toMatchObject({ status: "pending", reported_trans_ref: "TX-MANUAL-1" });
    expect(submitted.review_requested_at).not.toBeNull();
    expect((await db.query<{ status: string }>(`select status from bookings where id = $1`, [b.id])).rows[0].status).toBe("pending_payment");
    expect((await begin(b.id, null)).id).toBe(p.id);
  });

  it("confirms a manually reviewed slip only for an owner of the same shop", async () => {
    const b = await pendingBooking();
    const p = await begin(b.id, null);
    await submitForReview(p.id, customer, "TX-MANUAL-CONFIRM");

    expect(await code(`select * from confirm_slip_review($1, $2, $3, 22000)`, [FOOD, p.id, OWNER])).toBe("P0001");

    const confirmed = (await db.query<{ status: string; paid_satang: number; slip_trans_ref: string; verified_by: string }>(
      `select * from confirm_slip_review($1, $2, $3, 22000)`, [SALON, p.id, OWNER],
    )).rows[0];

    expect(confirmed).toMatchObject({ status: "verified", paid_satang: 22000, slip_trans_ref: "TX-MANUAL-CONFIRM", verified_by: OWNER });
    expect((await db.query<{ status: string }>(`select status from bookings where id = $1`, [b.id])).rows[0].status).toBe("confirmed");
  });

  it("rejects manually reviewed slips from non-owners and lets the owner reject for resubmission", async () => {
    const b = await pendingBooking();
    const p = await begin(b.id, null);
    await submitForReview(p.id);
    const staffUser = "dddddddd-0000-4000-8000-000000000002";
    await db.exec(`insert into auth.users (id) values ('${staffUser}'); insert into shop_members values ('${SALON}', '${staffUser}', 'staff', now());`);

    expect(await code(`select * from reject_slip_review($1, $2, $3)`, [SALON, p.id, staffUser])).toBe("P0001");
    const rejected = (await db.query<{ status: string; review_requested_at: string | null; reject_reason: string }>(
      `select * from reject_slip_review($1, $2, $3)`, [SALON, p.id, OWNER],
    )).rows[0];

    expect(rejected).toMatchObject({ status: "pending", review_requested_at: null, reject_reason: "merchant_rejected" });
  });

  it("does not verify the same manually reported transfer reference twice", async () => {
    const first = await begin((await pendingBooking()).id, null);
    const second = await begin((await pendingBooking()).id, null);
    await submitForReview(first.id, customer, "TX-DUPLICATE-MANUAL");
    await submitForReview(second.id, customer, "TX-DUPLICATE-MANUAL");
    await db.query(`select * from confirm_slip_review($1, $2, $3, 20000)`, [SALON, first.id, OWNER]);

    expect(await code(`select * from confirm_slip_review($1, $2, $3, 20000)`, [SALON, second.id, OWNER])).toBe("P0001");
    expect((await db.query<{ review_requested_at: string | null; status: string }>(`select status, review_requested_at from payments where id = $1`, [second.id])).rows[0].review_requested_at).not.toBeNull();
  });

  it("routes a manually confirmed late payment to refund pending", async () => {
    const b = await pendingBooking();
    const p = await begin(b.id, null);
    await submitForReview(p.id);
    await db.query(`update bookings set hold_expires_at = now() - interval '1 minute' where id = $1`, [b.id]);
    await db.query(`select release_expired_holds()`);

    const late = (await db.query<{ status: string }>(`select * from confirm_slip_review($1, $2, $3, 20000)`, [SALON, p.id, OWNER])).rows[0];

    expect(late.status).toBe("refund_pending");
    expect((await db.query<{ status: string }>(`select status from bookings where id = $1`, [b.id])).rows[0].status).toBe("cancelled");
  });

  it("returns owner-scoped dashboard payment and customer metrics", async () => {
    const b = await pendingBooking();
    const p = await begin(b.id, null);
    await submitForReview(p.id, customer, `TX-METRIC-${p.id}`);
    const start = new Date(Date.now() - 60_000).toISOString();
    const end = new Date(Date.now() + 370 * 24 * 60 * 60_000).toISOString();
    let metrics: { confirmed_satang: number; pending_satang: number; pending_count: number; customer_count: number } | undefined;

    await asUser(db, OWNER, async () => {
      metrics = (await db.query(`select * from shop_payment_metrics($1, $2, $3)`, [SALON, start, end])).rows[0] as typeof metrics;
    });

    expect(metrics?.pending_satang).toBeGreaterThanOrEqual(20000);
    expect(metrics?.pending_count).toBeGreaterThanOrEqual(1);
    expect(metrics?.customer_count).toBeGreaterThanOrEqual(1);

    await db.query(`select * from confirm_slip_review($1, $2, $3, 20000)`, [SALON, p.id, OWNER]);
    await asUser(db, OWNER, async () => {
      metrics = (await db.query(`select * from shop_payment_metrics($1, $2, $3)`, [SALON, start, end])).rows[0] as typeof metrics;
    });
    expect(metrics?.confirmed_satang).toBeGreaterThanOrEqual(20000);

    const outsider = "dddddddd-0000-4000-8000-000000000003";
    await db.exec(`insert into auth.users (id) values ('${outsider}')`);
    let denied: string | undefined = "ok";
    await asUser(db, outsider, async () => {
      denied = await code(`select * from shop_payment_metrics($1, $2, $3)`, [SALON, start, end]);
    });
    expect(denied).toBe("P0001");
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
  it("keeps a food order out of the kitchen until the owner reviews its slip", async () => {
    const o = (await db.query<{ id: string; status: string; total_satang: number }>(
      `select * from create_order($1, $2, $3, 'prepaid', '{}', $4::jsonb)`,
      [FOOD, foodCustomer, bangkokAt(4, "11:30", FOOD_DAYS), JSON.stringify([{ menu_item_id: item, qty: 2 }])],
    )).rows[0];
    const p = await begin(null, o.id, foodCustomer);
    await db.query(`select * from record_slip_submission($1, $2, $3, $4, $5)`, [
      p.id, foodCustomer, o.total_satang, "TX-FOOD-MANUAL-1", `${FOOD}/${p.id}/review.jpg`,
    ]);
    expect((await db.query<{ status: string }>(`select status from orders where id = $1`, [o.id])).rows[0].status).toBe("pending_payment");

    await db.query(`select * from confirm_slip_review($1, $2, $3, $4)`, [FOOD, p.id, FOOD_OWNER, o.total_satang]);
    expect((await db.query<{ status: string }>(`select status from orders where id = $1`, [o.id])).rows[0].status).toBe("wait");
  });

  it("moves a prepaid order to the kitchen once paid", async () => {
    const o = (await db.query<{ id: string; status: string; total_satang: number }>(
      `select * from create_order($1, $2, $3, 'prepaid', '{}', $4::jsonb)`,
      [FOOD, foodCustomer, bangkokAt(3, "11:30", FOOD_DAYS), JSON.stringify([{ menu_item_id: item, qty: 2 }])],
    )).rows[0];
    expect(o.status).toBe("pending_payment");
    const p = await begin(null, o.id, foodCustomer);
    expect(p.expected_satang).toBe(o.total_satang);
    expect((await db.query<{ purpose: string }>(`select purpose from payments where id = $1`, [p.id])).rows[0].purpose).toBe("order");
    await record(p.id, true, "TX-FOOD-1");
    expect((await db.query<{ status: string }>(`select status from orders where id = $1`, [o.id])).rows[0].status).toBe("wait");
  });
});
