import { forwardRef, useId, type InputHTMLAttributes } from 'react';
import type { ControlVisualState } from './TextInput';

export interface PhoneInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: string;
  error?: string;
  helperText?: string;
  prefix?: string;
  visualState?: ControlVisualState;
}

export const PhoneInput = forwardRef<HTMLInputElement, PhoneInputProps>(
  (
    {
      label,
      error,
      helperText,
      prefix = '+91',
      disabled,
      className = '',
      visualState,
      id,
      ...props
    },
    ref,
  ) => {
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
      ? 'bg-[#F1F5F9] border-border text-[#475569] cursor-not-allowed'
      : hasError
        ? 'bg-surface border-error text-ink focus-within:border-error focus-within:shadow-focus-error'
        : isFocused
          ? 'bg-surface border-primary text-ink shadow-focus'
          : 'bg-surface border-border text-ink focus-within:border-primary focus-within:shadow-focus';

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
        <div
          className={`h-control w-full rounded-control border px-3.5 flex items-center gap-2.5 transition-all ${stateClasses}`}
        >
          <span
            aria-hidden="true"
            className={`text-sm font-semibold select-none shrink-0 ${
              isDisabled ? 'text-[#475569]' : 'text-ink'
            }`}
          >
            {prefix}
          </span>
          <input
            ref={ref}
            id={inputId}
            type="tel"
            inputMode="numeric"
            disabled={isDisabled}
            aria-invalid={hasError || undefined}
            aria-describedby={describedBy}
            className={`w-full h-full bg-transparent text-sm outline-none placeholder:text-muted disabled:cursor-not-allowed ${className}`}
            {...props}
          />
        </div>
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

PhoneInput.displayName = 'PhoneInput';
