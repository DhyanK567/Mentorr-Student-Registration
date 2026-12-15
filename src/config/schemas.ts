import { z } from 'zod';
import {
  ERROR_MESSAGES,
  SEMESTERS_BY_YEAR,
  VALIDATION_CONFIG,
  type AcademicYear,
} from './appConfig';

/**
 * Extracts and validates a LeetCode username from either a full profile URL
 * (with or without protocol / trailing slash) or a bare username.
 * Rejects path-traversal, query strings, and disallowed characters.
 */
export function extractLeetCodeUsername(input: string): string {
  const trimmed = input.trim();
  if (!trimmed || trimmed.length > VALIDATION_CONFIG.MAX_LEETCODE_INPUT_LENGTH) return '';

  let candidate = '';
  const withoutProtocol = trimmed.replace(/^https?:\/\//i, '').replace(/^www\./i, '');

  if (withoutProtocol.toLowerCase().startsWith('leetcode.com/')) {
    const path = withoutProtocol.slice('leetcode.com/'.length).replace(/\/+$/, '');
    if (path.includes('?') || path.includes('#') || path.includes('..')) {
      return '';
    }
    const parts = path.split('/').filter(Boolean);
    if (parts[0] === 'u') {
      if (parts.length !== 2) return '';
      candidate = parts[1];
    } else if (parts.length === 1) {
      candidate = parts[0];
    } else {
      return '';
    }
  } else {
    candidate = trimmed.replace(/^@/, '').replace(/\/+$/, '');
  }

  if (!VALIDATION_CONFIG.LEETCODE_USERNAME_REGEX.test(candidate) || candidate.includes('..')) {
    return '';
  }

  return candidate;
}

/**
 * Verifies an image file's actual magic bytes (JPEG: FF D8 FF, PNG: 89 50 4E 47 0D 0A 1A 0A)
 * rather than trusting only the filename extension or MIME string.
 */
export async function validateImageMagicBytes(file: File): Promise<boolean> {
  try {
    const buffer = await file.slice(0, 8).arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (bytes.length < 3) return false;

    const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const isPng =
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a;

    return isJpeg || isPng;
  } catch {
    return false;
  }
}

export const personalSchema = z
  .object({
    photoUrl: z.string().min(1, ERROR_MESSAGES.PHOTO_REQUIRED),
    fullName: z
      .string()
      .trim()
      .min(1, ERROR_MESSAGES.FULL_NAME_REQUIRED)
      .min(VALIDATION_CONFIG.MIN_FULL_NAME_LENGTH, ERROR_MESSAGES.FULL_NAME_MIN)
      .max(VALIDATION_CONFIG.MAX_FULL_NAME_LENGTH, ERROR_MESSAGES.FULL_NAME_MAX)
      .regex(VALIDATION_CONFIG.FULL_NAME_REGEX, ERROR_MESSAGES.FULL_NAME_FORMAT),
    usn: z
      .string()
      .trim()
      .transform((val) => val.toUpperCase())
      .refine((val) => VALIDATION_CONFIG.USN_REGEX.test(val), {
        message: ERROR_MESSAGES.USN_FORMAT,
      }),
    email: z
      .string()
      .trim()
      .transform((val) => val.toLowerCase())
      .refine((val) => val.length > 0, { message: ERROR_MESSAGES.EMAIL_REQUIRED })
      .refine((val) => val.length <= VALIDATION_CONFIG.MAX_EMAIL_LENGTH, {
        message: ERROR_MESSAGES.EMAIL_MAX,
      })
      .pipe(z.string().email(ERROR_MESSAGES.EMAIL_FORMAT)),
    mobile: z
      .string()
      .trim()
      .transform((val) => val.replace(/\s+/g, ''))
      .refine((val) => VALIDATION_CONFIG.MOBILE_REGEX.test(val), {
        message: ERROR_MESSAGES.MOBILE_FORMAT,
      }),
    address: z
      .string()
      .trim()
      .min(VALIDATION_CONFIG.MIN_ADDRESS_LENGTH, ERROR_MESSAGES.ADDRESS_MIN)
      .max(VALIDATION_CONFIG.MAX_ADDRESS_LENGTH, ERROR_MESSAGES.ADDRESS_MAX),
  })
  .superRefine((data, ctx) => {
    const normalizedUsn = data.usn.trim().toUpperCase();
    const expectedEmail = `${normalizedUsn.toLowerCase()}@${VALIDATION_CONFIG.COLLEGE_EMAIL_DOMAIN}`;
    if (data.email !== expectedEmail) {
      const displayUsn = VALIDATION_CONFIG.USN_REGEX.test(normalizedUsn) ? normalizedUsn : '[USN]';
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['email'],
        message: `Use your JSSATEB college email: ${displayUsn}@${VALIDATION_CONFIG.COLLEGE_EMAIL_DOMAIN}.`,
      });
    }
  });

export const academicSchema = z
  .object({
    department: z.string().min(1, ERROR_MESSAGES.GENERIC_FIELD),
    year: z
      .number({ message: ERROR_MESSAGES.GENERIC_FIELD })
      .int()
      .min(1, ERROR_MESSAGES.GENERIC_FIELD)
      .max(4, ERROR_MESSAGES.GENERIC_FIELD),
    semester: z
      .number({ message: ERROR_MESSAGES.GENERIC_FIELD })
      .int(ERROR_MESSAGES.GENERIC_FIELD),
    backlogs: z
      .string()
      .trim()
      .min(1, ERROR_MESSAGES.GENERIC_FIELD)
      .refine(
        (val) =>
          /^\d+$/.test(val) &&
          Number(val) >= 0 &&
          Number(val) <= VALIDATION_CONFIG.MAX_BACKLOGS,
        { message: ERROR_MESSAGES.GENERIC_FIELD },
      ),
  })
  .superRefine((data, ctx) => {
    const allowed = SEMESTERS_BY_YEAR[data.year as AcademicYear];
    if (!allowed || !allowed.includes(data.semester)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['semester'],
        message: ERROR_MESSAGES.GENERIC_FIELD,
      });
    }
  });

export const leetcodeSchema = z.object({
  profileInput: z
    .string()
    .trim()
    .min(1, ERROR_MESSAGES.LEETCODE_REQUIRED)
    .max(VALIDATION_CONFIG.MAX_LEETCODE_INPUT_LENGTH, ERROR_MESSAGES.LEETCODE_MAX)
    .refine((val) => extractLeetCodeUsername(val).length > 0, {
      message: ERROR_MESSAGES.LEETCODE_INVALID,
    }),
});

export type PersonalFormValues = z.infer<typeof personalSchema>;
export type AcademicFormValues = z.infer<typeof academicSchema>;
export type LeetCodeFormValues = z.infer<typeof leetcodeSchema>;
