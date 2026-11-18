import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: vi.fn() }));

import { movedPath } from "./shop-redirect";

describe("movedPath", () => {
  it("keeps the rest of the path and query", () => {
    expect(movedPath("/s/old-shop/e/123?x=1", "s", "old-shop", "new-shop")).toBe("/s/new-shop/e/123?x=1");
    expect(movedPath("/s/old-shop?ref=line", "s", "old-shop", "new-shop")).toBe("/s/new-shop?ref=line");
    expect(movedPath("/dashboard/old-shop/check-in?code=AB12", "dashboard", "old-shop", "new-shop")).toBe("/dashboard/new-shop/check-in?code=AB12");
  });

  it("falls back to the shop root when the path is missing or belongs to another slug", () => {
    expect(movedPath(null, "s", "old-shop", "new-shop")).toBe("/s/new-shop");
    expect(movedPath("/s/old-shop-2/me", "s", "old-shop", "new-shop")).toBe("/s/new-shop");
    expect(movedPath("/elsewhere", "s", "old-shop", "new-shop")).toBe("/s/new-shop");
  });
});
