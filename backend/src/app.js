import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import mongoose from 'mongoose';
import errorHandler from './middleware/errorHandler.js';

const app = express();

app.disable('x-powered-by');
app.use(helmet());
app.use(cors());
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));

app.get('/api/health', (req, res) => {
  const state = mongoose.connection.readyState;
  const connected = state === 1;
  const states = ['disconnected', 'connected', 'connecting', 'disconnecting'];

  res.status(connected ? 200 : 503).json({
    status: connected ? 'ok' : 'degraded',
    database: states[state] ?? 'unknown',
    timestamp: new Date().toISOString(),
  });
});

app.use((req, res, next) => {
  const error = new Error('Route not found');
  error.status = 404;
  next(error);
});

app.use(errorHandler);

export default app;
