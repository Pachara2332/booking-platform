import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/env", () => ({ privacyEnv: () => ({ PRIVACY_OPERATOR_NAME: "Queue Desk Co.", PRIVACY_CONTACT_EMAIL: "privacy@example.com" }) }));

import PrivacyPage from "./page";

it("tells back-office users who controls their data and how to reach them", async () => {
  const html = renderToStaticMarkup(await PrivacyPage());
  expect(html).toContain("Queue Desk Co.");
  expect(html).toContain('href="mailto:privacy@example.com"');
  expect(html).toContain("บันทึกการเข้าระบบ");
  expect(html).toContain("12 ชั่วโมง");
  expect(html).toContain("400 วัน");
  expect(html).toContain("บันทึกการเข้าระบบ 1 ปี");
});
