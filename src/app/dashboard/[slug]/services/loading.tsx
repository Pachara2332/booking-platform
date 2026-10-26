import { LoadingRegion, SkeletonBlock } from "@/components/skeleton";

export default function Loading() {
  return (
    <LoadingRegion label="กำลังโหลดบริการของร้าน">
      <div className="grid gap-4">
        <header className="grid gap-2">
          <SkeletonBlock className="h-8 w-32" />
          <SkeletonBlock className="h-5 w-full max-w-md" />
        </header>
        <section className="grid gap-2 rounded-2xl border-2 border-brand/20 bg-white p-4 shadow-sm">
          <SkeletonBlock className="h-6 w-40" />
          <SkeletonBlock className="h-5 w-64 max-w-full" />
        </section>
        <section className="grid gap-3">
          <SkeletonBlock className="h-7 w-44" />
          <SkeletonBlock className="h-5 w-full max-w-2xl" />
          {Array.from({ length: 3 }, (_, i) => (
            <article key={i} className="flex min-h-16 items-center justify-between gap-3 rounded-2xl border border-zinc-200 bg-white px-4 py-3 shadow-sm sm:px-5">
              <div className="grid min-w-0 flex-1 gap-2"><SkeletonBlock className="h-6 w-48 max-w-full" /><SkeletonBlock className="h-5 w-64 max-w-full" /></div>
              <SkeletonBlock className="h-10 w-20 shrink-0" />
            </article>
          ))}
        </section>
      </div>
    </LoadingRegion>
  );
}
