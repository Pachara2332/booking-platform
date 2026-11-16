import { beforeEach, describe, expect, it, vi } from "vitest";

type Adapter = { getAll: () => { name: string; value: string }[]; setAll: (list: { name: string; value: string; options: Record<string, unknown> }[]) => void };

const state = vi.hoisted(() => ({ adapter: null as Adapter | null, jar: "", writes: [] as string[] }));

vi.mock("@supabase/ssr", () => ({
  createBrowserClient: (_url: string, _key: string, options: { cookies: Adapter }) => {
    state.adapter = options.cookies;
    return {};
  },
}));

import { supabaseBrowser } from "./browser";

describe("browser auth cookies", () => {
  beforeEach(() => {
    state.writes = [];
    vi.stubGlobal("location", { protocol: "https:" });
    vi.stubGlobal("document", {
      get cookie() {
        return state.jar;
      },
      set cookie(value: string) {
        state.writes.push(value);
      },
    });
  });

  it("reads existing cookies", () => {
    state.jar = "a=1; sb-x-auth-token=base64-abc%3D";
    supabaseBrowser();
    expect(state.adapter!.getAll()).toEqual([{ name: "a", value: "1" }, { name: "sb-x-auth-token", value: "base64-abc=" }]);
  });

  it("keeps a cookie that is not URI-encoded instead of failing", () => {
    state.jar = "other=100%; a=1";
    supabaseBrowser();
    expect(state.adapter!.getAll()).toEqual([{ name: "other", value: "100%" }, { name: "a", value: "1" }]);
  });

  it("writes refreshed tokens for twelve idle hours on a not-remembered device", () => {
    state.jar = "remember_login=0";
    supabaseBrowser();
    state.adapter!.setAll([{ name: "sb-x-auth-token", value: "v", options: { path: "/", sameSite: "lax", maxAge: 34_560_000 } }]);
    expect(state.writes).toEqual(["sb-x-auth-token=v; Path=/; SameSite=Lax; Max-Age=43200; Secure"]);
  });

  it("keeps the long lifetime on a remembered device and still deletes cookies", () => {
    state.jar = "";
    supabaseBrowser();
    state.adapter!.setAll([
      { name: "sb-x-auth-token", value: "v", options: { path: "/", sameSite: "lax", maxAge: 34_560_000 } },
      { name: "sb-x-auth-token.1", value: "", options: { path: "/", sameSite: "lax", maxAge: 0 } },
    ]);
    expect(state.writes).toEqual([
      "sb-x-auth-token=v; Path=/; SameSite=Lax; Max-Age=34560000; Secure",
      "sb-x-auth-token.1=; Path=/; SameSite=Lax; Max-Age=0; Secure",
    ]);
  });
});
