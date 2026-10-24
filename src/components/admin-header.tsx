import Link from "next/link";
import { signOut } from "@/app/login/actions";
import { BrandMark } from "./brand";
import { Icon } from "./icons";

export function AdminHeader({ active }: { active: "shops" | "log" }) {
  const tab = (on: boolean) => `flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium ${on ? "bg-brand-soft text-brand" : "text-zinc-600 hover:bg-zinc-100"}`;
  return (
    <header className="sticky top-0 z-20 border-b border-zinc-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-2 px-4 py-3 sm:px-6">
        <Link href="/admin"><BrandMark /></Link>
        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Super admin</span>
        <span className="flex-1" />
        <nav className="flex flex-wrap items-center gap-1">
          <Link href="/admin" className={tab(active === "shops")}><Icon name="store" className="size-4" />ร้านทั้งหมด</Link>
          <Link href="/admin/auth-log" className={tab(active === "log")}><Icon name="log" className="size-4" />ประวัติเข้าระบบ</Link>
          <Link href="/account/password" className={tab(false)} aria-label="เปลี่ยนรหัสผ่าน"><Icon name="key" className="size-4" /></Link>
          <form action={signOut}>
            <button className={tab(false)} aria-label="ออกจากระบบ"><Icon name="logout" className="size-4" /></button>
          </form>
        </nav>
      </div>
    </header>
  );
}
