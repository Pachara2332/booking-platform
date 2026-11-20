"use client";

import { useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
import { flushSync, useFormStatus } from "react-dom";
import type { ActionState } from "@/lib/action";
import { Icon } from "./icons";

export function Field({
  label,
  name,
  error,
  hint,
  children,
}: {
  label: string;
  name: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="grid min-w-0 gap-1.5 text-base" htmlFor={name}>
      <span className="font-medium text-zinc-800">{label}</span>
      {children}
      {hint && !error && <span className="text-base text-zinc-600">{hint}</span>}
      {error && <span className="text-base font-medium text-red-700">{error}</span>}
    </label>
  );
}

export const inputClass =
  "h-12 w-full rounded-xl border border-zinc-300 bg-white px-3.5 text-base text-zinc-900 shadow-xs outline-none transition placeholder:text-zinc-400 focus:border-brand focus:ring-4 focus:ring-brand/15 disabled:bg-zinc-100 [&:is(textarea)]:h-auto [&:is(textarea)]:py-3";

export function Select({ variant = "field", className = "", children, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { variant?: "field" | "inline" }) {
  const look = variant === "inline"
    ? "min-h-11 w-full min-w-0 appearance-none bg-transparent pr-7 text-sm font-medium text-zinc-900 outline-none focus-visible:text-brand disabled:text-zinc-400"
    : `${inputClass} min-w-0 truncate appearance-none pr-10 disabled:cursor-not-allowed disabled:text-zinc-500`;
  return (
    <span className={`relative block min-w-0 ${className}`}>
      <select {...props} className={look}>
        {children}
      </select>
      <Icon name="chevronDown" className={`pointer-events-none absolute top-1/2 size-5 -translate-y-1/2 text-zinc-500 ${variant === "inline" ? "right-0" : "right-3"}`} />
    </span>
  );
}

export function PasswordInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "className">) {
  const [show, setShow] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const form = input.current?.form;
    if (!form) return;
    const hide = () => flushSync(() => setShow(false));
    form.addEventListener("submit", hide);
    return () => form.removeEventListener("submit", hide);
  }, []);
  return (
    <div className="relative">
      <input {...props} ref={input} type={show ? "text" : "password"} className={`${inputClass} pr-12`} />
      <button
        type="button"
        onClick={() => setShow((v) => !v)}
        aria-label={show ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน"}
        aria-pressed={show}
        className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-xl text-zinc-500 hover:text-zinc-900 focus-visible:outline-2 focus-visible:outline-brand"
      >
        <Icon name={show ? "eyeOff" : "eye"} />
      </button>
    </div>
  );
}

export function SubmitButton({ children, className = "", name, value }: { children: ReactNode; className?: string; name?: string; value?: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      name={name}
      value={value}
      disabled={pending}
      className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-brand px-5 text-base font-semibold text-white shadow-sm transition hover:bg-brand-strong disabled:opacity-60 ${className}`}
    >
      {pending ? "กำลังดำเนินการ…" : children}
    </button>
  );
}

export function FormMessage({ state }: { state: ActionState }) {
  if (!state.message) return null;
  return (
    <p role="status" className={`rounded-lg px-3 py-2 text-base font-medium ${state.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>
      {state.message}
    </p>
  );
}
