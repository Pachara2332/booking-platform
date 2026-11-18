import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const state = vi.hoisted(() => ({ shop: vi.fn(), rpc: vi.fn(), after: [] as (() => unknown)[] }));
vi.mock("next/server", async (original) => ({ ...await original<typeof import("next/server")>(), after: (task: () => unknown) => { state.after.push(task); } }));
vi.mock("@/lib/messenger/outbox", () => ({ replyMessengerShopCard: vi.fn(), replyMessengerLinked: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: () => ({
    from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: state.shop }) }) }) }),
    rpc: state.rpc,
  }),
}));

import { GET, POST } from "./route";
import { replyMessengerLinked, replyMessengerShopCard } from "@/lib/messenger/outbox";
import { signMessengerLink } from "@/lib/messenger/link-token";
import { messengerVerifyToken } from "@/lib/messenger/signature";

const secret = "0123456789abcdef0123456789abcdef";
const shopId = "11111111-1111-4111-8111-111111111111";
const pageId = "100200300400";
const psid = "2345678901234567";
const customerId = "33333333-3333-4333-8333-333333333333";
const linkSecret = "l".repeat(32);
const params = { params: Promise.resolve({ slug: "mali-hair" }) };

function post(payload: unknown, signature?: string | null) {
  const body = typeof payload === "string" ? payload : JSON.stringify(payload);
  const header = signature === undefined ? `sha256=${createHmac("sha256", secret).update(body).digest("hex")}` : signature;
  return new NextRequest("https://example.test/api/messenger/webhook/mali-hair", { method: "POST", headers: header ? { "x-hub-signature-256": header } : {}, body });
}

function page(messaging: unknown[], id = pageId) {
  return { object: "page", entry: [{ id, time: 1, messaging }] };
}

function eventCalls() {
  return state.rpc.mock.calls.filter(([name]) => name === "process_messenger_event");
}

async function runAfter() {
  await Promise.all(state.after.splice(0).map((task) => task()));
}

describe("Messenger webhook route", () => {
  beforeEach(() => {
    state.after.length = 0;
    vi.stubEnv("MESSENGER_LINK_SECRET", linkSecret);
    vi.mocked(replyMessengerShopCard).mockReset().mockResolvedValue(undefined);
    vi.mocked(replyMessengerLinked).mockReset().mockResolvedValue(undefined);
    state.shop.mockReset().mockResolvedValue({ data: { id: shopId, name: "ร้านมะลิ", messenger_page_id: pageId } });
    state.rpc.mockReset().mockImplementation((name: string) => Promise.resolve(name === "messenger_app_secret" ? { data: secret, error: null } : { data: true, error: null }));
  });

  it("answers the subscription challenge only with the shop verify token", async () => {
    const url = (token: string) => new NextRequest(`https://example.test/api/messenger/webhook/mali-hair?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=12345`);
    const ok = await GET(url(messengerVerifyToken(secret, shopId)), params);
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe("12345");
    expect((await GET(url("wrong"), params)).status).toBe(403);
    state.shop.mockResolvedValue({ data: { id: shopId, messenger_page_id: null } });
    expect((await GET(url(messengerVerifyToken(secret, shopId)), params)).status).toBe(403);
  });

  it("rejects bad signatures before reading events", async () => {
    const payload = page([{ sender: { id: psid }, timestamp: 1_800_000_000_000, message: { mid: "m_1", text: "hi" } }]);
    expect((await POST(post(payload, null), params)).status).toBe(401);
    expect((await POST(post(payload, "sha256=" + "0".repeat(64)), params)).status).toBe(401);
    expect(eventCalls()).toHaveLength(0);
  });

  it("returns 404 for shops without Messenger", async () => {
    state.shop.mockResolvedValue({ data: null });
    expect((await POST(post(page([])), params)).status).toBe(404);
  });

  it("stores text messages and replies with a card for menu postbacks", async () => {
    const response = await POST(post(page([
      { sender: { id: psid }, recipient: { id: pageId }, timestamp: 1_800_000_000_000, message: { mid: "m_text", text: "สวัสดี" } },
      { sender: { id: psid }, recipient: { id: pageId }, timestamp: 1_800_000_000_001, postback: { mid: "m_pb", title: "ดูบริการ", payload: "SERVICES" } },
    ])), params);
    expect(response.status).toBe(200);
    expect(eventCalls().map(([, args]) => args)).toEqual([
      { p_shop: shopId, p_psid: psid, p_mid: "m_text", p_body: "สวัสดี", p_event_timestamp: 1_800_000_000_000 },
      { p_shop: shopId, p_psid: psid, p_mid: "m_pb", p_body: "กดเมนู: ดูบริการ", p_event_timestamp: 1_800_000_000_001 },
    ]);
    await runAfter();
    expect(replyMessengerShopCard).toHaveBeenCalledTimes(1);
    expect(replyMessengerShopCard).toHaveBeenCalledWith(shopId, psid, "services");
  });

  it("replies to typed keywords and quick replies", async () => {
    await POST(post(page([
      { sender: { id: psid }, timestamp: 1, message: { mid: "m_kw", text: "ติดต่อร้าน" } },
      { sender: { id: psid }, timestamp: 2, message: { mid: "m_qr", text: "อื่น ๆ", quick_reply: { payload: "SERVICES" } } },
    ])), params);
    await runAfter();
    expect(vi.mocked(replyMessengerShopCard).mock.calls).toEqual([[shopId, psid, "contact"], [shopId, psid, "services"]]);
  });

  it("does not reply twice to a redelivered event", async () => {
    state.rpc.mockImplementation((name: string) => Promise.resolve(name === "messenger_app_secret" ? { data: secret, error: null } : { data: false, error: null }));
    await POST(post(page([{ sender: { id: psid }, timestamp: 1, postback: { mid: "m_pb", payload: "CONTACT" } }])), params);
    await runAfter();
    expect(replyMessengerShopCard).not.toHaveBeenCalled();
  });

  it("ignores echoes, other pages and senders that are the page", async () => {
    await POST(post({ object: "page", entry: [
      { id: pageId, messaging: [{ sender: { id: psid }, timestamp: 1, message: { mid: "m_echo", text: "ดูบริการ", is_echo: true } }] },
      { id: "999888777666", messaging: [{ sender: { id: psid }, timestamp: 1, message: { mid: "m_other", text: "ดูบริการ" } }] },
      { id: pageId, messaging: [{ sender: { id: pageId }, timestamp: 1, message: { mid: "m_self", text: "ดูบริการ" } }] },
    ] }), params);
    expect(eventCalls()).toHaveLength(0);
  });

  it("labels attachments and touches the window for postbacks without a mid", async () => {
    await POST(post(page([
      { sender: { id: psid }, timestamp: 1, message: { mid: "m_img", attachments: [{ type: "image", payload: { url: "https://x" } }] } },
      { sender: { id: psid }, timestamp: 2, postback: { payload: "GET_STARTED" } },
    ])), params);
    expect(eventCalls().map(([, args]) => [args.p_mid, args.p_body])).toEqual([["m_img", "ลูกค้าส่งรูปภาพ · เปิดใน Meta Business Suite เพื่อดู"], [null, null]]);
  });

  it("still acknowledges the webhook when the bot reply fails", async () => {
    vi.mocked(replyMessengerShopCard).mockRejectedValue(new Error("Graph down"));
    const response = await POST(post(page([{ sender: { id: psid }, timestamp: 1, postback: { mid: "m_fail", payload: "SERVICES" } }])), params);
    expect(response.status).toBe(200);
    await expect(runAfter()).resolves.toBeUndefined();
  });

  it("asks Meta to retry when storing an event fails", async () => {
    state.rpc.mockImplementation((name: string) => Promise.resolve(name === "messenger_app_secret" ? { data: secret, error: null } : { data: null, error: { message: "db" } }));
    const response = await POST(post(page([{ sender: { id: psid }, timestamp: 1, message: { mid: "m_db", text: "x" } }])), params);
    expect(response.status).toBe(503);
  });

  it("links the customer from a Get Started referral and from an m.me referral on an existing thread", async () => {
    const ref = signMessengerLink(linkSecret, shopId, customerId);
    const response = await POST(post(page([
      { sender: { id: psid }, timestamp: 1, postback: { payload: "GET_STARTED", referral: { ref, source: "SHORTLINK", type: "OPEN_THREAD" } } },
      { sender: { id: psid }, timestamp: 2, referral: { ref, source: "SHORTLINK", type: "OPEN_THREAD" } },
    ])), params);
    expect(response.status).toBe(200);
    expect(eventCalls().map(([, args]) => [args.p_mid, args.p_body, args.p_event_timestamp])).toEqual([[null, null, 1], [null, null, 2]]);
    expect(state.rpc.mock.calls.filter(([name]) => name === "link_messenger_customer").map(([, args]) => args)).toEqual([
      { p_shop: shopId, p_request: customerId, p_psid: psid },
      { p_shop: shopId, p_request: customerId, p_psid: psid },
    ]);
    await runAfter();
    expect(vi.mocked(replyMessengerLinked).mock.calls).toEqual([[shopId, psid, "ร้านมะลิ"], [shopId, psid, "ร้านมะลิ"]]);
    expect(vi.mocked(replyMessengerShopCard).mock.calls).toEqual([[shopId, psid, "services"]]);
  });

  it("only opens the window for refs that are forged, for another shop or without a link secret", async () => {
    await POST(post(page([
      { sender: { id: psid }, timestamp: 1, referral: { ref: signMessengerLink("x".repeat(32), shopId, customerId) } },
      { sender: { id: psid }, timestamp: 2, referral: { ref: signMessengerLink(linkSecret, "22222222-2222-4222-8222-222222222222", customerId) } },
      { sender: { id: psid }, timestamp: 3, referral: { ref: "ad-campaign" } },
    ])), params);
    vi.stubEnv("MESSENGER_LINK_SECRET", "");
    await POST(post(page([{ sender: { id: psid }, timestamp: 4, referral: { ref: signMessengerLink(linkSecret, shopId, customerId) } }])), params);
    expect(eventCalls()).toHaveLength(4);
    expect(state.rpc.mock.calls.filter(([name]) => name === "link_messenger_customer")).toHaveLength(0);
  });

  it("does not confirm links the database refused and asks Meta to retry on link errors", async () => {
    const ref = signMessengerLink(linkSecret, shopId, customerId);
    state.rpc.mockImplementation((name: string) => Promise.resolve(name === "messenger_app_secret" ? { data: secret, error: null } : { data: false, error: null }));
    expect((await POST(post(page([{ sender: { id: psid }, timestamp: 1, referral: { ref } }])), params)).status).toBe(200);
    await runAfter();
    expect(replyMessengerLinked).not.toHaveBeenCalled();
    state.rpc.mockImplementation((name: string) => Promise.resolve(name === "messenger_app_secret" ? { data: secret, error: null } : name === "link_messenger_customer" ? { data: null, error: { message: "db" } } : { data: false, error: null }));
    expect((await POST(post(page([{ sender: { id: psid }, timestamp: 1, referral: { ref } }])), params)).status).toBe(503);
  });

  it("rejects payloads that are not page events", async () => {
    expect((await POST(post({ object: "instagram", entry: [] }), params)).status).toBe(400);
    expect((await POST(post("not json"), params)).status).toBe(400);
  });
});
