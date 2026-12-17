import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Check, Eye, EyeOff, LayoutGrid, Pencil, Plus, RotateCcw, Save, Trash2, X, MonitorPlay, Type } from 'lucide-react';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { DEFAULT_LAYOUT, type Layout, type QuickAction, type Section, type Shortcut } from '@/lib/layout';
import { Icon } from '@/lib/icons';
import { cn, fmtDate, greeting, todayISO } from '@/lib/utils';
import { ChatPanel } from '@/components/chat';
import { Avatar, ConfirmDialog, EmptyState, StatCard } from '@/components/common';
import { AddSectionDialog, QuickActionDialog, SectionDialog, ShortcutDialog, SortableList } from '@/components/customize';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';

interface DashData {
  usage?: Record<string, number>;
  tasks?: { id: string; title: string; priority: string; dueDate: string | null; status: string }[];
  calendar?: { id: string; title: string; date: string; platform: string; status: string }[];
  drafts?: { id: string; title: string; kind: string; platform: string; updatedAt: number }[];
  modules?: { id: string; name: string; description: string; icon: string; color: string }[];
  memories?: { id: string; title: string; kind: string; updatedAt: number }[];
}

export default function Dashboard() {
  const { layout, saveLayout, resetLayout, user } = useApp();
  const [editing, setEditing] = useState(false);
  const [preview, setPreview] = useState(false);
  const [draft, setDraft] = useState<Layout>(layout);
  const [saving, setSaving] = useState(false);
  const [editSection, setEditSection] = useState<Section | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [qaEdit, setQaEdit] = useState<{ open: boolean; action: QuickAction | null }>({ open: false, action: null });
  const [scEdit, setScEdit] = useState<{ open: boolean; sc: Shortcut | null }>({ open: false, sc: null });
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [deleteSection, setDeleteSection] = useState<Section | null>(null);
  const [conv, setConv] = useState<string | null>(null);
  const [data, setData] = useState<DashData>({});
  const nav = useNavigate();

  useEffect(() => {
    if (!editing) setDraft(layout);
  }, [layout, editing]);

  const L = editing ? draft : layout;
  const showChrome = editing && !preview;
  const visible = L.sections.filter((s) => showChrome || !s.hidden);

  const types = useMemo(() => new Set(L.sections.filter((s) => !s.hidden).map((s) => s.type)), [L.sections]);
  const load = useCallback(async () => {
    const jobs: Promise<void>[] = [];
    const d: DashData = {};
    if (types.has('stats')) jobs.push(api('/account/usage').then((r) => void (d.usage = r)));
    if (types.has('tasks_today')) jobs.push(api('/data/tasks?status=open&limit=50').then((r) => void (d.tasks = r.items)));
    if (types.has('upcoming_content')) {
      const from = todayISO();
      const to = todayISO(new Date(Date.now() + 30 * 86400000));
      jobs.push(api(`/data/calendar?from=${from}&to=${to}&limit=8`).then((r) => void (d.calendar = r.items)));
    }
    if (types.has('recent_drafts')) jobs.push(api('/data/drafts?limit=6').then((r) => void (d.drafts = r.items)));
    if (types.has('custom_modules')) jobs.push(api('/data/modules').then((r) => void (d.modules = r.items)));
    if (types.has('memory')) jobs.push(api('/data/memories?limit=6').then((r) => void (d.memories = r.items)));
    await Promise.allSettled(jobs);
    setData(d);
  }, [types]);
  useEffect(() => {
    load();
  }, [load]);

  const update = (fn: (l: Layout) => Layout) => setDraft((d) => fn(structuredClone(d)));

  const save = async () => {
    setSaving(true);
    try {
      await saveLayout(draft);
      toast.success('Dashboard saved');
      setEditing(false);
      setPreview(false);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const today = todayISO();
  const greet = L.welcome.useTimeGreeting ? L.welcome.greeting.replace(/^Good (morning|afternoon|evening)/i, greeting()) : L.welcome.greeting;

  const openAction = (a: QuickAction) => {
    if (showChrome) return;
    if (a.prompt && a.path.startsWith('/assistant')) nav('/assistant', { state: { prompt: a.prompt } });
    else nav(a.path);
  };

  const renderSection = (s: Section) => {
    switch (s.type) {
      case 'assistant':
        return (
          <ChatPanel
            conversationId={conv}
            onConversationChange={setConv}
            placeholder={L.welcome.placeholder}
            suggestions={L.suggestedPrompts}
            compact
          />
        );
      case 'quick_actions':
        return (
          <div className={cn('grid gap-3', L.columns === 1 ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2', L.columns === 3 && 'xl:grid-cols-3')}>
            <SortableList
              grid
              disabled={!showChrome}
              items={L.quickActions}
              onReorder={(items) => update((l) => ({ ...l, quickActions: items }))}
              render={(a, handle) => (
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => openAction(a)}
                  onKeyDown={(e) => e.key === 'Enter' && openAction(a)}
                  className="group relative flex h-full cursor-pointer items-center gap-3 rounded-xl border bg-background/40 p-4 card-hover"
                >
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white shadow-md" style={{ background: `linear-gradient(135deg, ${a.color}, ${a.color}aa)` }}>
                    <Icon name={a.icon} className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{a.label}</div>
                    <div className="truncate text-xs text-muted-foreground">{a.description}</div>
                  </div>
                  {showChrome ? (
                    <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                      {handle}
                      <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Edit quick action" onClick={() => setQaEdit({ open: true, action: a })}><Pencil /></Button>
                      <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" aria-label="Remove quick action" onClick={() => update((l) => ({ ...l, quickActions: l.quickActions.filter((x) => x.id !== a.id) }))}><Trash2 /></Button>
                    </div>
                  ) : (
                    <ArrowRight className="h-4 w-4 text-muted-foreground opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100" />
                  )}
                </div>
              )}
            />
            {showChrome && (
              <button onClick={() => setQaEdit({ open: true, action: null })} className="flex min-h-[76px] items-center justify-center gap-2 rounded-xl border border-dashed text-sm text-muted-foreground hover:border-primary hover:text-primary">
                <Plus className="h-4 w-4" /> Add quick action
              </button>
            )}
          </div>
        );
      case 'stats': {
        const u = data.usage ?? {};
        return (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatCard label="Open tasks" value={data.tasks ? data.tasks.length : (u.tasks ?? '–')} icon="ListTodo" color="#3b82f6" hint={`${u.tasks ?? 0} total`} />
            <StatCard label="Drafts" value={u.drafts ?? '–'} icon="FileText" color="#8b5cf6" />
            <StatCard label="Documents" value={u.documents ?? '–'} icon="FileSearch" color="#f43f5e" />
            <StatCard label="Memories" value={u.memories ?? '–'} icon="Brain" color="#10b981" hint={`${u.conversations ?? 0} conversations`} />
          </div>
        );
      }
      case 'tasks_today': {
        const list = (data.tasks ?? []).filter((t) => t.dueDate && t.dueDate <= today).slice(0, 6);
        return list.length ? (
          <ul className="space-y-2">
            {list.map((t) => (
              <li key={t.id} className="flex items-center gap-3 rounded-lg border bg-background/40 px-3 py-2 text-sm">
                <button
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border hover:border-primary"
                  aria-label="Mark done"
                  onClick={async () => {
                    try {
                      await api(`/data/tasks/${t.id}`, { method: 'PUT', json: { status: 'done' } });
                      setData((d) => ({ ...d, tasks: d.tasks?.filter((x) => x.id !== t.id) }));
                      toast.success('Task completed');
                    } catch (e) {
                      toast.error(errorMessage(e));
                    }
                  }}
                >
                  <Check className="h-3 w-3 opacity-0 hover:opacity-100" />
                </button>
                <span className="flex-1 truncate">{t.title}</span>
                {t.dueDate! < today ? <Badge variant="danger">Overdue</Badge> : <Badge variant="secondary">Today</Badge>}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon="CheckSquare" title="Nothing due today" description="Add tasks or plan your day with AI." action={<Button size="sm" variant="outline" asChild><Link to="/tasks">Open My Tasks</Link></Button>} />
        );
      }
      case 'upcoming_content':
        return data.calendar?.length ? (
          <ul className="space-y-2">
            {data.calendar.map((c) => (
              <li key={c.id} className="flex items-center gap-3 rounded-lg border bg-background/40 px-3 py-2 text-sm">
                <div className="w-14 shrink-0 text-xs text-muted-foreground">{fmtDate(c.date).replace(/,? \d{4}$/, '')}</div>
                <span className="flex-1 truncate">{c.title}</span>
                {c.platform && <Badge variant="outline">{c.platform}</Badge>}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon="CalendarDays" title="No upcoming content" description="Plan posts in your content calendar." action={<Button size="sm" variant="outline" asChild><Link to="/marketing/calendar">Open calendar</Link></Button>} />
        );
      case 'recent_drafts':
        return data.drafts?.length ? (
          <ul className="space-y-2">
            {data.drafts.map((d) => (
              <li key={d.id}>
                <Link to={`/drafts?id=${d.id}`} className="flex items-center gap-3 rounded-lg border bg-background/40 px-3 py-2 text-sm hover:border-primary/40">
                  <span className="flex-1 truncate">{d.title}</span>
                  <Badge variant="secondary">{d.platform || d.kind}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon="FileText" title="No drafts yet" description="Save AI outputs from any module to find them here." />
        );
      case 'custom_modules':
        return data.modules?.length ? (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {data.modules.slice(0, 6).map((m) => (
              <Link key={m.id} to={`/modules/${m.id}`} className="flex min-w-0 items-center gap-3 rounded-lg border bg-background/40 p-3 card-hover">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white" style={{ background: m.color }}><Icon name={m.icon} className="h-4 w-4" /></div>
                <div className="min-w-0"><div className="truncate text-sm font-medium">{m.name}</div><div className="truncate text-xs text-muted-foreground">{m.description}</div></div>
              </Link>
            ))}
          </div>
        ) : (
          <EmptyState icon="Bot" title="Create your own AI assistant" description="Give it a name, instructions and input fields." action={<Button size="sm" variant="outline" asChild><Link to="/modules?new=1">Create assistant</Link></Button>} />
        );
      case 'shortcuts':
        return (
          <div className="grid gap-2 sm:grid-cols-2">
            {L.shortcuts.map((sc) => {
              const ext = /^https?:/.test(sc.url);
              const inner = (
                <>
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={{ background: `${sc.color}22`, color: sc.color }}><Icon name={sc.icon} className="h-4 w-4" /></div>
                  <span className="flex-1 truncate text-sm font-medium">{sc.label}</span>
                </>
              );
              return (
                <div key={sc.id} className="flex items-center gap-1 rounded-lg border bg-background/40 p-2 card-hover">
                  {ext ? <a href={sc.url} target="_blank" rel="noopener noreferrer" className="flex flex-1 items-center gap-3">{inner}</a> : <Link to={sc.url} className="flex flex-1 items-center gap-3">{inner}</Link>}
                  {showChrome && (
                    <>
                      <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Edit shortcut" onClick={() => setScEdit({ open: true, sc })}><Pencil /></Button>
                      <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" aria-label="Delete shortcut" onClick={() => update((l) => ({ ...l, shortcuts: l.shortcuts.filter((x) => x.id !== sc.id) }))}><Trash2 /></Button>
                    </>
                  )}
                </div>
              );
            })}
            {(showChrome || !L.shortcuts.length) && (
              <button
                onClick={() => (showChrome ? setScEdit({ open: true, sc: null }) : (setEditing(true), setScEdit({ open: true, sc: null })))}
                className="flex min-h-[48px] items-center justify-center gap-2 rounded-lg border border-dashed text-sm text-muted-foreground hover:border-primary hover:text-primary"
              >
                <Plus className="h-4 w-4" /> Add shortcut
              </button>
            )}
          </div>
        );
      case 'notes':
        return s.text ? <p className="whitespace-pre-wrap text-sm">{s.text}</p> : <p className="text-sm text-muted-foreground">Empty note. Click Edit Dashboard, then the pencil on this section to write something.</p>;
      case 'memory':
        return data.memories?.length ? (
          <ul className="space-y-2">
            {data.memories.map((m) => (
              <li key={m.id} className="flex items-center gap-2 rounded-lg border bg-background/40 px-3 py-2 text-sm">
                <Badge variant="purple">{m.kind}</Badge>
                <span className="truncate">{m.title}</span>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon="Brain" title="No memories yet" action={<Button size="sm" variant="outline" asChild><Link to="/memory">Open AI Memory</Link></Button>} />
        );
      case 'profile':
        return (
          <div className="flex items-center gap-4">
            <Avatar url={user?.avatarUrl} name={user?.displayName} size={64} />
            <div className="min-w-0">
              <div className="text-lg font-semibold">{user?.displayName}</div>
              <div className="text-sm text-muted-foreground">{user?.title}</div>
              {user?.bio && <p className="mt-1 line-clamp-2 text-sm">{user.bio}</p>}
              <Button size="sm" variant="link" className="h-auto p-0" asChild><Link to="/settings?tab=profile">Edit profile</Link></Button>
            </div>
          </div>
        );
    }
  };

  return (
    <div className="space-y-6">
      {/* Edit toolbar */}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {!editing ? (
          <Button variant="outline" size="sm" onClick={() => { setDraft(structuredClone(layout)); setEditing(true); }}>
            <LayoutGrid /> Edit Dashboard
          </Button>
        ) : (
          <div className="glass sticky top-2 z-20 flex w-full flex-wrap items-center gap-2 rounded-2xl p-2 shadow-xl animate-fade-up">
            <Badge variant="warning" className="ml-1">{preview ? 'Preview mode' : 'Editing'}</Badge>
            {!preview && (
              <>
                <Button size="sm" variant="secondary" onClick={() => setAddOpen(true)}><Plus /> Add Section</Button>
                <Button size="sm" variant="secondary" onClick={() => setQaEdit({ open: true, action: null })}><Plus /> Add Widget</Button>
                <Button size="sm" variant="secondary" onClick={() => setWelcomeOpen(true)}><Type /> Welcome text</Button>
                <div className="hidden items-center gap-1 text-xs text-muted-foreground sm:flex">
                  Columns
                  {[1, 2, 3].map((n) => (
                    <button key={n} onClick={() => update((l) => ({ ...l, columns: n as 1 | 2 | 3 }))} className={cn('h-7 w-7 rounded-md border', L.columns === n && 'border-primary bg-primary/10 text-primary')}>{n}</button>
                  ))}
                </div>
              </>
            )}
            <div className="ml-auto flex flex-wrap gap-2">
              <Button size="sm" variant="ghost" onClick={() => setPreview(!preview)}>{preview ? <Pencil /> : <MonitorPlay />} {preview ? 'Back to editing' : 'Preview'}</Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirmReset(true)}><RotateCcw /> Reset to Default</Button>
              <Button size="sm" variant="outline" onClick={() => { setEditing(false); setPreview(false); setDraft(layout); }}><X /> Cancel</Button>
              <Button size="sm" onClick={save} loading={saving}><Save /> Save Changes</Button>
            </div>
          </div>
        )}
      </div>

      {/* Welcome */}
      <div className="relative overflow-hidden rounded-3xl border bg-card/60 p-6 sm:p-8 animate-fade-up">
        <div className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-primary/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-10 h-56 w-56 rounded-full bg-violet-500/20 blur-3xl" />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center">
          <Avatar url={user?.avatarUrl} name={user?.displayName} size={56} className="hidden sm:flex" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold uppercase tracking-[0.2em] gradient-text">{L.welcome.title}</div>
            <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">{greet}</h1>
            <p className="mt-1.5 text-sm text-muted-foreground sm:text-base">{L.welcome.subtitle}</p>
          </div>
          {showChrome && <Button size="sm" variant="outline" onClick={() => setWelcomeOpen(true)}><Pencil /> Edit</Button>}
        </div>
      </div>

      {/* Sections */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <SortableList
          grid
          disabled={!showChrome}
          items={visible}
          itemClassName={(s) => (s.size === 'full' ? 'lg:col-span-2' : '')}
          onReorder={(items) => update((l) => ({ ...l, sections: [...items, ...l.sections.filter((s) => !items.some((i) => i.id === s.id))] }))}
          render={(s, handle) => (
            <section
              className={cn(
                'h-full rounded-2xl border bg-card/70 p-5 shadow-sm backdrop-blur animate-fade-up',
                s.hidden && 'opacity-50',
                showChrome && 'ring-1 ring-dashed ring-primary/30',
              )}
              aria-label={s.title}
            >
              <div className="mb-4 flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ background: `${s.color}22`, color: s.color }}><Icon name={s.icon} className="h-[18px] w-[18px]" /></div>
                <div className="min-w-0 flex-1">
                  <h2 className="font-semibold leading-tight">{s.title}</h2>
                  {s.description && <p className="text-xs text-muted-foreground">{s.description}</p>}
                </div>
                {showChrome && (
                  <div className="flex items-center gap-0.5">
                    {handle}
                    <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Edit section" title="Edit" onClick={() => setEditSection(s)}><Pencil /></Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8"
                      aria-label={s.hidden ? 'Show section' : 'Hide section'}
                      title={s.hidden ? 'Show' : 'Hide'}
                      onClick={() => update((l) => ({ ...l, sections: l.sections.map((x) => (x.id === s.id ? { ...x, hidden: !x.hidden } : x)) }))}
                    >
                      {s.hidden ? <EyeOff /> : <Eye />}
                    </Button>
                    <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive" aria-label="Delete section" title="Delete" onClick={() => setDeleteSection(s)}><Trash2 /></Button>
                  </div>
                )}
              </div>
              {renderSection(s)}
            </section>
          )}
        />
      </div>
      {!visible.length && <EmptyState icon="LayoutDashboard" title="Your dashboard is empty" description="Click Edit Dashboard, then Add Section." />}

      <SectionDialog open={Boolean(editSection)} onOpenChange={(v) => !v && setEditSection(null)} section={editSection} onSave={(ns) => update((l) => ({ ...l, sections: l.sections.map((x) => (x.id === ns.id ? ns : x)) }))} />
      <AddSectionDialog open={addOpen} onOpenChange={setAddOpen} onAdd={(s) => update((l) => ({ ...l, sections: [...l.sections, s] }))} />
      <QuickActionDialog
        open={qaEdit.open}
        onOpenChange={(v) => setQaEdit((q) => ({ ...q, open: v }))}
        action={qaEdit.action}
        onSave={(a) =>
          update((l) => {
            const exists = l.quickActions.some((x) => x.id === a.id);
            const next = { ...l, quickActions: exists ? l.quickActions.map((x) => (x.id === a.id ? a : x)) : [...l.quickActions, a] };
            if (!next.sections.some((s) => s.type === 'quick_actions')) next.sections.unshift({ ...DEFAULT_LAYOUT.sections[1], id: `sec_quick_${Date.now()}` });
            return next;
          })
        }
      />
      <ShortcutDialog
        open={scEdit.open}
        onOpenChange={(v) => setScEdit((q) => ({ ...q, open: v }))}
        shortcut={scEdit.sc}
        onSave={(sc) =>
          update((l) => {
            const exists = l.shortcuts.some((x) => x.id === sc.id);
            const next = { ...l, shortcuts: exists ? l.shortcuts.map((x) => (x.id === sc.id ? sc : x)) : [...l.shortcuts, sc] };
            if (!next.sections.some((s) => s.type === 'shortcuts'))
              next.sections.push({ id: `sec_sc_${Date.now()}`, type: 'shortcuts', title: 'Shortcuts', description: '', icon: 'Link2', color: '#06b6d4', hidden: false, size: 'half' });
            return next;
          })
        }
      />
      <WelcomeDialog open={welcomeOpen} onOpenChange={setWelcomeOpen} layout={L} onSave={(w, prompts) => update((l) => ({ ...l, welcome: w, suggestedPrompts: prompts }))} />
      <ConfirmDialog
        open={Boolean(deleteSection)}
        onOpenChange={(v) => !v && setDeleteSection(null)}
        title={`Delete "${deleteSection?.title}"?`}
        description="The section is removed when you press Save Changes. You can add it again any time."
        onConfirm={() => update((l) => ({ ...l, sections: l.sections.filter((x) => x.id !== deleteSection?.id) }))}
      />
      <ConfirmDialog
        open={confirmReset}
        onOpenChange={setConfirmReset}
        title="Reset dashboard to default?"
        description="Sections, quick actions, shortcuts, navigation and welcome texts return to the original layout. Your data (tasks, drafts, etc.) is not affected."
        confirmLabel="Reset"
        onConfirm={async () => {
          await resetLayout();
          setEditing(false);
          setPreview(false);
          toast.success('Layout restored to default');
        }}
      />
    </div>
  );
}

function WelcomeDialog({ open, onOpenChange, layout, onSave }: { open: boolean; onOpenChange: (v: boolean) => void; layout: Layout; onSave: (w: Layout['welcome'], prompts: string[]) => void }) {
  const [w, setW] = useState(layout.welcome);
  const [prompts, setPrompts] = useState(layout.suggestedPrompts.join('\n'));
  useEffect(() => {
    setW(layout.welcome);
    setPrompts(layout.suggestedPrompts.join('\n'));
  }, [layout, open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Edit welcome message & headings" wide>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Dashboard title"><Input value={w.title} onChange={(e) => setW({ ...w, title: e.target.value })} maxLength={60} /></Field>
          <Field label="Tagline"><Input value={w.tagline} onChange={(e) => setW({ ...w, tagline: e.target.value })} maxLength={120} /></Field>
          <Field label="Welcome message" className="sm:col-span-2"><Input value={w.greeting} onChange={(e) => setW({ ...w, greeting: e.target.value })} maxLength={140} /></Field>
          <div className="flex items-center gap-3 sm:col-span-2">
            <Switch checked={w.useTimeGreeting} onCheckedChange={(v) => setW({ ...w, useTimeGreeting: v })} id="tg" />
            <label htmlFor="tg" className="text-sm">Switch “Good morning” to afternoon/evening automatically</label>
          </div>
          <Field label="Subtitle" className="sm:col-span-2"><Input value={w.subtitle} onChange={(e) => setW({ ...w, subtitle: e.target.value })} maxLength={200} /></Field>
          <Field label="AI input placeholder" className="sm:col-span-2"><Input value={w.placeholder} onChange={(e) => setW({ ...w, placeholder: e.target.value })} maxLength={100} /></Field>
          <Field label="Suggested prompts (one per line)" className="sm:col-span-2">
            <textarea className="min-h-[100px] w-full rounded-lg border border-input bg-background/60 p-3 text-sm" value={prompts} onChange={(e) => setPrompts(e.target.value)} />
          </Field>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={() => { onSave(w, prompts.split('\n').map((p) => p.trim()).filter(Boolean).slice(0, 8)); onOpenChange(false); }}>Apply</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
