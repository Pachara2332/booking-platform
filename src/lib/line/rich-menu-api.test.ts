import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { createLineRichMenu, deleteLineRichMenu, findLineRichMenuByName, getDefaultLineRichMenuId, setDefaultLineRichMenu, uploadLineRichMenuImage } from "./rich-menu-api";

const response = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

describe("LINE Rich Menu API", () => {
  it("creates a menu and returns its ID", async () => {
    const fetcher = vi.fn().mockResolvedValue(response(200, { richMenuId: "rich-1" }));
    const menu = { size: { width: 2500, height: 1686 }, selected: true, name: "booking-shop", chatBarText: "เมนูร้าน", areas: [] };
    await expect(createLineRichMenu("secret-token", menu, fetcher)).resolves.toBe("rich-1");
    expect(fetcher).toHaveBeenCalledWith("https://api.line.me/v2/bot/richmenu", expect.objectContaining({ method: "POST", headers: expect.objectContaining({ Authorization: "Bearer secret-token", "Content-Type": "application/json" }) }));
  });

  it("uploads PNG content for the saved menu ID", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    await uploadLineRichMenuImage("token", "rich-1", new Uint8Array([1, 2]), fetcher);
    expect(fetcher).toHaveBeenCalledWith("https://api-data.line.me/v2/bot/richmenu/rich-1/content", expect.objectContaining({ method: "POST", headers: expect.objectContaining({ Authorization: "Bearer token", "Content-Type": "image/png" }) }));
  });

  it("reads and assigns the default menu", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(response(200, { richMenuId: "rich-1" })).mockResolvedValueOnce(response(200, { message: "ok" }));
    await expect(getDefaultLineRichMenuId("token", fetcher)).resolves.toBe("rich-1");
    await setDefaultLineRichMenu("token", "rich-2", fetcher);
    expect(fetcher.mock.calls[0][0]).toBe("https://api.line.me/v2/bot/user/all/richmenu");
    expect(fetcher.mock.calls[1][0]).toBe("https://api.line.me/v2/bot/user/all/richmenu/rich-2");
  });

  it("finds a previously created menu using its unique operation name", async () => {
    const fetcher = vi.fn().mockResolvedValue(response(200, { richmenus: [{ richMenuId: "rich-recovered", name: "booking-shop-operation-1" }] }));
    await expect(findLineRichMenuByName("token", "booking-shop-operation-1", fetcher)).resolves.toBe("rich-recovered");
    expect(fetcher).toHaveBeenCalledWith("https://api.line.me/v2/bot/richmenu/list", expect.objectContaining({ headers: { Authorization: "Bearer token" } }));
  });

  it("treats a missing default as empty and only deletes a caller-selected owned menu", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(response(404, { message: "no default" })).mockResolvedValueOnce(new Response(null, { status: 200 }));
    await expect(getDefaultLineRichMenuId("token", fetcher)).resolves.toBeNull();
    await deleteLineRichMenu("token", "rich-1", fetcher);
    expect(fetcher.mock.calls[1][0]).toBe("https://api.line.me/v2/bot/richmenu/rich-1");
  });

  it("does not expose the token or response body in LINE errors", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response("token=secret-token", { status: 500 }));
    await expect(getDefaultLineRichMenuId("secret-token", fetcher)).rejects.toThrow("LINE Rich Menu API failed (500)");
    await expect(getDefaultLineRichMenuId("secret-token", fetcher)).rejects.not.toThrow("secret-token");
  });

  it("aborts requests after a bounded timeout", async () => {
    const fetcher = vi.fn((_url: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    }));
    await expect(getDefaultLineRichMenuId("token", fetcher, 1)).rejects.toThrow("LINE Rich Menu API request timed out");
  });

  it("rejects an invalid created menu ID", async () => {
    const fetcher = vi.fn().mockResolvedValue(response(200, { richMenuId: "bad/id" }));
    await expect(createLineRichMenu("token", {}, fetcher)).rejects.toThrow("invalid menu ID");
  });

  it("does not proceed to default assignment when creation or upload fails", async () => {
    const menu = { size: { width: 2500, height: 1686 }, selected: true, name: "booking-shop", chatBarText: "เมนูร้าน", areas: [] };
    const createFailure = vi.fn().mockResolvedValue(response(500, { message: "sensitive" }));
    await expect(createLineRichMenu("token", menu, createFailure)).rejects.toThrow("(500)");
    expect(createFailure).toHaveBeenCalledTimes(1);

    const uploadFailure = vi.fn().mockResolvedValueOnce(response(200, { richMenuId: "rich-1" })).mockResolvedValueOnce(response(500, { message: "sensitive" }));
    const id = await createLineRichMenu("token", menu, uploadFailure);
    await expect(uploadLineRichMenuImage("token", id, new Uint8Array([1]), uploadFailure)).rejects.toThrow("(500)");
    expect(uploadFailure).toHaveBeenCalledTimes(2);
  });

  it("surfaces default assignment failures without exposing the response body", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response("private details", { status: 500 }));
    await expect(setDefaultLineRichMenu("token", "rich-1", fetcher)).rejects.toThrow("LINE Rich Menu API failed (500)");
    await expect(setDefaultLineRichMenu("token", "rich-1", fetcher)).rejects.not.toThrow("private details");
  });
});
