import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Papa from 'papaparse';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download, FileUp, FlaskRound, Plus, Sparkles, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/api';
import { useAiRequest } from '@/hooks/use-ai';
import { cn, downloadText, slug, todayISO } from '@/lib/utils';
import { AiOutput, ConfirmDialog, EmptyState, ErrorBox, PageHeader, SourceBadge, StatCard, Thinking } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/input';

interface Dataset { id: string; name: string; source: 'csv' | 'manual' | 'demo'; created_at: number; rows: number; first_date: string | null; last_date: string | null }
interface Row { id: string; date: string; channel: string; campaign: string; impressions: number; clicks: number; conversions: number; spend: number; revenue: number; engagements: number }
const METRICS = ['impressions', 'clicks', 'conversions', 'spend', 'revenue', 'engagements'] as const;
const ALIASES: Record<string, string[]> = {
  date: ['date', 'day', 'reporting starts', 'day of week'],
  channel: ['channel', 'platform', 'source', 'network'],
  campaign: ['campaign', 'campaign name', 'ad set', 'adset'],
  impressions: ['impressions', 'impr', 'impr.', 'views', 'reach'],
  clicks: ['clicks', 'link clicks', 'clicks (all)'],
  conversions: ['conversions', 'results', 'leads', 'purchases', 'conv.'],
  spend: ['spend', 'cost', 'amount spent', 'amount spent (inr)', 'amount spent (usd)'],
  revenue: ['revenue', 'conversion value', 'purchase value', 'value'],
  engagements: ['engagements', 'engagement', 'post engagement', 'interactions'],
};
const SOURCE_LABEL = { csv: { label: 'CSV import', variant: 'secondary' as const }, manual: { label: 'Manual entry', variant: 'secondary' as const }, demo: { label: 'DEMO DATA', variant: 'warning' as const } };
const COLORS = ['#3b82f6', '#8b5cf6', '#10b981', '#f59e0b', '#f43f5e', '#06b6d4'];

function normDate(v: string): string | null {
  const s = String(v ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : todayISO(d);
}
const num = (v: unknown) => {
  const n = Number(String(v ?? '').replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

export default function Analytics() {
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [del, setDel] = useState<Dataset | null>(null);
  const [question, setQuestion] = useState('');
  const [showAll, setShowAll] = useState(false);
  const ai = useAiRequest<{ output: string; model: string; generatedAt: string; dataSource: string }>();

  const loadDatasets = useCallback(async () => {
    try {
      const r = await api<{ items: Dataset[] }>('/analytics/datasets');
      setDatasets(r.items);
      setActive((a) => a ?? r.items[0]?.id ?? null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);
  useEffect(() => {
    loadDatasets();
  }, [loadDatasets]);

  const ds = datasets.find((d) => d.id === active) ?? null;
  const loadRows = useCallback(async () => {
    if (!active) return setRows([]);
    try {
      const qs = new URLSearchParams();
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);
      const r = await api<{ rows: Row[] }>(`/analytics/datasets/${active}/rows?${qs}`);
      setRows(r.rows);
      ai.reset();
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [active, from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    loadRows();
  }, [loadRows]);

  const totals = useMemo(() => {
    const t = Object.fromEntries(METRICS.map((m) => [m, 0])) as Record<(typeof METRICS)[number], number>;
    for (const r of rows) for (const m of METRICS) t[m] += Number(r[m]) || 0;
    return t;
  }, [rows]);
  const byDate = useMemo(() => {
    const map = new Map<string, Record<string, number | string>>();
    for (const r of rows) {
      const e = map.get(r.date) ?? { date: r.date, clicks: 0, conversions: 0, impressions: 0, spend: 0, revenue: 0, engagements: 0 };
      for (const m of METRICS) (e[m] as number) += Number(r[m]) || 0;
      map.set(r.date, e);
    }
    return [...map.values()].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  }, [rows]);
  const byChannel = useMemo(() => {
    const map = new Map<string, Record<string, number | string>>();
    for (const r of rows) {
      const k = r.channel || 'Unspecified';
      const e = map.get(k) ?? { channel: k, clicks: 0, conversions: 0, spend: 0, revenue: 0, impressions: 0, engagements: 0 };
      for (const m of METRICS) (e[m] as number) += Number(r[m]) || 0;
      map.set(k, e);
    }
    return [...map.values()];
  }, [rows]);

  const ctr = totals.impressions ? (totals.clicks / totals.impressions) * 100 : 0;
  const cvr = totals.clicks ? (totals.conversions / totals.clicks) * 100 : 0;
  const roas = totals.spend ? totals.revenue / totals.spend : 0;
  const f = (n: number, d = 0) => n.toLocaleString(undefined, { maximumFractionDigits: d });

  const downloadReport = () => {
    if (!ds) return;
    const lines = [
      `# Marketing report: ${ds.name}`,
      ds.source === 'demo' ? '\n> **DEMO DATA — these are not real campaign results.**\n' : `\nData source: ${SOURCE_LABEL[ds.source].label}\n`,
      `Date range: ${from || ds.first_date} to ${to || ds.last_date}`,
      `Generated: ${new Date().toLocaleString()}`,
      '',
      '| KPI | Value |',
      '|---|---|',
      `| Impressions | ${f(totals.impressions)} |`,
      `| Clicks | ${f(totals.clicks)} |`,
      `| CTR | ${ctr.toFixed(2)}% |`,
      `| Conversions | ${f(totals.conversions)} |`,
      `| Conversion rate | ${cvr.toFixed(2)}% |`,
      `| Spend | ${f(totals.spend, 2)} |`,
      `| Revenue | ${f(totals.revenue, 2)} |`,
      `| ROAS | ${roas.toFixed(2)} |`,
      `| Engagements | ${f(totals.engagements)} |`,
      '',
      '## By channel',
      '| Channel | Impressions | Clicks | Conversions | Spend | Revenue |',
      '|---|---|---|---|---|---|',
      ...byChannel.map((c) => `| ${c.channel} | ${f(c.impressions as number)} | ${f(c.clicks as number)} | ${f(c.conversions as number)} | ${f(c.spend as number, 2)} | ${f(c.revenue as number, 2)} |`),
    ];
    if (ai.data) lines.push('', '## AI insights (AI-generated)', '', ai.data.output);
    downloadText(`report-${slug(ds.name)}.md`, lines.join('\n'));
  };
  const downloadCsv = () => {
    if (!ds) return;
    const csv = Papa.unparse(rows.map(({ id: _id, ...r }) => r));
    downloadText(`${slug(ds.name)}.csv`, csv, 'text/csv');
  };

  return (
    <div>
      <PageHeader
        title="Marketing Analytics"
        description="Import your own campaign data (CSV) or enter it manually to get KPIs, charts and AI insights."
        icon="BarChart3"
        actions={
          <>
            <Button variant="outline" onClick={async () => { try { const r = await api<{ id: string }>('/analytics/datasets/demo', { method: 'POST' }); toast.success('Demo dataset created (clearly labelled as demo)'); await loadDatasets(); setActive(r.id); } catch (e) { toast.error(errorMessage(e)); } }}><FlaskRound /> Load demo data</Button>
            <Button variant="outline" onClick={() => setManualOpen(true)}><Plus /> Manual entry</Button>
            <Button onClick={() => setImportOpen(true)}><FileUp /> Import CSV</Button>
          </>
        }
      />
      <ErrorBox error={error} />
      {!datasets.length ? (
        <EmptyState icon="BarChart3" title="No data yet" description="Import a CSV export from Google Ads, Meta, LinkedIn or a spreadsheet, enter numbers manually, or explore with clearly-labelled demo data." />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            {datasets.map((d) => (
              <button key={d.id} onClick={() => setActive(d.id)} className={cn('flex items-center gap-2 rounded-xl border px-3 py-2 text-sm', active === d.id ? 'border-primary bg-primary/10' : 'hover:bg-accent')}>
                {d.name}
                <Badge variant={SOURCE_LABEL[d.source].variant}>{SOURCE_LABEL[d.source].label}</Badge>
              </button>
            ))}
          </div>
          {ds && (
            <>
              {ds.source === 'demo' && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm font-medium text-amber-700 dark:text-amber-300">
                  ⚠ You are viewing DEMO DATA generated by the app. These numbers are not real campaign results.
                </div>
              )}
              <div className="flex flex-wrap items-end gap-3 rounded-2xl border bg-card/70 p-4">
                <Field label="From"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
                <Field label="To"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
                {(from || to) && <Button variant="ghost" onClick={() => { setFrom(''); setTo(''); }}>Clear dates</Button>}
                <div className="text-xs text-muted-foreground">{rows.length} rows · {ds.first_date} → {ds.last_date}</div>
                <div className="ml-auto flex flex-wrap gap-2">
                  {ds.source === 'manual' && <Button variant="outline" size="sm" onClick={() => setManualOpen(true)}><Plus /> Add rows</Button>}
                  <Button variant="outline" size="sm" onClick={downloadCsv}><Download /> CSV</Button>
                  <Button variant="outline" size="sm" onClick={downloadReport}><Download /> Report</Button>
                  <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setDel(ds)}><Trash2 /> Delete dataset</Button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <StatCard label="Impressions" value={f(totals.impressions)} icon="Activity" color="#3b82f6" hint={`${f(totals.engagements)} engagements`} />
                <StatCard label="Clicks · CTR" value={f(totals.clicks)} icon="Target" color="#8b5cf6" hint={`CTR ${ctr.toFixed(2)}%`} />
                <StatCard label="Conversions" value={f(totals.conversions)} icon="Trophy" color="#10b981" hint={`Conv. rate ${cvr.toFixed(2)}%`} />
                <StatCard label="Spend · ROAS" value={f(totals.spend, 2)} icon="DollarSign" color="#f59e0b" hint={`Revenue ${f(totals.revenue, 2)} · ROAS ${roas.toFixed(2)}`} />
              </div>
              {rows.length > 0 && (
                <div className="grid gap-5 xl:grid-cols-2">
                  <div className="rounded-2xl border bg-card/70 p-4">
                    <div className="mb-2 flex items-center gap-2 text-sm font-semibold">Clicks & conversions over time <SourceBadge source={ds.source === 'demo' ? 'demo' : 'user_provided'} /></div>
                    <ResponsiveContainer width="100%" height={260}>
                      <AreaChart data={byDate}>
                        <defs>
                          <linearGradient id="g1" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#3b82f6" stopOpacity={0.4} /><stop offset="100%" stopColor="#3b82f6" stopOpacity={0} /></linearGradient>
                          <linearGradient id="g2" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#10b981" stopOpacity={0.4} /><stop offset="100%" stopColor="#10b981" stopOpacity={0} /></linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                        <XAxis dataKey="date" tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} />
                        <YAxis tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} />
                        <Tooltip contentStyle={{ background: 'hsl(var(--popover))', border: '1px solid hsl(var(--border))', borderRadius: 12 }} />
                        <Legend />
                        <Area type="monotone" dataKey="clicks" stroke="#3b82f6" fill="url(#g1)" strokeWidth={2} />
                        <Area type="monotone" dataKey="conversions" stroke="#10b981" fill="url(#g2)" strokeWidth={2} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="rounded-2xl border bg-card/70 p-4">
                    <div className="mb-2 text-sm font-semibold">By channel</div>
                    <ResponsiveContainer width="100%" height={260}>
                      <BarChart data={byChannel}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                        <XAxis dataKey="channel" tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} />
                        <YAxis tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} />
                        <Tooltip contentStyle={{ background: 'hsl(var(--popover))', border: '1px solid hsl(var(--border))', borderRadius: 12 }} />
                        <Legend />
                        <Bar dataKey="clicks" fill={COLORS[0]} radius={[6, 6, 0, 0]} />
                        <Bar dataKey="conversions" fill={COLORS[2]} radius={[6, 6, 0, 0]} />
                        <Bar dataKey="spend" fill={COLORS[3]} radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}
              <div className="space-y-3 rounded-2xl border bg-card/70 p-4">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Optional: ask something specific (e.g. Which channel should get more budget?)" maxLength={1000} />
                  <Button onClick={() => ai.run(`/analytics/datasets/${ds.id}/insights`, { from: from || undefined, to: to || undefined, question })} loading={ai.loading} disabled={!rows.length}><Sparkles /> AI insights</Button>
                </div>
                {ai.loading && <Thinking label="Analyzing your data…" />}
                <ErrorBox error={ai.error} onRetry={ai.retry} />
                {ai.data && !ai.loading && <AiOutput output={ai.data.output} meta={ai.data} title={`Insights${ds.source === 'demo' ? ' (based on DEMO data)' : ''}`} onRegenerate={ai.retry} filename={`insights-${ds.name}`} />}
              </div>
              <div className="overflow-x-auto rounded-2xl border bg-card/70">
                <table className="w-full text-sm">
                  <thead className="bg-muted/60 text-left text-xs text-muted-foreground">
                    <tr>{['Date', 'Channel', 'Campaign', ...METRICS, ''].map((h) => <th key={h} className="px-3 py-2 font-medium capitalize">{h}</th>)}</tr>
                  </thead>
                  <tbody>
                    {rows.slice(showAll ? -1000 : -25).reverse().map((r) => (
                      <tr key={r.id} className="border-t">
                        <td className="px-3 py-1.5 whitespace-nowrap">{r.date}</td>
                        <td className="px-3 py-1.5">{r.channel}</td>
                        <td className="px-3 py-1.5">{r.campaign}</td>
                        {METRICS.map((m) => <td key={m} className="px-3 py-1.5 tabular-nums">{f(r[m], 2)}</td>)}
                        <td className="px-3 py-1.5">
                          {ds.source !== 'demo' && (
                            <button aria-label="Delete row" className="text-destructive" onClick={async () => { try { await api(`/analytics/datasets/${ds.id}/rows/${r.id}`, { method: 'DELETE' }); loadRows(); loadDatasets(); } catch (e) { toast.error(errorMessage(e)); } }}><Trash2 className="h-3.5 w-3.5" /></button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {rows.length > 25 && (
                  <div className="flex items-center justify-center gap-3 p-2 text-xs text-muted-foreground">
                    Showing latest {showAll ? Math.min(rows.length, 1000) : 25} of {rows.length} rows (all rows are used in charts, KPIs and downloads).
                    <Button size="sm" variant="ghost" onClick={() => setShowAll(!showAll)}>{showAll ? 'Show fewer' : 'Show more'}</Button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}
      <ImportDialog open={importOpen} onOpenChange={setImportOpen} onDone={async (id) => { await loadDatasets(); setActive(id); }} />
      <ManualDialog open={manualOpen} onOpenChange={setManualOpen} dataset={ds?.source === 'manual' ? ds : null} onDone={async (id) => { await loadDatasets(); setActive(id); loadRows(); }} />
      <ConfirmDialog
        open={Boolean(del)}
        onOpenChange={(v) => !v && setDel(null)}
        title="Delete dataset?"
        description={`${del?.name} and all its rows will be removed.`}
        onConfirm={async () => {
          await api(`/analytics/datasets/${del!.id}`, { method: 'DELETE' });
          setActive(null);
          await loadDatasets();
          toast.success('Dataset deleted');
        }}
      />
    </div>
  );
}

function ImportDialog({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (v: boolean) => void; onDone: (id: string) => void }) {
  const [name, setName] = useState('');
  const [parsed, setParsed] = useState<{ headers: string[]; data: Record<string, string>[] } | null>(null);
  const [map, setMap] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const onFile = (file: File) => {
    if (file.size > 5 * 1024 * 1024) return toast.error('CSV is too large (max 5 MB).');
    setName(file.name.replace(/\.csv$/i, ''));
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (res) => {
        const headers = res.meta.fields ?? [];
        const m: Record<string, string> = {};
        for (const [k, aliases] of Object.entries(ALIASES)) {
          const h = headers.find((x) => aliases.includes(x.trim().toLowerCase()));
          if (h) m[k] = h;
        }
        setMap(m);
        setParsed({ headers, data: res.data.slice(0, 5000) });
      },
      error: (err) => toast.error(`Could not read CSV: ${err.message}`),
    });
  };

  const rows = parsed
    ? parsed.data
        .map((r) => {
          const date = normDate(r[map.date]);
          if (!date) return null;
          return {
            date,
            channel: String(r[map.channel] ?? '').slice(0, 60),
            campaign: String(r[map.campaign] ?? '').slice(0, 120),
            ...Object.fromEntries(METRICS.map((m) => [m, map[m] ? num(r[map[m]]) : 0])),
          };
        })
        .filter(Boolean)
    : [];

  const save = async () => {
    setBusy(true);
    try {
      const r = await api<{ id: string; inserted: number }>('/analytics/datasets', { json: { name: name || 'CSV import', source: 'csv', rows } });
      toast.success(`Imported ${r.inserted} rows`);
      onDone(r.id);
      onOpenChange(false);
      setParsed(null);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Import CSV" description="Columns are matched automatically. Adjust the mapping if needed. Only a date column is required." wide>
        <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
        <Button variant="outline" onClick={() => fileRef.current?.click()}><FileUp /> Choose CSV file</Button>
        {parsed && (
          <>
            <Field label="Dataset name"><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} /></Field>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {Object.keys(ALIASES).map((k) => (
                <Field key={k} label={k}>
                  <select className="h-9 w-full rounded-lg border border-input bg-background px-2 text-sm" value={map[k] ?? ''} onChange={(e) => setMap({ ...map, [k]: e.target.value })}>
                    <option value="">— not in file —</option>
                    {parsed.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                  </select>
                </Field>
              ))}
            </div>
            <p className="text-sm">{rows.length} of {parsed.data.length} rows have a valid date and will be imported.</p>
            <Button onClick={save} loading={busy} disabled={!rows.length || !map.date}>Import {rows.length} rows</Button>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ManualDialog({ open, onOpenChange, dataset, onDone }: { open: boolean; onOpenChange: (v: boolean) => void; dataset: Dataset | null; onDone: (id: string) => void }) {
  const blank = () => ({ date: todayISO(), channel: '', campaign: '', impressions: '', clicks: '', conversions: '', spend: '', revenue: '', engagements: '' });
  const [name, setName] = useState('My campaign data');
  const [r, setR] = useState(blank());
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const row = { ...r, ...Object.fromEntries(METRICS.map((m) => [m, num(r[m])])) };
      let id = dataset?.id;
      if (id) await api(`/analytics/datasets/${id}/rows`, { json: { rows: [row] } });
      else id = (await api<{ id: string }>('/analytics/datasets', { json: { name, source: 'manual', rows: [row] } })).id;
      toast.success('Row added');
      setR({ ...blank(), channel: r.channel, campaign: r.campaign });
      onDone(id!);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={dataset ? `Add row to “${dataset.name}”` : 'New manual dataset'} description="Enter your real numbers for one day / campaign. Add as many rows as you like." wide>
        {!dataset && <Field label="Dataset name"><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} /></Field>}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Field label="Date"><Input type="date" value={r.date} onChange={(e) => setR({ ...r, date: e.target.value })} /></Field>
          <Field label="Channel"><Input value={r.channel} onChange={(e) => setR({ ...r, channel: e.target.value })} maxLength={60} /></Field>
          <Field label="Campaign"><Input value={r.campaign} onChange={(e) => setR({ ...r, campaign: e.target.value })} maxLength={120} /></Field>
          {METRICS.map((m) => (
            <Field key={m} label={m[0].toUpperCase() + m.slice(1)}><Input inputMode="decimal" value={r[m]} onChange={(e) => setR({ ...r, [m]: e.target.value })} /></Field>
          ))}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Done</Button>
          <Button onClick={save} loading={busy} disabled={!r.date}><Plus /> Add row</Button>
        </div>
        <p className="text-xs text-muted-foreground">Each row is saved immediately when you press Add row.</p>
      </DialogContent>
    </Dialog>
  );
}
