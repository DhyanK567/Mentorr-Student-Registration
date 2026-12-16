import { useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  QrCode,
  RefreshCw,
} from 'lucide-react';
import { ApiError } from '../api/httpClient';
import { getMentor, type Mentor } from '../api/mentors';
import { isValidMentorId, resolvePublicAppBaseUrl } from '../config/appConfig';
import { buildRegistrationUrl } from '../utils/qrParser';
import { Button, TextInput } from './ui';

function getDefaultPublicBaseUrl(): string {
  return resolvePublicAppBaseUrl();
}

function isLocalhostUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '[::1]'
    );
  } catch {
    return false;
  }
}

export function TeacherQrGenerator() {
  const [teacherIdInput, setTeacherIdInput] = useState('');
  const [baseUrlInput, setBaseUrlInput] = useState(getDefaultPublicBaseUrl);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>('');
  const [mentor, setMentor] = useState<Mentor | null>(null);
  const [registrationUrl, setRegistrationUrl] = useState<string>('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [showLargePreview, setShowLargePreview] = useState(false);

  const generateForTeacher = async (targetId: string, targetBaseUrl: string) => {
    const cleanId = targetId.trim();
    if (!cleanId || !isValidMentorId(cleanId)) {
      setError('Enter a valid Teacher ID (letters, numbers, hyphens, or underscores).');
      return;
    }

    const url = buildRegistrationUrl(cleanId, targetBaseUrl);
    if (!url) {
      setError('Enter a valid http:// or https:// application URL.');
      return;
    }

    setLoading(true);
    setError('');
    setCopied(false);

    try {
      const verifiedMentor = await getMentor(cleanId);
      const finalUrl = buildRegistrationUrl(verifiedMentor.id, targetBaseUrl);
      if (!finalUrl) {
        setError('Unable to construct registration URL.');
        return;
      }

      const dataUrl = await QRCode.toDataURL(finalUrl, {
        width: 600,
        margin: 4,
        errorCorrectionLevel: 'M',
        color: {
          dark: '#000000',
          light: '#FFFFFF',
        },
      });

      setMentor(verifiedMentor);
      setRegistrationUrl(finalUrl);
      setQrDataUrl(dataUrl);
    } catch (err) {
      setMentor(null);
      setRegistrationUrl('');
      setQrDataUrl('');
      const code =
        err instanceof ApiError
          ? err.code
          : err instanceof Error && err.name === 'NOT_FOUND'
            ? 'NOT_FOUND'
            : 'SERVER_ERROR';
      if (code === 'NOT_FOUND') {
        setError('Teacher Not Found. Please enter a valid Teacher ID.');
      } else if (code === 'NETWORK_ERROR') {
        setError('Cannot reach the verification server. Check your internet connection and try again.');
      } else if (code === 'TIMEOUT') {
        setError('Teacher verification timed out. Please try again in a moment.');
      } else if (code === 'RATE_LIMITED') {
        setError('Too many verification requests. Please wait a moment and try again.');
      } else {
        setError('Unable to verify teacher with backend. Check your connection and try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void generateForTeacher(teacherIdInput, baseUrlInput);
  };

  const handleCopyLink = async () => {
    if (!registrationUrl) return;
    try {
      await navigator.clipboard.writeText(registrationUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Could not copy link to clipboard.');
    }
  };

  const handleDownloadPng = () => {
    if (!qrDataUrl || !mentor) return;

    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const qrSize = 600;
      const padding = 48;
      const labelHeight = 110;
      canvas.width = qrSize + padding * 2;
      canvas.height = qrSize + padding * 2 + labelHeight;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // High-contrast white background
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // QR code with quiet zone
      ctx.drawImage(img, padding, padding, qrSize, qrSize);

      // Visible teacher name & ID label below QR
      ctx.fillStyle = '#0F172A';
      ctx.textAlign = 'center';
      ctx.font = 'bold 28px sans-serif';
      ctx.fillText(mentor.name, canvas.width / 2, qrSize + padding + 42);

      ctx.fillStyle = '#475569';
      ctx.font = '20px sans-serif';
      ctx.fillText(
        `Teacher ID: ${mentor.id} • ${mentor.department}`,
        canvas.width / 2,
        qrSize + padding + 78,
      );

      const link = document.createElement('a');
      link.download = `mentor-qr-${mentor.id}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    };
    img.src = qrDataUrl;
  };

  return (
    <section
      aria-label="Teacher QR Code Generator"
      className="w-full rounded-card bg-surface border border-border p-5 sm:p-6 shadow-card flex flex-col gap-4"
    >
      <div className="flex items-center gap-2 text-sm font-semibold text-ink">
        <QrCode className="w-4 h-4 text-primary" aria-hidden="true" />
        <span>Teacher QR Code Generator</span>
      </div>

      <p className="text-xs text-muted leading-relaxed">
        Enter a verified Teacher ID to generate a registration QR code backed by the teacher
        registry.
      </p>

      <form onSubmit={handleSubmit} className="flex flex-col gap-3" noValidate>
        <TextInput
          id="generator-teacher-id"
          label="Teacher ID"
          placeholder="e.g. 9"
          value={teacherIdInput}
          onChange={(e) => setTeacherIdInput(e.target.value)}
        />

        <TextInput
          id="generator-base-url"
          label="Application URL"
          placeholder="https://your-application-domain"
          value={baseUrlInput}
          onChange={(e) => setBaseUrlInput(e.target.value)}
        />

        {isLocalhostUrl(baseUrlInput) && (
          <p className="text-[11px] text-muted leading-relaxed">
            Note: <code>localhost</code> on a mobile phone refers to the phone itself. For mobile
            or Google Lens testing on local Wi-Fi, replace <code>localhost</code> with your
            laptop&apos;s LAN IP address (or set <code>VITE_PUBLIC_APP_URL</code>).
          </p>
        )}

        <Button type="submit" variant="primary" disabled={loading}>
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 mr-1.5 animate-spin" aria-hidden="true" />
              Verifying & Generating…
            </>
          ) : (
            <>
              <QrCode className="w-4 h-4 mr-1.5" aria-hidden="true" />
              Generate QR Code
            </>
          )}
        </Button>
      </form>

      {error && (
        <div
          role="alert"
          className="rounded-control border border-error-border bg-error-bg/50 p-3.5 flex items-start gap-2.5 text-xs text-ink"
        >
          <AlertCircle className="w-4 h-4 text-error shrink-0 mt-0.5" aria-hidden="true" />
          <p className="leading-relaxed">{error}</p>
        </div>
      )}

      {mentor && qrDataUrl && (
        <div className="rounded-control border border-border bg-canvas/60 p-4 flex flex-col gap-4">
          {/* Teacher Metadata */}
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs bg-surface rounded-control border border-border p-3">
            <div>
              <dt className="text-muted">Teacher Name</dt>
              <dd className="font-semibold text-ink mt-0.5">{mentor.name}</dd>
            </div>
            <div>
              <dt className="text-muted">Teacher ID</dt>
              <dd className="font-semibold text-ink mt-0.5">{mentor.id}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted">Department</dt>
              <dd className="font-semibold text-ink mt-0.5">{mentor.department}</dd>
            </div>
          </dl>

          {/* QR Code Preview with Teacher Name below */}
          <div className="flex flex-col items-center bg-white rounded-control border border-border p-4">
            <img
              src={qrDataUrl}
              alt={`Registration QR code for ${mentor.name}`}
              className={showLargePreview ? 'w-72 h-72 object-contain' : 'w-52 h-52 object-contain'}
            />
            <p className="mt-2 text-sm font-bold text-ink text-center">{mentor.name}</p>
            <p className="text-[11px] text-muted text-center">
              Teacher ID: {mentor.id} • {mentor.department}
            </p>
          </div>

          {/* Registration URL */}
          <div className="text-xs flex flex-col gap-1">
            <span className="text-muted font-medium">Registration URL</span>
            <p className="font-mono text-ink break-all bg-surface rounded-control border border-border px-3 py-2">
              {registrationUrl}
            </p>
          </div>

          {/* Generator Actions */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <Button type="button" variant="primary" onClick={handleDownloadPng}>
              <Download className="w-4 h-4 mr-1.5" aria-hidden="true" />
              Download QR Code as PNG
            </Button>

            <Button type="button" variant="secondary" onClick={() => void handleCopyLink()}>
              {copied ? (
                <>
                  <Check className="w-4 h-4 mr-1.5 text-success" aria-hidden="true" />
                  Copied!
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4 mr-1.5" aria-hidden="true" />
                  Copy Registration Link
                </>
              )}
            </Button>

            <Button
              type="button"
              variant="secondary"
              onClick={() => setShowLargePreview((prev) => !prev)}
            >
              {showLargePreview ? 'Standard Preview' : 'Preview QR Code'}
            </Button>

            <Button
              type="button"
              variant="secondary"
              onClick={() => void generateForTeacher(mentor.id, baseUrlInput)}
            >
              <RefreshCw className="w-4 h-4 mr-1.5" aria-hidden="true" />
              Regenerate QR Code
            </Button>
          </div>

          <a
            href={registrationUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="h-control inline-flex items-center justify-center gap-1.5 rounded-control px-4 text-xs font-semibold bg-surface text-primary border border-border hover:bg-primary-soft/50"
          >
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            Open Link
          </a>
        </div>
      )}
    </section>
  );
}
