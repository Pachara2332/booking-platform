import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";

let db: PGlite;

beforeAll(async () => {
  db = await createDb(false);
  await db.exec(`
    create schema net;
    create table net.calls (url text, headers jsonb, timeout_milliseconds int);
    create function net.http_get(url text, params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000) returns bigint language plpgsql as $$
    begin
      insert into net.calls values (url, headers, timeout_milliseconds);
      return 1;
    end;
    $$;
  `);
});

const calls = async () => (await db.query<{ url: string; headers: Record<string, string> }>(`select url, headers from net.calls`)).rows;

describe("notification worker schedule", () => {
  it("is not callable by clients", async () => {
    const { rows } = await db.query<{ anon: boolean; authenticated: boolean }>(`select has_function_privilege('anon', 'public.invoke_notification_worker()', 'execute') as anon, has_function_privilege('authenticated', 'public.invoke_notification_worker()', 'execute') as authenticated`);
    expect(rows[0]).toEqual({ anon: false, authenticated: false });
  });

  it("does nothing until both Vault secrets exist, then calls the worker with the bearer secret", async () => {
    await db.query(`select invoke_notification_worker()`);
    await db.query(`select vault.create_secret('https://shop.example/api/cron/line-notifications', 'notification_worker_url')`);
    await db.query(`select invoke_notification_worker()`);
    expect(await calls()).toEqual([]);
    await db.query(`select vault.create_secret('s3cret', 'notification_worker_secret')`);
    await db.query(`select invoke_notification_worker()`);
    expect(await calls()).toEqual([{ url: "https://shop.example/api/cron/line-notifications", headers: { Authorization: "Bearer s3cret" } }]);
  });
});
