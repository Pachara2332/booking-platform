import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ContactFields, emptyContact } from "./customer";

const saved = { name: "May", phoneMasked: "••• ••• 4187", phoneVerified: false, canForget: true };
const noop = () => {};

function render(props: Partial<Parameters<typeof ContactFields>[0]>) {
  return renderToStaticMarkup(createElement(ContactFields, { slug: "shop-a", saved: null, values: emptyContact(null), onChange: noop, ...props }));
}

describe("ContactFields", () => {
  it("starts empty and unremembered for a new customer", () => {
    expect(emptyContact(null)).toEqual({ name: "", phone: "", consent: false, remember: false, useSaved: false });
  });

  it("starts from saved details for a returning customer who opted in", () => {
    expect(emptyContact(saved)).toEqual({ name: "May", phone: "", consent: false, remember: true, useSaved: true });
  });

  it("shows saved details as a summary with the phone masked", () => {
    const html = render({ saved, values: emptyContact(saved), forget: createElement("button", null, "ไม่ใช่ฉัน") });
    expect(html).toContain("จองในชื่อ");
    expect(html).toContain("May");
    expect(html).toContain("••• ••• 4187");
    expect(html).toContain("เปลี่ยน");
    expect(html).toContain("ไม่ใช่ฉัน");
    expect(html).not.toContain("tel-national");
  });

  it("asks for name and phone when not using saved details", () => {
    const html = render({});
    expect(html).toContain('autoComplete="name"');
    expect(html).toContain("tel-national");
    expect(html).not.toContain("จองในชื่อ");
  });

  it("leaves the remember choice unticked unless the customer chose it", () => {
    expect(render({})).toMatch(/<input[^>]*name="rememberContact"(?![^>]*checked)[^>]*>/);
    expect(render({ values: { ...emptyContact(null), remember: true } })).toMatch(/<input[^>]*name="rememberContact"[^>]*checked=""/);
    expect(render({})).toContain("จำชื่อและเบอร์ไว้บนเครื่องนี้");
  });

  it("links the consent to the shop privacy notice in a new tab", () => {
    expect(render({})).toMatch(/<a[^>]*href="\/s\/shop-a\/privacy"[^>]*target="_blank"/);
  });
});
