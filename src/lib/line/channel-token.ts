export async function verifyLineChannelToken(token: string, channelId: string, fetcher: typeof fetch = fetch) {
  try {
    const response = await fetcher("https://api.line.me/v2/oauth/verify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ access_token: token }),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return false;
    const data = await response.json();
    return data.client_id === channelId && typeof data.expires_in === "number" && data.expires_in > 0;
  } catch {
    return false;
  }
}
