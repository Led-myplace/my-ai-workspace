import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, Trash2, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/api';
import { useAiRequest } from '@/hooks/use-ai';
import { cn, todayISO } from '@/lib/utils';
import { ErrorBox, PageHeader, SourceBadge, Thinking } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { PLATFORMS } from './Social';

interface Item { id: string; title: string; date: string; time: string; platform: string; category: string; campaign: string; status: Status; notes: string; draftId: string | null }
type Status = 'idea' | 'draft' | 'ready' | 'scheduled' | 'published';
const STATUS: Record<Status, { label: string; cls: string }> = {
  idea: { label: 'Idea', cls: 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/30' },
  draft: { label: 'Draft', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30' },
  ready: { label: 'Ready', cls: 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30' },
  scheduled: { label: 'Planned', cls: 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/30' },
  published: { label: 'Published', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30' },
};

const iso = (d: Date) => todayISO(d);
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const startOfWeek = (d: Date) => addDays(d, -((d.getDay() + 6) % 7)); // Monday

export default function Calendar() {
  const [view, setView] = useState<'month' | 'week' | 'day'>('month');
  const [cursor, setCursor] = useState(new Date());
  const [items, setItems] = useState<Item[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [edit, setEdit] = useState<Partial<Item> | null>(null);
  const [fPlatform, setFPlatform] = useState('');
  const [fStatus, setFStatus] = useState('');
  const [fCampaign, setFCampaign] = useState('');
  const [suggestOpen, setSuggestOpen] = useState(false);
  const today = todayISO();

  const range = useMemo(() => {
    if (view === 'month') {
      const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
      const start = startOfWeek(first);
      return { start, days: 42 };
    }
    if (view === 'week') return { start: startOfWeek(cursor), days: 7 };
    return { start: new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate()), days: 1 };
  }, [view, cursor]);
  const days = Array.from({ length: range.days }, (_, i) => addDays(range.start, i));

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await api<{ items: Item[] }>(`/data/calendar?from=${iso(days[0])}&to=${iso(days[days.length - 1])}&limit=2000`);
      setItems(r.items);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [range]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    load();
  }, [load]);

  const campaigns = Array.from(new Set(items.map((i) => i.campaign).filter(Boolean)));
  const visible = items.filter((i) => (!fPlatform || i.platform === fPlatform) && (!fStatus || i.status === fStatus) && (!fCampaign || i.campaign === fCampaign));

  const move = async (id: string, date: string) => {
    const it = items.find((x) => x.id === id);
    if (!it || it.date === date) return;
    setItems((xs) => xs.map((x) => (x.id === id ? { ...x, date } : x)));
    try {
      await api(`/data/calendar/${id}`, { method: 'PUT', json: { date } });
      toast.success(`Moved to ${new Date(date + 'T00:00').toLocaleDateString()}`);
    } catch (e) {
      toast.error(errorMessage(e));
      load();
    }
  };

  const shift = (n: number) => {
    const d = new Date(cursor);
    if (view === 'month') d.setMonth(d.getMonth() + n);
    else d.setDate(d.getDate() + (view === 'week' ? 7 : 1) * n);
    setCursor(d);
  };

  const title =
    view === 'month'
      ? cursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
      : view === 'week'
        ? `${days[0].toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${days[6].toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`
        : cursor.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

  const chip = (i: Item, big = false) => (
    <div
      key={i.id}
      draggable
      onDragStart={(e) => e.dataTransfer.setData('text/plain', i.id)}
      onClick={(e) => { e.stopPropagation(); setEdit(i); }}
      className={cn('cursor-pointer truncate rounded-md border px-1.5 py-0.5 text-[11px] font-medium transition hover:brightness-110', STATUS[i.status].cls, big && 'px-3 py-2 text-sm')}
      title={`${i.title} · ${i.platform} · ${STATUS[i.status].label}`}
    >
      {i.time && <span className="opacity-70">{i.time} </span>}
      {big && i.platform && <Badge variant="outline" className="mr-1.5">{i.platform}</Badge>}
      {i.title}
      {big && i.notes && <p className="mt-1 line-clamp-2 whitespace-normal text-xs font-normal opacity-80">{i.notes}</p>}
    </div>
  );

  return (
    <div>
      <PageHeader
        title="Content Calendar"
        description="Plan campaigns and posts. Drag items between days to reschedule. Planning only: nothing is posted automatically."
        icon="CalendarDays"
        actions={
          <>
            <Button variant="outline" onClick={() => setSuggestOpen(true)}><Wand2 /> AI suggestions</Button>
            <Button onClick={() => setEdit({ date: view === 'day' ? iso(cursor) : today, status: 'idea', platform: 'Instagram' })}><Plus /> New item</Button>
          </>
        }
      />
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="flex items-center gap-2">
          <Button size="icon" variant="outline" onClick={() => shift(-1)} aria-label="Previous"><ChevronLeft /></Button>
          <Button size="sm" variant="outline" onClick={() => setCursor(new Date())}>Today</Button>
          <Button size="icon" variant="outline" onClick={() => shift(1)} aria-label="Next"><ChevronRight /></Button>
          <h2 className="ml-2 text-lg font-semibold">{title}</h2>
        </div>
        <div className="flex flex-wrap gap-2 lg:ml-auto">
          <Select value={fPlatform} onChange={(e) => setFPlatform(e.target.value)} className="h-9 w-auto" aria-label="Platform filter">
            <option value="">All platforms</option>
            {PLATFORMS.map((p) => <option key={p}>{p}</option>)}
          </Select>
          <Select value={fStatus} onChange={(e) => setFStatus(e.target.value)} className="h-9 w-auto" aria-label="Status filter">
            <option value="">All statuses</option>
            {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </Select>
          {campaigns.length > 0 && (
            <Select value={fCampaign} onChange={(e) => setFCampaign(e.target.value)} className="h-9 w-auto" aria-label="Campaign filter">
              <option value="">All campaigns</option>
              {campaigns.map((c) => <option key={c}>{c}</option>)}
            </Select>
          )}
          <div className="flex rounded-lg border p-0.5">
            {(['month', 'week', 'day'] as const).map((v) => (
              <button key={v} onClick={() => setView(v)} className={cn('rounded-md px-3 py-1 text-sm capitalize', view === v && 'bg-primary text-primary-foreground')}>{v}</button>
            ))}
          </div>
        </div>
      </div>
      <ErrorBox error={error} onRetry={load} />

      {view === 'day' ? (
        <div className="space-y-2 rounded-2xl border bg-card/70 p-4" onDragOver={(e) => e.preventDefault()} onDrop={(e) => move(e.dataTransfer.getData('text/plain'), iso(cursor))}>
          {visible.filter((i) => i.date === iso(cursor)).map((i) => chip(i, true))}
          {!visible.some((i) => i.date === iso(cursor)) && <p className="py-8 text-center text-sm text-muted-foreground">Nothing planned for this day.</p>}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border bg-card/70">
          <div className="grid min-w-[700px] grid-cols-7 border-b text-xs font-semibold text-muted-foreground">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="px-2 py-2">{d}</div>)}
          </div>
          <div className="grid min-w-[700px] grid-cols-7">
            {days.map((d) => {
              const ds = iso(d);
              const inMonth = view !== 'month' || d.getMonth() === cursor.getMonth();
              const list = visible.filter((i) => i.date === ds);
              return (
                <div
                  key={ds}
                  onClick={() => setEdit({ date: ds, status: 'idea', platform: 'Instagram' })}
                  onDragOver={(e) => { e.preventDefault(); e.currentTarget.classList.add('bg-primary/10'); }}
                  onDragLeave={(e) => e.currentTarget.classList.remove('bg-primary/10')}
                  onDrop={(e) => { e.preventDefault(); e.currentTarget.classList.remove('bg-primary/10'); move(e.dataTransfer.getData('text/plain'), ds); }}
                  className={cn('group cursor-pointer space-y-1 border-b border-r p-1.5 transition hover:bg-accent/40', view === 'month' ? 'min-h-[110px]' : 'min-h-[320px]', !inMonth && 'opacity-40')}
                >
                  <div className="flex items-center justify-between">
                    <span className={cn('flex h-6 w-6 items-center justify-center rounded-full text-xs', ds === today && 'gradient-bg font-bold text-white')}>{d.getDate()}</span>
                    <Plus className="h-3.5 w-3.5 text-muted-foreground opacity-0 group-hover:opacity-100" />
                  </div>
                  {list.slice(0, view === 'month' ? 4 : 20).map((i) => chip(i))}
                  {view === 'month' && list.length > 4 && <button className="text-[11px] text-primary" onClick={(e) => { e.stopPropagation(); setCursor(d); setView('day'); }}>+{list.length - 4} more</button>}
                </div>
              );
            })}
          </div>
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2 text-xs">
        {Object.entries(STATUS).map(([k, v]) => <span key={k} className={cn('rounded-md border px-2 py-0.5', v.cls)}>{v.label}</span>)}
      </div>
      <ItemDialog item={edit} campaigns={campaigns} onClose={() => setEdit(null)} onSaved={load} />
      <SuggestDialog open={suggestOpen} onOpenChange={setSuggestOpen} month={`${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`} onAdded={load} />
    </div>
  );
}

function ItemDialog({ item, campaigns, onClose, onSaved }: { item: Partial<Item> | null; campaigns: string[]; onClose: () => void; onSaved: () => void }) {
  const [it, setIt] = useState<Partial<Item>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => setIt(item ?? {}), [item]);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const p = { title: it.title, date: it.date, time: it.time ?? '', platform: it.platform ?? '', category: it.category ?? '', campaign: it.campaign ?? '', status: it.status, notes: it.notes ?? '' };
      if (it.id) await api(`/data/calendar/${it.id}`, { method: 'PUT', json: p });
      else await api('/data/calendar', { json: p });
      toast.success('Saved');
      onSaved();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    try {
      await api(`/data/calendar/${it.id}`, { method: 'DELETE' });
      toast.success('Deleted');
      onSaved();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  return (
    <Dialog open={Boolean(item)} onOpenChange={(v) => !v && onClose()}>
      <DialogContent title={it.id ? 'Edit content item' : 'New content item'} wide>
        <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
          <Field label="Title" className="sm:col-span-2"><Input value={it.title ?? ''} onChange={(e) => setIt({ ...it, title: e.target.value })} required maxLength={200} autoFocus /></Field>
          <Field label="Publishing date"><Input type="date" value={it.date ?? ''} onChange={(e) => setIt({ ...it, date: e.target.value })} required /></Field>
          <Field label="Time (optional)"><Input type="time" value={it.time ?? ''} onChange={(e) => setIt({ ...it, time: e.target.value })} /></Field>
          <Field label="Platform">
            <Select value={it.platform ?? ''} onChange={(e) => setIt({ ...it, platform: e.target.value })}>
              <option value="">None</option>
              {[...PLATFORMS, 'Blog', 'Email', 'Website', 'Other'].map((p) => <option key={p}>{p}</option>)}
            </Select>
          </Field>
          <Field label="Status">
            <Select value={it.status ?? 'idea'} onChange={(e) => setIt({ ...it, status: e.target.value as Status })}>
              {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </Select>
          </Field>
          <Field label="Category"><Input value={it.category ?? ''} onChange={(e) => setIt({ ...it, category: e.target.value })} maxLength={60} placeholder="e.g. Educational" /></Field>
          <Field label="Campaign">
            <Input list="cal-campaigns" value={it.campaign ?? ''} onChange={(e) => setIt({ ...it, campaign: e.target.value })} maxLength={100} />
            <datalist id="cal-campaigns">{campaigns.map((c) => <option key={c} value={c} />)}</datalist>
          </Field>
          <Field label="Notes / content" className="sm:col-span-2"><Textarea value={it.notes ?? ''} onChange={(e) => setIt({ ...it, notes: e.target.value })} rows={6} maxLength={10000} /></Field>
          <div className="flex gap-2 sm:col-span-2">
            {it.id && <Button type="button" variant="ghost" className="text-destructive" onClick={remove}><Trash2 /> Delete</Button>}
            <div className="ml-auto flex gap-2">
              <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
              <Button type="submit" loading={busy}>Save</Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SuggestDialog({ open, onOpenChange, month, onAdded }: { open: boolean; onOpenChange: (v: boolean) => void; month: string; onAdded: () => void }) {
  const [m, setM] = useState(month);
  const [platforms, setPlatforms] = useState<string[]>(['Instagram', 'LinkedIn']);
  const [themes, setThemes] = useState('');
  const [perWeek, setPerWeek] = useState(3);
  const [campaign, setCampaign] = useState('');
  const [picked, setPicked] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const ai = useAiRequest<{ output: { items: { date: string; title: string; platform: string; category: string; notes: string }[] }; model: string }>();
  useEffect(() => setM(month), [month]);
  const items = (ai.data?.output?.items ?? []).filter((i) => i && /^\d{4}-\d{2}-\d{2}$/.test(i.date) && i.title);
  useEffect(() => setPicked(items.map((_, i) => i)), [ai.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = async () => {
    setBusy(true);
    try {
      for (const i of picked) {
        const it = items[i];
        await api('/data/calendar', { json: { title: it.title.slice(0, 200), date: it.date, platform: String(it.platform ?? '').slice(0, 40), category: String(it.category ?? '').slice(0, 60), campaign, status: 'idea', notes: String(it.notes ?? '').slice(0, 9000) } });
      }
      toast.success(`Added ${picked.length} items to your calendar`);
      onAdded();
      onOpenChange(false);
      ai.reset();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="AI content suggestions" description="Get a suggested posting plan, review it, then add the items you like." wide>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Month"><Input type="month" value={m} onChange={(e) => setM(e.target.value)} /></Field>
          <Field label="Posts per week"><Input type="number" min={1} max={21} value={perWeek} onChange={(e) => setPerWeek(Number(e.target.value))} /></Field>
          <Field label="Platforms" className="sm:col-span-2">
            <div className="flex flex-wrap gap-1.5">
              {PLATFORMS.map((p) => (
                <button key={p} type="button" onClick={() => setPlatforms((s) => (s.includes(p) ? s.filter((x) => x !== p) : [...s, p]))} className={cn('rounded-full border px-3 py-1 text-xs', platforms.includes(p) && 'border-primary bg-primary/15 text-primary')}>{p}</button>
              ))}
            </div>
          </Field>
          <Field label="Themes / focus"><Input value={themes} onChange={(e) => setThemes(e.target.value)} maxLength={1000} placeholder="e.g. SEO tips, client wins, behind the scenes" /></Field>
          <Field label="Campaign name (optional)"><Input value={campaign} onChange={(e) => setCampaign(e.target.value)} maxLength={100} /></Field>
        </div>
        <Button onClick={() => ai.run('/ai/tool/calendar_suggest', { month: m, platforms, themes, postsPerWeek: perWeek, campaign })} loading={ai.loading} disabled={!platforms.length}><Wand2 /> Suggest plan</Button>
        {ai.loading && <Thinking label="Planning your month…" />}
        <ErrorBox error={ai.error} onRetry={ai.retry} />
        {items.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center gap-2"><SourceBadge source="ai_generated" /><span className="text-xs text-muted-foreground">{items.length} suggestions</span></div>
            <ul className="max-h-72 space-y-1.5 overflow-y-auto">
              {items.map((it, i) => (
                <li key={i}>
                  <label className="flex cursor-pointer gap-3 rounded-lg border p-2 text-sm">
                    <input type="checkbox" checked={picked.includes(i)} onChange={() => setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]))} />
                    <span className="w-24 shrink-0 text-xs text-muted-foreground">{it.date}</span>
                    <span className="flex-1"><b>{it.title}</b>{it.notes && <span className="block text-xs text-muted-foreground">{it.notes}</span>}</span>
                    <Badge variant="outline">{it.platform}</Badge>
                  </label>
                </li>
              ))}
            </ul>
            <Button onClick={add} loading={busy} disabled={!picked.length}>Add {picked.length} to calendar</Button>
          </div>
        )}
        {ai.data && !items.length && !ai.loading && <ErrorBox error="The AI response did not contain usable calendar items. Please retry." onRetry={ai.retry} />}
      </DialogContent>
    </Dialog>
  );
}
