import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createDb, SALON } from "./harness";

const ADMIN = "cccccccc-0000-4000-8000-000000000001";
const OWNER = "cccccccc-0000-4000-8000-000000000002";
let db: PGlite;

async function sqlError(sql: string, params: unknown[] = []) {
  try {
    await db.query(sql, params);
  } catch (e) {
    return e as { code?: string; message: string };
  }
  throw new Error("expected query to fail: " + sql);
}

async function theme() {
  return (await db.query<{ theme: Record<string, unknown> }>(`select theme from shops where id = $1`, [SALON])).rows[0].theme;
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
  await db.query(`update shops set theme = '{}' where id = $1`, [SALON]);
});

describe("shop theme", () => {
  it("lets a platform admin set and clear the brand color with an audit entry", async () => {
    await db.query(`select admin_set_shop_theme($1, $2, $3)`, [SALON, ADMIN, "#0f766e"]);
    expect(await theme()).toEqual({ brand: "#0f766e" });
    const audit = await db.query<{ data: { theme: unknown } }>(
      `select data from audit_log where entity = 'shop_theme' and entity_id = $1 and actor = $2 order by id desc limit 1`, [SALON, ADMIN],
    );
    expect(audit.rows[0].data).toEqual({ theme: { brand: "#0f766e" } });
    await db.query(`select admin_set_shop_theme($1, $2, null)`, [SALON, ADMIN]);
    expect(await theme()).toEqual({});
  });

  it("rejects invalid colors and unknown keys", async () => {
    for (const color of ["#0F766E", "0f766e", "#fff", "#0f766g", "red", "#0f766e;"]) {
      expect((await sqlError(`select admin_set_shop_theme($1, $2, $3)`, [SALON, ADMIN, color])).code).toBe("23514");
    }
    expect((await sqlError(`update shops set theme = '{"accent":"#000000"}' where id = $1`, [SALON])).code).toBe("23514");
    expect((await sqlError(`update shops set theme = '"#000000"' where id = $1`, [SALON])).code).toBe("23514");
    expect(await theme()).toEqual({});
  });

  it("rejects non-admin actors and unknown shops", async () => {
    expect((await sqlError(`select admin_set_shop_theme($1, $2, $3)`, [SALON, OWNER, "#0f766e"])).code).toBe("42501");
    expect((await sqlError(`select admin_set_shop_theme($1, $2, $3)`, ["cccccccc-0000-4000-8000-0000000000ff", ADMIN, "#0f766e"])).code).toBe("P0002");
    expect(await theme()).toEqual({});
  });

  it("is not callable by signed-in users", async () => {
    await asUser(db, ADMIN, async () => {
      expect((await sqlError(`select admin_set_shop_theme($1, $2, $3)`, [SALON, ADMIN, "#0f766e"])).code).toBe("42501");
    });
  });

  it("blocks shop owners from changing theme through RLS while other edits still work", async () => {
    await asUser(db, OWNER, async () => {
      expect((await sqlError(`update shops set theme = '{"brand":"#0f766e"}' where id = $1`, [SALON])).code).toBe("42501");
      await db.query(`update shops set phone = '+66 81 000 0000' where id = $1`, [SALON]);
    });
    expect(await theme()).toEqual({});
    expect((await db.query<{ phone: string }>(`select phone from shops where id = $1`, [SALON])).rows[0].phone).toBe("+66 81 000 0000");
    await db.query(`update shops set phone = null where id = $1`, [SALON]);
  });

  it("blocks direct theme updates from a signed-in platform admin too", async () => {
    await asUser(db, ADMIN, async () => {
      expect((await sqlError(`update shops set theme = '{"brand":"#123456"}' where id = $1`, [SALON])).code).toBe("42501");
    });
    expect(await theme()).toEqual({});
  });
});
