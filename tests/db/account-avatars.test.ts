import { describe, expect, it } from "vitest";
import { createDb } from "./harness";

describe("account avatars bucket", () => {
  it("is public, small and images only", async () => {
    const db = await createDb();
    const { rows } = await db.query(`select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'account-avatars'`);
    expect(rows[0]).toEqual({ public: true, file_size_limit: 1048576, allowed_mime_types: ["image/jpeg", "image/png", "image/webp"] });
  });
});
