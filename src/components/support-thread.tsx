"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { formatDate, formatTime } from "@/lib/format";

export type SupportMessage = { id: string; body: string; from_admin: boolean; created_at: string };

export function SupportThread({ messages, mine, timeZone, empty, send }: { messages: SupportMessage[]; mine: "admin" | "shop"; timeZone: string; empty: string; send: (body: string) => Promise<{ ok: boolean; message?: string }> }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [messages.length]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 15000);
    return () => clearInterval(timer);
  }, [router]);

  function submit() {
    const text = body.trim();
    if (!text) return;
    setError(undefined);
    start(async () => {
      const r = await send(text);
      if (!r.ok) {
        setError(r.message);
        return;
      }
      setBody("");
      router.refresh();
    });
  }

  return (
    <div className="grid gap-3">
      <div ref={box} className="grid max-h-[60dvh] gap-2 overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-3">
        {messages.length === 0 && <p className="p-4 text-center text-base text-zinc-500">{empty}</p>}
        {messages.map((m) => {
          const own = (mine === "admin") === m.from_admin;
          return (
            <div key={m.id} className={`grid max-w-[85%] gap-1 rounded-2xl px-3 py-2 ${own ? "justify-self-end bg-brand text-white" : "justify-self-start bg-zinc-100 text-zinc-900"}`}>
              <span className={`text-xs font-semibold ${own ? "text-white/80" : "text-zinc-500"}`}>{m.from_admin ? "ทีมงาน Queue Desk" : "ร้าน"} · {formatDate(m.created_at, timeZone)} {formatTime(m.created_at, timeZone)}</span>
              <p className="whitespace-pre-line break-words text-base">{m.body}</p>
            </div>
          );
        })}
      </div>
      <label className="grid gap-1.5">
        <span className="sr-only">พิมพ์ข้อความ</span>
        <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={2000} rows={3} placeholder="พิมพ์ข้อความ" className="w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-base" />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={pending || !body.trim()} onClick={submit} className="min-h-12 rounded-xl bg-brand px-5 font-semibold text-white disabled:opacity-50">{pending ? "กำลังส่ง…" : "ส่งข้อความ"}</button>
        {error && <p role="alert" className="text-base font-medium text-red-700">{error}</p>}
      </div>
    </div>
  );
}
