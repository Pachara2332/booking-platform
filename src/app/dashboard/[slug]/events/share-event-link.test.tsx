import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ShareEventLink } from "./share-event-link";

describe("share event link", () => {
  it("renders the copy button and leaves native share to the browser", () => {
    const html = renderToStaticMarkup(<ShareEventLink path="/s/nr/e/e1" title="แมตช์แดงเดือด" />);
    expect(html).toContain("คัดลอกลิงก์งาน");
    expect(html).not.toContain("แชร์");
    expect(html).toContain('aria-live="polite"');
  });
});
