import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createDb } from "./harness";

const SHOP = "47474747-4747-4747-8747-474747474747";
const OWNER = "abababab-0000-4000-8000-0000000001a1";
const EVENT = "eeeeeeee-0000-4000-8000-0000000001a1";
const ZONE = "aaaaaaaa-0000-4000-8000-0000000001a1";
const C = Array.from({ length: 4 }, (_, i) => `cccccccc-0000-4000-8000-0000000002a${i}`);
let db: PGlite;

async function reserve(customer: string) {
  return db.query(`select * from create_event_reservation($1, $2, $3, $4, 2)`, [SHOP, customer, EVENT, ZONE]);
}

async function window(opens: string | null, closes: string | null) {
  await db.query(`update events set booking_opens_at = ${opens ?? "null"}, booking_closes_at = ${closes ?? "null"} where id = $1`, [EVENT]);
}

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ('${OWNER}');
    insert into shops (id, slug, type, name) values ('${SHOP}', 'window-fest', 'event', 'Window Fest');
    insert into shop_members (shop_id, user_id, role) values ('${SHOP}', '${OWNER}', 'owner');
    insert into customers (id, shop_id, line_user_id) values ${C.map((id, i) => `('${id}', '${SHOP}', 'W${String(i).repeat(32)}')`).join(", ")};
    insert into events (id, shop_id, title, starts_at) values ('${EVENT}', '${SHOP}', 'งานทดสอบ', now() + interval '10 days');
    insert into event_zones (id, shop_id, event_id, name, table_count, max_party_size) values ('${ZONE}', '${SHOP}', '${EVENT}', 'โซน A', 10, 6);
  `);
});

beforeEach(async () => {
  await db.query(`delete from event_reservations where event_id = $1`, [EVENT]);
  await window(null, null);
});

describe("event booking window", () => {
  it("refuses reservations before booking opens and after it closes", async () => {
    await window("now() + interval '1 day'", null);
    await expect(reserve(C[0])).rejects.toMatchObject({ code: "P0018" });
    await window(null, "now() - interval '1 minute'");
    await expect(reserve(C[0])).rejects.toMatchObject({ code: "P0019" });
    expect((await db.query(`select id from event_reservations where event_id = $1`, [EVENT])).rows).toEqual([]);
  });

  it("accepts reservations inside the window or without one", async () => {
    await expect(reserve(C[0])).resolves.toBeTruthy();
    await window("now() - interval '1 hour'", "now() + interval '1 day'");
    await expect(reserve(C[1])).resolves.toBeTruthy();
  });

  it("rejects windows that are reversed or close after the event starts", async () => {
    await expect(window("now() + interval '2 days'", "now() + interval '1 day'")).rejects.toMatchObject({ code: "23514" });
    await expect(window(null, "now() + interval '11 days'")).rejects.toMatchObject({ code: "23514" });
  });

  it("lets the owner set the window through RLS", async () => {
    await asUser(db, OWNER, async () => {
      await db.query(`update events set booking_opens_at = now() + interval '1 day' where id = $1`, [EVENT]);
    });
    expect((await db.query<{ open: boolean }>(`select booking_opens_at > now() as open from events where id = $1`, [EVENT])).rows[0].open).toBe(true);
  });
});
