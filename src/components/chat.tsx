import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Brain, Copy, Plus, RefreshCw, Send, Sparkles, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError, errorMessage } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { cn, copyText } from '@/lib/utils';
import { Avatar, ConfirmDialog, ErrorBox, Markdown, SourceBadge, VoiceButton } from './common';
import { Button } from './ui/button';
import { Textarea } from './ui/input';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  created_at: number;
  meta?: { model?: string; latencyMs?: number; route?: { id: string; label: string; path: string } | null; usedMemories?: { id: string; title: string }[] };
}

export function ChatPanel({
  conversationId, onConversationChange, placeholder, suggestions = [], compact, initialPrompt,
}: {
  conversationId: string | null;
  onConversationChange: (id: string | null) => void;
  placeholder?: string;
  suggestions?: string[];
  compact?: boolean;
  initialPrompt?: string;
}) {
  const { user } = useApp();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState(initialPrompt ?? '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const skipLoad = useRef<string | null>(null);

  useEffect(() => {
    if (!conversationId) {
      setMessages([]);
      return;
    }
    if (skipLoad.current === conversationId) return;
    api<{ messages: ChatMessage[] }>(`/data/conversations/${conversationId}`)
      .then((r) => setMessages(r.messages))
      .catch((e) => {
        toast.error(errorMessage(e));
        onConversationChange(null);
      });
  }, [conversationId, onConversationChange]);

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages, loading]);

  const send = async (text?: string, regenerate = false) => {
    const msg = (text ?? input).trim();
    if (!regenerate && !msg) return;
    setError(null);
    setLoading(true);
    if (!regenerate) {
      setMessages((m) => [...m, { id: `tmp_${Date.now()}`, role: 'user', content: msg, created_at: Date.now() }]);
      setInput('');
    } else {
      setMessages((m) => (m.length && m[m.length - 1].role === 'assistant' ? m.slice(0, -1) : m));
    }
    try {
      const r = await api<{ conversationId: string; message: ChatMessage }>('/ai/chat', {
        json: regenerate ? { conversationId, regenerate: true } : { conversationId: conversationId ?? undefined, message: msg },
      });
      setMessages((m) => [...m, r.message]);
      if (r.conversationId !== conversationId) {
        skipLoad.current = r.conversationId;
        onConversationChange(r.conversationId);
      }
    } catch (e) {
      setError(errorMessage(e));
      const cid = e instanceof ApiError ? (e.data?.conversationId as string | undefined) : undefined;
      if (cid && cid !== conversationId) {
        skipLoad.current = cid;
        onConversationChange(cid);
      }
    } finally {
      setLoading(false);
    }
  };

  const retry = () => {
    // The user message is already saved; regenerate answers it without duplicating.
    if (conversationId) send(undefined, true);
    else {
      const lastUser = [...messages].reverse().find((m) => m.role === 'user');
      if (lastUser) {
        setMessages((m) => m.filter((x) => x.id !== lastUser.id));
        send(lastUser.content);
      }
    }
  };

  const clear = async () => {
    if (conversationId) await api(`/data/conversations/${conversationId}`, { method: 'DELETE' });
    setMessages([]);
    setError(null);
    onConversationChange(null);
    toast.success('Conversation cleared');
  };

  const remember = async () => {
    if (!conversationId) return;
    try {
      await api(`/ai/conversations/${conversationId}/remember`, { method: 'POST' });
      toast.success('Conversation summary saved to AI Memory');
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant');

  return (
    <div className={cn('flex min-h-0 flex-col', !compact && 'h-full')}>
      <div ref={listRef} className={cn('min-h-0 flex-1 space-y-4 overflow-y-auto', compact ? 'max-h-[460px]' : '', messages.length || loading ? 'pb-4' : '')}>
        {messages.map((m) => (
          <div key={m.id} className={cn('flex gap-3 animate-fade-up', m.role === 'user' && 'flex-row-reverse')}>
            {m.role === 'user' ? (
              <Avatar url={user?.avatarUrl} name={user?.displayName} size={32} />
            ) : (
              <div className="gradient-bg flex h-8 w-8 shrink-0 items-center justify-center rounded-full"><Sparkles className="h-4 w-4 text-white" /></div>
            )}
            <div className={cn('max-w-[85%] rounded-2xl px-4 py-3', m.role === 'user' ? 'bg-primary text-primary-foreground' : 'border bg-card/80')}>
              {m.role === 'user' ? (
                <div className="whitespace-pre-wrap text-sm">{m.content}</div>
              ) : (
                <>
                  <Markdown>{m.content}</Markdown>
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t pt-2">
                    <SourceBadge source="ai_generated" />
                    {m.meta?.model && <span className="text-[11px] text-muted-foreground">{m.meta.model}</span>}
                    {m.meta?.usedMemories && m.meta.usedMemories.length > 0 && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground" title={m.meta.usedMemories.map((x) => x.title).join(', ')}>
                        <Brain className="h-3 w-3" /> used {m.meta.usedMemories.length} memor{m.meta.usedMemories.length === 1 ? 'y' : 'ies'}
                      </span>
                    )}
                    <div className="ml-auto flex gap-1">
                      <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => copyText(m.content)}><Copy /> Copy</Button>
                      {m.id === lastAssistant?.id && (
                        <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => send(undefined, true)} disabled={loading}><RefreshCw /> Regenerate</Button>
                      )}
                    </div>
                  </div>
                  {m.meta?.route && (
                    <Link to={m.meta.route.path} className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/20">
                      Open {m.meta.route.label} <ArrowRight className="h-3 w-3" />
                    </Link>
                  )}
                </>
              )}
            </div>
          </div>
        ))}
        {loading && (
          <div className="flex gap-3">
            <div className="gradient-bg flex h-8 w-8 shrink-0 items-center justify-center rounded-full"><Sparkles className="h-4 w-4 animate-pulse text-white" /></div>
            <div className="flex items-center gap-1.5 rounded-2xl border bg-card/80 px-4 py-3">
              {[0, 1, 2].map((i) => <span key={i} className="h-2 w-2 animate-bounce rounded-full bg-primary" style={{ animationDelay: `${i * 0.15}s` }} />)}
              <span className="ml-2 text-xs text-muted-foreground">Thinking…</span>
            </div>
          </div>
        )}
        {error && <ErrorBox error={error} onRetry={retry} />}
        <div ref={endRef} />
      </div>

      {!messages.length && !loading && suggestions.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-2">
          {suggestions.map((s) => (
            <button key={s} onClick={() => send(s)} className="rounded-full border bg-card/60 px-3 py-1.5 text-xs text-muted-foreground transition hover:border-primary/50 hover:text-foreground">
              {s}
            </button>
          ))}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
        className="relative rounded-2xl border bg-background/70 p-2 shadow-lg shadow-primary/5 focus-within:border-primary/60"
      >
        <Textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          placeholder={placeholder ?? 'Ask me anything or give me a task...'}
          className="min-h-[52px] border-0 bg-transparent focus-visible:ring-0 focus-visible:ring-offset-0"
          rows={2}
          maxLength={20000}
          aria-label="Message the AI assistant"
        />
        <div className="flex items-center gap-1 px-1">
          <VoiceButton onText={(t) => setInput((v) => (v ? v + ' ' : '') + t)} />
          {messages.length > 0 && (
            <>
              <Button type="button" size="sm" variant="ghost" onClick={() => onConversationChange(null)} title="Start a new chat"><Plus /> New</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmClear(true)} title="Clear conversation"><Trash2 /> Clear</Button>
              {conversationId && <Button type="button" size="sm" variant="ghost" onClick={remember} title="Save a summary to AI Memory"><Brain /> Remember</Button>}
            </>
          )}
          <span className="ml-auto hidden text-[11px] text-muted-foreground sm:inline">Enter to send · Shift+Enter for new line</span>
          <Button type="submit" size="sm" loading={loading} disabled={!input.trim()} aria-label="Send">
            {!loading && <Send />} Send
          </Button>
        </div>
      </form>
      <ConfirmDialog open={confirmClear} onOpenChange={setConfirmClear} title="Clear this conversation?" description="All messages in this conversation will be permanently deleted." confirmLabel="Clear" onConfirm={clear} />
    </div>
  );
}
