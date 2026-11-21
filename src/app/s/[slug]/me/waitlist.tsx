"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmButton } from "@/components/confirm-dialog";
import { formatDate, formatTime } from "@/lib/format";
import { leaveWaitlist } from "../actions";

export type WaitlistEntry = { id: string; event_id: string; party_size: number; status: string; events: { title: string; starts_at: string }; event_zones: { name: string; kind: "table" | "ticket" } };

export function MyWaitlist({ slug, timeZone, entries }: { slug: string; timeZone: string; entries: WaitlistEntry[] }) {
  const router = useRouter();
  const [message, setMessage] = useState<string>();
  return (
    <section className="grid gap-3">
      <h2 className="text-lg font-bold">คิวรอที่ว่าง</h2>
      {message && <p role="alert" className="text-base text-red-600">{message}</p>}
      {entries.map((w) => (
        <div key={w.id} className="grid gap-2 rounded-2xl border border-hairline bg-white p-4 text-base">
          <div className="flex items-start justify-between gap-2">
            <span className="font-bold">{w.events.title}</span>
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-sm ${w.status === "notified" ? "bg-[var(--brand)] text-white" : "bg-zinc-100 text-stone"}`}>{w.status === "notified" ? "แจ้งแล้วว่ามีที่ว่าง" : "รอคิว"}</span>
          </div>
          <p>{formatDate(w.events.starts_at, timeZone)} · เริ่ม {formatTime(w.events.starts_at, timeZone)} น.</p>
          <p>{w.event_zones.name} · {w.party_size} {w.event_zones.kind === "ticket" ? "ที่นั่ง" : "คน"}</p>
          {w.status === "notified" && (
            <Link href={`/s/${slug}/e/${w.event_id}`} className="inline-flex min-h-11 items-center justify-center rounded-full bg-[var(--brand)] font-semibold text-white">จองเลย</Link>
          )}
          <ConfirmButton
            title="ออกจากคิวรอ?"
            description={`${w.events.title} · ${w.event_zones.name} ถ้าอยากกลับมาต้องต่อคิวใหม่ท้ายแถว`}
            confirmLabel="ออกจากคิว"
            className="min-h-11 rounded-full border border-red-300 font-semibold text-red-600 disabled:opacity-60"
            onConfirm={async () => {
              const result = await leaveWaitlist(slug, w.id);
              if (!result.ok) setMessage(result.message);
              router.refresh();
            }}
          >
            ออกจากคิว
          </ConfirmButton>
        </div>
      ))}
    </section>
  );
}
