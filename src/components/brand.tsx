export function BrandMark({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-bold ${className}`}>
      <span className="grid size-8 place-items-center rounded-xl bg-brand text-sm text-white shadow-sm">Q</span>
      <span>Queue Desk</span>
    </span>
  );
}
