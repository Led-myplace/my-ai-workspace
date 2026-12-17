import { useEffect, useRef, useState } from 'react';
import { Download, FileText, FileUp, ListChecks, ListTree, MessageCircleQuestion, ScrollText, Search, Sparkles, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { api, downloadFromApi, errorMessage } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { DOC_ACCEPT, DOC_MAX_BYTES, extractText } from '@/lib/extract';
import { cn, fmtDate } from '@/lib/utils';
import { useAiRequest, useList } from '@/hooks/use-ai';
import { AiOutput, ConfirmDialog, EmptyState, ErrorBox, LoadingBlock, PageHeader, SourceBadge, Thinking } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';

interface Doc { id: string; name: string; mime: string; size: number; chars: number; preview: string; hasOriginal: boolean; created_at: number }
interface FullDoc extends Omit<Doc, 'chars' | 'preview'> { text: string }

const ACTIONS = [
  { id: 'summarize', label: 'Summarize', icon: ScrollText },
  { id: 'actions', label: 'Action items', icon: ListChecks },
  { id: 'extract', label: 'Key information', icon: Sparkles },
  { id: 'outline', label: 'Outline', icon: ListTree },
] as const;

export default function Documents() {
  const { system } = useApp();
  const { items, loading, error, load } = useList<Doc>('/documents');
  const [selected, setSelected] = useState<FullDoc | null>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<{ id: string; name: string; snippet: string }[] | null>(null);
  const [question, setQuestion] = useState('');
  const [del, setDel] = useState<Doc | null>(null);
  const [delAll, setDelAll] = useState(false);
  const [lastAction, setLastAction] = useState('');
  const ai = useAiRequest<{ output: string; model: string; latencyMs: number; generatedAt: string; notes: string }>();
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    load();
  }, [load]);

  const open = async (id: string) => {
    try {
      const r = await api<{ item: FullDoc }>(`/documents/${id}`);
      setSelected(r.item);
      ai.reset();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const upload = async (file: File) => {
    if (file.size > DOC_MAX_BYTES) return toast.error('File is too large (max 10 MB).');
    if (!/\.(pdf|docx|txt|md)$/i.test(file.name)) return toast.error('Supported files: PDF, DOCX, TXT, MD.');
    setUploading('Extracting text…');
    try {
      const text = await extractText(file, setUploading);
      if (!text.trim()) throw new Error('No readable text found. Scanned PDFs (images) are not supported.');
      setUploading('Uploading securely…');
      const fd = new FormData();
      fd.append('file', file);
      fd.append('text', text);
      const r = await api<{ id: string; note: string }>('/documents', { form: fd });
      toast.success(`Uploaded ${file.name}`);
      if (r.note) toast.info(r.note);
      await load();
      open(r.id);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setUploading(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    if (q.trim().length < 2) return setResults(null);
    try {
      const r = await api<{ items: typeof results }>(`/documents/search?q=${encodeURIComponent(q)}`);
      setResults(r.items);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const runAi = (action: string) => {
    if (!selected) return;
    setLastAction(action);
    ai.run(`/documents/${selected.id}/ai`, { action, question: action === 'ask' ? question : '' });
  };

  return (
    <div>
      <PageHeader
        title="My Documents"
        description="Upload PDF, DOCX or TXT files, then summarize, ask questions and extract key information."
        icon="FileSearch"
        actions={items.length > 0 && <Button variant="ghost" className="text-destructive" onClick={() => setDelAll(true)}><Trash2 /> Delete all</Button>}
      />
      <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
        <div className="space-y-4">
          <div
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) upload(f); }}
            className={cn('rounded-2xl border-2 border-dashed p-6 text-center transition', drag ? 'border-primary bg-primary/5' : 'border-border')}
          >
            <FileUp className="mx-auto h-8 w-8 text-primary" />
            <p className="mt-2 text-sm font-medium">Drop a file here</p>
            <p className="text-xs text-muted-foreground">PDF, DOCX, TXT, MD · max 10 MB{system?.storage === 'd1' ? ' (originals over 1.8 MB keep text only)' : ''}</p>
            <input ref={fileRef} type="file" accept={DOC_ACCEPT} className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
            <Button className="mt-3" size="sm" onClick={() => fileRef.current?.click()} loading={Boolean(uploading)}><Upload /> {uploading ?? 'Choose file'}</Button>
          </div>
          <form onSubmit={search} className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => { setQ(e.target.value); if (!e.target.value) setResults(null); }} placeholder="Search inside documents" className="pl-9" />
          </form>
          {results && (
            <div className="space-y-2 rounded-2xl border bg-card/70 p-3">
              <div className="text-xs font-semibold text-muted-foreground">{results.length} match{results.length === 1 ? '' : 'es'}</div>
              {results.map((r) => (
                <button key={r.id} onClick={() => open(r.id)} className="block w-full rounded-lg p-2 text-left text-sm hover:bg-accent">
                  <div className="font-medium">{r.name}</div>
                  <div className="text-xs text-muted-foreground">{r.snippet}</div>
                </button>
              ))}
            </div>
          )}
          <ErrorBox error={error} onRetry={load} />
          {loading ? <LoadingBlock /> : items.length ? (
            <ul className="space-y-2">
              {items.map((d) => (
                <li key={d.id}>
                  <button onClick={() => open(d.id)} className={cn('flex w-full items-start gap-3 rounded-xl border bg-card/60 p-3 text-left transition hover:border-primary/40', selected?.id === d.id && 'border-primary bg-primary/5')}>
                    <FileText className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{d.name}</div>
                      <div className="text-xs text-muted-foreground">{(d.size / 1024).toFixed(0)} KB · {Number(d.chars).toLocaleString()} chars · {fmtDate(d.created_at)}</div>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon="FileText" title="No documents yet" description="Upload your first document to analyze it with AI." />
          )}
        </div>

        <div className="min-w-0 space-y-4">
          {!selected ? (
            <EmptyState icon="FileSearch" title="Select a document" description="Pick a document on the left, or upload a new one." />
          ) : (
            <>
              <div className="rounded-2xl border bg-card/70 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="truncate text-lg font-semibold">{selected.name}</h2>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <SourceBadge source="user_provided" />
                      <span>{selected.text.length.toLocaleString()} characters</span>
                      {!selected.hasOriginal && <Badge variant="outline">text only</Badge>}
                    </div>
                  </div>
                  <div className="flex gap-1">
                    {selected.hasOriginal && (
                      <Button size="sm" variant="outline" onClick={() => downloadFromApi(`/documents/${selected.id}/file`, selected.name).catch((e) => toast.error(errorMessage(e)))}><Download /> Original</Button>
                    )}
                    <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setDel(selected as unknown as Doc)}><Trash2 /> Delete</Button>
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  {ACTIONS.map((a) => (
                    <Button key={a.id} variant="secondary" size="sm" onClick={() => runAi(a.id)} loading={ai.loading && lastAction === a.id} disabled={ai.loading}>
                      <a.icon /> {a.label}
                    </Button>
                  ))}
                </div>
                <form onSubmit={(e) => { e.preventDefault(); if (question.trim()) runAi('ask'); }} className="mt-3 flex gap-2">
                  <Input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ask a question about this document…" maxLength={2000} />
                  <Button type="submit" disabled={!question.trim() || ai.loading} loading={ai.loading && lastAction === 'ask'}><MessageCircleQuestion /> Ask</Button>
                </form>
                <details className="mt-4 text-sm">
                  <summary className="cursor-pointer text-muted-foreground">Show extracted text</summary>
                  <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded-lg bg-muted p-3 text-xs">{selected.text.slice(0, 50000)}{selected.text.length > 50000 ? '\n…' : ''}</pre>
                </details>
              </div>
              {ai.loading && <Thinking label={selected.text.length > 28000 ? 'Long document: analyzing section by section…' : 'Analyzing document…'} />}
              <ErrorBox error={ai.error} onRetry={ai.retry} />
              {ai.data && !ai.loading && (
                <AiOutput output={ai.data.output} meta={ai.data} title={lastAction === 'ask' ? `Q: ${question}` : ACTIONS.find((a) => a.id === lastAction)?.label} onRegenerate={ai.retry} save={{ kind: 'document', title: `${selected.name}: ${lastAction}`, meta: { documentId: selected.id } }} filename={`${selected.name}-${lastAction}`}>
                  {ai.data.notes && <p className="mt-3 text-xs text-muted-foreground">{ai.data.notes}</p>}
                </AiOutput>
              )}
            </>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={Boolean(del)}
        onOpenChange={(v) => !v && setDel(null)}
        title="Delete document?"
        description={del?.name}
        onConfirm={async () => {
          await api(`/documents/${del!.id}`, { method: 'DELETE' });
          if (selected?.id === del!.id) setSelected(null);
          load();
          toast.success('Document deleted');
        }}
      />
      <ConfirmDialog
        open={delAll}
        onOpenChange={setDelAll}
        title="Delete all documents?"
        description="All uploaded documents and their stored files are permanently removed."
        requireText="DELETE"
        onConfirm={async () => {
          await api('/documents', { method: 'DELETE' });
          setSelected(null);
          load();
          toast.success('All documents deleted');
        }}
      />
    </div>
  );
}
