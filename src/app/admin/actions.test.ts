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

import { createShop, setShopTheme, updateShopIdentity, setShopBilling, addPlatformAdmin, removePlatformAdmin } from "./actions";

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

  it("creates the owner from a username instead of an email", async () => {
    const data = form();
    data.set("ownerEmail", "Mali.Owner");

    const result = await createShop({}, data);

    expect(state.provisionAccount).toHaveBeenCalledWith("mali.owner@users.queuedesk.invalid", "admin-1");
    expect(result).toMatchObject({ ok: true, secret: { email: "mali.owner@users.queuedesk.invalid", password: "temporary" } });
    data.set("ownerEmail", "mali owner");
    expect((await createShop({}, data)).errors?.ownerEmail).toBeTruthy();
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

describe("setShopTheme", () => {
  const SHOP = "11111111-1111-4111-8111-111111111111";

  function themeForm(fields: Record<string, string>) {
    const data = new FormData();
    data.set("shopId", SHOP);
    for (const [key, value] of Object.entries(fields)) data.set(key, value);
    return data;
  }

  beforeEach(() => {
    state.requireAdmin.mockReset().mockResolvedValue({ user: { id: "admin-1" } });
    state.revalidatePath.mockReset();
    state.rpc.mockReset().mockResolvedValue({ data: null, error: null });
  });

  it("normalizes the color and saves it through the admin RPC", async () => {
    const result = await setShopTheme({}, themeForm({ intent: "save", brand: " #0F766E " }));

    expect(result).toMatchObject({ ok: true });
    expect(state.rpc).toHaveBeenCalledWith("admin_set_shop_theme", { p_shop: SHOP, p_actor: "admin-1", p_brand: "#0f766e" });
    expect(state.revalidatePath).toHaveBeenCalledWith(`/admin/shops/${SHOP}`);
  });

  it("clears the brand color on reset even when the text field is invalid", async () => {
    const result = await setShopTheme({}, themeForm({ intent: "reset", brand: "nope" }));

    expect(result.ok).toBe(true);
    expect(state.rpc).toHaveBeenCalledWith("admin_set_shop_theme", { p_shop: SHOP, p_actor: "admin-1", p_brand: null });
  });

  it("rejects invalid colors and shop ids before calling the database", async () => {
    expect((await setShopTheme({}, themeForm({ intent: "save", brand: "#fff" }))).errors?.brand).toBeTruthy();
    expect((await setShopTheme({}, themeForm({ intent: "save", brand: "" }))).errors?.brand).toBeTruthy();
    const badId = themeForm({ intent: "save", brand: "#0f766e" });
    badId.set("shopId", "not-a-uuid");
    expect((await setShopTheme({}, badId)).errors?.shopId).toBeTruthy();
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("requires a platform admin", async () => {
    state.requireAdmin.mockRejectedValue(new Error("NEXT_HTTP_ERROR_FALLBACK;404"));

    await expect(setShopTheme({}, themeForm({ intent: "save", brand: "#0f766e" }))).rejects.toThrow();
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("reports database errors", async () => {
    state.rpc.mockResolvedValue({ data: null, error: { code: "42501" } });

    expect(await setShopTheme({}, themeForm({ intent: "save", brand: "#0f766e" }))).toEqual({ message: "ไม่มีสิทธิ์ทำรายการนี้" });
  });
});

describe("updateShopIdentity", () => {
  const SHOP = "11111111-1111-4111-8111-111111111111";
  const maybeSingle = vi.fn();

  function identityForm(fields: Record<string, string>) {
    const data = new FormData();
    data.set("shopId", SHOP);
    for (const [key, value] of Object.entries(fields)) data.set(key, value);
    return data;
  }

  beforeEach(() => {
    state.requireAdmin.mockReset().mockResolvedValue({ user: { id: "admin-1" } });
    state.revalidatePath.mockReset();
    state.rpc.mockReset().mockResolvedValue({ data: null, error: null });
    maybeSingle.mockReset().mockResolvedValue({ data: { slug: "mali-hair" } });
    state.from.mockReset().mockReturnValue({ select: () => ({ eq: () => ({ maybeSingle }) }) });
  });

  it("normalizes the slug, saves through the admin RPC and revalidates old and new links", async () => {
    const result = await updateShopIdentity({}, identityForm({ slug: " Mali-Studio ", active: "on" }));

    expect(result).toMatchObject({ ok: true });
    expect(state.rpc).toHaveBeenCalledWith("admin_update_shop", { p_shop: SHOP, p_actor: "admin-1", p_slug: "mali-studio", p_active: true });
    expect(state.revalidatePath).toHaveBeenCalledWith("/s/mali-hair", "layout");
    expect(state.revalidatePath).toHaveBeenCalledWith("/s/mali-studio", "layout");
  });

  it("treats a missing checkbox as inactive", async () => {
    await updateShopIdentity({}, identityForm({ slug: "mali-hair" }));

    expect(state.rpc).toHaveBeenCalledWith("admin_update_shop", { p_shop: SHOP, p_actor: "admin-1", p_slug: "mali-hair", p_active: false });
  });

  it("rejects invalid slugs and shop ids before calling the database", async () => {
    for (const slug of ["", "ma", "-mali", "mali_hair", "มะลิ"]) {
      expect((await updateShopIdentity({}, identityForm({ slug }))).errors?.slug).toBeTruthy();
    }
    const badId = identityForm({ slug: "mali-hair" });
    badId.set("shopId", "not-a-uuid");
    expect((await updateShopIdentity({}, badId)).errors?.shopId).toBeTruthy();
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("maps a taken slug to a field error", async () => {
    state.rpc.mockResolvedValue({ data: null, error: { code: "23505" } });

    expect(await updateShopIdentity({}, identityForm({ slug: "soi7-barber", active: "on" }))).toEqual({ errors: { slug: "slug นี้ถูกใช้แล้ว" } });
  });

  it("requires a platform admin", async () => {
    state.requireAdmin.mockRejectedValue(new Error("NEXT_HTTP_ERROR_FALLBACK;404"));

    await expect(updateShopIdentity({}, identityForm({ slug: "mali-hair", active: "on" }))).rejects.toThrow();
    expect(state.rpc).not.toHaveBeenCalled();
  });
});

describe("setShopBilling", () => {
  const SHOP = "11111111-1111-4111-8111-111111111111";
  const billingForm = (fields: Record<string, string>) => {
    const data = new FormData();
    for (const [k, v] of Object.entries({ shopId: SHOP, plan: "monthly_plus_booking", monthly: "499", booking: "5.50", ...fields })) data.set(k, v);
    return data;
  };

  beforeEach(() => {
    state.requireAdmin.mockReset().mockResolvedValue({ user: { id: "admin-1" } });
    state.revalidatePath.mockReset();
    state.rpc.mockReset().mockResolvedValue({ data: null, error: null });
  });

  it("saves the plan in satang through the admin RPC", async () => {
    expect(await setShopBilling({}, billingForm({}))).toMatchObject({ ok: true });
    expect(state.rpc).toHaveBeenCalledWith("admin_set_shop_billing", { p_shop: SHOP, p_actor: "admin-1", p_plan: "monthly_plus_booking", p_monthly: 49900, p_booking: 550 });
  });

  it("rejects unknown plans and bad amounts before calling the database", async () => {
    expect((await setShopBilling({}, billingForm({ plan: "free" }))).errors?.plan).toBeTruthy();
    expect((await setShopBilling({}, billingForm({ monthly: "1.234" }))).errors?.monthly).toBeTruthy();
    expect((await setShopBilling({}, billingForm({ booking: "abc" }))).errors?.booking).toBeTruthy();
    expect(state.rpc).not.toHaveBeenCalled();
  });
});

describe("platform admin management", () => {
  beforeEach(() => {
    state.requireAdmin.mockReset().mockResolvedValue({ user: { id: "admin-1" } });
    state.revalidatePath.mockReset();
    state.rpc.mockReset().mockResolvedValue({ data: null, error: null });
    state.provisionAccount.mockReset().mockResolvedValue({ userId: "new-admin", password: "temporary" });
  });

  it("creates the account from a username and grants admin", async () => {
    const data = new FormData();
    data.set("login", "Nick.Admin");
    expect(await addPlatformAdmin({}, data)).toMatchObject({ ok: true, secret: { email: "nick.admin@users.queuedesk.invalid", password: "temporary" } });
    expect(state.provisionAccount).toHaveBeenCalledWith("nick.admin@users.queuedesk.invalid", "admin-1");
    expect(state.rpc).toHaveBeenCalledWith("admin_add_platform_admin", { p_actor: "admin-1", p_user: "new-admin" });
  });

  it("explains why you cannot remove yourself or the last admin", async () => {
    state.rpc.mockResolvedValue({ data: null, error: { code: "P0025" } });
    expect(await removePlatformAdmin("11111111-1111-4111-8111-111111111111")).toEqual({ ok: false, message: "ลบตัวเองหรือผู้ดูแลคนสุดท้ายไม่ได้" });
    expect((await removePlatformAdmin("nope")).ok).toBe(false);
  });
});
