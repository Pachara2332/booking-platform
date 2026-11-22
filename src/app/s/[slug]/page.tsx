import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import type { CSSProperties } from "react";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { savedContactFor } from "@/lib/customer";
import { bookableDates, getBookingCatalog, getEventCatalog, getFoodCatalog, getHours, getPublicShop, localDate, type PublicShop } from "@/lib/shop-public";
import { brandColor } from "@/lib/format";
import { getShopHoursDisplay } from "@/lib/shop-hours-display";
import { Icon } from "@/components/icons";
import { BookingFlow } from "./booking-flow";
import { OrderFlow } from "./order-flow";
import { bookingWindow, leftLabel, when } from "./event-shared";
import { cancelRule } from "./cancel-policy";

const TYPE_ICON = { salon: "scissors", barber: "scissors", clinic: "shield", food: "utensils", event: "calendar" } as const;
const monthShort = (iso: string, timeZone: string) => new Intl.DateTimeFormat("th-TH", { month: "short", timeZone }).format(new Date(iso));
const dayOfMonth = (iso: string, timeZone: string) => new Intl.DateTimeFormat("en-US", { day: "numeric", timeZone }).format(new Date(iso));

export default async function ShopPage(props: PageProps<"/s/[slug]">) {
  const { slug } = await props.params;
  const shop = await getPublicShop(slug);
  if (!shop) notFound();
  const logoUrl = shop.logo_path ? supabaseAdmin().storage.from("shop-logos").getPublicUrl(shop.logo_path).data.publicUrl : null;
  const bannerUrl = shop.banner_path ? supabaseAdmin().storage.from("shop-banners").getPublicUrl(shop.banner_path).data.publicUrl : null;
  const today = localDate(new Date(), shop.timezone);
  let hoursDisplay = null;
  if (shop.type !== "event") {
    const { hours, closed } = await getHours(shop.id, today);
    hoursDisplay = getShopHoursDisplay(hours, closed, today);
  }

  const pill = "inline-flex min-h-11 items-center gap-1.5 rounded-full border border-zinc-300 bg-white px-4 text-base font-medium";

  return (
    <main data-customer-ui className="mx-auto min-w-0 w-full max-w-md px-4" style={{ "--brand": brandColor(shop) } as CSSProperties}>
      <div className="relative -mx-4 h-36 overflow-hidden bg-[var(--brand)]">
        {bannerUrl ? <Image src={bannerUrl} alt={`ภาพปกร้าน ${shop.name}`} width={640} height={200} unoptimized className="size-full object-cover" /> : <>
          <span aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(rgb(255_255_255/0.16)_1.5px,transparent_1.5px)] [background-size:18px_18px]" />
          <span aria-hidden="true" className="absolute -right-6 -bottom-10 size-44 rounded-full bg-white/10" />
          <Icon name={TYPE_ICON[shop.type]} className="absolute right-8 bottom-4 size-16 rotate-[-12deg] text-white/25" />
        </>}
        <Link href={`/s/${slug}/me`} className="absolute top-3 right-3 inline-flex min-h-11 items-center rounded-full bg-black/35 px-4 text-base font-medium text-white backdrop-blur-sm">
          {shop.type === "food" ? "ออเดอร์ของฉัน" : shop.type === "event" ? "การจองของฉัน" : "นัดของฉัน"}
        </Link>
      </div>
      <header className="mb-2 grid gap-3 pb-4">
        {logoUrl ? <Image src={logoUrl} alt={`โลโก้ร้าน ${shop.name}`} width={72} height={72} unoptimized className="relative -mt-9 size-18 rounded-2xl border-4 border-paper bg-white object-contain" /> : <span className="relative -mt-9 grid size-18 place-items-center rounded-2xl border-4 border-paper bg-white text-3xl font-bold text-[var(--brand)]">{Array.from(shop.name.replace(/^[เแโใไ]/, ""))[0] ?? ""}</span>}
        <div className="grid gap-0.5">
          <h1 className="line-clamp-2 break-words text-2xl font-bold">{shop.name}</h1>
          <p className="text-base text-stone">{shop.type === "food" ? "สั่งล่วงหน้า รับที่ร้าน" : shop.type === "event" ? "จองโต๊ะร่วมงาน" : "จองคิวออนไลน์"}{hoursDisplay ? ` · ${hoursDisplay.today}` : ""}</p>
          {shop.address && <p className="line-clamp-2 text-sm text-stone">{shop.address}</p>}
        </div>
        {(shop.address || shop.phone) && <div className="flex flex-wrap gap-2">
          {shop.phone && <a className={pill} href={`tel:${shop.phone.replace(/[^\d+]/g, "")}`} aria-label={`โทรหาร้าน ${shop.phone}`}><Icon name="phone" className="size-4" />โทรหาร้าน</a>}
          {shop.address && <a className={pill} href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(shop.address)}`} target="_blank" rel="noreferrer" aria-label={`เปิดแผนที่ ${shop.address}`}><Icon name="mapPin" className="size-4" />แผนที่</a>}
        </div>}
        {hoursDisplay && <details className="group text-base">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 font-medium text-[var(--brand)]">
            <Icon name="clock" className="size-4" />เวลาเปิดทั้งสัปดาห์<Icon name="chevronDown" className="size-4 transition group-open:rotate-180" />
          </summary>
          <dl className="grid gap-2 rounded-2xl border border-hairline bg-white p-4">
            {hoursDisplay.days.map((day) => <div key={day.weekday} className="flex justify-between gap-3"><dt>{day.name}</dt><dd className="text-right text-stone">{day.label}</dd></div>)}
          </dl>
        </details>}
        {shop.cancel_policy && <details className="group text-base">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 font-medium text-[var(--brand)]">
            <Icon name="shield" className="size-4" />นโยบายการยกเลิกและคืนเงิน<Icon name="chevronDown" className="size-4 transition group-open:rotate-180" />
          </summary>
          <div className="grid gap-2 rounded-2xl border border-hairline bg-white p-4">
            <p className="text-sm text-stone">{cancelRule(shop.type, shop.cancel_before_hours, shop.deposits_enabled)}</p>
            <p className="whitespace-pre-line break-words">{shop.cancel_policy}</p>
          </div>
        </details>}
      </header>
      {shop.type === "food" ? <FoodSection shop={shop} /> : shop.type === "event" ? <EventSection shop={shop} /> : <BookingSection shop={shop} />}
    </main>
  );
}

async function BookingSection({ shop }: { shop: PublicShop }) {
  const [{ services, staff }, dates, saved] = await Promise.all([getBookingCatalog(shop.id), bookableDates(shop), savedContactFor(shop.id)]);
  return <BookingFlow slug={shop.slug} shopType={shop.type} timeZone={shop.timezone} services={services} staff={staff} dates={dates} cancelHours={shop.cancel_before_hours} cancelPolicy={shop.cancel_policy ?? null} depositsEnabled={shop.deposits_enabled} saved={saved} />;
}

async function FoodSection({ shop }: { shop: PublicShop }) {
  const [{ menu, slots }, saved] = await Promise.all([getFoodCatalog(shop), savedContactFor(shop.id)]);
  return <OrderFlow slug={shop.slug} timeZone={shop.timezone} menu={menu} slots={slots} paymentConfigured={shop.deposits_enabled} cancelPolicy={shop.cancel_policy ?? null} saved={saved} />;
}

async function EventSection({ shop }: { shop: PublicShop }) {
  const events = await getEventCatalog(shop);
  const now = new Date().getTime();
  if (!events.length) return <p className="rounded-2xl border border-hairline bg-white p-4 text-base text-stone">ยังไม่มีงานที่เปิดให้จอง ติดตามงานถัดไปได้เร็ว ๆ นี้</p>;
  return (
    <section className="grid gap-4 pb-8">
      <h2 className="text-lg font-bold">งานที่เปิดจอง</h2>
      {events.map((e) => {
        const full = e.zones.every((z) => z.left === 0);
        const win = bookingWindow(e, shop.timezone, now);
        const locked = win.closed;
        const body = (
          <>
            <span className="relative block bg-[var(--brand)]">
              {e.poster_url ? <Image src={e.poster_url} alt={`โปสเตอร์ ${e.title}`} width={640} height={800} unoptimized className="h-auto w-full object-contain" /> : <span className="block h-28" />}
              <span className="absolute top-3 right-3 grid min-w-12 rounded-xl bg-white px-2 py-1 text-center text-night">
                <span className="text-xs">{monthShort(e.starts_at, shop.timezone)}</span>
                <span className="text-xl leading-6 font-bold">{dayOfMonth(e.starts_at, shop.timezone)}</span>
              </span>
            </span>
            <span className="grid gap-1 p-4">
              <span className="text-lg font-bold">{e.title}</span>
              <span className="text-sm text-stone">{when(e, shop.timezone)}</span>
              {(e.venue_name || e.venue_address) && <span className="flex items-center gap-1 text-sm text-stone"><Icon name="mapPin" className="size-4 shrink-0" />{e.venue_name ?? e.venue_address}</span>}
              <span className="mt-2 flex items-center justify-between gap-3">
                <span className={`text-sm font-semibold ${locked ? "text-stone" : "text-[var(--brand)]"}`}>{win.closed ? win.label : full ? "เต็มแล้ว · เข้าคิวรอได้" : leftLabel(e.zones)}</span>
                {!locked && (win.open
                  ? <span className="rounded-full bg-[var(--brand)] px-5 py-2 text-base font-semibold text-white">จอง</span>
                  : <span className="rounded-full bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">{win.label}</span>)}
              </span>
              {win.open && win.label && !full && <span className="text-sm text-stone">{win.label}</span>}
            </span>
          </>
        );
        return locked
          ? <div key={e.id} className="grid overflow-hidden rounded-2xl border border-hairline bg-white opacity-60">{body}</div>
          : <Link key={e.id} href={`/s/${shop.slug}/e/${e.id}`} className="grid overflow-hidden rounded-2xl border border-hairline bg-white">{body}</Link>;
      })}
    </section>
  );
}

export const instant = false;
