import { NextResponse } from "next/server";
import sharp from "sharp";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function GET(_: Request, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  const db = supabaseAdmin();
  const { data: shop, error } = await db.from("shops").select("logo_path").eq("slug", slug).eq("active", true).maybeSingle<{ logo_path: string | null }>();
  if (error || !shop?.logo_path) return new NextResponse(null, { status: 404 });
  const { data: image, error: downloadError } = await db.storage.from("shop-logos").download(shop.logo_path);
  if (downloadError || !image || image.size > 2_097_152) return new NextResponse(null, { status: 404 });
  try {
    const output = await sharp(Buffer.from(await image.arrayBuffer()), { limitInputPixels: 40_000_000 }).rotate().resize(1024, 1024, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
    return new NextResponse(new Uint8Array(output), { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=60, s-maxage=300" } });
  } catch {
    return new NextResponse(null, { status: 404 });
  }
}

export const instant = false;
