import { z } from 'zod';
import { ALLOWED_DEPARTMENTS } from '../config/fieldMap.js';
import { LEETCODE_USERNAME_REGEX } from '../services/leetcodeService.js';

const FULL_NAME_REGEX = /^[\p{L}\s.'\u2019-]+$/u;
const USN_REGEX = /^[A-Z0-9]JS[A-Z0-9]{7}$/;
const COLLEGE_EMAIL_DOMAIN = 'jssateb.ac.in';
const MOBILE_REGEX = /^[6-9]\d{9}$/;

const SEMESTERS_BY_YEAR: Record<number, readonly [number, number]> = {
  1: [1, 2],
  2: [3, 4],
  3: [5, 6],
  4: [7, 8],
};

const departmentSet = new Set<string>(ALLOWED_DEPARTMENTS);

function intField(min: number, max: number, message: string) {
  return z
    .string({ error: message })
    .trim()
    .regex(/^\d+$/, message)
    .transform((v) => Number(v))
    .refine((n) => Number.isInteger(n) && n >= min && n <= max, message);
}

export const registerBodySchema = z
  .strictObject({
    mentorId: z.string({ error: 'Mentor ID is required.' }).trim().min(1, 'Mentor ID is required.'),
    fullName: z
      .string({ error: 'Full name is required.' })
      .trim()
      .min(2, 'Full name must be at least 2 characters.')
      .max(100, 'Full name must be at most 100 characters.')
      .regex(FULL_NAME_REGEX, 'Use letters, spaces, dots, apostrophes, or hyphens only.'),
    usn: z
      .string({ error: 'Enter a valid 10-character USN (format: XJSXXXXXXX).' })
      .trim()
      .transform((v) => v.toUpperCase())
      .refine(
        (v) => USN_REGEX.test(v),
        'Enter a valid 10-character USN (format: XJSXXXXXXX).',
      ),
    email: z
      .string({ error: 'Use your JSSATEB college email: [USN]@jssateb.ac.in.' })
      .trim()
      .transform((v) => v.toLowerCase())
      .refine((v) => v.length <= 254, 'Email must be at most 254 characters.')
      .pipe(z.string().email('Use your JSSATEB college email: [USN]@jssateb.ac.in.')),
    phone: z
      .string({ error: 'Mobile number is required.' })
      .trim()
      .transform((v) => v.replace(/\s+/g, ''))
      .refine((v) => MOBILE_REGEX.test(v), 'Enter a valid 10-digit mobile number.'),
    address: z
      .string({ error: 'Address is required.' })
      .trim()
      .min(10, 'Address must be at least 10 characters.')
      .max(300, 'Address must be at most 300 characters.'),
    department: z
      .string({ error: 'Department is required.' })
      .trim()
      .refine((v) => departmentSet.has(v), 'Select a valid department.'),
    currentYear: intField(1, 4, 'Select a valid academic year (1-4).'),
    currentSemester: intField(1, 8, 'Select a valid semester (1-8).'),
    backlogs: intField(0, 50, 'Backlogs must be an integer between 0 and 50.'),
    leetcodeUsername: z
      .string({ error: 'LeetCode username is required.' })
      .trim()
      .refine(
        (v) => LEETCODE_USERNAME_REGEX.test(v) && !v.includes('..'),
        'Enter a valid LeetCode username.',
      ),
    consent: z.literal('true', {
      error: 'You must confirm your details and agree to share them with your mentor.',
    }),
    consentAt: z
      .string({ error: 'Consent timestamp is required.' })
      .trim()
      .min(1, 'Consent timestamp is required.')
      .max(64, 'Invalid consent timestamp.')
      .refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid consent timestamp.'),
  })
  .superRefine((data, ctx) => {
    const expectedEmail = `${data.usn.toLowerCase()}@${COLLEGE_EMAIL_DOMAIN}`;
    if (data.email !== expectedEmail) {
      const displayUsn = USN_REGEX.test(data.usn) ? data.usn : '[USN]';
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['email'],
        message: `Use your JSSATEB college email: ${displayUsn}@${COLLEGE_EMAIL_DOMAIN}.`,
      });
    }

    const allowedSemesters = SEMESTERS_BY_YEAR[data.currentYear];
    if (!allowedSemesters || !allowedSemesters.includes(data.currentSemester)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['currentSemester'],
        message: 'Semester does not match the selected academic year.',
      });
    }
  });

export type RegisterBody = z.infer<typeof registerBodySchema>;
