import { Info, Check, AlertCircle } from 'lucide-react';

export type FeedbackVariant = 'info' | 'success' | 'warning' | 'error';

export interface AlertBannerProps {
  variant?: FeedbackVariant;
  title: string;
  description?: string;
  className?: string;
}

const ALERT_STYLES: Record<
  FeedbackVariant,
  { container: string; icon: string; title: string; desc: string }
> = {
  info: {
    container: 'bg-info-bg border-info-border',
    icon: 'text-primary',
    title: 'text-primary',
    desc: 'text-primary/85',
  },
  success: {
    container: 'bg-success-bg border-success-border',
    icon: 'text-success',
    title: 'text-success',
    desc: 'text-success',
  },
  warning: {
    container: 'bg-warning-bg border-warning-border',
    icon: 'text-[#92400E]',
    title: 'text-[#92400E]',
    desc: 'text-[#92400E]',
  },
  error: {
    container: 'bg-error-bg border-error-border',
    icon: 'text-error',
    title: 'text-error',
    desc: 'text-error',
  },
};

export function AlertBanner({
  variant = 'info',
  title,
  description,
  className = '',
}: AlertBannerProps) {
  const styles = ALERT_STYLES[variant];
  const Icon = variant === 'success' ? Check : variant === 'info' ? Info : AlertCircle;

  return (
    <div
      role="alert"
      aria-live={variant === 'error' ? 'assertive' : 'polite'}
      className={`rounded-control border px-4 py-3 flex items-start gap-2.5 ${styles.container} ${className}`}
    >
      <Icon aria-hidden="true" className={`w-4 h-4 mt-0.5 shrink-0 ${styles.icon}`} />
      <div className="flex flex-col gap-0.5 min-w-0">
        <p className={`text-xs font-semibold leading-snug ${styles.title}`}>{title}</p>
        {description && (
          <p className={`text-[11px] leading-snug ${styles.desc}`}>{description}</p>
        )}
      </div>
    </div>
  );
}
