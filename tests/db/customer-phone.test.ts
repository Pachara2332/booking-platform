import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createDb, FOOD, SALON } from "./harness";

const OWNER = "eeeeeeee-0000-4000-8000-000000000001";
const CONSENT = "customer-phone-link-2026-10-25";
const PHONE = "+66812345678";
const MERGE_PHONE = "+66812345679";
const PHONE_CHANGE = "+66812345670";

let db: PGlite;
let staffId: string;
let serviceId: string;

async function customer(shop: string, identity: string, name: string, phone: string | null = null) {
  const result = await db.query<{ id: string }>(`select upsert_customer($1, $2, $3, $4, 'test-v1') as id`, [shop, identity, name, phone]);
  return result.rows[0].id;
}

async function link(shop: string, identity: string, phone: string) {
  const result = await db.query<{ link_customer_phone: string }>(`select link_customer_phone($1, $2, $3, $4)`, [shop, identity, phone, CONSENT]);
  return result.rows[0].link_customer_phone;
}

beforeAll(async () => {
  db = await createDb();
  await db.exec(`insert into auth.users (id) values ('${OWNER}'); insert into shop_members (shop_id, user_id, role) values ('${SALON}', '${OWNER}', 'owner')`);
  staffId = (await db.query<{ id: string }>(`select id from staff where shop_id = $1 limit 1`, [SALON])).rows[0].id;
  serviceId = (await db.query<{ id: string }>(`select id from services where shop_id = $1 limit 1`, [SALON])).rows[0].id;
});

describe("verified customer phone membership", () => {
  it("verifies a phone and records explicit account-link consent", async () => {
    const id = await customer(SALON, "guest:10000000-0000-4000-8000-000000000001", "ลูกค้าทดสอบ");
    expect(await link(SALON, "guest:10000000-0000-4000-8000-000000000001", PHONE)).toBe(id);
    const row = (await db.query<{ phone: string; phone_verified_at: string | null; phone_link_consent_version: string | null }>(
      `select phone, phone_verified_at, phone_link_consent_version from customers where id = $1`, [id],
    )).rows[0];
    expect(row.phone).toBe(PHONE);
    expect(row.phone_verified_at).toBeTruthy();
    expect(row.phone_link_consent_version).toBe(CONSENT);
    await expect(db.query(`update customers set phone = '0812345678' where id = $1`, [id])).rejects.toMatchObject({ code: "23514" });
  });

  it("does not merge a booking record that only contains the same unverified phone", async () => {
    const unverified = await customer(SALON, "guest:10000000-0000-4000-8000-000000000002", "เบอร์จากการจอง", "0812345671");
    const verified = await customer(SALON, "guest:10000000-0000-4000-8000-000000000003", "สมาชิก");
    await link(SALON, "guest:10000000-0000-4000-8000-000000000003", "+66812345671");
    const count = await db.query<{ count: number }>(`select count(*)::int as count from customers where shop_id = $1 and id in ($2, $3)`, [SALON, unverified, verified]);
    expect(count.rows[0].count).toBe(2);
  });

  it("merges identities only after both records prove the same phone and preserves bookings", async () => {
    const identityA = "guest:10000000-0000-4000-8000-000000000004";
    const identityB = "Uaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const a = await customer(SALON, identityA, "เบราว์เซอร์");
    const b = await customer(SALON, identityB, "LINE");
    const insertedBooking = await db.query<{ id: string }>(
      `insert into bookings (shop_id, customer_id, staff_id, service_id, starts_at, ends_at, status, price_satang, code)
       values ($1, $2, $3, $4, '2038-01-01T03:00:00Z', '2038-01-01T04:00:00Z', 'cancelled', 10000, 'phone-link-1') returning id`,
      [SALON, b, staffId, serviceId],
    );
    await db.query(`insert into reviews (shop_id, customer_id, booking_id, stars) values ($1, $2, $3, 5)`, [SALON, b, insertedBooking.rows[0].id]);
    await db.query(`insert into waitlist (shop_id, staff_id, customer_id, day) values ($1, $2, $3, '2038-01-02'), ($1, $2, $4, '2038-01-02')`, [SALON, staffId, a, b]);
    await link(SALON, identityA, MERGE_PHONE);
    expect(await link(SALON, identityB, MERGE_PHONE)).toBe(a);
    const bookingRow = await db.query<{ id: string; customer_id: string }>(`select id, customer_id from bookings where shop_id = $1 and code = 'phone-link-1'`, [SALON]);
    expect(bookingRow.rows[0].customer_id).toBe(a);
    const review = await db.query<{ customer_id: string }>(`select customer_id from reviews where shop_id = $1 and booking_id = $2`, [SALON, bookingRow.rows[0].id]);
    expect(review.rows[0].customer_id).toBe(a);
    const waitlist = await db.query<{ customer_id: string }>(`select customer_id from waitlist where shop_id = $1 and day = '2038-01-02'`, [SALON]);
    expect(waitlist.rows).toEqual([{ customer_id: a }]);
    const alias = await db.query<{ customer_id: string }>(`select customer_id from customer_identities where shop_id = $1 and identity_id = $2`, [SALON, identityB]);
    expect(alias.rows[0].customer_id).toBe(a);
    expect((await db.query(`select id from customers where id = $1`, [b])).rows).toHaveLength(0);
  });

  it("keeps membership records separate between shops", async () => {
    const salon = await customer(SALON, "guest:10000000-0000-4000-8000-000000000005", "Salon");
    const food = await customer(FOOD, "guest:10000000-0000-4000-8000-000000000005", "Food");
    expect(await link(SALON, "guest:10000000-0000-4000-8000-000000000005", "+66812345672")).toBe(salon);
    expect(await link(FOOD, "guest:10000000-0000-4000-8000-000000000005", "+66812345672")).toBe(food);
    expect(salon).not.toBe(food);
  });

  it("moves order history to the phone-verified customer", async () => {
    const identityA = "guest:10000000-0000-4000-8000-000000000008";
    const identityB = "Ubbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    const a = await customer(FOOD, identityA, "Browser");
    const b = await customer(FOOD, identityB, "LINE");
    await db.query(
      `insert into orders (shop_id, customer_id, business_date, queue_no, pickup_at, status, pay_method, total_satang)
       values ($1, $2, '2038-01-01', 81, '2038-01-01T05:00:00Z', 'picked', 'shop', 5500)`,
      [FOOD, b],
    );
    await link(FOOD, identityA, "+66812345673");
    expect(await link(FOOD, identityB, "+66812345673")).toBe(a);
    const order = await db.query<{ customer_id: string }>(`select customer_id from orders where shop_id = $1 and queue_no = 81`, [FOOD]);
    expect(order.rows[0].customer_id).toBe(a);
  });

  it("rejects invalid numbers and requires service-role execution", async () => {
    await expect(link(SALON, "guest:10000000-0000-4000-8000-000000000006", "0812345678")).rejects.toMatchObject({ code: "22023" });
    await expect(db.query(`select link_customer_phone($1, $2, null::text, $3)`, [SALON, "guest:10000000-0000-4000-8000-000000000006", CONSENT])).rejects.toMatchObject({ code: "22023" });
    await asUser(db, null, async () => {
      await expect(db.query(`select link_customer_phone($1, $2, $3, $4)`, [SALON, "guest:10000000-0000-4000-8000-000000000006", PHONE, CONSENT])).rejects.toMatchObject({ code: "42501" });
    });
  });

  it("does not replace a verified phone during a later booking", async () => {
    const identity = "guest:10000000-0000-4000-8000-000000000007";
    const id = await customer(SALON, identity, "สมาชิก");
    await link(SALON, identity, PHONE_CHANGE);
    expect(await customer(SALON, identity, "สมาชิกใหม่", "0899999999")).toBe(id);
    const row = await db.query<{ phone: string }>(`select phone from customers where id = $1`, [id]);
    expect(row.rows[0].phone).toBe(PHONE_CHANGE);
  });
});
