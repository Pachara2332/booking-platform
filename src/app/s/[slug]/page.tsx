import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import type { CSSProperties } from "react";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { bookableDates, getBookingCatalog, getFoodCatalog, getHours, getPublicShop, localDate, type PublicShop } from "@/lib/shop-public";
import { BRAND } from "@/lib/format";
import { getShopHoursDisplay } from "@/lib/shop-hours-display";
import { BookingFlow } from "./booking-flow";
import { OrderFlow } from "./order-flow";

export default async function ShopPage(props: PageProps<"/s/[slug]">) {
  const { slug } = await props.params;
  const shop = await getPublicShop(slug);
  if (!shop) notFound();
  const logoUrl = shop.logo_path ? supabaseAdmin().storage.from("shop-logos").getPublicUrl(shop.logo_path).data.publicUrl : null;
  const bannerUrl = shop.banner_path ? supabaseAdmin().storage.from("shop-banners").getPublicUrl(shop.banner_path).data.publicUrl : null;
  const today = localDate(new Date(), shop.timezone);
  let hoursDisplay = null;
  if (shop.type !== "food") {
    const { hours, closed } = await getHours(shop.id, today);
    hoursDisplay = getShopHoursDisplay(hours, closed, today);
  }

  return (
    <main data-customer-ui className="mx-auto min-w-0 w-full max-w-md px-4 pt-4" style={{ "--brand": BRAND[shop.type] } as CSSProperties}>
      {bannerUrl && <Image src={bannerUrl} alt={`ภาพปกร้าน ${shop.name}`} width={640} height={200} unoptimized className="mb-3 h-32 w-full rounded-2xl object-cover" />}
      <header className="mb-4 flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm">
        {logoUrl ? <Image src={logoUrl} alt={`โลโก้ร้าน ${shop.name}`} width={48} height={48} unoptimized className="size-12 rounded-2xl bg-white p-1 object-contain" /> : <span className="grid size-12 place-items-center rounded-2xl bg-[var(--brand)] text-xl font-bold text-white">{shop.name.slice(0, 1)}</span>}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-bold">{shop.name}</h1>
          <p className="text-base text-zinc-500">{shop.type === "food" ? "สั่งล่วงหน้า รับที่ร้าน" : "จองคิวออนไลน์"}</p>
        </div>
        <Link href={`/s/${slug}/me`} className="text-base font-medium text-[var(--brand)] underline">
          {shop.type === "food" ? "ออเดอร์ของฉัน" : "นัดของฉัน"}
        </Link>
      </header>
      {(shop.address || shop.phone) && <section className="mb-4 grid gap-2 rounded-2xl border border-zinc-200 bg-white p-4 text-base shadow-sm">
        {shop.address && <div><p className="font-medium">ที่ตั้งร้าน</p><a className="mt-1 inline-block text-[var(--brand)] underline" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(shop.address)}`} target="_blank" rel="noreferrer">{shop.address} · เปิดแผนที่</a></div>}
        {shop.phone && <div><p className="font-medium">ติดต่อร้าน</p><a className="mt-1 inline-block text-[var(--brand)] underline" href={`tel:${shop.phone.replace(/[^\d+]/g, "")}`}>{shop.phone} · โทรหาร้าน</a></div>}
      </section>}
      {hoursDisplay && <section className="mb-4 rounded-2xl border border-zinc-200 bg-white p-4 text-base shadow-sm" aria-label="เวลาเปิดร้าน">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">เวลาเปิดร้าน</h2>
          <span className="rounded-full bg-zinc-100 px-3 py-1 font-medium">{hoursDisplay.today}</span>
        </div>
        <details className="mt-3 border-t border-zinc-100 pt-3">
          <summary className="min-h-11 cursor-pointer py-2 font-medium text-[var(--brand)]">ดูเวลาเปิดทั้งสัปดาห์</summary>
          <dl className="grid gap-2 pt-2">
            {hoursDisplay.days.map((day) => <div key={day.weekday} className="flex justify-between gap-3"><dt>{day.name}</dt><dd className="text-right text-zinc-600">{day.label}</dd></div>)}
          </dl>
        </details>
      </section>}
      {shop.type === "food" ? <FoodSection shop={shop} /> : <BookingSection shop={shop} />}
    </main>
  );
}

async function BookingSection({ shop }: { shop: PublicShop }) {
  const [{ services, staff }, dates] = await Promise.all([getBookingCatalog(shop.id), bookableDates(shop)]);
  return <BookingFlow slug={shop.slug} timeZone={shop.timezone} services={services} staff={staff} dates={dates} cancelHours={shop.cancel_before_hours} depositsEnabled={shop.deposits_enabled} />;
}

async function FoodSection({ shop }: { shop: PublicShop }) {
  const { menu, slots } = await getFoodCatalog(shop);
  return <OrderFlow slug={shop.slug} timeZone={shop.timezone} menu={menu} slots={slots} paymentConfigured={shop.deposits_enabled} />;
}

export const instant = false;
