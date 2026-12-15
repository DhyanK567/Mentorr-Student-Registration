import { describe, expect, it } from 'vitest';
import { isValidMentorId, SEMESTERS_BY_YEAR } from '../config/appConfig';
import {
  academicSchema,
  extractLeetCodeUsername,
  leetcodeSchema,
  personalSchema,
  validateImageMagicBytes,
} from '../config/schemas';

describe('Mentor URL parameter validation & path-injection defense', () => {
  it('accepts valid alphanumeric, dash, and underscore mentor IDs', () => {
    expect(isValidMentorId('T001')).toBe(true);
    expect(isValidMentorId('mentor_01-A')).toBe(true);
  });

  it('rejects empty, XSS, path-injection, and overly long mentor IDs', () => {
    expect(isValidMentorId('')).toBe(false);
    expect(isValidMentorId('   ')).toBe(false);
    expect(isValidMentorId('../admin')).toBe(false);
    expect(isValidMentorId('a/b?x=1')).toBe(false);
    expect(isValidMentorId('<script>alert(1)</script>')).toBe(false);
    expect(isValidMentorId('T001?foo=bar')).toBe(false);
    expect(isValidMentorId('A'.repeat(64))).toBe(true);
    expect(isValidMentorId('A'.repeat(65))).toBe(false);
  });
});

describe('Step 1 Personal Zod schema & input hardening', () => {
  const validPersonal = {
    photoUrl: 'blob:http://localhost:5173/123',
    fullName: "Ananya D'Souza-Rao",
    usn: '1JS24IS043',
    email: '1js24is043@jssateb.ac.in',
    mobile: '9876543210',
    address: '24 Lake Road, Bengaluru 560001',
  };

  it('accepts valid uppercase, lowercase, and mixed-case 10-char JSSATEB USNs and matching emails', () => {
    for (const [usnInput, emailInput] of [
      ['1JS24IS043', '1JS24IS043@jssateb.ac.in'],
      ['1js24is043', '1js24is043@jssateb.ac.in'],
      ['1Js24Is043', '1jS24iS043@JSSATEB.AC.IN'],
      ['  1js24is043 ', ' 1JS24IS043@jssateb.ac.in '],
    ]) {
      const res = personalSchema.safeParse({
        ...validPersonal,
        fullName: '  Joséphine O’Connor  ',
        usn: usnInput,
        email: emailInput,
      });
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.fullName).toBe('Joséphine O’Connor'.trim());
        expect(res.data.usn).toBe('1JS24IS043');
        expect(res.data.email).toBe('1js24is043@jssateb.ac.in');
      }
    }
  });

  it('rejects invalid USN lengths/formats/chars and non-JSSATEB or mismatched emails', () => {
    for (const badUsn of ['1JS24IS04', '1JS24IS0432', '1RV24IS043', '1JS24IS@43', '1RV23', '']) {
      const r = personalSchema.safeParse({ ...validPersonal, usn: badUsn });
      expect(r.success).toBe(false);
    }

    for (const badEmail of [
      'student@gmail.com',
      'student@yahoo.com',
      'student@outlook.com',
      '1JS24IS044@jssateb.ac.in',
      'student@jssateb.ac.in',
      'not-an-email',
      `${'a'.repeat(250)}@jssateb.ac.in`,
    ]) {
      const r = personalSchema.safeParse({ ...validPersonal, email: badEmail });
      expect(r.success).toBe(false);
    }

    expect(personalSchema.safeParse({ ...validPersonal, photoUrl: '' }).success).toBe(false);
    expect(personalSchema.safeParse({ ...validPersonal, fullName: 'A' }).success).toBe(false);
    expect(personalSchema.safeParse({ ...validPersonal, fullName: 'A'.repeat(101) }).success).toBe(
      false,
    );
    expect(personalSchema.safeParse({ ...validPersonal, fullName: 'Ananya 123' }).success).toBe(
      false,
    );
    expect(personalSchema.safeParse({ ...validPersonal, mobile: '5876543210' }).success).toBe(
      false,
    );
    expect(personalSchema.safeParse({ ...validPersonal, mobile: '98765' }).success).toBe(false);
    expect(personalSchema.safeParse({ ...validPersonal, address: 'Short' }).success).toBe(false);
    expect(personalSchema.safeParse({ ...validPersonal, address: 'A'.repeat(301) }).success).toBe(
      false,
    );
  });
});

describe('Step 2 Academic Zod schema and semester-by-year rule', () => {
  it('maps each year to exactly 2 valid semesters', () => {
    expect(SEMESTERS_BY_YEAR[1]).toEqual([1, 2]);
    expect(SEMESTERS_BY_YEAR[2]).toEqual([3, 4]);
    expect(SEMESTERS_BY_YEAR[3]).toEqual([5, 6]);
    expect(SEMESTERS_BY_YEAR[4]).toEqual([7, 8]);
  });

  it('accepts valid academic data including 0 backlogs', () => {
    const res = academicSchema.safeParse({
      department: 'Computer Science & Engineering',
      year: 3,
      semester: 5,
      backlogs: '0',
    });
    expect(res.success).toBe(true);
  });

  it('rejects mismatched year/semester and out-of-range or non-integer backlogs', () => {
    expect(
      academicSchema.safeParse({
        department: 'Computer Science & Engineering',
        year: 3,
        semester: 2,
        backlogs: '0',
      }).success,
    ).toBe(false);

    expect(
      academicSchema.safeParse({
        department: 'Computer Science & Engineering',
        year: 2,
        semester: 3,
        backlogs: '51',
      }).success,
    ).toBe(false);

    expect(
      academicSchema.safeParse({
        department: 'Computer Science & Engineering',
        year: 2,
        semester: 3,
        backlogs: '-1',
      }).success,
    ).toBe(false);

    expect(
      academicSchema.safeParse({
        department: 'Computer Science & Engineering',
        year: 2,
        semester: 3,
        backlogs: '1.5',
      }).success,
    ).toBe(false);
  });
});

describe('Step 3 LeetCode extraction, path-injection defense, and Zod schema', () => {
  it('extracts valid usernames from full URLs and bare handles', () => {
    expect(extractLeetCodeUsername('https://leetcode.com/u/ananya_rao/')).toBe('ananya_rao');
    expect(extractLeetCodeUsername('http://www.leetcode.com/u/ananya.rao-1')).toBe('ananya.rao-1');
    expect(extractLeetCodeUsername('leetcode.com/u/ananya_rao')).toBe('ananya_rao');
    expect(extractLeetCodeUsername('leetcode.com/ananya_rao/')).toBe('ananya_rao');
    expect(extractLeetCodeUsername('@ananya_rao')).toBe('ananya_rao');
    expect(extractLeetCodeUsername('ananya_rao')).toBe('ananya_rao');
  });

  it('rejects path-injection attempts, overly long handles, and empty paths', () => {
    expect(extractLeetCodeUsername('../admin')).toBe('');
    expect(extractLeetCodeUsername('a/b?x=1')).toBe('');
    expect(extractLeetCodeUsername('https://leetcode.com/u/../admin')).toBe('');
    expect(extractLeetCodeUsername('https://leetcode.com/u/user?x=1')).toBe('');
    expect(extractLeetCodeUsername('https://leetcode.com/u/')).toBe('');
    expect(extractLeetCodeUsername('a'.repeat(41))).toBe('');
    expect(extractLeetCodeUsername('   ')).toBe('');
  });

  it('validates leetcodeSchema properly', () => {
    expect(leetcodeSchema.safeParse({ profileInput: 'leetcode.com/u/ananya_rao' }).success).toBe(
      true,
    );
    expect(leetcodeSchema.safeParse({ profileInput: '' }).success).toBe(false);
    expect(leetcodeSchema.safeParse({ profileInput: '../admin' }).success).toBe(false);
    expect(leetcodeSchema.safeParse({ profileInput: 'a'.repeat(201) }).success).toBe(false);
  });
});

describe('Photo magic-byte validation', () => {
  it('accepts valid JPEG and PNG signatures and rejects spoofed files', async () => {
    const jpegFile = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00])], 'photo.jpg', {
      type: 'image/jpeg',
    });
    const pngFile = new File(
      [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
      'photo.png',
      { type: 'image/png' },
    );
    const spoofedFile = new File([new Uint8Array([0x3c, 0x73, 0x76, 0x67, 0x3e])], 'evil.png', {
      type: 'image/png',
    });

    expect(await validateImageMagicBytes(jpegFile)).toBe(true);
    expect(await validateImageMagicBytes(pngFile)).toBe(true);
    expect(await validateImageMagicBytes(spoofedFile)).toBe(false);
  });
});
