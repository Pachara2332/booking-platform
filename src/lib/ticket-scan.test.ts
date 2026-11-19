import { describe, expect, it } from "vitest";
import { ticketCodeFromScan } from "./ticket-scan";

describe("ticketCodeFromScan", () => {
  it("reads the code from the ticket check-in link or a bare code", () => {
    expect(ticketCodeFromScan("https://queue.example/dashboard/nr/check-in?code=A1B2C3D4E5")).toBe("A1B2C3D4E5");
    expect(ticketCodeFromScan(" a1b2c-3d4e5 ")).toBe("A1B2C3D4E5");
  });

  it("ignores other QR codes", () => {
    for (const text of ["https://example.com/", "https://queue.example/dashboard/nr/check-in?code=XYZ", "00020101021129370016A000000677010111", ""]) expect(ticketCodeFromScan(text)).toBeNull();
  });
});
