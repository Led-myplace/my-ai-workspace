import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { verifyPassword, destroySession } from '../auth';
import { deleteFile } from '../storage';
import { body, fail, newId, now, parse, safeJson } from '../util';

export const account = new Hono<AppEnv>();

const EXPORT_TABLES = ['tasks', 'drafts', 'calendar_items', 'memories', 'custom_modules', 'prompts', 'workflows'] as const;

account.get('/export', async (c) => {
  const u = c.get('user');
  const db = c.env.DB;
  const out: Record<string, unknown> = { app: 'MY AI WORKSPACE', version: 1, exportedAt: new Date().toISOString() };
  const user = await db.prepare('SELECT username, display_name, title, bio, created_at FROM users WHERE id = ?').bind(u.id).first();
  out.profile = user;
  const st = await db.prepare('SELECT settings, layout FROM user_settings WHERE user_id = ?').bind(u.id).first<{ settings: string; layout: string }>();
  out.settings = safeJson(st?.settings, {});
  out.layout = safeJson(st?.layout, {});
  for (const t of EXPORT_TABLES) {
    const { results } = await db.prepare(`SELECT * FROM ${t} WHERE user_id = ?`).bind(u.id).all();
    out[t] = results.map(({ user_id: _u, ...r }: Record<string, unknown>) => r);
  }
  const { results: pv } = await db.prepare('SELECT v.* FROM prompt_versions v JOIN prompts p ON p.id = v.prompt_id WHERE p.user_id = ?').bind(u.id).all();
  out.prompt_versions = pv;
  const { results: convs } = await db.prepare('SELECT id, title, module, created_at, updated_at FROM conversations WHERE user_id = ?').bind(u.id).all<Record<string, unknown>>();
  const { results: msgs } = await db.prepare('SELECT m.* FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.user_id = ? ORDER BY m.created_at').bind(u.id).all();
  out.conversations = convs;
  out.messages = msgs;
  const { results: docs } = await db.prepare('SELECT id, name, mime, size, text, created_at FROM documents WHERE user_id = ?').bind(u.id).all();
  out.documents = docs;
  const { results: ds } = await db.prepare('SELECT * FROM analytics_datasets WHERE user_id = ?').bind(u.id).all();
  const { results: rows } = await db.prepare('SELECT r.* FROM analytics_rows r JOIN analytics_datasets d ON d.id = r.dataset_id WHERE d.user_id = ?').bind(u.id).all();
  out.analytics_datasets = ds.map(({ user_id: _u, ...r }: Record<string, unknown>) => r);
  out.analytics_rows = rows;
  return new Response(JSON.stringify(out, null, 2), {
    headers: {
      'content-type': 'application/json',
      'content-disposition': `attachment; filename="my-ai-workspace-export-${new Date().toISOString().slice(0, 10)}.json"`,
      'cache-control': 'no-store',
    },
  });
});

/** Import supported data from an export file. Records are added with new IDs (never overwritten). */
account.post('/import', async (c) => {
  const u = c.get('user');
  const raw = await c.req.text();
  if (raw.length > 20_000_000) fail(413, 'Import file is too large (max 20 MB).', 'too_large');
  const data = safeJson<Record<string, unknown> | null>(raw, null);
  if (!data || data.app !== 'MY AI WORKSPACE') fail(400, 'This is not a MY AI WORKSPACE export file.', 'bad_import');
  const sections = parse(
    z.object({
      tasks: z.boolean().default(true), drafts: z.boolean().default(true), calendar_items: z.boolean().default(true), memories: z.boolean().default(true),
      custom_modules: z.boolean().default(true), prompts: z.boolean().default(true), workflows: z.boolean().default(true), layout: z.boolean().default(true), settings: z.boolean().default(true),
    }),
    safeJson(c.req.query('sections') ?? '{}', {}),
  );
  const t = now();
  const allowed: Record<string, string[]> = {
    tasks: ['title', 'notes', 'priority', 'category', 'due_date', 'status', 'completed_at'],
    drafts: ['kind', 'platform', 'title', 'content', 'meta'],
    calendar_items: ['title', 'date', 'time', 'platform', 'category', 'campaign', 'status', 'notes'],
    memories: ['kind', 'title', 'content'],
    custom_modules: ['name', 'description', 'icon', 'color', 'instructions', 'fields', 'output_format'],
    prompts: ['name', 'kind', 'category', 'content', 'version'],
    workflows: ['name', 'description', 'steps'],
  };
  const counts: Record<string, number> = {};
  for (const [table, cols] of Object.entries(allowed)) {
    if (!sections[table as keyof typeof sections]) continue;
    const items = Array.isArray(data[table]) ? (data[table] as Record<string, unknown>[]).slice(0, 5000) : [];
    const stmts: D1PreparedStatement[] = [];
    for (const it of items) {
      if (!it || typeof it !== 'object') continue;
      const vals = cols.map((k) => {
        const v = it[k];
        return v === undefined || v === null ? null : typeof v === 'object' ? JSON.stringify(v) : typeof v === 'string' ? v.slice(0, 100_000) : (v as number);
      });
      if (vals.some((v, i) => v === null && !['due_date', 'completed_at'].includes(cols[i]))) continue;
      const newIdV = newId('imp_');
      stmts.push(
        c.env.DB.prepare(`INSERT INTO ${table} (id, user_id, ${cols.join(',')}, created_at, updated_at) VALUES (?, ?, ${cols.map(() => '?').join(',')}, ?, ?)`).bind(
          newIdV, u.id, ...vals, Number(it.created_at) || t, t,
        ),
      );
      if (table === 'prompts') {
        stmts.push(c.env.DB.prepare("INSERT INTO prompt_versions (id, prompt_id, version, content, note, created_at) VALUES (?, ?, ?, ?, 'Imported', ?)").bind(newId('pv_'), newIdV, Number(it.version) || 1, String(it.content), t));
      }
    }
    for (let i = 0; i < stmts.length; i += 50) await c.env.DB.batch(stmts.slice(i, i + 50));
    counts[table] = table === 'prompts' ? stmts.length / 2 : stmts.length;
  }
  if (sections.layout && data.layout && typeof data.layout === 'object') {
    await c.env.DB.prepare('UPDATE user_settings SET layout = ?, updated_at = ? WHERE user_id = ?').bind(JSON.stringify(data.layout), t, u.id).run();
    counts.layout = 1;
  }
  if (sections.settings && data.settings && typeof data.settings === 'object') {
    await c.env.DB.prepare('UPDATE user_settings SET settings = ?, updated_at = ? WHERE user_id = ?').bind(JSON.stringify(data.settings), t, u.id).run();
    counts.settings = 1;
  }
  return c.json({ ok: true, imported: counts });
});

async function wipeContent(c: import('hono').Context<AppEnv>, userId: string) {
  const db = c.env.DB;
  const { results: docs } = await db.prepare('SELECT storage_key FROM documents WHERE user_id = ?').bind(userId).all<{ storage_key: string | null }>();
  for (const d of docs) await deleteFile(c.env, d.storage_key);
  const av = await db.prepare('SELECT avatar_key FROM users WHERE id = ?').bind(userId).first<{ avatar_key: string | null }>();
  await deleteFile(c.env, av?.avatar_key);
  await db.batch([
    db.prepare('DELETE FROM messages WHERE conversation_id IN (SELECT id FROM conversations WHERE user_id = ?)').bind(userId),
    db.prepare('DELETE FROM conversations WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM prompt_versions WHERE prompt_id IN (SELECT id FROM prompts WHERE user_id = ?)').bind(userId),
    db.prepare('DELETE FROM analytics_rows WHERE dataset_id IN (SELECT id FROM analytics_datasets WHERE user_id = ?)').bind(userId),
    ...['tasks', 'drafts', 'calendar_items', 'documents', 'memories', 'memory_history', 'custom_modules', 'prompts', 'workflows', 'analytics_datasets', 'blobs'].map((t) =>
      db.prepare(`DELETE FROM ${t} WHERE user_id = ?`).bind(userId),
    ),
    db.prepare("UPDATE user_settings SET settings = '{}', layout = '{}', updated_at = ? WHERE user_id = ?").bind(now(), userId),
    db.prepare("UPDATE users SET display_name = 'My Workspace', title = '', bio = '', avatar_key = NULL, avatar_updated_at = NULL, updated_at = ? WHERE id = ?").bind(now(), userId),
  ]);
}

account.post('/delete-personal-data', async (c) => {
  const u = c.get('user');
  const input = parse(z.object({ password: z.string().max(200), confirm: z.literal('DELETE') }), await body(c.req));
  const row = await c.env.DB.prepare('SELECT password_hash FROM users WHERE id = ?').bind(u.id).first<{ password_hash: string }>();
  if (!row || !(await verifyPassword(input.password, row.password_hash))) fail(400, 'Password is incorrect.', 'bad_password');
  await wipeContent(c, u.id);
  return c.json({ ok: true });
});

account.post('/delete-account', async (c) => {
  const u = c.get('user');
  const input = parse(z.object({ password: z.string().max(200), confirm: z.literal('DELETE MY ACCOUNT') }), await body(c.req));
  const row = await c.env.DB.prepare('SELECT password_hash FROM users WHERE id = ?').bind(u.id).first<{ password_hash: string }>();
  if (!row || !(await verifyPassword(input.password, row.password_hash))) fail(400, 'Password is incorrect.', 'bad_password');
  await wipeContent(c, u.id);
  await destroySession(c);
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(u.id),
    c.env.DB.prepare('DELETE FROM user_settings WHERE user_id = ?').bind(u.id),
    c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(u.id),
  ]);
  return c.json({ ok: true });
});

account.get('/usage', async (c) => {
  const u = c.get('user');
  const q = (sql: string) => c.env.DB.prepare(sql).bind(u.id).first<{ n: number }>().then((r) => r?.n ?? 0);
  const [conversations, tasks, drafts, documents, memories, modules, prompts] = await Promise.all([
    q('SELECT COUNT(*) n FROM conversations WHERE user_id = ?'),
    q('SELECT COUNT(*) n FROM tasks WHERE user_id = ?'),
    q('SELECT COUNT(*) n FROM drafts WHERE user_id = ?'),
    q('SELECT COUNT(*) n FROM documents WHERE user_id = ?'),
    q('SELECT COUNT(*) n FROM memories WHERE user_id = ?'),
    q('SELECT COUNT(*) n FROM custom_modules WHERE user_id = ?'),
    q('SELECT COUNT(*) n FROM prompts WHERE user_id = ?'),
  ]);
  return c.json({ conversations, tasks, drafts, documents, memories, modules, prompts });
});
