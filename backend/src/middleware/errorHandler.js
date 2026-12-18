import { ProviderError } from '../clients/http.js';
import { ZodError } from 'zod';
import { PersistenceError } from '../modules/profiles/persistence.errors.js';
import { IngestionError } from '../modules/ingestion/ingestion.errors.js';

export default function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  if(error instanceof ProviderError)return res.status(503).json({success:false,error:{code:'SERVICE_UNAVAILABLE',message:'External reference provider unavailable',details:[{path:error.provider,message:error.code}]},requestId:req.id});
  const candidate = error.statusCode ?? error.status;
  const validation = error instanceof ZodError || error.type === 'entity.parse.failed';
  const status = validation ? 400 : Number.isInteger(candidate) && candidate >= 400 && candidate <= 599 ? candidate : 500;
  const authMessages = {401:['UNAUTHORIZED','Authentication required'],403:['FORBIDDEN','Access denied'],409:['CONFLICT','Request conflicts with existing state'],429:['RATE_LIMITED','Too many authentication attempts']};
  if(authMessages[status] && !(error instanceof PersistenceError)) return res.status(status).json({success:false,error:{code:authMessages[status][0],message:authMessages[status][1],details:[]},requestId:req.id});
  const code = (error instanceof IngestionError || error instanceof PersistenceError) ? error.code : validation ? 'VALIDATION_ERROR' : status === 404 ? 'NOT_FOUND' : status === 413 ? 'UNSUPPORTED_INPUT' : 'INTERNAL_ERROR';
  // No raw exception messages: parsers and validators can include input data.
  const message = (error instanceof IngestionError || error instanceof PersistenceError) ? error.message : validation ? 'Invalid request' : status === 404 ? 'Route not found' : status === 413 ? 'Request body too large' : 'Internal server error';
  const details = (error instanceof IngestionError || error instanceof PersistenceError) ? error.details ?? [] : error instanceof ZodError
    ? error.issues.map(issue => ({ path: issue.path.join('.'), message: 'Invalid value' })) : [];
  if (status >= 500) req.log?.error({ code, requestId: req.id }, 'Request failed');
  return res.status(status).json({ success: false, error: { code, message, details }, requestId: req.id });
}
