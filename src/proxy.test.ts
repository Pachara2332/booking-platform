import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

type Adapter = { getAll: () => { name: string; value: string }[]; setAll: (list: { name: string; value: string; options: { maxAge?: number; path?: string } }[]) => void };

const state = vi.hoisted(() => ({ user: null as { id: string } | null, refresh: false }));

vi.mock("@supabase/ssr", () => ({
  createServerClient: (_url: string, _key: string, { cookies }: { cookies: Adapter }) => ({
    auth: {
      getUser: async () => {
        if (state.refresh) cookies.setAll([{ name: "sb-test-auth-token", value: "fresh", options: { path: "/", maxAge: 34_560_000 } }]);
        return { data: { user: state.user } };
      },
    },
  }),
}));

import { config, proxy } from "./proxy";

function request(path: string, cookie = "") {
  return new NextRequest(`http://localhost${path}`, { headers: cookie ? { cookie } : {} });
}

describe("proxy", () => {
  beforeEach(() => {
    state.user = null;
    state.refresh = false;
  });

  it("passes the customer page path on without checking the session", async () => {
    state.user = { id: "u1" };
    state.refresh = true;
    const response = await proxy(request("/s/mali-hair/e/abc?x=1", "x-pathname=spoof"));
    expect(config.matcher).toContain("/s/:path*");
    expect(response.headers.get("x-middleware-request-x-pathname")).toBe("/s/mali-hair/e/abc?x=1");
    expect(response.cookies.get("sb-test-auth-token")).toBeUndefined();
  });

  it("overrides a client supplied path header on back-office pages", async () => {
    state.user = { id: "u1" };
    const response = await proxy(new NextRequest("http://localhost/dashboard/shop-a/check-in?code=AB12", { headers: { "x-pathname": "/evil" } }));
    expect(response.headers.get("x-middleware-request-x-pathname")).toBe("/dashboard/shop-a/check-in?code=AB12");
  });

  it("covers the login page", () => {
    expect(config.matcher).toContain("/login");
  });

  it("sends a signed-in user from the login page to the requested back-office page", async () => {
    state.user = { id: "u1" };
    const response = await proxy(request("/login?next=/dashboard/shop-a"));
    expect(response.status).toBe(307);
    expect(new URL(response.headers.get("location")!).pathname).toBe("/dashboard/shop-a");
  });

  it("keeps the query string of the requested back-office page", async () => {
    state.user = { id: "u1" };
    const response = await proxy(request(`/login?next=${encodeURIComponent("/dashboard/shop-a/inbox?channel=messenger")}`));
    const location = new URL(response.headers.get("location")!);
    expect(location.pathname).toBe("/dashboard/shop-a/inbox");
    expect(location.searchParams.get("channel")).toBe("messenger");
  });

  it("does not loop when next points back at the login page", async () => {
    state.user = { id: "u1" };
    const response = await proxy(request("/login?next=/login"));
    expect(new URL(response.headers.get("location")!).pathname).toBe("/dashboard");
  });

  it("keeps refreshed session cookies on the login redirect", async () => {
    state.user = { id: "u1" };
    state.refresh = true;
    const response = await proxy(request("/login"));
    expect(response.cookies.get("sb-test-auth-token")?.value).toBe("fresh");
  });

  it("lets the sign-in form post through when a session already exists", async () => {
    state.user = { id: "u1" };
    const response = await proxy(new NextRequest("http://localhost/login", { method: "POST" }));
    expect(response.headers.get("location")).toBeNull();
  });

  it("shows the login page when nobody is signed in", async () => {
    const response = await proxy(request("/login?next=/dashboard"));
    expect(response.headers.get("location")).toBeNull();
  });

  it("still sends anonymous back-office visits to the login page", async () => {
    const response = await proxy(request("/dashboard"));
    const location = new URL(response.headers.get("location")!);
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.get("next")).toBe("/dashboard");
  });

  it("refreshes a not-remembered session for twelve idle hours only", async () => {
    state.user = { id: "u1" };
    state.refresh = true;
    const response = await proxy(request("/dashboard", "remember_login=0"));
    expect(response.cookies.get("sb-test-auth-token")?.maxAge).toBe(43_200);
  });

  it("keeps the long lifetime for remembered sessions", async () => {
    state.user = { id: "u1" };
    state.refresh = true;
    const response = await proxy(request("/dashboard"));
    expect(response.cookies.get("sb-test-auth-token")?.maxAge).toBe(34_560_000);
  });
});
