import type { SelectOption } from '../components/ui/Select';

const rawApiBaseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ?? '';
const rawPublicAppUrl = (import.meta.env.VITE_PUBLIC_APP_URL as string | undefined)?.trim() ?? '';
const useMock = import.meta.env.VITE_USE_MOCK === 'true';

if (import.meta.env.MODE === 'production' && !useMock && !rawApiBaseUrl) {
  throw new Error('VITE_API_BASE_URL is required when running in production.');
}

/**
 * Single centralized configuration file for environment flags,
 * API endpoints, validation rules, limits, academic options, and step metadata.
 */
export const APP_CONFIG = {
  USE_MOCK: useMock,
  API_BASE_URL: rawApiBaseUrl,
  PUBLIC_APP_URL: rawPublicAppUrl,
  PROGRAM_NAME: 'Campus Mentorship Program',
  APP_TITLE: 'Mentee Registration',
  PRIVACY_NOTE: 'Your details are shared only with your mentor.',
} as const;

export const VALIDATION_CONFIG = {
  /**
   * Allowlist for ?mentor= query param (must match the real database mentor ID format).
   */
  MENTOR_ID_REGEX: /^[A-Za-z0-9_-]{1,64}$/,
  MAX_MENTOR_ID_LENGTH: 64,
  /** Unicode letters, spaces, dots, apostrophes, and hyphens */
  FULL_NAME_REGEX: /^[\p{L}\s.'\u2019-]+$/u,
  MIN_FULL_NAME_LENGTH: 2,
  MAX_FULL_NAME_LENGTH: 100,
  /**
   * USN pattern and length limits (must match the real database USN schema).
   */
  USN_REGEX: /^[A-Z0-9]JS[A-Z0-9]{7}$/,
  MIN_USN_LENGTH: 10,
  MAX_USN_LENGTH: 10,
  COLLEGE_EMAIL_DOMAIN: 'jssateb.ac.in',
  MAX_EMAIL_LENGTH: 254,
  MOBILE_REGEX: /^[6-9]\d{9}$/,
  MIN_ADDRESS_LENGTH: 10,
  MAX_ADDRESS_LENGTH: 300,
  MAX_LEETCODE_INPUT_LENGTH: 200,
  LEETCODE_USERNAME_REGEX: /^[A-Za-z0-9_.-]{1,40}$/,
  MAX_LEETCODE_USERNAME_LENGTH: 40,
  MAX_BACKLOGS: 50,
  MAX_PHOTO_BYTES: 2 * 1024 * 1024,
  ALLOWED_PHOTO_TYPES: ['image/jpeg', 'image/png'] as const,
} as const;

export const ERROR_MESSAGES = {
  GENERIC_FIELD: 'Check this entry and try again.',
  PHOTO_REQUIRED: 'Profile photo is required.',
  PHOTO_TOO_LARGE: 'File exceeds 2 MB. Try a smaller image.',
  PHOTO_INVALID_TYPE: 'Only valid JPG and PNG images are allowed.',
  FULL_NAME_REQUIRED: 'Full name is required.',
  FULL_NAME_MIN: `Full name must be at least ${VALIDATION_CONFIG.MIN_FULL_NAME_LENGTH} characters.`,
  FULL_NAME_MAX: `Full name must be at most ${VALIDATION_CONFIG.MAX_FULL_NAME_LENGTH} characters.`,
  FULL_NAME_FORMAT: 'Use letters, spaces, dots, apostrophes, or hyphens only.',
  USN_REQUIRED: 'Enter a valid 10-character USN (format: XJSXXXXXXX).',
  USN_MIN: 'Enter a valid 10-character USN (format: XJSXXXXXXX).',
  USN_MAX: 'Enter a valid 10-character USN (format: XJSXXXXXXX).',
  USN_FORMAT: 'Enter a valid 10-character USN (format: XJSXXXXXXX).',
  EMAIL_REQUIRED: 'Use your JSSATEB college email: [USN]@jssateb.ac.in.',
  EMAIL_FORMAT: 'Use your JSSATEB college email: [USN]@jssateb.ac.in.',
  EMAIL_MAX: `Email must be at most ${VALIDATION_CONFIG.MAX_EMAIL_LENGTH} characters.`,
  MOBILE_FORMAT: 'Enter a valid 10-digit mobile number.',
  ADDRESS_MIN: `Address must be at least ${VALIDATION_CONFIG.MIN_ADDRESS_LENGTH} characters.`,
  ADDRESS_MAX: `Address must be at most ${VALIDATION_CONFIG.MAX_ADDRESS_LENGTH} characters.`,
  LEETCODE_REQUIRED: 'Enter the URL or username of your public LeetCode profile.',
  LEETCODE_MAX: `Input must be at most ${VALIDATION_CONFIG.MAX_LEETCODE_INPUT_LENGTH} characters.`,
  LEETCODE_INVALID: 'Enter a valid LeetCode profile URL or username.',
  LEETCODE_NOT_FOUND: "We couldn't find this public profile. Check the username and try again.",
  LEETCODE_UNVERIFIED: 'Please verify your profile to continue.',
  DUPLICATE_USN: 'This USN is already registered.',
  SERVER_ERROR: 'Something went wrong on our side. Please try again.',
  PRIVACY_CLEARED: 'Your entered details were cleared to protect your privacy. Please start again.',
} as const;

/**
 * Department options (must match the real database department catalog).
 */
export const DEPARTMENT_OPTIONS: SelectOption[] = [
  { value: 'Computer Science & Engineering', label: 'Computer Science & Engineering' },
  { value: 'Information Science & Engineering', label: 'Information Science & Engineering' },
  {
    value: 'Electronics & Communication Engineering',
    label: 'Electronics & Communication Engineering',
  },
  {
    value: 'Electrical & Electronics Engineering',
    label: 'Electrical & Electronics Engineering',
  },
  { value: 'Mechanical Engineering', label: 'Mechanical Engineering' },
  { value: 'Civil Engineering', label: 'Civil Engineering' },
  {
    value: 'Artificial Intelligence & Machine Learning',
    label: 'Artificial Intelligence & Machine Learning',
  },
  { value: 'Data Science', label: 'Data Science' },
];

/**
 * Academic years and semester mapping (must match the real database academic rules).
 */
export const ACADEMIC_YEARS = [1, 2, 3, 4] as const;
export type AcademicYear = (typeof ACADEMIC_YEARS)[number];

export const SEMESTERS_BY_YEAR: Record<AcademicYear, readonly [number, number]> = {
  1: [1, 2],
  2: [3, 4],
  3: [5, 6],
  4: [7, 8],
};

export interface FormStepMeta {
  id: string;
  title: string;
  subtitle: string;
}

export const FORM_STEPS: FormStepMeta[] = [
  { id: 'personal', title: 'Personal', subtitle: 'Contact & profile' },
  { id: 'academic', title: 'Academic', subtitle: 'Course & semester' },
  { id: 'leetcode', title: 'LeetCode', subtitle: 'Coding profile' },
  { id: 'review', title: 'Review', subtitle: 'Confirm & submit' },
];

export const REGISTRATION_STEPS = FORM_STEPS.map(({ id, title }) => ({
  id,
  label: title,
}));

export function isValidMentorId(id: string): boolean {
  return VALIDATION_CONFIG.MENTOR_ID_REGEX.test(id.trim());
}

/**
 * Resolves the default public application base URL for QR code generation:
 * - Development: uses the local development URL (windowOrigin or http://localhost:5173).
 * - Production: uses VITE_PUBLIC_APP_URL when configured, otherwise windowOrigin.
 */
export function resolvePublicAppBaseUrl(options?: {
  isProd?: boolean;
  publicAppUrl?: string;
  windowOrigin?: string;
}): string {
  const isProd = options?.isProd ?? import.meta.env.PROD;
  const publicAppUrl = (options?.publicAppUrl ?? APP_CONFIG.PUBLIC_APP_URL).trim();
  const windowOrigin = (
    options?.windowOrigin ??
    (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '')
  ).trim();

  const normalizeHttpOrigin = (raw: string): string | null => {
    if (!raw) return null;
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.origin;
      }
      return null;
    } catch {
      return null;
    }
  };

  if (!isProd) {
    return normalizeHttpOrigin(windowOrigin) ?? 'http://localhost:5173';
  }

  return normalizeHttpOrigin(publicAppUrl) ?? normalizeHttpOrigin(windowOrigin) ?? '';
}
