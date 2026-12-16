import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ExternalLink,
  Flashlight,
  ImageUp,
  Loader2,
  RefreshCw,
  ShieldCheck,
  SwitchCamera,
  Upload,
  X,
  ZoomIn,
} from 'lucide-react';
import { ApiError } from '../api/httpClient';
import { getMentor, type Mentor } from '../api/mentors';
import { decodeQrFromImageData, decodeQrFromImageFile, validateQrImageFile } from '../utils/qrDecoder';
import { parseQrPayload, type QrParseResult } from '../utils/qrParser';
import { Button } from './ui';

export interface QrScannerPanelProps {
  initialMode?: 'camera' | 'upload';
  onMentorDetected: (mentorId: string) => void;
  onClose: () => void;
}

type ScannerMode = 'camera' | 'upload';

type CameraState =
  | 'idle'
  | 'starting'
  | 'scanning'
  | 'permission_denied'
  | 'not_found'
  | 'unsupported'
  | 'error';

type VerificationState =
  | { status: 'idle' }
  | { status: 'verifying'; parsed: QrParseResult }
  | { status: 'verified'; parsed: QrParseResult; mentor: Mentor }
  | { status: 'teacher_not_found'; parsed: QrParseResult }
  | { status: 'verify_error'; parsed: QrParseResult; message: string }
  | { status: 'invalid_qr'; raw: string; message: string }
  | { status: 'external_url'; url: string; raw: string };

interface CameraDevice {
  deviceId: string;
  label: string;
}

interface ZoomCapability {
  min: number;
  max: number;
  step: number;
}

const SCAN_INTERVAL_MS = 180;

function stopMediaStream(stream: MediaStream | null): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    track.stop();
  }
}

export function QrScannerPanel({
  initialMode = 'camera',
  onMentorDetected,
  onClose,
}: QrScannerPanelProps) {
  const [mode, setMode] = useState<ScannerMode>(initialMode);
  const [cameraState, setCameraState] = useState<CameraState>(
    initialMode === 'camera' ? 'starting' : 'idle',
  );
  const [cameraError, setCameraError] = useState<string>('');
  const [devices, setDevices] = useState<CameraDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');

  const [zoomRange, setZoomRange] = useState<ZoomCapability | null>(null);
  const [zoomValue, setZoomValue] = useState<number>(1);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchEnabled, setTorchEnabled] = useState(false);

  const [uploadError, setUploadError] = useState<string>('');
  const [uploadPreviewUrl, setUploadPreviewUrl] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isDecodingImage, setIsDecodingImage] = useState(false);

  const [verification, setVerification] = useState<VerificationState>({ status: 'idle' });

  const fileInputId = useId();
  const cameraSelectId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const isStartingRef = useRef(false);
  const unmountedRef = useRef(false);
  const previewUrlRef = useRef<string | null>(null);

  const revokePreview = useCallback(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setUploadPreviewUrl(null);
  }, []);

  const stopCamera = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    stopMediaStream(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setZoomRange(null);
    setTorchSupported(false);
    setTorchEnabled(false);
  }, []);

  const verifyMentorId = useCallback(async (parsed: QrParseResult & { mentorId: string }) => {
    setVerification({ status: 'verifying', parsed });
    try {
      const mentor = await getMentor(parsed.mentorId);
      if (unmountedRef.current) return;
      setVerification({ status: 'verified', parsed, mentor });
    } catch (err) {
      if (unmountedRef.current) return;
      const code =
        err instanceof ApiError
          ? err.code
          : err instanceof Error && err.name === 'NOT_FOUND'
            ? 'NOT_FOUND'
            : 'SERVER_ERROR';
      if (code === 'NOT_FOUND') {
        setVerification({ status: 'teacher_not_found', parsed });
      } else if (code === 'NETWORK_ERROR') {
        setVerification({
          status: 'verify_error',
          parsed,
          message:
            'Cannot reach the verification server. Check your internet connection and try again.',
        });
      } else if (code === 'TIMEOUT') {
        setVerification({
          status: 'verify_error',
          parsed,
          message:
            'Teacher verification timed out. The server may be starting up — please try again.',
        });
      } else if (code === 'RATE_LIMITED') {
        setVerification({
          status: 'verify_error',
          parsed,
          message: 'Too many verification requests. Please wait a moment and try again.',
        });
      } else {
        setVerification({
          status: 'verify_error',
          parsed,
          message: 'Unable to verify teacher right now. Check your connection and try again.',
        });
      }
    }
  }, []);

  const handleDecodedPayload = useCallback(
    (rawText: string) => {
      stopCamera();
      setCameraState('idle');
      const parsed = parseQrPayload(rawText);

      if (parsed.kind === 'registration_url' || parsed.kind === 'numeric_id') {
        void verifyMentorId(parsed);
        return;
      }

      if (parsed.kind === 'external_url') {
        setVerification({ status: 'external_url', url: parsed.url, raw: parsed.raw });
        return;
      }

      setVerification({
        status: 'invalid_qr',
        raw: parsed.raw,
        message: 'This QR code is not a valid Mentor registration QR code.',
      });
    },
    [stopCamera, verifyMentorId],
  );

  const refreshCameraList = useCallback(async () => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.enumerateDevices !== 'function'
    ) {
      return;
    }
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      const cams = all
        .filter((d) => d.kind === 'videoinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Camera ${idx + 1}`,
        }));
      if (!unmountedRef.current) {
        setDevices(cams);
      }
    } catch {
      // Ignore enumeration errors
    }
  }, []);

  const startCamera = useCallback(
    async (deviceIdOverride?: string) => {
      if (isStartingRef.current) return;
      isStartingRef.current = true;
      stopCamera();
      setCameraState('starting');
      setCameraError('');
      setVerification({ status: 'idle' });

      try {
        if (
          typeof navigator === 'undefined' ||
          !navigator.mediaDevices ||
          typeof navigator.mediaDevices.getUserMedia !== 'function'
        ) {
          setCameraState('unsupported');
          setCameraError(
            'Camera scanning is not supported in this browser. Use Upload QR Code below or open this page in a modern browser over HTTPS.',
          );
          return;
        }

        const targetDeviceId = deviceIdOverride ?? selectedDeviceId;
        const primaryVideoConstraint: MediaTrackConstraints = targetDeviceId
          ? {
              deviceId: { exact: targetDeviceId },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            }
          : {
              facingMode: { ideal: 'environment' },
            };

        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: primaryVideoConstraint,
            audio: false,
          });
        } catch (primaryErr) {
          const errName = primaryErr instanceof Error ? primaryErr.name : '';
          if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
            throw primaryErr;
          }
          // Fallback if rear camera or HD constraint is unavailable on desktop/laptop
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        if (unmountedRef.current) {
          stopMediaStream(stream);
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }

        // Inspect optional zoom/torch capabilities if supported by hardware/browser
        const activeTrack = stream.getVideoTracks?.()[0];
        if (activeTrack && typeof activeTrack.getCapabilities === 'function') {
          const caps = activeTrack.getCapabilities() as MediaTrackCapabilities & {
            zoom?: ZoomCapability;
            torch?: boolean;
          };
          if (caps.zoom && typeof caps.zoom.min === 'number' && typeof caps.zoom.max === 'number') {
            setZoomRange({
              min: caps.zoom.min,
              max: caps.zoom.max,
              step: caps.zoom.step || 0.1,
            });
            setZoomValue(caps.zoom.min);
          }
          if (caps.torch) {
            setTorchSupported(true);
          }
        }

        void refreshCameraList();
        setCameraState('scanning');

        timerRef.current = window.setInterval(() => {
          const video = videoRef.current;
          if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
            return;
          }

          if (!canvasRef.current) {
            canvasRef.current = document.createElement('canvas');
          }
          const canvas = canvasRef.current;
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;

          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) return;

          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const decoded = decodeQrFromImageData(imageData);

          if (decoded) {
            handleDecodedPayload(decoded);
          }
        }, SCAN_INTERVAL_MS);
      } catch (err) {
        if (unmountedRef.current) return;
        const errName = err instanceof Error ? err.name : '';
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          setCameraState('permission_denied');
          setCameraError(
            'Camera permission was denied. Allow camera access in your browser site settings, click Retry Camera, or use Upload QR Code.',
          );
        } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
          setCameraState('not_found');
          setCameraError(
            'No camera was detected on this device. You can upload a QR code image instead.',
          );
        } else {
          setCameraState('error');
          setCameraError(
            'Unable to start the camera. Close any other app using it, try switching cameras, or upload a QR code image.',
          );
        }
      } finally {
        isStartingRef.current = false;
      }
    },
    [handleDecodedPayload, refreshCameraList, selectedDeviceId, stopCamera],
  );

  useEffect(() => {
    unmountedRef.current = false;
    if (initialMode === 'camera') {
      void startCamera();
    }
    return () => {
      unmountedRef.current = true;
      stopCamera();
      revokePreview();
    };
  }, [initialMode, revokePreview, startCamera, stopCamera]);

  const handleModeSwitch = (nextMode: ScannerMode) => {
    setMode(nextMode);
    setVerification({ status: 'idle' });
    setUploadError('');
    if (nextMode === 'upload') {
      stopCamera();
      setCameraState('idle');
    } else {
      revokePreview();
      void startCamera();
    }
  };

  const handleClose = () => {
    stopCamera();
    revokePreview();
    onClose();
  };

  const handleStopCamera = () => {
    stopCamera();
    setCameraState('idle');
  };

  const handleDeviceChange = (nextDeviceId: string) => {
    setSelectedDeviceId(nextDeviceId);
    void startCamera(nextDeviceId);
  };

  const handleZoomChange = async (nextZoom: number) => {
    setZoomValue(nextZoom);
    const track = streamRef.current?.getVideoTracks?.()[0];
    if (!track || typeof track.applyConstraints !== 'function') return;
    try {
      await track.applyConstraints({
        advanced: [{ zoom: nextZoom } as MediaTrackConstraintSet],
      });
    } catch {
      // Ignore unsupported constraint updates
    }
  };

  const handleToggleTorch = async () => {
    const nextTorch = !torchEnabled;
    const track = streamRef.current?.getVideoTracks?.()[0];
    if (!track || typeof track.applyConstraints !== 'function') return;
    try {
      await track.applyConstraints({
        advanced: [{ torch: nextTorch } as MediaTrackConstraintSet],
      });
      setTorchEnabled(nextTorch);
    } catch {
      // Ignore unsupported torch updates
    }
  };

  const processUploadedFile = async (file: File) => {
    setUploadError('');
    setVerification({ status: 'idle' });
    revokePreview();

    const validationError = validateQrImageFile(file);
    if (validationError) {
      setUploadError(validationError);
      return;
    }

    const preview = URL.createObjectURL(file);
    previewUrlRef.current = preview;
    setUploadPreviewUrl(preview);
    setIsDecodingImage(true);

    try {
      const decoded = await decodeQrFromImageFile(file);
      if (unmountedRef.current) return;
      if (!decoded) {
        setUploadError(
          'No QR code could be detected in this image. Ensure the QR code is clear, high-contrast, and not cropped.',
        );
        return;
      }
      handleDecodedPayload(decoded);
    } catch {
      if (unmountedRef.current) return;
      setUploadError(
        'Could not read this image file. Please upload a valid PNG, JPG, JPEG, or WEBP QR code.',
      );
    } finally {
      if (!unmountedRef.current) {
        setIsDecodingImage(false);
      }
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      void processUploadedFile(file);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processUploadedFile(file);
    }
  };

  const handleScanAgain = () => {
    setVerification({ status: 'idle' });
    setUploadError('');
    revokePreview();
    if (mode === 'camera') {
      void startCamera();
    }
  };

  const showResult = verification.status !== 'idle';

  return (
    <section
      aria-label="QR Code Scanner"
      className="w-full rounded-card bg-surface border border-border p-5 sm:p-6 shadow-card flex flex-col gap-4"
    >
      {/* Header + Close */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-ink">
          <Camera className="w-4 h-4 text-primary" aria-hidden="true" />
          <span>QR Code Scanner</span>
        </div>
        <Button
          type="button"
          variant="ghost"
          className="!h-8 !px-2.5 text-xs"
          onClick={handleClose}
          aria-label="Stop Scanner (Close Camera)"
        >
          <X className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
          Close
        </Button>
      </div>

      {/* Mode Switcher: Camera vs Upload QR Code */}
      <div
        role="tablist"
        aria-label="QR scanning method"
        className="grid grid-cols-2 gap-2 p-1 rounded-control bg-canvas border border-border"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'camera'}
          onClick={() => handleModeSwitch('camera')}
          className={`h-9 rounded-[8px] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all ${
            mode === 'camera'
              ? 'bg-surface text-primary shadow-sm border border-border'
              : 'text-muted hover:text-ink'
          }`}
        >
          <Camera className="w-3.5 h-3.5" aria-hidden="true" />
          Scan Using Camera
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'upload'}
          onClick={() => handleModeSwitch('upload')}
          className={`h-9 rounded-[8px] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all ${
            mode === 'upload'
              ? 'bg-surface text-primary shadow-sm border border-border'
              : 'text-muted hover:text-ink'
          }`}
        >
          <ImageUp className="w-3.5 h-3.5" aria-hidden="true" />
          Upload QR Code
        </button>
      </div>

      {/* OPTION A: CAMERA SCANNER */}
      {mode === 'camera' && !showResult && (
        <div className="flex flex-col gap-3">
          {devices.length > 1 && (
            <div className="flex items-center gap-2">
              <SwitchCamera className="w-4 h-4 text-muted shrink-0" aria-hidden="true" />
              <label htmlFor={cameraSelectId} className="sr-only">
                Select camera
              </label>
              <select
                id={cameraSelectId}
                aria-label="Select camera"
                value={selectedDeviceId}
                onChange={(e) => handleDeviceChange(e.target.value)}
                className="flex-1 h-9 rounded-control border border-border bg-surface px-3 text-xs text-ink outline-none focus:border-primary"
              >
                {devices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {(cameraState === 'starting' || cameraState === 'scanning') && (
            <>
              <div className="relative w-full aspect-square sm:aspect-[4/3] min-h-[280px] rounded-control overflow-hidden bg-ink/95 border border-border">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  aria-label="Live camera preview"
                  className="w-full h-full object-cover"
                />

                {/* QR Scanning Frame Overlay */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 flex items-center justify-center p-8"
                >
                  <div className="relative w-52 h-52 sm:w-60 sm:h-60 max-w-full max-h-full">
                    <span className="absolute top-0 left-0 w-8 h-8 border-t-4 border-l-4 border-primary rounded-tl-md" />
                    <span className="absolute top-0 right-0 w-8 h-8 border-t-4 border-r-4 border-primary rounded-tr-md" />
                    <span className="absolute bottom-0 left-0 w-8 h-8 border-b-4 border-l-4 border-primary rounded-bl-md" />
                    <span className="absolute bottom-0 right-0 w-8 h-8 border-b-4 border-r-4 border-primary rounded-br-md" />
                  </div>
                </div>

                {/* Scanning Indicator */}
                <div
                  role="status"
                  aria-live="polite"
                  className="absolute bottom-3 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-surface/95 text-ink text-xs font-medium shadow-card border border-border whitespace-nowrap"
                >
                  <Loader2 className="w-3.5 h-3.5 text-primary animate-spin" aria-hidden="true" />
                  <span>
                    {cameraState === 'starting'
                      ? 'Requesting camera access…'
                      : 'Scanning for QR code… Hold QR steady in frame'}
                  </span>
                </div>
              </div>

              {/* Optional Zoom / Torch controls (only when supported) */}
              {(zoomRange || torchSupported) && (
                <div className="flex flex-wrap items-center justify-between gap-3 px-1">
                  {zoomRange && (
                    <label className="flex items-center gap-2 text-xs text-muted flex-1 min-w-[160px]">
                      <ZoomIn className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Zoom</span>
                      <input
                        type="range"
                        aria-label="Camera zoom"
                        min={zoomRange.min}
                        max={zoomRange.max}
                        step={zoomRange.step}
                        value={zoomValue}
                        onChange={(e) => void handleZoomChange(Number(e.target.value))}
                        className="flex-1 accent-primary"
                      />
                    </label>
                  )}
                  {torchSupported && (
                    <Button
                      type="button"
                      variant="secondary"
                      className="!h-8 !px-3 text-xs"
                      onClick={() => void handleToggleTorch()}
                    >
                      <Flashlight className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                      {torchEnabled ? 'Torch Off' : 'Torch On'}
                    </Button>
                  )}
                </div>
              )}

              <Button
                type="button"
                variant="secondary"
                className="w-full"
                onClick={handleStopCamera}
              >
                Stop Scanner
              </Button>
            </>
          )}

          {cameraState === 'idle' && (
            <div className="rounded-control border border-dashed border-border bg-canvas p-6 flex flex-col items-center text-center gap-3">
              <Camera className="w-8 h-8 text-primary" aria-hidden="true" />
              <div className="flex flex-col gap-1">
                <p className="text-sm font-semibold text-ink">Camera scanner paused</p>
                <p className="text-xs text-muted">
                  Click Start Scanner to turn on your webcam or mobile camera.
                </p>
              </div>
              <Button type="button" variant="primary" onClick={() => void startCamera()}>
                <Camera className="w-4 h-4 mr-1.5" aria-hidden="true" />
                Start Scanner
              </Button>
            </div>
          )}

          {(cameraState === 'permission_denied' ||
            cameraState === 'not_found' ||
            cameraState === 'unsupported' ||
            cameraState === 'error') && (
            <div
              role="alert"
              className="rounded-control border border-error-border bg-error-bg/50 p-4 flex flex-col gap-3"
            >
              <div className="flex items-start gap-2.5 text-xs text-ink">
                <AlertCircle className="w-4 h-4 text-error shrink-0 mt-0.5" aria-hidden="true" />
                <p className="leading-relaxed">{cameraError}</p>
              </div>

              <div className="flex flex-wrap gap-2">
                {cameraState !== 'unsupported' && (
                  <Button
                    type="button"
                    variant="primary"
                    className="flex-1"
                    onClick={() => void startCamera()}
                  >
                    <RefreshCw className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                    Retry Camera
                  </Button>
                )}
                <Button
                  type="button"
                  variant="secondary"
                  className="flex-1"
                  onClick={() => handleModeSwitch('upload')}
                >
                  <ImageUp className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                  Upload QR Code
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* OPTION B: UPLOAD QR CODE IMAGE */}
      {mode === 'upload' && !showResult && (
        <div className="flex flex-col gap-3">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`rounded-control border-2 border-dashed p-6 flex flex-col items-center text-center gap-3 transition-colors ${
              isDragging
                ? 'border-primary bg-primary-soft/50'
                : 'border-border bg-canvas/60'
            }`}
          >
            {uploadPreviewUrl ? (
              <img
                src={uploadPreviewUrl}
                alt="Uploaded QR code preview"
                className="w-40 h-40 object-contain rounded-control border border-border bg-white p-2"
              />
            ) : (
              <div className="w-12 h-12 rounded-xl bg-primary-soft text-primary flex items-center justify-center">
                <Upload className="w-5 h-5" aria-hidden="true" />
              </div>
            )}

            <div className="flex flex-col gap-1">
              <p className="text-sm font-semibold text-ink">
                {isDecodingImage ? 'Decoding QR code…' : 'Upload a QR code image'}
              </p>
              <p className="text-xs text-muted">
                Select or drop a PNG, JPG, JPEG, or WEBP image. Decoded locally in your browser.
              </p>
            </div>

            <input
              ref={fileInputRef}
              id={fileInputId}
              type="file"
              accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
              aria-label="Upload QR code image file"
              className="sr-only"
              onChange={handleFileChange}
            />

            <Button
              type="button"
              variant="primary"
              disabled={isDecodingImage}
              onClick={() => fileInputRef.current?.click()}
            >
              {isDecodingImage ? (
                <Loader2 className="w-4 h-4 mr-1.5 animate-spin" aria-hidden="true" />
              ) : (
                <ImageUp className="w-4 h-4 mr-1.5" aria-hidden="true" />
              )}
              {uploadPreviewUrl ? 'Upload Another QR' : 'Upload QR Code'}
            </Button>
          </div>

          {uploadError && (
            <div
              role="alert"
              className="rounded-control border border-error-border bg-error-bg/50 p-3.5 flex items-start gap-2.5 text-xs text-ink"
            >
              <AlertCircle className="w-4 h-4 text-error shrink-0 mt-0.5" aria-hidden="true" />
              <p className="leading-relaxed">{uploadError}</p>
            </div>
          )}
        </div>
      )}

      {/* VERIFICATION / DECODED RESULT STATES */}
      {verification.status === 'verifying' && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-control border border-border bg-canvas/60 p-5 flex items-center gap-3"
        >
          <Loader2 className="w-5 h-5 text-primary animate-spin shrink-0" aria-hidden="true" />
          <div className="flex flex-col gap-0.5">
            <p className="text-sm font-semibold text-ink">Verifying teacher with backend…</p>
            <p className="text-xs text-muted">
              Checking teacher ID {verification.parsed.kind === 'numeric_id' || verification.parsed.kind === 'registration_url' ? verification.parsed.mentorId : ''}
            </p>
          </div>
        </div>
      )}

      {verification.status === 'verified' && (
        <div className="rounded-control border border-success/40 bg-success-bg/40 p-4 flex flex-col gap-3">
          {uploadPreviewUrl && (
            <div className="flex items-center gap-3 pb-2 border-b border-border/60">
              <img
                src={uploadPreviewUrl}
                alt="Uploaded QR code preview"
                className="w-14 h-14 object-contain rounded-md border border-border bg-white p-1 shrink-0"
              />
              <div className="text-xs text-muted min-w-0">
                <p className="font-medium text-ink">Decoded QR payload</p>
                <p className="truncate font-mono">{verification.parsed.raw}</p>
              </div>
            </div>
          )}

          <div className="flex items-center gap-2 text-success font-semibold text-sm">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Teacher Verified Successfully</span>
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs bg-surface rounded-control border border-border p-3">
            <div>
              <dt className="text-muted">Teacher Name</dt>
              <dd className="font-semibold text-ink mt-0.5">{verification.mentor.name}</dd>
            </div>
            <div>
              <dt className="text-muted">Teacher ID</dt>
              <dd className="font-semibold text-ink mt-0.5">{verification.mentor.id}</dd>
            </div>
            <div>
              <dt className="text-muted">Department</dt>
              <dd className="font-semibold text-ink mt-0.5">{verification.mentor.department}</dd>
            </div>
            <div>
              <dt className="text-muted">Verification Status</dt>
              <dd className="font-semibold text-success mt-0.5 inline-flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                Verified
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="primary"
              className="flex-1"
              onClick={() => onMentorDetected(verification.mentor.id)}
            >
              Continue to Registration
            </Button>
            <Button type="button" variant="secondary" onClick={handleScanAgain}>
              <RefreshCw className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
              Scan Again
            </Button>
          </div>
        </div>
      )}

      {verification.status === 'teacher_not_found' && (
        <div
          role="alert"
          className="rounded-control border border-error-border bg-error-bg/50 p-4 flex flex-col gap-3"
        >
          <div className="flex items-start gap-2.5 text-xs text-ink">
            <AlertCircle className="w-4 h-4 text-error shrink-0 mt-0.5" aria-hidden="true" />
            <div className="flex flex-col gap-1">
              <p className="font-semibold text-sm">
                Teacher Not Found. Please Scan a Valid Teacher QR Code.
              </p>
              {(verification.parsed.kind === 'registration_url' ||
                verification.parsed.kind === 'numeric_id') && (
                <p className="text-muted">
                  Teacher ID{' '}
                  <span className="font-mono text-ink">{verification.parsed.mentorId}</span> was
                  not found in the verified teacher registry.
                </p>
              )}
              {verification.parsed.kind === 'registration_url' &&
                /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?\//i.test(
                  verification.parsed.raw,
                ) &&
                typeof window !== 'undefined' &&
                !/^(localhost|127\.0\.0\.1|\[::1\])$/i.test(window.location.hostname) && (
                  <p className="text-muted">
                    This QR code also points to a local development URL (<code>localhost</code>).
                    Regenerate it using the deployed application URL.
                  </p>
                )}
              <p className="text-muted">
                Decoded payload:{' '}
                <span className="font-mono text-ink">{verification.parsed.raw}</span>
              </p>
            </div>
          </div>
          <Button type="button" variant="primary" onClick={handleScanAgain}>
            <RefreshCw className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
            Scan Again
          </Button>
        </div>
      )}

      {verification.status === 'verify_error' && (
        <div
          role="alert"
          className="rounded-control border border-error-border bg-error-bg/50 p-4 flex flex-col gap-3"
        >
          <div className="flex items-start gap-2.5 text-xs text-ink">
            <AlertCircle className="w-4 h-4 text-error shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-relaxed">{verification.message}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {(verification.parsed.kind === 'numeric_id' ||
              verification.parsed.kind === 'registration_url') && (
              <Button
                type="button"
                variant="primary"
                className="flex-1"
                onClick={() =>
                  void verifyMentorId(
                    verification.parsed as QrParseResult & { mentorId: string },
                  )
                }
              >
                <RefreshCw className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                Retry Verification
              </Button>
            )}
            <Button type="button" variant="secondary" className="flex-1" onClick={handleScanAgain}>
              Scan Again
            </Button>
          </div>
        </div>
      )}

      {verification.status === 'invalid_qr' && (
        <div
          role="alert"
          className="rounded-control border border-error-border bg-error-bg/50 p-4 flex flex-col gap-3"
        >
          <div className="flex items-start gap-2.5 text-xs text-ink">
            <AlertCircle className="w-4 h-4 text-error shrink-0 mt-0.5" aria-hidden="true" />
            <div className="flex flex-col gap-1">
              <p className="font-semibold text-sm">{verification.message}</p>
              {verification.raw && (
                <p className="text-muted break-all">
                  Decoded text: <span className="font-mono text-ink">{verification.raw}</span>
                </p>
              )}
            </div>
          </div>
          <Button type="button" variant="primary" onClick={handleScanAgain}>
            <RefreshCw className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
            Scan Again
          </Button>
        </div>
      )}

      {verification.status === 'external_url' && (
        <div
          role="alert"
          className="rounded-control border border-warning/40 bg-warning-bg/40 p-4 flex flex-col gap-3"
        >
          <div className="flex items-start gap-2.5 text-xs text-ink">
            <AlertCircle className="w-4 h-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
            <div className="flex flex-col gap-1 min-w-0">
              <p className="font-semibold text-sm">External URL detected (not a Mentor QR)</p>
              <p className="text-muted">
                This link does not point to Mentee Registration. Only open it if you trust the source:
              </p>
              <p className="font-mono text-ink break-all bg-surface rounded px-2 py-1 border border-border">
                {verification.url}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href={verification.url}
              target="_blank"
              rel="noopener noreferrer"
              className="h-control inline-flex items-center justify-center gap-1.5 rounded-control px-4 text-sm font-semibold bg-surface text-ink border border-border hover:bg-canvas flex-1"
            >
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              Open Link
            </a>
            <Button type="button" variant="primary" className="flex-1" onClick={handleScanAgain}>
              <RefreshCw className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
              Scan Again
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
