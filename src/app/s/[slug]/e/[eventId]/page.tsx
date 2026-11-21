import Link from "next/link";
import { notFound } from "next/navigation";
import type { CSSProperties } from "react";
import { savedContactFor } from "@/lib/customer";
import { brandColor } from "@/lib/format";
import { getEventCatalog, getPublicShop } from "@/lib/shop-public";
import { EventFlow } from "../../event-flow";
import { bookingWindow } from "../../event-shared";
import { Icon } from "@/components/icons";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export default async function EventPage(props: PageProps<"/s/[slug]/e/[eventId]">) {
  const { slug, eventId } = await props.params;
  const shop = await getPublicShop(slug);
  if (!shop || shop.type !== "event" || !UUID.test(eventId)) notFound();
  const [events, saved] = await Promise.all([getEventCatalog(shop), savedContactFor(shop.id)]);
  const event = events.find((e) => e.id === eventId);
  if (!event) notFound();
  return (
    <main data-customer-ui className="mx-auto grid min-w-0 w-full max-w-md gap-4 px-4 pt-4" style={{ "--brand": brandColor(shop) } as CSSProperties}>
      <nav className="flex items-center justify-between gap-3">
        <Link href={`/s/${slug}`} className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-zinc-300 bg-white pr-4 pl-3 text-base font-medium"><Icon name="arrowLeft" className="size-4" />งานทั้งหมด</Link>
        <Link href={`/s/${slug}/me`} className="inline-flex min-h-11 items-center rounded-full border border-zinc-300 bg-white px-4 text-base font-medium">การจองของฉัน</Link>
      </nav>
      <EventFlow key={event.id} slug={slug} timeZone={shop.timezone} event={event} booking={bookingWindow(event, shop.timezone, new Date().getTime())} cancelHours={shop.cancel_before_hours} cancelPolicy={shop.cancel_policy ?? null} saved={saved} />
    </main>
  );
}

export const instant = false;
