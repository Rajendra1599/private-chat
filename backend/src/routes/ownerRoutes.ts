import { Router } from 'express';
import {
  getOwnerStatus,
  initOrGetOwner,
  logoutOwner,
  getOwnerSessions,
  getOwnerSessionDetail,
} from '../controllers/ownerController';
import { requireOwner } from '../middleware/auth';
import { verifyLimiter } from '../middleware/rateLimit';

const router = Router();

router.get('/status', getOwnerStatus);
router.post('/init', verifyLimiter, initOrGetOwner);
router.post('/logout', logoutOwner);
router.get('/sessions', requireOwner, getOwnerSessions);
router.get('/session/:sessionId', requireOwner, getOwnerSessionDetail);

export default router;
