import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createDb } from "./harness";

const SHOP = "4b4b4b4b-4b4b-4b4b-8b4b-4b4b4b4b4b4b";
const STAFF = "abababab-0000-4000-8000-0000000006a1";
const EVENT = "eeeeeeee-0000-4000-8000-0000000006a1";
const TABLES = "aaaaaaaa-0000-4000-8000-0000000006a1";
const SEATS = "aaaaaaaa-0000-4000-8000-0000000006a2";
const LINE = (i: number) => `U${String(i).repeat(32)}`;
const C = Array.from({ length: 6 }, (_, i) => `cccccccc-0000-4000-8000-0000000006a${i}`);
let db: PGlite;

const reserve = async (customer: string, zone: string, party: number) => (await db.query<{ id: string }>(`select id from create_event_reservation($1, $2, $3, $4, $5)`, [SHOP, customer, EVENT, zone, party])).rows[0].id;
const join = (customer: string, zone: string, party: number) => db.query<{ id: string; status: string }>(`select id, status from join_event_waitlist($1, $2, $3, $4, $5)`, [SHOP, customer, EVENT, zone, party]);
const waitlist = async () => (await db.query<{ customer_id: string; status: string }>(`select customer_id, status from event_waitlist where event_id = $1 order by created_at`, [EVENT])).rows;
const notices = async () => (await db.query<{ to_line_user_id: string }>(`select to_line_user_id from notifications_outbox where shop_id = $1 and template = 'event_waitlist_open' order by created_at`, [SHOP])).rows.map((r) => r.to_line_user_id);

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ('${STAFF}');
    insert into shops (id, slug, type, name, line_channel_id, line_token_secret_id) values ('${SHOP}', 'wait-fest', 'event', 'Wait Fest', '4234567890', gen_random_uuid());
    insert into shop_members (shop_id, user_id, role) values ('${SHOP}', '${STAFF}', 'staff');
    insert into customers (id, shop_id, line_user_id) values ${C.map((id, i) => `('${id}', '${SHOP}', '${LINE(i + 1)}')`).join(", ")};
    insert into events (id, shop_id, title, starts_at) values ('${EVENT}', '${SHOP}', 'งานรอคิว', now() + interval '5 days');
    insert into event_zones (id, shop_id, event_id, name, kind, table_count, max_party_size) values
      ('${TABLES}', '${SHOP}', '${EVENT}', 'โต๊ะ', 'table', 1, 6),
      ('${SEATS}', '${SHOP}', '${EVENT}', 'ยืน', 'ticket', 4, 4);
  `);
});

beforeEach(async () => {
  await db.query(`delete from notifications_outbox where shop_id = $1`, [SHOP]);
  await db.query(`delete from event_waitlist where shop_id = $1`, [SHOP]);
  await db.query(`delete from event_reservations where shop_id = $1`, [SHOP]);
});

describe("event waitlist", () => {
  it("only lets customers wait for a full zone and keeps one entry per customer", async () => {
    await expect(join(C[1], TABLES, 2)).rejects.toMatchObject({ code: "P0022" });
    await reserve(C[0], TABLES, 4);
    await join(C[1], TABLES, 2);
    await join(C[1], TABLES, 3);
    expect(await waitlist()).toEqual([{ customer_id: C[1], status: "waiting" }]);
    await expect(join(C[0], TABLES, 2)).rejects.toMatchObject({ code: "P0016" });
  });

  it("notifies the first waiting customer when a table frees up and marks booked on reservation", async () => {
    const first = await reserve(C[0], TABLES, 4);
    await join(C[1], TABLES, 2);
    await join(C[2], TABLES, 2);
    await db.query(`update event_reservations set status = 'cancelled' where id = $1`, [first]);
    expect(await notices()).toEqual([LINE(2)]);
    expect((await waitlist()).map((w) => w.status)).toEqual(["notified", "waiting"]);
    await reserve(C[1], TABLES, 2);
    expect((await waitlist()).map((w) => w.status)).toEqual(["booked", "waiting"]);
  });

  it("notifies seat waiters whose party fits the freed seats, skipping bigger parties", async () => {
    const big = await reserve(C[0], SEATS, 3);
    await reserve(C[1], SEATS, 1);
    await join(C[2], SEATS, 4);
    await join(C[3], SEATS, 2);
    await join(C[4], SEATS, 2);
    await db.query(`update event_reservations set status = 'cancelled' where id = $1`, [big]);
    expect(await notices()).toEqual([LINE(4)]);
  });

  it("lets staff read the waitlist through RLS", async () => {
    await reserve(C[0], TABLES, 4);
    await join(C[1], TABLES, 2);
    await asUser(db, STAFF, async () => {
      expect((await db.query(`select id from event_waitlist`)).rows).toHaveLength(1);
    });
  });
});
