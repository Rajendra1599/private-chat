import { Request, Response, NextFunction } from 'express';
import { AuthTokenPayload, verifyAuthToken } from '../utils/crypto';
import { env } from '../config/env';

export const OWNER_COOKIE_NAME = 'privchat_owner_token';
export const RECIPIENT_COOKIE_NAME = 'privchat_recipient_token';

export interface AuthenticatedRequest extends Request {
  auth?: AuthTokenPayload;
}

export function getCookieOptions(maxAgeMs = 24 * 60 * 60 * 1000) {
  return {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    maxAge: maxAgeMs,
    path: '/',
  };
}

function extractToken(req: Request, preferredCookie: string): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  if (req.cookies && req.cookies[preferredCookie]) {
    return req.cookies[preferredCookie];
  }
  return null;
}

export function requireOwner(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const token = extractToken(req, OWNER_COOKIE_NAME);
  if (!token) {
    res.status(401).json({ error: 'Owner authentication required' });
    return;
  }

  try {
    const payload = verifyAuthToken(token);
    if (payload.role !== 'owner') {
      res.status(403).json({ error: 'Owner role required' });
      return;
    }
    req.auth = payload;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired owner token' });
  }
}

export function requireParticipant(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  // Check recipient cookie first if explicit header not provided, or owner cookie
  const authHeader = req.headers.authorization;
  let token: string | null = null;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else if (req.cookies?.[RECIPIENT_COOKIE_NAME]) {
    token = req.cookies[RECIPIENT_COOKIE_NAME];
  } else if (req.cookies?.[OWNER_COOKIE_NAME]) {
    token = req.cookies[OWNER_COOKIE_NAME];
  }

  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  try {
    const payload = verifyAuthToken(token);
    req.auth = payload;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired session token' });
  }
}

/**
 * Optional owner extractor for routes that bootstrap an owner identity if none exists.
 */
export function optionalOwner(req: AuthenticatedRequest): AuthTokenPayload | null {
  const token = extractToken(req, OWNER_COOKIE_NAME);
  if (!token) return null;
  try {
    const payload = verifyAuthToken(token);
    return payload.role === 'owner' ? payload : null;
  } catch {
    return null;
  }
}
