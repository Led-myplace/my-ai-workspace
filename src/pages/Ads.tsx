import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Folder, Wand2 } from 'lucide-react';
import { useAiRequest } from '@/hooks/use-ai';
import { cn } from '@/lib/utils';
import { AiOutput, ErrorBox, PageHeader, Thinking } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/input';

const PLATFORMS = ['Google Ads', 'Meta Ads', 'LinkedIn Ads'] as const;
const ACTIONS = [
  { id: 'campaign_ideas', label: 'Campaign ideas' },
  { id: 'ad_copy', label: 'Full ad copy' },
  { id: 'headlines', label: 'Headlines' },
  { id: 'descriptions', label: 'Descriptions' },
  { id: 'personas', label: 'Audience personas' },
  { id: 'cta', label: 'CTA ideas' },
  { id: 'strategy', label: 'Campaign strategy' },
  { id: 'budget', label: 'Budget plan' },
  { id: 'ab_tests', label: 'A/B test ideas' },
  { id: 'brief', label: 'Creative brief' },
] as const;

export default function Ads() {
  const [platform, setPlatform] = useState<(typeof PLATFORMS)[number]>('Google Ads');
  const [action, setAction] = useState<(typeof ACTIONS)[number]['id']>('ad_copy');
  const [product, setProduct] = useState('');
  const [usp, setUsp] = useState('');
  const [audience, setAudience] = useState('');
  const [goal, setGoal] = useState('Leads');
  const [budget, setBudget] = useState('');
  const [tone, setTone] = useState('Persuasive');
  const ai = useAiRequest<{ output: string; model: string; latencyMs: number; generatedAt: string }>();
  const label = ACTIONS.find((a) => a.id === action)!.label;
  return (
    <div>
      <PageHeader
        title="Advertising Assistant"
        description="Plan campaigns and write ads for Google, Meta and LinkedIn. No ad account connection; no performance numbers are invented."
        icon="Target"
        actions={<Button variant="outline" asChild><Link to="/drafts?kind=ad"><Folder /> Saved ads</Link></Button>}
      />
      <div className="mb-5 flex flex-wrap gap-2">
        {PLATFORMS.map((p) => (
          <button key={p} onClick={() => setPlatform(p)} className={cn('rounded-xl border px-4 py-2 text-sm font-medium transition', platform === p ? 'gradient-bg border-transparent text-white shadow-lg' : 'hover:bg-accent')}>{p}</button>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,420px)_1fr]">
        <div className="space-y-4 rounded-2xl border bg-card/70 p-5">
          <div className="flex flex-wrap gap-1.5">
            {ACTIONS.map((a) => (
              <button key={a.id} onClick={() => setAction(a.id)} className={cn('rounded-full border px-3 py-1 text-xs font-medium', action === a.id ? 'border-primary bg-primary/15 text-primary' : 'hover:bg-accent')}>{a.label}</button>
            ))}
          </div>
          <Field label="Product or service"><Textarea value={product} onChange={(e) => setProduct(e.target.value)} rows={3} maxLength={1500} placeholder="e.g. Monthly SEO retainer for local clinics" /></Field>
          <Field label="Unique selling points"><Textarea value={usp} onChange={(e) => setUsp(e.target.value)} rows={2} maxLength={800} /></Field>
          <Field label="Target audience"><Input value={audience} onChange={(e) => setAudience(e.target.value)} maxLength={800} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Goal">
              <Select value={goal} onChange={(e) => setGoal(e.target.value)}>
                {['Awareness', 'Traffic', 'Leads', 'Sales', 'App installs', 'Engagement'].map((g) => <option key={g}>{g}</option>)}
              </Select>
            </Field>
            <Field label="Tone">
              <Select value={tone} onChange={(e) => setTone(e.target.value)}>
                {['Persuasive', 'Professional', 'Friendly', 'Urgent', 'Premium', 'Playful'].map((g) => <option key={g}>{g}</option>)}
              </Select>
            </Field>
          </div>
          <Field label="Budget (your figure)" hint="Used only for allocation. No CPC/ROAS predictions are made."><Input value={budget} onChange={(e) => setBudget(e.target.value)} maxLength={100} placeholder="e.g. ₹50,000 / month" /></Field>
          <Button className="w-full" onClick={() => ai.run('/ai/tool/ads', { action, platform, product, usp, audience, goal, budget, tone })} loading={ai.loading} disabled={!product.trim()}><Wand2 /> Generate {label}</Button>
        </div>
        <div className="space-y-4">
          {ai.loading && <Thinking label={`Writing ${label.toLowerCase()} for ${platform}…`} />}
          <ErrorBox error={ai.error} onRetry={ai.retry} />
          {ai.data && !ai.loading && <AiOutput output={ai.data.output} meta={ai.data} title={`${platform} · ${label}`} onRegenerate={ai.retry} save={{ kind: 'ad', platform, title: `${platform} ${label}: ${product}`.slice(0, 120), meta: { action } }} filename={`${platform}-${action}`} />}
          {!ai.data && !ai.loading && !ai.error && <div className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">Describe your offer and generate ad assets. Character counts are shown so you can paste them straight into your ad platform.</div>}
        </div>
      </div>
    </div>
  );
}
