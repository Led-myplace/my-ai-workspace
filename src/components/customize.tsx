import { useEffect, useState } from 'react';
import { DndContext, KeyboardSensor, PointerSensor, TouchSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, rectSortingStrategy, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical } from 'lucide-react';
import { SECTION_CATALOG, type QuickAction, type Section, type SectionType, type Shortcut, type NavItem } from '@/lib/layout';
import { Icon } from '@/lib/icons';
import { cn, uid } from '@/lib/utils';
import { ColorPicker, IconPicker } from './common';
import { Button } from './ui/button';
import { Dialog, DialogContent } from './ui/dialog';
import { Field, Input, Select, Textarea } from './ui/input';

export const APP_PAGES: { label: string; path: string }[] = [
  { label: 'Dashboard', path: '/' },
  { label: 'AI Assistant', path: '/assistant' },
  { label: 'My Tasks', path: '/tasks' },
  { label: 'Plan My Day', path: '/tasks?plan=1' },
  { label: 'Email Assistant', path: '/email' },
  { label: 'My Documents', path: '/documents' },
  { label: 'AI Memory', path: '/memory' },
  { label: 'Research', path: '/research' },
  { label: 'Content Studio', path: '/marketing/social' },
  { label: 'Content Calendar', path: '/marketing/calendar' },
  { label: 'SEO Assistant', path: '/marketing/seo' },
  { label: 'Ads Assistant', path: '/marketing/ads' },
  { label: 'Marketing Analytics', path: '/marketing/analytics' },
  { label: 'My AI Assistants', path: '/modules' },
  { label: 'Prompt Studio', path: '/prompt-studio' },
  { label: 'Saved Drafts', path: '/drafts' },
  { label: 'Customize', path: '/customize' },
  { label: 'Settings', path: '/settings' },
];

/** Drag-and-drop sortable wrapper usable for grids and lists. Works with mouse, touch and keyboard. */
export function SortableList<T extends { id: string }>({
  items, onReorder, render, grid, disabled, itemClassName,
}: {
  itemClassName?: (item: T) => string;
  items: T[];
  onReorder: (items: T[]) => void;
  render: (item: T, handle: React.ReactNode) => React.ReactNode;
  grid?: boolean;
  disabled?: boolean;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const from = items.findIndex((i) => i.id === e.active.id);
    const to = items.findIndex((i) => i.id === e.over!.id);
    onReorder(arrayMove(items, from, to));
  };
  if (disabled) return <>{items.map((it) => <div key={it.id} className={itemClassName?.(it)}>{render(it, null)}</div>)}</>;
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={items.map((i) => i.id)} strategy={grid ? rectSortingStrategy : verticalListSortingStrategy}>
        {items.map((it) => <SortableItem key={it.id} id={it.id} className={itemClassName?.(it)}>{(handle) => render(it, handle)}</SortableItem>)}
      </SortableContext>
    </DndContext>
  );
}

function SortableItem({ id, children, className }: { id: string; className?: string; children: (handle: React.ReactNode) => React.ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const handle = (
    <button type="button" className="cursor-grab touch-none rounded p-1 text-muted-foreground hover:bg-accent active:cursor-grabbing" aria-label="Drag to reorder" {...attributes} {...listeners}>
      <GripVertical className="h-4 w-4" />
    </button>
  );
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cn('h-full', className, isDragging && 'relative z-10 opacity-80')}>
      {children(handle)}
    </div>
  );
}

export function SectionDialog({ open, onOpenChange, section, onSave }: { open: boolean; onOpenChange: (v: boolean) => void; section: Section | null; onSave: (s: Section) => void }) {
  const [s, setS] = useState<Section | null>(section);
  useEffect(() => setS(section), [section, open]);
  if (!s) return null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Edit section" description="Rename, describe, restyle or resize this dashboard section." wide>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Section title"><Input value={s.title} onChange={(e) => setS({ ...s, title: e.target.value })} maxLength={80} /></Field>
          <Field label="Width">
            <Select value={s.size} onChange={(e) => setS({ ...s, size: e.target.value as Section['size'] })}>
              <option value="full">Full width</option>
              <option value="half">Half width (side by side)</option>
            </Select>
          </Field>
          <Field label="Description" className="sm:col-span-2"><Input value={s.description} onChange={(e) => setS({ ...s, description: e.target.value })} maxLength={200} /></Field>
          {s.type === 'notes' && (
            <Field label="Note text" className="sm:col-span-2"><Textarea value={s.text ?? ''} onChange={(e) => setS({ ...s, text: e.target.value })} rows={5} maxLength={5000} /></Field>
          )}
          <Field label="Icon" className="sm:col-span-2"><IconPicker value={s.icon} onChange={(icon) => setS({ ...s, icon })} /></Field>
          <Field label="Accent color" className="sm:col-span-2"><ColorPicker value={s.color} onChange={(color) => setS({ ...s, color })} /></Field>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={() => { onSave({ ...s, title: s.title.trim() || 'Untitled section' }); onOpenChange(false); }}>Apply</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function AddSectionDialog({ open, onOpenChange, onAdd }: { open: boolean; onOpenChange: (v: boolean) => void; onAdd: (s: Section) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Add a section" description="Pick what the new dashboard section should show. You can rename and restyle it afterwards." wide>
        <div className="grid gap-3 sm:grid-cols-2">
          {SECTION_CATALOG.map((c) => (
            <button
              key={c.type}
              className="flex items-start gap-3 rounded-xl border p-3 text-left transition hover:border-primary/60 hover:bg-accent"
              onClick={() => {
                onAdd(newSection(c.type));
                onOpenChange(false);
              }}
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Icon name={c.icon} className="h-4 w-4" /></div>
              <div>
                <div className="text-sm font-medium">{c.title}</div>
                <div className="text-xs text-muted-foreground">{c.description}</div>
              </div>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function newSection(type: SectionType): Section {
  const c = SECTION_CATALOG.find((x) => x.type === type)!;
  return { id: `sec_${uid()}`, type, title: c.title, description: c.description, icon: c.icon, color: '#3b82f6', hidden: false, size: 'half', text: type === 'notes' ? '' : undefined };
}

export function QuickActionDialog({ open, onOpenChange, action, onSave }: { open: boolean; onOpenChange: (v: boolean) => void; action: QuickAction | null; onSave: (a: QuickAction) => void }) {
  const blank: QuickAction = { id: `qa_${uid()}`, label: '', description: '', icon: 'Zap', color: '#3b82f6', path: '/assistant', prompt: '' };
  const [a, setA] = useState<QuickAction>(action ?? blank);
  useEffect(() => setA(action ?? { ...blank, id: `qa_${uid()}` }), [action, open]); // eslint-disable-line react-hooks/exhaustive-deps
  const isCustomPath = !APP_PAGES.some((p) => p.path === a.path);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={action ? 'Edit quick action' : 'Add quick action'} description="Quick actions are the big buttons on your dashboard." wide>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Button label"><Input value={a.label} onChange={(e) => setA({ ...a, label: e.target.value })} maxLength={40} placeholder="e.g. Weekly Report" /></Field>
          <Field label="Short description"><Input value={a.description} onChange={(e) => setA({ ...a, description: e.target.value })} maxLength={80} /></Field>
          <Field label="Opens" hint="Choose a module, or pick “AI Assistant” with a starter prompt below.">
            <Select value={isCustomPath ? '__custom' : a.path} onChange={(e) => setA({ ...a, path: e.target.value === '__custom' ? '/modules' : e.target.value })}>
              {APP_PAGES.map((p) => <option key={p.path} value={p.path}>{p.label}</option>)}
              <option value="__custom">Custom AI assistant / other page…</option>
            </Select>
          </Field>
          {isCustomPath ? (
            <Field label="Custom path" hint="e.g. /modules/mod_123 for one of your AI assistants"><Input value={a.path} onChange={(e) => setA({ ...a, path: e.target.value })} /></Field>
          ) : (
            <Field label="Starter prompt (optional, for AI Assistant)"><Input value={a.prompt ?? ''} onChange={(e) => setA({ ...a, prompt: e.target.value })} maxLength={500} /></Field>
          )}
          <Field label="Icon" className="sm:col-span-2"><IconPicker value={a.icon} onChange={(icon) => setA({ ...a, icon })} /></Field>
          <Field label="Color" className="sm:col-span-2"><ColorPicker value={a.color} onChange={(color) => setA({ ...a, color })} /></Field>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!a.label.trim() || !a.path.startsWith('/')} onClick={() => { onSave({ ...a, label: a.label.trim() }); onOpenChange(false); }}>Apply</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function ShortcutDialog({ open, onOpenChange, shortcut, onSave }: { open: boolean; onOpenChange: (v: boolean) => void; shortcut: Shortcut | null; onSave: (s: Shortcut) => void }) {
  const blank = (): Shortcut => ({ id: `sc_${uid()}`, label: '', url: '', icon: 'Link2', color: '#06b6d4' });
  const [s, setS] = useState<Shortcut>(shortcut ?? blank());
  useEffect(() => setS(shortcut ?? blank()), [shortcut, open]);
  const valid = s.label.trim() && (/^https:\/\/[^\s]+\.[^\s]+/.test(s.url) || s.url.startsWith('/'));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={shortcut ? 'Edit shortcut' : 'Add shortcut'} description="Link to any page in your workspace (starts with /) or a website (https://).">
        <Field label="Label"><Input value={s.label} onChange={(e) => setS({ ...s, label: e.target.value })} maxLength={40} /></Field>
        <Field label="Link"><Input value={s.url} onChange={(e) => setS({ ...s, url: e.target.value.trim() })} placeholder="https://… or /marketing/seo" /></Field>
        <Field label="Icon"><IconPicker value={s.icon} onChange={(icon) => setS({ ...s, icon })} /></Field>
        <Field label="Color"><ColorPicker value={s.color} onChange={(color) => setS({ ...s, color })} /></Field>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!valid} onClick={() => { onSave(s); onOpenChange(false); }}>Apply</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function NavItemDialog({ open, onOpenChange, item, onSave }: { open: boolean; onOpenChange: (v: boolean) => void; item: NavItem | null; onSave: (n: NavItem) => void }) {
  const blank = (): NavItem => ({ id: `nav_c_${uid()}`, label: '', icon: 'Star', path: '/', hidden: false, group: 'Shortcuts' });
  const [n, setN] = useState<NavItem>(item ?? blank());
  useEffect(() => setN(item ?? blank()), [item, open]);
  const builtIn = Boolean(item && !item.id.startsWith('nav_c_'));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={item ? 'Edit navigation item' : 'Add navigation item'}>
        <Field label="Label"><Input value={n.label} onChange={(e) => setN({ ...n, label: e.target.value })} maxLength={40} /></Field>
        <Field label="Group heading" hint="Items with the same group appear together in the sidebar."><Input value={n.group} onChange={(e) => setN({ ...n, group: e.target.value })} maxLength={30} /></Field>
        {!builtIn && (
          <Field label="Link" hint="A workspace page (/…) or a website (https://…)"><Input value={n.path} onChange={(e) => setN({ ...n, path: e.target.value.trim() })} /></Field>
        )}
        <Field label="Icon"><IconPicker value={n.icon} onChange={(icon) => setN({ ...n, icon })} /></Field>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!n.label.trim() || !(n.path.startsWith('/') || /^https:\/\//.test(n.path))} onClick={() => { onSave({ ...n, group: n.group.trim() || 'Shortcuts' }); onOpenChange(false); }}>Apply</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
