import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(process.cwd(), '..', '.env') });
dotenv.config(); // Also load backend/.env if present

export const env = {
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: parseInt(process.env.PORT || '5000', 10),
  MONGODB_URI: process.env.MONGODB_URI || '',
  JWT_SECRET: process.env.JWT_SECRET || 'dev_jwt_secret_change_in_production_64chars_minimum',
  SESSION_SECRET: process.env.SESSION_SECRET || 'dev_session_secret_change_in_production_64chars',
  OWNER_ACCESS_KEY: process.env.OWNER_ACCESS_KEY || '',
  CLIENT_URL: process.env.CLIENT_URL || 'http://localhost:5173',
  UPLOAD_STORAGE_PATH: path.resolve(
    process.cwd(),
    process.env.UPLOAD_STORAGE_PATH || './uploads'
  ),
  MAX_UPLOAD_SIZE_MB: parseInt(process.env.MAX_UPLOAD_SIZE_MB || '5', 10),
  MESSAGE_DISPLAY_DURATION_MS: parseInt(process.env.MESSAGE_DISPLAY_DURATION_MS || '10000', 10),
  SESSION_EXPIRY_MINUTES: parseInt(process.env.SESSION_EXPIRY_MINUTES || '60', 10),
  FACE_VERIFICATION_RETENTION_DAYS: parseInt(
    process.env.FACE_VERIFICATION_RETENTION_DAYS || '7',
    10
  ),
  MULTI_FACE_TERMINATION_DELAY_MS: parseInt(
    process.env.MULTI_FACE_TERMINATION_DELAY_MS || '5000',
    10
  ),
};
