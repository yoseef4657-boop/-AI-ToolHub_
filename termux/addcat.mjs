#!/usr/bin/env node
/**
 * Add كات اي اي — Termux CLI & Self-Development Tool (Team 16 Eye)
 * Runs locally on Android Termux or any Node.js terminal without extra dependencies.
 * Keeps GEMINI_API_KEY strictly in local environment / .env (never hardcoded).
 * Every file edit creates an automatic backup in .addcat-backups/ and requires confirmation.
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { spawn } from 'node:child_process';

const ROOT = process.cwd();
const BACKUP_ROOT = path.join(ROOT, '.addcat-backups');
const MODEL_NAME = process.env.OPENROUTE_MODEL || 'cyberneurova/qwen3.8-flash';

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.addcat-backups',
  'coverage',
]);

const PROTECTED_PATTERNS = [
  /^\.env($|\.)/i,
  /^node_modules\//i,
  /^\.git\//i,
  /^\.addcat-backups\//i,
  /^dist\//i,
  /^metadata\.json$/i,
];

function c(code, text) {
  return process.stdout.isTTY ? `\x1b[${code}m${text}\x1b[0m` : text;
}
const bold = (t) => c('1', t);
const cyan = (t) => c('36', t);
const green = (t) => c('32', t);
const yellow = (t) => c('33', t);
const red = (t) => c('31', t);
const dim = (t) => c('2', t);

function normalizeRelPath(rawPath) {
  const cleaned = String(rawPath || '').trim().replace(/^[/\\]+/, '').replace(/\\/g, '/');
  if (!cleaned || cleaned.includes('\0')) return null;
  const resolved = path.resolve(ROOT, cleaned);
  if (resolved !== ROOT && !resolved.startsWith(ROOT + path.sep)) return null;
  const rel = path.relative(ROOT, resolved).replace(/\\/g, '/');
  if (!rel || rel.startsWith('..')) return null;
  return { rel, abs: resolved };
}

function isProtectedPath(rel) {
  return PROTECTED_PATTERNS.some((re) => re.test(rel));
}

function listProjectFiles(dir = ROOT, base = '', out = []) {
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.') && entry.name !== '.env.example') continue;
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      listProjectFiles(path.join(dir, entry.name), path.join(base, entry.name), out);
    } else if (entry.isFile()) {
      const rel = path.join(base, entry.name).replace(/\\/g, '/');
      if (/\.(png|jpe?g|webp|gif|ico|woff2?|mp4|webm|zip)$/i.test(rel)) continue;
      out.push(rel);
      if (out.length >= 250) return out;
    }
  }
  return out.sort();
}

async function openRouteChat({ model = MODEL_NAME, input, system_instruction }) {
  const provider = (process.env.AI_PROVIDER || 'groq').toLowerCase();

  const configs = {
    groq: {
      apiKey: process.env.GROQ_API_KEY,
      url: 'https://api.groq.com/openai/v1/chat/completions',
      model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
      name: 'Groq',
    },
    openroute: {
      apiKey: process.env.OPENROUTE_API_KEY,
      url: 'https://openroute.cyberneurova.com/v1/chat/completions',
      model: process.env.OPENROUTE_MODEL || model,
      name: 'OpenRoute',
    },
  };

  const config = configs[provider];
  if (!config) throw new Error('AI_PROVIDER يجب أن يكون groq أو openroute.');
  if (!config.apiKey) throw new Error(`مفتاح ${provider === 'groq' ? 'GROQ_API_KEY' : 'OPENROUTE_API_KEY'} غير موجود في .env`);

  const response = await fetch(config.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: config.model,
      messages: [
        ...(system_instruction ? [{ role: 'system', content: system_instruction }] : []),
        { role: 'user', content: String(input ?? '') },
      ],
      temperature: 0.2,
    }),
  });

  const raw = await response.text();
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error(`${config.name} أعاد استجابة غير صالحة (HTTP ${response.status}).`);
  }

  if (!response.ok) {
    const message = data?.error?.message || data?.message || 'فشل طلب API';
    throw new Error(`${config.name} HTTP ${response.status}: ${message}`);
  }

  const content = data?.choices?.[0]?.message?.content;
  const outputText = Array.isArray(content)
    ? content.map((part) => part.text || '').join('')
    : content;

  if (typeof outputText !== 'string' || !outputText.trim()) {
    throw new Error(`${config.name} لم يُرجع نصاً صالحاً.`);
  }

  return { output_text: outputText };
}

function extractJson(raw) {
  const text = String(raw || '').trim();
  if (!text) throw new Error('Empty model response');

  // إزالة علامات Markdown إن وجدت
  const cleaned = text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  // استخراج أول كائن JSON متوازن مع مراعاة النصوص وعلامات الهروب
  const start = cleaned.indexOf('{');
  if (start === -1) throw new Error('No JSON object found');

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < cleaned.length; i++) {
    const ch = cleaned[i];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return JSON.parse(cleaned.slice(start, i + 1));
      }
    }
  }

  throw new Error('Incomplete JSON object');
}

function computeLineDiff(beforeText, afterText) {
  const a = (beforeText || '').split('\n');
  const b = (afterText || '').split('\n');
  const setA = new Set(a);
  const setB = new Set(b);
  let added = 0;
  let removed = 0;
  for (const line of b) if (!setA.has(line)) added++;
  for (const line of a) if (!setB.has(line)) removed++;
  return { added, removed, totalLines: b.length };
}

function runShell(cmd, args) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd: ROOT, stdio: 'inherit', shell: false });
    child.on('exit', (code) => resolve(code ?? 1));
    child.on('error', () => resolve(1));
  });
}

function createBackup(relPaths) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(BACKUP_ROOT, stamp);
  fs.mkdirSync(backupDir, { recursive: true });
  const manifest = [];

  for (const rel of relPaths) {
    const safe = normalizeRelPath(rel);
    if (!safe) continue;
    const existed = fs.existsSync(safe.abs);
    manifest.push({ rel: safe.rel, existed });
    if (existed) {
      const dest = path.join(backupDir, safe.rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(safe.abs, dest);
    }
  }
  fs.writeFileSync(path.join(backupDir, '.manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  return stamp;
}

function restoreLatestBackup() {
  if (!fs.existsSync(BACKUP_ROOT)) {
    console.log(yellow('لا توجد نسخ احتياطية للاستعادة بعد.'));
    return;
  }
  const stamps = fs
    .readdirSync(BACKUP_ROOT)
    .filter((name) => fs.statSync(path.join(BACKUP_ROOT, name)).isDirectory())
    .sort()
    .reverse();

  if (stamps.length === 0) {
    console.log(yellow('لا توجد نسخ احتياطية للاستعادة بعد.'));
    return;
  }

  const latest = stamps[0];
  const backupDir = path.join(BACKUP_ROOT, latest);
  const manifestPath = path.join(backupDir, '.manifest.json');
  if (!fs.existsSync(manifestPath)) {
    console.log(red('ملف سجل النسخة الاحتياطية غير موجود.'));
    return;
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  for (const item of manifest) {
    const safe = normalizeRelPath(item.rel);
    if (!safe || isProtectedPath(safe.rel)) continue;
    if (item.existed) {
      const src = path.join(backupDir, safe.rel);
      if (fs.existsSync(src)) {
        fs.mkdirSync(path.dirname(safe.abs), { recursive: true });
        fs.copyFileSync(src, safe.abs);
        console.log(green(`✓ استعادة: ${safe.rel}`));
      }
    } else if (fs.existsSync(safe.abs)) {
      fs.unlinkSync(safe.abs);
      console.log(yellow(`✓ إزالة ملف أُضيف في التعديل الأخير: ${safe.rel}`));
    }
  }
  fs.rmSync(backupDir, { recursive: true, force: true });
  console.log(green(`\nتم التراجع عن آخر تعديل (${latest}) بنجاح.`));
}

async function handleChat(prompt) {
    console.log(dim('\nجاري التفكير...'));
  const interaction = await openRouteChat({
    model: MODEL_NAME,
    input: prompt,
    system_instruction:
      `أنت Addcat AI، المساعد الرسمي لمشروع Add كات اي اي الذي يطوره Team 16 Eye.

معلومات ثابتة:
- Addcat أداة ذكاء اصطناعي تعمل عبر Termux.
- تستخدم Groq أو OpenRoute للاتصال بالنماذج.
- توفر المحادثة chat.
- توفر تطوير ملفات المشروع تلقائياً upgrade.
- توفر قراءة الملفات read.
- توفر عرض الملفات files.
- توفر التراجع عن التعديلات undo.
- توفر فحص TypeScript والبناء lint وbuild.
- توفر تشغيل الخادم start.
- توفر إدارة GitHub.

قواعد:
- لا تدّعِ أن Addcat تدرب نماذج ذكاء اصطناعي.
- لا تخترع ميزات غير موجودة.
- لا تدّعِ أنك قرأت ملفات المشروع؛ أمر chat لا يرسل محتوياتها إليك.
- أجب بالعربية وباختصار وبدقة.
- إذا لم تعرف معلومة، قل إنك لا تعرفها.`,
    store: false,
  });
  console.log(`\n${interaction.output_text || 'لم يصل رد.'}\n`);
}

function guessRelevantFiles(requestText, allFiles) {
  const text = requestText.toLowerCase();
  const explicit = allFiles.filter((f) => text.includes(f.toLowerCase()) || text.includes(path.basename(f).toLowerCase()));
  if (explicit.length > 0) return explicit.slice(0, 4);

  const hints = [
    { re: /شعار|logo/i, files: ['src/components/MadarLogo.tsx'] },
    { re: /دخول|تسجيل|login|auth/i, files: ['src/components/LoginScreen.tsx', 'src/lib/firebase.ts'] },
    { re: /شات|دردش|chat/i, files: ['src/components/ChatView.tsx'] },
    { re: /فيديو|promo|ترويج/i, files: ['src/components/PromoVideoPlayer.tsx', 'src/components/OverviewView.tsx'] },
    { re: /رئيس|overview|واجهة/i, files: ['src/components/OverviewView.tsx', 'src/App.tsx'] },
    { re: /استوديو|بناء|builder|studio/i, files: ['src/components/BuilderView.tsx', 'src/components/StudioInspector.tsx'] },
    { re: /سيرفر|خادم|server|api/i, files: ['server.ts'] },
    { re: /رابط|تفكيك|url|dna/i, files: ['server/urlAnalyzer.ts'] },
    { re: /ستايل|لون|ألوان|css|خط/i, files: ['src/index.css'] },
    { re: /أداة|أدوات|catalog|tools/i, files: ['src/components/ToolsCatalogView.tsx'] },
    { re: /منظم|organizer/i, files: ['src/components/OrganizerView.tsx'] },
    { re: /ماسح|تصوير|scanner|ocr/i, files: ['src/components/ScannerView.tsx'] },
    { re: /تيرموكس|termux|cli/i, files: ['termux/addcat.mjs'] },
  ];

  const picked = [];
  for (const h of hints) {
    if (h.re.test(requestText)) {
      for (const f of h.files) {
        if (allFiles.includes(f) && !picked.includes(f)) picked.push(f);
      }
    }
  }
  return picked.slice(0, 4);
}

async function handleUpgrade(rl, requestText) {
  const allFiles = listProjectFiles();
  let targetFiles = guessRelevantFiles(requestText, allFiles);

  if (targetFiles.length === 0) {
    console.log(cyan('\nالملفات المرشحة غير واضحة تلقائياً.'));
    console.log(dim(`مثال: src/App.tsx, src/components/OverviewView.tsx (اكتب files لعرض القائمة)`));
    const answer = await rl.question('حدد الملفات المراد تطويرها (مفصولة بفاصلة): ');
    targetFiles = answer
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 4);
  } else {
    console.log(cyan(`\nالملفات المستهدفة تلقائياً: ${targetFiles.join(', ')}`));
    const custom = await rl.question('اضغط Enter للمتابعة أو اكتب ملفات أخرى مفصولة بفاصلة: ');
    if (custom.trim()) {
      targetFiles = custom
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 4);
    }
  }

  const fileContexts = [];
  const MAX_FILE_CHARS = 10000;
  const MAX_TOTAL_CHARS = 18000;
  let totalChars = 0;

  for (const raw of targetFiles) {
    const safe = normalizeRelPath(raw);
    if (!safe || isProtectedPath(safe.rel)) {
      console.log(yellow(`تم تخطي مسار غير مسموح به أو محمي: ${raw}`));
      continue;
    }

    if (fs.existsSync(safe.abs)) {
      const stat = fs.statSync(safe.abs);
      if (stat.size > 120_000) {
        console.log(yellow(`تم تخطي ملف كبير جداً: ${safe.rel}`));
        continue;
      }

      const original = fs.readFileSync(safe.abs, 'utf8');
      const remaining = MAX_TOTAL_CHARS - totalChars;
      if (remaining <= 0) {
        console.log(yellow(`تم تخطي ${safe.rel}: وصلنا إلى حد سياق الملفات.`));
        continue;
      }

      const allowed = Math.min(MAX_FILE_CHARS, remaining);
      const content = original.length > allowed
        ? original.slice(0, allowed)
        : original;

      if (content.length < original.length) {
        console.log(yellow(`تم اختصار محتوى ${safe.rel} لتقليل حجم الطلب.`));
      }

      fileContexts.push({ rel: safe.rel, abs: safe.abs, content });
      totalChars += content.length;
    } else {
      fileContexts.push({ rel: safe.rel, abs: safe.abs, content: '' });
    }
  }

  if (fileContexts.length === 0) {
    console.log(red('لم يتم اختيار أي ملف صالح للتعديل.'));
    return;
  }

    console.log(dim('\nجاري تحليل الكود وتجهيز التطوير...'));

  const userPayload = [
    `طلب التطوير من المالك:\n${requestText}`,
    `الملفات الحالية (${fileContexts.map((f) => f.rel).join(', ')}):`,
    ...fileContexts.map((f) => `\n--- FILE: ${f.rel} ---\n${f.content || '(ملف جديد)'}`),
  ].join('\n');

  const interaction = await openRouteChat({
    model: MODEL_NAME,
    input: userPayload,
    system_instruction: `أنت مهندس برمجيات خبير تطوّر منصة Add كات اي اي (React + TypeScript + Vite + Tailwind + Express).
أعد JSON صالح فقط بدون أي نص خارجه أو علامات Markdown بالشكل التالي:
{
  "summary": "ملخص واضح بالعربية للتعديلات المقترحة",
  "changes": [
    {
      "path": "المسار النسبي للملف داخل المشروع مثل src/components/OverviewView.tsx",
      "reason": "سبب التعديل في سطر واحد",
      "content": "محتوى الملف الكامل بعد التطوير"
    }
  ]
}
قواعد صارمة:
- عدّل فقط الملفات اللازمة وأعد محتوى كل ملف كاملاً وسليماً دون حذف الميزات العاملة.
- ممنوع تعديل .env أو metadata.json أو وضع أي مفاتيح API داخل الكود.
- حافظ على الأمان: امنع XSS و path traversal ولا تستخدم eval أو dangerouslySetInnerHTML.`,
    store: false,
  });

  let parsed;
  try {
    parsed = extractJson(interaction.output_text || '');
  } catch {
    console.log(red('تعذّر قراءة اقتراح التطوير كـ JSON صالح. جرّب توضيح الطلب أكثر.'));
    return;
  }

  if (!parsed || !Array.isArray(parsed.changes) || parsed.changes.length === 0) {
    console.log(yellow('لم يقترح الذكاء الاصطناعي أي تعديل ملفات.'));
    return;
  }

  const validChanges = [];
  console.log(`\n${bold('ملخص التطوير المقترح:')} ${parsed.summary || ''}\n`);
  for (const ch of parsed.changes) {
    const safe = normalizeRelPath(ch?.path);
    if (!safe || isProtectedPath(safe.rel) || typeof ch?.content !== 'string') {
      console.log(yellow(`تم تجاهل تغيير غير آمن: ${String(ch?.path || '')}`));
      continue;
    }
    const before = fs.existsSync(safe.abs) ? fs.readFileSync(safe.abs, 'utf8') : '';
    const diff = computeLineDiff(before, ch.content);
    validChanges.push({ ...safe, content: ch.content, reason: String(ch.reason || '') });
    console.log(
      `  • ${cyan(safe.rel)} ${green(`+${diff.added}`)} ${red(`-${diff.removed}`)} (${diff.totalLines} سطر)`
    );
    if (ch.reason) console.log(`    ${dim(ch.reason)}`);
  }

  if (validChanges.length === 0) {
    console.log(red('لا توجد تعديلات آمنة قابلة للتطبيق.'));
    return;
  }

  const confirm = await rl.question('\nتطبيق هذه التعديلات مع حفظ نسخة احتياطية؟ (y/N): ');
  if (!/^y(es)?$/i.test(confirm.trim())) {
    console.log(yellow('تم إلغاء التعديل ولم يتغير أي ملف.'));
    return;
  }

  const stamp = createBackup(validChanges.map((v) => v.rel));
  for (const v of validChanges) {
    fs.mkdirSync(path.dirname(v.abs), { recursive: true });
    fs.writeFileSync(v.abs, v.content, 'utf8');
    console.log(green(`✓ تم التحديث: ${v.rel}`));
  }
  console.log(dim(`\nتم حفظ نسخة احتياطية في .addcat-backups/${stamp} (للتراجع اكتب: undo)`));
  console.log(cyan('شغّل "lint" أو "build" للتحقق من سلامة المشروع، أو "git push" لرفع التحديث إلى GitHub.\n'));
}

async function handleGit(rl, sub) {
  const action = (sub || 'status').trim().toLowerCase();
  if (action === 'status') {
    await runShell('git', ['status', '-s']);
    return;
  }
  if (action === 'pull') {
    await runShell('git', ['pull']);
    return;
  }
  if (action === 'push') {
    await runShell('git', ['status', '-s']);
    const msg = (await rl.question('رسالة الرفع (Enter للافتراضي): ')).trim() || 'تطوير من Termux عبر Add كات اي اي';
    const confirm = await rl.question('رفع التعديلات إلى GitHub الآن؟ (y/N): ');
    if (!/^y(es)?$/i.test(confirm.trim())) {
      console.log(yellow('تم إلغاء الرفع.'));
      return;
    }
    const addCode = await runShell('git', ['add', '-A']);
    if (addCode !== 0) return;
    const commitCode = await runShell('git', ['commit', '-m', msg]);
    if (commitCode !== 0) return;
    await runShell('git', ['push']);
    return;
  }
  console.log(yellow('الأوامر المدعومة: git status | git pull | git push'));
}

function printHelp() {
  console.log(`
${bold(cyan('Add كات اي اي — أداة Termux للتشغيل والتطوير الذاتي'))} ${dim('(Team 16 Eye)')}

${bold('الأوامر المتاحة:')}
  ${cyan('upgrade <طلبك>')}     تطوير وتعديل ملفات المنصة تلقائياً (مع معاينة وتأكيد ونسخ احتياطي)
  ${cyan('chat <سؤال>')}        سؤال أو استشارة سريعة بالذكاء الاصطناعي
  ${cyan('files')}              عرض ملفات المشروع
  ${cyan('read <مسار>')}        قراءة محتوى أي ملف
  ${cyan('undo')}               التراجع الفوري عن آخر تعديل
  ${cyan('lint')}               فحص أخطاء TypeScript (tsc --noEmit)
  ${cyan('build')}              بناء المنصة للتحقق والنشر
  ${cyan('start')}              تشغيل خادم المنصة محلياً على http://localhost:3000
  ${cyan('git status|pull|push')}  إدارة المزامنة مع GitHub
  ${cyan('help')}               عرض هذه القائمة
  ${cyan('exit')}               خروج
`);
}

async function main() {
  const rl = readline.createInterface({ input, output });
  const args = process.argv.slice(2);

  try {
    if (args.length > 0) {
      const cmd = args[0].toLowerCase();
      const rest = args.slice(1).join(' ').trim();
      if (cmd === 'help' || cmd === '--help' || cmd === '-h') {
        printHelp();
      } else if (cmd === 'files') {
        console.log(listProjectFiles().join('\n'));
      } else if (cmd === 'read' && rest) {
        const safe = normalizeRelPath(rest);
        if (!safe || isProtectedPath(safe.rel) || !fs.existsSync(safe.abs)) {
          console.log(red('المسار غير موجود أو محمي.'));
        } else {
          console.log(fs.readFileSync(safe.abs, 'utf8').slice(0, 20000));
        }
      } else if (cmd === 'undo') {
        restoreLatestBackup();
      } else if (cmd === 'lint') {
        await runShell('npm', ['run', 'lint']);
      } else if (cmd === 'build') {
        await runShell('npm', ['run', 'build']);
      } else if (cmd === 'start') {
        await runShell('npm', ['run', 'dev']);
      } else if (cmd === 'git') {
        await handleGit(rl, rest);
      } else if (cmd === 'open' && rest) {
        await handleOpenPhoneApp(rest);
      } else if (cmd === 'chat' && rest) {
        await handleChat(rest);
      } else if (cmd === 'upgrade' && rest) {
        await handleUpgrade(rl, rest);
      } else {
        await handleChat(args.join(' '));
      }
      return;
    }

    printHelp();
    while (true) {
      const line = (await rl.question(cyan('addcat> '))).trim();
      if (!line) continue;
      const [cmdRaw, ...restParts] = line.split(/\s+/);
      const cmd = cmdRaw.toLowerCase();
      const rest = restParts.join(' ').trim();

      if (cmd === 'exit' || cmd === 'quit' || cmd === 'خروج') break;
      if (cmd === 'help' || cmd === 'مساعدة') {
        printHelp();
      } else if (cmd === 'files') {
        const files = listProjectFiles();
        console.log(files.join('\n'));
        console.log(dim(`\n(${files.length} ملف)`));
      } else if (cmd === 'read') {
        if (!rest) {
          console.log(yellow('اكتب المسار، مثال: read src/App.tsx'));
          continue;
        }
        const safe = normalizeRelPath(rest);
        if (!safe || isProtectedPath(safe.rel) || !fs.existsSync(safe.abs)) {
          console.log(red('المسار غير موجود أو محمي.'));
        } else {
          console.log(fs.readFileSync(safe.abs, 'utf8').slice(0, 20000));
        }
      } else if (cmd === 'undo') {
        restoreLatestBackup();
      } else if (cmd === 'lint') {
        await runShell('npm', ['run', 'lint']);
      } else if (cmd === 'build') {
        await runShell('npm', ['run', 'build']);
      } else if (cmd === 'start') {
        await runShell('npm', ['run', 'dev']);
      } else if (cmd === 'git') {
        await handleGit(rl, rest);
      } else if (cmd === 'open') {
        if (!rest) console.log(yellow('اكتب اسم التطبيق، مثال: open youtube'));
        else await handleOpenPhoneApp(rest);
      } else if (cmd === 'chat') {
        if (!rest) console.log(yellow('اكتب سؤالك بعد chat.'));
        else await handleChat(rest);
      } else if (cmd === 'upgrade') {
        if (!rest) console.log(yellow('اكتب التطوير المطلوب بعد upgrade.'));
        else await handleUpgrade(rl, rest);
      } else {
        // Smart fallback: treat bare text as AI chat
        await handleChat(line);
      }
    }
  } catch (err) {
    console.error(red(`خطأ: ${err instanceof Error ? err.message : String(err)}`));
    process.exitCode = 1;
  } finally {
    rl.close();
  }
}

const VERIFIED_PHONE_APPS = {
  youtube: 'https://www.youtube.com/',
  يوتيوب: 'https://www.youtube.com/',
  whatsapp: 'https://wa.me/',
  واتساب: 'https://wa.me/',
  google: 'https://www.google.com/',
  جوجل: 'https://www.google.com/',
  telegram: 'https://t.me/',
  تيليجرام: 'https://t.me/',
  instagram: 'https://www.instagram.com/',
  انستغرام: 'https://www.instagram.com/',
  tiktok: 'https://www.tiktok.com/',
  maps: 'https://maps.google.com/',
  خرائط: 'https://maps.google.com/',
  gmail: 'https://mail.google.com/',
  spotify: 'https://open.spotify.com/',
  github: 'https://github.com/',
  x: 'https://x.com/',
  drive: 'https://drive.google.com/',
  calendar: 'https://calendar.google.com/',
  translate: 'https://translate.google.com/',
};

const HARD_BLOCKED_TERMUX_RE = /(?:delete|format|uninstall|rm\s+-rf|password|otp|money|احذف|امسح|فرمت|تحويل\s*فلوس|كلمة\s*المرور)/i;

async function handleOpenPhoneApp(targetRaw) {
  const cleaned = String(targetRaw || '').trim().toLowerCase();
  if (HARD_BLOCKED_TERMUX_RE.test(cleaned)) {
    console.log(red('⛔ محظور بالقيود الأمنية: لا يُسمح بالحذف أو كلمات المرور أو التحويلات المالية.'));
    return;
  }
  const url = VERIFIED_PHONE_APPS[cleaned];
  if (!url) {
    console.log(
      yellow(
        `التطبيق "${cleaned}" غير موجود في القائمة المسموحة. المسموح: ${Object.keys(VERIFIED_PHONE_APPS)
          .filter((k) => /^[a-z]+$/.test(k))
          .join(', ')}`
      )
    );
    return;
  }
  console.log(green(`✓ جاري فتح ${cleaned}: ${url}`));
  // Prefer Termux native Android intent opener when running on Android Termux
  const code = await runShell('termux-open-url', [url]).catch(() => 1);
  if (code !== 0) {
    await runShell('am', ['start', '-a', 'android.intent.action.VIEW', '-d', url]).catch(() => 1);
  }
}

main();

