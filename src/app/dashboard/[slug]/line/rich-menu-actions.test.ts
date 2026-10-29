import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  access: vi.fn(),
  rpc: vi.fn(),
  adminRpc: vi.fn(),
  create: vi.fn(),
  find: vi.fn(),
  upload: vi.fn(),
  getDefault: vi.fn(),
  setDefault: vi.fn(),
  delete: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getShopAccess: state.access }));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: () => ({ rpc: state.adminRpc }) }));
vi.mock("@/lib/line/rich-menu-api", () => ({
  createLineRichMenu: state.create,
  findLineRichMenuByName: state.find,
  uploadLineRichMenuImage: state.upload,
  getDefaultLineRichMenuId: state.getDefault,
  setDefaultLineRichMenu: state.setDefault,
  deleteLineRichMenu: state.delete,
}));

import { richMenuConfig } from "@/lib/line/rich-menu";
import { publishRichMenu, restorePreviousRichMenu } from "./rich-menu-actions";

const config = richMenuConfig("salon");
const OPERATION_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const png = Buffer.alloc(24);
png.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
png.writeUInt32BE(2500, 16);
png.writeUInt32BE(843, 20);

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

const baseFields = () => ({ slug: "sample-shop", image: `data:image/png;base64,${png.toString("base64")}` });
const shopData = (row: Record<string, unknown> = { active_menu_id: null, previous_menu_id: null, pending_operation_id: null, pending_operation_kind: null, pending_menu_id: null }) => ({
  role: "owner",
  shop: { id: "shop-1", slug: "sample-shop", type: "salon", phone: "021234567" },
  supabase: {
    rpc: state.rpc,
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }),
      }),
    }),
  },
});

describe("LINE Rich Menu actions", () => {
  beforeEach(() => {
    process.env.APP_BASE_URL = "https://booking.example.com";
    state.access.mockReset().mockResolvedValue(shopData());
    state.rpc.mockReset().mockResolvedValue({ data: OPERATION_ID, error: null });
    state.adminRpc.mockReset().mockResolvedValue({ data: "channel-token", error: null });
    state.create.mockReset().mockResolvedValue("menu-new");
    state.find.mockReset().mockResolvedValue(null);
    state.upload.mockReset().mockResolvedValue(undefined);
    state.getDefault.mockReset().mockResolvedValue(null);
    state.setDefault.mockReset().mockResolvedValue(undefined);
    state.delete.mockReset().mockResolvedValue(undefined);
  });

  it("requires the shop owner role to publish", async () => {
    state.access.mockResolvedValue({ role: "staff", shop: { id: "shop-1", slug: "sample-shop", type: "salon", phone: null }, supabase: { rpc: state.rpc } });
    const result = await publishRichMenu(form({ ...baseFields(), confirmReplace: "yes" }));
    expect(result.message).toContain("เจ้าของร้าน");
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("allows a platform admin to publish the shop-type menu", async () => {
    state.access.mockResolvedValue({ ...shopData(), role: "platform_admin" });
    state.rpc.mockImplementation(async (name: string) => ({ data: name === "begin_line_rich_menu_publish" ? OPERATION_ID : name === "claim_line_rich_menu_operation" ? "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" : null, error: null }));
    const result = await publishRichMenu(form({ ...baseFields(), confirmReplace: "yes" }));
    expect(result.ok).toBe(true);
    expect(state.rpc).toHaveBeenCalledWith("begin_line_rich_menu_publish", { p_shop: "shop-1", p_config: config });
    expect(state.create).toHaveBeenCalledWith("channel-token", expect.objectContaining({ size: { width: 2500, height: 843 } }));
  });

  it("does not write when the requested slug does not match the resolved shop", async () => {
    state.access.mockResolvedValue({ role: "owner", shop: { id: "other-shop", slug: "other-shop", type: "salon", phone: null }, supabase: { rpc: state.rpc } });
    const result = await publishRichMenu(form({ ...baseFields(), confirmReplace: "yes" }));
    expect(result.message).toContain("ร้านนี้");
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("does not start publishing when the shop has no LINE channel token", async () => {
    state.adminRpc.mockResolvedValue({ data: null, error: null });
    const result = await publishRichMenu(form({ ...baseFields(), confirmReplace: "yes" }));
    expect(result.message).toContain("ยังไม่ได้เชื่อม Channel access token");
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("requires explicit confirmation before replacing a menu outside this app", async () => {
    state.getDefault.mockResolvedValue(null);
    const result = await publishRichMenu(form({ ...baseFields(), confirmReplace: "" }));
    expect(result.message).toContain("ยืนยัน");
    expect(state.rpc).not.toHaveBeenCalled();
    expect(state.create).not.toHaveBeenCalled();
  });

  it("keeps the channel token server-side and records the menu ID before publishing", async () => {
    const order: string[] = [];
    state.rpc.mockImplementation(async (name: string) => {
      order.push(name);
      return { data: name === "begin_line_rich_menu_publish" ? OPERATION_ID : null, error: null };
    });
    state.create.mockImplementation(async () => { order.push("create"); return "menu-new"; });
    state.upload.mockImplementation(async () => { order.push("upload"); });
    state.setDefault.mockImplementation(async () => { order.push("set-default"); });
    state.rpc.mockImplementation(async (name: string) => {
      order.push(name);
      if (name === "begin_line_rich_menu_publish") return { data: OPERATION_ID, error: null };
      if (name === "claim_line_rich_menu_operation") return { data: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", error: null };
      if (name === "record_line_rich_menu_id") return { data: null, error: null };
      return { data: null, error: null };
    });
    const result = await publishRichMenu(form({ ...baseFields(), confirmReplace: "yes" }));
    expect(result.ok).toBe(true);
    expect(order.indexOf("record_line_rich_menu_id")).toBeLessThan(order.indexOf("upload"));
    expect(order.indexOf("upload")).toBeLessThan(order.indexOf("set-default"));
    expect(order.indexOf("complete_line_rich_menu_operation")).toBeLessThan(order.indexOf("release_line_rich_menu_operation"));
    expect(order.at(-1)).toBe("release_line_rich_menu_operation");
    expect(JSON.stringify(result)).not.toContain("channel-token");
  });

  it("reconciles a prior publish when LINE already has the pending menu as default", async () => {
    const databaseConfig = { buttons: config.buttons.map(({ label, action }) => ({ action, label })) };
    state.access.mockResolvedValue(shopData({ active_menu_id: "menu-old", previous_menu_id: null, pending_operation_id: OPERATION_ID, pending_operation_kind: "publish", pending_menu_id: "menu-new", draft_config: databaseConfig }));
    state.getDefault.mockResolvedValue("menu-new");
    const result = await publishRichMenu(form({ ...baseFields(), confirmReplace: "yes" }));
    expect(result.ok).toBe(true);
    expect(state.create).not.toHaveBeenCalled();
    expect(state.upload).not.toHaveBeenCalled();
    expect(state.setDefault).not.toHaveBeenCalled();
    expect(state.rpc).toHaveBeenCalledWith("complete_line_rich_menu_operation", expect.any(Object));
  });

  it("requires confirmation before restoring over a default changed outside this app", async () => {
    state.access.mockResolvedValue(shopData({ active_menu_id: "menu-active", previous_menu_id: "menu-previous", pending_operation_id: null }));
    state.getDefault.mockResolvedValue("external-menu");
    const result = await restorePreviousRichMenu(form({ slug: "sample-shop", confirmReplace: "" }));
    expect(result.message).toContain("ยืนยัน");
    expect(state.rpc).not.toHaveBeenCalled();
    expect(state.setDefault).not.toHaveBeenCalled();
  });

  it("removes a failed new upload and aborts before changing the current default", async () => {
    state.upload.mockRejectedValue(new Error("upload unavailable"));
    const result = await publishRichMenu(form({ ...baseFields(), confirmReplace: "yes" }));
    expect(result.ok).not.toBe(true);
    expect(state.setDefault).not.toHaveBeenCalled();
    expect(state.delete).toHaveBeenCalledWith("channel-token", "menu-new");
    expect(state.rpc).toHaveBeenCalledWith("abort_line_rich_menu_operation", { p_shop: "shop-1", p_operation: OPERATION_ID });
  });

  it("restores the previous app menu and finalizes the ID swap", async () => {
    state.access.mockResolvedValue(shopData({ active_menu_id: "menu-active", previous_menu_id: "menu-previous", pending_operation_id: null }));
    state.getDefault.mockResolvedValue("menu-active");
    const result = await restorePreviousRichMenu(form({ slug: "sample-shop" }));
    expect(result.ok).toBe(true);
    expect(state.setDefault).toHaveBeenCalledWith("channel-token", "menu-previous");
    expect(state.rpc).toHaveBeenCalledWith("complete_line_rich_menu_operation", { p_shop: "shop-1", p_operation: OPERATION_ID });
  });

  it("keeps an uncertain LINE publish operation pending for reconciliation", async () => {
    state.setDefault.mockRejectedValue(new Error("network timeout"));
    state.getDefault.mockResolvedValueOnce(null).mockResolvedValueOnce("unknown-menu");
    const result = await publishRichMenu(form({ ...baseFields(), confirmReplace: "yes" }));
    expect(result.message).toContain("เก็บงานไว้");
    expect(state.rpc).not.toHaveBeenCalledWith("abort_line_rich_menu_operation", expect.any(Object));
    expect(state.rpc).not.toHaveBeenCalledWith("complete_line_rich_menu_operation", expect.any(Object));
  });

  it("finds a menu by its operation name after create timed out before the ID was saved", async () => {
    state.create.mockRejectedValueOnce(new Error("request timed out"));
    const firstResult = await publishRichMenu(form({ ...baseFields(), confirmReplace: "yes" }));
    expect(firstResult.message).toContain("เก็บงานไว้");
    expect(state.rpc).not.toHaveBeenCalledWith("abort_line_rich_menu_operation", expect.any(Object));

    state.access.mockResolvedValue(shopData({ active_menu_id: null, previous_menu_id: null, pending_operation_id: OPERATION_ID, pending_operation_kind: "publish", pending_menu_id: null, draft_config: config }));
    state.find.mockResolvedValue("menu-created-before-timeout");
    const retryResult = await publishRichMenu(form({ ...baseFields(), confirmReplace: "yes" }));
    expect(retryResult.ok).toBe(true);
    expect(state.create).toHaveBeenCalledTimes(1);
    expect(state.rpc).toHaveBeenCalledWith("record_line_rich_menu_id", { p_shop: "shop-1", p_operation: OPERATION_ID, p_menu_id: "menu-created-before-timeout" });
  });

  it("recovers a publish after LINE switched default but database finalization failed", async () => {
    state.rpc.mockImplementation(async (name: string) => name === "complete_line_rich_menu_operation"
      ? { data: null, error: { code: "XX000" } }
      : { data: name === "begin_line_rich_menu_publish" ? OPERATION_ID : name === "claim_line_rich_menu_operation" ? "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" : null, error: null });
    const firstResult = await publishRichMenu(form({ ...baseFields(), confirmReplace: "yes" }));
    expect(firstResult.message).toContain("LINE เปลี่ยนเมนูแล้ว");

    state.access.mockResolvedValue(shopData({ active_menu_id: null, previous_menu_id: null, pending_operation_id: OPERATION_ID, pending_operation_kind: "publish", pending_menu_id: "menu-new", draft_config: config }));
    state.getDefault.mockResolvedValue("menu-new");
    state.rpc.mockImplementation(async (name: string) => ({ data: name === "claim_line_rich_menu_operation" ? "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" : null, error: null }));
    const retryResult = await publishRichMenu(form({ ...baseFields(), confirmReplace: "yes" }));
    expect(retryResult.ok).toBe(true);
    expect(state.create).toHaveBeenCalledTimes(1);
    expect(state.rpc).toHaveBeenCalledWith("complete_line_rich_menu_operation", { p_shop: "shop-1", p_operation: OPERATION_ID });
  });
});
