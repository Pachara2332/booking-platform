import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createDb, SALON } from "./harness";

const SHOP = "4d4d4d4d-4d4d-4d4d-8d4d-4d4d4d4d4d4d";
const OWNER = "abababab-0000-4000-8000-0000000008a1";
const STAFF = "abababab-0000-4000-8000-0000000008a2";
const ADMIN = "abababab-0000-4000-8000-0000000008a3";
const EVENT = "eeeeeeee-0000-4000-8000-0000000008a1";
const ZONE = "aaaaaaaa-0000-4000-8000-0000000008a1";
const CUSTOMER = "cccccccc-0000-4000-8000-0000000008a1";
let db: PGlite;

const audit = async () => (await db.query<{ actor: string | null; action: string; data: { eventId: string; source: string; changes: Record<string, unknown[]> } }>(`select actor, action, data from audit_log where shop_id = $1 and entity = 'event_reservation' order by id`, [SHOP])).rows;

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ('${OWNER}'), ('${STAFF}'), ('${ADMIN}');
    insert into platform_admins (user_id) values ('${ADMIN}');
    insert into shops (id, slug, type, name) values ('${SHOP}', 'audit-fest', 'event', 'Audit Fest');
    insert into shop_members (shop_id, user_id, role) values ('${SHOP}', '${OWNER}', 'owner'), ('${SHOP}', '${STAFF}', 'staff');
    insert into customers (id, shop_id, line_user_id) values ('${CUSTOMER}', '${SHOP}', 'U${"c".repeat(32)}');
    insert into events (id, shop_id, title, starts_at) values ('${EVENT}', '${SHOP}', 'งานประวัติ', now() + interval '3 days');
    insert into event_zones (id, shop_id, event_id, name, table_count, max_party_size) values ('${ZONE}', '${SHOP}', '${EVENT}', 'สวน', 5, 6);
  `);
});

describe("reservation audit trail", () => {
  it("records who changed table, status and check-in, and skips customer bookings", async () => {
    const { rows: [r] } = await db.query<{ id: string }>(`select id from create_event_reservation($1, $2, $3, $4, 3)`, [SHOP, CUSTOMER, EVENT, ZONE]);
    expect(await audit()).toEqual([]);
    await asUser(db, STAFF, async () => {
      await db.query(`update event_reservations set table_label = 'A1' where id = $1`, [r.id]);
      await db.query(`select check_in_event_reservation($1, 2)`, [r.id]);
    });
    await asUser(db, OWNER, async () => {
      await db.query(`update event_reservations set status = 'cancelled' where id = $1`, [r.id]);
    });
    const rows = await audit();
    expect(rows.map((a) => [a.actor, Object.keys(a.data.changes).sort()])).toEqual([
      [STAFF, ["table_label"]],
      [STAFF, ["arrived_count", "status"]],
      [OWNER, ["arrived_count", "status"]],
    ]);
    expect(rows[0].data).toMatchObject({ eventId: EVENT, source: "authenticated", changes: { table_label: [null, "A1"] } });
    expect(rows[2].data.changes.status).toEqual(["arrived", "cancelled"]);
  });

  it("records walk-ins with the staff member and lets only owners read the log", async () => {
    await asUser(db, STAFF, async () => {
      await db.query(`select create_event_walk_in($1, $2, $3, 2, 'ต้น', null)`, [SHOP, EVENT, ZONE]);
      expect((await db.query(`select id from audit_log where shop_id = $1`, [SHOP])).rows).toEqual([]);
    });
    expect((await audit()).at(-1)).toMatchObject({ actor: STAFF, action: "walk_in" });
    await asUser(db, OWNER, async () => {
      expect((await db.query(`select id from audit_log where shop_id = $1`, [SHOP])).rows.length).toBeGreaterThan(0);
    });
  });
});

describe("shop billing", () => {
  it("lets a platform admin set the plan with an audit entry and blocks owners", async () => {
    await db.query(`select admin_set_shop_billing($1, $2, 'monthly_plus_booking', 49900, 500)`, [SALON, ADMIN]);
    expect((await db.query(`select billing_plan, monthly_fee_satang, booking_fee_satang from shops where id = $1`, [SALON])).rows[0]).toEqual({ billing_plan: "monthly_plus_booking", monthly_fee_satang: 49900, booking_fee_satang: 500 });
    await expect(db.query(`select admin_set_shop_billing($1, $2, 'monthly', 1, 0)`, [SALON, OWNER])).rejects.toMatchObject({ code: "42501" });
    await expect(db.query(`select admin_set_shop_billing($1, $2, 'free', 0, 0)`, [SALON, ADMIN])).rejects.toMatchObject({ code: "23514" });
    await asUser(db, ADMIN, async () => {
      await expect(db.query(`update shops set monthly_fee_satang = 0 where id = $1`, [SALON])).rejects.toMatchObject({ code: "42501" });
    });
  });

  it("counts non-cancelled bookings, orders and reservations per shop for a period", async () => {
    const { rows } = await db.query<{ shop_id: string; reservations: number }>(`select shop_id, reservations::int from admin_shop_usage(now() - interval '1 day', now() + interval '1 day') where shop_id = $1`, [SHOP]);
    expect(rows[0].reservations).toBe(1);
  });
});
