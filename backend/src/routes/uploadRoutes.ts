import { Router } from 'express';
import { uploadImage, getProtectedFile } from '../controllers/uploadController';
import { requireParticipant } from '../middleware/auth';
import { uploadChatImage } from '../middleware/upload';

const router = Router();

router.post(
  '/image',
  requireParticipant,
  uploadChatImage.single('image'),
  uploadImage
);
router.get('/file/:folder/:filename', requireParticipant, getProtectedFile);

export default router;
