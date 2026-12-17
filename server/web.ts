import { fail } from './util';

/** Public web retrieval with SSRF guards. Everything returned here is LIVE RETRIEVED data. */

const MAX_BYTES = 1_500_000;
const UA = 'MyAIWorkspace/1.0 (personal research assistant)';

export function assertPublicUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    fail(400, 'Please enter a valid URL starting with http:// or https://', 'bad_url');
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') fail(400, 'Only http and https URLs are allowed.', 'bad_url');
  if (u.username || u.password) fail(400, 'URLs with credentials are not allowed.', 'bad_url');
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const blocked =
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    /^127\./.test(h) ||
    /^10\./.test(h) ||
    /^192\.168\./.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
    /^169\.254\./.test(h) ||
    /^0\./.test(h) ||
    h === '0.0.0.0' ||
    h === '::1' ||
    /^f[cd][0-9a-f]{2}:/.test(h) ||
    /^fe80:/.test(h) ||
    !h.includes('.') && !h.includes(':');
  if (blocked) fail(400, 'That address is private or local and cannot be retrieved.', 'bad_url');
  return u;
}

export interface PageData {
  url: string;
  finalUrl: string;
  status: number;
  responseMs: number;
  contentType: string;
  bytes: number;
  retrievedAt: string;
  title: string;
  metaDescription: string;
  canonical: string;
  robots: string;
  lang: string;
  ogTitle: string;
  ogDescription: string;
  h1: string[];
  h2: string[];
  h3: string[];
  images: number;
  imagesMissingAlt: number;
  internalLinks: number;
  externalLinks: number;
  sampleInternalLinks: { href: string; text: string }[];
  wordCount: number;
  text: string;
}

export async function fetchPage(rawUrl: string): Promise<PageData> {
  const u = assertPublicUrl(rawUrl);
  const started = Date.now();
  let res: Response;
  try {
    res = await fetch(u.toString(), {
      headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5' },
      redirect: 'follow',
      signal: AbortSignal.timeout(12000),
    });
  } catch (e) {
    const n = (e as Error)?.name;
    fail(502, n === 'TimeoutError' ? `The website ${u.hostname} did not respond in time.` : `Could not connect to ${u.hostname}.`, 'fetch_failed');
  }
  const responseMs = Date.now() - started;
  const finalUrl = res.url || u.toString();
  assertPublicUrl(finalUrl);
  const contentType = res.headers.get('content-type') ?? '';
  if (!res.ok) fail(502, `The website returned HTTP ${res.status}. It may block automated access or require login.`, 'fetch_status');
  if (!/text\/html|xhtml|text\/plain/.test(contentType))
    fail(415, `This URL returned "${contentType || 'unknown'}", not a web page.`, 'fetch_type');

  const buf = await readLimited(res, MAX_BYTES);
  const html = new TextDecoder().decode(buf);
  const data = contentType.includes('text/plain') ? plainPage(html) : await parseHtml(html, finalUrl);
  return {
    url: u.toString(),
    finalUrl,
    status: res.status,
    responseMs,
    contentType,
    bytes: buf.byteLength,
    retrievedAt: new Date().toISOString(),
    ...data,
  };
}

async function readLimited(res: Response, limit: number): Promise<Uint8Array> {
  if (!res.body) return new Uint8Array();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    chunks.push(value);
    if (total >= limit) {
      await reader.cancel();
      break;
    }
  }
  const out = new Uint8Array(Math.min(total, limit));
  let off = 0;
  for (const c of chunks) {
    const take = Math.min(c.byteLength, out.length - off);
    out.set(c.subarray(0, take), off);
    off += take;
    if (off >= out.length) break;
  }
  return out;
}

type Parsed = Omit<PageData, 'url' | 'finalUrl' | 'status' | 'responseMs' | 'contentType' | 'bytes' | 'retrievedAt'>;

function plainPage(text: string): Parsed {
  const t = text.slice(0, 60000);
  return {
    title: '', metaDescription: '', canonical: '', robots: '', lang: '', ogTitle: '', ogDescription: '',
    h1: [], h2: [], h3: [], images: 0, imagesMissingAlt: 0, internalLinks: 0, externalLinks: 0, sampleInternalLinks: [],
    wordCount: t.split(/\s+/).filter(Boolean).length, text: t,
  };
}

async function parseHtml(html: string, pageUrl: string): Promise<Parsed> {
  const host = new URL(pageUrl).hostname.replace(/^www\./, '');
  const out: Parsed = {
    title: '', metaDescription: '', canonical: '', robots: '', lang: '', ogTitle: '', ogDescription: '',
    h1: [], h2: [], h3: [], images: 0, imagesMissingAlt: 0, internalLinks: 0, externalLinks: 0, sampleInternalLinks: [],
    wordCount: 0, text: '',
  };
  const textParts: string[] = [];
  let skipDepth = 0;
  let current: 'title' | 'h1' | 'h2' | 'h3' | 'a' | null = null;
  let buf = '';
  let linkHref = '';

  const rw = new HTMLRewriter()
    .on('html', { element: (el) => { out.lang = el.getAttribute('lang') ?? ''; } })
    .on('script, style, noscript, svg, template', {
      element(el) {
        skipDepth++;
        el.onEndTag(() => { skipDepth--; });
      },
    })
    .on('title', {
      element(el) {
        current = 'title'; buf = '';
        el.onEndTag(() => { out.title = clean(buf); current = null; });
      },
    })
    .on('h1, h2, h3', {
      element(el) {
        const tag = el.tagName.toLowerCase() as 'h1' | 'h2' | 'h3';
        current = tag; buf = '';
        el.onEndTag(() => { const v = clean(buf); if (v) out[tag].push(v.slice(0, 200)); current = null; });
      },
    })
    .on('a[href]', {
      element(el) {
        const href = el.getAttribute('href') ?? '';
        if (/^(mailto:|tel:|javascript:|#)/i.test(href)) return;
        let abs: URL | null = null;
        try { abs = new URL(href, pageUrl); } catch { return; }
        const internal = abs.hostname.replace(/^www\./, '') === host;
        if (internal) out.internalLinks++; else out.externalLinks++;
        if (internal && out.sampleInternalLinks.length < 40) {
          current = 'a'; buf = ''; linkHref = abs.toString();
          el.onEndTag(() => { out.sampleInternalLinks.push({ href: linkHref, text: clean(buf).slice(0, 80) }); current = null; });
        }
      },
    })
    .on('img', {
      element(el) {
        out.images++;
        const alt = el.getAttribute('alt');
        if (alt === null || !alt.trim()) out.imagesMissingAlt++;
      },
    })
    .on('meta', {
      element(el) {
        const name = (el.getAttribute('name') ?? el.getAttribute('property') ?? '').toLowerCase();
        const content = el.getAttribute('content') ?? '';
        if (name === 'description') out.metaDescription = content;
        else if (name === 'robots') out.robots = content;
        else if (name === 'og:title') out.ogTitle = content;
        else if (name === 'og:description') out.ogDescription = content;
      },
    })
    .on('link[rel="canonical"]', { element: (el) => { out.canonical = el.getAttribute('href') ?? ''; } })
    .onDocument({
      text(t) {
        if (skipDepth > 0) return;
        if (current) buf += t.text;
        textParts.push(t.text);
      },
    });

  await rw.transform(new Response(html)).text();
  const text = clean(decodeEntities(textParts.join(' ')));
  out.title = decodeEntities(out.title);
  out.metaDescription = decodeEntities(out.metaDescription);
  out.wordCount = text.split(/\s+/).filter(Boolean).length;
  out.text = text.slice(0, 60000);
  return out;
}

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

function decodeEntities(s: string) {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

// ---------- Free public search sources ----------

export interface SearchHit {
  title: string;
  url: string;
  snippet: string;
  source: 'Wikipedia' | 'DuckDuckGo';
  retrievedAt: string;
}

export async function searchWikipedia(q: string, limit = 5): Promise<SearchHit[]> {
  const url = `https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=${limit}&srsearch=${encodeURIComponent(q)}`;
  const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`Wikipedia HTTP ${res.status}`);
  const data = (await res.json()) as { query?: { search?: { title: string; snippet: string }[] } };
  const at = new Date().toISOString();
  return (data.query?.search ?? []).map((s) => ({
    title: s.title,
    url: `https://en.wikipedia.org/wiki/${encodeURIComponent(s.title.replace(/ /g, '_'))}`,
    snippet: decodeEntities(s.snippet.replace(/<[^>]+>/g, '')),
    source: 'Wikipedia' as const,
    retrievedAt: at,
  }));
}

export async function searchDuckDuckGo(q: string, limit = 6): Promise<SearchHit[]> {
  const res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`, {
    headers: { 'user-agent': UA, accept: 'text/html' },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`DuckDuckGo HTTP ${res.status}`);
  const html = await res.text();
  const at = new Date().toISOString();
  const hits: SearchHit[] = [];
  const re = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:class="result__snippet"[^>]*>([\s\S]*?)<\/a>)?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) && hits.length < limit) {
    let href = decodeEntities(m[1]);
    const uddg = /[?&]uddg=([^&]+)/.exec(href);
    if (uddg) href = decodeURIComponent(uddg[1]);
    if (href.startsWith('//')) href = 'https:' + href;
    if (!/^https?:\/\//.test(href) || /duckduckgo\.com\/y\.js/.test(href)) continue;
    hits.push({
      title: clean(decodeEntities(m[2].replace(/<[^>]+>/g, ''))),
      url: href,
      snippet: clean(decodeEntities((m[3] ?? '').replace(/<[^>]+>/g, ''))),
      source: 'DuckDuckGo',
      retrievedAt: at,
    });
  }
  return hits;
}
