import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/env", () => ({ privacyEnv: () => ({ PRIVACY_OPERATOR_NAME: "Queue Desk Co.", PRIVACY_CONTACT_EMAIL: "privacy@example.com" }) }));

import TermsPage from "./page";

it("names the provider, marks the draft and says the platform does not hold shop money", async () => {
  const html = renderToStaticMarkup(await TermsPage());
  expect(html).toContain("Queue Desk Co.");
  expect(html).toContain('href="mailto:privacy@example.com"');
  expect(html).toContain("ฉบับร่าง");
  expect(html).toContain("ไม่รับ ไม่ถือ และไม่โอนเงินแทนร้าน");
  expect(html).toContain("กฎหมายไทย");
});
