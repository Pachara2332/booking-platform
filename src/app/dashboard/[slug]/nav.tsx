"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "@/components/icons";

export type NavItem = { href: string; label: string; icon: IconName; group: string };

export function Nav({ items }: { items: NavItem[] }) {
  const path = usePathname();
  const groups = Array.from(new Set(items.map((i) => i.group)));
  const daily = items.filter((i) => i.group === "งานประจำวัน");
  const settings = items.filter((i) => i.group === "ตั้งค่าร้าน");
  const selectedSetting = settings.find((i) => i.href === path)?.label;
  return (
    <>
      <div className="-mx-4 grid min-w-0 gap-2 px-4 pb-1 lg:hidden">
        <nav className="grid min-w-0 grid-cols-2 gap-2" aria-label="งานประจำวัน">
          {daily.map((i) => {
            const active = path === i.href;
            return (
              <Link
                key={i.href}
                href={i.href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-12 min-w-0 items-center gap-2 rounded-xl px-3 py-2 text-base font-medium ${active ? "bg-brand text-white shadow-sm" : "border border-zinc-200 bg-white text-zinc-700"}`}
              >
                <Icon name={i.icon} className="size-4 shrink-0" />
                <span className="truncate">{i.label}</span>
              </Link>
            );
          })}
        </nav>
        {!!settings.length && (
          <details className="group rounded-xl border border-zinc-200 bg-white">
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between px-4 text-base font-semibold text-zinc-700">
              <span className="min-w-0 truncate">ตั้งค่าร้าน{selectedSetting ? ` · ${selectedSetting}` : ""}</span>
              <span aria-hidden="true" className="text-zinc-400 group-open:rotate-180">⌄</span>
            </summary>
            <nav className="grid grid-cols-2 gap-2 border-t border-zinc-100 p-2" aria-label="ตั้งค่าร้าน">
              {settings.map((i) => {
                const active = path === i.href;
                return <Link key={i.href} href={i.href} aria-current={active ? "page" : undefined} className={`flex min-h-12 items-center gap-2 rounded-lg px-3 text-base font-medium ${active ? "bg-brand-soft text-brand" : "text-zinc-700 hover:bg-zinc-50"}`}><Icon name={i.icon} className="size-5 shrink-0" /><span>{i.label}</span></Link>;
              })}
            </nav>
          </details>
        )}
      </div>
      <nav className="hidden gap-5 lg:grid" aria-label="เมนูร้าน">
        {groups.map((g) => (
          <div key={g} className="grid gap-1">
            <p className="px-3 text-sm font-semibold uppercase tracking-wide text-zinc-500">{g}</p>
            {items
              .filter((i) => i.group === g)
              .map((i) => {
                const active = path === i.href;
                return (
                  <Link
                    key={i.href}
                    href={i.href}
                    aria-current={active ? "page" : undefined}
                    className={`flex min-h-12 items-center gap-3 rounded-xl px-3 py-2.5 text-base font-medium transition ${active ? "bg-brand-soft text-brand" : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"}`}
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
