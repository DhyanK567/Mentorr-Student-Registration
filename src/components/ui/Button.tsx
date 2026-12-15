import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { Loader2 } from 'lucide-react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost';
export type ButtonVisualState = 'default' | 'hover' | 'pressed' | 'error' | 'disabled' | 'loading';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  loading?: boolean;
  loadingText?: string;
  error?: boolean;
  /** Optional visual state override for showcase/testing */
  visualState?: ButtonVisualState;
}

const VARIANT_CLASSES: Record<ButtonVariant, Record<ButtonVisualState, string>> = {
  primary: {
    default: 'bg-primary text-white hover:bg-primary-hover active:bg-primary-pressed',
    hover: 'bg-primary-hover text-white',
    pressed: 'bg-primary-pressed text-white',
    error: 'bg-error text-white hover:bg-red-700',
    disabled: 'bg-border text-[#475569] cursor-not-allowed',
    loading: 'bg-primary text-white opacity-95 cursor-wait',
  },
  secondary: {
    default:
      'bg-surface border border-border text-primary hover:border-primary active:bg-primary-soft active:border-primary/40',
    hover: 'bg-surface border border-primary text-primary',
    pressed: 'bg-primary-soft border border-primary/30 text-primary-hover',
    error: 'bg-surface border border-error text-error',
    disabled: 'bg-canvas border border-border text-[#475569] cursor-not-allowed',
    loading: 'bg-surface border border-border text-primary cursor-wait',
  },
  ghost: {
    default:
      'bg-transparent text-primary border border-transparent hover:bg-surface hover:border-primary/40 active:bg-primary-soft',
    hover: 'bg-surface border border-primary/50 text-primary',
    pressed: 'bg-primary-soft border border-transparent text-primary-hover',
    error: 'bg-transparent border border-transparent text-error',
    disabled: 'bg-transparent border border-transparent text-[#475569] cursor-not-allowed',
    loading: 'bg-transparent border border-transparent text-primary cursor-wait',
  },
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = 'primary',
      loading = false,
      loadingText = 'Please wait…',
      error = false,
      disabled = false,
      visualState,
      children,
      className = '',
      type = 'button',
      ...props
    },
    ref,
  ) => {
    const resolvedState: ButtonVisualState =
      visualState ??
      (loading ? 'loading' : disabled ? 'disabled' : error ? 'error' : 'default');

    const isActuallyDisabled = disabled || loading || resolvedState === 'disabled' || resolvedState === 'loading';

    return (
      <button
        ref={ref}
        type={type}
        disabled={isActuallyDisabled}
        className={`h-control inline-flex items-center justify-center gap-2 rounded-control px-6 text-sm font-semibold transition-all outline-none focus-visible:shadow-focus ${VARIANT_CLASSES[variant][resolvedState]} ${className}`}
        {...props}
      >
        {(loading || resolvedState === 'loading') ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            <span>{loadingText}</span>
          </>
        ) : (
          children
        )}
      </button>
    );
  },
);

Button.displayName = 'Button';
