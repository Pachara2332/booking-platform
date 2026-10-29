"use client";

import { useEffect, useRef } from "react";

export function RichMenuImage({ shopName, accent, labels }: { shopName: string; accent: string; labels: string[] }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = 2500;
    canvas.height = 1686;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#18181b";
    context.font = "bold 52px sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(shopName, canvas.width / 2, 66, 2200);
    const top = 132;
    const height = 518;
    labels.forEach((label, index) => {
      const row = Math.floor(index / 2);
      const col = index % 2;
      const x = col * 1250;
      const y = top + row * height;
      context.fillStyle = col === row % 2 ? "#fafafa" : "#ffffff";
      context.fillRect(x, y, 1250, height);
      context.fillStyle = accent;
      context.fillRect(x, y, 1250, 20);
      context.strokeStyle = "#e4e4e7";
      context.lineWidth = 5;
      context.strokeRect(x + 3, y + 3, 1244, height - 6);
      context.fillStyle = "#18181b";
      context.font = "bold 88px sans-serif";
      context.fillText(label, x + 625, y + height / 2, 1120);
    });
    if (imageRef.current) imageRef.current.value = canvas.toDataURL("image/png");
  }, [shopName, accent, labels]);

  return (
    <div className="grid gap-2">
      <p className="font-semibold">ตัวอย่าง Rich Menu</p>
      <canvas ref={canvasRef} width={2500} height={1686} role="img" aria-label="ตัวอย่าง Rich Menu ของร้าน" className="aspect-[2500/1686] w-full rounded-xl border border-zinc-200 bg-zinc-100" />
      <input ref={imageRef} type="hidden" name="image" defaultValue="" />
    </div>
  );
}
