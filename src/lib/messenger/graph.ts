import { createHmac } from "node:crypto";

export const GRAPH_URL = "https://graph.facebook.com/v27.0";

type Outcome = { outcome: "sent" | "retry" | "failed"; error: string | null };

function graphUrl(path: string, token: string, appSecret: string, params: Record<string, string> = {}) {
  const url = new URL(`${GRAPH_URL}/${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  url.searchParams.set("appsecret_proof", createHmac("sha256", appSecret).update(token).digest("hex"));
  return url;
}

async function graphCode(response: Response) {
  try {
    const body = await response.json();
    return typeof body?.error?.code === "number" ? body.error.code as number : null;
  } catch {
    return null;
  }
}

async function graphRequest(url: URL, token: string, init: RequestInit, fetcher: typeof fetch, timeoutMs: number) {
  const response = await fetcher(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.body ? { "Content-Type": "application/json" } : {}) },
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (response.ok) return response;
  const code = await graphCode(response);
  throw new Error(`Messenger API failed (${response.status}${code === null ? "" : ` code ${code}`})`);
}

export async function sendMessenger(token: string, appSecret: string, psid: string, message: unknown, fetcher: typeof fetch = fetch, messagingType: "RESPONSE" | "UPDATE" = "RESPONSE"): Promise<Outcome> {
  try {
    const response = await fetcher(graphUrl("me/messages", token, appSecret), {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ recipient: { id: psid }, messaging_type: messagingType, message }),
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    if (response.ok) return { outcome: "sent", error: null };
    const code = await graphCode(response);
    if (response.status === 429 || response.status >= 500 || code === 4 || code === 613) {
      return { outcome: "retry", error: `Messenger HTTP ${response.status}${code === null ? "" : ` code ${code}`}` };
    }
    if (code === 10) return { outcome: "failed", error: "Messenger: outside 24-hour reply window" };
    if (code === 551) return { outcome: "failed", error: "Messenger: customer is not receiving messages" };
    return { outcome: "failed", error: `Messenger HTTP ${response.status}${code === null ? "" : ` code ${code}`}` };
  } catch {
    return { outcome: "retry", error: "Messenger network error" };
  }
}

export async function verifyPageToken(token: string, appSecret: string, pageId: string, fetcher: typeof fetch = fetch) {
  try {
    const response = await graphRequest(graphUrl("me", token, appSecret, { fields: "id" }), token, { method: "GET" }, fetcher, 5000);
    const body = await response.json();
    return body?.id === pageId;
  } catch {
    return false;
  }
}

export async function subscribePage(token: string, appSecret: string, pageId: string, fetcher: typeof fetch = fetch) {
  await graphRequest(graphUrl(`${encodeURIComponent(pageId)}/subscribed_apps`, token, appSecret, { subscribed_fields: "messages,messaging_postbacks,messaging_referrals" }), token, { method: "POST" }, fetcher, 10000);
}

export async function setMessengerProfile(token: string, appSecret: string, profile: unknown, fetcher: typeof fetch = fetch) {
  await graphRequest(graphUrl("me/messenger_profile", token, appSecret), token, { method: "POST", body: JSON.stringify(profile) }, fetcher, 10000);
}

export type MessengerProfile = { displayName: string; pictureUrl: string | null };

export async function getMessengerProfile(token: string, appSecret: string, psid: string, signal = AbortSignal.timeout(3000), fetcher: typeof fetch = fetch): Promise<MessengerProfile | null> {
  if (!/^\d{5,30}$/.test(psid)) return null;
  try {
    const response = await fetcher(graphUrl(psid, token, appSecret, { fields: "name,profile_pic" }), {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal,
    });
    if (!response.ok) return null;
    const body = await response.json();
    if (typeof body?.name !== "string" || !body.name.trim()) return null;
    let pictureUrl: string | null = null;
    if (typeof body.profile_pic === "string") {
      try {
        const url = new URL(body.profile_pic);
        if (url.protocol === "https:" && /(^|\.)(fbcdn\.net|fbsbx\.com)$/.test(url.hostname) && !url.username && !url.password && !url.port) pictureUrl = url.toString();
      } catch {
        pictureUrl = null;
      }
    }
    return { displayName: body.name.slice(0, 200), pictureUrl };
  } catch {
    return null;
  }
}
