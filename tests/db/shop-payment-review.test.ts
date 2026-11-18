import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";

const SHOP = "4a4a4a4a-4a4a-4a4a-8a4a-4a4a4a4a4a4a";
const EVENT = "eeeeeeee-0000-4000-8000-0000000005a1";
const ZONE = "aaaaaaaa-0000-4000-8000-0000000005a1";
const CUSTOMER = "cccccccc-0000-4000-8000-0000000005a1";
const SHOP_LINE = `U${"a".repeat(32)}`;
let db: PGlite;

const notices = async () => (await db.query<{ to_line_user_id: string; payload: { paymentId: string } }>(`select to_line_user_id, payload from notifications_outbox where shop_id = $1 and template = 'shop_payment_review'`, [SHOP])).rows;

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into shops (id, slug, type, name, promptpay_id, deposits_enabled, line_channel_id, line_token_secret_id, line_notify_user_id)
      values ('${SHOP}', 'slip-fest', 'event', 'Slip Fest', '0812345678', true, '3234567890', gen_random_uuid(), '${SHOP_LINE}');
    insert into customers (id, shop_id, line_user_id) values ('${CUSTOMER}', '${SHOP}', 'U${"b".repeat(32)}');
    insert into events (id, shop_id, title, starts_at) values ('${EVENT}', '${SHOP}', 'งานสลิป', now() + interval '5 days');
    insert into event_zones (id, shop_id, event_id, name, table_count, max_party_size, deposit_satang) values ('${ZONE}', '${SHOP}', '${EVENT}', 'VIP', 3, 6, 50000);
  `);
});

describe("shop notice when a slip waits for review", () => {
  it("queues one LINE notice to the shop when review is requested", async () => {
    const { rows: [reservation] } = await db.query<{ id: string }>(`select id from create_event_reservation($1, $2, $3, $4, 2)`, [SHOP, CUSTOMER, EVENT, ZONE]);
    const { rows: [payment] } = await db.query<{ id: string }>(`insert into payments (shop_id, event_reservation_id, expected_satang, purpose) values ($1, $2, 50000, 'deposit') returning id`, [SHOP, reservation.id]);
    expect(await notices()).toEqual([]);
    await db.query(`update payments set review_requested_at = now(), reported_paid_satang = 50000 where id = $1`, [payment.id]);
    expect(await notices()).toEqual([{ to_line_user_id: SHOP_LINE, payload: { paymentId: payment.id } }]);
    await db.query(`update payments set reported_paid_satang = 50001 where id = $1`, [payment.id]);
    expect(await notices()).toHaveLength(1);
  });
});
