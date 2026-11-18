import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ user: null as unknown }));

vi.mock("server-only", () => ({}));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => createElement("a", { href, ...rest }, children) }));
vi.mock("next/image", () => ({ default: ({ src, alt }: { src: string; alt: string }) => createElement("img", { src, alt }) }));
vi.mock("@/app/login/actions", () => ({ signOut: async () => {} }));
vi.mock("@/lib/supabase/server", () => ({ supabaseServer: async () => ({ auth: { getUser: async () => ({ data: { user: state.user } }) } }) }));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: () => ({ storage: { from: () => ({ getPublicUrl: (path: string) => ({ data: { publicUrl: `https://cdn.test/${path}` } }) }) } }) }));

import { AccountMenu } from "./account-menu";

const ID = "11111111-1111-4111-8111-111111111111";
const FILE = "22222222-2222-4222-8222-222222222222";

describe("account menu", () => {
  beforeEach(() => {
    state.user = { id: ID, email: "nr.owner@users.queuedesk.invalid", user_metadata: {} };
  });

  it("shows the username, profile, password and sign-out links", async () => {
    const out = renderToStaticMarkup((await AccountMenu())!);
    expect(out).toContain("nr.owner");
    expect(out).not.toContain("queuedesk.invalid");
    expect(out).toContain('href="/account/profile"');
    expect(out).toContain('href="/account/password"');
    expect(out).toContain("ออกจากระบบ");
  });

  it("uses the display name and the user's own avatar only", async () => {
    state.user = { id: ID, email: "nr.owner@users.queuedesk.invalid", user_metadata: { display_name: "พี่นิค", avatar_path: `${ID}/${FILE}.webp` } };
    const out = renderToStaticMarkup((await AccountMenu())!);
    expect(out).toContain("พี่นิค");
    expect(out).toContain(`https://cdn.test/${ID}/${FILE}.webp`);
    state.user = { id: ID, email: "a@b.co", user_metadata: { avatar_path: `33333333-3333-4333-8333-333333333333/${FILE}.webp` } };
    expect(renderToStaticMarkup((await AccountMenu())!)).not.toContain("cdn.test");
  });

  it("renders nothing without a signed-in user", async () => {
    state.user = null;
    expect(await AccountMenu()).toBeNull();
  });
});
