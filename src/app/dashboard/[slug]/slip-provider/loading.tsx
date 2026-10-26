import { LoadingRegion, SkeletonBlock } from "@/components/skeleton";

export default function Loading() {
  return (
    <LoadingRegion label="กำลังโหลดการตั้งค่าตรวจสลิป">
      <section className="grid gap-4 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
        <div className="grid gap-2"><SkeletonBlock className="h-7 w-56 max-w-full" /><SkeletonBlock className="h-5 w-full max-w-xl" /></div>
        {Array.from({ length: 2 }, (_, i) => (
          <div key={i} className="grid gap-2"><SkeletonBlock className="h-5 w-52 max-w-full" /><SkeletonBlock className="h-12 w-full" /></div>
        ))}
        <SkeletonBlock className="h-12 w-24" />
      </section>
    </LoadingRegion>
  );
}
