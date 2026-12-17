import { useEffect, useState } from 'react';
import { BookCopy, Braces, FlaskConical, GitCompare, History, Play, Plus, Save, Sparkles, Target, Trash2, Wand2, Workflow as WorkflowIcon, X } from 'lucide-react';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { cn, copyText, fmtDate, jsonToMarkdown } from '@/lib/utils';
import { useAiRequest, useList } from '@/hooks/use-ai';
import { AiOutput, ConfirmDialog, EmptyState, ErrorBox, Markdown, PageHeader, SourceBadge, Thinking } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

interface Prompt { id: string; name: string; kind: 'system' | 'user'; category: string; content: string; version: number; updatedAt: number }
interface Wf { id: string; name: string; description: string; steps: { name: string; prompt: string }[] }
interface Eval { scores: { criterion: string; score: number; reason: string }[]; overall: number; summary: string; improvements: string[] }

interface Example { id: string; title: string; system: string; original: string; modified: string; criteria: string[] }
const EXAMPLES: Example[] = [
  {
    id: 'seo',
    title: 'SEO content optimization',
    system: 'You are an SEO content editor.',
    original: 'Make this better for SEO: "Our bakery sells cakes. We have many cakes. Come buy cakes."',
    modified:
      'Role: senior SEO copy editor.\nTask: rewrite the text below for the target keyword "custom birthday cakes in Pune".\nRules:\n- Keep it natural; use the keyword once in the first sentence and once in a subheading.\n- Add 2 related terms (e.g. "eggless", "same-day delivery") only if plausible.\n- Max 120 words. Do not invent prices, awards or statistics.\nOutput: an H2 heading, the rewritten paragraph, then a 155-character meta description.\n\nText: "Our bakery sells cakes. We have many cakes. Come buy cakes."',
    criteria: ['Keyword placement', 'Readability', 'No invented facts', 'Follows output format'],
  },
  {
    id: 'social',
    title: 'Social media generation',
    system: 'You are a social media copywriter.',
    original: 'Write a LinkedIn post about AI in marketing.',
    modified:
      'Write a LinkedIn post (150-200 words) for marketing managers at small B2B companies about one practical way to use AI in content planning this week.\nStructure: 1-line hook (no question), 3 short paragraphs, a 3-step mini checklist, a soft CTA inviting comments, then 3 relevant hashtags.\nTone: confident, practical, no hype words like "revolutionary". No statistics unless clearly labelled as illustrative.',
    criteria: ['Hook strength', 'Practical value', 'Platform fit', 'Follows structure'],
  },
  {
    id: 'email',
    title: 'Email writing',
    system: 'You are a professional business writer.',
    original: 'Write an email asking a client to pay.',
    modified:
      'Write a polite payment reminder email.\nContext: invoice #[INVOICE] for [AMOUNT] was due 7 days ago; the client relationship is good and we want to keep it.\nRequirements: subject line under 60 chars; friendly but clear; mention the invoice and due date placeholders; offer help if there is an issue; one clear call to action; under 120 words; sign off as [NAME].',
    criteria: ['Clarity of request', 'Tone (polite yet firm)', 'Length', 'Uses placeholders instead of invented data'],
  },
  {
    id: 'summary',
    title: 'Document summarization',
    system: 'You summarize documents accurately.',
    original: 'Summarize: The quarterly meeting covered budget overruns in Q2 due to ad spend increasing 30%. The team agreed to pause two low-performing campaigns, shift 15% budget to SEO, and review results in six weeks. Priya will prepare the SEO plan by June 10.',
    modified:
      'Summarize the meeting notes below for a busy executive.\nOutput exactly:\n**TL;DR:** one sentence.\n**Decisions:** bullet list.\n**Action items:** checklist with owner and deadline.\n**Risks:** bullets (only if stated).\nUse only information in the text.\n\nNotes: The quarterly meeting covered budget overruns in Q2 due to ad spend increasing 30%. The team agreed to pause two low-performing campaigns, shift 15% budget to SEO, and review results in six weeks. Priya will prepare the SEO plan by June 10.',
    criteria: ['Faithfulness to source', 'Completeness of action items', 'Follows output format', 'Concision'],
  },
  {
    id: 'planning',
    title: 'Multi-step task planning',
    system: 'You are a project planner.',
    original: 'Help me launch a newsletter.',
    modified:
      'Create a 4-week launch plan for a monthly marketing newsletter for small business owners.\nStep 1: list goals and success metrics (no invented benchmarks).\nStep 2: break work into weekly milestones.\nStep 3: for each week give 3-5 tasks with estimated hours and dependencies.\nStep 4: list the top 3 risks with mitigations.\nFormat each step as a Markdown section; use a table for Step 3.',
    criteria: ['Logical sequencing', 'Actionability', 'Realistic scope', 'Follows the 4-step structure'],
  },
];

export default function PromptStudio() {
  const [tab, setTab] = useState('playground');
  const [play, setPlay] = useState<{ system: string; a: string; b: string; criteria: string[]; key: number }>({ system: '', a: '', b: '', criteria: ['Clarity', 'Accuracy', 'Follows instructions', 'Usefulness'], key: 0 });
  const loadIntoPlayground = (p: Partial<typeof play>) => {
    setPlay((s) => ({ ...s, ...p, key: s.key + 1 }));
    setTab('playground');
  };
  return (
    <div>
      <PageHeader title="Prompt Studio" description="Design, test, compare, evaluate and version your prompts and multi-step AI workflows." icon="FlaskConical" />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="playground"><GitCompare /> Playground & compare</TabsTrigger>
          <TabsTrigger value="library"><BookCopy /> Prompt library</TabsTrigger>
          <TabsTrigger value="optimize"><Wand2 /> Optimizer</TabsTrigger>
          <TabsTrigger value="examples"><Sparkles /> Worked examples</TabsTrigger>
          <TabsTrigger value="json"><Braces /> JSON & intent</TabsTrigger>
          <TabsTrigger value="workflows"><WorkflowIcon /> Workflows</TabsTrigger>
        </TabsList>
        <TabsContent value="playground"><Playground key={play.key} init={play} /></TabsContent>
        <TabsContent value="library"><Library onTest={(p) => loadIntoPlayground(p.kind === 'system' ? { system: p.content, a: '', b: '' } : { a: p.content, b: '' })} /></TabsContent>
        <TabsContent value="optimize"><Optimizer onCompare={(a, b) => loadIntoPlayground({ a, b })} /></TabsContent>
        <TabsContent value="examples">
          <div className="grid gap-4 lg:grid-cols-2">
            {EXAMPLES.map((ex) => (
              <div key={ex.id} className="space-y-3 rounded-2xl border bg-card/70 p-5">
                <div className="flex items-center justify-between"><h3 className="font-semibold">{ex.title}</h3><Badge variant="outline">example</Badge></div>
                <div>
                  <div className="text-xs font-semibold uppercase text-muted-foreground">Original prompt</div>
                  <pre className="mt-1 whitespace-pre-wrap rounded-lg bg-muted p-2 text-xs">{ex.original}</pre>
                </div>
                <div>
                  <div className="text-xs font-semibold uppercase text-muted-foreground">Modified prompt</div>
                  <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded-lg bg-muted p-2 text-xs">{ex.modified}</pre>
                </div>
                <div className="flex flex-wrap gap-1">{ex.criteria.map((c) => <Badge key={c} variant="secondary">{c}</Badge>)}</div>
                <Button size="sm" onClick={() => loadIntoPlayground({ system: ex.system, a: ex.original, b: ex.modified, criteria: ex.criteria })}><Play /> Run comparison & evaluate</Button>
              </div>
            ))}
          </div>
        </TabsContent>
        <TabsContent value="json"><JsonTools /></TabsContent>
        <TabsContent value="workflows"><Workflows /></TabsContent>
      </Tabs>
    </div>
  );
}

type RunRes = { output: unknown; format: string; model: string; latencyMs: number; generatedAt: string };

function Playground({ init }: { init: { system: string; a: string; b: string; criteria: string[] } }) {
  const { settings } = useApp();
  const [system, setSystem] = useState(init.system);
  const [a, setA] = useState(init.a);
  const [b, setB] = useState(init.b);
  const [compare, setCompare] = useState(Boolean(init.b));
  const [model, setModel] = useState('');
  const [temperature, setTemperature] = useState(settings?.ai.temperature ?? 0.6);
  const [json, setJson] = useState(false);
  const [criteria, setCriteria] = useState(init.criteria.join(', '));
  const [models, setModels] = useState<string[]>([]);
  const runA = useAiRequest<RunRes>();
  const runB = useAiRequest<RunRes>();
  const evA = useAiRequest<Eval>();
  const evB = useAiRequest<Eval>();
  useEffect(() => {
    api<{ models: string[] }>('/ai/models').then((r) => setModels(r.models)).catch(() => undefined);
  }, []);
  const out = (r: RunRes | null) => (r ? (typeof r.output === 'string' ? r.output : jsonToMarkdown(r.output)) : '');
  const run = () => {
    const base = { system, model: model || undefined, temperature, json };
    evA.reset();
    evB.reset();
    runA.run('/ai/playground', { ...base, prompt: a });
    if (compare && b.trim()) runB.run('/ai/playground', { ...base, prompt: b });
  };
  const crit = criteria.split(',').map((c) => c.trim()).filter(Boolean).slice(0, 10);
  const evaluate = () => {
    if (runA.data) evA.run('/ai/prompt/evaluate', { prompt: a, output: out(runA.data), criteria: crit });
    if (compare && runB.data) evB.run('/ai/prompt/evaluate', { prompt: b, output: out(runB.data), criteria: crit });
  };
  return (
    <div className="space-y-5">
      <div className="grid gap-4 rounded-2xl border bg-card/70 p-5 lg:grid-cols-4">
        <Field label="Model" className="lg:col-span-2">
          <Select value={model} onChange={(e) => setModel(e.target.value)}>
            <option value="">Default ({settings?.ai.model || 'workspace default'})</option>
            {models.map((m) => <option key={m}>{m}</option>)}
          </Select>
        </Field>
        <Field label={`Creativity (temperature): ${temperature.toFixed(1)}`}>
          <input type="range" min={0} max={1.5} step={0.1} value={temperature} onChange={(e) => setTemperature(Number(e.target.value))} className="w-full accent-[hsl(var(--primary))]" />
        </Field>
        <div className="flex flex-col justify-end gap-2 text-sm">
          <label className="flex items-center gap-2"><Switch checked={compare} onCheckedChange={setCompare} /> Compare A vs B</label>
          <label className="flex items-center gap-2"><Switch checked={json} onCheckedChange={setJson} /> Structured JSON output</label>
        </div>
        <Field label="System prompt (optional)" className="lg:col-span-4"><Textarea value={system} onChange={(e) => setSystem(e.target.value)} rows={2} maxLength={20000} /></Field>
        <Field label={compare ? 'Prompt A (original)' : 'Prompt'} className={compare ? 'lg:col-span-2' : 'lg:col-span-4'}><Textarea value={a} onChange={(e) => setA(e.target.value)} rows={7} maxLength={30000} /></Field>
        {compare && <Field label="Prompt B (modified)" className="lg:col-span-2"><Textarea value={b} onChange={(e) => setB(e.target.value)} rows={7} maxLength={30000} /></Field>}
        <div className="flex flex-wrap items-end gap-3 lg:col-span-4">
          <Button onClick={run} loading={runA.loading || runB.loading} disabled={!a.trim() || (compare && !b.trim())}><Play /> Run</Button>
          <Field label="Evaluation criteria (comma separated)" className="min-w-[260px] flex-1"><Input value={criteria} onChange={(e) => setCriteria(e.target.value)} /></Field>
          <Button variant="secondary" onClick={evaluate} disabled={!runA.data || !crit.length} loading={evA.loading || evB.loading}><Target /> Evaluate output{compare ? 's' : ''}</Button>
        </div>
      </div>
      <div className={cn('grid gap-5', compare && 'xl:grid-cols-2')}>
        {[{ label: compare ? 'Output A' : 'Output', r: runA, ev: evA, prompt: a }, ...(compare ? [{ label: 'Output B', r: runB, ev: evB, prompt: b }] : [])].map(({ label, r, ev }) => (
          <div key={label} className="space-y-3">
            {r.loading && <Thinking label={`Running ${label}…`} />}
            <ErrorBox error={r.error} onRetry={r.retry} />
            {r.data && !r.loading && <AiOutput output={out(r.data)} meta={r.data} title={label} />}
            {ev.loading && <Thinking label="Evaluating…" />}
            <ErrorBox error={ev.error} onRetry={ev.retry} />
            {ev.data && <EvalCard e={ev.data} />}
          </div>
        ))}
      </div>
    </div>
  );
}

function EvalCard({ e }: { e: Eval }) {
  return (
    <div className="rounded-2xl border bg-card/70 p-4 animate-fade-up">
      <div className="mb-3 flex items-center gap-2">
        <SourceBadge source="ai_generated" />
        <span className="text-sm font-semibold">AI evaluation</span>
        <span className="ml-auto text-2xl font-bold gradient-text">{e.overall.toFixed(1)}/10</span>
      </div>
      <div className="space-y-2">
        {e.scores.map((s) => (
          <div key={s.criterion}>
            <div className="flex justify-between text-xs"><span className="font-medium">{s.criterion}</span><span>{s.score}/10</span></div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"><div className="gradient-bg h-full rounded-full" style={{ width: `${s.score * 10}%` }} /></div>
            <p className="mt-0.5 text-xs text-muted-foreground">{s.reason}</p>
          </div>
        ))}
      </div>
      {e.summary && <p className="mt-3 text-sm">{e.summary}</p>}
      {e.improvements.length > 0 && <ul className="mt-2 list-disc pl-5 text-xs text-muted-foreground">{e.improvements.map((i) => <li key={i}>{i}</li>)}</ul>}
      <p className="mt-2 text-[11px] text-muted-foreground">Scores are the AI's own judgement, not an objective benchmark.</p>
    </div>
  );
}

function Library({ onTest }: { onTest: (p: Prompt) => void }) {
  const { items, load, loading } = useList<Prompt>('/data/prompts');
  const [kind, setKind] = useState('');
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<Partial<Prompt> | null>(null);
  const [versions, setVersions] = useState<{ p: Prompt; items: { version: number; content: string; note: string; created_at: number }[] } | null>(null);
  const [del, setDel] = useState<Prompt | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    load();
  }, [load]);
  const list = items.filter((p) => (!kind || p.kind === kind) && (!q || `${p.name} ${p.content} ${p.category}`.toLowerCase().includes(q.toLowerCase())));
  const save = async () => {
    setBusy(true);
    try {
      const payload = { name: edit!.name, kind: edit!.kind ?? 'user', category: edit!.category || 'General', content: edit!.content };
      if (edit!.id) await api(`/data/prompts/${edit!.id}`, { method: 'PUT', json: payload });
      else await api('/data/prompts', { json: payload });
      toast.success('Prompt saved (new version recorded if content changed)');
      setEdit(null);
      load();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input placeholder="Search prompts" value={q} onChange={(e) => setQ(e.target.value)} />
        <Select value={kind} onChange={(e) => setKind(e.target.value)} className="sm:w-48">
          <option value="">System & user prompts</option>
          <option value="system">System prompts</option>
          <option value="user">User prompts</option>
        </Select>
        <Button onClick={() => setEdit({ kind: 'user', category: 'General' })}><Plus /> New prompt</Button>
      </div>
      {loading ? null : list.length ? (
        <div className="grid gap-3 md:grid-cols-2">
          {list.map((p) => (
            <div key={p.id} className="rounded-2xl border bg-card/70 p-4">
              <div className="flex items-center gap-2">
                <Badge variant={p.kind === 'system' ? 'purple' : 'default'}>{p.kind}</Badge>
                <Badge variant="outline">{p.category}</Badge>
                <span className="ml-auto text-xs text-muted-foreground">v{p.version}</span>
              </div>
              <div className="mt-2 font-medium">{p.name}</div>
              <pre className="mt-1 line-clamp-4 whitespace-pre-wrap text-xs text-muted-foreground">{p.content}</pre>
              <div className="mt-3 flex flex-wrap gap-1">
                <Button size="sm" variant="secondary" onClick={() => onTest(p)}><Play /> Test</Button>
                <Button size="sm" variant="ghost" onClick={() => setEdit(p)}>Edit</Button>
                <Button size="sm" variant="ghost" onClick={() => copyText(p.content)}>Copy</Button>
                <Button size="sm" variant="ghost" onClick={async () => { try { const r = await api<{ items: NonNullable<typeof versions>['items'] }>(`/data/prompts/${p.id}/versions`); setVersions({ p, items: r.items }); } catch (e) { toast.error(errorMessage(e)); } }}><History /> Versions</Button>
                <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setDel(p)}><Trash2 /></Button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState icon="BookOpen" title="Your prompt library is empty" description="Save reusable system prompts (roles, rules) and user prompts (tasks)." />
      )}
      <Dialog open={Boolean(edit)} onOpenChange={(v) => !v && setEdit(null)}>
        <DialogContent title={edit?.id ? 'Edit prompt' : 'New prompt'} wide>
          {edit && (
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Name" className="sm:col-span-3"><Input value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} maxLength={120} /></Field>
              <Field label="Type">
                <Select value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value as Prompt['kind'] })}>
                  <option value="user">User prompt</option>
                  <option value="system">System prompt</option>
                </Select>
              </Field>
              <Field label="Category" className="sm:col-span-2"><Input value={edit.category ?? ''} onChange={(e) => setEdit({ ...edit, category: e.target.value })} maxLength={60} /></Field>
              <Field label="Prompt" className="sm:col-span-3"><Textarea value={edit.content ?? ''} onChange={(e) => setEdit({ ...edit, content: e.target.value })} rows={10} maxLength={20000} /></Field>
              <div className="flex justify-end gap-2 sm:col-span-3">
                <Button variant="outline" onClick={() => setEdit(null)}>Cancel</Button>
                <Button onClick={save} loading={busy} disabled={!edit.name?.trim() || !edit.content?.trim()}><Save /> Save</Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(versions)} onOpenChange={(v) => !v && setVersions(null)}>
        <DialogContent title={`Version history: ${versions?.p.name}`} wide>
          <div className="max-h-[60vh] space-y-3 overflow-y-auto">
            {versions?.items.map((v) => (
              <div key={v.version} className="rounded-xl border p-3">
                <div className="flex items-center gap-2 text-xs">
                  <Badge>v{v.version}</Badge>
                  <span className="text-muted-foreground">{fmtDate(v.created_at, true)} · {v.note}</span>
                  {v.version !== versions.p.version && (
                    <Button size="sm" variant="ghost" className="ml-auto" onClick={async () => {
                      try {
                        await api(`/data/prompts/${versions.p.id}`, { method: 'PUT', json: { content: v.content } });
                        toast.success(`Restored v${v.version} as a new version`);
                        setVersions(null);
                        load();
                      } catch (e) {
                        toast.error(errorMessage(e));
                      }
                    }}>Restore</Button>
                  )}
                </div>
                <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap text-xs">{v.content}</pre>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
      <ConfirmDialog open={Boolean(del)} onOpenChange={(v) => !v && setDel(null)} title="Delete prompt and its versions?" description={del?.name} onConfirm={async () => { await api(`/data/prompts/${del!.id}`, { method: 'DELETE' }); load(); }} />
    </div>
  );
}

function Optimizer({ onCompare }: { onCompare: (a: string, b: string) => void }) {
  const [prompt, setPrompt] = useState('');
  const [goal, setGoal] = useState('');
  const ai = useAiRequest<{ optimizedPrompt: string; changes: string[]; rationale: string; model: string; latencyMs: number }>();
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="space-y-4 rounded-2xl border bg-card/70 p-5">
        <Field label="Original prompt"><Textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={10} maxLength={20000} /></Field>
        <Field label="Goal (optional)"><Input value={goal} onChange={(e) => setGoal(e.target.value)} maxLength={1000} placeholder="e.g. More consistent formatting, shorter answers" /></Field>
        <Button className="w-full" onClick={() => ai.run('/ai/prompt/optimize', { prompt, goal })} loading={ai.loading} disabled={!prompt.trim()}><Wand2 /> Optimize prompt</Button>
      </div>
      <div className="space-y-4">
        {ai.loading && <Thinking />}
        <ErrorBox error={ai.error} onRetry={ai.retry} />
        {ai.data && !ai.loading && (
          <div className="space-y-3 rounded-2xl border bg-card/70 p-5 animate-fade-up">
            <div className="flex items-center gap-2"><SourceBadge source="ai_generated" /><span className="text-xs text-muted-foreground">{ai.data.model}</span></div>
            <div className="text-xs font-semibold uppercase text-muted-foreground">Optimized prompt</div>
            <pre className="whitespace-pre-wrap rounded-lg bg-muted p-3 text-sm">{ai.data.optimizedPrompt}</pre>
            <div className="text-xs font-semibold uppercase text-muted-foreground">Changes</div>
            <ul className="list-disc pl-5 text-sm">{ai.data.changes.map((c) => <li key={c}>{c}</li>)}</ul>
            {ai.data.rationale && <Markdown className="text-sm text-muted-foreground">{ai.data.rationale}</Markdown>}
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => copyText(ai.data!.optimizedPrompt)}>Copy</Button>
              <Button size="sm" onClick={() => onCompare(prompt, ai.data!.optimizedPrompt)}><GitCompare /> Compare outputs in playground</Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function JsonTools() {
  const [text, setText] = useState('');
  const cls = useAiRequest<{ intent: string; category: string; module: string | null; confidence: number; entities: Record<string, unknown>; reasoning: string; route: { label: string; path: string } | null }>();
  const [schema, setSchema] = useState('{"title": "string", "keywords": ["string"], "summary": "string"}');
  const [input, setInput] = useState('');
  const gen = useAiRequest<{ output: unknown; model: string; latencyMs: number }>();
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="space-y-3 rounded-2xl border bg-card/70 p-5">
        <h3 className="font-semibold">Intent classification</h3>
        <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} placeholder="e.g. Can you draft a follow-up to the client about the proposal?" maxLength={5000} />
        <Button onClick={() => cls.run('/ai/classify', { text })} loading={cls.loading} disabled={!text.trim()}><Target /> Classify</Button>
        <ErrorBox error={cls.error} onRetry={cls.retry} />
        {cls.data && (
          <div className="space-y-2 text-sm">
            <div className="flex flex-wrap gap-2"><Badge>{cls.data.intent}</Badge><Badge variant="secondary">{cls.data.category}</Badge><Badge variant="outline">confidence {(cls.data.confidence * 100).toFixed(0)}%</Badge></div>
            {cls.data.route && <p>Best module: <a className="text-primary underline" href={cls.data.route.path}>{cls.data.route.label}</a></p>}
            <pre className="overflow-auto rounded-lg bg-muted p-3 text-xs">{JSON.stringify({ entities: cls.data.entities, reasoning: cls.data.reasoning }, null, 2)}</pre>
          </div>
        )}
      </div>
      <div className="space-y-3 rounded-2xl border bg-card/70 p-5">
        <h3 className="font-semibold">Structured JSON generation</h3>
        <Field label="Desired JSON shape"><Textarea value={schema} onChange={(e) => setSchema(e.target.value)} rows={3} className="font-mono text-xs" maxLength={5000} /></Field>
        <Field label="Input text"><Textarea value={input} onChange={(e) => setInput(e.target.value)} rows={5} maxLength={20000} /></Field>
        <Button onClick={() => gen.run('/ai/playground', { prompt: `Extract information from the input into JSON matching this shape:\n${schema}\n\nINPUT:\n"""\n${input}\n"""`, json: true, temperature: 0.1 })} loading={gen.loading} disabled={!input.trim()}><Braces /> Generate JSON</Button>
        <ErrorBox error={gen.error} onRetry={gen.retry} />
        {gen.data && (
          <div className="space-y-2">
            <div className="flex items-center gap-2"><SourceBadge source="ai_generated" /><Badge variant="success">valid JSON</Badge></div>
            <pre className="max-h-80 overflow-auto rounded-lg bg-muted p-3 text-xs">{JSON.stringify(gen.data.output, null, 2)}</pre>
            <Button size="sm" variant="outline" onClick={() => copyText(JSON.stringify(gen.data!.output, null, 2))}>Copy JSON</Button>
          </div>
        )}
      </div>
    </div>
  );
}

function Workflows() {
  const { items, load } = useList<Wf>('/data/workflows');
  const [edit, setEdit] = useState<Partial<Wf> | null>(null);
  const [runWf, setRunWf] = useState<Wf | null>(null);
  const [input, setInput] = useState('');
  const ai = useAiRequest<{ completed: boolean; failedStep?: string; error?: string; steps: { name: string; prompt: string; output: string; model: string; latencyMs: number }[] }>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    load();
  }, [load]);
  const template: Partial<Wf> = {
    name: 'Blog post pipeline',
    description: 'Research angle → outline → draft → social promo',
    steps: [
      { name: 'Angle', prompt: 'Suggest the single most useful angle for a blog post about: {{input}}. Return the angle and target reader in 3 lines.' },
      { name: 'Outline', prompt: 'Create a detailed H2/H3 outline for a blog post using this angle:\n{{previous}}' },
      { name: 'Draft', prompt: 'Write a ~700-word blog post following this outline. No invented statistics.\n{{previous}}' },
      { name: 'Promote', prompt: 'Write a LinkedIn post and an X post promoting this article:\n{{previous}}' },
    ],
  };
  const save = async () => {
    setBusy(true);
    try {
      const payload = { name: edit!.name, description: edit!.description ?? '', steps: edit!.steps };
      if (edit!.id) await api(`/data/workflows/${edit!.id}`, { method: 'PUT', json: payload });
      else await api('/data/workflows', { json: payload });
      setEdit(null);
      load();
      toast.success('Workflow saved');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setEdit({ name: '', steps: [{ name: 'Step 1', prompt: '{{input}}' }] })}><Plus /> New workflow</Button>
        <Button variant="outline" onClick={() => setEdit(template)}>Start from “Blog post pipeline” template</Button>
      </div>
      <p className="text-xs text-muted-foreground">Each step is one AI call. Use <code>{'{{input}}'}</code> for your input and <code>{'{{previous}}'}</code> for the previous step's output. Max 6 steps.</p>
      {items.length ? (
        <div className="grid gap-3 md:grid-cols-2">
          {items.map((w) => (
            <div key={w.id} className="rounded-2xl border bg-card/70 p-4">
              <div className="font-medium">{w.name}</div>
              <p className="text-xs text-muted-foreground">{w.description}</p>
              <div className="mt-2 flex flex-wrap items-center gap-1 text-xs">{w.steps.map((s, i) => <span key={i} className="flex items-center gap-1"><Badge variant="secondary">{s.name}</Badge>{i < w.steps.length - 1 && '→'}</span>)}</div>
              <div className="mt-3 flex gap-1">
                <Button size="sm" onClick={() => { setRunWf(w); ai.reset(); }}><Play /> Run</Button>
                <Button size="sm" variant="ghost" onClick={() => setEdit(w)}>Edit</Button>
                <Button size="sm" variant="ghost" className="text-destructive" onClick={async () => { await api(`/data/workflows/${w.id}`, { method: 'DELETE' }).catch((e) => toast.error(errorMessage(e))); load(); }}><Trash2 /></Button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState icon="Workflow" title="No workflows yet" description="Chain several AI steps into a reusable pipeline." />
      )}
      {runWf && (
        <div className="space-y-3 rounded-2xl border bg-card/70 p-5">
          <div className="flex items-center justify-between"><h3 className="font-semibold">Run: {runWf.name}</h3><Button size="icon" variant="ghost" onClick={() => setRunWf(null)}><X /></Button></div>
          <Textarea value={input} onChange={(e) => setInput(e.target.value)} rows={3} placeholder="Input for {{input}}" maxLength={15000} />
          <Button onClick={() => ai.run('/ai/workflow/run', { input, steps: runWf.steps })} loading={ai.loading} disabled={!input.trim()}><Play /> Run {runWf.steps.length} steps</Button>
          {ai.loading && <Thinking label={`Running ${runWf.steps.length} steps sequentially…`} />}
          <ErrorBox error={ai.error} onRetry={ai.retry} />
          {ai.data && !ai.data.completed && <ErrorBox error={`Stopped at step “${ai.data.failedStep}”: ${ai.data.error}`} onRetry={ai.retry} />}
          {ai.data?.steps.map((s, i) => <AiOutput key={i} output={s.output} meta={s} title={`Step ${i + 1}: ${s.name}`} />)}
        </div>
      )}
      <Dialog open={Boolean(edit)} onOpenChange={(v) => !v && setEdit(null)}>
        <DialogContent title={edit?.id ? 'Edit workflow' : 'New workflow'} wide>
          {edit && (
            <div className="space-y-3">
              <Field label="Name"><Input value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} maxLength={120} /></Field>
              <Field label="Description"><Input value={edit.description ?? ''} onChange={(e) => setEdit({ ...edit, description: e.target.value })} maxLength={500} /></Field>
              {(edit.steps ?? []).map((s, i) => (
                <div key={i} className="space-y-2 rounded-xl border p-3">
                  <div className="flex items-center gap-2">
                    <Input value={s.name} onChange={(e) => setEdit({ ...edit, steps: edit.steps!.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} maxLength={80} className="h-8" />
                    <Button size="icon" variant="ghost" className="text-destructive" disabled={edit.steps!.length <= 1} onClick={() => setEdit({ ...edit, steps: edit.steps!.filter((_, j) => j !== i) })}><X /></Button>
                  </div>
                  <Textarea value={s.prompt} onChange={(e) => setEdit({ ...edit, steps: edit.steps!.map((x, j) => (j === i ? { ...x, prompt: e.target.value } : x)) })} rows={3} maxLength={6000} />
                </div>
              ))}
              <Button size="sm" variant="outline" disabled={(edit.steps?.length ?? 0) >= 6} onClick={() => setEdit({ ...edit, steps: [...(edit.steps ?? []), { name: `Step ${(edit.steps?.length ?? 0) + 1}`, prompt: '{{previous}}' }] })}><Plus /> Add step</Button>
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setEdit(null)}>Cancel</Button>
                <Button onClick={save} loading={busy} disabled={!edit.name?.trim() || !edit.steps?.every((s) => s.prompt.trim())}><Save /> Save</Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <FlaskConical className="hidden" />
    </div>
  );
}
