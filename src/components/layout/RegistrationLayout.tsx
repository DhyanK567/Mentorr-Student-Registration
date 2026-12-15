import type { ReactNode } from 'react';
import { Lock, GraduationCap, CheckCircle2 } from 'lucide-react';

export interface RegistrationLayoutProps {
  children: ReactNode;
  /** Optional subtitle or step summary shown in the left brand panel on desktop */
  brandSubtitle?: string;
}

/**
 * Shared responsive shell for Mentee Registration screens.
 * Renders a stacked header/content/footer on mobile (< lg) and a split layout
 * with the dark-indigo (#1E1B4B) brand panel on desktop (>= lg).
 */
export function RegistrationLayout({
  children,
  brandSubtitle = 'Connect with senior mentors, track your problem-solving progress, and accelerate your technical growth.',
}: RegistrationLayoutProps) {
  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-canvas text-ink">
      {/* Desktop Left Brand Panel (hidden on mobile, visible on lg+) */}
      <aside className="hidden lg:flex lg:w-[380px] xl:w-[420px] shrink-0 bg-brand-dark text-white flex-col justify-between p-10">
        <div>
          {/* Brand Logo */}
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-control bg-primary flex items-center justify-center shadow-sm">
              <GraduationCap className="w-5 h-5 text-white" />
            </div>
            <div>
              <span className="text-lg font-bold tracking-tight text-white">Mentorr</span>
              <span className="block text-[11px] font-medium text-indigo-200 tracking-wide uppercase">
                Mentee Portal
              </span>
            </div>
          </div>

          <div className="mt-12 space-y-4">
            <p className="text-xs font-semibold uppercase tracking-widest text-indigo-300">
              Campus Mentorship Program
            </p>
            <h1 className="text-2xl font-bold leading-snug text-white">
              Structured 1-on-1 guidance for your engineering journey.
            </h1>
            <p className="text-sm leading-relaxed text-indigo-200/90">{brandSubtitle}</p>
          </div>

          <ul className="mt-8 space-y-3 text-sm text-indigo-100">
            <li className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-indigo-300 shrink-0" />
              <span>Personalized mentor matching by department</span>
            </li>
            <li className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-indigo-300 shrink-0" />
              <span>Verified LeetCode &amp; coding progress sync</span>
            </li>
            <li className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-indigo-300 shrink-0" />
              <span>Quick 4-step registration under 3 minutes</span>
            </li>
          </ul>
        </div>

        <div className="pt-8 border-t border-white/10 text-xs text-indigo-300">
          Campus Mentorship Program
        </div>
      </aside>

      {/* Right / Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="w-full bg-surface border-b border-border px-4 sm:px-8 h-16 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 lg:hidden">
            <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center">
              <GraduationCap className="w-4 h-4 text-white" />
            </div>
            <span className="text-base font-bold tracking-tight text-ink">Mentorr</span>
          </div>

          <div className="hidden lg:block text-sm font-medium text-muted">
            Mentee Registration
          </div>

          {/* Secure registration pill */}
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary-soft text-primary text-xs font-medium border border-info-border">
            <Lock className="w-3.5 h-3.5" />
            <span>Secure registration</span>
          </div>
        </header>

        {/* Page Body */}
        <main className="flex-1 px-4 sm:px-8 py-8 flex flex-col">
          <div className="w-full max-w-2xl mx-auto flex-1">{children}</div>
        </main>

        {/* Footer */}
        <footer className="w-full border-t border-border bg-surface px-4 sm:px-8 py-4 text-center text-xs text-muted">
          Campus Mentorship Program
        </footer>
      </div>
    </div>
  );
}
