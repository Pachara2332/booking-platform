import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({ SLIPOK_API_KEY: "test-key" as string | undefined, SLIPOK_BRANCH_ID: "12345" as string | undefined }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ serverEnv: () => env }));

import { slipok } from "./slipok";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);
const HEIC = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]);
const ctx = { shopId: "s", expectedSatang: 10_000, receiverAccount: "0812345678", fileName: "slip.jpg" };

const okBody = {
  success: true,
  data: {
    success: true,
    message: "✅",
    transRef: "015092101524BPM04213 ",
    transDate: "20261121",
    transTime: "10:15:07",
    amount: 1250.5,
    sender: { displayName: "นาย ก", proxy: { type: null, value: null }, account: { type: "BANKAC", value: "xxx-x-x0209-x" } },
    receiver: { displayName: "ร้าน", proxy: { type: "MSISDN", value: "081xxx5678" }, account: { type: "BANKAC", value: "xxx-x-x3109-x" } },
  },
};

function respond(status: number, body: unknown) {
  const fetchMock = vi.fn(async (...args: [string, RequestInit]) => { void args; return new Response(JSON.stringify(body), { status }); });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

beforeEach(() => {
  env.SLIPOK_API_KEY = "test-key";
  env.SLIPOK_BRANCH_ID = "12345";
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("SlipOK provider", () => {
  it("posts the image with the API key header to the branch endpoint and maps the slip", async () => {
    const fetchMock = respond(200, okBody);
    await expect(slipok.read(JPEG, ctx)).resolves.toEqual({
      transRef: "015092101524BPM04213",
      amountSatang: 125_050,
      receiverAccount: "081xxx5678",
      transferredAt: new Date("2026-11-21T03:15:07.000Z"),
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.slipok.com/api/line/apikey/12345");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "x-authorization": "test-key" });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    const file = (init.body as FormData).get("files") as File;
    expect(file.type).toBe("image/jpeg");
    expect((init.body as FormData).has("log")).toBe(false);
    expect((init.body as FormData).has("amount")).toBe(false);
  });

  it("prefers transTimestamp and normalizes international MSISDN proxies", async () => {
    respond(200, { ...okBody, data: { ...okBody.data, transTimestamp: "2026-11-21T03:00:00.000Z", receiver: { proxy: { type: "MSISDN", value: "xxx-xxx-xx5678" } } } });
    await expect(slipok.read(JPEG, ctx)).resolves.toMatchObject({ receiverAccount: "xxxxxx5678", transferredAt: new Date("2026-11-21T03:00:00.000Z") });
  });

  it("leaves the receiver empty when the slip shows only a bank account", async () => {
    respond(200, { ...okBody, data: { ...okBody.data, receiver: { proxy: { type: "", value: "" }, account: { type: "BANKAC", value: "xxx-x-x5678-x" } } } });
    await expect(slipok.read(JPEG, ctx)).resolves.toMatchObject({ receiverAccount: "" });
  });

  it.each([
    [400, 1004, "provider_unavailable"],
    [401, 1002, "provider_unavailable"],
    [400, 1007, "unreadable"],
    [400, 1008, "unreadable"],
    [400, 1006, "unreadable"],
    [400, 1012, "duplicate_slip"],
    [400, 1014, "wrong_receiver"],
    [400, 1009, "provider_failed"],
    [400, 1010, "provider_failed"],
    [400, 1005, "unsupported_image"],
    [400, 4242, "provider_failed"],
    [502, 1007, "provider_failed"],
  ])("maps HTTP %i code %i to %s", async (status, code, error) => {
    respond(status, { code, message: "x" });
    await expect(slipok.read(JPEG, ctx)).resolves.toEqual({ error });
  });

  it("treats network failures, timeouts and non-JSON bodies as provider_failed", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new DOMException("timed out", "TimeoutError"); }));
    await expect(slipok.read(JPEG, ctx)).resolves.toEqual({ error: "provider_failed" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { status: 200 })));
    await expect(slipok.read(JPEG, ctx)).resolves.toEqual({ error: "provider_failed" });
  });

  it("treats a success body without usable slip data as provider_failed", async () => {
    respond(200, { success: true, data: { ...okBody.data, amount: "1250.50" } });
    await expect(slipok.read(JPEG, ctx)).resolves.toEqual({ error: "provider_failed" });
    respond(200, { success: true, data: { ...okBody.data, transRef: "" } });
    await expect(slipok.read(JPEG, ctx)).resolves.toEqual({ error: "provider_failed" });
  });

  it("refuses images SlipOK cannot read without calling the API", async () => {
    const fetchMock = respond(200, okBody);
    await expect(slipok.read(HEIC, ctx)).resolves.toEqual({ error: "unsupported_image" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports provider_unavailable without calling the API when keys are missing", async () => {
    const fetchMock = respond(200, okBody);
    env.SLIPOK_BRANCH_ID = undefined;
    await expect(slipok.read(JPEG, ctx)).resolves.toEqual({ error: "provider_unavailable" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
