import { Router } from 'express';
import {
  createSession,
  getSessionByToken,
  joinSession,
  verifyRecipient,
  startChat,
  endChat,
} from '../controllers/sessionController';
import { requireParticipant } from '../middleware/auth';
import { sessionCreateLimiter, verifyLimiter } from '../middleware/rateLimit';
import { uploadVerificationImage } from '../middleware/upload';

const router = Router();

router.post('/create', sessionCreateLimiter, createSession);
router.get('/:token', verifyLimiter, getSessionByToken);
router.post('/join', verifyLimiter, joinSession);
router.post(
  '/verify',
  verifyLimiter,
  uploadVerificationImage.single('image'),
  verifyRecipient
);
router.post('/start', requireParticipant, startChat);
router.post('/end', requireParticipant, endChat);

export default router;
