import dns from 'node:dns/promises';
import net from 'node:net';

export interface AnalyzedPageInfo {
  url: string;
  hostname: string;
  isYouTube: boolean;
  fetched: boolean;
  statusCode?: number;
  warning?: string;
  title: string;
  description: string;
  author?: string;
  lang?: string;
  dir?: string;
  palette: string[];
  fonts: string[];
  techStack: string[];
  sections: string[];
  navItems: string[];
  headings: string[];
  buttons: string[];
  inputs: string[];
  interactiveSignals: string[];
  imageCount: number;
  linkCount: number;
  formCount: number;
  jsonLdSummary: string[];
  cssVarSamples: string[];
  textExcerpt: string;
  rawHtmlSample: string;
}

const MAX_BYTES = 2_000_000;
const FETCH_TIMEOUT_MS = 9000;
const MAX_REDIRECTS = 3;

const CODE_FILE_EXT_RE = /\.(?:js|mjs|cjs|ts|tsx|jsx|css|scss|html|htm|json|py|md|txt|sql|sh|yml|yaml|xml|svg|png|jpg|jpeg|webp|gif|pdf|zip)$/i;

export function extractFirstUrl(text: string): string | null {
  const full = text.match(/https?:\/\/[^\s<>"{}|\\^`[\]]+/i);
  if (full) {
    return full[0].replace(/[),.;:!?؟،]+$/, '');
  }
  // Also recognize bare public domains like github.com, openai.com/blog, ar.wikipedia.org/wiki/...
  const bareMatch = text.match(
    /(?:^|[\s«"(])((?:[a-z0-9-]+\.)+(?:com|org|net|ai|io|dev|edu|gov|co|me|app|news|info|tech|tv|wiki|sa|ae|eg|jo|ma|qa|kw|uk|de|fr)(?:\/[^\s<>"{}|\\^`[\]]*)?)/i
  );
  if (bareMatch?.[1]) {
    const candidate = bareMatch[1].replace(/[),.;:!?؟،]+$/, '');
    if (!CODE_FILE_EXT_RE.test(candidate.split('?')[0])) {
      return `https://${candidate}`;
    }
  }
  return null;
}

export interface WebSearchHit {
  title: string;
  url: string;
  snippet: string;
}

export async function searchDuckDuckGoHtml(query: string, limit = 5): Promise<WebSearchHit[]> {
  const q = query.trim().slice(0, 140);
  if (!q) return [];
  const searchUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`;
  try {
    const res = await fetch(searchUrl, {
      method: 'GET',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml;q=0.9',
        'Accept-Language': 'ar,en;q=0.8',
      },
      signal: AbortSignal.timeout(4800),
    });
    if (!res.ok) return [];
    const html = await readResponseWithLimit(res, 450_000);
    const hits: WebSearchHit[] = [];
    const seen = new Set<string>();

    // Parse result links & snippets from DuckDuckGo HTML results
    const blocks = html.split(/class=["']result\s/i).slice(1);
    for (const block of blocks) {
      if (hits.length >= limit) break;
      const linkMatch = block.match(/class=["']result__a["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
      if (!linkMatch) continue;
      let rawHref = decodeHtmlEntities(linkMatch[1]);
      if (rawHref.startsWith('//')) rawHref = `https:${rawHref}`;
      // Unwrap DuckDuckGo redirect URLs (?uddg=...)
      try {
        const u = new URL(rawHref, 'https://html.duckduckgo.com');
        const uddg = u.searchParams.get('uddg');
        if (uddg) rawHref = uddg;
      } catch {
        continue;
      }
      if (!/^https?:\/\//i.test(rawHref)) continue;
      if (/duckduckgo\.com/i.test(rawHref)) continue;
      if (seen.has(rawHref)) continue;
      seen.add(rawHref);

      const title = stripTags(linkMatch[2]).slice(0, 90);
      const snipMatch = block.match(/class=["']result__snippet["'][^>]*>([\s\S]*?)<\/(?:a|div)>/i);
      const snippet = snipMatch ? stripTags(snipMatch[1]).slice(0, 260) : '';
      if (!title) continue;
      hits.push({ title, url: rawHref, snippet });
    }
    return hits;
  } catch {
    return [];
  }
}

export function isYouTubeUrl(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  return (
    host === 'youtu.be' ||
    host === 'www.youtu.be' ||
    host === 'youtube.com' ||
    host === 'www.youtube.com' ||
    host === 'm.youtube.com'
  );
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateOrBlockedIp(rawIp: string): boolean {
  const ip = rawIp.toLowerCase().split('%')[0];
  if (net.isIPv4(ip)) return isPrivateIpv4(ip);
  if (net.isIPv6(ip)) {
    if (ip === '::1' || ip === '::') return true;
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true;
    if (ip.startsWith('fe80') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) {
      return true;
    }
    if (ip.startsWith('ff')) return true;
    if (ip.startsWith('::ffff:')) {
      const mapped = ip.slice('::ffff:'.length);
      if (net.isIPv4(mapped)) return isPrivateIpv4(mapped);
      return true;
    }
    return false;
  }
  return true;
}

export async function validatePublicHttpUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('الرابط غير صالح. تأكد من أنه يبدأ بـ https://');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('يُسمح فقط بروابط http و https.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    host === '0.0.0.0'
  ) {
    throw new Error('هذا العنوان غير مسموح بتحليله لأسباب أمنية.');
  }

  if (net.isIP(host)) {
    if (isPrivateOrBlockedIp(host)) {
      throw new Error('عناوين الشبكة الداخلية غير مسموح بها.');
    }
    return parsed;
  }

  let records: Array<{ address: string }>;
  try {
    records = await dns.lookup(host, { all: true });
  } catch {
    throw new Error('تعذّر الوصول إلى نطاق الرابط المحدد.');
  }

  if (!records || records.length === 0) {
    throw new Error('لم يُعثر على عنوان لهذا النطاق.');
  }

  for (const rec of records) {
    if (isPrivateOrBlockedIp(rec.address)) {
      throw new Error('هذا الرابط يشير إلى عنوان داخلي غير مسموح به.');
    }
  }

  return parsed;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '));
}

function uniqueLimited(items: string[], limit: number): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of items) {
    const val = raw.trim();
    if (!val) continue;
    const key = val.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(val);
    if (out.length >= limit) break;
  }
  return out;
}

function extractMatches(html: string, regex: RegExp, limit: number, maxLen = 90): string[] {
  const results: string[] = [];
  const seen = new Set<string>();
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null && results.length < limit) {
    const val = stripTags(match[1] || '').slice(0, maxLen);
    if (!val || val.length < 2) continue;
    const key = val.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(val);
  }
  return results;
}

function extractColorPalette(rawHtml: string): string[] {
  const themeColor = rawHtml.match(/<meta[^>]+name=["']theme-color["'][^>]+content=["']([^"']+)["']/i)?.[1];
  const stylesOnly = (rawHtml.match(/<style\b[^>]*>[\s\S]*?<\/style>/gi) || []).join('\n');
  const inlineStyles = (rawHtml.match(/style=["'][^"']*["']/gi) || []).join('\n');
  const cssSource = `${themeColor || ''}\n${stylesOnly}\n${inlineStyles}`;

  const hexMatches = cssSource.match(/#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g) || [];
  const freq = new Map<string, number>();
  for (const hex of hexMatches) {
    const norm = hex.toLowerCase();
    // Skip ultra-common pure black/white duplicates only after counting
    freq.set(norm, (freq.get(norm) || 0) + 1);
  }

  const sorted = Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([color]) => color);

  const prioritized = themeColor && /^#[0-9a-fA-F]{3,6}$/.test(themeColor.trim())
    ? [themeColor.trim().toLowerCase(), ...sorted]
    : sorted;

  return uniqueLimited(prioritized, 8);
}

function extractFonts(rawHtml: string): string[] {
  const found: string[] = [];
  const googleFontMatches = rawHtml.matchAll(/fonts\.googleapis\.com\/css2?\?[^"'<>]*family=([^&"'<>]+)/gi);
  for (const m of googleFontMatches) {
    const decoded = decodeURIComponent(m[1]).split(':')[0].replace(/\+/g, ' ').trim();
    if (decoded) found.push(decoded);
  }
  const ffMatches = rawHtml.matchAll(/font-family\s*:\s*([^;}"']+)/gi);
  for (const m of ffMatches) {
    const first = m[1].split(',')[0].replace(/["']/g, '').trim();
    if (first && !/^(inherit|initial|unset|sans-serif|serif|monospace|system-ui)$/i.test(first)) {
      found.push(first);
    }
  }
  return uniqueLimited(found, 6);
}

function detectTechStack(rawHtml: string): string[] {
  const stack: string[] = [];
  if (/__NEXT_DATA__|\/_next\/static/i.test(rawHtml)) stack.push('Next.js');
  if (/__NUXT__|\/_nuxt\//i.test(rawHtml)) stack.push('Nuxt.js');
  if (/data-reactroot|react-dom|__REACT/i.test(rawHtml)) stack.push('React');
  if (/data-v-[a-f0-9]+|vue\.runtime/i.test(rawHtml)) stack.push('Vue.js');
  if (/ng-version=|angular\.min/i.test(rawHtml)) stack.push('Angular');
  if (/tailwind|cdn\.tailwindcss/i.test(rawHtml)) stack.push('Tailwind CSS');
  if (/bootstrap(?:\.min)?\.css/i.test(rawHtml)) stack.push('Bootstrap');
  if (/wp-content|wp-includes/i.test(rawHtml)) stack.push('WordPress');
  if (/cdn\.shopify\.com|Shopify\.theme/i.test(rawHtml)) stack.push('Shopify');
  if (/webflow\.com|data-wf-site/i.test(rawHtml)) stack.push('Webflow');
  if (/framerusercontent|data-framer/i.test(rawHtml)) stack.push('Framer');
  if (/vite\/client|type=["']module["']/i.test(rawHtml)) stack.push('ES Modules / Vite');
  if (/fonts\.googleapis\.com/i.test(rawHtml)) stack.push('Google Fonts');
  if (/manifest\.json|application\/manifest\+json/i.test(rawHtml)) stack.push('PWA Manifest');
  return uniqueLimited(stack, 8);
}

function detectInteractiveSignals(rawHtml: string): string[] {
  const signals: string[] = [];
  if (/<form\b/i.test(rawHtml)) signals.push('نماذج وإدخال بيانات');
  if (/<input[^>]+type=["']search["']|placeholder=["'][^"']*(?:search|بحث)/i.test(rawHtml)) {
    signals.push('بحث وتصفية');
  }
  if (/localStorage|sessionStorage/i.test(rawHtml)) signals.push('حفظ محلي في المتصفح');
  if (/fetch\s*\(|XMLHttpRequest|axios/i.test(rawHtml)) signals.push('جلب بيانات ديناميكي (API)');
  if (/<canvas\b/i.test(rawHtml)) signals.push('رسومات ومخططات Canvas');
  if (/dialog|modal|aria-haspopup/i.test(rawHtml)) signals.push('نوافذ منبثقة وقوائم تفاعلية');
  if (/cart|basket|checkout|سلة/i.test(rawHtml)) signals.push('نظام سلة / شراء');
  if (/dark-mode|theme-toggle|prefers-color-scheme/i.test(rawHtml)) signals.push('دعم الوضع الليلي');
  if (/login|signin|auth|تسجيل الدخول/i.test(rawHtml)) signals.push('حسابات ومصادقة');
  if (/<video\b|<audio\b/i.test(rawHtml)) signals.push('وسائط صوت/فيديو');
  return uniqueLimited(signals, 8);
}

function extractSections(cleanedHtml: string): string[] {
  const sections: string[] = [];
  const tags = cleanedHtml.matchAll(/<(header|nav|main|section|article|aside|footer)\b([^>]*)>([\s\S]*?)<\/\1>/gi);
  for (const m of tags) {
    const tag = m[1].toLowerCase();
    const attrs = m[2] || '';
    const inner = m[3] || '';
    const idOrAria =
      attrs.match(/\baria-label=["']([^"']+)["']/i)?.[1] ||
      attrs.match(/\bid=["']([^"']+)["']/i)?.[1] ||
      '';
    const heading = inner.match(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i)?.[1];
    const label = decodeHtmlEntities(heading ? stripTags(heading) : idOrAria).slice(0, 65);
    if (label) {
      sections.push(`${tag}: ${label}`);
    } else if (['header', 'nav', 'main', 'footer'].includes(tag)) {
      sections.push(tag);
    }
    if (sections.length >= 12) break;
  }
  return uniqueLimited(sections, 12);
}

function extractJsonLdSummary(rawHtml: string): string[] {
  const out: string[] = [];
  const blocks = rawHtml.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  for (const b of blocks) {
    try {
      const obj = JSON.parse((b[1] || '').trim()) as Record<string, unknown>;
      const type = obj['@type'] ? String(obj['@type']) : '';
      const name = obj.name ? String(obj.name).slice(0, 80) : '';
      const desc = obj.description ? String(obj.description).slice(0, 140) : '';
      if (type || name || desc) {
        out.push([type, name, desc].filter(Boolean).join(' — '));
      }
    } catch {
      // ignore invalid JSON-LD
    }
    if (out.length >= 4) break;
  }
  return out;
}

function extractCssVars(rawHtml: string): string[] {
  const stylesOnly = (rawHtml.match(/<style\b[^>]*>[\s\S]*?<\/style>/gi) || []).join('\n');
  const vars = stylesOnly.match(/--[a-zA-Z0-9_-]{2,40}\s*:\s*[^;}\n]{1,60}/g) || [];
  return uniqueLimited(vars.map((v) => v.trim()), 10);
}

async function readResponseWithLimit(res: Response, maxBytes: number): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      chunks.push(value.slice(0, Math.max(0, maxBytes - (total - value.byteLength))));
      try {
        await reader.cancel();
      } catch {
        // ignore
      }
      break;
    }
    chunks.push(value);
  }

  const merged = new Uint8Array(chunks.reduce((acc, c) => acc + c.byteLength, 0));
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder('utf-8').decode(merged);
}

async function fetchWithSsrfGuard(rawUrl: string): Promise<{ finalUrl: URL; res: Response }> {
  let currentUrl = await validatePublicHttpUrl(rawUrl);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
      const res = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (compatible; AddCatAI-Analyzer/2.0; +https://addcat.local)',
          Accept: 'text/html,application/xhtml+xml,text/plain,application/json;q=0.9',
          'Accept-Language': 'ar,en;q=0.8',
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location || hop === MAX_REDIRECTS) {
          throw new Error('كثرة إعادة التوجيه من الرابط.');
        }
        const nextUrl = new URL(location, currentUrl).toString();
        currentUrl = await validatePublicHttpUrl(nextUrl);
        continue;
      }

      return { finalUrl: currentUrl, res };
    } finally {
      clearTimeout(timeout);
    }
  }

  throw new Error('تعذّر إتمام الاتصال بالرابط.');
}

async function fetchYouTubeOembed(url: URL): Promise<AnalyzedPageInfo | null> {
  const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
    url.toString()
  )}&format=json`;
  try {
    const { res } = await fetchWithSsrfGuard(oembedUrl);
    if (!res.ok) return null;
    const raw = await readResponseWithLimit(res, 100_000);
    const data = JSON.parse(raw) as { title?: string; author_name?: string };
    if (!data?.title) return null;
    return {
      url: url.toString(),
      hostname: url.hostname,
      isYouTube: true,
      fetched: true,
      statusCode: res.status,
      title: String(data.title).slice(0, 140),
      description: `فيديو يوتيوب بعنوان "${data.title}" من قناة "${data.author_name || 'YouTube'}".`,
      author: data.author_name ? String(data.author_name).slice(0, 100) : undefined,
      palette: ['#ff0000', '#0f0f0f', '#272727'],
      fonts: ['Roboto'],
      techStack: ['YouTube oEmbed'],
      sections: ['header: فيديو يوتيوب', 'main: المحتوى والشرح'],
      navItems: [],
      headings: [String(data.title).slice(0, 140)],
      buttons: [],
      inputs: [],
      interactiveSignals: ['وسائط صوت/فيديو'],
      imageCount: 1,
      linkCount: 0,
      formCount: 0,
      jsonLdSummary: [],
      cssVarSamples: [],
      textExcerpt: `المصدر: YouTube\nعنوان الفيديو: ${data.title}\nالقناة: ${data.author_name || 'غير معروف'}`,
      rawHtmlSample: '',
    };
  } catch {
    return null;
  }
}

function emptyPageInfo(url: string, hostname: string, warning: string, isYouTube = false): AnalyzedPageInfo {
  return {
    url,
    hostname,
    isYouTube,
    fetched: false,
    warning,
    title: hostname,
    description: '',
    palette: [],
    fonts: [],
    techStack: [],
    sections: [],
    navItems: [],
    headings: [],
    buttons: [],
    inputs: [],
    interactiveSignals: [],
    imageCount: 0,
    linkCount: 0,
    formCount: 0,
    jsonLdSummary: [],
    cssVarSamples: [],
    textExcerpt: '',
    rawHtmlSample: '',
  };
}

export async function safeFetchPublicPage(rawUrl: string): Promise<AnalyzedPageInfo> {
  let parsed: URL;
  try {
    parsed = await validatePublicHttpUrl(rawUrl);
  } catch (err) {
    const fallbackHost = (() => {
      try {
        return new URL(rawUrl).hostname;
      } catch {
        return 'unknown';
      }
    })();
    return emptyPageInfo(
      rawUrl,
      fallbackHost,
      err instanceof Error ? err.message : 'تعذّر التحقق من الرابط.'
    );
  }

  if (isYouTubeUrl(parsed)) {
    const yt = await fetchYouTubeOembed(parsed);
    if (yt) return yt;
    return emptyPageInfo(
      parsed.toString(),
      parsed.hostname,
      'تعذّر جلب بيانات فيديو يوتيوب مباشرة، سيتم التفكيك والبناء من الرابط ووصفك.',
      true
    );
  }

  try {
    const { finalUrl, res } = await fetchWithSsrfGuard(parsed.toString());
    if (!res.ok) {
      return {
        ...emptyPageInfo(
          finalUrl.toString(),
          finalUrl.hostname,
          `الموقع أعاد الحالة (${res.status}) أو يمنع القراءة الآلية، سيتم التصميم والبناء المتطوّر من النطاق ووصفك.`
        ),
        statusCode: res.status,
      };
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('application/json')) {
      const rawJson = await readResponseWithLimit(res, 150_000);
      return {
        ...emptyPageInfo(finalUrl.toString(), finalUrl.hostname, ''),
        fetched: true,
        statusCode: res.status,
        title: `JSON API — ${finalUrl.hostname}`,
        description: `بيانات JSON حية من ${finalUrl.toString()}`,
        techStack: ['JSON API'],
        textExcerpt: rawJson.replace(/\s+/g, ' ').slice(0, 3500),
      };
    }
    if (
      !contentType.includes('text/html') &&
      !contentType.includes('text/plain') &&
      !contentType.includes('application/xhtml+xml')
    ) {
      return emptyPageInfo(
        finalUrl.toString(),
        finalUrl.hostname,
        'الرابط لا يشير إلى صفحة ويب نصية أو HTML.'
      );
    }

    const rawHtml = await readResponseWithLimit(res, MAX_BYTES);
    const htmlTagMatch = rawHtml.match(/<html\b([^>]*)>/i)?.[1] || '';
    const lang = htmlTagMatch.match(/\blang=["']([^"']+)["']/i)?.[1];
    const dir = htmlTagMatch.match(/\bdir=["']([^"']+)["']/i)?.[1];

    const titleMatch = rawHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const ogTitle = rawHtml.match(
      /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i
    );
    const metaDesc =
      rawHtml.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) ||
      rawHtml.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i);

    const title = decodeHtmlEntities(titleMatch?.[1] || ogTitle?.[1] || finalUrl.hostname).slice(
      0,
      140
    );
    const description = decodeHtmlEntities(metaDesc?.[1] || '').slice(0, 450);

    const palette = extractColorPalette(rawHtml);
    const fonts = extractFonts(rawHtml);
    const techStack = detectTechStack(rawHtml);
    const interactiveSignals = detectInteractiveSignals(rawHtml);
    const jsonLdSummary = extractJsonLdSummary(rawHtml);
    const cssVarSamples = extractCssVars(rawHtml);

    const imageCount = (rawHtml.match(/<img\b/gi) || []).length;
    const linkCount = (rawHtml.match(/<a\b/gi) || []).length;
    const formCount = (rawHtml.match(/<form\b/gi) || []).length;

    const cleaned = rawHtml
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ');

    const sections = extractSections(cleaned);
    const headings = extractMatches(cleaned, /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi, 14, 100);
    const navMatch = cleaned.match(/<nav\b[^>]*>([\s\S]*?)<\/nav>/i);
    const navItems = navMatch
      ? extractMatches(navMatch[1], /<a\b[^>]*>([\s\S]*?)<\/a>/gi, 12, 40)
      : [];
    const buttons = extractMatches(cleaned, /<button\b[^>]*>([\s\S]*?)<\/button>/gi, 12, 40);
    const inputs = uniqueLimited(
      Array.from(cleaned.matchAll(/<input\b[^>]*placeholder=["']([^"']+)["']/gi)).map((m) =>
        decodeHtmlEntities(m[1]).slice(0, 50)
      ),
      10
    );

    const textExcerpt = stripTags(cleaned).slice(0, 6500);
    const rawHtmlSample = rawHtml
      .replace(/<script[\s\S]*?<\/script>/gi, '<!-- script -->')
      .replace(/<svg[\s\S]*?<\/svg>/gi, '<!-- svg -->')
      .slice(0, 4500);

    return {
      url: finalUrl.toString(),
      hostname: finalUrl.hostname,
      isYouTube: false,
      fetched: true,
      statusCode: res.status,
      title,
      description,
      lang,
      dir,
      palette,
      fonts,
      techStack,
      sections,
      navItems,
      headings,
      buttons,
      inputs,
      interactiveSignals,
      imageCount,
      linkCount,
      formCount,
      jsonLdSummary,
      cssVarSamples,
      textExcerpt,
      rawHtmlSample,
    };
  } catch (err) {
    return emptyPageInfo(
      parsed.toString(),
      parsed.hostname,
      err instanceof Error && err.name === 'AbortError'
        ? 'انتهت مهلة قراءة الرابط، سيتم التصميم والبناء المتطوّر من النطاق ووصفك.'
        : 'تعذّر فتح الرابط مباشرة، سيتم التصميم والبناء المتطوّر من النطاق ووصفك.'
    );
  }
}

export function buildSearchLinks(
  query: string
): Array<{ title: string; url: string; source: 'google' | 'youtube' | 'web' }> {
  const q = query.trim().slice(0, 140);
  if (!q) return [];
  return [
    {
      title: `بحث Google عن: ${q}`,
      url: `https://www.google.com/search?q=${encodeURIComponent(q)}`,
      source: 'google',
    },
    {
      title: `بحث YouTube عن: ${q}`,
      url: `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
      source: 'youtube',
    },
    {
      title: `مشاريع وأمثلة GitHub عن: ${q}`,
      url: `https://github.com/search?q=${encodeURIComponent(q)}`,
      source: 'web',
    },
  ];
}

export function formatAnalyzedPageContext(info: AnalyzedPageInfo): string {
  const lines = [
    `الرابط المرجعي: ${info.url}`,
    `المضيف: ${info.hostname}`,
    info.title ? `العنوان: ${info.title}` : '',
    info.author ? `القناة/المؤلف: ${info.author}` : '',
    info.description ? `الوصف: ${info.description}` : '',
    info.lang ? `اللغة الأصلية: ${info.lang}${info.dir ? ` (${info.dir})` : ''}` : '',
    info.techStack.length ? `التقنيات المكتشفة: ${info.techStack.join('، ')}` : '',
    info.palette.length ? `الألوان الفعلية المستخرجة: ${info.palette.join('، ')}` : '',
    info.fonts.length ? `الخطوط المكتشفة: ${info.fonts.join('، ')}` : '',
    info.cssVarSamples.length ? `متغيرات CSS المكتشفة: ${info.cssVarSamples.join(' | ')}` : '',
    info.interactiveSignals.length ? `الوظائف والتفاعلات المرصودة: ${info.interactiveSignals.join('، ')}` : '',
    info.sections.length ? `أقسام الصفحة الفعلية: ${info.sections.join(' | ')}` : '',
    info.navItems.length ? `عناصر القائمة العلوية: ${info.navItems.join(' | ')}` : '',
    info.headings.length ? `العناوين الرئيسية: ${info.headings.join(' | ')}` : '',
    info.buttons.length ? `الأزرار والإجراءات: ${info.buttons.join(' | ')}` : '',
    info.inputs.length ? `حقول الإدخال: ${info.inputs.join(' | ')}` : '',
    `إحصاءات الهيكل: ${info.imageCount} صورة، ${info.linkCount} رابط، ${info.formCount} نموذج`,
    info.jsonLdSummary.length ? `بيانات منظمة (JSON-LD): ${info.jsonLdSummary.join(' | ')}` : '',
    info.textExcerpt ? `محتوى الصفحة الفعلي:\n${info.textExcerpt}` : '',
    info.rawHtmlSample ? `مقتطف هيكل HTML المرجعي:\n${info.rawHtmlSample}` : '',
  ];
  return lines.filter(Boolean).join('\n');
}
