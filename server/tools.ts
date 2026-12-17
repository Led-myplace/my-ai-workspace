import { z } from 'zod';
import type { ChatMessage } from './nvidia';
import { fail } from './util';

/**
 * Predefined AI tools. Each tool turns validated user input into a fixed prompt template.
 * No user input is ever executed as code; it is only placed into prompt text.
 */

export const MODULE_ROUTES: Record<string, { label: string; path: string }> = {
  tasks: { label: 'My Tasks', path: '/tasks' },
  plan_day: { label: 'Plan My Day', path: '/tasks?plan=1' },
  social: { label: 'Social Content Studio', path: '/marketing/social' },
  calendar: { label: 'Content Calendar', path: '/marketing/calendar' },
  seo: { label: 'SEO Assistant', path: '/marketing/seo' },
  ads: { label: 'Advertising Assistant', path: '/marketing/ads' },
  analytics: { label: 'Marketing Analytics', path: '/marketing/analytics' },
  email: { label: 'Email Assistant', path: '/email' },
  documents: { label: 'My Documents', path: '/documents' },
  research: { label: 'Research', path: '/research' },
  memory: { label: 'AI Memory', path: '/memory' },
  prompt_studio: { label: 'Prompt Studio', path: '/prompt-studio' },
};

const NO_FAKE_DATA =
  'Never invent statistics, search volumes, keyword difficulty, rankings, backlinks, traffic numbers, prices, or campaign results. If a number would be needed, say it must be checked in a real tool, or label it clearly as an assumption.';

const s = (max = 8000) => z.string().max(max).default('');

const toolInputs = {
  social: z.object({
    action: z.enum(['post', 'caption', 'hashtags', 'hooks', 'ideas', 'carousel', 'video_script', 'short_video', 'rewrite', 'calendar']),
    platform: z.enum(['Instagram', 'Facebook', 'LinkedIn', 'X', 'YouTube']),
    topic: s(2000),
    audience: s(500),
    tone: s(60),
    goal: s(300),
    sourceText: s(8000),
    variations: z.number().int().min(1).max(5).default(1),
    extra: s(1000),
  }),
  seo: z.object({
    action: z.enum(['keywords', 'intent', 'cluster', 'titles', 'meta', 'outline', 'onpage', 'optimize', 'internal_links', 'competitor', 'gap']),
    keyword: s(300),
    text: s(30000),
    audience: s(300),
    pageData: z.record(z.string(), z.unknown()).optional(),
    competitorData: z.array(z.record(z.string(), z.unknown())).max(3).optional(),
  }),
  ads: z.object({
    action: z.enum(['campaign_ideas', 'ad_copy', 'headlines', 'descriptions', 'personas', 'cta', 'strategy', 'budget', 'ab_tests', 'brief']),
    platform: z.enum(['Google Ads', 'Meta Ads', 'LinkedIn Ads']),
    product: s(1500),
    audience: s(800),
    goal: s(300),
    budget: s(100),
    usp: s(800),
    tone: s(60),
  }),
  email: z.object({
    action: z.enum(['write', 'rewrite', 'grammar', 'summarize', 'subjects', 'reply', 'followup', 'tone']),
    tone: z.enum(['Professional', 'Friendly', 'Formal', 'Persuasive', 'Concise']).default('Professional'),
    text: s(15000),
    purpose: s(1500),
    recipient: s(200),
    senderName: s(100),
  }),
  plan_day: z.object({
    tasks: z.array(z.object({ title: z.string().max(300), priority: z.string().max(20), dueDate: z.string().nullable().optional(), category: z.string().max(60).optional() })).max(80),
    notes: s(3000),
    workHours: s(100),
    date: s(20),
  }),
  calendar_suggest: z.object({
    month: z.string().regex(/^\d{4}-\d{2}$/),
    platforms: z.array(z.string().max(40)).max(5),
    themes: s(1000),
    postsPerWeek: z.number().int().min(1).max(21).default(3),
    campaign: s(100),
  }),
  rewrite: z.object({ text: z.string().min(1).max(15000), instruction: s(500) }),
} as const;

export type ToolName = keyof typeof toolInputs;
export const TOOL_NAMES = Object.keys(toolInputs) as ToolName[];
export const JSON_TOOLS: ToolName[] = ['calendar_suggest'];

const SOCIAL_ACTIONS: Record<string, string> = {
  post: 'Write a complete, ready-to-post social media post',
  caption: 'Write engaging captions',
  hashtags: 'Suggest relevant hashtags grouped as broad, niche and branded. Do not claim hashtag popularity numbers',
  hooks: 'Write 10 scroll-stopping opening hooks',
  ideas: 'Generate 10 distinct content ideas with a one-line angle each',
  carousel: 'Create a carousel outline: slide-by-slide headline and body copy (8-10 slides) plus a final CTA slide',
  video_script: 'Write a video script with timestamps, scene directions, spoken lines and on-screen text',
  short_video: 'Create 5 short-form vertical video concepts (Reels/Shorts) with hook, beats, and CTA',
  rewrite: 'Rewrite the provided content for the platform while preserving its meaning',
  calendar: 'Build a 4-week content calendar table: week, day, content type, topic, hook, CTA',
};

const PLATFORM_RULES: Record<string, string> = {
  Instagram: 'Instagram: visual-first, caption up to ~2,200 chars, line breaks, 3-10 hashtags, emojis welcome.',
  Facebook: 'Facebook: conversational, community oriented, questions to spark comments, few hashtags.',
  LinkedIn: 'LinkedIn: professional insight, strong first line, short paragraphs, 3-5 hashtags, no clickbait.',
  X: 'X: concise, under 280 characters per post unless a thread is requested, punchy.',
  YouTube: 'YouTube: title, description with keywords, chapters suggestion, and tags list.',
};

const SEO_ACTIONS: Record<string, string> = {
  keywords:
    'Brainstorm 25-40 keyword ideas (head, long-tail, question keywords). Present as a table with columns: keyword, type, likely search intent. Do NOT include search volume or difficulty.',
  intent: 'Classify each keyword by search intent (informational, navigational, commercial, transactional) with a short reason. Table format.',
  cluster: 'Group the keywords into topical clusters with a suggested pillar page and supporting pages for each cluster.',
  titles: 'Write 10 SEO title tags (50-60 characters each, show character count) targeting the keyword.',
  meta: 'Write 6 meta descriptions (140-160 characters each, show character count) with a clear benefit and CTA.',
  outline: 'Create a detailed blog post outline: H1, H2/H3 structure, key points per section, FAQ section, and suggested word count range.',
  onpage: 'Give prioritized on-page SEO recommendations based ONLY on the retrieved page data provided. Reference specific retrieved values.',
  optimize: 'Rewrite/optimize the provided content for the target keyword: improve headings, clarity, semantic coverage, and readability. Then list the changes made.',
  internal_links: 'Suggest internal linking opportunities: anchor text, target page (only from the provided link list if available) and where to place it.',
  competitor:
    'Analyze the provided competitor page data: topics covered, content structure, strengths, weaknesses, and how to create something better. Use only provided data for facts.',
  gap: 'Perform a content gap analysis between my content and the competitor data provided: topics/questions they cover that I do not, and recommended additions.',
};

const ADS_ACTIONS: Record<string, string> = {
  campaign_ideas: 'Propose 5 campaign ideas, each with concept, objective, audience, key message and suggested formats.',
  ad_copy: 'Write 3 complete ad variations respecting platform limits (e.g. Google RSA headlines 30 chars, descriptions 90 chars; Meta primary text, headline, description). Show character counts.',
  headlines: 'Write 15 ad headlines within platform character limits, show character counts.',
  descriptions: 'Write 8 ad descriptions within platform limits, show character counts.',
  personas: 'Create 3 detailed audience personas: demographics, goals, pains, objections, channels, and messaging angles. Label them as hypotheses to validate.',
  cta: 'Suggest 15 CTA options grouped by funnel stage.',
  strategy: 'Create a full-funnel campaign strategy: structure, targeting, creatives, bidding approach, measurement plan and timeline.',
  budget:
    'Create a budget allocation plan using ONLY the budget given. Split by funnel stage/campaign with rationale. Do not predict CPC, CPM, conversions or ROAS numbers; instead list what to measure.',
  ab_tests: 'Propose 8 A/B test ideas with hypothesis, variable, success metric and minimum run guidance.',
  brief: 'Write a creative brief: background, objective, audience, insight, key message, mandatories, deliverables, tone.',
};

const EMAIL_ACTIONS: Record<string, string> = {
  write: 'Write a complete email with subject line, greeting, body and sign-off',
  rewrite: 'Rewrite the email to be clearer and more effective, keeping the meaning',
  grammar: 'Fix grammar, spelling and punctuation. Return the corrected email, then a short bullet list of the corrections',
  summarize: 'Summarize the email: key points, requests, deadlines, and suggested next steps',
  subjects: 'Generate 10 subject line options',
  reply: 'Draft a reply to this email',
  followup: 'Write a polite follow-up email',
  tone: 'Rewrite the email in the requested tone',
};

export function buildToolMessages(tool: string, raw: unknown): { messages: ChatMessage[]; json: boolean; label: string } {
  if (!(tool in toolInputs)) fail(400, 'Unknown AI tool.', 'bad_tool');
  const t = tool as ToolName;
  const r = toolInputs[t].safeParse(raw ?? {});
  if (!r.success) fail(400, `Invalid input: ${r.error.issues[0]?.path.join('.')} ${r.error.issues[0]?.message}`, 'validation');
  const i: unknown = r.data;
  const sys = (role: string) => `${role}\n${NO_FAKE_DATA}\nFormat output in clean Markdown with headings, lists or tables as appropriate.`;

  switch (t) {
    case 'social': {
      const x = i as unknown as z.infer<typeof toolInputs.social>;
      if (!x.topic && !x.sourceText) fail(400, 'Please enter a topic or paste content.', 'validation');
      return {
        json: false,
        label: `${x.platform} · ${x.action}`,
        messages: [
          { role: 'system', content: sys('You are an expert social media strategist and copywriter. You create content only; you never claim to publish or schedule posts.') },
          {
            role: 'user',
            content: [
              `Task: ${SOCIAL_ACTIONS[x.action]} for ${x.platform}.`,
              PLATFORM_RULES[x.platform],
              x.variations > 1 ? `Provide ${x.variations} distinct variations, numbered.` : '',
              x.topic && `Topic: ${x.topic}`,
              x.audience && `Target audience: ${x.audience}`,
              x.tone && `Tone: ${x.tone}`,
              x.goal && `Goal: ${x.goal}`,
              x.sourceText && `Source content:\n"""\n${x.sourceText}\n"""`,
              x.extra && `Extra instructions: ${x.extra}`,
            ].filter(Boolean).join('\n'),
          },
        ],
      };
    }
    case 'seo': {
      const x = i as unknown as z.infer<typeof toolInputs.seo>;
      if (!x.keyword && !x.text && !x.pageData) fail(400, 'Enter a keyword, paste text, or analyze a URL first.', 'validation');
      const parts = [`Task: ${SEO_ACTIONS[x.action]}`];
      if (x.keyword) parts.push(`Target keyword / topic: ${x.keyword}`);
      if (x.audience) parts.push(`Audience: ${x.audience}`);
      if (x.pageData) parts.push(`LIVE RETRIEVED page data (factual, from the website):\n${JSON.stringify(trimPage(x.pageData), null, 1)}`);
      if (x.competitorData?.length)
        parts.push(`LIVE RETRIEVED competitor page data:\n${x.competitorData.map((d) => JSON.stringify(trimPage(d), null, 1)).join('\n---\n')}`);
      if (x.text) parts.push(`User-provided text:\n"""\n${x.text.slice(0, 25000)}\n"""`);
      return {
        json: false,
        label: `SEO · ${x.action}`,
        messages: [
          { role: 'system', content: sys('You are a senior SEO strategist. Distinguish clearly between facts from the retrieved data and your own recommendations.') },
          { role: 'user', content: parts.join('\n\n') },
        ],
      };
    }
    case 'ads': {
      const x = i as unknown as z.infer<typeof toolInputs.ads>;
      if (!x.product) fail(400, 'Describe the product or service to advertise.', 'validation');
      return {
        json: false,
        label: `${x.platform} · ${x.action}`,
        messages: [
          { role: 'system', content: sys('You are a performance marketing expert. You never claim access to ad accounts or real performance data.') },
          {
            role: 'user',
            content: [
              `Task: ${ADS_ACTIONS[x.action]}`,
              `Platform: ${x.platform}`,
              `Product/service: ${x.product}`,
              x.usp && `Unique selling points: ${x.usp}`,
              x.audience && `Audience: ${x.audience}`,
              x.goal && `Campaign goal: ${x.goal}`,
              x.budget && `Budget (provided by user): ${x.budget}`,
              x.tone && `Tone: ${x.tone}`,
            ].filter(Boolean).join('\n'),
          },
        ],
      };
    }
    case 'email': {
      const x = i as unknown as z.infer<typeof toolInputs.email>;
      if (!x.text && !x.purpose) fail(400, 'Paste an email or describe what the email should say.', 'validation');
      return {
        json: false,
        label: `Email · ${x.action}`,
        messages: [
          { role: 'system', content: 'You are an expert business writer. Output only the requested email content (and requested notes) in Markdown. Never invent facts like dates or prices not provided; use [placeholders] instead.' },
          {
            role: 'user',
            content: [
              `Task: ${EMAIL_ACTIONS[x.action]}.`,
              `Tone: ${x.tone}.`,
              x.purpose && `Purpose / key points: ${x.purpose}`,
              x.recipient && `Recipient: ${x.recipient}`,
              x.senderName && `Sender name: ${x.senderName}`,
              x.text && `Email text:\n"""\n${x.text}\n"""`,
            ].filter(Boolean).join('\n'),
          },
        ],
      };
    }
    case 'plan_day': {
      const x = i as unknown as z.infer<typeof toolInputs.plan_day>;
      const list = x.tasks.map((tk, n) => `${n + 1}. ${tk.title} [priority: ${tk.priority}${tk.dueDate ? `, due ${tk.dueDate}` : ''}${tk.category ? `, ${tk.category}` : ''}]`).join('\n');
      return {
        json: false,
        label: 'Daily plan',
        messages: [
          { role: 'system', content: 'You are a productivity coach. Build realistic, time-blocked daily plans using only the tasks provided plus sensible breaks. Use Markdown.' },
          {
            role: 'user',
            content: `Plan my day${x.date ? ` for ${x.date}` : ''}.${x.workHours ? ` Working hours: ${x.workHours}.` : ''}\n\nMy open tasks:\n${list || '(no tasks yet)'}\n\n${x.notes ? `Notes / constraints: ${x.notes}\n\n` : ''}Give: 1) Top 3 priorities, 2) a time-blocked schedule table, 3) what to defer, 4) one focus tip.`,
          },
        ],
      };
    }
    case 'calendar_suggest': {
      const x = i as unknown as z.infer<typeof toolInputs.calendar_suggest>;
      return {
        json: true,
        label: 'Calendar suggestions',
        messages: [
          {
            role: 'user',
            content: `Suggest a content plan for ${x.month} with about ${x.postsPerWeek} posts per week across: ${x.platforms.join(', ') || 'Instagram, LinkedIn'}.${x.themes ? ` Themes/focus: ${x.themes}.` : ''}${x.campaign ? ` Campaign: ${x.campaign}.` : ''}\nReturn JSON: {"items":[{"date":"YYYY-MM-DD","title":"...","platform":"...","category":"...","notes":"short brief incl. hook and CTA"}]}. Dates must be inside ${x.month}.`,
          },
        ],
      };
    }
    case 'rewrite': {
      const x = i as unknown as z.infer<typeof toolInputs.rewrite>;
      return {
        json: false,
        label: 'Rewrite',
        messages: [
          { role: 'system', content: 'You rewrite text as instructed. Output only the rewritten text.' },
          { role: 'user', content: `${x.instruction || 'Rewrite this to be clearer and more engaging.'}\n\n"""\n${x.text}\n"""` },
        ],
      };
    }
  }
  fail(400, 'Unknown AI tool.', 'bad_tool');
}

function trimPage(d: Record<string, unknown>) {
  const copy: Record<string, unknown> = { ...d };
  if (typeof copy.text === 'string') copy.text = (copy.text as string).slice(0, 6000);
  if (Array.isArray(copy.sampleInternalLinks)) copy.sampleInternalLinks = (copy.sampleInternalLinks as unknown[]).slice(0, 25);
  return copy;
}

/** Build messages for a user-created custom module. Instructions are treated purely as prompt text. */
export function buildCustomModuleMessages(
  mod: { name: string; instructions: string; output_format: string; fields: { key: string; label: string; required?: boolean }[] },
  inputs: Record<string, unknown>,
): ChatMessage[] {
  const fmt: Record<string, string> = {
    markdown: 'Format the answer in clean Markdown.',
    bullets: 'Format the answer as concise bullet points.',
    table: 'Format the answer primarily as a Markdown table.',
    json: 'Return ONLY valid JSON.',
    plain: 'Return plain text without Markdown.',
  };
  const lines: string[] = [];
  for (const f of mod.fields) {
    const v = inputs[f.key];
    const str = typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, 10000) : '';
    if (f.required && !str.trim()) fail(400, `"${f.label}" is required.`, 'validation');
    if (str.trim()) lines.push(`${f.label}: ${str}`);
  }
  const free = typeof inputs._prompt === 'string' ? inputs._prompt.slice(0, 10000) : '';
  if (free.trim()) lines.push(`Request: ${free}`);
  if (!lines.length) fail(400, 'Please fill in at least one field.', 'validation');
  return [
    {
      role: 'system',
      content: `You are "${mod.name}", a custom assistant inside MY AI WORKSPACE.\nOwner's instructions for you:\n"""\n${mod.instructions}\n"""\n${NO_FAKE_DATA}\n${fmt[mod.output_format] ?? fmt.markdown}`,
    },
    { role: 'user', content: lines.join('\n\n') },
  ];
}
