import { Response } from 'express';
import fs from 'fs';
import { z } from 'zod';
import { ChatSession } from '../models/ChatSession';
import { User } from '../models/User';
import { FaceVerification } from '../models/FaceVerification';
import { Message } from '../models/Message';
import { env } from '../config/env';
import {
  generateInvitationToken,
  generateSessionId,
  hashToken,
  signAuthToken,
  verifyAuthToken,
} from '../utils/crypto';
import { logSessionEvent } from '../utils/audit';
import {
  AuthenticatedRequest,
  OWNER_COOKIE_NAME,
  RECIPIENT_COOKIE_NAME,
  getCookieOptions,
  optionalOwner,
} from '../middleware/auth';
import { verifyImageMagicBytes } from '../middleware/upload';
import { getIO } from '../socket/socketRegistry';

const createSessionSchema = z.object({
  title: z.string().trim().min(1).max(80).optional(),
  expiryMinutes: z.number().int().min(5).max(1440).optional(),
  messageDisplayDurationMs: z.number().int().min(1000).max(60000).optional(),
});

export async function createSession(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const parsed = createSessionSchema.parse(req.body || {});
  let ownerAuth = optionalOwner(req);
  let ownerToken: string | undefined;

  if (!ownerAuth) {
    if (env.OWNER_ACCESS_KEY) {
      res.status(401).json({ error: 'Admin authentication required.' });
      return;
    }
    const ownerUser = await User.create({
      role: 'owner',
      displayName: 'Chat Owner',
    });
    ownerAuth = {
      userId: ownerUser._id.toString(),
      role: 'owner',
    };
    ownerToken = signAuthToken(ownerAuth, '7d');
    res.cookie(OWNER_COOKIE_NAME, ownerToken, getCookieOptions(7 * 24 * 60 * 60 * 1000));
  }

  const rawToken = generateInvitationToken();
  const invitationTokenHash = hashToken(rawToken);
  const sessionId = generateSessionId();
  const expiryMinutes = parsed.expiryMinutes ?? env.SESSION_EXPIRY_MINUTES;
  const expiresAt = new Date(Date.now() + expiryMinutes * 60 * 1000);
  const messageDisplayDurationMs =
    parsed.messageDisplayDurationMs ?? env.MESSAGE_DISPLAY_DURATION_MS;

  const session = await ChatSession.create({
    sessionId,
    invitationTokenHash,
    ownerId: ownerAuth.userId,
    title: parsed.title || 'Private Verified Chat',
    verificationStatus: 'pending',
    sessionStatus: 'pending',
    messageDisplayDurationMs,
    expiresAt,
  });

  await logSessionEvent(sessionId, 'session_created', 'owner', ownerAuth.userId, {
    expiresAt,
    messageDisplayDurationMs,
  });

  res.status(201).json({
    session: {
      sessionId: session.sessionId,
      title: session.title,
      verificationStatus: session.verificationStatus,
      sessionStatus: session.sessionStatus,
      messageDisplayDurationMs: session.messageDisplayDurationMs,
      createdAt: session.createdAt,
      expiresAt: session.expiresAt,
    },
    invitationToken: rawToken,
    invitationUrl: `${env.CLIENT_URL}/invite/${rawToken}`,
    ownerId: ownerAuth.userId,
    ...(ownerToken ? { ownerToken } : {}),
  });
}

export async function getSessionByToken(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const { token } = req.params;
  if (!token || typeof token !== 'string' || token.length < 32) {
    res.status(400).json({ error: 'Invalid invitation token format.' });
    return;
  }

  const invitationTokenHash = hashToken(token);
  const session = await ChatSession.findOne({ invitationTokenHash });

  if (!session) {
    res.status(404).json({ error: 'Invitation link is invalid or does not exist.' });
    return;
  }

  if (session.expiresAt < new Date() || session.sessionStatus === 'expired') {
    if (session.sessionStatus !== 'expired') {
      session.sessionStatus = 'expired';
      await session.save();
      await logSessionEvent(session.sessionId, 'session_expired', 'system');
    }
    res.status(410).json({ error: 'This invitation link has expired.', code: 'EXPIRED' });
    return;
  }

  if (session.sessionStatus === 'ended' || session.sessionStatus === 'terminated') {
    res.status(410).json({
      error: 'This private conversation has already ended.',
      code: 'ENDED',
    });
    return;
  }

  // If already joined/verified, only allow the current recipient with their valid token/cookie to resume
  let isCurrentRecipient = false;
  if (session.recipientId || session.verificationStatus === 'verified') {
    const authHeader = req.headers.authorization;
    const rawJwt =
      (authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null) ||
      req.cookies?.[RECIPIENT_COOKIE_NAME];

    if (rawJwt) {
      try {
        const decoded = verifyAuthToken(rawJwt);
        if (
          decoded.role === 'recipient' &&
          decoded.sessionId === session.sessionId &&
          session.recipientId?.toString() === decoded.userId
        ) {
          isCurrentRecipient = true;
        }
      } catch {
        // invalid token
      }
    }

    if (!isCurrentRecipient) {
      res.status(403).json({
        error: 'This single-use invitation link has already been used.',
        code: 'ALREADY_USED',
      });
      return;
    }
  }

  res.json({
    sessionId: session.sessionId,
    title: session.title,
    verificationStatus: session.verificationStatus,
    sessionStatus: session.sessionStatus,
    messageDisplayDurationMs: session.messageDisplayDurationMs,
    expiresAt: session.expiresAt,
    isCurrentRecipient,
  });
}

export async function joinSession(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const { token } = req.body || {};
  if (!token || typeof token !== 'string' || token.length < 32) {
    res.status(400).json({ error: 'Invalid invitation token format.' });
    return;
  }

  const invitationTokenHash = hashToken(token);
  const session = await ChatSession.findOne({ invitationTokenHash });

  if (!session) {
    res.status(404).json({ error: 'Invitation link is invalid or does not exist.' });
    return;
  }

  if (session.expiresAt < new Date() || session.sessionStatus === 'expired') {
    if (session.sessionStatus !== 'expired') {
      session.sessionStatus = 'expired';
      await session.save();
      await logSessionEvent(session.sessionId, 'session_expired', 'system');
    }
    res.status(410).json({ error: 'This invitation link has expired.', code: 'EXPIRED' });
    return;
  }

  if (session.sessionStatus === 'ended' || session.sessionStatus === 'terminated') {
    res.status(410).json({
      error: 'This private conversation has already ended.',
      code: 'ENDED',
    });
    return;
  }

  if (session.recipientId) {
    const authHeader = req.headers.authorization;
    const rawJwt =
      (authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null) ||
      req.cookies?.[RECIPIENT_COOKIE_NAME];

    if (rawJwt) {
      try {
        const decoded = verifyAuthToken(rawJwt);
        if (
          decoded.role === 'recipient' &&
          decoded.sessionId === session.sessionId &&
          session.recipientId.toString() === decoded.userId
        ) {
          res.status(200).json({
            joined: true,
            session: {
              sessionId: session.sessionId,
              title: session.title,
              verificationStatus: session.verificationStatus,
              sessionStatus: session.sessionStatus,
              messageDisplayDurationMs: session.messageDisplayDurationMs,
              expiresAt: session.expiresAt,
            },
            recipientId: session.recipientId.toString(),
          });
          return;
        }
      } catch {
        // invalid token
      }
    }

    res.status(403).json({
      error: 'This single-use invitation link has already been used.',
      code: 'ALREADY_USED',
    });
    return;
  }

  const recipient = await User.create({
    role: 'recipient',
    displayName: 'Recipient',
  });

  session.recipientId = recipient._id;
  session.sessionStatus = 'active';
  await session.save();

  await logSessionEvent(session.sessionId, 'chat_started', 'recipient', recipient._id);

  const recipientToken = signAuthToken(
    {
      userId: recipient._id.toString(),
      role: 'recipient',
      sessionId: session.sessionId,
    },
    '24h'
  );

  res.cookie(RECIPIENT_COOKIE_NAME, recipientToken, getCookieOptions(24 * 60 * 60 * 1000));

  const io = getIO();
  if (io) {
    const payload = {
      sessionId: session.sessionId,
      sessionStatus: session.sessionStatus,
      startedBy: 'recipient',
    };
    io.to(`session:${session.sessionId}`).emit('start-chat', payload);
    io.to(`owner:${session.ownerId.toString()}`).emit('start-chat', payload);
  }

  res.status(200).json({
    joined: true,
    session: {
      sessionId: session.sessionId,
      title: session.title,
      verificationStatus: session.verificationStatus,
      sessionStatus: session.sessionStatus,
      messageDisplayDurationMs: session.messageDisplayDurationMs,
      expiresAt: session.expiresAt,
    },
    recipientId: recipient._id.toString(),
    recipientToken,
  });
}

export async function verifyRecipient(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const uploadedFile = req.file;
  const cleanupFile = () => {
    if (uploadedFile?.path && fs.existsSync(uploadedFile.path)) {
      fs.unlinkSync(uploadedFile.path);
    }
  };

  try {
    const { token, consentAccepted, livenessChecked, faceCountDetected } = req.body;

    if (!token || typeof token !== 'string') {
      cleanupFile();
      res.status(400).json({ error: 'Invitation token is required.' });
      return;
    }

    if (consentAccepted !== 'true' && consentAccepted !== true) {
      cleanupFile();
      res.status(400).json({
        error: 'Explicit consent is required before capturing and storing a verification image.',
      });
      return;
    }

    if (!uploadedFile) {
      res.status(400).json({ error: 'Verification face image is required.' });
      return;
    }

    if (!verifyImageMagicBytes(uploadedFile.path)) {
      cleanupFile();
      res.status(400).json({ error: 'Invalid image file signature.' });
      return;
    }

    const faceCount = parseInt(String(faceCountDetected ?? '1'), 10);
    if (faceCount !== 1) {
      cleanupFile();
      res.status(400).json({
        error:
          faceCount === 0
            ? 'No face detected. Please position your face clearly in the frame.'
            : 'Multiple faces detected. Only the invited recipient may be in the frame.',
      });
      return;
    }

    const invitationTokenHash = hashToken(token);
    const session = await ChatSession.findOne({ invitationTokenHash });

    if (!session) {
      cleanupFile();
      res.status(404).json({ error: 'Invalid invitation link.' });
      return;
    }

    if (session.expiresAt < new Date() || session.sessionStatus === 'expired') {
      cleanupFile();
      res.status(410).json({ error: 'Invitation link has expired.' });
      return;
    }

    if (session.sessionStatus === 'ended' || session.sessionStatus === 'terminated') {
      cleanupFile();
      res.status(410).json({ error: 'Session has already ended.' });
      return;
    }

    if (session.verificationStatus === 'verified') {
      cleanupFile();
      res.status(409).json({ error: 'Session has already been verified.' });
      return;
    }

    const recipient = await User.create({
      role: 'recipient',
      displayName: 'Verified Recipient',
    });

    const secureImageReference = `/api/upload/file/verifications/${uploadedFile.filename}`;
    const retentionExpiry = new Date(
      Date.now() + env.FACE_VERIFICATION_RETENTION_DAYS * 24 * 60 * 60 * 1000
    );

    const verification = await FaceVerification.create({
      sessionId: session.sessionId,
      recipientId: recipient._id,
      secureImageReference,
      mimeType: uploadedFile.mimetype,
      fileSizeBytes: uploadedFile.size,
      consentTimestamp: new Date(),
      verificationStatus: 'verified',
      livenessChecked: livenessChecked === 'true' || livenessChecked === true,
      faceCountDetected: faceCount,
      retentionExpiry,
    });

    session.recipientId = recipient._id;
    session.verificationStatus = 'verified';
    session.sessionStatus = 'verified';
    await session.save();

    await logSessionEvent(session.sessionId, 'recipient_verified', 'recipient', recipient._id, {
      verificationId: verification._id,
      livenessChecked: verification.livenessChecked,
    });

    const recipientToken = signAuthToken(
      {
        userId: recipient._id.toString(),
        role: 'recipient',
        sessionId: session.sessionId,
      },
      '24h'
    );

    res.cookie(RECIPIENT_COOKIE_NAME, recipientToken, getCookieOptions(24 * 60 * 60 * 1000));

    const io = getIO();
    if (io) {
      io.to(`session:${session.sessionId}`).emit('session-verified', {
        sessionId: session.sessionId,
        verificationStatus: 'verified',
        sessionStatus: 'verified',
        recipientId: recipient._id.toString(),
      });
      io.to(`owner:${session.ownerId.toString()}`).emit('session-verified', {
        sessionId: session.sessionId,
        verificationStatus: 'verified',
        sessionStatus: 'verified',
        recipientId: recipient._id.toString(),
      });
    }

    res.status(200).json({
      verified: true,
      sessionId: session.sessionId,
      recipientId: recipient._id.toString(),
      recipientToken,
      verificationStatus: session.verificationStatus,
      sessionStatus: session.sessionStatus,
      retentionExpiry,
    });
  } catch (err) {
    cleanupFile();
    throw err;
  }
}

const sessionIdBodySchema = z.object({
  sessionId: z.string().min(1),
  reason: z.string().max(120).optional(),
});

export async function startChat(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const { sessionId } = sessionIdBodySchema.parse(req.body);
  const auth = req.auth!;

  const session = await ChatSession.findOne({ sessionId });
  if (!session) {
    res.status(404).json({ error: 'Session not found.' });
    return;
  }

  const isOwner = auth.role === 'owner' && session.ownerId.toString() === auth.userId;

  if (!isOwner) {
    res.status(403).json({
      error: 'Only the chat owner can start the chat after reviewing your verification.',
    });
    return;
  }

  if (session.expiresAt < new Date()) {
    session.sessionStatus = 'expired';
    await session.save();
    res.status(410).json({ error: 'Session has expired.' });
    return;
  }

  if (session.sessionStatus === 'ended' || session.sessionStatus === 'terminated') {
    res.status(410).json({ error: 'Session has already ended.' });
    return;
  }

  if (session.verificationStatus !== 'verified') {
    res.status(403).json({
      error: 'Recipient must complete face verification before starting the chat.',
    });
    return;
  }

  if (session.sessionStatus !== 'active') {
    session.sessionStatus = 'active';
    await session.save();
    await logSessionEvent(sessionId, 'chat_started', auth.role, auth.userId);
  }

  const io = getIO();
  if (io) {
    const payload = {
      sessionId: session.sessionId,
      sessionStatus: session.sessionStatus,
      startedBy: auth.role,
    };
    io.to(`session:${session.sessionId}`).emit('start-chat', payload);
    io.to(`owner:${session.ownerId.toString()}`).emit('start-chat', payload);
  }

  res.json({
    session: {
      sessionId: session.sessionId,
      title: session.title,
      verificationStatus: session.verificationStatus,
      sessionStatus: session.sessionStatus,
      messageDisplayDurationMs: session.messageDisplayDurationMs,
      expiresAt: session.expiresAt,
    },
  });
}

export async function endChat(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const { sessionId, reason } = sessionIdBodySchema.parse(req.body);
  const auth = req.auth!;

  const session = await ChatSession.findOne({ sessionId });
  if (!session) {
    res.status(404).json({ error: 'Session not found.' });
    return;
  }

  const isOwner = auth.role === 'owner' && session.ownerId.toString() === auth.userId;
  const isRecipient =
    auth.role === 'recipient' &&
    auth.sessionId === sessionId &&
    session.recipientId?.toString() === auth.userId;

  if (!isOwner && !isRecipient) {
    res.status(403).json({ error: 'Unauthorized to end this session.' });
    return;
  }

  if (session.sessionStatus !== 'ended' && session.sessionStatus !== 'terminated') {
    const terminationReason =
      reason || (isOwner ? 'ended_by_owner' : 'left_by_recipient');
    session.sessionStatus =
      terminationReason === 'multiple_faces_detected' ||
      terminationReason === 'identity_mismatch'
        ? 'terminated'
        : 'ended';
    session.endedAt = new Date();
    session.terminationReason = terminationReason;
    await session.save();

    if (
      terminationReason === 'multiple_faces_detected' ||
      terminationReason === 'identity_mismatch'
    ) {
      await Message.deleteMany({ sessionId: session.sessionId });
    }

    await logSessionEvent(sessionId, 'session_ended', auth.role, auth.userId, {
      reason: terminationReason,
    });

    const io = getIO();
    if (io) {
      const payload = {
        sessionId: session.sessionId,
        sessionStatus: session.sessionStatus,
        reason: terminationReason,
        endedAt: session.endedAt,
      };
      io.to(`session:${session.sessionId}`).emit('session-ended', payload);
      io.to(`owner:${session.ownerId.toString()}`).emit('session-ended', payload);
    }
  }

  res.json({
    ended: true,
    sessionId: session.sessionId,
    sessionStatus: session.sessionStatus,
    endedAt: session.endedAt,
  });
}
