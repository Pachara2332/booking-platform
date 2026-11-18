import { z } from "zod";

export const USERNAME_DOMAIN = "users.queuedesk.invalid";
const USERNAME = /^[a-z0-9](?:[a-z0-9._-]{1,30}[a-z0-9])$/;
const SUFFIX = `@${USERNAME_DOMAIN}`;

export function toAccountEmail(login: string) {
  const value = login.trim().toLowerCase();
  return value.includes("@") ? value : `${value}${SUFFIX}`;
}

export function loginName(email: string) {
  return email.endsWith(SUFFIX) ? email.slice(0, -SUFFIX.length) : email;
}

export const loginId = (message: string) =>
  z
    .string()
    .trim()
    .toLowerCase()
    .refine((v) => (v.includes("@") ? z.string().email().safeParse(v).success : USERNAME.test(v)), message)
    .transform(toAccountEmail);
