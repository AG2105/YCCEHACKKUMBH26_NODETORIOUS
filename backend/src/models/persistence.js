import mongoose from 'mongoose';
const { Schema } = mongoose;
const options = { timestamps: true, versionKey: false, strict: 'throw', minimize:false, bufferCommands: false, writeConcern: {w:'majority',j:true} };
const mixed = Schema.Types.Mixed;
const text = { type: String, required: true };
const caseSchema = new Schema({ caseId: text, ownerId: {type:String,default:null,immutable:true,index:true}, displayLabel: { ...text, maxlength:120 }, cancerType: {type:String, default:null}, researchNotes:{type:String,default:null,maxlength:2000}, status:{type:String,enum:['ACTIVE','ARCHIVED'],default:'ACTIVE'}, importLease:{type:new Schema({ token:text, acquiredAt:{type:Date,required:true} },{_id:false}),default:null} },options);
caseSchema.index({caseId:1},{unique:true});
caseSchema.index({status:1,createdAt:-1,caseId:1});
const profileSchema = new Schema({profileId:text,caseId:text,fingerprint:text,mutationFileSha256:text,copyNumberFileSha256:{type:String,default:null},configurationFingerprint:text,ingestionVersion:text,schemaVersion:text,genomeBuild:text,sampleMetadata:{type:[mixed],required:true},sourceFiles:{type:[mixed],required:true},dataQuality:{type:mixed,required:true},validationWarnings:{type:[mixed],required:true},quality:{type:mixed,required:true},readiness:{type:mixed,required:true},mutationCount:{type:Number,required:true},segmentCount:{type:Number,required:true},artifactCount:{type:Number,required:true},canonicalBytes:{type:Number,required:true},status:{type:String,enum:['WRITING','READY','FAILED'],required:true},cleanupComplete:{type:Boolean,default:false},writerToken:text,failureCode:{type:String,default:null}},options);
profileSchema.index({profileId:1},{unique:true});profileSchema.index({fingerprint:1},{unique:true});profileSchema.index({caseId:1,status:1,createdAt:-1,profileId:1});profileSchema.index({status:1,updatedAt:1});
// Exchange records stay intact in payload; indexed fields are explicit internal projections.
const mutationSchema = new Schema({profileId:text,caseId:text,mutationId:text,ordinal:{type:Number,required:true},chromosome:text,position:{type:Number,required:true},gene:{type:String,default:null},variantType:text,vaf:{type:Number,default:null},totalCopyNumber:{type:Number,default:null},payload:{type:mixed,required:true}},options);
mutationSchema.index({profileId:1,mutationId:1},{unique:true});mutationSchema.index({profileId:1,ordinal:1},{unique:true});mutationSchema.index({profileId:1,chromosome:1,position:1,ordinal:1});mutationSchema.index({profileId:1,gene:1,ordinal:1});mutationSchema.index({profileId:1,variantType:1,ordinal:1});
const segmentSchema = new Schema({profileId:text,ordinal:{type:Number,required:true},sampleId:text,chromosome:text,startPosition:{type:Number,required:true},endPosition:{type:Number,required:true},payload:{type:mixed,required:true}},options);
segmentSchema.index({profileId:1,ordinal:1},{unique:true});
const artifactSchema = new Schema({profileId:text,kind:{type:String,enum:['provenance','diagnostics','sidecars'],required:true},ordinal:{type:Number,required:true},payload:{type:mixed,required:true}},options);
artifactSchema.index({profileId:1,kind:1,ordinal:1},{unique:true});
export function persistenceModels(connection=mongoose.connection) {
 const model=(name,schema,collection)=>connection.models[name]??connection.model(name,schema,collection);
 return {Case:model('ResearchCase',caseSchema,'research_cases'),MutationProfile:model('StoredMutationProfile',profileSchema,'mutation_profiles'),Mutation:model('StoredMutation',mutationSchema,'mutations'),CopyNumberSegment:model('StoredCopyNumberSegment',segmentSchema,'copy_number_segments'),ProfileArtifact:model('ProfileArtifact',artifactSchema,'profile_artifacts')};
}
export async function initializePersistence(models=persistenceModels()) {await Promise.all(Object.values(models).map(model=>model.init()));}
