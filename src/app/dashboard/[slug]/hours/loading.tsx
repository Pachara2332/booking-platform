import { LoadingRegion, SkeletonBlock } from "@/components/skeleton";

export default function Loading() {
  return (
    <LoadingRegion label="กำลังโหลดเวลาเปิดร้าน">
      <section className="grid gap-4 rounded-2xl bg-white p-4 shadow-sm sm:p-5">
        <div className="grid gap-3">
          {Array.from({ length: 7 }, (_, i) => (
            <div key={i} className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 border-b border-zinc-100 pb-3 sm:grid-cols-[140px_1fr_1fr]">
              <SkeletonBlock className="h-5 w-20" />
              <div className="col-span-2 grid grid-cols-2 gap-2 sm:col-span-2">
                <SkeletonBlock className="h-12 w-full" />
                <SkeletonBlock className="h-12 w-full" />
              </div>
            </div>
          ))}
        </div>
        <SkeletonBlock className="h-5 w-48 max-w-full" />
        <SkeletonBlock className="h-12 w-24" />
      </section>
    </LoadingRegion>
  );
}
