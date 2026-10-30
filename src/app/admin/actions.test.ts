import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";

const state = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  provisionAccount: vi.fn(),
  revalidatePath: vi.fn(),
  rpc: vi.fn(),
  from: vi.fn(),
  update: vi.fn(),
  upload: vi.fn(),
  remove: vi.fn(),
  storageFrom: vi.fn(),
  deleteUser: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: state.revalidatePath }));
vi.mock("@/lib/auth", () => ({ requireAdmin: state.requireAdmin }));
vi.mock("@/lib/accounts", () => ({ provisionAccount: state.provisionAccount }));
vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: () => ({
    from: state.from,
    rpc: state.rpc,
    storage: { from: state.storageFrom },
    auth: { admin: { deleteUser: state.deleteUser } },
  }),
}));

import { createShop } from "./actions";

function form(logo?: File, banner?: File) {
  const data = new FormData();
  data.set("slug", "mali-hair");
  data.set("type", "salon");
  data.set("name", "Mali Hair");
  data.set("ownerEmail", "owner@example.com");
  if (logo) data.set("logo", logo);
  if (banner) data.set("banner", banner);
  return data;
}

async function imageFile(format: "jpeg" | "webp", name: string) {
  const image = sharp({ create: { width: 1, height: 1, channels: 3, background: "white" } });
  const bytes = format === "jpeg" ? await image.jpeg().toBuffer() : await image.webp().toBuffer();
  return new File([bytes], name, { type: `image/${format}` });
}

describe("createShop branding uploads", () => {
  beforeEach(() => {
    state.requireAdmin.mockReset().mockResolvedValue({ user: { id: "admin-1" } });
    state.provisionAccount.mockReset().mockResolvedValue({ userId: "owner-1", password: "temporary" });
    state.revalidatePath.mockReset();
    state.rpc.mockReset().mockResolvedValue({ data: { id: "shop-1" }, error: null });
    state.update.mockReset().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) });
    state.from.mockReset().mockReturnValue({
      select: () => ({ eq: async () => ({ count: 0 }) }),
      update: state.update,
    });
    state.upload.mockReset().mockResolvedValue({ error: null });
    state.remove.mockReset().mockResolvedValue({ error: null });
    state.storageFrom.mockReset().mockReturnValue({ upload: state.upload, remove: state.remove });
    state.deleteUser.mockReset();
  });

  it("keeps shop creation and owner credentials when an optional image upload fails", async () => {
    state.upload.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: new Error("storage unavailable") });
    const logo = await imageFile("jpeg", "logo.jpg");
    const banner = await imageFile("webp", "banner.webp");

    const result = await createShop({}, form(logo, banner));

    expect(result).toMatchObject({ ok: true, secret: { email: "owner@example.com", password: "temporary" } });
    expect(result.message).toContain("รูปไม่สำเร็จ");
    expect(state.remove).toHaveBeenCalledWith([expect.stringMatching(/^shop-1\//)]);
    expect(state.update).not.toHaveBeenCalled();
  });

  it("rejects an invalid image before creating the owner or shop", async () => {
    const svg = new File(["<svg></svg>"], "logo.svg", { type: "image/svg+xml" });

    const result = await createShop({}, form(svg));

    expect(result.errors?.logo).toBe("ใช้ไฟล์ JPG, PNG หรือ WebP เท่านั้น");
    expect(state.provisionAccount).not.toHaveBeenCalled();
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("saves both shop-scoped asset paths after every upload succeeds", async () => {
    state.rpc.mockResolvedValue({ data: [{ id: "shop-1" }], error: null });
    const logo = await imageFile("jpeg", "logo.jpg");
    const banner = await imageFile("webp", "banner.webp");

    const result = await createShop({}, form(logo, banner));

    expect(result.message).toBe("สร้างร้าน Mali Hair แล้ว");
    expect(state.update).toHaveBeenCalledWith({
      logo_path: expect.stringMatching(/^shop-1\/.*\.jpg$/),
      banner_path: expect.stringMatching(/^shop-1\/.*\.webp$/),
    });
  });
});
