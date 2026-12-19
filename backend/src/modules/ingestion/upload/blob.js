import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { get } from '@vercel/blob';
import { handleUpload } from '@vercel/blob/client';
import { z } from 'zod';
import { signJwt, verifyJwt } from '../../auth/jwt.js';
import { ingestionLimits } from '../ingestion.constants.js';
import { IngestionError } from '../ingestion.errors.js';
import { sendSuccess } from '../../../utils/responses.js';

const audience = 'helixa-upload';
const fileSchema = z.object({ name: z.string().min(1).max(240), size: z.number().int().positive() }).strict();
const extension = /\.(maf(?:\.gz)?|vcf(?:\.gz)?|csv|tsv)$/i;

export function readUploadTicket(ticket, userId) {
  const value = verifyJwt(ticket, process.env.JWT_SECRET, { audience });
  if (!value || value.sub !== userId || typeof value.pathname !== 'string'
      || !value.pathname.startsWith(`uploads/${encodeURIComponent(userId)}/`)
      || !Number.isSafeInteger(value.size) || value.size < 1
      || typeof value.name !== 'string' || !extension.test(value.name)) {
    throw new IngestionError('Invalid, expired or inaccessible upload ticket', 403, 'FORBIDDEN');
  }
  return value;
}

export function blobUploadRoutes() {
  const router = Router();
  router.get('/config', (req, res) => sendSuccess(req, res, {
    direct: process.env.VERCEL === '1', maximumSizeInBytes: ingestionLimits().fileBytes,
  }));
  router.post('/prepare', (req, res) => {
    const file = fileSchema.parse(req.body);
    if (!extension.test(file.name)) throw new IngestionError('Unsupported file extension', 400);
    if (file.size > ingestionLimits().fileBytes) throw new IngestionError('File exceeds upload limit', 413);
    const name = file.name.replace(/[^A-Za-z0-9_.-]/g, '_');
    const pathname = `uploads/${encodeURIComponent(req.user.userId)}/${randomUUID()}/${name}`;
    const ticket = signJwt({ sub: req.user.userId, pathname, name, size: file.size }, process.env.JWT_SECRET,
      { audience, expiresInSeconds: 3600 });
    sendSuccess(req, res, { pathname, ticket });
  });
  router.post('/token', async (req, res) => {
    const response = await handleUpload({
      body: req.body, request: req,
      onBeforeGenerateToken: async (pathname, ticket) => {
        const value = readUploadTicket(ticket, req.user.userId);
        if (value.pathname !== pathname) throw new IngestionError('Upload path does not match ticket', 403);
        return { maximumSizeInBytes: Math.min(value.size, ingestionLimits().fileBytes),
          addRandomSuffix: false, allowOverwrite: false, validUntil: Date.now() + 3600000,
          ttlDays: 1 };
      },
    });
    // Blob's SDK expects its own protocol, rather than the application's envelope.
    res.json(response);
  });
  return router;
}

export async function downloadUpload(descriptor, userId, destination, maxBytes, getBlob = get) {
  const value = readUploadTicket(descriptor?.ticket, userId);
  if (value.size > maxBytes) throw new IngestionError('File exceeds upload limit', 413);
  const result = await getBlob(value.pathname, { access: 'private', useCache: false });
  if (!result || result.statusCode !== 200 || !result.stream) {
    throw new IngestionError('Uploaded file is unavailable; upload it again', 404);
  }
  let bytes = 0;
  const bounded = new Transform({ transform(chunk, _encoding, callback) {
    bytes += chunk.length;
    callback(bytes > value.size || bytes > maxBytes
      ? new IngestionError('Uploaded file exceeds declared size', 413) : null, chunk);
  } });
  await pipeline(Readable.fromWeb(result.stream), bounded, createWriteStream(destination, { flags: 'wx' }));
  if (bytes !== value.size) throw new IngestionError('Uploaded file size differs from declaration', 400);
  return { path: destination, originalname: value.name, size: bytes };
}
