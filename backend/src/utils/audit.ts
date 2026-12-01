import { SessionEvent } from '../models/SessionEvent';
import mongoose from 'mongoose';

export async function logSessionEvent(
  sessionId: string,
  eventType: string,
  actorRole: 'owner' | 'recipient' | 'system' = 'system',
  actorId?: string | mongoose.Types.ObjectId,
  metadata: Record<string, unknown> = {}
): Promise<void> {
  try {
    await SessionEvent.create({
      sessionId,
      eventType,
      actorRole,
      actorId: actorId ? new mongoose.Types.ObjectId(actorId.toString()) : undefined,
      metadata,
    });
  } catch (err) {
    console.error('[Audit] Failed to log session event:', eventType, err);
  }
}
