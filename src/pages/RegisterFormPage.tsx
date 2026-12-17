import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { CheckCircle2, Loader2, Lock } from 'lucide-react';
import { ApiError, type ApiErrorCode } from '../api/httpClient';
import { verifyLeetCode } from '../api/leetcode';
import { registerMentee } from '../api/mentees';
import { getMentor } from '../api/mentors';
import {
  ACADEMIC_YEARS,
  DEPARTMENT_OPTIONS,
  ERROR_MESSAGES,
  isValidMentorId,
  SEMESTERS_BY_YEAR,
  VALIDATION_CONFIG,
  type AcademicYear,
} from '../config/appConfig';
import {
  academicSchema,
  extractLeetCodeUsername,
  leetcodeSchema,
  personalSchema,
  type AcademicFormValues,
  type LeetCodeFormValues,
  type PersonalFormValues,
} from '../config/schemas';
import { useMentor } from '../context/useMentor';
import { useRegistration } from '../context/useRegistration';
import { RegistrationFormShell } from '../components/layout/RegistrationFormShell';
import {
  AlertBanner,
  Button,
  ErrorState,
  NumberInput,
  PhoneInput,
  PhotoUploader,
  Select,
  Skeleton,
  StatCard,
  TextInput,
  Textarea,
} from '../components/ui';

function mapServerFieldToStepAndKey(
  rawField: string,
): { step: number; key: string } | null {
  switch (rawField) {
    case 'photo':
    case 'photoUrl':
      return { step: 0, key: 'photoUrl' };
    case 'fullName':
      return { step: 0, key: 'fullName' };
    case 'usn':
      return { step: 0, key: 'usn' };
    case 'email':
      return { step: 0, key: 'email' };
    case 'phone':
    case 'mobile':
      return { step: 0, key: 'mobile' };
    case 'address':
      return { step: 0, key: 'address' };
    case 'department':
      return { step: 1, key: 'department' };
    case 'currentYear':
    case 'year':
      return { step: 1, key: 'year' };
    case 'currentSemester':
    case 'semester':
      return { step: 1, key: 'semester' };
    case 'backlogs':
      return { step: 1, key: 'backlogs' };
    case 'leetcodeUsername':
    case 'profileInput':
      return { step: 2, key: 'profileInput' };
    default:
      return null;
  }
}

function PersonalDetailsStep({
  showPrivacyBanner,
  onDismissPrivacyBanner,
}: {
  showPrivacyBanner?: boolean;
  onDismissPrivacyBanner?: () => void;
}) {
  const navigate = useNavigate();
  const { confirmedMentor } = useMentor();
  const {
    state,
    updatePersonal,
    setCurrentStep,
    clearServerFieldError,
  } = useRegistration();
  const [photoFileError, setPhotoFileError] = useState<string | undefined>(undefined);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const {
    control,
    register,
    handleSubmit,
    setValue,
    setError,
    setFocus,
    getValues,
    trigger,
    formState: { errors, isSubmitting },
  } = useForm<PersonalFormValues>({
    resolver: zodResolver(personalSchema),
    mode: 'onBlur',
    reValidateMode: 'onChange',
    defaultValues: {
      photoUrl: state.personal.photoUrl,
      fullName: state.personal.fullName,
      usn: state.personal.usn,
      email: state.personal.email,
      mobile: state.personal.mobile,
      address: state.personal.address,
    },
  });

  useEffect(() => {
    const nativeKeys = ['fullName', 'usn', 'email', 'mobile', 'address'] as const;
    let firstNativeErrorKey: (typeof nativeKeys)[number] | null = null;

    for (const key of nativeKeys) {
      const msg = state.serverFieldErrors[key];
      if (msg) {
        setError(key, { type: 'server', message: msg });
        if (!firstNativeErrorKey) firstNativeErrorKey = key;
      }
    }

    if (firstNativeErrorKey) {
      setFocus(firstNativeErrorKey);
    } else {
      headingRef.current?.focus();
    }
  }, [state.serverFieldErrors, setError, setFocus]);

  const photoUrl = useWatch({ control, name: 'photoUrl' });
  const usnRegister = register('usn');

  useEffect(() => {
    setValue('photoUrl', state.personal.photoUrl);
  }, [state.personal.photoUrl, setValue]);

  const handleFileSelect = (file: File) => {
    setPhotoFileError(undefined);
    clearServerFieldError('photoUrl');
    const objectUrl = URL.createObjectURL(file);
    setValue('photoUrl', objectUrl, { shouldValidate: true });
    updatePersonal({
      ...state.personal,
      photoFile: file,
      photoUrl: objectUrl,
      photoName: file.name,
    });
  };

  const handleFileError = (message: string) => {
    setPhotoFileError(message);
    setValue('photoUrl', '', { shouldValidate: false });
    updatePersonal({
      ...state.personal,
      photoFile: null,
      photoUrl: '',
      photoName: '',
    });
  };

  const onSubmit = (values: PersonalFormValues) => {
    onDismissPrivacyBanner?.();
    updatePersonal({
      photoFile: state.personal.photoFile,
      photoUrl: values.photoUrl,
      photoName: state.personal.photoName,
      fullName: values.fullName.trim(),
      usn: values.usn.trim().toUpperCase(),
      email: values.email.trim().toLowerCase(),
      mobile: values.mobile,
      address: values.address.trim(),
    });
    setCurrentStep(1);
  };

  const handleBack = () => {
    const current = getValues();
    updatePersonal({
      photoFile: state.personal.photoFile,
      photoUrl: current.photoUrl,
      photoName: state.personal.photoName,
      fullName: current.fullName,
      usn: current.usn,
      email: current.email,
      mobile: current.mobile,
      address: current.address,
    });
    navigate(confirmedMentor?.id ? `/${encodeURIComponent(confirmedMentor.id)}` : '/');
  };

  const displayPhotoError =
    photoFileError ?? state.serverFieldErrors.photoUrl ?? errors.photoUrl?.message;

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate>
      <p className="text-[11px] font-bold uppercase tracking-wider text-primary">
        STEP 1 OF 4
      </p>
      <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-bold text-ink mt-1 outline-none">
        Personal details
      </h1>
      <p className="text-sm text-muted mt-1">Tell us a little about yourself.</p>

      <div className="border-b border-border my-5" />

      {showPrivacyBanner && (
        <div className="mb-5">
          <AlertBanner
            variant="info"
            title="Session restarted"
            description={ERROR_MESSAGES.PRIVACY_CLEARED}
          />
        </div>
      )}

      <div className="flex flex-col gap-5">
        {/* Profile Photo */}
        <div className="flex flex-col gap-1.5">
          <input type="hidden" {...register('photoUrl')} />
          <PhotoUploader
            label="Profile photo"
            previewUrl={photoUrl || null}
            error={displayPhotoError}
            maxSizeBytes={VALIDATION_CONFIG.MAX_PHOTO_BYTES}
            onFileSelect={handleFileSelect}
            onValidationError={handleFileError}
          />
          {!displayPhotoError && (
            <p className="text-xs text-muted">
              Drag and drop a photo here, or click to browse.
            </p>
          )}
        </div>

        {/* 2-Column Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
          <TextInput
            id="fullName"
            label="Full Name"
            placeholder="e.g. Ananya Rao"
            maxLength={VALIDATION_CONFIG.MAX_FULL_NAME_LENGTH}
            error={errors.fullName?.message}
            {...register('fullName', {
              onChange: () => clearServerFieldError('fullName'),
            })}
          />

          <TextInput
            id="usn"
            label="USN"
            placeholder="XJSXXXXXXX"
            maxLength={VALIDATION_CONFIG.MAX_USN_LENGTH}
            error={errors.usn?.message}
            {...usnRegister}
            onChange={(e) => {
              clearServerFieldError('usn');
              usnRegister.onChange(e);
              if (errors.usn) {
                void trigger('usn');
              }
              if (getValues('email') || errors.email) {
                void trigger('email');
              }
            }}
            onBlur={(e) => {
              e.target.value = e.target.value.trim().toUpperCase();
              usnRegister.onBlur(e);
              void trigger('usn');
              if (getValues('email') || errors.email) {
                void trigger('email');
              }
            }}
          />

          <TextInput
            id="email"
            type="email"
            label="Email"
            placeholder="you@college.edu"
            maxLength={VALIDATION_CONFIG.MAX_EMAIL_LENGTH}
            error={errors.email?.message}
            {...register('email', {
              onChange: () => {
                clearServerFieldError('email');
                if (errors.email) {
                  void trigger('email');
                }
              },
            })}
          />

          <PhoneInput
            id="mobile"
            label="Mobile"
            prefix="+91"
            placeholder="Enter mobile number"
            maxLength={10}
            error={errors.mobile?.message}
            {...register('mobile', {
              onChange: () => clearServerFieldError('mobile'),
            })}
          />
        </div>

        {/* Full-Width Address */}
        <Textarea
          id="address"
          label="Residential Address"
          placeholder="Street, city, state, PIN"
          maxLength={VALIDATION_CONFIG.MAX_ADDRESS_LENGTH}
          error={errors.address?.message}
          {...register('address', {
            onChange: () => clearServerFieldError('address'),
          })}
        />
      </div>

      <div className="border-t border-border mt-6 pt-5 flex items-center justify-between">
        <Button variant="secondary" type="button" onClick={handleBack}>
          Back
        </Button>
        <Button variant="primary" type="submit" disabled={isSubmitting} loading={isSubmitting}>
          Next
        </Button>
      </div>
    </form>
  );
}

function AcademicDetailsStep() {
  const { state, updateAcademic, setCurrentStep, clearServerFieldError } = useRegistration();
  const headingRef = useRef<HTMLHeadingElement>(null);

  const {
    control,
    register,
    handleSubmit,
    setValue,
    setError,
    setFocus,
    getValues,
    trigger,
    formState: { errors, isSubmitting },
  } = useForm<AcademicFormValues>({
    resolver: zodResolver(academicSchema),
    mode: 'onBlur',
    reValidateMode: 'onChange',
    defaultValues: {
      department: state.academic.department,
      year: state.academic.year ?? (undefined as unknown as number),
      semester: state.academic.semester ?? (undefined as unknown as number),
      backlogs: state.academic.backlogs,
    },
  });

  useEffect(() => {
    const stepKeys = ['department', 'year', 'semester', 'backlogs'] as const;
    let firstKey: (typeof stepKeys)[number] | null = null;
    for (const key of stepKeys) {
      const msg = state.serverFieldErrors[key];
      if (msg) {
        setError(key, { type: 'server', message: msg });
        if (!firstKey) firstKey = key;
      }
    }
    if (firstKey === 'department' || firstKey === 'backlogs') {
      setFocus(firstKey);
    } else {
      headingRef.current?.focus();
    }
  }, [state.serverFieldErrors, setError, setFocus]);

  const selectedYear = useWatch({ control, name: 'year' }) as AcademicYear | undefined;
  const selectedSemester = useWatch({ control, name: 'semester' });
  const backlogsValue = useWatch({ control, name: 'backlogs' });

  const availableSemesters =
    selectedYear && SEMESTERS_BY_YEAR[selectedYear]
      ? SEMESTERS_BY_YEAR[selectedYear]
      : null;

  const handleYearSelect = (year: AcademicYear) => {
    clearServerFieldError('year');
    setValue('year', year, { shouldValidate: true });
    const allowed = SEMESTERS_BY_YEAR[year];
    if (selectedSemester && !allowed.includes(selectedSemester)) {
      setValue('semester', undefined as unknown as number, { shouldValidate: false });
    }
  };

  const handleSemesterSelect = (sem: number) => {
    clearServerFieldError('semester');
    setValue('semester', sem, { shouldValidate: true });
  };

  const saveCurrentValues = () => {
    const current = getValues();
    updateAcademic({
      department: current.department ?? '',
      year: typeof current.year === 'number' && !Number.isNaN(current.year) ? current.year : null,
      semester:
        typeof current.semester === 'number' && !Number.isNaN(current.semester)
          ? current.semester
          : null,
      backlogs: current.backlogs ?? '',
    });
  };

  const onSubmit = (values: AcademicFormValues) => {
    updateAcademic({
      department: values.department,
      year: values.year,
      semester: values.semester,
      backlogs: values.backlogs,
    });
    setCurrentStep(2);
  };

  const handleBack = () => {
    saveCurrentValues();
    setCurrentStep(0);
  };

  const handleYearKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowDown' && e.key !== 'ArrowLeft' && e.key !== 'ArrowUp') {
      return;
    }
    e.preventDefault();
    const delta = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
    const nextIndex = (index + delta + ACADEMIC_YEARS.length) % ACADEMIC_YEARS.length;
    handleYearSelect(ACADEMIC_YEARS[nextIndex]);
    const buttons = e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    buttons?.[nextIndex]?.focus();
  };

  const handleSemesterKeyDown = (
    e: KeyboardEvent<HTMLButtonElement>,
    index: number,
    sems: readonly [number, number],
  ) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowDown' && e.key !== 'ArrowLeft' && e.key !== 'ArrowUp') {
      return;
    }
    e.preventDefault();
    const delta = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
    const nextIndex = (index + delta + sems.length) % sems.length;
    handleSemesterSelect(sems[nextIndex]);
    const buttons = e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    buttons?.[nextIndex]?.focus();
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate>
      <p className="text-[11px] font-bold uppercase tracking-wider text-primary">
        STEP 2 OF 4
      </p>
      <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-bold text-ink mt-1 outline-none">
        Academic details
      </h1>
      <p className="text-sm text-muted mt-1">
        Tell your mentor where you are in your degree.
      </p>

      <div className="border-b border-border my-5" />

      <div className="flex flex-col gap-5">
        <Select
          id="department"
          label="Department"
          placeholder="Select department"
          options={DEPARTMENT_OPTIONS}
          error={errors.department?.message}
          {...register('department', {
            onChange: () => clearServerFieldError('department'),
          })}
        />

        {/* Current Year (4-button segmented control) */}
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium leading-none text-ink">Current Year</span>
          <div className="grid grid-cols-4 gap-3" role="radiogroup" aria-label="Current Year">
            {ACADEMIC_YEARS.map((year, idx) => {
              const isSelected = selectedYear === year;
              const isFirstFocusable = selectedYear ? isSelected : idx === 0;
              return (
                <button
                  key={year}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  tabIndex={isFirstFocusable ? 0 : -1}
                  onClick={() => handleYearSelect(year)}
                  onKeyDown={(e) => handleYearKeyDown(e, idx)}
                  onBlur={() => void trigger('year')}
                  className={`h-control rounded-control border text-sm font-semibold transition-all outline-none focus-visible:shadow-focus ${
                    isSelected
                      ? 'bg-primary border-primary text-white'
                      : errors.year
                        ? 'bg-surface border-error text-ink hover:border-primary'
                        : 'bg-surface border-border text-ink hover:border-primary/50'
                  }`}
                >
                  {year}
                </button>
              );
            })}
          </div>
          {errors.year && (
            <p role="alert" className="text-xs text-error leading-tight">
              {errors.year.message}
            </p>
          )}
        </div>

        {/* Current Semester (2 selectable chips for chosen year) */}
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium leading-none text-ink">Current Semester</span>
          {availableSemesters ? (
            <div
              className="grid grid-cols-2 gap-3"
              role="radiogroup"
              aria-label="Current Semester"
            >
              {availableSemesters.map((sem, idx) => {
                const isSelected = selectedSemester === sem;
                const isFirstFocusable = selectedSemester ? isSelected : idx === 0;
                return (
                  <button
                    key={sem}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    tabIndex={isFirstFocusable ? 0 : -1}
                    onClick={() => handleSemesterSelect(sem)}
                    onKeyDown={(e) => handleSemesterKeyDown(e, idx, availableSemesters)}
                    onBlur={() => void trigger('semester')}
                    className={`h-control rounded-control border text-sm font-semibold transition-all outline-none focus-visible:shadow-focus ${
                      isSelected
                        ? 'bg-primary-soft border-primary text-primary'
                        : errors.semester
                          ? 'bg-surface border-error text-ink hover:border-primary'
                          : 'bg-surface border-border text-ink hover:border-primary/50'
                    }`}
                  >
                    Sem {sem}
                  </button>
                );
              })}
            </div>
          ) : (
            <div
              className={`h-control rounded-control border px-3.5 flex items-center text-sm text-muted bg-[#F8FAFC] ${
                errors.semester ? 'border-error' : 'border-border'
              }`}
            >
              Select your year first.
            </div>
          )}

          {errors.semester ? (
            <p role="alert" className="text-xs text-error leading-tight">
              {errors.semester.message}
            </p>
          ) : (
            <p className="text-xs text-muted leading-tight">
              {availableSemesters
                ? `Only semesters for Year ${selectedYear} are shown.`
                : 'Select your year first.'}
            </p>
          )}
        </div>

        <NumberInput
          id="backlogs"
          label="Number of Backlogs"
          placeholder="Enter a number"
          helperText="Enter 0 if you have none."
          min={0}
          max={VALIDATION_CONFIG.MAX_BACKLOGS}
          step={1}
          value={backlogsValue}
          error={errors.backlogs?.message}
          onStep={(next) => {
            clearServerFieldError('backlogs');
            setValue('backlogs', String(next), { shouldValidate: true });
          }}
          {...register('backlogs', {
            onChange: () => clearServerFieldError('backlogs'),
          })}
        />
      </div>

      <div className="border-t border-border mt-6 pt-5 flex items-center justify-between">
        <Button variant="secondary" type="button" onClick={handleBack}>
          Back
        </Button>
        <Button variant="primary" type="submit" disabled={isSubmitting} loading={isSubmitting}>
          Next
        </Button>
      </div>
    </form>
  );
}

type VerifyStatus = 'idle' | 'verifying' | 'verified' | 'not_found';

function LeetCodeProfileStep() {
  const { state, updateLeetcode, setCurrentStep, clearServerFieldError } = useRegistration();
  const headingRef = useRef<HTMLHeadingElement>(null);

  const [verifyStatus, setVerifyStatus] = useState<VerifyStatus>(() =>
    state.leetcode.verified ? 'verified' : 'idle',
  );
  const [verifyError, setVerifyError] = useState<string | undefined>(undefined);

  const {
    control,
    register,
    handleSubmit,
    setError,
    setFocus,
    getValues,
    trigger,
    formState: { errors, isSubmitting },
  } = useForm<LeetCodeFormValues>({
    resolver: zodResolver(leetcodeSchema),
    mode: 'onBlur',
    reValidateMode: 'onChange',
    defaultValues: {
      profileInput: state.leetcode.profileInput,
    },
  });

  useEffect(() => {
    const serverMsg = state.serverFieldErrors.profileInput;
    if (serverMsg) {
      setError('profileInput', { type: 'server', message: serverMsg });
      setFocus('profileInput');
    } else {
      headingRef.current?.focus();
    }
  }, [state.serverFieldErrors.profileInput, setError, setFocus]);

  const profileInput = useWatch({ control, name: 'profileInput' }) ?? '';
  const extractedUsername = extractLeetCodeUsername(profileInput);
  const profileRegister = register('profileInput');

  const handleVerify = async () => {
    const isFieldValid = await trigger('profileInput');
    if (!isFieldValid) return;

    const currentInput = getValues('profileInput');
    const username = extractLeetCodeUsername(currentInput);
    if (!username) return;

    setVerifyError(undefined);
    clearServerFieldError('profileInput');
    setVerifyStatus('verifying');

    try {
      const result = await verifyLeetCode(username);
      updateLeetcode({
        profileInput: currentInput,
        username: result.username,
        total: result.total,
        easy: result.easy,
        medium: result.medium,
        hard: result.hard,
        ranking: result.ranking ?? null,
        realName: result.realName ?? null,
        lastSynced: result.lastSynced,
        verified: true,
      });
      setVerifyStatus('verified');
    } catch (err) {
      updateLeetcode({
        profileInput: currentInput,
        username: '',
        total: null,
        easy: null,
        medium: null,
        hard: null,
        ranking: null,
        realName: null,
        lastSynced: '',
        verified: false,
      });
      setVerifyStatus('not_found');
      const isNotFound =
        err instanceof Error && (err.name === 'NOT_FOUND' || (err as { code?: string }).code === 'NOT_FOUND');
      setVerifyError(
        isNotFound
          ? `PROFILE NOT FOUND. ${ERROR_MESSAGES.LEETCODE_NOT_FOUND}`
          : 'UNABLE TO VERIFY — Try again later.',
      );
    }
  };

  const onSubmit = () => {
    if (verifyStatus !== 'verified' || !state.leetcode.verified) {
      setVerifyError(ERROR_MESSAGES.LEETCODE_UNVERIFIED);
      return;
    }
    setCurrentStep(3);
  };

  const handleBack = () => {
    updateLeetcode({
      ...state.leetcode,
      profileInput: getValues('profileInput') ?? '',
    });
    setCurrentStep(1);
  };

  const inputError = verifyError ?? errors.profileInput?.message;

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate>
      <p className="text-[11px] font-bold uppercase tracking-wider text-primary">
        STEP 3 OF 4
      </p>
      <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-bold text-ink mt-1 outline-none">
        LeetCode profile
      </h1>
      <p className="text-sm text-muted mt-1">
        Share your public coding profile with your mentor.
      </p>

      <div className="border-b border-border my-5" />

      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-end gap-3">
            <div className="flex-1">
              <TextInput
                id="profileInput"
                label="LeetCode profile"
                placeholder="e.g. leetcode.com/u/ananya_rao"
                maxLength={VALIDATION_CONFIG.MAX_LEETCODE_INPUT_LENGTH}
                error={inputError}
                {...profileRegister}
                onChange={(e) => {
                  profileRegister.onChange(e);
                  setVerifyError(undefined);
                  clearServerFieldError('profileInput');
                  if (verifyStatus !== 'idle') {
                    setVerifyStatus('idle');
                    updateLeetcode({
                      profileInput: e.target.value,
                      username: '',
                      total: null,
                      easy: null,
                      medium: null,
                      hard: null,
                      lastSynced: '',
                      verified: false,
                    });
                  }
                }}
              />
            </div>
            <Button
              variant="secondary"
              type="button"
              loading={verifyStatus === 'verifying'}
              loadingText="Please wait…"
              onClick={handleVerify}
              className="shrink-0"
            >
              {verifyStatus === 'verified' ? 'Verified' : 'Verify'}
            </Button>
          </div>

          {!inputError && (
            <div className="flex items-center justify-between gap-2 text-xs text-muted leading-tight">
              <span>Enter the URL of your public LeetCode profile.</span>
              {extractedUsername && (
                <span className="font-medium text-ink">
                  Username: <span className="text-primary">{extractedUsername}</span>
                </span>
              )}
            </div>
          )}
        </div>

        {verifyStatus === 'verifying' && (
          <div className="grid grid-cols-4 gap-3" aria-busy="true" aria-label="Verifying LeetCode profile">
            <StatCard label="Total solved" value={0} loading />
            <StatCard label="Easy" value={0} loading />
            <StatCard label="Medium" value={0} loading />
            <StatCard label="Hard" value={0} loading />
          </div>
        )}

        {verifyStatus === 'verified' && state.leetcode.verified && (
          <div className="flex flex-col gap-3 rounded-control border border-success-border bg-success-bg/20 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-success">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>VERIFIED — Public profile found.</span>
              </p>
              <a
                href={`https://leetcode.com/u/${encodeURIComponent(state.leetcode.username)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-medium text-primary underline hover:text-primary-hover"
              >
                leetcode.com/u/{state.leetcode.username}
              </a>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
              <span>
                Username: <strong className="text-ink">{state.leetcode.username}</strong>
              </span>
              {typeof state.leetcode.ranking === 'number' && state.leetcode.ranking > 0 && (
                <span>
                  Global ranking:{' '}
                  <strong className="text-ink">#{state.leetcode.ranking.toLocaleString()}</strong>
                </span>
              )}
              {state.leetcode.lastSynced && (
                <span>
                  Last verified:{' '}
                  <strong className="text-ink">
                    {new Date(state.leetcode.lastSynced).toLocaleString()}
                  </strong>
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <StatCard
                label="Total solved"
                value={state.leetcode.total ?? 0}
                highlighted
              />
              <StatCard
                label="Easy"
                value={state.leetcode.easy ?? 0}
                className="border-success-border bg-success-bg/40 [&>span:last-child]:text-success"
              />
              <StatCard
                label="Medium"
                value={state.leetcode.medium ?? 0}
                className="border-warning-border bg-warning-bg/40 [&>span:last-child]:text-[#92400E]"
              />
              <StatCard
                label="Hard"
                value={state.leetcode.hard ?? 0}
                className="border-error-border bg-error-bg/40 [&>span:last-child]:text-error"
              />
            </div>
          </div>
        )}

        <AlertBanner
          variant="info"
          title="Use a public profile"
          description="Your mentor can use the link to see your coding practice."
        />

        <p className="text-xs text-muted">
          We only read public profile stats. Never share your LeetCode password.
        </p>
      </div>

      <div className="border-t border-border mt-6 pt-5 flex items-center justify-between">
        <Button variant="secondary" type="button" onClick={handleBack}>
          Back
        </Button>
        <Button variant="primary" type="submit" disabled={isSubmitting} loading={isSubmitting}>
          Next
        </Button>
      </div>
    </form>
  );
}

function getFirstIncompleteStep(state: ReturnType<typeof useRegistration>['state']): number | null {
  const { personal, academic, leetcode } = state;
  if (
    !personal.photoUrl ||
    !personal.fullName.trim() ||
    !personal.usn.trim() ||
    !personal.email.trim() ||
    !personal.mobile.trim() ||
    !personal.address.trim()
  ) {
    return 0;
  }
  if (
    !academic.department ||
    academic.year === null ||
    academic.semester === null ||
    academic.backlogs === ''
  ) {
    return 1;
  }
  if (!leetcode.verified || !leetcode.username) {
    return 2;
  }
  return null;
}

function ReviewField({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5 min-w-0">
      <span className="text-[11px] font-medium text-muted">{label}</span>
      <span className="text-xs font-medium text-ink break-words">{value}</span>
    </div>
  );
}

function mapSubmitError(err: unknown): { code: ApiErrorCode; message: string } {
  const code: ApiErrorCode =
    err instanceof ApiError
      ? err.code
      : err instanceof Error && err.name === 'DUPLICATE_USN'
        ? 'DUPLICATE_USN'
        : 'SERVER_ERROR';

  switch (code) {
    case 'DUPLICATE_USN':
      return { code, message: ERROR_MESSAGES.DUPLICATE_USN };
    case 'NETWORK_ERROR':
      return { code, message: 'You appear to be offline. Check your connection and try again.' };
    case 'TIMEOUT':
      return { code, message: 'The request timed out. Please try again.' };
    case 'RATE_LIMITED':
      return { code, message: 'Too many attempts. Please wait a moment and try again.' };
    case 'VALIDATION_ERROR':
      return {
        code,
        message: 'Some registration details could not be validated. Please review and try again.',
      };
    default:
      return { code: 'SERVER_ERROR', message: ERROR_MESSAGES.SERVER_ERROR };
  }
}

function ReviewStep() {
  const navigate = useNavigate();
  const { confirmedMentor } = useMentor();
  const {
    state,
    setCurrentStep,
    setSubmissionResult,
    setServerFieldErrors,
  } = useRegistration();

  const [consentChecked, setConsentChecked] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<{ code: ApiErrorCode; message: string } | null>(
    null,
  );
  const submittingRef = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const incompleteStep = getFirstIncompleteStep(state);

  useEffect(() => {
    if (incompleteStep !== null) {
      setCurrentStep(incompleteStep);
    } else {
      headingRef.current?.focus();
    }
  }, [incompleteStep, setCurrentStep]);

  if (incompleteStep !== null || !confirmedMentor) {
    return null;
  }

  const { personal, academic, leetcode } = state;

  const handleSubmit = async () => {
    if (!consentChecked || isSubmitting || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitError(null);
    setServerFieldErrors({});
    setIsSubmitting(true);

    try {
      const result = await registerMentee({
        mentorId: confirmedMentor.id,
        personal,
        academic,
        leetcode,
        consent: true,
        consentAt: new Date().toISOString(),
      });
      setSubmissionResult(result);
      navigate('/success');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'DUPLICATE_USN') {
        setServerFieldErrors({
          usn: err.fields?.usn ?? ERROR_MESSAGES.DUPLICATE_USN,
        });
        setCurrentStep(0);
        return;
      }
      if (err instanceof ApiError && err.code === 'VALIDATION_ERROR' && err.fields) {
        const mappedErrors: Record<string, string> = {};
        let targetStep: number | null = null;
        for (const [rawKey, msg] of Object.entries(err.fields)) {
          const mapped = mapServerFieldToStepAndKey(rawKey);
          if (mapped) {
            mappedErrors[mapped.key] = msg;
            if (targetStep === null || mapped.step < targetStep) {
              targetStep = mapped.step;
            }
          }
        }
        if (targetStep !== null) {
          setServerFieldErrors(mappedErrors);
          setCurrentStep(targetStep);
          return;
        }
      }
      setSubmitError(mapSubmitError(err));
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className="text-[11px] font-bold uppercase tracking-wider text-primary">
          STEP 4 OF 4
        </p>
        <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-bold text-ink mt-1 outline-none">
          Review your registration
        </h1>
        <p className="text-sm text-muted mt-1">
          Check your details before sharing them with your mentor.
        </p>
      </div>

      {submitError && (
        <div className="flex flex-col gap-2">
          <AlertBanner
            variant="error"
            title="Could not submit registration"
            description={submitError.message}
          />
          {submitError.code === 'DUPLICATE_USN' && (
            <div>
              <button
                type="button"
                onClick={() => setCurrentStep(0)}
                className="text-xs font-semibold text-primary hover:underline"
              >
                Fix USN
              </button>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-col gap-4">
        <div className="rounded-control border border-border bg-surface p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-ink">Personal</h2>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => setCurrentStep(0)}
              className="text-xs font-semibold text-primary hover:underline disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Edit
            </button>
          </div>

          <div className="flex items-center gap-3">
            <img
              src={personal.photoUrl}
              alt={personal.fullName}
              className="w-11 h-11 rounded-full object-cover border border-border shrink-0"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 flex-1">
              <ReviewField label="Full name" value={personal.fullName} />
              <ReviewField label="USN" value={personal.usn} />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
            <ReviewField label="Email" value={personal.email} />
            <ReviewField label="Mobile" value={`+91 ${personal.mobile}`} />
          </div>

          <ReviewField label="Address" value={personal.address} />
        </div>

        <div className="rounded-control border border-border bg-surface p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-ink">Academic</h2>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => setCurrentStep(1)}
              className="text-xs font-semibold text-primary hover:underline disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Edit
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
            <ReviewField label="Department" value={academic.department} />
            <ReviewField
              label="Year / Sem"
              value={`Year ${academic.year} · Semester ${academic.semester}`}
            />
            <ReviewField label="Backlogs" value={academic.backlogs} />
          </div>
        </div>

        <div className="rounded-control border border-border bg-surface p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-ink">LeetCode</h2>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => setCurrentStep(2)}
              className="text-xs font-semibold text-primary hover:underline disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Edit
            </button>
          </div>

          <ReviewField label="Profile" value={`leetcode.com/u/${leetcode.username}`} />

          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-1 rounded-full bg-primary-soft border border-info-border text-primary text-xs font-semibold">
              Total: {leetcode.total ?? 0}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-success-bg border border-success-border text-success text-xs font-semibold">
              Easy: {leetcode.easy ?? 0}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-warning-bg border border-warning-border text-[#92400E] text-xs font-semibold">
              Medium: {leetcode.medium ?? 0}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-error-bg border border-error-border text-error text-xs font-semibold">
              Hard: {leetcode.hard ?? 0}
            </span>
          </div>
        </div>
      </div>

      <label className="flex items-start gap-2.5 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={consentChecked}
          disabled={isSubmitting}
          onChange={(e) => setConsentChecked(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-border text-primary focus:ring-primary accent-[#4F46E5] cursor-pointer disabled:cursor-not-allowed"
        />
        <span className="text-xs text-ink leading-relaxed">
          I confirm these details are correct and I agree to share them with my mentor.
        </span>
      </label>

      <p className="flex items-center gap-1.5 text-xs text-muted">
        <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Submitting shares these details with {confirmedMentor.name}.</span>
      </p>

      <div className="border-t border-border pt-5 flex items-center justify-between">
        <Button
          variant="secondary"
          type="button"
          disabled={isSubmitting}
          onClick={() => setCurrentStep(2)}
        >
          Back
        </Button>
        <Button
          variant="primary"
          type="button"
          disabled={!consentChecked || isSubmitting}
          loading={isSubmitting}
          loadingText="Please wait…"
          onClick={handleSubmit}
        >
          Submit registration
        </Button>
      </div>
    </div>
  );
}

export function RegisterFormPage() {
  const [searchParams] = useSearchParams();
  const { confirmedMentor, setConfirmedMentor } = useMentor();
  const { state, clearFormData } = useRegistration();

  const urlMentorId = searchParams.get('mentor')?.trim() ?? '';
  const hasValidUrlParam = Boolean(urlMentorId) && isValidMentorId(urlMentorId);

  const [fetchedKey, setFetchedKey] = useState<string | null>(null);
  const [revalidateError, setRevalidateError] = useState<'invalid' | 'offline' | 'server' | null>(
    null,
  );
  const [showPrivacyBanner, setShowPrivacyBanner] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  const requestKey = `${urlMentorId}:${retryCount}`;

  // Re-validate mentor if user refreshed /register/form?mentor=<ID>
  useEffect(() => {
    if (confirmedMentor || !hasValidUrlParam) {
      return;
    }

    let cancelled = false;

    getMentor(urlMentorId)
      .then((mentor) => {
        if (cancelled) return;
        clearFormData();
        setConfirmedMentor(mentor);
        setShowPrivacyBanner(true);
        setRevalidateError(null);
        setFetchedKey(requestKey);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const code = err instanceof ApiError ? err.code : 'NOT_FOUND';
        if (code === 'NETWORK_ERROR' || code === 'TIMEOUT') {
          setRevalidateError('offline');
        } else if (code === 'SERVER_ERROR' || code === 'RATE_LIMITED') {
          setRevalidateError('server');
        } else {
          setRevalidateError('invalid');
        }
        setFetchedKey(requestKey);
      });

    return () => {
      cancelled = true;
    };
  }, [
    confirmedMentor,
    hasValidUrlParam,
    urlMentorId,
    requestKey,
    clearFormData,
    setConfirmedMentor,
  ]);

  const revalidating = !confirmedMentor && hasValidUrlParam && fetchedKey !== requestKey;

  // Warn on beforeunload only while form has unsaved entries and is not yet submitted
  const hasUnsavedEntries =
    !state.submissionResult &&
    Boolean(
      state.personal.photoUrl ||
        state.personal.fullName.trim() ||
        state.personal.usn.trim() ||
        state.personal.email.trim() ||
        state.personal.mobile.trim() ||
        state.personal.address.trim() ||
        state.academic.department ||
        state.academic.year !== null ||
        state.academic.semester !== null ||
        state.academic.backlogs !== '' ||
        state.leetcode.profileInput.trim(),
    );

  useEffect(() => {
    if (!hasUnsavedEntries) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [hasUnsavedEntries]);

  if (!confirmedMentor) {
    if (!hasValidUrlParam || revalidateError === 'invalid') {
      return (
        <RegistrationFormShell mentorName="Unavailable" currentStep={0}>
          <ErrorState variant="mentorNotFound" />
        </RegistrationFormShell>
      );
    }

    if (revalidateError === 'offline' || revalidateError === 'server') {
      return (
        <RegistrationFormShell mentorName="Verifying…" currentStep={0}>
          <ErrorState
            variant={revalidateError === 'offline' ? 'offline' : 'serverError'}
            onAction={() => setRetryCount((c) => c + 1)}
          />
        </RegistrationFormShell>
      );
    }

    if (revalidating) {
      return (
        <RegistrationFormShell mentorName="Verifying…" currentStep={0}>
          <div className="flex flex-col gap-4" aria-busy="true" role="status">
            <div className="w-10 h-10 rounded-xl bg-primary-soft text-primary flex items-center justify-center">
              <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
            </div>
            <h1 className="text-xl font-bold text-ink">Verifying your mentor…</h1>
            <p className="text-sm text-muted">Please wait while we verify your mentor.</p>
            <Skeleton className="h-24 w-full rounded-control" />
          </div>
        </RegistrationFormShell>
      );
    }

    return (
      <RegistrationFormShell mentorName="Unavailable" currentStep={0}>
        <ErrorState variant="mentorNotFound" />
      </RegistrationFormShell>
    );
  }

  return (
    <RegistrationFormShell
      mentorName={confirmedMentor.name}
      currentStep={state.currentStep}
    >
      {state.currentStep === 0 ? (
        <PersonalDetailsStep
          showPrivacyBanner={showPrivacyBanner}
          onDismissPrivacyBanner={() => setShowPrivacyBanner(false)}
        />
      ) : state.currentStep === 1 ? (
        <AcademicDetailsStep />
      ) : state.currentStep === 2 ? (
        <LeetCodeProfileStep />
      ) : (
        <ReviewStep />
      )}
    </RegistrationFormShell>
  );
}
