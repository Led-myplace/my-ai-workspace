import { useState } from 'react';
import { CheckCircle2, ExternalLink, Globe, Plus, Search, Telescope, XCircle } from 'lucide-react';
import { useAiRequest } from '@/hooks/use-ai';
import { cn, fmtDate } from '@/lib/utils';
import { AiOutput, ErrorBox, PageHeader, SourceBadge, Thinking } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Field, Input, Select } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

interface Hit { title: string; url: string; snippet: string; source: string; retrievedAt: string }
interface SearchRes { query: string; results: Hit[]; sources: { name: string; ok: boolean; error: string | null; count: number }[]; retrievedAt: string }
interface AnalyzeRes {
  query: string;
  summary: string;
  model: string;
  latencyMs: number;
  generatedAt: string;
  sources: { url: string; title: string; ok: boolean; retrievedAt: string; error: string | null }[];
  citedSources: { n: number; title: string; url: string; retrievedAt: string }[];
}

export default function Research() {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [extraUrl, setExtraUrl] = useState('');
  const [depth, setDepth] = useState<'brief' | 'detailed'>('detailed');
  const search = useAiRequest<SearchRes>();
  const analyze = useAiRequest<AnalyzeRes>();
  const [siteUrl, setSiteUrl] = useState('');
  const [siteQ, setSiteQ] = useState('Summarize what this website offers, its audience, key messages and calls to action.');
  const site = useAiRequest<AnalyzeRes>();

  const doSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (query.trim().length < 2) return;
    analyze.reset();
    const r = await search.run('/research/search', { query });
    if (r) setSelected(r.results.slice(0, 4).map((h) => h.url));
  };

  const toggle = (url: string) => setSelected((s) => (s.includes(url) ? s.filter((x) => x !== url) : s.length >= 5 ? s : [...s, url]));

  const addUrl = () => {
    const u = extraUrl.trim();
    if (!u) return;
    const full = /^https?:\/\//.test(u) ? u : `https://${u}`;
    if (!selected.includes(full) && selected.length < 5) setSelected([...selected, full]);
    setExtraUrl('');
  };

  return (
    <div>
      <PageHeader title="Research" description="Live information from public sources, with citations and retrieval timestamps. AI analysis is labelled separately." icon="Telescope" />
      <Tabs defaultValue="topic">
        <TabsList>
          <TabsTrigger value="topic"><Search /> Topic research</TabsTrigger>
          <TabsTrigger value="site"><Globe /> Website analysis</TabsTrigger>
        </TabsList>
        <TabsContent value="topic" className="space-y-5">
          <form onSubmit={doSearch} className="flex flex-col gap-2 sm:flex-row">
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="What do you want to research? e.g. short-form video trends for B2B" maxLength={300} className="h-11" />
            <Button type="submit" size="lg" loading={search.loading}><Search /> Search live sources</Button>
          </form>
          <ErrorBox error={search.error} onRetry={search.retry} />
          {search.data && (
            <div className="space-y-4 rounded-2xl border bg-card/70 p-5 animate-fade-up">
              <div className="flex flex-wrap items-center gap-2">
                <SourceBadge source="live_retrieved" />
                <span className="text-xs text-muted-foreground">Retrieved {fmtDate(search.data.retrievedAt, true)}</span>
                {search.data.sources.map((s) => (
                  <Badge key={s.name} variant={s.ok ? 'success' : 'danger'} title={s.error ?? ''}>
                    {s.ok ? <CheckCircle2 /> : <XCircle />} {s.name}: {s.ok ? `${s.count} results` : 'unavailable'}
                  </Badge>
                ))}
              </div>
              {search.data.results.length === 0 && <p className="text-sm text-muted-foreground">No results were returned by the public sources. Try different words, or add a URL below.</p>}
              <ul className="space-y-2">
                {search.data.results.map((h) => (
                  <li key={h.url}>
                    <label className={cn('flex cursor-pointer gap-3 rounded-xl border p-3 transition hover:border-primary/40', selected.includes(h.url) && 'border-primary bg-primary/5')}>
                      <input type="checkbox" checked={selected.includes(h.url)} onChange={() => toggle(h.url)} className="mt-1 h-4 w-4 accent-[hsl(var(--primary))]" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-sm font-medium">
                          {h.title}
                          <a href={h.url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="text-muted-foreground hover:text-primary" aria-label="Open source"><ExternalLink className="h-3.5 w-3.5" /></a>
                        </div>
                        <div className="truncate text-xs text-emerald-600 dark:text-emerald-400">{h.url}</div>
                        {h.snippet && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{h.snippet}</p>}
                      </div>
                      <Badge variant="outline">{h.source}</Badge>
                    </label>
                  </li>
                ))}
              </ul>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input value={extraUrl} onChange={(e) => setExtraUrl(e.target.value)} placeholder="Add your own source URL" onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addUrl())} />
                <Button variant="outline" onClick={addUrl}><Plus /> Add URL</Button>
              </div>
              {selected.filter((u) => !search.data!.results.some((r) => r.url === u)).map((u) => (
                <div key={u} className="flex items-center gap-2 text-xs"><Badge variant="secondary">Your URL</Badge><span className="truncate">{u}</span><button className="text-destructive" onClick={() => toggle(u)}>remove</button></div>
              ))}
              <div className="flex flex-wrap items-end gap-3">
                <Field label="Depth">
                  <Select value={depth} onChange={(e) => setDepth(e.target.value as typeof depth)}>
                    <option value="brief">Brief</option>
                    <option value="detailed">Detailed</option>
                  </Select>
                </Field>
                <Button onClick={() => analyze.run('/research/analyze', { query, urls: selected, depth })} loading={analyze.loading} disabled={!selected.length}>
                  <Telescope /> Read {selected.length} source{selected.length === 1 ? '' : 's'} & write summary
                </Button>
                <span className="text-xs text-muted-foreground">Up to 5 sources.</span>
              </div>
            </div>
          )}
          {analyze.loading && <Thinking label="Reading sources and writing a cited summary…" />}
          <ErrorBox error={analyze.error} onRetry={analyze.retry} />
          {analyze.data && !analyze.loading && <ResearchResult r={analyze.data} />}
        </TabsContent>
        <TabsContent value="site" className="space-y-5">
          <div className="grid gap-3 rounded-2xl border bg-card/70 p-5 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <Field label="Website URL"><Input value={siteUrl} onChange={(e) => setSiteUrl(e.target.value)} placeholder="https://example.com" /></Field>
            <Field label="What do you want to know?"><Input value={siteQ} onChange={(e) => setSiteQ(e.target.value)} maxLength={500} /></Field>
            <Button
              loading={site.loading}
              disabled={!siteUrl.trim() || siteQ.trim().length < 2}
              onClick={() => site.run('/research/analyze', { query: siteQ, urls: [/^https?:\/\//.test(siteUrl) ? siteUrl : `https://${siteUrl}`], depth: 'detailed' })}
            >
              <Globe /> Analyze
            </Button>
          </div>
          {site.loading && <Thinking label="Retrieving the page and analyzing…" />}
          <ErrorBox error={site.error} onRetry={site.retry} />
          {site.data && !site.loading && <ResearchResult r={site.data} />}
        </TabsContent>
      </Tabs>
    </div>
  );
}

function ResearchResult({ r }: { r: AnalyzeRes }) {
  const sourcesMd = r.citedSources.map((s) => `[${s.n}] ${s.title} — ${s.url} (retrieved ${s.retrievedAt})`).join('\n');
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border bg-card/70 p-4">
        <div className="mb-2 flex items-center gap-2 text-sm font-semibold"><SourceBadge source="live_retrieved" /> Sources</div>
        <ol className="space-y-1.5 text-sm">
          {r.sources.map((s, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2">
              {s.ok ? <CheckCircle2 className="h-4 w-4 text-emerald-500" /> : <XCircle className="h-4 w-4 text-destructive" />}
              {s.ok && <span className="font-mono text-xs">[{r.citedSources.find((c) => c.url === s.url)?.n}]</span>}
              <a href={s.url} target="_blank" rel="noopener noreferrer" className="truncate hover:text-primary hover:underline">{s.title}</a>
              <span className="text-xs text-muted-foreground">{s.ok ? `retrieved ${fmtDate(s.retrievedAt, true)}` : `could not be accessed: ${s.error}`}</span>
            </li>
          ))}
        </ol>
      </div>
      <AiOutput
        output={`${r.summary}\n\n---\n**Sources**\n\n${sourcesMd.split('\n').map((l) => `- ${l}`).join('\n')}`}
        meta={r}
        title={r.query}
        save={{ kind: 'research', title: r.query, meta: { sources: r.citedSources } }}
        filename={`research-${r.query}`}
      />
    </div>
  );
}
