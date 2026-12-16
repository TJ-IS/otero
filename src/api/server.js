import { getScopes, resolveScope } from '../catalog/scope.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import express from 'express';
import { json } from 'express';
import { itemsRouter } from './routes/items.js';
import { collectionsRouter } from './routes/collections.js';
import { journalsRouter } from './routes/journals.js';
import { importRouter } from './routes/import.js';
import { attachmentsRouter } from './routes/attachments.js';
import { fulltextRouter } from './routes/fulltext.js';
import { calibrateRouter } from './routes/calibrate.js';
import { crossrefRouter } from './routes/crossref.js';
import { extractRouter } from './routes/extract.js';
import { merkleRouter } from './routes/merkle.js';
import { chatRouter } from './routes/chat.js';
import { authorsRouter } from './routes/authors.js';
import { statsRouter } from './routes/stats.js';
import { authRouter } from './routes/auth.js';
import { openRouter } from './routes/open.js';
import { adminRouter } from './routes/admin.js';
import { wellKnownSkillsRouter } from './routes/wellKnownSkills.js';
import { canonicalHostRedirect } from './middleware/canonicalHost.js';
import { errorHandler } from './middleware/errorHandler.js';
import { optionalAuth, editorWriteGate, requireEditor } from './middleware/auth.js';
import { activityLogMiddleware } from './middleware/activityLog.js';
import { activityRouter } from './routes/activity.js';
import { startFullTextWorker } from '../services/fulltextWorker.js';
import { recoverSubmittingOnStartup } from '../services/fulltextService.js';
import { config } from '../config.js';

/**
 * Build the Express app. Exported for testing.
 */
export function buildApp() {
  const app = express();
  app.use(json({ limit: '5mb' }));

  app.get('/health', (_req, res) => res.json({ ok: true, version: '0.1.0' }));

  app.use(canonicalHostRedirect);

  // Agent discovery is API infrastructure; the Next.js app owns robots,
  // sitemap and llms.txt.
  app.use('/.well-known', wellKnownSkillsRouter);

  app.use('/api/auth', authRouter);
  app.use('/api', optionalAuth(), editorWriteGate, activityLogMiddleware());
  app.use('/api/activity', activityRouter);

  // Admin routes: whitelist-only. editorWriteGate lets GETs through to anyone,
  // so gate the whole admin surface (including reads) behind requireEditor —
  // these endpoints expose connection strings, storage endpoints and creds.
  app.use('/api/admin', requireEditor, adminRouter);

  app.get(
    '/api/open/v1/scopes',
    asyncHandler(async (req, res) => res.json({ defaultScope: 'ais', scopes: await getScopes() })),
  );
  app.use('/api', (req, res, next) => {
    if (
      req.path === '/open/v1/SKILL.md' ||
      !/^\/(open\/v1|items|journals|authors|stats|merkle|collections|attachments\/[^/]+\/fulltext)(?:\/|$)/i.test(
        req.path,
      )
    )
      return next();
    return resolveScope(req, res, next).catch(next);
  });
  app.use('/api/items', itemsRouter);
  app.use('/api/collections', collectionsRouter);
  app.use('/api/journals', journalsRouter);
  app.use('/api/authors', authorsRouter);
  app.use('/api/stats', statsRouter);
  app.use('/api/open/v1', openRouter);
  app.use('/api/import', importRouter);
  app.use('/api/attachments', attachmentsRouter);
  app.use('/api', fulltextRouter);
  app.use('/api', calibrateRouter);
  app.use('/api', crossrefRouter);
  app.use('/api', extractRouter);
  app.use('/api', merkleRouter);
  app.use('/api', chatRouter);

  app.use(errorHandler);

  return app;
}

/**
 * Start the REST API server. Returns the http.Server instance.
 */
export async function startServer({ port, host } = {}) {
  const app = buildApp();
  const listenPort = port ?? config.api.port;
  const listenHost = host ?? config.api.host;
  const server = app.listen(listenPort, listenHost, () => {
    console.log(`Otero API listening on http://${listenHost}:${listenPort}`);
  });
  startFullTextWorker();
  if (config.mineru.tokens.length) await recoverSubmittingOnStartup();
  return server;
}
