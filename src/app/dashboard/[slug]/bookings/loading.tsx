import { LoadingRegion, SkeletonBlock } from "@/components/skeleton";

export default function Loading() {
  return (
    <LoadingRegion label="กำลังโหลดตารางนัด">
      <div className="grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SkeletonBlock className="h-8 w-40" />
          <div className="flex gap-2">
            <SkeletonBlock className="size-11" />
            <SkeletonBlock className="h-11 w-36" />
            <SkeletonBlock className="size-11" />
          </div>
        </div>
        <div className="grid gap-3 rounded-2xl bg-white p-3 shadow-sm sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <section key={i} className="grid content-start gap-3 rounded-xl border border-zinc-100 p-3">
              <SkeletonBlock className="h-6 w-2/3" />
              {Array.from({ length: 2 }, (_, j) => <SkeletonBlock key={j} className="h-20 w-full" />)}
            </section>
          ))}
        </div>
      </div>
    </LoadingRegion>
  );
}
