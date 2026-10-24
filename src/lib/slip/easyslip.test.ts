import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { readEasySlip, verifyEasySlipSettings } from "./easyslip";

const image = new Uint8Array([1, 2, 3]);
const response = {
  success: true,
  data: {
    isDuplicate: false,
    matchedAccount: { bankNumber: "123-4-56789-0" },
    amountInSlip: 200.5,
    rawSlip: { transRef: "TX-123", date: "2032-01-01T10:00:00+07:00" },
  },
};

describe("EasySlip provider", () => {
  it("accepts only the configured receiver bank account", async () => {
    const fetcher = vi.fn().mockImplementation(async () => Response.json(response));
    const verified = await readEasySlip(image, "slip.jpg", "test-key", "1234567890", "0812345678", fetcher);
    expect(verified).toMatchObject({ transRef: "TX-123", amountSatang: 20050, receiverAccount: "0812345678" });
    expect(fetcher).toHaveBeenCalledWith("https://api.easyslip.com/v2/verify/bank", expect.objectContaining({ method: "POST" }));
    const body = fetcher.mock.calls[0][1].body as FormData;
    expect(body.get("matchAccount")).toBe("true");
    expect(body.get("checkDuplicate")).toBe("true");
    expect(await readEasySlip(image, "slip.jpg", "test-key", "9999999999", "0812345678", fetcher)).toEqual({ error: "wrong_receiver" });
  });

  it("rejects duplicate and malformed verification results", async () => {
    const duplicate = vi.fn().mockResolvedValue(Response.json({ ...response, data: { ...response.data, isDuplicate: true } }));
    const masked = vi.fn().mockResolvedValue(Response.json({ ...response, data: { ...response.data, matchedAccount: { bankNumber: "xxx-x-56789-0" } } }));
    const malformed = vi.fn().mockResolvedValue(Response.json({ ...response, data: { ...response.data, amountInSlip: 200.505 } }));
    expect(await readEasySlip(image, "slip.jpg", "test-key", "1234567890", "0812345678", duplicate)).toEqual({ error: "duplicate_slip" });
    expect(await readEasySlip(image, "slip.jpg", "test-key", "1234567890", "0812345678", masked)).toEqual({ error: "wrong_receiver" });
    expect(await readEasySlip(image, "slip.jpg", "test-key", "1234567890", "0812345678", malformed)).toEqual({ error: "provider_unavailable" });
  });

  it("keeps provider outages distinct from invalid images", async () => {
    const outage = vi.fn().mockResolvedValue(new Response(null, { status: 503 }));
    const invalid = vi.fn().mockResolvedValue(new Response(null, { status: 404 }));
    expect(await readEasySlip(image, "slip.jpg", "test-key", "1234567890", "0812345678", outage)).toEqual({ error: "provider_unavailable" });
    expect(await readEasySlip(image, "slip.jpg", "test-key", "1234567890", "0812345678", invalid)).toEqual({ error: "unreadable" });
    expect(await readEasySlip(image, "slip.heic", "test-key", "1234567890", "0812345678", invalid)).toEqual({ error: "unsupported_image" });
  });

  it("requires the API key branch to have the configured receiver account", async () => {
    const listed = vi.fn().mockImplementation(async () => Response.json({ success: true, data: { total: 1, items: [{ bankNumber: "123-4-56789-0" }] } }));
    expect(await verifyEasySlipSettings("test-key", "1234567890", listed)).toBe(true);
    expect(await verifyEasySlipSettings("test-key", "9999999999", listed)).toBe(false);
    expect(listed).toHaveBeenCalledWith("https://api.easyslip.com/v2/bank-accounts?limit=100", expect.objectContaining({ headers: { Authorization: "Bearer test-key" } }));
    const shared = vi.fn().mockResolvedValue(Response.json({ success: true, data: { total: 2, items: [{ bankNumber: "123-4-56789-0" }, { bankNumber: "9999999999" }] } }));
    expect(await verifyEasySlipSettings("test-key", "1234567890", shared)).toBe(false);
  });
});
