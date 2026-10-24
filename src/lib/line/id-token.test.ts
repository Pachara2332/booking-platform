import { describe, expect, it } from "vitest";
import { verifyLineIdToken } from "./id-token";

const USER_ID = "Uaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

describe("LINE ID token verification", () => {
  it("uses the shop's LINE Login channel and accepts only the verified subject", async () => {
    let request: { url: string; body: string } | undefined;
    const fetcher = async (input: string | URL | Request, init?: RequestInit) => {
      request = { url: String(input), body: String(init?.body) };
      return Response.json({ iss: "https://access.line.me", sub: USER_ID, aud: "1234567890", exp: Math.floor(Date.now() / 1000) + 600, iat: Math.floor(Date.now() / 1000) - 1 });
    };
    const identity = await verifyLineIdToken("raw-id-token", "1234567890", fetcher as typeof fetch);
    expect(identity?.userId).toBe(USER_ID);
    expect(request?.url).toBe("https://api.line.me/oauth2/v2.1/verify");
    expect(new URLSearchParams(request?.body).get("client_id")).toBe("1234567890");
    expect(new URLSearchParams(request?.body).get("id_token")).toBe("raw-id-token");
  });

  it("rejects a token issued for another shop", async () => {
    const fetcher = async () => Response.json({ iss: "https://access.line.me", sub: USER_ID, aud: "9999999999", exp: Math.floor(Date.now() / 1000) + 600, iat: Math.floor(Date.now() / 1000) - 1 });
    expect(await verifyLineIdToken("raw-id-token", "1234567890", fetcher as typeof fetch)).toBeNull();
  });

  it("rejects expired, malformed, and LINE-rejected tokens", async () => {
    const expired = async () => Response.json({ iss: "https://access.line.me", sub: USER_ID, aud: "1234567890", exp: Math.floor(Date.now() / 1000) - 1, iat: Math.floor(Date.now() / 1000) - 100 });
    const malformed = async () => Response.json({ iss: "https://access.line.me", sub: "guest:123", aud: "1234567890", exp: Math.floor(Date.now() / 1000) + 600, iat: Math.floor(Date.now() / 1000) - 1 });
    const rejected = async () => Response.json({ error: "invalid_request" }, { status: 400 });
    expect(await verifyLineIdToken("raw-id-token", "1234567890", expired as typeof fetch)).toBeNull();
    expect(await verifyLineIdToken("raw-id-token", "1234567890", malformed as typeof fetch)).toBeNull();
    expect(await verifyLineIdToken("raw-id-token", "1234567890", rejected as typeof fetch)).toBeNull();
  });
});
