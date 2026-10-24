"use client";

import Script from "next/script";
import { useRef, useState, type ReactNode } from "react";

type LiffApi = {
  init(options: { liffId: string; withLoginOnExternalBrowser: boolean }): Promise<void>;
  isLoggedIn(): boolean;
  login(): void;
  getIDToken(): string | null;
};

declare global {
  interface Window {
    liff?: LiffApi;
  }
}

export function LiffGate({ slug, liffId, shopName, authenticated, children }: { slug: string; liffId: string; shopName: string; authenticated: boolean; children: ReactNode }) {
  const [error, setError] = useState<string>();
  const started = useRef(false);

  async function connect() {
    if (started.current) return;
    started.current = true;
    try {
      const liff = window.liff;
      if (!liff) throw new Error("LIFF SDK unavailable");
      await liff.init({ liffId, withLoginOnExternalBrowser: true });
      if (!liff.isLoggedIn()) {
        liff.login();
        return;
      }
      const idToken = liff.getIDToken();
      if (!idToken) throw new Error("LINE ID token unavailable");
      const response = await fetch("/api/line/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug, idToken }),
      });
      if (!response.ok) throw new Error("LINE session failed");
      const result: { changed: boolean } = await response.json();
      if (!authenticated || result.changed) window.location.reload();
    } catch {
      setError("เชื่อมต่อ LINE ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
      started.current = false;
    }
  }

  return (
    <>
      <Script src="https://static.line-scdn.net/liff/edge/2/sdk.js" onReady={() => { void connect(); }} onError={() => setError("โหลด LINE ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง")} />
      {authenticated ? children : (
        <main className="mx-auto grid min-h-dvh w-full max-w-md content-center gap-4 px-5 text-center">
          <div className="rounded-2xl bg-white p-6 shadow-sm">
            <h1 className="text-xl font-bold">{shopName}</h1>
            <p className="mt-2 text-sm text-zinc-600">กำลังยืนยันตัวตนผ่าน LINE เพื่อดูรายการและทำรายการกับร้าน</p>
            {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
            {error && <button type="button" onClick={connect} className="mt-4 rounded-xl bg-green-600 px-5 py-3 font-semibold text-white">ลองอีกครั้ง</button>}
          </div>
          <a href={`https://liff.line.me/${encodeURIComponent(liffId)}`} className="text-sm text-green-700 underline">เปิดใน LINE</a>
        </main>
      )}
      {authenticated && error && <p role="alert" className="fixed bottom-4 left-4 right-4 rounded-xl bg-red-50 p-4 text-sm text-red-700 shadow-lg">{error}</p>}
    </>
  );
}
