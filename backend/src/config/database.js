import mongoose from 'mongoose';
import { initializeAnalyses } from '../models/analysis.js';
import { initializePersistence } from '../models/persistence.js';
import { logger } from './logger.js';

let connectionPromise;

export async function connectDatabase() {
  if (connectionPromise) return connectionPromise;
  connectionPromise = openDatabase().catch(error => {
    connectionPromise = undefined;
    throw error;
  });
  return connectionPromise;
}

async function openDatabase() {
  const uri = process.env.MONGODB_URI;

  if (!uri?.trim()) {
    throw new Error('MONGODB_URI is required. Configure it in backend/.env.');
  }

  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 30000, maxPoolSize: 5, minPoolSize: 0 });
    await initializePersistence();
    await initializeAnalyses();
  } catch (error) {
    // Use our own messages so driver errors cannot expose connection credentials.
    const authenticationFailed = error.code === 18 || error.code === 8000;
    const message = authenticationFailed
      ? 'MongoDB authentication failed. Check the database username, password and authSource in MONGODB_URI.'
      : error.name === 'MongoParseError'
        ? 'MONGODB_URI is invalid. Check the connection string format.'
        : 'MongoDB connection failed after 30 seconds. Check network access, Atlas Network Access (your current IP), cluster availability and MONGODB_URI.';
    throw new Error(message, { cause: error });
  }
  logger.info('MongoDB connected successfully.');
}

export async function disconnectDatabase() {
  connectionPromise = undefined;
  await mongoose.disconnect();
}
