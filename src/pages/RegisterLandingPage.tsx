import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BookOpen, Check, Loader2, Lock } from 'lucide-react';
import { ApiError, type ApiErrorCode } from '../api/httpClient';
import { getMentor, type Mentor } from '../api/mentors';
import { isValidMentorId } from '../config/appConfig';
import { useMentor } from '../context/useMentor';
import { Button, ErrorState, Skeleton } from '../components/ui';

type LandingState = 'verifying' | 'valid' | 'invalid' | 'offline' | 'server_error';

function getInitials(name: string): string {
  const cleaned = name.replace(/^(Dr\.|Prof\.|Mr\.|Ms\.|Mrs\.)\s+/i, '').trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'M';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function mapErrorToState(err: unknown): LandingState {
  const code: ApiErrorCode =
    err instanceof ApiError
      ? err.code
      : err instanceof Error && err.name === 'NOT_FOUND'
        ? 'NOT_FOUND'
        : 'SERVER_ERROR';

  if (code === 'NETWORK_ERROR' || code === 'TIMEOUT') {
    return 'offline';
  }
  if (code === 'SERVER_ERROR' || code === 'RATE_LIMITED') {
    return 'server_error';
  }
  return 'invalid';
}

export function RegisterLandingPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { setConfirmedMentor } = useMentor();

  const mentorId = searchParams.get('mentor')?.trim() ?? '';
  const hasValidParamFormat = Boolean(mentorId) && isValidMentorId(mentorId);

  const [attempt, setAttempt] = useState(0);
  const [fetchedKey, setFetchedKey] = useState<string | null>(null);
  const [rejectedByUser, setRejectedByUser] = useState(false);
  const [mentor, setMentor] = useState<Mentor | null>(null);
  const [errorState, setErrorState] = useState<LandingState>('invalid');

  const requestKey = `${mentorId}:${attempt}`;

  useEffect(() => {
    if (!hasValidParamFormat) {
      return;
    }

    let cancelled = false;

    getMentor(mentorId)
      .then((found) => {
        if (cancelled) return;
        setMentor(found);
        setFetchedKey(requestKey);
        setRejectedByUser(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setMentor(null);
        setErrorState(mapErrorToState(err));
        setFetchedKey(requestKey);
      });

    return () => {
      cancelled = true;
    };
  }, [mentorId, hasValidParamFormat, requestKey]);

  const status: LandingState = !hasValidParamFormat || rejectedByUser
    ? 'invalid'
    : fetchedKey !== requestKey
      ? 'verifying'
      : mentor
        ? 'valid'
        : errorState;

  const handleConfirm = () => {
    if (!mentor) return;
    setConfirmedMentor(mentor);
    navigate(`/register/form?mentor=${encodeURIComponent(mentor.id)}`);
  };

  const handleNotMyMentor = () => {
    setConfirmedMentor(null);
    setRejectedByUser(true);
  };

  const handleBackToStart = () => {
    setConfirmedMentor(null);
    navigate('/');
  };

  const handleRetry = () => {
    setRejectedByUser(false);
    setAttempt((n) => n + 1);
  };

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      {/* Header */}
      <header className="w-full bg-surface border-b border-border px-4 sm:px-8 min-h-14 sm:h-16 pt-safe flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center shrink-0">
            <BookOpen className="w-4 h-4 text-white" aria-hidden="true" />
          </div>
          <span className="text-sm font-bold tracking-tight text-ink truncate">
            Mentee Registration
          </span>
        </div>

        <div className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-full bg-primary-soft text-primary text-[11px] sm:text-xs font-medium border border-info-border whitespace-nowrap shrink-0">
          <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Secure registration</span>
        </div>
      </header>

      {/* Main Centered Enrollment Card */}
      <main className="flex-1 flex items-center justify-center px-4 sm:px-8 py-6 sm:py-12">
        <div className="flex flex-col items-start w-full max-w-[420px]">
            <span className="text-[11px] font-bold uppercase tracking-wider text-primary mb-3">
              QR ENROLLMENT
            </span>

            <div
              className="w-full rounded-card bg-surface border border-border p-5 sm:p-7 shadow-card"
              aria-busy={status === 'verifying'}
            >
              {/* STATE 1: Verifying */}
              {status === 'verifying' && (
                <div className="flex flex-col gap-4" role="status" aria-live="polite">
                  <div className="w-10 h-10 rounded-xl bg-primary-soft text-primary flex items-center justify-center">
                    <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                  </div>

                  <div className="flex flex-col gap-1">
                    <h2 className="text-xl font-bold text-ink">Verifying your mentor…</h2>
                    <p className="text-sm text-muted">
                      Please wait while we check the QR link.
                    </p>
                  </div>

                  <Skeleton className="w-20 h-20 rounded-xl bg-[#D9D9D9]" />

                  <div className="rounded-control border border-border bg-canvas/50 p-3.5 flex items-center gap-3">
                    <Skeleton className="w-10 h-10 rounded-full shrink-0" />
                    <div className="flex-1 flex flex-col gap-2">
                      <Skeleton className="h-2.5 w-2/3 rounded-full" />
                      <Skeleton className="h-2.5 w-1/2 rounded-full" />
                    </div>
                  </div>
                </div>
              )}

              {/* STATE 2: Valid */}
              {status === 'valid' && mentor && (
                <div className="flex flex-col gap-5">
                  <h2 className="text-xl font-bold text-ink">You&apos;re registering under</h2>

                  <div className="rounded-control border border-border bg-canvas/50 p-3.5 flex items-center gap-3.5">
                    <div
                      aria-hidden="true"
                      className="w-11 h-11 rounded-full bg-primary-hover text-white font-bold text-sm flex items-center justify-center shrink-0"
                    >
                      {getInitials(mentor.name)}
                    </div>
                    <div className="flex flex-col gap-1 min-w-0">
                      <span className="text-sm font-semibold text-ink truncate">
                        {mentor.name}
                      </span>
                      <span className="text-xs text-muted truncate">{mentor.department}</span>
                      <span className="inline-flex items-center gap-1 self-start px-2.5 py-0.5 rounded-full bg-success-bg text-success text-[11px] font-medium">
                        <Check className="w-3 h-3 stroke-[2.5]" aria-hidden="true" />
                        <span>Verified mentor</span>
                      </span>
                    </div>
                  </div>

                  <p className="text-xs text-muted">Please confirm this is your mentor.</p>

                  <div className="flex flex-col gap-2">
                    <Button variant="primary" className="w-full" onClick={handleConfirm}>
                      Confirm &amp; Continue
                    </Button>
                    <Button variant="ghost" className="w-full" onClick={handleNotMyMentor}>
                      This isn&apos;t my mentor
                    </Button>
                  </div>
                </div>
              )}

              {/* STATE 3: Invalid QR */}
              {status === 'invalid' && (
                <ErrorState variant="invalidQr" onAction={handleBackToStart} />
              )}

              {/* STATE 4: Network / Timeout */}
              {status === 'offline' && (
                <ErrorState variant="offline" onAction={handleRetry} />
              )}

              {/* STATE 5: Server Error */}
              {status === 'server_error' && (
                <ErrorState variant="serverError" onAction={handleRetry} />
              )}
            </div>

            {/* Footer note under every card */}
            <p className="mt-3 flex items-center gap-1.5 text-xs text-muted">
              <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Your details are shared only with your mentor.</span>
            </p>
          </div>
      </main>

      {/* Footer */}
      <footer className="w-full bg-surface border-t border-border px-4 sm:px-8 h-12 flex items-center justify-between text-xs text-muted shrink-0">
        <span>Campus Mentorship Program</span>
        <span>Mentee Registration</span>
      </footer>
    </div>
  );
}
