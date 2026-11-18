import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ updateUser: vi.fn(), upload: vi.fn(), remove: vi.fn(), image: {} as { file?: File; error?: string }, meta: {} as Record<string, unknown> }));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ user: { id: "u1", user_metadata: state.meta }, supabase: { auth: { updateUser: state.updateUser } } }) }));
vi.mock("@/lib/shop-image", () => ({ validateShopImage: async () => state.image }));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: () => ({ storage: { from: () => ({ upload: state.upload, remove: state.remove }) } }) }));

import { updateProfile } from "./actions";

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

describe("updateProfile", () => {
  beforeEach(() => {
    state.updateUser.mockReset().mockResolvedValue({ error: null });
    state.upload.mockReset().mockResolvedValue({ error: null });
    state.remove.mockReset().mockResolvedValue({ error: null });
    state.image = {};
    state.meta = {};
  });

  it("saves the display name and keeps the current avatar", async () => {
    state.meta = { avatar_path: "u1/old.png" };
    expect(await updateProfile({}, form({ displayName: "  พี่นิค " }))).toMatchObject({ ok: true });
    expect(state.updateUser).toHaveBeenCalledWith({ data: { display_name: "พี่นิค", avatar_path: "u1/old.png" } });
    expect(state.remove).not.toHaveBeenCalled();
  });

  it("uploads a new avatar into the user's folder and removes the old one", async () => {
    state.meta = { avatar_path: "u1/old.png" };
    state.image = { file: new File(["x"], "a.webp", { type: "image/webp" }) };
    await updateProfile({}, form({ displayName: "" }));
    const path = state.upload.mock.calls[0][0] as string;
    expect(path).toMatch(/^u1\/[0-9a-f-]{36}\.webp$/);
    expect(state.updateUser).toHaveBeenCalledWith({ data: { display_name: null, avatar_path: path } });
    expect(state.remove).toHaveBeenCalledWith(["u1/old.png"]);
  });

  it("removes the avatar on request and rejects bad input", async () => {
    state.meta = { avatar_path: "u1/old.png" };
    await updateProfile({}, form({ displayName: "x", removeAvatar: "on" }));
    expect(state.updateUser).toHaveBeenCalledWith({ data: { display_name: "x", avatar_path: null } });
    state.updateUser.mockReset();
    expect((await updateProfile({}, form({ displayName: "ก".repeat(61) }))).errors?.displayName).toBeTruthy();
    state.image = { error: "รูปโปรไฟล์ต้องมีขนาดไม่เกิน 1 MB" };
    expect((await updateProfile({}, form({ displayName: "x" }))).errors?.avatar).toBeTruthy();
    expect(state.updateUser).not.toHaveBeenCalled();
  });
});
