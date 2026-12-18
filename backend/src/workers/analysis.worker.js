import 'dotenv/config';
import {validateEnv} from '../config/env.js';
import {connectDatabase,disconnectDatabase} from '../config/database.js';
import {persistenceModels} from '../models/persistence.js';
import {analysisService} from '../modules/analysis/analysis.service.js';
import {AnalysisWorker} from '../modules/analysis/worker.js';
import {logger} from '../config/logger.js';
let worker;
async function stop(){if(!worker)return;const timer=setTimeout(()=>process.exit(1),10000);timer.unref();await worker.stop();await disconnectDatabase();clearTimeout(timer);}
process.once('SIGINT',()=>void stop());process.once('SIGTERM',()=>void stop());
try{validateEnv(process.env);await connectDatabase();worker=new AnalysisWorker(analysisService(persistenceModels()));await worker.start();}catch{logger.error({code:'WORKER_START_FAILED'},'Worker failed');await disconnectDatabase();process.exitCode=1;}
