import { LoadingRegion, SkeletonBlock } from "@/components/skeleton";

export default function Loading() {
  return (
    <LoadingRegion label="กำลังโหลดรายการชำระเงิน">
      <div className="grid gap-4">
        <SkeletonBlock className="h-16 w-full" />
        <div className="grid gap-2">
          {Array.from({ length: 5 }, (_, i) => (
            <section key={i} className="grid gap-3 rounded-2xl bg-white p-4 shadow-sm sm:grid-cols-[1fr_auto] sm:items-center">
              <div className="grid gap-2"><div className="flex flex-wrap items-center gap-2"><SkeletonBlock className="h-6 w-24" /><SkeletonBlock className="h-6 w-20" /><SkeletonBlock className="h-5 w-56 max-w-full" /></div><SkeletonBlock className="h-5 w-44 max-w-full" /><SkeletonBlock className="h-4 w-full max-w-lg" /></div>
              <div className="flex gap-2"><SkeletonBlock className="h-11 w-24" /><SkeletonBlock className="h-11 w-28" /></div>
            </section>
          ))}
        </div>
      </div>
    </LoadingRegion>
  );
}
