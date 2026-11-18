import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ shop: null as Record<string, unknown> | null, props: [] as Record<string, unknown>[] }));
const EVENT = "eeeeeeee-0000-4000-8000-000000000001";

vi.mock("server-only", () => ({}));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => createElement("a", { href }, children) }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("not found"); } }));
vi.mock("@/lib/customer", () => ({ savedContactFor: async () => null }));
vi.mock("@/lib/shop-public", () => ({
  getPublicShop: async () => state.shop,
  getEventCatalog: async () => [{ id: EVENT, title: "แมตช์แดงเดือด", zones: [] }],
}));
vi.mock("../../event-flow", () => ({ EventFlow: (props: Record<string, unknown>) => (state.props.push(props), createElement("p", null, "FLOW")) }));

import EventPage from "./page";

const render = async (eventId: string) => renderToStaticMarkup(await EventPage({ params: Promise.resolve({ slug: "nr", eventId }) } as PageProps<"/s/[slug]/e/[eventId]">));

describe("event booking page", () => {
  beforeEach(() => {
    state.shop = { id: "s1", slug: "nr", type: "event", timezone: "Asia/Bangkok", cancel_before_hours: 2 };
    state.props = [];
  });

  it("opens the booking flow for that one event with a way back to all events", async () => {
    const out = await render(EVENT);
    expect(out).toContain('href="/s/nr"');
    expect(out).toContain('href="/s/nr/me"');
    expect(state.props[0]).toMatchObject({ slug: "nr", event: { id: EVENT }, cancelHours: 2 });
  });

  it("is not found for other events, bad ids and non-event shops", async () => {
    await expect(render("eeeeeeee-0000-4000-8000-000000000009")).rejects.toThrow("not found");
    await expect(render("not-a-uuid")).rejects.toThrow("not found");
    state.shop = { ...state.shop, type: "salon" };
    await expect(render(EVENT)).rejects.toThrow("not found");
  });
});
