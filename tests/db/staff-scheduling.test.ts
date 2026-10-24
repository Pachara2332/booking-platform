import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, BARBER, bangkokAt, createDb, SALON } from "./harness";

const OWNER = "aaaaaaaa-0000-4000-8000-000000000001";
const STAFF_USER = "aaaaaaaa-0000-4000-8000-000000000002";
const KITCHEN = "aaaaaaaa-0000-4000-8000-000000000003";

let db: PGlite;
let staffA: string;
let staffB: string;
let staffC: string;
let service: string;
let color: string;
let customer: string;
let barberStaff: string;
let barberService: string;
let barberCustomer: string;

async function code(sql: string, params: unknown[] = []) {
  try {
    await db.query(sql, params);
  } catch (e) {
    return (e as { code?: string }).code;
  }
  return "ok";
}

beforeAll(async () => {
  db = await createDb();
  const id = async (sql: string, params: unknown[] = []) => (await db.query<{ id: string }>(sql, params)).rows[0].id;
  staffA = await id(`select id from staff where shop_id = $1 and sort = 1`, [SALON]);
  staffB = await id(`select id from staff where shop_id = $1 and sort = 2`, [SALON]);
  staffC = await id(`select id from staff where shop_id = $1 and sort = 3`, [SALON]);
  service = await id(`select id from services where shop_id = $1 and sort = 1`, [SALON]);
  color = await id(`select id from services where shop_id = $1 and sort = 2`, [SALON]);
  barberStaff = await id(`select id from staff where shop_id = $1 and sort = 1`, [BARBER]);
  barberService = await id(`select id from services where shop_id = $1 and sort = 1`, [BARBER]);
  customer = (await db.query<{ id: string }>(`select upsert_customer($1, 'guest:schedule', 'ลูกค้า', null, 'v1') as id`, [SALON])).rows[0].id;
  barberCustomer = (await db.query<{ id: string }>(`select upsert_customer($1, 'guest:barber-schedule', 'ลูกค้า', null, 'v1') as id`, [BARBER])).rows[0].id;
  await db.exec(`
    insert into auth.users (id) values ('${OWNER}'), ('${STAFF_USER}'), ('${KITCHEN}');
    insert into shop_members (shop_id, user_id, role) values
      ('${SALON}', '${OWNER}', 'owner'),
      ('${SALON}', '${STAFF_USER}', 'staff'),
      ('${SALON}', '${KITCHEN}', 'kitchen');
  `);
});

describe("staff weekly hours", () => {
  it("lets an owner set intervals and uses shop hours for unconfigured staff", async () => {
    const day = bangkokAt(2, "12:00", [1]);
    const weekday = new Date(day).getUTCDay();
    await asUser(db, OWNER, async () => {
      await db.query(`select set_staff_weekly_hours($1, true, $2::jsonb)`, [staffA, JSON.stringify([{ weekday, opens: "11:00", closes: "17:00" }])]);
    });
    expect(await code(`select check_slot($1, $2, $3, $4)`, [SALON, staffA, day.replace("12:00", "10:00"), day.replace("12:00", "11:00")])).toBe("P0005");
    expect(await code(`select check_slot($1, $2, $3, $4)`, [SALON, staffA, day, day.replace("12:00", "13:00")])).toBe("ok");
    expect(await code(`select check_slot($1, $2, $3, $4)`, [SALON, staffB, day.replace("12:00", "10:00"), day.replace("12:00", "11:00")])).toBe("ok");
    const booking = (await db.query<{ id: string }>(`select * from create_booking($1, $2, $3, $4, $5)`, [SALON, customer, service, staffA, day])).rows[0];
    await asUser(db, OWNER, async () => {
      expect(await code(`select set_staff_weekly_hours($1, true, $2::jsonb)`, [staffA, JSON.stringify([{ weekday, opens: "13:00", closes: "17:00" }])])).toBe("P0005");
    });
    expect(await code(`select check_slot($1, $2, $3, $4)`, [SALON, staffA, day, day.replace("12:00", "13:00")])).toBe("ok");
    await db.query(`update bookings set status = 'cancelled' where id = $1`, [booking.id]);
    await asUser(db, KITCHEN, async () => {
      expect(await code(`select set_staff_weekly_hours($1, true, '[]'::jsonb)`, [staffA])).toBe("42501");
    });
  });

  it("rejects a missing schedule payload and enabled schedules with no days", async () => {
    await asUser(db, OWNER, async () => {
      expect(await code(`select set_staff_weekly_hours($1, true, null)`, [staffA])).toBe("P0001");
      expect(await code(`select set_staff_weekly_hours($1, true, '[]'::jsonb)`, [staffA])).toBe("P0001");
      await db.query(`select set_staff_weekly_hours($1, false, '[]'::jsonb)`, [staffA]);
    });
  });

  it("does not let a shop owner change another shop's staff schedule", async () => {
    await asUser(db, OWNER, async () => {
      expect(await code(`select set_staff_weekly_hours($1, false, '[]'::jsonb)`, [barberStaff])).toBe("42501");
    });
  });

  it("applies staff hours and service qualification to walk-in bookings", async () => {
    const day = bangkokAt(2, "12:00", [1]);
    const weekday = new Date(day).getUTCDay();
    const beforeShift = day.replace("12:00", "10:00");
    await asUser(db, OWNER, async () => {
      await db.query(`select set_staff_weekly_hours($1, true, $2::jsonb)`, [staffA, JSON.stringify([{ weekday, opens: "11:00", closes: "17:00" }])]);
    });
    await asUser(db, STAFF_USER, async () => {
      expect(await code(`select * from create_walkin_booking($1, $2, $3, $4, 'Walk-in')`, [SALON, staffA, service, beforeShift])).toBe("P0005");
      const booking = (await db.query<{ id: string }>(
        `select * from create_walkin_booking($1, $2, $3, $4, 'Walk-in')`,
        [SALON, staffA, service, day],
      )).rows[0];
      await db.query(`update bookings set status = 'cancelled' where id = $1`, [booking.id]);
    });
    await asUser(db, OWNER, async () => {
      await db.query(`select set_staff_weekly_hours($1, false, '[]'::jsonb)`, [staffA]);
    });
  });
});

describe("booking with any qualified staff", () => {
  it("assigns a staff member with an available interval", async () => {
    const day = bangkokAt(3, "12:00", [1]);
    const weekday = new Date(day).getUTCDay();
    await asUser(db, OWNER, async () => {
      await db.query(`select set_staff_weekly_hours($1, true, $2::jsonb)`, [staffA, JSON.stringify([{ weekday, opens: "10:00", closes: "11:00" }])]);
    });
    const result = (await db.query<{ staff_id: string; starts_at: Date }>(
      `select * from create_booking_any_staff($1, $2, $3, $4)`,
      [SALON, customer, service, day],
    )).rows[0];
    expect(result.staff_id).toBe(staffB);
    expect(new Date(result.starts_at).toISOString()).toBe(new Date(day).toISOString());
  });

  it("rejects when no qualified staff member can take the slot", async () => {
    const day = bangkokAt(4, "12:00", [2]);
    const weekday = new Date(day).getUTCDay();
    const closed = JSON.stringify([
      { weekday: 1, opens: "10:00", closes: "19:00" },
      { weekday: (weekday + 1) % 7, opens: "10:00", closes: "19:00" },
    ]);
    await asUser(db, OWNER, async () => {
      await db.query(`select set_staff_weekly_hours($1, true, $2::jsonb)`, [staffA, closed]);
      await db.query(`select set_staff_weekly_hours($1, true, $2::jsonb)`, [staffB, closed]);
      await db.query(`select set_staff_weekly_hours($1, true, $2::jsonb)`, [staffC, closed]);
    });
    expect(await code(`select check_slot($1, $2, $3, $4)`, [SALON, staffA, day, day.replace("12:00", "13:00")])).toBe("P0005");
    expect(await code(`select check_slot($1, $2, $3, $4)`, [SALON, staffB, day, day.replace("12:00", "13:00")])).toBe("P0005");
    expect(await code(`select check_slot($1, $2, $3, $4)`, [SALON, staffC, day, day.replace("12:00", "13:00")])).toBe("P0005");
    expect(await code(`select * from create_booking_any_staff($1, $2, $3, $4)`, [SALON, customer, service, day])).toBe("P0005");
  });
});

describe("shop rescheduling", () => {
  it("lets shop staff move a future booking while preserving payment values", async () => {
    await asUser(db, OWNER, async () => {
      await db.query(`select set_staff_weekly_hours($1, false, '[]'::jsonb)`, [staffA]);
      await db.query(`select set_staff_weekly_hours($1, false, '[]'::jsonb)`, [staffB]);
      await db.query(`select set_staff_weekly_hours($1, false, '[]'::jsonb)`, [staffC]);
    });
    await db.query(`update shops set deposits_enabled = true where id = $1`, [SALON]);
    const starts = bangkokAt(8, "10:00");
    const booking = (await db.query<{ id: string }>(`select * from create_booking($1, $2, $3, $4, $5)`, [SALON, customer, color, staffA, starts])).rows[0];
    await db.query(`select * from begin_payment($1, $2, null)`, [customer, booking.id]);
    await asUser(db, STAFF_USER, async () => {
      const moved = (await db.query<{ staff_id: string; starts_at: Date; deposit_satang: number; status: string }>(
        `select * from reschedule_booking_by_shop($1, $2, $3)`,
        [booking.id, staffB, bangkokAt(8, "14:00")],
      )).rows[0];
      expect(moved.staff_id).toBe(staffB);
      expect(new Date(moved.starts_at).toISOString()).toBe(new Date(bangkokAt(8, "14:00")).toISOString());
      expect(moved).toMatchObject({ deposit_satang: 20000, status: "pending_payment" });
    });
    const payment = (await db.query<{ expected_satang: number; status: string }>(`select expected_satang, status from payments where booking_id = $1`, [booking.id])).rows[0];
    expect(payment).toEqual({ expected_satang: 20000, status: "pending" });
    await asUser(db, KITCHEN, async () => {
      expect(await code(`select * from reschedule_booking_by_shop($1, $2, $3)`, [booking.id, staffA, bangkokAt(8, "15:00")])).toBe("42501");
    });
  });

  it("does not let a shop member reschedule another shop's booking", async () => {
    const starts = bangkokAt(12, "12:00");
    const booking = (await db.query<{ id: string }>(
      `select * from create_booking($1, $2, $3, $4, $5)`,
      [BARBER, barberCustomer, barberService, barberStaff, starts],
    )).rows[0];
    await asUser(db, OWNER, async () => {
      expect(await code(`select * from reschedule_booking_by_shop($1, $2, $3)`, [booking.id, staffA, bangkokAt(13, "14:00")])).toBe("42501");
    });
  });
});
