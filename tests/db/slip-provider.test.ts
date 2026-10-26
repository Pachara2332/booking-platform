import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";

let db: PGlite;

beforeAll(async () => {
  db = await createDb();
});

describe("retired external slip-provider settings", () => {
  it("removes API key functions and shop credential columns", async () => {
    const functions = await db.query<{ settings: string | null; configure: string | null }>(`
      select to_regprocedure('public.slip_provider_settings(uuid)')::text as settings,
             to_regprocedure('public.configure_slip_provider(uuid,text,text)')::text as configure
    `);
    const columns = await db.query<{ column_name: string }>(`
      select column_name from information_schema.columns
      where table_schema = 'public' and table_name = 'shops' and column_name in ('slip_bank_number', 'slip_token_secret_id')
    `);

    expect(functions.rows[0]).toEqual({ settings: null, configure: null });
    expect(columns.rows).toEqual([]);
  });

  it("removes stored provider credentials from Vault", async () => {
    const secrets = await db.query<{ id: string }>(`select id from vault.secrets where name like 'slip-provider-%'`);
    expect(secrets.rows).toEqual([]);
  });
});
