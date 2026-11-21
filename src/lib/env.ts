import { z } from "zod";

export const env = z
  .object({
    NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
    NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
  })
  .parse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });

export function serverEnv() {
  return z
    .object({
      SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
      SLIP_PROVIDER: z.enum(["mock", "manual", "slipok"]).default("manual"),
      SLIPOK_API_KEY: z.string().optional(),
      SLIPOK_BRANCH_ID: z.string().optional(),
      CUSTOMER_SESSION_SECRET: z.string().min(32),
    })
    .parse(process.env);
}

export function privacyEnv() {
  return z
    .object({
      PRIVACY_OPERATOR_NAME: z.string().trim().min(1),
      PRIVACY_CONTACT_EMAIL: z.string().email(),
    })
    .parse({ PRIVACY_OPERATOR_NAME: process.env.PRIVACY_OPERATOR_NAME, PRIVACY_CONTACT_EMAIL: process.env.PRIVACY_CONTACT_EMAIL });
}
