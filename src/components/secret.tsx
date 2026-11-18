"use client";

import { useState } from "react";
import { loginName } from "@/lib/login-id";

export function SecretBox({ email, password, note }: { email: string; password: string; note?: string }) {
  const [copied, setCopied] = useState(false);
  const login = loginName(email);
  const text = `${login === email ? "อีเมล" : "ชื่อผู้ใช้"}: ${login}\nรหัสผ่านชั่วคราว: ${password}`;
  return (
    <div className="grid gap-2 rounded-xl border-2 border-amber-400 bg-amber-50 p-4 text-sm">
      <b>บัญชีพร้อมใช้ · รหัสนี้แสดงครั้งเดียว</b>
      <div className="grid gap-1 font-mono">
        <span>{login}</span>
        <span className="text-lg font-bold tracking-wider">{password}</span>
      </div>
      <p className="text-xs text-amber-900">{note ?? "ส่งให้เจ้าของบัญชีทางช่องทางส่วนตัว เข้าระบบครั้งแรกจะถูกบังคับให้ตั้งรหัสผ่านใหม่"}</p>
      <button
        type="button"
        className="w-fit rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-white"
        onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true))}
      >
        {copied ? "คัดลอกแล้ว" : "คัดลอก"}
      </button>
    </div>
  );
}
