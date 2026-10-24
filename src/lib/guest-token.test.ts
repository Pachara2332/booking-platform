import { describe, expect, it } from "vitest";
import { decodeGuest, encodeGuest } from "./guest-token";

const SECRET = "x".repeat(32);
const ID = "3f2b8c1e-1d2a-4c3b-9e8f-0a1b2c3d4e5f";

describe("guest token", () => {
  it("round-trips a signed id", () => {
    expect(decodeGuest(encodeGuest(ID, SECRET), SECRET)).toBe(ID);
  });

  it("rejects tampered, foreign and malformed tokens", () => {
    const token = encodeGuest(ID, SECRET);
    expect(decodeGuest(token.replace(ID, "3f2b8c1e-1d2a-4c3b-9e8f-000000000000"), SECRET)).toBeNull();
    expect(decodeGuest(token, "y".repeat(32))).toBeNull();
    expect(decodeGuest("not-a-token", SECRET)).toBeNull();
    expect(decodeGuest(undefined, SECRET)).toBeNull();
  });
});
