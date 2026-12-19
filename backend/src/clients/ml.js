import { mlUrl, mlHeaders } from './ml.transport.js';
import { randomUUID } from 'node:crypto';
import { requestJson } from './http.js';
import { validateContract } from '../contracts/validator.js';
import { ExecutionFailure } from '../modules/analysis/state.js';
export class MlClient {
 constructor(baseUrl,{fetchImpl=globalThis.fetch,expectedService=null,expectedVersion=null,timeoutMs=Number(process.env.ML_REQUEST_TIMEOUT_MS??120000)}={}) { this.baseUrl=baseUrl;this.expectedService=expectedService;this.expectedVersion=expectedVersion;this.fetchImpl=fetchImpl;this.timeoutMs=timeoutMs;this.healthTimeoutMs=process.env.VERCEL==='1'?30000:3000; }
 async health({signal}={}) {
  const data=await requestJson(mlUrl(this.baseUrl,'/health'),{provider:'ML',headers:mlHeaders(),fetchImpl:this.fetchImpl,timeoutMs:this.healthTimeoutMs,signal,maxBytes:65536});
  if(!validateContract('ServiceHealth',data).valid || data.schemaVersion!=='1.0.0' || data.status!=='ok' || (this.expectedVersion&&data.version!==this.expectedVersion) || (this.expectedService&&data.service!==this.expectedService))throw new ExecutionFailure('SERVICE_UNAVAILABLE');return data;
 }
 async capabilities({signal}={}) { await this.health({signal});return requestJson(mlUrl(this.baseUrl,'/capabilities'),{provider:'ML',headers:mlHeaders(),fetchImpl:this.fetchImpl,timeoutMs:this.healthTimeoutMs,signal,maxBytes:65536}); }
 async execute(path,inputContract,outputContract,payload,{signal,requestId=randomUUID()}={}) {
  if(!validateContract(inputContract,payload).valid)throw new ExecutionFailure('VALIDATION_ERROR');
  return this.executeBoundary(path,outputContract,payload,payload.analysisId,{signal,requestId});
 }
 async executeBoundary(path,outputContract,payload,analysisId,{signal,requestId=randomUUID()}={}) {
  let result;
  try { result=await requestJson(mlUrl(this.baseUrl,path),{provider:'ML',fetchImpl:this.fetchImpl,timeoutMs:this.timeoutMs,maxBytes:16777216,signal,method:'POST',headers:{...mlHeaders(),'Content-Type':'application/json','X-Request-ID':requestId},body:JSON.stringify(payload)}); }
  catch(error) { throw new ExecutionFailure(error.code==='TIMEOUT'?'TIMEOUT':error.status===422?'UNSUPPORTED_INPUT':error.code==='CANCELLED'?'CANCELLED':'SERVICE_UNAVAILABLE',error.code==='TIMEOUT'||error.status>=500); }
  if(!validateContract(outputContract,result).valid || result.analysisId!==analysisId)throw new ExecutionFailure('MODULE_FAILED');return result;
 }
}
