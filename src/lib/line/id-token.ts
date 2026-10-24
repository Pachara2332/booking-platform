type LineIdentity = { userId: string; expiresAt: number };

export function lineCookieName(shopId: string) {
  return `line_${shopId}`;
}

export async function verifyLineIdToken(token: string, channelId: string, fetcher: typeof fetch = fetch): Promise<LineIdentity | null> {
  if (!token || token.length > 4096 || !/^\d{8,20}$/.test(channelId)) return null;
  const response = await fetcher("https://api.line.me/oauth2/v2.1/verify", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ id_token: token, client_id: channelId }),
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) return null;
  const payload: unknown = await response.json();
  if (!payload || typeof payload !== "object") return null;
  const result = payload as Record<string, unknown>;
  const now = Math.floor(Date.now() / 1000);
  if (result.iss !== "https://access.line.me" || result.aud !== channelId || typeof result.sub !== "string" || !/^U[0-9a-f]{32}$/.test(result.sub)) return null;
  if (typeof result.exp !== "number" || result.exp <= now || typeof result.iat !== "number" || result.iat > now + 300) return null;
  return { userId: result.sub, expiresAt: result.exp };
}
