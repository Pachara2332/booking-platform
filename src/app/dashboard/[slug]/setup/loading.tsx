import { LoadingRegion, SkeletonBlock } from "@/components/skeleton";

export default function Loading() {
  return (
    <LoadingRegion label="กำลังโหลดรายการตั้งค่าร้าน">
      <div className="grid gap-5">
        <header className="grid gap-2">
          <SkeletonBlock className="h-5 w-36" />
          <SkeletonBlock className="h-9 w-64 max-w-full" />
          <SkeletonBlock className="h-5 w-full max-w-xl" />
        </header>
        <section className="grid gap-3 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <SkeletonBlock className="h-6 w-40" />
            <SkeletonBlock className="h-5 w-24" />
          </div>
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex min-h-20 items-center gap-3 rounded-xl border border-zinc-200 p-4">
              <SkeletonBlock className="size-8 shrink-0 rounded-full" />
              <div className="grid min-w-0 flex-1 gap-2"><SkeletonBlock className="h-5 w-48 max-w-full" /><SkeletonBlock className="h-4 w-64 max-w-full" /></div>
            </div>
          ))}
        </section>
        <section className="grid gap-3 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm sm:p-5">
          <SkeletonBlock className="h-6 w-44" />
          <SkeletonBlock className="h-5 w-full max-w-xl" />
          <div className="grid gap-2 sm:grid-cols-2">
            {Array.from({ length: 4 }, (_, i) => <SkeletonBlock key={i} className="h-14 w-full" />)}
          </div>
        </section>
        <SkeletonBlock className="h-14 w-full" />
      </div>
    </LoadingRegion>
  );
}
