import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createDb, SALON } from "./harness";

let db: PGlite;

beforeAll(async () => {
  db = await createDb();
});

describe("shop slip provider settings", () => {
  it("stores and rotates each shop's API key in Vault", async () => {
    await db.query(`select configure_slip_provider($1, $2, $3)`, [SALON, "1234567890", "initial-test-provider-key"]);
    const first = await db.query<{ slip_provider_settings: { token: string; bankNumber: string } }>(`select slip_provider_settings($1)`, [SALON]);
    expect(first.rows[0].slip_provider_settings).toEqual({ token: "initial-test-provider-key", bankNumber: "1234567890" });
    await db.query(`select configure_slip_provider($1, $2, $3)`, [SALON, "9999999999", "replacement-test-provider-key"]);
    const second = await db.query<{ slip_provider_settings: { token: string; bankNumber: string } }>(`select slip_provider_settings($1)`, [SALON]);
    expect(second.rows[0].slip_provider_settings).toEqual({ token: "replacement-test-provider-key", bankNumber: "9999999999" });
    await expect(db.query(`select configure_slip_provider($1, $2, null)`, [SALON, "123"])).rejects.toMatchObject({ code: "22023" });
  });

  it("denies anonymous access to API keys", async () => {
    await asUser(db, null, async () => {
      await expect(db.query(`select slip_provider_settings($1)`, [SALON])).rejects.toMatchObject({ code: "42501" });
      await expect(db.query(`select configure_slip_provider($1, $2, $3)`, [SALON, "1234567890", "unsafe-test-provider-key"])).rejects.toMatchObject({ code: "42501" });
    });
  });
});
