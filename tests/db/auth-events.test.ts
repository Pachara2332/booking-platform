import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createDb, SALON } from "./harness";

const ADMIN = "eeeeeeee-0000-4000-8000-000000000001";
const OWNER = "eeeeeeee-0000-4000-8000-000000000002";
let db: PGlite;

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ('${ADMIN}'), ('${OWNER}');
    insert into platform_admins (user_id) values ('${ADMIN}');
    insert into shop_members (shop_id, user_id, role) values ('${SALON}', '${OWNER}', 'owner');
    insert into auth_events (event, email_hash, email_masked, error_code) values ('code_failed', 'h1', 'ow***@example.com', 'over_email_send_rate_limit');
  `);
});

describe("auth_events", () => {
  it("is readable by platform admins only", async () => {
    await asUser(db, ADMIN, async () => {
      expect((await db.query(`select * from auth_events`)).rows).toHaveLength(1);
    });
    await asUser(db, OWNER, async () => {
      expect((await db.query(`select * from auth_events`)).rows).toHaveLength(0);
    });
    await asUser(db, null, async () => {
      expect((await db.query(`select * from auth_events`)).rows).toHaveLength(0);
    });
  });

  it("cannot be written by signed-in users", async () => {
    await asUser(db, ADMIN, async () => {
      await expect(db.query(`insert into auth_events (event, email_hash, email_masked) values ('logout', 'x', 'x')`)).rejects.toMatchObject({ code: "42501" });
    });
  });

  it("only accepts known events", async () => {
    await expect(db.query(`insert into auth_events (event, email_hash, email_masked) values ('hacked', 'x', 'x')`)).rejects.toMatchObject({ code: "23514" });
  });

  it("cannot be purged by signed-in users", async () => {
    await asUser(db, ADMIN, async () => {
      await expect(db.query(`select purge_auth_events()`)).rejects.toMatchObject({ code: "42501" });
    });
  });

  it("purges events older than one year in batches and keeps recent ones", async () => {
    await db.exec(`
      insert into auth_events (created_at, event, email_hash, email_masked)
      select now() - interval '1 year' - interval '1 day' - make_interval(secs => n), 'login_success', 'old', 'ol***@example.com' from generate_series(1, 5001) n;
      insert into auth_events (created_at, event, email_hash, email_masked) values (now() - interval '1 year' + interval '1 day', 'login_success', 'recent', 're***@example.com');
    `);
    const first = await db.query<{ purge_auth_events: number }>(`select purge_auth_events()`);
    expect(first.rows[0].purge_auth_events).toBe(5000);
    const second = await db.query<{ purge_auth_events: number }>(`select purge_auth_events()`);
    expect(second.rows[0].purge_auth_events).toBe(1);
    expect((await db.query(`select id from auth_events where email_hash = 'old'`)).rows).toHaveLength(0);
    expect((await db.query(`select id from auth_events where email_hash in ('recent', 'h1')`)).rows).toHaveLength(2);
  });
});
