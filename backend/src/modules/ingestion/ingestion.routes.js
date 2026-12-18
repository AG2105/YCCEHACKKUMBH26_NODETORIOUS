import { Router } from 'express';
import { uploadMiddleware } from './upload/upload.middleware.js';
import { ingestionController } from './ingestion.controller.js';
export function ingestionRoutes(config={}) {const router=Router();for(const action of ['inspect','normalize'])router.post(`/${action}`,uploadMiddleware(config),ingestionController(action,config));return router;}
