import { beforeEach, describe, expect, it, vi } from "vitest";

describe("privacyEnv", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
  });

  it("returns the operator name and contact email", async () => {
    vi.stubEnv("PRIVACY_OPERATOR_NAME", "Queue Desk Co.");
    vi.stubEnv("PRIVACY_CONTACT_EMAIL", "privacy@example.com");
    const { privacyEnv } = await import("./env");
    expect(privacyEnv()).toEqual({ PRIVACY_OPERATOR_NAME: "Queue Desk Co.", PRIVACY_CONTACT_EMAIL: "privacy@example.com" });
  });

  it("refuses to run without a real operator name", async () => {
    vi.stubEnv("PRIVACY_OPERATOR_NAME", "  ");
    vi.stubEnv("PRIVACY_CONTACT_EMAIL", "privacy@example.com");
    const { privacyEnv } = await import("./env");
    expect(() => privacyEnv()).toThrow();
  });

  it("refuses to run without a valid contact email", async () => {
    vi.stubEnv("PRIVACY_OPERATOR_NAME", "Queue Desk Co.");
    vi.stubEnv("PRIVACY_CONTACT_EMAIL", "");
    const { privacyEnv } = await import("./env");
    expect(() => privacyEnv()).toThrow();
  });
});
