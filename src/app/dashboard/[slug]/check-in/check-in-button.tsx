"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { checkInReservation } from "../events/actions";

export function CheckInButton({ slug, id, code, remaining }: { slug: string; id: string; code: string; remaining: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<string>();
  const [people, setPeople] = useState(remaining);
  return (
    <div className="grid gap-3">
      {remaining > 1 && (
        <div className="flex items-center justify-center gap-6">
          <button type="button" aria-label="ลดจำนวนคน" disabled={people <= 1} className="size-14 rounded-full border-2 border-green-700 text-2xl text-green-700 disabled:opacity-30" onClick={() => setPeople(people - 1)}>−</button>
          <output className="w-16 text-center text-4xl font-bold" aria-live="polite">{people}</output>
          <button type="button" aria-label="เพิ่มจำนวนคน" disabled={people >= remaining} className="size-14 rounded-full bg-green-700 text-2xl text-white disabled:opacity-30" onClick={() => setPeople(people + 1)}>+</button>
        </div>
      )}
      <button
        type="button"
        disabled={pending}
        className="min-h-14 rounded-xl bg-green-700 px-5 text-lg font-bold text-white disabled:opacity-60"
        onClick={() =>
          start(async () => {
            const r = await checkInReservation(slug, id, people);
            setMessage(r.ok ? undefined : r.message);
            if (r.ok) router.replace(`/dashboard/${slug}/check-in?code=${code}&done=1`);
            else router.refresh();
          })
        }
      >
        {pending ? "กำลังเช็คอิน…" : `เช็คอิน ${people} คน${people < remaining ? ` (เหลือ ${remaining - people})` : ""}`}
      </button>
      {message && <p role="alert" className="text-base text-red-700">{message}</p>}
    </div>
  );
}
