import Link from "next/link";
import type { ReactNode } from "react";
import { BrandMark } from "./brand";
import { Icon } from "./icons";
import { Shell } from "./shell";
import { AccountMenu } from "./account-menu";

export function AdminShell({ active, children }: { active: "shops" | "log" | "admins" | "support"; children: ReactNode }) {
  const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";
  const tab = (on: boolean) => `flex min-h-11 flex-1 items-center gap-3 rounded-control px-3 text-sm lg:flex-none ${on ? "bg-brand-soft font-bold text-brand-strong" : "font-medium text-ink hover:bg-canvas"}`;
  return (
    <Shell
      top={
        <>
          <div className="flex min-w-0 items-center gap-3">
            <Link href="/admin" className={`shrink-0 rounded-control ${focus}`}><BrandMark /></Link>
            <span className="rounded-control bg-shell-raised px-3 py-1 text-sm font-semibold">Super admin</span>
          </div>
          <AccountMenu />
        </>
      }
      nav={
        <nav aria-label="เมนูผู้ดูแลระบบ" className="grid grid-cols-2 gap-2 lg:flex lg:flex-col lg:gap-1">
          <Link href="/admin" aria-current={active === "shops" ? "page" : undefined} className={tab(active === "shops")}><Icon name="store" className="size-4" />ร้านทั้งหมด</Link>
          <Link href="/admin/support" aria-current={active === "support" ? "page" : undefined} className={tab(active === "support")}><Icon name="message" className="size-4" />ข้อความจากร้าน</Link>
          <Link href="/admin/admins" aria-current={active === "admins" ? "page" : undefined} className={tab(active === "admins")}><Icon name="team" className="size-4" />ผู้ดูแลระบบ</Link>
          <Link href="/admin/auth-log" aria-current={active === "log" ? "page" : undefined} className={tab(active === "log")}><Icon name="log" className="size-4" />ประวัติเข้าระบบ</Link>
        </nav>
      }
    >
      {children}
    </Shell>
  );
}
