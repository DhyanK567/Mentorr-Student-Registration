import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import multer from 'multer';
import type { Db } from 'mongodb';
import {
  assertFieldMappingConfirmed,
  type FieldMap,
} from '../config/fieldMap.js';
import { getMenteesCollection } from '../db/mongo.js';
import type { LeetCodeService } from '../services/leetcodeService.js';
import { findVerifiedMentor } from '../services/mentorService.js';
import { MAX_PHOTO_BYTES, processUploadedPhoto } from '../services/photoService.js';
import type { StorageAdapter } from '../storage/storageAdapter.js';
import { AppError } from '../utils/errors.js';
import { registerBodySchema } from '../validation/registerSchema.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_PHOTO_BYTES,
    files: 1,
    fields: 20,
    fieldSize: 4096,
  },
});

function isDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === 11000
  );
}

function isUnauthorizedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? (err as { code?: unknown }).code
      : undefined;
  return code === 13 || /not authorized|not allowed to do action/i.test(msg);
}

export function createRegisterRouter(deps: {
  db: Db;
  mentorIdPattern: RegExp;
  fieldMap: FieldMap;
  leetcodeService: LeetCodeService;
  storage: StorageAdapter;
}): Router {
  const router = Router();

  router.post(
    '/register',
    upload.single('photo'),
    async (req: Request, res: Response) => {
      assertFieldMappingConfirmed(deps.fieldMap);

      const parsed = registerBodySchema.safeParse(req.body);
      if (!parsed.success) {
        const fields: Record<string, string> = {};
        for (const issue of parsed.error.issues) {
          const key = issue.path[0] ? String(issue.path[0]) : 'form';
          if (!fields[key]) {
            fields[key] = issue.message;
          }
        }
        if (!req.file) {
          fields.photo = 'Profile photo is required.';
        }
        throw new AppError(
          'VALIDATION_ERROR',
          400,
          'Please check the highlighted fields and try again.',
          fields,
        );
      }

      if (!req.file) {
        throw new AppError('VALIDATION_ERROR', 400, 'Profile photo is required.', {
          photo: 'Profile photo is required.',
        });
      }

      const data = parsed.data;

      // Never trust mentorId from client: re-verify in users collection
      const mentor = await findVerifiedMentor(
        deps.db,
        data.mentorId,
        deps.mentorIdPattern,
        deps.fieldMap,
      );

      // Use the shared mentor.mentees collection
      const menteesCol = getMenteesCollection(deps.db, deps.fieldMap);

      // Validate & re-encode photo (strips EXIF, enforces JPEG/PNG magic bytes & 1024x1024 max)
      const processedPhoto = await processUploadedPhoto(req.file.buffer);

      // Server-side LeetCode fetch (authoritative; ignores any client-submitted stats)
      const leetcodeStats = await deps.leetcodeService.getProfile(data.leetcodeUsername);

      const m = deps.fieldMap.mentees;

      // Global case-insensitive duplicate USN check across shared mentor.mentees
      const existing = await menteesCol.findOne(
        { [m.usn]: data.usn },
        { collation: { locale: 'en', strength: 2 }, projection: { _id: 1 } },
      );
      if (existing) {
        throw new AppError(
          'DUPLICATE_USN',
          409,
          'This USN is already registered.',
          { usn: 'This USN is already registered.' },
        );
      }

      const photoRef = await deps.storage.save(
        processedPhoto.buffer,
        processedPhoto.filename,
        processedPhoto.contentType,
      );

      const now = new Date();
      const menteeId = `MNT-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      const reference = `MR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      const mappedDepartment = deps.fieldMap.departmentMap[data.department] ?? data.department;

      const doc: Record<string, unknown> = {
        [m.menteeId]: menteeId,
        [m.fullName]: data.fullName,
        [m.usn]: data.usn,
        [m.email]: data.email,
        [m.phone]: data.phone,
        [m.profilePhoto]: photoRef,
        [m.address]: data.address,
        [m.department]: mappedDepartment,
        [m.currentYear]: data.currentYear,
        [m.currentSemester]: data.currentSemester,
        [m.backlogs]: data.backlogs,
        [m.leetcodeUsername]: leetcodeStats.username,
        [m.leetcodeStats]: {
          total: leetcodeStats.total,
          easy: leetcodeStats.easy,
          medium: leetcodeStats.medium,
          hard: leetcodeStats.hard,
          last_synced: new Date(leetcodeStats.lastSynced),
        },
        [m.mentorId]: mentor.id,
        [m.status]: m.registeredStatusValue,
        [m.consent]: true,
        [m.consentAt]: now,
        [m.clientConsentAt]: data.consentAt,
        [m.createdAt]: now,
        [m.updatedAt]: now,
        [m.registrationSource]: m.registrationSourceValue,
        [m.reference]: reference,
      };

      try {
        await menteesCol.insertOne(doc);
      } catch (err) {
        await deps.storage.delete(photoRef);
        if (isDuplicateKeyError(err)) {
          throw new AppError(
            'DUPLICATE_USN',
            409,
            'This USN is already registered.',
            { usn: 'This USN is already registered.' },
          );
        }
        if (isUnauthorizedError(err)) {
          req.log?.error('insert not authorized on mentees collection');
          throw new AppError(
            'SERVER_ERROR',
            500,
            'Something went wrong on our side. Please try again.',
          );
        }
        throw err;
      }

      res.status(201).json({
        menteeId,
        reference,
        createdAt: now.toISOString(),
      });
    },
  );

  return router;
}
