import { Info, Check, AlertCircle, X } from 'lucide-react';
import type { FeedbackVariant } from './AlertBanner';

export interface ToastProps {
  variant?: FeedbackVariant;
  message: string;
  onClose?: () => void;
  className?: string;
}

const TOAST_STYLES: Record<FeedbackVariant, { container: string; icon: string; text: string }> = {
  info: {
    container: 'bg-info-bg border-info-border',
    icon: 'text-primary',
    text: 'text-primary',
  },
  success: {
    container: 'bg-success-bg border-success-border',
    icon: 'text-success',
    text: 'text-success',
  },
  warning: {
    container: 'bg-warning-bg border-warning-border',
    icon: 'text-[#92400E]',
    text: 'text-[#92400E]',
  },
  error: {
    container: 'bg-error-bg border-error-border',
    icon: 'text-error',
    text: 'text-error',
  },
};

export function Toast({
  variant = 'info',
  message,
  onClose,
  className = '',
}: ToastProps) {
  const styles = TOAST_STYLES[variant];
  const Icon = variant === 'success' ? Check : variant === 'info' ? Info : AlertCircle;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`rounded-control border px-3.5 py-2.5 flex items-center justify-between gap-3 ${styles.container} ${className}`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <Icon aria-hidden="true" className={`w-4 h-4 shrink-0 ${styles.icon}`} />
        <span className={`text-xs font-medium truncate ${styles.text}`}>{message}</span>
      </div>
      <button
        type="button"
        onClick={onClose}
        aria-label="Close notification"
        className={`p-0.5 rounded-md hover:bg-black/5 transition-colors shrink-0 ${styles.text}`}
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
