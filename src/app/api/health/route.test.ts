import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ dbError: null as unknown, stuck: 0 }));

vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: () => ({
    from: (table: string) => {
      const q = {
        select: () => q,
        eq: () => q,
        lt: async () => ({ count: state.stuck, error: null }),
        limit: async () => ({ error: table === "shops" ? state.dbError : null }),
      };
      return q;
    },
  }),
}));

import { GET } from "./route";

describe("health check", () => {
  beforeEach(() => {
    state.dbError = null;
    state.stuck = 0;
  });

  it("is healthy when the database answers and no notification is stuck", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, database: true, worker: true });
  });

  it("returns 503 when the database fails or the worker falls behind", async () => {
    state.stuck = 3;
    expect((await GET()).status).toBe(503);
    state.stuck = 0;
    state.dbError = { message: "down" };
    expect(await (await GET()).json()).toEqual({ ok: false, database: false, worker: true });
  });
});
