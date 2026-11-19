import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";

const state = vi.hoisted(() => ({ shop: vi.fn(), download: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: () => ({
  from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: state.shop }) }) }) }),
  storage: { from: () => ({ download: state.download }) },
}) }));

import { GET } from "./route";

describe("LINE shop logo", () => {
  beforeEach(() => { state.shop.mockReset(); state.download.mockReset(); });

  it("converts an oversized WebP shop logo to a supported PNG", async () => {
    const original = await sharp({ create: { width: 1500, height: 1200, channels: 3, background: "red" } }).webp().toBuffer();
    state.shop.mockResolvedValue({ data: { logo_path: "shop/logo.webp" }, error: null });
    state.download.mockResolvedValue({ data: new Blob([new Uint8Array(original)]), error: null });
    const response = await GET(new Request("https://example.test"), { params: Promise.resolve({ slug: "shop" }) });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    const metadata = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
    expect(metadata.format).toBe("png");
    expect(metadata.width).toBeLessThanOrEqual(1024);
    expect(metadata.height).toBeLessThanOrEqual(1024);
  });

  it("does not return an image for an unavailable shop", async () => {
    state.shop.mockResolvedValue({ data: null, error: null });
    const response = await GET(new Request("https://example.test"), { params: Promise.resolve({ slug: "missing" }) });
    expect(response.status).toBe(404);
    expect(state.download).not.toHaveBeenCalled();
  });
});
