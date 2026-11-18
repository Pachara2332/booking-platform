import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createDb, SALON } from "./harness";

const SHOP = "44444444-4444-4444-8444-444444444444";
const OWNER = "abababab-0000-4000-8000-0000000000e1";
const STAFF = "abababab-0000-4000-8000-0000000000e2";
const OUTSIDER = "abababab-0000-4000-8000-0000000000e3";
const EVENT = "eeeeeeee-0000-4000-8000-000000000001";
const PAST = "eeeeeeee-0000-4000-8000-000000000002";
const PAID = "eeeeeeee-0000-4000-8000-000000000003";
const ZONE = "aaaaaaaa-0000-4000-8000-000000000001";
const PAST_ZONE = "aaaaaaaa-0000-4000-8000-000000000002";
const VIP = "aaaaaaaa-0000-4000-8000-000000000003";
const C1 = "cccccccc-0000-4000-8000-0000000000e1";
const C2 = "cccccccc-0000-4000-8000-0000000000e2";
const C3 = "cccccccc-0000-4000-8000-0000000000e3";
const C4 = "cccccccc-0000-4000-8000-0000000000e4";
const C5 = "cccccccc-0000-4000-8000-0000000000e5";
const LINE_C4 = `U${"4".repeat(32)}`;
const GUEST_C1 = "guest:0f0f0f0f-0000-4000-8000-0000000000e1";
let db: PGlite;

async function reserve(customer: string, event = EVENT, zone = ZONE, party = 4, shop = SHOP) {
  const { rows } = await db.query<{ id: string; status: string; hold_expires_at: string | null; deposit_satang: number }>(`select * from create_event_reservation($1, $2, $3, $4, $5)`, [shop, customer, event, zone, party]);
  return rows[0];
}

async function reservationOf(customer: string, event = EVENT) {
  const { rows } = await db.query<{ id: string; status: string }>(`select id, status from event_reservations where customer_id = $1 and event_id = $2 order by created_at desc`, [customer, event]);
  return rows[0];
}

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ('${OWNER}'), ('${STAFF}'), ('${OUTSIDER}');
    insert into shops (id, slug, type, name, cancel_before_hours, hold_minutes) values ('${SHOP}', 'match-day', 'event', 'Match Day', 2, 15);
    insert into shop_members (shop_id, user_id, role) values ('${SHOP}', '${OWNER}', 'owner'), ('${SHOP}', '${STAFF}', 'staff');
    insert into customers (id, shop_id, line_user_id) values
      ('${C1}', '${SHOP}', '${GUEST_C1}'), ('${C2}', '${SHOP}', 'guest:2'), ('${C3}', '${SHOP}', 'guest:3'),
      ('${C4}', '${SHOP}', '${LINE_C4}'), ('${C5}', '${SHOP}', 'guest:5');
    insert into events (id, shop_id, title, starts_at) values
      ('${EVENT}', '${SHOP}', 'แมตช์แดงเดือด', now() + interval '3 days'),
      ('${PAST}', '${SHOP}', 'นัดที่แล้ว', now() - interval '1 hour'),
      ('${PAID}', '${SHOP}', 'นัดชิง', now() + interval '5 days');
    insert into event_zones (id, shop_id, event_id, name, table_count, max_party_size, deposit_satang) values
      ('${ZONE}', '${SHOP}', '${EVENT}', 'หน้าจอใหญ่', 2, 6, 0),
      ('${PAST_ZONE}', '${SHOP}', '${PAST}', 'ทั่วไป', 10, 6, 0),
      ('${VIP}', '${SHOP}', '${PAID}', 'VIP', 1, 8, 50000);
  `);
});

describe("event reservations", () => {
  it("reserves a table per zone, one per customer, until the zone is full", async () => {
    expect((await reserve(C1)).status).toBe("confirmed");
    await expect(reserve(C1)).rejects.toMatchObject({ code: "P0016" });
    await expect(reserve(C2, EVENT, ZONE, 7)).rejects.toMatchObject({ code: "P0015" });
    await expect(reserve(C2, EVENT, ZONE, 0)).rejects.toMatchObject({ code: "P0015" });
    await expect(reserve(C2, EVENT, VIP)).rejects.toMatchObject({ code: "P0006" });
    await reserve(C2);
    await expect(reserve(C3)).rejects.toMatchObject({ code: "P0017" });
  });

  it("rejects past events, other shop types and foreign customers", async () => {
    await expect(reserve(C3, PAST, PAST_ZONE)).rejects.toMatchObject({ code: "P0002" });
    await expect(reserve(C3, EVENT, ZONE, 2, SALON)).rejects.toMatchObject({ code: "P0001" });
    await db.exec(`insert into customers (id, shop_id, line_user_id) values ('cccccccc-0000-4000-8000-0000000000f1', '${SALON}', 'guest:salon')`);
    await expect(reserve("cccccccc-0000-4000-8000-0000000000f1")).rejects.toMatchObject({ code: "P0001" });
  });

  it("lets the customer cancel before the cutoff and frees the table", async () => {
    const c2 = await reservationOf(C2);
    await expect(db.query(`select cancel_event_reservation($1, $2)`, [c2.id, C1])).rejects.toMatchObject({ code: "P0007" });
    await db.query(`select cancel_event_reservation($1, $2)`, [c2.id, C2]);
    await expect(db.query(`select cancel_event_reservation($1, $2)`, [c2.id, C2])).rejects.toMatchObject({ code: "P0007" });
    expect((await reserve(C3)).status).toBe("confirmed");
    await db.exec(`update events set starts_at = now() + interval '1 hour' where id = '${EVENT}'`);
    await expect(db.query(`select cancel_event_reservation($1, $2)`, [(await reservationOf(C3)).id, C3])).rejects.toMatchObject({ code: "P0008" });
    await db.exec(`update events set starts_at = now() + interval '3 days' where id = '${EVENT}'`);
  });

  it("holds deposit zones until paid, refuses them when deposits are off, and releases expired holds", async () => {
    await expect(reserve(C1, PAID, VIP)).rejects.toMatchObject({ code: "P0014" });
    await db.exec(`update shops set promptpay_id = '0812345678', deposits_enabled = true where id = '${SHOP}'`);
    const held = await reserve(C1, PAID, VIP);
    expect(held).toMatchObject({ status: "pending_payment", deposit_satang: 50000 });
    expect(held.hold_expires_at).not.toBeNull();
    await expect(reserve(C2, PAID, VIP)).rejects.toMatchObject({ code: "P0017" });
    await db.exec(`update event_reservations set hold_expires_at = now() - interval '1 minute' where id = '${held.id}'`);
    await expect(db.query(`select * from begin_event_payment($1, $2)`, [C1, held.id])).rejects.toMatchObject({ code: "P0012" });
    expect((await reserve(C2, PAID, VIP)).status).toBe("pending_payment");
    expect((await reservationOf(C1, PAID)).status).toBe("cancelled");
    const c2 = await reservationOf(C2, PAID);
    await db.exec(`update event_reservations set hold_expires_at = now() - interval '1 minute' where id = '${c2.id}'`);
    expect((await db.query<{ n: number }>(`select release_expired_holds() as n`)).rows[0].n).toBeGreaterThanOrEqual(1);
    expect((await reservationOf(C2, PAID)).status).toBe("cancelled");
  });

  it("confirms a deposit reservation after the slip is verified and flags a refund when cancelled later", async () => {
    const held = await reserve(C5, PAID, VIP);
    await expect(db.query(`select * from begin_event_payment($1, $2)`, [C1, held.id])).rejects.toMatchObject({ code: "P0001" });
    const { rows: [payment] } = await db.query<{ id: string; expected_satang: number; purpose: string }>(`select * from begin_event_payment($1, $2)`, [C5, held.id]);
    expect(payment).toMatchObject({ expected_satang: 50000, purpose: "deposit" });
    expect((await db.query(`select * from begin_event_payment($1, $2)`, [C5, held.id])).rows[0]).toMatchObject({ id: payment.id });
    expect((await db.query(`select id from customer_payment($1, $2)`, [payment.id, C5])).rows[0]).toMatchObject({ id: payment.id });
    expect((await db.query(`select id from customer_payment($1, $2)`, [payment.id, C1])).rows[0]).toMatchObject({ id: null });
    await db.query(`select * from record_slip_submission($1, $2, 50000, 'REF-EVENT-1', $3)`, [payment.id, C5, `${SHOP}/${payment.id}/slip.jpg`]);
    await db.query(`select * from confirm_slip_review($1, $2, $3, 50000)`, [SHOP, payment.id, OWNER]);
    expect((await reservationOf(C5, PAID)).status).toBe("confirmed");
    await db.query(`select cancel_event_reservation($1, $2)`, [held.id, C5]);
    expect((await db.query<{ status: string }>(`select status from payments where id = $1`, [payment.id])).rows[0].status).toBe("refund_pending");
    expect((await db.query<{ ok: boolean }>(`select customer_deletion_allowed($1, $2) as ok`, [SHOP, C5])).rows[0].ok).toBe(false);
  });

  it("queues LINE messages for the customer when a reservation is confirmed, assigned a table or cancelled", async () => {
    await db.exec(`update shops set line_channel_id = '1234567890', line_token_secret_id = gen_random_uuid() where id = '${SHOP}'`);
    await db.query(`select cancel_event_reservation($1, $2)`, [(await reservationOf(C3)).id, C3]);
    const r = await reserve(C4, EVENT, ZONE, 2);
    await db.query(`update event_reservations set table_label = 'A5' where id = $1`, [r.id]);
    await db.query(`update event_reservations set status = 'cancelled' where id = $1`, [r.id]);
    const { rows } = await db.query<{ template: string; status: string }>(`select template, status from notifications_outbox where payload ->> 'reservationId' = $1 order by created_at, template`, [r.id]);
    expect(rows.map((row) => row.template).sort()).toEqual(["event_reservation_cancelled", "event_reservation_confirmed", "event_reservation_reminder", "event_reservation_table"]);
    expect(rows.find((row) => row.template === "event_reservation_reminder")?.status).toBe("cancelled");
  });

  it("moves reservations when customer records merge and cancels the duplicate for the same event", async () => {
    const a = "cccccccc-0000-4000-8000-0000000000a1";
    const b = "cccccccc-0000-4000-8000-0000000000a2";
    await db.exec(`
      insert into customers (id, shop_id, line_user_id) values ('${a}', '${SHOP}', 'guest:a'), ('${b}', '${SHOP}', 'guest:b');
      insert into events (id, shop_id, title, starts_at) values ('eeeeeeee-0000-4000-8000-0000000000a1', '${SHOP}', 'นัดพิเศษ', now() + interval '9 days');
      insert into event_zones (id, shop_id, event_id, name, table_count, max_party_size) values ('aaaaaaaa-0000-4000-8000-0000000000a1', '${SHOP}', 'eeeeeeee-0000-4000-8000-0000000000a1', 'ทั่วไป', 10, 6);
    `);
    await reserve(a, "eeeeeeee-0000-4000-8000-0000000000a1", "aaaaaaaa-0000-4000-8000-0000000000a1", 2);
    await reserve(b, "eeeeeeee-0000-4000-8000-0000000000a1", "aaaaaaaa-0000-4000-8000-0000000000a1", 3);
    await db.query(`select merge_customer_records($1, $2, $3)`, [SHOP, a, b]);
    const { rows } = await db.query<{ status: string; party_size: number }>(`select status, party_size from event_reservations where customer_id = $1 order by party_size`, [a]);
    expect(rows).toEqual([{ status: "confirmed", party_size: 2 }, { status: "cancelled", party_size: 3 }]);
  });

  it("limits back office access by role and only lets status and table change", async () => {
    const c1 = await reservationOf(C1);
    await asUser(db, OUTSIDER, async () => {
      expect((await db.query(`select id from events`)).rows).toHaveLength(0);
      expect((await db.query(`select id from event_zones`)).rows).toHaveLength(0);
      expect((await db.query(`update event_reservations set status = 'arrived' where id = $1 returning id`, [c1.id])).rows).toHaveLength(0);
    });
    await asUser(db, STAFF, async () => {
      await expect(db.query(`insert into events (shop_id, title, starts_at) values ($1, 'x', now() + interval '1 day')`, [SHOP])).rejects.toMatchObject({ code: "42501" });
      await expect(db.query(`update event_zones set deposit_satang = 0 where id = $1 returning id`, [VIP])).resolves.toMatchObject({ rows: [] });
      expect((await db.query(`update event_reservations set status = 'arrived', table_label = 'B2' where id = $1 returning id`, [c1.id])).rows).toHaveLength(1);
      await expect(db.query(`update event_reservations set party_size = 1 where id = $1`, [c1.id])).rejects.toMatchObject({ code: "P0001" });
      await expect(db.query(`update event_reservations set customer_id = $2 where id = $1`, [c1.id, C2])).rejects.toMatchObject({ code: "P0001" });
    });
    await asUser(db, OWNER, async () => {
      await db.query(`insert into events (shop_id, title, starts_at) values ($1, 'นัดหน้า', now() + interval '7 days')`, [SHOP]);
      const cancelled = await reservationOf(C2);
      await expect(db.query(`update event_reservations set status = 'confirmed' where id = $1`, [cancelled.id])).rejects.toMatchObject({ code: "P0001" });
    });
  });

  it("exports the customer's reservations", async () => {
    const { rows } = await db.query<{ data: { event_reservations: { event: string; zone: string; table: string | null }[] } }>(`select export_customer_data($1, $2) as data`, [SHOP, GUEST_C1]);
    expect(rows[0].data.event_reservations).toEqual(expect.arrayContaining([expect.objectContaining({ event: "แมตช์แดงเดือด", zone: "หน้าจอใหญ่", table: "B2" })]));
  });

  it("only stores https venue map links", async () => {
    await expect(db.query(`update events set venue_map_url = 'javascript:alert(1)' where id = $1`, [EVENT])).rejects.toMatchObject({ code: "23514" });
    await db.query(`update events set venue_name = 'โรงเรียนตัวอย่าง', venue_map_url = 'https://maps.app.goo.gl/abc' where id = $1`, [EVENT]);
  });

  it("keeps the reservation RPCs away from client roles", async () => {
    await asUser(db, OWNER, async () => {
      await expect(reserve(C3)).rejects.toMatchObject({ code: "42501" });
      await expect(db.query(`select * from begin_event_payment($1, $2)`, [C3, (await reservationOf(C1)).id])).rejects.toMatchObject({ code: "42501" });
    });
  });
});
