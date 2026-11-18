import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createDb } from "./harness";

const SHOP = "48484848-4848-4848-8848-484848484848";
const OWNER = "abababab-0000-4000-8000-0000000003a1";
const STAFF = "abababab-0000-4000-8000-0000000003a2";
const KITCHEN = "abababab-0000-4000-8000-0000000003a3";
const EVENT = "eeeeeeee-0000-4000-8000-0000000003a1";
const TABLES = "aaaaaaaa-0000-4000-8000-0000000003a1";
const SEATS = "aaaaaaaa-0000-4000-8000-0000000003a2";
const C = Array.from({ length: 3 }, (_, i) => `cccccccc-0000-4000-8000-0000000003a${i}`);
let db: PGlite;

async function reserve(customer: string, zone: string, party: number) {
  const { rows } = await db.query<{ id: string }>(`select id from create_event_reservation($1, $2, $3, $4, $5)`, [SHOP, customer, EVENT, zone, party]);
  return rows[0].id;
}

async function as<T>(user: string, run: () => Promise<T>) {
  let out: T | undefined;
  await asUser(db, user, async () => {
    out = await run();
  });
  return out as T;
}

async function row(id: string) {
  return (await db.query<{ status: string; arrived_count: number; arrived_at: string | null }>(`select status, arrived_count, arrived_at from event_reservations where id = $1`, [id])).rows[0];
}

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ('${OWNER}'), ('${STAFF}'), ('${KITCHEN}');
    insert into shops (id, slug, type, name) values ('${SHOP}', 'door-fest', 'event', 'Door Fest');
    insert into shop_members (shop_id, user_id, role) values ('${SHOP}', '${OWNER}', 'owner'), ('${SHOP}', '${STAFF}', 'staff'), ('${SHOP}', '${KITCHEN}', 'kitchen');
    insert into customers (id, shop_id, line_user_id) values ${C.map((id, i) => `('${id}', '${SHOP}', 'D${String(i).repeat(32)}')`).join(", ")};
    insert into events (id, shop_id, title, starts_at) values ('${EVENT}', '${SHOP}', 'งานหน้าประตู', now() + interval '2 hours');
    insert into event_zones (id, shop_id, event_id, name, kind, table_count, max_party_size) values
      ('${TABLES}', '${SHOP}', '${EVENT}', 'โต๊ะ', 'table', 2, 6),
      ('${SEATS}', '${SHOP}', '${EVENT}', 'ยืน', 'ticket', 5, 4);
  `);
});

beforeEach(async () => {
  await db.query(`delete from event_reservations where shop_id = $1`, [SHOP]);
  await db.query(`delete from customers where shop_id = $1 and line_user_id like 'guest:%'`, [SHOP]);
});

describe("partial check-in", () => {
  it("counts people in until the party is complete", async () => {
    const id = await reserve(C[0], TABLES, 6);
    await as(STAFF, () => db.query(`select check_in_event_reservation($1, 4)`, [id]));
    expect(await row(id)).toMatchObject({ status: "arrived", arrived_count: 4 });
    await expect(as(STAFF, () => db.query(`select check_in_event_reservation($1, 3)`, [id]))).rejects.toMatchObject({ code: "P0020" });
    await as(STAFF, () => db.query(`select check_in_event_reservation($1, 2)`, [id]));
    expect((await row(id)).arrived_count).toBe(6);
    await expect(as(STAFF, () => db.query(`select check_in_event_reservation($1, 1)`, [id]))).rejects.toMatchObject({ code: "P0020" });
  });

  it("refuses kitchen, other users and reservations that cannot enter", async () => {
    const id = await reserve(C[0], TABLES, 2);
    await expect(as(KITCHEN, () => db.query(`select check_in_event_reservation($1, 1)`, [id]))).rejects.toMatchObject({ code: "42501" });
    await expect(as(STAFF, () => db.query(`select check_in_event_reservation($1, 0)`, [id]))).rejects.toMatchObject({ code: "P0020" });
    await db.query(`update event_reservations set status = 'cancelled' where id = $1`, [id]);
    await expect(as(STAFF, () => db.query(`select check_in_event_reservation($1, 1)`, [id]))).rejects.toMatchObject({ code: "P0001" });
  });

  it("fills the count when marked arrived directly and clears it when undone", async () => {
    const id = await reserve(C[1], TABLES, 5);
    await as(OWNER, () => db.query(`update event_reservations set status = 'arrived' where id = $1`, [id]));
    expect(await row(id)).toMatchObject({ status: "arrived", arrived_count: 5 });
    expect((await row(id)).arrived_at).not.toBeNull();
    await as(OWNER, () => db.query(`update event_reservations set status = 'confirmed' where id = $1`, [id]));
    expect(await row(id)).toMatchObject({ status: "confirmed", arrived_count: 0, arrived_at: null });
  });
});

describe("walk-in at the door", () => {
  it("adds an arrived walk-in after booking closed and the event started, within capacity", async () => {
    await db.query(`update events set booking_closes_at = now() - interval '2 hours', starts_at = now() - interval '1 hour' where id = $1`, [EVENT]);
    const { rows } = await as(STAFF, () => db.query<{ id: string; status: string; arrived_count: number; deposit_satang: number }>(`select * from create_event_walk_in($1, $2, $3, 3, ' ต้น ', '+66812345678')`, [SHOP, EVENT, SEATS]));
    expect(rows[0]).toMatchObject({ status: "arrived", arrived_count: 3, deposit_satang: 0 });
    const customer = (await db.query<{ display_name: string; phone: string; line_user_id: string }>(`select c.display_name, c.phone, c.line_user_id from customers c join event_reservations r on r.customer_id = c.id where r.id = $1`, [rows[0].id])).rows[0];
    expect(customer).toMatchObject({ display_name: "ต้น", phone: "+66812345678" });
    expect(customer.line_user_id).toMatch(/^guest:/);
    await expect(as(STAFF, () => db.query(`select create_event_walk_in($1, $2, $3, 3, 'เกิน', null)`, [SHOP, EVENT, SEATS]))).rejects.toMatchObject({ code: "P0017" });
    await db.query(`update events set booking_closes_at = null, starts_at = now() + interval '2 hours' where id = $1`, [EVENT]);
  });

  it("refuses kitchen, empty names, oversized parties and other shops' zones", async () => {
    await expect(as(KITCHEN, () => db.query(`select create_event_walk_in($1, $2, $3, 2, 'ก', null)`, [SHOP, EVENT, TABLES]))).rejects.toMatchObject({ code: "42501" });
    await expect(as(STAFF, () => db.query(`select create_event_walk_in($1, $2, $3, 2, '  ', null)`, [SHOP, EVENT, TABLES]))).rejects.toMatchObject({ code: "22023" });
    await expect(as(STAFF, () => db.query(`select create_event_walk_in($1, $2, $3, 7, 'ก', null)`, [SHOP, EVENT, TABLES]))).rejects.toMatchObject({ code: "P0015" });
    await expect(as(STAFF, () => db.query(`select create_event_walk_in($1, $2, $3, 2, 'ก', null)`, [SHOP, EVENT, "aaaaaaaa-0000-4000-8000-0000000003ff"]))).rejects.toMatchObject({ code: "P0006" });
  });

  it("still refuses customer bookings outside the window", async () => {
    await db.query(`update events set booking_closes_at = now() - interval '1 minute' where id = $1`, [EVENT]);
    await expect(reserve(C[2], TABLES, 2)).rejects.toMatchObject({ code: "P0019" });
    await db.query(`update events set booking_closes_at = null where id = $1`, [EVENT]);
  });
});
