export function SkeletonLine({ className = '' }) {
  return <div className={`animate-pulse rounded-sm bg-[#e7ecf2] ${className}`} />;
}

export function SkeletonCard() {
  return (
    <div className="border border-gov-line bg-white p-4">
      <SkeletonLine className="mb-3 h-3 w-1/3" />
      <SkeletonLine className="mb-2 h-2.5 w-full" />
      <SkeletonLine className="h-2.5 w-2/3" />
    </div>
  );
}

export function SkeletonTable({ rows = 5 }) {
  return (
    <div className="border border-gov-line bg-white">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="border-b border-gov-line p-3 last:border-0">
          <SkeletonLine className="h-3 w-full" />
        </div>
      ))}
    </div>
  );
}

export function SkeletonStatCards({ count = 4 }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="border border-gov-line bg-white p-3">
          <SkeletonLine className="mb-2 h-2.5 w-2/3" />
          <SkeletonLine className="h-5 w-1/3" />
        </div>
      ))}
    </div>
  );
}
