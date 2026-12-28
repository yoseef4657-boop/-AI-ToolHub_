import type { AuditIssue } from '../types';

/**
 * Fast, zero-cost client-side static HTML/JS/security audit.
 * Scans generated or imported single-file HTML apps for common structural,
 * runtime, accessibility, and security issues.
 */
export function runStaticHtmlAudit(html: string): AuditIssue[] {
  const code = (html || '').trim();
  if (!code) return [];

  const issues: AuditIssue[] = [];

  if (!/<!doctype\s+html/i.test(code)) {
    issues.push({
      severity: 'medium',
      category: 'bug',
      title: 'تعريف DOCTYPE مفقود',
      detail: 'الصفحة لا تبدأ بـ <!DOCTYPE html> مما قد يدفع المتصفح لوضع التوافق القديم.',
      fix: 'أضف <!DOCTYPE html> في أول سطر من الملف.',
      source: 'local',
    });
  }

  if (!/<meta[^>]+name=["']viewport["']/i.test(code)) {
    issues.push({
      severity: 'medium',
      category: 'ux',
      title: 'وسم viewport للتجاوب مفقود',
      detail: 'التطبيق قد يظهر بحجم غير مناسب على شاشات الهواتف.',
      fix: 'أضف <meta name="viewport" content="width=device-width, initial-scale=1.0"> داخل <head>.',
      source: 'local',
    });
  }

  if (!/\bdir=["']rtl["']/i.test(code) && /[\u0600-\u06FF]/.test(code)) {
    issues.push({
      severity: 'low',
      category: 'ux',
      title: 'اتجاه الصفحة RTL غير محدد',
      detail: 'يحتوي الكود على نص عربي لكن لا يوجد dir="rtl" على وسم <html>.',
      fix: 'أضف lang="ar" dir="rtl" إلى وسم <html>.',
      source: 'local',
    });
  }

  // Balanced script/style tag checks
  const scriptOpen = (code.match(/<script\b[^>]*>/gi) || []).length;
  const scriptClose = (code.match(/<\/script\s*>/gi) || []).length;
  if (scriptOpen !== scriptClose) {
    issues.push({
      severity: 'high',
      category: 'bug',
      title: 'وسوم <script> غير متوازنة',
      detail: `عدد الفتح (${scriptOpen}) لا يساوي عدد الإغلاق (${scriptClose}).`,
      fix: 'راجع جميع وسوم <script> وتأكد من إغلاق كل وسم بـ </script>.',
      source: 'local',
    });
  }

  const styleOpen = (code.match(/<style\b[^>]*>/gi) || []).length;
  const styleClose = (code.match(/<\/style\s*>/gi) || []).length;
  if (styleOpen !== styleClose) {
    issues.push({
      severity: 'high',
      category: 'bug',
      title: 'وسوم <style> غير متوازنة',
      detail: `عدد الفتح (${styleOpen}) لا يساوي عدد الإغلاق (${styleClose}).`,
      fix: 'راجع جميع وسوم <style> وتأكد من إغلاق كل وسم بـ </style>.',
      source: 'local',
    });
  }

  // Security checks
  if (/\beval\s*\(|new\s+Function\s*\(/i.test(code)) {
    issues.push({
      severity: 'high',
      category: 'security',
      title: 'استخدام غير آمن لـ eval أو new Function',
      detail: 'تنفيذ النصوص ككود برمجي يفتح ثغرات أمنية خطيرة (Code Injection/XSS).',
      fix: 'استبدله بمنطق JavaScript مباشر أو دالة تحليل آمنة.',
      source: 'local',
    });
  }

  if (/\bdocument\.write\s*\(/i.test(code)) {
    issues.push({
      severity: 'medium',
      category: 'security',
      title: 'استخدام document.write',
      detail: 'قد يستبدل الصفحة بالكامل أو يعرّضها لحقن HTML غير مرغوب.',
      fix: 'استخدم createElement وtextContent أو appendChild بدلاً منه.',
      source: 'local',
    });
  }

  if (/\bjavascript\s*:/i.test(code)) {
    issues.push({
      severity: 'high',
      category: 'security',
      title: 'روابط javascript: غير آمنة',
      detail: 'وجود روابط تبدأ بـ javascript: قد يسبب ثغرة XSS.',
      fix: 'استبدلها بـ button أو مستمع حدث addEventListener.',
      source: 'local',
    });
  }

  if (/\.innerHTML\s*[+]?=/i.test(code)) {
    issues.push({
      severity: 'medium',
      category: 'security',
      title: 'استخدام innerHTML يحتاج تحقّقاً من التهريب',
      detail: 'تمرير مدخلات المستخدم مباشرة إلى innerHTML قد يسبب XSS.',
      fix: 'استخدم textContent أو دالة تهريب HTML آمنة قبل العرض.',
      source: 'local',
    });
  }

  // Blocking browser dialogs
  if (/\b(?:window\.)?(?:alert|confirm|prompt)\s*\(/i.test(code)) {
    issues.push({
      severity: 'low',
      category: 'ux',
      title: 'استخدام نوافذ المتصفح التقليدية (alert/confirm/prompt)',
      detail: 'تتوقف داخل الإطار المدمج (iframe) وتمنح تجربة استخدام سيئة.',
      fix: 'استبدلها برسائل إشعار داخلية أو نوافذ Modal مخصصة داخل الواجهة.',
      source: 'local',
    });
  }

  // Unguarded JSON.parse
  if (/\bJSON\.parse\s*\(/.test(code) && !/try\s*\{[\s\S]{0,600}JSON\.parse\s*\(/.test(code)) {
    issues.push({
      severity: 'medium',
      category: 'bug',
      title: 'استخدام JSON.parse بدون try/catch',
      detail: 'إذا كانت البيانات المخزّنة تالفة فقد يتوقف التطبيق عن العمل.',
      fix: 'أحط استدعاء JSON.parse بكتلة try/catch مع قيمة افتراضية آمنة.',
      source: 'local',
    });
  }

  // target="_blank" without rel="noopener noreferrer"
  const blankLinks = code.match(/<a\b[^>]*target\s*=\s*["']_blank["'][^>]*>/gi) || [];
  const unsafeBlank = blankLinks.some((tag) => !/\brel\s*=/i.test(tag));
  if (unsafeBlank) {
    issues.push({
      severity: 'low',
      category: 'security',
      title: 'روابط خارجية بدون rel="noopener noreferrer"',
      detail: 'الروابط التي تفتح في تبويب جديد تحتاج سمة rel لحماية الصفحة الأصلية.',
      fix: 'أضف rel="noopener noreferrer" لكل رابط يحتوي على target="_blank".',
      source: 'local',
    });
  }

  // Duplicate element IDs
  const idMatches = code.match(/\bid\s*=\s*["']([^"']+)["']/gi) || [];
  const seenIds = new Set<string>();
  const duplicateIds = new Set<string>();
  for (const m of idMatches) {
    const valMatch = m.match(/\bid\s*=\s*["']([^"']+)["']/i);
    if (!valMatch) continue;
    const id = valMatch[1];
    if (seenIds.has(id)) duplicateIds.add(id);
    seenIds.add(id);
  }
  if (duplicateIds.size > 0) {
    issues.push({
      severity: 'medium',
      category: 'bug',
      title: `معرّفات ID مكررة (${Array.from(duplicateIds).slice(0, 3).join('، ')})`,
      detail: 'تكرار الـ id يربك getElementById ويعطّل بعض التفاعلات.',
      fix: 'اجعل كل id فريداً داخل الصفحة.',
      source: 'local',
    });
  }

  return issues;
}

export function computeSimpleLineDiff(
  baseHtml: string,
  targetHtml: string
): { added: number; removed: number } {
  const baseLines = baseHtml ? baseHtml.split('\n') : [];
  const targetLines = targetHtml ? targetHtml.split('\n') : [];
  const baseCounts = new Map<string, number>();
  for (const line of baseLines) {
    const key = line.trim();
    if (!key) continue;
    baseCounts.set(key, (baseCounts.get(key) || 0) + 1);
  }

  let matched = 0;
  let targetNonEmpty = 0;
  for (const line of targetLines) {
    const key = line.trim();
    if (!key) continue;
    targetNonEmpty++;
    const count = baseCounts.get(key) || 0;
    if (count > 0) {
      matched++;
      baseCounts.set(key, count - 1);
    }
  }

  const baseNonEmpty = baseLines.filter((l) => l.trim()).length;
  return {
    added: Math.max(0, targetNonEmpty - matched),
    removed: Math.max(0, baseNonEmpty - matched),
  };
}
