import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createDb } from "./harness";

const SHOP = "45454545-4545-4545-8545-454545454545";
const OWNER = "abababab-0000-4000-8000-0000000000f1";
const STAFF = "abababab-0000-4000-8000-0000000000f2";
const SCHOOL = "eeeeeeee-0000-4000-8000-0000000000f1";
const BAR = "eeeeeeee-0000-4000-8000-0000000000f2";
const SEATS = "aaaaaaaa-0000-4000-8000-0000000000f1";
const PAID_SEATS = "aaaaaaaa-0000-4000-8000-0000000000f2";
const TABLES = "aaaaaaaa-0000-4000-8000-0000000000f3";
const C = Array.from({ length: 6 }, (_, i) => `cccccccc-0000-4000-8000-0000000001f${i}`);
let db: PGlite;

async function reserve(customer: string, event: string, zone: string, party: number) {
  const { rows } = await db.query<{ id: string; status: string; deposit_satang: number }>(`select * from create_event_reservation($1, $2, $3, $4, $5)`, [SHOP, customer, event, zone, party]);
  return rows[0];
}

async function zoneUpdate(zone: string, set: string) {
  let error: { code?: string; detail?: string } | undefined;
  await asUser(db, OWNER, async () => {
    error = await db.query(`update event_zones set ${set} where id = $1`, [zone]).then(() => undefined, (e) => e);
  });
  return error;
}

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ('${OWNER}'), ('${STAFF}');
    insert into shops (id, slug, type, name, promptpay_id, deposits_enabled, line_channel_id, line_token_secret_id)
      values ('${SHOP}', 'school-day', 'event', 'School Day', '0812345678', true, '1234567890', gen_random_uuid());
    insert into shop_members (shop_id, user_id, role) values ('${SHOP}', '${OWNER}', 'owner'), ('${SHOP}', '${STAFF}', 'staff');
    insert into customers (id, shop_id, line_user_id) values ${C.map((id, i) => `('${id}', '${SHOP}', 'U${String(i).repeat(32)}')`).join(", ")};
    insert into events (id, shop_id, title, starts_at) values
      ('${SCHOOL}', '${SHOP}', 'งานครบรอบโรงเรียน', now() + interval '10 days'),
      ('${BAR}', '${SHOP}', 'แมตช์ใหญ่', now() + interval '4 days');
    insert into event_zones (id, shop_id, event_id, name, kind, table_count, max_party_size, deposit_satang) values
      ('${SEATS}', '${SHOP}', '${SCHOOL}', 'หอประชุม', 'ticket', 5, 4, 0),
      ('${PAID_SEATS}', '${SHOP}', '${SCHOOL}', 'แถวหน้า', 'ticket', 1000, 3, 20000),
      ('${TABLES}', '${SHOP}', '${BAR}', 'หน้าจอ', 'table', 3, 6, 50000);
  `);
});

describe("ticket zones", () => {
  it("defaults existing and new zones to tables and bounds capacity by kind", async () => {
    expect((await db.query<{ kind: string }>(`select kind from event_zones where id = $1`, [TABLES])).rows[0].kind).toBe("table");
    await expect(db.query(`insert into event_zones (shop_id, event_id, name, table_count, max_party_size) values ($1, $2, 'x', 501, 4)`, [SHOP, BAR])).rejects.toMatchObject({ code: "23514" });
    await expect(db.query(`insert into event_zones (shop_id, event_id, name, kind, table_count, max_party_size) values ($1, $2, 'x', 'seat', 5, 4)`, [SHOP, BAR])).rejects.toMatchObject({ code: "23514" });
    await expect(db.query(`insert into event_zones (shop_id, event_id, name, kind, table_count, max_party_size, deposit_satang) values ($1, $2, 'x', 'ticket', 10, 50, 100000000)`, [SHOP, BAR])).rejects.toMatchObject({ code: "23514" });
  });

  it("sells seats per person until the seats run out", async () => {
    expect(await reserve(C[0], SCHOOL, SEATS, 3)).toMatchObject({ status: "confirmed", deposit_satang: 0 });
    await expect(reserve(C[1], SCHOOL, SEATS, 5)).rejects.toMatchObject({ code: "P0015" });
    await expect(reserve(C[1], SCHOOL, SEATS, 3)).rejects.toMatchObject({ code: "P0017" });
    expect((await reserve(C[1], SCHOOL, SEATS, 2)).status).toBe("confirmed");
    await expect(reserve(C[2], SCHOOL, SEATS, 1)).rejects.toMatchObject({ code: "P0017" });
    await expect(reserve(C[0], SCHOOL, PAID_SEATS, 1)).rejects.toMatchObject({ code: "P0016" });
  });

  it("charges the ticket price per person and frees seats when a hold expires", async () => {
    const held = await reserve(C[2], SCHOOL, PAID_SEATS, 3);
    expect(held).toMatchObject({ status: "pending_payment", deposit_satang: 60000 });
    await expect(db.query(`update event_reservations set table_label = 'A1' where id = $1`, [held.id])).rejects.toMatchObject({ code: "P0001" });
    expect((await reserve(C[3], BAR, TABLES, 6)).deposit_satang).toBe(50000);
    await db.exec(`update event_reservations set hold_expires_at = now() - interval '1 minute' where id = '${held.id}'`);
    expect(await zoneUpdate(PAID_SEATS, "table_count = 1")).toBeUndefined();
    expect((await reserve(C[4], SCHOOL, PAID_SEATS, 1)).status).toBe("pending_payment");
  });
});

describe("zone capacity guard", () => {
  it("refuses capacity below what is booked and kind changes once booked", async () => {
    expect(await zoneUpdate(SEATS, "table_count = 4")).toMatchObject({ code: "P0018", detail: "5" });
    expect(await zoneUpdate(TABLES, "table_count = 1")).toBeUndefined();
    expect(await zoneUpdate(TABLES, "table_count = 3")).toBeUndefined();
    expect(await zoneUpdate(SEATS, "table_count = 6, max_party_size = 2")).toBeUndefined();
    expect(await zoneUpdate(SEATS, "kind = 'table'")).toMatchObject({ code: "P0019" });
    const fresh = "aaaaaaaa-0000-4000-8000-0000000000f4";
    await db.query(`insert into event_zones (id, shop_id, event_id, name, table_count, max_party_size) values ($1, $2, $3, 'ใหม่', 10, 4)`, [fresh, SHOP, SCHOOL]);
    expect(await zoneUpdate(fresh, "kind = 'ticket', table_count = 800")).toBeUndefined();
  });
});

describe("cancel_event", () => {
  it("is owner only", async () => {
    await asUser(db, STAFF, async () => {
      await expect(db.query(`select cancel_event($1)`, [BAR])).rejects.toMatchObject({ code: "42501" });
    });
    await expect(db.query(`select cancel_event($1)`, [BAR])).rejects.toMatchObject({ code: "42501" });
    await asUser(db, OWNER, async () => {
      await expect(db.query(`update events set cancelled_at = now() where id = $1`, [BAR])).rejects.toMatchObject({ code: "P0001" });
    });
  });

  it("cancels every open reservation, flags paid deposits for refund, notifies LINE and is idempotent", async () => {
    const paid = await reserve(C[5], BAR, TABLES, 2);
    const { rows: [payment] } = await db.query<{ id: string }>(`select * from begin_event_payment($1, $2)`, [C[5], paid.id]);
    await db.query(`select * from record_slip_submission($1, $2, 50000, 'REF-CANCEL-1', $3)`, [payment.id, C[5], `${SHOP}/${payment.id}/slip.jpg`]);
    await db.query(`select * from confirm_slip_review($1, $2, $3, 50000)`, [SHOP, payment.id, OWNER]);
    await expect(zoneUpdate(TABLES, "table_count = 1")).resolves.toMatchObject({ code: "P0018" });

    let cancelled: number | undefined;
    await asUser(db, OWNER, async () => {
      cancelled = (await db.query<{ n: number }>(`select cancel_event($1) as n`, [BAR])).rows[0].n;
    });
    expect(cancelled).toBe(2);
    const { rows: statuses } = await db.query<{ status: string }>(`select status from event_reservations where event_id = $1`, [BAR]);
    expect(statuses.every((r) => r.status === "cancelled")).toBe(true);
    expect((await db.query<{ status: string }>(`select status from payments where id = $1`, [payment.id])).rows[0].status).toBe("refund_pending");
    expect((await db.query(`select 1 from notifications_outbox where template = 'event_reservation_cancelled' and payload ->> 'reservationId' = $1`, [paid.id])).rows).toHaveLength(1);
    expect((await db.query<{ active: boolean; cancelled_at: string | null }>(`select active, cancelled_at from events where id = $1`, [BAR])).rows[0]).toMatchObject({ active: false, cancelled_at: expect.anything() });

    await asUser(db, OWNER, async () => {
      expect((await db.query<{ n: number }>(`select cancel_event($1) as n`, [BAR])).rows[0].n).toBe(0);
      await expect(db.query(`update events set active = true where id = $1`, [BAR])).rejects.toMatchObject({ code: "P0007" });
      await expect(db.query(`insert into event_zones (shop_id, event_id, name, table_count, max_party_size) values ($1, $2, 'x', 2, 2)`, [SHOP, BAR])).rejects.toMatchObject({ code: "P0007" });
    });
    await expect(reserve(C[0], BAR, TABLES, 2)).rejects.toMatchObject({ code: "P0006" });
  });
});

describe("shop_payment_metrics", () => {
  it("counts event reservation customers by event start", async () => {
    const start = new Date(Date.now() + 9 * 86_400_000).toISOString();
    const end = new Date(Date.now() + 11 * 86_400_000).toISOString();
    let count: number | undefined;
    await asUser(db, OWNER, async () => {
      count = Number((await db.query<{ customer_count: number }>(`select * from shop_payment_metrics($1, $2, $3)`, [SHOP, start, end])).rows[0].customer_count);
    });
    expect(count).toBe(4);
  });
});
