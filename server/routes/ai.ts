import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { HTTPException } from 'hono/http-exception';
import type { AppEnv } from '../env';
import { rateLimit } from '../auth';
import { aiConfigured, chatComplete, chatJson, defaultModel, extractJson, modelHealth, listModels, type AiOptions, type ChatMessage } from '../nvidia';
import { getSettings, lengthGuidance, type Settings } from '../settings';
import { buildCustomModuleMessages, buildToolMessages, JSON_TOOLS, MODULE_ROUTES } from '../tools';
import { body, fail, newId, now, parse, safeJson } from '../util';

export const ai = new Hono<AppEnv>();

ai.use('*', async (c, next) => {
  if (c.req.method === 'POST') {
    const rl = await rateLimit(c.env, `ai:${c.get('user').id}`, 30, 60_000);
    if (!rl.ok) fail(429, `You are sending AI requests too quickly. Try again in ${rl.retryAfter}s.`, 'rate_limited');
  }
  await next();
});

function aiOpts(s: Settings, over: Partial<AiOptions> = {}): AiOptions {
  return { model: s.ai.model || undefined, temperature: s.ai.temperature, maxTokens: s.ai.maxTokens, ...over };
}

function meta(r: { model: string; latencyMs: number; usage?: unknown; notice?: string; requestedModel?: string }) {
  return { model: r.model, latencyMs: r.latencyMs, usage: r.usage ?? null, notice: r.notice ?? null, requestedModel: r.requestedModel ?? null, source: 'ai_generated', generatedAt: new Date().toISOString() };
}

// ----- Memory retrieval -----
const STOP = new Set('the a an and or of to in on for with is are was were be my me i you it this that what how why when can do does please about from at by as your our we'.split(' '));
function terms(s: string) {
  return Array.from(new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w))));
}

export async function relevantMemories(c: Context<AppEnv>, query: string, k = 5) {
  const { results } = await c.env.DB.prepare('SELECT id, kind, title, content FROM memories WHERE user_id = ? ORDER BY updated_at DESC LIMIT 300')
    .bind(c.get('user').id)
    .all<{ id: string; kind: string; title: string; content: string }>();
  const q = terms(query);
  const scored = results.map((m) => {
    const text = `${m.title} ${m.content}`.toLowerCase();
    let score = q.reduce((acc, t) => acc + (text.includes(t) ? 1 : 0), 0);
    if (m.kind === 'preference') score += 0.5; // preferences are generally useful
    return { m, score };
  });
  return scored
    .filter((x) => x.score >= 1)
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map((x) => x.m);
}

async function baseSystem(c: Context<AppEnv>, s: Settings, query: string) {
  const u = await c.env.DB.prepare('SELECT display_name, title, bio FROM users WHERE id = ?').bind(c.get('user').id).first<{ display_name: string; title: string; bio: string }>();
  const parts = [
    `You are the personal AI assistant inside MY AI WORKSPACE, a private productivity and digital marketing hub. Today is ${new Date().toISOString().slice(0, 10)}.`,
    `You are helping ${u?.display_name || 'the owner'}${u?.title ? ` (${u.title})` : ''}.${u?.bio ? ` About them: ${u.bio.slice(0, 500)}` : ''}`,
    'Be accurate and helpful. You do not have live internet access in this chat; for current information suggest the Research module. Never invent statistics or metrics; never claim access to the user’s social media, email or ad accounts.',
    lengthGuidance(s),
  ];
  if (s.ai.systemPrompt.trim()) parts.push(`Owner's default instructions:\n${s.ai.systemPrompt.trim()}`);
  let used: { id: string; title: string }[] = [];
  if (s.ai.memoryEnabled) {
    const mems = await relevantMemories(c, query);
    if (mems.length) {
      parts.push(`Relevant saved memories (from the owner, use when helpful):\n${mems.map((m) => `- [${m.kind}] ${m.title}: ${m.content.slice(0, 600)}`).join('\n')}`);
      used = mems.map((m) => ({ id: m.id, title: m.title }));
    }
  }
  return { system: parts.join('\n\n'), usedMemories: used };
}

// ----- Status & models -----
ai.get('/status', (c) => c.json({ configured: aiConfigured(c.env), ...modelHealth(c.env) }));

ai.get('/models', async (c) => {
  const models = await listModels(c.env);
  return c.json({ models: models.map((m) => m.id).sort(), retrievedAt: new Date().toISOString() });
});

ai.post('/test', async (c) => {
  const s = await getSettings(c.env, c.get('user').id);
  const input = parse(z.object({ model: z.string().max(120).optional() }), await body(c.req).catch(() => ({})));
  const r = await chatComplete(c.env, [{ role: 'user', content: 'Reply with exactly: Connection OK' }], { ...aiOpts(s), model: input.model || s.ai.model || undefined, maxTokens: 20, temperature: 0 });
  return c.json({ ok: true, reply: r.content, ...meta(r) });
});

// ----- Main assistant chat -----
const ROUTE_TAG = /\n?\s*<<route:([a-z_]+)>>\s*$/i;

ai.post('/chat', async (c) => {
  const u = c.get('user');
  const input = parse(
    z.object({
      conversationId: z.string().max(40).optional(),
      message: z.string().trim().max(20000).optional(),
      regenerate: z.boolean().default(false),
      module: z.string().max(40).default('assistant'),
    }),
    await body(c.req),
  );
  const s = await getSettings(c.env, u.id);
  const t = now();
  let convId = input.conversationId;

  if (convId) {
    const conv = await c.env.DB.prepare('SELECT id FROM conversations WHERE id = ? AND user_id = ?').bind(convId, u.id).first();
    if (!conv) fail(404, 'Conversation not found.', 'not_found');
  }

  if (input.regenerate) {
    if (!convId) fail(400, 'Nothing to regenerate.', 'validation');
    const last = await c.env.DB.prepare('SELECT id, role FROM messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 1').bind(convId).first<{ id: string; role: string }>();
    if (last?.role === 'assistant') await c.env.DB.prepare('DELETE FROM messages WHERE id = ?').bind(last.id).run();
  } else {
    if (!input.message) fail(400, 'Please type a message.', 'validation');
    if (!convId) {
      convId = newId('cnv_');
      const title = input.message.replace(/\s+/g, ' ').slice(0, 60) + (input.message.length > 60 ? '…' : '');
      await c.env.DB.prepare('INSERT INTO conversations (id, user_id, title, module, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(convId, u.id, title, input.module, t, t)
        .run();
    }
    await c.env.DB.prepare("INSERT INTO messages (id, conversation_id, role, content, meta, created_at) VALUES (?, ?, 'user', ?, '{}', ?)")
      .bind(newId('msg_'), convId, input.message, t)
      .run();
  }

  const { results: history } = await c.env.DB.prepare('SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 24')
    .bind(convId)
    .all<{ role: 'user' | 'assistant'; content: string }>();
  history.reverse();
  if (!history.length || history[history.length - 1].role !== 'user') fail(400, 'Nothing to respond to.', 'validation');
  // Keep context within a reasonable size.
  let budget = 24000;
  const ctx: ChatMessage[] = [];
  for (let i = history.length - 1; i >= 0 && budget > 0; i--) {
    const m = history[i];
    const content = m.content.slice(0, Math.max(500, budget));
    budget -= content.length;
    ctx.unshift({ role: m.role, content });
  }
  const lastUser = history[history.length - 1].content;
  const { system, usedMemories } = await baseSystem(c, s, lastUser);
  const routing = s.ai.smartRouting
    ? `\n\nWorkspace modules: ${Object.entries(MODULE_ROUTES).map(([k, v]) => `${k} (${v.label})`).join(', ')}. After your answer, if one module would clearly help the user do this task better, add a final line exactly like <<route:module_id>>. Otherwise add nothing.`
    : '';

  let r;
  try {
    r = await chatComplete(c.env, [{ role: 'system', content: system + routing }, ...ctx], aiOpts(s));
  } catch (e) {
    // Return the conversation id with the error so the client can retry without duplicating the message.
    if (e instanceof HTTPException) {
      const res = e.getResponse();
      const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      return c.json({ ...j, conversationId: convId }, res.status as 500);
    }
    throw e;
  }
  let content = r.content;
  let route: { id: string; label: string; path: string } | null = null;
  const m = ROUTE_TAG.exec(content);
  if (m) {
    content = content.replace(ROUTE_TAG, '').trim();
    const def = MODULE_ROUTES[m[1].toLowerCase()];
    if (def) route = { id: m[1].toLowerCase(), ...def };
  }
  const msgMeta = { ...meta(r), route, usedMemories };
  const msgId = newId('msg_');
  const t2 = now();
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO messages (id, conversation_id, role, content, meta, created_at) VALUES (?, ?, 'assistant', ?, ?, ?)").bind(msgId, convId, content, JSON.stringify(msgMeta), t2),
    c.env.DB.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').bind(t2, convId),
  ]);
  return c.json({ conversationId: convId, message: { id: msgId, role: 'assistant', content, meta: msgMeta, created_at: t2 } });
});

ai.post('/conversations/:id/remember', async (c) => {
  const u = c.get('user');
  const id = c.req.param('id');
  const conv = await c.env.DB.prepare('SELECT title FROM conversations WHERE id = ? AND user_id = ?').bind(id, u.id).first<{ title: string }>();
  if (!conv) fail(404, 'Conversation not found.', 'not_found');
  const { results } = await c.env.DB.prepare('SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY created_at ASC LIMIT 60').bind(id).all<{ role: string; content: string }>();
  const transcript = results.map((m) => `${m.role.toUpperCase()}: ${m.content.slice(0, 2000)}`).join('\n\n').slice(0, 24000);
  const s = await getSettings(c.env, u.id);
  const r = await chatComplete(
    c.env,
    [
      { role: 'system', content: 'Summarize conversations into durable memory notes: key facts, decisions, preferences and open items. Max 150 words. Never include passwords, API keys or secrets.' },
      { role: 'user', content: transcript },
    ],
    aiOpts(s, { maxTokens: 400, temperature: 0.2 }),
  );
  const t = now();
  const memId = newId('mem_');
  const title = `Conversation: ${conv.title}`.slice(0, 200);
  const content = r.content.replace(/(nvapi-[a-z0-9_-]{10,}|sk-[a-z0-9]{16,})/gi, '[redacted]').slice(0, 8000);
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO memories (id, user_id, kind, title, content, created_at, updated_at) VALUES (?, ?, 'summary', ?, ?, ?, ?)").bind(memId, u.id, title, content, t, t),
    c.env.DB.prepare("INSERT INTO memory_history (id, user_id, memory_id, action, title, content, created_at) VALUES (?, ?, ?, 'create', ?, ?, ?)").bind(newId('mh_'), u.id, memId, title, content, t),
  ]);
  return c.json({ ok: true, memory: { id: memId, title, content } });
});

// ----- Predefined tools (marketing, email, planning...) -----
ai.post('/tool/:tool', async (c) => {
  const u = c.get('user');
  const s = await getSettings(c.env, u.id);
  const tool = c.req.param('tool');
  const built = buildToolMessages(tool, await body(c.req));
  const msgs: ChatMessage[] = [...built.messages];
  if (s.ai.systemPrompt.trim() && !built.json) msgs.unshift({ role: 'system', content: `Owner's default instructions: ${s.ai.systemPrompt.trim()}` });
  if (built.json || JSON_TOOLS.includes(tool as never)) {
    const { data, result } = await chatJson(c.env, msgs, aiOpts(s, { maxTokens: Math.max(s.ai.maxTokens, 2500) }));
    return c.json({ output: data, format: 'json', label: built.label, ...meta(result) });
  }
  const r = await chatComplete(c.env, msgs, aiOpts(s));
  return c.json({ output: r.content, format: 'markdown', label: built.label, ...meta(r) });
});

// ----- Custom AI modules -----
ai.post('/modules/:id/run', async (c) => {
  const u = c.get('user');
  const row = await c.env.DB.prepare('SELECT name, instructions, output_format, fields FROM custom_modules WHERE id = ? AND user_id = ?')
    .bind(c.req.param('id'), u.id)
    .first<{ name: string; instructions: string; output_format: string; fields: string }>();
  if (!row) fail(404, 'Custom module not found.', 'not_found');
  const inputs = parse(z.record(z.string(), z.union([z.string().max(10000), z.number()])), await body(c.req));
  const s = await getSettings(c.env, u.id);
  const msgs = buildCustomModuleMessages({ ...row, fields: safeJson(row.fields, []) }, inputs);
  if (row.output_format === 'json') {
    const { data, result } = await chatJson(c.env, msgs, aiOpts(s));
    return c.json({ output: data, format: 'json', ...meta(result) });
  }
  const r = await chatComplete(c.env, msgs, aiOpts(s));
  return c.json({ output: r.content, format: row.output_format, ...meta(r) });
});

// ----- Prompt Studio -----
ai.post('/playground', async (c) => {
  const s = await getSettings(c.env, c.get('user').id);
  const input = parse(
    z.object({
      system: z.string().max(20000).default(''),
      prompt: z.string().min(1).max(30000),
      model: z.string().max(120).optional(),
      temperature: z.number().min(0).max(1.5).optional(),
      maxTokens: z.number().int().min(32).max(8192).optional(),
      json: z.boolean().default(false),
    }),
    await body(c.req),
  );
  const msgs: ChatMessage[] = [];
  if (input.system.trim()) msgs.push({ role: 'system', content: input.system });
  msgs.push({ role: 'user', content: input.prompt });
  const opts = aiOpts(s, { model: input.model || s.ai.model || undefined, temperature: input.temperature ?? s.ai.temperature, maxTokens: input.maxTokens ?? s.ai.maxTokens });
  if (input.json) {
    const { data, result } = await chatJson(c.env, msgs, opts);
    return c.json({ output: data, format: 'json', ...meta(result) });
  }
  const r = await chatComplete(c.env, msgs, opts);
  const parsedJson = extractJson(r.content);
  return c.json({ output: r.content, format: 'markdown', looksLikeJson: parsedJson.ok, ...meta(r) });
});

ai.post('/prompt/optimize', async (c) => {
  const s = await getSettings(c.env, c.get('user').id);
  const input = parse(z.object({ prompt: z.string().min(1).max(20000), goal: z.string().max(1000).default('') }), await body(c.req));
  const { data, result } = await chatJson<{ optimizedPrompt: string; changes: string[]; rationale: string }>(
    c.env,
    [
      {
        role: 'user',
        content: `You are a prompt engineer. Improve this prompt for clarity, structure, role, constraints, output format and examples.${input.goal ? ` Goal: ${input.goal}.` : ''}\nReturn JSON: {"optimizedPrompt": string, "changes": string[], "rationale": string}.\n\nORIGINAL PROMPT:\n"""\n${input.prompt}\n"""`,
      },
    ],
    aiOpts(s, { maxTokens: 2500 }),
  );
  const out = parse(z.object({ optimizedPrompt: z.string().min(1), changes: z.array(z.string()).default([]), rationale: z.string().default('') }), data);
  return c.json({ ...out, ...meta(result) });
});

ai.post('/prompt/evaluate', async (c) => {
  const s = await getSettings(c.env, c.get('user').id);
  const input = parse(
    z.object({
      prompt: z.string().min(1).max(20000),
      output: z.string().min(1).max(30000),
      criteria: z.array(z.string().max(200)).min(1).max(10),
    }),
    await body(c.req),
  );
  const { data, result } = await chatJson<unknown>(
    c.env,
    [
      {
        role: 'user',
        content: `Evaluate the AI OUTPUT against the PROMPT using these criteria: ${input.criteria.join('; ')}.\nScore each criterion 1-10 with a one-sentence justification. Return JSON: {"scores":[{"criterion":string,"score":number,"reason":string}],"overall":number,"summary":string,"improvements":string[]}.\n\nPROMPT:\n"""\n${input.prompt.slice(0, 10000)}\n"""\n\nOUTPUT:\n"""\n${input.output.slice(0, 15000)}\n"""`,
      },
    ],
    aiOpts(s, { maxTokens: 1500, temperature: 0.1 }),
  );
  const out = parse(
    z.object({
      scores: z.array(z.object({ criterion: z.string(), score: z.coerce.number().min(0).max(10), reason: z.string().default('') })),
      overall: z.coerce.number().min(0).max(10),
      summary: z.string().default(''),
      improvements: z.array(z.string()).default([]),
    }),
    data,
  );
  return c.json({ ...out, evaluator: 'ai_judgement', ...meta(result) });
});

ai.post('/classify', async (c) => {
  const s = await getSettings(c.env, c.get('user').id);
  const input = parse(z.object({ text: z.string().min(1).max(5000) }), await body(c.req));
  const modules = Object.keys(MODULE_ROUTES);
  const { data, result } = await chatJson<unknown>(
    c.env,
    [
      {
        role: 'user',
        content: `Classify the user's request. Return JSON: {"intent": string (short snake_case), "category": one of ["question","content_creation","rewriting","summarization","research","planning","analysis","other"], "module": one of ${JSON.stringify(modules)} or null, "confidence": number 0-1, "entities": object of extracted key details, "reasoning": string}.\n\nREQUEST: """${input.text}"""`,
      },
    ],
    aiOpts(s, { maxTokens: 500, temperature: 0 }),
  );
  const out = parse(
    z.object({
      intent: z.string(),
      category: z.string(),
      module: z.string().nullable().default(null),
      confidence: z.coerce.number().min(0).max(1).default(0),
      entities: z.record(z.string(), z.unknown()).default({}),
      reasoning: z.string().default(''),
    }),
    data,
  );
  const route = out.module && MODULE_ROUTES[out.module] ? { id: out.module, ...MODULE_ROUTES[out.module] } : null;
  return c.json({ ...out, route, ...meta(result) });
});

ai.post('/workflow/run', async (c) => {
  const s = await getSettings(c.env, c.get('user').id);
  const input = parse(
    z.object({
      input: z.string().min(1).max(15000),
      steps: z.array(z.object({ name: z.string().max(80), prompt: z.string().min(1).max(6000) })).min(1).max(6),
    }),
    await body(c.req),
  );
  const results: { name: string; prompt: string; output: string; model: string; latencyMs: number }[] = [];
  let notice: string | undefined;
  let previous = '';
  for (const step of input.steps) {
    const prompt = step.prompt.replaceAll('{{input}}', input.input).replaceAll('{{previous}}', previous || '(none)');
    try {
      const r = await chatComplete(c.env, [{ role: 'user', content: prompt }], aiOpts(s));
      results.push({ name: step.name, prompt, output: r.content, model: r.model, latencyMs: r.latencyMs });
      notice = notice || r.notice;
      previous = r.content;
    } catch (e) {
      // Report partial progress honestly instead of hiding failures.
      let msg = 'Step failed';
      if (e instanceof HTTPException) {
        const j = (await e.getResponse().json().catch(() => null)) as { error?: string } | null;
        msg = j?.error ?? msg;
      } else if (e instanceof Error) msg = e.message;
      return c.json({ completed: false, failedStep: step.name, error: msg, steps: results }, 200);
    }
  }
  return c.json({ completed: true, steps: results, notice: notice ?? null, source: 'ai_generated', generatedAt: new Date().toISOString() });
});
