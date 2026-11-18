import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";

const SHOP = "4c4c4c4c-4c4c-4c4c-8c4c-4c4c4c4c4c4c";
const EVENT = "eeeeeeee-0000-4000-8000-0000000007a1";
const TABLES = "aaaaaaaa-0000-4000-8000-0000000007a1";
const SEATS = "aaaaaaaa-0000-4000-8000-0000000007a2";
const LINE = (i: number) => `U${String(i).repeat(32)}`;
const C = Array.from({ length: 6 }, (_, i) => `cccccccc-0000-4000-8000-0000000007a${i}`);
let db: PGlite;

const reserve = (customer: string, zone: string, party: number) => db.query(`select id from create_event_reservation($1, $2, $3, $4, $5)`, [SHOP, customer, EVENT, zone, party]);
const join = async (customer: string, zone: string, party: number) => (await db.query<{ id: string }>(`select id from join_event_waitlist($1, $2, $3, $4, $5)`, [SHOP, customer, EVENT, zone, party])).rows[0].id;
const leave = (customer: string, entry: string) => db.query(`select leave_event_waitlist($1, $2)`, [customer, entry]);
const statuses = async () => (await db.query<{ status: string }>(`select status from event_waitlist where event_id = $1 order by created_at`, [EVENT])).rows.map((r) => r.status);
const notices = async () => (await db.query<{ to_line_user_id: string }>(`select to_line_user_id from notifications_outbox where shop_id = $1 and template = 'event_waitlist_open' order by created_at`, [SHOP])).rows.map((r) => r.to_line_user_id);
const grow = (zone: string, count: number) => db.query(`update event_zones set table_count = $2 where id = $1`, [zone, count]);

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into shops (id, slug, type, name, line_channel_id, line_token_secret_id) values ('${SHOP}', 'grow-fest', 'event', 'Grow Fest', '4234567891', gen_random_uuid());
    insert into customers (id, shop_id, line_user_id) values ${C.map((id, i) => `('${id}', '${SHOP}', '${LINE(i + 1)}')`).join(", ")};
    insert into events (id, shop_id, title, starts_at) values ('${EVENT}', '${SHOP}', 'งานเพิ่มโต๊ะ', now() + interval '5 days');
    insert into event_zones (id, shop_id, event_id, name, kind, table_count, max_party_size) values
      ('${TABLES}', '${SHOP}', '${EVENT}', 'โต๊ะ', 'table', 1, 6),
      ('${SEATS}', '${SHOP}', '${EVENT}', 'ยืน', 'ticket', 2, 4);
  `);
});

beforeEach(async () => {
  await db.query(`update events set starts_at = now() + interval '5 days', booking_closes_at = null where id = $1`, [EVENT]);
  await db.query(`delete from notifications_outbox where shop_id = $1`, [SHOP]);
  await db.query(`delete from event_waitlist where shop_id = $1`, [SHOP]);
  await db.query(`delete from event_reservations where shop_id = $1`, [SHOP]);
  await db.query(`update event_zones set table_count = case when id = $1 then 1 else 2 end where event_id = $2`, [TABLES, EVENT]);
});

describe("waitlist when zone capacity grows", () => {
  it("notifies the earliest waiters for each added table", async () => {
    await reserve(C[0], TABLES, 2);
    await join(C[1], TABLES, 2);
    await join(C[2], TABLES, 2);
    await join(C[3], TABLES, 2);
    await grow(TABLES, 3);
    expect(await notices()).toEqual([LINE(2), LINE(3)]);
    expect(await statuses()).toEqual(["notified", "notified", "waiting"]);
  });

  it("skips ticket parties that do not fit the added seats", async () => {
    await reserve(C[0], SEATS, 2);
    await join(C[1], SEATS, 3);
    await join(C[2], SEATS, 1);
    await grow(SEATS, 4);
    expect(await notices()).toEqual([LINE(3)]);
  });

  it("does not notify waiters after booking has closed", async () => {
    await reserve(C[0], TABLES, 2);
    await join(C[1], TABLES, 2);
    await db.query(`update events set booking_closes_at = now() - interval '1 minute' where id = $1`, [EVENT]);
    await grow(TABLES, 2);
    expect(await notices()).toEqual([]);
  });

  it("does nothing when capacity shrinks or the event has started", async () => {
    await reserve(C[0], SEATS, 1);
    await join(C[1], SEATS, 2);
    await grow(SEATS, 1);
    await db.query(`update events set starts_at = now() - interval '1 minute' where id = $1`, [EVENT]);
    await grow(SEATS, 4);
    expect(await notices()).toEqual([]);
  });
});

describe("leave_event_waitlist", () => {
  it("cancels the customer's own open entry and passes a notified spot to the next waiter", async () => {
    await reserve(C[0], TABLES, 2);
    const first = await join(C[1], TABLES, 2);
    const second = await join(C[2], TABLES, 2);
    await expect(leave(C[2], first)).rejects.toMatchObject({ code: "P0001" });
    await leave(C[2], second);
    expect(await statuses()).toEqual(["waiting", "cancelled"]);
    await expect(leave(C[2], second)).rejects.toMatchObject({ code: "P0001" });
    const third = await join(C[3], TABLES, 2);
    await grow(TABLES, 2);
    expect(await notices()).toEqual([LINE(2)]);
    await leave(C[1], first);
    expect(await notices()).toEqual([LINE(2), LINE(4)]);
    expect(await statuses()).toEqual(["cancelled", "cancelled", "notified"]);
    await expect(leave(C[3], third)).resolves.toBeDefined();
  });

  it("is only executable by the service role", async () => {
    const { rows } = await db.query<{ anon: boolean; authenticated: boolean; service: boolean }>(`select has_function_privilege('anon', 'public.leave_event_waitlist(uuid, uuid)', 'execute') as anon, has_function_privilege('authenticated', 'public.leave_event_waitlist(uuid, uuid)', 'execute') as authenticated, has_function_privilege('service_role', 'public.leave_event_waitlist(uuid, uuid)', 'execute') as service`);
    expect(rows[0]).toEqual({ anon: false, authenticated: false, service: true });
  });
});

describe("cancelled events", () => {
  it("never notify waiters", async () => {
    await reserve(C[0], SEATS, 1);
    await join(C[1], SEATS, 2);
    await grow(SEATS, 3);
    await db.query(`delete from notifications_outbox where shop_id = $1`, [SHOP]);
    await db.query(`update event_waitlist set status = 'waiting', notified_at = null where shop_id = $1`, [SHOP]);
    await db.query(`update events set cancelled_at = now() where id = $1`, [EVENT]);
    await db.query(`select notify_event_waitlist($1)`, [SEATS]);
    expect(await notices()).toEqual([]);
  });
});
