import mongoose, { Document, Schema } from 'mongoose';

export interface ISessionEvent extends Document {
  sessionId: string;
  eventType: string;
  actorId?: mongoose.Types.ObjectId;
  actorRole?: 'owner' | 'recipient' | 'system';
  timestamp: Date;
  metadata?: Record<string, unknown>;
}

const SessionEventSchema = new Schema<ISessionEvent>(
  {
    sessionId: {
      type: String,
      required: true,
      index: true,
    },
    eventType: {
      type: String,
      required: true,
      index: true,
    },
    actorId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
    actorRole: {
      type: String,
      enum: ['owner', 'recipient', 'system'],
      default: 'system',
    },
    timestamp: {
      type: Date,
      default: Date.now,
      immutable: true,
    },
    metadata: {
      type: Schema.Types.Mixed,
      default: {},
    },
  },
  {
    versionKey: false,
  }
);

SessionEventSchema.index({ sessionId: 1, timestamp: 1 });

export const SessionEvent = mongoose.model<ISessionEvent>(
  'SessionEvent',
  SessionEventSchema
);
