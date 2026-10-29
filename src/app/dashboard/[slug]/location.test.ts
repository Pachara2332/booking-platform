import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ update: vi.fn(), eq: vi.fn(), access: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getShopAccess: state.access }));
vi.mock("@/lib/shop-access", () => ({ canManageShop: (role: string) => role === "owner" || role === "platform_admin" }));
import { updateShopLocation } from "./actions";

function form(latitude: string, longitude: string) {
  const data = new FormData();
  data.set("slug", "sample-shop");
  data.set("contactName", "เจ้าของ");
  data.set("latitude", latitude);
  data.set("longitude", longitude);
  return data;
}

describe("shop location action", () => {
  beforeEach(() => {
    state.eq.mockReset().mockResolvedValue({ error: null });
    state.update.mockReset().mockReturnValue({ eq: state.eq });
    state.access.mockReset().mockResolvedValue({ role: "owner", shop: { id: "shop-1", slug: "sample-shop" }, supabase: { from: () => ({ update: state.update }) } });
  });
  it("saves coordinates for the current shop", async () => {
    expect((await updateShopLocation({}, form("13.75", "100.5"))).ok).toBe(true);
    expect(state.update).toHaveBeenCalledWith({ contact_name: "เจ้าของ", latitude: 13.75, longitude: 100.5 });
    expect(state.eq).toHaveBeenCalledWith("id", "shop-1");
  });
  it("rejects incomplete or invalid coordinates", async () => {
    expect((await updateShopLocation({}, form("13", ""))).message).toContain("ตำแหน่ง");
    expect((await updateShopLocation({}, form("91", "100"))).message).toContain("ตำแหน่ง");
    expect(state.update).not.toHaveBeenCalled();
  });
  it("prevents staff from changing shop location", async () => {
    state.access.mockResolvedValue({ role: "staff", shop: { id: "shop-1", slug: "sample-shop" } });
    expect((await updateShopLocation({}, form("13", "100"))).message).toContain("ไม่มีสิทธิ์");
    expect(state.update).not.toHaveBeenCalled();
  });
});
