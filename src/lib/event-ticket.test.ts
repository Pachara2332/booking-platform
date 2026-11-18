import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { ticketCheckInUrl, ticketQrDataUrl, ticketToShow } from "./event-ticket";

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

describe("ticket shown in the back office", () => {
  const rows = ["confirmed", "arrived", "pending_payment", "cancelled", "no_show"].map((status, i) => ({ id: `r${i}`, status }));

  it("shows tickets only for confirmed or checked-in reservations", () => {
    expect(ticketToShow(rows, "r0")?.status).toBe("confirmed");
    expect(ticketToShow(rows, "r1")?.status).toBe("arrived");
    for (const id of ["r2", "r3", "r4", "missing", undefined, ["r0"]]) expect(ticketToShow(rows, id)).toBeUndefined();
  });
});
