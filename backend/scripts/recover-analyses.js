import 'dotenv/config';
import {validateEnv} from '../src/config/env.js';
import {connectDatabase,disconnectDatabase} from '../src/config/database.js';
import {persistenceModels} from '../src/models/persistence.js';
import {analysisService} from '../src/modules/analysis/analysis.service.js';
try{
 validateEnv(process.env);await connectDatabase();const service=analysisService(persistenceModels());
 await service.recoverExpired();
 const id=process.argv[2];
 if(id){if(!process.argv.includes('--external-work-quiescent'))throw new Error('Operator confirmation required');await service.acknowledgeRecovery(id,{confirmQuiescent:true});}
 console.info('Expired analyses fenced. Review module versions and handler registrations before a linked retry.');
}catch{console.error('Recovery failed. Verify database, analysis identifier and external-work quiescence.');process.exitCode=1;}
finally{await disconnectDatabase();}
