import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  store: { set: vi.fn(), delete: vi.fn() },
  supabaseServer: vi.fn(),
  redirect: vi.fn((to: string) => {
    throw new Error(`redirect:${to}`);
  }),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => state.store }));
vi.mock("next/navigation", () => ({ redirect: state.redirect }));
vi.mock("@/lib/supabase/server", () => ({ supabaseServer: state.supabaseServer }));
vi.mock("@/lib/auth-log", () => ({ emailHash: () => "hash", logAuthEvent: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ allow: async () => true }));

import { signIn, signOut } from "./actions";

function client() {
  return {
    auth: {
      signInWithPassword: async () => ({ data: { user: { id: "u1" } }, error: null }),
      getUser: async () => ({ data: { user: { id: "u1", email: "a@b.co" } } }),
      signOut: vi.fn(),
    },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) }),
  };
}

function form(remember: boolean) {
  const data = new FormData();
  data.set("email", "owner@example.com");
  data.set("password", "correct horse battery");
  data.set("next", "/dashboard/shop-a");
  if (remember) data.set("remember", "on");
  return data;
}

describe("login remember choice", () => {
  beforeEach(() => {
    state.store.set.mockReset();
    state.store.delete.mockReset();
    state.supabaseServer.mockReset().mockImplementation(async () => client());
  });

  it("signs in with a short-lived session and marks the device when not remembered", async () => {
    await expect(signIn({}, form(false))).rejects.toThrow("redirect:/dashboard/shop-a");
    expect(state.supabaseServer).toHaveBeenCalledWith(false);
    expect(state.store.set).toHaveBeenCalledWith("remember_login", "0", expect.objectContaining({ httpOnly: false, path: "/", sameSite: "lax", maxAge: 400 * 24 * 60 * 60 }));
  });

  it("keeps the long session and clears the marker when remembered", async () => {
    await expect(signIn({}, form(true))).rejects.toThrow("redirect:/dashboard/shop-a");
    expect(state.supabaseServer).toHaveBeenCalledWith(true);
    expect(state.store.delete).toHaveBeenCalledWith("remember_login");
    expect(state.store.set).not.toHaveBeenCalled();
  });

  it("signs in with a username through the internal account email", async () => {
    const signInWithPassword = vi.fn(async () => ({ data: { user: { id: "u1" } }, error: null }));
    state.supabaseServer.mockImplementation(async () => ({ ...client(), auth: { ...client().auth, signInWithPassword } }));
    const data = form(true);
    data.set("email", " NR.Owner ");
    await expect(signIn({}, data)).rejects.toThrow("redirect:/dashboard/shop-a");
    expect(signInWithPassword).toHaveBeenCalledWith({ email: "nr.owner@users.queuedesk.invalid", password: "correct horse battery" });
    data.set("email", "ไม่ใช่ชื่อ");
    expect((await signIn({}, data)).errors?.email).toBeTruthy();
  });

  it("clears the marker on sign out", async () => {
    await expect(signOut()).rejects.toThrow("redirect:/login");
    expect(state.store.delete).toHaveBeenCalledWith("remember_login");
  });
});
