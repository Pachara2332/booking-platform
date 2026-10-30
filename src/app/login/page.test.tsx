import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

vi.mock("@/components/brand", () => ({ BrandMark: () => createElement("span", null, "Queue Desk") }));
vi.mock("@/components/icons", () => ({ Icon: () => createElement("span") }));
vi.mock("./login-form", () => ({ LoginForm: () => createElement("form") }));

import LoginPage from "./page";

it("explains that the shop reviews and confirms deposit slips", async () => {
  const html = renderToStaticMarkup(await LoginPage({ params: Promise.resolve({}), searchParams: Promise.resolve({}) }));
  expect(html).toContain("ร้านตรวจสลิปและยืนยันยอดเอง");
  expect(html).not.toContain("ตรวจสลิปอัตโนมัติ");
});
