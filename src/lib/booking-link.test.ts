import { describe, expect, it, vi } from "vitest";
import { shareOrCopyBookingLink } from "./booking-link";

describe("shareOrCopyBookingLink", () => {
  it("shares the booking URL when native sharing is available", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const copy = vi.fn().mockResolvedValue(undefined);

    await expect(shareOrCopyBookingLink("Soi 7", "https://example.test/s/soi-7", { share, copy })).resolves.toBe("shared");
    expect(share).toHaveBeenCalledWith({ title: "Soi 7", url: "https://example.test/s/soi-7" });
    expect(copy).not.toHaveBeenCalled();
  });

  it("copies the booking URL when native sharing is unavailable", async () => {
    const copy = vi.fn().mockResolvedValue(undefined);

    await expect(shareOrCopyBookingLink("Soi 7", "https://example.test/s/soi-7", { copy })).resolves.toBe("copied");
    expect(copy).toHaveBeenCalledWith("https://example.test/s/soi-7");
  });

  it("copies the booking URL when native sharing fails", async () => {
    const share = vi.fn().mockRejectedValue(new Error("share unavailable"));
    const copy = vi.fn().mockResolvedValue(undefined);

    await expect(shareOrCopyBookingLink("Soi 7", "https://example.test/s/soi-7", { share, copy })).resolves.toBe("copied");
    expect(copy).toHaveBeenCalledWith("https://example.test/s/soi-7");
  });

  it("does not copy when the customer cancels native sharing", async () => {
    const error = { name: "AbortError" };
    const share = vi.fn().mockRejectedValue(error);
    const copy = vi.fn().mockResolvedValue(undefined);

    await expect(shareOrCopyBookingLink("Soi 7", "https://example.test/s/soi-7", { share, copy })).resolves.toBe("cancelled");
    expect(copy).not.toHaveBeenCalled();
  });
});
