import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  role: "owner",
  rpc: vi.fn(),
  shopRpc: vi.fn(),
  maybeSingle: vi.fn(),
  verify: vi.fn(),
  subscribe: vi.fn(),
  profile: vi.fn(),
  credentials: vi.fn(),
  deliver: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getShopAccess: async () => ({ role: state.role, shop: { id: "shop-1", slug: "sample-shop", type: "salon" }, supabase: { rpc: state.shopRpc, from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: state.maybeSingle }), maybeSingle: state.maybeSingle }) }) }) } }) }));
vi.mock("@/lib/shop-access", () => ({ canManageShop: (role: string) => role === "owner" }));
vi.mock("@/lib/messenger/graph", () => ({ verifyPageToken: state.verify, subscribePage: state.subscribe, setMessengerProfile: state.profile }));
vi.mock("@/lib/messenger/outbox", () => ({ messengerCredentials: state.credentials, deliverQueuedMessengerReply: state.deliver }));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: () => ({ rpc: state.rpc }) }));

import { publishMessengerMenu, sendMessengerReply, updateMessengerChannel } from "./actions";

const secret = "0123456789abcdef0123456789abcdef";
const token = "EAAB-page-token-for-test-0000000000";

function channelForm(values: Record<string, string>) {
  const form = new FormData();
  form.set("slug", "sample-shop");
  for (const [key, value] of Object.entries({ pageId: "100200300400", appSecret: secret, token, ...values })) form.set(key, value);
  return form;
}

describe("Messenger channel setup", () => {
  beforeEach(() => {
    state.role = "owner";
    state.rpc.mockReset().mockResolvedValue({ error: null });
    state.verify.mockReset().mockResolvedValue(true);
    state.credentials.mockReset().mockResolvedValue({ token: "stored-token-0000000000000", appSecret: secret });
  });

  it("stores verified settings", async () => {
    expect(await updateMessengerChannel({}, channelForm({}))).toEqual({ ok: true, message: "บันทึกการเชื่อมเพจแล้ว" });
    expect(state.verify).toHaveBeenCalledWith(token, secret, "100200300400");
    expect(state.rpc).toHaveBeenCalledWith("configure_messenger_channel", { p_shop: "shop-1", p_page_id: "100200300400", p_token: token, p_app_secret: secret });
  });

  it("checks a new app secret against the stored token", async () => {
    await updateMessengerChannel({}, channelForm({ token: "" }));
    expect(state.verify).toHaveBeenCalledWith("stored-token-0000000000000", secret, "100200300400");
    expect(state.rpc).toHaveBeenCalledWith("configure_messenger_channel", expect.objectContaining({ p_token: null, p_app_secret: secret }));
  });

  it("refuses staff, bad formats, failed Facebook checks and duplicate pages", async () => {
    state.role = "staff";
    expect(await updateMessengerChannel({}, channelForm({}))).toEqual({ message: "ไม่มีสิทธิ์จัดการร้านนี้" });
    state.role = "owner";
    expect((await updateMessengerChannel({}, channelForm({ appSecret: "XYZ" }))).errors?.appSecret).toBeTruthy();
    state.verify.mockResolvedValueOnce(false);
    expect((await updateMessengerChannel({}, channelForm({}))).message).toContain("ตรวจสอบกับ Facebook ไม่ผ่าน");
    state.rpc.mockResolvedValueOnce({ error: { code: "23505" } });
    expect(await updateMessengerChannel({}, channelForm({}))).toEqual({ message: "เพจนี้เชื่อมกับร้านอื่นแล้ว กรุณาใช้เพจของร้านนี้" });
    expect(state.rpc).toHaveBeenCalledTimes(1);
  });
});

describe("Messenger menu publish", () => {
  beforeEach(() => {
    state.role = "owner";
    vi.stubEnv("APP_BASE_URL", "https://booking.example.test");
    state.maybeSingle.mockReset().mockResolvedValue({ data: { messenger_page_id: "100200300400" } });
    state.credentials.mockReset().mockResolvedValue({ token, appSecret: secret });
    state.subscribe.mockReset().mockResolvedValue(undefined);
    state.profile.mockReset().mockResolvedValue(undefined);
  });

  it("subscribes the page and sets the profile with the shop link", async () => {
    const form = new FormData();
    form.set("slug", "sample-shop");
    expect((await publishMessengerMenu({}, form)).ok).toBe(true);
    expect(state.subscribe).toHaveBeenCalledWith(token, secret, "100200300400");
    const profile = state.profile.mock.calls[0][2];
    expect(profile.persistent_menu[0].call_to_actions[0]).toMatchObject({ type: "web_url", url: "https://booking.example.test/s/sample-shop" });
  });

  it("reports Graph failures and refuses staff", async () => {
    const form = new FormData();
    form.set("slug", "sample-shop");
    state.profile.mockRejectedValueOnce(new Error("Messenger API failed (400 code 100)"));
    expect(await publishMessengerMenu({}, form)).toEqual({ message: "เผยแพร่ไม่สำเร็จ: Messenger API failed (400 code 100)" });
    state.role = "staff";
    expect((await publishMessengerMenu({}, form)).ok).toBeUndefined();
  });
});

describe("Messenger replies", () => {
  beforeEach(() => {
    state.role = "staff";
    state.maybeSingle.mockReset().mockResolvedValue({ data: { id: "conversation" } });
    state.shopRpc.mockReset().mockResolvedValue({ data: "message-1", error: null });
    state.deliver.mockReset().mockResolvedValue("sent");
  });

  function replyForm(body = "สวัสดีค่ะ") {
    const form = new FormData();
    form.set("slug", "sample-shop");
    form.set("conversationId", "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    form.set("body", body);
    return form;
  }

  it("queues and sends staff replies right away", async () => {
    expect(await sendMessengerReply({}, replyForm())).toEqual({ ok: true, message: "ส่งข้อความแล้ว" });
    expect(state.deliver).toHaveBeenCalledWith("shop-1", "message-1");
  });

  it("explains the 24-hour window and blocks the kitchen", async () => {
    state.shopRpc.mockResolvedValueOnce({ data: null, error: { code: "P0002" } });
    expect((await sendMessengerReply({}, replyForm())).message).toContain("24 ชั่วโมง");
    expect((await sendMessengerReply({}, replyForm("ก".repeat(2001)))).errors?.body).toBeTruthy();
    state.role = "kitchen";
    expect(await sendMessengerReply({}, replyForm())).toEqual({ message: "ไม่มีสิทธิ์ตอบแชท Messenger" });
  });
});
