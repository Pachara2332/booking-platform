import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ rpc: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "203.0.113.10" }) }));
vi.mock("@/lib/env", () => ({ serverEnv: () => ({ CUSTOMER_SESSION_SECRET: "test-secret" }) }));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: () => ({ rpc: state.rpc }) }));

import { allow } from "./rate-limit";

describe("rate limit", () => {
  beforeEach(() => state.rpc.mockReset());

  it("denies an operation when the rate limit check fails", async () => {
    state.rpc.mockResolvedValue({ data: null, error: { message: "database unavailable" } });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(allow("book", "customer-1")).resolves.toBe(false);

    expect(state.rpc).toHaveBeenCalledWith("hit_rate_limit", {
      p_key: "book:customer-1",
      p_window_sec: 600,
      p_max: 10,
    });
    log.mockRestore();
  });

  it("checks the phone-specific OTP rate limit bucket", async () => {
    state.rpc.mockResolvedValue({ data: true, error: null });
    await expect(allow("phone-otp-send-phone", "hashed-phone")).resolves.toBe(true);
    expect(state.rpc).toHaveBeenCalledWith("hit_rate_limit", {
      p_key: "phone-otp-send-phone:hashed-phone",
      p_window_sec: 900,
      p_max: 3,
    });
  });
});
