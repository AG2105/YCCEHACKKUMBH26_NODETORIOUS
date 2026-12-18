import {Buffer} from 'node:buffer';
import {createReadStream,createWriteStream} from 'node:fs';
import {mkdir,mkdtemp,readFile,rename,rm,readdir,stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {idSchema,versionSchema,manifestSchema} from './contracts.js';
import {PersistenceError,assertInput} from '../profiles/persistence.errors.js';
const rootDefault=fileURLToPath(new URL('../../../../reference/',import.meta.url));
export const sha256=value=>createHash('sha256').update(value).digest('hex');
async function hashFile(path){const hash=createHash('sha256');for await(const chunk of createReadStream(path))hash.update(chunk);return hash.digest('hex');}
async function writeRows(path,rows){const stream=createWriteStream(path);const hash=createHash('sha256');let bytes=0,records=0;stream.on('error',()=>{});try{for await(const row of rows){const text=JSON.stringify(row)+'\n';hash.update(text);bytes+=Buffer.byteLength(text);records++;if(!stream.write(text))await once(stream,'drain');}stream.end();await once(stream,'finish');return {sha256:hash.digest('hex'),bytes,records};}catch(error){stream.destroy();throw error;}}
export class ReferenceStore{
 constructor({root=process.env.RESEARCH_DATA_DIR||rootDefault}={}){this.root=resolve(root);this.verified=new Map();}
 directory(kind,id,version){assertInput(['drugs','cohorts'].includes(kind),'Unknown reference type');idSchema.parse(id);versionSchema.parse(version);return join(this.root,kind,'generated',id,version);}
 async publish(kind,id,version,{files,metadata}){
  const destination=this.directory(kind,id,version);await mkdir(join(destination,'..'),{recursive:true});
  try{await stat(destination);throw new PersistenceError('Dataset version already exists; choose a new version',409,'VALIDATION_ERROR');}catch(error){if(error.code!=='ENOENT')throw error;}
  const temp=await mkdtemp(join(destination,'..','.staging-'));
  try{const descriptors={};for(const [name,rows] of Object.entries(files)){assertInput(/^[a-z][a-z0-9_-]*\.ndjson$/.test(name),'Invalid reference filename');descriptors[name]=await writeRows(join(temp,name),rows);}
   const supplied=typeof metadata==='function'?metadata():metadata;
   const manifest=manifestSchema.parse({...supplied,schemaVersion:'1.0.0',kind,datasetId:id,version,researchOnly:true,createdAt:new Date().toISOString(),files:descriptors});
   await import('node:fs/promises').then(fs=>fs.writeFile(join(temp,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'}));
   await rename(temp,destination);return manifest;
  }catch(error){await rm(temp,{recursive:true,force:true});throw error;}
 }
 async list(kind){const base=join(this.root,kind,'generated');let ids;try{ids=await readdir(base,{withFileTypes:true});}catch(error){if(error.code==='ENOENT')return [];throw error;}const out=[];for(const id of ids.filter(d=>d.isDirectory()&&idSchema.safeParse(d.name).success)){for(const version of await readdir(join(base,id.name))){if(versionSchema.safeParse(version).success)out.push(await this.manifest(kind,id.name,version));}}return out.sort((a,b)=>a.datasetId.localeCompare(b.datasetId)||b.createdAt.localeCompare(a.createdAt));}
 async manifest(kind,id,version){const dir=this.directory(kind,id,version);try{return manifestSchema.parse(JSON.parse(await readFile(join(dir,'manifest.json'),'utf8')));}catch(error){if(error.code==='ENOENT')throw new PersistenceError('Reference dataset not installed',404,'NOT_FOUND');throw error;}}
 async *rows(kind,id,version,name){const manifest=await this.manifest(kind,id,version);const descriptor=manifest.files[name];assertInput(descriptor,'Dataset table not found',404,'NOT_FOUND');const path=join(this.directory(kind,id,version),name);const info=await stat(path);const identity=`${info.size}:${info.mtimeMs}`;if(this.verified.get(path)!==identity){assertInput(info.size===descriptor.bytes&&await hashFile(path)===descriptor.sha256,'Reference data failed integrity verification',503,'SERVICE_UNAVAILABLE');if(this.verified.size>=100)this.verified.clear();this.verified.set(path,identity);}
  const input=createReadStream(path);const reader=createInterface({input,crlfDelay:Infinity});try{for await(const line of reader){if(line)yield JSON.parse(line);}}finally{reader.close();input.destroy();}
 }
 async query(kind,id,version,name,{page=1,limit=25,filter=()=>true}={}){const items=[];let total=0;for await(const row of this.rows(kind,id,version,name)){if(!filter(row))continue;if(total>=(page-1)*limit&&items.length<limit)items.push(row);total++;}return {items,pagination:{page,limit,total}};}
}
