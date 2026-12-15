import { Fragment } from 'react';
import { Check } from 'lucide-react';
import { REGISTRATION_STEPS } from '../../config/appConfig';

export interface StepItem {
  id: string;
  label: string;
}

export interface StepperProps {
  steps?: StepItem[];
  /** 0-based index of the current active step */
  currentStep: number;
  className?: string;
}

export function Stepper({
  steps = REGISTRATION_STEPS,
  currentStep,
  className = '',
}: StepperProps) {
  return (
    <nav aria-label="Registration progress" className={`w-full ${className}`}>
      <ol className="flex items-start w-full">
        {steps.map((step, index) => {
          const isCompleted = index < currentStep;
          const isActive = index === currentStep;
          const isLast = index === steps.length - 1;

          return (
            <Fragment key={step.id}>
              <li className="flex flex-col items-center gap-1.5 shrink-0">
                <div
                  aria-current={isActive ? 'step' : undefined}
                  className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold transition-colors ${
                    isCompleted
                      ? 'bg-primary-soft text-primary border border-info-border'
                      : isActive
                        ? 'bg-primary text-white shadow-sm'
                        : 'bg-canvas text-muted border border-border'
                  }`}
                >
                  {isCompleted ? <Check className="w-3.5 h-3.5 stroke-[2.5]" /> : index + 1}
                </div>
                <span
                  className={`text-[11px] leading-none whitespace-nowrap ${
                    isActive
                      ? 'font-semibold text-primary'
                      : isCompleted
                        ? 'font-medium text-muted'
                        : 'font-medium text-muted'
                  }`}
                >
                  {step.label}
                </span>
              </li>

              {!isLast && (
                <div
                  aria-hidden="true"
                  className={`flex-1 h-[1.5px] mt-3.5 mx-1.5 min-w-[12px] transition-colors ${
                    isCompleted ? 'bg-primary/40' : 'bg-border'
                  }`}
                />
              )}
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
