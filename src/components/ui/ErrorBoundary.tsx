import { Component, type ErrorInfo, type ReactNode } from 'react';
import { BookOpen, Lock } from 'lucide-react';
import { APP_CONFIG } from '../../config/appConfig';
import { ErrorState } from './ErrorState';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Intentionally swallow details in production to avoid leaking stack traces or PII
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex flex-col bg-canvas text-ink">
          <header className="w-full bg-surface border-b border-border px-8 h-16 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center">
                <BookOpen className="w-4 h-4 text-white" aria-hidden="true" />
              </div>
              <span className="text-sm font-bold tracking-tight text-ink">
                {APP_CONFIG.APP_TITLE}
              </span>
            </div>

            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary-soft text-primary text-xs font-medium border border-info-border">
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Secure registration</span>
            </div>
          </header>

          <main className="flex-1 flex items-center justify-center px-8 py-12">
            <div className="w-full max-w-[420px] rounded-card bg-surface border border-border p-7 shadow-card">
              <ErrorState
                variant="generic"
                actionLabel="Back to start"
                onAction={() => {
                  this.setState({ hasError: false });
                  window.location.assign('/');
                }}
              />
            </div>
          </main>

          <footer className="w-full bg-surface border-t border-border px-8 h-12 flex items-center justify-between text-xs text-muted shrink-0">
            <span>{APP_CONFIG.PROGRAM_NAME}</span>
            <span>{APP_CONFIG.APP_TITLE}</span>
          </footer>
        </div>
      );
    }

    return this.props.children;
  }
}
