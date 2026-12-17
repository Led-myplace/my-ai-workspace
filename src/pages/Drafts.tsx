import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Copy, Download, Eye, Pencil, Save, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/api';
import { cn, copyText, downloadText, fmtDate, slug } from '@/lib/utils';
import { useList } from '@/hooks/use-ai';
import { ConfirmDialog, EmptyState, ErrorBox, LoadingBlock, Markdown, PageHeader } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input, Select, Textarea } from '@/components/ui/input';

interface Draft { id: string; kind: string; platform: string; title: string; content: string; meta: Record<string, unknown> | null; createdAt: number; updatedAt: number }
const KINDS: Record<string, string> = { social: 'Social', email: 'Email', ad: 'Ads', seo: 'SEO', research: 'Research', document: 'Document', custom: 'Custom assistant', plan: 'Plans', other: 'Other' };

export default function Drafts() {
  const [params, setParams] = useSearchParams();
  const { items, setItems, loading, error, load } = useList<Draft>('/data/drafts?limit=1000');
  const [kind, setKind] = useState(params.get('kind') ?? '');
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<Draft | null>(null);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState<Draft | null>(null);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    const id = params.get('id');
    if (id && items.length) {
      const d = items.find((x) => x.id === id);
      if (d) select(d);
    }
  }, [items]); // eslint-disable-line react-hooks/exhaustive-deps

  const select = (d: Draft) => {
    setSel(d);
    setTitle(d.title);
    setContent(d.content);
    setEditing(false);
  };
  const list = items.filter((d) => (!kind || d.kind === kind) && (!q || `${d.title} ${d.content}`.toLowerCase().includes(q.toLowerCase())));
  const save = async () => {
    if (!sel) return;
    setBusy(true);
    try {
      const r = await api<{ item: Draft }>(`/data/drafts/${sel.id}`, { method: 'PUT', json: { title, content } });
      setItems((xs) => xs.map((x) => (x.id === sel.id ? r.item : x)));
      setSel(r.item);
      setEditing(false);
      toast.success('Draft updated');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader title="Saved Drafts" description="Everything you saved from the AI tools. Edit, copy, download or delete." icon="Folder" />
      <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
        <div className="space-y-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search drafts" className="pl-9" />
          </div>
          <Select value={kind} onChange={(e) => { setKind(e.target.value); setParams(e.target.value ? { kind: e.target.value } : {}); }}>
            <option value="">All types</option>
            {Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <ErrorBox error={error} onRetry={load} />
          {loading ? <LoadingBlock /> : list.length ? (
            <ul className="max-h-[65vh] space-y-2 overflow-y-auto pr-1">
              {list.map((d) => (
                <li key={d.id}>
                  <button onClick={() => select(d)} className={cn('w-full rounded-xl border bg-card/60 p-3 text-left transition hover:border-primary/40', sel?.id === d.id && 'border-primary bg-primary/5')}>
                    <div className="flex items-center gap-2"><Badge variant="secondary">{KINDS[d.kind] ?? d.kind}</Badge>{d.platform && <Badge variant="outline">{d.platform}</Badge>}</div>
                    <div className="mt-1.5 truncate text-sm font-medium">{d.title}</div>
                    <div className="text-[11px] text-muted-foreground">{fmtDate(d.updatedAt, true)}</div>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon="Folder" title="No drafts" description="Use “Save draft” on any AI result." />
          )}
        </div>
        <div className="min-w-0">
          {!sel ? (
            <EmptyState icon="FileText" title="Select a draft" />
          ) : (
            <div className="rounded-2xl border bg-card/70">
              <div className="flex flex-wrap items-center gap-2 border-b p-3">
                {editing ? <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} className="h-9 flex-1" /> : <h2 className="flex-1 truncate font-semibold">{sel.title}</h2>}
                <div className="flex flex-wrap gap-1">
                  {editing ? (
                    <>
                      <Button size="sm" variant="outline" onClick={() => { setEditing(false); setTitle(sel.title); setContent(sel.content); }}><Eye /> Cancel</Button>
                      <Button size="sm" onClick={save} loading={busy} disabled={!title.trim() || !content.trim()}><Save /> Save</Button>
                    </>
                  ) : (
                    <>
                      <Button size="sm" variant="ghost" onClick={() => setEditing(true)}><Pencil /> Edit</Button>
                      <Button size="sm" variant="ghost" onClick={() => copyText(sel.content)}><Copy /> Copy</Button>
                      <Button size="sm" variant="ghost" onClick={() => downloadText(`${slug(sel.title)}.md`, sel.content)}><Download /> Download</Button>
                      <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setDel(sel)}><Trash2 /> Delete</Button>
                    </>
                  )}
                </div>
              </div>
              <div className="p-5">
                {editing ? <Textarea value={content} onChange={(e) => setContent(e.target.value)} rows={22} className="font-mono text-sm" maxLength={100000} /> : <Markdown>{sel.content}</Markdown>}
              </div>
            </div>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={Boolean(del)}
        onOpenChange={(v) => !v && setDel(null)}
        title="Delete draft?"
        description={del?.title}
        onConfirm={async () => {
          await api(`/data/drafts/${del!.id}`, { method: 'DELETE' });
          setItems((xs) => xs.filter((x) => x.id !== del!.id));
          setSel(null);
          toast.success('Draft deleted');
        }}
      />
    </div>
  );
}
