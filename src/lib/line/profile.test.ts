import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { getLineProfile } from "./profile";

describe("LINE profile", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("returns LINE display name and profile image", async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ displayName: "ลูกค้า", pictureUrl: "https://profile.line-scdn.net/example" }) });
    vi.stubGlobal("fetch", fetcher);
    expect(await getLineProfile("token", `U${"a".repeat(32)}`)).toEqual({ displayName: "ลูกค้า", pictureUrl: "https://profile.line-scdn.net/example" });
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("does not expose non-LINE image URLs or send invalid user IDs", async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ displayName: "ลูกค้า", pictureUrl: "https://example.com/image" }) });
    vi.stubGlobal("fetch", fetcher);
    expect(await getLineProfile("token", `U${"a".repeat(32)}`)).toEqual({ displayName: "ลูกค้า", pictureUrl: null });
    expect(await getLineProfile("token", "invalid")).toBeNull();
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("accepts the Messaging API profile image host used by LINE", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ displayName: "ลูกค้า", pictureUrl: "https://obs.line-apps.com/profile/image" }) }));
    expect(await getLineProfile("token", `U${"a".repeat(32)}`)).toEqual({ displayName: "ลูกค้า", pictureUrl: "https://obs.line-apps.com/profile/image" });
  });

  it("rejects an untrusted host resembling a LINE domain", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ displayName: "ลูกค้า", pictureUrl: "https://obs.line-apps.com.example.com/image" }) }));
    expect(await getLineProfile("token", `U${"a".repeat(32)}`)).toEqual({ displayName: "ลูกค้า", pictureUrl: null });
  });

  it("falls back when LINE is unavailable", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    expect(await getLineProfile("token", `U${"a".repeat(32)}`)).toBeNull();
  });
});
