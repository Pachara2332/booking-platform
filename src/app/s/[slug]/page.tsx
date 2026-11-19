import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import type { CSSProperties } from "react";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { savedContactFor } from "@/lib/customer";
import { bookableDates, getBookingCatalog, getEventCatalog, getFoodCatalog, getHours, getPublicShop, localDate, type PublicShop } from "@/lib/shop-public";
import { brandColor } from "@/lib/format";
import { getShopHoursDisplay } from "@/lib/shop-hours-display";
import { BookingFlow } from "./booking-flow";
import { OrderFlow } from "./order-flow";
import { bookingWindow, leftLabel, when } from "./event-shared";

export default async function ShopPage(props: PageProps<"/s/[slug]">) {
  const { slug } = await props.params;
  const shop = await getPublicShop(slug);
  if (!shop) notFound();
  const logoUrl = shop.logo_path ? supabaseAdmin().storage.from("shop-logos").getPublicUrl(shop.logo_path).data.publicUrl : null;
  const bannerUrl = shop.banner_path ? supabaseAdmin().storage.from("shop-banners").getPublicUrl(shop.banner_path).data.publicUrl : null;
  const today = localDate(new Date(), shop.timezone);
  let hoursDisplay = null;
  if (shop.type !== "food" && shop.type !== "event") {
    const { hours, closed } = await getHours(shop.id, today);
    hoursDisplay = getShopHoursDisplay(hours, closed, today);
  }

  return (
    <main data-customer-ui className="mx-auto min-w-0 w-full max-w-md px-4 pt-4" style={{ "--brand": brandColor(shop) } as CSSProperties}>
      {bannerUrl && <Image src={bannerUrl} alt={`ภาพปกร้าน ${shop.name}`} width={640} height={200} unoptimized className="mb-3 h-32 w-full rounded-2xl object-cover" />}
      <header className="mb-4 grid grid-cols-1 gap-3 rounded-2xl bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {logoUrl ? <Image src={logoUrl} alt={`โลโก้ร้าน ${shop.name}`} width={48} height={48} unoptimized className="size-12 shrink-0 rounded-2xl bg-white p-1 object-contain" /> : <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-[var(--brand)] text-xl font-bold text-white">{shop.name.slice(0, 1)}</span>}
          <div className="min-w-0 flex-1 basis-36">
            <h1 className="line-clamp-2 break-words text-xl font-bold">{shop.name}</h1>
            <p className="text-base text-zinc-500">{shop.type === "food" ? "สั่งล่วงหน้า รับที่ร้าน" : shop.type === "event" ? "จองโต๊ะร่วมงาน" : "จองคิวออนไลน์"}</p>
            {shop.address && <p className="line-clamp-2 text-sm text-zinc-600">{shop.address}</p>}
          </div>
          <Link href={`/s/${slug}/me`} className="ml-auto inline-flex min-h-11 shrink-0 items-center whitespace-nowrap text-base font-medium text-[var(--brand)] underline">
            {shop.type === "food" ? "ออเดอร์ของฉัน" : shop.type === "event" ? "การจองของฉัน" : "นัดของฉัน"}
          </Link>
        </div>
        {hoursDisplay && <details className="border-t border-zinc-100 pt-3 text-base">
          <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-2">
            <span className="rounded-full bg-zinc-100 px-3 py-1 font-medium">{hoursDisplay.today}</span>
            <span className="font-medium text-[var(--brand)]">ดูทั้งสัปดาห์</span>
          </summary>
          <dl className="grid gap-2 pt-2">
            {hoursDisplay.days.map((day) => <div key={day.weekday} className="flex justify-between gap-3"><dt>{day.name}</dt><dd className="text-right text-zinc-600">{day.label}</dd></div>)}
          </dl>
        </details>}
        {(shop.address || shop.phone) && <div className="flex gap-2">
          {shop.phone && <a className="flex min-h-11 flex-1 items-center justify-center rounded-xl border-2 border-[var(--brand)] px-3 font-semibold text-[var(--brand)]" href={`tel:${shop.phone.replace(/[^\d+]/g, "")}`} aria-label={`โทรหาร้าน ${shop.phone}`}>โทรหาร้าน</a>}
          {shop.address && <a className="flex min-h-11 flex-1 items-center justify-center rounded-xl border-2 border-[var(--brand)] px-3 font-semibold text-[var(--brand)]" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(shop.address)}`} target="_blank" rel="noreferrer" aria-label={`เปิดแผนที่ ${shop.address}`}>เปิดแผนที่</a>}
        </div>}
      </header>
      {shop.type === "food" ? <FoodSection shop={shop} /> : shop.type === "event" ? <EventSection shop={shop} /> : <BookingSection shop={shop} />}
    </main>
  );
}

async function BookingSection({ shop }: { shop: PublicShop }) {
  const [{ services, staff }, dates, saved] = await Promise.all([getBookingCatalog(shop.id), bookableDates(shop), savedContactFor(shop.id)]);
  return <BookingFlow slug={shop.slug} timeZone={shop.timezone} services={services} staff={staff} dates={dates} cancelHours={shop.cancel_before_hours} depositsEnabled={shop.deposits_enabled} saved={saved} />;
}

async function FoodSection({ shop }: { shop: PublicShop }) {
  const [{ menu, slots }, saved] = await Promise.all([getFoodCatalog(shop), savedContactFor(shop.id)]);
  return <OrderFlow slug={shop.slug} timeZone={shop.timezone} menu={menu} slots={slots} paymentConfigured={shop.deposits_enabled} saved={saved} />;
}

async function EventSection({ shop }: { shop: PublicShop }) {
  const events = await getEventCatalog(shop);
  const now = new Date().getTime();
  if (!events.length) return <p className="rounded-2xl bg-white p-4 text-base text-zinc-500 shadow-sm">ยังไม่มีงานที่เปิดให้จอง ติดตามงานถัดไปได้เร็ว ๆ นี้</p>;
  return (
    <section className="grid gap-3 pb-6">
      <h2 className="text-lg font-bold">งานที่เปิดจอง</h2>
      {events.map((e) => {
        const full = e.zones.every((z) => z.left === 0);
        const win = bookingWindow(e, shop.timezone, now);
        const locked = win.closed;
        const body = (
          <>
            {e.poster_url && <Image src={e.poster_url} alt={`โปสเตอร์ ${e.title}`} width={640} height={800} unoptimized className="h-auto w-full bg-zinc-100 object-contain" />}
            <span className="grid gap-1 p-4">
              <span className="text-lg font-bold">{e.title}</span>
              <span className="text-base">{when(e, shop.timezone)}</span>
              {(e.venue_name || e.venue_address) && <span className="text-base text-zinc-600">{e.venue_name ?? e.venue_address}</span>}
              <span className="mt-2 flex items-center justify-between gap-3">
                <span className={`text-sm font-semibold ${locked ? "text-zinc-500" : "text-[var(--brand)]"}`}>{win.closed ? win.label : full ? "เต็มแล้ว · เข้าคิวรอได้" : leftLabel(e.zones)}</span>
                {!locked && (win.open
                  ? <span className="rounded-xl bg-[var(--brand)] px-4 py-2 text-base font-semibold text-white">จอง</span>
                  : <span className="rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">{win.label}</span>)}
              </span>
              {win.open && win.label && !full && <span className="text-sm text-zinc-500">{win.label}</span>}
            </span>
          </>
        );
        return locked
          ? <div key={e.id} className="grid overflow-hidden rounded-2xl bg-white opacity-60 shadow-sm">{body}</div>
          : <Link key={e.id} href={`/s/${shop.slug}/e/${e.id}`} className="grid overflow-hidden rounded-2xl bg-white shadow-sm">{body}</Link>;
      })}
    </section>
  );
}

export const instant = false;
