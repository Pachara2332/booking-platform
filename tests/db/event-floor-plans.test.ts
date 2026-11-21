import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createDb } from "./harness";

const SHOP = "4d4d4d4d-4d4d-4d4d-8d4d-4d4d4d4d4d4d";
const OTHER_SHOP = "4e4e4e4e-4e4e-4e4e-8e4e-4e4e4e4e4e4e";
const OWNER = "abababab-0000-4000-8000-0000000008a1";
const STAFF = "abababab-0000-4000-8000-0000000008a2";
const EVENT = "eeeeeeee-0000-4000-8000-0000000008a1";
const LATER = "eeeeeeee-0000-4000-8000-0000000008a2";
const RIVER = "aaaaaaaa-0000-4000-8000-0000000008a1";
const GARDEN = "aaaaaaaa-0000-4000-8000-0000000008a2";
const SEATS = "aaaaaaaa-0000-4000-8000-0000000008a3";
const LATER_ZONE = "aaaaaaaa-0000-4000-8000-0000000008a4";
const C = Array.from({ length: 4 }, (_, i) => `cccccccc-0000-4000-8000-0000000008a${i}`);
let db: PGlite;
let r1: string;
let r2: string;
let g1: string;
let laterTable: string;

const reserve = async (customer: string, zone: string, party: number, table: string | null) =>
  (await db.query<{ id: string; status: string; table_label: string | null }>(
    `select id, status, table_label from create_event_reservation($1, $2, $3, $4, $5, null, $6)`,
    [SHOP, customer, EVENT, zone, party, table],
  )).rows[0];

async function as<T>(user: string, run: () => Promise<T>) {
  let out: T | undefined;
  await asUser(db, user, async () => {
    out = await run();
  });
  return out as T;
}

const pin = (zone: string, label: string, x = 10, y = 20, event = EVENT) =>
  db.query<{ id: string }>(`insert into event_tables (shop_id, event_id, zone_id, label, x, y) values ($1, $2, $3, $4, $5, $6) returning id`, [SHOP, event, zone, label, x, y]).then((r) => r.rows[0].id);

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ('${OWNER}'), ('${STAFF}');
    insert into shops (id, slug, type, name, promptpay_id, deposits_enabled, max_active_per_customer) values
      ('${SHOP}', 'plan-fest', 'event', 'Plan Fest', '0812345678', true, 5),
      ('${OTHER_SHOP}', 'plan-other', 'event', 'Other', null, false, 5);
    insert into shop_members (shop_id, user_id, role) values ('${SHOP}', '${OWNER}', 'owner'), ('${SHOP}', '${STAFF}', 'staff');
    insert into customers (id, shop_id, line_user_id) values ${C.map((id, i) => `('${id}', '${SHOP}', 'P${String(i).repeat(32)}')`).join(", ")};
    insert into events (id, shop_id, title, starts_at) values
      ('${EVENT}', '${SHOP}', 'แจ๊สริมน้ำ', now() + interval '5 days'),
      ('${LATER}', '${SHOP}', 'แจ๊สรอบหน้า', now() + interval '30 days');
    insert into event_zones (id, shop_id, event_id, name, kind, table_count, max_party_size, deposit_satang) values
      ('${RIVER}', '${SHOP}', '${EVENT}', 'ริมน้ำ', 'table', 2, 4, 30000),
      ('${GARDEN}', '${SHOP}', '${EVENT}', 'สวน', 'table', 10, 6, 0),
      ('${SEATS}', '${SHOP}', '${EVENT}', 'ยืน', 'ticket', 50, 4, 0),
      ('${LATER_ZONE}', '${SHOP}', '${LATER}', 'ริมน้ำ', 'table', 5, 4, 0);
  `);
  r1 = await pin(RIVER, "R1", 12.5, 40);
  r2 = await pin(RIVER, "R2", 30, 40);
  g1 = await pin(GARDEN, "G1", 70, 80);
  laterTable = await pin(LATER_ZONE, "R1", 12.5, 40, LATER);
});

beforeEach(async () => {
  await db.query(`delete from event_reservations where shop_id = $1`, [SHOP]);
});

describe("event floor plan tables", () => {
  it("books the picked table and stores its label on the reservation", async () => {
    expect(await reserve(C[0], RIVER, 2, r1)).toMatchObject({ status: "pending_payment", table_label: "R1" });
    expect(await reserve(C[1], GARDEN, 5, g1)).toMatchObject({ status: "confirmed", table_label: "G1" });
  });

  it("still books without a table so staff can assign one later", async () => {
    expect(await reserve(C[0], RIVER, 2, null)).toMatchObject({ table_label: null });
  });

  it("refuses a table someone already holds, including one staff assigned, until it is cancelled", async () => {
    const first = await reserve(C[0], RIVER, 2, r1);
    await expect(reserve(C[1], RIVER, 2, r1)).rejects.toMatchObject({ code: "P0042" });
    await db.query(`update event_reservations set status = 'cancelled' where id = $1`, [first.id]);
    expect(await reserve(C[1], RIVER, 2, r1)).toMatchObject({ table_label: "R1" });
    const plain = await reserve(C[2], GARDEN, 2, null);
    await db.query(`update event_reservations set table_label = 'R2' where id = $1`, [plain.id]);
    await expect(reserve(C[3], RIVER, 2, r2)).rejects.toMatchObject({ code: "P0042" });
  });

  it("frees a table when its unpaid hold expires", async () => {
    const held = await reserve(C[0], RIVER, 2, r1);
    await db.query(`update event_reservations set hold_expires_at = now() - interval '1 minute' where id = $1`, [held.id]);
    expect(await reserve(C[1], RIVER, 2, r1)).toMatchObject({ table_label: "R1" });
  });

  it("refuses a table from another zone or another event", async () => {
    await expect(reserve(C[0], GARDEN, 2, r1)).rejects.toMatchObject({ code: "P0041" });
    await expect(reserve(C[0], RIVER, 2, laterTable)).rejects.toMatchObject({ code: "P0041" });
  });

  it("lets owners pin tables only on table zones of their own events, and staff only read", async () => {
    const owned = await as(OWNER, () => db.query<{ id: string }>(`insert into event_tables (shop_id, event_id, zone_id, label, x, y) values ($1, $2, $3, 'G2', 50, 50) returning id`, [SHOP, EVENT, GARDEN]));
    expect(owned.rows).toHaveLength(1);
    await expect(as(OWNER, () => db.query(`insert into event_tables (shop_id, event_id, zone_id, label, x, y) values ($1, $2, $3, 'S1', 50, 50)`, [SHOP, EVENT, SEATS]))).rejects.toMatchObject({ code: "42501" });
    await expect(as(OWNER, () => db.query(`insert into event_tables (shop_id, event_id, zone_id, label, x, y) values ($1, $2, $3, 'X1', 50, 50)`, [SHOP, LATER, GARDEN]))).rejects.toMatchObject({ code: "42501" });
    await expect(as(STAFF, () => db.query(`insert into event_tables (shop_id, event_id, zone_id, label, x, y) values ($1, $2, $3, 'G3', 50, 50)`, [SHOP, EVENT, GARDEN]))).rejects.toMatchObject({ code: "42501" });
    const seen = await as(STAFF, () => db.query(`select label from event_tables where event_id = $1 order by label`, [EVENT]));
    expect(seen.rows.map((r) => (r as { label: string }).label)).toEqual(["G1", "G2", "R1", "R2"]);
    await expect(pin(GARDEN, "G1")).rejects.toMatchObject({ code: "23505" });
    await expect(pin(GARDEN, "G9", 101, 5)).rejects.toMatchObject({ code: "23514" });
  });

  it("is removed with its zone", async () => {
    const temp = (await db.query<{ id: string }>(`insert into event_zones (shop_id, event_id, name, kind, table_count, max_party_size) values ($1, $2, 'ชั่วคราว', 'table', 3, 4) returning id`, [SHOP, EVENT])).rows[0].id;
    await pin(temp, "T1");
    await db.query(`delete from event_zones where id = $1`, [temp]);
    expect((await db.query(`select 1 from event_tables where label = 'T1'`)).rows).toHaveLength(0);
  });
});
