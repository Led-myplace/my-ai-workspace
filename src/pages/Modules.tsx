import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Pencil, Pin, Plus, Trash2, Wand2, X } from 'lucide-react';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { Icon } from '@/lib/icons';
import { jsonToMarkdown, uid } from '@/lib/utils';
import { useAiRequest, useList } from '@/hooks/use-ai';
import { AiOutput, ColorPicker, ConfirmDialog, EmptyState, ErrorBox, IconPicker, LoadingBlock, PageHeader, Thinking } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';

interface FieldDef { key: string; label: string; type: 'text' | 'textarea' | 'select' | 'number' | 'url'; placeholder: string; options: string[]; required: boolean }
interface Mod { id: string; name: string; description: string; icon: string; color: string; instructions: string; fields: FieldDef[]; outputFormat: 'markdown' | 'bullets' | 'table' | 'json' | 'plain' }

const EXAMPLE: Omit<Mod, 'id'> = {
  name: 'Business Research Assistant',
  description: 'Research business topics and surface opportunities',
  icon: 'Briefcase',
  color: '#10b981',
  instructions: 'Research business topics, summarize relevant information, identify opportunities, and provide useful recommendations. Structure the answer as: Overview, Key Insights, Opportunities, Risks, Recommendations. Be explicit about assumptions.',
  fields: [
    { key: 'topic', label: 'Business topic', type: 'text', placeholder: 'e.g. Cloud kitchens in Pune', options: [], required: true },
    { key: 'goal', label: 'What do you want to decide?', type: 'textarea', placeholder: '', options: [], required: false },
    { key: 'depth', label: 'Depth', type: 'select', placeholder: '', options: ['Quick overview', 'Detailed analysis'], required: false },
  ],
  outputFormat: 'markdown',
};

export default function Modules() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const { items, loading, error, load } = useList<Mod>('/data/modules');
  const [edit, setEdit] = useState<Partial<Mod> | null>(params.get('new') ? {} : null);
  useEffect(() => {
    load();
  }, [load]);

  if (id) return <Runner id={id} mods={items} loading={loading} onEdit={setEdit} reload={load} editState={{ edit, setEdit }} />;

  return (
    <div>
      <PageHeader title="My AI Assistants" description="Build your own AI tools with custom instructions and input fields. They run through the same secure NVIDIA proxy." icon="Bot" actions={<Button onClick={() => setEdit({})}><Plus /> Create assistant</Button>} />
      <ErrorBox error={error} onRetry={load} />
      {loading ? <LoadingBlock /> : items.length ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((m) => (
            <Link key={m.id} to={`/modules/${m.id}`} className="group rounded-2xl border bg-card/70 p-5 card-hover">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl text-white shadow-lg" style={{ background: `linear-gradient(135deg, ${m.color}, ${m.color}aa)` }}><Icon name={m.icon} className="h-5 w-5" /></div>
              <div className="mt-3 font-semibold">{m.name}</div>
              <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{m.description || m.instructions}</p>
              <div className="mt-3 text-xs text-muted-foreground">{m.fields.length} input field{m.fields.length === 1 ? '' : 's'} · {m.outputFormat}</div>
            </Link>
          ))}
        </div>
      ) : (
        <EmptyState
          icon="Bot"
          title="No custom assistants yet"
          description="Start from the example below or create your own from scratch."
          action={<div className="flex gap-2"><Button variant="outline" onClick={() => setEdit(EXAMPLE)}>Use “Business Research Assistant” example</Button><Button onClick={() => setEdit({})}><Plus /> Blank assistant</Button></div>}
        />
      )}
      <Builder mod={edit} onClose={() => { setEdit(null); if (params.get('new')) setParams({}); }} onSaved={load} />
    </div>
  );
}

function Runner({ id, mods, loading, reload, editState }: { id: string; mods: Mod[]; loading: boolean; onEdit: (m: Mod) => void; reload: () => void; editState: { edit: Partial<Mod> | null; setEdit: (m: Partial<Mod> | null) => void } }) {
  const m = mods.find((x) => x.id === id);
  const nav = useNavigate();
  const { layout, saveLayout } = useApp();
  const [values, setValues] = useState<Record<string, string>>({});
  const [prompt, setPrompt] = useState('');
  const [del, setDel] = useState(false);
  const ai = useAiRequest<{ output: unknown; format: string; model: string; latencyMs: number; generatedAt: string }>();
  useEffect(() => {
    setValues({});
    ai.reset();
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) return <LoadingBlock />;
  if (!m) return <EmptyState icon="Bot" title="Assistant not found" action={<Button asChild variant="outline"><Link to="/modules">Back</Link></Button>} />;
  const pinned = layout.nav.some((n) => n.path === `/modules/${m.id}`);
  const pin = async () => {
    try {
      const nav2 = pinned
        ? layout.nav.filter((n) => n.path !== `/modules/${m.id}`)
        : [...layout.nav, { id: `nav_c_${uid()}`, label: m.name.slice(0, 40), icon: m.icon, path: `/modules/${m.id}`, hidden: false, group: 'AI Studio' }];
      await saveLayout({ ...layout, nav: nav2 });
      toast.success(pinned ? 'Removed from sidebar' : 'Pinned to sidebar');
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  const output = ai.data ? (typeof ai.data.output === 'string' ? ai.data.output : jsonToMarkdown(ai.data.output)) : '';

  return (
    <div>
      <Button variant="ghost" size="sm" className="mb-3" asChild><Link to="/modules"><ArrowLeft /> All assistants</Link></Button>
      <PageHeader
        title={m.name}
        description={m.description}
        icon={m.icon}
        color={m.color}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={pin}><Pin /> {pinned ? 'Unpin from sidebar' : 'Pin to sidebar'}</Button>
            <Button variant="outline" size="sm" onClick={() => editState.setEdit(m)}><Pencil /> Edit</Button>
            <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setDel(true)}><Trash2 /> Delete</Button>
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,420px)_1fr]">
        <form
          className="space-y-4 rounded-2xl border bg-card/70 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            ai.run(`/ai/modules/${m.id}/run`, { ...values, _prompt: prompt });
          }}
        >
          {m.fields.map((f) => (
            <Field key={f.key} label={`${f.label}${f.required ? ' *' : ''}`}>
              {f.type === 'textarea' ? (
                <Textarea value={values[f.key] ?? ''} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} placeholder={f.placeholder} required={f.required} maxLength={10000} />
              ) : f.type === 'select' ? (
                <Select value={values[f.key] ?? ''} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} required={f.required}>
                  <option value="">Select…</option>
                  {f.options.map((o) => <option key={o}>{o}</option>)}
                </Select>
              ) : (
                <Input type={f.type === 'number' ? 'number' : f.type === 'url' ? 'url' : 'text'} value={values[f.key] ?? ''} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} placeholder={f.placeholder} required={f.required} maxLength={10000} />
              )}
            </Field>
          ))}
          <Field label={m.fields.length ? 'Additional request (optional)' : 'Your request'}>
            <Textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={3} maxLength={10000} />
          </Field>
          <Button type="submit" className="w-full" loading={ai.loading}><Wand2 /> Run {m.name}</Button>
        </form>
        <div className="space-y-4">
          {ai.loading && <Thinking />}
          <ErrorBox error={ai.error} onRetry={ai.retry} />
          {ai.data && !ai.loading && <AiOutput output={output} meta={ai.data} title={m.name} onRegenerate={ai.retry} save={{ kind: 'custom', title: `${m.name}: ${Object.values(values)[0] ?? prompt}`.slice(0, 150), meta: { moduleId: m.id } }} filename={m.name} />}
          {!ai.data && !ai.loading && !ai.error && <div className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">Fill in the fields and run your assistant.</div>}
        </div>
      </div>
      <Builder mod={editState.edit} onClose={() => editState.setEdit(null)} onSaved={reload} />
      <ConfirmDialog
        open={del}
        onOpenChange={setDel}
        title={`Delete “${m.name}”?`}
        onConfirm={async () => {
          await api(`/data/modules/${m.id}`, { method: 'DELETE' });
          if (pinned) await saveLayout({ ...layout, nav: layout.nav.filter((n) => n.path !== `/modules/${m.id}`) });
          toast.success('Assistant deleted');
          reload();
          nav('/modules');
        }}
      />
    </div>
  );
}

function Builder({ mod, onClose, onSaved }: { mod: Partial<Mod> | null; onClose: () => void; onSaved: () => void }) {
  const blank: Omit<Mod, 'id'> = { name: '', description: '', icon: 'Bot', color: '#6366f1', instructions: '', fields: [], outputFormat: 'markdown' };
  const [m, setM] = useState<Partial<Mod>>(blank);
  const [busy, setBusy] = useState(false);
  const nav = useNavigate();
  useEffect(() => setM(mod ? { ...blank, ...structuredClone(mod) } : blank), [mod]); // eslint-disable-line react-hooks/exhaustive-deps
  const fields = m.fields ?? [];
  const setField = (i: number, f: Partial<FieldDef>) => setM({ ...m, fields: fields.map((x, j) => (j === i ? { ...x, ...f } : x)) });

  const save = async () => {
    setBusy(true);
    try {
      const payload = {
        name: m.name, description: m.description, icon: m.icon, color: m.color, instructions: m.instructions, outputFormat: m.outputFormat,
        fields: fields.map((f, i) => ({ ...f, key: (f.key || f.label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || `field_${i + 1}`).slice(0, 40) })),
      };
      if (m.id) await api(`/data/modules/${m.id}`, { method: 'PUT', json: payload });
      else {
        const r = await api<{ item: Mod }>('/data/modules', { json: payload });
        nav(`/modules/${r.item.id}`);
      }
      toast.success('Assistant saved');
      onSaved();
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={Boolean(mod)} onOpenChange={(v) => !v && onClose()}>
      <DialogContent title={m.id ? 'Edit AI assistant' : 'Create AI assistant'} description="Instructions are sent to the AI as text only. They can never run code on the server." wide>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Module name *"><Input value={m.name ?? ''} onChange={(e) => setM({ ...m, name: e.target.value })} maxLength={80} placeholder="e.g. Business Research Assistant" /></Field>
          <Field label="Description"><Input value={m.description ?? ''} onChange={(e) => setM({ ...m, description: e.target.value })} maxLength={400} /></Field>
          <Field label="AI instructions *" className="sm:col-span-2" hint="Tell the AI its role, what to do, how to structure the answer and any rules.">
            <Textarea value={m.instructions ?? ''} onChange={(e) => setM({ ...m, instructions: e.target.value })} rows={6} maxLength={8000} />
          </Field>
          <div className="space-y-2 sm:col-span-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">Input fields</span>
              <Button size="sm" variant="outline" disabled={fields.length >= 12} onClick={() => setM({ ...m, fields: [...fields, { key: '', label: '', type: 'text', placeholder: '', options: [], required: false }] })}><Plus /> Add field</Button>
            </div>
            {!fields.length && <p className="text-xs text-muted-foreground">No fields: the assistant shows a single free-text box.</p>}
            {fields.map((f, i) => (
              <div key={i} className="grid gap-2 rounded-xl border p-3 sm:grid-cols-[1fr_140px_1fr_auto_auto] sm:items-end">
                <Field label="Label"><Input value={f.label} onChange={(e) => setField(i, { label: e.target.value, key: '' })} maxLength={80} /></Field>
                <Field label="Type">
                  <Select value={f.type} onChange={(e) => setField(i, { type: e.target.value as FieldDef['type'] })}>
                    <option value="text">Short text</option>
                    <option value="textarea">Long text</option>
                    <option value="select">Dropdown</option>
                    <option value="number">Number</option>
                    <option value="url">URL</option>
                  </Select>
                </Field>
                {f.type === 'select' ? (
                  <Field label="Options (comma separated)"><Input value={f.options.join(', ')} onChange={(e) => setField(i, { options: e.target.value.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 30) })} /></Field>
                ) : (
                  <Field label="Placeholder"><Input value={f.placeholder} onChange={(e) => setField(i, { placeholder: e.target.value })} maxLength={200} /></Field>
                )}
                <label className="flex items-center gap-2 pb-2 text-xs"><Switch checked={f.required} onCheckedChange={(v) => setField(i, { required: v })} /> Required</label>
                <Button size="icon" variant="ghost" className="text-destructive" aria-label="Remove field" onClick={() => setM({ ...m, fields: fields.filter((_, j) => j !== i) })}><X /></Button>
              </div>
            ))}
          </div>
          <Field label="Output format">
            <Select value={m.outputFormat} onChange={(e) => setM({ ...m, outputFormat: e.target.value as Mod['outputFormat'] })}>
              <option value="markdown">Formatted text (Markdown)</option>
              <option value="bullets">Bullet points</option>
              <option value="table">Table</option>
              <option value="plain">Plain text</option>
              <option value="json">Structured JSON</option>
            </Select>
          </Field>
          <Field label="Color"><ColorPicker value={m.color ?? '#6366f1'} onChange={(color) => setM({ ...m, color })} /></Field>
          <Field label="Icon" className="sm:col-span-2"><IconPicker value={m.icon ?? 'Bot'} onChange={(icon) => setM({ ...m, icon })} /></Field>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={busy} disabled={!m.name?.trim() || (m.instructions?.trim().length ?? 0) < 10 || fields.some((f) => !f.label.trim())}>Save assistant</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
