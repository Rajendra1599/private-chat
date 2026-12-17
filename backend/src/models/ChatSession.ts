import mongoose, { Document, Schema } from 'mongoose';

export type VerificationStatus = 'pending' | 'verified' | 'failed';
export type SessionStatus =
  | 'pending'
  | 'verified'
  | 'active'
  | 'ended'
  | 'expired'
  | 'terminated';

export interface IChatSession extends Document {
  sessionId: string;
  invitationTokenHash: string;
  ownerId: mongoose.Types.ObjectId;
  recipientId?: mongoose.Types.ObjectId;
  title: string;
  verificationStatus: VerificationStatus;
  sessionStatus: SessionStatus;
  messageDisplayDurationMs: number;
  terminationReason?: string;
  createdAt: Date;
  expiresAt: Date;
  endedAt?: Date;
}

const ChatSessionSchema = new Schema<IChatSession>(
  {
    sessionId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    invitationTokenHash: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    recipientId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    title: {
      type: String,
      default: 'Private Chat',
      trim: true,
      maxlength: 80,
    },
    verificationStatus: {
      type: String,
      enum: ['pending', 'verified', 'failed'],
      default: 'pending',
    },
    sessionStatus: {
      type: String,
      enum: ['pending', 'verified', 'active', 'ended', 'expired', 'terminated'],
      default: 'pending',
      index: true,
    },
    messageDisplayDurationMs: {
      type: Number,
      default: 10000,
      min: 1000,
      max: 60000,
    },
    terminationReason: {
      type: String,
      default: null,
    },
    createdAt: {
      type: Date,
      default: Date.now,
      immutable: true,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: true,
    },
    endedAt: {
      type: Date,
      default: null,
    },
  },
  {
    versionKey: false,
  }
);

ChatSessionSchema.index({ ownerId: 1, createdAt: -1 });

export const ChatSession = mongoose.model<IChatSession>('ChatSession', ChatSessionSchema);
