import { forwardRef, useId, type TextareaHTMLAttributes } from 'react';
import type { ControlVisualState } from './TextInput';

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  helperText?: string;
  visualState?: ControlVisualState;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ label, error, helperText, disabled, className = '', visualState, id, rows = 3, ...props }, ref) => {
    const generatedId = useId();
    const textareaId = id ?? generatedId;
    const errorId = `${textareaId}-error`;
    const helperId = `${textareaId}-helper`;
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
            htmlFor={textareaId}
            className={`text-xs font-medium leading-none ${
              isDisabled ? 'text-[#475569]' : 'text-ink'
            }`}
          >
            {label}
          </label>
        )}
        <textarea
          ref={ref}
          id={textareaId}
          rows={rows}
          disabled={isDisabled}
          aria-invalid={hasError || undefined}
          aria-describedby={describedBy}
          className={`min-h-[88px] w-full rounded-control border px-3.5 py-3 text-sm outline-none transition-all resize-y placeholder:text-muted ${stateClasses} ${className}`}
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

Textarea.displayName = 'Textarea';
