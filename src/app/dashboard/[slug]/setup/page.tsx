import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getShopAccess } from "@/lib/auth";
import { getShopSetupReadiness } from "@/lib/shop-setup";
import { Icon } from "@/components/icons";
import { canAccessShopSetup, isAppointmentShop } from "@/lib/shop-access";
import { OwnerOnly } from "../owner-only";
import { ShareBookingLink } from "./share-booking-link";
import { appointmentLabels } from "@/lib/format";

export default async function ShopSetupPage(props: PageProps<"/dashboard/[slug]/setup">) {
  const { slug } = await props.params;
  const { supabase, shop, role } = await getShopAccess(slug);
  if (!isAppointmentShop(shop.type)) notFound();
  if (!canAccessShopSetup(role)) return <OwnerOnly />;
  const labels = appointmentLabels(shop.type);

  const [{ data: hours }, { data: services }, { data: staff }, { data: assignments }] = await Promise.all([
    supabase.from("opening_hours").select("weekday").eq("shop_id", shop.id),
    supabase.from("services").select("id").eq("shop_id", shop.id).eq("active", true),
    supabase.from("staff").select("id").eq("shop_id", shop.id).eq("active", true),
    supabase.from("staff_services").select("service_id, staff_id").eq("shop_id", shop.id),
  ]);
  const readiness = getShopSetupReadiness({
    hasShopContact: Boolean(shop.address?.trim() || shop.phone?.trim()),
    openingDayCount: hours?.length ?? 0,
    activeServiceIds: (services ?? []).map((service) => service.id),
    activeStaffIds: (staff ?? []).map((member) => member.id),
    assignments: (assignments ?? []).map((assignment) => ({ serviceId: assignment.service_id, staffId: assignment.staff_id })),
  });
  if (readiness.ready) redirect(`/dashboard/${slug}`);
  const required = [
    { label: "ใส่ที่อยู่หรือเบอร์ติดต่อร้าน", href: `/dashboard/${slug}/settings`, done: readiness.hasShopContact, detail: "ช่วยให้ลูกค้ารู้ว่าจะเดินทางมาร้านหรือติดต่อร้านได้อย่างไร" },
    { label: "ตรวจเวลาเปิดร้าน", href: `/dashboard/${slug}/hours`, done: readiness.hasOpeningHours, detail: "ระบบใส่เวลาเริ่มต้นให้แล้ว ปรับเฉพาะวันที่ร้านเปิดไม่ตรงกับเวลานี้" },
    { label: `เพิ่ม${labels.service}ที่รับจอง`, href: `/dashboard/${slug}/services`, done: readiness.hasActiveServices, detail: `กำหนดชื่อ ราคา และระยะเวลาของแต่ละ${labels.service}` },
    { label: `เพิ่ม${labels.staff}ที่รับงาน`, href: `/dashboard/${slug}/staff`, done: readiness.hasActiveStaff, detail: "เพิ่มทีมงาน หรือสร้างโปรไฟล์เจ้าของที่รับงานเองโดยไม่ต้องสร้างบัญชีเพิ่ม" },
    {
      label: `จับคู่${labels.service}กับ${labels.staff}`,
      href: `/dashboard/${slug}/services`,
      done: readiness.servicesAssigned,
      detail: readiness.unassignedServiceCount > 0 ? `ยังมี ${readiness.unassignedServiceCount} ${labels.service}ที่ไม่มี${labels.staff}รับงาน` : `ตรวจว่าทุก${labels.service}มี${labels.staff}ที่รับงานได้อย่างน้อยหนึ่งคน`,
    },
  ];
  const completedCount = required.filter((item) => item.done).length;
  const nextStep = required.find((item) => !item.done);

  return (
    <div className="grid gap-5">
      <header className="grid gap-2">
        <p className="text-sm font-semibold text-brand">เริ่มต้นใช้งานร้าน</p>
        <h1 className="text-2xl font-bold sm:text-3xl">ตั้งร้านให้พร้อมรับจอง</h1>
        <p className="text-base leading-7 text-zinc-600">ทำรายการจำเป็นให้ครบ ลูกค้าจึงจะเลือก{labels.service} {labels.staff} และเวลานัดได้ถูกต้อง</p>
      </header>

      <section className="grid gap-3 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm sm:p-5" aria-label="รายการตั้งค่าร้าน">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">ก่อนเปิดรับจอง</h2>
          <p className="text-sm font-medium text-zinc-600">{completedCount} จาก {required.length} รายการพร้อม</p>
        </div>
        <div className="grid gap-3">
          {required.map((item) => (
            <Link key={item.label} href={item.href} className="flex min-h-20 items-center gap-3 rounded-xl border border-zinc-200 p-4 hover:border-brand/40 hover:bg-brand-soft/30">
              <span className={`grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold ${item.done ? "bg-emerald-100 text-emerald-800" : "bg-zinc-100 text-zinc-500"}`} aria-label={item.done ? "เสร็จแล้ว" : "ยังไม่เสร็จ"}>
                {item.done ? "✓" : "•"}
              </span>
              <span className="grid min-w-0 flex-1 gap-1">
                <span className="font-semibold text-zinc-900">{item.label}</span>
                <span className="text-sm leading-6 text-zinc-600">{item.detail}</span>
              </span>
              <Icon name="external" className="size-5 shrink-0 text-zinc-500" />
            </Link>
          ))}
        </div>
        {nextStep && (
          <Link href={nextStep.href} className="flex min-h-14 items-center justify-between gap-3 rounded-xl bg-brand px-4 py-3 font-semibold text-white">
            <span>ทำต่อ: {nextStep.label}</span>
            <span aria-hidden="true">→</span>
          </Link>
        )}
        <p className="text-sm leading-6 text-zinc-500">เลือกวันและเวลาที่ร้านรับลูกค้าจริงก่อนแชร์ลิงก์จอง เพื่อป้องกันลูกค้าจองนอกเวลาทำการ</p>
        <ShareBookingLink slug={slug} shopName={shop.name} ready={completedCount === required.length} />
      </section>

      <section className="grid gap-3 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm sm:p-5">
        <h2 className="text-lg font-semibold">ปรับหน้าร้านให้ครบ</h2>
        <p className="text-sm leading-6 text-zinc-600">รายการเหล่านี้ช่วยให้ลูกค้าจำร้านและติดต่อร้านได้ แต่ยังข้ามไปทำทีหลังได้</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <Link href={`/dashboard/${slug}/settings`} className="flex min-h-14 items-center gap-3 rounded-xl border border-zinc-200 px-4 font-medium hover:bg-zinc-50"><Icon name="store" />ใส่โลโก้และข้อมูลร้าน</Link>
          <Link href={`/dashboard/${slug}/line`} className="flex min-h-14 items-center gap-3 rounded-xl border border-zinc-200 px-4 font-medium hover:bg-zinc-50"><Icon name="log" />เชื่อมต่อและตอบแชท LINE</Link>
          <Link href={`/dashboard/${slug}/settings`} className="flex min-h-14 items-center gap-3 rounded-xl border border-zinc-200 px-4 font-medium hover:bg-zinc-50"><Icon name="wallet" />ตั้งค่ามัดจำและการชำระเงิน</Link>
          <a href={`/s/${slug}`} target="_blank" rel="noreferrer" className="flex min-h-14 items-center gap-3 rounded-xl border border-zinc-200 px-4 font-medium hover:bg-zinc-50"><Icon name="external" />ดูหน้าร้านแบบลูกค้า</a>
        </div>
      </section>

      <Link href={`/dashboard/${slug}/bookings`} className="flex min-h-14 items-center justify-center rounded-xl bg-brand px-5 text-base font-semibold text-white hover:opacity-90">ไปที่ตารางนัด</Link>
    </div>
  );
}

export const instant = false;
