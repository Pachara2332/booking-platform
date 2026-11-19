import "server-only";

export type LineProfile = { displayName: string; pictureUrl: string | null };

export async function getLineProfile(token: string, userId: string, signal = AbortSignal.timeout(3000)): Promise<LineProfile | null> {
  if (!/^U[0-9a-f]{32}$/.test(userId)) return null;
  try {
    const response = await fetch(`https://api.line.me/v2/bot/profile/${userId}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal,
    });
    if (!response.ok) return null;
    const body = await response.json();
    if (typeof body.displayName !== "string" || !body.displayName.trim()) return null;
    let pictureUrl: string | null = null;
    if (typeof body.pictureUrl === "string") {
      try {
        const url = new URL(body.pictureUrl);
        if (url.protocol === "https:" && ["profile.line-scdn.net", "obs.line-apps.com"].includes(url.hostname) && !url.username && !url.password && !url.port) pictureUrl = url.toString();
      } catch {
        pictureUrl = null;
      }
    }
    return { displayName: body.displayName.slice(0, 200), pictureUrl };
  } catch {
    return null;
  }
}
