import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");
const tokens = Object.fromEntries([...css.matchAll(/--color-([a-z-]+):\s*(#[0-9a-fA-F]{6});/g)].map((m) => [m[1], m[2]]));

const EXPECTED = {
  shell: "#53627d", "shell-raised": "#65748f", canvas: "#f3f5f9", line: "#dde3ec", perforation: "#cdd5e1",
  ink: "#1f2a3d", muted: "#55627a", brand: "#2b63e3", "brand-strong": "#1d4fc4", "brand-soft": "#e6edfb",
  attention: "#b3331c", "ok-soft": "#e3f4ec", "ok-ink": "#0f5c3f",
};

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function resolve(value: string) {
  return value.startsWith("#") ? value : tokens[value];
}

function filesUsingBrandToken(dir: string): string[] {
  const pattern = /\b(?:bg|text|border|ring|outline|accent|fill|stroke|from|via|to|divide|decoration)-brand\b/;
  const walk = (path: string): string[] => statSync(path).isDirectory() ? readdirSync(path).flatMap((name) => walk(join(path, name))) : [path];
  return walk(dir).filter((file) => pattern.test(readFileSync(file, "utf8"))).map((file) => file.split("\\").join("/")).sort();
}

describe("back-office theme tokens", () => {
  it("defines every spec colour token", () => {
    for (const [name, hex] of Object.entries(EXPECTED)) expect(tokens[name]?.toLowerCase(), name).toBe(hex);
  });

  it("keeps text pairings at 4.5:1 or better", () => {
    const pairs = [
      ["#ffffff", "shell"], ["#ffffff", "shell-raised"], ["#ffffff", "brand"], ["#ffffff", "attention"],
      ["ink", "#ffffff"], ["ink", "canvas"], ["muted", "#ffffff"], ["muted", "canvas"],
      ["brand-strong", "brand-soft"], ["ok-ink", "ok-soft"], ["attention", "#ffffff"], ["brand", "canvas"],
    ];
    for (const [fg, bg] of pairs) {
      expect(resolve(fg), fg).toBeDefined();
      expect(resolve(bg), bg).toBeDefined();
      expect(contrast(resolve(fg), resolve(bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("defines the three radii", () => {
    expect(css).toMatch(/--radius-panel:\s*14px/);
    expect(css).toMatch(/--radius-ticket:\s*12px/);
    expect(css).toMatch(/--radius-control:\s*10px/);
  });

  it("keeps the platform brand token out of customer pages", () => {
    expect(filesUsingBrandToken("src/app/s")).toEqual(["src/app/s/[slug]/me/phone-membership.tsx"]);
  });
});
