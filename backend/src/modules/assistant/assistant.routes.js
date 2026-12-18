import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { persistenceModels } from '../../models/persistence.js';
import { analysisModels } from '../../models/analysis.js';
import { assistantModels } from '../../models/assistant.js';
import { analysisService } from '../analysis/analysis.service.js';
import { sendSuccess } from '../../utils/responses.js';
import { assertInput } from '../profiles/persistence.errors.js';
import { buildCaseRagContext } from './caseContextBuilder.js';
import { retrieveRelevantChunks } from './ragRetriever.js';
import { generateRagResponse } from './ragResponder.js';

const chatBodySchema = z
  .object({
    message: z.string().trim().min(1).max(2000),
    analysisId: z.string().regex(/^analysis:[0-9a-f-]{36}$/).nullable().optional(),
    history: z
      .array(
        z.object({
          role: z.enum(['user', 'assistant']),
          content: z.string().max(4000),
        })
      )
      .max(20)
      .optional(),
  })
  .strict();

export function createAssistantRouter({
  persistence = persistenceModels(),
  analysisSvc,
  models,
} = {}) {
  const router = Router();
  const svc = analysisSvc ?? analysisService(persistence, { models: analysisModels(persistence.Case.db) });
  const threadModels = models ?? assistantModels(persistence.Case.db);

  router.get('/cases/:caseId/context', async (req, res, next) => {
    try {
      const analysisId = typeof req.query.analysisId === 'string' && req.query.analysisId ? req.query.analysisId : null;
      const ctx = await buildCaseRagContext({
        caseId: req.params.caseId,
        ownerId: req.user.userId,
        analysisId,
        persistence,
        analysisSvc: svc,
      });

      return sendSuccess(req, res, {
        summary: ctx.summary,
        suggestedPrompts: ctx.suggestedPrompts,
        indexedChunksPreview: ctx.chunks.slice(0, 12).map((c) => ({
          chunkId: c.chunkId,
          category: c.category,
          title: c.title,
        })),
      });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/cases/:caseId/history', async (req, res, next) => {
    try {
      const exists = await persistence.Case.exists({ caseId: req.params.caseId, ownerId: req.user.userId });
      assertInput(exists, 'Resource not found', 404, 'NOT_FOUND');

      const thread = await threadModels.AssistantThread.findOne({
        caseId: req.params.caseId,
        ownerId: req.user.userId,
      }).lean();

      return sendSuccess(req, res, {
        caseId: req.params.caseId,
        messages: thread?.messages || [],
      });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/cases/:caseId/history', async (req, res, next) => {
    try {
      const exists = await persistence.Case.exists({ caseId: req.params.caseId, ownerId: req.user.userId });
      assertInput(exists, 'Resource not found', 404, 'NOT_FOUND');

      await threadModels.AssistantThread.deleteOne({
        caseId: req.params.caseId,
        ownerId: req.user.userId,
      });

      return sendSuccess(req, res, { caseId: req.params.caseId, cleared: true });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/cases/:caseId/chat', async (req, res, next) => {
    try {
      const parsed = chatBodySchema.safeParse(req.body ?? {});
      assertInput(parsed.success, 'Invalid assistant chat payload', 400, 'VALIDATION_ERROR');

      const { message, analysisId = null, history = [] } = parsed.data;
      const ctx = await buildCaseRagContext({
        caseId: req.params.caseId,
        ownerId: req.user.userId,
        analysisId,
        persistence,
        analysisSvc: svc,
      });

      let priorHistory = history;
      if (!priorHistory.length) {
        const existingThread = await threadModels.AssistantThread.findOne({
          caseId: req.params.caseId,
          ownerId: req.user.userId,
        })
          .select({ messages: { $slice: -6 } })
          .lean();
        if (existingThread?.messages?.length) {
          priorHistory = existingThread.messages.map((m) => ({ role: m.role, content: m.content }));
        }
      }

      const retrieved = retrieveRelevantChunks(ctx.chunks, message, {
        topK: 6,
        history: priorHistory,
      });

      const role = req.user.role === 'doctor' ? 'doctor' : 'patient';
      const generated = await generateRagResponse({
        query: message,
        context: ctx,
        retrieved,
        role,
        history: priorHistory,
      });

      const userMsg = {
        messageId: `msg_${randomUUID()}`,
        role: 'user',
        content: message,
        analysisId: ctx.summary.analysisId,
        citations: [],
        retrievedChunksCount: 0,
        totalIndexedChunks: ctx.chunks.length,
        responderMode: null,
        suggestedFollowUps: [],
        createdAt: new Date(),
      };

      const assistantMsg = {
        messageId: `msg_${randomUUID()}`,
        role: 'assistant',
        content: generated.answer,
        analysisId: ctx.summary.analysisId,
        citations: generated.citations,
        retrievedChunksCount: retrieved.length,
        totalIndexedChunks: ctx.chunks.length,
        responderMode: generated.responderMode,
        suggestedFollowUps: ctx.suggestedPrompts.slice(0, 3),
        createdAt: new Date(),
      };

      await threadModels.AssistantThread.findOneAndUpdate(
        { caseId: req.params.caseId, ownerId: req.user.userId },
        {
          $push: {
            messages: {
              $each: [userMsg, assistantMsg],
              $slice: -40,
            },
          },
        },
        { upsert: true, returnDocument: 'after' }
      );

      return sendSuccess(req, res, {
        caseId: req.params.caseId,
        userMessage: userMsg,
        assistantMessage: assistantMsg,
        contextSummary: ctx.summary,
        role,
      });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
