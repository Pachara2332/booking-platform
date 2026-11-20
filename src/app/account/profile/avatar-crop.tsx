"use client";

import Image from "next/image";
import { useRef, useState, type PointerEvent } from "react";

export type CropSource = { url: string; image: HTMLImageElement };
type Size = { width: number; height: number };
type View = { zoom: number; x: number; y: number };

const VIEW = 280;
const OUT = 512;
const MAX_ZOOM = 4;

export function clampView(size: Size, view: View): View {
  const zoom = Math.min(MAX_ZOOM, Math.max(1, view.zoom));
  const scale = (VIEW / Math.min(size.width, size.height)) * zoom;
  const maxX = (size.width * scale - VIEW) / 2;
  const maxY = (size.height * scale - VIEW) / 2;
  return { zoom, x: Math.min(maxX, Math.max(-maxX, view.x)), y: Math.min(maxY, Math.max(-maxY, view.y)) };
}

export function zoomView(size: Size, view: View, zoom: number): View {
  const next = Math.min(MAX_ZOOM, Math.max(1, zoom));
  return clampView(size, { zoom: next, x: (view.x * next) / view.zoom, y: (view.y * next) / view.zoom });
}

export function cropRect(size: Size, view: View) {
  const scale = (VIEW / Math.min(size.width, size.height)) * view.zoom;
  const side = VIEW / scale;
  return { x: size.width / 2 - view.x / scale - side / 2, y: size.height / 2 - view.y / scale - side / 2, side };
}

export function AvatarCrop({ source, onCancel, onConfirm }: { source: CropSource; onCancel: () => void; onConfirm: (file: File, preview: string) => void }) {
  const size = { width: source.image.naturalWidth, height: source.image.naturalHeight };
  const [view, setView] = useState<View>({ zoom: 1, x: 0, y: 0 });
  const [busy, setBusy] = useState(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const scale = (VIEW / Math.min(size.width, size.height)) * view.zoom;

  function move(event: PointerEvent<HTMLDivElement>) {
    const prev = pointers.current.get(event.pointerId);
    if (!prev) return;
    const point = { x: event.clientX, y: event.clientY };
    pointers.current.set(event.pointerId, point);
    const others = [...pointers.current].filter(([id]) => id !== event.pointerId);
    if (!others.length) {
      setView((v) => clampView(size, { ...v, x: v.x + point.x - prev.x, y: v.y + point.y - prev.y }));
      return;
    }
    const other = others[0][1];
    const before = Math.hypot(prev.x - other.x, prev.y - other.y);
    const after = Math.hypot(point.x - other.x, point.y - other.y);
    if (before > 0) setView((v) => zoomView(size, v, (v.zoom * after) / before));
  }

  function release(event: PointerEvent<HTMLDivElement>) {
    pointers.current.delete(event.pointerId);
  }

  function confirm() {
    const rect = cropRect(size, view);
    const canvas = document.createElement("canvas");
    canvas.width = OUT;
    canvas.height = OUT;
    const context = canvas.getContext("2d");
    if (!context) return;
    setBusy(true);
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, OUT, OUT);
    context.imageSmoothingQuality = "high";
    context.drawImage(source.image, rect.x, rect.y, rect.side, rect.side, 0, 0, OUT, OUT);
    canvas.toBlob((blob) => {
      setBusy(false);
      if (blob) onConfirm(new File([blob], "avatar.jpg", { type: "image/jpeg" }), canvas.toDataURL("image/jpeg", 0.9));
    }, "image/jpeg", 0.9);
  }

  return (
    <dialog
      ref={(el) => {
        if (el && !el.open) el.showModal();
      }}
      aria-labelledby="avatar-crop-title"
      onClose={onCancel}
      className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-2xl bg-white p-0 shadow-2xl backdrop:bg-black/50"
    >
      <div className="grid gap-4 p-5">
        <div>
          <h2 id="avatar-crop-title" className="text-lg font-bold">ปรับรูปโปรไฟล์</h2>
          <p className="text-sm text-zinc-500">ลากเพื่อเลื่อนตำแหน่ง ใช้สองนิ้วหรือแถบด้านล่างเพื่อซูม</p>
        </div>
        <div
          onPointerDown={(event) => {
            pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={move}
          onPointerUp={release}
          onPointerCancel={release}
          onWheel={(event) => setView((v) => zoomView(size, v, v.zoom * Math.exp(-event.deltaY / 500)))}
          style={{ width: VIEW, height: VIEW }}
          className="relative mx-auto cursor-grab touch-none select-none overflow-hidden rounded-xl bg-zinc-900 active:cursor-grabbing"
        >
          <Image
            src={source.url}
            alt=""
            width={size.width}
            height={size.height}
            unoptimized
            draggable={false}
            style={{ width: size.width * scale, height: size.height * scale, transform: `translate(-50%, -50%) translate(${view.x}px, ${view.y}px)` }}
            className="pointer-events-none absolute left-1/2 top-1/2 max-w-none"
          />
          <div className="pointer-events-none absolute inset-0 rounded-full shadow-[0_0_0_9999px_rgba(0,0,0,0.5)] ring-2 ring-white/80" />
        </div>
        <input
          type="range"
          min={1}
          max={MAX_ZOOM}
          step={0.01}
          value={view.zoom}
          onChange={(event) => setView((v) => zoomView(size, v, Number(event.target.value)))}
          aria-label="ซูม"
          className="min-h-11 w-full accent-indigo-600"
        />
        <div className="flex justify-end gap-3">
          <button type="button" onClick={onCancel} className="min-h-12 rounded-xl border border-zinc-300 px-5 text-base font-semibold">
            ยกเลิก
          </button>
          <button
            type="button"
            autoFocus
            disabled={busy}
            onClick={confirm}
            className="inline-flex min-h-12 items-center justify-center rounded-xl bg-brand px-5 text-base font-semibold text-white shadow-sm transition hover:bg-brand-strong disabled:opacity-60"
          >
            ใช้รูปนี้
          </button>
        </div>
      </div>
    </dialog>
  );
}
