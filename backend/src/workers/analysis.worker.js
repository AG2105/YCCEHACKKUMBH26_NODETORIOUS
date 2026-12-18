import 'dotenv/config';
import {validateEnv} from '../config/env.js';
import {connectDatabase,disconnectDatabase} from '../config/database.js';
import {persistenceModels} from '../models/persistence.js';
import {analysisService} from '../modules/analysis/analysis.service.js';
import {AnalysisWorker} from '../modules/analysis/worker.js';
import {createProductionRegistry} from '../modules/analysis/productionRegistry.js';
import {logger} from '../config/logger.js';
let worker;
async function stop(){if(!worker)return;const timer=setTimeout(()=>process.exit(1),10000);timer.unref();await worker.stop();await disconnectDatabase();clearTimeout(timer);}
process.once('SIGINT',()=>void stop());process.once('SIGTERM',()=>void stop());
try{validateEnv(process.env);await connectDatabase();const models=persistenceModels();const registry=createProductionRegistry(models);if(!registry.get('clinicalEvidence')?.handler)throw new Error('Clinical evidence handler is unavailable');logger.info({pid:process.pid,queueNamespace:process.env.ANALYSIS_QUEUE_NAMESPACE||'default',modules:registry.list().filter(m=>m.available).map(m=>({id:m.id,version:m.moduleVersion}))},'Production worker modules loaded');worker=new AnalysisWorker(analysisService(models,{registry}));await worker.start();}catch{logger.error({code:'WORKER_START_FAILED'},'Worker failed');await disconnectDatabase();process.exitCode=1;}
