import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const state = vi.hoisted(() => ({
  allow: vi.fn(),
  shop: vi.fn(),
  exportData: vi.fn(),
  createSignedUrls: vi.fn(),
}));

vi.mock("@/lib/rate-limit", () => ({ allow: state.allow }));
vi.mock("@/lib/shop-public", () => ({ getPublicShop: state.shop }));
vi.mock("@/lib/customer", () => ({ exportCustomerData: state.exportData }));
vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: () => ({ storage: { from: () => ({ createSignedUrls: state.createSignedUrls }) } }),
}));

import { GET } from "./route";

function request(slug = "mali-hair") {
  return new NextRequest(`https://example.test/api/customer/data-export?slug=${slug}`);
}

describe("customer data export route", () => {
  beforeEach(() => {
    state.allow.mockReset().mockResolvedValue(true);
    state.shop.mockReset().mockResolvedValue({ id: "shop-1", slug: "mali-hair", name: "Mali Hair Studio" });
    state.exportData.mockReset().mockResolvedValue({
      version: 1,
      shop: { name: "Mali Hair Studio", slug: "mali-hair" },
      reference_photos: [{ object_path: "shop/customer/photo.jpg", uploaded_at: "2026-10-25T00:00:00Z", booking_code: "ABC123" }],
    });
    state.createSignedUrls.mockReset().mockResolvedValue({ data: [{ error: null, signedUrl: "https://storage.test/signed/photo" }], error: null });
  });

  it("returns a no-store download and signs private reference photos", async () => {
    const response = await GET(request());
    const payload = await response.json();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("content-disposition")).toContain("attachment");
    expect(state.allow).toHaveBeenCalledWith("customer-export-ip");
    expect(state.exportData).toHaveBeenCalledWith("shop-1");
    expect(state.createSignedUrls).toHaveBeenCalledWith(["shop/customer/photo.jpg"], 3600);
    expect(payload.reference_photos[0].download_url).toBe("https://storage.test/signed/photo");
    expect(JSON.stringify(payload)).not.toContain("object_path");
  });

  it("returns the same not-found response when no customer data is available", async () => {
    state.exportData.mockResolvedValue(null);
    const response = await GET(request());
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "not_found" });
  });

  it("fails closed when the download rate limit is exhausted", async () => {
    state.allow.mockResolvedValue(false);
    const response = await GET(request());
    expect(response.status).toBe(429);
    expect(state.exportData).not.toHaveBeenCalled();
  });

  it("does not return an incomplete export when private photo signing fails", async () => {
    state.createSignedUrls.mockResolvedValue({ data: [{ error: "missing", signedUrl: null }], error: null });
    const response = await GET(request());
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "export_unavailable" });
  });
});
