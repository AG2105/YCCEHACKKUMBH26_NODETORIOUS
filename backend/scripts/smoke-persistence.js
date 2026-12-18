import {isolatedMongo} from '../tests/helpers/isolatedMongo.js';
import {createApp} from '../src/app.js';
import {profileService} from '../src/modules/profiles/profiles.service.js';
import request from 'supertest';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const db=await isolatedMongo();
try{
 const app=createApp({databaseState:()=>db.connection.readyState,persistence:{models:db.models}});
 for(const path of ['/api/health','/api/v1/health'])assert.equal((await request(app).get(path)).status,200);
 const created=await request(app).post('/api/v1/cases').send({displayLabel:'SYNTHETIC isolated smoke test'});assert.equal(created.status,201);
 const caseId=created.body.data.caseId;
 const uploaded=await request(app).post(`/api/v1/cases/${caseId}/profiles`).attach('file',await readFile(new URL('../tests/fixtures/ingestion/standard.vcf',import.meta.url)),'synthetic.vcf');
 assert.equal(uploaded.status,201);
 const id=uploaded.body.data.profile.profileId;
 const page=await request(app).get(`/api/v1/profiles/${id}/mutations`);assert.equal(page.status,200);assert.equal(page.body.data.pagination.total,1);
 const canonical=await profileService(db.models).getCanonicalMutationProfile(id);assert.equal(canonical.mutations.length,1);
 assert.equal((await request(app).delete(`/api/v1/cases/${caseId}`)).body.data.status,'ARCHIVED');
 console.info('PASS: isolated MongoDB + live HTTP health, case, multipart persistence, pagination, reconstruction and archival.');
}finally{await db.close();}
