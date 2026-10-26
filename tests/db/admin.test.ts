import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createDb, SALON } from "./harness";

const ADMIN = "bbbbbbbb-0000-4000-8000-000000000001";
const OWNER = "bbbbbbbb-0000-4000-8000-000000000002";
const OTHER = "bbbbbbbb-0000-4000-8000-000000000003";

let db: PGlite;

async function sqlError(sql: string, params: unknown[] = []) {
  try {
    await db.query(sql, params);
  } catch (e) {
    return e as { code?: string; message: string };
  }
  throw new Error("expected query to fail: " + sql);
}

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id, email) values
      ('${ADMIN}', 'admin@example.com'), ('${OWNER}', 'Owner@Example.com'), ('${OTHER}', 'other@example.com');
    insert into platform_admins (user_id) values ('${ADMIN}');
    insert into shop_members (shop_id, user_id, role) values ('${SALON}', '${OTHER}', 'owner');
  `);
});

describe("admin functions", () => {
  it("finds users by email case-insensitively", async () => {
    const r = await db.query<{ id: string }>(`select find_user_id_by_email('owner@example.com') as id`);
    expect(r.rows[0].id).toBe(OWNER);
  });

  it("creates a shop with defaults and an owner in one call", async () => {
    const r = await db.query<{ id: string; type: string }>(`select * from admin_create_shop('new-food', 'food', 'ร้านใหม่', $1, $2)`, [OWNER, ADMIN]);
    const id = r.rows[0].id;
    expect((await db.query(`select * from opening_hours where shop_id = $1`, [id])).rows).toHaveLength(7);
    expect((await db.query(`select * from pickup_settings where shop_id = $1`, [id])).rows).toHaveLength(1);
    expect((await db.query(`select role from shop_members where shop_id = $1 and user_id = $2`, [id, OWNER])).rows).toEqual([{ role: "owner" }]);
    expect((await db.query(`select * from audit_log where shop_id = $1`, [id])).rows).toHaveLength(1);
  });

  it("does not prefill opening hours for a new salon", async () => {
    const r = await db.query<{ id: string }>(`select * from admin_create_shop('new-salon', 'salon', 'ร้านใหม่', $1, $2)`, [OWNER, ADMIN]);
    expect((await db.query(`select * from opening_hours where shop_id = $1`, [r.rows[0].id])).rows).toHaveLength(0);
  });

  it("rolls back everything when the slug is taken", async () => {
    const err = await sqlError(`select * from admin_create_shop('mali-hair', 'salon', 'ซ้ำ', $1, $2)`, [OWNER, ADMIN]);
    expect(err.code).toBe("23505");
  });

  it("only service role can call admin functions", async () => {
    await asUser(db, ADMIN, async () => {
      expect((await sqlError(`select * from admin_create_shop('x-shop', 'salon', 'x', $1, $2)`, [OWNER, ADMIN])).code).toBe("42501");
      expect((await sqlError(`select find_user_id_by_email('owner@example.com')`)).code).toBe("42501");
    });
  });

  it("reports platform admin status for the caller only", async () => {
    await asUser(db, ADMIN, async () => {
      expect((await db.query<{ v: boolean }>(`select is_platform_admin() as v`)).rows[0].v).toBe(true);
    });
    await asUser(db, OWNER, async () => {
      expect((await db.query<{ v: boolean }>(`select is_platform_admin() as v`)).rows[0].v).toBe(false);
    });
  });
});

describe("set_service_staff", () => {
  it("lets an owner replace staff for a service in their shop", async () => {
    const service = (await db.query<{ id: string }>(`select id from services where shop_id = $1 and sort = 1`, [SALON])).rows[0].id;
    const staff = (await db.query<{ id: string }>(`select id from staff where shop_id = $1 order by sort limit 2`, [SALON])).rows.map((r) => r.id);
    await asUser(db, OTHER, async () => {
      await db.query(`select set_service_staff($1, $2::uuid[])`, [service, staff]);
    });
    const rows = await db.query(`select staff_id from staff_services where service_id = $1`, [service]);
    expect(rows.rows).toHaveLength(2);
  });

  it("blocks owners of other shops and foreign staff", async () => {
    const service = (await db.query<{ id: string }>(`select id from services where shop_id = $1 and sort = 1`, [SALON])).rows[0].id;
    await asUser(db, OWNER, async () => {
      expect((await sqlError(`select set_service_staff($1, '{}'::uuid[])`, [service])).code).toBe("42501");
    });
    const foreign = (await db.query<{ id: string }>(`select id from staff where shop_id <> $1 limit 1`, [SALON])).rows[0].id;
    await asUser(db, OTHER, async () => {
      expect((await sqlError(`select set_service_staff($1, $2::uuid[])`, [service, [foreign]])).code).toBe("23503");
    });
  });
});

describe("set_opening_hours", () => {
  it("replaces the week atomically and rejects bad rows", async () => {
    await asUser(db, OTHER, async () => {
      await db.query(`select set_opening_hours($1, $2::jsonb)`, [SALON, JSON.stringify([{ weekday: 1, opens: "09:00", closes: "18:00" }])]);
      const err = await sqlError(`select set_opening_hours($1, $2::jsonb)`, [SALON, JSON.stringify([{ weekday: 2, opens: "18:00", closes: "09:00" }])]);
      expect(err.code).toBe("P0001");
    });
    const rows = await db.query(`select weekday from opening_hours where shop_id = $1`, [SALON]);
    expect(rows.rows).toEqual([{ weekday: 1 }]);
    await asUser(db, OWNER, async () => {
      expect((await sqlError(`select set_opening_hours($1, '[]'::jsonb)`, [SALON])).code).toBe("42501");
    });
  });
});
