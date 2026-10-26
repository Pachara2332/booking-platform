import { LoadingRegion, SkeletonBlock } from "@/components/skeleton";

export default function Loading() {
  return (
    <LoadingRegion label="กำลังโหลดหน้าร้าน">
      <main data-customer-ui className="mx-auto grid w-full max-w-md gap-4 px-4 pt-4">
        <SkeletonBlock className="h-32" />
        <section className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm">
          <SkeletonBlock className="size-12 shrink-0 rounded-2xl" />
          <div className="grid flex-1 gap-2">
            <SkeletonBlock className="h-6 w-3/4" />
            <SkeletonBlock className="h-5 w-1/2" />
          </div>
          <SkeletonBlock className="h-5 w-20" />
        </section>
        <div className="grid grid-cols-4 gap-2" aria-hidden="true">
          {Array.from({ length: 4 }, (_, i) => <SkeletonBlock key={i} className="h-2" />)}
        </div>
        {Array.from({ length: 4 }, (_, i) => (
          <section key={i} className="grid gap-2 rounded-2xl bg-white p-4 shadow-sm">
            <SkeletonBlock className="h-6 w-2/3" />
            <SkeletonBlock className="h-5 w-full" />
            <SkeletonBlock className="h-11 w-full" />
          </section>
        ))}
      </main>
    </LoadingRegion>
  );
}
