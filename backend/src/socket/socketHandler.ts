import { Server as SocketIOServer, Socket } from 'socket.io';
import { verifyAuthToken, AuthTokenPayload } from '../utils/crypto';
import { ChatSession } from '../models/ChatSession';
import { Message } from '../models/Message';
import { logSessionEvent } from '../utils/audit';
import { OWNER_COOKIE_NAME, RECIPIENT_COOKIE_NAME } from '../middleware/auth';
import { setIO } from './socketRegistry';

interface AuthenticatedSocket extends Socket {
  auth?: AuthTokenPayload;
  joinedSessions?: Set<string>;
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const key = part.slice(0, idx).trim();
      const val = decodeURIComponent(part.slice(idx + 1).trim());
      result[key] = val;
    }
  }
  return result;
}

async function authorizeSessionParticipant(
  auth: AuthTokenPayload,
  sessionId: string
) {
  const session = await ChatSession.findOne({ sessionId });
  if (!session) return { authorized: false as const, reason: 'Session not found' };

  const isOwner = auth.role === 'owner' && session.ownerId.toString() === auth.userId;
  const isRecipient =
    auth.role === 'recipient' &&
    auth.sessionId === sessionId &&
    session.recipientId?.toString() === auth.userId;

  if (!isOwner && !isRecipient) {
    return { authorized: false as const, reason: 'Unauthorized for this session' };
  }
  return { authorized: true as const, session, isOwner, isRecipient };
}

export function initializeSocketIO(io: SocketIOServer): void {
  setIO(io);

  io.use((socket: AuthenticatedSocket, next) => {
    try {
      const authToken = socket.handshake.auth?.token as string | undefined;
      const roleHint = socket.handshake.auth?.role as string | undefined;
      const cookies = parseCookies(socket.handshake.headers.cookie);

      let token = authToken;
      if (!token) {
        if (roleHint === 'recipient' && cookies[RECIPIENT_COOKIE_NAME]) {
          token = cookies[RECIPIENT_COOKIE_NAME];
        } else if (roleHint === 'owner' && cookies[OWNER_COOKIE_NAME]) {
          token = cookies[OWNER_COOKIE_NAME];
        } else {
          token = cookies[RECIPIENT_COOKIE_NAME] || cookies[OWNER_COOKIE_NAME];
        }
      }

      if (!token) {
        return next(new Error('Authentication required for WebSocket connection'));
      }

      const payload = verifyAuthToken(token);
      socket.auth = payload;
      socket.joinedSessions = new Set<string>();
      next();
    } catch {
      next(new Error('Invalid or expired WebSocket token'));
    }
  });

  io.on('connection', (socket: AuthenticatedSocket) => {
    const auth = socket.auth!;
    if (auth.role === 'owner') {
      socket.join(`owner:${auth.userId}`);
    }

    socket.on(
      'join-session',
      async (
        payload: { sessionId: string },
        ack?: (res: {
          ok: boolean;
          error?: string;
          sessionStatus?: string;
          peerOnline?: boolean;
        }) => void
      ) => {
        try {
          if (!payload?.sessionId) {
            ack?.({ ok: false, error: 'sessionId is required' });
            return;
          }
          const check = await authorizeSessionParticipant(auth, payload.sessionId);
          if (!check.authorized) {
            ack?.({ ok: false, error: check.reason });
            return;
          }

          const { session } = check;
          if (
            session.sessionStatus === 'ended' ||
            session.sessionStatus === 'terminated' ||
            session.sessionStatus === 'expired'
          ) {
            ack?.({ ok: false, error: `Session is ${session.sessionStatus}` });
            return;
          }

          const room = `session:${session.sessionId}`;
          socket.join(room);
          socket.joinedSessions?.add(session.sessionId);

          socket.to(room).emit('participant-online', {
            sessionId: session.sessionId,
            role: auth.role,
            userId: auth.userId,
          });

          const roomSize = io.sockets.adapter.rooms.get(room)?.size || 1;
          ack?.({
            ok: true,
            sessionStatus: session.sessionStatus,
            peerOnline: roomSize > 1,
          });
        } catch (err) {
          console.error('[Socket] join-session error:', err);
          ack?.({ ok: false, error: 'Failed to join session' });
        }
      }
    );

    socket.on(
      'start-chat',
      async (
        payload: { sessionId: string },
        ack?: (res: { ok: boolean; error?: string }) => void
      ) => {
        try {
          const check = await authorizeSessionParticipant(auth, payload.sessionId);
          if (!check.authorized) {
            ack?.({ ok: false, error: check.reason });
            return;
          }
          if (!check.isOwner) {
            ack?.({ ok: false, error: 'Only the owner can start the chat' });
            return;
          }
          const { session } = check;
          if (session.verificationStatus !== 'verified') {
            ack?.({ ok: false, error: 'Recipient not verified yet' });
            return;
          }
          if (session.sessionStatus !== 'active') {
            session.sessionStatus = 'active';
            await session.save();
            await logSessionEvent(session.sessionId, 'chat_started', auth.role, auth.userId);
          }
          const data = {
            sessionId: session.sessionId,
            sessionStatus: session.sessionStatus,
            startedBy: auth.role,
          };
          io.to(`session:${session.sessionId}`).emit('start-chat', data);
          io.to(`owner:${session.ownerId.toString()}`).emit('start-chat', data);
          ack?.({ ok: true });
        } catch (err) {
          console.error('[Socket] start-chat error:', err);
          ack?.({ ok: false, error: 'Failed to start chat' });
        }
      }
    );

    socket.on(
      'send-message',
      async (
        payload: {
          sessionId: string;
          text: string;
          clientMessageId?: string;
        },
        ack?: (res: { ok: boolean; message?: unknown; error?: string }) => void
      ) => {
        try {
          if (!payload?.sessionId || !payload?.text?.trim()) {
            ack?.({ ok: false, error: 'Message text is required' });
            return;
          }
          const check = await authorizeSessionParticipant(auth, payload.sessionId);
          if (!check.authorized) {
            ack?.({ ok: false, error: check.reason });
            return;
          }
          const { session } = check;
          if (session.sessionStatus !== 'active') {
            ack?.({ ok: false, error: `Session is ${session.sessionStatus}` });
            return;
          }
          if (session.expiresAt < new Date()) {
            session.sessionStatus = 'expired';
            await session.save();
            io.to(`session:${session.sessionId}`).emit('session-ended', {
              sessionId: session.sessionId,
              sessionStatus: 'expired',
              reason: 'session_expired',
            });
            ack?.({ ok: false, error: 'Session expired' });
            return;
          }

          if (payload.clientMessageId) {
            const existing = await Message.findOne({
              sessionId: session.sessionId,
              clientMessageId: payload.clientMessageId,
            });
            if (existing) {
              ack?.({ ok: true, message: existing });
              return;
            }
          }

          const createdAt = new Date();
          const expiresAt = new Date(
            createdAt.getTime() + session.messageDisplayDurationMs
          );

          const message = await Message.create({
            sessionId: session.sessionId,
            senderId: auth.userId,
            senderRole: auth.role,
            messageType: 'text',
            text: payload.text.trim().slice(0, 4000),
            clientMessageId: payload.clientMessageId,
            createdAt,
            expiresAt,
            deliveryStatus: 'sent',
          });

          const wireMessage = {
            _id: message._id.toString(),
            sessionId: message.sessionId,
            senderId: message.senderId.toString(),
            senderRole: message.senderRole,
            messageType: message.messageType,
            text: message.text,
            clientMessageId: message.clientMessageId,
            createdAt: message.createdAt,
            expiresAt: message.expiresAt,
            deliveryStatus: message.deliveryStatus,
          };

          io.to(`session:${session.sessionId}`).emit('receive-message', wireMessage);
          ack?.({ ok: true, message: wireMessage });
        } catch (err) {
          console.error('[Socket] send-message error:', err);
          ack?.({ ok: false, error: 'Failed to send message' });
        }
      }
    );

    socket.on(
      'send-image',
      async (
        payload: {
          sessionId: string;
          imageReference: string;
          imageMeta?: { originalName: string; mimeType: string; sizeBytes: number };
          text?: string;
          clientMessageId?: string;
        },
        ack?: (res: { ok: boolean; message?: unknown; error?: string }) => void
      ) => {
        try {
          if (!payload?.sessionId || !payload?.imageReference) {
            ack?.({ ok: false, error: 'imageReference is required' });
            return;
          }
          const check = await authorizeSessionParticipant(auth, payload.sessionId);
          if (!check.authorized) {
            ack?.({ ok: false, error: check.reason });
            return;
          }
          const { session } = check;
          if (session.sessionStatus !== 'active') {
            ack?.({ ok: false, error: `Session is ${session.sessionStatus}` });
            return;
          }

          if (payload.clientMessageId) {
            const existing = await Message.findOne({
              sessionId: session.sessionId,
              clientMessageId: payload.clientMessageId,
            });
            if (existing) {
              ack?.({ ok: true, message: existing });
              return;
            }
          }

          const createdAt = new Date();
          const expiresAt = new Date(
            createdAt.getTime() + session.messageDisplayDurationMs
          );

          const message = await Message.create({
            sessionId: session.sessionId,
            senderId: auth.userId,
            senderRole: auth.role,
            messageType: 'image',
            text: payload.text?.trim().slice(0, 500),
            imageReference: payload.imageReference,
            imageMeta: payload.imageMeta,
            clientMessageId: payload.clientMessageId,
            createdAt,
            expiresAt,
            deliveryStatus: 'sent',
          });

          const wireMessage = {
            _id: message._id.toString(),
            sessionId: message.sessionId,
            senderId: message.senderId.toString(),
            senderRole: message.senderRole,
            messageType: message.messageType,
            text: message.text,
            imageReference: message.imageReference,
            imageMeta: message.imageMeta,
            clientMessageId: message.clientMessageId,
            createdAt: message.createdAt,
            expiresAt: message.expiresAt,
            deliveryStatus: message.deliveryStatus,
          };

          io.to(`session:${session.sessionId}`).emit('image-received', wireMessage);
          ack?.({ ok: true, message: wireMessage });
        } catch (err) {
          console.error('[Socket] send-image error:', err);
          ack?.({ ok: false, error: 'Failed to send image' });
        }
      }
    );

    socket.on('typing', async (payload: { sessionId: string }) => {
      if (!payload?.sessionId) return;
      if (!socket.joinedSessions?.has(payload.sessionId)) return;
      socket.to(`session:${payload.sessionId}`).emit('typing', {
        sessionId: payload.sessionId,
        role: auth.role,
      });
    });

    socket.on('stop-typing', async (payload: { sessionId: string }) => {
      if (!payload?.sessionId) return;
      if (!socket.joinedSessions?.has(payload.sessionId)) return;
      socket.to(`session:${payload.sessionId}`).emit('stop-typing', {
        sessionId: payload.sessionId,
        role: auth.role,
      });
    });

    // WebRTC signaling relay (for consent-based live camera stream to Owner)
    socket.on(
      'webrtc-offer',
      (payload: { sessionId: string; sdp: unknown }) => {
        if (!payload?.sessionId || !socket.joinedSessions?.has(payload.sessionId)) return;
        socket.to(`session:${payload.sessionId}`).emit('webrtc-offer', {
          sessionId: payload.sessionId,
          sdp: payload.sdp,
        });
      }
    );

    socket.on(
      'webrtc-answer',
      (payload: { sessionId: string; sdp: unknown }) => {
        if (!payload?.sessionId || !socket.joinedSessions?.has(payload.sessionId)) return;
        socket.to(`session:${payload.sessionId}`).emit('webrtc-answer', {
          sessionId: payload.sessionId,
          sdp: payload.sdp,
        });
      }
    );

    socket.on(
      'webrtc-ice-candidate',
      (payload: { sessionId: string; candidate: unknown }) => {
        if (!payload?.sessionId || !socket.joinedSessions?.has(payload.sessionId)) return;
        socket.to(`session:${payload.sessionId}`).emit('webrtc-ice-candidate', {
          sessionId: payload.sessionId,
          candidate: payload.candidate,
        });
      }
    );

    socket.on(
      'message-delivered',
      async (payload: { sessionId: string; messageId: string }) => {
        try {
          if (!payload?.sessionId || !payload?.messageId) return;
          if (!socket.joinedSessions?.has(payload.sessionId)) return;

          const updated = await Message.findOneAndUpdate(
            { _id: payload.messageId, sessionId: payload.sessionId },
            { deliveryStatus: 'delivered' },
            { new: true }
          );
          if (updated) {
            io.to(`session:${payload.sessionId}`).emit('message-delivered', {
              sessionId: payload.sessionId,
              messageId: payload.messageId,
              deliveryStatus: 'delivered',
            });
          }
        } catch {
          // ignore
        }
      }
    );

    socket.on(
      'security-warning',
      async (payload: {
        sessionId: string;
        type: 'multiple_faces' | 'no_face' | 'camera_revoked' | 'identity_mismatch';
        faceCount?: number;
        message?: string;
      }) => {
        try {
          if (!payload?.sessionId) return;
          const check = await authorizeSessionParticipant(auth, payload.sessionId);
          if (!check.authorized) return;

          await logSessionEvent(
            payload.sessionId,
            `security_warning_${payload.type}`,
            auth.role,
            auth.userId,
            { faceCount: payload.faceCount }
          );

          io.to(`session:${payload.sessionId}`).emit('security-warning', {
            sessionId: payload.sessionId,
            type: payload.type,
            faceCount: payload.faceCount,
            message:
              payload.message ||
              'Security alert: Unexpected face count detected on recipient camera.',
            timestamp: new Date(),
          });
        } catch (err) {
          console.error('[Socket] security-warning error:', err);
        }
      }
    );

    socket.on(
      'terminate-session',
      async (payload: { sessionId: string; reason?: string }) => {
        try {
          if (!payload?.sessionId) return;
          const check = await authorizeSessionParticipant(auth, payload.sessionId);
          if (!check.authorized) return;

          const { session } = check;
          if (session.sessionStatus !== 'ended' && session.sessionStatus !== 'terminated') {
            const reason =
              payload.reason ||
              (auth.role === 'owner' ? 'ended_by_owner' : 'left_by_recipient');
            session.sessionStatus =
              reason === 'multiple_faces_detected' || reason === 'identity_mismatch'
                ? 'terminated'
                : 'ended';
            session.endedAt = new Date();
            session.terminationReason = reason;
            await session.save();

            if (reason === 'multiple_faces_detected' || reason === 'identity_mismatch') {
              await Message.deleteMany({ sessionId: session.sessionId });
            }

            await logSessionEvent(session.sessionId, 'session_ended', auth.role, auth.userId, {
              reason,
            });

            const endPayload = {
              sessionId: session.sessionId,
              sessionStatus: session.sessionStatus,
              reason,
              endedAt: session.endedAt,
            };
            io.to(`session:${session.sessionId}`).emit('session-ended', endPayload);
            io.to(`owner:${session.ownerId.toString()}`).emit('session-ended', endPayload);
          }
        } catch (err) {
          console.error('[Socket] terminate-session error:', err);
        }
      }
    );

    socket.on('disconnect', () => {
      if (socket.joinedSessions) {
        for (const sessionId of socket.joinedSessions) {
          socket.to(`session:${sessionId}`).emit('participant-disconnected', {
            sessionId,
            role: auth.role,
            userId: auth.userId,
          });
        }
      }
    });
  });
}
