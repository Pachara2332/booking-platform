import { Suspense } from "react";
import { Icon } from "@/components/icons";
import { myLoyaltyCard } from "../loyalty-actions";

export function LoyaltyCard({ slug }: { slug: string }) {
  return (
    <Suspense fallback={null}>
      <Card slug={slug} />
    </Suspense>
  );
}

async function Card({ slug }: { slug: string }) {
  const card = await myLoyaltyCard(slug);
  if (!card) return null;
  const full = card.stamps >= card.stampsRequired;
  const extra = card.stamps - card.stampsRequired;
  return (
    <section aria-labelledby="loyalty-title" className="grid gap-3 rounded-2xl border border-hairline bg-white p-4">
      <div className="flex items-start justify-between gap-2">
        <h2 id="loyalty-title" className="text-lg font-bold">บัตรสะสมแต้ม</h2>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-sm ${full ? "bg-[var(--brand)] font-semibold text-white" : "bg-zinc-100 text-stone"}`}>
          {Math.min(card.stamps, card.stampsRequired)}/{card.stampsRequired}
        </span>
      </div>
      <p className="text-base">สะสมครบ {card.stampsRequired} แสตมป์ รับ <span className="font-semibold">{card.reward}</span></p>
      <ol aria-label={`ได้แสตมป์ ${card.stamps} จาก ${card.stampsRequired}`} className="grid grid-cols-5 gap-2">
        {Array.from({ length: card.stampsRequired }, (_, i) => (
          <li
            key={i}
            className={`flex aspect-square items-center justify-center rounded-full border-2 ${i < card.stamps ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-dashed border-zinc-300 text-zinc-400"}`}
          >
            {i < card.stamps ? <Icon name="check" className="size-5" /> : <span className="text-sm">{i + 1}</span>}
          </li>
        ))}
      </ol>
      {full ? (
        <p className="rounded-xl bg-green-50 p-3 text-base font-semibold text-green-900">แลกรางวัลได้ แจ้งพนักงานที่ร้านเพื่อรับ{card.reward}</p>
      ) : (
        <p className="text-base text-stone">อีก {card.stampsRequired - card.stamps} แสตมป์ รับแสตมป์อัตโนมัติทุกครั้งที่มาใช้บริการ</p>
      )}
      {extra > 0 && <p className="text-sm text-stone">มีแสตมป์เกินอีก {extra} ดวง ยกไปใบถัดไปหลังแลกรางวัล</p>}
    </section>
  );
}
