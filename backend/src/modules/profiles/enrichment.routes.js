import { Router } from 'express';
import { profileService } from './profiles.service.js';
import { ProteinsService } from '../proteins/proteins.service.js';
import { buildGenomeBrowserTracks } from '../genome-browser/genomeBrowser.service.js';
import { sendSuccess } from '../../utils/responses.js';
export function enrichmentRoutes(models) {
 const router=Router(),profiles=profileService(models),proteins=new ProteinsService();
 router.get('/profiles/:profileId/proteins',async(req,res)=>{const p=await profiles.getCanonicalMutationProfile(req.params.profileId,{maxRecords:1000});sendSuccess(req,res,await proteins.mapMutationsAcrossGenes(p.mutations));});
 router.get('/profiles/:profileId/genome-browser',async(req,res)=>{const p=await profiles.getCanonicalMutationProfile(req.params.profileId,{maxRecords:10000});sendSuccess(req,res,{tracks:p.sampleMetadata.map(s=>buildGenomeBrowserTracks({sampleId:s.sampleId,genomeBuild:s.genomeBuild,annotatedMutations:p.mutations.filter(m=>m.sampleId===s.sampleId)})),warnings:['Coordinates derive from the stored profile; no new severity or conformation inference']});});
 return router;
}
