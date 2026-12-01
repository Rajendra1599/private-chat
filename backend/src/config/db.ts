import mongoose from 'mongoose';
import { env } from './env';

export async function connectDatabase(uriOverride?: string): Promise<void> {
  const uri = uriOverride || env.MONGODB_URI;
  if (!uri) {
    throw new Error(
      'MONGODB_URI is not configured. Please set MONGODB_URI in your .env file.'
    );
  }

  mongoose.set('strictQuery', true);
  await mongoose.connect(uri);
  console.log('[DB] Connected to MongoDB');
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.disconnect();
}
