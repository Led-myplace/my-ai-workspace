import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { chatComplete } from '../nvidia';
import { getSettings } from '../settings';
import { body, fail, newId, now, parse } from '../util';

export const analytics = new Hono<AppEnv>();

const num = z.coerce.number().finite().min(0).max(1e12).default(0);
const rowSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Dates must be YYYY-MM-DD.'),
  channel: z.string().max(60).default(''),
  campaign: z.string().max(120).default(''),
  impressions: num,
  clicks: num,
  conversions: num,
  spend: num,
  revenue: num,
  engagements: num,
});
type Row = z.infer<typeof rowSchema>;

async function ownDataset(c: import('hono').Context<AppEnv>, id: string) {
  const ds = await c.env.DB.prepare('SELECT id, name, source, created_at FROM analytics_datasets WHERE id = ? AND user_id = ?')
    .bind(id, c.get('user').id)
    .first<{ id: string; name: string; source: string; created_at: number }>();
  if (!ds) fail(404, 'Dataset not found.', 'not_found');
  return ds;
}

async function insertRows(c: import('hono').Context<AppEnv>, datasetId: string, rows: Row[]) {
  const stmts = rows.map((r) =>
    c.env.DB.prepare(
      'INSERT INTO analytics_rows (id, dataset_id, date, channel, campaign, impressions, clicks, conversions, spend, revenue, engagements) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
    ).bind(newId('ar_'), datasetId, r.date, r.channel, r.campaign, r.impressions, r.clicks, r.conversions, r.spend, r.revenue, r.engagements),
  );
  for (let i = 0; i < stmts.length; i += 50) await c.env.DB.batch(stmts.slice(i, i + 50));
}

analytics.get('/datasets', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT d.id, d.name, d.source, d.created_at, COUNT(r.id) AS rows, MIN(r.date) AS first_date, MAX(r.date) AS last_date
       FROM analytics_datasets d LEFT JOIN analytics_rows r ON r.dataset_id = d.id
      WHERE d.user_id = ? GROUP BY d.id ORDER BY d.created_at DESC`,
  )
    .bind(c.get('user').id)
    .all();
  return c.json({ items: results });
});

analytics.post('/datasets', async (c) => {
  const input = parse(
    z.object({ name: z.string().trim().min(1).max(120), source: z.enum(['csv', 'manual']), rows: z.array(rowSchema).max(5000).default([]) }),
    await body(c.req),
  );
  const id = newId('ds_');
  await c.env.DB.prepare('INSERT INTO analytics_datasets (id, user_id, name, source, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(id, c.get('user').id, input.name, input.source, now())
    .run();
  if (input.rows.length) await insertRows(c, id, input.rows);
  return c.json({ id, inserted: input.rows.length }, 201);
});

/** Demo data is always stored with source="demo" and labelled as such in the UI. */
analytics.post('/datasets/demo', async (c) => {
  const id = newId('ds_');
  await c.env.DB.prepare("INSERT INTO analytics_datasets (id, user_id, name, source, created_at) VALUES (?, ?, 'DEMO DATA (not real results)', 'demo', ?)")
    .bind(id, c.get('user').id, now())
    .run();
  const rows: Row[] = [];
  const channels = [
    { channel: 'Instagram', campaign: 'Demo Spring Launch', base: 4000 },
    { channel: 'LinkedIn', campaign: 'Demo B2B Leads', base: 1800 },
    { channel: 'Google Ads', campaign: 'Demo Search Brand', base: 2500 },
  ];
  const today = new Date();
  for (let d = 44; d >= 0; d--) {
    const day = new Date(today.getTime() - d * 86400000).toISOString().slice(0, 10);
    for (const ch of channels) {
      const wave = 1 + 0.25 * Math.sin((d + ch.base) / 5);
      const impressions = Math.round(ch.base * wave * (0.8 + Math.random() * 0.4));
      const clicks = Math.round(impressions * (0.012 + Math.random() * 0.02));
      const conversions = Math.round(clicks * (0.03 + Math.random() * 0.05));
      const spend = Math.round(clicks * (0.4 + Math.random() * 0.8) * 100) / 100;
      rows.push({
        date: day, channel: ch.channel, campaign: ch.campaign, impressions, clicks, conversions, spend,
        revenue: Math.round(conversions * (20 + Math.random() * 30) * 100) / 100,
        engagements: Math.round(impressions * (0.02 + Math.random() * 0.04)),
      });
    }
  }
  await insertRows(c, id, rows);
  return c.json({ id, inserted: rows.length }, 201);
});

analytics.put('/datasets/:id', async (c) => {
  await ownDataset(c, c.req.param('id'));
  const input = parse(z.object({ name: z.string().trim().min(1).max(120) }), await body(c.req));
  await c.env.DB.prepare('UPDATE analytics_datasets SET name = ? WHERE id = ?').bind(input.name, c.req.param('id')).run();
  return c.json({ ok: true });
});

analytics.delete('/datasets/:id', async (c) => {
  await ownDataset(c, c.req.param('id'));
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM analytics_rows WHERE dataset_id = ?').bind(c.req.param('id')),
    c.env.DB.prepare('DELETE FROM analytics_datasets WHERE id = ?').bind(c.req.param('id')),
  ]);
  return c.json({ ok: true });
});

analytics.get('/datasets/:id/rows', async (c) => {
  const ds = await ownDataset(c, c.req.param('id'));
  const from = c.req.query('from') ?? '0000-00-00';
  const to = c.req.query('to') ?? '9999-99-99';
  const { results } = await c.env.DB.prepare('SELECT * FROM analytics_rows WHERE dataset_id = ? AND date >= ? AND date <= ? ORDER BY date ASC LIMIT 10000')
    .bind(ds.id, from, to)
    .all();
  return c.json({ dataset: ds, rows: results });
});

analytics.post('/datasets/:id/rows', async (c) => {
  const ds = await ownDataset(c, c.req.param('id'));
  if (ds.source === 'demo') fail(400, 'You cannot add real rows to a demo dataset. Create a manual dataset instead.', 'demo');
  const input = parse(z.object({ rows: z.array(rowSchema).min(1).max(5000) }), await body(c.req));
  await insertRows(c, ds.id, input.rows);
  return c.json({ inserted: input.rows.length });
});

analytics.delete('/datasets/:id/rows/:rowId', async (c) => {
  const ds = await ownDataset(c, c.req.param('id'));
  await c.env.DB.prepare('DELETE FROM analytics_rows WHERE id = ? AND dataset_id = ?').bind(c.req.param('rowId'), ds.id).run();
  return c.json({ ok: true });
});

analytics.post('/datasets/:id/insights', async (c) => {
  const ds = await ownDataset(c, c.req.param('id'));
  const input = parse(z.object({ from: z.string().max(10).default('0000-00-00'), to: z.string().max(10).default('9999-99-99'), question: z.string().max(1000).default('') }), await body(c.req));
  const { results } = await c.env.DB.prepare(
    `SELECT channel, campaign, SUM(impressions) i, SUM(clicks) cl, SUM(conversions) cv, SUM(spend) sp, SUM(revenue) rv, SUM(engagements) en, MIN(date) f, MAX(date) t, COUNT(*) n
       FROM analytics_rows WHERE dataset_id = ? AND date >= ? AND date <= ? GROUP BY channel, campaign`,
  )
    .bind(ds.id, input.from, input.to)
    .all<Record<string, number | string>>();
  if (!results.length) fail(400, 'No rows in the selected date range.', 'no_data');
  const table = results
    .map((r) => {
      const i = Number(r.i), cl = Number(r.cl), cv = Number(r.cv), sp = Number(r.sp), rv = Number(r.rv);
      return `${r.channel} | ${r.campaign} | rows ${r.n} | ${r.f}..${r.t} | impressions ${i} | clicks ${cl} | CTR ${i ? ((cl / i) * 100).toFixed(2) : '0'}% | conversions ${cv} | CVR ${cl ? ((cv / cl) * 100).toFixed(2) : '0'}% | spend ${sp.toFixed(2)} | revenue ${rv.toFixed(2)} | ROAS ${sp ? (rv / sp).toFixed(2) : 'n/a'} | engagements ${r.en}`;
    })
    .join('\n');
  const label =
    ds.source === 'demo'
      ? 'IMPORTANT: This is DEMO data generated by the app, not real campaign results. Begin your answer with a bold note saying the insights are based on demo data.'
      : `This data was ${ds.source === 'csv' ? 'imported from a CSV' : 'entered manually'} by the user.`;
  const s = await getSettings(c.env, c.get('user').id);
  const r = await chatComplete(
    c.env,
    [
      { role: 'system', content: 'You are a marketing analyst. Use ONLY the aggregated figures provided; do not invent numbers. Give insights, anomalies, comparisons, and 5 concrete recommendations. Markdown.' },
      { role: 'user', content: `${label}\nDataset: ${ds.name}. Date range: ${input.from} to ${input.to}.\n\nAggregated data:\n${table}${input.question ? `\n\nSpecific question: ${input.question}` : ''}` },
    ],
    { model: s.ai.model || undefined, temperature: 0.3, maxTokens: Math.max(1200, s.ai.maxTokens) },
  );
  return c.json({ output: r.content, model: r.model, notice: r.notice ?? null, dataSource: ds.source, source: 'ai_generated', generatedAt: new Date().toISOString() });
});
