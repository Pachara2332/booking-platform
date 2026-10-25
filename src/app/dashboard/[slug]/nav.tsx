"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Icon, type IconName } from "@/components/icons";

export type NavItem = { href: string; label: string; icon: IconName; group: string };

export function Nav({ items }: { items: NavItem[] }) {
  const path = usePathname();
  const router = useRouter();
  const groups = Array.from(new Set(items.map((i) => i.group)));
  const daily = items.filter((i) => i.group === "งานประจำวัน");
  const settings = items.filter((i) => i.group === "ตั้งค่าร้าน");
  const selectedSetting = settings.find((i) => i.href === path)?.href ?? "";
  return (
    <>
      <div className="-mx-4 flex min-w-0 items-center gap-2 px-4 pb-1 lg:hidden">
        <nav className="flex min-w-0 flex-1 gap-1.5" aria-label="งานประจำวัน">
          {daily.map((i) => {
            const active = path === i.href;
            return (
              <Link
                key={i.href}
                href={i.href}
                aria-current={active ? "page" : undefined}
                className={`flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-sm font-medium ${active ? "bg-brand text-white shadow-sm" : "border border-zinc-200 bg-white text-zinc-700"}`}
              >
                <Icon name={i.icon} className="size-4 shrink-0" />
                <span className="truncate">{i.label}</span>
              </Link>
            );
          })}
        </nav>
        {!!settings.length && (
          <label className="shrink-0">
            <span className="sr-only">ตั้งค่าร้าน</span>
            <select
              aria-label="ตั้งค่าร้าน"
              className="max-w-36 rounded-xl border border-zinc-200 bg-white px-2 py-2 text-sm font-medium text-zinc-700"
              value={selectedSetting}
              onChange={(event) => event.target.value && router.push(event.target.value)}
            >
              <option value="">ตั้งค่าร้าน</option>
              {settings.map((i) => <option key={i.href} value={i.href}>{i.label}</option>)}
            </select>
          </label>
        )}
      </div>
      <nav className="hidden gap-5 lg:grid" aria-label="เมนูร้าน">
        {groups.map((g) => (
          <div key={g} className="grid gap-1">
            <p className="px-3 text-xs font-semibold uppercase tracking-wide text-zinc-400">{g}</p>
            {items
              .filter((i) => i.group === g)
              .map((i) => {
                const active = path === i.href;
                return (
                  <Link
                    key={i.href}
                    href={i.href}
                    aria-current={active ? "page" : undefined}
                    className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${active ? "bg-brand-soft text-brand" : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"}`}
                  >
                    <Icon name={i.icon} />
                    {i.label}
                  </Link>
                );
              })}
          </div>
        ))}
      </nav>
    </>
  );
}
