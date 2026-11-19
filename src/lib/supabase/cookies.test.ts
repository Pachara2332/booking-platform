import { describe, expect, it } from "vitest";
import { authCookieOptions, IDLE_SECONDS, REMEMBER_COOKIE, rememberFrom } from "./cookies";

describe("auth cookie lifetime", () => {
  const base = { path: "/", sameSite: "lax" as const, maxAge: 34_560_000 };

  it("keeps the long lifetime when the device is remembered", () => {
    expect(authCookieOptions(base, true)).toEqual(base);
  });

  it("limits the cookie to twelve idle hours when not remembered", () => {
    expect(authCookieOptions(base, false)).toEqual({ ...base, maxAge: 43_200 });
    expect(IDLE_SECONDS).toBe(43_200);
  });

  it("keeps cookie deletions as deletions when not remembered", () => {
    expect(authCookieOptions({ ...base, maxAge: 0 }, false).maxAge).toBe(0);
  });

  it("leaves options without a lifetime untouched", () => {
    const sessionOnly: { path: string; maxAge?: number } = { path: "/" };
    expect(authCookieOptions(sessionOnly, false)).toEqual({ path: "/" });
  });

  it("treats only the explicit opt-out value as not remembered", () => {
    expect(REMEMBER_COOKIE).toBe("remember_login");
    expect(rememberFrom("0")).toBe(false);
    expect(rememberFrom(undefined)).toBe(true);
    expect(rememberFrom("1")).toBe(true);
  });
});
