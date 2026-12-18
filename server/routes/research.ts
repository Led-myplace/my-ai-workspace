import { Hono } from 'hono';
import { z } from 'zod';
import { HTTPException } from 'hono/http-exception';
import type { AppEnv } from '../env';
import { rateLimit } from '../auth';
import { chatComplete } from '../nvidia';
import { getSettings } from '../settings';
import { body, fail, parse } from '../util';
import { fetchPage, searchDuckDuckGo, searchWikipedia, type SearchHit } from '../web';

export const research = new Hono<AppEnv>();

research.use('*', async (c, next) => {
  const rl = await rateLimit(c.env, `web:${c.get('user').id}`, 40, 60_000);
  if (!rl.ok) fail(429, `Too many research requests. Try again in ${rl.retryAfter}s.`, 'rate_limited');
  await next();
});

async function errMsg(e: unknown) {
  if (e instanceof HTTPException) {
    const j = (await e.getResponse().json().catch(() => null)) as { error?: string } | null;
    return j?.error ?? 'Request failed';
  }
  return e instanceof Error ? e.message : 'Request failed';
}

/** Live search across free public sources. Each source reports its own status. */
research.post('/search', async (c) => {
  const input = parse(z.object({ query: z.string().trim().min(2).max(300) }), await body(c.req));
  const [wiki, ddg] = await Promise.allSettled([searchWikipedia(input.query), searchDuckDuckGo(input.query)]);
  const sources = [
    { name: 'DuckDuckGo', ok: ddg.status === 'fulfilled', error: ddg.status === 'rejected' ? String(ddg.reason?.message ?? ddg.reason) : null, count: ddg.status === 'fulfilled' ? ddg.value.length : 0 },
    { name: 'Wikipedia', ok: wiki.status === 'fulfilled', error: wiki.status === 'rejected' ? String(wiki.reason?.message ?? wiki.reason) : null, count: wiki.status === 'fulfilled' ? wiki.value.length : 0 },
  ];
  const results: SearchHit[] = [...(ddg.status === 'fulfilled' ? ddg.value : []), ...(wiki.status === 'fulfilled' ? wiki.value : [])];
  return c.json({ query: input.query, results, sources, retrievedAt: new Date().toISOString(), source: 'live_retrieved' });
});

/** Retrieve a single public page (used by SEO assistant and website research). */
research.post('/page', async (c) => {
  const input = parse(z.object({ url: z.string().trim().min(4).max(2000) }), await body(c.req));
  const url = /^https?:\/\//i.test(input.url) ? input.url : `https://${input.url}`;
  const page = await fetchPage(url);
  return c.json({ page, source: 'live_retrieved' });
});

/** Fetch up to 5 sources and produce an AI research summary with numbered citations. */
research.post('/analyze', async (c) => {
  const input = parse(
    z.object({
      query: z.string().trim().min(2).max(500),
      urls: z.array(z.string().max(2000)).min(1).max(5),
      snippets: z.array(z.object({ title: z.string().max(300), url: z.string().max(2000), snippet: z.string().max(1000) })).max(12).default([]),
      depth: z.enum(['brief', 'detailed']).default('detailed'),
    }),
    await body(c.req),
  );
  const fetched = await Promise.all(
    input.urls.map(async (u) => {
      try {
        const p = await fetchPage(u);
        return { url: p.finalUrl, title: p.title || p.finalUrl, ok: true as const, text: p.text.slice(0, 7000), retrievedAt: p.retrievedAt, error: null };
      } catch (e) {
        return { url: u, title: u, ok: false as const, text: '', retrievedAt: new Date().toISOString(), error: await errMsg(e) };
      }
    }),
  );
  const good = fetched.filter((f) => f.ok);
  if (!good.length) {
    return c.json(
      { error: 'None of the selected sources could be retrieved. They may block automated access. Try other sources.', sources: fetched.map(({ text: _t, ...r }) => r) },
      502,
    );
  }
  const s = await getSettings(c.env, c.get('user').id);
  const sourceBlock = good.map((g, i) => `[${i + 1}] ${g.title} (${g.url}), retrieved ${g.retrievedAt}\n"""\n${g.text}\n"""`).join('\n\n');
  const r = await chatComplete(
    c.env,
    [
      {
        role: 'system',
        content:
          'You are a careful research analyst. Use ONLY the provided sources for factual claims and cite them inline as [1], [2]. If sources disagree or information is missing, say so. Separate "Findings from sources" and "Analysis & implications" (your own reasoning). Use Markdown.',
      },
      {
        role: 'user',
        content: `Research question: ${input.query}\nDepth: ${input.depth}.\n\nSOURCES:\n${sourceBlock}`,
      },
    ],
    { model: s.ai.model || undefined, temperature: 0.3, maxTokens: Math.max(1500, s.ai.maxTokens) },
  );
  return c.json({
    query: input.query,
    summary: r.content,
    model: r.model,
    notice: r.notice ?? null,
    latencyMs: r.latencyMs,
    sources: fetched.map(({ text: _t, ...rest }) => rest),
    citedSources: good.map((g, i) => ({ n: i + 1, title: g.title, url: g.url, retrievedAt: g.retrievedAt })),
    generatedAt: new Date().toISOString(),
  });
});
