import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createDb, SALON } from "./harness";

const ADMIN = "dddddddd-0000-4000-8000-000000000001";
const OWNER = "dddddddd-0000-4000-8000-000000000002";
let db: PGlite;

async function sqlError(sql: string, params: unknown[] = []) {
  try {
    await db.query(sql, params);
  } catch (e) {
    return e as { code?: string; message: string };
  }
  throw new Error("expected query to fail: " + sql);
}

async function shop() {
  return (await db.query<{ slug: string; active: boolean }>(`select slug, active from shops where id = $1`, [SALON])).rows[0];
}

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ('${ADMIN}'), ('${OWNER}');
    insert into platform_admins (user_id) values ('${ADMIN}');
    insert into shop_members (shop_id, user_id, role) values ('${SALON}', '${OWNER}', 'owner');
  `);
});

beforeEach(async () => {
  await db.query(`update shops set slug = 'mali-hair', active = true where id = $1`, [SALON]);
});

describe("admin_update_shop", () => {
  it("changes slug and active status with an audit entry", async () => {
    await db.query(`select admin_update_shop($1, $2, $3, $4)`, [SALON, ADMIN, "mali-studio", false]);
    expect(await shop()).toEqual({ slug: "mali-studio", active: false });
    const audit = await db.query<{ data: unknown }>(
      `select data from audit_log where entity = 'shop_identity' and entity_id = $1 and actor = $2 order by id desc limit 1`, [SALON, ADMIN],
    );
    expect(audit.rows[0].data).toEqual({ slug: { from: "mali-hair", to: "mali-studio" }, active: { from: true, to: false } });
  });

  it("keeps old slugs as redirects, follows chains and frees a slug that is taken back", async () => {
    await db.query(`delete from shop_slug_redirects`);
    await db.query(`select admin_update_shop($1, $2, $3, $4)`, [SALON, ADMIN, "mali-studio", true]);
    await db.query(`select admin_update_shop($1, $2, $3, $4)`, [SALON, ADMIN, "mali-salon", true]);
    const rows = async () => (await db.query<{ slug: string; shop_id: string }>(`select slug, shop_id from shop_slug_redirects order by slug`)).rows;
    expect(await rows()).toEqual([{ slug: "mali-hair", shop_id: SALON }, { slug: "mali-studio", shop_id: SALON }]);
    await db.query(`select admin_update_shop($1, $2, $3, $4)`, [SALON, ADMIN, "mali-hair", false]);
    expect(await rows()).toEqual([{ slug: "mali-salon", shop_id: SALON }, { slug: "mali-studio", shop_id: SALON }]);
    await db.query(`select admin_update_shop($1, $2, $3, $4)`, [SALON, ADMIN, "mali-hair", true]);
    expect((await rows()).length).toBe(2);
    await db.query(`delete from shop_slug_redirects`);
  });

  it("hides redirects from signed-in users", async () => {
    await db.query(`insert into shop_slug_redirects (slug, shop_id) values ('old-mali', $1)`, [SALON]);
    await asUser(db, OWNER, async () => {
      expect((await db.query(`select slug from shop_slug_redirects`)).rows).toEqual([]);
    });
    await db.query(`delete from shop_slug_redirects`);
  });

  it("rejects taken and malformed slugs", async () => {
    expect((await sqlError(`select admin_update_shop($1, $2, $3, $4)`, [SALON, ADMIN, "soi7-barber", true])).code).toBe("23505");
    for (const slug of ["Mali", "-mali", "ma", "mali_hair", "mali-"]) {
      expect((await sqlError(`select admin_update_shop($1, $2, $3, $4)`, [SALON, ADMIN, slug, true])).code).toBe("23514");
    }
    expect(await shop()).toEqual({ slug: "mali-hair", active: true });
  });

  it("rejects non-admin actors and unknown shops", async () => {
    expect((await sqlError(`select admin_update_shop($1, $2, $3, $4)`, [SALON, OWNER, "mali-studio", true])).code).toBe("42501");
    expect((await sqlError(`select admin_update_shop($1, $2, $3, $4)`, ["dddddddd-0000-4000-8000-0000000000ff", ADMIN, "mali-studio", true])).code).toBe("P0002");
    expect(await shop()).toEqual({ slug: "mali-hair", active: true });
  });

  it("lets a signed-in platform admin pass guard_member_updates for slug, type and active", async () => {
    await asUser(db, ADMIN, async () => {
      await db.query(`update shops set active = false, slug = 'mali-admin' where id = $1`, [SALON]);
    });
    expect(await shop()).toEqual({ slug: "mali-admin", active: false });
    await asUser(db, OWNER, async () => {
      expect((await sqlError(`update shops set active = true where id = $1`, [SALON])).code).toBe("42501");
    });
  });

  it("is not callable by signed-in users and owners still cannot change slug directly", async () => {
    await asUser(db, ADMIN, async () => {
      expect((await sqlError(`select admin_update_shop($1, $2, $3, $4)`, [SALON, ADMIN, "mali-studio", true])).code).toBe("42501");
    });
    await asUser(db, OWNER, async () => {
      expect((await sqlError(`update shops set slug = 'mali-studio' where id = $1`, [SALON])).code).toBe("42501");
    });
    expect(await shop()).toEqual({ slug: "mali-hair", active: true });
  });
});
