import { LoadingRegion, SkeletonBlock } from "@/components/skeleton";

export default function Loading() {
  return (
    <LoadingRegion label="กำลังโหลดหน้าร้าน">
      <main data-customer-ui className="mx-auto grid w-full max-w-md gap-4 px-4">
        <SkeletonBlock className="-mx-4 h-36 rounded-none" />
        <section className="grid gap-3">
          <SkeletonBlock className="relative -mt-12 size-18 rounded-2xl" />
          <SkeletonBlock className="h-7 w-3/4" />
          <SkeletonBlock className="h-5 w-1/2" />
          <div className="flex gap-2">
            <SkeletonBlock className="h-11 w-28 rounded-full" />
            <SkeletonBlock className="h-11 w-24 rounded-full" />
          </div>
        </section>
        {Array.from({ length: 4 }, (_, i) => (
          <section key={i} className="flex items-center gap-3 border-b border-hairline py-4">
            <div className="grid flex-1 gap-2">
              <SkeletonBlock className="h-5 w-2/3" />
              <SkeletonBlock className="h-4 w-1/3" />
            </div>
            <SkeletonBlock className="h-5 w-14" />
          </section>
        ))}
      </main>
    </LoadingRegion>
  );
}
