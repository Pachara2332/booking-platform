import { describe, expect, it } from "vitest";
import { generatePassword, newPasswordSchema } from "./password";

describe("password", () => {
  it("generates readable random passwords without ambiguous characters", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const p = generatePassword();
      expect(p).toMatch(/^[A-HJ-NP-Za-km-z2-9]{4}-[A-HJ-NP-Za-km-z2-9]{4}-[A-HJ-NP-Za-km-z2-9]{4}$/);
      seen.add(p);
    }
    expect(seen.size).toBe(200);
  });

  it("enforces length, letters and digits, and confirmation", () => {
    expect(newPasswordSchema.safeParse({ password: "short1", confirm: "short1" }).success).toBe(false);
    expect(newPasswordSchema.safeParse({ password: "onlyletters", confirm: "onlyletters" }).success).toBe(false);
    expect(newPasswordSchema.safeParse({ password: "goodpass123", confirm: "goodpass124" }).success).toBe(false);
    expect(newPasswordSchema.safeParse({ password: "goodpass123", confirm: "goodpass123" }).success).toBe(true);
  });
});
