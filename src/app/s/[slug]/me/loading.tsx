import { LoadingRegion, SkeletonBlock } from "@/components/skeleton";

export default function Loading() {
  return (
    <LoadingRegion label="กำลังโหลดนัดและออเดอร์ของคุณ">
      <main data-customer-ui className="mx-auto grid w-full max-w-md gap-4 px-4 py-4">
        <SkeletonBlock className="h-8 w-2/3" />
        {Array.from({ length: 3 }, (_, i) => (
          <section key={i} className="grid gap-3 rounded-2xl border border-hairline bg-white p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="grid flex-1 gap-2">
                <SkeletonBlock className="h-6 w-2/3" />
                <SkeletonBlock className="h-5 w-1/2" />
              </div>
              <SkeletonBlock className="h-6 w-20" />
            </div>
            <SkeletonBlock className="h-7 w-3/4" />
            <SkeletonBlock className="h-11 w-full" />
          </section>
        ))}
      </main>
    </LoadingRegion>
  );
}
