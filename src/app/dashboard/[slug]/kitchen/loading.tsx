import { LoadingRegion, SkeletonBlock } from "@/components/skeleton";

export default function Loading() {
  return (
    <LoadingRegion label="กำลังโหลดรายการอาหารในครัว">
      <div className="grid gap-4">
        <div className="flex items-center justify-between gap-3">
          <SkeletonBlock className="h-8 w-40" />
          <SkeletonBlock className="h-10 w-28" />
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <section key={i} className="grid gap-3 rounded-2xl bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between"><SkeletonBlock className="h-7 w-24" /><SkeletonBlock className="h-7 w-20" /></div>
              <SkeletonBlock className="h-5 w-2/3" />
              <SkeletonBlock className="h-5 w-full" />
              <SkeletonBlock className="h-11 w-full" />
            </section>
          ))}
        </div>
      </div>
    </LoadingRegion>
  );
}
