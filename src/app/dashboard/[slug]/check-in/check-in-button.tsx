"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { setReservationStatus } from "../events/actions";

export function CheckInButton({ slug, id }: { slug: string; id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<string>();
  return (
    <div className="grid gap-2">
      <button
        type="button"
        disabled={pending}
        className="min-h-14 rounded-xl bg-green-700 px-5 text-lg font-bold text-white disabled:opacity-60"
        onClick={() =>
          start(async () => {
            const r = await setReservationStatus(slug, id, "arrived");
            setMessage(r.ok ? undefined : r.message);
            router.refresh();
          })
        }
      >
        {pending ? "กำลังเช็คอิน…" : "เช็คอินเข้างาน"}
      </button>
      {message && <p role="alert" className="text-base text-red-700">{message}</p>}
    </div>
  );
}
