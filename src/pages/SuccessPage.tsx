import { useEffect, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { BookOpen, Check, Lock } from 'lucide-react';
import { useMentor } from '../context/useMentor';
import { useRegistration } from '../context/useRegistration';

interface SummarySnapshot {
  studentName: string;
  usn: string;
  department: string;
  year: number | null;
}

function SuccessIllustration() {
  return (
    <div
      className="relative w-full h-[160px] sm:h-[220px] flex items-center justify-center overflow-hidden rounded-xl my-2"
      style={{
        backgroundImage: 'radial-gradient(rgba(165, 180, 252, 0.14) 1px, transparent 1px)',
        backgroundSize: '14px 14px',
      }}
    >
      {/* Concentric faint rings */}
      <div className="absolute w-48 h-48 rounded-full border border-indigo-300/15" />
      <div className="absolute w-36 h-36 rounded-full border border-dashed border-indigo-300/20" />

      {/* Accent dots */}
      <span className="absolute left-12 top-1/2 -translate-y-6 w-1.5 h-1.5 rounded-full bg-emerald-300/90" />
      <span className="absolute right-12 bottom-14 w-1.5 h-1.5 rounded-full bg-emerald-300/90" />

      {/* Rounded square with large checkmark */}
      <div className="w-24 h-24 rounded-2xl bg-[#312E81] border border-indigo-400/25 flex items-center justify-center shadow-lg">
        <Check className="w-11 h-11 text-emerald-300 stroke-[2.75]" />
      </div>
    </div>
  );
}

export function SuccessPage() {
  const { confirmedMentor } = useMentor();
  const { state, clearFormData } = useRegistration();

  const [snapshot] = useState<SummarySnapshot>(() => ({
    studentName: state.personal.fullName,
    usn: state.personal.usn,
    department: state.academic.department || confirmedMentor?.department || '',
    year: state.academic.year,
  }));

  const clearedRef = useRef(false);

  useEffect(() => {
    if (state.submissionResult && !clearedRef.current) {
      clearedRef.current = true;
      clearFormData();
    }
  }, [state.submissionResult, clearFormData]);

  if (!state.submissionResult) {
    const redirectUrl = confirmedMentor?.id
      ? `/${encodeURIComponent(confirmedMentor.id)}`
      : '/';
    return <Navigate to={redirectUrl} replace />;
  }

  const mentorName = confirmedMentor?.name ?? 'your mentor';
  const yearLabel = snapshot.year ? ` · Year ${snapshot.year}` : '';

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      {/* Header */}
      <header className="w-full bg-surface border-b border-border px-4 sm:px-8 min-h-14 sm:h-16 pt-safe flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center shrink-0">
            <BookOpen className="w-4 h-4 text-white" />
          </div>
          <span className="text-sm font-bold tracking-tight text-ink truncate">
            Mentee Registration
          </span>
        </div>

        <div className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-full bg-primary-soft text-primary text-[11px] sm:text-xs font-medium border border-info-border whitespace-nowrap shrink-0">
          <Lock className="w-3.5 h-3.5 shrink-0" />
          <span>Secure registration</span>
        </div>
      </header>

      {/* Main Two-Column Content */}
      <main className="flex-1 flex items-center justify-center px-4 sm:px-8 py-6 sm:py-12">
        <div className="w-full max-w-[880px] grid grid-cols-1 lg:grid-cols-[380px_1fr] gap-6 lg:gap-10 items-center">
          {/* Left Dark-Indigo Brand Panel */}
          <aside className="rounded-[20px] bg-brand-dark text-white p-6 sm:p-8 flex flex-col justify-between lg:min-h-[480px] shadow-card">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-indigo-300">
              <BookOpen className="w-3.5 h-3.5" />
              <span>CAMPUS MENTORSHIP</span>
            </div>

            <SuccessIllustration />

            <div className="flex flex-col gap-3">
              <h1 className="text-[24px] font-bold leading-snug text-white">
                Your next chapter starts here.
              </h1>
              <p className="text-xs leading-relaxed text-indigo-200/85">
                Stay connected with your mentor as you progress through the program.
              </p>
            </div>

            <div className="pt-5 mt-5 border-t border-white/10 flex items-center gap-2 text-[11px] font-medium uppercase tracking-wider text-indigo-300">
              <Lock className="w-3.5 h-3.5" />
              <span>MENTORSHIP ENROLLMENT</span>
            </div>
          </aside>

          {/* Right Success Card Column */}
          <div className="flex flex-col items-start w-full max-w-[420px]">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-primary mb-3">
              <Check className="w-3.5 h-3.5 text-success stroke-[2.5]" />
              <span>REGISTRATION COMPLETE</span>
            </div>

            <div className="w-full rounded-card bg-surface border border-border p-7 shadow-card flex flex-col gap-5">
              {/* Green Check with soft scale-in entrance animation */}
              <div className="w-10 h-10 rounded-xl bg-success-bg text-success flex items-center justify-center animate-scale-in">
                <Check className="w-5 h-5 stroke-[2.5]" />
              </div>

              <div className="flex flex-col gap-1.5">
                <h2 className="text-2xl font-bold text-ink">You&apos;re registered!</h2>
                <p className="text-sm text-muted leading-relaxed">
                  Your registration has been submitted to {mentorName}.
                </p>
              </div>

              {/* Mentor Card */}
              <div className="rounded-control border border-border bg-canvas/70 p-4 flex flex-col gap-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted">
                  MENTOR
                </span>
                <span className="text-sm font-bold text-ink">{mentorName}</span>
                {snapshot.department && (
                  <span className="text-xs text-muted">
                    {snapshot.department}
                    {yearLabel}
                  </span>
                )}
              </div>

              {/* What's next */}
              <div className="rounded-control bg-canvas/60 border border-border/70 px-3.5 py-2.5 text-xs text-muted leading-relaxed">
                <span className="font-semibold text-ink">What&apos;s next?</span> Your mentor will
                let you know how to get started.
              </div>

              {/* Quiet caption with student name, USN, and reference */}
              <p className="text-[11px] text-muted leading-relaxed pt-1 border-t border-border/60">
                {snapshot.studentName && snapshot.usn
                  ? `${snapshot.studentName} (${snapshot.usn}) · `
                  : ''}
                Reference: {state.submissionResult.reference}
              </p>

              {/* Back box redirecting to the mentor's starting page */}
              {confirmedMentor?.id && (
                <Link
                  to={`/${encodeURIComponent(confirmedMentor.id)}`}
                  className="w-full h-control inline-flex items-center justify-center rounded-control border border-border bg-surface px-6 text-sm font-semibold text-primary transition-all hover:border-primary active:bg-primary-soft active:border-primary/40 outline-none focus-visible:shadow-focus focus-visible:ring-2 focus-visible:ring-primary/40"
                >
                  Back
                </Link>
              )}
            </div>

            {/* Footer note under card */}
            <p className="mt-3 flex items-center gap-1.5 text-xs text-muted">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>Your details are shared only with your mentor.</span>
            </p>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="w-full bg-surface border-t border-border px-8 h-12 flex items-center justify-between text-xs text-muted shrink-0">
        <span>Campus Mentorship Program</span>
        <span>Mentee Registration</span>
      </footer>
    </div>
  );
}
