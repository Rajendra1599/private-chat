import multer from 'multer';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { env } from '../config/env';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

export function ensureUploadDirs(): { chatDir: string; verificationDir: string } {
  const chatDir = path.join(env.UPLOAD_STORAGE_PATH, 'chat');
  const verificationDir = path.join(env.UPLOAD_STORAGE_PATH, 'verifications');
  fs.mkdirSync(chatDir, { recursive: true });
  fs.mkdirSync(verificationDir, { recursive: true });
  return { chatDir, verificationDir };
}

function createDiskStorage(subFolder: 'chat' | 'verifications') {
  return multer.diskStorage({
    destination: (_req, _file, cb) => {
      const dirs = ensureUploadDirs();
      cb(null, subFolder === 'chat' ? dirs.chatDir : dirs.verificationDir);
    },
    filename: (_req, file, cb) => {
      const ext = MIME_TO_EXT[file.mimetype] || '.bin';
      const randomName = `${Date.now()}_${crypto.randomBytes(16).toString('hex')}${ext}`;
      cb(null, randomName);
    },
  });
}

function fileFilter(
  _req: Express.Request,
  file: Express.Multer.File,
  cb: multer.FileFilterCallback
) {
  if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
    cb(new Error('Unsupported file type. Only JPG, JPEG, PNG, and WEBP are allowed.'));
    return;
  }
  cb(null, true);
}

const maxSizeBytes = env.MAX_UPLOAD_SIZE_MB * 1024 * 1024;

export const uploadChatImage = multer({
  storage: createDiskStorage('chat'),
  fileFilter,
  limits: { fileSize: maxSizeBytes, files: 1 },
});

export const uploadVerificationImage = multer({
  storage: createDiskStorage('verifications'),
  fileFilter,
  limits: { fileSize: maxSizeBytes, files: 1 },
});

/**
 * Verifies actual file magic bytes match an allowed image format (prevents MIME spoofing).
 */
export function verifyImageMagicBytes(filePath: string): boolean {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buffer = Buffer.alloc(12);
    const bytesRead = fs.readSync(fd, buffer, 0, 12, 0);
    fs.closeSync(fd);

    if (bytesRead < 4) return false;

    // JPEG: FF D8 FF
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return true;
    }
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    ) {
      return true;
    }
    // WEBP: RIFF....WEBP
    if (
      bytesRead >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}
