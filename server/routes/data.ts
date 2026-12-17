import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { body, fail, newId, now, parse, safeJson } from '../util';

export const data = new Hono<AppEnv>();

interface CrudDef<S extends z.ZodObject<z.ZodRawShape>> {
  path: string;
  table: string;
  prefix: string;
  schema: S;
  /** map of api field -> db column */
  columns: Record<string, string>;
  jsonFields?: string[];
  orderBy: string;
  searchColumns?: string[];
  filters?: Record<string, string>; // query param -> column (exact match)
  maxRows?: number;
  onChange?: (c: import('hono').Context<AppEnv>, action: 'create' | 'update' | 'delete', id: string, row: Record<string, unknown>) => Promise<void>;
}

function toApi(row: Record<string, unknown>, def: CrudDef<z.ZodObject<z.ZodRawShape>>) {
  const out: Record<string, unknown> = { id: row.id, createdAt: row.created_at, updatedAt: row.updated_at };
  for (const [k, col] of Object.entries(def.columns)) {
    out[k] = def.jsonFields?.includes(k) ? safeJson(row[col] as string, null) : row[col];
  }
  for (const extra of ['completed_at', 'version']) if (extra in row) out[extra === 'completed_at' ? 'completedAt' : extra] = row[extra];
  return out;
}

function crud<S extends z.ZodObject<z.ZodRawShape>>(def: CrudDef<S>) {
  const d = def as unknown as CrudDef<z.ZodObject<z.ZodRawShape>>;
  const cols = Object.entries(def.columns);

  data.get(def.path, async (c) => {
    const u = c.get('user');
    const where = ['user_id = ?'];
    const args: unknown[] = [u.id];
    const q = c.req.query('q')?.trim();
    if (q && def.searchColumns?.length) {
      where.push('(' + def.searchColumns.map((col) => `${col} LIKE ?`).join(' OR ') + ')');
      for (const _ of def.searchColumns) args.push(`%${q.replace(/[%_]/g, '')}%`);
    }
    for (const [param, col] of Object.entries(def.filters ?? {})) {
      const v = c.req.query(param);
      if (v) {
        where.push(`${col} = ?`);
        args.push(v);
      }
    }
    const from = c.req.query('from');
    const to = c.req.query('to');
    if (def.table === 'calendar_items' && from && to) {
      where.push('date >= ? AND date <= ?');
      args.push(from, to);
    }
    const limit = Math.min(Number(c.req.query('limit') ?? def.maxRows ?? 500) || 500, 2000);
    const { results } = await c.env.DB.prepare(`SELECT * FROM ${def.table} WHERE ${where.join(' AND ')} ORDER BY ${def.orderBy} LIMIT ${limit}`)
      .bind(...args)
      .all<Record<string, unknown>>();
    return c.json({ items: results.map((r) => toApi(r, d)) });
  });

  data.get(`${def.path}/:id`, async (c) => {
    const u = c.get('user');
    const row = await c.env.DB.prepare(`SELECT * FROM ${def.table} WHERE id = ? AND user_id = ?`).bind(c.req.param('id'), u.id).first<Record<string, unknown>>();
    if (!row) fail(404, 'Not found.', 'not_found');
    return c.json({ item: toApi(row, d) });
  });

  data.post(def.path, async (c) => {
    const u = c.get('user');
    const input = parse(def.schema, await body(c.req)) as Record<string, unknown>;
    const id = newId(def.prefix);
    const t = now();
    const names = ['id', 'user_id', ...cols.map(([, col]) => col), 'created_at', 'updated_at'];
    const values = [id, u.id, ...cols.map(([k]) => dbValue(input[k], def.jsonFields?.includes(k))), t, t];
    await c.env.DB.prepare(`INSERT INTO ${def.table} (${names.join(',')}) VALUES (${names.map(() => '?').join(',')})`)
      .bind(...values)
      .run();
    const row = await c.env.DB.prepare(`SELECT * FROM ${def.table} WHERE id = ?`).bind(id).first<Record<string, unknown>>();
    if (def.onChange && row) await def.onChange(c, 'create', id, row);
    return c.json({ item: toApi(row!, d) }, 201);
  });

  data.put(`${def.path}/:id`, async (c) => {
    const u = c.get('user');
    const id = c.req.param('id');
    const input = parse(def.schema.partial(), await body(c.req)) as Record<string, unknown>;
    const sets: string[] = [];
    const args: unknown[] = [];
    for (const [k, col] of cols) {
      if (input[k] !== undefined) {
        sets.push(`${col} = ?`);
        args.push(dbValue(input[k], def.jsonFields?.includes(k)));
      }
    }
    if (def.table === 'tasks' && input.status !== undefined) {
      sets.push('completed_at = ?');
      args.push(input.status === 'done' ? now() : null);
    }
    sets.push('updated_at = ?');
    args.push(now());
    const r = await c.env.DB.prepare(`UPDATE ${def.table} SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`)
      .bind(...args, id, u.id)
      .run();
    if (!r.meta.changes) fail(404, 'Not found.', 'not_found');
    const row = await c.env.DB.prepare(`SELECT * FROM ${def.table} WHERE id = ?`).bind(id).first<Record<string, unknown>>();
    if (def.onChange && row) await def.onChange(c, 'update', id, row);
    return c.json({ item: toApi(row!, d) });
  });

  data.delete(`${def.path}/:id`, async (c) => {
    const u = c.get('user');
    const id = c.req.param('id');
    const row = await c.env.DB.prepare(`SELECT * FROM ${def.table} WHERE id = ? AND user_id = ?`).bind(id, u.id).first<Record<string, unknown>>();
    if (!row) fail(404, 'Not found.', 'not_found');
    await c.env.DB.prepare(`DELETE FROM ${def.table} WHERE id = ? AND user_id = ?`).bind(id, u.id).run();
    if (def.onChange) await def.onChange(c, 'delete', id, row);
    return c.json({ ok: true });
  });
}

function dbValue(v: unknown, json?: boolean) {
  if (v === undefined) return null;
  if (json) return JSON.stringify(v ?? null);
  if (typeof v === 'boolean') return v ? 1 : 0;
  return v as string | number | null;
}

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.');

// ----- Tasks -----
crud({
  path: '/tasks',
  table: 'tasks',
  prefix: 'tsk_',
  schema: z.object({
    title: z.string().trim().min(1, 'Title is required.').max(300),
    notes: z.string().max(5000).default(''),
    priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
    category: z.string().trim().max(60).default('General'),
    dueDate: dateStr.nullable().default(null),
    status: z.enum(['open', 'in_progress', 'done']).default('open'),
  }),
  columns: { title: 'title', notes: 'notes', priority: 'priority', category: 'category', dueDate: 'due_date', status: 'status' },
  orderBy: "CASE status WHEN 'done' THEN 1 ELSE 0 END, COALESCE(due_date, '9999') ASC, CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, created_at DESC",
  searchColumns: ['title', 'notes', 'category'],
  filters: { status: 'status', category: 'category', priority: 'priority' },
});

// ----- Drafts (social, email, ads, seo, research, custom module outputs) -----
crud({
  path: '/drafts',
  table: 'drafts',
  prefix: 'drf_',
  schema: z.object({
    kind: z.enum(['social', 'email', 'ad', 'seo', 'research', 'document', 'custom', 'plan', 'other']),
    platform: z.string().max(40).default(''),
    title: z.string().trim().min(1).max(200),
    content: z.string().min(1).max(100_000),
    meta: z.record(z.string(), z.unknown()).default({}),
  }),
  columns: { kind: 'kind', platform: 'platform', title: 'title', content: 'content', meta: 'meta' },
  jsonFields: ['meta'],
  orderBy: 'updated_at DESC',
  searchColumns: ['title', 'content'],
  filters: { kind: 'kind', platform: 'platform' },
});

// ----- Content calendar -----
crud({
  path: '/calendar',
  table: 'calendar_items',
  prefix: 'cal_',
  schema: z.object({
    title: z.string().trim().min(1).max(200),
    date: dateStr,
    time: z.string().max(10).default(''),
    platform: z.string().max(40).default(''),
    category: z.string().max(60).default(''),
    campaign: z.string().max(100).default(''),
    status: z.enum(['idea', 'draft', 'ready', 'scheduled', 'published']).default('idea'),
    notes: z.string().max(10000).default(''),
    draftId: z.string().max(40).nullable().default(null),
  }),
  columns: {
    title: 'title', date: 'date', time: 'time', platform: 'platform', category: 'category', campaign: 'campaign',
    status: 'status', notes: 'notes', draftId: 'draft_id',
  },
  orderBy: 'date ASC, time ASC',
  searchColumns: ['title', 'notes', 'campaign'],
  filters: { status: 'status', platform: 'platform', campaign: 'campaign' },
  maxRows: 2000,
});

// ----- AI memory (with history) -----
async function memoryHistory(c: import('hono').Context<AppEnv>, action: string, id: string, row: Record<string, unknown>) {
  await c.env.DB.prepare('INSERT INTO memory_history (id, user_id, memory_id, action, title, content, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(newId('mh_'), c.get('user').id, id, action, String(row.title ?? ''), String(row.content ?? ''), now())
    .run();
}
const SECRET_PATTERN = /(nvapi-[a-z0-9_-]{10,}|sk-[a-z0-9]{16,}|api[_-]?key\s*[:=]|password\s*[:=]|-----BEGIN [A-Z ]*PRIVATE KEY-----)/i;
const memoryText = (max: number) =>
  z.string().trim().min(1).max(max).refine((s) => !SECRET_PATTERN.test(s), 'Memories cannot contain passwords or API keys.');
crud({
  path: '/memories',
  table: 'memories',
  prefix: 'mem_',
  schema: z.object({
    kind: z.enum(['note', 'preference', 'project', 'summary', 'fact']).default('note'),
    title: memoryText(200),
    content: memoryText(8000),
  }),
  columns: { kind: 'kind', title: 'title', content: 'content' },
  orderBy: 'updated_at DESC',
  searchColumns: ['title', 'content'],
  filters: { kind: 'kind' },
  onChange: memoryHistory,
});

data.get('/memory-history', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT id, memory_id, action, title, content, created_at FROM memory_history WHERE user_id = ? ORDER BY created_at DESC LIMIT 300',
  )
    .bind(c.get('user').id)
    .all();
  return c.json({ items: results });
});

data.delete('/memories', async (c) => {
  const u = c.get('user');
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM memories WHERE user_id = ?').bind(u.id),
    c.env.DB.prepare('DELETE FROM memory_history WHERE user_id = ?').bind(u.id),
  ]);
  return c.json({ ok: true });
});

// ----- Custom AI modules -----
const fieldSchema = z.object({
  key: z.string().regex(/^[a-z0-9_]{1,40}$/, 'Field keys use lowercase letters, numbers and underscores.'),
  label: z.string().trim().min(1).max(80),
  type: z.enum(['text', 'textarea', 'select', 'number', 'url']),
  placeholder: z.string().max(200).default(''),
  options: z.array(z.string().max(80)).max(30).default([]),
  required: z.boolean().default(false),
});
crud({
  path: '/modules',
  table: 'custom_modules',
  prefix: 'mod_',
  schema: z.object({
    name: z.string().trim().min(1, 'Module name is required.').max(80),
    description: z.string().max(400).default(''),
    icon: z.string().max(40).default('Bot'),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#6366f1'),
    instructions: z.string().trim().min(10, 'Instructions should be at least 10 characters.').max(8000),
    fields: z.array(fieldSchema).max(12).default([]),
    outputFormat: z.enum(['markdown', 'bullets', 'table', 'json', 'plain']).default('markdown'),
  }),
  columns: {
    name: 'name', description: 'description', icon: 'icon', color: 'color', instructions: 'instructions', fields: 'fields', outputFormat: 'output_format',
  },
  jsonFields: ['fields'],
  orderBy: 'created_at ASC',
});

// ----- Prompts (with version history) -----
async function promptVersion(c: import('hono').Context<AppEnv>, action: string, id: string, row: Record<string, unknown>) {
  if (action === 'delete') return;
  const last = await c.env.DB.prepare('SELECT content, version FROM prompt_versions WHERE prompt_id = ? ORDER BY version DESC LIMIT 1')
    .bind(id)
    .first<{ content: string; version: number }>();
  if (last && last.content === row.content) return;
  const v = (last?.version ?? 0) + 1;
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO prompt_versions (id, prompt_id, version, content, note, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(
      newId('pv_'), id, v, String(row.content), action === 'create' ? 'Initial version' : 'Edited', now(),
    ),
    c.env.DB.prepare('UPDATE prompts SET version = ? WHERE id = ?').bind(v, id),
  ]);
}
crud({
  path: '/prompts',
  table: 'prompts',
  prefix: 'prm_',
  schema: z.object({
    name: z.string().trim().min(1).max(120),
    kind: z.enum(['system', 'user']).default('user'),
    category: z.string().max(60).default('General'),
    content: z.string().min(1).max(20000),
  }),
  columns: { name: 'name', kind: 'kind', category: 'category', content: 'content' },
  orderBy: 'updated_at DESC',
  searchColumns: ['name', 'content', 'category'],
  filters: { kind: 'kind' },
  onChange: promptVersion,
});

data.get('/prompts/:id/versions', async (c) => {
  const u = c.get('user');
  const owns = await c.env.DB.prepare('SELECT id FROM prompts WHERE id = ? AND user_id = ?').bind(c.req.param('id'), u.id).first();
  if (!owns) fail(404, 'Not found.', 'not_found');
  const { results } = await c.env.DB.prepare('SELECT version, content, note, created_at FROM prompt_versions WHERE prompt_id = ? ORDER BY version DESC')
    .bind(c.req.param('id'))
    .all();
  return c.json({ items: results });
});

// ----- Reusable workflows -----
crud({
  path: '/workflows',
  table: 'workflows',
  prefix: 'wf_',
  schema: z.object({
    name: z.string().trim().min(1).max(120),
    description: z.string().max(500).default(''),
    steps: z
      .array(z.object({ name: z.string().max(80), prompt: z.string().min(1).max(6000) }))
      .min(1)
      .max(6),
  }),
  columns: { name: 'name', description: 'description', steps: 'steps' },
  jsonFields: ['steps'],
  orderBy: 'updated_at DESC',
});

// ----- Conversations -----
data.get('/conversations', async (c) => {
  const u = c.get('user');
  const module = c.req.query('module');
  const stmt = module
    ? c.env.DB.prepare('SELECT id, title, module, created_at, updated_at FROM conversations WHERE user_id = ? AND module = ? ORDER BY updated_at DESC LIMIT 200').bind(u.id, module)
    : c.env.DB.prepare('SELECT id, title, module, created_at, updated_at FROM conversations WHERE user_id = ? ORDER BY updated_at DESC LIMIT 200').bind(u.id);
  const { results } = await stmt.all();
  return c.json({ items: results });
});

data.get('/conversations/:id', async (c) => {
  const u = c.get('user');
  const conv = await c.env.DB.prepare('SELECT id, title, module, created_at, updated_at FROM conversations WHERE id = ? AND user_id = ?')
    .bind(c.req.param('id'), u.id)
    .first();
  if (!conv) fail(404, 'Conversation not found.', 'not_found');
  const { results } = await c.env.DB.prepare('SELECT id, role, content, meta, created_at FROM messages WHERE conversation_id = ? ORDER BY created_at ASC')
    .bind(c.req.param('id'))
    .all<Record<string, unknown>>();
  return c.json({ conversation: conv, messages: results.map((m) => ({ ...m, meta: safeJson(m.meta as string, {}) })) });
});

data.put('/conversations/:id', async (c) => {
  const u = c.get('user');
  const input = parse(z.object({ title: z.string().trim().min(1).max(200) }), await body(c.req));
  const r = await c.env.DB.prepare('UPDATE conversations SET title = ?, updated_at = ? WHERE id = ? AND user_id = ?')
    .bind(input.title, now(), c.req.param('id'), u.id)
    .run();
  if (!r.meta.changes) fail(404, 'Conversation not found.', 'not_found');
  return c.json({ ok: true });
});

data.delete('/conversations/:id', async (c) => {
  const u = c.get('user');
  const id = c.req.param('id');
  const conv = await c.env.DB.prepare('SELECT id FROM conversations WHERE id = ? AND user_id = ?').bind(id, u.id).first();
  if (!conv) fail(404, 'Conversation not found.', 'not_found');
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM messages WHERE conversation_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM conversations WHERE id = ?').bind(id),
  ]);
  return c.json({ ok: true });
});

data.delete('/conversations', async (c) => {
  const u = c.get('user');
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM messages WHERE conversation_id IN (SELECT id FROM conversations WHERE user_id = ?)').bind(u.id),
    c.env.DB.prepare('DELETE FROM conversations WHERE user_id = ?').bind(u.id),
  ]);
  return c.json({ ok: true });
});
