import { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { Button } from './ui';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    nav.standalone === true
  );
}

function isIosSafari(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  const isIos = /iPad|iPhone|iPod/.test(ua);
  const isWebkit = /WebKit/.test(ua);
  const isOtherIosBrowser = /CriOS|FxiOS|EdgiOS/.test(ua);
  return isIos && isWebkit && !isOtherIosBrowser;
}

/**
 * Non-intrusive, dismissible PWA installation banner.
 * Appears only when the browser offers `beforeinstallprompt` or on iOS Safari
 * when not already running in standalone mode.
 */
export function PwaInstallBanner() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [iosTip] = useState(() => !isStandaloneMode() && isIosSafari());

  useEffect(() => {
    if (isStandaloneMode()) return;

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  if (dismissed || isStandaloneMode()) return null;
  if (!deferredPrompt && !iosTip) return null;

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    setDeferredPrompt(null);
  };

  return (
    <div
      role="region"
      aria-label="Install Mentorr App"
      className="w-full rounded-control bg-surface border border-info-border p-3.5 shadow-card flex items-center justify-between gap-3"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-8 h-8 rounded-lg bg-primary-soft text-primary flex items-center justify-center shrink-0">
          {deferredPrompt ? (
            <Download className="w-4 h-4" aria-hidden="true" />
          ) : (
            <Share className="w-4 h-4" aria-hidden="true" />
          )}
        </div>
        <div className="min-w-0">
          <p className="text-xs font-semibold text-ink">Install Mentorr app</p>
          <p className="text-[11px] text-muted leading-snug">
            {deferredPrompt
              ? 'Add Mentorr to your home screen for quick QR access.'
              : 'Tap Share, then "Add to Home Screen" to install.'}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {deferredPrompt && (
          <Button type="button" variant="primary" className="h-9 px-3 text-xs" onClick={handleInstall}>
            Install
          </Button>
        )}
        <button
          type="button"
          aria-label="Dismiss install prompt"
          onClick={() => setDismissed(true)}
          className="p-2 rounded-lg text-muted hover:text-ink hover:bg-canvas transition-colors"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
