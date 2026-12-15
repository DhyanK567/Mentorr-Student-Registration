import { Router, type Request, type Response } from 'express';
import type { LeetCodeService } from '../services/leetcodeService.js';

export function createLeetCodeRouter(leetcodeService: LeetCodeService): Router {
  const router = Router();

  router.get('/:username', async (req: Request, res: Response) => {
    const profile = await leetcodeService.getProfile(req.params.username);
    res.status(200).json(profile);
  });

  return router;
}
