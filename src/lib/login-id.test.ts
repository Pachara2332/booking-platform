import { describe, expect, it } from "vitest";
import { loginId, loginName, toAccountEmail, USERNAME_DOMAIN } from "./login-id";

const schema = loginId("bad");

describe("login id", () => {
  it("maps usernames to the internal account email and keeps real emails", () => {
    expect(schema.parse(" Mali.Owner ")).toBe(`mali.owner@${USERNAME_DOMAIN}`);
    expect(schema.parse("Owner@Example.com")).toBe("owner@example.com");
    expect(toAccountEmail("nr_staff-1")).toBe(`nr_staff-1@${USERNAME_DOMAIN}`);
  });

  it("rejects usernames that are too short, too long or use other characters", () => {
    for (const value of ["ab", "-mali", "mali.", "มะลิ", "mali owner", "a".repeat(33), "owner@", ""]) {
      expect(schema.safeParse(value).success).toBe(false);
    }
  });

  it("shows the username back for internal accounts only", () => {
    expect(loginName(`mali.owner@${USERNAME_DOMAIN}`)).toBe("mali.owner");
    expect(loginName("owner@example.com")).toBe("owner@example.com");
  });
});
