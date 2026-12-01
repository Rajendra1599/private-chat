import mongoose, { Document, Schema } from 'mongoose';

export type MessageType = 'text' | 'image';
export type DeliveryStatus = 'sent' | 'delivered' | 'read';

export interface IMessage extends Document {
  sessionId: string;
  senderId: mongoose.Types.ObjectId;
  senderRole: 'owner' | 'recipient';
  messageType: MessageType;
  text?: string;
  imageReference?: string;
  imageMeta?: {
    originalName: string;
    mimeType: string;
    sizeBytes: number;
  };
  clientMessageId?: string;
  createdAt: Date;
  expiresAt: Date;
  deliveryStatus: DeliveryStatus;
}

const MessageSchema = new Schema<IMessage>(
  {
    sessionId: {
      type: String,
      required: true,
      index: true,
    },
    senderId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    senderRole: {
      type: String,
      enum: ['owner', 'recipient'],
      required: true,
    },
    messageType: {
      type: String,
      enum: ['text', 'image'],
      required: true,
    },
    text: {
      type: String,
      maxlength: 4000,
    },
    imageReference: {
      type: String,
    },
    imageMeta: {
      originalName: String,
      mimeType: String,
      sizeBytes: Number,
    },
    clientMessageId: {
      type: String,
    },
    createdAt: {
      type: Date,
      default: Date.now,
      immutable: true,
    },
    // UI display expiration timestamp (default 5s after createdAt).
    // Intentionally NOT a MongoDB TTL index so owner history is preserved.
    expiresAt: {
      type: Date,
      required: true,
    },
    deliveryStatus: {
      type: String,
      enum: ['sent', 'delivered', 'read'],
      default: 'sent',
    },
  },
  {
    versionKey: false,
  }
);

MessageSchema.index({ sessionId: 1, createdAt: 1 });
MessageSchema.index(
  { sessionId: 1, clientMessageId: 1 },
  { unique: true, partialFilterExpression: { clientMessageId: { $type: 'string' } } }
);

export const Message = mongoose.model<IMessage>('Message', MessageSchema);
