import { forwardRef, useId, type SelectHTMLAttributes } from 'react';
import { ChevronDown } from 'lucide-react';
import type { ControlVisualState } from './TextInput';

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  helperText?: string;
  placeholder?: string;
  options: SelectOption[];
  visualState?: ControlVisualState;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  (
    {
      label,
      error,
      helperText,
      disabled,
      placeholder = 'Select an option',
      options,
      value,
      defaultValue,
      title,
      className = '',
      visualState,
      id,
      ...props
    },
    ref,
  ) => {
    const generatedId = useId();
    const selectId = id ?? generatedId;
    const errorId = `${selectId}-error`;
    const helperId = `${selectId}-helper`;
    const describedBy =
      [error ? errorId : null, helperText && !error ? helperId : null]
        .filter(Boolean)
        .join(' ') || undefined;

    const isDisabled = disabled || visualState === 'disabled';
    const hasError = Boolean(error) || visualState === 'error';
    const isFocused = visualState === 'focus';
    const currentValue = value !== undefined ? value : defaultValue;
    const isEmpty = !currentValue || currentValue === '';
    const selectedOption = options.find((opt) => opt.value === String(currentValue ?? ''));
    const resolvedTitle = title ?? (selectedOption ? selectedOption.label : undefined);

    const stateClasses = isDisabled
      ? 'bg-[#F1F5F9] border-border text-[#475569] cursor-not-allowed'
      : hasError
        ? 'bg-surface border-error focus:border-error focus:shadow-focus-error'
        : isFocused
          ? 'bg-surface border-primary shadow-focus'
          : 'bg-surface border-border focus:border-primary focus:shadow-focus';

    return (
      <div className="flex flex-col gap-1.5 w-full">
        {label && (
          <label
            htmlFor={selectId}
            className={`text-xs font-medium leading-none ${
              isDisabled ? 'text-[#475569]' : 'text-ink'
            }`}
          >
            {label}
          </label>
        )}
        <div className="relative">
          <select
            ref={ref}
            id={selectId}
            disabled={isDisabled}
            value={value}
            defaultValue={defaultValue}
            title={resolvedTitle}
            aria-invalid={hasError || undefined}
            aria-describedby={describedBy}
            className={`h-control w-full appearance-none truncate rounded-control border pl-3.5 pr-10 text-sm outline-none transition-all ${
              isEmpty && !isDisabled ? 'text-muted' : isDisabled ? 'text-[#475569]' : 'text-ink'
            } ${stateClasses} ${className}`}
            {...props}
          >
            <option value="" disabled hidden>
              {placeholder}
            </option>
            {options.map((opt) => (
              <option key={opt.value} value={opt.value} className="text-ink">
                {opt.label}
              </option>
            ))}
          </select>
          <ChevronDown
            aria-hidden="true"
            className={`pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 ${
              isDisabled ? 'text-muted opacity-40' : 'text-muted'
            }`}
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

Select.displayName = 'Select';
