import { Response } from 'express';
import fs from 'fs';
import path from 'path';
import { ChatSession } from '../models/ChatSession';
import { FaceVerification } from '../models/FaceVerification';
import { Message } from '../models/Message';
import { AuthenticatedRequest } from '../middleware/auth';
import { verifyImageMagicBytes } from '../middleware/upload';
import { env } from '../config/env';

export async function uploadImage(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const file = req.file;
  const cleanup = () => {
    if (file?.path && fs.existsSync(file.path)) {
      fs.unlinkSync(file.path);
    }
  };

  if (!file) {
    res.status(400).json({ error: 'Image file is required.' });
    return;
  }

  const sessionId = req.body?.sessionId;
  if (!sessionId || typeof sessionId !== 'string') {
    cleanup();
    res.status(400).json({ error: 'sessionId is required.' });
    return;
  }

  const auth = req.auth!;
  const session = await ChatSession.findOne({ sessionId });
  if (!session) {
    cleanup();
    res.status(404).json({ error: 'Session not found.' });
    return;
  }

  const isOwner = auth.role === 'owner' && session.ownerId.toString() === auth.userId;
  const isRecipient =
    auth.role === 'recipient' &&
    auth.sessionId === sessionId &&
    session.recipientId?.toString() === auth.userId;

  if (!isOwner && !isRecipient) {
    cleanup();
    res.status(403).json({ error: 'Unauthorized to upload to this session.' });
    return;
  }

  if (session.sessionStatus !== 'active') {
    cleanup();
    res.status(409).json({ error: 'Chat session must be active to share images.' });
    return;
  }

  if (!verifyImageMagicBytes(file.path)) {
    cleanup();
    res.status(400).json({ error: 'Invalid image file signature.' });
    return;
  }

  const imageReference = `/api/upload/file/chat/${file.filename}`;
  res.status(201).json({
    imageReference,
    imageMeta: {
      originalName: file.originalname,
      mimeType: file.mimetype,
      sizeBytes: file.size,
    },
  });
}

export async function getProtectedFile(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const folder = Array.isArray(req.params.folder) ? req.params.folder[0] : req.params.folder;
  const filename = Array.isArray(req.params.filename)
    ? req.params.filename[0]
    : req.params.filename;
  const auth = req.auth!;

  if (folder !== 'chat' && folder !== 'verifications') {
    res.status(400).json({ error: 'Invalid file folder.' });
    return;
  }

  // Prevent path traversal
  const safeName = path.basename(filename);
  if (safeName !== filename || !/^[a-zA-Z0-9_.-]+$/.test(safeName)) {
    res.status(400).json({ error: 'Invalid filename.' });
    return;
  }

  const imageRef = `/api/upload/file/${folder}/${safeName}`;

  if (folder === 'verifications') {
    if (auth.role !== 'owner') {
      res.status(403).json({ error: 'Only the session owner can view verification images.' });
      return;
    }
    const verification = await FaceVerification.findOne({
      secureImageReference: imageRef,
    });
    if (!verification) {
      res.status(404).json({ error: 'Verification image not found.' });
      return;
    }
    const session = await ChatSession.findOne({ sessionId: verification.sessionId });
    if (!session || session.ownerId.toString() !== auth.userId) {
      res.status(403).json({ error: 'Unauthorized.' });
      return;
    }
  } else {
    // Chat image: allow owner or recipient of that session
    const message = await Message.findOne({ imageReference: imageRef });
    if (!message) {
      res.status(404).json({ error: 'Image not found.' });
      return;
    }
    const session = await ChatSession.findOne({ sessionId: message.sessionId });
    if (!session) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    const isOwner = auth.role === 'owner' && session.ownerId.toString() === auth.userId;
    const isRecipient =
      auth.role === 'recipient' &&
      auth.sessionId === session.sessionId &&
      session.recipientId?.toString() === auth.userId;

    if (!isOwner && !isRecipient) {
      res.status(403).json({ error: 'Unauthorized.' });
      return;
    }
  }

  const fullPath = path.join(env.UPLOAD_STORAGE_PATH, folder, safeName);
  if (!fs.existsSync(fullPath)) {
    res.status(404).json({ error: 'File no longer exists on disk.' });
    return;
  }

  res.setHeader('Cache-Control', 'private, no-store');
  res.sendFile(fullPath);
}
