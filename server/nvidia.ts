import type { Env } from './env';
import { fail } from './util';

/** OpenAI-compatible NVIDIA API (build.nvidia.com). The key never leaves the server. */
const DEFAULT_BASE = 'https://integrate.api.nvidia.com/v1';
const TIMEOUT_MS = 90_000;

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

export interface AiOptions {
  model?: string;
  temperature?: number;
  maxTokens?: number;
  topP?: number;
}

export interface AiResult {
  content: string;
  model: string;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  latencyMs: number;
}

function base(env: Env) {
  // NVIDIA_BASE_URL exists only so automated tests can point at a local stub. Production uses NVIDIA directly.
  return (env.NVIDIA_BASE_URL || DEFAULT_BASE).replace(/\/$/, '');
}

export function aiConfigured(env: Env) {
  return Boolean(env.NVIDIA_API_KEY && env.NVIDIA_API_KEY.trim());
}

export function defaultModel(env: Env) {
  return env.NVIDIA_DEFAULT_MODEL || 'meta/llama-3.3-70b-instruct';
}

function requireKey(env: Env): string {
  if (!aiConfigured(env)) {
    fail(
      503,
      'The AI service is not configured yet. Add NVIDIA_API_KEY as a secret in your Cloudflare Pages project settings, then redeploy.',
      'ai_not_configured',
    );
  }
  return env.NVIDIA_API_KEY!.trim();
}

function mapError(status: number, detail: string): never {
  const d = detail.slice(0, 300);
  if (status === 401 || status === 403)
    fail(502, 'NVIDIA rejected the API key (unauthorized). Check NVIDIA_API_KEY in Cloudflare settings.', 'ai_auth');
  if (status === 404) fail(502, `The selected NVIDIA model is not available to your account. Pick another model in Settings > AI. ${d}`, 'ai_model');
  if (status === 429)
    fail(429, 'NVIDIA rate limit or free credit limit reached. Wait a minute and press Retry, or choose another model.', 'ai_rate_limited');
  if (status === 400 || status === 422) fail(502, `NVIDIA could not process this request: ${d}`, 'ai_bad_request');
  fail(502, `The NVIDIA AI service is temporarily unavailable (HTTP ${status}). Please retry.`, 'ai_unavailable');
}

export async function chatComplete(env: Env, messages: ChatMessage[], opts: AiOptions = {}): Promise<AiResult> {
  const key = requireKey(env);
  const model = opts.model || defaultModel(env);
  const payload = {
    model,
    messages,
    temperature: clamp(opts.temperature ?? 0.6, 0, 1.5),
    top_p: clamp(opts.topP ?? 0.95, 0.05, 1),
    max_tokens: Math.round(clamp(opts.maxTokens ?? 1200, 64, 8192)),
    stream: false,
  };
  const started = Date.now();
  let lastStatus = 0;
  let lastDetail = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    let res: Response;
    try {
      res = await fetch(`${base(env)}/chat/completions`, {
        method: 'POST',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (e) {
      const name = (e as Error)?.name;
      if (name === 'TimeoutError' || name === 'AbortError')
        fail(504, 'The AI took too long to respond (timeout). Try a shorter request or a faster model, then retry.', 'ai_timeout');
      if (attempt === 0) continue;
      fail(502, 'Could not reach the NVIDIA AI service. Please retry shortly.', 'ai_network');
    }
    if (res.ok) {
      const data = (await res.json().catch(() => null)) as {
        choices?: { message?: { content?: string | null; reasoning_content?: string | null } }[];
        model?: string;
        usage?: AiResult['usage'];
      } | null;
      const raw = data?.choices?.[0]?.message?.content;
      const content = typeof raw === 'string' ? stripThinking(raw).trim() : '';
      if (!content) fail(502, 'The AI returned an empty response. Please retry or choose another model.', 'ai_empty');
      return { content, model: data?.model || model, usage: data?.usage, latencyMs: Date.now() - started };
    }
    lastStatus = res.status;
    lastDetail = await res.text().catch(() => '');
    // Retry once on transient errors.
    if ((res.status === 429 || res.status >= 500) && attempt === 0) {
      const ra = Number(res.headers.get('retry-after'));
      await sleep(Math.min(Number.isFinite(ra) && ra > 0 ? ra * 1000 : 1500, 5000));
      continue;
    }
    break;
  }
  mapError(lastStatus, safeDetail(lastDetail));
}

/** Ask for JSON and validate it. One repair attempt if the model returns invalid JSON. */
export async function chatJson<T = unknown>(env: Env, messages: ChatMessage[], opts: AiOptions = {}): Promise<{ data: T; result: AiResult }> {
  const sys: ChatMessage = {
    role: 'system',
    content: 'Respond with ONLY valid JSON. No markdown fences, no commentary before or after the JSON.',
  };
  const first = await chatComplete(env, [sys, ...messages], { temperature: 0.3, ...opts });
  const parsed = extractJson(first.content);
  if (parsed.ok) return { data: parsed.value as T, result: first };
  const repair = await chatComplete(
    env,
    [sys, { role: 'user', content: `Fix this so it is valid JSON. Return only the JSON:\n\n${first.content.slice(0, 6000)}` }],
    { ...opts, temperature: 0 },
  );
  const again = extractJson(repair.content);
  if (again.ok) return { data: again.value as T, result: repair };
  fail(502, 'The AI did not return valid structured data. Please retry.', 'ai_bad_json');
}

export function extractJson(text: string): { ok: true; value: unknown } | { ok: false } {
  const t = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  try {
    return { ok: true, value: JSON.parse(t) };
  } catch {
    /* fall through */
  }
  const starts = [t.indexOf('{'), t.indexOf('[')].filter((i) => i >= 0);
  if (!starts.length) return { ok: false };
  const s = Math.min(...starts);
  const close = t[s] === '{' ? '}' : ']';
  const e = t.lastIndexOf(close);
  if (e <= s) return { ok: false };
  try {
    return { ok: true, value: JSON.parse(t.slice(s, e + 1)) };
  } catch {
    return { ok: false };
  }
}

export async function listModels(env: Env): Promise<{ id: string; owned_by?: string }[]> {
  const key = requireKey(env);
  let res: Response;
  try {
    res = await fetch(`${base(env)}/models`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15000) });
  } catch {
    fail(502, 'Could not reach the NVIDIA API to list models.', 'ai_network');
  }
  if (!res.ok) mapError(res.status, await res.text().catch(() => ''));
  const data = (await res.json().catch(() => null)) as { data?: { id: string; owned_by?: string }[] } | null;
  return (data?.data ?? []).filter((m) => typeof m.id === 'string');
}

function stripThinking(s: string) {
  return s.replace(/<think>[\s\S]*?<\/think>/gi, '');
}

function safeDetail(s: string) {
  try {
    const j = JSON.parse(s);
    return String(j?.detail ?? j?.error?.message ?? j?.message ?? '').slice(0, 300);
  } catch {
    return s.replace(/<[^>]+>/g, ' ').slice(0, 200);
  }
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(n) ? n : lo));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
