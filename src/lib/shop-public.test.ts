import { afterEach, describe, expect, it, vi } from "vitest";
import type { PublicShop } from "./shop-public";

const state = vi.hoisted(() => ({ closureFrom: "", busy: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: () => ({
    rpc: state.busy,
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: () => query,
        gte: (_key: string, value: string) => { state.closureFrom = value; return query; },
        maybeSingle: async () => ({ data: table === "services" ? { duration_min: 30 } : table === "staff" ? { weekly_hours_enabled: false } : { staff_id: "staff-1" } }),
        then: (resolve: (value: { data: unknown[] }) => unknown) => Promise.resolve({
          data: table === "opening_hours" ? [{ weekday: 4, opens: "09:00", closes: "18:00" }, { weekday: 5, opens: "09:00", closes: "18:00" }] : [{ day: "2026-10-29" }].filter((day) => day.day >= state.closureFrom),
        }).then(resolve),
      };
      return query;
    },
  }),
}));

import { bookableDates, slotsFor } from "./shop-public";

describe("booking dates", () => {
  afterEach(() => vi.useRealTimers());

  it("loads closures from the shop's local date when UTC is still the previous day", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-28T18:00:00Z"));
    const dates = await bookableDates({ id: "shop-1", timezone: "Asia/Bangkok", booking_days_ahead: 1 } as PublicShop);
    expect(state.closureFrom).toBe("2026-10-29");
    expect(dates).toEqual([{ date: "2026-10-29", open: false }, { date: "2026-10-30", open: true }]);
  });

  it("does not offer slots on a closed day when UTC is already the next day", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-30T01:00:00Z"));
    state.busy.mockReset().mockResolvedValue({ data: [] });
    const shop = { id: "shop-1", timezone: "America/New_York", slot_step_min: 30, booking_lead_min: 0 } as PublicShop;
    expect(await slotsFor(shop, "service-1", "staff-1", "2026-10-29")).toEqual([]);
    expect(state.closureFrom).toBe("2026-10-29");
    expect(state.busy).not.toHaveBeenCalled();
  });
});
