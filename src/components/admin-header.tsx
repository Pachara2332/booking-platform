import Link from "next/link";
import type { ReactNode } from "react";
import { signOut } from "@/app/login/actions";
import { BrandMark } from "./brand";
import { Icon } from "./icons";
import { Shell } from "./shell";

export function AdminShell({ active, children }: { active: "shops" | "log"; children: ReactNode }) {
  const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";
  const topLink = `flex min-h-11 items-center gap-2 rounded-control px-3 text-sm font-medium text-white hover:bg-shell-raised ${focus}`;
  const tab = (on: boolean) => `flex min-h-11 flex-1 items-center gap-3 rounded-control px-3 text-sm lg:flex-none ${on ? "bg-brand-soft font-bold text-brand-strong" : "font-medium text-ink hover:bg-canvas"}`;
  return (
    <Shell
      top={
        <>
          <div className="flex min-w-0 items-center gap-3">
            <Link href="/admin" className={`shrink-0 rounded-control ${focus}`}><BrandMark /></Link>
            <span className="rounded-control bg-shell-raised px-3 py-1 text-sm font-semibold">Super admin</span>
          </div>
          <div className="flex items-center gap-1">
            <Link href="/account/password" className={topLink}><Icon name="key" className="size-4" /><span className="max-sm:sr-only">เปลี่ยนรหัสผ่าน</span></Link>
            <form action={signOut}>
              <button className={topLink}><Icon name="logout" className="size-4" />ออกจากระบบ</button>
            </form>
          </div>
        </>
      }
      nav={
        <nav aria-label="เมนูผู้ดูแลระบบ" className="flex gap-2 lg:flex-col lg:gap-1">
          <Link href="/admin" aria-current={active === "shops" ? "page" : undefined} className={tab(active === "shops")}><Icon name="store" className="size-4" />ร้านทั้งหมด</Link>
          <Link href="/admin/auth-log" aria-current={active === "log" ? "page" : undefined} className={tab(active === "log")}><Icon name="log" className="size-4" />ประวัติเข้าระบบ</Link>
        </nav>
      }
    >
      {children}
    </Shell>
  );
}
