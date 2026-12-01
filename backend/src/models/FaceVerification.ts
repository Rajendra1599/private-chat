import mongoose, { Document, Schema } from 'mongoose';

export interface IFaceVerification extends Document {
  sessionId: string;
  recipientId: mongoose.Types.ObjectId;
  secureImageReference: string;
  mimeType: string;
  fileSizeBytes: number;
  consentTimestamp: Date;
  verificationStatus: 'verified' | 'rejected';
  livenessChecked: boolean;
  faceCountDetected: number;
  createdAt: Date;
  retentionExpiry: Date;
}

const FaceVerificationSchema = new Schema<IFaceVerification>(
  {
    sessionId: {
      type: String,
      required: true,
      index: true,
    },
    recipientId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    secureImageReference: {
      type: String,
      required: true,
    },
    mimeType: {
      type: String,
      required: true,
    },
    fileSizeBytes: {
      type: Number,
      required: true,
    },
    consentTimestamp: {
      type: Date,
      required: true,
    },
    verificationStatus: {
      type: String,
      enum: ['verified', 'rejected'],
      default: 'verified',
    },
    livenessChecked: {
      type: Boolean,
      default: false,
    },
    faceCountDetected: {
      type: Number,
      default: 1,
    },
    createdAt: {
      type: Date,
      default: Date.now,
      immutable: true,
    },
    retentionExpiry: {
      type: Date,
      required: true,
      index: { expireAfterSeconds: 0 }, // Automatic retention cleanup
    },
  },
  {
    versionKey: false,
  }
);

FaceVerificationSchema.index({ sessionId: 1, createdAt: -1 });

export const FaceVerification = mongoose.model<IFaceVerification>(
  'FaceVerification',
  FaceVerificationSchema
);
