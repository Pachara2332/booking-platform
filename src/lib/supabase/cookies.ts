export const REMEMBER_COOKIE = "remember_login";
export const IDLE_SECONDS = 12 * 60 * 60;

export function rememberFrom(value: string | undefined) {
  return value !== "0";
}

export function authCookieOptions<T extends { maxAge?: number }>(options: T, remember: boolean): T {
  return remember || !options.maxAge ? options : { ...options, maxAge: IDLE_SECONDS };
}
