import { useEffect, useState } from 'react';
import { History, Pencil, Plus, Search, ShieldAlert, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { fmtDate } from '@/lib/utils';
import { useList } from '@/hooks/use-ai';
import { ConfirmDialog, EmptyState, ErrorBox, LoadingBlock, PageHeader } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

interface Mem { id: string; kind: string; title: string; content: string; createdAt: number; updatedAt: number }
interface Hist { id: string; memory_id: string; action: string; title: string; content: string; created_at: number }

const KINDS = [
  { id: 'note', label: 'Note' },
  { id: 'preference', label: 'Preference' },
  { id: 'project', label: 'Project' },
  { id: 'summary', label: 'Conversation summary' },
  { id: 'fact', label: 'Fact about me' },
];

export default function Memory() {
  const { settings, updateSettings } = useApp();
  const { items, loading, error, load } = useList<Mem>('/data/memories?limit=1000');
  const [hist, setHist] = useState<Hist[]>([]);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [edit, setEdit] = useState<Partial<Mem> | null>(null);
  const [del, setDel] = useState<Mem | null>(null);
  const [clearAll, setClearAll] = useState(false);
  const loadHist = () => api<{ items: Hist[] }>('/data/memory-history').then((r) => setHist(r.items)).catch(() => undefined);
  useEffect(() => {
    load();
    loadHist();
  }, [load]);

  const filtered = items.filter((m) => (!kind || m.kind === kind) && (!q || `${m.title} ${m.content}`.toLowerCase().includes(q.toLowerCase())));
  const enabled = settings?.ai.memoryEnabled ?? true;

  return (
    <div>
      <PageHeader
        title="AI Memory"
        description="Notes, preferences and project facts your assistant uses to personalise answers."
        icon="Brain"
        actions={<Button onClick={() => setEdit({ kind: 'note' })}><Plus /> Add memory</Button>}
      />
      <div className="mb-5 flex flex-col gap-3 rounded-2xl border bg-card/70 p-4 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <Switch checked={enabled} onCheckedChange={(v) => updateSettings({ ai: { memoryEnabled: v } }).then(() => toast.success(v ? 'Memory enabled' : 'Memory disabled'))} id="mem-on" />
          <label htmlFor="mem-on" className="text-sm font-medium">Use memories in AI answers</label>
        </div>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground sm:ml-4"><ShieldAlert className="h-3.5 w-3.5" /> Passwords and API keys are blocked from being saved.</p>
        <Button variant="ghost" size="sm" className="text-destructive sm:ml-auto" onClick={() => setClearAll(true)} disabled={!items.length}><Trash2 /> Clear all memory</Button>
      </div>
      <Tabs defaultValue="memories">
        <TabsList>
          <TabsTrigger value="memories">Memories ({items.length})</TabsTrigger>
          <TabsTrigger value="history"><History /> History</TabsTrigger>
        </TabsList>
        <TabsContent value="memories">
          <div className="mb-4 grid gap-2 sm:grid-cols-[1fr_220px]">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search memories" className="pl-9" />
            </div>
            <Select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Filter by type">
              <option value="">All types</option>
              {KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
            </Select>
          </div>
          <ErrorBox error={error} onRetry={load} />
          {loading ? <LoadingBlock /> : filtered.length ? (
            <div className="grid gap-3 md:grid-cols-2">
              {filtered.map((m) => (
                <div key={m.id} className="group rounded-2xl border bg-card/70 p-4 card-hover">
                  <div className="flex items-start gap-2">
                    <Badge variant="purple">{KINDS.find((k) => k.id === m.kind)?.label ?? m.kind}</Badge>
                    <div className="ml-auto flex gap-1 sm:opacity-0 sm:group-hover:opacity-100">
                      <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Edit memory" onClick={() => setEdit(m)}><Pencil /></Button>
                      <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" aria-label="Delete memory" onClick={() => setDel(m)}><Trash2 /></Button>
                    </div>
                  </div>
                  <div className="mt-2 font-medium">{m.title}</div>
                  <p className="mt-1 line-clamp-4 whitespace-pre-wrap text-sm text-muted-foreground">{m.content}</p>
                  <div className="mt-2 text-[11px] text-muted-foreground">Updated {fmtDate(m.updatedAt, true)}</div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState icon="Brain" title="No memories yet" description="Add preferences like your brand voice, target audience or ongoing projects. You can also press “Remember” in a chat." />
          )}
        </TabsContent>
        <TabsContent value="history">
          {hist.length ? (
            <ol className="relative space-y-3 border-l pl-5">
              {hist.map((h) => (
                <li key={h.id} className="relative">
                  <span className="absolute -left-[26px] top-1.5 h-2.5 w-2.5 rounded-full bg-primary" />
                  <div className="text-xs text-muted-foreground">{fmtDate(h.created_at, true)} · <span className="capitalize">{h.action}d</span></div>
                  <div className="text-sm font-medium">{h.title}</div>
                  <p className="line-clamp-2 text-xs text-muted-foreground">{h.content}</p>
                </li>
              ))}
            </ol>
          ) : (
            <EmptyState icon="History" title="No history yet" />
          )}
        </TabsContent>
      </Tabs>
      <MemoryDialog mem={edit} onClose={() => setEdit(null)} onSaved={() => { load(); loadHist(); }} />
      <ConfirmDialog
        open={Boolean(del)}
        onOpenChange={(v) => !v && setDel(null)}
        title="Delete memory?"
        description={del?.title}
        onConfirm={async () => {
          await api(`/data/memories/${del!.id}`, { method: 'DELETE' });
          load();
          loadHist();
          toast.success('Memory deleted');
        }}
      />
      <ConfirmDialog
        open={clearAll}
        onOpenChange={setClearAll}
        title="Clear ALL memory?"
        description="Every memory and its history is permanently deleted."
        requireText="DELETE"
        confirmLabel="Clear memory"
        onConfirm={async () => {
          await api('/data/memories', { method: 'DELETE' });
          load();
          loadHist();
          toast.success('Memory cleared');
        }}
      />
    </div>
  );
}

function MemoryDialog({ mem, onClose, onSaved }: { mem: Partial<Mem> | null; onClose: () => void; onSaved: () => void }) {
  const [m, setM] = useState<Partial<Mem>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => setM(mem ?? {}), [mem]);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = { kind: m.kind, title: m.title, content: m.content };
      if (m.id) await api(`/data/memories/${m.id}`, { method: 'PUT', json: payload });
      else await api('/data/memories', { json: payload });
      toast.success('Memory saved');
      onSaved();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={Boolean(mem)} onOpenChange={(v) => !v && onClose()}>
      <DialogContent title={m.id ? 'Edit memory' : 'New memory'} description="Your assistant retrieves relevant memories when answering.">
        <form onSubmit={save} className="space-y-4">
          <Field label="Type">
            <Select value={m.kind} onChange={(e) => setM({ ...m, kind: e.target.value })}>
              {KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
            </Select>
          </Field>
          <Field label="Title"><Input value={m.title ?? ''} onChange={(e) => setM({ ...m, title: e.target.value })} required maxLength={200} placeholder="e.g. Brand voice" /></Field>
          <Field label="Content"><Textarea value={m.content ?? ''} onChange={(e) => setM({ ...m, content: e.target.value })} required rows={6} maxLength={8000} placeholder="e.g. Friendly, confident, no jargon. Audience: small business owners in India." /></Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" loading={busy}>Save</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
