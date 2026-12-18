import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { signJwt } from '../src/modules/auth/jwt.js';
const secret='synthetic-test-secret-not-used-in-production';
function users(){const records=[];return {findOne:async({email})=>records.find(r=>r.email===email),findById:async id=>records.find(r=>r._id===id),create:async r=>{const user={...r,_id:String(records.length+1)};records.push(user);return user;}};}
describe('authenticated frontend API boundary',()=>{
  const build=()=>createApp({authRequired:true,auth:{jwtSecret:secret,authService:new AuthService({jwtSecret:secret,userModel:users()})},databaseState:()=>1});
  it('keeps health public and requires authentication on clinical data routes',async()=>{
    const app=build();expect((await request(app).get('/api/v1/health')).status).toBe(200);
    for(const url of ['/api/v1/cases','/api/v1/profiles/profile:00000000-0000-0000-0000-000000000000','/api/v1/evidence/contracts'])expect((await request(app).get(url)).status).toBe(401);
  });
  it('registers, signs in and restores a session with bearer credentials',async()=>{
    const app=build();const body={name:'Synthetic Researcher',email:'test@example.org',password:'SyntheticPass123!'};
    const registration=await request(app).post('/api/v1/auth/register').send(body);expect(registration.status).toBe(201);expect(registration.body.data.user).not.toHaveProperty('passwordHash');
    const login=await request(app).post('/api/v1/auth/login').send({email:body.email,password:body.password});expect(login.status).toBe(200);
    const me=await request(app).get('/api/v1/auth/me').set('Authorization',`Bearer ${login.body.data.token}`);expect(me.body.data.user.email).toBe(body.email);
    expect((await request(app).get('/api/v1/evidence/contracts').set('Authorization',`Bearer ${login.body.data.token}`)).status).toBe(200);
  });
  it('returns meaningful login/duplicate-account errors and rejects expired tokens',async()=>{
    const app=build();const body={name:'Test',email:'test@example.org',password:'SyntheticPass123!'};
    await request(app).post('/api/v1/auth/register').send(body);
    const duplicate=await request(app).post('/api/v1/auth/register').send(body);expect(duplicate.status).toBe(409);expect(duplicate.body.error.code).toBe('CONFLICT');
    const wrong=await request(app).post('/api/v1/auth/login').send({email:body.email,password:'wrong'});expect(wrong.status).toBe(401);expect(wrong.body.error.code).toBe('UNAUTHORIZED');
    const expired=signJwt({sub:'1'},secret,{expiresInSeconds:1});const clock=vi.spyOn(Date,'now').mockReturnValue(Date.now()+2000);
    try{expect((await request(app).get('/api/v1/evidence/contracts').set('Authorization',`Bearer ${expired}`)).status).toBe(401);}finally{clock.mockRestore();}
  });
  it('does not create an account when authentication is unconfigured',async()=>{
    let created=false;const service=new AuthService({jwtSecret:'',userModel:{create:async()=>{created=true;}}});
    await expect(service.registerLocal({email:'test@example.org',name:'Test',password:'test-password'})).rejects.toMatchObject({status:503});expect(created).toBe(false);
  });
});
