import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  shop: { id: "shop-1", slug: "sample-shop", type: "salon", deposits_enabled: true } as { id: string; slug: string; type: string; deposits_enabled: boolean },
  customer: { id: "customer-1", display_name: "May", phone: "0990094187" as string | null, phone_verified_at: null },
  store: { set: vi.fn(), delete: vi.fn() },
  upsertCustomer: vi.fn(),
  rpcError: null as { message: string } | null,
  rpcCalls: [] as unknown[][],
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => state.store }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ allow: async () => true, RATE_LIMITED: "rate limited" }));
vi.mock("@/lib/booking/reference-photo", () => ({ readReferencePhoto: vi.fn() }));
vi.mock("@/lib/customer", () => ({
  GUEST_COOKIE: "guest",
  rememberContactCookie: (id: string) => `remember_contact_${id}`,
  findCustomer: async () => state.customer,
  upsertCustomer: state.upsertCustomer,
}));
vi.mock("@/lib/shop-public", () => ({
  addDays: vi.fn(),
  bookableDates: vi.fn(),
  getBookingCatalog: vi.fn(),
  localDate: vi.fn(),
  slotsFor: vi.fn(),
  getPublicShop: async () => state.shop,
}));
vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: () => ({
    from: () => ({ select: () => ({ eq() { return this; }, maybeSingle: async () => ({ data: { accepts_reference_photo: false }, error: null }) }) }),
    rpc: (...args: unknown[]) => (state.rpcCalls.push(args), { single: async () => (state.rpcError ? { data: null, error: state.rpcError } : { data: { id: "b1", code: "A1", status: "confirmed", staff_id: "s1", queue_no: 7 }, error: null }) }),
  }),
}));

import { book, forgetThisDevice, placeOrder } from "./actions";

const SERVICE = "11111111-1111-4111-8111-111111111111";
const STAFF = "22222222-2222-4222-8222-222222222222";
const ITEM = "33333333-3333-4333-8333-333333333333";

function bookingForm(fields: Record<string, string>) {
  const data = new FormData();
  Object.entries({ serviceId: SERVICE, staffId: STAFF, startsAt: "2030-01-02T03:00:00.000Z", name: "May", phone: "", consent: "true", ...fields }).forEach(([k, v]) => data.set(k, v));
  return data;
}

function order(extra: Record<string, unknown>) {
  return { pickupAt: "2030-01-02T03:00:00.000Z", items: [{ menuItemId: ITEM, qty: 1 }], name: "May", phone: "", consent: true, ...extra };
}

describe("remembered customer contact", () => {
  beforeEach(() => {
    state.shop = { id: "shop-1", slug: "sample-shop", type: "salon", deposits_enabled: true };
    state.customer.phone = "0990094187";
    state.store.set.mockReset();
    state.store.delete.mockReset();
    state.upsertCustomer.mockReset().mockResolvedValue("customer-1");
    state.rpcError = null;
    state.rpcCalls = [];
  });

  it("books with the phone on file when the customer keeps saved details", async () => {
    const result = await book("sample-shop", bookingForm({ useSavedPhone: "true" }));
    expect(result.ok).toBe(true);
    expect(state.upsertCustomer).toHaveBeenCalledWith("shop-1", "May", "0990094187");
  });

  it("asks for a phone when saved details have no phone on file", async () => {
    state.customer.phone = null;
    const result = await book("sample-shop", bookingForm({ useSavedPhone: "true" }));
    expect(result.ok).toBe(false);
    expect(result.ok ? null : result.errors?.phone).toBeTruthy();
    expect(state.upsertCustomer).not.toHaveBeenCalled();
  });

  it("ignores the phone on file unless saved details are chosen", async () => {
    await book("sample-shop", bookingForm({ phone: "0811111111" }));
    expect(state.upsertCustomer).toHaveBeenCalledWith("shop-1", "May", "0811111111");
  });

  it("remembers the details after a successful booking when asked", async () => {
    await book("sample-shop", bookingForm({ phone: "0811111111", rememberContact: "true" }));
    expect(state.store.set).toHaveBeenCalledWith("remember_contact_shop-1", "1", expect.objectContaining({ httpOnly: true, path: "/", sameSite: "lax", maxAge: 60 * 60 * 24 * 365 }));
  });

  it("forgets the details after a successful booking when not asked", async () => {
    await book("sample-shop", bookingForm({ phone: "0811111111" }));
    expect(state.store.delete).toHaveBeenCalledWith("remember_contact_shop-1");
    expect(state.store.set).not.toHaveBeenCalled();
  });

  it("does not change the remember choice when the booking fails", async () => {
    state.rpcError = { message: "slot taken" };
    await book("sample-shop", bookingForm({ phone: "0811111111", rememberContact: "true" }));
    expect(state.store.set).not.toHaveBeenCalled();
    expect(state.store.delete).not.toHaveBeenCalled();
  });

  it("places an order with the phone on file and remembers when asked", async () => {
    state.shop = { id: "shop-1", slug: "sample-shop", type: "food", deposits_enabled: true };
    const result = await placeOrder("sample-shop", order({ useSavedPhone: true, rememberContact: true }));
    expect(result.ok).toBe(true);
    expect(state.upsertCustomer).toHaveBeenCalledWith("shop-1", "May", "0990094187");
    expect(state.store.set).toHaveBeenCalledWith("remember_contact_shop-1", "1", expect.objectContaining({ httpOnly: true }));
  });

  it("sends chosen options and the line note for the server to price", async () => {
    state.shop = { id: "shop-1", slug: "sample-shop", type: "food", deposits_enabled: true };
    const choice = "44444444-4444-4444-8444-444444444444";
    const result = await placeOrder("sample-shop", order({ phone: "0811111111", items: [{ menuItemId: ITEM, qty: 2, choiceIds: [choice], note: " no peanuts " }, { menuItemId: ITEM, qty: 1 }] }));
    expect(result.ok).toBe(true);
    expect(state.rpcCalls[0]).toEqual(["create_order", expect.objectContaining({
      p_items: [{ menu_item_id: ITEM, qty: 2, choice_ids: [choice], note: "no peanuts" }, { menu_item_id: ITEM, qty: 1, choice_ids: [], note: "" }],
    })]);
  });

  it("rejects a line note over the limit before calling the database", async () => {
    state.shop = { id: "shop-1", slug: "sample-shop", type: "food", deposits_enabled: true };
    const result = await placeOrder("sample-shop", order({ phone: "0811111111", items: [{ menuItemId: ITEM, qty: 1, note: "x".repeat(141) }] }));
    expect(result.ok).toBe(false);
    expect(state.rpcCalls).toHaveLength(0);
  });

  it("forgets this device by dropping the guest identity and the opt-in", async () => {
    const result = await forgetThisDevice("sample-shop");
    expect(result.ok).toBe(true);
    expect(state.store.delete).toHaveBeenCalledWith("guest");
    expect(state.store.delete).toHaveBeenCalledWith("remember_contact_shop-1");
  });
});
