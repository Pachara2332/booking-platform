import { LoadingRegion, SkeletonBlock } from "@/components/skeleton";

function SettingsCard({ rows }: { rows: number }) {
  return (
    <section className="grid gap-4 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
      <SkeletonBlock className="h-7 w-48 max-w-full" />
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="grid gap-2"><SkeletonBlock className="h-5 w-40 max-w-full" /><SkeletonBlock className="h-12 w-full" /></div>
      ))}
      <SkeletonBlock className="h-12 w-24" />
    </section>
  );
}

export default function Loading() {
  return (
    <LoadingRegion label="กำลังโหลดข้อมูลร้าน">
      <div className="grid gap-5">
        <SettingsCard rows={2} />
        <SettingsCard rows={5} />
        <SettingsCard rows={2} />
      </div>
    </LoadingRegion>
  );
}
