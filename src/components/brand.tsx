import Image from "next/image";
import { PLATFORM_LOGO } from "@/lib/branding";

export function BrandMark({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-bold ${className}`}>
      <span className="grid size-8 place-items-center rounded-xl bg-white shadow-sm"><Image src={PLATFORM_LOGO} width={32} height={32} alt="" className="size-8 object-contain" /></span>
      <span>Queue Desk</span>
    </span>
  );
}
