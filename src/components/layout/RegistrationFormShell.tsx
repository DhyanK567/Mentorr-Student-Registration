import type { ReactNode } from 'react';
import { BookOpen, Check, Lock, ShieldCheck } from 'lucide-react';
import { APP_CONFIG, FORM_STEPS } from '../../config/appConfig';

export interface RegistrationFormShellProps {
  mentorName: string;
  currentStep: number;
  children: ReactNode;
}

/**
 * Shared desktop shell for the 4-step registration form (/register/form).
 * Reused across Personal, Academic, LeetCode, and Review steps.
 */
export function RegistrationFormShell({
  mentorName,
  currentStep,
  children,
}: RegistrationFormShellProps) {
  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      {/* Top Bar */}
      <header className="w-full bg-surface border-b border-border px-4 sm:px-8 min-h-14 sm:h-16 pt-safe flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center shrink-0">
            <BookOpen className="w-4 h-4 text-white" />
          </div>
          <span className="text-sm font-bold tracking-tight text-ink truncate">
            Mentee Registration
          </span>
        </div>

        <div className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-full bg-primary-soft text-primary text-[11px] sm:text-xs font-medium border border-info-border max-w-[165px] sm:max-w-none shrink-0">
          <ShieldCheck className="w-3.5 h-3.5 text-success shrink-0" />
          <span className="truncate">Mentor: {mentorName}</span>
        </div>
      </header>

      {/* Mobile & Tablet Step Progress Header */}
      <div className="lg:hidden w-full bg-surface border-b border-border px-4 sm:px-8 py-3">
        <div className="max-w-[960px] mx-auto flex flex-col gap-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-primary">
              {currentStep + 1} / {FORM_STEPS.length}
            </span>
            <span className="font-semibold text-ink">
              {FORM_STEPS[currentStep]?.title}
            </span>
          </div>
          <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
            {FORM_STEPS.map((step, index) => (
              <div
                key={step.id}
                className={`h-1.5 rounded-full transition-colors ${
                  index <= currentStep ? 'bg-primary' : 'bg-border'
                }`}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Main Content (stacked on mobile/tablet, two-column on lg+) */}
      <main className="flex-1 flex justify-center px-4 sm:px-8 py-5 sm:py-10 pb-safe">
        <div className="w-full max-w-[960px] flex flex-col lg:flex-row items-stretch lg:items-start gap-5 lg:gap-7">
          {/* Desktop Left Sidebar */}
          <aside className="hidden lg:flex w-[248px] shrink-0 flex-col gap-4">
            <div className="rounded-card bg-surface border border-border p-5 shadow-card">
              <p className="text-[11px] font-bold uppercase tracking-wider text-primary">
                REGISTRATION
              </p>
              <h2 className="text-lg font-bold text-ink mt-1 mb-4">Your progress</h2>

              <ol className="flex flex-col gap-2">
                {FORM_STEPS.map((step, index) => {
                  const isActive = index === currentStep;
                  const isCompleted = index < currentStep;

                  return (
                    <li
                      key={step.id}
                      className={`flex items-center gap-3 px-3 py-2.5 rounded-control transition-colors ${
                        isActive ? 'bg-primary-soft' : ''
                      }`}
                    >
                      <div
                        className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold shrink-0 ${
                          isCompleted
                            ? 'bg-primary-soft text-primary border border-info-border'
                            : isActive
                              ? 'bg-primary text-white'
                              : 'bg-[#F1F5F9] text-muted'
                        }`}
                      >
                        {isCompleted ? <Check className="w-3.5 h-3.5 stroke-[2.5]" /> : index + 1}
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span
                          className={`text-xs font-semibold leading-tight ${
                            isActive ? 'text-primary' : 'text-ink'
                          }`}
                        >
                          {step.title}
                        </span>
                        <span className="text-[11px] text-muted leading-tight mt-0.5">
                          {step.subtitle}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>

            <div className="rounded-card bg-primary-soft border border-info-border p-4">
              <Lock className="w-4 h-4 text-primary mb-2" />
              <p className="text-xs font-semibold text-primary">Shared with your mentor</p>
              <p className="text-[11px] text-primary/80 leading-relaxed mt-0.5">
                Your details are used for campus mentorship.
              </p>
            </div>
          </aside>

          {/* Right Form Card */}
          <section className="flex-1 min-w-0 rounded-card bg-surface border border-border p-4 sm:p-7 shadow-card">
            {children}
          </section>
        </div>
      </main>

      {/* Footer */}
      <footer className="w-full bg-surface border-t border-border px-4 sm:px-8 h-12 flex items-center justify-between text-xs text-muted shrink-0">
        <span>{APP_CONFIG.PROGRAM_NAME}</span>
        <span>{APP_CONFIG.APP_TITLE}</span>
      </footer>
    </div>
  );
}
