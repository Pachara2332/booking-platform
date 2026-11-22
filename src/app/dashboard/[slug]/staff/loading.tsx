import { LoadingRegion, SkeletonBlock } from "@/components/skeleton";

function StaffCard() {
  return (
    <section className="grid gap-3 rounded-2xl bg-white p-4 shadow-sm">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2"><SkeletonBlock className="h-5 w-24" /><SkeletonBlock className="h-12 w-full" /></div>
        <div className="grid gap-2"><SkeletonBlock className="h-5 w-24" /><SkeletonBlock className="h-12 w-full" /></div>
      </div>
      <SkeletonBlock className="h-5 w-28" />
      <SkeletonBlock className="h-12 w-24" />
    </section>
  );
}

export default function Loading() {
  return (
    <LoadingRegion label="กำลังโหลดรายชื่อพนักงาน">
      <div className="grid gap-4">
        {Array.from({ length: 2 }, (_, i) => (
          <div key={i} className="grid gap-3">
            <StaffCard />
            <section className="grid gap-3 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between gap-3"><SkeletonBlock className="h-5 w-24" /><SkeletonBlock className="h-4 w-40 max-w-full" /></div>
            </section>
          </div>
        ))}
        <SkeletonBlock className="mt-2 h-6 w-24" />
        <StaffCard />
      </div>
    </LoadingRegion>
  );
}
