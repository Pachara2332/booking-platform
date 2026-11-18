import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => createElement("a", { href, ...rest }, children) }));
vi.mock("next/image", () => ({ default: ({ alt }: { alt: string }) => createElement("img", { alt }) }));
vi.mock("@/app/login/actions", () => ({ signOut: async () => {} }));
vi.mock("./account-menu", () => ({ AccountMenu: () => createElement("div", null, "ACCOUNT") }));

import { AdminShell } from "./admin-header";

describe("platform admin shell", () => {
  it("frames admin pages with both destinations and marks the current one", () => {
    const out = renderToStaticMarkup(<AdminShell active="log"><p>PAGE</p></AdminShell>);
    expect(out).toContain("Super admin");
    expect(out).toContain('href="/admin"');
    expect(out).toContain('href="/admin/auth-log"');
    expect(out).toContain('href="/admin/admins"');
    expect(out).toMatch(/<header[^>]*>[\s\S]*ACCOUNT[\s\S]*<\/header>/);
    expect(out).toMatch(/<main[^>]*>[\s\S]*PAGE[\s\S]*<\/main>/);
    const current = [...out.matchAll(/<a[^>]*aria-current="page"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => m[1]);
    expect(current).toHaveLength(1);
    expect(current[0]).toContain("ประวัติเข้าระบบ");
  });

  it("does not apply merchant text sizing", () => {
    expect(renderToStaticMarkup(<AdminShell active="shops"><p>PAGE</p></AdminShell>)).not.toContain("data-merchant-ui");
  });
});
