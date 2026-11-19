"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";
import "./globals.css";

export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="th" className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-3 p-6">
          <h1 className="text-2xl font-bold">เกิดข้อผิดพลาด</h1>
          <p className="text-zinc-600">ระบบขัดข้องชั่วคราว ลองใหม่อีกครั้งในอีกสักครู่</p>
          <button type="button" onClick={retry} className="w-fit rounded-xl bg-zinc-900 px-4 py-2 font-semibold text-white">
            ลองอีกครั้ง
          </button>
        </main>
      </body>
    </html>
  );
}
