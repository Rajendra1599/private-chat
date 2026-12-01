import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';

export type ParticipantRole = 'owner' | 'recipient';

export interface AuthTokenPayload {
  userId: string;
  role: ParticipantRole;
  sessionId?: string;
}

/**
 * Generates a cryptographically secure random invitation token (64 hex chars).
 */
export function generateInvitationToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Generates a unique URL-safe session identifier.
 */
export function generateSessionId(): string {
  return `sess_${crypto.randomBytes(12).toString('hex')}`;
}

/**
 * Hashes an invitation token with SHA-256 so raw tokens are never stored in MongoDB.
 */
export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

/**
 * Signs a short-lived JWT for session/owner authentication.
 */
export function signAuthToken(
  payload: AuthTokenPayload,
  expiresIn: string | number = '24h'
): string {
  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: expiresIn as jwt.SignOptions['expiresIn'],
  });
}

/**
 * Verifies and decodes a JWT.
 */
export function verifyAuthToken(token: string): AuthTokenPayload {
  return jwt.verify(token, env.JWT_SECRET) as AuthTokenPayload;
}
