import { enrichmentRoutes } from './modules/profiles/enrichment.routes.js';
import express from 'express';
import {createDrugsRouter} from './modules/drugs/drugs.routes.js';
import {createCohortsRouter} from './modules/cohorts/cohorts.routes.js';
import { resourceAccess } from './middleware/resourceAccess.js';
import { createPathwaysRouter } from './modules/pathways/pathways.routes.js';
import { createProteinsRouter } from './modules/proteins/proteins.routes.js';
import { createGenomicsRouter } from './modules/genomics/genomics.routes.js';
import { createGenomeBrowserRouter } from './modules/genome-browser/genomeBrowser.routes.js';
import { createClinicalPipeline } from './modules/evidence/evidence.pipeline.js';
import { persistenceModels } from './models/persistence.js';
import { createAnnotationsRouter } from './modules/annotations/annotations.routes.js';
import { analysisRoutes } from './modules/analysis/analysis.routes.js';
import { persistenceRoutes } from './modules/profiles/persistence.routes.js';
import { ingestionRoutes } from './modules/ingestion/ingestion.routes.js';
import cors from 'cors';
import helmet from 'helmet';
import mongoose from 'mongoose';
import errorHandler from './middleware/errorHandler.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createAssistantRouter } from './modules/assistant/index.js';
import { requireAuth } from './modules/auth/auth.middleware.js';
import { createEvidenceRouter } from './modules/evidence/evidence.routes.js';
import { requestContext } from './middleware/requestContext.js';
import { sendSuccess } from './utils/responses.js';
import { createProductionRegistry } from './modules/analysis/productionRegistry.js';
import { blobUploadRoutes } from './modules/ingestion/upload/blob.js';
import { createClonalClient } from './clients/clonal.client.js';

export function createApp({ auth = {}, databaseState = () => mongoose.connection.readyState, evidenceService, clinicalPipeline, annotations = {}, ingestion = {}, persistence = {}, analysis = {}, researchData = {} } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(requestContext);
  app.use(helmet());
  app.use(cors({ exposedHeaders: ['X-Request-ID'] }));
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));
  if (process.env.VERCEL === '1') {
    app.use((_req, res, next) => {
      res.json = function (body) {
        this.setHeader('Content-Type', 'application/json; charset=utf-8');
        this.removeHeader('Content-Length');
        this.write(JSON.stringify(body));
        this.end();
        return this;
      };
      next();
    });
  }

  function health(req, res) {
    const state = databaseState();
    const data = {
      status: state === 1 ? 'ok' : 'degraded',
      database: ['disconnected', 'connected', 'connecting', 'disconnecting'][state] ?? 'unknown',
      timestamp: new Date().toISOString(),
      analysisQueueNamespace: process.env.ANALYSIS_QUEUE_NAMESPACE || 'default',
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
  app.use('/api/v1/auth', createAuthRouter(auth));
  app.use('/api/v1', requireAuth({ secret: auth.jwtSecret }));
  app.use('/api/v1/uploads', blobUploadRoutes());
  app.post('/api/v1/simulation/run', async (req, res) => {
    const result = await createClonalClient().call('simulation', req.body, { requestId: req.id });
    sendSuccess(req, res, result);
  });
  app.use('/api/v1', resourceAccess(persistence.models ?? persistenceModels(), analysis.models));
  app.use('/api/v1/drugs', createDrugsRouter(researchData));
  app.use('/api/v1/cohorts', createCohortsRouter(researchData));
  app.use('/api/v1/evidence', createEvidenceRouter({ service: evidenceService }));

  app.use('/api/v1/annotations', createAnnotationsRouter(annotations));
  app.use('/api/v1/pathways', createPathwaysRouter());
  app.use('/api/v1/proteins', createProteinsRouter());
  app.use('/api/v1/genomics', createGenomicsRouter());
  app.use('/api/v1/genome-browser', createGenomeBrowserRouter());
  let profilePipeline;
  app.post('/api/v1/profiles/:profileId/clinical-evidence', async (req, res) => {
    profilePipeline ??= clinicalPipeline ?? createClinicalPipeline(persistence.models ?? persistenceModels(), { evidenceService });
    const result = await profilePipeline.lookupProfile(req.params.profileId);
    sendSuccess(req, res, result, result.status === 'unavailable' ? 503 : 200);
  });
  app.use('/api/v1/ingestion', ingestionRoutes(ingestion));
  app.use('/api/v1/assistant', createAssistantRouter({ persistence: persistence.models ?? persistenceModels() }));
  const registry = analysis.service?.registry ?? analysis.registry ?? createProductionRegistry(persistence.models ?? persistenceModels());
  app.use('/api/v1', persistenceRoutes({...persistence, readinessRegistry: registry}));
  app.use('/api/v1', enrichmentRoutes(persistence.models??persistenceModels()));
  app.use('/api/v1', analysisRoutes({...analysis,registry,persistence:persistence.models}));
  app.use((req, res, next) => {
    const error = new Error('Route not found');
    error.status = 404;
    next(error);
  });
  app.use(errorHandler);
  return app;
}

export default createApp();
