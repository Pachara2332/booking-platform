import { beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, bangkokAt, createDb } from "./harness";

const SHOP = "c1000000-0000-4000-8000-000000000001";
const OTHER_SHOP = "c1000000-0000-4000-8000-000000000002";
const OWNER = "c1000000-0000-4000-8000-000000000003";
const STAFF_USER = "c1000000-0000-4000-8000-000000000004";
const OTHER_OWNER = "c1000000-0000-4000-8000-000000000005";
const ADMIN = "c1000000-0000-4000-8000-000000000006";
type Ratio = { numerator: number; denominator: number; percent: number | null };
type Kpi = {
  no_show: Ratio;
  cancellation: Ratio;
  retention: { days: number; numerator: number; denominator: number; pending: number; percent: number | null }[];
  utilization: { staff_id: string; past: Ratio; future: Ratio }[];
  course: { sessions: number; value_satang: number };
};
let db: PGlite;
let staff: string;
let service: string;
let code = 0;

async function customer(line: string) {
  return (await db.query<{ id: string }>("insert into customers (shop_id, line_user_id) values ($1, $2) returning id", [SHOP, line])).rows[0].id;
}

async function booking(input: { at: string; status: string; customerId?: string; staffId?: string; holdExpiresAt?: string; cancelledAt?: string }) {
  code += 1;
  return (await db.query<{ id: string }>("insert into bookings (shop_id, customer_id, staff_id, service_id, starts_at, ends_at, status, price_satang, code, hold_expires_at, cancelled_at) values ($1, $2, $3, $4, $5, $5::timestamptz + interval '1 hour', $6::booking_status, 100000, $7, $8, $9) returning id", [SHOP, input.customerId ?? null, input.staffId ?? staff, service, input.at, input.status, `KPI${code}`, input.holdExpiresAt ?? null, input.cancelledAt ?? null])).rows[0].id;
}

async function kpi(from: string, to: string, user = OWNER) {
  let result: Kpi | undefined;
  await asUser(db, user, async () => {
    result = (await db.query<{ data: Kpi }>("select clinic_kpi($1, $2, $3) as data", [SHOP, from, to])).rows[0].data;
  });
  return result as Kpi;
}

beforeEach(async () => {
  db = await createDb(false);
  code = 0;
  await db.query("insert into auth.users (id) values ($1), ($2), ($3), ($4)", [OWNER, STAFF_USER, OTHER_OWNER, ADMIN]);
  await db.query("insert into shops (id, slug, type, name) values ($1, 'kpi-clinic', 'clinic', 'KPI Clinic'), ($2, 'other-clinic', 'clinic', 'Other Clinic')", [SHOP, OTHER_SHOP]);
  await db.query("insert into shop_members (shop_id, user_id, role) values ($1, $2, 'owner'), ($1, $3, 'staff'), ($4, $5, 'owner')", [SHOP, OWNER, STAFF_USER, OTHER_SHOP, OTHER_OWNER]);
  await db.query("insert into platform_admins (user_id) values ($1)", [ADMIN]);
  await db.query("insert into opening_hours (shop_id, weekday, opens, closes) select $1, d, '10:00', '12:00' from generate_series(0, 6) d", [SHOP]);
  staff = (await db.query<{ id: string }>("insert into staff (shop_id, name) values ($1, 'คุณแพรว') returning id", [SHOP])).rows[0].id;
  service = (await db.query<{ id: string }>("insert into services (shop_id, name, duration_min, price_satang) values ($1, 'ทรีตเมนต์', 60, 100000) returning id", [SHOP])).rows[0].id;
  await db.query("insert into staff_services (shop_id, staff_id, service_id) values ($1, $2, $3)", [SHOP, staff, service]);
});

describe("clinic_kpi", () => {
  it("allows only clinic owners and platform admins with a valid range", async () => {
    const from = "2026-03-09T17:00:00Z";
    const to = "2026-03-10T17:00:00Z";
    expect((await kpi(from, to)).course.sessions).toBe(0);
    expect((await kpi(from, to, ADMIN)).course.sessions).toBe(0);
    for (const user of [STAFF_USER, OTHER_OWNER]) {
      await expect(kpi(from, to, user)).rejects.toMatchObject({ code: "42501" });
    }
    await expect(kpi(to, from)).rejects.toMatchObject({ code: "22023" });
    await asUser(db, null, async () => {
      await expect(db.query("select clinic_kpi($1, $2, $3)", [SHOP, from, to])).rejects.toMatchObject({ code: "42501" });
    });
  });

  it("uses shop-local appointment dates and leaves empty rates null", async () => {
    const client = await customer("guest:timezone");
    await booking({ at: "2026-03-10T17:30:00Z", status: "completed", customerId: client });
    const day10 = await kpi("2026-03-09T17:00:00Z", "2026-03-10T17:00:00Z");
    const day11 = await kpi("2026-03-10T17:00:00Z", "2026-03-11T17:00:00Z");
    expect(day10.no_show).toEqual({ numerator: 0, denominator: 0, percent: null });
    expect(day10.cancellation).toEqual({ numerator: 0, denominator: 0, percent: null });
    expect(day11.no_show).toEqual({ numerator: 0, denominator: 1, percent: 0 });
    const recent = await customer("guest:recent");
    await booking({ at: bangkokAt(-5, "11:00"), status: "completed", customerId: recent });
    const pending = await kpi(bangkokAt(-6, "00:00"), bangkokAt(-4, "00:00"));
    expect(pending.retention.find((row) => row.days === 30)).toMatchObject({ numerator: 0, denominator: 0, pending: 1, percent: null });
  });

  it("excludes expired holds, counts only past no-shows, and follows merged customers", async () => {
    const keep = await customer("guest:keep");
    const source = await customer("guest:source");
    await booking({ at: "2026-03-01T04:00:00Z", status: "completed", customerId: source });
    await booking({ at: "2026-03-20T04:00:00Z", status: "completed", customerId: keep });
    await db.query("select merge_customer_records($1, $2, $3)", [SHOP, keep, source]);
    const cohort = await kpi("2026-02-28T17:00:00Z", "2026-03-10T17:00:00Z");
    expect(cohort.retention.find((row) => row.days === 30)).toMatchObject({ numerator: 1, denominator: 1, pending: 0, percent: 100 });

    const futureStart = bangkokAt(2, "11:00");
    await booking({ at: futureStart, status: "no_show", customerId: keep });
    const pendingStart = bangkokAt(-2, "11:00");
    await booking({ at: pendingStart, status: "no_show", customerId: keep });
    await booking({ at: bangkokAt(-1, "11:00"), status: "cancelled", customerId: keep, holdExpiresAt: bangkokAt(1, "11:00"), cancelledAt: bangkokAt(-1, "08:00") });
    await booking({ at: bangkokAt(1, "11:00"), status: "cancelled", customerId: keep, holdExpiresAt: bangkokAt(-1, "08:00"), cancelledAt: bangkokAt(-1, "09:00") });
    const current = await kpi(bangkokAt(-3, "00:00"), bangkokAt(3, "00:00"));
    expect(current.no_show).toEqual({ numerator: 1, denominator: 1, percent: 100 });
    expect(current.cancellation.numerator).toBe(1);
    expect(current.cancellation.denominator).toBe(3);
  });

  it("splits utilization around now, respects closures and weekly hours, and values remaining courses", async () => {
    const client = await customer("guest:course");
    await db.query("update staff set weekly_hours_enabled = true where id = $1", [staff]);
    await db.query("insert into staff_weekly_hours (shop_id, staff_id, weekday, opens, closes) select $1, $2, d, '10:00', '11:00' from generate_series(0, 6) d", [SHOP, staff]);
    await db.query("insert into shop_closures (shop_id, day) values ($1, '2026-03-11')", [SHOP]);
    await booking({ at: "2026-03-10T03:00:00Z", status: "completed", customerId: client });
    await booking({ at: "2026-03-12T03:00:00Z", status: "completed", customerId: client });
    const product = (await db.query<{ id: string }>("insert into prepaid_products (shop_id, kind, name, price_satang, service_id, sessions) values ($1, 'course', 'คอร์ส', 300001, $2, 3) returning id", [SHOP, service])).rows[0].id;
    await db.query("insert into prepaid_ledger (shop_id, customer_id, kind, entry, product_id, service_id, sessions, paid_satang, method, created_at) values ($1, $2, 'course', 'sale', $3, $4, 3, 300001, 'cash', '2026-03-09T00:00:00Z')", [SHOP, client, product, service]);
    await db.query("insert into prepaid_ledger (shop_id, customer_id, kind, entry, service_id, sessions, booking_id, created_at) values ($1, $2, 'course', 'use', $3, -1, null, '2026-03-10T00:00:00Z')", [SHOP, client, service]);
    const past = await kpi("2026-03-09T17:00:00Z", "2026-03-12T17:00:00Z");
    expect(past.utilization[0].past).toEqual({ numerator: 120, denominator: 120, percent: 100 });
    expect(past.course).toEqual({ sessions: 2, value_satang: 200001 });

    await booking({ at: bangkokAt(2, "10:00"), status: "confirmed", customerId: client });
    const future = await kpi(bangkokAt(2, "00:00"), bangkokAt(3, "00:00"));
    expect(future.utilization[0].future).toEqual({ numerator: 60, denominator: 60, percent: 100 });
  });

  it("subtracts staff time off and lists inactive staff only when they had bookings", async () => {
    await db.query("insert into staff_time_off (shop_id, staff_id, period) values ($1, $2, tstzrange('2026-03-10T03:30:00Z', '2026-03-10T04:00:00Z')), ($1, $2, tstzrange('2026-03-10T03:45:00Z', '2026-03-10T04:15:00Z'))", [SHOP, staff]);
    const client = await customer("guest:time-off");
    await booking({ at: "2026-03-10T03:00:00Z", status: "completed", customerId: client });
    await db.query("insert into staff (shop_id, name, active) values ($1, 'อดีตพนักงาน', false)", [SHOP]);
    const former = (await db.query<{ id: string }>("insert into staff (shop_id, name, active) values ($1, 'อดีตแพทย์', false) returning id", [SHOP])).rows[0].id;
    await booking({ at: "2026-03-10T04:00:00Z", status: "completed", customerId: client, staffId: former });
    const result = await kpi("2026-03-09T17:00:00Z", "2026-03-10T17:00:00Z");
    expect(result.utilization.map((row) => row.staff_id).sort()).toEqual([staff, former].sort());
    expect(result.utilization.find((row) => row.staff_id === staff)?.past).toEqual({ numerator: 60, denominator: 75, percent: 80 });
    expect(result.utilization.find((row) => row.staff_id === former)).toMatchObject({ past: { numerator: 60, denominator: 120, percent: 50 }, future: { numerator: 0, denominator: 0, percent: null } });
  });
});
