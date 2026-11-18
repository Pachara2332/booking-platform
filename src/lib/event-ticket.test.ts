import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { ticketCheckInUrl, ticketQrDataUrl } from "./event-ticket";

describe("event ticket QR", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("points the QR at the shop check-in page with the ticket code", async () => {
    vi.stubEnv("APP_BASE_URL", "https://queue.example");
    expect(ticketCheckInUrl("demo-nr-sports", "A1B2C3D4E5")).toBe("https://queue.example/dashboard/demo-nr-sports/check-in?code=A1B2C3D4E5");
    expect(await ticketQrDataUrl("demo-nr-sports", "A1B2C3D4E5")).toMatch(/^data:image\/png;base64,/);
  });

  it("falls back to the bare code without an app URL", () => {
    vi.stubEnv("APP_BASE_URL", "");
    expect(ticketCheckInUrl("demo-nr-sports", "A1B2C3D4E5")).toBe("A1B2C3D4E5");
  });
});
