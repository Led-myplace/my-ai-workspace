import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarPlus, Folder, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/api';
import { useAiRequest } from '@/hooks/use-ai';
import { cn, todayISO } from '@/lib/utils';
import { AiOutput, ErrorBox, PageHeader, Thinking, VoiceButton } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/input';

export const PLATFORMS = ['Instagram', 'Facebook', 'LinkedIn', 'X', 'YouTube'] as const;
const PLATFORM_COLORS: Record<string, string> = { Instagram: '#e1306c', Facebook: '#1877f2', LinkedIn: '#0a66c2', X: '#64748b', YouTube: '#ff0000' };

const ACTIONS = [
  { id: 'post', label: 'Social post' },
  { id: 'caption', label: 'Captions' },
  { id: 'hashtags', label: 'Hashtags' },
  { id: 'hooks', label: 'Hooks' },
  { id: 'ideas', label: 'Content ideas' },
  { id: 'carousel', label: 'Carousel outline' },
  { id: 'video_script', label: 'Video script' },
  { id: 'short_video', label: 'Short-form concepts' },
  { id: 'rewrite', label: 'Rewrite content' },
  { id: 'calendar', label: '4-week calendar' },
] as const;

export default function Social() {
  const [platform, setPlatform] = useState<(typeof PLATFORMS)[number]>('Instagram');
  const [action, setAction] = useState<(typeof ACTIONS)[number]['id']>('post');
  const [topic, setTopic] = useState('');
  const [audience, setAudience] = useState('');
  const [tone, setTone] = useState('Engaging');
  const [goal, setGoal] = useState('');
  const [sourceText, setSourceText] = useState('');
  const [variations, setVariations] = useState(1);
  const [extra, setExtra] = useState('');
  const [calOpen, setCalOpen] = useState(false);
  const ai = useAiRequest<{ output: string; model: string; latencyMs: number; generatedAt: string }>();
  const label = ACTIONS.find((a) => a.id === action)!.label;

  const run = () => ai.run('/ai/tool/social', { action, platform, topic, audience, tone, goal, sourceText, variations, extra });

  return (
    <div>
      <PageHeader
        title="Social Media Content Studio"
        description="Create platform-ready content. Nothing is posted automatically: copy, download or save to your calendar."
        icon="Megaphone"
        actions={<Button variant="outline" asChild><Link to="/drafts?kind=social"><Folder /> Saved drafts</Link></Button>}
      />
      <div className="mb-5 flex flex-wrap gap-2">
        {PLATFORMS.map((p) => (
          <button
            key={p}
            onClick={() => setPlatform(p)}
            className={cn('flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-medium transition', platform === p ? 'text-white shadow-lg' : 'hover:bg-accent')}
            style={platform === p ? { background: PLATFORM_COLORS[p], borderColor: PLATFORM_COLORS[p] } : undefined}
          >
            {p}
          </button>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,420px)_1fr]">
        <div className="space-y-4 rounded-2xl border bg-card/70 p-5">
          <Field label="What do you want to create?">
            <div className="flex flex-wrap gap-1.5">
              {ACTIONS.map((a) => (
                <button key={a.id} onClick={() => setAction(a.id)} className={cn('rounded-full border px-3 py-1 text-xs font-medium transition', action === a.id ? 'border-primary bg-primary/15 text-primary' : 'hover:bg-accent')}>{a.label}</button>
              ))}
            </div>
          </Field>
          <Field label={action === 'rewrite' ? 'Topic (optional)' : 'Topic or product'}>
            <div className="relative">
              <Textarea value={topic} onChange={(e) => setTopic(e.target.value)} rows={3} maxLength={2000} placeholder="e.g. Launch of our free SEO audit for local businesses" />
              <VoiceButton className="absolute bottom-1 right-1" onText={(t) => setTopic((v) => (v ? v + ' ' : '') + t)} />
            </div>
          </Field>
          {action === 'rewrite' && (
            <Field label="Content to rewrite"><Textarea value={sourceText} onChange={(e) => setSourceText(e.target.value)} rows={5} maxLength={8000} /></Field>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Audience"><Input value={audience} onChange={(e) => setAudience(e.target.value)} maxLength={500} placeholder="e.g. Startup founders" /></Field>
            <Field label="Tone">
              <Select value={tone} onChange={(e) => setTone(e.target.value)}>
                {['Engaging', 'Professional', 'Friendly', 'Witty', 'Inspirational', 'Educational', 'Bold', 'Casual'].map((t) => <option key={t}>{t}</option>)}
              </Select>
            </Field>
            <Field label="Goal"><Input value={goal} onChange={(e) => setGoal(e.target.value)} maxLength={300} placeholder="e.g. Drive sign-ups" /></Field>
            <Field label="Variations">
              <Select value={variations} onChange={(e) => setVariations(Number(e.target.value))}>
                {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
              </Select>
            </Field>
          </div>
          <Field label="Extra instructions (optional)"><Input value={extra} onChange={(e) => setExtra(e.target.value)} maxLength={1000} placeholder="e.g. Mention our 20% launch discount" /></Field>
          <Button className="w-full" onClick={run} loading={ai.loading} disabled={!topic.trim() && !sourceText.trim()}><Wand2 /> Generate {label}</Button>
        </div>
        <div className="space-y-4">
          {ai.loading && <Thinking label={`Creating ${label.toLowerCase()} for ${platform}…`} />}
          <ErrorBox error={ai.error} onRetry={ai.retry} />
          {ai.data && !ai.loading && (
            <AiOutput output={ai.data.output} meta={ai.data} title={`${platform} · ${label}`} onRegenerate={ai.retry} save={{ kind: 'social', platform, title: `${platform} ${label}: ${topic || sourceText}`.slice(0, 120), meta: { action } }} filename={`${platform}-${action}`}>
              <div className="mt-4 border-t pt-3">
                <Button size="sm" variant="outline" onClick={() => setCalOpen(true)}><CalendarPlus /> Add to content calendar</Button>
              </div>
            </AiOutput>
          )}
          {!ai.data && !ai.loading && !ai.error && (
            <div className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">Pick a platform and content type, describe your topic, and generate. Results can be copied, downloaded, saved as drafts or scheduled on your calendar (for planning only).</div>
          )}
        </div>
      </div>
      {ai.data && <AddToCalendar open={calOpen} onOpenChange={setCalOpen} platform={platform} title={`${label}: ${topic}`.slice(0, 120)} content={ai.data.output} />}
    </div>
  );
}

function AddToCalendar({ open, onOpenChange, platform, title, content }: { open: boolean; onOpenChange: (v: boolean) => void; platform: string; title: string; content: string }) {
  const [date, setDate] = useState(todayISO(new Date(Date.now() + 86400000)));
  const [t, setT] = useState(title);
  const [campaign, setCampaign] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const d = await api<{ item: { id: string } }>('/data/drafts', { json: { kind: 'social', platform, title: t || 'Social post', content } });
      await api('/data/calendar', { json: { title: t || 'Social post', date, platform, campaign, status: 'draft', notes: content.slice(0, 9000), draftId: d.item.id } });
      toast.success('Added to content calendar');
      onOpenChange(false);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Add to content calendar" description="This plans the post in your calendar. It does not publish to social media.">
        <Field label="Title"><Input value={t} onChange={(e) => setT(e.target.value)} maxLength={200} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Publishing date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Campaign (optional)"><Input value={campaign} onChange={(e) => setCampaign(e.target.value)} maxLength={100} /></Field>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={save} loading={busy} disabled={!date}>Add</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
