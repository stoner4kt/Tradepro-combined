import { Router } from 'express';
import { asyncHandler, sendError } from '../lib/http.js';
import { requireAuth, type AuthedRequest } from '../middleware/auth.js';
import type { Store } from '../store/Store.js';

export function capturesRoutes(store: Store): Router {
  const router = Router();

  // Private: inspect the latest captures and sent emails.
  const privateRouter = Router({ mergeParams: true });
  privateRouter.use(requireAuth);

  privateRouter.get(
    '/',
    asyncHandler(async (req, res) => {
            const userId = (req as AuthedRequest).user!.id;
      const captures = await store.listEmailCaptures(userId, 50);
      res.json({ captures });
    }),
  );

  privateRouter.get(
    '/emails',
    asyncHandler(async (req, res) => {
            const userId = (req as AuthedRequest).user!.id;
      const emailLogs = await store.listEmailLogs(userId, 50);
      res.json({ emailLogs });
    }),
  );

  router.use('/', privateRouter);

  return router;
}