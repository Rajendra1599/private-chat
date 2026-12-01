import { Router } from 'express';
import { sendMessage, getMessageHistory } from '../controllers/messageController';
import { requireOwner, requireParticipant } from '../middleware/auth';

const router = Router();

router.post('/send', requireParticipant, sendMessage);
router.get('/history/:sessionId', requireOwner, getMessageHistory);

export default router;
