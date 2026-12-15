import { forwardRef, useId, type InputHTMLAttributes } from 'react';

export type ControlVisualState = 'default' | 'focus' | 'filled' | 'error' | 'disabled';

export interface TextInputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
  /** Optional visual state override for showcase/testing */
  visualState?: ControlVisualState;
}

export const TextInput = forwardRef<HTMLInputElement, TextInputProps>(
  ({ label, error, helperText, disabled, className = '', visualState, id, ...props }, ref) => {
    const generatedId = useId();
    const inputId = id ?? generatedId;
    const errorId = `${inputId}-error`;
    const helperId = `${inputId}-helper`;
    const describedBy =
      [error ? errorId : null, helperText && !error ? helperId : null]
        .filter(Boolean)
        .join(' ') || undefined;

    const isDisabled = disabled || visualState === 'disabled';
    const hasError = Boolean(error) || visualState === 'error';
    const isFocused = visualState === 'focus';

    const stateClasses = isDisabled
      ? 'bg-[#F1F5F9] border-border text-[#475569] placeholder:text-[#475569] cursor-not-allowed'
      : hasError
        ? 'bg-surface border-error text-ink focus:border-error focus:shadow-focus-error'
        : isFocused
          ? 'bg-surface border-primary text-ink shadow-focus'
          : 'bg-surface border-border text-ink focus:border-primary focus:shadow-focus';

    return (
      <div className="flex flex-col gap-1.5 w-full">
        {label && (
          <label
            htmlFor={inputId}
            className={`text-xs font-medium leading-none ${
              isDisabled ? 'text-[#475569]' : 'text-ink'
            }`}
          >
            {label}
          </label>
        )}
        <input
          ref={ref}
          id={inputId}
          disabled={isDisabled}
          aria-invalid={hasError || undefined}
          aria-describedby={describedBy}
          className={`h-control w-full rounded-control border px-3.5 text-sm outline-none transition-all placeholder:text-muted ${stateClasses} ${className}`}
          {...props}
        />
        {error ? (
          <p id={errorId} role="alert" className="text-xs text-error leading-tight">
            {error}
          </p>
        ) : (
          helperText && (
            <p id={helperId} className="text-xs text-muted leading-tight">
              {helperText}
            </p>
          )
        )}
      </div>
    );
  },
);

TextInput.displayName = 'TextInput';
