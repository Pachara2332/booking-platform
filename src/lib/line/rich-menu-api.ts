import "server-only";

const apiUrl = "https://api.line.me/v2/bot";
const dataUrl = "https://api-data.line.me/v2/bot";

async function request(url: string, init: RequestInit, fetcher: typeof fetch, timeoutMs: number) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetcher(url, { ...init, signal: controller.signal });
    if (!response.ok) throw new Error(`LINE Rich Menu API failed (${response.status})`);
    return response;
  } catch (error) {
    if (controller.signal.aborted) throw new Error("LINE Rich Menu API request timed out");
    throw error instanceof Error && error.message.startsWith("LINE Rich Menu API failed")
      ? error
      : new Error("LINE Rich Menu API request failed");
  } finally {
    clearTimeout(timeout);
  }
}

export async function createLineRichMenu(token: string, menu: unknown, fetcher: typeof fetch = fetch, timeoutMs = 10_000) {
  const response = await request(`${apiUrl}/richmenu`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(menu),
  }, fetcher, timeoutMs);
  let result: { richMenuId?: unknown };
  try {
    result = await response.json();
  } catch {
    throw new Error("LINE Rich Menu API returned an invalid menu ID");
  }
  if (typeof result.richMenuId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(result.richMenuId)) {
    throw new Error("LINE Rich Menu API returned an invalid menu ID");
  }
  return result.richMenuId;
}

export async function findLineRichMenuByName(token: string, name: string, fetcher: typeof fetch = fetch, timeoutMs = 10_000) {
  const response = await request(`${apiUrl}/richmenu/list`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
  }, fetcher, timeoutMs);
  let result: { richmenus?: unknown };
  try {
    result = await response.json();
  } catch {
    throw new Error("LINE Rich Menu API returned an invalid menu list");
  }
  if (!Array.isArray(result.richmenus)) throw new Error("LINE Rich Menu API returned an invalid menu list");
  const matches = result.richmenus.filter((menu): menu is { richMenuId: string; name: string } =>
    typeof menu === "object" && menu !== null && "name" in menu && menu.name === name && "richMenuId" in menu
      && typeof menu.richMenuId === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(menu.richMenuId));
  if (matches.length > 1) throw new Error("LINE has multiple menus for this pending publish; contact support before retrying");
  return matches[0]?.richMenuId ?? null;
}

export async function uploadLineRichMenuImage(token: string, id: string, image: Uint8Array, fetcher: typeof fetch = fetch, timeoutMs = 10_000) {
  await request(`${dataUrl}/richmenu/${encodeURIComponent(id)}/content`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/png" },
    body: Buffer.from(image),
  }, fetcher, timeoutMs);
}

export async function getDefaultLineRichMenuId(token: string, fetcher: typeof fetch = fetch, timeoutMs = 10_000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetcher(`${apiUrl}/user/all/richmenu`, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`LINE Rich Menu API failed (${response.status})`);
    let result: { richMenuId?: unknown };
    try {
      result = await response.json();
    } catch {
      throw new Error("LINE Rich Menu API returned an invalid default menu ID");
    }
    if (typeof result.richMenuId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(result.richMenuId)) {
      throw new Error("LINE Rich Menu API returned an invalid default menu ID");
    }
    return result.richMenuId;
  } catch (error) {
    if (controller.signal.aborted) throw new Error("LINE Rich Menu API request timed out");
    throw error instanceof Error && error.message.startsWith("LINE Rich Menu API failed")
      ? error
      : new Error("LINE Rich Menu API request failed");
  } finally {
    clearTimeout(timeout);
  }
}

export async function setDefaultLineRichMenu(token: string, id: string, fetcher: typeof fetch = fetch, timeoutMs = 10_000) {
  await request(`${apiUrl}/user/all/richmenu/${encodeURIComponent(id)}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  }, fetcher, timeoutMs);
}

export async function deleteLineRichMenu(token: string, id: string, fetcher: typeof fetch = fetch, timeoutMs = 10_000) {
  await request(`${apiUrl}/richmenu/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  }, fetcher, timeoutMs);
}
