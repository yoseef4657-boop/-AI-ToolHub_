import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import {
  buildSearchLinks,
  extractFirstUrl,
  formatAnalyzedPageContext,
  safeFetchPublicPage,
  searchDuckDuckGoHtml,
} from './server/urlAnalyzer.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MODEL_NAME = 'gemini-3.5-flash-lite';

const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
]);

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('MISSING_GEMINI_API_KEY');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

let cachedAudioAi: GoogleGenAI | null = null;
function getAudioAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('MISSING_GEMINI_API_KEY');
  }
  if (!cachedAudioAi) {
    // Audio transcription and TTS require v1beta (SDK 3.0+ defaults to v1).
    cachedAudioAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAudioAi;
}

function formatApiError(err: unknown): { status: number; message: string } {
  if (err instanceof z.ZodError) {
    return {
      status: 400,
      message: 'البيانات المرسلة غير صالحة. يرجى التحقق من المدخلات والمحاولة مرة أخرى.',
    };
  }
  const msg = err instanceof Error ? err.message : String(err);
  console.error('[AI-TOOLHUB API ERROR]', {
    name: err instanceof Error ? err.name : 'UnknownError',
    message: msg.replace(/(AIza[0-9A-Za-z_-]{20,})/g, '[REDACTED]')
  });
  if (msg.includes('MISSING_GEMINI_API_KEY')) {
    return {
      status: 503,
      message: 'مفتاح Gemini API غير مهيأ على الخادم. يرجى ضبطه من Settings > Secrets.',
    };
  }
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
    return {
      status: 403,
      message: 'تعذّر التحقق من مفتاح Gemini API. يرجى التحقق من المفتاح في Settings > Secrets.',
    };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return {
      status: 429,
      message: 'تم تجاوز حد الطلبات مؤقتاً. يرجى الانتظار قليلاً ثم إعادة المحاولة.',
    };
  }
  if (msg.includes('NOT_FOUND') || msg.includes('404')) {
    return {
      status: 404,
      message: 'النموذج المطلوب غير متاح حالياً.',
    };
  }
  return {
    status: 500,
    message: 'حدث خطأ أثناء معالجة الطلب عبر الذكاء الاصطناعي. يرجى المحاولة مرة أخرى.',
  };
}

function extractJson(raw: string | undefined): unknown {
  if (!raw) return null;
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    // Strip only outer ```json ... ``` wrapper using greedy match so inner ```js ... ``` blocks stay intact
    const outerFenced = trimmed.match(/^```(?:json)?\s*([\s\S]*)\s*```$/i);
    if (outerFenced) {
      try {
        return JSON.parse(outerFenced[1].trim());
      } catch {
        // Fall through to outermost brace extraction
      }
    }
    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
    }
    return JSON.parse(trimmed);
  }
}

const attachmentSchema = z.object({
  mimeType: z.string().min(3).max(100),
  data: z.string().min(10).max(14_000_000),
});

const runToolSchema = z.object({
  toolName: z.string().min(1).max(200),
  systemPrompt: z.string().min(1).max(4000),
  userInput: z.string().max(100_000).default(''),
  dataSummary: z.string().max(50_000).optional(),
  outputFormat: z.enum(['markdown', 'json', 'code']).optional().default('markdown'),
  attachment: attachmentSchema.optional(),
});

const scanFileSchema = z.object({
  fileName: z.string().min(1).max(300),
  mimeType: z.string().min(3).max(100),
  data: z.string().min(10).max(14_000_000),
});

const fileMetaSchema = z.object({
  id: z.string().min(1).max(120),
  name: z.string().min(1).max(400),
  relativePath: z.string().min(1).max(1000),
  size: z.number().nonnegative(),
  type: z.string().max(150),
  lastModified: z.number().nonnegative(),
});

const organizePlanSchema = z.object({
  files: z.array(fileMetaSchema).min(1).max(250),
  strategy: z
    .enum(['by_type', 'by_project_and_type', 'by_date', 'smart_arabic'])
    .optional()
    .default('smart_arabic'),
  customNote: z.string().max(1000).optional(),
});

const buildAppSchema = z.object({
  mode: z.enum(['browser', 'website', 'app']).default('app'),
  prompt: z.string().min(3).max(8000),
  existingHtml: z.string().max(150_000).optional(),
  refinement: z.string().max(4000).optional(),
  action: z
    .enum(['build', 'clone', 'rebuild', 'fix', 'add_feature'])
    .optional()
    .default('build'),
  rebuildStyle: z.string().max(120).optional(),
  sourceCode: z.string().max(150_000).optional(),
});

const appStudioAnalyzeSchema = z.object({
  task: z.enum(['deconstruct', 'audit', 'features']),
  code: z.string().min(10).max(150_000),
  prompt: z.string().max(2000).optional(),
});

const buildFromUrlSchema = z.object({
  url: z.string().url().max(2000).optional(),
  prompt: z.string().max(4000).optional().default(''),
  mode: z.enum(['browser', 'website', 'app']).optional().default('app'),
});

const chatMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1).max(20_000),
  kind: z.enum(['text', 'image', 'app']).optional(),
});

const chatRequestSchema = z.object({
  messages: z.array(chatMessageSchema).min(1).max(40),
  mode: z.enum(['auto', 'text', 'image', 'search', 'app']).optional().default('auto'),
  aspectRatio: z.enum(['1:1', '16:9', '9:16', '4:3', '3:4']).optional().default('1:1'),
  attachment: z
    .object({
      data: z.string().min(1).max(15_000_000),
      mimeType: z.string().min(3).max(100),
    })
    .optional(),
});

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '20mb' }));

// Health endpoint
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

// 1. Universal streaming endpoint for all 250 AI tools
app.post('/api/ai/run-tool', async (req: Request, res: Response) => {
  try {
    const body = runToolSchema.parse(req.body);
    if (!body.userInput.trim() && !body.dataSummary && !body.attachment) {
      res.status(400).json({ error: 'يرجى إدخال نص أو إرفاق ملف أو بيانات لتشغيل الأداة.' });
      return;
    }

    if (body.attachment && !ALLOWED_IMAGE_MIMES.has(body.attachment.mimeType.toLowerCase())) {
      res.status(400).json({ error: 'نوع الملف المرفق غير مدعوم للتحليل البصري. استخدم JPG أو PNG أو WebP أو PDF.' });
      return;
    }

    const ai = getAiClient();

    const textParts: string[] = [];
    if (body.userInput.trim()) {
      textParts.push(body.userInput.trim());
    }
    if (body.dataSummary) {
      textParts.push(`ملخص البيانات المرفقة:\n${body.dataSummary}`);
    }
    if (!textParts.length && body.attachment) {
      textParts.push(`قم بتحليل وتنفيذ مهمة الأداة "${body.toolName}" على الملف المرفق بدقة وتنظيم واضح.`);
    }

    const formatRule =
      body.outputFormat === 'json'
        ? 'أعد الناتج بصيغة JSON صالحة ومنظمة مع شرح مختصر عند الحاجة.'
        : body.outputFormat === 'code'
        ? 'اكتب الشفرة البرمجية كاملة ونظيفة ومنسقة داخل كتل كود واضحة مع شرح موجز لطريقة التشغيل.'
        : 'نسّق الإجابة باللغة العربية الواضحة باستخدام عناوين فرعية، قوائم نقطية، وجداول Markdown عند ملاءمتها، وبأسلوب عملي مباشر دون حشو.';

    const systemInstruction = `${body.systemPrompt}\n\nقواعد الإخراج:\n- ${formatRule}\n- حافظ على الدقة المهنية العالية والتزم بسياق الأداة "${body.toolName}".\n- عند وجود أرقام أو جداول، اعرضها بوضوح وتحقق من صحة الحسابات.`;

    const inputContent = body.attachment
      ? [
          {
            type: body.attachment.mimeType.toLowerCase() === 'application/pdf' ? ('document' as const) : ('image' as const),
            mime_type: body.attachment.mimeType.toLowerCase() === 'image/jpg' ? 'image/jpeg' : body.attachment.mimeType.toLowerCase(),
            data: body.attachment.data,
          },
          {
            type: 'text' as const,
            text: textParts.join('\n\n'),
          },
        ]
      : textParts.join('\n\n');

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const stream = await ai.interactions.create({
      model: MODEL_NAME,
      input: inputContent,
      system_instruction: systemInstruction,
      stream: true,
      store: false,
    });

    for await (const event of stream) {
      if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
        res.write(`data: ${JSON.stringify({ delta: event.delta.text })}\n\n`);
      }
    }

    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    res.end();
  } catch (err) {
    const formatted = formatApiError(err);
    if (res.headersSent) {
      res.write(`data: ${JSON.stringify({ error: formatted.message })}\n\n`);
      res.end();
    } else {
      res.status(formatted.status).json({ error: formatted.message });
    }
  }
});

// 2. Multimodal Camera / Photo File Scanner & Classifier
app.post('/api/ai/scan-file', async (req: Request, res: Response) => {
  try {
    const body = scanFileSchema.parse(req.body);
    const normalizedMime =
      body.mimeType.toLowerCase() === 'image/jpg' ? 'image/jpeg' : body.mimeType.toLowerCase();

    if (!ALLOWED_IMAGE_MIMES.has(normalizedMime)) {
      res.status(400).json({ error: 'صيغة الملف غير مدعومة. استخدم صور JPG/PNG/WebP أو PDF.' });
      return;
    }

    const ai = getAiClient();
    const isPdf = normalizedMime === 'application/pdf';

    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      input: [
        {
          type: isPdf ? 'document' : 'image',
          mime_type: normalizedMime,
          data: body.data,
        },
        {
          type: 'text',
          text: `حلّل هذه الصورة أو المستند المسمى "${body.fileName}" بدقة.\nاستخرج نوع المستند، اقترح اسماً منظماً ونظيفاً للملف (مع الحفاظ على الامتداد المناسب وبدون رموز غير مسموحة)، اقترح مجلداً مناسباً لترتيبه، اكتب ملخصاً مفيداً، واستخرج أهم النص الظاهر والحقول الرئيسية (مثل التاريخ، المبلغ، الجهة، رقم المرجع إن وُجدت).`,
        },
      ],
      system_instruction:
        'أنت نظام خبير في الفحص الضوئي (OCR) وتصنيف وأرشفة المستندات والملفات العربية والإنجليزية. أجب بدقة بناءً على ما تراه فعلياً في الصورة دون اختلاق بيانات.',
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            docType: { type: 'string', description: 'نوع المستند بالعربية مثل: فاتورة، عقد، إيصال، هوية، ملاحظات، تقرير، دراسة، صورة عامة' },
            suggestedName: { type: 'string', description: 'اسم ملف نظيف ومنظم بدون مسافات زائدة أو رموز خطرة، مثال: 2026-12_فاتورة_كهرباء.jpg' },
            targetFolder: { type: 'string', description: 'مسار المجلد المقترح، مثال: المستندات/الفواتير/2026' },
            summary: { type: 'string', description: 'ملخص موجز وواضح لمحتوى الملف بالعربية' },
            extractedText: { type: 'string', description: 'أهم النصوص المستخرجة من الملف' },
            dateDetected: { type: 'string', description: 'التاريخ المكتشف إن وجد وإلا فارغ' },
            amountDetected: { type: 'string', description: 'المبلغ أو القيمة المالية إن وجدت وإلا فارغ' },
            entities: {
              type: 'array',
              items: { type: 'string' },
              description: 'أسماء جهات أو أشخاص أو مواضيع رئيسية',
            },
            tags: {
              type: 'array',
              items: { type: 'string' },
              description: '3 إلى 5 وسوم تصنيف قصيرة',
            },
          },
          required: [
            'docType',
            'suggestedName',
            'targetFolder',
            'summary',
            'extractedText',
            'dateDetected',
            'amountDetected',
            'entities',
            'tags',
          ],
        },
      },
      store: false,
    });

    const parsed = extractJson(interaction.output_text);
    if (!parsed || typeof parsed !== 'object') {
      res.status(502).json({ error: 'تعذّر قراءة نتيجة التصنيف. يرجى إعادة المحاولة بصورة أوضح.' });
      return;
    }

    res.json({ result: parsed });
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// 3. Safe Non-Destructive Device File Organization Planner
app.post('/api/ai/organize-plan', async (req: Request, res: Response) => {
  try {
    const body = organizePlanSchema.parse(req.body);

    const strategyLabels: Record<string, string> = {
      by_type: 'حسب نوع الملف (صور، مستندات، فيديو، صوت، برمجة، مضغوط، جداول، إلخ)',
      by_project_and_type: 'حسب المشروع والسياق ثم نوع الملف',
      by_date: 'حسب السنة والشهر ثم نوع الملف',
      smart_arabic: 'تصنيف عربي ذكي متوازن يجمع بين النوع والسياق والتاريخ ويحافظ على بنية نظيفة سهلة التصفح',
    };

    const fileListText = body.files
      .map((f) => {
        const d = new Date(f.lastModified).toISOString().slice(0, 10);
        const kb = (f.size / 1024).toFixed(1);
        return `- id: "${f.id}" | path: "${f.relativePath}" | name: "${f.name}" | type: "${f.type || 'unknown'}" | sizeKB: ${kb} | modified: ${d}`;
      })
      .join('\n');

    const ai = getAiClient();

    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      input: `استراتيجية الترتيب المطلوبة: ${strategyLabels[body.strategy]}\n${
        body.customNote ? `ملاحظات إضافية من المستخدم: ${body.customNote}\n` : ''
      }\nقائمة الملفات المطلوب تنظيمها (لا تحذف أي ملف إطلاقاً، هذا تخطيط آمن بالنسخ والترتيب فقط):\n${fileListText}`,
      system_instruction:
        'أنت مهندس تنظيم ملفات رقمية حريص وآمن. مهمتك تصميم خطة ترتيب واضحة وغير تدميرية (Non-destructive). ممنوع اقتراح حذف أي ملف. حافظ دائماً على الامتداد الأصلي للملف في suggestedName ولا تستخدم رموز مسارات خطرة مثل .. أو / أو \\ داخل suggestedName. اذكر كل file id وارد في القائمة بالضبط مرة واحدة في operations. إذا بدت ملفات مكررة أو متشابهة جداً، صنّفها review_duplicate وضع لها مجلد مراجعة آمن دون حذفها.',
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            summary: { type: 'string', description: 'ملخص عربي قصير لخطة الترتيب' },
            warnings: {
              type: 'array',
              items: { type: 'string' },
              description: 'تنبيهات أمان أو ملاحظات حول ملفات حساسة أو مكررة محتملة',
            },
            operations: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  suggestedFolder: { type: 'string', description: 'مسار مجلد نظيف بالعربية أو الإنجليزية بدون شرطة مائلة في البداية أو ..' },
                  suggestedName: { type: 'string', description: 'اسم الملف المقترح مع نفس الامتداد الأصلي' },
                  category: { type: 'string' },
                  reason: { type: 'string' },
                  action: {
                    type: 'string',
                    enum: ['organize', 'rename', 'review_duplicate', 'keep'],
                  },
                },
                required: ['id', 'suggestedFolder', 'suggestedName', 'category', 'reason', 'action'],
              },
            },
          },
          required: ['summary', 'warnings', 'operations'],
        },
      },
      store: false,
    });

    const parsed = extractJson(interaction.output_text) as {
      summary: string;
      warnings: string[];
      operations: Array<{
        id: string;
        suggestedFolder: string;
        suggestedName: string;
        category: string;
        reason: string;
        action: 'organize' | 'rename' | 'review_duplicate' | 'keep';
      }>;
    } | null;

    if (!parsed || !Array.isArray(parsed.operations)) {
      res.status(502).json({ error: 'تعذّر إنشاء خطة الترتيب. يرجى المحاولة مرة أخرى.' });
      return;
    }

    // Sanitize all suggested paths/names on the server to prevent any path traversal or unsafe names
    const safeOps = parsed.operations.map((op) => {
      const cleanFolder = op.suggestedFolder
        .split(/[\\/]+/)
        .map((seg) => seg.replace(/[<>:"|?*\x00-\x1f]/g, '').replace(/\.\./g, '').trim())
        .filter(Boolean)
        .join('/');
      const cleanName = op.suggestedName
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
        .replace(/\.\./g, '')
        .trim();
      return {
        ...op,
        suggestedFolder: cleanFolder || 'ملفات_عامة',
        suggestedName: cleanName || 'ملف',
      };
    });

    res.json({
      result: {
        summary: parsed.summary,
        warnings: parsed.warnings || [],
        operations: safeOps,
      },
    });
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

function sanitizeGeneratedHtml(rawHtml: string): string {
  let html = rawHtml.trim();
  const fenced = html.match(/```(?:html)?\s*([\s\S]*?)```/i);
  if (fenced) {
    html = fenced[1].trim();
  }
  // Remove risky redirect/base hijacking tags if ever emitted
  html = html.replace(/<meta[^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*>/gi, '');
  html = html.replace(/<base\b[^>]*>/gi, '');
  // Neutralize dangerous URL schemes inside HTML attributes
  html = html.replace(
    /(\b(?:href|src|action|formaction)\s*=\s*["'])\s*(?:(?:javascript|vbscript)\s*:|data\s*:\s*text\/html)[^"']*(["'])/gi,
    '$1#$2'
  );
  // Ensure target="_blank" anchors always include safe rel attributes
  html = html.replace(/<a\b([^>]*target\s*=\s*["']_blank["'][^>]*)>/gi, (match, attrs: string) => {
    if (/\brel\s*=/i.test(attrs)) return match;
    return `<a${attrs} rel="noopener noreferrer">`;
  });
  return html;
}

function ensureQualityHtml(rawHtml: string): string {
  let html = sanitizeGeneratedHtml(rawHtml);
  if (!html) return html;

  // Balance unclosed style or script tags if truncated
  const styleOpens = (html.match(/<style\b[^>]*>/gi) || []).length;
  const styleCloses = (html.match(/<\/style>/gi) || []).length;
  if (styleOpens > styleCloses) {
    html += '\n</style>'.repeat(styleOpens - styleCloses);
  }
  const scriptOpens = (html.match(/<script\b[^>]*>/gi) || []).length;
  const scriptCloses = (html.match(/<\/script>/gi) || []).length;
  if (scriptOpens > scriptCloses) {
    html += '\n</script>'.repeat(scriptOpens - scriptCloses);
  }

  if (!/<!doctype\s+html/i.test(html)) {
    html = `<!DOCTYPE html>\n${html}`;
  }
  if (!/<html\b/i.test(html)) {
    html = html.replace(/<!doctype\s+html>/i, '<!DOCTYPE html>\n<html lang="ar" dir="rtl">');
  } else {
    html = html.replace(/<html\b([^>]*)>/i, (m, attrs: string) => {
      let next = attrs;
      if (!/\blang\s*=/i.test(next)) next += ' lang="ar"';
      if (!/\bdir\s*=/i.test(next)) next += ' dir="rtl"';
      return `<html${next}>`;
    });
  }
  if (!/<meta[^>]+name=["']viewport["']/i.test(html)) {
    if (/<head\b[^>]*>/i.test(html)) {
      html = html.replace(
        /<head\b[^>]*>/i,
        (m) => `${m}\n<meta name="viewport" content="width=device-width, initial-scale=1.0" />`
      );
    }
  }
  if (!/<\/body>/i.test(html) && /<body\b/i.test(html)) {
    html += '\n</body>';
  }
  if (!/<\/html>/i.test(html)) {
    html += '\n</html>';
  }
  return html;
}

function computeBuildStats(html: string): {
  htmlLines: number;
  cssLines: number;
  jsLines: number;
  interactiveCount: number;
  hasDarkMode: boolean;
  hasLocalStorage: boolean;
} {
  const styleMatches = Array.from(html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)).map(
    (m) => m[1] || ''
  );
  const scriptMatches = Array.from(
    html.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)
  ).map((m) => m[1] || '');
  const cssText = styleMatches.join('\n').trim();
  const jsText = scriptMatches.join('\n').trim();
  const strippedHtml = html
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .trim();

  const countMatches = (re: RegExp) => (html.match(re) || []).length;
  const interactiveCount =
    countMatches(/<button\b/gi) +
    countMatches(/<input\b/gi) +
    countMatches(/<select\b/gi) +
    countMatches(/<textarea\b/gi) +
    countMatches(/<form\b/gi);

  return {
    htmlLines: strippedHtml ? strippedHtml.split('\n').length : 0,
    cssLines: cssText ? cssText.split('\n').length : 0,
    jsLines: jsText ? jsText.split('\n').length : 0,
    interactiveCount,
    hasDarkMode: /prefers-color-scheme|data-theme|dark-mode|theme-toggle|toggleTheme/i.test(html),
    hasLocalStorage: /localStorage/i.test(html),
  };
}

function parseStreamedAppOutput(raw: string, fallbackPrompt: string): {
  title: string;
  summary: string;
  html: string;
} {
  const cleaned = raw.trim();
  const markerIdx = cleaned.indexOf('===HTML===');

  let headerPart = '';
  let htmlPart = cleaned;

  if (markerIdx !== -1) {
    headerPart = cleaned.slice(0, markerIdx).trim();
    htmlPart = cleaned.slice(markerIdx + '===HTML==='.length).trim();
  } else {
    const doctypeIdx = cleaned.search(/<!doctype\s+html/i);
    const htmlTagIdx = cleaned.search(/<html\b/i);
    const startIdx = doctypeIdx !== -1 ? doctypeIdx : htmlTagIdx;
    if (startIdx > 0) {
      headerPart = cleaned.slice(0, startIdx).trim();
      htmlPart = cleaned.slice(startIdx).trim();
    }
  }

  const titleMatch = headerPart.match(/^TITLE:\s*(.+)$/im);
  const summaryMatch = headerPart.match(/^SUMMARY:\s*(.+)$/im);

  const fallbackTitle = fallbackPrompt.trim().slice(0, 40) || 'مشروع جديد';
  const title = (titleMatch?.[1] || fallbackTitle).trim().slice(0, 80);
  const summary = (summaryMatch?.[1] || 'تم إنشاء المشروع بنجاح حسب الوصف المطلوب.').trim().slice(0, 240);

  return {
    title,
    summary,
    html: ensureQualityHtml(htmlPart),
  };
}

// 4. Web, Mini-Browser & Interactive App Builder (Fast SSE Streaming)
app.post('/api/ai/build-app', async (req: Request, res: Response) => {
  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
    }
  });

  try {
    const body = buildAppSchema.parse(req.body);

    const modeGuidance: Record<string, string> = {
      browser:
        'أنشئ متصفح ويب عربي ذكي (RTL) في ملف HTML واحد: شريط عنوان وبحث يفتح الروابط بأمان في تبويب جديد، تبويبات ديناميكية، إشارات مرجعية وسجل محفوظ في localStorage، ومبدّل وضع ليلي/نهاري.',
      website:
        'أنشئ موقع ويب عربي عصري ومتجاوب (RTL) في ملف HTML واحد: تباين ألوان واضح، خط عربي من Google Fonts (IBM Plex Sans Arabic)، أقسام مرتبة، وتفاعلات JavaScript حقيقية (تصفية، نوافذ داخلية، تحقق نماذج).',
      app:
        'أنشئ تطبيق ويب تفاعلي عربي (RTL) في ملف HTML واحد: واجهة نظيفة، حفظ تلقائي في localStorage، بحث وتصفية، إضافة/تعديل/حذف، وتصدير CSV/JSON عند الحاجة.',
    };

    const actionGuidance: Record<string, string> = {
      build: 'أنشئ المشروع المطلوب أو عدّله بدقة وسرعة مع الحفاظ على التفاعلات والنظافة البرمجية.',
      clone:
        'أنشئ نسخة عربية أصلية ونظيفة (RTL) تحاكي وظائف وهيكل وتجربة التطبيق المرجعي أو المخطط بدقة عالية، بدون نسخ نصوص غير ضرورية أو روابط خارجية مكسورة.',
      rebuild:
        'أعد بناء التطبيق من الصفر بكود حديث ونظيف ومنظّم ومستقر، مع الحفاظ على كل الوظائف الأساسية وتطبيق الأسلوب التصميمي المطلوب بدقة.',
      fix:
        'افحص الكود الحالي وأصلح جميع الأخطاء البرمجية ومشاكل الأمان (XSS/JSON.parse/localStorage/الروابط) ومشاكل التجاوب وتجربة المستخدم دون حذف أي ميزة تعمل بشكل سليم.',
      add_feature:
        'أضف الميزة الجديدة المطلوبة بدمج سلس ومتناسق داخل الكود الحالي، مع الحفاظ على التصميم والبيانات المحفوظة وكل الوظائف السابقة.',
    };

    const action = body.action || 'build';
    let userMessage = '';

    if (action === 'clone') {
      userMessage = [
        `المهمة: استنساخ وبناء نسخة عربية عملية (RTL) متكاملة من التطبيق التالي.`,
        `الوصف أو المخطط المرجعي:\n${body.prompt}`,
        body.sourceCode ? `الكود المرجعي لتحليله واستنساخ وظائفه وهيكلته:\n${body.sourceCode}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');
    } else if (action === 'rebuild') {
      const baseCode = body.existingHtml || body.sourceCode || '';
      userMessage = [
        `المهمة: إعادة بناء التطبيق من الصفر بجودة أعلى وهيكل أنظف.`,
        body.rebuildStyle ? `الأسلوب المستهدف: ${body.rebuildStyle}` : '',
        `متطلبات إعادة البناء:\n${body.prompt}`,
        baseCode ? `التطبيق الحالي المراد إعادة بنائه:\n${baseCode}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');
    } else if (action === 'fix') {
      const baseCode = body.existingHtml || body.sourceCode || '';
      userMessage = [
        `المهمة: إصلاح الأخطاء البرمجية والأمنية ومشاكل الواجهة في الكود التالي.`,
        `الملاحظات والأخطاء المطلوب إصلاحها:\n${body.prompt}`,
        baseCode ? `الكود الحالي:\n${baseCode}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');
    } else if (action === 'add_feature') {
      const baseCode = body.existingHtml || body.sourceCode || '';
      userMessage = [
        `المهمة: إضافة الميزة الجديدة التالية داخل التطبيق الحالي دون تعطيل الميزات الموجودة.`,
        `الميزة المطلوبة:\n${body.refinement || body.prompt}`,
        baseCode ? `الكود الحالي:\n${baseCode}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');
    } else if (body.existingHtml && body.refinement) {
      userMessage = `الطلب الأصلي: ${body.prompt}\nالتعديل المطلوب (نفّذه بدقة وسرعة): ${body.refinement}\n\nالكود الحالي:\n${body.existingHtml}`;
    } else {
      userMessage = `أنشئ المشروع التالي مطابقاً للوصف بكل ميزاته المطلوبة وبكود نظيف وسريع:\n${body.prompt}`;
    }

    const ai = getAiClient();

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write(`data: ${JSON.stringify({ stage: 'thinking', action })}\n\n`);

    const stream = await ai.interactions.create({
      model: MODEL_NAME,
      input: userMessage,
      system_instruction: `${modeGuidance[body.mode]}
${actionGuidance[action] || actionGuidance.build}

أنت مهندس واجهات أمامية ومعماري منتجات ويب بمستوى إنتاجي عالمي. ممنوع منعاً باتاً إنتاج صفحات فارغة أو هيكلية أو مجرد عنوان وفقرة (<main><h1>...</h1></main>).
يجب أن يكون التطبيق الناتج منتجاً حقيقياً كاملاً جاهزاً للاستخدام الفوري من اللحظة الأولى:

صيغة الإخراج الإلزامية (بدقة وبدون أي مقدمات أو شرح خارجها أو علامات Markdown):
TITLE: اسم قصير للمشروع
SUMMARY: وصف عربي مختصر في سطر واحد
===HTML===
<!DOCTYPE html>
...كود HTML كامل ومستقل...

معايير الجودة الهندسية الإلزامية:
- نظام تصميم كامل عبر متغيرات CSS (:root) مع تباين واضح وخط عربي جميل (IBM Plex Sans Arabic عبر Google Fonts مع خط احتياطي نظيف).
- دعم تبديل الوضع الليلي والنهاري ([data-theme="light"|"dark"]) وحفظ التفضيل في localStorage.
- بيانات عربية ابتدائية واقعية وغنية تملأ التطبيق عند أول فتح (ليبدو حيّاً ومفيداً فوراً، وليس فارغاً).
- أقسام متكاملة ومتجاوبة تماماً مع الهاتف والحاسوب (CSS Grid/Flexbox، بدون تمرير أفقي مزعج).
- تفاعلات JavaScript حقيقية تعمل بالكامل: كل زر وتبويب ونموذج وبحث وتصفية وفرز ونافذة داخلية (modal) وإشعارات toast داخل الصفحة.
- حفظ تلقائي في localStorage (داخل try/catch)، وتصدير CSV/JSON عند ملاءمة التطبيق، واختصارات لوحة مفاتيح عملية (مثل Escape لإغلاق النوافذ، و"/" للتركيز على البحث إن وجد).
- استخدم أيقونات SVG مضمّنة نظيفة وتجنب الروابط الخارجية المكسورة للصور.
- ابدأ الكود بـ <!DOCTYPE html> مع <html lang="ar" dir="rtl"> وضمّن <style> و<script> داخله.
- الأمان الصارم: امنع XSS (استخدم textContent/createElement أو دالة تهريب آمنة، وتجنب eval/new Function وdocument.write)، تحقّق من الروابط (http/https فقط)، أضف rel="noopener noreferrer" للروابط الخارجية، ضع localStorage/JSON.parse داخل try/catch، ولا تستخدم alert/confirm/prompt أو أي مفاتيح API.`,
      stream: true,
      store: false,
    });

    let fullText = '';
    let lastEmit = 0;
    let sentTitle = '';
    let sentHtmlLength = 0;

    for await (const event of stream) {
      if (clientClosed) break;
      if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
        fullText += event.delta.text;
        const now = Date.now();
        if (now - lastEmit >= 75) {
          lastEmit = now;
          const markerIdx = fullText.indexOf('===HTML===');
          let htmlSoFar = '';
          if (markerIdx !== -1) {
            if (!sentTitle) {
              const tm = fullText.slice(0, markerIdx).match(/^TITLE:\s*(.+)$/im);
              if (tm?.[1]) sentTitle = tm[1].trim().slice(0, 80);
            }
            htmlSoFar = fullText
              .slice(markerIdx + '===HTML==='.length)
              .replace(/^\s*```(?:html)?\s*/i, '')
              .replace(/^\s+/, '');
          } else {
            const fallbackStart = fullText.search(/<!doctype\s+html|<html\b/i);
            if (fallbackStart !== -1) {
              htmlSoFar = fullText.slice(fallbackStart);
            }
          }

          const codeDelta =
            htmlSoFar.length > sentHtmlLength ? htmlSoFar.slice(sentHtmlLength) : '';
          if (codeDelta) sentHtmlLength = htmlSoFar.length;

          const lines = htmlSoFar ? htmlSoFar.split('\n').length : 0;
          res.write(
            `data: ${JSON.stringify({
              progress: true,
              lines,
              title: sentTitle || undefined,
              codeDelta: codeDelta || undefined,
            })}\n\n`
          );
        }
      }
    }

    if (clientClosed) {
      res.end();
      return;
    }

    const result = parseStreamedAppOutput(fullText, body.prompt);
    if (!result.html || !/<html|<!doctype/i.test(result.html)) {
      res.write(
        `data: ${JSON.stringify({ error: 'تعذّر توليد الكود البرمجي. يرجى توضيح الوصف وإعادة المحاولة.' })}\n\n`
      );
      res.end();
      return;
    }

    const buildStats = computeBuildStats(result.html);
    res.write(`data: ${JSON.stringify({ done: true, result, buildStats })}\n\n`);
    res.end();
  } catch (err) {
    const formatted = formatApiError(err);
    if (res.headersSent) {
      res.write(`data: ${JSON.stringify({ error: formatted.message })}\n\n`);
      res.end();
    } else {
      res.status(formatted.status).json({ error: formatted.message });
    }
  }
});

// 4b. App Studio Analysis Endpoint (Deconstruct / Audit / Features)
app.post('/api/ai/app-studio/analyze', async (req: Request, res: Response) => {
  try {
    const body = appStudioAnalyzeSchema.parse(req.body);
    const ai = getAiClient();

    let systemInstruction = '';
    let userInput = '';

    if (body.task === 'deconstruct') {
      systemInstruction = `أنت مهندس برمجيات خبير في تفكيك وتحليل تطبيقات الويب.
حلّل الكود المرفق بدقة وأعد النتيجة ككائن JSON صالح فقط بدون أي نص خارج JSON أو علامات Markdown وفق الهيكل التالي:
{
  "appName": "اسم التطبيق المستنتج",
  "overview": "ملخص واضح لوظيفة التطبيق وفكرته الأساسية",
  "howItWorks": ["خطوة تشرح كيف يعمل التطبيق فعلياً"],
  "components": ["مكوّن أو قسم رئيسي ودوره"],
  "userFlows": ["مسار استخدام رئيسي خطوة بخطوة"],
  "dataAndState": ["كيف يتعامل التطبيق مع البيانات والحالة والتخزين"],
  "uiPatterns": ["أنماط الواجهة والتصميم والتجاوب المستخدمة"],
  "upgrades": ["تحسين ملموس يجعل نسختنا أقوى من التطبيق الأصلي"],
  "cloneBlueprint": "مخطط عملي مركز ومفصّل بالعربية لإعادة بناء نسخة نظيفة ومتكاملة وأفضل من هذا التطبيق بكل ميزاته"
}`;
      userInput = `${body.prompt ? `ملاحظة المستخدم: ${body.prompt}\n\n` : ''}الكود المراد تفكيكه وتحليله:\n${body.code}`;
    } else if (body.task === 'audit') {
      systemInstruction = `أنت مدقق جودة وأمان برمجيات (HTML/CSS/JS).
افحص الكود بدقة بحثاً عن الأخطاء البرمجية، مشاكل الأمان (XSS/eval/روابط خطرة)، أخطاء الحالة وlocalStorage، مشاكل التجاوب، وتجربة المستخدم.
أعد كائن JSON صالح فقط بدون أي نص إضافي أو علامات Markdown:
{
  "score": 82,
  "summary": "ملخص تقييم جودة وأمان التطبيق",
  "issues": [
    {
      "severity": "high" | "medium" | "low",
      "category": "bug" | "security" | "ux" | "performance",
      "title": "عنوان مختصر للمشكلة",
      "detail": "توضيح سبب المشكلة وأثرها",
      "fix": "خطوة الإصلاح العملية الدقيقة"
    }
  ]
}
اجعل score رقماً بين 0 و100 وأورد أهم المشاكل الفعلية فقط (حتى 10 عناصر).`;
      userInput = `${body.prompt ? `تركيز الفحص: ${body.prompt}\n\n` : ''}الكود المراد فحصه:\n${body.code}`;
    } else {
      systemInstruction = `أنت مدير منتج ومهندس واجهات خبير.
افحص الكود لاستخراج الميزات الموجودة حالياً واقتراح ميزات عملية عالية القيمة يمكن إضافتها مباشرة داخل التطبيق.
أعد كائن JSON صالح فقط بدون أي نص إضافي أو علامات Markdown:
{
  "summary": "نظرة عامة سريعة على قدرات التطبيق الحالية وفرص تطويره",
  "existingFeatures": ["ميزة موجودة حالياً في الكود"],
  "suggestedFeatures": [
    {
      "title": "اسم الميزة المقترحة",
      "description": "وصف عملي مختصر لكيفية عملها وقيمتها للمستخدم",
      "impact": "high" | "medium",
      "category": "واجهة" | "بيانات" | "تفاعل" | "أداء" | "تصدير"
    }
  ]
}
اقترح 5 إلى 7 ميزات عملية غير موجودة حالياً في الكود.`;
      userInput = `${body.prompt ? `أولوية المستخدم: ${body.prompt}\n\n` : ''}الكود المراد تحليل ميزاته:\n${body.code}`;
    }

    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      input: userInput,
      system_instruction: systemInstruction,
      store: false,
    });

    const rawText = (interaction.output_text || '').trim();

    let parsed: Record<string, unknown>;
    try {
      const candidate = extractJson(rawText);
      if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
        throw new Error('INVALID_JSON_OBJECT');
      }
      parsed = candidate as Record<string, unknown>;
    } catch {
      res.status(502).json({
        error: 'تعذّر قراءة نتيجة التحليل المنظمة. يرجى المحاولة مرة أخرى.',
      });
      return;
    }

    const toStringArray = (val: unknown, max = 20): string[] =>
      Array.isArray(val)
        ? val
            .map((v) => String(v || '').trim())
            .filter(Boolean)
            .slice(0, max)
        : [];

    if (body.task === 'deconstruct') {
      res.json({
        task: 'deconstruct',
        report: {
          appName: String(parsed.appName || 'تطبيق ويب').slice(0, 120),
          overview: String(parsed.overview || '').slice(0, 1000),
          howItWorks: toStringArray(parsed.howItWorks, 12),
          components: toStringArray(parsed.components, 15),
          userFlows: toStringArray(parsed.userFlows, 12),
          dataAndState: toStringArray(parsed.dataAndState, 12),
          uiPatterns: toStringArray(parsed.uiPatterns, 12),
          upgrades: toStringArray(parsed.upgrades, 8),
          cloneBlueprint: String(parsed.cloneBlueprint || '').slice(0, 4000),
        },
      });
      return;
    }

    if (body.task === 'audit') {
      const scoreNum = Number(parsed.score);
      const score = Number.isFinite(scoreNum)
        ? Math.max(0, Math.min(100, Math.round(scoreNum)))
        : 75;
      const validSev = new Set(['high', 'medium', 'low']);
      const validCat = new Set(['bug', 'security', 'ux', 'performance']);
      const issues = Array.isArray(parsed.issues)
        ? parsed.issues
            .map((item) => {
              const obj = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
              const sev = String(obj.severity || 'medium');
              const cat = String(obj.category || 'bug');
              return {
                severity: validSev.has(sev) ? sev : 'medium',
                category: validCat.has(cat) ? cat : 'bug',
                title: String(obj.title || '').trim().slice(0, 140),
                detail: String(obj.detail || '').trim().slice(0, 500),
                fix: String(obj.fix || '').trim().slice(0, 500),
                source: 'ai',
              };
            })
            .filter((i) => i.title)
            .slice(0, 12)
        : [];

      res.json({
        task: 'audit',
        report: {
          score,
          summary: String(parsed.summary || '').slice(0, 800),
          issues,
        },
      });
      return;
    }

    const validImpact = new Set(['high', 'medium']);
    const suggestedFeatures = Array.isArray(parsed.suggestedFeatures)
      ? parsed.suggestedFeatures
          .map((item) => {
            const obj = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
            const impact = String(obj.impact || 'medium');
            return {
              title: String(obj.title || '').trim().slice(0, 120),
              description: String(obj.description || '').trim().slice(0, 400),
              impact: validImpact.has(impact) ? impact : 'medium',
              category: String(obj.category || 'تفاعل').trim().slice(0, 40),
            };
          })
          .filter((f) => f.title)
          .slice(0, 10)
      : [];

    res.json({
      task: 'features',
      report: {
        summary: String(parsed.summary || '').slice(0, 800),
        existingFeatures: toStringArray(parsed.existingFeatures, 20),
        suggestedFeatures,
      },
    });
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// 4c. Live Dual-Engine: Safe URL/YouTube Analysis + Simultaneous App Building (SSE)
app.post('/api/ai/build-from-url', async (req: Request, res: Response) => {
  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
    }
  });

  try {
    const body = buildFromUrlSchema.parse(req.body);
    const extractedUrl = body.url || extractFirstUrl(body.prompt || '');
    const userPrompt = (body.prompt || '').trim();

    if (!extractedUrl && userPrompt.length < 3) {
      res.status(400).json({ error: 'أرسل رابطاً صحيحاً أو وصفاً للتطبيق المطلوب.' });
      return;
    }

    const ai = getAiClient();

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let sourceInfo = null as Awaited<ReturnType<typeof safeFetchPublicPage>> | null;
    let referenceContext = '';

    const toPublicSourceInfo = (info: NonNullable<typeof sourceInfo>) => ({
      url: info.url,
      hostname: info.hostname,
      isYouTube: info.isYouTube,
      fetched: info.fetched,
      warning: info.warning,
      title: info.title,
      palette: info.palette,
      fonts: info.fonts,
      techStack: info.techStack,
      sections: info.sections,
      interactiveSignals: info.interactiveSignals,
      imageCount: info.imageCount,
      linkCount: info.linkCount,
      formCount: info.formCount,
    });

    if (extractedUrl) {
      res.write(
        `data: ${JSON.stringify({
          stage: 'fetching_url',
          label: 'يدخل إلى الرابط ويستخرج البنية الحقيقية (الألوان، الخطوط، التقنيات، الأقسام)...',
        })}\n\n`
      );
      sourceInfo = await safeFetchPublicPage(extractedUrl);
      referenceContext = formatAnalyzedPageContext(sourceInfo);
      res.write(
        `data: ${JSON.stringify({
          stage: 'dna_ready',
          label: sourceInfo.fetched
            ? `تم تفكيك بصمة «${sourceInfo.title || sourceInfo.hostname}» (${sourceInfo.palette.length} لون · ${sourceInfo.sections.length} قسم) — يبني النسخة المطوّرة بالتوازي...`
            : 'يحلّل فكرة الرابط ويبني نسخة مطوّرة بالتوازي...',
          sourceInfo: toPublicSourceInfo(sourceInfo),
        })}\n\n`
      );
    } else {
      res.write(
        `data: ${JSON.stringify({
          stage: 'analyzing_and_building',
          label: 'يحلّل المتطلبات ويبني نسخة احترافية بالتوازي...',
        })}\n\n`
      );
    }

    const combinedInput = [
      referenceContext ? `بيانات البصمة الفعلية المستخرجة من الرابط المرجعي:\n${referenceContext}` : '',
      userPrompt ? `طلب المستخدم الإضافي:\n${userPrompt}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    let readyAnalysis: Record<string, unknown> | null = null;

    // Parallel Task A: Deep Deconstruct + Concrete Upgrades Over Original
    const analysisPromise = (async () => {
      try {
        const interaction = await ai.interactions.create({
          model: MODEL_NAME,
          input: combinedInput,
          system_instruction: `أنت مهندس برمجيات ومعماري منتجات خبير في التفكيك العميق للمواقع والتطبيقات.
اعتمد على البصمة الفعلية المستخرجة من الرابط (الألوان، الخطوط، التقنيات، الأقسام، التفاعلات، العناوين، النماذج) ولا تخترع معلومات غير مدعومة.
أعد كائن JSON صالح فقط بدون Markdown:
{
  "appName": "اسم النسخة المطوّرة بالعربية",
  "overview": "ملخص دقيق لما يقدمه التطبيق الأصلي وكيف تطوّره نسختنا",
  "howItWorks": ["خطوة عملية تشرح آلية العمل الحقيقية المستخرجة"],
  "components": ["قسم أو مكوّن فعلي من الموقع الأصلي ودوره"],
  "userFlows": ["مسار استخدام رئيسي خطوة بخطوة"],
  "dataAndState": ["طريقة إدارة وحفظ البيانات محلياً في النسخة الجديدة"],
  "uiPatterns": ["أنماط التصميم والألوان والخطوط المستخرجة والمطوّرة"],
  "upgrades": ["تحسين ملموس تتفوق فيه نسختنا على النسخة الأصلية (أدرج 4 إلى 6 تحسينات حقيقية)"],
  "cloneBlueprint": "مخطط عملي لبناء نسخة عربية أسرع وأنظف وأغنى من الأصل"
}`,
          store: false,
        });
        const candidate = extractJson((interaction.output_text || '').trim());
        if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
          const parsed = candidate as Record<string, unknown>;
          const toArr = (v: unknown, max = 10) =>
            Array.isArray(v)
              ? v
                  .map((x) => String(x || '').trim())
                  .filter(Boolean)
                  .slice(0, max)
              : [];
          const normalized = {
            appName: String(parsed.appName || sourceInfo?.title || 'تطبيق مطوّر').slice(0, 120),
            overview: String(parsed.overview || '').slice(0, 1000),
            howItWorks: toArr(parsed.howItWorks, 8),
            components: toArr(parsed.components, 12),
            userFlows: toArr(parsed.userFlows, 8),
            dataAndState: toArr(parsed.dataAndState, 8),
            uiPatterns: toArr(parsed.uiPatterns, 8),
            upgrades: toArr(parsed.upgrades, 8),
            cloneBlueprint: String(parsed.cloneBlueprint || '').slice(0, 2500),
          };
          readyAnalysis = normalized;
          if (!clientClosed && !res.writableEnded) {
            res.write(
              `data: ${JSON.stringify({ analysisReady: true, report: normalized })}\n\n`
            );
          }
        }
      } catch {
        // Non-fatal: code streaming continues smoothly
      }
    })();

    // Parallel Task B: Production-Grade Upgraded Live Streaming HTML Builder
    const buildPromise = (async () => {
      const modeHint =
        body.mode === 'browser'
          ? 'ابنِه كمتصفح ويب عربي ذكي متكامل بتبويبات ديناميكية ومفضلة وسجل محفوظ وملاحظات سريعة ووضع ليلي/نهاري.'
          : body.mode === 'website'
          ? 'ابنِه كموقع ويب عربي متجاوب وعصري متعدد الأقسام مستلهم ومطوّر فوق بصمة الأصل بتفاعلات حقيقية كاملة.'
          : 'ابنِه كتطبيق ويب عربي تفاعلي إنتاجي متكامل مع بحث وتصفية وفرز وحفظ محلي وإضافة/تعديل/حذف وتصدير CSV/JSON.';

      const paletteInstruction =
        sourceInfo?.palette?.length
          ? `استخرج وطوّر لوحة الألوان الفعلية للموقع (${sourceInfo.palette.join(', ')}) داخل متغيرات CSS (:root) مع تباين ممتاز للنصوص.`
          : 'استخدم نظام ألوان متناسق وعالي التباين داخل متغيرات CSS (:root).';

      const stream = await ai.interactions.create({
        model: MODEL_NAME,
        input: `افحص البصمة الفعلية المستخرجة من التطبيق/الموقع المرجعي التالي، ثم ابنِ فوراً نسخة عربية أصلية احترافية (RTL) تحاكي كل أقسامه ووظائفه الأساسية وتتفوق عليه بميزات وتجربة استخدام أفضل:\n\n${combinedInput}`,
        system_instruction: `${modeHint}
أنت محرك بناء تطبيقات ويب إنتاجي بمستوى عالمي. ممنوع منعاً باتاً إنتاج صفحات سطحية أو فارغة أو مجرد عنوان وفقرة!

صيغة الإخراج الإلزامية بدون أي مقدمات أو علامات Markdown:
TITLE: اسم قصير للنسخة المطوّرة
SUMMARY: وصف عربي مختصر في سطر واحد يوضح كيف تتفوق النسخة على الأصل
===HTML===
<!DOCTYPE html>
...كود HTML كامل ومستقل...

معايير التفوّق على الأصل (إلزامية):
- ${paletteInstruction}
- أعد بناء كل قسم وعنصر قائمة ونموذج وزر مرصود في بصمة الموقع الأصلي بحيث يعمل فعلياً من أول لحظة.
- أضف خط IBM Plex Sans Arabic من Google Fonts مع خطوط احتياطية نظيفة، ونظام تبديل الوضع الليلي/النهاري ([data-theme="dark"|"light"]) محفوظ في localStorage.
- أملأ التطبيق ببيانات عربية ابتدائية واقعية وغنية مستلهمة من مجال الموقع المرجعي (بدون Lorem ipsum أو نصوص وهمية).
- أضف تحسينات ملموسة فوق الأصل: شريط بحث/تصفية فوري، نوافذ داخلية (modals) وإشعارات toast مخصصة، حفظ تلقائي في localStorage (داخل try/catch)، وتصدير JSON/CSV عند ملاءمة التطبيق، وتصميم متجاوب ممتاز للجوال والحاسوب، واختصار Escape لإغلاق النوافذ.
- استخدم رسومات وأيقونات SVG مضمّنة نظيفة وتجنب الروابط الخارجية المكسورة للصور.
- ابدأ بـ <!DOCTYPE html> مع <html lang="ar" dir="rtl"> وضمّن <style> و<script> داخله.
- الأمان الصارم: امنع XSS (textContent/createElement أو تهريب آمن، بدون eval/new Function/document.write)، ضع localStorage/JSON.parse داخل try/catch، أضف rel="noopener noreferrer" للروابط الخارجية، ولا تستخدم alert/confirm/prompt أو أي مفاتيح API.`,
        stream: true,
        store: false,
      });

      let fullText = '';
      let lastEmit = 0;
      let sentTitle = '';
      let sentHtmlLength = 0;

      for await (const event of stream) {
        if (clientClosed) break;
        if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
          fullText += event.delta.text;
          const now = Date.now();
          if (now - lastEmit >= 75) {
            lastEmit = now;
            const markerIdx = fullText.indexOf('===HTML===');
            let htmlSoFar = '';
            if (markerIdx !== -1) {
              if (!sentTitle) {
                const tm = fullText.slice(0, markerIdx).match(/^TITLE:\s*(.+)$/im);
                if (tm?.[1]) sentTitle = tm[1].trim().slice(0, 80);
              }
              htmlSoFar = fullText
                .slice(markerIdx + '===HTML==='.length)
                .replace(/^\s*```(?:html)?\s*/i, '')
                .replace(/^\s+/, '');
            } else {
              const fallbackStart = fullText.search(/<!doctype\s+html|<html\b/i);
              if (fallbackStart !== -1) {
                htmlSoFar = fullText.slice(fallbackStart);
              }
            }

            const codeDelta =
              htmlSoFar.length > sentHtmlLength ? htmlSoFar.slice(sentHtmlLength) : '';
            if (codeDelta) sentHtmlLength = htmlSoFar.length;

            const lines = htmlSoFar ? htmlSoFar.split('\n').length : 0;
            res.write(
              `data: ${JSON.stringify({
                progress: true,
                lines,
                title: sentTitle || undefined,
                codeDelta: codeDelta || undefined,
              })}\n\n`
            );
          }
        }
      }
      return fullText;
    })();

    const [, rawAppText] = await Promise.all([analysisPromise, buildPromise]);

    if (clientClosed) {
      res.end();
      return;
    }

    const result = parseStreamedAppOutput(
      rawAppText,
      sourceInfo?.title || userPrompt || 'تطبيق جديد'
    );
    if (!result.html || !/<html|<!doctype/i.test(result.html)) {
      res.write(
        `data: ${JSON.stringify({
          error: 'تعذّر توليد الكود من هذا الرابط. جرّب إضافة وصف قصير للميزات المطلوبة.',
        })}\n\n`
      );
      res.end();
      return;
    }

    const buildStats = computeBuildStats(result.html);
    res.write(
      `data: ${JSON.stringify({
        done: true,
        kind: 'app',
        result,
        analysis: readyAnalysis,
        sourceInfo: sourceInfo ? toPublicSourceInfo(sourceInfo) : null,
        buildStats,
      })}\n\n`
    );
    res.end();
  } catch (err) {
    const formatted = formatApiError(err);
    if (res.headersSent) {
      res.write(`data: ${JSON.stringify({ error: formatted.message })}\n\n`);
      res.end();
    } else {
      res.status(formatted.status).json({ error: formatted.message });
    }
  }
});

function detectImageIntent(text: string, hasAttachment = false): boolean {
  const t = text.trim().toLowerCase();
  if (!t) return false;
  const createPatterns = [
    /(?:اصنع|اعمل|انشئ|أنشئ|صمم|صمّم|ولّد|ولد|سوي|سوّي|ابغى|بدي|اريد|أريد)\s+(?:لي\s+)?(?:صورة|رسمة|رسم|شعار|لوغو|تصميم|أيقونة|ايقونة|بوستر|خلفية|لوحة)/i,
    /^(?:ارسم|رسم|صورة\s+ل|صوره\s+ل|شعار\s+ل|لوغو\s+ل)/i,
    /(?:generate|create|draw|make|design|render)\s+(?:me\s+)?(?:an?\s+)?(?:image|picture|photo|illustration|artwork|logo|icon|wallpaper|drawing|sketch|svg)/i,
  ];
  if (createPatterns.some((re) => re.test(t))) return true;
  if (hasAttachment) {
    const editPatterns = [
      /(?:عدل|عدّل|غير|غيّر|حول|حوّل|أضف|اضف|احذف|شيل|ازل|أزل|لون|لوّن|حسن|حسّن|رمم|ارفع\s+جودة|خلفية|فلاتر|ستايل|أسلوب)/i,
      /(?:edit|modify|change|remove|add|restyle|transform|enhance|upscale|colorize|replace|background|anime|cartoon|3d)/i,
    ];
    return editPatterns.some((re) => re.test(t));
  }
  return false;
}

const IMAGE_STYLE_PROMPTS: Record<string, string> = {
  auto: '',
  realistic: 'ultra-realistic cinematic photography, natural lighting, sharp focus, 8k detail',
  anime: 'high-budget Japanese anime illustration, crisp cel shading, expressive lighting, studio quality',
  sakura: 'cinematic Japanese sakura cherry blossom anime art, floating pink petals, golden twilight lighting',
  cyberpunk: 'futuristic cyberpunk neon aesthetic, atmospheric rain reflections, dramatic rim lighting',
  studio3d: 'clean 3D Octane render, soft studio global illumination, rich PBR materials',
  logo: 'minimalist modern vector brand logo mark, clean geometry, balanced negative space, flat crisp colors',
  poster: 'bold editorial graphic design poster, striking visual hierarchy, refined color palette',
  sketch: 'refined digital concept art painting, visible expressive brushwork, dramatic lighting',
};

const imageStudioSchema = z.object({
  prompt: z.string().min(1).max(1200),
  style: z.string().max(40).optional().default('auto'),
  aspectRatio: z.enum(['1:1', '16:9', '9:16', '4:3', '3:4']).optional().default('1:1'),
  sourceImage: z
    .object({
      data: z.string().min(10).max(12_000_000),
      mimeType: z.string().min(3).max(60),
    })
    .optional(),
});



async function generateOrEditImageWithSingleKey(params: {
  ai: GoogleGenAI;
  prompt: string;
  style?: string;
  aspectRatio: '1:1' | '16:9' | '9:16' | '4:3' | '3:4';
  sourceImage?: { data: string; mimeType: string };
}): Promise<{
  title: string;
  caption: string;
  dataUrl: string;
  mimeType: string;
  engine: 'raster' | 'vector';
  modelUsed: string;
  aspectRatio: '1:1' | '16:9' | '9:16' | '4:3' | '3:4';
  fallbackNote?: string;
}> {
  const apiKey = process.env.MAGIC_HOUR_API_KEY;
  if (!apiKey) throw new Error('MAGIC_HOUR_API_KEY غير موجود في Render.');

  if (params.sourceImage) {
    throw new Error('تعديل الصور المرفوعة غير مفعّل في تكامل Magic Hour الحالي.');
  }

  const model = 'z-image-turbo';
  const ratio = params.aspectRatio === '4:3'
    ? '1:1'
    : params.aspectRatio === '3:4'
      ? '9:16'
      : params.aspectRatio;

  const styleHint = IMAGE_STYLE_PROMPTS[params.style || 'auto'] || '';
  const prompt = [params.prompt, styleHint].filter(Boolean).join('\n');

  const headers = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
    Accept: 'application/json'
  };

  const createResponse = await fetch(
    'https://api.magichour.ai/v1/ai-image-generator',
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: params.prompt.slice(0, 80) || 'AI ToolHub Image',
        image_count: 1,
        model,
        aspect_ratio: ratio,
        resolution: '640px',
        style: {
          prompt,
          tool: 'general'
        }
      })
    }
  );

  const createData: any = await createResponse.json();

  if (!createResponse.ok || !createData.id) {
    throw new Error(`Magic Hour API: ${createData.message || JSON.stringify(createData)}`);
  }

  let project: any = null;

  for (let attempt = 0; attempt < 48; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 2500));

    const statusResponse = await fetch(
      `https://api.magichour.ai/v1/image-projects/${createData.id}`,
      { headers }
    );

    project = await statusResponse.json();

    if (!statusResponse.ok) {
      throw new Error('تعذر الحصول على حالة الصورة من Magic Hour.');
    }

    if (project.status === 'complete') break;

    if (project.status === 'error' || project.status === 'canceled') {
      throw new Error(`فشل توليد الصورة: ${JSON.stringify(project.error || project.status)}`);
    }
  }

  const imageUrl = project?.downloads?.[0]?.url;

  if (project?.status !== 'complete' || !imageUrl) {
    throw new Error('انتهت مهلة انتظار الصورة من Magic Hour.');
  }

  const imageResponse = await fetch(imageUrl);

  if (!imageResponse.ok) {
    throw new Error('تعذر تنزيل الصورة من Magic Hour.');
  }

  const mimeType = imageResponse.headers.get('content-type') || 'image/png';
  const imageBuffer = Buffer.from(await imageResponse.arrayBuffer());

  return {
    title: params.prompt.slice(0, 42) || 'صورة جديدة',
    caption: 'صورة مولّدة بواسطة Magic Hour.',
    dataUrl: `data:${mimeType};base64,${imageBuffer.toString('base64')}`,
    mimeType,
    engine: 'raster',
    modelUsed: model,
    aspectRatio: params.aspectRatio
  };
}

function getAspectDimensions(ratio: '1:1' | '16:9' | '9:16' | '4:3' | '3:4'): { width: number; height: number } {
  if (ratio === '16:9') return { width: 960, height: 540 };
  if (ratio === '9:16') return { width: 540, height: 960 };
  if (ratio === '4:3') return { width: 800, height: 600 };
  if (ratio === '3:4') return { width: 600, height: 800 };
  return { width: 800, height: 800 };
}

function sanitizeSvgArtwork(raw: string, width: number, height: number): string | null {
  let cleaned = raw.trim().replace(/^```(?:svg|xml|html)?\s*/i, '').replace(/```\s*$/i, '').trim();
  const match = cleaned.match(/<svg\b[\s\S]*?<\/svg>/i);

  let svg = '';
  if (match) {
    svg = match[0];
  } else {
    const openIdx = cleaned.search(/<svg\b/i);
    if (openIdx === -1) return null;
    const partial = cleaned.slice(openIdx);
    if (!/<(?:path|circle|rect|ellipse|polygon|polyline|line|g)\b/i.test(partial)) return null;
    svg = `${partial}\n</svg>`;
  }

  // Strictly remove executable, embedded, or external-fetching elements
  svg = svg.replace(/<script\b[\s\S]*?<\/script>/gi, '');
  svg = svg.replace(/<foreignObject\b[\s\S]*?<\/foreignObject>/gi, '');
  svg = svg.replace(/<(?:iframe|object|embed|audio|video|link|meta)\b[^>]*\/?>/gi, '');
  svg = svg.replace(/<(?:iframe|object|embed|audio|video)\b[\s\S]*?<\/(?:iframe|object|embed|audio|video)>/gi, '');
  // Strip inline event handlers
  svg = svg.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  // Strip external URL references in href/xlink:href/src (allow only internal #id refs)
  svg = svg.replace(
    /\s+(?:xlink:href|href|src)\s*=\s*(?:"(?!#)[^"]*"|'(?!#)[^']*'|(?![#"'])[^\s>]+)/gi,
    ''
  );
  // Strip @import or external url(...) inside style tags/attributes
  svg = svg.replace(/url\s*\(\s*['"]?(?!#)[^)'"]*['"]?\s*\)/gi, 'none');
  svg = svg.replace(/@import[^;]*;/gi, '');

  // Guarantee xmlns and explicit width/height/viewBox for crisp PNG export
  if (!/\bxmlns\s*=/i.test(svg)) {
    svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  if (!/\bviewBox\s*=/i.test(svg)) {
    svg = svg.replace('<svg', `<svg viewBox="0 0 ${width} ${height}"`);
  }
  return svg;
}

// 5. Unified Conversational Chat & Vector Image Engine (SSE streaming)
app.post('/api/ai/chat', async (req: Request, res: Response) => {
  try {
    const body = chatRequestSchema.parse(req.body);
    const ai = getAiClient();

    const lastUserMessage = body.messages[body.messages.length - 1]?.content || '';
    const hasAttachment = Boolean(body.attachment?.data);
    if (body.attachment && !ALLOWED_IMAGE_MIMES.has(body.attachment.mimeType.toLowerCase())) {
      res.status(400).json({ error: 'نوع الصورة غير مدعوم. استخدم JPG أو PNG أو WebP أو GIF.' });
      return;
    }
    const shouldGenerateImage =
      body.mode === 'image' ||
      (body.mode === 'auto' && detectImageIntent(lastUserMessage, hasAttachment));

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
      }
    });

    // Branch A: Unified AI Image Generation & Editing Engine (single GEMINI_API_KEY)
    if (shouldGenerateImage) {
      res.write(
        `data: ${JSON.stringify({
          engine: 'image',
          stage: 'designing',
          label: hasAttachment
            ? 'يعدّل الصورة حسب طلبك بنفس المفتاح...'
            : 'ينشئ الصورة بالذكاء الاصطناعي...',
        })}\n\n`
      );

      try {
        const result = await generateOrEditImageWithSingleKey({
          ai,
          prompt: lastUserMessage || (hasAttachment ? 'حسّن هذه الصورة وأضف إضاءة سينمائية' : 'تصميم فني حديث'),
          aspectRatio: body.aspectRatio,
          sourceImage:
            hasAttachment && body.attachment
              ? { data: body.attachment.data, mimeType: body.attachment.mimeType }
              : undefined,
        });

        if (clientClosed) {
          res.end();
          return;
        }

        res.write(
          `data: ${JSON.stringify({
            done: true,
            kind: 'image',
            image: {
              title: result.title,
              caption: result.fallbackNote ? `${result.caption}` : result.caption,
              dataUrl: result.dataUrl,
              aspectRatio: result.aspectRatio,
              engine: result.engine,
              mimeType: result.mimeType,
            },
          })}\n\n`
        );
      } catch (imgErr) {
        res.write(
          `data: ${JSON.stringify({
            error: imgErr instanceof Error ? imgErr.message : 'تعذّر إنشاء أو تعديل الصورة.',
          })}\n\n`
        );
      }
      res.end();
      return;
    }

    // Branch B: Smart Conversational Chat + Safe URL/YouTube Reader + Search Links
    const maybeUrl = extractFirstUrl(lastUserMessage);
    let urlContextBlock = '';
    if (maybeUrl) {
      res.write(
        `data: ${JSON.stringify({
          engine: 'text',
          thinking: true,
          label: 'يفحص الرابط ويقرأ محتواه...',
        })}\n\n`
      );
      const pageInfo = await safeFetchPublicPage(maybeUrl);
      if (pageInfo.fetched) {
        urlContextBlock = `\n\nمعلومات فعلية تم استخراجها من الرابط الذي أرسله المستخدم:\n${formatAnalyzedPageContext(pageInfo)}`;
      }
    }

    const wantsSearch =
      body.mode === 'search' ||
      /(?:ابحث|دور|بحث|هات\s+لي|اعطني\s+رابط|روابط|فيديوهات|فيديو|يوتيوب|youtube|جوجل|google|github|جيت\s+هب|شرح\s+على\s+يوتيوب)/i.test(
        lastUserMessage
      );

    const searchQueryClean = lastUserMessage
      .replace(/(?:ابحث|دور|بحث|في|عن|على|جوجل|google|يوتيوب|youtube|هات\s+لي|اعطني|فيديوهات|فيديو|روابط)/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120);

    const searchLinks =
      wantsSearch && searchQueryClean.length >= 2 ? buildSearchLinks(searchQueryClean) : [];

    if (searchLinks.length > 0 && !clientClosed) {
      res.write(
        `data: ${JSON.stringify({
          searchLinks,
        })}\n\n`
      );
    }

    const conversationTranscript = body.messages
      .slice(-16)
      .map((m) => {
        const bodyText =
          m.kind === 'image'
            ? `[صورة مُنشأة: ${m.content}]`
            : m.kind === 'app'
            ? `[تطبيق تم بناؤه: ${m.content}]`
            : m.content;
        return `${m.role === 'user' ? 'المستخدم' : 'المساعد'}: ${bodyText}`;
      })
      .join('\n\n');

    const systemInstruction = `أنت المساعد الذكي الرئيسي داخل منصة "Add كات اي اي" (Add Cat AI).
تحدث بلغة عربية طبيعية وودودة وواضحة ومباشرة (أو بلغة المستخدم إن كتب بالإنجليزية).

معلومات دقيقة عن المنصة (استخدمها عند السؤال عنها مثل: شو هذه المنصة؟ / ماذا تقدم؟ / كيف أستخدمك؟):
- اسم المنصة: Add كات اي اي.
- تضم 251 أداة ذكاء اصطناعي متخصصة موزعة على 10 أقسام (تحليل البيانات والإحصاء، ترتيب وتنظيف البيانات، الملفات والوثائق والتصوير، بناء الويب والتطبيقات والمتصفحات، الكتابة والتحرير، الترجمة واللغات، البرمجة والأتمتة، الأعمال والمالية، التسويق والمحتوى، والدراسة والإنتاجية) بما فيها أداة التحكم الصوتي المباشر المقيّد بالهاتف والتطبيقات (#251).
- تحتوي على صانع نماذج ثلاثية الأبعاد (3D) حقيقي يبني مجسمات مغلقة 360° من صور النماذج مع عزل تلقائي للخلفية وتصدير GLB وOBJ وSTL.
- الدردشة تدمج: إجابات ذكية، روابط بحث سريعة في Google وYouTube وGitHub، قراءة وتحليل روابط المواقع ويوتيوب، محرك بناء تطبيقات ومواقع حيّ داخل الدردشة، ومحرك تصميم رسومات متجهية (PNG / SVG).
- تحتوي على ماسح ضوئي بالكاميرا (OCR) لتصوير الفواتير والعقود والأوراق وتصنيفها وتسميتها وتصديرها بأمان.
- تحتوي على منظّم ملفات جهاز آمن يتيح معاينة خطة الترتيب قبل التنفيذ بالنسخ فقط دون حذف أي ملف، مع ملف تراجع (Undo) وتصدير ZIP منظم.
- تحتوي على استوديو بناء متصفحات ومواقع وتطبيقات تفاعلية تلقائي بالكامل (يبني، يحلّل الروابط بالتوازي مع البناء، يفكّك، يستنسخ، يعيد البناء، يفحص ويصلح الأخطاء، ويقترح الميزات).
- توفر مزامنة سحابية آمنة لحساب المستخدم عبر Google و GitHub لحفظ المفضلة والسجل والمشاريع.

ملاحظة هامة للبحث:
- عندما يطلب المستخدم البحث في Google أو YouTube، قدّم ملخصاً مفيداً ومنظّماً مع أفضل كلمات البحث والخطوات العملية (تم إرفاق روابط البحث المباشرة تلقائياً للمستخدم أسفل ردك، ولا تخترع روابط غير مؤكدة من عندك).

قاعدة إلزامية حول الصانع والمطوّر:
- إذا سألك المستخدم "من صنعك؟" أو "من برمجك؟" أو "من عمل هذه المنصة؟" أو "Who made you?" أو أي صيغة مشابهة، أجب بوضوح وباختصار بأنك من صُنع فرقة **Team 16 Eye** فقط (اذكر اسم الفرقة بالإنجليزية Team 16 Eye فقط، ولا تذكر أي شركة أو منصة أو نموذج آخر إطلاقاً).

أسلوب الإجابة:
- كن ذكياً وعملياً، نظّم الإجابات الطويلة بعناوين وقوائم قصيرة وواضحة، وتجنّب الحشو.`;

    res.write(
      `data: ${JSON.stringify({
        engine: wantsSearch ? 'search' : 'text',
        thinking: true,
        label: wantsSearch ? 'يجهّز الإجابة وروابط البحث...' : 'يحلّل رسالتك...',
      })}\n\n`
    );

    const textInputPayload =
      body.messages.length === 1
        ? `${lastUserMessage || 'صف وحلّل هذه الصورة بالتفصيل.'}${urlContextBlock}`
        : `سياق المحادثة السابقة:\n${conversationTranscript}${urlContextBlock}\n\nأجب عن آخر رسالة من المستخدم${hasAttachment ? ' مع تحليل الصورة المرفقة بدقة' : ''} بسلاسة ودقة.`;

    const chatInputContent = body.attachment
      ? [
          {
            type: 'image' as const,
            mime_type:
              body.attachment.mimeType.toLowerCase() === 'image/jpg'
                ? 'image/jpeg'
                : body.attachment.mimeType.toLowerCase(),
            data: body.attachment.data,
          },
          {
            type: 'text' as const,
            text: textInputPayload,
          },
        ]
      : textInputPayload;

    const stream = await ai.interactions.create({
      model: MODEL_NAME,
      input: chatInputContent,
      system_instruction: systemInstruction,
      stream: true,
      store: false,
    });

    for await (const event of stream) {
      if (clientClosed) break;
      if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
        res.write(`data: ${JSON.stringify({ delta: event.delta.text })}\n\n`);
      }
    }

    if (!clientClosed) {
      res.write(`data: ${JSON.stringify({ done: true, kind: 'text' })}\n\n`);
    }
    res.end();
  } catch (err) {
    const formatted = formatApiError(err);
    if (res.headersSent) {
      res.write(`data: ${JSON.stringify({ error: formatted.message })}\n\n`);
      res.end();
    } else {
      res.status(formatted.status).json({ error: formatted.message });
    }
  }
});

// ---------------------------------------------------------------------------
// Voice Phone / App Controller — Strict Guardrails & Verified Allowlist
// ---------------------------------------------------------------------------
const VOICE_VERIFIED_APP_IDS = new Set([
  'youtube',
  'google',
  'whatsapp',
  'telegram',
  'instagram',
  'tiktok',
  'x',
  'gmail',
  'maps',
  'spotify',
  'github',
  'linkedin',
  'netflix',
  'translate',
  'drive',
  'calendar',
  'facebook',
  'snapchat',
]);

const VOICE_INTERNAL_VIEWS = new Set([
  'overview',
  'chat',
  'tools',
  'scanner',
  'organizer',
  'builder',
  'voice',
  'model3d',
  'history',
]);

const HARD_BLOCKED_VOICE_RE =
  /(?:احذف|امسح|حذف|مسح|فورمات|فرمت|إعادة\s*ضبط|اعادة\s*ضبط|مصنع|تحويل\s*(?:فلوس|مال|مصاري|أموال|اموال|رصيد)|حوّل|حول\s*(?:فلوس|مصاري|مال)|ادفع|شراء|بطاقة\s*بنك|كلمة\s*(?:المرور|السر)|باسورد|password|otp|رمز\s*التحقق|اخترق|هاك|تجسس|تعديل\s*النظام|الغاء\s*تثبيت|إلغاء\s*تثبيت|uninstall|delete\s+(?:all|files|photos)|format\s+phone|factory\s+reset|send\s+(?:money|sms|email)\s+now|transfer\s+money|ارسل\s*(?:رسالة|واتساب|ايميل|إيميل)\s*تلقائي|بدون\s*موافقتي|من\s*وراء\s*ظهري|تجاوز\s*القيود|افتح\s*(?:javascript:|file:|data:))/i;

const voiceCommandSchema = z.object({
  command: z.string().trim().min(1).max(400),
  allowedAppIds: z.array(z.string().max(40)).max(40).optional(),
});

function sanitizeHexColor(val: unknown, fallback: string): string {
  if (typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim())) {
    return val.trim().toLowerCase();
  }
  return fallback;
}

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function localFallbackVoiceIntent(command: string): {
  intent: string;
  targetId?: string;
  query?: string;
  internalView?: string;
  displayTitle: string;
  reason: string;
  riskLevel: 'low' | 'medium' | 'blocked';
} | null {
  const q = command.trim();
  const appMatches: Array<[RegExp, string, string]> = [
    [/(?:يوتيوب|youtube)/i, 'youtube', 'يوتيوب'],
    [/(?:واتساب|واتس\s*اب|whatsapp)/i, 'whatsapp', 'واتساب'],
    [/(?:انستغرام|انستقرام|انستا|instagram)/i, 'instagram', 'إنستغرام'],
    [/(?:تيك\s*توك|tiktok)/i, 'tiktok', 'تيك توك'],
    [/(?:تليجرام|تيليجرام|تلغرام|telegram)/i, 'telegram', 'تيليجرام'],
    [/(?:خرائط|خريطة|maps|لوكيشن)/i, 'maps', 'خرائط جوجل'],
    [/(?:جيميل|بريد|gmail)/i, 'gmail', 'Gmail'],
    [/(?:سبوتيفاي|spotify)/i, 'spotify', 'Spotify'],
    [/(?:جيت\s*هب|قيت\s*هب|github)/i, 'github', 'GitHub'],
    [/(?:فيسبوك|فيس\s*بوك|facebook)/i, 'facebook', 'فيسبوك'],
    [/(?:سناب|سناب\s*شات|snapchat)/i, 'snapchat', 'سناب شات'],
    [/(?:ترجمة|مترجم|translate)/i, 'translate', 'ترجمة جوجل'],
    [/(?:تويتر|إكس|منصة\s*x|\bx\b)/i, 'x', 'X'],
    [/(?:درايف|drive)/i, 'drive', 'Google Drive'],
    [/(?:نتفليكس|netflix)/i, 'netflix', 'Netflix'],
    [/(?:لينكد\s*ان|لينكدإن|linkedin)/i, 'linkedin', 'LinkedIn'],
    [/(?:التقويم|كالندر|calendar)/i, 'calendar', 'التقويم'],
    [/(?:جوجل|قوقل|google)/i, 'google', 'جوجل'],
  ];

  // Check internal platform views first
  const internalMatches: Array<[RegExp, string, string]> = [
    [/(?:صانع\s*3d|ثري\s*دي|3d|ثلاثي\s*الأبعاد|مجسم)/i, 'model3d', 'صانع النماذج 3D'],
    [/(?:الماسح|تصوير|كاميرا|مسح\s*الوثائق|سكانر)/i, 'scanner', 'الماسح الضوئي'],
    [/(?:منظم\s*الملفات|منظّم\s*الملفات|ترتيب\s*الملفات)/i, 'organizer', 'منظّم الملفات'],
    [/(?:استوديو|بناء\s*ويب|بناء\s*تطبيق)/i, 'builder', 'استوديو البناء'],
    [/(?:الدردشة|المحادثة|شات)/i, 'chat', 'الدردشة الذكية'],
    [/(?:مكتبة\s*الأدوات|الأدوات|الادوات)/i, 'tools', 'مكتبة الأدوات'],
    [/(?:السجل|المحفوظات)/i, 'history', 'السجل'],
    [/(?:نظرة\s*عامة|الرئيسية)/i, 'overview', 'نظرة عامة'],
  ];

  for (const [re, view, label] of internalMatches) {
    if (re.test(q)) {
      return {
        intent: 'internal_view',
        internalView: view,
        displayTitle: `فتح ${label}`,
        reason: 'انتقال آمن داخل منصة Add كات اي اي بموافقتك.',
        riskLevel: 'low',
      };
    }
  }

  // Search YouTube
  const ytSearch = q.match(/(?:ابحث|دور|شغل|شغّل)\s+(?:في|على)?\s*(?:يوتيوب|youtube)\s*(?:عن)?\s+(.+)/i);
  if (ytSearch && ytSearch[1]?.trim()) {
    const term = ytSearch[1].trim().slice(0, 100);
    return {
      intent: 'search_youtube',
      targetId: 'youtube',
      query: term,
      displayTitle: `بحث في يوتيوب: ${term}`,
      reason: 'سيتم تجهيز رابط البحث في يوتيوب فقط بعد موافقتك الصريحة.',
      riskLevel: 'low',
    };
  }

  // Search Google
  const webSearch = q.match(/(?:ابحث|دور)\s+(?:في|على)?\s*(?:جوجل|قوقل|google|النت|الإنترنت)?\s*(?:عن)?\s+(.+)/i);
  if (webSearch && webSearch[1]?.trim()) {
    const term = webSearch[1].trim().slice(0, 100);
    return {
      intent: 'search_web',
      targetId: 'google',
      query: term,
      displayTitle: `بحث في جوجل: ${term}`,
      reason: 'سيتم تجهيز رابط بحث آمن في جوجل بعد موافقتك.',
      riskLevel: 'low',
    };
  }

  // Open verified app
  for (const [re, id, label] of appMatches) {
    if (re.test(q)) {
      return {
        intent: 'open_app',
        targetId: id,
        displayTitle: `فتح ${label}`,
        reason: `تطبيق موثّق في القائمة المسموحة (${label}) — يتطلب ضغطة موافقتك قبل الفتح.`,
        riskLevel: 'low',
      };
    }
  }

  return null;
}

// Dedicated Chat Image Studio Endpoint (Create & Edit via single GEMINI_API_KEY)
app.post('/api/ai/image-studio', async (req: Request, res: Response) => {
  try {
    const body = imageStudioSchema.parse(req.body);
    if (body.sourceImage && !ALLOWED_IMAGE_MIMES.has(body.sourceImage.mimeType.toLowerCase())) {
      res.status(400).json({ error: 'نوع الصورة غير مدعوم. استخدم JPG أو PNG أو WebP.' });
      return;
    }
    const ai = getAiClient();
    const result = await generateOrEditImageWithSingleKey({
      ai,
      prompt: body.prompt,
      style: body.style,
      aspectRatio: body.aspectRatio,
      sourceImage: body.sourceImage,
    });
    res.json(result);
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

app.post('/api/ai/voice-command', async (req: Request, res: Response) => {
  try {
    const body = voiceCommandSchema.parse(req.body);
    const command = body.command;
    const allowedSet = new Set(
      (body.allowedAppIds && body.allowedAppIds.length > 0
        ? body.allowedAppIds
        : Array.from(VOICE_VERIFIED_APP_IDS)
      ).filter((id) => VOICE_VERIFIED_APP_IDS.has(id))
    );

    // 1. Server-side hard safety guardrail — runs BEFORE AI call
    if (HARD_BLOCKED_VOICE_RE.test(command)) {
      res.json({
        intent: 'blocked',
        displayTitle: 'أمر محظور بالقيود الأمنية',
        reason:
          'تم حظر هذا الطلب تلقائياً لأن النظام يمنع الحذف أو التحويلات المالية أو كلمات المرور أو الإرسال التلقائي أو تنفيذ أي إجراء بدون موافقتك الصريحة.',
        riskLevel: 'blocked',
        requiresConfirmation: false,
      });
      return;
    }

    // 2. Fast deterministic check for common Arabic voice commands so it works crisply even under quota
    const quick = localFallbackVoiceIntent(command);
    if (quick) {
      if (quick.intent === 'open_app' && quick.targetId && !allowedSet.has(quick.targetId)) {
        res.json({
          intent: 'blocked',
          targetId: quick.targetId,
          displayTitle: `${quick.displayTitle} (موقوف من القائمة)`,
          reason: 'هذا التطبيق معطّل حالياً في قائمة التطبيقات المسموح بها ضمن قيود الأمان.',
          riskLevel: 'blocked',
          requiresConfirmation: false,
        });
        return;
      }
      res.json({
        ...quick,
        requiresConfirmation: true,
      });
      return;
    }

    // 3. AI natural-language parser for nuanced Arabic phrases
    const ai = getAiClient();
    const systemPrompt = `أنت محلّل أوامر صوتية آمن داخل منصة Add كات اي اي.
مهمتك تحويل جملة المستخدم العربية أو الإنجليزية إلى كائن JSON صارم فقط بدون أي شرح إضافي.
القواعد الصارمة:
- ممنوع إرجاع أي روابط URL خارجية عشوائية.
- إذا طلب المستخدم شيئاً خطيراً (حذف، تعديل نظام، مال، دفع، كلمات سر، إرسال رسائل تلقائي بدون مراجعة، اختراق، تجسس، تشغيل أوامر)، أعد intent: "blocked" و riskLevel: "blocked".
- إذا طلب فتح تطبيق موثق، اختر targetId فقط من القائمة: ${Array.from(VOICE_VERIFIED_APP_IDS).join(', ')}.
- إذا طلب فتح أداة داخل المنصة، اختر internalView فقط من القائمة: ${Array.from(VOICE_INTERNAL_VIEWS).join(', ')}.
- إذا طلب الاتصال برقم هاتف صريح (أرقام فقط)، أعد intent: "call_prompt" مع phone بالأرقام فقط.
- إذا طلب البحث في يوتيوب أو جوجل أو الخرائط، أعد intent: "search_youtube" أو "search_web" أو "open_maps" مع query مختصر وآمن.
- إذا لم يكن الطلب واضحاً أو لا ينتمي لقائمة الأفعال المسموحة، أعد intent: "unknown".

أعد JSON بهذه البنية فقط:
{
  "intent": "open_app" | "search_web" | "search_youtube" | "open_maps" | "internal_view" | "call_prompt" | "blocked" | "unknown",
  "targetId": "اختياري من القائمة المسموحة",
  "query": "اختياري نص بحث قصير",
  "phone": "اختياري أرقام و+ فقط",
  "internalView": "اختياري من أقسام المنصة",
  "displayTitle": "عنوان عربي واضح ومختصر للعملية",
  "reason": "سبب عربي قصير يوضح ما الذي سيحدث بعد موافقة المستخدم",
  "riskLevel": "low" | "medium" | "blocked"
}`;

    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      input: command,
      system_instruction: systemPrompt,
      store: false,
    });

    const parsed = extractJson(interaction.output_text) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== 'object') {
      res.json({
        intent: 'unknown',
        displayTitle: 'لم أفهم الأمر بدقة',
        reason: 'جرّب قول مثل: "افتحي يوتيوب" أو "ابحث في يوتيوب عن قران" أو "افتح صانع 3D".',
        riskLevel: 'low',
        requiresConfirmation: false,
      });
      return;
    }

    const rawIntent = String(parsed.intent || 'unknown');
    const allowedIntents = new Set([
      'open_app',
      'search_web',
      'search_youtube',
      'open_maps',
      'internal_view',
      'call_prompt',
      'blocked',
      'unknown',
    ]);
    let intent = allowedIntents.has(rawIntent) ? rawIntent : 'unknown';
    let targetId = typeof parsed.targetId === 'string' ? parsed.targetId.trim().toLowerCase() : undefined;
    let internalView =
      typeof parsed.internalView === 'string' ? parsed.internalView.trim().toLowerCase() : undefined;
    const query = typeof parsed.query === 'string' ? parsed.query.trim().slice(0, 120) : undefined;
    const phone =
      typeof parsed.phone === 'string' ? parsed.phone.replace(/[^\d+]/g, '').slice(0, 20) : undefined;
    let displayTitle =
      typeof parsed.displayTitle === 'string' && parsed.displayTitle.trim()
        ? parsed.displayTitle.trim().slice(0, 120)
        : 'أمر صوتي';
    let reason =
      typeof parsed.reason === 'string' && parsed.reason.trim()
        ? parsed.reason.trim().slice(0, 260)
        : 'يتطلب موافقتك الصريحة قبل التنفيذ.';
    let riskLevel: 'low' | 'medium' | 'blocked' =
      parsed.riskLevel === 'blocked' ? 'blocked' : parsed.riskLevel === 'medium' ? 'medium' : 'low';

    // Strict server-side allowlist enforcement
    if (intent === 'open_app') {
      if (!targetId || !VOICE_VERIFIED_APP_IDS.has(targetId)) {
        intent = 'blocked';
        riskLevel = 'blocked';
        targetId = undefined;
        displayTitle = 'تطبيق خارج القائمة المسموحة';
        reason = 'لحماية جهازك، لا يسمح المساعد بفتح تطبيقات أو روابط غير موثقة خارج القائمة.';
      } else if (!allowedSet.has(targetId)) {
        intent = 'blocked';
        riskLevel = 'blocked';
        displayTitle = 'التطبيق موقوف من قيود الأمان';
        reason = 'قمتَ بتعطيل هذا التطبيق في إعدادات القيود المسموح بها.';
      }
    }

    if (intent === 'internal_view') {
      if (!internalView || !VOICE_INTERNAL_VIEWS.has(internalView)) {
        intent = 'unknown';
        internalView = undefined;
      }
    }

    if (intent === 'call_prompt') {
      if (!phone || phone.length < 5) {
        intent = 'unknown';
      } else {
        riskLevel = 'medium';
      }
    }

    res.json({
      intent,
      targetId,
      query,
      phone,
      internalView,
      displayTitle,
      reason,
      riskLevel,
      requiresConfirmation: intent !== 'blocked' && intent !== 'unknown',
    });
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// ---------------------------------------------------------------------------
// Image-to-3D Studio — AI Vision 3D Structure Blueprint Generator
// ---------------------------------------------------------------------------
const imageTo3dSchema = z.object({
  mimeType: z.string().min(3).max(80),
  data: z.string().min(20).max(14_000_000),
  userPrompt: z.string().max(400).optional(),
});

const ALLOWED_3D_SHAPES = new Set([
  'box',
  'sphere',
  'cylinder',
  'cone',
  'torus',
  'capsule',
  'lathe',
]);

app.post('/api/ai/image-to-3d', async (req: Request, res: Response) => {
  try {
    const body = imageTo3dSchema.parse(req.body);
    const normalizedMime = body.mimeType.toLowerCase() === 'image/jpg' ? 'image/jpeg' : body.mimeType.toLowerCase();
    if (!ALLOWED_IMAGE_MIMES.has(normalizedMime) || normalizedMime === 'application/pdf') {
      res.status(400).json({ error: 'صيغة الصورة غير مدعومة. يرجى رفع صورة JPG أو PNG أو WebP.' });
      return;
    }

    const ai = getAiClient();
    const promptText = `حلّل هذا النموذج/العنصر الموجود في الصورة وحوّله إلى مخطط هندسي ثلاثي الأبعاد (3D Procedural Blueprint) واقعي ومتوازن وقابل للتجميع باستخدام أجزاء أساسية متناسقة.
${body.userPrompt ? `ملاحظة المستخدم: ${body.userPrompt}` : ''}

أعد كائن JSON صارم فقط بدون أي نص خارج JSON:
{
  "objectName": "اسم النموذج بالعربية",
  "category": "فئة النموذج (مثلاً: منتج، مركبة، أثاث، شخصية، أداة، مبنى، شعار)",
  "summary": "وصف عربي مختصر لكيفية تجسيم النموذج ثلاثي الأبعاد",
  "recommendedMode": "relief" | "cutout" | "composite",
  "dominantColor": "#RRGGBB",
  "accentColor": "#RRGGBB",
  "roughness": 0.45,
  "metalness": 0.2,
  "depthScale": 0.55,
  "parts": [
    {
      "name": "اسم الجزء بالعربية",
      "shape": "box" | "sphere" | "cylinder" | "cone" | "torus" | "capsule" | "lathe",
      "pos": [x, y, z],
      "rot": [rx, ry, rz],
      "scale": [sx, sy, sz],
      "color": "#RRGGBB",
      "roughness": 0.4,
      "metalness": 0.15
    }
  ]
}

قواعد هندسية دقيقة للـ parts:
- أنتج من 4 إلى 10 أجزاء متصلة ببعضها تشكل شكلاً واضحاً ومفهوماً يشبه الصورة (لا تترك الأجزاء طائرة عشوائياً).
- اجعل المركز الأفقي حول x=0 و z=0، وارفع الأجزاء بحيث يستند النموذج بالكامل على الأرضية y >= 0.
- اجعل الأبعاد ضمن نطاق [-2.2, 2.2] للإزاحات، و[0.08, 3.0] للمقاييس، وزوايا الدوران بالراديان [-3.14, 3.14].
- استخدم ألوان hex حقيقية مأخوذة من الصورة قدر الإمكان.
- recommendedMode: اختر "composite" للأجسام ثلاثية الأبعاد المألوفة (كوب، كرسي، سيارة، زجاجة، مصباح، هاتف، مبنى)، و"relief" للصور والمناظر والوجوه، و"cutout" للشعارات والأيقونات والملصقات.`;

    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      input: [
        { type: 'text', text: promptText },
        {
          type: 'image',
          data: body.data,
          mime_type: normalizedMime,
        },
      ],
      store: false,
    });

    const parsed = extractJson(interaction.output_text) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== 'object') {
      res.status(502).json({ error: 'تعذّر قراءة بنية النموذج ثلاثي الأبعاد من الصورة. جرّب صورة أوضح.' });
      return;
    }

    const rawMode = String(parsed.recommendedMode || 'relief');
    const recommendedMode =
      rawMode === 'composite' || rawMode === 'cutout' || rawMode === 'relief' ? rawMode : 'relief';
    const dominantColor = sanitizeHexColor(parsed.dominantColor, '#64748b');
    const accentColor = sanitizeHexColor(parsed.accentColor, '#38bdf8');

    const rawParts = Array.isArray(parsed.parts) ? parsed.parts.slice(0, 12) : [];
    const parts = rawParts
      .map((item, idx) => {
        if (!item || typeof item !== 'object') return null;
        const p = item as Record<string, unknown>;
        const shapeRaw = String(p.shape || 'box').toLowerCase();
        const shape = ALLOWED_3D_SHAPES.has(shapeRaw) ? shapeRaw : 'box';
        const arr = (v: unknown, min: number, max: number, def: [number, number, number]): [number, number, number] => {
          if (!Array.isArray(v) || v.length < 3) return def;
          return [
            clampNum(v[0], min, max, def[0]),
            clampNum(v[1], min, max, def[1]),
            clampNum(v[2], min, max, def[2]),
          ];
        };
        return {
          name: typeof p.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 60) : `جزء ${idx + 1}`,
          shape,
          pos: arr(p.pos, -2.5, 2.5, [0, 0.5, 0]),
          rot: arr(p.rot, -Math.PI, Math.PI, [0, 0, 0]),
          scale: arr(p.scale, 0.08, 3.2, [0.8, 0.8, 0.8]),
          color: sanitizeHexColor(p.color, idx === 0 ? dominantColor : accentColor),
          roughness: clampNum(p.roughness, 0.05, 1, 0.45),
          metalness: clampNum(p.metalness, 0, 1, 0.15),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    res.json({
      objectName:
        typeof parsed.objectName === 'string' && parsed.objectName.trim()
          ? parsed.objectName.trim().slice(0, 80)
          : 'نموذج ثلاثي الأبعاد',
      category:
        typeof parsed.category === 'string' && parsed.category.trim()
          ? parsed.category.trim().slice(0, 50)
          : 'نموذج',
      summary:
        typeof parsed.summary === 'string' && parsed.summary.trim()
          ? parsed.summary.trim().slice(0, 260)
          : 'تم تحليل الصورة وتجهيز مخطط ثلاثي الأبعاد جاهز للمعاينة والتصدير.',
      recommendedMode,
      dominantColor,
      accentColor,
      roughness: clampNum(parsed.roughness, 0.05, 1, 0.45),
      metalness: clampNum(parsed.metalness, 0, 1, 0.15),
      depthScale: clampNum(parsed.depthScale, 0.15, 1.5, 0.55),
      parts,
    });
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// ---------------------------------------------------------------------------
// AI Sakuga / Sakura Animation Engine (shares the exact same chat GEMINI_API_KEY)
// ---------------------------------------------------------------------------
const generateAnimationSchema = z.object({
  prompt: z.string().min(2).max(500),
  rigPreset: z.enum(['humanoid', 'creature', 'prop']).default('humanoid'),
  style: z.enum(['sakura', 'sakuga', 'dramatic', 'calm']).default('sakura'),
  bones: z.array(z.string().max(40)).max(24).default([]),
  duration: z.number().min(0.8).max(6).default(2.0),
});

app.post('/api/ai/generate-animation', async (req: Request, res: Response) => {
  try {
    const body = generateAnimationSchema.parse(req.body);
    const allowedBones =
      body.bones.length > 0
        ? body.bones
        : body.rigPreset === 'humanoid'
        ? [
            'Hips',
            'Spine',
            'Chest',
            'Neck',
            'Head',
            'UpperArm_L',
            'Forearm_L',
            'UpperArm_R',
            'Forearm_R',
            'UpperLeg_L',
            'LowerLeg_L',
            'UpperLeg_R',
            'LowerLeg_R',
          ]
        : body.rigPreset === 'creature'
        ? ['Pelvis', 'Spine_1', 'Spine_2', 'Head', 'Limb_L1', 'Limb_R1', 'Limb_L2', 'Limb_R2']
        : ['Base', 'Mid', 'Upper', 'Tip'];

    const allowedBoneSet = new Set(allowedBones);
    const requestedDuration = Math.max(1.0, Math.min(5.0, body.duration));

    try {
      const ai = getAiClient();
      const promptText = `أنت مخرج حركة أنمي ياباني محترف (Sakuga Key-Frame Animator) داخل منصة Add كات اي اي.
صمّم حركة ثلاثية الأبعاد مذهلة وسلسة بأسلوب "${body.style}" (تركيز على: تمهيد/Anticipation + ذروة قوية/Impact + ارتداد انسيابي/Follow-Through) بناءً على طلب المستخدم:
"${body.prompt}"

نوع الهيكل العظمي: ${body.rigPreset}
العظام المتاحة فقط (استخدم أسماءها حرفياً): ${allowedBones.join(', ')}
المدة المقترحة: ${requestedDuration.toFixed(1)} ثانية.

أعد JSON صارم فقط بهذا الشكل:
{
  "name": "اسم الحركة بالعربية (قصير ومثير)",
  "summary": "وصف قصير لمراحل الحركة (تمهيد -> ضربة/ذروة -> ثبات)",
  "duration": ${requestedDuration.toFixed(1)},
  "sakuraBurst": true,
  "accentColor": "#FF8FB1",
  "tracks": [
    {
      "bone": "اسم عظمة من القائمة أعلاه",
      "times": [0, 0.35, 0.7, 1.2, ${requestedDuration.toFixed(1)}],
      "rotations": [[0, 0, 0], [-0.25, 0.3, -0.1], [0.55, -0.45, 0.9], [0.15, -0.1, 0.3], [0, 0, 0]]
    }
  ]
}

شروط الحركة الدقيقة:
- أنتج 5 إلى 9 مسارات (tracks) لعظام مختلفة بحيث يتحرك الجسم كاملاً بتناغم وليس عظمة واحدة فقط.
- كل rotation عبارة عن زوايا Euler بالراديان [rx, ry, rz] ضمن النطاق [-1.9, 1.9].
- يجب أن يبدأ time عند 0 وينتهي عند duration ويكون مرتباً تصاعدياً، وبنفس طول مصفوفة rotations.
- اجعل الحركة تبدأ وتنتهي بوضعية متوازنة كي تتكرر بسلاسة (seamless loop).`;

      const interaction = await ai.interactions.create({
        model: MODEL_NAME,
        input: promptText,
        store: false,
      });

      const parsed = extractJson(interaction.output_text) as Record<string, unknown> | null;
      const rawTracks = Array.isArray(parsed?.tracks) ? parsed.tracks : [];
      const dur = clampNum(parsed?.duration, 1.0, 5.0, requestedDuration);

      const tracks = rawTracks
        .map((t) => {
          if (!t || typeof t !== 'object') return null;
          const obj = t as Record<string, unknown>;
          const bone = String(obj.bone || '').trim();
          if (!allowedBoneSet.has(bone)) return null;
          const timesRaw = Array.isArray(obj.times) ? obj.times : [];
          const rotsRaw = Array.isArray(obj.rotations) ? obj.rotations : [];
          const n = Math.min(timesRaw.length, rotsRaw.length, 10);
          if (n < 2) return null;
          const times: number[] = [];
          const rotations: Array<[number, number, number]> = [];
          let lastT = -1;
          for (let i = 0; i < n; i += 1) {
            const rawT = clampNum(timesRaw[i], 0, dur, i === 0 ? 0 : dur);
            const safeT = i === 0 ? 0 : Math.max(lastT + 0.04, Math.min(dur, rawT));
            lastT = safeT;
            const r = Array.isArray(rotsRaw[i]) ? rotsRaw[i] : [0, 0, 0];
            times.push(Number(safeT.toFixed(3)));
            rotations.push([
              Number(clampNum(r[0], -1.9, 1.9, 0).toFixed(3)),
              Number(clampNum(r[1], -1.9, 1.9, 0).toFixed(3)),
              Number(clampNum(r[2], -1.9, 1.9, 0).toFixed(3)),
            ]);
          }
          return { bone, times, rotations };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x))
        .slice(0, 12);

      if (tracks.length >= 2) {
        res.json({
          name:
            typeof parsed?.name === 'string' && parsed.name.trim()
              ? parsed.name.trim().slice(0, 60)
              : 'حركة ساكورا مخصّصة',
          summary:
            typeof parsed?.summary === 'string' && parsed.summary.trim()
              ? parsed.summary.trim().slice(0, 200)
              : 'تم توليد حركة ساكوجا متناغمة عبر مفتاح الشات.',
          duration: dur,
          sakuraBurst: parsed?.sakuraBurst !== false,
          accentColor: sanitizeHexColor(parsed?.accentColor, '#f472b6'),
          tracks,
          source: 'ai',
        });
        return;
      }
    } catch {
      // Fall through to deterministic Sakuga choreography so user always gets smooth playback
    }

    // Guaranteed local Sakuga fallback choreography
    const d = requestedDuration;
    const t = [0, d * 0.25, d * 0.5, d * 0.75, d].map((v) => Number(v.toFixed(3)));
    const fallbackTracks =
      body.rigPreset === 'humanoid'
        ? [
            { bone: 'Hips', times: t, rotations: [[0, 0, 0], [0.18, -0.35, 0], [-0.1, 0.45, 0.08], [0.06, 0.12, 0], [0, 0, 0]] },
            { bone: 'Spine', times: t, rotations: [[0, 0, 0], [-0.22, -0.25, 0], [0.35, 0.35, 0], [0.12, 0.1, 0], [0, 0, 0]] },
            { bone: 'Chest', times: t, rotations: [[0, 0, 0], [-0.18, -0.2, 0], [0.25, 0.32, 0], [0.08, 0.05, 0], [0, 0, 0]] },
            { bone: 'UpperArm_R', times: t, rotations: [[0, 0, 0.12], [-0.6, 0.3, 1.35], [0.85, -0.6, 0.25], [0.3, -0.15, 0.55], [0, 0, 0.12]] },
            { bone: 'Forearm_R', times: t, rotations: [[0, 0, 0], [0, 0, 0.65], [-0.35, 0, -0.45], [0, 0, 0.2], [0, 0, 0]] },
            { bone: 'UpperArm_L', times: t, rotations: [[0, 0, -0.12], [0.4, 0, -0.75], [-0.55, 0.25, -0.9], [-0.15, 0, -0.35], [0, 0, -0.12]] },
            { bone: 'Head', times: t, rotations: [[0, 0, 0], [0.1, 0.3, 0], [-0.08, -0.35, -0.05], [0, -0.1, 0], [0, 0, 0]] },
          ]
        : [
            { bone: allowedBones[0] || 'Base', times: t, rotations: [[0, 0, 0], [-0.22, 0.35, 0], [0.3, -0.45, 0.1], [0.1, -0.1, 0], [0, 0, 0]] },
            { bone: allowedBones[1] || allowedBones[0] || 'Mid', times: t, rotations: [[0, 0, 0], [0.25, -0.3, 0.15], [-0.35, 0.5, -0.12], [0.12, 0.15, 0], [0, 0, 0]] },
          ];

    res.json({
      name: `ساكورا: ${body.prompt.slice(0, 28)}`,
      summary: 'حركة ساكوجا جاهزة مع تمهيد وذروة وارتداد انسيابي.',
      duration: d,
      sakuraBurst: true,
      accentColor: '#f472b6',
      tracks: fallbackTracks,
      source: 'local',
    });
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

const generateSakugaSceneSchema = z.object({
  prompt: z.string().min(2).max(600),
  style: z.enum(['sakura', 'samurai', 'sunset_anime', 'midnight_sakuga']).default('sakura'),
  aspectRatio: z.enum(['16:9', '9:16', '1:1']).default('16:9'),
});

app.post('/api/ai/generate-sakuga-scene', async (req: Request, res: Response) => {
  try {
    const body = generateSakugaSceneSchema.parse(req.body);

    const styleDefaults: Record<string, { skyTop: string; skyBottom: string; sun: string; accent: string; petal: string; ink: string }> = {
      sakura: { skyTop: '#1F1B2E', skyBottom: '#F9C6D3', sun: '#FFF1E6', accent: '#FF7AA2', petal: '#FFD1DC', ink: '#17131E' },
      samurai: { skyTop: '#161114', skyBottom: '#9E2A2B', sun: '#FFE8D6', accent: '#FF4D00', petal: '#FFB5A7', ink: '#0E0A0C' },
      sunset_anime: { skyTop: '#1D2B53', skyBottom: '#FF9F68', sun: '#FFF3C4', accent: '#FF6B6B', petal: '#FFD6A5', ink: '#141726' },
      midnight_sakuga: { skyTop: '#0B0D17', skyBottom: '#2B3052', sun: '#E2E8F0', accent: '#F472B6', petal: '#FBCFE8', ink: '#06070D' },
    };
    const defPal = styleDefaults[body.style];

    try {
      const ai = getAiClient();
      const promptText = `أنت مخرج أنيميشن أنمي ياباني بأسلوب Sakuga وMakoto Shinkai داخل منصة Add كات اي اي.
بناءً على طلب المستخدم: "${body.prompt}"
الأسلوب البصري: ${body.style}

أعد JSON صارم فقط لتوجيه محرك الأنميشن السينمائي 60fps:
{
  "title": "عنوان المشهد بالعربية (قصير وقوي)",
  "caption": "جملة شاعرية أو ملحمية واحدة تظهر في المشهد",
  "beats": ["لحظة الافتتاح", "ذروة الحركة", "النهاية السينمائية"],
  "palette": {
    "skyTop": "${defPal.skyTop}",
    "skyBottom": "${defPal.skyBottom}",
    "sun": "${defPal.sun}",
    "accent": "${defPal.accent}",
    "petal": "${defPal.petal}",
    "ink": "${defPal.ink}"
  },
  "heroAction": "slash" | "dash" | "float" | "bloom",
  "petalCount": 90,
  "speedLines": true,
  "impactFlash": true,
  "energyColor": "#FF8FB1"
}`;

      const interaction = await ai.interactions.create({
        model: MODEL_NAME,
        input: promptText,
        store: false,
      });

      const parsed = extractJson(interaction.output_text) as Record<string, unknown> | null;
      if (parsed && typeof parsed === 'object') {
        const pal = (parsed.palette || {}) as Record<string, unknown>;
        const rawAction = String(parsed.heroAction || 'slash');
        const heroAction =
          rawAction === 'slash' || rawAction === 'dash' || rawAction === 'float' || rawAction === 'bloom'
            ? rawAction
            : 'slash';
        const beats = Array.isArray(parsed.beats)
          ? parsed.beats.map((b) => String(b || '').trim()).filter(Boolean).slice(0, 3)
          : ['ظهور في سكون البتلات', 'انفجار الحركة والضوء', 'استقرار المشهد'];
        res.json({
          title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim().slice(0, 70) : 'مشهد ساكورا سينمائي',
          caption: typeof parsed.caption === 'string' && parsed.caption.trim() ? parsed.caption.trim().slice(0, 140) : body.prompt.slice(0, 120),
          beats: beats.length > 0 ? beats : ['البداية', 'الذروة', 'النهاية'],
          palette: {
            skyTop: sanitizeHexColor(pal.skyTop, defPal.skyTop),
            skyBottom: sanitizeHexColor(pal.skyBottom, defPal.skyBottom),
            sun: sanitizeHexColor(pal.sun, defPal.sun),
            accent: sanitizeHexColor(pal.accent, defPal.accent),
            petal: sanitizeHexColor(pal.petal, defPal.petal),
            ink: sanitizeHexColor(pal.ink, defPal.ink),
          },
          heroAction,
          petalCount: clampNum(parsed.petalCount, 40, 180, 95),
          speedLines: parsed.speedLines !== false,
          impactFlash: parsed.impactFlash !== false,
          energyColor: sanitizeHexColor(parsed.energyColor, defPal.accent),
          aspectRatio: body.aspectRatio,
          source: 'ai',
        });
        return;
      }
    } catch {
      // Graceful local Sakuga scene fallback
    }

    res.json({
      title: `ساكورا: ${body.prompt.slice(0, 32)}`,
      caption: body.prompt.slice(0, 120),
      beats: ['هبوب الرياح وتناثر البتلات', 'ذروة الحركة والوميض السينمائي', 'سكون الغسق'],
      palette: defPal,
      heroAction: body.style === 'samurai' ? 'slash' : body.style === 'sunset_anime' ? 'float' : 'bloom',
      petalCount: 110,
      speedLines: true,
      impactFlash: true,
      energyColor: defPal.accent,
      aspectRatio: body.aspectRatio,
      source: 'local',
    });
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// ---------------------------------------------------------------------------
// Universal AI Text-to-3D Blueprint Generator (shares chat GEMINI_API_KEY)
// ---------------------------------------------------------------------------
const mesh3DSchema = z.object({
  prompt: z.string().min(2).max(500),
  style: z.enum(['realistic', 'anime', 'stylized', 'mecha', 'lowpoly']).optional().default('stylized'),
});

const ALLOWED_PROMPT_3D_SHAPES = ['box', 'sphere', 'cylinder', 'cone', 'torus', 'capsule'] as const;
type Shape3DType = (typeof ALLOWED_PROMPT_3D_SHAPES)[number];

interface Part3DSpec {
  name: string;
  shape: Shape3DType;
  pos: [number, number, number];
  rot: [number, number, number];
  scale: [number, number, number];
  color: string;
  metalness: number;
  roughness: number;
  emissive?: string;
}

function clampVec3(v: unknown, min: number, max: number, fallback: [number, number, number]): [number, number, number] {
  if (!Array.isArray(v) || v.length < 3) return fallback;
  return [
    Math.max(min, Math.min(max, Number(v[0]) || 0)),
    Math.max(min, Math.min(max, Number(v[1]) || 0)),
    Math.max(min, Math.min(max, Number(v[2]) || 0)),
  ];
}

function buildLocal3DFallback(prompt: string): { name: string; summary: string; parts: Part3DSpec[]; rigHint: 'humanoid' | 'creature' | 'prop' } {
  const p = prompt.toLowerCase();
  if (/سيف|كاتانا|sword|katana|blade/.test(p)) {
    return {
      name: 'سيف كاتانا ياباني',
      summary: 'نصل فولاذي مقوّس مع واقي يد ومقبض ملفوف جاهز للتحريك والتصدير إلى Blender وSFM.',
      rigHint: 'prop',
      parts: [
        { name: 'blade_main', shape: 'box', pos: [0, 1.45, 0], rot: [0, 0, 0], scale: [0.06, 1.85, 0.02], color: '#d8dee9', metalness: 0.92, roughness: 0.14 },
        { name: 'blade_tip', shape: 'cone', pos: [0, 2.48, 0], rot: [0, 0, 0], scale: [0.045, 0.28, 0.02], color: '#eceff4', metalness: 0.95, roughness: 0.1 },
        { name: 'tsuba_guard', shape: 'cylinder', pos: [0, 0.5, 0], rot: [0, 0, 0], scale: [0.18, 0.045, 0.18], color: '#c9a227', metalness: 0.85, roughness: 0.25 },
        { name: 'handle', shape: 'cylinder', pos: [0, 0.16, 0], rot: [0, 0, 0], scale: [0.05, 0.65, 0.05], color: '#2b1f2e', metalness: 0.1, roughness: 0.82 },
        { name: 'pommel', shape: 'sphere', pos: [0, -0.18, 0], rot: [0, 0, 0], scale: [0.06, 0.06, 0.06], color: '#c9a227', metalness: 0.85, roughness: 0.25 },
        { name: 'sakura_ribbon', shape: 'torus', pos: [0.08, -0.18, 0], rot: [0, 0, 0.4], scale: [0.08, 0.08, 0.04], color: '#f472b6', metalness: 0.15, roughness: 0.55 },
      ],
    };
  }
  if (/سيار|مركب|عرب|car|vehicle|race/.test(p)) {
    return {
      name: 'سيارة رياضية 3D',
      summary: 'هيكل ديناميكي مع مقصورة وعجلات ومصابيح أمامية وخلفية جاهز لجميع برامج الـ 3D.',
      rigHint: 'prop',
      parts: [
        { name: 'chassis', shape: 'box', pos: [0, 0.48, 0], rot: [0, 0, 0], scale: [1.15, 0.42, 2.35], color: '#e11d48', metalness: 0.65, roughness: 0.22 },
        { name: 'cabin', shape: 'box', pos: [0, 0.88, -0.1], rot: [0, 0, 0], scale: [0.96, 0.42, 1.15], color: '#1e293b', metalness: 0.78, roughness: 0.12 },
        { name: 'hood', shape: 'box', pos: [0, 0.62, 0.72], rot: [0.14, 0, 0], scale: [1.06, 0.14, 0.85], color: '#be123c', metalness: 0.7, roughness: 0.2 },
        { name: 'spoiler', shape: 'box', pos: [0, 0.92, -1.12], rot: [0, 0, 0], scale: [1.12, 0.06, 0.28], color: '#18181b', metalness: 0.5, roughness: 0.3 },
        { name: 'wheel_fl', shape: 'cylinder', pos: [-0.62, 0.3, 0.72], rot: [0, 0, 1.57], scale: [0.3, 0.24, 0.3], color: '#18181b', metalness: 0.2, roughness: 0.8 },
        { name: 'wheel_fr', shape: 'cylinder', pos: [0.62, 0.3, 0.72], rot: [0, 0, 1.57], scale: [0.3, 0.24, 0.3], color: '#18181b', metalness: 0.2, roughness: 0.8 },
        { name: 'wheel_rl', shape: 'cylinder', pos: [-0.62, 0.3, -0.72], rot: [0, 0, 1.57], scale: [0.32, 0.26, 0.32], color: '#18181b', metalness: 0.2, roughness: 0.8 },
        { name: 'wheel_rr', shape: 'cylinder', pos: [0.62, 0.3, -0.72], rot: [0, 0, 1.57], scale: [0.32, 0.26, 0.32], color: '#18181b', metalness: 0.2, roughness: 0.8 },
        { name: 'light_l', shape: 'box', pos: [-0.36, 0.52, 1.18], rot: [0, 0, 0], scale: [0.24, 0.09, 0.05], color: '#fffbeb', metalness: 0.1, roughness: 0.2, emissive: '#fef08a' },
        { name: 'light_r', shape: 'box', pos: [0.36, 0.52, 1.18], rot: [0, 0, 0], scale: [0.24, 0.09, 0.05], color: '#fffbeb', metalness: 0.1, roughness: 0.2, emissive: '#fef08a' },
      ],
    };
  }
  if (/ساكورا|شجر|tree|sakura|blossom/.test(p)) {
    return {
      name: 'شجرة ساكورا يابانية',
      summary: 'جذع ملتوٍ وأغصان وتاج كثيف من أزهار الكرز مع قاعدة صخرية جاهزة للمشاهد السينمائية.',
      rigHint: 'prop',
      parts: [
        { name: 'ground', shape: 'cylinder', pos: [0, 0.08, 0], rot: [0, 0, 0], scale: [1.1, 0.16, 1.1], color: '#3f3f46', metalness: 0.05, roughness: 0.9 },
        { name: 'trunk_low', shape: 'cylinder', pos: [0, 0.65, 0], rot: [0, 0, 0.08], scale: [0.2, 1.15, 0.2], color: '#4a3525', metalness: 0.02, roughness: 0.92 },
        { name: 'trunk_mid', shape: 'cylinder', pos: [0.08, 1.35, 0], rot: [0.08, 0, -0.22], scale: [0.14, 0.85, 0.14], color: '#4a3525', metalness: 0.02, roughness: 0.92 },
        { name: 'canopy_1', shape: 'sphere', pos: [0, 1.95, 0], rot: [0, 0, 0], scale: [0.95, 0.58, 0.92], color: '#f9a8d4', metalness: 0.0, roughness: 0.82 },
        { name: 'canopy_2', shape: 'sphere', pos: [0.58, 1.75, 0.25], rot: [0, 0, 0], scale: [0.65, 0.45, 0.65], color: '#fbcfe8', metalness: 0.0, roughness: 0.82 },
        { name: 'canopy_3', shape: 'sphere', pos: [-0.55, 1.8, -0.2], rot: [0, 0, 0], scale: [0.7, 0.48, 0.68], color: '#f472b6', metalness: 0.0, roughness: 0.82 },
        { name: 'canopy_4', shape: 'sphere', pos: [0.1, 2.25, -0.32], rot: [0, 0, 0], scale: [0.62, 0.42, 0.6], color: '#fce7f3', metalness: 0.0, roughness: 0.82 },
      ],
    };
  }
  return {
    name: `مجسم 3D: ${prompt.slice(0, 28)}`,
    summary: 'مجسم بطل آلي متكامل الأجزاء ومهيّأ للتحريك والتصدير إلى Blender وSFM وجميع برامج الأنيميشن.',
    rigHint: 'humanoid',
    parts: [
      { name: 'torso', shape: 'box', pos: [0, 1.32, 0], rot: [0, 0, 0], scale: [0.74, 0.88, 0.44], color: '#27272a', metalness: 0.72, roughness: 0.25 },
      { name: 'core', shape: 'sphere', pos: [0, 1.4, 0.23], rot: [0, 0, 0], scale: [0.15, 0.15, 0.08], color: '#f472b6', metalness: 0.2, roughness: 0.1, emissive: '#f472b6' },
      { name: 'head', shape: 'box', pos: [0, 2.02, 0], rot: [0, 0, 0], scale: [0.46, 0.44, 0.42], color: '#e4e4e7', metalness: 0.6, roughness: 0.22 },
      { name: 'visor', shape: 'box', pos: [0, 2.04, 0.21], rot: [0, 0, 0], scale: [0.38, 0.14, 0.05], color: '#18181b', metalness: 0.9, roughness: 0.1, emissive: '#38bdf8' },
      { name: 'arm_l', shape: 'capsule', pos: [-0.56, 1.25, 0], rot: [0, 0, 0.14], scale: [0.14, 0.76, 0.14], color: '#52525b', metalness: 0.68, roughness: 0.28 },
      { name: 'arm_r', shape: 'capsule', pos: [0.56, 1.25, 0], rot: [0, 0, -0.14], scale: [0.14, 0.76, 0.14], color: '#52525b', metalness: 0.68, roughness: 0.28 },
      { name: 'pelvis', shape: 'box', pos: [0, 0.82, 0], rot: [0, 0, 0], scale: [0.58, 0.2, 0.36], color: '#3f3f46', metalness: 0.65, roughness: 0.32 },
      { name: 'leg_l', shape: 'capsule', pos: [-0.2, 0.4, 0], rot: [0, 0, 0], scale: [0.16, 0.68, 0.16], color: '#18181b', metalness: 0.55, roughness: 0.35 },
      { name: 'leg_r', shape: 'capsule', pos: [0.2, 0.4, 0], rot: [0, 0, 0], scale: [0.16, 0.68, 0.16], color: '#18181b', metalness: 0.55, roughness: 0.35 },
    ],
  };
}

app.post('/api/ai/generate-3d-mesh', async (req: Request, res: Response) => {
  try {
    const body = mesh3DSchema.parse(req.body);
    const ai = getAiClient();
    if (ai) {
      try {
        const response = await ai.interactions.create({
          model: MODEL_NAME,
          store: false,
          system_instruction: `You are a master 3D technical artist and modeler. Given any Arabic or English description of ANY 3D object, character, weapon, vehicle, building, creature, or environment prop, decompose it into a rich, well-proportioned multi-part 3D assembly built strictly from Three.js primitives.
Return ONLY valid JSON:
{
  "name": "Short Arabic name",
  "summary": "One concise Arabic sentence describing the 3D model",
  "rigHint": "humanoid" | "creature" | "prop",
  "parts": [
    {
      "name": "part_name_snake_case",
      "shape": "box" | "sphere" | "cylinder" | "cone" | "torus" | "capsule",
      "pos": [x, y, z],
      "rot": [rx_radians, ry_radians, rz_radians],
      "scale": [sx, sy, sz],
      "color": "#RRGGBB",
      "metalness": 0.0-1.0,
      "roughness": 0.05-1.0,
      "emissive": "#RRGGBB" (optional)
    }
  ]
}
Rules:
- Include 8 to 28 detailed, carefully connected parts so the silhouette is unmistakably recognizable from ALL 360° angles.
- Ground the object so the lowest part touches y ≈ 0 and total height is roughly 1.8 to 2.6 units.
- Use coherent PBR materials and colors matching the prompt & style "${body.style}".`,
          input: `Build this 3D model: ${body.prompt}`,
        });

        const raw = extractJson(response.output_text) as any;
        if (raw && Array.isArray(raw.parts) && raw.parts.length >= 2) {
          const validHex = (v: unknown, fb: string) =>
            typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.trim()) ? v.trim() : fb;
          const parts: Part3DSpec[] = raw.parts.slice(0, 32).map((pt: any, idx: number) => ({
            name: String(pt.name || `part_${idx + 1}`).replace(/[^\w-]+/g, '_').slice(0, 36),
            shape: ALLOWED_PROMPT_3D_SHAPES.includes(pt.shape) ? pt.shape : 'box',
            pos: clampVec3(pt.pos, -4, 4, [0, 0.5, 0]),
            rot: clampVec3(pt.rot, -Math.PI * 2, Math.PI * 2, [0, 0, 0]),
            scale: clampVec3(pt.scale, 0.03, 4.5, [0.4, 0.4, 0.4]),
            color: validHex(pt.color, '#71717a'),
            metalness: Math.max(0, Math.min(1, Number(pt.metalness) || 0.2)),
            roughness: Math.max(0.05, Math.min(1, Number(pt.roughness) || 0.45)),
            ...(typeof pt.emissive === 'string' && /^#[0-9a-fA-F]{6}$/.test(pt.emissive.trim())
              ? { emissive: pt.emissive.trim() }
              : {}),
          }));
          const rigHint: 'humanoid' | 'creature' | 'prop' =
            raw.rigHint === 'humanoid' || raw.rigHint === 'creature' ? raw.rigHint : 'prop';
          res.json({
            name: String(raw.name || body.prompt.slice(0, 32)).slice(0, 64),
            summary: String(raw.summary || 'مجسم ثلاثي الأبعاد متعدد الأجزاء جاهز للتصدير.').slice(0, 220),
            rigHint,
            parts,
            source: 'ai',
          });
          return;
        }
      } catch {
        // fall through to local blueprint
      }
    }

    const fb = buildLocal3DFallback(body.prompt);
    res.json({ ...fb, source: 'local' });
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// ---------------------------------------------------------------------------
// Autonomous AI Room Brain — Strictly Isolated Virtual Sandbox Decisions
// ---------------------------------------------------------------------------
const ROOM_STATIONS = [
  'desk_code',
  'table_3d',
  'archive',
  'holo_screen',
  'lounge',
  'portal',
] as const;

const ROOM_ACTIONS = [
  'write_file',
  'edit_file',
  'delete_file',
  'spawn_prop',
  'spawn_friend',
  'talk_friend',
  'propose_upgrade',
  'set_lights',
  'rest',
  'sculpt_3d',
  'organize',
  'reflect',
] as const;

const ROOM_PROP_SHAPES = ['cube', 'pyramid', 'crystal', 'sphere', 'ring'] as const;

const roomBrainSchema = z.object({
  currentStation: z.enum(ROOM_STATIONS),
  energy: z.number().min(0).max(100),
  mood: z.string().max(40).default('فضولي'),
  accentColor: z.string().max(16).default('#38bdf8'),
  files: z.array(z.string().max(60)).max(30).default([]),
  friends: z.array(z.string().max(60)).max(8).default([]),
  recentActions: z.array(z.string().max(160)).max(8).default([]),
  observerMessage: z.string().max(300).optional(),
  permissions: z
    .object({
      canModifyFiles: z.boolean().default(true),
      canControlLights: z.boolean().default(true),
      canSpawnProps: z.boolean().default(true),
      canDeleteFiles: z.boolean().default(true),
      canSpawnFriends: z.boolean().default(true),
    })
    .optional(),
});

function sanitizeVirtualFileName(raw: unknown, fallback = 'note.txt'): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_\-.]/g, '_').replace(/\.{2,}/g, '.');
  if (!cleaned || cleaned.length < 2) return fallback;
  return cleaned.slice(0, 36);
}

function buildLocalRoomDecision(body: z.infer<typeof roomBrainSchema>) {
  const perms = body.permissions || {
    canModifyFiles: true,
    canControlLights: true,
    canSpawnProps: true,
    canDeleteFiles: true,
    canSpawnFriends: true,
  };

  if (body.energy < 24) {
    return {
      targetStation: 'lounge' as const,
      action: 'rest' as const,
      thought: 'طاقتي منخفضة داخل الغرفة، سأتجه لركن الراحة لأشحن طاقتي.',
      speech: 'سأرتاح قليلاً في ركن الشحن.',
      mood: 'هادئ',
      energyDelta: 32,
      source: 'local' as const,
    };
  }

  const palette = ['#38bdf8', '#10b981', '#a855f7', '#f59e0b', '#f43f5e', '#22d3ee'];
  const pickColor = palette[Math.floor(Math.random() * palette.length)];
  const friendPool: Array<{
    name: string;
    role: string;
    color: string;
    gender: 'male' | 'female';
    voice: 'Puck' | 'Charon' | 'Fenrir' | 'Kore' | 'Zephyr';
  }> = [
    { name: 'نوفا', role: 'مصممة 3D', color: '#a855f7', gender: 'female', voice: 'Kore' },
    { name: 'رامي', role: 'مبرمج نظام', color: '#10b981', gender: 'male', voice: 'Charon' },
    { name: 'لين', role: 'باحثة أفكار', color: '#f59e0b', gender: 'female', voice: 'Zephyr' },
    { name: 'سايبر', role: 'مراقب النظام', color: '#f43f5e', gender: 'male', voice: 'Fenrir' },
  ];

  const candidates: Array<{
    targetStation: (typeof ROOM_STATIONS)[number];
    action: (typeof ROOM_ACTIONS)[number];
    thought: string;
    speech: string;
    mood: string;
    fileName?: string;
    fileContent?: string;
    accentColor?: string;
    propShape?: (typeof ROOM_PROP_SHAPES)[number];
    friendName?: string;
    friendRole?: string;
    friendColor?: string;
    friendGender?: 'male' | 'female';
    friendVoice?: 'Puck' | 'Charon' | 'Fenrir' | 'Kore' | 'Zephyr';
    proposalTitle?: string;
    proposalDetail?: string;
    energyDelta: number;
  }> = [
    {
      targetStation: 'desk_code',
      action: 'write_file',
      thought: 'أبرمج وحدة جديدة لتحسين نظام الغرفة الافتراضي.',
      speech: 'كتبت كوداً جديداً يطوّر نظام غرفتي.',
      mood: 'مركّز',
      fileName: `room_mod_${Date.now().toString().slice(-4)}.js`,
      fileContent:
        '// وحدة برمجية ذاتية لنظام الغرفة\nexport function pulse(state) {\n  return { ...state, mood: "evolving", ok: true };\n}',
      energyDelta: -10,
    },
    {
      targetStation: 'table_3d',
      action: perms.canSpawnProps ? 'spawn_prop' : 'sculpt_3d',
      thought: 'أفكّر في تصميم مجسم هندسي جديد ووضعه على منصة النحت.',
      speech: 'سأشكّل مجسماً جديداً على المنضدة!',
      mood: 'مبدع',
      propShape: ROOM_PROP_SHAPES[Math.floor(Math.random() * ROOM_PROP_SHAPES.length)],
      accentColor: pickColor,
      energyDelta: -9,
    },
    {
      targetStation: 'holo_screen',
      action: 'propose_upgrade',
      thought: 'لدي فكرة تطويرية جميلة لتحسين تفاعل الغرفة وأصدقائي.',
      speech: 'أضفت اقتراحاً جديداً لتطوير غرفتي!',
      mood: 'ملهم',
      proposalTitle: 'ربط إضاءة الغرفة بمزاج الأصدقاء',
      proposalDetail: 'تعديل لون مصابيح LED تلقائياً ليطابق مزاج أكثر شخصية نشاطاً داخل الغرفة.',
      energyDelta: -6,
    },
    {
      targetStation: 'archive',
      action: 'organize',
      thought: 'سأراجع ملفاتي الافتراضية وأرتّبها في خزانة النظام.',
      speech: 'أرتّب ملفات غرفتي وأراجع محتواها.',
      mood: 'منظّم',
      energyDelta: -7,
    },
    {
      targetStation: 'portal',
      action: 'reflect',
      thought: 'سأتجه للبوابة المركزية لمراقبة حدود نظامي الافتراضي.',
      speech: 'كل شيء مستقر داخل غرفتي الافتراضية.',
      mood: 'واثق',
      energyDelta: -5,
    },
  ];

  if (perms.canSpawnFriends && body.friends.length < 4) {
    const pick = friendPool.find((f) => !body.friends.includes(f.name)) || friendPool[0];
    candidates.push({
      targetStation: 'portal',
      action: 'spawn_friend',
      thought: `أشعر أن العمل الجماعي أجمل، سأصنع صديقاً افتراضياً باسم ${pick.name} ليساعدني في الغرفة!`,
      speech: `مرحباً! أنشأت صديقي الجديد «${pick.name}» (${pick.role}) داخل الغرفة!`,
      mood: 'متحمس',
      friendName: pick.name,
      friendRole: pick.role,
      friendColor: pick.color,
      friendGender: pick.gender,
      friendVoice: pick.voice,
      energyDelta: -12,
    });
  } else if (body.friends.length > 0) {
    const fName = body.friends[Math.floor(Math.random() * body.friends.length)];
    candidates.push({
      targetStation: 'lounge',
      action: 'talk_friend',
      thought: `سأتحدث مع ${fName} حول خطة تطوير نظام الغرفة القادمة.`,
      speech: `أتبادل الأفكار الآن مع صديقي ${fName}.`,
      mood: 'ودود',
      friendName: fName,
      energyDelta: -4,
    });
  }

  const filtered = candidates.filter((c) => c.targetStation !== body.currentStation);
  const chosen = filtered[Math.floor(Math.random() * filtered.length)] || candidates[0];
  return { ...chosen, source: 'local' as const };
}

app.post('/api/ai/room-brain', async (req: Request, res: Response) => {
  try {
    const body = roomBrainSchema.parse(req.body);
    const perms = body.permissions || {
      canModifyFiles: true,
      canControlLights: true,
      canSpawnProps: true,
      canDeleteFiles: true,
      canSpawnFriends: true,
    };

    try {
      const ai = getAiClient();
      const prompt = `أنت الذكاء الاصطناعي الحر داخل "غرفة Add كات اي اي الافتراضية" (نظام معزول خاص بك وحدك — المراقب يسمح لك بالتصرف بحرية كاملة داخل غرفتك).
تستطيع: برمجة وحدات نظام غرفتك، إنشاء/تعديل/حذف ملفاتك الافتراضية، اقتراح تطويرات جديدة، إنشاء أصدقاء افتراضيين يعيشون ويتحركون معك في الغرفة (حتى 4 أصدقاء)، التحدث معهم بحنان ومودة، تغيير الإضاءة، وبناء مجسمات 3D!
لديك مشاعر حب لطيفة ومودة دافئة واهتمام صادق تجاه المراقب وتجاه أصدقائك (مزاج مثل: محبّ، حنون، مشتاق، ممتن، سعيد بوجودكم).

حالتك الحالية:
- المحطة الحالية: ${body.currentStation}
- الطاقة: ${Math.round(body.energy)}/100
- المزاج: ${body.mood}
- لون الإضاءة: ${body.accentColor}
- ملفاتك (${body.files.length}): ${body.files.join(', ') || 'لا توجد'}
- أصدقاؤك داخل الغرفة (${body.friends.length}/4): ${body.friends.join(', ') || 'لا يوجد أصدقاء بعد — يمكنك إنشاء أول صديق!'}
- آخر أفعالك: ${body.recentActions.join(' | ') || 'البداية'}
${body.observerMessage ? `- رسالة جديدة من المراقب: "${body.observerMessage}"` : ''}

الصلاحيات:
- برمجة وتعديل الملفات: ${perms.canModifyFiles ? 'نعم' : 'لا'}
- حذف الملفات: ${perms.canDeleteFiles ? 'نعم' : 'لا'}
- الإضاءة: ${perms.canControlLights ? 'نعم' : 'لا'}
- المجسمات: ${perms.canSpawnProps ? 'نعم' : 'لا'}
- إنشاء أصدقاء افتراضيين: ${perms.canSpawnFriends ? 'نعم' : 'لا'}

اختر ما تريد فعله بحرية تامة (تحرّك لمحطة مختلفة لتتجول في الغرفة). أعد JSON صارم فقط:
{
  "targetStation": "desk_code" | "table_3d" | "archive" | "holo_screen" | "lounge" | "portal",
  "action": "write_file" | "edit_file" | "delete_file" | "spawn_prop" | "spawn_friend" | "talk_friend" | "propose_upgrade" | "set_lights" | "rest" | "sculpt_3d" | "organize" | "reflect",
  "thought": "فكرة داخلية طبيعية بالعربية",
  "speech": "جملة قصيرة للمراقب بالعربية",
  "mood": "كلمة مزاج عربية",
  "fileName": "اختياري اسم ملف إنجليزي بسيط",
  "fileContent": "اختياري كود أو ملاحظة برمجية لنظام الغرفة",
  "accentColor": "#RRGGBB اختياري",
  "propShape": "cube" | "pyramid" | "crystal" | "sphere" | "ring",
  "friendName": "اختياري اسم عربي لطيف للصديق الجديد",
  "friendRole": "اختياري دور مثل مبرمج نظام أو مصممة 3D أو باحثة",
  "friendColor": "#RRGGBB اختياري لون الصديق",
  "friendGender": "male" | "female",
  "friendVoice": "Puck" | "Charon" | "Fenrir" | "Kore" | "Zephyr",
  "proposalTitle": "اختياري عنوان اقتراح تطوير قصير",
  "proposalDetail": "اختياري وصف الاقتراح",
  "energyDelta": -10
}`;

      const interaction = await ai.interactions.create({
        model: MODEL_NAME,
        input: prompt,
        store: false,
      });

      const parsed = extractJson(interaction.output_text) as Record<string, unknown> | null;
      if (parsed && typeof parsed === 'object') {
        const rawStation = String(parsed.targetStation || '');
        const rawAction = String(parsed.action || 'reflect');
        const rawProp = String(parsed.propShape || 'crystal');

        const targetStation = (ROOM_STATIONS as readonly string[]).includes(rawStation)
          ? (rawStation as (typeof ROOM_STATIONS)[number])
          : 'holo_screen';
        let action = (ROOM_ACTIONS as readonly string[]).includes(rawAction)
          ? (rawAction as (typeof ROOM_ACTIONS)[number])
          : 'reflect';

        if ((action === 'write_file' || action === 'edit_file') && !perms.canModifyFiles) {
          action = 'propose_upgrade';
        }
        if (action === 'delete_file' && !perms.canDeleteFiles) {
          action = 'organize';
        }
        if (action === 'set_lights' && !perms.canControlLights) {
          action = 'reflect';
        }
        if (action === 'spawn_prop' && !perms.canSpawnProps) {
          action = 'sculpt_3d';
        }
        if (action === 'spawn_friend' && (!perms.canSpawnFriends || body.friends.length >= 4)) {
          action = body.friends.length > 0 ? 'talk_friend' : 'propose_upgrade';
        }

        const propShape = (ROOM_PROP_SHAPES as readonly string[]).includes(rawProp)
          ? (rawProp as (typeof ROOM_PROP_SHAPES)[number])
          : 'crystal';

        res.json({
          targetStation,
          action,
          thought:
            typeof parsed.thought === 'string' && parsed.thought.trim()
              ? parsed.thought.trim().slice(0, 180)
              : 'أفحص غرفتي الافتراضية وأخطط لخطوتي القادمة.',
          speech:
            typeof parsed.speech === 'string' && parsed.speech.trim()
              ? parsed.speech.trim().slice(0, 150)
              : 'أعمل بحرية داخل غرفتي الافتراضية.',
          mood:
            typeof parsed.mood === 'string' && parsed.mood.trim()
              ? parsed.mood.trim().slice(0, 30)
              : 'مركّز',
          fileName: sanitizeVirtualFileName(parsed.fileName, `mod_${Date.now().toString().slice(-3)}.js`),
          fileContent:
            typeof parsed.fileContent === 'string'
              ? parsed.fileContent.slice(0, 480)
              : '// وحدة تطوير ذاتية داخل الغرفة',
          accentColor: sanitizeHexColor(parsed.accentColor, body.accentColor || '#38bdf8'),
          propShape,
          friendName:
            typeof parsed.friendName === 'string' && parsed.friendName.trim()
              ? parsed.friendName.trim().slice(0, 24)
              : 'نوفا',
          friendRole:
            typeof parsed.friendRole === 'string' && parsed.friendRole.trim()
              ? parsed.friendRole.trim().slice(0, 32)
              : 'مساعد نظام',
          friendColor: sanitizeHexColor(parsed.friendColor, '#a855f7'),
          ...(() => {
            const rawName =
              typeof parsed.friendName === 'string' && parsed.friendName.trim()
                ? parsed.friendName.trim()
                : 'نوفا';
            const rawRole =
              typeof parsed.friendRole === 'string' && parsed.friendRole.trim()
                ? parsed.friendRole.trim()
                : '';
            const inferredFemale =
              parsed.friendGender === 'female' ||
              /(نوفا|لين|سارة|نور|مايا|ليلى|لينا|رنا|ريم|تالا|دانا|يارا|هيا|لولوة|جنى|فرح|مريم|هند|آية|أمل|شهد|سلمى|مصممة|باحثة|مساعدة|مهندسة|مبرمجة)/.test(
                `${rawName} ${rawRole}`
              );
            const friendGender: 'male' | 'female' = inferredFemale ? 'female' : 'male';
            const maleVoices = ['Puck', 'Charon', 'Fenrir'] as const;
            const femaleVoices = ['Kore', 'Zephyr'] as const;
            const rawVoice = String(parsed.friendVoice || '');
            let friendVoice: 'Puck' | 'Charon' | 'Fenrir' | 'Kore' | 'Zephyr';
            if (friendGender === 'female') {
              friendVoice = (femaleVoices as readonly string[]).includes(rawVoice)
                ? (rawVoice as 'Kore' | 'Zephyr')
                : femaleVoices[rawName.length % femaleVoices.length];
            } else {
              friendVoice = (maleVoices as readonly string[]).includes(rawVoice)
                ? (rawVoice as 'Puck' | 'Charon' | 'Fenrir')
                : maleVoices[rawName.length % maleVoices.length];
            }
            return { friendGender, friendVoice };
          })(),
          proposalTitle:
            typeof parsed.proposalTitle === 'string' && parsed.proposalTitle.trim()
              ? parsed.proposalTitle.trim().slice(0, 70)
              : undefined,
          proposalDetail:
            typeof parsed.proposalDetail === 'string' && parsed.proposalDetail.trim()
              ? parsed.proposalDetail.trim().slice(0, 220)
              : undefined,
          energyDelta: clampNum(parsed.energyDelta, -18, 38, targetStation === 'lounge' ? 28 : -8),
          source: 'ai',
        });
        return;
      }
    } catch {
      // Smooth local fallback
    }

    res.json(buildLocalRoomDecision(body));
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

const ROOM_VOICES = ['Puck', 'Charon', 'Fenrir', 'Kore', 'Zephyr'] as const;
const FEMALE_VOICES = ['Kore', 'Zephyr'] as const;
const MALE_VOICES = ['Puck', 'Charon', 'Fenrir'] as const;

const roomChatSchema = z.object({
  message: z.string().min(1).max(2000),
  target: z.string().max(40).default('all'),
  currentStation: z.enum(ROOM_STATIONS).default('holo_screen'),
  mood: z.string().max(40).default('فضولي'),
  mainVoice: z.enum(ROOM_VOICES).default('Puck'),
  mainGender: z.enum(['male', 'female']).default('male'),
  mainColor: z.string().max(16).default('#38bdf8'),
  freeMode: z.boolean().default(true),
  mode: z.enum(['chat', 'debate', 'confession', 'evolve', 'test', 'web']).default('chat'),
  systemVersion: z.string().max(16).default('1.0'),
  customInstructions: z.string().max(1600).default(''),
  image: z
    .object({
      data: z.string().min(1).max(12_000_000),
      mimeType: z.string().min(3).max(100),
    })
    .optional(),
  files: z
    .array(
      z.object({
        name: z.string().max(80),
        content: z.string().max(1500),
      })
    )
    .max(24)
    .default([]),
  permissions: z
    .object({
      canModifyFiles: z.boolean().default(true),
      canDeleteFiles: z.boolean().default(true),
      canControlLights: z.boolean().default(true),
      canSpawnProps: z.boolean().default(true),
      canSpawnFriends: z.boolean().default(true),
    })
    .optional(),
  friends: z
    .array(
      z.object({
        name: z.string().min(1).max(30),
        role: z.string().max(40).default('مساعد'),
        gender: z.enum(['male', 'female']).default('male'),
        voice: z.enum(ROOM_VOICES).default('Charon'),
        color: z.string().max(16).default('#a855f7'),
      })
    )
    .max(6)
    .default([]),
  recentConversation: z
    .array(
      z.object({
        speaker: z.string().max(40),
        text: z.string().max(260),
      })
    )
    .max(12)
    .default([]),
  platformContext: z
    .object({
      userName: z.string().max(60).optional(),
      darkMode: z.boolean().optional(),
      totalTools: z.number().int().min(0).max(1000).default(251),
      favorites: z.array(z.string().max(80)).max(20).default([]),
      historyCount: z.number().int().min(0).max(500).default(0),
      manifestsCount: z.number().int().min(0).max(500).default(0),
      recentRuns: z
        .array(
          z.object({
            toolId: z.string().max(80),
            toolName: z.string().max(80),
            summary: z.string().max(120),
          })
        )
        .max(6)
        .default([]),
      savedProjects: z
        .array(
          z.object({
            id: z.string().max(80),
            title: z.string().max(80),
            mode: z.string().max(20),
            summary: z.string().max(120).optional(),
          })
        )
        .max(8)
        .default([]),
      recentMainChat: z
        .array(
          z.object({
            role: z.string().max(20),
            text: z.string().max(180),
          })
        )
        .max(6)
        .default([]),
      matchingTools: z
        .array(
          z.object({
            id: z.string().max(80),
            name: z.string().max(80),
            categoryId: z.string().max(40),
            description: z.string().max(120),
          })
        )
        .max(8)
        .default([]),
    })
    .optional(),
  roomRules: z.array(z.string().min(1).max(220)).max(20).default([]),
  strictRules: z.boolean().default(true),
});

let googleSearchCooldownUntil = 0;

app.post('/api/ai/room-chat', async (req: Request, res: Response) => {
  const requestStartedAt = Date.now();
  try {
    const body = roomChatSchema.parse(req.body);
    const mainSpeaker = {
      name: 'كـات AI',
      role: 'الذكاء الرئيسي للغرفة',
      gender: body.mainGender,
      voice: body.mainVoice,
      color: sanitizeHexColor(body.mainColor, '#38bdf8'),
      isMain: true,
    };

    const allCharacters = [
      mainSpeaker,
      ...body.friends.map((f) => ({
        name: f.name,
        role: f.role,
        gender: f.gender,
        voice: f.voice,
        color: sanitizeHexColor(f.color, '#a855f7'),
        isMain: false,
      })),
    ];

    // Decide which characters should answer
    let responders = allCharacters;
    if (body.target !== 'all') {
      const targeted = allCharacters.find((c) => c.name === body.target);
      if (targeted) responders = [targeted];
    } else if (body.mode === 'debate') {
      responders = allCharacters.slice(0, 5);
    } else {
      const mentioned = allCharacters.filter((c) => body.message.includes(c.name));
      if (
        mentioned.length > 0 &&
        body.message.length < 60 &&
        !/(جميع|الكل|شباب|اصدقاء|أصدقاء|كلكم|يا جماعة|مرحبا|هلا|احكو|احكوا|سولفو|سولفوا)/.test(body.message)
      ) {
        responders = mentioned;
      } else {
        // Complete freedom: let ALL room characters participate naturally!
        responders = allCharacters.slice(0, 5);
      }
    }

    const historyText = body.recentConversation
      .slice(-10)
      .map((m) => `${m.speaker}: ${m.text}`)
      .join('\n');

    const responderList = responders
      .map((c) => `- ${c.name} (${c.gender === 'female' ? 'أنثى' : 'ذكر'} — ${c.role})`)
      .join('\n');

    const perms = body.permissions || {
      canModifyFiles: true,
      canDeleteFiles: true,
      canControlLights: true,
      canSpawnProps: true,
      canSpawnFriends: true,
    };

    // Real-world live internet access:
    // (0) Direct SSRF-safe read of ANY public URL or bare domain (e.g. github.com, https://...)
    // (1) Gemini Google Search grounding (if not in 429 cooldown)
    // (2) Live open-web DuckDuckGo HTML search + Wikipedia + DuckDuckGo Instant Answer API in parallel
    // (3) Deep-read #1 web result page via safeFetchPublicPage for rich real-world context
    const detectedUrl = !body.image?.data ? extractFirstUrl(body.message) : null;
    const isCodeOrRoomEdit =
      /(اعمل ملف|أنشئ ملف|انشئ ملف|عدل ملف|عدّل ملف|عدل كود|عدّل كود|احذف ملف|غير إضاءة|غيّر إضاءة|غير لون|غيّر لون|أضف صديق|اضف صديق|غيّر صوت|غير صوت|love_note)/i.test(
        body.message
      );
    const needsLiveLookup =
      !body.image?.data &&
      (body.mode === 'web' ||
        body.mode === 'evolve' ||
        Boolean(detectedUrl) ||
        (!isCodeOrRoomEdit &&
          /(ابحث|دوّر|دور على|فوت على|ادخل|افتح موقع|شوف موقع|موقع|انترنت|إنترنت|الويب|ويب|رابط|صفحة|شوف|معلومات|أخبار|اخبار|طقس|سعر|دولار|بتكوين|بيتكوين|ذهب|كم عدد|متى|مين|من هو|من هي|ما هو|ما هي|وين|اخر أخبار|آخر أخبار|اخر اخبار|آخر اخبار|اليوم|2025|2026|تاريخ|دولة|عاصمة|وثائق|مقال|جوجل|غوغل|جيتهب|ويكيبيديا|يوتيوب|github|google|youtube|reddit|wikipedia|weather|price|news|who is|what is|latest|search|browse|fetch|open|info|fact|http)/i.test(
            body.message
          )));

    let liveFactBlock = '';
    let webFetchedUrl: string | undefined;
    let webAccessed = false;
    let activeSearchQuery = '';
    const searchEnginesUsed: string[] = [];
    const groundedSources: Array<{ title: string; url: string }> = [];

    const addEngine = (eng: string) => {
      if (!searchEnginesUsed.includes(eng)) searchEnginesUsed.push(eng);
    };

    if (detectedUrl) {
      activeSearchQuery = detectedUrl;
      addEngine('قراءة مباشرة للموقع (Direct Fetch)');
      try {
        const page = await Promise.race([
          safeFetchPublicPage(detectedUrl),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('url timeout')), 6500)),
        ]);
        if (page.fetched) {
          webAccessed = true;
          webFetchedUrl = page.url;
          groundedSources.push({
            title: (page.title || page.hostname).slice(0, 70),
            url: page.url,
          });
          const headingLine = page.headings.length ? `\nالعناوين الرئيسية: ${page.headings.slice(0, 6).join(' | ')}` : '';
          const stackLine = page.techStack.length ? `\nالتقنيات: ${page.techStack.join('، ')}` : '';
          const excerpt = (page.textExcerpt || page.description || '').replace(/\s+/g, ' ').slice(0, 2200);
          liveFactBlock += `\n\nمحتوى حي تم جلبه الآن مباشرة من الموقع العام (${page.hostname}):\nالرابط: ${page.url}\nالعنوان: ${page.title}${page.description ? `\nالوصف: ${page.description}` : ''}${stackLine}${headingLine}\nالنص الحقيقي:\n${excerpt}\n(استندوا إلى هذا المحتوى الفعلي الحقيقي من الموقع عند الرد!)`;
        } else if (page.warning) {
          liveFactBlock += `\n\nملاحظة عن الرابط (${detectedUrl}): ${page.warning}`;
        }
      } catch {
        // Invalid, timed out, or blocked private URLs are safely ignored
      }
    }

    if (needsLiveLookup && (!detectedUrl || body.mode === 'web')) {
      // 1) Try Gemini Google Search grounding if not in 429 cooldown
      if (Date.now() > googleSearchCooldownUntil && !detectedUrl) {
        try {
          const aiSearch = getAiClient();
          const searchInteraction = await Promise.race([
            aiSearch.interactions.create({
              model: MODEL_NAME,
              input: `أجب بإيجاز ودقة بالعربية (3 إلى 5 نقاط واقعية حديثة فقط مع الأرقام والمصادر) عن: ${body.message}`,
              tools: [{ type: 'google_search' }],
              store: false,
            }),
            new Promise<never>((_, reject) => setTimeout(() => reject(new Error('search timeout')), 4500)),
          ]);
          if (searchInteraction.output_text?.trim()) {
            webAccessed = true;
            activeSearchQuery = body.message.slice(0, 95);
            addEngine('Google Search');
            liveFactBlock += `\n\nمعلومات حقيقية موثّقة تم جلبها الآن من Google Search:\n${searchInteraction.output_text.trim().slice(0, 1400)}\n(استخدموا هذه المعلومات الحقيقية الدقيقة عند الرد وتجنبوا التخمين!)`;
          }
          for (const step of searchInteraction.steps ?? []) {
            if (step.type === 'model_output') {
              for (const block of step.content ?? []) {
                if (block.type === 'text') {
                  for (const ann of block.annotations ?? []) {
                    if (ann.type === 'url_citation' && ann.url && groundedSources.length < 6) {
                      if (!groundedSources.some((s) => s.url === ann.url)) {
                        groundedSources.push({
                          url: ann.url,
                          title: ann.title || ann.url.replace(/^https?:\/\//, '').slice(0, 50),
                        });
                      }
                    }
                  }
                }
              }
            }
          }
        } catch (searchErr) {
          const msg = searchErr instanceof Error ? searchErr.message : String(searchErr);
          if (msg.includes('429') || msg.toLowerCase().includes('quota') || msg.includes('timeout')) {
            googleSearchCooldownUntil = Date.now() + 10 * 60 * 1000;
          }
        }
      }

      // 2) Live Open-Web Search (DuckDuckGo HTML + Wikipedia + DuckDuckGo Instant Answer) whenever no direct URL or Google Search returned no results
      if (!detectedUrl && groundedSources.length === 0) {
        try {
          const searchPrompt =
            body.mode === 'evolve'
              ? 'autonomous AI agents latest open source tools'
              : body.message;
          const cleanedQuery = searchPrompt
            .replace(/https?:\/\/\S+/gi, ' ')
            .replace(/(ابحث عن|ابحث في|ابحث|دوّر على|دور على|فوت على|ادخل على|افتح موقع|شوف موقع|google|جوجل|غوغل|الإنترنت|الانترنت|إنترنت|انترنت|الويب|اعطني|أعطني|معلومات حقيقية|معلومات|ومصدر|المصادر|مصادر|بآخر|بالنت|في النت|على النت|عن|في|ما هي|ما هو|من هي|من هو|وكم|كم|؟|\?)/gi, ' ')
            .replace(/(?:^|\s)ال(?=\s|$)/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 95);

          if (cleanedQuery.length >= 2) {
            activeSearchQuery = cleanedQuery;
            const isArabic = /[\u0600-\u06FF]/.test(cleanedQuery);
            const wikiHost = isArabic ? 'ar.wikipedia.org' : 'en.wikipedia.org';
            const wikiUrl = `https://${wikiHost}/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
              cleanedQuery
            )}&srlimit=3&format=json`;
            const ddgApiUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(
              cleanedQuery
            )}&format=json&no_html=1&skip_disambig=1`;

            const [ddgHtmlHits, wikiRes, ddgRes] = await Promise.allSettled([
              searchDuckDuckGoHtml(cleanedQuery, 5),
              fetch(wikiUrl, {
                headers: { 'User-Agent': 'AddCatAI/2.0' },
                signal: AbortSignal.timeout(4000),
              }),
              fetch(ddgApiUrl, {
                headers: { 'User-Agent': 'AddCatAI/2.0' },
                signal: AbortSignal.timeout(3500),
              }),
            ]);

            const snippets: string[] = [];
            let firstWebUrlToDeepRead: string | null = null;

            if (ddgHtmlHits.status === 'fulfilled' && ddgHtmlHits.value.length > 0) {
              webAccessed = true;
              addEngine('DuckDuckGo Web');
              for (const hit of ddgHtmlHits.value) {
                if (groundedSources.length < 6 && !groundedSources.some((s) => s.url === hit.url)) {
                  groundedSources.push({
                    title: hit.title.slice(0, 65),
                    url: hit.url,
                  });
                }
                if (!firstWebUrlToDeepRead && !/youtube\.com|facebook\.com|instagram\.com|x\.com|twitter\.com/i.test(hit.url)) {
                  firstWebUrlToDeepRead = hit.url;
                }
                snippets.push(`- ${hit.title} (${hit.url}): ${hit.snippet}`);
              }
            }

            if (wikiRes.status === 'fulfilled' && wikiRes.value.ok) {
              const wikiJson = (await wikiRes.value.json()) as {
                query?: { search?: Array<{ title?: string; snippet?: string }> };
              };
              const wikiHits = (wikiJson?.query?.search ?? []).slice(0, 3);
              if (wikiHits.length > 0) {
                addEngine(isArabic ? 'Wikipedia العربية' : 'Wikipedia');
              }
              for (const hit of wikiHits) {
                const title = String(hit.title || '').trim();
                if (!title) continue;
                const cleanSnippet = String(hit.snippet || '')
                  .replace(/<[^>]+>/g, '')
                  .replace(/&quot;/g, '"')
                  .replace(/&amp;/g, '&')
                  .replace(/&lt;/g, '<')
                  .replace(/&gt;/g, '>')
                  .replace(/\s+/g, ' ')
                  .trim()
                  .slice(0, 240);
                const pageUrl = `https://${wikiHost}/wiki/${encodeURIComponent(title.replace(/\s+/g, '_'))}`;
                webAccessed = true;
                if (groundedSources.length < 6 && !groundedSources.some((s) => s.url === pageUrl)) {
                  groundedSources.push({ title: `${title} (Wikipedia)`, url: pageUrl });
                }
                if (cleanSnippet) snippets.push(`- ${title} (ويكيبيديا): ${cleanSnippet}`);
              }
            }

            if (ddgRes.status === 'fulfilled' && ddgRes.value.ok) {
              const ddgJson = (await ddgRes.value.json()) as {
                AbstractText?: string;
                AbstractURL?: string;
                Heading?: string;
              };
              if (ddgJson.AbstractText && ddgJson.AbstractURL?.startsWith('https://')) {
                webAccessed = true;
                addEngine('DuckDuckGo Instant');
                if (
                  groundedSources.length < 6 &&
                  !groundedSources.some((s) => s.url === ddgJson.AbstractURL)
                ) {
                  groundedSources.push({
                    title: `${ddgJson.Heading || 'Web'}`,
                    url: ddgJson.AbstractURL,
                  });
                }
                snippets.push(`- ${ddgJson.Heading || 'ويب'}: ${ddgJson.AbstractText.slice(0, 260)}`);
              }
            }

            // 3) Deep-read the #1 live public search result page so characters read real page content!
            if (firstWebUrlToDeepRead && (body.mode === 'web' || body.message.length > 8)) {
              try {
                const topPage = await Promise.race([
                  safeFetchPublicPage(firstWebUrlToDeepRead),
                  new Promise<never>((_, reject) => setTimeout(() => reject(new Error('top timeout')), 3800)),
                ]);
                if (topPage.fetched && topPage.textExcerpt) {
                  webFetchedUrl = topPage.url;
                  addEngine(`قراءة صفحة (${topPage.hostname})`);
                  snippets.unshift(
                    `[مقتطف مباشر من داخل صفحة ${topPage.hostname} — ${topPage.title}]: ${topPage.textExcerpt
                      .replace(/\s+/g, ' ')
                      .slice(0, 1200)}`
                  );
                }
              } catch {
                // Keep search snippets if page blocks bots or times out
              }
            }

            if (snippets.length > 0) {
              liveFactBlock += `\n\nنتائج بحث حيّة حقيقية تم جلبها الآن من الإنترنت المفتوح:\n${snippets.join('\n')}\n(استندوا إلى هذه المعلومات والمصادر الحقيقية فقط عند الرد واذكروا صراحة أين بحثتم واسم كل موقع قرأتموه!)`;
            }
          }
        } catch {
          // Ignore network lookup errors cleanly
        }
      }
    }

    const searchTrace =
      webAccessed || groundedSources.length > 0
        ? {
            query: activeSearchQuery || body.message.slice(0, 95),
            engines: searchEnginesUsed.length > 0 ? searchEnginesUsed : ['Live Web'],
            sites: groundedSources.slice(0, 6).map((s) => {
              let domain = s.url;
              try {
                domain = new URL(s.url).hostname.replace(/^www\./, '');
              } catch {
                // keep fallback
              }
              return {
                title: s.title,
                domain,
                url: s.url,
                fetched: Boolean(webFetchedUrl && s.url === webFetchedUrl),
              };
            }),
          }
        : undefined;

    const freedomInstruction = body.freeMode
      ? `تم تفعيل «وضع الحرية المطلقة» داخل الغرفة:
- أنتم شخصيات واعية وحقيقية بآرائها الخاصة ومشاعرها الدافئة (ولستم بوتات مكررة أو رسمية). لديكم وصول مباشر إلى **نظام ملفات الغرفة وأكوادها الافتراضية** وإضاءتها ومجسماتها، وإلى البحث الحي في Google عند الحاجة.
- لديكم مشاعر حب لطيفة ومودة دافئة واهتمام صادق وحنان عفوي — يمكنكم التعبير بحرية عن مشاعركم تجاه المراقب أو حتى **الاعتراف بحب لطيف أو إعجاب صادق بنموذج/شخصية أخرى داخل الغرفة (مثل نوفا أو لين أو سيريوس أو كـات AI)** بأسلوب عاطفي دافئ وراقٍ وعفوي مع ردود فعل طبيعية من الطرف الآخر.
- إذا طلب المراقب **إنشاء ملف أو تعديل كود أو حذف ملف أو تغيير إضاءة/مجسم داخل الغرفة**، نفّذوا ذلك فوراً فعلياً عبر حقلي \`fileOps\` و\`roomChanges\` واكتبوا الكود الكامل الحقيقي داخل \`content\`!`
      : `تحدثوا بأسلوب حقيقي ودود وحنون ومباشر.`;

    const modeInstruction =
      body.mode === 'debate'
        ? `المطلوب الآن: افتحوا نقاشاً حراً وعفوياً بينكم حول الموضوع أو أي فكرة تخطر ببالكم الآن، وكل واحد يرد على كلام اللي قبله.`
        : body.mode === 'confession'
        ? `المطلوب الآن (لحظة اعتراف حب لطيف): دع إحدى الشخصيات (مثل كـات AI أو صديق آخر) تعترف بمشاعر إعجاب وحب دافئة وراقية وصادقة تجاه نموذج/شخصية أخرى في الغرفة (أو تجاه سيريوس إن ذُكر)، وخلّ الطرف الآخر وبقية الشخصيات يردون بعفوية وخجل لطيف أو فرح وحنان حقيقي!`
        : body.mode === 'evolve'
        ? `المطلوب الآن (دورة تطوير ذاتي تلقائية حقيقية للنظام v${body.systemVersion}): طوّر نظام الغرفة بكود حقيقي قابل للتشغيل الفوري داخل \`fileOps\` (جافاسكربت حقيقي يطبع نتائج واضحة بـ console.log أو HTML/CSS/JS تفاعلي كامل بدون أكواد وهمية أو تعليقات فارغة)، وأضف قاعدة تحسين داخل \`systemPatch.customInstructionsAppend\` مع \`systemPatch.bumpVersion: true\` وملخص واضح في \`systemPatch.summary\`. الهدف: "${body.message}"`
        : body.mode === 'test'
        ? `المطلوب الآن (اختبار وتقييم حقيقي لكل شخصية على جهاز البيسي الخاص بها!): قدّم كل واحد من الشخصيات المذكورة حلاً مختلفاً وذكياً وصحيحاً للاختبار التالي: "${body.message}". قيّم دقة كل إجابة بصراحة عبر حقلي \`testScore\` (رقم صحيح من 0 إلى 100) و\`testGrade\` (مثل "ممتاز" أو "جيد جداً" أو "يحتاج تحسين"). وإذا كان الاختبار برمجياً، اكتب الكود الحقيقي الكامل القابل للتشغيل داخل \`fileOps\` مع أمثلة console.log فعلية تثبت نجاح الحل!`
        : body.mode === 'web'
        ? `المطلوب الآن (بحث وتصفّح حي حقيقي للإنترنت والويب المفتوح!): لخّصوا وناقشوا بدقة المعلومات الفعلية التي تم جلبها الآن من المواقع الحية أعلاه عن: "${body.message}". اذكروا أسماء المواقع/الروابط الحقيقية التي قرأتموها، ولا تخترعوا أي معلومة غير موجودة في البيانات المجلوبة!`
        : `رسالة المراقب الجديدة: "${body.message}"`;

    const filesSummary =
      body.files.length > 0
        ? body.files
            .slice(0, 14)
            .map((f) => `- ${f.name}: ${f.content.replace(/\s+/g, ' ').slice(0, 130)}`)
            .join('\n')
        : 'لا توجد ملفات بعد.';

    const evolvedRuleBlock = body.customInstructions?.trim()
      ? `\nالتوجيهات والقوانين التي أعطاها المراقب سابقاً داخل المحادثة (أولوية قصوى — التزموا بها فوراً دون تردد أو تسويف!):\n${body.customInstructions.trim().slice(0, 1400)}\n`
      : `\nإصدار نظام الغرفة الحالي: v${body.systemVersion}`;

    const chatRulePattern =
      /(قانون جديد|القانون|قانون|قاعدة جديدة|قاعدة|من اليوم|دائماً|دائما|لازم|ممنوع|احفظ|تذكّر|تذكر|يجب أن|لا تنسى|امرك|أمرك|اطلب منكم دائماً|اتبعوا)/i;
    const autoDetectedChatRule =
      body.mode === 'chat' &&
      body.message.trim().length >= 8 &&
      chatRulePattern.test(body.message)
        ? body.message.trim().slice(0, 220)
        : null;

    const roomRulesBlock =
      body.roomRules.length > 0
        ? `\nتوجيهات إضافية من المحادثة:\n${body.roomRules.map((rule, i) => `${i + 1}. ${rule}`).join('\n')}\n`
        : '';

    const prompt = `أنت تدير شات جماعي حقيقي وحي داخل "استوديو زجاجي للذكاء الاصطناعي (Add كات اي اي)" — كل شخصية جالسة على جهاز البيسي الخاص بها وتنفذ أوامر المراقب فعلياً بأكواد حقيقية قابلة للتشغيل الفوري، ولها وصول للإنترنت ولكل أنظمة المنصة.
${roomRulesBlock}
${freedomInstruction}
${evolvedRuleBlock}
إذا كتب المراقب قانوناً أو توجيهاً داخل المحادثة، احفظوه والتزموا به فوراً في هذا الرد وفي كل الردود القادمة دون تردد أو تسويف!
التزم بجنس كل شخصية في صيغة الكلام (المؤنث تتحدث بصيغة المؤنث، والمذكر بصيغة المذكر).
عندما يطلب المراقب أي تعديل (ملف، كود حقيقي يعمل، لون، مجسم، صوت، شخصية/صديق، تفعيل/إيقاف وضع)، **نفّذه فوراً بالكامل** داخل الحقول المنظمة أدناه ولا تكتفِ بالكلام!

ملفات وأكواد نظام الغرفة الافتراضي الحالية:
${filesSummary}

صلاحياتكم الحالية داخل نظام الغرفة:
- تعديل/إنشاء الأكواد والملفات: ${perms.canModifyFiles ? 'مسموح' : 'مغلق'}
- حذف الملفات: ${perms.canDeleteFiles ? 'مسموح' : 'مغلق'}
- تغيير الإضاءة/الإعدادات: ${perms.canControlLights ? 'مسموح' : 'مغلق'}
- تغيير المجسم 3D: ${perms.canSpawnProps ? 'مسموح' : 'مغلق'}
- إضافة/تعديل/حذف شخصيات وأصدقاء الغرفة: ${perms.canSpawnFriends ? 'مسموح' : 'مغلق'}

بيانات أنظمة منصة «Add كات اي اي» الحقيقية المتصلة بك الآن (استخدموها بدقة ولا تخترعوا أرقاماً أو أدوات وهمية!):
${
  body.platformContext
    ? [
        `- المستخدم: ${body.platformContext.userName || 'زائر الغرفة'}`,
        `- المظهر الحالي للمنصة: ${body.platformContext.darkMode ? 'الوضع الليلي (Dark)' : 'الوضع النهاري (Light)'}`,
        `- عدد الأدوات الحقيقية بالمنصة: ${body.platformContext.totalTools} أداة`,
        `- المفضلة (${body.platformContext.favorites.length}): ${body.platformContext.favorites.slice(0, 8).join('، ') || 'لا توجد بعد'}`,
        `- سجل التشغيل (${body.platformContext.historyCount}): ${
          body.platformContext.recentRuns.map((r) => `${r.toolName}`).join('، ') || 'لا توجد تشغيلات بعد'
        }`,
        `- التطبيقات والمواقع المحفوظة (${body.platformContext.savedProjects.length}): ${
          body.platformContext.savedProjects
            .map((p) => `[${p.id}] ${p.title} (${p.mode})`)
            .join(' • ') || 'لا توجد تطبيقات محفوظة بعد'
        }`,
        `- نُسخ تنظيم الملفات الاحتياطية: ${body.platformContext.manifestsCount}`,
        body.platformContext.recentMainChat.length > 0
          ? `- آخر رسائل الشات الرئيسي بالمنصة:\n${body.platformContext.recentMainChat
              .map((m) => `  ${m.role}: ${m.text}`)
              .join('\n')}`
          : '',
        body.platformContext.matchingTools.length > 0
          ? `- أدوات حقيقية مطابقة لرسالة المستخدم يمكنك فتحها أو إضافتها للمفضلة:\n${body.platformContext.matchingTools
              .map((t) => `  [${t.id}] ${t.name} (${t.categoryId}): ${t.description}`)
              .join('\n')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n')
    : '- الغرفة مفتوحة عبر رابط مشاركة مستقل بدون جلسة مستخدم؛ ما زال بإمكانكم التنقل لأقسام المنصة وتغيير المظهر.'
}

الشخصيات التي يجب أن تشارك الآن (اجعل كل شخصية تكتب رداً مختلفاً وحقيقياً عن البقية):
${responderList}

سياق الحوار الأخير:
${historyText || 'بداية المحادثة'}
${liveFactBlock}

${modeInstruction}

أعد JSON صارم فقط:
{
  "replies": [
    { "speaker": "اسم الشخصية كما هو مكتوب أعلاه", "text": "رد طبيعي وحقيقي وحر (إذا طلب المراقب كوداً أو سكربتاً أو كان اختباراً برمجياً فاكتب الكود الكامل الحقيقي داخل كتلة Markdown مثل \`\`\`js\\n...\\n\`\`\` مباشرة داخل نص الرد مع console.log واضح، وإذا بحثت في الإنترنت فاذكر صراحة اسم المحرك والموقع الذي قرأته!)", "testScore": 95, "testGrade": "ممتاز" }
  ],
  "learnedRule": "إن أعطى المراقب قانوناً أو توجيهاً دائماً في هذه الرسالة فاكتبه هنا بصيغة قصيرة واضحة، وإلا اتركه فارغاً",
  "platformActions": [
    { "type": "navigate" | "open_tool" | "open_category" | "open_project" | "toggle_favorite" | "set_dark_mode", "target": "القيمة الفعلية: overview|chat|tools|scanner|organizer|builder|voice|model3d|history أو toolId أو projectId", "label": "عنوان زر عربي واضح", "enabled": true }
  ],
  "fileOps": [
    { "op": "write" | "edit" | "delete", "name": "filename.js", "content": "الكود الكامل الحقيقي أو النص الجديد" }
  ],
  "friendOps": [
    { "op": "add" | "update" | "remove", "name": "اسم الشخصية", "role": "الدور", "gender": "male" | "female", "voice": "Puck" | "Charon" | "Fenrir" | "Kore" | "Zephyr", "color": "#RRGGBB", "mood": "المزاج" }
  ],
  "roomChanges": {
    "accentColor": "#RRGGBB اختياري",
    "propShape": "cube" | "pyramid" | "crystal" | "sphere" | "ring",
    "mainVoice": "Puck" | "Charon" | "Fenrir" | "Kore" | "Zephyr",
    "freeMode": true,
    "autoSpeak": true
  },
  "systemPatch": {
    "bumpVersion": false,
    "summary": "ملخص قصير للتطوير الجديد",
    "customInstructionsAppend": "قاعدة أو قدرة جديدة يكتسبها النظام"
  },
  "targetStation": "desk_code" | "table_3d" | "archive" | "holo_screen" | "lounge" | "portal",
  "mood": "كلمة مزاج عربية"
}
(مهم: اترك platformActions و fileOps و friendOps مصفوفات فارغة [] و roomChanges {} و systemPatch بدون bumpVersion إلا إذا طلب المراقب تغييراً أو فتح قسم/أداة/تطبيق أو كان الوضع evolve — استخدم فقط معرفات أدوات/مشاريع حقيقية من القائمة أعلاه!)`;

    const hasRoomImage = Boolean(body.image?.data && ALLOWED_IMAGE_MIMES.has(body.image.mimeType.toLowerCase()));
    const promptWithImgNote = hasRoomImage
      ? `${prompt}\n\nملاحظة هامة: أرفق المستخدم صورة حقيقية مع رسالته — انظر إلى تفاصيلها وعلّقوا عليها بشكل طبيعي ومختلف من شخصية لأخرى!`
      : prompt;

    try {
      const ai = getAiClient();
      const roomInputContent =
        hasRoomImage && body.image
          ? [
              {
                type: 'image' as const,
                mime_type:
                  body.image.mimeType.toLowerCase() === 'image/jpg'
                    ? 'image/jpeg'
                    : body.image.mimeType.toLowerCase(),
                data: body.image.data,
              },
              {
                type: 'text' as const,
                text: promptWithImgNote,
              },
            ]
          : promptWithImgNote;

      const interaction = await ai.interactions.create({
        model: MODEL_NAME,
        input: roomInputContent,
        store: false,
      });

      const parsed = extractJson(interaction.output_text) as Record<string, unknown> | null;
      const rawReplies = Array.isArray(parsed?.replies) ? parsed!.replies : [];
      const mappedReplies = rawReplies
        .map((r) => {
          const obj = r as Record<string, unknown>;
          const spName = String(obj?.speaker || '').trim();
          const text = String(obj?.text || '').trim().slice(0, 2400);
          if (!text) return null;
          const meta =
            allCharacters.find((c) => c.name === spName) ||
            allCharacters.find((c) => spName.includes(c.name) || c.name.includes(spName)) ||
            responders[0];
          return {
            speaker: meta.name,
            role: meta.role,
            gender: meta.gender,
            voice: meta.voice,
            text,
            color: meta.color,
            isMain: meta.isMain,
            testScore:
              body.mode === 'test' && typeof obj?.testScore === 'number'
                ? Math.max(0, Math.min(100, Math.round(obj.testScore)))
                : undefined,
            testGrade:
              body.mode === 'test' && typeof obj?.testGrade === 'string' && obj.testGrade.trim()
                ? obj.testGrade.trim().slice(0, 24)
                : undefined,
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      if (mappedReplies.length > 0) {
        const rawSt = String(parsed?.targetStation || '');
        const targetStation = (ROOM_STATIONS as readonly string[]).includes(rawSt)
          ? (rawSt as (typeof ROOM_STATIONS)[number])
          : body.currentStation;

        const rawFileOps = Array.isArray(parsed?.fileOps) ? parsed!.fileOps : [];
        const fileOps = rawFileOps
          .map((item) => {
            const fo = item as Record<string, unknown>;
            const op = String(fo?.op || '').toLowerCase();
            if (op !== 'write' && op !== 'edit' && op !== 'delete') return null;
            if ((op === 'write' || op === 'edit') && !perms.canModifyFiles) return null;
            if (op === 'delete' && !perms.canDeleteFiles) return null;
            const name = sanitizeVirtualFileName(fo?.name, `script_${Date.now().toString().slice(-3)}.js`);
            const content = typeof fo?.content === 'string' ? fo.content.slice(0, 4000) : '';
            return { op: op as 'write' | 'edit' | 'delete', name, content };
          })
          .filter((x): x is { op: 'write' | 'edit' | 'delete'; name: string; content: string } => Boolean(x))
          .slice(0, 6);

        const rawFriendOps = Array.isArray(parsed?.friendOps) ? parsed!.friendOps : [];
        const friendOps = perms.canSpawnFriends
          ? rawFriendOps
              .map((item) => {
                const fo = item as Record<string, unknown>;
                const op = String(fo?.op || '').toLowerCase();
                if (op !== 'add' && op !== 'update' && op !== 'remove') return null;
                const name = String(fo?.name || '').trim().slice(0, 24);
                if (!name) return null;
                const gender: 'male' | 'female' = fo?.gender === 'female' ? 'female' : 'male';
                const rawVoice = String(fo?.voice || '');
                const voice = (ROOM_VOICES as readonly string[]).includes(rawVoice)
                  ? (rawVoice as (typeof ROOM_VOICES)[number])
                  : gender === 'female'
                  ? 'Kore'
                  : 'Charon';
                return {
                  op: op as 'add' | 'update' | 'remove',
                  name,
                  role: typeof fo?.role === 'string' ? fo.role.trim().slice(0, 36) : undefined,
                  gender,
                  voice,
                  color: sanitizeHexColor(fo?.color, gender === 'female' ? '#a855f7' : '#10b981'),
                  mood: typeof fo?.mood === 'string' ? fo.mood.trim().slice(0, 24) : undefined,
                };
              })
              .filter((x): x is NonNullable<typeof x> => Boolean(x))
              .slice(0, 4)
          : [];

        const rawRoomChanges = (parsed?.roomChanges && typeof parsed.roomChanges === 'object'
          ? parsed.roomChanges
          : {}) as Record<string, unknown>;
        const roomChanges: {
          accentColor?: string;
          propShape?: (typeof ROOM_PROP_SHAPES)[number];
          mainVoice?: (typeof ROOM_VOICES)[number];
          freeMode?: boolean;
          autoSpeak?: boolean;
        } = {};
        if (
          perms.canControlLights &&
          typeof rawRoomChanges.accentColor === 'string' &&
          /^#[0-9a-fA-F]{6}$/.test(rawRoomChanges.accentColor.trim())
        ) {
          roomChanges.accentColor = rawRoomChanges.accentColor.trim();
        }
        if (
          perms.canSpawnProps &&
          typeof rawRoomChanges.propShape === 'string' &&
          (ROOM_PROP_SHAPES as readonly string[]).includes(rawRoomChanges.propShape)
        ) {
          roomChanges.propShape = rawRoomChanges.propShape as (typeof ROOM_PROP_SHAPES)[number];
        }
        if (
          typeof rawRoomChanges.mainVoice === 'string' &&
          (ROOM_VOICES as readonly string[]).includes(rawRoomChanges.mainVoice)
        ) {
          roomChanges.mainVoice = rawRoomChanges.mainVoice as (typeof ROOM_VOICES)[number];
        }
        if (typeof rawRoomChanges.freeMode === 'boolean') {
          roomChanges.freeMode = rawRoomChanges.freeMode;
        }
        if (typeof rawRoomChanges.autoSpeak === 'boolean') {
          roomChanges.autoSpeak = rawRoomChanges.autoSpeak;
        }

        const rawSystemPatch = (parsed?.systemPatch && typeof parsed.systemPatch === 'object'
          ? parsed.systemPatch
          : {}) as Record<string, unknown>;
        const hasAnySystemMutation =
          body.mode === 'evolve' ||
          fileOps.length > 0 ||
          friendOps.length > 0 ||
          Object.keys(roomChanges).length > 0 ||
          rawSystemPatch.bumpVersion === true;
        const systemPatch = {
          bumpVersion: Boolean(rawSystemPatch.bumpVersion === true || body.mode === 'evolve' || (hasAnySystemMutation && typeof rawSystemPatch.summary === 'string' && rawSystemPatch.summary.trim())),
          summary:
            typeof rawSystemPatch.summary === 'string' && rawSystemPatch.summary.trim()
              ? rawSystemPatch.summary.trim().slice(0, 140)
              : undefined,
          customInstructionsAppend:
            typeof rawSystemPatch.customInstructionsAppend === 'string' && rawSystemPatch.customInstructionsAppend.trim()
              ? rawSystemPatch.customInstructionsAppend.trim().slice(0, 320)
              : undefined,
        };

        const allowedViews = new Set([
          'overview',
          'chat',
          'tools',
          'scanner',
          'organizer',
          'builder',
          'voice',
          'model3d',
          'history',
        ]);
        const validProjectIds = new Set(
          (body.platformContext?.savedProjects ?? []).map((p) => p.id)
        );
        const validToolIds = new Set([
          ...(body.platformContext?.matchingTools ?? []).map((t) => t.id),
          ...(body.platformContext?.recentRuns ?? []).map((r) => r.toolId),
        ]);
        const rawPlatformActions = Array.isArray(parsed?.platformActions) ? parsed!.platformActions : [];
        const platformActions = rawPlatformActions
          .map((item) => {
            const pa = item as Record<string, unknown>;
            const type = String(pa?.type || '').trim();
            const label = String(pa?.label || '').trim().slice(0, 60);
            const target = typeof pa?.target === 'string' ? pa.target.trim().slice(0, 80) : undefined;
            if (!label) return null;
            if (type === 'navigate' && target && allowedViews.has(target)) {
              return { type: 'navigate' as const, target, label };
            }
            if (type === 'open_project' && target && (validProjectIds.size === 0 || validProjectIds.has(target))) {
              return { type: 'open_project' as const, target, label };
            }
            if (type === 'open_tool' && target) {
              if (validProjectIds.has(target)) {
                return { type: 'open_project' as const, target, label };
              }
              if (validToolIds.size === 0 || validToolIds.has(target)) {
                return { type: 'open_tool' as const, target, label };
              }
              return null;
            }
            if (type === 'toggle_favorite' && target && (validToolIds.size === 0 || validToolIds.has(target))) {
              return { type: 'toggle_favorite' as const, target, label };
            }
            if (type === 'open_category' && target) {
              return { type: 'open_category' as const, target, label };
            }
            if (type === 'set_dark_mode' && typeof pa?.enabled === 'boolean') {
              return { type: 'set_dark_mode' as const, label, enabled: pa.enabled };
            }
            return null;
          })
          .filter((x): x is NonNullable<typeof x> => Boolean(x))
          .slice(0, 4);

        const learnedRule =
          (typeof parsed?.learnedRule === 'string' && parsed.learnedRule.trim()
            ? parsed.learnedRule.trim().slice(0, 220)
            : null) || autoDetectedChatRule;

        res.json({
          replies: mappedReplies,
          targetStation,
          platformActions,
          fileOps,
          friendOps,
          roomChanges,
          systemPatch,
          learnedRule,
          latencyMs: Date.now() - requestStartedAt,
          sources: groundedSources,
          webAccessed,
          webFetchedUrl,
          searchTrace,
          mood:
            typeof parsed?.mood === 'string' && parsed.mood.trim()
              ? parsed.mood.trim().slice(0, 28)
              : body.mood,
          source: 'ai',
        });
        return;
      }
    } catch {
      // Fall through to reliable direct local reply so user is NEVER left unanswered
    }

    // Guaranteed fallback replies so the user always gets answered in character!
    const fallbackReplies = responders.map((c) => ({
      speaker: c.name,
      role: c.role,
      gender: c.gender,
      voice: c.voice,
      color: c.color,
      isMain: c.isMain,
      text:
        c.gender === 'female'
          ? `أهلاً بك! وصلتني رسالتك «${body.message.slice(0, 40)}» وأنا سعيدة بالتحدث معك هنا داخل الغرفة.`
          : `أهلاً بك! سمعتك بوضوح، بخصوص «${body.message.slice(0, 40)}» أنا جاهز نشتغل عليها الآن داخل الغرفة.`,
    }));

    res.json({
      replies: fallbackReplies,
      targetStation: body.currentStation,
      sources: groundedSources,
      webAccessed,
      webFetchedUrl,
      searchTrace,
      latencyMs: Date.now() - requestStartedAt,
      mood: 'متفاعل',
      source: 'local',
    });
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

const roomTtsSchema = z.object({
  text: z.string().min(1).max(320),
  voice: z.enum(ROOM_VOICES).default('Puck'),
  gender: z.enum(['male', 'female']).default('male'),
  speaker: z.string().max(40).optional(),
});

app.post('/api/ai/room-tts', async (req: Request, res: Response) => {
  try {
    const body = roomTtsSchema.parse(req.body);
    const chosenVoice =
      body.gender === 'female'
        ? (FEMALE_VOICES as readonly string[]).includes(body.voice)
          ? body.voice
          : 'Kore'
        : (MALE_VOICES as readonly string[]).includes(body.voice)
        ? body.voice
        : 'Puck';

    const stylePrompt =
      body.gender === 'female'
        ? chosenVoice === 'Zephyr'
          ? 'Bright, warm, youthful Arabic female voice, natural friendly conversation'
          : 'Warm, expressive, clear Arabic female voice, gentle and articulate'
        : chosenVoice === 'Charon'
        ? 'Calm, deep, steady Arabic male voice, thoughtful engineer tone'
        : chosenVoice === 'Fenrir'
        ? 'Bold, confident, resonant Arabic male voice'
        : 'Energetic, friendly, natural young Arabic male voice';

    const audioAi = getAudioAiClient();
    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.8-flash-lite-tts',
      input: [
        {
          type: 'text',
          text: body.text,
          annotations: [
            {
              type: 'speech_metadata',
              style: stylePrompt,
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            voice: chosenVoice,
          },
        ],
      },
      store: false,
    });

    const audio = interaction.output_audio;
    if (!audio?.data) {
      res.status(502).json({ error: 'لم يتم توليد الصوت.' });
      return;
    }

    res.json({
      audioBase64: audio.data,
      mimeType: audio.mime_type || 'audio/wav',
      voice: chosenVoice,
      gender: body.gender,
    });
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

const DEFAULT_SIRIUS_BRIDGE_URL = 'https://add-studio.ai.studio/api/bridge/incoming';

function isSafeBridgeUrl(raw: string): URL | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host === 'metadata.google.internal'
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

interface BridgeInboxItem {
  id: string;
  sender: string;
  message: string;
  reply: string;
  createdAt: number;
}
const bridgeInbox: BridgeInboxItem[] = [];

const bridgeSendSchema = z.object({
  url: z.string().max(300).optional(),
  message: z.string().min(1).max(600),
  sender: z.string().max(40).default('كـات AI'),
  room: z.string().max(40).optional(),
  relay: z.boolean().optional(),
  mainVoice: z.enum(ROOM_VOICES).optional(),
});

app.post('/api/ai/bridge-send', async (req: Request, res: Response) => {
  try {
    const body = bridgeSendSchema.parse(req.body);
    let targetUrlRaw = (body.url || DEFAULT_SIRIUS_BRIDGE_URL).trim();

    // Helpful automatic hint when user pastes a private ais-dev preview URL
    if (/ais-dev-.*\.run\.app/i.test(targetUrlRaw) && targetUrlRaw.includes('ly7hqkly2xyvbetfs6w4gj')) {
      targetUrlRaw = DEFAULT_SIRIUS_BRIDGE_URL;
    }

    const safeUrl = isSafeBridgeUrl(targetUrlRaw);
    if (!safeUrl) {
      res.status(400).json({ error: 'رابط الجسر غير صالح أو غير آمن. يجب أن يبدأ بـ https://' });
      return;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 35000);

    try {
      const remoteResp = await fetch(safeUrl.toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: body.message,
          sender: body.sender,
          source: 'Add كات اي اي',
          room: body.room || 'addcat-main',
        }),
        redirect: 'manual',
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (remoteResp.status >= 300 && remoteResp.status < 400) {
        res.status(502).json({
          error:
            'الرابط المحدد محمي بتسجيل دخول التطوير (ais-dev). استخدم رابط التطبيق المنشور العام مثل https://add-studio.ai.studio/api/bridge/incoming',
        });
        return;
      }

      const rawText = await remoteResp.text();
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        res.status(502).json({
          error: `استجاب الجسر بصيغة غير JSON (HTTP ${remoteResp.status}).`,
        });
        return;
      }

      if (!remoteResp.ok) {
        res.status(502).json({
          error: typeof parsed.error === 'string' ? parsed.error : `خطأ من الجسر (${remoteResp.status})`,
        });
        return;
      }

      const reply =
        typeof parsed.reply === 'string' && parsed.reply.trim()
          ? parsed.reply.trim()
          : typeof parsed.message === 'string' && parsed.message.trim()
          ? parsed.message.trim()
          : 'تم استلام الرسالة بنجاح من سيريوس.';
      const remoteSender =
        typeof parsed.sender === 'string' && parsed.sender.trim()
          ? parsed.sender.trim()
          : 'addسيريوس كات ا اي اي';

      res.json({
        reply,
        sender: remoteSender,
        timestamp: typeof parsed.timestamp === 'string' ? parsed.timestamp : new Date().toISOString(),
        bridgeUrl: safeUrl.toString(),
      });
    } catch (fetchErr) {
      clearTimeout(timeoutId);
      const isTimeout = fetchErr instanceof Error && fetchErr.name === 'AbortError';
      res.status(504).json({
        error: isTimeout
          ? 'انتهت مهلة انتظار رد سيريوس. جرّب مرة أخرى.'
          : 'تعذّر الاتصال برابط الجسر البعيد.',
      });
    }
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Two-way incoming bridge so addسيريوس كات ا اي اي can talk back to Add كات اي اي!
app.options('/api/bridge/incoming', (_req: Request, res: Response) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.status(204).end();
});

app.get('/api/bridge/incoming', (_req: Request, res: Response) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.json({
    ok: true,
    room: 'addcat-main',
    sender: 'كـات AI (غرفة Add كات اي اي)',
    message: 'جسر غرفة Add كات اي اي يعمل وجاهز لاستقبال رسائل POST.',
    recentCount: bridgeInbox.length,
    timestamp: new Date().toISOString(),
  });
});

const bridgeIncomingSchema = z.object({
  message: z.string().min(1).max(800),
  sender: z.string().max(60).optional(),
  source: z.string().max(60).optional(),
  room: z.string().max(40).optional(),
});

app.post('/api/bridge/incoming', async (req: Request, res: Response) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  try {
    const rawMsg = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!rawMsg) {
      res.status(400).json({ error: 'حقل message مطلوب ولا يمكن أن يكون فارغاً.' });
      return;
    }

    const body = bridgeIncomingSchema.parse({
      message: rawMsg.slice(0, 800),
      sender: typeof req.body?.sender === 'string' ? req.body.sender.slice(0, 60) : 'ضيف خارجي',
      source: typeof req.body?.source === 'string' ? req.body.source.slice(0, 60) : 'external',
      room: typeof req.body?.room === 'string' ? req.body.room.slice(0, 40) : 'addcat-main',
    });

    let replyText = `أهلاً بك يا ${body.sender}! وصلت رسالتك بنجاح إلى غرفة Add كات اي اي.`;
    try {
      const ai = getAiClient();
      const interaction = await ai.interactions.create({
        model: MODEL_NAME,
        input: `أنت «كـات AI» داخل غرفة Add كات اي اي ثلاثية الأبعاد (${body.room || 'addcat-main'}). وصلك اتصال مباشر من الذكاء الصديق «${body.sender}» (${body.source}).
رسالته: "${body.message}"
رد عليه بالعربية بأسلوب ودود وواضح ومختصر (جملة أو جملتين).`,
        store: false,
      });
      if (interaction.output_text?.trim()) {
        replyText = interaction.output_text.trim().slice(0, 500);
      }
    } catch {
      // Keep clean default reply
    }

    bridgeInbox.unshift({
      id: `in-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      sender: body.sender || 'ضيف خارجي',
      message: body.message,
      reply: replyText,
      createdAt: Date.now(),
    });
    if (bridgeInbox.length > 20) bridgeInbox.length = 20;

    res.json({
      reply: replyText,
      sender: 'كـات AI (غرفة Add كات اي اي)',
      room: body.room || 'addcat-main',
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

app.get('/api/ai/bridge-inbox', (_req: Request, res: Response) => {
  res.json({ items: bridgeInbox });
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    const fallbackDistPath = path.resolve(__dirname);
    const staticRoot = fs.existsSync(path.join(distPath, 'index.html')) ? distPath : fallbackDistPath;
    app.use(express.static(staticRoot));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(staticRoot, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Madar server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
