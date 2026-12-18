import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { signJwt, verifyJwt } from '../src/modules/auth/jwt.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { createAuthRouter } from '../src/modules/auth/auth.routes.js';

const TEST_SECRET = 'synthetic-test-jwt-secret-at-least-32-bytes';

function createInMemoryUserModel() {
  const users = [];
  let seq = 1;
  return {
    async findOne({ email }) {
      return users.find((u) => u.email === email) ?? null;
    },
    async findById(id) {
      return users.find((u) => u._id === id) ?? null;
    },
    async create(doc) {
      const record = {
        _id: `user_${seq++}`,
        ...doc,
        async save() {
          return this;
        },
      };
      users.push(record);
      return record;
    },
  };
}

describe('JWT utility', () => {
  it('signs and verifies HS256 tokens and rejects tampered tokens', () => {
    const token = signJwt({ sub: 'user_1', email: 'a@b.com' }, TEST_SECRET, {
      expiresInSeconds: 60,
    });
    const decoded = verifyJwt(token, TEST_SECRET);
    expect(decoded.sub).toBe('user_1');
    expect(verifyJwt(`${token}x`, TEST_SECRET)).toBeNull();
    expect(verifyJwt(token, 'wrong-secret')).toBeNull();
  });
});

describe('Auth Express router (JWT + Google)', () => {
  function buildTestApp({ fetchImpl = globalThis.fetch } = {}) {
    const authService = new AuthService({
      userModel: createInMemoryUserModel(),
      jwtSecret: TEST_SECRET,
      googleClientId: 'test-google-client-id',
      fetchImpl,
    });

    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.id = 'test-req-auth';
      next();
    });
    app.use('/api/v1/auth', createAuthRouter({ authService, jwtSecret: TEST_SECRET }));
    app.use((err, _req, res, _next) => {
      res.status(err.status || 500).json({
        success: false,
        error: { code: err.code || 'ERROR', message: err.message },
      });
    });
    return app;
  }

  it('registers, logs in, and accesses /me with Bearer JWT', async () => {
    const app = buildTestApp();

    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'alice@example.com', password: 'password123', name: 'Alice' });
    expect(reg.status).toBe(201);
    expect(reg.body.data.token).toBeTypeOf('string');
    expect(reg.body.data.user.email).toBe('alice@example.com');

    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'alice@example.com', password: 'password123' });
    expect(login.status).toBe(200);
    expect(login.body.data.token).toBeTypeOf('string');

    const me = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${login.body.data.token}`);
    expect(me.status).toBe(200);
    expect(me.body.data.user.email).toBe('alice@example.com');
  });

  it('rejects /me without token and rejects wrong password', async () => {
    const app = buildTestApp();
    await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'bob@example.com', password: 'password123', name: 'Bob' });

    const badLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'bob@example.com', password: 'wrong' });
    expect(badLogin.status).toBe(401);

    const noAuth = await request(app).get('/api/v1/auth/me');
    expect(noAuth.status).toBe(401);
  });

  it('authenticates with Google idToken and issues JWT', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        aud: 'test-google-client-id',
        sub: 'google-sub-123',
        email: 'carol@example.com',
        email_verified: 'true',
        iss:'https://accounts.google.com', exp:Math.floor(Date.now()/1000)+300,
        name: 'Carol',
        picture: 'https://example.com/avatar.png',
      }),
    });

    const app = buildTestApp({ fetchImpl: fetchMock });
    const res = await request(app)
      .post('/api/v1/auth/google')
      .send({ idToken: 'fake-google-id-token' });

    expect(res.status).toBe(200);
    expect(res.body.data.user.provider).toBe('google');
    expect(res.body.data.user.email).toBe('carol@example.com');
    expect(res.body.data.token).toBeTypeOf('string');
  });
});
