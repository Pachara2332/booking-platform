import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { getMessengerProfile, sendMessenger, verifyPageToken } from "./graph";

const token = "EAAB-page-token-for-test-0000000000";
const secret = "0123456789abcdef0123456789abcdef";

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("Messenger Graph client", () => {
  it("sends a reply with the token in the header and an appsecret proof", async () => {
    const fetcher = vi.fn().mockResolvedValue(json(200, { message_id: "m_1" }));
    await expect(sendMessenger(token, secret, "2345678901234567", { text: "hi" }, fetcher)).resolves.toEqual({ outcome: "sent", error: null });
    const [url, init] = fetcher.mock.calls[0];
    expect(String(url)).toContain("https://graph.facebook.com/v27.0/me/messages");
    expect(String(url)).not.toContain(token);
    expect(new URL(String(url)).searchParams.get("appsecret_proof")).toBe(createHmac("sha256", secret).update(token).digest("hex"));
    expect(init.headers.Authorization).toBe(`Bearer ${token}`);
    expect(JSON.parse(init.body)).toEqual({ recipient: { id: "2345678901234567" }, messaging_type: "RESPONSE", message: { text: "hi" } });
  });

  it("marks proactive notifications as updates", async () => {
    const fetcher = vi.fn().mockResolvedValue(json(200, { message_id: "m_2" }));
    await sendMessenger(token, secret, "2345678901234567", { text: "hi" }, fetcher, "UPDATE");
    expect(JSON.parse(fetcher.mock.calls[0][1].body).messaging_type).toBe("UPDATE");
  });

  it("retries rate limits and server errors, fails window and block errors", async () => {
    const send = (response: Response | Error) => sendMessenger(token, secret, "2345678901234567", { text: "hi" }, vi.fn().mockImplementation(() => response instanceof Error ? Promise.reject(response) : Promise.resolve(response)));
    expect((await send(json(500, {}))).outcome).toBe("retry");
    expect((await send(json(400, { error: { code: 613 } }))).outcome).toBe("retry");
    expect((await send(new Error("network"))).outcome).toBe("retry");
    expect(await send(json(400, { error: { code: 10, error_subcode: 2018278 } }))).toEqual({ outcome: "failed", error: "Messenger: outside 24-hour reply window" });
    expect(await send(json(400, { error: { code: 551 } }))).toEqual({ outcome: "failed", error: "Messenger: customer is not receiving messages" });
    expect((await send(json(400, { error: { code: 100 } }))).outcome).toBe("failed");
  });

  it("accepts a page token only for the configured page", async () => {
    expect(await verifyPageToken(token, secret, "100200300400", vi.fn().mockResolvedValue(json(200, { id: "100200300400" })))).toBe(true);
    expect(await verifyPageToken(token, secret, "100200300400", vi.fn().mockResolvedValue(json(200, { id: "999" })))).toBe(false);
    expect(await verifyPageToken(token, secret, "100200300400", vi.fn().mockResolvedValue(json(400, { error: { code: 190 } })))).toBe(false);
  });

  it("keeps only Facebook-hosted HTTPS profile pictures", async () => {
    const profile = (body: unknown) => getMessengerProfile(token, secret, "2345678901234567", undefined, vi.fn().mockResolvedValue(json(200, body)));
    expect(await profile({ name: "Somchai", profile_pic: "https://platform-lookaside.fbsbx.com/p.jpg" })).toEqual({ displayName: "Somchai", pictureUrl: "https://platform-lookaside.fbsbx.com/p.jpg" });
    expect(await profile({ name: "Somchai", profile_pic: "https://evil.example/fbsbx.com.jpg" })).toEqual({ displayName: "Somchai", pictureUrl: null });
    expect(await profile({})).toBeNull();
    expect(await getMessengerProfile(token, secret, "../me")).toBeNull();
  });
});
