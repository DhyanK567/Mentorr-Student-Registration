export interface SkeletonProps {
  className?: string;
}

export function Skeleton({ className = '' }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse bg-[#E2E8F0] rounded-lg ${className}`}
    />
  );
}

/**
 * Composite skeleton loader matching the Components & States sheet.
 */
export function SkeletonLoader({ className = '' }: { className?: string }) {
  return (
    <div
      aria-busy="true"
      aria-label="Loading content"
      className={`rounded-control border border-border bg-surface p-4 flex items-center justify-between gap-4 ${className}`}
    >
      <div className="flex-1 flex flex-col gap-2">
        <Skeleton className="h-2.5 w-3/4 rounded-full" />
      </div>
      <div className="flex items-center gap-3 shrink-0">
        <Skeleton className="w-9 h-9 rounded-full" />
        <Skeleton className="w-9 h-9 rounded-full" />
        <div className="flex flex-col gap-1.5">
          <Skeleton className="h-2.5 w-24 rounded-full" />
          <Skeleton className="h-2.5 w-16 rounded-full" />
        </div>
      </div>
    </div>
  );
}
