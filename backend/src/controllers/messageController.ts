import { Response } from 'express';
import { z } from 'zod';
import { ChatSession } from '../models/ChatSession';
import { Message } from '../models/Message';
import { AuthenticatedRequest } from '../middleware/auth';
import { logSessionEvent } from '../utils/audit';
import { getIO } from '../socket/socketRegistry';

const sendMessageSchema = z.object({
  sessionId: z.string().min(1),
  messageType: z.enum(['text', 'image']).default('text'),
  text: z.string().trim().max(4000).optional(),
  imageReference: z.string().optional(),
  imageMeta: z
    .object({
      originalName: z.string(),
      mimeType: z.string(),
      sizeBytes: z.number(),
    })
    .optional(),
  clientMessageId: z.string().max(100).optional(),
});

export async function sendMessage(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const data = sendMessageSchema.parse(req.body);
  const auth = req.auth!;

  const session = await ChatSession.findOne({ sessionId: data.sessionId });
  if (!session) {
    res.status(404).json({ error: 'Session not found.' });
    return;
  }

  const isOwner = auth.role === 'owner' && session.ownerId.toString() === auth.userId;
  const isRecipient =
    auth.role === 'recipient' &&
    auth.sessionId === data.sessionId &&
    session.recipientId?.toString() === auth.userId;

  if (!isOwner && !isRecipient) {
    res.status(403).json({ error: 'Unauthorized to send messages in this session.' });
    return;
  }

  if (session.sessionStatus !== 'active') {
    res.status(409).json({
      error: `Cannot send messages while session is ${session.sessionStatus}.`,
    });
    return;
  }

  if (data.messageType === 'text' && (!data.text || data.text.length === 0)) {
    res.status(400).json({ error: 'Message text cannot be empty.' });
    return;
  }

  if (data.messageType === 'image' && !data.imageReference) {
    res.status(400).json({ error: 'Image reference is required for image messages.' });
    return;
  }

  // Duplicate prevention
  if (data.clientMessageId) {
    const existing = await Message.findOne({
      sessionId: data.sessionId,
      clientMessageId: data.clientMessageId,
    });
    if (existing) {
      res.status(200).json({ message: existing });
      return;
    }
  }

  const createdAt = new Date();
  const expiresAt = new Date(
    createdAt.getTime() + session.messageDisplayDurationMs
  );

  const message = await Message.create({
    sessionId: data.sessionId,
    senderId: auth.userId,
    senderRole: auth.role,
    messageType: data.messageType,
    text: data.text,
    imageReference: data.imageReference,
    imageMeta: data.imageMeta,
    clientMessageId: data.clientMessageId,
    createdAt,
    expiresAt,
    deliveryStatus: 'sent',
  });

  await logSessionEvent(data.sessionId, 'message_sent', auth.role, auth.userId, {
    messageId: message._id,
    messageType: data.messageType,
  });

  const io = getIO();
  if (io) {
    const eventName = data.messageType === 'image' ? 'image-received' : 'receive-message';
    io.to(`session:${data.sessionId}`).emit(eventName, {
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
    });
  }

  res.status(201).json({ message });
}

export async function getMessageHistory(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const { sessionId } = req.params;
  const auth = req.auth!;

  if (auth.role !== 'owner') {
    res.status(403).json({
      error: 'Only the authorized session owner can access stored message history.',
    });
    return;
  }

  const session = await ChatSession.findOne({ sessionId });
  if (!session) {
    res.status(404).json({ error: 'Session not found.' });
    return;
  }

  if (session.ownerId.toString() !== auth.userId) {
    res.status(403).json({ error: 'Unauthorized access to another owner session.' });
    return;
  }

  const messages = await Message.find({ sessionId }).sort({ createdAt: 1 }).lean();
  res.json({ sessionId, messages });
}
