import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: vi.fn() }));

import { supabaseAdmin } from "@/lib/supabase/admin";
import { cleanupBookingReferencePhotos } from "./reference-photo-retention";

const photo = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  object_path: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/cccccccc-cccc-4ccc-8ccc-cccccccccccc/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg",
};

describe("booking reference photo cleanup", () => {
  const remove = vi.fn();
  const deleteIn = vi.fn();
  const db = {
    rpc: vi.fn(),
    storage: { from: vi.fn(() => ({ remove })) },
    from: vi.fn(() => ({ delete: vi.fn(() => ({ in: deleteIn })) })),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(supabaseAdmin).mockReturnValue(db as never);
    db.rpc.mockResolvedValue({ data: [photo], error: null });
    remove.mockResolvedValue({ error: null });
    deleteIn.mockResolvedValue({ error: null });
  });

  it("removes storage objects before deleting their metadata", async () => {
    await expect(cleanupBookingReferencePhotos()).resolves.toBe(1);
    expect(remove).toHaveBeenCalledWith([photo.object_path]);
    expect(deleteIn).toHaveBeenCalledWith("id", [photo.id]);
  });

  it("keeps metadata when deleting the storage object fails", async () => {
    remove.mockResolvedValue({ error: new Error("storage unavailable") });
    await expect(cleanupBookingReferencePhotos()).rejects.toThrow("Unable to remove expired booking reference photo files");
    expect(deleteIn).not.toHaveBeenCalled();
  });

  it("ignores the not-yet-installed cleanup RPC before the migration is applied", async () => {
    db.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202" } });
    await expect(cleanupBookingReferencePhotos()).resolves.toBe(0);
  });
});
