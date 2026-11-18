import Image from "next/image";
import { formatDate, formatTime } from "@/lib/format";

export type TicketView = {
  title: string;
  startsAt: string;
  doorsOpenAt: string | null;
  venueName: string | null;
  zoneName: string;
  kind: "table" | "ticket";
  tableLabel: string | null;
  partySize: number;
  code: string;
  qr: string | null;
  checkedIn: boolean;
};

export function EventTicket({ ticket, timeZone }: { ticket: TicketView; timeZone: string }) {
  return (
    <article className="overflow-hidden rounded-2xl bg-white shadow-sm" aria-label={`ตั๋ว ${ticket.title}`}>
      <div className="grid gap-1 bg-[var(--brand)] px-5 py-4 text-white">
        <span className="text-sm opacity-90">ตั๋วเข้างาน</span>
        <span className="text-xl font-bold leading-tight">{ticket.title}</span>
        <span className="text-base">{formatDate(ticket.startsAt, timeZone)} · เริ่ม {formatTime(ticket.startsAt, timeZone)} น.</span>
        {ticket.doorsOpenAt && <span className="text-sm opacity-90">ประตูเปิด {formatTime(ticket.doorsOpenAt, timeZone)} น.</span>}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 px-5 py-4 text-base">
        <div className="col-span-2">
          <dt className="text-sm text-zinc-500">โซน</dt>
          <dd className="font-semibold">{ticket.zoneName}</dd>
        </div>
        {ticket.kind === "table" && (
          <div>
            <dt className="text-sm text-zinc-500">โต๊ะ</dt>
            <dd className={ticket.tableLabel ? "text-2xl font-bold" : "pt-1 text-base font-semibold text-zinc-500"}>{ticket.tableLabel ?? "ร้านจะแจ้งเลขโต๊ะ"}</dd>
          </div>
        )}
        <div className={ticket.kind === "ticket" ? "col-span-2" : ""}>
          <dt className="text-sm text-zinc-500">{ticket.kind === "ticket" ? "จำนวนบัตร" : "จำนวนคน"}</dt>
          <dd className="text-2xl font-bold">{ticket.partySize}</dd>
        </div>
        {ticket.venueName && (
          <div className="col-span-2">
            <dt className="text-sm text-zinc-500">สถานที่</dt>
            <dd>{ticket.venueName}</dd>
          </div>
        )}
      </dl>
      <div className="relative mx-5 border-t-2 border-dashed border-zinc-200" aria-hidden="true" />
      <div className="grid justify-items-center gap-2 px-5 py-5 text-center">
        {ticket.checkedIn ? (
          <p className="rounded-full bg-green-50 px-4 py-2 font-semibold text-green-800">เข้างานแล้ว</p>
        ) : ticket.qr ? (
          <Image src={ticket.qr} alt={`QR เช็คอิน รหัส ${ticket.code}`} width={180} height={180} unoptimized className="size-44" />
        ) : null}
        <p className="font-mono text-lg font-bold tracking-widest">{ticket.code.replace(/(.{5})/, "$1 ")}</p>
        <p className="text-sm text-zinc-500">{ticket.checkedIn ? "ขอให้สนุกกับงาน" : "โชว์ QR นี้ที่หน้าประตูให้ทีมงานสแกน"}</p>
      </div>
    </article>
  );
}
