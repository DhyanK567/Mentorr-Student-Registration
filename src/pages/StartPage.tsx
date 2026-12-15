import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookOpen, Camera, ImageUp, Lock, QrCode } from 'lucide-react';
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
      <header className="w-full bg-surface border-b border-border px-4 sm:px-8 h-16 flex items-center justify-between shrink-0">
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

      {/* Main Centered Start Card + Scanner / Upload / Generator */}
      <main className="flex-1 flex items-center justify-center px-4 sm:px-8 py-10">
        <div
          className={`w-full flex flex-col gap-4 transition-all ${
            isExpanded ? 'max-w-[560px]' : 'max-w-[440px]'
          }`}
        >
          <div className="w-full rounded-card bg-surface border border-border p-6 sm:p-7 shadow-card flex flex-col gap-4">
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
