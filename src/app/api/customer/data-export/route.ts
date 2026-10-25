import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { exportCustomerData } from "@/lib/customer";
import { allow } from "@/lib/rate-limit";
import { getPublicShop } from "@/lib/shop-public";
import { supabaseAdmin } from "@/lib/supabase/admin";

const slugSchema = z.string().regex(/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/);

export async function GET(request: NextRequest) {
  if (!await allow("customer-export-ip")) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const slug = slugSchema.safeParse(request.nextUrl.searchParams.get("slug"));
  if (!slug.success) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const shop = await getPublicShop(slug.data);
  if (!shop) return NextResponse.json({ error: "not_found" }, { status: 404 });

  try {
    const data = await exportCustomerData(shop.id);
    if (!data) return NextResponse.json({ error: "not_found" }, { status: 404 });
    let photos: { uploaded_at: string; booking_code: string | null; download_url: string }[] = [];
    if (data.reference_photos.length) {
      const { data: signed, error } = await supabaseAdmin().storage.from("booking-reference-photos")
        .createSignedUrls(data.reference_photos.map((photo) => photo.object_path), 3600);
      if (error || !signed || signed.length !== data.reference_photos.length || signed.some((photo) => photo.error || !photo.signedUrl)) {
        return NextResponse.json({ error: "export_unavailable" }, { status: 503 });
      }
      photos = data.reference_photos.map((photo, index) => {
        const downloadUrl = signed[index].signedUrl;
        if (!downloadUrl) throw new Error("photo link unavailable");
        return { uploaded_at: photo.uploaded_at, booking_code: photo.booking_code, download_url: downloadUrl };
      });
    }
    const body = JSON.stringify({ ...data, reference_photos: photos }, null, 2);
    return new NextResponse(body, {
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Disposition": `attachment; filename="${slug.data}-my-data.json"`,
        "Content-Type": "application/json; charset=utf-8",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "export_unavailable" }, { status: 503 });
  }
}
