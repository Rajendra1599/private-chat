import crypto from 'crypto';
import { Response } from 'express';
import { ChatSession } from '../models/ChatSession';
import { FaceVerification } from '../models/FaceVerification';
import { Message } from '../models/Message';
import { SessionEvent } from '../models/SessionEvent';
import { User } from '../models/User';
import { env } from '../config/env';
import {
  AuthenticatedRequest,
  OWNER_COOKIE_NAME,
  getCookieOptions,
  optionalOwner,
} from '../middleware/auth';
import { signAuthToken } from '../utils/crypto';

function constantTimeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function getOwnerStatus(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const ownerAuth = optionalOwner(req);
  res.json({
    authenticated: Boolean(ownerAuth),
    requiresAccessKey: Boolean(env.OWNER_ACCESS_KEY),
    ...(ownerAuth ? { ownerId: ownerAuth.userId } : {}),
  });
}

export async function initOrGetOwner(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  let ownerAuth = optionalOwner(req);
  let ownerToken: string | undefined;

  if (!ownerAuth) {
    if (env.OWNER_ACCESS_KEY) {
      const providedKey = String(req.body?.accessKey || '');
      if (!providedKey || !constantTimeMatch(providedKey, env.OWNER_ACCESS_KEY)) {
        res.status(401).json({ error: 'Invalid Admin Access Key.' });
        return;
      }

      // Single persistent Admin account across all devices
      let adminUser = await User.findOne({ role: 'owner', displayName: 'Admin' });
      if (!adminUser) {
        adminUser = await User.create({
          role: 'owner',
          displayName: 'Admin',
        });
      }
      ownerAuth = {
        userId: adminUser._id.toString(),
        role: 'owner',
      };
    } else {
      const ownerUser = await User.create({
        role: 'owner',
        displayName: 'Chat Owner',
      });
      ownerAuth = {
        userId: ownerUser._id.toString(),
        role: 'owner',
      };
    }

    ownerToken = signAuthToken(ownerAuth, '7d');
    res.cookie(OWNER_COOKIE_NAME, ownerToken, getCookieOptions(7 * 24 * 60 * 60 * 1000));
  }

  res.json({
    ownerId: ownerAuth.userId,
    role: 'owner',
    requiresAccessKey: Boolean(env.OWNER_ACCESS_KEY),
    ...(ownerToken ? { ownerToken } : {}),
  });
}

export async function logoutOwner(
  _req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  res.clearCookie(OWNER_COOKIE_NAME, { path: '/' });
  res.json({ loggedOut: true });
}

export async function getOwnerSessions(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const auth = req.auth!;
  const sessions = await ChatSession.find({ ownerId: auth.userId })
    .sort({ createdAt: -1 })
    .select('-invitationTokenHash')
    .lean();

  const sessionIds = sessions.map((s) => s.sessionId);
  const [verifications, messageCounts] = await Promise.all([
    FaceVerification.find({ sessionId: { $in: sessionIds } }).lean(),
    Message.aggregate([
      { $match: { sessionId: { $in: sessionIds } } },
      { $group: { _id: '$sessionId', count: { $sum: 1 } } },
    ]),
  ]);

  const verificationMap = new Map(verifications.map((v) => [v.sessionId, v]));
  const countMap = new Map(messageCounts.map((m) => [m._id, m.count]));

  const enriched = sessions.map((s) => ({
    ...s,
    messageCount: countMap.get(s.sessionId) || 0,
    verification: verificationMap.get(s.sessionId) || null,
  }));

  res.json({ sessions: enriched });
}

export async function getOwnerSessionDetail(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const { sessionId } = req.params;
  const auth = req.auth!;

  const session = await ChatSession.findOne({ sessionId })
    .select('-invitationTokenHash')
    .lean();

  if (!session) {
    res.status(404).json({ error: 'Session not found.' });
    return;
  }

  if (session.ownerId.toString() !== auth.userId) {
    res.status(403).json({ error: 'Unauthorized access to another owner session.' });
    return;
  }

  const [messages, verifications, events] = await Promise.all([
    Message.find({ sessionId }).sort({ createdAt: 1 }).lean(),
    FaceVerification.find({ sessionId }).sort({ createdAt: -1 }).lean(),
    SessionEvent.find({ sessionId }).sort({ timestamp: 1 }).lean(),
  ]);

  res.json({
    session,
    messages,
    verifications,
    events,
  });
}
