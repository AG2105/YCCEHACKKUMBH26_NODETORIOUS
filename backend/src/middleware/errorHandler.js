import { ZodError } from 'zod';
import { PersistenceError } from '../modules/profiles/persistence.errors.js';
import { IngestionError } from '../modules/ingestion/ingestion.errors.js';

export default function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  const candidate = error.statusCode ?? error.status;
  const validation = error instanceof ZodError || error.type === 'entity.parse.failed';
  const status = validation ? 400 : Number.isInteger(candidate) && candidate >= 400 && candidate <= 599 ? candidate : 500;
  const authFailure = [401, 403, 409].includes(status) && ['UNAUTHORIZED', 'FORBIDDEN', 'CONFLICT'].includes(error.code);
  const code = authFailure ? error.code : (error instanceof IngestionError || error instanceof PersistenceError) ? error.code : validation ? 'VALIDATION_ERROR' : status === 404 ? 'NOT_FOUND' : status === 413 ? 'UNSUPPORTED_INPUT' : 'INTERNAL_ERROR';
  // No raw exception messages: parsers and validators can include input data.
  const message = authFailure ? (status === 401 ? 'Invalid email, password or session.' : status === 409 ? 'An account with this email already exists.' : 'Access denied.') : (error instanceof IngestionError || error instanceof PersistenceError) ? error.message : validation ? 'Invalid request' : status === 404 ? 'Route not found' : status === 413 ? 'Request body too large' : 'Internal server error';
  const details = (error instanceof IngestionError || error instanceof PersistenceError) ? error.details ?? [] : error instanceof ZodError
    ? error.issues.map(issue => ({ path: issue.path.join('.'), message: 'Invalid value' })) : [];
  if (status >= 500) req.log?.error({ code, requestId: req.id }, 'Request failed');
  return res.status(status).json({ success: false, error: { code, message, details }, requestId: req.id });
}
