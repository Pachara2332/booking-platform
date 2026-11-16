"use client";

import Link from "next/link";
import Image from "next/image";
import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Field, FormMessage, inputClass, SubmitButton } from "@/components/form";
import type { ActionState } from "@/lib/action";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { markLineConversationRead, sendLineReply } from "../line/actions";
import { markMessengerConversationRead, sendMessengerReply } from "../messenger/actions";

export type InboxChannel = "line" | "messenger";

export type Conversation = {
  id: string;
  user_id: string;
  unread_count: number;
  is_following: boolean;
  last_customer_message_at: string | null;
  last_message_at: string;
  last_message_preview: string;
};

type Message = {
  id: string;
  direction: "inbound" | "outbound";
  body: string;
  status: string;
  last_error: string | null;
  created_at: string;
  sent_at: string | null;
  sent_by: string | null;
};

function timeLabel(value: string) {
  return new Intl.DateTimeFormat("th-TH", { dateStyle: "short", timeStyle: "short" }).format(new Date(value));
}

export function LineInbox({ channel, slug, shopId, conversations, customerNames, profiles, selected, messages, canReply }: {
  channel: InboxChannel;
  slug: string;
  shopId: string;
  conversations: Conversation[];
  customerNames: Record<string, string | null>;
  profiles: Record<string, { displayName: string; pictureUrl: string | null }>;
  selected: Conversation | null;
  messages: Message[];
  canReply: boolean;
}) {
  const router = useRouter();
  const messenger = channel === "messenger";
  const markRead = messenger ? markMessengerConversationRead : markLineConversationRead;
  const fallbackName = messenger ? "ลูกค้า Messenger" : "ลูกค้า LINE";
  const query = messenger ? "channel=messenger&" : "";
  const [state, action] = useActionState<ActionState, FormData>(messenger ? sendMessengerReply : sendLineReply, {});
  useEffect(() => {
    const client = supabaseBrowser();
    const prefix = messenger ? "messenger" : "line";
    const realtime = client.channel(`${prefix}-inbox-${shopId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: `${prefix}_messages`, filter: `shop_id=eq.${shopId}` }, () => router.refresh())
      .on("postgres_changes", { event: "*", schema: "public", table: `${prefix}_conversations`, filter: `shop_id=eq.${shopId}` }, () => router.refresh())
      .subscribe();
    return () => { void client.removeChannel(realtime); };
  }, [router, shopId, messenger]);

  useEffect(() => {
    if (!selected?.id || !selected.unread_count) return;
    const data = new FormData();
    data.set("slug", slug);
    data.set("conversationId", selected.id);
    data.set("lastMessageAt", selected.last_message_at);
    void markRead(data);
  }, [slug, selected?.id, selected?.unread_count, selected?.last_message_at, markRead]);

  const name = selected ? profiles[selected.user_id]?.displayName || customerNames[selected.user_id] || fallbackName : "";
  return <section className="grid gap-3">
    <header className="grid gap-1">
      <h1 className="text-2xl font-bold">แชทลูกค้า</h1>
      <p className="text-base text-zinc-600">{messenger ? "ข้อความจากเพจ Facebook ร้านนี้เท่านั้น ตอบได้ภายใน 24 ชั่วโมงหลังลูกค้าทักล่าสุด" : "ข้อความจาก OA ร้านนี้เท่านั้น ตอบจากหน้านี้ได้ทุกเมื่อที่ลูกค้ายังเพิ่มเพื่อนร้าน"}</p>
      <nav className="mt-2 flex gap-2" aria-label="ช่องทางแชท">
        {([["line", "LINE"], ["messenger", "Messenger"]] as const).map(([value, label]) => <Link key={value} href={value === "messenger" ? `/dashboard/${slug}/inbox?channel=messenger` : `/dashboard/${slug}/inbox`} aria-current={channel === value ? "page" : undefined} className={`inline-flex min-h-11 items-center rounded-xl px-4 text-base font-semibold ${channel === value ? "bg-brand text-white" : "border border-zinc-300 bg-white text-zinc-700"}`}>{label}</Link>)}
      </nav>
    </header>
    {!conversations.length ? (
      <div className="grid min-h-64 place-items-center rounded-2xl border border-dashed border-zinc-300 bg-white p-6 text-center">
        <div className="grid gap-2"><p className="text-xl font-semibold">ยังไม่มีข้อความจากลูกค้า</p><p className="text-base text-zinc-600">{messenger ? "เชื่อมเพจและตั้งค่า Webhook ในหน้า “เชื่อมเพจ Facebook ของร้าน” เพื่อรับแชท" : "เชื่อม OA และตั้งค่า Webhook ในหน้า “เชื่อม LINE OA ของร้าน” เพื่อรับแชท"}</p><Link href={`/dashboard/${slug}/${messenger ? "messenger" : "line"}`} className="mx-auto mt-2 inline-flex min-h-12 items-center rounded-xl bg-brand px-5 text-base font-semibold text-white">{messenger ? "ตั้งค่า Messenger" : "ตั้งค่า LINE OA"}</Link></div>
      </div>
    ) : <div className="grid min-h-[65dvh] overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm lg:grid-cols-[20rem_minmax(0,1fr)]">
      <aside className={`max-h-[65dvh] overflow-y-auto border-b border-zinc-200 lg:border-b-0 lg:border-r ${selected ? "hidden lg:block" : "block"}`} aria-label="รายการแชท">
        {conversations.map((conversation) => {
          const label = profiles[conversation.user_id]?.displayName || customerNames[conversation.user_id] || fallbackName;
          const picture = profiles[conversation.user_id]?.pictureUrl;
          const active = selected?.id === conversation.id;
          return <Link key={conversation.id} href={`/dashboard/${slug}/inbox?${query}conversation=${conversation.id}`} aria-current={active ? "page" : undefined} className={`grid min-h-20 gap-1 border-b border-zinc-100 px-4 py-3 ${active ? "bg-brand-soft" : "hover:bg-zinc-50"}`}>
            <span className="flex items-center justify-between gap-2"><span className="flex min-w-0 items-center gap-2">{picture ? <Image src={picture} alt="" width={40} height={40} unoptimized className="size-10 shrink-0 rounded-full object-cover" /> : <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-zinc-100 text-zinc-500">●</span>}<span className="truncate text-base font-semibold text-zinc-900">{label}</span></span><time className="shrink-0 text-sm text-zinc-500">{timeLabel(conversation.last_message_at)}</time></span>
            <span className="flex items-center justify-between gap-2"><span className="truncate text-base text-zinc-600">{conversation.last_message_preview || "เริ่มการสนทนา"}</span>{conversation.unread_count > 0 && <span className="grid size-7 shrink-0 place-items-center rounded-full bg-brand text-sm font-bold text-white">{conversation.unread_count > 9 ? "9+" : conversation.unread_count}</span>}</span>
          </Link>;
        })}
      </aside>
      <div className={`min-w-0 ${selected ? "grid" : "hidden lg:grid"} grid-rows-[auto_1fr_auto]`}>
        {selected ? <>
          <header className="flex min-h-16 items-center justify-between gap-3 border-b border-zinc-100 px-4 py-3">
            <div className="min-w-0"><Link href={`/dashboard/${slug}/inbox${messenger ? "?channel=messenger" : ""}`} className="mb-1 inline-flex min-h-9 items-center text-base font-semibold text-brand lg:hidden">← กลับไปแชท</Link><div className="flex items-center gap-2">{profiles[selected.user_id]?.pictureUrl && <Image src={profiles[selected.user_id].pictureUrl!} alt="" width={40} height={40} unoptimized className="size-10 shrink-0 rounded-full object-cover" />}<h2 className="truncate text-lg font-bold">{name}</h2></div><p className="text-sm text-zinc-500">{messenger ? canReply ? "ตอบกลับได้ภายใน 24 ชั่วโมงหลังลูกค้าทักล่าสุด" : "เกิน 24 ชั่วโมงแล้ว · รอให้ลูกค้าทักเพจเข้ามาใหม่" : selected.is_following ? "ลูกค้าเพิ่ม OA เป็นเพื่อนแล้ว" : canReply ? "ตอบกลับได้ภายใน 7 วันหลังลูกค้าทัก" : "ตอบไม่ได้ตอนนี้ · ให้ลูกค้าทัก OA ใหม่ หรือเพิ่ม/ปลดบล็อก OA ก่อน"}</p></div>
            {selected.unread_count > 0 && <form action={markRead}><input type="hidden" name="slug" value={slug} /><input type="hidden" name="conversationId" value={selected.id} /><input type="hidden" name="lastMessageAt" value={selected.last_message_at} /><button className="min-h-11 shrink-0 rounded-xl border border-zinc-300 px-3 text-sm font-semibold text-zinc-700">อ่านแล้ว</button></form>}
          </header>
          <div className="grid content-start gap-3 overflow-y-auto p-4" aria-live="polite">
            {messages.map((message) => <div key={message.id} className={`grid max-w-[88%] gap-1 ${message.direction === "outbound" ? "ml-auto justify-items-end" : "mr-auto justify-items-start"}`}>
              <p className={`whitespace-pre-wrap break-words rounded-2xl px-4 py-3 text-base ${message.direction === "outbound" ? "bg-brand text-white" : "bg-zinc-100 text-zinc-900"}`}>{message.body}</p>
              <span className="text-sm text-zinc-500">{message.direction === "outbound" ? message.status === "sent" ? "ส่งแล้ว" : message.status === "failed" ? `ส่งไม่สำเร็จ${message.last_error ? ` · ${message.last_error}` : ""}` : "รอส่ง" : "ลูกค้า"} · {timeLabel(message.sent_at ?? message.created_at)}</span>
            </div>)}
            {!messages.length && <p className="text-center text-base text-zinc-500">ยังไม่มีข้อความ พิมพ์ตอบเพื่อเริ่มแชท</p>}
          </div>
          <form action={action} className="grid gap-2 border-t border-zinc-100 p-3 sm:p-4">
            <input type="hidden" name="slug" value={slug} /><input type="hidden" name="conversationId" value={selected.id} />
            {canReply ? <>
              <Field label="ข้อความตอบกลับ" name="body" error={state.errors?.body}>
                <textarea id="body" name="body" rows={2} maxLength={messenger ? 2000 : 5000} placeholder="พิมพ์ข้อความถึงลูกค้า" className={inputClass} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} />
              </Field>
              <p className="text-sm text-zinc-500">กด Enter เพื่อส่ง · Shift + Enter เพื่อขึ้นบรรทัดใหม่</p>
              <div className="flex flex-wrap items-center gap-3"><SubmitButton>ส่งข้อความ</SubmitButton><FormMessage state={state} /></div>
            </> : <p className="rounded-xl bg-amber-50 p-3 text-base text-amber-900">{messenger ? "Messenger ให้ร้านตอบได้ภายใน 24 ชั่วโมงหลังลูกค้าทักล่าสุดเท่านั้น" : "ลูกค้าบล็อกหรือนำ OA ออกจากเพื่อน จึงส่งข้อความไม่ได้"}</p>}
          </form>
        </> : <p className="grid place-items-center p-6 text-base text-zinc-500">เลือกรายการแชทเพื่ออ่านและตอบข้อความ</p>}
      </div>
    </div>}
  </section>;
}
