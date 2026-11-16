import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

vi.mock("@/components/brand", () => ({ BrandMark: () => createElement("span", null, "Queue Desk") }));
vi.mock("@/components/icons", () => ({ Icon: () => createElement("span") }));
vi.mock("./actions", () => ({ signIn: async () => ({}) }));

import LoginPage from "./page";

async function render() {
  return renderToStaticMarkup(await LoginPage({ params: Promise.resolve({}), searchParams: Promise.resolve({}) }));
}

it("explains that the shop reviews and confirms deposit slips", async () => {
  const html = await render();
  expect(html).toContain("ร้านตรวจสลิปและยืนยันยอดเอง");
  expect(html).not.toContain("ตรวจสลิปอัตโนมัติ");
});

it("offers a remember-me choice that is ticked by default", async () => {
  const html = await render();
  expect(html).toMatch(/<input[^>]*type="checkbox"[^>]*name="remember"[^>]*checked=""/);
  expect(html).toContain("เอาติ๊กออกถ้าใช้เครื่องร่วมกับคนอื่น");
  expect(html).toContain("จดจำฉันไว้บนเครื่องนี้");
});

it("links to the back-office privacy notice", async () => {
  expect(await render()).toContain('href="/privacy"');
});
