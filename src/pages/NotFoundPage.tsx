import { useNavigate } from 'react-router-dom';
import { AlertCircle, BookOpen, Lock } from 'lucide-react';
import { APP_CONFIG } from '../config/appConfig';
import { Button } from '../components/ui';

export function NotFoundPage() {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      {/* Header */}
      <header className="w-full bg-surface border-b border-border px-4 sm:px-8 min-h-14 sm:h-16 pt-safe flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center shrink-0">
            <BookOpen className="w-4 h-4 text-white" />
          </div>
          <span className="text-sm font-bold tracking-tight text-ink truncate">
            {APP_CONFIG.APP_TITLE}
          </span>
        </div>

        <div className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-full bg-primary-soft text-primary text-[11px] sm:text-xs font-medium border border-info-border whitespace-nowrap shrink-0">
          <Lock className="w-3.5 h-3.5 shrink-0" />
          <span>Secure registration</span>
        </div>
      </header>

      {/* Main Centered 404 Card */}
      <main className="flex-1 flex items-center justify-center px-4 sm:px-8 py-6 sm:py-12">
        <div className="w-full max-w-[420px] rounded-card bg-surface border border-border p-5 sm:p-7 shadow-card flex flex-col gap-4">
          <div className="w-10 h-10 rounded-xl bg-error-bg text-error flex items-center justify-center">
            <AlertCircle className="w-5 h-5" />
          </div>

          <div className="flex flex-col gap-1.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-primary">
              404 · PAGE NOT FOUND
            </p>
            <h1 className="text-xl font-bold text-ink">We couldn&apos;t find that page</h1>
            <p className="text-xs leading-relaxed text-muted">
              The link you followed may be broken or the page may have moved. Return to the
              registration start page or scan your mentor&apos;s QR code again.
            </p>
          </div>

          <div className="pt-1">
            <Button variant="secondary" className="w-full" onClick={() => navigate('/')}>
              Back to start
            </Button>
          </div>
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
