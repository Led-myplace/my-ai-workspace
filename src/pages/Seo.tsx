import { useState } from 'react';
import { Globe, Info, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/api';
import { useAiRequest } from '@/hooks/use-ai';
import { cn, fmtDate } from '@/lib/utils';
import { AiOutput, ErrorBox, PageHeader, SourceBadge, Thinking } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Field, Input, Textarea } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

type PageData = Record<string, any>;
type AiRes = { output: string; model: string; latencyMs: number; generatedAt: string };

const KW_ACTIONS = [
  { id: 'keywords', label: 'Keyword ideas' },
  { id: 'intent', label: 'Search intent' },
  { id: 'cluster', label: 'Keyword clusters' },
  { id: 'titles', label: 'SEO titles' },
  { id: 'meta', label: 'Meta descriptions' },
  { id: 'outline', label: 'Blog outline' },
] as const;

async function fetchPage(url: string): Promise<PageData> {
  const r = await api<{ page: PageData }>('/research/page', { json: { url } });
  return r.page;
}

export default function Seo() {
  return (
    <div>
      <PageHeader title="SEO Assistant" description="Keyword research, on-page audits, content optimization and competitor analysis." icon="TrendingUp" />
      <div className="mb-5 flex items-start gap-2 rounded-xl border border-primary/30 bg-primary/5 p-3 text-xs">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <span>
          <b>Data honesty:</b> page metrics marked <i>Live retrieved</i> are measured directly from the website. Recommendations are <i>AI-generated</i>. Search volume, keyword difficulty, rankings, backlinks and traffic are <b>not</b> shown because they need paid SEO data providers; the AI is instructed never to invent them.
        </span>
      </div>
      <Tabs defaultValue="keywords">
        <TabsList>
          <TabsTrigger value="keywords">Keywords & content plan</TabsTrigger>
          <TabsTrigger value="audit">Website audit</TabsTrigger>
          <TabsTrigger value="optimize">Optimize content</TabsTrigger>
          <TabsTrigger value="competitor">Competitors & gaps</TabsTrigger>
        </TabsList>
        <TabsContent value="keywords"><KeywordTools /></TabsContent>
        <TabsContent value="audit"><Audit /></TabsContent>
        <TabsContent value="optimize"><Optimize /></TabsContent>
        <TabsContent value="competitor"><Competitor /></TabsContent>
      </Tabs>
    </div>
  );
}

function KeywordTools() {
  const [action, setAction] = useState<(typeof KW_ACTIONS)[number]['id']>('keywords');
  const [keyword, setKeyword] = useState('');
  const [audience, setAudience] = useState('');
  const [text, setText] = useState('');
  const ai = useAiRequest<AiRes>();
  const label = KW_ACTIONS.find((a) => a.id === action)!.label;
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,400px)_1fr]">
      <div className="space-y-4 rounded-2xl border bg-card/70 p-5">
        <div className="flex flex-wrap gap-1.5">
          {KW_ACTIONS.map((a) => (
            <button key={a.id} onClick={() => setAction(a.id)} className={cn('rounded-full border px-3 py-1 text-xs font-medium', action === a.id ? 'border-primary bg-primary/15 text-primary' : 'hover:bg-accent')}>{a.label}</button>
          ))}
        </div>
        <Field label="Seed keyword or topic"><Input value={keyword} onChange={(e) => setKeyword(e.target.value)} maxLength={300} placeholder="e.g. local SEO for dentists" /></Field>
        <Field label="Audience (optional)"><Input value={audience} onChange={(e) => setAudience(e.target.value)} maxLength={300} /></Field>
        {(action === 'intent' || action === 'cluster') && (
          <Field label="Your keyword list (optional, one per line)"><Textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} maxLength={30000} /></Field>
        )}
        <Button className="w-full" onClick={() => ai.run('/ai/tool/seo', { action, keyword, audience, text })} loading={ai.loading} disabled={!keyword.trim() && !text.trim()}><Wand2 /> Generate {label}</Button>
      </div>
      <Result ai={ai} title={`${label}: ${keyword}`} />
    </div>
  );
}

function Result({ ai, title }: { ai: ReturnType<typeof useAiRequest<AiRes>>; title: string }) {
  return (
    <div className="space-y-4">
      {ai.loading && <Thinking />}
      <ErrorBox error={ai.error} onRetry={ai.retry} />
      {ai.data && !ai.loading && <AiOutput output={ai.data.output} meta={ai.data} title={title} onRegenerate={ai.retry} save={{ kind: 'seo', title }} filename={title} />}
      {!ai.data && !ai.loading && !ai.error && <div className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">Results appear here.</div>}
    </div>
  );
}

function PageMetrics({ p }: { p: PageData }) {
  const titleLen = (p.title ?? '').length;
  const descLen = (p.metaDescription ?? '').length;
  const rows: [string, React.ReactNode, 'ok' | 'warn' | 'bad' | 'info'][] = [
    ['HTTP status', p.status, p.status === 200 ? 'ok' : 'warn'],
    ['Response time', `${p.responseMs} ms`, p.responseMs < 1500 ? 'ok' : 'warn'],
    ['Page size (HTML)', `${(p.bytes / 1024).toFixed(0)} KB`, 'info'],
    ['Title', p.title ? `${p.title} (${titleLen} chars)` : 'Missing', !p.title ? 'bad' : titleLen >= 30 && titleLen <= 60 ? 'ok' : 'warn'],
    ['Meta description', p.metaDescription ? `${p.metaDescription} (${descLen} chars)` : 'Missing', !p.metaDescription ? 'bad' : descLen >= 120 && descLen <= 160 ? 'ok' : 'warn'],
    ['H1 headings', p.h1?.length ? `${p.h1.length}: ${p.h1.slice(0, 3).join(' | ')}` : 'None', p.h1?.length === 1 ? 'ok' : p.h1?.length ? 'warn' : 'bad'],
    ['H2 / H3 headings', `${p.h2?.length ?? 0} / ${p.h3?.length ?? 0}`, p.h2?.length ? 'ok' : 'warn'],
    ['Word count', p.wordCount, p.wordCount >= 300 ? 'ok' : 'warn'],
    ['Images missing alt', `${p.imagesMissingAlt} of ${p.images}`, p.imagesMissingAlt === 0 ? 'ok' : 'warn'],
    ['Internal / external links', `${p.internalLinks} / ${p.externalLinks}`, 'info'],
    ['Canonical', p.canonical || 'Not set', p.canonical ? 'ok' : 'warn'],
    ['Robots meta', p.robots || 'Not set (indexable by default)', /noindex/i.test(p.robots) ? 'bad' : 'info'],
    ['Open Graph title', p.ogTitle || 'Missing', p.ogTitle ? 'ok' : 'warn'],
    ['Language', p.lang || 'Not set', p.lang ? 'ok' : 'warn'],
  ];
  const dot = { ok: 'bg-emerald-500', warn: 'bg-amber-500', bad: 'bg-red-500', info: 'bg-slate-400' };
  return (
    <div className="rounded-2xl border bg-card/70 p-5 animate-fade-up">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SourceBadge source="live_retrieved" />
        <a href={p.finalUrl} target="_blank" rel="noopener noreferrer" className="truncate text-sm font-medium hover:underline">{p.finalUrl}</a>
        <span className="text-xs text-muted-foreground">retrieved {fmtDate(p.retrievedAt, true)}</span>
      </div>
      <dl className="divide-y text-sm">
        {rows.map(([k, v, s]) => (
          <div key={k} className="grid grid-cols-[14px_160px_1fr] items-start gap-2 py-2">
            <span className={cn('mt-1.5 h-2 w-2 rounded-full', dot[s])} />
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="break-words">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Audit() {
  const [url, setUrl] = useState('');
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState<PageData | null>(null);
  const [fetching, setFetching] = useState(false);
  const [fetchErr, setFetchErr] = useState<string | null>(null);
  const ai = useAiRequest<AiRes>();
  const links = useAiRequest<AiRes>();
  const analyze = async () => {
    setFetching(true);
    setFetchErr(null);
    setPage(null);
    ai.reset();
    links.reset();
    try {
      const p = await fetchPage(url);
      setPage(p);
      ai.run('/ai/tool/seo', { action: 'onpage', keyword, pageData: p });
    } catch (e) {
      setFetchErr(errorMessage(e));
    } finally {
      setFetching(false);
    }
  };
  return (
    <div className="space-y-5">
      <div className="grid gap-3 rounded-2xl border bg-card/70 p-5 sm:grid-cols-[1fr_260px_auto] sm:items-end">
        <Field label="Page URL"><Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://yourwebsite.com/page" /></Field>
        <Field label="Target keyword (optional)"><Input value={keyword} onChange={(e) => setKeyword(e.target.value)} maxLength={300} /></Field>
        <Button onClick={analyze} loading={fetching || ai.loading} disabled={!url.trim()}><Globe /> Audit page</Button>
      </div>
      <ErrorBox error={fetchErr} onRetry={analyze} />
      {page && (
        <div className="grid gap-5 xl:grid-cols-2">
          <PageMetrics p={page} />
          <div className="space-y-4">
            {ai.loading && <Thinking label="Writing on-page recommendations…" />}
            <ErrorBox error={ai.error} onRetry={ai.retry} />
            {ai.data && !ai.loading && <AiOutput output={ai.data.output} meta={ai.data} title="On-page recommendations" onRegenerate={ai.retry} save={{ kind: 'seo', title: `Audit: ${page.finalUrl}` }} filename="seo-audit" />}
            {ai.data && (
              <Button variant="outline" onClick={() => links.run('/ai/tool/seo', { action: 'internal_links', keyword, pageData: page })} loading={links.loading}>Suggest internal links</Button>
            )}
            <ErrorBox error={links.error} onRetry={links.retry} />
            {links.data && !links.loading && <AiOutput output={links.data.output} meta={links.data} title="Internal linking suggestions" save={{ kind: 'seo', title: `Internal links: ${page.finalUrl}` }} />}
          </div>
        </div>
      )}
    </div>
  );
}

function Optimize() {
  const [keyword, setKeyword] = useState('');
  const [text, setText] = useState('');
  const ai = useAiRequest<AiRes>();
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="space-y-4 rounded-2xl border bg-card/70 p-5">
        <Field label="Target keyword"><Input value={keyword} onChange={(e) => setKeyword(e.target.value)} maxLength={300} /></Field>
        <Field label="Your content" hint={`${text.split(/\s+/).filter(Boolean).length} words`}><Textarea value={text} onChange={(e) => setText(e.target.value)} rows={14} maxLength={30000} placeholder="Paste your article, page copy or blog draft" /></Field>
        <Button className="w-full" onClick={() => ai.run('/ai/tool/seo', { action: 'optimize', keyword, text })} loading={ai.loading} disabled={!text.trim()}><Wand2 /> Optimize content</Button>
      </div>
      <Result ai={ai} title={`Optimized: ${keyword || 'content'}`} />
    </div>
  );
}

function Competitor() {
  const [mine, setMine] = useState('');
  const [comps, setComps] = useState(['', '', '']);
  const [keyword, setKeyword] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [fetched, setFetched] = useState<{ url: string; ok: boolean; error?: string }[]>([]);
  const ai = useAiRequest<AiRes>();
  const run = async (action: 'competitor' | 'gap') => {
    const urls = comps.map((c) => c.trim()).filter(Boolean);
    if (!urls.length) return toast.error('Add at least one competitor URL.');
    setStatus('Retrieving pages…');
    const results: { url: string; ok: boolean; error?: string }[] = [];
    const data: PageData[] = [];
    for (const u of urls) {
      try {
        const p = await fetchPage(u);
        data.push({ url: p.finalUrl, title: p.title, metaDescription: p.metaDescription, h1: p.h1, h2: p.h2, h3: p.h3, wordCount: p.wordCount, text: p.text });
        results.push({ url: u, ok: true });
      } catch (e) {
        results.push({ url: u, ok: false, error: errorMessage(e) });
      }
    }
    let myPage: PageData | undefined;
    if (mine.trim()) {
      try {
        myPage = await fetchPage(mine);
        results.unshift({ url: mine, ok: true });
      } catch (e) {
        results.unshift({ url: mine, ok: false, error: errorMessage(e) });
      }
    }
    setFetched(results);
    setStatus(null);
    if (!data.length) return toast.error('None of the competitor pages could be retrieved.');
    ai.run('/ai/tool/seo', { action, keyword, competitorData: data, pageData: myPage ? { url: myPage.finalUrl, title: myPage.title, h1: myPage.h1, h2: myPage.h2, h3: myPage.h3, wordCount: myPage.wordCount, text: myPage.text } : undefined });
  };
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,420px)_1fr]">
      <div className="space-y-4 rounded-2xl border bg-card/70 p-5">
        <Field label="Topic / keyword"><Input value={keyword} onChange={(e) => setKeyword(e.target.value)} maxLength={300} /></Field>
        <Field label="Your page URL (needed for gap analysis)"><Input value={mine} onChange={(e) => setMine(e.target.value)} placeholder="https://…" /></Field>
        {comps.map((c, i) => (
          <Field key={i} label={`Competitor page ${i + 1}${i ? ' (optional)' : ''}`}><Input value={c} onChange={(e) => setComps(comps.map((x, j) => (j === i ? e.target.value : x)))} placeholder="https://…" /></Field>
        ))}
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={() => run('competitor')} loading={Boolean(status) || ai.loading}>Analyze competitors</Button>
          <Button onClick={() => run('gap')} loading={Boolean(status) || ai.loading} disabled={!mine.trim()}>Content gap analysis</Button>
        </div>
        {fetched.length > 0 && (
          <ul className="space-y-1 text-xs">
            {fetched.map((f) => (
              <li key={f.url} className="flex items-center gap-2">
                <Badge variant={f.ok ? 'success' : 'danger'}>{f.ok ? 'retrieved' : 'failed'}</Badge>
                <span className="truncate">{f.url}</span>
                {f.error && <span className="text-destructive">{f.error}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="space-y-4">
        {status && <Thinking label={status} />}
        <Result ai={ai} title={`Competitor research: ${keyword}`} />
      </div>
    </div>
  );
}
