/**
 * Centralized mock/demo data used only when VITE_USE_MOCK !== "false".
 * All intentional test fixtures and sample values live here.
 */
export const MOCK_MENTORS: Record<
  string,
  { id: string; name: string; department: string }
> = {
  T001: {
    id: 'T001',
    name: 'Dr. Meera Sharma',
    department: 'Computer Science & Engineering',
  },
};

export const MOCK_LEETCODE = {
  NOT_FOUND_USERNAME: 'notfound',
  SAMPLE_STATS: {
    total: 42,
    easy: 25,
    medium: 14,
    hard: 3,
  },
} as const;

export const MOCK_SUBMISSION_TRIGGERS = {
  DUPLICATE_USN: '1RV00XX000',
  SERVER_ERROR_NAME: 'servererror',
} as const;

export const MOCK_UI_KIT_DEMO = {
  fullName: 'Ananya Rao',
  invalidName: 'Ananya 123',
  usn: '1RV23CS042',
  mobile: '98765 43210',
  invalidMobile: '98765',
  address: '24 Lake Road, Bengaluru',
  invalidAddress: '24 Lake Road',
  leetcodeHandle: 'ananya_rao',
  problemsSolved: 42,
} as const;
