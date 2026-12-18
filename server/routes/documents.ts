import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { chatComplete, type ChatMessage } from '../nvidia';
import { getSettings } from '../settings';
import { deleteFile, getFile, maxFileBytes, putFile, sniffDocument } from '../storage';
import { body, fail, newId, now, parse } from '../util';

export const documents = new Hono<AppEnv>();

const MAX_FILE = 10 * 1024 * 1024;
const MAX_TEXT = 800_000;

const EXT_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  txt: 'text/plain',
  md: 'text/markdown',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

documents.get('/', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT id, name, mime, size, storage_key, LENGTH(text) AS chars, substr(text, 1, 240) AS preview, created_at FROM documents WHERE user_id = ? ORDER BY created_at DESC',
  )
    .bind(c.get('user').id)
    .all<Record<string, unknown>>();
  return c.json({ items: results.map((r) => ({ ...r, hasOriginal: Boolean(r.storage_key), storage_key: undefined })) });
});

documents.get('/search', async (c) => {
  const q = (c.req.query('q') ?? '').trim().replace(/[%_]/g, '');
  if (q.length < 2) return c.json({ items: [] });
  const { results } = await c.env.DB.prepare(
    `SELECT id, name, instr(lower(text), lower(?)) AS pos, text FROM documents WHERE user_id = ? AND text LIKE ? ORDER BY created_at DESC LIMIT 30`,
  )
    .bind(q, c.get('user').id, `%${q}%`)
    .all<{ id: string; name: string; pos: number; text: string }>();
  return c.json({
    items: results.map((r) => {
      const start = Math.max(0, r.pos - 120);
      return { id: r.id, name: r.name, snippet: (start > 0 ? '…' : '') + r.text.slice(start, r.pos + q.length + 160) + '…' };
    }),
  });
});

documents.post('/', async (c) => {
  const u = c.get('user');
  const len = Number(c.req.header('content-length') ?? 0);
  if (len > MAX_FILE + MAX_TEXT * 4 + 10000) fail(413, 'Upload is too large (max 10 MB).', 'too_large');
  const form = await c.req.formData().catch(() => null);
  if (!form) fail(400, 'Invalid upload.', 'bad_form');
  const file = form.get('file');
  const text = form.get('text');
  if (!file || typeof file === 'string') fail(400, 'No file was uploaded.', 'no_file');
  if (typeof text !== 'string') fail(400, 'The document text could not be read.', 'no_text');
  const f = file as File;
  const name = (f.name || 'document').replace(/[^\w.\- ()]/g, '_').slice(0, 150);
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  const mime = EXT_TYPES[ext];
  if (!mime) fail(415, 'Supported files: PDF, DOCX, TXT, MD.', 'bad_type');
  if (f.size > MAX_FILE) fail(413, 'File is too large (max 10 MB).', 'too_large');
  const buf = await f.arrayBuffer();
  const sniff = sniffDocument(buf);
  if (ext === 'pdf' && sniff !== 'application/pdf') fail(415, 'This file is not a valid PDF.', 'bad_type');
  if (ext === 'docx' && sniff !== 'docx') fail(415, 'This file is not a valid DOCX document.', 'bad_type');
  if ((ext === 'txt' || ext === 'md') && sniff) fail(415, 'This does not look like a plain text file.', 'bad_type');
  const clean = text.replace(/\u0000/g, '').trim();
  if (!clean) fail(422, 'No readable text was found in this document (scanned PDFs without OCR are not supported).', 'empty_text');
  if (clean.length > MAX_TEXT) fail(413, `Document text is too long (${clean.length.toLocaleString()} characters, max ${MAX_TEXT.toLocaleString()}).`, 'too_long');

  const id = newId('doc_');
  let storageKey: string | null = null;
  let note = '';
  if (buf.byteLength <= maxFileBytes(c.env, MAX_FILE)) {
    storageKey = `u/${u.id}/docs/${id}`;
    await putFile(c.env, storageKey, u.id, buf, mime);
  } else {
    note = 'Original file was too large for database storage, so only the extracted text was saved. Enable R2 to keep originals up to 10 MB.';
  }
  await c.env.DB.prepare('INSERT INTO documents (id, user_id, name, mime, size, storage_key, text, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, u.id, name, mime, f.size, storageKey, clean, now())
    .run();
  return c.json({ ok: true, id, note }, 201);
});

documents.get('/:id', async (c) => {
  const row = await c.env.DB.prepare('SELECT id, name, mime, size, storage_key, text, created_at FROM documents WHERE id = ? AND user_id = ?')
    .bind(c.req.param('id'), c.get('user').id)
    .first<Record<string, unknown>>();
  if (!row) fail(404, 'Document not found.', 'not_found');
  return c.json({ item: { ...row, hasOriginal: Boolean(row.storage_key), storage_key: undefined } });
});

documents.get('/:id/file', async (c) => {
  const u = c.get('user');
  const row = await c.env.DB.prepare('SELECT name, storage_key FROM documents WHERE id = ? AND user_id = ?').bind(c.req.param('id'), u.id).first<{ name: string; storage_key: string | null }>();
  if (!row?.storage_key) fail(404, 'Original file is not stored.', 'not_found');
  const f = await getFile(c.env, row.storage_key, u.id);
  if (!f) fail(404, 'Original file is not stored.', 'not_found');
  return new Response(f.data, {
    headers: {
      'content-type': f.mime,
      'content-disposition': `attachment; filename="${row.name.replace(/"/g, '')}"`,
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, no-store',
    },
  });
});

documents.delete('/:id', async (c) => {
  const u = c.get('user');
  const row = await c.env.DB.prepare('SELECT storage_key FROM documents WHERE id = ? AND user_id = ?').bind(c.req.param('id'), u.id).first<{ storage_key: string | null }>();
  if (!row) fail(404, 'Document not found.', 'not_found');
  await deleteFile(c.env, row.storage_key);
  await c.env.DB.prepare('DELETE FROM documents WHERE id = ? AND user_id = ?').bind(c.req.param('id'), u.id).run();
  return c.json({ ok: true });
});

documents.delete('/', async (c) => {
  const u = c.get('user');
  const { results } = await c.env.DB.prepare('SELECT storage_key FROM documents WHERE user_id = ?').bind(u.id).all<{ storage_key: string | null }>();
  for (const r of results) await deleteFile(c.env, r.storage_key);
  await c.env.DB.prepare('DELETE FROM documents WHERE user_id = ?').bind(u.id).run();
  return c.json({ ok: true, deleted: results.length });
});

// ----- Document AI -----
function chunk(text: string, size: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
  return out;
}

function rankChunks(chunks: string[], query: string, k: number) {
  const q = Array.from(new Set(query.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2)));
  return chunks
    .map((ch, idx) => {
      const lc = ch.toLowerCase();
      return { idx, ch, score: q.reduce((a, t) => a + (lc.split(t).length - 1), 0) };
    })
    .sort((a, b) => b.score - a.score || a.idx - b.idx)
    .slice(0, k)
    .sort((a, b) => a.idx - b.idx);
}

const TASKS: Record<string, string> = {
  summarize: 'Write an executive summary (5-8 sentences) followed by key points as bullets.',
  extract: 'Extract key information: people, organizations, dates, numbers, decisions, and definitions. Use a table where helpful. Only include what is in the text.',
  actions: 'Extract all action items, tasks, owners and deadlines mentioned. Return a Markdown checklist. If none exist, say so.',
  outline: 'Create a structured hierarchical outline of the document.',
};

documents.post('/:id/ai', async (c) => {
  const u = c.get('user');
  const input = parse(
    z.object({ action: z.enum(['summarize', 'ask', 'extract', 'actions', 'outline']), question: z.string().max(2000).default('') }),
    await body(c.req),
  );
  if (input.action === 'ask' && !input.question.trim()) fail(400, 'Type a question about the document.', 'validation');
  const doc = await c.env.DB.prepare('SELECT name, text FROM documents WHERE id = ? AND user_id = ?').bind(c.req.param('id'), u.id).first<{ name: string; text: string }>();
  if (!doc) fail(404, 'Document not found.', 'not_found');
  const s = await getSettings(c.env, u.id);
  const opts = { model: s.ai.model || undefined, temperature: 0.3, maxTokens: Math.max(1200, s.ai.maxTokens) };
  const sys: ChatMessage = {
    role: 'system',
    content: `You analyze the document "${doc.name}". Base your answer ONLY on the provided document text. If the answer is not in the text, say so clearly. Use Markdown.`,
  };
  const LIMIT = 28000;
  let notes = '';
  let docText: string;
  let calls = 0;
  const started = Date.now();
  let model = '';
  let notice: string | undefined;

  if (doc.text.length <= LIMIT) {
    docText = doc.text;
  } else if (input.action === 'ask') {
    const parts = rankChunks(chunk(doc.text, 3000), input.question, 8);
    docText = parts.map((p) => `[Excerpt ${p.idx + 1}]\n${p.ch}`).join('\n\n');
    notes = `Long document: answered using the ${parts.length} most relevant excerpts.`;
  } else {
    // Map-reduce for long documents (max 8 sections to respect free-tier limits).
    const sections = chunk(doc.text, Math.ceil(doc.text.length / Math.min(8, Math.ceil(doc.text.length / 14000))));
    const partials: string[] = [];
    for (const [n, sec] of sections.entries()) {
      const r = await chatComplete(c.env, [sys, { role: 'user', content: `Section ${n + 1}/${sections.length}. ${TASKS[input.action]}\n\n"""\n${sec}\n"""` }], opts);
      partials.push(r.content);
      calls++;
      model = r.model;
      notice = notice || r.notice;
    }
    docText = partials.map((p, n) => `[Section ${n + 1} analysis]\n${p}`).join('\n\n');
    notes = `Long document: processed in ${sections.length} sections and combined.`;
  }

  const task = input.action === 'ask' ? `Answer this question: ${input.question}` : TASKS[input.action];
  const r = await chatComplete(c.env, [sys, { role: 'user', content: `${task}\n\nDocument text:\n"""\n${docText}\n"""` }], opts);
  calls++;
  return c.json({
    output: r.content,
    notes,
    notice: r.notice ?? notice ?? null,
    model: r.model || model,
    latencyMs: Date.now() - started,
    aiCalls: calls,
    source: 'ai_generated',
    basedOn: 'user_provided_document',
    generatedAt: new Date().toISOString(),
  });
});
