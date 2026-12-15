import { Skeleton } from './Skeleton';

export interface StatCardProps {
  label: string;
  value: string | number;
  highlighted?: boolean;
  loading?: boolean;
  className?: string;
}

export function StatCard({
  label,
  value,
  highlighted = false,
  loading = false,
  className = '',
}: StatCardProps) {
  if (loading) {
    return (
      <div
        aria-busy="true"
        className={`rounded-control border border-border bg-surface p-4 flex flex-col gap-2.5 ${className}`}
      >
        <Skeleton className="h-3 w-20 rounded-full" />
        <Skeleton className="h-6 w-12 rounded-md" />
      </div>
    );
  }

  return (
    <div
      className={`rounded-control border p-4 flex flex-col gap-1 transition-colors ${
        highlighted
          ? 'bg-primary-soft border-info-border'
          : 'bg-surface border-border'
      } ${className}`}
    >
      <span
        className={`text-xs font-medium ${
          highlighted ? 'text-primary/85' : 'text-muted'
        }`}
      >
        {label}
      </span>
      <span
        className={`text-2xl font-bold tracking-tight ${
          highlighted ? 'text-primary' : 'text-ink'
        }`}
      >
        {value}
      </span>
    </div>
  );
}
