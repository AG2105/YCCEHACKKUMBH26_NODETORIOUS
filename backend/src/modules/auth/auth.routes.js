import { authRateLimit } from './rateLimit.js';
import { Router } from 'express';
import { z } from 'zod';
import { sendSuccess } from '../../utils/responses.js';
import { AuthService } from './auth.service.js';
import { requireAuth } from './auth.middleware.js';

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(256),
  name: z.string().min(1).max(120),
  role: z.enum(['patient', 'doctor']).optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1).max(16384),
});

const googleSchema = z.object({
  idToken: z.string().min(1).max(16384),
  role: z.enum(['patient', 'doctor']).optional(),
});

function validationError(issues) {
  const err = new Error('Invalid authentication payload');
  err.status = 400;
  err.code = 'VALIDATION_ERROR';
  err.details = issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }));
  return err;
}

export function createAuthRouter({
  authService = new AuthService(),
  jwtSecret = process.env.JWT_SECRET,
} = {}) {
  const router = Router();
  router.use(authRateLimit());

  router.post('/register', async (req, res, next) => {
    try {
      const parsed = registerSchema.safeParse(req.body);
      if (!parsed.success) return next(validationError(parsed.error.issues));
      const result = await authService.registerLocal(parsed.data);
      return sendSuccess(req, res, result, 201);
    } catch (err) {
      return next(err);
    }
  });

  router.post('/login', async (req, res, next) => {
    try {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) return next(validationError(parsed.error.issues));
      const result = await authService.loginLocal(parsed.data);
      return sendSuccess(req, res, result, 200);
    } catch (err) {
      return next(err);
    }
  });

  router.post('/google', async (req, res, next) => {
    try {
      const parsed = googleSchema.safeParse(req.body);
      if (!parsed.success) return next(validationError(parsed.error.issues));
      const result = await authService.loginWithGoogle(parsed.data);
      return sendSuccess(req, res, result, 200);
    } catch (err) {
      return next(err);
    }
  });

  router.get('/me', requireAuth({ secret: jwtSecret }), async (req, res, next) => {
    try {
      const user = await authService.getUserById(req.user.userId);
      return sendSuccess(req, res, { user }, 200);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
