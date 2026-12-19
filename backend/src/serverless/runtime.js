import { configureServerlessEnvironment } from './environment.js';

let initialization;
export function getRuntime() {
  if (!initialization) {
    initialization = initialize().catch(error => {
      initialization = undefined;
      throw error;
    });
  }
  return initialization;
}

async function initialize() {
  configureServerlessEnvironment();
  const [{ validateEnv }, { connectDatabase }, { createApp }, { persistenceModels },
    { analysisService }, { createProductionRegistry }] = await Promise.all([
    import('../config/env.js'), import('../config/database.js'), import('../app.js'),
    import('../models/persistence.js'), import('../modules/analysis/analysis.service.js'),
    import('../modules/analysis/productionRegistry.js'),
  ]);
  validateEnv(process.env);
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    throw new Error('JWT_SECRET must contain at least 32 characters.');
  }
  await connectDatabase();
  const persistence = persistenceModels();
  const service = analysisService(persistence, { registry: createProductionRegistry(persistence) });
  return { app: createApp({ analysis: { service } }), service };
}
