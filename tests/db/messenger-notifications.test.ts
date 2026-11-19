import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, BARBER, createDb, FOOD, SALON } from "./harness";

const EVENT_SHOP = "44444444-4444-4444-8444-444444444444";
const EVENT = "eeeeeeee-0000-4000-8000-0000000000f1";
const ZONE = "aaaaaaaa-0000-4000-8000-0000000000f1";
const OWNER = "abababab-0000-4000-8000-0000000000f1";
const C1 = "cccccccc-0000-4000-8000-0000000000f1";
const C2 = "cccccccc-0000-4000-8000-0000000000f2";
const C3 = "cccccccc-0000-4000-8000-0000000000f3";
const C_UNLINKED = "cccccccc-0000-4000-8000-0000000000f4";
const C_FOOD = "cccccccc-0000-4000-8000-0000000000f5";
const C_EVENT = "cccccccc-0000-4000-8000-0000000000f6";
const PSID_1 = "2000000000000001";
const PSID_2 = "2000000000000002";
const PSID_FOOD = "2000000000000003";
const PSID_EVENT = "2000000000000004";
const APP_SECRET = "0123456789abcdef0123456789abcdef";
const TOKEN = "EAAB-page-token-for-test-0000000000";

let db: PGlite;

async function linkRequest(shop: string, customer: string) {
  const { rows } = await db.query<{ id: string | null }>(`select create_messenger_link_request($1, $2) as id`, [shop, customer]);
  return rows[0].id;
}

async function consume(shop: string, request: string, psid: string) {
  const { rows } = await db.query<{ link_messenger_customer: boolean }>(`select link_messenger_customer($1, $2, $3)`, [shop, request, psid]);
  return rows[0].link_messenger_customer;
}

async function link(shop: string, customer: string, psid: string) {
  const request = await linkRequest(shop, customer);
  return request ? consume(shop, request, psid) : false;
}

async function touch(shop: string, psid: string, at = Date.now()) {
  await db.query(`select process_messenger_event($1, $2, null, null, $3)`, [shop, psid, at]);
}

async function book(customer: string, code: string, daysAhead = 3) {
  const staff = await db.query<{ id: string }>(`select id from staff where shop_id = $1 limit 1`, [SALON]);
  const service = await db.query<{ id: string }>(`select id from services where shop_id = $1 limit 1`, [SALON]);
  const start = new Date(Date.now() + daysAhead * 86400_000 + Number(code.slice(-1)) * 7200_000);
  const { rows } = await db.query<{ id: string }>(
    `insert into bookings (shop_id, customer_id, staff_id, service_id, starts_at, ends_at, status, price_satang, code)
     values ($1, $2, $3, $4, $5, $6, 'confirmed', 10000, $7) returning id`,
    [SALON, customer, staff.rows[0].id, service.rows[0].id, start.toISOString(), new Date(start.getTime() + 3600_000).toISOString(), code],
  );
  return rows[0].id;
}

async function queued(where: string, params: unknown[]) {
  const { rows } = await db.query<{ id: string; psid: string; template: string; status: string; next_attempt_at: string; last_error: string | null }>(
    `select id, psid, template, status, next_attempt_at, last_error from messenger_notifications where ${where} order by template`,
    params,
  );
  return rows;
}

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ('${OWNER}');
    insert into shop_members (shop_id, user_id, role) values ('${SALON}', '${OWNER}', 'owner');
    insert into shops (id, slug, type, name, cancel_before_hours, hold_minutes) values ('${EVENT_SHOP}', 'match-night', 'event', 'Match Night', 2, 15);
    insert into customers (id, shop_id, line_user_id) values
      ('${C1}', '${SALON}', 'guest:f1'), ('${C2}', '${SALON}', 'guest:f2'), ('${C3}', '${SALON}', 'guest:f3'),
      ('${C_UNLINKED}', '${SALON}', 'guest:f4'), ('${C_FOOD}', '${FOOD}', 'guest:f5'), ('${C_EVENT}', '${EVENT_SHOP}', 'guest:f6');
    insert into events (id, shop_id, title, starts_at) values ('${EVENT}', '${EVENT_SHOP}', 'แมตช์แดงเดือด', now() + interval '3 days');
    insert into event_zones (id, shop_id, event_id, name, table_count, max_party_size, deposit_satang) values ('${ZONE}', '${EVENT_SHOP}', '${EVENT}', 'หน้าจอใหญ่', 2, 6, 0);
  `);
  await db.query(`select configure_messenger_channel($1, '100200300400', $2, $3)`, [SALON, TOKEN, APP_SECRET]);
  await db.query(`select configure_messenger_channel($1, '100200300401', $2, $3)`, [FOOD, TOKEN, APP_SECRET]);
  await db.query(`select configure_messenger_channel($1, '100200300402', $2, $3)`, [EVENT_SHOP, TOKEN, APP_SECRET]);
});

describe("Messenger customer link", () => {
  it("links a PSID to an existing customer of a shop with a connected page", async () => {
    expect(await link(SALON, C1, PSID_1)).toBe(true);
    expect(await link(SALON, C1, PSID_1)).toBe(true);
    const { rows } = await db.query(`select customer_id from customer_identities where shop_id = $1 and identity_id = $2`, [SALON, `messenger:${PSID_1}`]);
    expect(rows).toEqual([{ customer_id: C1 }]);
  });

  it("refuses shops without Messenger, other shops' customers, anonymized customers and bad PSIDs", async () => {
    await db.query(`insert into customers (shop_id, line_user_id) values ($1, 'guest:barber')`, [BARBER]);
    const barberCustomer = await db.query<{ id: string }>(`select id from customers where shop_id = $1 and line_user_id = 'guest:barber'`, [BARBER]);
    expect(await link(BARBER, barberCustomer.rows[0].id, PSID_1)).toBe(false);
    expect(await link(SALON, C_FOOD, PSID_1)).toBe(false);
    const gone = await db.query<{ id: string }>(`insert into customers (shop_id, line_user_id) values ($1, 'deleted:x') returning id`, [SALON]);
    expect(await link(SALON, gone.rows[0].id, PSID_1)).toBe(false);
    await expect(link(SALON, C1, "../me")).rejects.toMatchObject({ code: "22023" });
  });

  it("is only callable by the service role", async () => {
    for (const user of [null, OWNER]) {
      await asUser(db, user, async () => {
        await expect(db.query(`select link_messenger_customer($1, $2, $3)`, [SALON, C1, PSID_2])).rejects.toMatchObject({ code: "42501" });
        await expect(db.query(`select claim_messenger_notifications(1)`)).rejects.toMatchObject({ code: "42501" });
        await expect(db.query(`select finish_messenger_notification(gen_random_uuid(), gen_random_uuid(), 'sent')`)).rejects.toMatchObject({ code: "42501" });
      });
    }
  });
});

describe("Messenger notification outbox", () => {
  it("enqueues booking events for linked customers only and never shop alerts", async () => {
    const linked = await book(C1, "msg001");
    const unlinked = await book(C_UNLINKED, "msg002");
    expect((await queued(`payload ->> 'bookingId' = $1`, [linked])).map((row) => [row.psid, row.template, row.status])).toEqual([
      [PSID_1, "booking_confirmed", "pending"],
      [PSID_1, "booking_reminder", "pending"],
    ]);
    expect(await queued(`payload ->> 'bookingId' = $1`, [unlinked])).toEqual([]);
    await db.query(`update bookings set status = 'cancelled' where id = $1`, [linked]);
    expect((await queued(`payload ->> 'bookingId' = $1`, [linked])).map((row) => row.template)).toContain("booking_cancelled");
  });

  it("enqueues ready food orders and event reservations", async () => {
    expect(await link(FOOD, C_FOOD, PSID_FOOD)).toBe(true);
    const order = await db.query<{ id: string }>(
      `insert into orders (shop_id, customer_id, business_date, queue_no, pickup_at, status, pay_method, total_satang)
       values ($1, $2, current_date + 1, 988, now() + interval '1 day', 'wait', 'shop', 5000) returning id`,
      [FOOD, C_FOOD],
    );
    await db.query(`update orders set status = 'cooking' where id = $1`, [order.rows[0].id]);
    await db.query(`update orders set status = 'ready' where id = $1`, [order.rows[0].id]);
    expect((await queued(`payload ->> 'orderId' = $1`, [order.rows[0].id])).map((row) => [row.psid, row.template])).toEqual([[PSID_FOOD, "order_ready"]]);

    expect(await link(EVENT_SHOP, C_EVENT, PSID_EVENT)).toBe(true);
    const reservation = await db.query<{ id: string; status: string }>(`select * from create_event_reservation($1, $2, $3, $4, 2)`, [EVENT_SHOP, C_EVENT, EVENT, ZONE]);
    expect(reservation.rows[0].status).toBe("confirmed");
    await db.query(`update event_reservations set table_label = 'A1' where id = $1`, [reservation.rows[0].id]);
    expect((await queued(`payload ->> 'reservationId' = $1`, [reservation.rows[0].id])).map((row) => row.template)).toEqual([
      "event_reservation_confirmed",
      "event_reservation_reminder",
      "event_reservation_table",
    ]);
  });

  it("claims due rows inside the 24-hour window and skips the rest", async () => {
    await touch(FOOD, PSID_FOOD);
    await touch(EVENT_SHOP, PSID_EVENT, Date.now() - 2 * 86400_000);
    const claimed = await db.query<{ id: string; psid: string; template: string; lease_token: string }>(`select * from claim_messenger_notifications(100)`);
    expect(claimed.rows.map((row) => [row.psid, row.template])).toEqual([[PSID_FOOD, "order_ready"]]);
    const skipped = await queued(`psid = $1 and template in ('event_reservation_confirmed', 'event_reservation_table')`, [PSID_EVENT]);
    expect(skipped.map((row) => [row.status, row.last_error])).toEqual([
      ["cancelled", "outside 24-hour messaging window"],
      ["cancelled", "outside 24-hour messaging window"],
    ]);
    expect((await queued(`psid = $1 and template = 'event_reservation_reminder'`, [PSID_EVENT]))[0].status).toBe("pending");

    const row = claimed.rows[0];
    await db.query(`select finish_messenger_notification($1, gen_random_uuid(), 'sent')`, [row.id]);
    expect((await queued(`id = $1`, [row.id]))[0].status).toBe("processing");
    await db.query(`select finish_messenger_notification($1, $2, 'retry', 'Messenger HTTP 500')`, [row.id, row.lease_token]);
    const retried = (await queued(`id = $1`, [row.id]))[0];
    expect(retried.status).toBe("pending");
    expect(new Date(retried.next_attempt_at).getTime()).toBeGreaterThan(Date.now());
    await expect(db.query(`select finish_messenger_notification($1, $2, 'bogus')`, [row.id, row.lease_token])).rejects.toMatchObject({ code: "22023" });
  });

  it("follows the PSID through a customer merge", async () => {
    expect(await link(SALON, C2, PSID_2)).toBe(true);
    await db.query(`select merge_customer_records($1, $2, $3)`, [SALON, C3, C2]);
    const { rows } = await db.query(`select customer_id from customer_identities where shop_id = $1 and identity_id = $2`, [SALON, `messenger:${PSID_2}`]);
    expect(rows).toEqual([{ customer_id: C3 }]);
    const booking = await book(C3, "msg003");
    expect((await queued(`payload ->> 'bookingId' = $1`, [booking])).map((row) => row.psid)).toEqual([PSID_2, PSID_2]);
    await db.query(`update bookings set status = 'cancelled' where id = $1`, [booking]);
  });

  it("forgets the PSID, its conversation and queued notifications when the customer is anonymized", async () => {
    await db.query(`select process_messenger_event($1, $2, 'm_anon', 'สวัสดี', $3)`, [SALON, PSID_2, Date.now()]);
    const { rows } = await db.query<{ anonymize_customer_profile: boolean }>(`select anonymize_customer_profile($1, $2)`, [SALON, C3]);
    expect(rows[0].anonymize_customer_profile).toBe(true);
    expect((await db.query(`select 1 from customer_identities where shop_id = $1 and identity_id = $2`, [SALON, `messenger:${PSID_2}`])).rows).toHaveLength(0);
    expect((await db.query(`select 1 from messenger_conversations where shop_id = $1 and psid = $2`, [SALON, PSID_2])).rows).toHaveLength(0);
    expect((await db.query(`select 1 from messenger_messages where shop_id = $1 and mid = 'm_anon'`, [SALON])).rows).toHaveLength(0);
    expect(await queued(`shop_id = $1 and psid = $2`, [SALON, PSID_2])).toEqual([]);
    expect(await link(SALON, C3, PSID_2)).toBe(false);
  });
});

describe("Messenger data export", () => {
  it("includes Messenger chat messages of the linked PSID", async () => {
    const guest = "guest:0f0f0f0f-0000-4000-8000-0000000000f9";
    const { rows: [customer] } = await db.query<{ id: string }>(`insert into customers (shop_id, line_user_id) values ($1, $2) returning id`, [SALON, guest]);
    expect(await link(SALON, customer.id, "2000000000000009")).toBe(true);
    await db.query(`select process_messenger_event($1, '2000000000000009', 'm_export', 'ขอดูโต๊ะ', $2)`, [SALON, Date.now()]);
    await db.query(`select process_messenger_event($1, '2000000000000010', 'm_other', 'คนอื่น', $2)`, [SALON, Date.now()]);
    const { rows } = await db.query<{ data: { messenger_messages: { message: string }[] } }>(`select export_customer_data($1, $2) as data`, [SALON, guest]);
    expect(rows[0].data.messenger_messages.map((message) => message.message)).toEqual(["ขอดูโต๊ะ"]);
  });
});

describe("Messenger link security", () => {
  it("uses each link request once, only before it expires and only in its shop", async () => {
    const customer = (await db.query<{ id: string }>(`insert into customers (shop_id, line_user_id) values ($1, 'guest:sec1') returning id`, [SALON])).rows[0].id;
    const request = (await linkRequest(SALON, customer))!;
    expect(await consume(FOOD, request, "2000000000000020")).toBe(false);
    expect(await consume(SALON, request, "2000000000000020")).toBe(true);
    expect(await consume(SALON, request, "2000000000000021")).toBe(false);
    const expired = (await linkRequest(SALON, customer))!;
    await db.query(`update messenger_link_requests set expires_at = now() - interval '1 second' where id = $1`, [expired]);
    expect(await consume(SALON, expired, "2000000000000021")).toBe(false);
  });

  it("cancels queued messages of the previous customer when a PSID is linked to someone else", async () => {
    const [a, b] = (await db.query<{ id: string }>(`insert into customers (shop_id, line_user_id) values ($1, 'guest:sec2'), ($1, 'guest:sec3') returning id`, [SALON])).rows.map((row) => row.id);
    const psid = "2000000000000022";
    expect(await link(SALON, a, psid)).toBe(true);
    await db.query(`insert into messenger_notifications (shop_id, psid, customer_id, template, next_attempt_at) values ($1, $2, $3, 'booking_reminder', now() + interval '1 day')`, [SALON, psid, a]);
    expect(await link(SALON, b, psid)).toBe(true);
    expect((await queued(`psid = $1`, [psid])).map((row) => [row.status, row.last_error])).toEqual([["cancelled", "Messenger link moved"]]);
  });
});
