import { forwardRef, useId, type InputHTMLAttributes } from 'react';
import { ChevronUp, ChevronDown } from 'lucide-react';
import type { ControlVisualState } from './TextInput';

export interface NumberInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: string;
  error?: string;
  helperText?: string;
  visualState?: ControlVisualState;
  onStep?: (nextValue: number) => void;
}

export const NumberInput = forwardRef<HTMLInputElement, NumberInputProps>(
  (
    {
      label,
      error,
      helperText,
      disabled,
      className = '',
      visualState,
      id,
      min,
      max,
      step = 1,
      value,
      defaultValue,
      onStep,
      onChange,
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
      ? 'bg-[#F1F5F9] border-border text-[#475569] placeholder:text-[#475569] cursor-not-allowed'
      : hasError
        ? 'bg-surface border-error text-ink focus:border-error focus:shadow-focus-error'
        : isFocused
          ? 'bg-surface border-primary text-ink shadow-focus'
          : 'bg-surface border-border text-ink focus:border-primary focus:shadow-focus';

    const handleStep = (direction: 1 | -1) => {
      if (isDisabled) return;
      const numericStep = Number(step) || 1;
      const current = Number(value ?? defaultValue ?? 0) || 0;
      let next = current + direction * numericStep;
      if (min !== undefined) next = Math.max(Number(min), next);
      if (max !== undefined) next = Math.min(Number(max), next);
      onStep?.(next);
    };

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
        <div className="relative">
          <input
            ref={ref}
            id={inputId}
            type="number"
            min={min}
            max={max}
            step={step}
            value={value}
            defaultValue={defaultValue}
            onChange={onChange}
            disabled={isDisabled}
            aria-invalid={hasError || undefined}
            aria-describedby={describedBy}
            className={`no-native-spin h-control w-full rounded-control border pl-3.5 pr-9 text-sm outline-none transition-all placeholder:text-muted ${stateClasses} ${className}`}
            {...props}
          />
          <div className="absolute right-2 top-1/2 -translate-y-1/2 flex flex-col items-center justify-center">
            <button
              type="button"
              tabIndex={-1}
              disabled={isDisabled}
              onClick={() => handleStep(1)}
              aria-label="Increment"
              className="p-0.5 text-muted hover:text-ink disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ChevronUp className="w-3 h-3" aria-hidden="true" />
            </button>
            <button
              type="button"
              tabIndex={-1}
              disabled={isDisabled}
              onClick={() => handleStep(-1)}
              aria-label="Decrement"
              className="p-0.5 text-muted hover:text-ink disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ChevronDown className="w-3 h-3" aria-hidden="true" />
            </button>
          </div>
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

NumberInput.displayName = 'NumberInput';
