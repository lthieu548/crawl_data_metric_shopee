import express, { type Request, type Response } from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import type { CrawlConfig } from '../types/index.js';
import { CrawlOrchestrator } from '../crawler/crawl-orchestrator.js';

export function createApiServer(orchestrator: CrawlOrchestrator, rootDir: string) {
  const app = express();
  app.use(cors());
  app.use(express.json());

  // SSE clients
  const sseClients = new Set<Response>();

  const broadcast = (event: string, data: unknown) => {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of sseClients) {
      res.write(payload);
    }
  };

  orchestrator.on('state', (snapshot) => broadcast('state', snapshot));
  orchestrator.on('log', (logPayload) => broadcast('log', logPayload));

  app.get('/api/events', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    sseClients.add(res);
    res.write(`event: state\ndata: ${JSON.stringify(orchestrator.getStatusSnapshot())}\n\n`);

    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 20_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
    });
  });

  app.get('/api/status', async (_req: Request, res: Response) => {
    await orchestrator.browserManager.checkOpenAsync();
    res.json(orchestrator.getStatusSnapshot());
  });

  app.get('/api/jobs', async (_req: Request, res: Response) => {
    try {
      const jobs = await orchestrator.storage.listJobs();
      res.json({ jobs });
    } catch (err: unknown) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/jobs/:jobId', async (req: Request, res: Response) => {
    try {
      const jobId = String(req.params.jobId);
      const job = await orchestrator.storage.loadJobState(jobId);
      if (!job) {
        res.status(404).json({ error: 'Job not found' });
        return;
      }
      const queue = await orchestrator.storage.loadQueue(jobId);
      const products = await orchestrator.storage.loadAllProducts(jobId);
      const errors = await orchestrator.storage.loadErrors(jobId);
      res.json({ job, queue, products, errors });
    } catch (err: unknown) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/jobs/:jobId/products/:productKey', async (req: Request, res: Response) => {
    try {
      const jobId = String(req.params.jobId);
      const productKey = String(req.params.productKey);
      const job = await orchestrator.storage.loadJobState(jobId);
      if (!job) {
        res.status(404).json({ error: 'Job not found' });
        return;
      }

      const [product, queue, searchResults] = await Promise.all([
        orchestrator.storage.loadProduct(jobId, productKey),
        orchestrator.storage.loadQueue(jobId),
        orchestrator.storage.loadSearchResults(jobId),
      ]);

      const queueItem = queue.find((q) => q.key === productKey) ?? null;
      const cardFromQueue = queueItem?.card ?? null;
      const cardFromSearch =
        searchResults.find((s) => {
          const key = s.shop_id && s.product_id ? `${s.shop_id}_${s.product_id}` : null;
          return key === productKey || s.normalized_url === queueItem?.normalized_url;
        }) ?? null;
      const card = cardFromQueue ?? cardFromSearch;

      const hasDetail = Boolean(product);
      const hasCard = Boolean(card);
      res.json({
        found: hasDetail || hasCard,
        product: product ?? null, // backward compat
        detail: product ?? null,
        card,
        meta: {
          has_detail_file: hasDetail,
          has_card_snapshot: hasCard,
          queue_status: queueItem?.status ?? null,
        },
      });
    } catch (err: unknown) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/jobs/:jobId', async (req: Request, res: Response) => {
    try {
      const jobId = String(req.params.jobId);
      await orchestrator.deleteJob(jobId);
      res.json({ ok: true });
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/browser/open', async (req: Request, res: Response) => {
    try {
      const profileDir = req.body?.profileDir as string | undefined;
      const result = await orchestrator.openBrowser(profileDir);
      res.json(result);
    } catch (err: unknown) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/crawl/start', async (req: Request, res: Response) => {
    try {
      const config = (req.body?.config ?? {}) as Partial<CrawlConfig>;
      const job = await orchestrator.startNewJob(config);
      res.json({ ok: true, job });
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/crawl/pause', async (_req: Request, res: Response) => {
    try {
      await orchestrator.pause();
      res.json({ ok: true });
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/crawl/resume', async (req: Request, res: Response) => {
    try {
      const jobId = req.body?.jobId as string | undefined;
      await orchestrator.resume(jobId);
      res.json({ ok: true });
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/crawl/stop', async (_req: Request, res: Response) => {
    try {
      await orchestrator.stop();
      res.json({ ok: true });
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/crawl/retry-failed', async (req: Request, res: Response) => {
    try {
      const jobId = req.body?.jobId as string | undefined;
      await orchestrator.retryFailed(jobId);
      res.json({ ok: true });
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/jobs/:jobId/logs', async (req: Request, res: Response) => {
    try {
      const jobId = String(req.params.jobId);
      const limit = Number(req.query.limit ?? 300);
      const logs = await orchestrator.storage.loadLogs(jobId, limit);
      res.json({ logs });
    } catch (err: unknown) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/jobs/:jobId/export', async (req: Request, res: Response) => {
    try {
      const jobId = String(req.params.jobId);
      const { payload } = await orchestrator.exporter.exportJob(jobId);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="shopee-${jobId}-products.json"`,
      );
      res.send(JSON.stringify(payload, null, 2));
    } catch (err: unknown) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // Serve built frontend in production if available
  const frontendDist = path.join(rootDir, 'frontend', 'dist');
  if (fs.existsSync(frontendDist)) {
    app.use(express.static(frontendDist));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(frontendDist, 'index.html'));
    });
  }

  return app;
}
