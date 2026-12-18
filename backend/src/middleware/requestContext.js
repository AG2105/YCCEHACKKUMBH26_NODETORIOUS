import { randomUUID } from 'node:crypto';
import pinoHttp from 'pino-http';
import { logger } from '../config/logger.js';

export const requestContext = pinoHttp({
  logger,
  genReqId(req, res) {
    const supplied = req.headers['x-request-id'];
    const id = typeof supplied === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(supplied)
      ? supplied : randomUUID();
    res.setHeader('X-Request-ID', id);
    return id;
  },
  wrapSerializers: false,
  serializers: {
    req: req => ({ id: req.id, method: req.method }),
    res: res => ({ statusCode: res.statusCode }),
    err: () => ({ code: 'REQUEST_FAILED' }),
  },
  customSuccessMessage: () => 'Request completed',
  customErrorMessage: () => 'Request failed',
});
