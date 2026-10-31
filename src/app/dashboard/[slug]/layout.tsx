import Link from "next/link";
import Image from "next/image";
import { getShopAccess } from "@/lib/auth";
import { signOut } from "@/app/login/actions";
import { BrandMark } from "@/components/brand";
import { Icon } from "@/components/icons";
import { Nav, type NavItem } from "./nav";
import { canManageShop } from "@/lib/shop-access";
import { shopBrandMetadata } from "@/lib/branding";

const ROLE_LABEL = { owner: "เจ้าของร้าน", staff: "พนักงาน", kitchen: "ครัว", platform_admin: "ผู้ดูแลระบบ · ช่วยเหลือร้าน" } as const;
const TYPE_LABEL = { salon: "ร้านเสริมสวย", barber: "บาร์เบอร์", food: "ร้านอาหาร" } as const;

export async function generateMetadata({ params }: LayoutProps<"/dashboard/[slug]">) {
  const { slug } = await params;
  const { shop, supabase } = await getShopAccess(slug);
  const logoUrl = shop.logo_path ? supabase.storage.from("shop-logos").getPublicUrl(shop.logo_path).data.publicUrl : null;
  return shopBrandMetadata(shop.name, logoUrl);
}

export default async function ShopLayout(props: LayoutProps<"/dashboard/[slug]">) {
  const { slug } = await props.params;
  const { shop, role, user, isPlatformAdmin, supabase } = await getShopAccess(slug);
  const logoUrl = shop.logo_path ? supabase.storage.from("shop-logos").getPublicUrl(shop.logo_path).data.publicUrl : null;
  const base = `/dashboard/${slug}`;
  const daily = "งานประจำวัน";
  const settings = "ตั้งค่าร้าน";
  const items: NavItem[] =
    shop.type === "food"
      ? [
          { href: `${base}/kitchen`, label: "หน้าจอครัว", icon: "chef", group: daily },
          { href: `${base}/inbox`, label: "แชท LINE", icon: "message", group: daily },
          { href: `${base}/payments`, label: "การชำระเงิน", icon: "wallet", group: daily },
          { href: `${base}/settings`, label: "ข้อมูลร้าน", icon: "store", group: settings },
          { href: `${base}/line`, label: "แจ้งเตือน LINE", icon: "log", group: settings },
          { href: `${base}/hours`, label: "เวลาเปิด", icon: "clock", group: settings },
          { href: `${base}/menu`, label: "เมนู", icon: "utensils", group: settings },
          { href: `${base}/pickup`, label: "เวลารับ", icon: "pickup", group: settings },
          { href: `${base}/team`, label: "ทีมงาน", icon: "team", group: settings },
        ]
      : [
          ...(canManageShop(role) ? [{ href: base, label: "ภาพรวมร้าน", icon: "store" as const, group: daily }] : []),
          { href: `${base}/bookings`, label: "ตารางนัด", icon: "calendar", group: daily },
          { href: `${base}/inbox`, label: "แชท LINE", icon: "message", group: daily },
          { href: `${base}/payments`, label: "การชำระเงิน", icon: "wallet", group: daily },
          { href: `${base}/settings`, label: "ข้อมูลร้าน", icon: "store", group: settings },
          { href: `${base}/line`, label: "แจ้งเตือน LINE", icon: "log", group: settings },
          { href: `${base}/hours`, label: "เวลาเปิด", icon: "clock", group: settings },
          { href: `${base}/staff`, label: "ช่าง", icon: "users", group: settings },
          { href: `${base}/services`, label: "บริการ", icon: "scissors", group: settings },
          { href: `${base}/team`, label: "ทีมงาน", icon: "team", group: settings },
        ];
  const visible = canManageShop(role) ? items : items.filter((i) => i.group === daily && !(role === "kitchen" && ["wallet", "message"].includes(i.icon)));

  return (
    <div data-merchant-ui className="flex min-h-dvh w-full flex-1">
      <aside className="sticky top-0 hidden h-dvh w-72 shrink-0 flex-col gap-6 overflow-y-auto border-r border-zinc-200 bg-white p-4 lg:flex">
        <Link href={isPlatformAdmin ? "/admin" : "/dashboard"}><BrandMark /></Link>
        <div className="flex items-center gap-3 rounded-xl bg-zinc-50 p-3">
          {logoUrl && <Image src={logoUrl} alt="" width={40} height={40} unoptimized className="size-10 shrink-0 rounded-xl bg-white object-contain" />}
          <div className="min-w-0"><p className="truncate font-semibold">{shop.name}</p>
          <p className="text-sm text-zinc-500">{TYPE_LABEL[shop.type]} · {ROLE_LABEL[role]}</p></div>
        </div>
        <Nav items={visible} />
        <div className="mt-auto grid gap-1 border-t border-zinc-100 pt-3 text-sm">
          <a href={`/s/${slug}`} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-xl px-3 py-2 text-zinc-600 hover:bg-zinc-100">
            <Icon name="external" /> ดูหน้าร้านของลูกค้า
          </a>
          <Link href="/account/password" className="flex items-center gap-3 rounded-xl px-3 py-2 text-zinc-600 hover:bg-zinc-100">
            <Icon name="key" /> เปลี่ยนรหัสผ่าน
          </Link>
          <form action={signOut}>
            <button className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-zinc-600 hover:bg-zinc-100">
              <Icon name="logout" /> ออกจากระบบ
            </button>
          </form>
          <p className="truncate px-3 pt-1 text-xs text-zinc-400">{user.email}</p>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 grid gap-3 border-b border-zinc-200 bg-white/90 px-4 pb-2 pt-3 backdrop-blur lg:hidden">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
              {logoUrl && <Image src={logoUrl} alt="" width={40} height={40} unoptimized className="size-10 shrink-0 rounded-xl bg-white object-contain" />}
              <div className="min-w-0">
              <p className="truncate font-bold">{shop.name}</p>
              <p className="text-sm text-zinc-500">{TYPE_LABEL[shop.type]} · {ROLE_LABEL[role]}</p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {isPlatformAdmin && <Link href="/admin" aria-label="กลับศูนย์ผู้ดูแลระบบ" className="grid size-11 place-items-center rounded-xl text-zinc-600 hover:bg-zinc-100"><Icon name="store" /></Link>}
              <a href={`/s/${slug}`} target="_blank" rel="noreferrer" aria-label="ดูหน้าร้าน" className="grid size-11 place-items-center rounded-xl text-zinc-600 hover:bg-zinc-100"><Icon name="external" /></a>
              <Link href="/account/password" aria-label="เปลี่ยนรหัสผ่าน" className="grid size-11 place-items-center rounded-xl text-zinc-600 hover:bg-zinc-100"><Icon name="key" /></Link>
              <form action={signOut}>
                <button aria-label="ออกจากระบบ" className="grid size-11 place-items-center rounded-xl text-zinc-600 hover:bg-zinc-100"><Icon name="logout" /></button>
              </form>
            </div>
          </div>
          <Nav items={visible} />
        </header>
        <main className="mx-auto grid w-full max-w-5xl content-start gap-4 p-4 sm:p-6">{props.children}</main>
      </div>
    </div>
  );
}

export const instant = false;
