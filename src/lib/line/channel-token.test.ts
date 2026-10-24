import { describe, expect, it, vi } from "vitest";
import { verifyLineChannelToken } from "./channel-token";

describe("LINE channel token", () => {
  it("accepts a valid token only for the matching channel", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ client_id: "1234567890", expires_in: 86400 }));
    expect(await verifyLineChannelToken("secret-token", "1234567890", fetcher)).toBe(true);
    expect(await verifyLineChannelToken("secret-token", "9876543210", fetcher)).toBe(false);
    expect(fetcher).toHaveBeenCalledWith("https://api.line.me/v2/oauth/verify", expect.objectContaining({
      method: "POST",
      body: new URLSearchParams({ access_token: "secret-token" }),
    }));
  });

  it("rejects expired tokens and LINE failures", async () => {
    const expired = vi.fn().mockResolvedValue(Response.json({ client_id: "1234567890", expires_in: 0 }));
    const rejected = vi.fn().mockResolvedValue(new Response(null, { status: 400 }));
    const unavailable = vi.fn().mockRejectedValue(new Error("network error"));
    expect(await verifyLineChannelToken("token", "1234567890", expired)).toBe(false);
    expect(await verifyLineChannelToken("token", "1234567890", rejected)).toBe(false);
    expect(await verifyLineChannelToken("token", "1234567890", unavailable)).toBe(false);
  });
});
