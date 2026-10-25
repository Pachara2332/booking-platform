import Link from "next/link";
import { notFound } from "next/navigation";
import type { CSSProperties } from "react";
import { bookableDates, getBookingCatalog, getFoodCatalog, getPublicShop, type PublicShop } from "@/lib/shop-public";
import { BRAND } from "@/lib/format";
import { BookingFlow } from "./booking-flow";
import { OrderFlow } from "./order-flow";

export default async function ShopPage(props: PageProps<"/s/[slug]">) {
  const { slug } = await props.params;
  const shop = await getPublicShop(slug);
  if (!shop) notFound();

  return (
    <main className="mx-auto min-w-0 w-full max-w-md px-4 pt-4" style={{ "--brand": BRAND[shop.type] } as CSSProperties}>
      <header className="mb-4 flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm">
        <span className="grid size-12 place-items-center rounded-2xl bg-[var(--brand)] text-xl font-bold text-white">{shop.name.slice(0, 1)}</span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-bold">{shop.name}</h1>
          <p className="text-sm text-zinc-500">{shop.type === "food" ? "สั่งล่วงหน้า รับที่ร้าน" : "จองคิวออนไลน์"}</p>
        </div>
        <Link href={`/s/${slug}/me`} className="text-sm font-medium text-[var(--brand)] underline">
          {shop.type === "food" ? "ออเดอร์ของฉัน" : "นัดของฉัน"}
        </Link>
      </header>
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
  return <OrderFlow slug={shop.slug} timeZone={shop.timezone} menu={menu} slots={slots} prepayEnabled={shop.deposits_enabled} />;
}

export const instant = false;
