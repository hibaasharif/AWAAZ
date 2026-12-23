import { Router } from 'express';
import { z } from 'zod';
import { parse } from '../../platform/validate';
import * as S from '../../platform/schemas';
import * as r from './report.service';

export const reportRouter = Router();
reportRouter.get('/daily-sales', async (req, res) => { res.json(await r.dailySales(parse(z.object({ date: S.isoDate.optional() }), req.query).date)); });
reportRouter.get('/pending-dues', async (req, res) => { res.json(await r.pendingDues(parse(z.object({ limit: S.limit }), req.query).limit)); });
reportRouter.get('/best-customers', async (req, res) => {
  const q = parse(z.object({ period: z.enum(['today', 'week', 'month', 'all']).default('month'), limit: z.coerce.number().int().min(1).max(20).default(5) }), req.query);
  res.json(await r.bestCustomers(q.period, q.limit));
});
reportRouter.get('/inventory', async (_req, res) => { res.json(await r.inventoryReport()); });
reportRouter.get('/daily-summary', async (req, res) => { res.json(await r.dailySummary(parse(z.object({ date: S.isoDate.optional() }), req.query).date)); });
reportRouter.get('/trend', async (req, res) => {
  const { days } = parse(z.object({ days: z.coerce.number().int().min(3).max(30).default(7) }), req.query);
  res.json(await r.salesTrend(days));
});

export const dashboardRouter = Router();
dashboardRouter.get('/summary', async (_req, res) => {
  const out = await r.dashboardSummary();
  // Visible in the browser's network tab: which tiles came from Redis and how long each took.
  res.set('X-Cache', `sales=${out.cache.sales.status}, dues=${out.cache.dues.status}`);
  res.set('Server-Timing', `sales;desc="${out.cache.sales.status}";dur=${out.cache.sales.ms}, dues;desc="${out.cache.dues.status}";dur=${out.cache.dues.ms}`);
  res.json(out);
});
