"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { findCustomer, rememberContactCookie } from "@/lib/customer";
import { getPublicShop } from "@/lib/shop-public";
import { allow, RATE_LIMITED } from "@/lib/rate-limit";
import { supabaseAdmin } from "@/lib/supabase/admin";

const PHOTO_PATH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/i;
const SLIP_PATH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9]+\.(jpg|png|webp|heic)$/i;

export async function deleteCustomerAccountData(slug: string): Promise<{ ok: boolean; message: string }> {
  const shop = await getPublicShop(slug);
  const customer = shop && await findCustomer(shop.id);
  if (!shop || !customer) return { ok: false, message: "ไม่พบข้อมูลบัญชีลูกค้า" };
  if (!await allow("change")) return { ok: false, message: RATE_LIMITED };

  const db = supabaseAdmin();
  const { data: allowed, error: allowedError } = await db.rpc("customer_deletion_allowed", { p_shop: shop.id, p_customer: customer.id });
  if (allowedError || !allowed) return { ok: false, message: "กรุณาจัดการนัดหรือออเดอร์ที่ยังไม่เสร็จก่อนส่งคำขอลบข้อมูล" };

  const [bookingResult, orderResult, photoResult] = await Promise.all([
    db.from("bookings").select("id").eq("shop_id", shop.id).eq("customer_id", customer.id),
    db.from("orders").select("id").eq("shop_id", shop.id).eq("customer_id", customer.id),
    db.from("booking_reference_photos").select("object_path").eq("shop_id", shop.id).eq("customer_id", customer.id),
  ]);
  if (bookingResult.error || orderResult.error || photoResult.error) return { ok: false, message: "โหลดข้อมูลสำหรับลบไม่สำเร็จ กรุณาลองอีกครั้ง" };

  const bookingIds = (bookingResult.data ?? []).map((row) => row.id);
  const orderIds = (orderResult.data ?? []).map((row) => row.id);
  const paymentQueries = await Promise.all([
    bookingIds.length ? db.from("payments").select("id, slip_path").eq("shop_id", shop.id).in("booking_id", bookingIds) : Promise.resolve({ data: [], error: null }),
    orderIds.length ? db.from("payments").select("id, slip_path").eq("shop_id", shop.id).in("order_id", orderIds) : Promise.resolve({ data: [], error: null }),
  ]);
  if (paymentQueries.some((result) => result.error)) return { ok: false, message: "โหลดข้อมูลสำหรับลบไม่สำเร็จ กรุณาลองอีกครั้ง" };

  const photos = (photoResult.data ?? []).map((photo) => photo.object_path);
  const payments = paymentQueries.flatMap((result) => result.data ?? []);
  const slips = payments.filter((payment): payment is typeof payment & { slip_path: string } => Boolean(payment.slip_path));
  if (photos.some((path) => !PHOTO_PATH.test(path) || !path.startsWith(`${shop.id}/${customer.id}/`)) || slips.some((payment) => {
    const match = SLIP_PATH.exec(payment.slip_path);
    return !match || match[1].toLowerCase() !== shop.id.toLowerCase() || match[2].toLowerCase() !== payment.id.toLowerCase();
  })) {
    return { ok: false, message: "พบไฟล์ที่ระบุตำแหน่งไม่ถูกต้อง กรุณาติดต่อร้านให้ช่วยลบข้อมูล" };
  }

  const { data: deleted, error } = await db.rpc("anonymize_customer_profile", { p_shop: shop.id, p_customer: customer.id });
  if (error || !deleted) return { ok: false, message: "ลบข้อมูลไม่สำเร็จ กรุณาลองอีกครั้ง" };
  (await cookies()).delete(rememberContactCookie(shop.id));
  const [photoRemoval, slipRemoval] = await Promise.all([
    photos.length ? db.storage.from("booking-reference-photos").remove(photos) : Promise.resolve({ error: null }),
    slips.length ? db.storage.from("slips").remove(slips.map((payment) => payment.slip_path)) : Promise.resolve({ error: null }),
  ]);
  const filesRemoved = !photoRemoval.error && !slipRemoval.error;
  if (filesRemoved) {
    const [photoMetadata, paymentMetadata] = await Promise.all([
      db.from("booking_reference_photos").delete().eq("shop_id", shop.id).eq("customer_id", customer.id),
      slips.length ? db.from("payments").update({ slip_path: null, provider_response: null }).eq("shop_id", shop.id).in("id", slips.map((payment) => payment.id)) : Promise.resolve({ error: null }),
    ]);
    if (photoMetadata.error || paymentMetadata.error) {
      revalidatePath(`/s/${slug}/me`);
      redirect(`/s/${slug}/me?deleted=1`);
    }
  }
  revalidatePath(`/s/${slug}/me`);
  redirect(`/s/${slug}/me?deleted=1${filesRemoved ? "" : "&files=pending"}`);
}
