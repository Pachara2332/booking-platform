import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createDb } from "./harness";

const SHOP = "49494949-4949-4949-8949-494949494949";
const OWNER = "abababab-0000-4000-8000-0000000004a1";
const STAFF = "abababab-0000-4000-8000-0000000004a2";
const EVENT = "eeeeeeee-0000-4000-8000-0000000004a1";
const FREE = "aaaaaaaa-0000-4000-8000-0000000004a1";
const FREE2 = "aaaaaaaa-0000-4000-8000-0000000004a2";
const PAID = "aaaaaaaa-0000-4000-8000-0000000004a3";
const LINE = (i: number) => `U${String(i).repeat(32)}`;
const C = Array.from({ length: 5 }, (_, i) => `cccccccc-0000-4000-8000-0000000004a${i}`);
let db: PGlite;

async function reserve(customer: string, zone: string, party: number) {
  const { rows } = await db.query<{ id: string; status: string }>(`select id, status from create_event_reservation($1, $2, $3, $4, $5)`, [SHOP, customer, EVENT, zone, party]);
  return rows[0];
}

async function as<T>(user: string, run: () => Promise<T>) {
  let out: T | undefined;
  await asUser(db, user, async () => {
    out = await run();
  });
  return out as T;
}

const outbox = async (template: string) => (await db.query<{ to_line_user_id: string; payload: { reservationId: string; startsAt: string }; status: string; next_attempt_at: string }>(`select to_line_user_id, payload, status, next_attempt_at from notifications_outbox where shop_id = $1 and template = $2 order by created_at`, [SHOP, template])).rows;

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ('${OWNER}'), ('${STAFF}');
    insert into shops (id, slug, type, name, promptpay_id, deposits_enabled, line_channel_id, line_token_secret_id)
      values ('${SHOP}', 'change-fest', 'event', 'Change Fest', '0812345678', true, '2234567890', gen_random_uuid());
    insert into shop_members (shop_id, user_id, role) values ('${SHOP}', '${OWNER}', 'owner'), ('${SHOP}', '${STAFF}', 'staff');
    insert into customers (id, shop_id, line_user_id, phone) values
      ('${C[0]}', '${SHOP}', '${LINE(1)}', '+66810000001'),
      ('${C[1]}', '${SHOP}', '${LINE(2)}', '+66810000002'),
      ('${C[2]}', '${SHOP}', '${LINE(3)}', '+66810000001'),
      ('${C[3]}', '${SHOP}', '${LINE(4)}', null),
      ('${C[4]}', '${SHOP}', '${LINE(5)}', null);
    insert into events (id, shop_id, title, starts_at) values ('${EVENT}', '${SHOP}', 'งานเปลี่ยนแปลง', now() + interval '10 days');
    insert into event_zones (id, shop_id, event_id, name, kind, table_count, max_party_size, deposit_satang) values
      ('${FREE}', '${SHOP}', '${EVENT}', 'สวน', 'table', 2, 6, 0),
      ('${FREE2}', '${SHOP}', '${EVENT}', 'ยืน', 'ticket', 3, 4, 0),
      ('${PAID}', '${SHOP}', '${EVENT}', 'VIP', 'table', 5, 8, 50000);
  `);
});

beforeEach(async () => {
  await db.query(`delete from notifications_outbox where shop_id = $1`, [SHOP]);
  await db.query(`delete from event_reservations where shop_id = $1`, [SHOP]);
  await db.query(`update events set starts_at = now() + interval '10 days', cancelled_at = null, active = true where id = $1`, [EVENT]).catch(() => undefined);
});

describe("one reservation per phone per event", () => {
  it("blocks a second identity with the same phone, allows other phones and no phone", async () => {
    await reserve(C[0], FREE, 2);
    await expect(reserve(C[2], FREE, 2)).rejects.toMatchObject({ code: "P0016" });
    await reserve(C[1], FREE, 2);
    await reserve(C[3], FREE2, 1);
    await reserve(C[4], FREE2, 1);
  });

  it("frees the phone again after the first reservation is cancelled", async () => {
    const first = await reserve(C[0], FREE, 2);
    await db.query(`update event_reservations set status = 'cancelled' where id = $1`, [first.id]);
    await expect(reserve(C[2], FREE, 2)).resolves.toBeTruthy();
  });
});

describe("staff change zone or party size", () => {
  it("moves a free reservation to another free zone and resizes within capacity", async () => {
    const r = await reserve(C[0], FREE, 2);
    await db.query(`update event_reservations set table_label = 'A1' where id = $1`, [r.id]);
    await as(STAFF, () => db.query(`select staff_update_event_reservation($1, $2, 3)`, [r.id, FREE2]));
    const row = (await db.query<{ zone_id: string; party_size: number; table_label: string | null }>(`select zone_id, party_size, table_label from event_reservations where id = $1`, [r.id])).rows[0];
    expect(row).toEqual({ zone_id: FREE2, party_size: 3, table_label: null });
    await expect(as(STAFF, () => db.query(`select staff_update_event_reservation($1, $2, 4)`, [r.id, FREE2]))).rejects.toMatchObject({ code: "P0017" });
  });

  it("refuses price changes, oversized parties and closed reservations", async () => {
    const r = await reserve(C[1], FREE, 2);
    await expect(as(STAFF, () => db.query(`select staff_update_event_reservation($1, $2, 2)`, [r.id, PAID]))).rejects.toMatchObject({ code: "P0021" });
    await expect(as(STAFF, () => db.query(`select staff_update_event_reservation($1, $2, 7)`, [r.id, FREE]))).rejects.toMatchObject({ code: "P0015" });
    await db.query(`update event_reservations set status = 'cancelled' where id = $1`, [r.id]);
    await expect(as(STAFF, () => db.query(`select staff_update_event_reservation($1, $2, 2)`, [r.id, FREE]))).rejects.toMatchObject({ code: "P0007" });
  });
});

describe("postpone and cancel", () => {
  it("tells customers about a new date and moves their reminder", async () => {
    const r = await reserve(C[0], FREE, 2);
    expect((await outbox("event_reservation_reminder"))[0].status).toBe("pending");
    await as(OWNER, () => db.query(`update events set starts_at = now() + interval '20 days' where id = $1`, [EVENT]));
    const moved = await outbox("event_reservation_rescheduled");
    expect(moved).toHaveLength(1);
    expect(moved[0]).toMatchObject({ to_line_user_id: LINE(1), payload: { reservationId: r.id } });
    const reminders = await outbox("event_reservation_reminder");
    expect(reminders.map((x) => x.status)).toEqual(["cancelled", "pending"]);
    expect(new Date(reminders[1].next_attempt_at).getTime()).toBeGreaterThan(Date.now() + 18 * 86_400_000);
  });

  it("does not cancel an event that already started and tells unpaid customers when it is cancelled", async () => {
    await reserve(C[1], PAID, 2);
    await reserve(C[0], FREE, 2);
    await db.query(`update events set starts_at = now() - interval '1 minute' where id = $1`, [EVENT]);
    await expect(as(OWNER, () => db.query(`select cancel_event($1)`, [EVENT]))).rejects.toMatchObject({ code: "P0002" });
    await db.query(`update events set starts_at = now() + interval '10 days' where id = $1`, [EVENT]);
    await db.query(`delete from notifications_outbox where shop_id = $1`, [SHOP]);
    await as(OWNER, () => db.query(`select cancel_event($1)`, [EVENT]));
    expect((await outbox("event_reservation_cancelled")).map((x) => x.to_line_user_id).sort()).toEqual([LINE(1), LINE(2)]);
  });
});
