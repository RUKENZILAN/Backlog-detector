import express, { type ErrorRequestHandler } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { HttpError, type Service } from '../core/service.ts';
import { RULES } from '../core/types.ts';

export function createApp(service: Service, opts: { token?: string; staticDir?: string } = {}) {
  const app = express();
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' });
    // Token yoksa yalnızca localhost adıyla erişilir (DNS rebinding'e karşı).
    if (!opts.token && !['localhost', '127.0.0.1'].includes(req.hostname)) return void res.status(403).json({ error: 'Geçersiz Host.' });
    next();
  });
  if (opts.staticDir) app.use(express.static(opts.staticDir));

  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (opts.token) {
      const got = Buffer.from(req.get('authorization') ?? '');
      const want = Buffer.from(`Bearer ${opts.token}`);
      if (got.length !== want.length || !timingSafeEqual(got, want)) return void res.status(401).json({ error: 'Yetkisiz.' });
    }
    if (req.method === 'POST') {
      const origin = req.get('origin');
      // JSON zorunluluğu ve Origin denetimi, başka sitenin onay göndermesini engeller.
      if (!req.is('application/json') || (origin && new URL(origin).host !== req.get('host'))) {
        return void res.status(403).json({ error: 'İstek reddedildi.' });
      }
    }
    next();
  }, express.json({ limit: '10kb' }));

  app.get('/api/report', async (_req, res) => {
    if (!service.report()) await service.scan();
    res.json(service.report());
  });
  app.post('/api/scan', async (_req, res) => {
    await service.scan();
    res.json(service.report());
  });
  app.post('/api/findings/:id/approve', async (req, res) => {
    const { suggestion } = z.object({ suggestion: z.string().max(500).optional() }).parse(req.body);
    await service.approve(req.params.id, suggestion);
    res.json(service.report());
  });
  app.post('/api/findings/:id/reject', async (req, res) => {
    await service.reject(req.params.id);
    res.json(service.report());
  });
  app.post('/api/rules/:rule', async (req, res) => {
    const { muted } = z.object({ muted: z.boolean() }).parse(req.body);
    await service.setMuted(z.enum(RULES).parse(req.params.rule), muted);
    res.json(service.report());
  });

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    const status = err instanceof HttpError ? err.status : err instanceof z.ZodError ? 400 : 502;
    console.error(err instanceof Error ? err.message : err);
    res.status(status).json({ error: status === 400 ? 'Geçersiz istek.' : err.message });
  };
  app.use(onError);
  return app;
}
