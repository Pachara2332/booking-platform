import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createDb } from "./harness";

const SHOP = "44444444-4444-4444-8444-4444444444c1";
const STAFF = "abababab-0000-4000-8000-0000000000c1";
const EVENT = "eeeeeeee-0000-4000-8000-0000000000c1";
const ZONE = "aaaaaaaa-0000-4000-8000-0000000000c1";
let db: PGlite;

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ('${STAFF}');
    insert into shops (id, slug, type, name) values ('${SHOP}', 'ticket-codes', 'event', 'Ticket Codes');
    insert into shop_members (shop_id, user_id, role) values ('${SHOP}', '${STAFF}', 'staff');
    insert into events (id, shop_id, title, starts_at) values ('${EVENT}', '${SHOP}', 'งาน', now() + interval '3 days');
    insert into event_zones (id, shop_id, event_id, name, table_count, max_party_size) values ('${ZONE}', '${SHOP}', '${EVENT}', 'ทั่วไป', 20, 6);
  `);
});

async function reserve(n: number) {
  const { rows: [customer] } = await db.query<{ id: string }>(`insert into customers (shop_id, line_user_id) values ($1, $2) returning id`, [SHOP, `guest:code-${n}`]);
  const { rows } = await db.query<{ id: string; ticket_code: string }>(`select * from create_event_reservation($1, $2, $3, $4, 2)`, [SHOP, customer.id, EVENT, ZONE]);
  return rows[0];
}

describe("event ticket codes", () => {
  it("gives every reservation its own ten character code", async () => {
    const codes = await Promise.all([1, 2, 3, 4, 5].map(async (n) => (await reserve(n)).ticket_code));
    for (const code of codes) expect(code).toMatch(/^[0-9A-F]{10}$/);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it("lets staff find a ticket by code and check it in, but never change the code", async () => {
    const r = await reserve(6);
    await asUser(db, STAFF, async () => {
      const found = await db.query<{ id: string }>(`select id from event_reservations where shop_id = $1 and ticket_code = $2`, [SHOP, r.ticket_code]);
      expect(found.rows).toEqual([{ id: r.id }]);
      expect((await db.query(`update event_reservations set status = 'arrived' where id = $1 returning id`, [r.id])).rows).toHaveLength(1);
      await expect(db.query(`update event_reservations set ticket_code = 'AAAAAAAAAA' where id = $1`, [r.id])).rejects.toMatchObject({ code: "P0001" });
    });
  });

  it("rejects malformed and duplicate codes in the same shop", async () => {
    const r = await reserve(7);
    const other = await reserve(8);
    await expect(db.query(`update event_reservations set ticket_code = 'abc' where id = $1`, [r.id])).rejects.toMatchObject({ code: "23514" });
    await expect(db.query(`update event_reservations set ticket_code = $2 where id = $1`, [other.id, r.ticket_code])).rejects.toMatchObject({ code: "23505" });
  });
});
