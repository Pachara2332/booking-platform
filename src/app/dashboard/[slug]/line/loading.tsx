import { LoadingRegion, SkeletonBlock } from "@/components/skeleton";

export default function Loading() {
  return (
    <LoadingRegion label="กำลังโหลดการตั้งค่า LINE">
      <section className="grid gap-4 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
        <div className="grid gap-2"><SkeletonBlock className="h-8 w-64 max-w-full" /><SkeletonBlock className="h-5 w-full max-w-2xl" /></div>
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="grid gap-2"><SkeletonBlock className="h-5 w-52 max-w-full" /><SkeletonBlock className="h-12 w-full" /></div>
        ))}
        <div className="grid gap-3 rounded-xl bg-zinc-50 p-4"><SkeletonBlock className="h-5 w-64 max-w-full" /><SkeletonBlock className="h-10 w-full" /><SkeletonBlock className="h-5 w-full" /><SkeletonBlock className="h-5 w-3/4 max-w-full" /></div>
        <SkeletonBlock className="h-12 w-44" />
      </section>
    </LoadingRegion>
  );
}
