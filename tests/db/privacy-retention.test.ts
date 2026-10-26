import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { bangkokAt, createDb, SALON } from "./harness";

let db: PGlite;
let customer: string;
let oldCustomer: string;
let activeCustomer: string;
let arrivedCustomer: string;
let service: string;
let staff: string;

beforeAll(async () => {
  db = await createDb();
  await db.query(`update shops set deposits_enabled = true where id = $1`, [SALON]);
  const id = async (sql: string, params: unknown[] = []) => (await db.query<{ id: string }>(sql, params)).rows[0].id;
  customer = await id(`select upsert_customer($1, 'guest:privacy-old', 'Old customer', '+66811111111', 'v1') as id`, [SALON]);
  oldCustomer = await id(`select upsert_customer($1, 'guest:privacy-history', 'Historical customer', '+66813333333', 'v1') as id`, [SALON]);
  activeCustomer = await id(`select upsert_customer($1, 'guest:privacy-active', 'Active customer', '+66812222222', 'v1') as id`, [SALON]);
  arrivedCustomer = await id(`select upsert_customer($1, 'guest:privacy-arrived', 'Arrived customer', '+66814444444', 'v1') as id`, [SALON]);
  service = await id(`select id from services where shop_id = $1 and deposit_satang > 0 limit 1`, [SALON]);
  staff = await id(`select id from staff where shop_id = $1 limit 1`, [SALON]);
});

describe("privacy retention", () => {
  it("returns only slips older than 90 days and clears the stored image without deleting payment records", async () => {
    const booking = await db.query<{ id: string }>(`select id from create_booking($1, $2, $3, $4, $5)`, [SALON, customer, service, staff, bangkokAt(3, "10:00")]);
    const payment = await db.query<{ id: string }>(`select id from begin_payment($1, $2, null)`, [customer, booking.rows[0].id]);
    const paymentId = payment.rows[0].id;
    await db.query(`update payments set slip_path = $2, slip_uploaded_at = now() - interval '91 days', provider_response = '{"reason":"old"}', paid_satang = 25000 where id = $1`, [paymentId, `${SALON}/${paymentId}/old.jpg`]);

    const due = await db.query<{ payment_id: string; shop_id: string; slip_path: string }>(`select * from expired_payment_slips()`);
    expect(due.rows).toContainEqual({ payment_id: paymentId, shop_id: SALON, slip_path: `${SALON}/${paymentId}/old.jpg` });

    expect((await db.query<{ clear_expired_payment_slip: boolean }>(`select clear_expired_payment_slip($1, 'wrong/path.jpg')`, [paymentId])).rows[0].clear_expired_payment_slip).toBe(false);
    await db.query(`select clear_expired_payment_slip($1, $2)`, [paymentId, `${SALON}/${paymentId}/old.jpg`]);
    const saved = await db.query<{ slip_path: string | null; provider_response: unknown; paid_satang: number | null }>(`select slip_path, provider_response, paid_satang from payments where id = $1`, [paymentId]);
    expect(saved.rows[0]).toEqual({ slip_path: null, provider_response: null, paid_satang: 25000 });
  });

  it("anonymizes inactive customer profiles after two years and retains transaction history", async () => {
    const booking = await db.query<{ id: string }>(`select id from create_booking($1, $2, $3, $4, $5)`, [SALON, oldCustomer, service, staff, bangkokAt(4, "10:00")]);
    await db.query(`update bookings set status = 'confirmed' where id = $1`, [booking.rows[0].id]);
    await db.query(`update bookings set status = 'arrived' where id = $1`, [booking.rows[0].id]);
    await db.query(`update bookings set status = 'completed', starts_at = now() - interval '3 years', ends_at = now() - interval '3 years' + interval '1 hour', customer_request = 'private request' where id = $1`, [booking.rows[0].id]);
    await db.query(`update customers set created_at = now() - interval '3 years', phone_verified_at = now() - interval '3 years', phone_link_consent_at = now() - interval '3 years', phone_link_consent_version = 'v1', note = 'private note' where id = $1`, [oldCustomer]);
    await db.query(`insert into customer_identities (shop_id, identity_id, customer_id) values ($1, 'U11111111111111111111111111111111', $2)`, [SALON, oldCustomer]);
    await db.query(`select process_line_webhook_event($1, 'U11111111111111111111111111111111', 'event-privacy', 'message', 'private chat', 'line-message-privacy', 1780000000000)`, [SALON]);

    const changed = await db.query<{ anonymize_expired_customer_profiles: number }>(`select anonymize_expired_customer_profiles()`);
    expect(changed.rows[0].anonymize_expired_customer_profiles).toBe(1);
    const profile = await db.query<{ line_user_id: string; display_name: string | null; phone: string | null; phone_verified_at: string | null; note: string | null }>(`select line_user_id, display_name, phone, phone_verified_at, note from customers where id = $1`, [oldCustomer]);
    expect(profile.rows[0]).toEqual({ line_user_id: `deleted:${oldCustomer}`, display_name: null, phone: null, phone_verified_at: null, note: null });
    expect((await db.query(`select id from bookings where id = $1 and customer_id = $2`, [booking.rows[0].id, oldCustomer])).rows).toHaveLength(1);
    expect((await db.query<{ customer_request: string }>(`select customer_request from bookings where id = $1`, [booking.rows[0].id])).rows[0].customer_request).toBe("");
    expect((await db.query(`select customer_id from customer_identities where customer_id = $1`, [oldCustomer])).rows).toHaveLength(0);
    expect((await db.query(`select id from line_conversations where shop_id = $1 and line_user_id = 'U11111111111111111111111111111111'`, [SALON])).rows).toHaveLength(0);
    const unavailable = await db.query(`select create_booking($1, $2, $3, $4, $5)`, [SALON, oldCustomer, service, staff, bangkokAt(30, "10:00")]).catch((error: { code?: string }) => error);
    expect(unavailable).toMatchObject({ code: "P0002" });
  });

  it("does not anonymize customers with recent activity or upcoming bookings", async () => {
    await db.query(`update customers set created_at = now() - interval '3 years' where id = $1`, [activeCustomer]);
    await db.query(`select create_booking($1, $2, $3, $4, $5)`, [SALON, activeCustomer, service, staff, bangkokAt(20, "10:00")]);
    expect((await db.query<{ customer_deletion_allowed: boolean }>(`select customer_deletion_allowed($1, $2)`, [SALON, activeCustomer])).rows[0].customer_deletion_allowed).toBe(false);
    await db.query(`select anonymize_expired_customer_profiles()`);
    const profile = await db.query<{ display_name: string | null }>(`select display_name from customers where id = $1`, [activeCustomer]);
    expect(profile.rows[0].display_name).toBe("Active customer");
  });

  it("does not allow deletion during an arrived booking even when it started earlier", async () => {
    const booking = await db.query<{ id: string }>(`select id from create_booking($1, $2, $3, $4, $5)`, [SALON, arrivedCustomer, service, staff, bangkokAt(21, "10:00")]);
    await db.query(`update bookings set status = 'confirmed' where id = $1`, [booking.rows[0].id]);
    await db.query(`update bookings set starts_at = now() - interval '5 minutes', ends_at = now() + interval '30 minutes' where id = $1`, [booking.rows[0].id]);
    await db.query(`update bookings set status = 'arrived' where id = $1`, [booking.rows[0].id]);
    expect((await db.query<{ customer_deletion_allowed: boolean }>(`select customer_deletion_allowed($1, $2)`, [SALON, arrivedCustomer])).rows[0].customer_deletion_allowed).toBe(false);
  });
});
