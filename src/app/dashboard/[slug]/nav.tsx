"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "@/components/icons";

export type NavItem = { href: string; label: string; icon: IconName; group: string };

export function Nav({ items }: { items: NavItem[] }) {
  const path = usePathname();
  const groups = Array.from(new Set(items.map((i) => i.group)));
  return (
    <>
      <nav className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 lg:hidden" aria-label="เมนูร้าน">
        {items.map((i) => {
          const active = path === i.href;
          return (
            <Link
              key={i.href}
              href={i.href}
              aria-current={active ? "page" : undefined}
              className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-2 text-sm font-medium ${active ? "bg-brand text-white shadow-sm" : "border border-zinc-200 bg-white text-zinc-700"}`}
            >
              <Icon name={i.icon} className="size-4" />
              {i.label}
            </Link>
          );
        })}
      </nav>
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
