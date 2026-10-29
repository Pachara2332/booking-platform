"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import type { ShopType } from "@/lib/auth";
import { RICH_MENU_HEIGHT, RICH_MENU_WIDTH } from "@/lib/line/rich-menu";

export function RichMenuImage({ shopType }: { shopType: ShopType }) {
  const imageRef = useRef<HTMLInputElement>(null);
  const [missing, setMissing] = useState(false);
  const src = `/rich-menu/${shopType}.png`;

  useEffect(() => {
    let cancelled = false;
    if (imageRef.current) imageRef.current.value = "";
    fetch(src)
      .then((response) => {
        if (!response.ok) throw new Error("missing");
        return response.blob();
      })
      .then((blob) => new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      }))
      .then((dataUrl) => {
        if (!cancelled && imageRef.current) imageRef.current.value = dataUrl;
      })
      .catch(() => {
        if (!cancelled) setMissing(true);
      });
    return () => {
      cancelled = true;
    };
  }, [src]);

  return (
    <div className="grid gap-2">
      <p className="font-semibold">ตัวอย่าง Rich Menu</p>
      {missing
        ? <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-base text-red-800">ยังไม่มีภาพ Rich Menu สำหรับร้านประเภทนี้</p>
        : <Image src={src} alt="ตัวอย่าง Rich Menu ของร้าน" width={RICH_MENU_WIDTH} height={RICH_MENU_HEIGHT} unoptimized className="aspect-[2500/843] w-full rounded-xl border border-zinc-200 bg-zinc-100" />}
      <input ref={imageRef} type="hidden" name="image" defaultValue="" />
    </div>
  );
}
