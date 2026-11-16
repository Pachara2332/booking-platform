import { createBrowserClient } from "@supabase/ssr";
import { authCookieOptions, REMEMBER_COOKIE, rememberFrom } from "@/lib/supabase/cookies";

function decode(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function readCookies() {
  return document.cookie
    .split("; ")
    .filter(Boolean)
    .map((pair) => {
      const at = pair.indexOf("=");
      return { name: pair.slice(0, at), value: decode(pair.slice(at + 1)) };
    });
}

export function supabaseBrowser() {
  return createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: readCookies,
      setAll: (list) => {
        const remember = rememberFrom(readCookies().find((c) => c.name === REMEMBER_COOKIE)?.value);
        list.forEach(({ name, value, options }) => {
          const { path = "/", sameSite = "lax", maxAge } = authCookieOptions(options, remember);
          const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${path}`, `SameSite=${String(sameSite).replace(/^./, (c) => c.toUpperCase())}`];
          if (maxAge !== undefined) parts.push(`Max-Age=${maxAge}`);
          if (location.protocol === "https:") parts.push("Secure");
          document.cookie = parts.join("; ");
        });
      },
    },
  });
}
