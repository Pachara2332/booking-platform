"use client";

import Link from "next/link";
import Script from "next/script";
import { useRef, useState, type ReactNode } from "react";

type LiffApi = {
  init(options: { liffId: string; withLoginOnExternalBrowser: boolean }): Promise<void>;
  isLoggedIn(): boolean;
  isInClient(): boolean;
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
  const [identityConflict, setIdentityConflict] = useState(false);
  const [browserMode, setBrowserMode] = useState(false);
  const [liffReady, setLiffReady] = useState(false);
  const started = useRef(false);

  async function connect(force = false) {
    if (started.current) return;
    started.current = true;
    try {
      const liff = window.liff;
      if (!liff) throw new Error("LIFF SDK unavailable");
      await liff.init({ liffId, withLoginOnExternalBrowser: false });
      setLiffReady(true);
      const inClient = liff.isInClient();
      if (!liff.isLoggedIn()) {
        if (inClient || force) liff.login();
        else {
          setBrowserMode(true);
          started.current = false;
        }
        return;
      }
      const idToken = liff.getIDToken();
      if (!idToken) throw new Error("LINE ID token unavailable");
      const response = await fetch("/api/line/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug, idToken }),
      });
      if (!response.ok) {
        const result = await response.json() as { error?: string };
        if (response.status === 409 && result.error === "identity_conflict") {
          setIdentityConflict(true);
          return;
        }
        throw new Error("LINE session failed");
      }
      const result: { changed: boolean } = await response.json();
      if (!authenticated || result.changed) window.location.reload();
    } catch {
      setError("เชื่อมต่อ LINE ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
      started.current = false;
    }
  }

  return (
    <>
      {!authenticated && <Script src="https://static.line-scdn.net/liff/edge/2/sdk.js" onReady={() => { void connect(); }} onError={() => setError("โหลด LINE ไม่สำเร็จ แต่ยังใช้เว็บด้วยเบอร์มือถือได้")} />}
      {!authenticated && <aside className="mx-auto grid w-full max-w-3xl gap-2 px-4 pt-3">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-green-200 bg-green-50 p-3 text-base text-green-950">
          <p><span className="font-semibold">{shopName}</span> · ใช้เว็บต่อได้ หรือเชื่อม LINE เพื่อใช้บัญชีเดิม</p>
          {browserMode && liffReady && <button type="button" onClick={() => void connect(true)} className="min-h-11 rounded-lg bg-green-700 px-4 font-semibold text-white">เชื่อม LINE</button>}
        </div>
        {identityConflict && <div role="alert" className="grid gap-2 rounded-xl border border-amber-300 bg-amber-50 p-4 text-base text-amber-950">
          <p>เบอร์ที่ยืนยันในประวัติเดิมไม่ตรงกับบัญชี LINE ระบบจึงแยกประวัติไว้เพื่อป้องกันข้อมูลข้ามคน คุณยังใช้เว็บต่อด้วยบัญชีเดิมได้</p>
          <Link href={`/s/${slug}/me`} className="min-h-11 content-center font-semibold underline">ดูประวัติเดิม</Link>
        </div>}
        {error && <p role="status" className="text-base text-zinc-600">{error}</p>}
      </aside>}
      {children}
    </>
  );
}
