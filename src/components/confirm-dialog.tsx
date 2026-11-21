"use client";

import { useEffect, useId, useRef, useTransition, type ReactNode } from "react";
import { useFormStatus } from "react-dom";

export const modalClass =
  "fixed inset-0 m-auto h-fit max-h-[calc(100dvh-2rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] w-[calc(100%-2rem)] overflow-y-auto overscroll-contain rounded-2xl bg-white p-0 text-zinc-900 shadow-2xl backdrop:bg-black/50";

export function ConfirmButton({
  title,
  description,
  confirmLabel = "ยืนยัน",
  tone = "danger",
  className = "",
  disabled,
  children,
  onConfirm,
  name,
  value,
}: {
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  tone?: "danger" | "brand";
  className?: string;
  disabled?: boolean;
  children: ReactNode;
  onConfirm?: () => unknown;
  name?: string;
  value?: string;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const submitted = useRef(false);
  const { pending: formPending } = useFormStatus();
  const [running, start] = useTransition();
  const busy = formPending || running;

  useEffect(() => {
    if (formPending) submitted.current = true;
    else if (submitted.current) {
      submitted.current = false;
      dialog.current?.close();
    }
  }, [formPending]);

  function open() {
    const form = trigger.current?.form;
    if (!onConfirm && form && !form.reportValidity()) return;
    dialog.current?.showModal();
    cancel.current?.focus();
  }

  function run() {
    if (!onConfirm) return;
    start(async () => {
      await onConfirm();
      dialog.current?.close();
    });
  }

  return (
    <>
      <button ref={trigger} type="button" disabled={disabled || busy} onClick={open} className={className}>
        {children}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={`${id}-title`}
        aria-describedby={description ? `${id}-description` : undefined}
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget && !busy) event.currentTarget.close();
        }}
        className={`${modalClass} max-w-[25rem]`}
      >
        <div className="grid gap-4 p-5">
          <div className="grid gap-1.5">
            <h2 id={`${id}-title`} className="text-lg font-bold text-zinc-900">{title}</h2>
            {description && <div id={`${id}-description`} className="text-base text-zinc-600">{description}</div>}
          </div>
          <div className="flex flex-wrap-reverse justify-end gap-3">
            <button
              ref={cancel}
              type="button"
              disabled={busy}
              onClick={() => dialog.current?.close()}
              className="min-h-12 flex-1 rounded-xl border border-zinc-300 bg-white px-5 text-base font-semibold text-zinc-800 disabled:opacity-60 sm:flex-none"
            >
              ยกเลิก
            </button>
            <button
              type={onConfirm ? "button" : "submit"}
              name={onConfirm ? undefined : name}
              value={onConfirm ? undefined : value}
              disabled={busy}
              onClick={onConfirm ? run : undefined}
              className={`inline-flex min-h-12 flex-1 items-center justify-center rounded-xl px-5 text-base font-semibold text-white shadow-sm transition disabled:opacity-60 sm:flex-none ${
                tone === "danger" ? "bg-red-700 hover:bg-red-800" : "bg-[var(--brand,var(--color-brand))] hover:brightness-90"
              }`}
            >
              {busy ? "กำลังดำเนินการ…" : confirmLabel}
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
