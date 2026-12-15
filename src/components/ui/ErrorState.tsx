import { AlertCircle, ServerCrash, UserX, WifiOff } from 'lucide-react';
import { Button } from './Button';

export type ErrorStateVariant =
  | 'invalidQr'
  | 'mentorNotFound'
  | 'duplicateUsn'
  | 'serverError'
  | 'offline'
  | 'generic';

export interface ErrorStateProps {
  variant: ErrorStateVariant;
  title?: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
}

const ERROR_CONFIG: Record<
  ErrorStateVariant,
  { title: string; message: string; actionLabel: string }
> = {
  invalidQr: {
    title: "This QR link isn't valid",
    message:
      'This link may have expired or been replaced. Ask your teacher for a current QR code and scan it again.',
    actionLabel: 'Back to start',
  },
  mentorNotFound: {
    title: 'Mentor not found',
    message:
      'We could not find a mentor for this code. Please check with your teacher for an updated link.',
    actionLabel: 'Back to start',
  },
  duplicateUsn: {
    title: 'USN already registered',
    message:
      'This USN is already registered. Contact your mentor if you believe this is a mistake.',
    actionLabel: 'Back to start',
  },
  serverError: {
    title: 'Something went wrong',
    message:
      'We could not verify this link right now due to a temporary server issue. Please try again.',
    actionLabel: 'Try again',
  },
  offline: {
    title: 'You appear to be offline',
    message:
      'Check your internet connection and try verifying the mentor link again.',
    actionLabel: 'Try again',
  },
  generic: {
    title: 'Unable to load this page',
    message:
      'An unexpected error occurred. Please try again or return to the start page.',
    actionLabel: 'Back to start',
  },
};

export function ErrorState({
  variant,
  title,
  message,
  actionLabel,
  onAction,
}: ErrorStateProps) {
  const defaults = ERROR_CONFIG[variant];
  const Icon =
    variant === 'offline'
      ? WifiOff
      : variant === 'serverError'
        ? ServerCrash
        : variant === 'mentorNotFound'
          ? UserX
          : AlertCircle;

  return (
    <div className="flex flex-col gap-4" role="alert">
      <div className="w-10 h-10 rounded-xl bg-error-bg text-error flex items-center justify-center">
        <Icon className="w-5 h-5" aria-hidden="true" />
      </div>

      <div className="flex flex-col gap-1.5">
        <h2 className="text-xl font-bold text-ink">{title ?? defaults.title}</h2>
        <p className="text-xs leading-relaxed text-muted">{message ?? defaults.message}</p>
      </div>

      {onAction && (
        <div className="pt-1">
          <Button variant="secondary" className="w-full" onClick={onAction}>
            {actionLabel ?? defaults.actionLabel}
          </Button>
        </div>
      )}
    </div>
  );
}
