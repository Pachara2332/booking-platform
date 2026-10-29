import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ rpc: vi.fn(), shopRpc: vi.fn(), deliver: vi.fn(), conversation: vi.fn().mockResolvedValue({ data: { id: "conversation" } }) }));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getShopAccess: async () => ({ role: "owner", shop: { id: "shop-1", slug: "sample-shop" }, supabase: { rpc: state.shopRpc, from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: state.conversation }) }) }) }) } }) }));
vi.mock("@/lib/shop-access", () => ({ canManageShop: () => true }));
vi.mock("@/lib/line/channel-token", () => ({ verifyLineChannelToken: async () => true }));
vi.mock("@/lib/line/outbox", () => ({ deliverQueuedLineReply: state.deliver }));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: () => ({ rpc: state.rpc }) }));

import { markLineConversationRead, sendLineReply, updateLineChannel } from "./actions";

describe("LINE channel setup", () => {
  beforeEach(() => {
    state.rpc.mockReset().mockResolvedValue({ error: null });
  });

  it("explains when a LINE OA is already connected to another shop", async () => {
    state.rpc.mockResolvedValue({ error: { code: "23505" } });
    const formData = new FormData();
    formData.set("slug", "sample-shop");
    formData.set("channelId", "1234567890");
    formData.set("token", "channel-access-token-long-enough");
    formData.set("channelSecret", "channel-secret-long-enough");
    formData.set("notifyUserId", "");

    const result = await updateLineChannel({}, formData);

    expect(result).toEqual({ message: "LINE OA นี้เชื่อมกับร้านอื่นแล้ว กรุณาใช้ OA ของร้านนี้" });
  });
});

describe("LINE replies", () => {
  it("does not mark a conversation outside the current shop as read", async () => {
    state.shopRpc.mockReset();
    state.conversation.mockResolvedValueOnce({ data: null });
    const form = new FormData();
    form.set("slug", "sample-shop");
    form.set("conversationId", "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    form.set("lastMessageAt", "2026-10-29T10:00:00.000Z");
    await markLineConversationRead(form);
    expect(state.shopRpc).not.toHaveBeenCalled();
  });
  it("attempts delivery immediately after safely queuing a reply", async () => {
    state.shopRpc.mockResolvedValue({ data: "message-1", error: null });
    state.deliver.mockResolvedValue("sent");
    const form = new FormData();
    form.set("slug", "sample-shop");
    form.set("conversationId", "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    form.set("body", "สวัสดี");
    expect(await sendLineReply({}, form)).toEqual({ ok: true, message: "ส่งข้อความแล้ว" });
    expect(state.deliver).toHaveBeenCalledWith("shop-1", "message-1");
  });
});
