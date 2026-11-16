"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { forgetThisDevice } from "./actions";

export function ForgetDeviceButton({ slug, label = "ไม่ใช่ฉัน", onForgotten }: { slug: string; label?: string; onForgotten?: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<string>();
  return (
    <>
      <button
        type="button"
        disabled={pending}
        onClick={() => start(async () => {
          const r = await forgetThisDevice(slug);
          if (!r.ok) return setMessage(r.message);
          onForgotten?.();
          router.refresh();
        })}
        className="min-h-11 rounded-xl border border-zinc-300 px-4 text-base font-medium disabled:opacity-60"
      >
        {label}
      </button>
      {message && <p role="alert" className="text-base text-red-600">{message}</p>}
    </>
  );
}
