export default function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    return next(error);
  }

  const candidate = error.statusCode ?? error.status;
  const status = Number.isInteger(candidate) && candidate >= 400 && candidate <= 599
    ? candidate
    : 500;

  if (status >= 500) {
    console.error('Request failed:', error);
  }

  const message = status >= 500 && process.env.NODE_ENV === 'production'
    ? 'Internal server error'
    : error.message || 'Internal server error';

  res.status(status).json({ error: { message } });
}
