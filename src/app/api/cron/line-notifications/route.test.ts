import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const state = vi.hoisted(() => ({
  notifications: vi.fn(),
  replies: vi.fn(),
  messengerNotifications: vi.fn(),
  messengerReplies: vi.fn(),
  photoCleanup: vi.fn(),
  slipCleanup: vi.fn(),
  purge: vi.fn(),
}));

vi.mock("@/lib/booking/reference-photo-retention", () => ({ cleanupBookingReferencePhotos: state.photoCleanup }));
vi.mock("@/lib/line/outbox", () => ({ processLineNotifications: state.notifications, processLineReplies: state.replies }));
vi.mock("@/lib/messenger/outbox", () => ({ processMessengerNotifications: state.messengerNotifications, processMessengerReplies: state.messengerReplies }));
vi.mock("@/lib/payments/slip-retention", () => ({ cleanupExpiredSlips: state.slipCleanup }));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: () => ({ rpc: state.purge }) }));

import { GET } from "./route";

const secret = "x".repeat(32);

describe("LINE worker cron", () => {
  beforeEach(() => {
    vi.stubEnv("CRON_SECRET", secret);
    state.notifications.mockResolvedValue({ sent: 2 });
    state.replies.mockResolvedValue({ sent: 1 });
    state.messengerNotifications.mockResolvedValue({ sent: 7 });
    state.messengerReplies.mockResolvedValue({ sent: 5 });
    state.photoCleanup.mockResolvedValue({ deleted: 3 });
    state.slipCleanup.mockResolvedValue(2);
    state.purge.mockImplementation(async (fn: string) => ({ data: fn === "purge_line_inbox_messages" ? 4 : fn === "purge_messenger_inbox_messages" ? 6 : fn === "purge_auth_events" ? 8 : 1, error: null }));
  });

  it("runs notification, reply, and retention jobs in the same scheduled request", async () => {
    const request = new NextRequest("https://example.test/api/cron/line-notifications", {
      headers: { authorization: `Bearer ${secret}` },
    });
    const response = await GET(request);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      notifications: { sent: 2 },
      replies: { sent: 1 },
      messengerNotifications: { sent: 7 },
      messengerReplies: { sent: 5 },
      cleanedPhotos: { deleted: 3 },
      cleanedSlips: 2,
      purged: 4,
      purgedMessenger: 6,
      anonymized: 1,
      purgedAuthEvents: 8,
    });
  });
});
