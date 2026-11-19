import { describe, expect, it } from "vitest";
import type { ErrorEvent } from "@sentry/nextjs";
import { scrubEvent, sentryOptions } from "./sentry";

describe("scrubEvent", () => {
  it("drops request cookies, headers, body, query and user, and masks phone numbers", () => {
    const event = scrubEvent({
      type: undefined,
      user: { ip_address: "1.2.3.4" },
      message: "lookup 0812345678 failed",
      request: {
        url: "https://example.com/s/shop/me?phone=0812345678",
        cookies: { guest: "x" },
        headers: { authorization: "Bearer x" },
        data: { phone: "0812345678" },
        query_string: "phone=0812345678",
      },
      exception: { values: [{ type: "Error", value: "duplicate +66812345678 and 66912345678" }] },
    } as ErrorEvent);

    expect(event.user).toBeUndefined();
    expect(event.request).toEqual({ url: "https://example.com/s/shop/me" });
    expect(event.message).toBe("lookup [phone] failed");
    expect(event.exception?.values?.[0].value).toBe("duplicate [phone] and [phone]");
  });

  it("keeps PII off by default", () => {
    expect(sentryOptions("https://k@o.ingest.sentry.io/1")).toMatchObject({ sendDefaultPii: false, maxBreadcrumbs: 0 });
  });
});
