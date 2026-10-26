import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: vi.fn() }));

import { supabaseAdmin } from "@/lib/supabase/admin";
import { cleanupExpiredSlips } from "./slip-retention";

const slip = {
  payment_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  shop_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  slip_path: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/1782300000000.jpg",
};

describe("expired slip cleanup", () => {
  const remove = vi.fn();
  const db = { rpc: vi.fn(), storage: { from: vi.fn(() => ({ remove })) } };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(supabaseAdmin).mockReturnValue(db as never);
    db.rpc.mockResolvedValueOnce({ data: [slip], error: null }).mockResolvedValue({ data: true, error: null });
    remove.mockResolvedValue({ error: null });
  });

  it("deletes the private image before clearing its metadata", async () => {
    await expect(cleanupExpiredSlips()).resolves.toBe(1);
    expect(remove).toHaveBeenCalledWith([slip.slip_path]);
    expect(db.rpc).toHaveBeenNthCalledWith(2, "clear_expired_payment_slip", { p_payment: slip.payment_id, p_slip_path: slip.slip_path });
  });

  it("ignores malformed object paths", async () => {
    db.rpc.mockReset().mockResolvedValue({ data: [{ ...slip, slip_path: "other-shop/private.jpg" }], error: null });
    await expect(cleanupExpiredSlips()).resolves.toBe(0);
    expect(remove).not.toHaveBeenCalled();
  });

  it("retains metadata when storage deletion fails", async () => {
    remove.mockResolvedValue({ error: new Error("storage unavailable") });
    await expect(cleanupExpiredSlips()).rejects.toThrow("Unable to remove expired payment slip files");
    expect(db.rpc).toHaveBeenCalledTimes(1);
  });

  it("ignores the not-yet-installed cleanup RPC before migration is applied", async () => {
    db.rpc.mockReset().mockResolvedValue({ data: null, error: { code: "PGRST202" } });
    await expect(cleanupExpiredSlips()).resolves.toBe(0);
  });
});
