import { LoadingRegion, SkeletonBlock } from "@/components/skeleton";

export default function Loading() {
  return (
    <LoadingRegion label="กำลังโหลดหน้าจัดการร้าน">
      <div className="mx-auto grid w-full max-w-5xl content-start gap-4 p-4 sm:p-6">
        <SkeletonBlock className="h-8 w-56" />
        <SkeletonBlock className="h-24 w-full" />
        <div className="grid gap-4 lg:grid-cols-2">
          {Array.from({ length: 4 }, (_, i) => (
            <section key={i} className="grid gap-3 rounded-2xl bg-white p-4 shadow-sm">
              <SkeletonBlock className="h-6 w-2/3" />
              <SkeletonBlock className="h-12 w-full" />
              <SkeletonBlock className="h-12 w-full" />
            </section>
          ))}
        </div>
      </div>
    </LoadingRegion>
  );
}
