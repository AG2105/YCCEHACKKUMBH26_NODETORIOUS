import express from 'express';
import { analysisRoutes } from './modules/analysis/analysis.routes.js';
import { persistenceRoutes } from './modules/profiles/persistence.routes.js';
import { ingestionRoutes } from './modules/ingestion/ingestion.routes.js';
import cors from 'cors';
import helmet from 'helmet';
import mongoose from 'mongoose';
import errorHandler from './middleware/errorHandler.js';
import { requestContext } from './middleware/requestContext.js';
import { sendSuccess } from './utils/responses.js';

export function createApp({ databaseState = () => mongoose.connection.readyState, ingestion = {}, persistence = {}, analysis = {} } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(requestContext);
  app.use(helmet());
  app.use(cors({ exposedHeaders: ['X-Request-ID'] }));
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  function health(req, res) {
    const state = databaseState();
    const data = {
      status: state === 1 ? 'ok' : 'degraded',
      database: ['disconnected', 'connected', 'connecting', 'disconnecting'][state] ?? 'unknown',
      timestamp: new Date().toISOString(),
    };
    const status = state === 1 ? 200 : 503;
    // Legacy fields retained while adopting the shared envelope.
    if (req.path === '/api/health') {
      return res.status(status).json({ ...data, success: true, data, requestId: req.id });
    }
    return sendSuccess(req, res, data, status);
  }
  app.get('/api/health', health);
  app.get('/api/v1/health', health);
  app.use('/api/v1/ingestion', ingestionRoutes(ingestion));
  app.use('/api/v1', persistenceRoutes(persistence));
  app.use('/api/v1', analysisRoutes({...analysis,persistence:persistence.models}));
  app.use((req, res, next) => {
    const error = new Error('Route not found');
    error.status = 404;
    next(error);
  });
  app.use(errorHandler);
  return app;
}

export default createApp();
