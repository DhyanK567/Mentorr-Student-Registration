import { Router, type Request, type Response } from 'express';
import type { Db } from 'mongodb';
import type { FieldMap } from '../config/fieldMap.js';
import { findVerifiedMentor } from '../services/mentorService.js';

export function createMentorsRouter(deps: {
  db: Db;
  mentorIdPattern: RegExp;
  fieldMap: FieldMap;
}): Router {
  const router = Router();

  router.get('/:id', async (req: Request, res: Response) => {
    const mentor = await findVerifiedMentor(
      deps.db,
      req.params.id,
      deps.mentorIdPattern,
      deps.fieldMap,
    );
    res.status(200).json(mentor);
  });

  return router;
}
