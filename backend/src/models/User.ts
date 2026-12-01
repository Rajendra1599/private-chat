import mongoose, { Document, Schema } from 'mongoose';

export interface IUser extends Document {
  role: 'owner' | 'recipient';
  displayName?: string;
  createdAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    role: {
      type: String,
      enum: ['owner', 'recipient'],
      required: true,
    },
    displayName: {
      type: String,
      trim: true,
      maxlength: 60,
    },
    createdAt: {
      type: Date,
      default: Date.now,
      immutable: true,
    },
  },
  {
    versionKey: false,
  }
);

export const User = mongoose.model<IUser>('User', UserSchema);
