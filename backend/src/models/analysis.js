import mongoose from 'mongoose';
const {Schema}=mongoose, M=Schema.Types.Mixed;
const options={timestamps:true,versionKey:false,strict:'throw',minimize:false,bufferCommands:false,writeConcern:{w:'majority',j:true}};
const run=new Schema({analysisId:{type:String,required:true},caseId:String,profileId:String,schemaVersion:String,pipelineVersion:String,configuration:M,fingerprint:String,dedupeKey:String,parentAnalysisId:{type:String,default:null,index:true},retryOf:{type:String,default:null},plan:[M],slots:[M],status:{type:String,enum:['QUEUED','RUNNING','COMPLETED','PARTIALLY_COMPLETED','FAILED','CANCELLED']},progress:Number,successfulCoverage:Number,startedAt:{type:Date,default:null},completedAt:{type:Date,default:null},cancellationRequestedAt:{type:Date,default:null},lease:{type:M,default:null},requiresRecovery:{type:Boolean,default:false},warnings:[M],errorSummaries:[M],sequence:{type:Number,default:1},outbox:[M]},options);
run.index({analysisId:1},{unique:true});run.index({retryOf:1},{unique:true,partialFilterExpression:{retryOf:{$type:'string'}}});run.index({dedupeKey:1},{unique:true});run.index({status:1,createdAt:1});run.index({profileId:1,createdAt:-1,analysisId:1});run.index({caseId:1,status:1});run.index({'lease.expiresAt':1,status:1});
const attempt=new Schema({analysisId:String,moduleId:String,attemptId:String,moduleVersion:String,dependencies:[String],attempt:Number,status:String,progress:{type:Number,default:null},stage:String,startedAt:Date,completedAt:Date,durationMs:Number,artifactId:String,warnings:[M],errorSummaries:[M],skipReason:String,retryEligible:Boolean},options);
attempt.index({attemptId:1},{unique:true});attempt.index({analysisId:1,moduleId:1,attempt:1},{unique:true});
const artifact=new Schema({artifactId:String,analysisId:String,moduleId:String,attemptId:String,ordinal:Number,kind:{type:String,enum:['HEADER','CHUNK']},schemaVersion:String,moduleVersion:String,contentMetadata:M,modelVersions:M,provenance:M,validationStatus:String,payload:String},options);
artifact.index({artifactId:1,ordinal:1},{unique:true});artifact.index({analysisId:1,moduleId:1,attemptId:1});
const event=new Schema({analysisId:String,sequence:Number,type:String,moduleId:{type:String,default:null},payload:M,timestamp:Date},options);
event.index({analysisId:1,sequence:1},{unique:true});
export function analysisModels(connection=mongoose.connection,{namespace=process.env.ANALYSIS_QUEUE_NAMESPACE||''}={}){
 if(!/^[a-zA-Z0-9_]{0,48}$/.test(namespace))throw new Error('Invalid ANALYSIS_QUEUE_NAMESPACE; use at most 48 letters, numbers or underscores.');
 const prefix=namespace?`${namespace}_`:'';
 const model=(name,schema,collection)=>{const scopedName=namespace?`${name}_${namespace}`:name;return connection.models[scopedName]??connection.model(scopedName,schema,`${prefix}${collection}`);};
 return {AnalysisRun:model('AnalysisRun',run,'analysis_runs'),AnalysisModuleRun:model('AnalysisModuleRun',attempt,'analysis_module_runs'),AnalysisArtifact:model('AnalysisArtifact',artifact,'analysis_artifacts'),AnalysisEvent:model('AnalysisEvent',event,'analysis_events')};
}
export async function initializeAnalyses(models=analysisModels()){await Promise.all(Object.values(models).map(m=>m.init()));}

// Cases remain shared even when execution queues are isolated. Archive guards must
// therefore consider active runs in every compatible queue collection.
export async function hasActiveCaseAnalyses(connection,caseId){
 const collections=await connection.db.listCollections({name:/^([a-zA-Z0-9_]+_)?analysis_runs$/},{nameOnly:true}).toArray();
 for(const {name} of collections){if(await connection.db.collection(name).findOne({caseId,status:{$in:['QUEUED','RUNNING']}},{projection:{_id:1}}))return true;}
 return false;
}
