import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { MessageSquare, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { cn, fmtDate } from '@/lib/utils';
import { ChatPanel } from '@/components/chat';
import { ConfirmDialog, PageHeader } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface Conv { id: string; title: string; module: string; updated_at: number }

export default function Assistant() {
  const { id } = useParams();
  const nav = useNavigate();
  const loc = useLocation();
  const { layout } = useApp();
  const [convs, setConvs] = useState<Conv[]>([]);
  const [q, setQ] = useState('');
  const [del, setDel] = useState<Conv | null>(null);
  const [delAll, setDelAll] = useState(false);
  const [rename, setRename] = useState<{ id: string; title: string } | null>(null);
  const initialPrompt = (loc.state as { prompt?: string } | null)?.prompt;

  const load = useCallback(() => {
    api<{ items: Conv[] }>('/data/conversations').then((r) => setConvs(r.items)).catch((e) => toast.error(errorMessage(e)));
  }, []);
  useEffect(load, [load, id]);

  const onChange = useCallback(
    (cid: string | null) => {
      nav(cid ? `/assistant/${cid}` : '/assistant', { replace: Boolean(cid && !id) });
      load();
    },
    [nav, id, load],
  );

  const filtered = convs.filter((c) => c.title.toLowerCase().includes(q.toLowerCase()));

  return (
    <div>
      <PageHeader title="AI Assistant" description="Context-aware conversations powered by NVIDIA AI. It remembers what you save in AI Memory." icon="Sparkles" />
      <div className="grid gap-5 lg:grid-cols-[280px_1fr]">
        <aside className="space-y-3 rounded-2xl border bg-card/60 p-3 lg:max-h-[calc(100dvh-180px)] lg:overflow-y-auto">
          <Button className="w-full" onClick={() => nav('/assistant')}><Plus /> New chat</Button>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input placeholder="Search history" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
          </div>
          <div className="space-y-1">
            {filtered.map((c) => (
              <div key={c.id} className={cn('group flex items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-accent', id === c.id && 'bg-primary/10')}>
                <MessageSquare className="h-4 w-4 shrink-0 text-muted-foreground" />
                {rename?.id === c.id ? (
                  <form
                    className="flex-1"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        await api(`/data/conversations/${c.id}`, { method: 'PUT', json: { title: rename.title } });
                        setRename(null);
                        load();
                      } catch (err) {
                        toast.error(errorMessage(err));
                      }
                    }}
                  >
                    <Input autoFocus value={rename.title} onChange={(e) => setRename({ ...rename, title: e.target.value })} onBlur={() => setRename(null)} className="h-7" />
                  </form>
                ) : (
                  <button className="min-w-0 flex-1 text-left" onClick={() => nav(`/assistant/${c.id}`)}>
                    <div className="truncate">{c.title}</div>
                    <div className="text-[11px] text-muted-foreground">{fmtDate(c.updated_at, true)}{c.module !== 'assistant' ? ` · ${c.module}` : ''}</div>
                  </button>
                )}
                <button className="opacity-0 group-hover:opacity-100" aria-label="Rename" onClick={() => setRename({ id: c.id, title: c.title })}><Pencil className="h-3.5 w-3.5" /></button>
                <button className="text-destructive opacity-0 group-hover:opacity-100" aria-label="Delete" onClick={() => setDel(c)}><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
            ))}
            {!filtered.length && <p className="px-2 py-6 text-center text-xs text-muted-foreground">No conversations yet.</p>}
          </div>
          {convs.length > 0 && (
            <Button variant="ghost" size="sm" className="w-full text-destructive" onClick={() => setDelAll(true)}><Trash2 /> Delete all conversations</Button>
          )}
        </aside>
        <div className="flex min-h-[60vh] flex-col rounded-2xl border bg-card/60 p-4 lg:h-[calc(100dvh-180px)]">
          <ChatPanel conversationId={id ?? null} onConversationChange={onChange} placeholder={layout.welcome.placeholder} suggestions={layout.suggestedPrompts} initialPrompt={initialPrompt} />
        </div>
      </div>
      <ConfirmDialog
        open={Boolean(del)}
        onOpenChange={(v) => !v && setDel(null)}
        title="Delete this conversation?"
        description={del?.title}
        onConfirm={async () => {
          await api(`/data/conversations/${del!.id}`, { method: 'DELETE' });
          if (del!.id === id) nav('/assistant');
          load();
          toast.success('Conversation deleted');
        }}
      />
      <ConfirmDialog
        open={delAll}
        onOpenChange={setDelAll}
        title="Delete ALL conversations?"
        description="This permanently removes your entire chat history."
        requireText="DELETE"
        onConfirm={async () => {
          await api('/data/conversations', { method: 'DELETE' });
          nav('/assistant');
          load();
          toast.success('All conversations deleted');
        }}
      />
    </div>
  );
}
