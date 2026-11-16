import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { safeNext } from "@/lib/safe-next";
import { authCookieOptions, REMEMBER_COOKIE, rememberFrom } from "@/lib/supabase/cookies";

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const remember = rememberFrom(request.cookies.get(REMEMBER_COOKIE)?.value);
  const written: { name: string; value: string; options: Parameters<typeof response.cookies.set>[2] }[] = [];
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => {
          const next = authCookieOptions(options, remember);
          written.push({ name, value, options: next });
          response.cookies.set(name, value, next);
        });
      },
    },
  });
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const isLogin = request.nextUrl.pathname === "/login";
  if (isLogin && (!user || request.method !== "GET")) return response;
  if (!user || isLogin) {
    const url = new URL(user ? safeNext(request.nextUrl.searchParams.get("next")) : "/login", request.url);
    if (!user) url.searchParams.set("next", request.nextUrl.pathname);
    const redirect = NextResponse.redirect(url);
    written.forEach(({ name, value, options }) => redirect.cookies.set(name, value, options));
    return redirect;
  }
  return response;
}

export const config = {
  matcher: ["/dashboard/:path*", "/admin/:path*", "/account/:path*", "/login"],
};
