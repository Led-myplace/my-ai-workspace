import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bot, Eye, EyeOff, LayoutGrid, Pencil, Plus, RotateCcw, Save, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { errorMessage } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { Icon } from '@/lib/icons';
import type { Layout, NavItem, QuickAction, Section, Shortcut } from '@/lib/layout';
import { cn } from '@/lib/utils';
import { ConfirmDialog, PageHeader } from '@/components/common';
import { AddSectionDialog, NavItemDialog, QuickActionDialog, SectionDialog, ShortcutDialog, SortableList } from '@/components/customize';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Field, Input, Textarea } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

export default function Customize() {
  const { layout, saveLayout, resetLayout } = useApp();
  const [draft, setDraft] = useState<Layout>(structuredClone(layout));
  const [saving, setSaving] = useState(false);
  const [secEdit, setSecEdit] = useState<Section | null>(null);
  const [addSec, setAddSec] = useState(false);
  const [qa, setQa] = useState<{ open: boolean; a: QuickAction | null }>({ open: false, a: null });
  const [sc, setSc] = useState<{ open: boolean; s: Shortcut | null }>({ open: false, s: null });
  const [nv, setNv] = useState<{ open: boolean; n: NavItem | null }>({ open: false, n: null });
  const [reset, setReset] = useState(false);
  useEffect(() => setDraft(structuredClone(layout)), [layout]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(layout);
  const up = (fn: (l: Layout) => Layout) => setDraft((d) => fn(structuredClone(d)));

  const save = async () => {
    setSaving(true);
    try {
      await saveLayout(draft);
      toast.success('Customizations saved');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const Row = ({ icon, color, title, sub, hidden, onToggle, onEdit, onDelete, handle, badge }: { icon: string; color?: string; title: string; sub?: string; hidden?: boolean; onToggle?: () => void; onEdit?: () => void; onDelete?: () => void; handle: React.ReactNode; badge?: string }) => (
    <div className={cn('mb-2 flex items-center gap-3 rounded-xl border bg-card/70 p-3', hidden && 'opacity-60')}>
      {handle}
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg" style={{ background: `${color ?? '#3b82f6'}22`, color: color ?? '#3b82f6' }}><Icon name={icon} className="h-4 w-4" /></div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 truncate text-sm font-medium">{title}{badge && <Badge variant="outline">{badge}</Badge>}</div>
        {sub && <div className="truncate text-xs text-muted-foreground">{sub}</div>}
      </div>
      {onToggle && (
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          {hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          <Switch checked={!hidden} onCheckedChange={onToggle} />
        </label>
      )}
      {onEdit && <Button size="icon" variant="ghost" aria-label="Edit" onClick={onEdit}><Pencil /></Button>}
      {onDelete && <Button size="icon" variant="ghost" className="text-destructive" aria-label="Delete" onClick={onDelete}><Trash2 /></Button>}
    </div>
  );

  return (
    <div className="pb-24">
      <PageHeader
        title="WORKSPACE CUSTOMIZATION"
        description="Change everything about your dashboard and navigation without writing code. Changes apply when you press Save Changes."
        icon="Palette"
        actions={
          <>
            <Button variant="outline" asChild><Link to="/"><LayoutGrid /> Visual editor on dashboard</Link></Button>
            <Button variant="outline" onClick={() => setReset(true)}><RotateCcw /> Reset to Default</Button>
          </>
        }
      />
      <Tabs defaultValue="sections">
        <TabsList>
          <TabsTrigger value="sections">Dashboard sections</TabsTrigger>
          <TabsTrigger value="quick">Quick actions</TabsTrigger>
          <TabsTrigger value="nav">Sidebar navigation</TabsTrigger>
          <TabsTrigger value="welcome">Welcome & headings</TabsTrigger>
          <TabsTrigger value="shortcuts">Shortcuts</TabsTrigger>
          <TabsTrigger value="modules">AI modules</TabsTrigger>
        </TabsList>

        <TabsContent value="sections">
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <Button onClick={() => setAddSec(true)}><Plus /> Add Section</Button>
            <div className="flex items-center gap-1 text-sm text-muted-foreground">
              Quick action columns:
              {[1, 2, 3].map((n) => <button key={n} onClick={() => up((l) => ({ ...l, columns: n as 1 | 2 | 3 }))} className={cn('h-8 w-8 rounded-md border', draft.columns === n && 'border-primary bg-primary/10 text-primary')}>{n}</button>)}
            </div>
          </div>
          <p className="mb-3 text-xs text-muted-foreground">Drag the handle to rearrange. Toggle the switch to show or hide. Hidden sections stay saved and can be shown again.</p>
          <SortableList
            items={draft.sections}
            onReorder={(items) => up((l) => ({ ...l, sections: items }))}
            render={(s, handle) => (
              <Row
                handle={handle}
                icon={s.icon}
                color={s.color}
                title={s.title}
                sub={`${s.description || s.type.replace(/_/g, ' ')} · ${s.size === 'full' ? 'full width' : 'half width'}`}
                hidden={s.hidden}
                onToggle={() => up((l) => ({ ...l, sections: l.sections.map((x) => (x.id === s.id ? { ...x, hidden: !x.hidden } : x)) }))}
                onEdit={() => setSecEdit(s)}
                onDelete={() => up((l) => ({ ...l, sections: l.sections.filter((x) => x.id !== s.id) }))}
              />
            )}
          />
        </TabsContent>

        <TabsContent value="quick">
          <Button className="mb-3" onClick={() => setQa({ open: true, a: null })}><Plus /> Add quick-action button</Button>
          <SortableList
            items={draft.quickActions}
            onReorder={(items) => up((l) => ({ ...l, quickActions: items }))}
            render={(a, handle) => (
              <Row handle={handle} icon={a.icon} color={a.color} title={a.label} sub={`${a.description} → ${a.path}`} onEdit={() => setQa({ open: true, a })} onDelete={() => up((l) => ({ ...l, quickActions: l.quickActions.filter((x) => x.id !== a.id) }))} />
            )}
          />
        </TabsContent>

        <TabsContent value="nav">
          <Button className="mb-3" onClick={() => setNv({ open: true, n: null })}><Plus /> Add navigation item</Button>
          <p className="mb-3 text-xs text-muted-foreground">Built-in pages can be renamed, regrouped, reordered and hidden. Settings and Customize always stay visible so you can never lock yourself out.</p>
          <SortableList
            items={draft.nav}
            onReorder={(items) => up((l) => ({ ...l, nav: items }))}
            render={(n, handle) => {
              const custom = n.id.startsWith('nav_c_');
              const locked = n.path === '/settings' || n.path === '/customize';
              return (
                <Row
                  handle={handle}
                  icon={n.icon}
                  title={n.label}
                  sub={`${n.group} · ${n.path}`}
                  badge={custom ? 'custom' : undefined}
                  hidden={n.hidden}
                  onToggle={locked ? undefined : () => up((l) => ({ ...l, nav: l.nav.map((x) => (x.id === n.id ? { ...x, hidden: !x.hidden } : x)) }))}
                  onEdit={() => setNv({ open: true, n })}
                  onDelete={custom ? () => up((l) => ({ ...l, nav: l.nav.filter((x) => x.id !== n.id) })) : undefined}
                />
              );
            }}
          />
        </TabsContent>

        <TabsContent value="welcome">
          <div className="grid max-w-3xl gap-4 rounded-2xl border bg-card/70 p-5 sm:grid-cols-2">
            <Field label="Dashboard title / app name"><Input value={draft.welcome.title} onChange={(e) => up((l) => ({ ...l, welcome: { ...l.welcome, title: e.target.value } }))} maxLength={60} /></Field>
            <Field label="Tagline"><Input value={draft.welcome.tagline} onChange={(e) => up((l) => ({ ...l, welcome: { ...l.welcome, tagline: e.target.value } }))} maxLength={120} /></Field>
            <Field label="Welcome message" className="sm:col-span-2"><Input value={draft.welcome.greeting} onChange={(e) => up((l) => ({ ...l, welcome: { ...l.welcome, greeting: e.target.value } }))} maxLength={140} /></Field>
            <label className="flex items-center gap-3 text-sm sm:col-span-2"><Switch checked={draft.welcome.useTimeGreeting} onCheckedChange={(v) => up((l) => ({ ...l, welcome: { ...l.welcome, useTimeGreeting: v } }))} /> Adapt “Good morning” to the time of day</label>
            <Field label="Subtitle" className="sm:col-span-2"><Input value={draft.welcome.subtitle} onChange={(e) => up((l) => ({ ...l, welcome: { ...l.welcome, subtitle: e.target.value } }))} maxLength={200} /></Field>
            <Field label="AI input placeholder" className="sm:col-span-2"><Input value={draft.welcome.placeholder} onChange={(e) => up((l) => ({ ...l, welcome: { ...l.welcome, placeholder: e.target.value } }))} maxLength={100} /></Field>
            <Field label="Suggested prompts (one per line)" className="sm:col-span-2">
              <Textarea value={draft.suggestedPrompts.join('\n')} onChange={(e) => up((l) => ({ ...l, suggestedPrompts: e.target.value.split('\n').slice(0, 8) }))} rows={5} />
            </Field>
          </div>
        </TabsContent>

        <TabsContent value="shortcuts">
          <Button className="mb-3" onClick={() => setSc({ open: true, s: null })}><Plus /> Create custom shortcut</Button>
          {!draft.sections.some((s) => s.type === 'shortcuts') && draft.shortcuts.length > 0 && (
            <p className="mb-3 text-xs text-amber-600">Tip: add a “Shortcuts” section on the Dashboard sections tab to show these on your dashboard.</p>
          )}
          <SortableList
            items={draft.shortcuts}
            onReorder={(items) => up((l) => ({ ...l, shortcuts: items }))}
            render={(s, handle) => <Row handle={handle} icon={s.icon} color={s.color} title={s.label} sub={s.url} onEdit={() => setSc({ open: true, s })} onDelete={() => up((l) => ({ ...l, shortcuts: l.shortcuts.filter((x) => x.id !== s.id) }))} />}
          />
          {!draft.shortcuts.length && <p className="text-sm text-muted-foreground">No shortcuts yet.</p>}
        </TabsContent>

        <TabsContent value="modules">
          <div className="max-w-xl rounded-2xl border bg-card/70 p-6">
            <Bot className="h-8 w-8 text-primary" />
            <h3 className="mt-3 font-semibold">Custom AI modules</h3>
            <p className="mt-1 text-sm text-muted-foreground">Create your own AI assistants with a name, icon, color, instructions, input fields and output format. Pin them to the sidebar or show them on the dashboard with the “My AI Assistants” section.</p>
            <div className="mt-4 flex gap-2">
              <Button asChild><Link to="/modules?new=1"><Plus /> Create AI assistant</Link></Button>
              <Button variant="outline" asChild><Link to="/modules">Manage assistants</Link></Button>
            </div>
          </div>
        </TabsContent>
      </Tabs>

      {dirty && (
        <div className="glass fixed inset-x-3 bottom-3 z-30 mx-auto flex max-w-2xl items-center gap-3 rounded-2xl p-3 shadow-2xl animate-fade-up">
          <span className="text-sm font-medium">You have unsaved changes</span>
          <Button variant="outline" size="sm" className="ml-auto" onClick={() => setDraft(structuredClone(layout))}><X /> Cancel Changes</Button>
          <Button size="sm" onClick={save} loading={saving}><Save /> Save Changes</Button>
        </div>
      )}

      <SectionDialog open={Boolean(secEdit)} onOpenChange={(v) => !v && setSecEdit(null)} section={secEdit} onSave={(s) => up((l) => ({ ...l, sections: l.sections.map((x) => (x.id === s.id ? s : x)) }))} />
      <AddSectionDialog open={addSec} onOpenChange={setAddSec} onAdd={(s) => up((l) => ({ ...l, sections: [...l.sections, s] }))} />
      <QuickActionDialog open={qa.open} onOpenChange={(v) => setQa((x) => ({ ...x, open: v }))} action={qa.a} onSave={(a) => up((l) => ({ ...l, quickActions: l.quickActions.some((x) => x.id === a.id) ? l.quickActions.map((x) => (x.id === a.id ? a : x)) : [...l.quickActions, a] }))} />
      <ShortcutDialog open={sc.open} onOpenChange={(v) => setSc((x) => ({ ...x, open: v }))} shortcut={sc.s} onSave={(s) => up((l) => ({ ...l, shortcuts: l.shortcuts.some((x) => x.id === s.id) ? l.shortcuts.map((x) => (x.id === s.id ? s : x)) : [...l.shortcuts, s] }))} />
      <NavItemDialog open={nv.open} onOpenChange={(v) => setNv((x) => ({ ...x, open: v }))} item={nv.n} onSave={(n) => up((l) => ({ ...l, nav: l.nav.some((x) => x.id === n.id) ? l.nav.map((x) => (x.id === n.id ? n : x)) : [...l.nav, n] }))} />
      <ConfirmDialog
        open={reset}
        onOpenChange={setReset}
        title="Restore the default layout?"
        description="Dashboard sections, quick actions, navigation, shortcuts and welcome texts return to defaults. Your tasks, drafts, documents and assistants are kept."
        confirmLabel="Reset"
        onConfirm={async () => {
          await resetLayout();
          toast.success('Default layout restored');
        }}
      />
    </div>
  );
}
