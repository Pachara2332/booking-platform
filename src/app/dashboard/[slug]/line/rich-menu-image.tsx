"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import type { ShopType } from "@/lib/auth";
import { RICH_MENU_HEIGHT, RICH_MENU_WIDTH } from "@/lib/line/rich-menu";

export function RichMenuImage({ shopType }: { shopType: ShopType }) {
  const [dataUrl, setDataUrl] = useState("");
  const [missing, setMissing] = useState(false);
  const [custom, setCustom] = useState(false);
  const [fileError, setFileError] = useState<string>();
  const src = `/rich-menu/${shopType}.png`;

  function pick(file: File | undefined) {
    setFileError(undefined);
    if (!file) return;
    if (file.type !== "image/png" || file.size > 1_048_576) {
      setFileError("ใช้ไฟล์ PNG ขนาดไม่เกิน 1 MB");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const value = String(reader.result);
      const image = new window.Image();
      image.onload = () => {
        if (image.naturalWidth !== RICH_MENU_WIDTH || image.naturalHeight !== RICH_MENU_HEIGHT) {
          setFileError(`ภาพต้องมีขนาด ${RICH_MENU_WIDTH} × ${RICH_MENU_HEIGHT} พิกเซล`);
          return;
        }
        setDataUrl(value);
        setCustom(true);
      };
      image.onerror = () => setFileError("เปิดไฟล์ภาพไม่ได้");
      image.src = value;
    };
    reader.readAsDataURL(file);
  }

  useEffect(() => {
    let cancelled = false;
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
      .then((value) => {
        if (!cancelled) setDataUrl((current) => current || value);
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
      {missing && !custom
        ? <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-base text-red-800">ยังไม่มีภาพ Rich Menu สำหรับร้านประเภทนี้</p>
        : <Image src={custom ? dataUrl : src} alt="ตัวอย่าง Rich Menu ของร้าน" width={RICH_MENU_WIDTH} height={RICH_MENU_HEIGHT} unoptimized className="aspect-[2500/843] w-full rounded-xl border border-zinc-200 bg-zinc-100" />}
      <label className="grid gap-1.5 text-base">
        <span className="font-medium">ใช้ภาพของร้านเอง (ไม่บังคับ)</span>
        <input type="file" accept="image/png" onChange={(event) => pick(event.target.files?.[0])} className="min-h-11 rounded-xl border border-zinc-300 bg-white px-3 py-2 text-base" />
        <span className="text-zinc-600">PNG {RICH_MENU_WIDTH} × {RICH_MENU_HEIGHT} พิกเซล ไม่เกิน 1 MB · แบ่ง 3 ช่องเท่ากันตามปุ่มด้านบน · เปลี่ยนภาพแล้วกดเผยแพร่ใหม่ได้ทุกเมื่อ</span>
        {fileError && <span className="font-medium text-red-700">{fileError}</span>}
      </label>
      <input type="hidden" name="image" value={dataUrl} />
    </div>
  );
}
