export type Role = 'owner' | 'recipient';

export type VerificationStatus = 'pending' | 'verified' | 'failed';
export type SessionStatus =
  | 'pending'
  | 'verified'
  | 'active'
  | 'ended'
  | 'expired'
  | 'terminated';

export interface ChatSession {
  sessionId: string;
  title: string;
  verificationStatus: VerificationStatus;
  sessionStatus: SessionStatus;
  messageDisplayDurationMs: number;
  terminationReason?: string;
  createdAt: string;
  expiresAt: string;
  endedAt?: string;
  messageCount?: number;
  verification?: FaceVerification | null;
}

export interface FaceVerification {
  _id: string;
  sessionId: string;
  recipientId: string;
  secureImageReference: string;
  mimeType: string;
  fileSizeBytes: number;
  consentTimestamp: string;
  verificationStatus: 'verified' | 'rejected';
  livenessChecked: boolean;
  faceCountDetected: number;
  createdAt: string;
  retentionExpiry: string;
}

export interface ChatMessage {
  _id: string;
  sessionId: string;
  senderId: string;
  senderRole: Role;
  messageType: 'text' | 'image';
  text?: string;
  imageReference?: string;
  imageMeta?: {
    originalName: string;
    mimeType: string;
    sizeBytes: number;
  };
  clientMessageId?: string;
  createdAt: string;
  expiresAt: string;
  deliveryStatus: 'sent' | 'delivered' | 'read';
}

export interface SessionEvent {
  _id: string;
  sessionId: string;
  eventType: string;
  actorRole: 'owner' | 'recipient' | 'system';
  timestamp: string;
  metadata?: Record<string, unknown>;
}

export interface SecurityWarning {
  sessionId: string;
  type: 'multiple_faces' | 'no_face' | 'camera_revoked' | 'identity_mismatch';
  faceCount?: number;
  message: string;
  timestamp: string;
}
