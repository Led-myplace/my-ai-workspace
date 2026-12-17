import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlarmClock, CalendarDays, Check, Pencil, Plus, Search, Trash2, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/api';
import { cn, fmtDate, todayISO } from '@/lib/utils';
import { useAiRequest, useList } from '@/hooks/use-ai';
import { AiOutput, ConfirmDialog, EmptyState, ErrorBox, LoadingBlock, PageHeader, Thinking } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

interface Task { id: string; title: string; notes: string; priority: 'low' | 'medium' | 'high' | 'urgent'; category: string; dueDate: string | null; status: 'open' | 'in_progress' | 'done'; completedAt: number | null }

const PRIORITY: Record<Task['priority'], { label: string; variant: 'secondary' | 'default' | 'warning' | 'danger' }> = {
  low: { label: 'Low', variant: 'secondary' },
  medium: { label: 'Medium', variant: 'default' },
  high: { label: 'High', variant: 'warning' },
  urgent: { label: 'Urgent', variant: 'danger' },
};

export default function Tasks() {
  const [params, setParams] = useSearchParams();
  const { items, setItems, loading, error, load } = useList<Task>('/data/tasks?limit=1000');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'active' | 'all' | 'done'>('active');
  const [category, setCategory] = useState('');
  const [priority, setPriority] = useState('');
  const [edit, setEdit] = useState<Partial<Task> | null>(null);
  const [del, setDel] = useState<Task | null>(null);
  const [planOpen, setPlanOpen] = useState(params.get('plan') === '1');
  useEffect(() => {
    load();
  }, [load]);

  const today = todayISO();
  const weekEnd = todayISO(new Date(Date.now() + 6 * 86400000));
  const categories = useMemo(() => Array.from(new Set(items.map((t) => t.category))).sort(), [items]);
  const filtered = items.filter(
    (t) =>
      (status === 'all' || (status === 'done' ? t.status === 'done' : t.status !== 'done')) &&
      (!category || t.category === category) &&
      (!priority || t.priority === priority) &&
      (!q || `${t.title} ${t.notes} ${t.category}`.toLowerCase().includes(q.toLowerCase())),
  );
  const open = items.filter((t) => t.status !== 'done');
  const todayList = open.filter((t) => t.dueDate && t.dueDate <= today);
  const weekList = open.filter((t) => t.dueDate && t.dueDate <= weekEnd);

  const toggle = async (t: Task) => {
    const next = t.status === 'done' ? 'open' : 'done';
    setItems((xs) => xs.map((x) => (x.id === t.id ? { ...x, status: next } : x)));
    try {
      const r = await api<{ item: Task }>(`/data/tasks/${t.id}`, { method: 'PUT', json: { status: next } });
      setItems((xs) => xs.map((x) => (x.id === t.id ? r.item : x)));
    } catch (e) {
      toast.error(errorMessage(e));
      load();
    }
  };

  const row = (t: Task) => (
    <li key={t.id} className={cn('group flex items-start gap-3 rounded-xl border bg-card/60 p-3 transition hover:border-primary/40', t.status === 'done' && 'opacity-60')}>
      <button
        onClick={() => toggle(t)}
        aria-label={t.status === 'done' ? 'Mark as not done' : 'Mark as done'}
        className={cn('mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2 transition', t.status === 'done' ? 'border-emerald-500 bg-emerald-500 text-white' : 'hover:border-primary')}
      >
        {t.status === 'done' && <Check className="h-3 w-3" />}
      </button>
      <div className="min-w-0 flex-1">
        <div className={cn('font-medium', t.status === 'done' && 'line-through')}>{t.title}</div>
        {t.notes && <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{t.notes}</p>}
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <Badge variant={PRIORITY[t.priority].variant}>{PRIORITY[t.priority].label}</Badge>
          <Badge variant="outline">{t.category}</Badge>
          {t.status === 'in_progress' && <Badge variant="purple">In progress</Badge>}
          {t.dueDate && (
            <span className={cn('inline-flex items-center gap-1 text-xs', t.status !== 'done' && t.dueDate < today ? 'text-destructive' : 'text-muted-foreground')}>
              <CalendarDays className="h-3 w-3" /> {fmtDate(t.dueDate)}
            </span>
          )}
        </div>
      </div>
      <div className="flex gap-1 sm:opacity-0 sm:group-hover:opacity-100">
        <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Edit task" onClick={() => setEdit(t)}><Pencil /></Button>
        <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive" aria-label="Delete task" onClick={() => setDel(t)}><Trash2 /></Button>
      </div>
    </li>
  );

  return (
    <div>
      <PageHeader
        title="My Tasks"
        description="Plan, prioritise and finish your work. Let AI build your daily plan."
        icon="ListTodo"
        actions={
          <>
            <Button variant="outline" onClick={() => { setPlanOpen(true); setParams({ plan: '1' }); }}><AlarmClock /> Plan My Day</Button>
            <Button onClick={() => setEdit({ priority: 'medium', category: 'General', status: 'open', dueDate: today })}><Plus /> Add task</Button>
          </>
        }
      />
      {planOpen && <PlanMyDay tasks={open} onClose={() => { setPlanOpen(false); setParams({}); }} />}
      <Tabs defaultValue="list">
        <TabsList>
          <TabsTrigger value="list">All tasks</TabsTrigger>
          <TabsTrigger value="today">Today ({todayList.length})</TabsTrigger>
          <TabsTrigger value="week">This week ({weekList.length})</TabsTrigger>
        </TabsList>
        <TabsContent value="list">
          <div className="mb-4 grid gap-2 sm:grid-cols-[1fr_auto_auto_auto]">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input placeholder="Search tasks" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
            </div>
            <Select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} aria-label="Status filter">
              <option value="active">Active</option>
              <option value="done">Completed</option>
              <option value="all">All</option>
            </Select>
            <Select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category filter">
              <option value="">All categories</option>
              {categories.map((c) => <option key={c}>{c}</option>)}
            </Select>
            <Select value={priority} onChange={(e) => setPriority(e.target.value)} aria-label="Priority filter">
              <option value="">Any priority</option>
              {Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </Select>
          </div>
          <ErrorBox error={error} onRetry={load} />
          {loading ? <LoadingBlock /> : filtered.length ? <ul className="space-y-2">{filtered.map(row)}</ul> : <EmptyState icon="CheckSquare" title="No tasks here" description="Add your first task to get started." />}
        </TabsContent>
        <TabsContent value="today">
          {todayList.length ? <ul className="space-y-2">{todayList.map(row)}</ul> : <EmptyState icon="CheckSquare" title="Nothing due today or overdue" />}
        </TabsContent>
        <TabsContent value="week">
          <div className="space-y-5">
            {Array.from({ length: 7 }, (_, i) => todayISO(new Date(Date.now() + i * 86400000))).map((d, i) => {
              const list = weekList.filter((t) => (i === 0 ? t.dueDate! <= d : t.dueDate === d));
              return (
                <div key={d}>
                  <div className="mb-2 text-sm font-semibold">{i === 0 ? 'Today & overdue' : new Date(d + 'T00:00').toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</div>
                  {list.length ? <ul className="space-y-2">{list.map(row)}</ul> : <p className="text-xs text-muted-foreground">No tasks.</p>}
                </div>
              );
            })}
          </div>
        </TabsContent>
      </Tabs>
      <TaskDialog task={edit} categories={categories} onClose={() => setEdit(null)} onSaved={load} />
      <ConfirmDialog
        open={Boolean(del)}
        onOpenChange={(v) => !v && setDel(null)}
        title="Delete task?"
        description={del?.title}
        onConfirm={async () => {
          await api(`/data/tasks/${del!.id}`, { method: 'DELETE' });
          setItems((xs) => xs.filter((x) => x.id !== del!.id));
          toast.success('Task deleted');
        }}
      />
    </div>
  );
}

function TaskDialog({ task, categories, onClose, onSaved }: { task: Partial<Task> | null; categories: string[]; onClose: () => void; onSaved: () => void }) {
  const [t, setT] = useState<Partial<Task>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => setT(task ?? {}), [task]);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = { title: t.title, notes: t.notes ?? '', priority: t.priority, category: t.category?.trim() || 'General', dueDate: t.dueDate || null, status: t.status };
      if (t.id) await api(`/data/tasks/${t.id}`, { method: 'PUT', json: payload });
      else await api('/data/tasks', { json: payload });
      toast.success(t.id ? 'Task updated' : 'Task added');
      onSaved();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={Boolean(task)} onOpenChange={(v) => !v && onClose()}>
      <DialogContent title={t.id ? 'Edit task' : 'New task'}>
        <form onSubmit={save} className="space-y-4">
          <Field label="Title"><Input value={t.title ?? ''} onChange={(e) => setT({ ...t, title: e.target.value })} required maxLength={300} autoFocus /></Field>
          <Field label="Notes"><Textarea value={t.notes ?? ''} onChange={(e) => setT({ ...t, notes: e.target.value })} maxLength={5000} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Priority">
              <Select value={t.priority} onChange={(e) => setT({ ...t, priority: e.target.value as Task['priority'] })}>
                {Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </Select>
            </Field>
            <Field label="Status">
              <Select value={t.status} onChange={(e) => setT({ ...t, status: e.target.value as Task['status'] })}>
                <option value="open">Open</option>
                <option value="in_progress">In progress</option>
                <option value="done">Done</option>
              </Select>
            </Field>
            <Field label="Deadline"><Input type="date" value={t.dueDate ?? ''} onChange={(e) => setT({ ...t, dueDate: e.target.value || null })} /></Field>
            <Field label="Category">
              <Input list="task-cats" value={t.category ?? ''} onChange={(e) => setT({ ...t, category: e.target.value })} maxLength={60} />
              <datalist id="task-cats">{['General', 'Marketing', 'Content', 'Clients', 'Personal', 'Admin', ...categories].filter((v, i, a) => a.indexOf(v) === i).map((c) => <option key={c} value={c} />)}</datalist>
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" loading={busy}>Save</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PlanMyDay({ tasks, onClose }: { tasks: Task[]; onClose: () => void }) {
  const ai = useAiRequest<{ output: string; model: string; latencyMs: number; generatedAt: string }>();
  const [notes, setNotes] = useState('');
  const [hours, setHours] = useState('9:00 - 18:00');
  const run = () =>
    ai.run('/ai/tool/plan_day', {
      tasks: tasks.slice(0, 80).map((t) => ({ title: t.title, priority: t.priority, dueDate: t.dueDate, category: t.category })),
      notes,
      workHours: hours,
      date: todayISO(),
    });
  return (
    <div className="mb-6 space-y-4 rounded-2xl border bg-card/70 p-5 animate-fade-up">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 font-semibold"><Wand2 className="h-4 w-4 text-primary" /> AI daily planner</div>
        <Button size="sm" variant="ghost" onClick={onClose}>Close</Button>
      </div>
      <p className="text-sm text-muted-foreground">Uses your {tasks.length} open task{tasks.length === 1 ? '' : 's'} to build a realistic time-blocked plan.</p>
      <div className="grid gap-3 sm:grid-cols-[200px_1fr_auto] sm:items-end">
        <Field label="Working hours"><Input value={hours} onChange={(e) => setHours(e.target.value)} maxLength={100} /></Field>
        <Field label="Anything else today? (meetings, energy, constraints)"><Input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={3000} placeholder="e.g. Client call at 2pm, gym at 6pm" /></Field>
        <Button onClick={run} loading={ai.loading}><Wand2 /> Plan my day</Button>
      </div>
      {ai.loading && <Thinking label="Building your plan…" />}
      <ErrorBox error={ai.error} onRetry={ai.retry} />
      {ai.data && !ai.loading && (
        <AiOutput output={ai.data.output} meta={ai.data} title="Today's plan" onRegenerate={run} save={{ kind: 'plan', title: `Daily plan ${todayISO()}` }} filename={`plan-${todayISO()}`} />
      )}
    </div>
  );
}
