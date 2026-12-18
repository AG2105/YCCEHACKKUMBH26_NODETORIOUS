import 'dotenv/config';
import {connectDatabase,disconnectDatabase} from '../src/config/database.js';
import {validateEnv} from '../src/config/env.js';
import {persistenceModels} from '../src/models/persistence.js';
import {profileService} from '../src/modules/profiles/profiles.service.js';
const args=process.argv.slice(2);
try{
 if(!args.includes('--writers-stopped')||!args.includes('--before'))throw new Error('Stop all writers, then pass --writers-stopped --before <ISO timestamp>.');
 const before=new Date(args[args.indexOf('--before')+1]);
 if(!Number.isFinite(before.valueOf())||before.valueOf()>=Date.now()-60000)throw new Error('Cutoff must be at least one minute old.');
 validateEnv(process.env);await connectDatabase();
 const result=await profileService(persistenceModels()).recoverStaleImports({before,confirmQuiescent:true});
 console.info(JSON.stringify(result));
}catch{console.error('Recovery failed. Verify writers are stopped, cutoff is valid, and database configuration is correct.');process.exitCode=1;}
finally{await disconnectDatabase();}
