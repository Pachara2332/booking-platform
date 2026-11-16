import "server-only";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { env } from "@/lib/env";
import { authCookieOptions, REMEMBER_COOKIE, rememberFrom } from "@/lib/supabase/cookies";

export async function supabaseServer(remember?: boolean) {
  const cookieStore = await cookies();
  const keep = remember ?? rememberFrom(cookieStore.get(REMEMBER_COOKIE)?.value);
  return createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => cookieStore.set(name, value, authCookieOptions(options, keep)));
        } catch {}
      },
    },
  });
}
