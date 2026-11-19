import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { summarizeEvent } from "@/lib/event-summary";
import { EventSummaryPanel } from "./summary";

const zones = [{ id: "z1", name: "VIP", kind: "table" as const, table_count: 4, max_party_size: 8, deposit_satang: 50000, sort: 0 }];
const reservations = [{ zone_id: "z1", status: "confirmed", party_size: 4 }];
const payments = [{ status: "verified", paid_satang: 50000, reported_paid_satang: 50000, review_requested_at: null }];

describe("event summary panel", () => {
  it("shows money to owners only", () => {
    const summary = summarizeEvent(zones, reservations, payments as never);
    const owner = renderToStaticMarkup(<EventSummaryPanel showMoney summary={summary} zonePrices={{ z1: "฿500" }} />);
    const staff = renderToStaticMarkup(<EventSummaryPanel showMoney={false} summary={summary} zonePrices={{ z1: "฿500" }} />);
    expect(owner).toContain("รับเงินแล้ว");
    expect(staff).not.toContain("รับเงินแล้ว");
    expect(staff).toContain("เข้างานแล้ว");
  });
});
