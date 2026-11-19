import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Shell } from "./shell";

const html = (merchant?: boolean) => renderToStaticMarkup(
  <Shell top={<span>TOP</span>} nav={<span>NAV</span>} merchant={merchant}><p>BODY</p></Shell>,
);

describe("back-office shell", () => {
  it("puts each slot in its landmark", () => {
    const out = html();
    expect(out).toMatch(/<header[^>]*>[\s\S]*TOP[\s\S]*<\/header>/);
    expect(out).toMatch(/<aside[^>]*>[\s\S]*NAV[\s\S]*<\/aside>/);
    expect(out).toMatch(/<main[^>]*>[\s\S]*BODY[\s\S]*<\/main>/);
    expect(out.match(/<main/g)).toHaveLength(1);
  });

  it("marks merchant text sizing only when asked", () => {
    expect(html(true)).toContain("data-merchant-ui");
    expect(html()).not.toContain("data-merchant-ui");
  });
});
