import crypto from 'node:crypto';
import { promisify } from 'node:util';
const scrypt=promisify(crypto.scrypt);
import { Buffer } from 'node:buffer';
import { User } from '../../models/user.js';
import { signJwt } from './jwt.js';
import { verifyGoogleIdToken } from './google.client.js';

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = (await scrypt(password,salt,64)).toString('hex');
  return `${salt}:${derived}`;
}

async function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const derived = await scrypt(password,salt,64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  return derived.length === keyBuf.length && crypto.timingSafeEqual(derived, keyBuf);
}

function normalizeRole(role) {
  return role === 'doctor' ? 'doctor' : 'patient';
}

function sanitizeUser(user) {
  return {
    id: String(user._id ?? user.id),
    email: user.email,
    name: user.name,
    avatarUrl: user.avatarUrl ?? null,
    provider: user.provider,
    role: normalizeRole(user.role),
  };
}

export class AuthService {
  constructor({
    userModel = User,
    jwtSecret = process.env.JWT_SECRET,
    jwtExpiresInSeconds = Number(process.env.JWT_EXPIRES_IN_SECONDS) || 604800,
    googleClientId = process.env.GOOGLE_CLIENT_ID,
    fetchImpl = globalThis.fetch,
  } = {}) {
    this.userModel = userModel;
    this.jwtSecret = jwtSecret;
    this.jwtExpiresInSeconds = jwtExpiresInSeconds;
    this.googleClientId = googleClientId;
    this.fetchImpl = fetchImpl;
  }

  _checkConfig() { if(!this.jwtSecret || this.jwtSecret.length<32 || !Number.isSafeInteger(this.jwtExpiresInSeconds) || this.jwtExpiresInSeconds<1) throw Object.assign(new Error('Invalid signing configuration'),{status:503}); }

  _issueToken(user) {
    return signJwt(
      {
        sub: String(user._id ?? user.id),
        email: user.email,
        name: user.name,
        provider: user.provider,
        role: normalizeRole(user.role),
      },
      this.jwtSecret,
      { expiresInSeconds: this.jwtExpiresInSeconds }
    );
  }

  async registerLocal({ email, password, name, role }) {
    this._checkConfig();
    const cleanEmail = email.trim().toLowerCase();
    const existing = await this.userModel.findOne({ email: cleanEmail });
    if (existing) {
      const err = new Error('An account with this email already exists.');
      err.status = 409;
      err.code = 'CONFLICT';
      throw err;
    }

    const user = await this.userModel.create({
      email: cleanEmail,
      name: name.trim(),
      passwordHash: await hashPassword(password),
      provider: 'local',
      role: normalizeRole(role),
    });

    return {
      user: sanitizeUser(user),
      token: this._issueToken(user),
    };
  }

  async loginLocal({ email, password }) {
    this._checkConfig();
    const cleanEmail = email.trim().toLowerCase();
    const user = await this.userModel.findOne({ email: cleanEmail });
    if (!user || !await verifyPassword(password, user.passwordHash)) {
      const err = new Error('Invalid email or password.');
      err.status = 401;
      err.code = 'UNAUTHORIZED';
      throw err;
    }

    return {
      user: sanitizeUser(user),
      token: this._issueToken(user),
    };
  }

  async loginWithGoogle({ idToken, role }) {
    this._checkConfig();
    const profile = await verifyGoogleIdToken(idToken, {
      clientId: this.googleClientId,
      fetchImpl: this.fetchImpl,
    });

    let user = await this.userModel.findOne({ email: profile.email });
    if (!user) {
      user = await this.userModel.create({
        email: profile.email,
        name: profile.name,
        avatarUrl: profile.avatarUrl,
        googleId: profile.googleId,
        provider: 'google',
        role: normalizeRole(role),
      });
    } else if(user.googleId&&user.googleId!==profile.googleId){throw Object.assign(new Error('Google identity mismatch'),{status:401,code:'UNAUTHORIZED'});
    } else if (!user.googleId) {
      user.googleId = profile.googleId;
      user.avatarUrl = user.avatarUrl ?? profile.avatarUrl;
      user.provider = user.provider === 'local' ? 'both' : 'google';
      await user.save();
    }

    return {
      user: sanitizeUser(user),
      token: this._issueToken(user),
    };
  }

  async getUserById(userId) {
    const user = await this.userModel.findById(userId);
    if (!user) {
      const err = new Error('User not found.');
      err.status = 404;
      err.code = 'NOT_FOUND';
      throw err;
    }
    return sanitizeUser(user);
  }
}
