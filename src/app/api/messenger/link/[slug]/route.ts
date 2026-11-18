import { NextRequest, NextResponse } from "next/server";
import { findCustomer } from "@/lib/customer";
import { messengerLinkSecret, signMessengerLink } from "@/lib/messenger/link-token";
import { supabaseAdmin } from "@/lib/supabase/admin";

function redirect(url: string | URL) {
  const response = NextResponse.redirect(url, 303);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}

export async function GET(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  const back = new URL(`/s/${encodeURIComponent(slug)}/me`, request.url);
  const secret = messengerLinkSecret();
  if (!secret) return redirect(back);
  const { data: shop } = await supabaseAdmin().from("shops").select("id, messenger_page_id").eq("slug", slug).eq("active", true)
    .maybeSingle<{ id: string; messenger_page_id: string | null }>();
  if (!shop?.messenger_page_id) return redirect(back);
  const customer = await findCustomer(shop.id);
  if (!customer) return redirect(back);
  const { data: requestId } = await supabaseAdmin().rpc("create_messenger_link_request", { p_shop: shop.id, p_customer: customer.id });
  if (typeof requestId !== "string") return redirect(back);
  const target = new URL(`https://m.me/${shop.messenger_page_id}`);
  target.searchParams.set("ref", signMessengerLink(secret, shop.id, requestId));
  return redirect(target);
}
