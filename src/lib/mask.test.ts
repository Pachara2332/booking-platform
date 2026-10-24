import { describe, expect, it } from "vitest";
import { maskEmail } from "./mask";

describe("maskEmail", () => {
  it("keeps only the first two characters and the domain", () => {
    expect(maskEmail("mrpacharawongsasri@gmail.com")).toBe("mr***@gmail.com");
    expect(maskEmail("a@b.co")).toBe("a***@b.co");
  });
});
