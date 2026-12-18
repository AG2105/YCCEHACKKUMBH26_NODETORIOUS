import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    avatarUrl: { type: String, default: null },
    passwordHash: { type: String, default: null },
    googleId: { type: String, default: null, index: true },
    provider: { type: String, enum: ['local', 'google', 'both'], default: 'local' },
    role: { type: String, enum: ['patient', 'doctor'], default: 'patient', required: true },
  },
  { timestamps: true }
);

export const User = mongoose.models.User || mongoose.model('User', userSchema);
