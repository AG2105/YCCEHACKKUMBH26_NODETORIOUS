// Existing API regression tests now exercise the authenticated boundary.
import supertest from 'supertest';
import { createApp } from '../../src/app.js';
import { signJwt } from '../../src/modules/auth/jwt.js';
export const TEST_OWNER='integration-test-owner';
export const TEST_SECRET='synthetic-integration-test-signing-secret-32';
export const authorization=`Bearer ${signJwt({sub:TEST_OWNER},TEST_SECRET)}`;
export function createTestApp(options={}) {return createApp({...options,auth:{jwtSecret:TEST_SECRET,...options.auth}});}
export default function request(app) {
 const agent=supertest(app);
 for(const verb of ['get','post','patch','delete','put']){const original=agent[verb].bind(agent);agent[verb]=(...args)=>original(...args).set('Authorization',authorization);}
 return agent;
}
