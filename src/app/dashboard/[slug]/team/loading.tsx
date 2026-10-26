import { LoadingRegion, SkeletonBlock } from "@/components/skeleton";

export default function Loading() {
  return (
    <LoadingRegion label="กำลังโหลดทีมงาน">
      <div className="grid gap-4">
        <section className="grid gap-3 rounded-2xl bg-white p-4 shadow-sm">
          <SkeletonBlock className="h-6 w-36" />
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="flex flex-wrap items-center gap-3 border-t border-zinc-100 pt-3">
              <div className="grid min-w-0 flex-1 gap-2"><SkeletonBlock className="h-5 w-56 max-w-full" /><SkeletonBlock className="h-4 w-28" /></div>
              <SkeletonBlock className="h-11 w-28" />
              <SkeletonBlock className="h-11 w-20" />
            </div>
          ))}
        </section>
        <section className="grid gap-4 rounded-2xl bg-white p-4 shadow-sm">
          <SkeletonBlock className="h-6 w-32" />
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2"><SkeletonBlock className="h-5 w-20" /><SkeletonBlock className="h-12 w-full" /></div>
            <div className="grid gap-2"><SkeletonBlock className="h-5 w-20" /><SkeletonBlock className="h-12 w-full" /></div>
          </div>
          <SkeletonBlock className="h-12 w-48" />
        </section>
      </div>
    </LoadingRegion>
  );
}
