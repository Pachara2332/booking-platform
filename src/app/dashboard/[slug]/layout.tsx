import Link from "next/link";
import Image from "next/image";
import { getShopAccess } from "@/lib/auth";
import { BrandMark } from "@/components/brand";
import { AccountMenu } from "@/components/account-menu";
import { Icon } from "@/components/icons";
import { Shell } from "@/components/shell";
import { Nav, type NavItem } from "./nav";
import { canManageShop } from "@/lib/shop-access";
import { shopBrandMetadata } from "@/lib/branding";

const ROLE_LABEL = { owner: "เจ้าของร้าน", staff: "พนักงาน", kitchen: "ครัว", platform_admin: "ผู้ดูแลระบบ · ช่วยเหลือร้าน" } as const;
const TYPE_LABEL = { salon: "ร้านเสริมสวย", barber: "บาร์เบอร์", clinic: "คลินิก", food: "ร้านอาหาร", event: "จองโต๊ะ/อีเวนต์" } as const;

export async function generateMetadata({ params }: LayoutProps<"/dashboard/[slug]">) {
  const { slug } = await params;
  const { shop, supabase } = await getShopAccess(slug);
  const logoUrl = shop.logo_path ? supabase.storage.from("shop-logos").getPublicUrl(shop.logo_path).data.publicUrl : null;
  return shopBrandMetadata(shop.name, logoUrl);
}

export default async function ShopLayout(props: LayoutProps<"/dashboard/[slug]">) {
  const { slug } = await props.params;
  const { shop, role, isPlatformAdmin, supabase } = await getShopAccess(slug);
  const logoUrl = shop.logo_path ? supabase.storage.from("shop-logos").getPublicUrl(shop.logo_path).data.publicUrl : null;
  const base = `/dashboard/${slug}`;
  const daily = "งานประจำวัน";
  const settings = "ตั้งค่าร้าน";
  const items: NavItem[] =
    shop.type === "food"
      ? [
          { href: `${base}/kitchen`, label: "หน้าจอครัว", icon: "chef", group: daily },
          { href: `${base}/counter`, label: "ขายหน้าร้าน", icon: "store", group: daily },
          { href: `${base}/inbox`, label: "แชทลูกค้า", icon: "message", group: daily },
          { href: `${base}/payments`, label: "การชำระเงิน", icon: "wallet", group: daily },
          { href: `${base}/loyalty`, label: "บัตรสะสมแต้ม", icon: "check", group: daily },
          { href: `${base}/settings`, label: "ข้อมูลร้าน", icon: "store", group: settings },
          { href: `${base}/line`, label: "แจ้งเตือน LINE", icon: "log", group: settings },
          { href: `${base}/messenger`, label: "Messenger", icon: "message", group: settings },
          { href: `${base}/hours`, label: "เวลาเปิด", icon: "clock", group: settings },
          { href: `${base}/menu`, label: "เมนู", icon: "utensils", group: settings },
          { href: `${base}/pickup`, label: "เวลารับ", icon: "pickup", group: settings },
          { href: `${base}/team`, label: "ทีมงาน", icon: "team", group: settings },
        ]
      : shop.type === "event"
      ? [
          { href: `${base}/events`, label: "งานและการจองโต๊ะ", icon: "calendar", group: daily },
          { href: `${base}/check-in`, label: "เช็คอินหน้างาน", icon: "shield", group: daily },
          { href: `${base}/inbox`, label: "แชทลูกค้า", icon: "message", group: daily },
          { href: `${base}/payments`, label: "การชำระเงิน", icon: "wallet", group: daily },
          { href: `${base}/loyalty`, label: "บัตรสะสมแต้ม", icon: "check", group: daily },
          { href: `${base}/settings`, label: "ข้อมูลร้าน", icon: "store", group: settings },
          { href: `${base}/line`, label: "แจ้งเตือน LINE", icon: "log", group: settings },
          { href: `${base}/messenger`, label: "Messenger", icon: "message", group: settings },
          { href: `${base}/team`, label: "ทีมงาน", icon: "team", group: settings },
        ]
      : [
          ...(canManageShop(role) ? [{ href: base, label: "ภาพรวมร้าน", icon: "store" as const, group: daily }] : []),
          { href: `${base}/bookings`, label: "ตารางนัด", icon: "calendar", group: daily },
          { href: `${base}/prepaid`, label: "แพ็กเกจ/เครดิต", icon: "card", group: daily },
          { href: `${base}/inbox`, label: "แชทลูกค้า", icon: "message", group: daily },
          { href: `${base}/payments`, label: "การชำระเงิน", icon: "wallet", group: daily },
          { href: `${base}/loyalty`, label: "บัตรสะสมแต้ม", icon: "check", group: daily },
          { href: `${base}/settings`, label: "ข้อมูลร้าน", icon: "store", group: settings },
          { href: `${base}/line`, label: "แจ้งเตือน LINE", icon: "log", group: settings },
          { href: `${base}/messenger`, label: "Messenger", icon: "message", group: settings },
          { href: `${base}/hours`, label: "เวลาเปิด", icon: "clock", group: settings },
          { href: `${base}/staff`, label: shop.type === "clinic" ? "แพทย์/พนักงาน" : "ช่าง", icon: "users", group: settings },
          { href: `${base}/services`, label: shop.type === "clinic" ? "หัตถการ/บริการ" : "บริการ", icon: "scissors", group: settings },
          { href: `${base}/team`, label: "ทีมงาน", icon: "team", group: settings },
        ];
  if (role === "owner") items.push({ href: `${base}/support`, label: "ติดต่อทีมงาน", icon: "message", group: settings });
  if (canManageShop(role)) items.splice(items.findIndex((i) => i.group === settings), 0, { href: `${base}/reports`, label: "รายงาน", icon: "chart", group: daily });
  const visible = canManageShop(role) ? items : items.filter((i) => i.group === daily && !(role === "kitchen" && ["wallet", "message", "store", "check"].includes(i.icon)));

  const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";
  const iconButton = `grid size-11 place-items-center rounded-control text-white hover:bg-shell-raised ${focus}`;
  const textLink = `flex min-h-11 items-center gap-2 rounded-control px-3 text-base font-medium text-white hover:bg-shell-raised ${focus}`;

  return (
    <Shell
      merchant
      top={
        <>
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <Link href={isPlatformAdmin ? "/admin" : "/dashboard"} className={`hidden shrink-0 rounded-control sm:inline-flex ${focus}`}><BrandMark /></Link>
            <div className="flex min-w-0 items-center gap-2 rounded-control bg-shell-raised px-3 py-1.5">
              {logoUrl && <Image src={logoUrl} alt="" width={36} height={36} unoptimized className="size-9 shrink-0 rounded-lg bg-white object-contain" />}
              <div className="min-w-0">
                <p className="truncate font-bold">{shop.name}</p>
                <p className="truncate text-sm">{TYPE_LABEL[shop.type]} · {ROLE_LABEL[role]}</p>
              </div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1 lg:hidden">
            {isPlatformAdmin && <Link href="/admin" aria-label="กลับศูนย์ผู้ดูแลระบบ" className={iconButton}><Icon name="store" /></Link>}
            <a href={`/s/${slug}`} target="_blank" rel="noreferrer" aria-label="ดูหน้าร้าน" className={iconButton}><Icon name="external" /></a>
            <AccountMenu />
          </div>
          <div className="hidden shrink-0 items-center gap-1 lg:flex">
            <a href={`/s/${slug}`} target="_blank" rel="noreferrer" className={textLink}><Icon name="external" className="size-4" />ดูหน้าร้านลูกค้า</a>
            <AccountMenu />
          </div>
        </>
      }
      nav={
        <div className="flex min-h-full flex-col gap-4">
          <Nav items={visible} />
        </div>
      }
    >
      <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-4">{props.children}</div>
    </Shell>
  );
}

export const instant = false;
