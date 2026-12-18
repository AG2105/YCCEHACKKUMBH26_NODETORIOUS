import { verifyJwt } from './jwt.js';

export function requireAuth({ secret = process.env.JWT_SECRET } = {}) {
  return (req, _res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      const err = new Error('Authentication required');
      err.status = 401;
      err.code = 'UNAUTHORIZED';
      return next(err);
    }

    const token = authHeader.slice(7).trim();
    const payload = verifyJwt(token, secret);
    if (!payload) {
      const err = new Error('Invalid or expired token');
      err.status = 401;
      err.code = 'UNAUTHORIZED';
      return next(err);
    }

    req.user = {
      userId: payload.sub,
      email: payload.email,
      name: payload.name,
      provider: payload.provider,
      role: payload.role === 'doctor' ? 'doctor' : 'patient',
    };
    return next();
  };
}
