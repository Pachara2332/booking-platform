import { LoadingRegion, SkeletonBlock } from "@/components/skeleton";

export default function Loading() {
  return (
    <LoadingRegion label="กำลังโหลดกล่องข้อความ LINE">
      <div className="grid min-h-[60vh] gap-4 md:grid-cols-[minmax(16rem,0.8fr)_minmax(0,1.2fr)]">
        <section className="grid content-start gap-2 rounded-2xl bg-white p-3 shadow-sm">
          <SkeletonBlock className="mb-2 h-11 w-full" />
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="flex items-center gap-3 rounded-xl p-3">
              <SkeletonBlock className="size-11 shrink-0 rounded-full" />
              <div className="grid flex-1 gap-2"><SkeletonBlock className="h-5 w-2/3" /><SkeletonBlock className="h-4 w-full" /></div>
            </div>
          ))}
        </section>
        <section className="hidden content-start gap-4 rounded-2xl bg-white p-4 shadow-sm md:grid">
          <SkeletonBlock className="h-12 w-full" />
          <div className="grid content-end gap-3 py-12">
            <SkeletonBlock className="h-12 w-3/4" />
            <SkeletonBlock className="ml-auto h-12 w-2/3" />
            <SkeletonBlock className="h-12 w-1/2" />
          </div>
          <SkeletonBlock className="h-12 w-full" />
        </section>
      </div>
    </LoadingRegion>
  );
}
