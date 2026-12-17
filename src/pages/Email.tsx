import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Folder, Wand2 } from 'lucide-react';
import { useAiRequest } from '@/hooks/use-ai';
import { cn } from '@/lib/utils';
import { AiOutput, ErrorBox, PageHeader, Thinking, VoiceButton } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Field, Input, Textarea } from '@/components/ui/input';

const ACTIONS = [
  { id: 'write', label: 'Write email', needsText: false, hint: 'Describe what the email should say.' },
  { id: 'reply', label: 'Draft reply', needsText: true, hint: 'Paste the email you received.' },
  { id: 'followup', label: 'Follow-up', needsText: false, hint: 'Paste the earlier email or describe the context.' },
  { id: 'rewrite', label: 'Rewrite', needsText: true, hint: 'Paste your draft.' },
  { id: 'grammar', label: 'Fix grammar', needsText: true, hint: 'Paste your draft.' },
  { id: 'tone', label: 'Change tone', needsText: true, hint: 'Paste your draft, choose a tone.' },
  { id: 'subjects', label: 'Subject lines', needsText: false, hint: 'Paste the email or describe it.' },
  { id: 'summarize', label: 'Summarize', needsText: true, hint: 'Paste a long email or thread.' },
] as const;
const TONES = ['Professional', 'Friendly', 'Formal', 'Persuasive', 'Concise'] as const;

export default function Email() {
  const [action, setAction] = useState<(typeof ACTIONS)[number]['id']>('write');
  const [tone, setTone] = useState<(typeof TONES)[number]>('Professional');
  const [purpose, setPurpose] = useState('');
  const [recipient, setRecipient] = useState('');
  const [senderName, setSenderName] = useState('');
  const [text, setText] = useState('');
  const ai = useAiRequest<{ output: string; model: string; latencyMs: number; generatedAt: string; label: string }>();
  const def = ACTIONS.find((a) => a.id === action)!;

  const run = () => ai.run('/ai/tool/email', { action, tone, purpose, recipient, senderName, text });

  return (
    <div>
      <PageHeader title="Email Assistant" description="Write, reply, rewrite and polish emails. No email account connection needed: copy or download the result." icon="Mail" actions={<Button variant="outline" asChild><Link to="/drafts?kind=email"><Folder /> Saved emails</Link></Button>} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,420px)_1fr]">
        <div className="space-y-4 rounded-2xl border bg-card/70 p-5">
          <div className="flex flex-wrap gap-1.5">
            {ACTIONS.map((a) => (
              <button key={a.id} onClick={() => setAction(a.id)} className={cn('rounded-full border px-3 py-1 text-xs font-medium transition', action === a.id ? 'border-primary bg-primary/15 text-primary' : 'hover:bg-accent')}>
                {a.label}
              </button>
            ))}
          </div>
          <Field label="Writing style">
            <div className="flex flex-wrap gap-1.5">
              {TONES.map((t) => (
                <button key={t} onClick={() => setTone(t)} className={cn('rounded-lg border px-3 py-1.5 text-xs', tone === t ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-accent')}>{t}</button>
              ))}
            </div>
          </Field>
          {(action === 'write' || action === 'followup' || action === 'reply' || action === 'subjects') && (
            <Field label={action === 'reply' ? 'Key points for your reply' : 'What should the email say?'}>
              <div className="relative">
                <Textarea value={purpose} onChange={(e) => setPurpose(e.target.value)} rows={4} maxLength={1500} placeholder="e.g. Invite the client to a strategy call next week, mention the new SEO package" />
                <VoiceButton className="absolute bottom-1 right-1" onText={(t) => setPurpose((v) => (v ? v + ' ' : '') + t)} />
              </div>
            </Field>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Recipient (optional)"><Input value={recipient} onChange={(e) => setRecipient(e.target.value)} maxLength={200} placeholder="e.g. Priya, Marketing Head" /></Field>
            <Field label="Your name (optional)"><Input value={senderName} onChange={(e) => setSenderName(e.target.value)} maxLength={100} /></Field>
          </div>
          <Field label={def.needsText ? 'Email text (required)' : 'Existing email text (optional)'} hint={def.hint}>
            <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} maxLength={15000} />
          </Field>
          <Button className="w-full" onClick={run} loading={ai.loading} disabled={def.needsText ? !text.trim() : !text.trim() && !purpose.trim()}>
            <Wand2 /> {def.label}
          </Button>
        </div>
        <div className="space-y-4">
          {ai.loading && <Thinking label="Writing your email…" />}
          <ErrorBox error={ai.error} onRetry={ai.retry} />
          {ai.data && !ai.loading && (
            <AiOutput output={ai.data.output} meta={ai.data} title={`${def.label} · ${tone}`} onRegenerate={ai.retry} save={{ kind: 'email', title: (purpose || text).slice(0, 80) || def.label, meta: { action, tone } }} filename="email-draft" />
          )}
          {!ai.data && !ai.loading && !ai.error && (
            <div className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">Your AI-written email appears here. You can copy it, download it, regenerate it or save it as a draft.</div>
          )}
        </div>
      </div>
    </div>
  );
}
