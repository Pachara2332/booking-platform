import Link from "next/link";

export type ChatMetricRow = { channel: string; customer_count: number; new_conversation_count: number; inbound_count: number; unread_count: number };

const CHANNELS = [["line", "LINE"], ["messenger", "Messenger"]] as const;

export function ChatMetrics({ slug, rows, title = "ลูกค้าทักแชท" }: { slug: string; rows: ChatMetricRow[]; title?: string }) {
  const unread = rows.reduce((sum, row) => sum + row.unread_count, 0);
  return (
    <section className="grid gap-3 rounded-2xl bg-white p-4 shadow-sm sm:p-5" aria-label={title}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{title}</h2>
        <Link href={`/dashboard/${slug}/inbox`} className="inline-flex min-h-11 items-center font-semibold text-brand underline">{unread ? `เปิดแชท · ยังไม่อ่าน ${unread.toLocaleString("th-TH")}` : "เปิดแชท"}</Link>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {CHANNELS.map(([channel, label]) => {
          const row = rows.find((item) => item.channel === channel);
          return (
            <article key={channel} className="grid content-start gap-1 rounded-xl bg-zinc-50 p-4">
              <h3 className="text-sm font-medium text-zinc-600">{label}</h3>
              <p className="text-2xl font-bold">{(row?.customer_count ?? 0).toLocaleString("th-TH")} คน</p>
              <p className="text-sm text-zinc-600">ข้อความเข้า {(row?.inbound_count ?? 0).toLocaleString("th-TH")} · แชทใหม่ {(row?.new_conversation_count ?? 0).toLocaleString("th-TH")} · ยังไม่อ่าน {(row?.unread_count ?? 0).toLocaleString("th-TH")}</p>
            </article>
          );
        })}
      </div>
      <p className="text-xs text-zinc-500">นับลูกค้าไม่ซ้ำที่ส่งข้อความในช่วงเวลาที่เลือก · ระบบเก็บข้อความ 180 วัน</p>
    </section>
  );
}
