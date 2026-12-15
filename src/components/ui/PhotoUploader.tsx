import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { Camera } from 'lucide-react';
import { ERROR_MESSAGES, VALIDATION_CONFIG } from '../../config/appConfig';
import { validateImageMagicBytes } from '../../config/schemas';

export type PhotoUploaderVisualState = 'empty' | 'hover' | 'filled' | 'error' | 'disabled';

export interface PhotoUploaderProps {
  label?: string;
  previewUrl?: string | null;
  error?: string;
  disabled?: boolean;
  maxSizeBytes?: number;
  onFileSelect?: (file: File) => void;
  onValidationError?: (message: string) => void;
  visualState?: PhotoUploaderVisualState;
  className?: string;
}

const DEFAULT_MAX_BYTES = VALIDATION_CONFIG.MAX_PHOTO_BYTES;
const ALLOWED_TYPES: readonly string[] = VALIDATION_CONFIG.ALLOWED_PHOTO_TYPES;

export function PhotoUploader({
  label,
  previewUrl,
  error,
  disabled = false,
  maxSizeBytes = DEFAULT_MAX_BYTES,
  onFileSelect,
  onValidationError,
  visualState,
  className = '',
}: PhotoUploaderProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const resolvedState: PhotoUploaderVisualState =
    visualState ??
    (disabled
      ? 'disabled'
      : error
        ? 'error'
        : isDragging
          ? 'hover'
          : previewUrl
            ? 'filled'
            : 'empty');

  const isDisabled = disabled || resolvedState === 'disabled';

  const handleClick = () => {
    if (isDisabled) return;
    inputRef.current?.click();
  };

  const validateAndEmit = async (file: File) => {
    if (!ALLOWED_TYPES.includes(file.type)) {
      onValidationError?.(ERROR_MESSAGES.PHOTO_INVALID_TYPE);
      return;
    }
    if (file.size > maxSizeBytes) {
      onValidationError?.(ERROR_MESSAGES.PHOTO_TOO_LARGE);
      return;
    }
    const isValidSignature = await validateImageMagicBytes(file);
    if (!isValidSignature) {
      onValidationError?.(ERROR_MESSAGES.PHOTO_INVALID_TYPE);
      return;
    }
    onFileSelect?.(file);
  };

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    void validateAndEmit(file);
    e.target.value = '';
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!isDisabled) setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (isDisabled) return;
    const file = e.dataTransfer.files?.[0];
    if (file) void validateAndEmit(file);
  };

  const containerClasses: Record<PhotoUploaderVisualState, string> = {
    empty:
      'border-dashed border-border bg-surface hover:border-primary hover:bg-primary-soft/30 cursor-pointer',
    hover: 'border-dashed border-primary bg-primary-soft/40 cursor-pointer',
    filled: 'border-dashed border-border bg-surface hover:border-primary cursor-pointer',
    error: 'border-dashed border-error bg-error-bg/40 cursor-pointer',
    disabled: 'border-dashed border-border bg-[#F8FAFC] opacity-70 cursor-not-allowed',
  };

  return (
    <div className={`flex flex-col gap-1.5 w-full ${className}`}>
      {label && (
        <span className={`text-xs font-medium leading-none ${isDisabled ? 'text-muted' : 'text-ink'}`}>
          {label}
        </span>
      )}
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg"
        tabIndex={-1}
        aria-label={label ?? 'Upload profile photo'}
        disabled={isDisabled}
        onChange={handleChange}
        className="hidden"
      />
      <div
        role="button"
        tabIndex={isDisabled ? -1 : 0}
        aria-disabled={isDisabled}
        aria-label={label ?? 'Upload profile photo'}
        onClick={handleClick}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onKeyDown={(e) => {
          if (!isDisabled && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            handleClick();
          }
        }}
        className={`min-h-[68px] w-full rounded-control border-[1.5px] px-4 py-3 flex items-center gap-3 transition-all ${containerClasses[resolvedState]}`}
      >

        {resolvedState === 'filled' && previewUrl ? (
          <img
            src={previewUrl}
            alt="Profile preview"
            className="w-10 h-10 rounded-full object-cover border border-border shrink-0"
          />
        ) : (
          <div
            className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
              resolvedState === 'error'
                ? 'bg-error-bg text-primary'
                : resolvedState === 'hover'
                  ? 'bg-primary-soft text-primary'
                  : 'bg-primary-soft/80 text-primary'
            }`}
          >
            <Camera className="w-4 h-4" />
          </div>
        )}

        <div className="flex flex-col min-w-0">
          <span
            className={`text-xs font-semibold leading-snug ${
              resolvedState === 'hover'
                ? 'text-primary'
                : isDisabled
                  ? 'text-muted'
                  : 'text-ink'
            }`}
          >
            {resolvedState === 'filled' ? 'Replace photo' : 'Upload profile photo'}
          </span>
          {resolvedState === 'error' ? (
            <span className="text-[11px] text-error leading-snug">
              {error ?? 'File exceeds 2 MB. Try a smaller image.'}
            </span>
          ) : (
            <span className="text-[11px] text-muted leading-snug">JPG/PNG, max 2MB</span>
          )}
        </div>
      </div>
    </div>
  );
}
