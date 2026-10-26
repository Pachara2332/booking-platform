export function LoadingRegion({ children, label = "กำลังโหลดเนื้อหา" }: { children: React.ReactNode; label?: string }) {
  return <div role="status" aria-label={label} aria-busy="true">{children}</div>;
}

export function SkeletonBlock({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={`motion-safe:animate-pulse rounded-xl bg-zinc-200 ${className}`} />;
}
