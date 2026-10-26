import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, BARBER, createDb, FOOD, SALON } from "./harness";

let db: PGlite;
const LINE_USER = "Uaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const SHOP_USER = "Ubbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

beforeAll(async () => {
  db = await createDb();
  await db.query(
    `update shops set line_channel_id = case id when $2 then '1234567890' else '1234567891' end, line_token_secret_id = 'dddddddd-0000-4000-8000-000000000001', line_notify_user_id = $1 where id in ($2, $3)`,
    [SHOP_USER, SALON, FOOD],
  );
});

describe("LINE notification outbox", () => {
  it("stores and rotates each shop's channel token through Vault", async () => {
    await db.query(`select configure_line_channel($1, $2, $3, $4)`, [BARBER, "1234567892", "initial-test-token-long-enough", SHOP_USER]);
    const first = await db.query<{ line_delivery_token: string }>(`select line_delivery_token($1)`, [BARBER]);
    expect(first.rows[0].line_delivery_token).toBe("initial-test-token-long-enough");
    await db.query(`select configure_line_channel($1, $2, $3, $4)`, [BARBER, "1234567892", "replacement-test-token-long-enough", SHOP_USER]);
    const second = await db.query<{ line_delivery_token: string }>(`select line_delivery_token($1)`, [BARBER]);
    expect(second.rows[0].line_delivery_token).toBe("replacement-test-token-long-enough");
    await db.query(`select configure_line_channel($1, $2, null, null)`, [BARBER, "1234567892"]);
    const unchanged = await db.query<{ line_delivery_token: string }>(`select line_delivery_token($1)`, [BARBER]);
    expect(unchanged.rows[0].line_delivery_token).toBe("replacement-test-token-long-enough");
    await expect(db.query(`select configure_line_channel($1, $2, null, null)`, [BARBER, "9999999999"])).rejects.toMatchObject({ code: "22023" });
  });

  it("denies anonymous callers access to the token and worker RPCs", async () => {
    await asUser(db, null, async () => {
      await expect(db.query(`select line_delivery_token($1)`, [BARBER])).rejects.toMatchObject({ code: "42501" });
      await expect(db.query(`select claim_line_notifications(1)`)).rejects.toMatchObject({ code: "42501" });
      await expect(db.query(`select configure_line_channel($1, $2, $3, null)`, [BARBER, "1234567892", "unsafe-test-token-long-enough"])).rejects.toMatchObject({ code: "42501" });
    });
  });

  it("enqueues confirmation, reminder, shop alert, reschedule and cancellation from booking transitions", async () => {
    const customer = await db.query<{ id: string }>(
      `insert into customers (shop_id, line_user_id) values ($1, $2) returning id`,
      [SALON, LINE_USER],
    );
    const staff = await db.query<{ id: string }>(`select id from staff where shop_id = $1 limit 1`, [SALON]);
    const service = await db.query<{ id: string }>(`select id from services where shop_id = $1 limit 1`, [SALON]);
    const start = new Date(Date.now() + 3 * 86400_000);
    const booking = await db.query<{ id: string }>(
      `insert into bookings (shop_id, customer_id, staff_id, service_id, starts_at, ends_at, status, price_satang, code)
       values ($1, $2, $3, $4, $5, $6, 'confirmed', 10000, 'notify1') returning id`,
      [SALON, customer.rows[0].id, staff.rows[0].id, service.rows[0].id, start.toISOString(), new Date(start.getTime() + 3600_000).toISOString()],
    );
    const initial = await db.query<{ template: string; to_line_user_id: string }>(
      `select template, to_line_user_id from notifications_outbox where payload ->> 'bookingId' = $1 order by template`,
      [booking.rows[0].id],
    );
    expect(initial.rows).toEqual([
      { template: "booking_confirmed", to_line_user_id: LINE_USER },
      { template: "booking_reminder", to_line_user_id: LINE_USER },
      { template: "shop_booking_new", to_line_user_id: SHOP_USER },
    ]);

    await db.query(`update bookings set status = 'arrived' where id = $1`, [booking.rows[0].id]);
    await db.query(`update bookings set status = 'confirmed' where id = $1`, [booking.rows[0].id]);
    const corrected = await db.query(`select template from notifications_outbox where payload ->> 'bookingId' = $1`, [booking.rows[0].id]);
    expect(corrected.rows).toHaveLength(3);

    const moved = new Date(start.getTime() + 86400_000);
    await db.query(`update bookings set starts_at = $1, ends_at = $2 where id = $3`, [moved.toISOString(), new Date(moved.getTime() + 3600_000).toISOString(), booking.rows[0].id]);
    const reminders = await db.query<{ status: string }>(`select status from notifications_outbox where template = 'booking_reminder' and payload ->> 'bookingId' = $1 order by created_at`, [booking.rows[0].id]);
    expect(reminders.rows.map((row) => row.status).sort()).toEqual(["cancelled", "pending"]);
    const movedEvent = await db.query(`select id from notifications_outbox where template = 'booking_rescheduled' and payload ->> 'bookingId' = $1`, [booking.rows[0].id]);
    expect(movedEvent.rows).toHaveLength(1);

    await db.query(`update bookings set status = 'cancelled' where id = $1`, [booking.rows[0].id]);
    const cancellation = await db.query(`select id from notifications_outbox where template = 'booking_cancelled' and payload ->> 'bookingId' = $1`, [booking.rows[0].id]);
    expect(cancellation.rows).toHaveLength(1);
    const remainingReminders = await db.query(`select id from notifications_outbox where template = 'booking_reminder' and status = 'pending' and payload ->> 'bookingId' = $1`, [booking.rows[0].id]);
    expect(remainingReminders.rows).toHaveLength(0);
  });

  it("enqueues new food orders and ready notices", async () => {
    const customer = await db.query<{ id: string }>(`insert into customers (shop_id, line_user_id) values ($1, $2) returning id`, [FOOD, LINE_USER]);
    const pickup = new Date(Date.now() + 86400_000);
    const order = await db.query<{ id: string }>(
      `insert into orders (shop_id, customer_id, business_date, queue_no, pickup_at, status, pay_method, total_satang)
       values ($1, $2, current_date + 1, 987, $3, 'wait', 'shop', 5000) returning id`,
      [FOOD, customer.rows[0].id, pickup.toISOString()],
    );
    await db.query(`update orders set status = 'cooking' where id = $1`, [order.rows[0].id]);
    await db.query(`update orders set status = 'ready' where id = $1`, [order.rows[0].id]);
    const events = await db.query<{ template: string; to_line_user_id: string }>(`select template, to_line_user_id from notifications_outbox where payload ->> 'orderId' = $1 order by template`, [order.rows[0].id]);
    expect(events.rows).toEqual([
      { template: "order_ready", to_line_user_id: LINE_USER },
      { template: "shop_order_new", to_line_user_id: SHOP_USER },
    ]);
    await db.query(`update orders set status = 'cooking' where id = $1`, [order.rows[0].id]);
    await db.query(`update orders set status = 'wait' where id = $1`, [order.rows[0].id]);
    await db.query(`update orders set status = 'cancelled' where id = $1`, [order.rows[0].id]);
    const cancelled = await db.query(`select id from notifications_outbox where template = 'order_cancelled' and payload ->> 'orderId' = $1`, [order.rows[0].id]);
    expect(cancelled.rows).toHaveLength(1);
  });

  it("claims once, then reclaims an expired lease with the same delivery ID", async () => {
    const event = await db.query<{ id: string }>(
      `insert into notifications_outbox (shop_id, to_line_user_id, template, payload) values ($1, $2, 'test', '{}') returning id`,
      [SALON, LINE_USER],
    );
    const first = await db.query<{ id: string; attempts: number; lease_token: string }>(`select id, attempts, lease_token from claim_line_notifications(100)`);
    const claimed = first.rows.find((row) => row.id === event.rows[0].id);
    expect(claimed?.attempts).toBe(1);
    const second = await db.query<{ id: string }>(`select id from claim_line_notifications(100)`);
    expect(second.rows.some((row) => row.id === event.rows[0].id)).toBe(false);
    await db.query(`update notifications_outbox set lease_until = now() - interval '1 second' where id = $1`, [event.rows[0].id]);
    const third = await db.query<{ id: string; attempts: number; lease_token: string }>(`select id, attempts, lease_token from claim_line_notifications(100)`);
    const retried = third.rows.find((row) => row.id === event.rows[0].id);
    expect(retried?.attempts).toBe(2);
    expect(retried?.lease_token).not.toBe(claimed?.lease_token);
    await db.query(`select finish_line_notification($1, $2, 'sent', null)`, [event.rows[0].id, claimed?.lease_token]);
    const stale = await db.query<{ status: string }>(`select status from notifications_outbox where id = $1`, [event.rows[0].id]);
    expect(stale.rows[0].status).toBe("processing");
    await db.query(`select finish_line_notification($1, $2, 'sent', null)`, [event.rows[0].id, retried?.lease_token]);
    const sent = await db.query<{ status: string }>(`select status from notifications_outbox where id = $1`, [event.rows[0].id]);
    expect(sent.rows[0].status).toBe("sent");
  });
});
