import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ConfirmButton } from "./confirm-dialog";

describe("ConfirmButton", () => {
  it("renders a closed, labelled, centered modal with cancel first and a red confirm", () => {
    const html = renderToStaticMarkup(<ConfirmButton title="ลบโซน?" description="ย้อนกลับไม่ได้" confirmLabel="ลบโซน" className="trigger" onConfirm={() => {}}>ลบ</ConfirmButton>);
    expect(html).toMatch(/^<button type="button" class="trigger">ลบ<\/button><dialog/);
    expect(html).not.toMatch(/<dialog[^>]* open/);
    const title = html.match(/aria-labelledby="([^"]+)"/)?.[1];
    const description = html.match(/aria-describedby="([^"]+)"/)?.[1];
    expect(html).toContain(`<h2 id="${title}"`);
    expect(html).toContain(`id="${description}"`);
    expect(html).toContain("m-auto");
    expect(html).toContain("h-fit");
    expect(html).toContain("max-w-[25rem]");
    expect(html).toContain("backdrop:bg-black/50");
    expect(html.indexOf("ยกเลิก")).toBeLessThan(html.indexOf(">ลบโซน<"));
    expect(html).toMatch(/<button type="button"[^>]*class="[^"]*bg-red-700[^"]*">ลบโซน<\/button>/);
  });

  it("submits the surrounding form with name and value when there is no onConfirm", () => {
    const html = renderToStaticMarkup(<form><ConfirmButton title="ยกเลิกงาน?" tone="brand" name="confirm" value="on">ยกเลิกงาน</ConfirmButton></form>);
    const submit = html.match(/<button type="submit"[^>]*>ยืนยัน<\/button>/)?.[0] ?? "";
    expect(submit).toContain('name="confirm"');
    expect(submit).toContain('value="on"');
    expect(submit).toContain("bg-[var(--brand,var(--color-brand))]");
    expect(html).not.toContain("aria-describedby");
  });
});
