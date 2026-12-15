import { useEffect, useRef, useState } from 'react';
import { DEPARTMENT_OPTIONS, ERROR_MESSAGES, VALIDATION_CONFIG } from '../config/appConfig';
import { validateImageMagicBytes } from '../config/schemas';
import { MOCK_UI_KIT_DEMO } from '../mocks/mockData';
import {
  AlertBanner,
  Button,
  NumberInput,
  PhoneInput,
  PhotoUploader,
  Select,
  SkeletonLoader,
  StatCard,
  Stepper,
  TextInput,
  Textarea,
  Toast,
} from '../components/ui';

const COLOR_SWATCHES = [
  { hex: '#4F46E5', border: false },
  { hex: '#3730A3', border: false },
  { hex: '#1E1B4B', border: false },
  { hex: '#16A34A', border: false },
  { hex: '#DC2626', border: false },
  { hex: '#F59E0B', border: false },
  { hex: '#F8FAFC', border: true },
  { hex: '#FFFFFF', border: true },
  { hex: '#0F172A', border: false },
  { hex: '#64748B', border: false },
  { hex: '#E2E8F0', border: false },
];

// Clean inline SVG avatar data URI for the "filled" PhotoUploader state
const AVATAR_PREVIEW_SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80">
      <rect width="80" height="80" fill="#E0E7FF"/>
      <circle cx="40" cy="30" r="14" fill="#4F46E5"/>
      <path d="M16 70c0-13.255 10.745-22 24-22s24 8.745 24 22" fill="#3730A3"/>
    </svg>`,
  );

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold text-ink">{title}</h2>
      <div className="rounded-card bg-surface border border-border p-4 sm:p-5 shadow-card">
        {children}
      </div>
    </section>
  );
}

export function DevComponentsPage() {
  const [dismissedToasts, setDismissedToasts] = useState<Record<string, boolean>>({});
  const [interactive, setInteractive] = useState(false);

  // Interactive first-example local state (nothing saved or sent anywhere)
  const [textVal, setTextVal] = useState('');
  const [selectVal, setSelectVal] = useState('');
  const [numVal, setNumVal] = useState('');
  const [phoneVal, setPhoneVal] = useState('');
  const [textareaVal, setTextareaVal] = useState('');
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | undefined>(undefined);
  const [photoError, setPhotoError] = useState<string | undefined>(undefined);
  const [loadingButtons, setLoadingButtons] = useState<Record<string, boolean>>({});
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const id of timers) {
        window.clearTimeout(id);
      }
      if (photoPreviewUrl) {
        URL.revokeObjectURL(photoPreviewUrl);
      }
    };
  }, [photoPreviewUrl]);

  const handleDemoButtonClick = (key: 'primary' | 'secondary' | 'ghost') => {
    if (!interactive) return;
    setLoadingButtons((prev) => ({ ...prev, [key]: true }));
    const id = window.setTimeout(() => {
      setLoadingButtons((prev) => ({ ...prev, [key]: false }));
    }, 1500);
    timersRef.current.push(id);
  };

  const handleDemoPhotoSelect = async (file: File) => {
    if (!interactive) return;
    setPhotoError(undefined);
    if (file.size > VALIDATION_CONFIG.MAX_PHOTO_BYTES) {
      setPhotoError(ERROR_MESSAGES.PHOTO_TOO_LARGE);
      return;
    }
    const validMagic = await validateImageMagicBytes(file);
    if (!validMagic) {
      setPhotoError(ERROR_MESSAGES.PHOTO_INVALID_TYPE);
      return;
    }
    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl);
    }
    setPhotoPreviewUrl(URL.createObjectURL(file));
  };

  return (
    <div className="min-h-screen bg-canvas text-ink py-8 px-4 sm:px-8">
      <div className="max-w-[1360px] mx-auto flex flex-col gap-7">
        {/* Header & Design Tokens */}
        <header className="flex flex-col gap-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex flex-col gap-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-primary">
                MENTEE REGISTRATION / UI KIT
              </p>
              <h1 className="text-3xl font-bold tracking-tight text-ink">
                Components &amp; states
              </h1>
              <p className="text-xs text-muted">
                Inter · 8 px spacing grid · 12 px corners · 48 px controls
              </p>
            </div>

            <div className="flex items-center gap-3 rounded-control bg-surface border border-border px-3.5 py-2 shadow-card">
              <span id="interactive-toggle-label" className="text-xs font-semibold text-ink">
                Interactive
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={interactive}
                aria-labelledby="interactive-toggle-label"
                onClick={() => setInteractive((prev) => !prev)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors outline-none focus-visible:shadow-focus ${
                  interactive ? 'bg-primary' : 'bg-border'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                    interactive ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {COLOR_SWATCHES.map((swatch) => (
              <div key={swatch.hex} className="flex flex-col gap-1.5 w-[76px]">
                <div
                  className={`h-6 w-full rounded-md ${
                    swatch.border ? 'border border-border' : ''
                  }`}
                  style={{ backgroundColor: swatch.hex }}
                />
                <span className="text-[10px] font-mono text-muted">{swatch.hex}</span>
              </div>
            ))}
          </div>
        </header>

        {/* 1. Text input */}
        <Section title="Text input">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 items-start">
            {interactive ? (
              <TextInput
                key="live-text"
                label="Full Name"
                placeholder={`e.g. ${MOCK_UI_KIT_DEMO.fullName}`}
                value={textVal}
                onChange={(e) => setTextVal(e.target.value)}
              />
            ) : (
              <TextInput key="static-text" label="Full Name" placeholder={`e.g. ${MOCK_UI_KIT_DEMO.fullName}`} readOnly />
            )}
            <TextInput
              label="Full Name"
              placeholder={`e.g. ${MOCK_UI_KIT_DEMO.fullName}`}
              visualState="focus"
              readOnly
            />
            <TextInput label="Full Name" defaultValue={MOCK_UI_KIT_DEMO.fullName} readOnly />
            <TextInput
              label="Full Name"
              defaultValue={MOCK_UI_KIT_DEMO.invalidName}
              error="Check this entry and try again."
              readOnly
            />
            <TextInput label="Full Name" placeholder={`e.g. ${MOCK_UI_KIT_DEMO.fullName}`} disabled />
          </div>
        </Section>

        {/* 2. Select */}
        <Section title="Select">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 items-start">
            {interactive ? (
              <Select
                key="live-select"
                label="Department"
                placeholder="Select department"
                options={DEPARTMENT_OPTIONS}
                value={selectVal}
                onChange={(e) => setSelectVal(e.target.value)}
              />
            ) : (
              <Select
                key="static-select"
                label="Department"
                placeholder="Select department"
                options={DEPARTMENT_OPTIONS}
                defaultValue=""
              />
            )}
            <Select
              label="Department"
              placeholder="Select department"
              options={DEPARTMENT_OPTIONS}
              defaultValue=""
              visualState="focus"
            />
            <Select
              label="Department"
              placeholder="Select department"
              options={DEPARTMENT_OPTIONS}
              defaultValue="Computer Science & Engineering"
            />
            <Select
              label="Department"
              placeholder="Select department"
              options={DEPARTMENT_OPTIONS}
              defaultValue=""
              error="Check this entry and try again."
            />
            <Select
              label="Department"
              placeholder="Select department"
              options={DEPARTMENT_OPTIONS}
              defaultValue=""
              disabled
            />
          </div>
        </Section>

        {/* 3. Number input */}
        <Section title="Number input">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 items-start">
            {interactive ? (
              <NumberInput
                key="live-number"
                label="Current Semester"
                placeholder="Enter a number"
                value={numVal}
                onChange={(e) => setNumVal(e.target.value)}
                onStep={(next) => setNumVal(String(next))}
              />
            ) : (
              <NumberInput key="static-number" label="Current Semester" placeholder="Enter a number" readOnly />
            )}
            <NumberInput
              label="Current Semester"
              placeholder="Enter a number"
              visualState="focus"
              readOnly
            />
            <NumberInput label="Current Semester" defaultValue={5} readOnly />
            <NumberInput
              label="Current Semester"
              defaultValue={9}
              error="Check this entry and try again."
              readOnly
            />
            <NumberInput label="Current Semester" placeholder="Enter a number" disabled />
          </div>
        </Section>

        {/* 4. Phone input */}
        <Section title="Phone input">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 items-start">
            {interactive ? (
              <PhoneInput
                key="live-phone"
                label="Mobile"
                placeholder="Enter mobile number"
                value={phoneVal}
                onChange={(e) => setPhoneVal(e.target.value)}
              />
            ) : (
              <PhoneInput key="static-phone" label="Mobile" placeholder="Enter mobile number" readOnly />
            )}
            <PhoneInput
              label="Mobile"
              placeholder="Enter mobile number"
              visualState="focus"
              readOnly
            />
            <PhoneInput label="Mobile" defaultValue={MOCK_UI_KIT_DEMO.mobile} readOnly />
            <PhoneInput
              label="Mobile"
              defaultValue={MOCK_UI_KIT_DEMO.invalidMobile}
              error="Enter a valid 10-digit mobile number."
              readOnly
            />
            <PhoneInput label="Mobile" placeholder="Enter mobile number" disabled />
          </div>
        </Section>

        {/* 5. Textarea */}
        <Section title="Textarea">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 items-start">
            {interactive ? (
              <Textarea
                key="live-textarea"
                label="Residential Address"
                placeholder="Street, city, state, PIN"
                value={textareaVal}
                onChange={(e) => setTextareaVal(e.target.value)}
              />
            ) : (
              <Textarea key="static-textarea" label="Residential Address" placeholder="Street, city, state, PIN" readOnly />
            )}
            <Textarea
              label="Residential Address"
              placeholder="Street, city, state, PIN"
              visualState="focus"
              readOnly
            />
            <Textarea
              label="Residential Address"
              defaultValue={MOCK_UI_KIT_DEMO.address}
              readOnly
            />
            <Textarea
              label="Residential Address"
              defaultValue={MOCK_UI_KIT_DEMO.invalidAddress}
              error="Check this entry and try again."
              readOnly
            />
            <Textarea
              label="Residential Address"
              placeholder="Street, city, state, PIN"
              disabled
            />
          </div>
        </Section>

        {/* 6. Primary button */}
        <Section title="Primary button">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <Button
              variant="primary"
              visualState={interactive ? undefined : 'default'}
              loading={interactive && Boolean(loadingButtons.primary)}
              loadingText="Please wait…"
              onClick={() => handleDemoButtonClick('primary')}
            >
              Continue
            </Button>
            <Button variant="primary" visualState="hover">
              Continue
            </Button>
            <Button variant="primary" visualState="pressed">
              Continue
            </Button>
            <Button variant="primary" visualState="error">
              Continue
            </Button>
            <Button variant="primary" visualState="disabled">
              Continue
            </Button>
            <Button variant="primary" visualState="loading" loadingText="Please wait…">
              Continue
            </Button>
          </div>
        </Section>

        {/* 7. Secondary button */}
        <Section title="Secondary button">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <Button
              variant="secondary"
              visualState={interactive ? undefined : 'default'}
              loading={interactive && Boolean(loadingButtons.secondary)}
              loadingText="Please wait…"
              onClick={() => handleDemoButtonClick('secondary')}
            >
              Back
            </Button>
            <Button variant="secondary" visualState="hover">
              Back
            </Button>
            <Button variant="secondary" visualState="pressed">
              Back
            </Button>
            <Button variant="secondary" visualState="error">
              Back
            </Button>
            <Button variant="secondary" visualState="disabled">
              Back
            </Button>
            <Button variant="secondary" visualState="loading" loadingText="Please wait…">
              Back
            </Button>
          </div>
        </Section>

        {/* 8. Ghost button */}
        <Section title="Ghost button">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <Button
              variant="ghost"
              visualState={interactive ? undefined : 'default'}
              loading={interactive && Boolean(loadingButtons.ghost)}
              loadingText="Please wait…"
              onClick={() => handleDemoButtonClick('ghost')}
            >
              Cancel
            </Button>
            <Button variant="ghost" visualState="hover">
              Cancel
            </Button>
            <Button variant="ghost" visualState="pressed">
              Cancel
            </Button>
            <Button variant="ghost" visualState="error">
              Cancel
            </Button>
            <Button variant="ghost" visualState="disabled">
              Cancel
            </Button>
            <Button variant="ghost" visualState="loading" loadingText="Please wait…">
              Cancel
            </Button>
          </div>
        </Section>

        {/* 9. Photo uploader */}
        <Section title="Photo uploader">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 items-stretch">
            {interactive ? (
              <PhotoUploader
                previewUrl={photoPreviewUrl}
                error={photoError}
                onFileSelect={(file) => void handleDemoPhotoSelect(file)}
                onValidationError={(msg) => {
                  setPhotoError(msg);
                }}
              />
            ) : (
              <PhotoUploader visualState="empty" />
            )}
            <PhotoUploader visualState="hover" />
            <PhotoUploader visualState="filled" previewUrl={AVATAR_PREVIEW_SVG} />
            <PhotoUploader
              visualState="error"
              error="File exceeds 2 MB. Try a smaller image."
            />
            <PhotoUploader visualState="disabled" />
          </div>
        </Section>

        {/* 10. Stepper */}
        <Section title="Stepper">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6">
            <Stepper currentStep={0} />
            <Stepper currentStep={1} />
            <Stepper currentStep={2} />
            <Stepper currentStep={3} />
          </div>
        </Section>

        {/* 11. Alert banner */}
        <Section title="Alert banner">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <AlertBanner
              variant="info"
              title="Before you continue"
              description="Review this message before continuing."
            />
            <AlertBanner
              variant="success"
              title="Before you continue"
              description="Review this message before continuing."
            />
            <AlertBanner
              variant="warning"
              title="Before you continue"
              description="Review this message before continuing."
            />
            <AlertBanner
              variant="error"
              title="Before you continue"
              description="Review this message before continuing."
            />
          </div>
        </Section>

        {/* 12. Toast */}
        <Section title="Toast">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {(['info', 'success', 'warning', 'error'] as const).map((variant) =>
              dismissedToasts[variant] ? (
                <button
                  key={variant}
                  type="button"
                  onClick={() =>
                    setDismissedToasts((prev) => ({ ...prev, [variant]: false }))
                  }
                  className="rounded-control border border-dashed border-border px-3.5 py-2.5 text-xs text-muted hover:text-primary hover:border-primary transition-colors"
                >
                  Restore {variant} toast
                </button>
              ) : (
                <Toast
                  key={variant}
                  variant={variant}
                  message="Profile updated"
                  onClose={() =>
                    setDismissedToasts((prev) => ({ ...prev, [variant]: true }))
                  }
                />
              ),
            )}
          </div>
        </Section>

        {/* 13. Stat card & 14. Skeleton loader */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5">
            <Section title="Stat card">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <StatCard label="Problems solved" value={42} />
                <StatCard label="Problems solved" value={42} highlighted />
                <StatCard label="Problems solved" value={42} loading />
              </div>
            </Section>
          </div>
          <div className="lg:col-span-7">
            <Section title="Skeleton loader">
              <SkeletonLoader />
            </Section>
          </div>
        </div>
      </div>
    </div>
  );
}
