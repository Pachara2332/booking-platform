import { describe, expect, it } from "vitest";
import { bahtToSatang, formatBaht } from "./money";
import { availableStarts, zonedTime } from "./booking/availability";
import { checkSlip } from "./slip";

describe("money", () => {
  it("converts and formats without float drift", () => {
    expect(bahtToSatang(0.1 + 0.2)).toBe(30);
    expect(bahtToSatang(1800)).toBe(180000);
    expect(formatBaht(180000)).toBe("฿1,800");
    expect(formatBaht(5050)).toBe("฿50.50");
    expect(() => bahtToSatang(-1)).toThrow();
  });
});

describe("availability", () => {
  const base = {
    date: "2030-01-01",
    timeZone: "Asia/Bangkok",
    opens: "10:00",
    closes: "13:00",
    stepMin: 60,
    now: new Date("2029-12-31T00:00:00Z"),
  };

  it("converts shop-local time to UTC", () => {
    expect(zonedTime("2030-01-01", "10:00", "Asia/Bangkok").toISOString()).toBe("2030-01-01T03:00:00.000Z");
    expect(zonedTime("2030-07-01", "10:00", "Europe/London").toISOString()).toBe("2030-07-01T09:00:00.000Z");
  });

  it("only offers starts where the whole service fits before closing", () => {
    const starts = availableStarts({ ...base, durationMin: 120, busy: [] }).map((d) => d.toISOString());
    expect(starts).toEqual(["2030-01-01T03:00:00.000Z", "2030-01-01T04:00:00.000Z"]);
  });

  it("skips slots that overlap busy time but allows back-to-back", () => {
    const busy = [{ start: new Date("2030-01-01T04:00:00Z"), end: new Date("2030-01-01T05:00:00Z") }];
    const starts = availableStarts({ ...base, durationMin: 60, busy }).map((d) => d.toISOString());
    expect(starts).toEqual(["2030-01-01T03:00:00.000Z", "2030-01-01T05:00:00.000Z"]);
  });

  it("respects lead time from now", () => {
    const starts = availableStarts({ ...base, durationMin: 60, busy: [], now: new Date("2030-01-01T03:30:00Z"), leadMin: 30 });
    expect(starts.map((d) => d.toISOString())).toEqual(["2030-01-01T04:00:00.000Z", "2030-01-01T05:00:00.000Z"]);
  });

  it("keeps an overnight pickup window open through the following midnight", () => {
    const starts = availableStarts({
      ...base,
      date: "2030-01-06",
      opens: "18:00",
      closes: "02:00",
      durationMin: 60,
      stepMin: 60,
      busy: [],
      now: new Date("2030-01-06T08:00:00Z"),
    });
    expect(starts.map((d) => d.toISOString())).toEqual([
      "2030-01-06T11:00:00.000Z",
      "2030-01-06T12:00:00.000Z",
      "2030-01-06T13:00:00.000Z",
      "2030-01-06T14:00:00.000Z",
      "2030-01-06T15:00:00.000Z",
      "2030-01-06T16:00:00.000Z",
      "2030-01-06T17:00:00.000Z",
      "2030-01-06T18:00:00.000Z",
    ]);
  });

  it("treats an explicitly all-day schedule as a full local day", () => {
    const starts = availableStarts({
      ...base,
      date: "2030-01-06",
      opens: "00:00",
      closes: "00:00",
      allDay: true,
      durationMin: 60,
      stepMin: 60,
      busy: [],
      now: new Date("2030-01-05T17:00:00Z"),
    });
    expect(starts).toHaveLength(24);
    expect(starts.at(-1)?.toISOString()).toBe("2030-01-06T16:00:00.000Z");
  });
});

describe("slip check", () => {
  const expected = { amountSatang: 20000, receiverAccount: "081-234-5678", notBefore: new Date("2030-01-01T00:00:00Z") };
  const slip = { transRef: "TX1", amountSatang: 20000, receiverAccount: "081-234-5678", transferredAt: new Date("2030-01-01T01:00:00Z") };

  it("accepts a matching slip", () => {
    expect(checkSlip(slip, expected).ok).toBe(true);
  });

  it("rejects wrong amount, receiver, age and unreadable slips", () => {
    expect(checkSlip({ ...slip, amountSatang: 19999 }, expected)).toMatchObject({ ok: false, reason: "amount_mismatch" });
    expect(checkSlip({ ...slip, receiverAccount: "xxx-xxx-9999" }, expected)).toMatchObject({ ok: false, reason: "wrong_receiver" });
    expect(checkSlip({ ...slip, receiverAccount: "" }, expected)).toMatchObject({ ok: false, reason: "receiver_unverified" });
    expect(checkSlip({ ...slip, receiverAccount: "66812345678" }, expected).ok).toBe(true);
    expect(checkSlip({ ...slip, receiverAccount: "5678" }, expected)).toMatchObject({ ok: false, reason: "wrong_receiver" });
    expect(checkSlip({ ...slip, transferredAt: new Date("2029-12-31T00:00:00Z") }, expected)).toMatchObject({ ok: false, reason: "too_old" });
    expect(checkSlip({ error: "blurry" }, expected)).toMatchObject({ ok: false, reason: "unreadable" });
    expect(checkSlip({ error: "duplicate_slip" }, expected)).toMatchObject({ ok: false, reason: "duplicate_slip" });
  });
});
