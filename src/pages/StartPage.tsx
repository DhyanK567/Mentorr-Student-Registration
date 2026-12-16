import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookOpen, Camera, Home, ImageUp, Lock, QrCode } from 'lucide-react';
import { PwaInstallBanner } from '../components/PwaInstallBanner';
import { QrScannerPanel } from '../components/QrScannerPanel';
import { TeacherQrGenerator } from '../components/TeacherQrGenerator';
import { Button } from '../components/ui';
import { APP_CONFIG } from '../config/appConfig';

type ActiveTool = 'none' | 'camera' | 'upload' | 'generator';

/**
 * Neutral production start page on "/".
 * Contains no mock IDs and no links to /dev.
 * Never requests camera access automatically; only when the user clicks "Start Scanner".
 */
export function StartPage() {
  const [activeTool, setActiveTool] = useState<ActiveTool>('none');
  const navigate = useNavigate();

  const handleMentorDetected = (mentorId: string) => {
    setActiveTool('none');
    navigate(`/register?mentor=${encodeURIComponent(mentorId)}`);
  };

  const isExpanded = activeTool !== 'none';

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      {/* Header */}
      <header className="w-full bg-surface border-b border-border px-4 sm:px-8 min-h-14 sm:h-16 pt-safe flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center shrink-0">
            <BookOpen className="w-4 h-4 text-white" aria-hidden="true" />
          </div>
          <span className="text-sm font-bold tracking-tight text-ink truncate">
            {APP_CONFIG.APP_TITLE}
          </span>
        </div>

        <div className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-full bg-primary-soft text-primary text-[11px] sm:text-xs font-medium border border-info-border whitespace-nowrap shrink-0">
          <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Secure registration</span>
        </div>
      </header>

      {/* Main Centered Start Card + Scanner / Upload / Generator */}
      <main className="flex-1 flex items-center justify-center px-4 sm:px-8 pt-6 pb-24 md:py-10">
        <div
          className={`w-full flex flex-col gap-4 transition-all ${
            isExpanded ? 'max-w-[560px]' : 'max-w-[440px]'
          }`}
        >
          <div className="w-full rounded-card bg-surface border border-border p-5 sm:p-7 shadow-card flex flex-col gap-4">
            <div className="w-10 h-10 rounded-xl bg-primary-soft text-primary flex items-center justify-center">
              <QrCode className="w-5 h-5" aria-hidden="true" />
            </div>

            <div className="flex flex-col gap-1.5">
              <h1 className="text-xl font-bold text-ink">Scan your mentor&apos;s QR code</h1>
              <p className="text-xs leading-relaxed text-muted">
                Ask your teacher for their registration QR code, then scan it with your
                phone&apos;s camera to begin.
              </p>
            </div>
          </div>

          {activeTool === 'none' && (
            <div className="flex flex-col gap-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <Button
                  type="button"
                  variant="primary"
                  className="w-full"
                  aria-label="Start Scanner (Open Camera)"
                  onClick={() => setActiveTool('camera')}
                >
                  <Camera className="w-4 h-4 mr-2" aria-hidden="true" />
                  Start Scanner
                </Button>

                <Button
                  type="button"
                  variant="secondary"
                  className="w-full"
                  onClick={() => setActiveTool('upload')}
                >
                  <ImageUp className="w-4 h-4 mr-2" aria-hidden="true" />
                  Upload QR Code
                </Button>
              </div>

              <Button
                type="button"
                variant="ghost"
                className="w-full text-xs"
                onClick={() => setActiveTool('generator')}
              >
                <QrCode className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                Teacher QR Code Generator
              </Button>
            </div>
          )}

          {(activeTool === 'camera' || activeTool === 'upload') && (
            <QrScannerPanel
              initialMode={activeTool}
              onMentorDetected={handleMentorDetected}
              onClose={() => setActiveTool('none')}
            />
          )}

          {activeTool === 'generator' && (
            <div className="flex flex-col gap-3">
              <TeacherQrGenerator />
              <Button
                type="button"
                variant="ghost"
                className="w-full text-xs"
                onClick={() => setActiveTool('none')}
              >
                Back to QR Scanner
              </Button>
            </div>
          )}

          <PwaInstallBanner />
        </div>
      </main>

      {/* Mobile App Bottom Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-surface/95 backdrop-blur border-t border-border pb-safe"
      >
        <div className="grid grid-cols-4">
          <button
            type="button"
            onClick={() => setActiveTool('none')}
            aria-current={activeTool === 'none' ? 'page' : undefined}
            className={`min-h-[56px] flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
              activeTool === 'none' ? 'text-primary' : 'text-muted hover:text-ink'
            }`}
          >
            <Home className="w-4 h-4" aria-hidden="true" />
            <span>Home</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTool('camera')}
            aria-current={activeTool === 'camera' ? 'page' : undefined}
            className={`min-h-[56px] flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
              activeTool === 'camera' ? 'text-primary' : 'text-muted hover:text-ink'
            }`}
          >
            <Camera className="w-4 h-4" aria-hidden="true" />
            <span>Scan QR</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTool('upload')}
            aria-current={activeTool === 'upload' ? 'page' : undefined}
            className={`min-h-[56px] flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
              activeTool === 'upload' ? 'text-primary' : 'text-muted hover:text-ink'
            }`}
          >
            <ImageUp className="w-4 h-4" aria-hidden="true" />
            <span>Upload</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTool('generator')}
            aria-current={activeTool === 'generator' ? 'page' : undefined}
            className={`min-h-[56px] flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
              activeTool === 'generator' ? 'text-primary' : 'text-muted hover:text-ink'
            }`}
          >
            <QrCode className="w-4 h-4" aria-hidden="true" />
            <span>Teacher QR</span>
          </button>
        </div>
      </nav>

      {/* Footer (desktop/tablet) */}
      <footer className="hidden md:flex w-full bg-surface border-t border-border px-4 sm:px-8 h-12 items-center justify-between text-xs text-muted shrink-0">
        <span>{APP_CONFIG.PROGRAM_NAME}</span>
        <span>{APP_CONFIG.APP_TITLE}</span>
      </footer>
    </div>
  );
}
