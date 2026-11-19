import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Select } from "./form";

const options = [createElement("option", { key: "a", value: "a" }, "เอ"), createElement("option", { key: "b", value: "b" }, "บี")];

describe("Select", () => {
  it("keeps the native select and its props with the shared brand styling", () => {
    const html = renderToStaticMarkup(createElement(Select, { id: "role", name: "role", defaultValue: "b", required: true }, options));
    expect(html).toMatch(/<select[^>]*id="role"[^>]*name="role"[^>]*required=""/);
    expect(html).toContain("focus:border-brand");
    expect(html).toContain("appearance-none");
    expect(html).toMatch(/<option value="b" selected="">บี<\/option>/);
    expect(html).toContain('aria-hidden="true"');
  });

  it("has a borderless inline variant for filters inside a labelled box", () => {
    const html = renderToStaticMarkup(createElement(Select, { variant: "inline", "aria-label": "กรอง", value: "a", onChange: () => {} }, options));
    expect(html).toContain("bg-transparent");
    expect(html).not.toContain("border-zinc-300");
    expect(html).toContain('aria-label="กรอง"');
  });
});
